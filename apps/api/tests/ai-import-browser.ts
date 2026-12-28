import { createApp } from '../src/app';
import { env } from '../src/config/env';
import { connectDatabase, disconnectDatabase } from '../src/config/database';
import { bootstrapDatabase } from '../src/db/bootstrap';
import { Admin, Category, CmsEntry, Company, JobSubmission, Location, Report } from '../src/models';
import { aiService, createAiService } from '../src/services/ai/ai.service';
import { companyQuoteFields } from '../src/services/ai/company-extraction.schema';
import { quoteLimits } from '../src/services/ai/job-extraction.schema';
import { createUniversalImportService, drainUniversalImports, universalImports } from '../src/services/ai/universal-import.service';
import { prepareImportSource } from '../src/services/ai/universal-source';

if (!env.isTest || !env.MONGODB_IN_MEMORY) throw new Error('AI importer browser tests require NODE_ENV=test and isolated MongoDB.');
const database = await connectDatabase();
if (!database.inMemory) throw new Error('Refusing to use an external database for the browser fixture.');

await bootstrapDatabase({}, { SEED_ADMIN_EMAIL: 'import-browser@example.org', SEED_ADMIN_PASSWORD: 'Browser-Only-Import-Test-2026' });
await Promise.all([
  Company.create({ name: 'Orchid Evidence Labs', slug: 'orchid-evidence-labs' }),
  Company.create({ name: 'Atlas Engineering Board', slug: 'atlas-engineering-board' }),
  Company.create({ name: 'Juniper Reference Studio Ltd', slug: 'juniper-reference-studio', description: 'Original reviewed company information.',
    website: 'https://juniper.example.org', isVerified: true }),
  Category.create({ name: 'Evidence Analytics', slug: 'evidence-analytics' }),
  Location.create({ name: 'Orchid Bay', slug: 'orchid-bay', state: 'Karnataka', country: 'India' }),
]);
await CmsEntry.create({ key: 'navigation', state: 'published', version: 1, editedAt: new Date(),
  editedBy: { id: (await Admin.findOne({ email: 'import-browser@example.org' }).orFail())._id, email: 'import-browser@example.org' },
  publishedAt: new Date(), publishedVersion: 1, draft: null, live: { items: [
    { label: 'Resources', url: '/articles', enabled: true, device: 'all', children: [{ label: 'Guides', url: '/about' }, { label: 'Contact', url: '/contact' }] },
    { label: 'Jobs', url: '/jobs', enabled: true, device: 'all', children: [{ label: 'Remote roles', url: '/jobs/remote' }] },
  ] } });
const reviewCompany = await Company.findOne({ slug: 'orchid-evidence-labs' }).orFail();
await JobSubmission.create({
  submittedBy: { kind: 'Guest' }, contact: { name: 'Review Fixture', email: 'review-fixture@example.org' },
  company: reviewCompany._id, status: 'submitted', payload: {
    title: 'Review Fixture Engineer', companyName: reviewCompany.name, description: 'Check hiring records and prepare clear reports for internal review.',
    jobType: 'full_time', workMode: 'onsite', experienceLevel: 'entry', applyUrl: 'https://hiring.example.org/review-fixture',
  },
});
await Report.create({
  targetType: 'Company', target: reviewCompany._id, reason: 'incorrect_details', details: 'The contact information on the public profile needs checking.',
  reporter: { kind: 'Guest' }, status: 'open',
});

// Stub only model inference. Authentication, AI extraction, RBAC, catalog writes and job publication use the actual API.
aiService.generate = createAiService(env, () => ({
  name: 'gemini',
  model: 'browser-fixture',
  async generate(request) {
    const sourceText = (JSON.parse(request.input) as { sourceText: string }).sourceText;
    if (sourceText.startsWith('Fixture rate limit')) throw { status: 429 };
    if (request.systemInstruction.includes('Choose a single verbatim excerpt')) {
      return { text: JSON.stringify({ excerpt: sourceText.slice(0, 170) }) };
    }
    const lines = sourceText.split('\n');
    const quote = (label: string) => lines.find((line) => line.startsWith(label + ': '))?.slice(label.length + 2);
    if (request.systemInstruction.includes('company being profiled')) {
      const line = (label: string) => lines.find((text) => text.startsWith(label + ': '));
      const fields = {
        name: quote('Company'), description: quote('Description'), industry: quote('Industry'), headquarters: quote('Headquarters'),
        officeLocations: quote('Office'), foundedYear: line('Founded'), size: line('Company size'), website: line('Website'),
        careersUrl: line('Careers'), linkedin: line('LinkedIn'), officialProfile: line('Official profile'),
        productsAndServices: quote('Products'), type: line('Company type'), logoUrl: line('Logo'),
      };
      return { text: JSON.stringify({
        ...Object.fromEntries(companyQuoteFields.map((key) => [key, []])),
        ...Object.fromEntries(Object.entries(fields).filter(([, value]) => value).map(([key, value]) => [key, [value]])),
      }) };
    }
    const fields = {
      title: quote('Title'), companyName: quote('Company'), description: quote('Description'), jobType: quote('Type'),
      workMode: quote('Work mode'), experience: quote('Experience'), category: quote('Category'), skills: quote('Skill'),
      applyUrl: quote('Apply'), officialSourceUrl: quote('Source'), lastDateToApply: quote('Deadline'),
    };
    const locations = quote('City') ? [{ name: quote('City'), state: null, country: null }] : [];
    return { text: JSON.stringify({
      ...Object.fromEntries(Object.keys(quoteLimits).map((key) => [key, []])),
      ...Object.fromEntries(Object.entries(fields).filter(([, value]) => value).map(([key, value]) => [key, [value]])),
      locations,
    }) };
  },
})).generate;

const importerAi = createAiService(env, undefined, (_key, model) => ({
  name: 'gemini', model,
  async generate({ source, systemInstruction }) {
    if (systemInstruction.includes('connectivity check')) return { text: '{"connected":true}' };
    if (systemInstruction.includes('You are mapping headings only.')) {
      if (source?.kind !== 'text' || source.text !== '[{"index":1,"heading":"Position label"}]') {
        throw new Error('Column mapping should receive only unfamiliar headings.');
      }
      return { text: '{"columns":[{"index":1,"field":"title"}]}' };
    }
    if (source?.kind === 'pdf') {
      const fact = (field: string, verbatim: string, page: number) => ({ field, verbatim, quote: verbatim, page });
      const candidate = (title: string, code: string, description: string) => ({
        facts: [
          fact('title', title, 1), fact('companyName', 'Atlas Engineering Board', 1), fact('referenceNumber', code, 1),
          fact('description', description, 1), fact('governmentAdvertisementNumber', 'AEB/2031/04', 1),
        ],
        ambiguousFields: [],
      });
      if (systemInstruction.includes('original document pages 1–1')) {
        const rows: [string, string, string, string][] = [
          ['AE-01', '5', '2', '7'],
          ['AE-02', '3', '1', '4'],
        ];
        return { text: JSON.stringify({ items: rows.map(([code]) => ({
          facts: [fact('referenceNumber', code, 1), fact('companyName', 'Atlas Engineering Board', 1),
            fact('governmentAdvertisementNumber', 'AEB/2031/04', 1)],
          ambiguousFields: [],
        })), pdfTables: [{ kind: 'vacancies', title: 'Vacancies and qualifications', columns: ['Post', 'Open', 'Reserved', 'Total'],
          rows: rows.map((cells) => ({ cells, page: 1, quote: cells.join(' ') })) }] }) };
      }
      return { text: JSON.stringify({ items: [
        { ...candidate('Survey Technician', 'AE-01', 'Post AE-01 requires a diploma in civil surveying.'),
          pdfTables: [{ kind: 'vacancies', title: 'Published vacancies', columns: ['Open', 'Reserved', 'Total'],
            rows: [{ cells: ['5', '2', '7'], page: 1, quote: 'Open 5 Reserved 2 Total 7' }] }] },
        candidate('Records Analyst', 'AE-02', 'Post AE-02 requires a degree in records management.'),
      ], pdfNotes: [{ label: 'Dates to verify', value: 'February 10, 2031', page: 2, quote: 'AE-01 application deadline: February 10, 2031.' }] }) };
    }
    if (source?.kind === 'text' || source?.kind === 'url') {
      const names = { Title: 'title', Company: 'companyName', Name: 'name', Website: 'website', Description: 'description', Type: 'jobType',
        'Work mode': 'workMode', Experience: 'experienceLevel', Apply: 'applyUrl', Category: 'category', Content: 'content' };
      const facts = source.text.split('\n').flatMap((line) => {
        const separator = line.indexOf(': ');
        const name = line.slice(0, separator) as keyof typeof names;
        const verbatim = line.slice(separator + 2);
        return Object.hasOwn(names, name) ? [{ field: names[name], verbatim, quote: line, page: null }] : [];
      });
      return { text: JSON.stringify({ items: [{ facts, ambiguousFields: [] }] }), tokens: { input: 115, output: 55, total: 170 } };
    }
    if (source?.kind !== 'image_set') throw new Error('Expected a supported fixture source.');
    const fact = (field: string, verbatim: string, imageIndex = 1) => ({ field, verbatim, quote: verbatim, imageIndex, page: null });
    const facts = systemInstruction.includes('company profiles') ? [
      fact('name', 'Browser Screenshot Company'), fact('website', 'https://screenshot-company.example.org'),
      fact('description', 'A company profile extracted from a synthetic image.'),
    ] : [
      fact('title', 'Browser Screenshot Analyst'), fact('companyName', 'Orchid Evidence Labs'),
      fact('description', 'Review screenshot evidence and prepare accurate submissions for the hiring team.'),
      fact('jobType', 'Full-time'), fact('workMode', 'Remote'), fact('experienceLevel', 'Fresher'),
      fact('applyUrl', 'https://hiring.example.org/roles/screenshot-analyst', source.images.length),
    ];
    return { text: JSON.stringify({ items: [{ facts, ambiguousFields: [] }] }) };
  },
}));
aiService.generateImport = importerAi.generateImport;
aiService.testConnection = importerAi.testConnection;

universalImports.processNext = createUniversalImportService(env, aiService, (input, limit, signal) =>
  prepareImportSource(input, limit, signal, async (address) => {
    if (String(address) === 'https://hiring.example.org/robots.txt') return new Response(null, { status: 404 });
    if (String(address) !== 'https://hiring.example.org/roles/url-analyst') throw new Error('Unexpected fixture URL.');
    const lines = ['Title: Browser URL Analyst', 'Company: Orchid Evidence Labs',
      'Description: Review hiring operations and document process improvements for the recruiting team.',
      'Type: Full-time', 'Work mode: Remote', 'Experience: Fresher', 'Apply: https://hiring.example.org/apply/url-analyst'];
    return new Response(lines.map((line) => '<p>' + line + '</p>').join(''), { headers: { 'Content-Type': 'text/html' } });
  })).processNext;

const imageWorker = setInterval(() => { void drainUniversalImports().catch(() => undefined); }, 250);
imageWorker.unref();
const server = createApp().listen(env.PORT, '127.0.0.1');
function shutdown() { clearInterval(imageWorker); server.close(() => { void disconnectDatabase(); }); }
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

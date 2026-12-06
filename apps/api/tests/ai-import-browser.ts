import { createApp } from '../src/app';
import { env } from '../src/config/env';
import { connectDatabase, disconnectDatabase } from '../src/config/database';
import { bootstrapDatabase } from '../src/db/bootstrap';
import { Category, Company, Location } from '../src/models';
import { aiService, createAiService } from '../src/services/ai/ai.service';
import { companyQuoteFields } from '../src/services/ai/company-extraction.schema';
import { quoteLimits } from '../src/services/ai/job-extraction.schema';

if (!env.isTest || !env.MONGODB_IN_MEMORY) throw new Error('AI importer browser tests require NODE_ENV=test and isolated MongoDB.');
const database = await connectDatabase();
if (!database.inMemory) throw new Error('Refusing to use an external database for the browser fixture.');

await bootstrapDatabase({}, { SEED_ADMIN_EMAIL: 'import-browser@example.org', SEED_ADMIN_PASSWORD: 'Browser-Only-Import-Test-2026' });
await Promise.all([
  Company.create({ name: 'Orchid Evidence Labs', slug: 'orchid-evidence-labs' }),
  Company.create({ name: 'Juniper Reference Studio Ltd', slug: 'juniper-reference-studio', description: 'Original reviewed company information.',
    website: 'https://juniper.example.org', isVerified: true }),
  Category.create({ name: 'Evidence Analytics', slug: 'evidence-analytics' }),
  Location.create({ name: 'Orchid Bay', slug: 'orchid-bay', state: 'Karnataka', country: 'India' }),
]);

// Stub only model inference. Authentication, AI extraction, RBAC, catalog writes and job publication use the actual API.
aiService.generate = createAiService(env, () => ({
  name: 'gemini',
  model: 'browser-fixture',
  async generate(request) {
    const sourceText = (JSON.parse(request.input) as { sourceText: string }).sourceText;
    if (sourceText.startsWith('Fixture rate limit')) throw { status: 429 };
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

const server = createApp().listen(env.PORT, '127.0.0.1');
function shutdown() { server.close(() => { void disconnectDatabase(); }); }
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

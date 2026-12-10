import { readFileSync, readdirSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import ts from 'typescript';

const root = resolve(import.meta.dirname, '..');
const routeDir = join(root, 'apps/api/src/routes');
const importPrefix = '/api/v1/admin/ai/imports';
const prefixes = {
  healthRouter: '/', apiV1Router: '/api/v1', authRouter: '/api/v1/auth', meRouter: '/api/v1/me',
  publicNotificationRouter: '/api/v1/notifications', publicSeoRouter: '/api/v1/seo',
  adminRouter: '/api/v1/admin', publicArticleRouter: '/api/v1/articles', employerRouter: '/api/v1/employer',
  bannerEventsRouter: '/api/v1/analytics/banner', publicCmsRouter: '/api/v1/cms',
  adminCompaniesRouter: '/api/v1/admin/companies', adminArticleRouter: '/api/v1/admin/articles',
  adminCmsRouter: '/api/v1/admin/cms', importRouter: '/api/v1/admin/import',
  adminAiRouter: '/api/v1/admin/ai',
  adminUniversalImportRouter: importPrefix,
  adminNotificationRouter: '/api/v1/admin', adminSeoRouter: '/api/v1/admin/seo',
  adminSettingsRouter: '/api/v1/admin/settings',
  r: ['/api/v1/admin/categories', '/api/v1/admin/skills', '/api/v1/admin/locations'],
};
const routeFiles = readdirSync(routeDir).filter((name) => name.endsWith('.ts'));
const entries = [];
const normalize = (path) => path.replace(/\/+/g, '/').replace(/\/$/, '') || '/';
const pathsOf = (node) => {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return [node.text];
  if (ts.isArrayLiteralExpression(node)) return node.elements.flatMap(pathsOf);
  return [];
};
for (const file of routeFiles) {
  const source = readFileSync(join(routeDir, file), 'utf8');
  const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const walk = (node) => {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const method = node.expression.name.text.toLowerCase();
      const router = node.expression.expression.getText(ast);
      if (['get', 'post', 'put', 'patch', 'delete'].includes(method) && router in prefixes && node.arguments.length) {
        const text = node.getText(ast);
        const permission = [...text.matchAll(/requirePermission\((['"`])([^'"`]+)\1\)/g)].map((match) => match[2]);
        if (router === 'adminUniversalImportRouter') permission.unshift('ai:universal_import');
        const bodySchema = text.match(/body:\s*([A-Za-z][A-Za-z0-9_]*)/)?.[1] ?? null;
        const querySchema = text.match(/query:\s*([A-Za-z][A-Za-z0-9_]*)/)?.[1] ?? null;
        const prefixesForRouter = Array.isArray(prefixes[router]) ? prefixes[router] : [prefixes[router]];
        for (const prefix of prefixesForRouter) for (const path of pathsOf(node.arguments[0])) {
          const resource = router === 'r' ? { categories: 'category', skills: 'skill', locations: 'location' }[prefix.split('/').at(-1)] : null;
          entries.push({ method: method.toUpperCase(), path: normalize(`${prefix}/${path}`),
            permission: permission.map((p) => p.replace('${resource}', resource ?? '${resource}')),
            bodySchema, querySchema, source: `apps/api/src/routes/${file}` });
        }
      }
    }
    ts.forEachChild(node, walk);
  };
  walk(ast);
}
entries.sort((a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method));
const seen = new Set();
for (const entry of entries) {
  const key = `${entry.method} ${entry.path}`;
  if (seen.has(key)) throw new Error(`Duplicate documented route: ${key}`);
  seen.add(key);
}

const response = (status, description, example) => ({ description, content: { 'application/json': { example } }, 'x-status': status });
const success = { success: true, data: {}, requestId: 'example-request-id' };
const error = (code, message) => ({ success: false, error: { code, message }, requestId: 'example-request-id' });
const api = { openapi: '3.1.0', info: { title: 'JobSetu API', version: '0.1.0', description: 'Generated from Express route declarations. Zod schema names point to packages/shared/src/schemas and local validators; consult those schemas for exact field constraints.' },
  servers: [{ url: 'http://localhost:4000' }],
  components: { securitySchemes: { cookieAuth: { type: 'apiKey', in: 'cookie', name: 'js_at' }, bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } } }, paths: {} };
for (const entry of entries) {
  const path = entry.path.replace(/:([A-Za-z][A-Za-z0-9_]*)/g, '{$1}');
  const group = entry.path.startsWith('/api/v1/admin/') ? 'admin' : entry.path.split('/')[3] ?? 'health';
  const operation = { tags: [group], summary: `${entry.method} ${entry.path}`, 'x-source-file': entry.source,
    'x-required-permissions': entry.permission,
    ...(entry.querySchema && { 'x-query-zod-schema': entry.querySchema }),
    responses: { '200': response(200, 'Success', success), '400': response(400, 'Invalid request', error('BAD_REQUEST', 'Invalid request')),
      '401': response(401, 'Authentication required', error('UNAUTHORIZED', 'Authentication required')),
      '403': response(403, 'Permission denied', error('FORBIDDEN', 'Permission denied')),
      '422': response(422, 'Validation failed', { ...error('VALIDATION_ERROR', 'Validation failed'), error: { ...error('VALIDATION_ERROR', 'Validation failed').error, details: [{ path: 'field', message: 'Invalid value' }] } }) },
  };
  if (entry.path.startsWith('/api/v1/admin') || entry.path.startsWith('/api/v1/me') || entry.path.startsWith('/api/v1/employer')) operation.security = [{ cookieAuth: [] }, { bearerAuth: [] }];
  if (entry.bodySchema) operation.requestBody = { required: true, content: { 'application/json': { schema: { type: 'object', 'x-zod-schema': entry.bodySchema, description: `Validated by ${entry.bodySchema} in the shared or local schema source.` } } } };
  const params = [...path.matchAll(/\{([^}]+)\}/g)].map((match) => ({ name: match[1], in: 'path', required: true, schema: { type: 'string' } }));
  if (params.length) operation.parameters = params;
  api.paths[path] ??= {};
  api.paths[path][entry.method.toLowerCase()] = operation;
}
const postman = { info: { name: 'JobSetu API', description: 'Generated route inventory. Use an isolated test database for write requests. Configure credentials locally; no secrets are included.', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' }, item: [] };
const groups = new Map();
const exampleBodies = {
  'POST /api/v1/admin/companies': { name: 'Example Test Company', type: 'private' },
  'POST /api/v1/admin/jobs': { title: 'Example test listing', description: 'A test listing for an isolated JobSetu database only.', companyId: '{{lastId}}', jobType: 'full_time', workMode: 'remote', experienceLevel: 'entry', publishNow: false },
  'POST /api/v1/admin/articles': { title: 'Example hiring update', content: 'An example hiring update for an isolated test database only.', category: 'hiring_news', status: 'draft' },
  'POST /api/v1/admin/cms/:key/actions': { version: 0, action: 'review' },
  'POST /api/v1/admin/ai/connection-test': {},
  'POST /api/v1/admin/ai/jobs/extract': { text: 'Synthetic Example Company is hiring a remote, full-time Support Analyst. Experience: 2 years. Apply: https://careers.example.org/support-analyst', includeSeo: false },
  'POST /api/v1/admin/ai/companies/extract': { text: 'Synthetic Example Company\nIndustry: Software\nFounded: 2020\nWebsite: https://example.org', includeSeo: false },
  [`POST ${importPrefix}/connection-test`]: { mode: 'fast' },
  [`POST ${importPrefix}/sessions`]: { value: 'Synthetic Example Company is hiring a remote Support Analyst.' },
  [`PATCH ${importPrefix}/sessions/:id/items/:index/review`]: { edits: { title: 'Support Analyst' }, reviewed: true },
  [`PATCH ${importPrefix}/sessions/:id/items/:index/company-draft`]: {
    name: 'Example Company', slug: '', type: '', website: '', careersUrl: '', industry: '', headquarters: '', size: '',
    foundedYear: '', logoUrl: '', coverUrl: '', linkedin: '', twitter: '', officialProfile: '', metaTitle: '', metaDescription: '',
    officeLocations: '', description: '',
  },
  [`POST ${importPrefix}/sessions/:id/items/:index/save`]: {
    title: 'Example test listing', description: 'A reviewed listing for the isolated test database.', companyId: '{{lastId}}',
    jobType: 'full_time', workMode: 'remote', experienceLevel: 'entry', publishNow: false,
  },
};
const importerIntake = {
  '/sessions': { query: 'source=text&target=job&mode=automatic&multiple=false&seo=false' },
  '/sessions/upload': { query: 'source=xlsx&target=job&filename=jobs.xlsx&multiple=true', binary: true },
  '/spreadsheets/preview': { query: 'source=xlsx&target=job&filename=jobs.xlsx', binary: true },
  '/sessions/images': { query: 'target=job&multiple=false', part: 'images' },
  '/sessions/pdf': { query: 'target=job&multiple=true', part: 'pdf' },
};
for (const entry of entries) {
  const importer = entry.path.startsWith(importPrefix + '/');
  const startsImport = importer && entry.method === 'POST' && entry.path.startsWith(importPrefix + '/sessions')
    && Object.hasOwn(importerIntake, entry.path.slice(importPrefix.length));
  const group = importer ? 'Admin Universal AI Importer' : entry.path.startsWith('/api/v1/admin/') ? `Admin ${entry.path.split('/')[4]}` : entry.path.split('/')[3] ?? 'Health';
  if (!groups.has(group)) groups.set(group, []);
  const path = entry.path.replace(/:id\b/g, importer ? '{{importSessionId}}' : '{{lastId}}').replace(/:([A-Za-z][A-Za-z0-9_]*)/g, '{{$1}}');
  const item = { name: `${entry.method} ${entry.path}`, request: { method: entry.method, header: [], url: `{{baseUrl}}${path}`,
    description: `Source: ${entry.source}\nPermissions: ${entry.permission.join(', ') || 'No route-specific permission'}\nBody schema: ${entry.bodySchema ?? 'none'}\nQuery schema: ${entry.querySchema ?? 'none'}` },
    event: [{ listen: 'test', script: { type: 'text/javascript', exec: [
      ...(entry.path.startsWith('/api/v1/admin') ? ['pm.test("Authorized admin request succeeds", function () { pm.expect(pm.response.code).to.be.within(200, 299); });'] : []),
      'pm.test("JSON response has a request id", function () {',
      '  if (pm.response.headers.get("Content-Type")?.includes("application/json")) {',
      '    const body = pm.response.json(); pm.expect(body).to.have.property("requestId");',
      '  }',
      '});',
      ...(!importer || startsImport ? ['if (pm.response.code >= 200 && pm.response.code < 300 && pm.response.headers.get("Content-Type")?.includes("application/json")) {',
      '  const data = pm.response.json().data;',
      '  const id = data?.id ?? data?.job?.id ?? data?.article?.id;',
      `  if (id) pm.collectionVariables.set("${importer ? 'importSessionId' : 'lastId'}", String(id));`,
      '}'] : []),
    ] } }] };
  if (entry.path.startsWith('/api/v1/admin/ai/') && entry.method === 'POST') {
    item.request.description += '\nThis request can invoke the configured provider. Use the isolated mocked importer API for repeat runs.';
  }
  if ((entry.bodySchema || exampleBodies[`${entry.method} ${entry.path}`]) && ['POST', 'PUT', 'PATCH'].includes(entry.method)) {
    item.request.header.push({ key: 'Content-Type', value: 'application/json' });
    item.request.body = { mode: 'raw', raw: JSON.stringify(exampleBodies[`${entry.method} ${entry.path}`] ?? {}, null, 2), options: { raw: { language: 'json' } } };
  }
  if (entry.path === '/api/v1/auth/login') item.request.body = { mode: 'raw', raw: JSON.stringify({ email: '{{adminEmail}}', password: '{{adminPassword}}', accountType: 'admin' }, null, 2), options: { raw: { language: 'json' } } };
  if (importer) {
    item.request.description += '\nSee docs/AI_API_GUIDE.md for target permissions, review fields and save bodies.';
    const route = entry.path.slice(importPrefix.length);
    const intake = entry.method === 'POST' ? importerIntake[route] : undefined;
    if (intake) {
      item.request.url += '?' + intake.query;
      if (route !== '/spreadsheets/preview') item.request.header.push({ key: 'Idempotency-Key', value: '{{$guid}}' });
      if (intake.binary) {
        item.request.header.push({ key: 'Content-Type', value: 'application/octet-stream' });
        item.request.body = { mode: 'file', file: { src: '' } };
        item.request.description += '\nSelect a local workbook or CSV, then update source and filename together.';
      }
      if (intake.part) item.request.body = { mode: 'formdata', formdata: [{ key: intake.part, type: 'file', src: [] }] };
    }
    if (route === '/sessions') {
      if (entry.method === 'GET') item.request.url += '?page=1';
      if (entry.method === 'POST') item.request.description += '\nUse source=url and put the public website address in value for URL intake.';
    }
    if (route === '/usage') item.request.url += '?days=7';
  }
  groups.get(group).push(item);
}
postman.item = [...groups].map(([name, item]) => ({ name, item }));
postman.variable = [{ key: 'lastId', value: '' }, { key: 'importSessionId', value: '' }, { key: 'index', value: '0' }];
const out = join(root, 'docs');
mkdirSync(join(out, 'postman'), { recursive: true });
writeFileSync(join(out, 'openapi.json'), JSON.stringify(api, null, 2) + '\n');
writeFileSync(join(out, 'postman', 'JobSetu.postman_collection.json'), JSON.stringify(postman, null, 2) + '\n');
writeFileSync(join(out, 'postman', 'JobSetu.local.postman_environment.json'), JSON.stringify({ name: 'JobSetu local', values: [
  { key: 'baseUrl', value: 'http://localhost:4000', enabled: true },
  { key: 'adminEmail', value: '', enabled: true }, { key: 'adminPassword', value: '', enabled: true, type: 'secret' },
] }, null, 2) + '\n');
const adminEntries = entries.filter((entry) => entry.path.startsWith('/api/v1/admin'));
const apiGuide = [
  '# Admin API guide',
  '',
  'This inventory is generated from `apps/api/src/routes` by `npm run api:docs`. It lists declared methods, paths, route-level permissions, and Zod schemas attached directly to routes. Controllers may apply additional validation and permission checks, so inspect the linked source before constructing a write request.',
  '',
  'The local base URL is `http://localhost:4000`. Staff routes require a valid Admin session cookie or access bearer token and an active staff account. The server checks permissions on every request. JSON success has `{ "success": true, "data": ..., "requestId": "..." }`; paginated endpoints add `meta.pagination`. Validation failures return HTTP 422 with `error.details`. Authentication failures return 401 and permission failures return 403.',
  '',
  'Import `docs/postman/JobSetu.postman_collection.json` and `docs/postman/JobSetu.local.postman_environment.json`. Set `adminEmail` and secret `adminPassword` locally, run `POST /api/v1/auth/login`, then run read requests. Postman captures the last returned `id` as `lastId`. Fill request bodies using the referenced Zod schema and execute write requests only against an isolated test database. Never commit populated environment files.',
  '',
  'Example staff sign-in body: `{ "email": "{{adminEmail}}", "password": "{{adminPassword}}", "accountType": "admin" }`. A successful response sets HttpOnly cookies; Postman stores and reuses them. Example audit request: `GET /api/v1/admin/audit?page=1&limit=25&result=failure`. Example audit export: `GET /api/v1/admin/audit/export.csv` with `audit_log:export` permission.',
  '',
  '## Declared admin endpoints',
  '',
  '| Method | Path | Required route permission | Body schema | Query schema |',
  '| --- | --- | --- | --- | --- |',
  ...adminEntries.map((entry) => `| ${entry.method} | \`${entry.path}\` | ${entry.permission.length ? entry.permission.map((value) => `\`${value}\``).join(', ') : 'Staff session; see source'} | ${entry.bodySchema ? `\`${entry.bodySchema}\`` : 'Controller or none'} | ${entry.querySchema ? `\`${entry.querySchema}\`` : 'Controller or none'} |`),
  '',
  '## Sources and limits',
  '',
  'The machine-readable catalog is `docs/openapi.json`. It is a route inventory with generic response envelopes; request body field constraints are maintained in `packages/shared/src/schemas` and controller-local validators. The generated collection does not populate or test every destructive CRUD workflow automatically. Consult `docs/API_DOCUMENTATION.md` for API conventions and `docs/SECURITY_GUIDE.md` for CSRF and session behavior.',
  '',
  '## Example write bodies for an isolated database',
  '',
  ...Object.entries(exampleBodies).flatMap(([route, body]) => [
    `### ${route}`, '', '```json', JSON.stringify(body, null, 2), '```', '',
  ]),
].join('\n');
writeFileSync(join(out, 'ADMIN_API_GUIDE.md'), apiGuide);
console.log(`Documented ${entries.length} route declarations across ${Object.keys(api.paths).length} paths.`);

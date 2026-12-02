import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { appsAhead, changePeople, hostMatches, includeRules, parsePeople, peopleOf, protectionProblems } from '../lib/access.mjs';
import { cloudflareApi, credentials, enableWorkersDev, PLACEHOLDER_NAME, readWranglerConfig, stripJsonc, WRANGLER_FILE } from '../lib/cloudflare.mjs';
import { KitError } from '../lib/config.mjs';
import { checkAddress, classify, probe } from '../commands/deploy.mjs';

const dir = mkdtempSync(join(tmpdir(), 'kit-cf-'));
function wranglerFile(text) {
  const file = join(dir, `w${Math.random().toString(36).slice(2)}.jsonc`);
  writeFileSync(file, text);
  return file;
}

test('reads JSON with comments and trailing commas, leaving strings alone', () => {
  const text = `{
    // a comment
    "name": "acme-guide", /* another */
    "url": "https://example.com/a//b", // a URL keeps its slashes
    "note": "has \\"quotes\\" and /* no comment */",
    "list": [1, 2,],
  }`;
  assert.deepEqual(JSON.parse(stripJsonc(text)), { name: 'acme-guide', url: 'https://example.com/a//b', note: 'has "quotes" and /* no comment */', list: [1, 2] });
});

// In a guide, wrangler.jsonc is the guide's own: once it names its Worker, this test is the kit's only.
const shipped = existsSync(WRANGLER_FILE) ? JSON.parse(stripJsonc(readFileSync(WRANGLER_FILE, 'utf8'))) : null;
test('the template wrangler.jsonc ships safe: a placeholder name, no address, no previews', { skip: shipped?.name !== PLACEHOLDER_NAME && 'this guide has its own wrangler.jsonc' }, () => {
  const raw = shipped;
  assert.equal(raw.name, PLACEHOLDER_NAME);
  assert.equal(raw.workers_dev, false);
  assert.equal(raw.preview_urls, false);
  assert.equal(raw.assets.directory, './dist');
  assert.equal(raw.main, undefined);
  assert.throws(() => readWranglerConfig(), /its own name/);
});

test('reads the Worker name and addresses from wrangler.jsonc', () => {
  const config = readWranglerConfig(wranglerFile('{ "name": "acme-guide", "routes": [{ "pattern": "guide.acme.com", "custom_domain": true }, "docs.acme.com/*", "*.acme.com/*"] }'));
  assert.equal(config.name, 'acme-guide');
  assert.deepEqual(config.hosts, ['guide.acme.com', 'docs.acme.com']);
  assert.equal(config.workersDev, false); // wrangler's default once routes are set
  assert.equal(readWranglerConfig(wranglerFile('{ "name": "acme-guide" }')).workersDev, true);
  assert.throws(() => readWranglerConfig(wranglerFile('{ "name": "Acme Guide" }')), /lowercase/);
  assert.throws(() => readWranglerConfig(wranglerFile('{ "name": "acme-guide", "main": "src/index.js" }')), /static files only/);
});

test('turns on workers_dev and keeps the rest of the file', () => {
  const file = wranglerFile('{\n  // keep me\n  "name": "acme-guide",\n  "workers_dev": false\n}\n');
  assert.equal(enableWorkersDev(file), true);
  assert.equal(readFileSync(file, 'utf8'), '{\n  // keep me\n  "name": "acme-guide",\n  "workers_dev": true\n}\n');
  assert.equal(enableWorkersDev(file), false);
});

test('reads people as addresses and @domains', () => {
  assert.deepEqual(parsePeople(['Ana@Acme.com', '@acme.com,bo@example.org', 'ana@acme.com']), { emails: ['ana@acme.com', 'bo@example.org'], domains: ['acme.com'] });
  assert.throws(() => parsePeople(['ana', '@nodot']), (err) => err instanceof KitError && /ana, @nodot/.test(err.message));
});

test('turns people into policy rules and back, keeping rules the kit doesn\'t manage', () => {
  const rules = [...includeRules({ emails: ['ana@acme.com'], domains: ['acme.com'] }), { group: { id: 'g1' } }];
  assert.deepEqual(rules.slice(0, 2), [{ email: { email: 'ana@acme.com' } }, { email_domain: { domain: 'acme.com' } }]);
  assert.deepEqual(peopleOf(rules), { emails: ['ana@acme.com'], domains: ['acme.com'], other: [{ group: { id: 'g1' } }] });
  const next = changePeople({ emails: ['ana@acme.com'], domains: ['acme.com'] }, { remove: { emails: ['ana@acme.com'], domains: [] } });
  assert.deepEqual(next, { emails: [], domains: ['acme.com'] });
  assert.deepEqual(changePeople(next, { add: { emails: ['bo@acme.com'], domains: ['acme.com'] } }), { emails: ['bo@acme.com'], domains: ['acme.com'] });
});

test('an Access app only protects the guide with allow policies and no way around them', () => {
  const allow = { name: 'readers', decision: 'allow', include: [{ email: { email: 'a@b.co' } }] };
  assert.deepEqual(protectionProblems({ name: 'app', policies: [allow] }), []);
  assert.match(protectionProblems({ name: 'app', policies: [] }).join(), /no policy/);
  assert.match(protectionProblems({ name: 'app', policies: [allow, { name: 'open', decision: 'bypass', include: [{ everyone: {} }] }] }).join(), /bypasses sign-in.*includes everyone/);
  assert.match(protectionProblems({ name: 'app', policies: [{ ...allow, include: [{ everyone: {} }] }] }).join(), /includes everyone/);
});

test('an address is private only when it sends visitors to Access or refuses them', () => {
  const url = 'https://guide.acme.workers.dev/';
  assert.equal(classify(302, 'https://team.cloudflareaccess.com/cdn-cgi/access/login/guide?x=1', url).verdict, 'private');
  assert.equal(classify(302, '/cdn-cgi/access/login/guide', url).verdict, 'private');
  assert.equal(classify(403, null, url).verdict, 'private');
  assert.equal(classify(200, null, url).verdict, 'public');
  assert.equal(classify(307, '/getting-started/', url).verdict, 'public');
  assert.equal(classify(404, null, url).verdict, 'unknown');
  assert.equal(classify(503, null, url).verdict, 'unknown');
});

test('asks again while an address isn\'t answering yet', async () => {
  const answers = [new Error('fetch failed'), { status: 404 }, { status: 302, location: 'https://team.cloudflareaccess.com/cdn-cgi/access/login/x' }];
  const fetchImpl = async () => {
    const next = answers.shift();
    if (next instanceof Error) throw next;
    return { status: next.status, headers: { get: () => next.location ?? null } };
  };
  assert.equal((await probe('https://x.workers.dev/', { fetchImpl, wait: 0 })).verdict, 'private');
  assert.equal((await probe('https://x.workers.dev/', { fetchImpl: async () => { throw new Error('down'); }, tries: 2, wait: 0 })).verdict, 'unknown');
});

test('API errors say what the token is missing, and never show the token', async () => {
  const fetchImpl = async () => ({ ok: false, status: 403, statusText: 'Forbidden', json: async () => ({ success: false, errors: [{ code: 10000, message: 'Authentication error' }] }) });
  const cf = cloudflareApi({ accountId: 'acc', token: 'secret-token-value' }, { fetchImpl });
  await assert.rejects(cf.post('/access/policies', {}), (err) => err instanceof KitError && /Access: Apps and Policies/.test(err.message) && !err.message.includes('secret-token-value'));
});

test('reads every page of a list', async () => {
  const pages = { 1: [1, 2], 2: [3] };
  const fetchImpl = async (url) => {
    const page = Number(new URL(url).searchParams.get('page'));
    return { ok: true, status: 200, json: async () => ({ success: true, result: pages[page] ?? [], result_info: { page, total_pages: 2 } }) };
  };
  assert.deepEqual(await cloudflareApi({ accountId: 'acc', token: 't' }, { fetchImpl }).all('/access/apps'), [1, 2, 3]);
});

test('loads credentials from a file outside the repo', () => {
  const saved = { id: process.env.CLOUDFLARE_ACCOUNT_ID, token: process.env.CLOUDFLARE_API_TOKEN };
  delete process.env.CLOUDFLARE_ACCOUNT_ID;
  delete process.env.CLOUDFLARE_API_TOKEN;
  try {
    const file = join(dir, 'cf.env');
    writeFileSync(file, 'CLOUDFLARE_ACCOUNT_ID=acc123\nCLOUDFLARE_API_TOKEN=tok456\n');
    assert.deepEqual(credentials({ envFile: file }), { accountId: 'acc123', token: 'tok456' });
    delete process.env.CLOUDFLARE_API_TOKEN;
    const partial = join(dir, 'partial.env');
    writeFileSync(partial, 'CLOUDFLARE_ACCOUNT_ID=acc123\n');
    assert.throws(() => credentials({ envFile: partial }), /Set CLOUDFLARE_API_TOKEN/);
    assert.throws(() => credentials({ envFile: join(dir, 'missing.env') }), /No file/);
  } finally {
    for (const [key, value] of [['CLOUDFLARE_ACCOUNT_ID', saved.id], ['CLOUDFLARE_API_TOKEN', saved.token]]) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test('finds other Access apps that decide before the guide\'s own app', () => {
  assert.equal(hostMatches('guide.acme.workers.dev', 'guide.acme.workers.dev'), true);
  assert.equal(hostMatches('*.acme.workers.dev/docs/*', 'guide.acme.workers.dev'), true);
  assert.equal(hostMatches('acme.workers.dev', 'guide.acme.workers.dev'), false);
  const apps = [
    { name: 'own', destinations: [{ type: 'worker', worker_id: 'w1' }] },
    { name: 'hostname', destinations: [{ type: 'public', uri: 'guide.acme.workers.dev' }] },
    { name: 'wildcard', domain: '*.acme.workers.dev' },
    { name: 'previews', destinations: [{ type: 'preview_worker', worker_id: 'w1' }] },
    { name: 'other worker', destinations: [{ type: 'worker', worker_id: 'w2' }] },
    { name: 'elsewhere', destinations: [{ type: 'public', uri: 'shop.acme.com' }] },
  ];
  assert.deepEqual(appsAhead(apps, 'w1', ['guide.acme.workers.dev']).map((a) => a.name), ['hostname', 'wildcard', 'previews']);
});

test('one public answer among private ones counts', async () => {
  const statuses = [302, 302, 200, 302];
  const fetchImpl = async () => {
    const status = statuses.shift();
    return { status, headers: { get: () => (status === 302 ? 'https://team.cloudflareaccess.com/cdn-cgi/access/login/x' : null) } };
  };
  assert.equal((await checkAddress('https://x.workers.dev/', { fetchImpl, rounds: 4, gap: 0 })).verdict, 'public');
  const always = async () => ({ status: 302, headers: { get: () => 'https://team.cloudflareaccess.com/cdn-cgi/access/login/x' } });
  assert.match((await checkAddress('https://x.workers.dev/', { fetchImpl: always, rounds: 3, gap: 0 })).how, /3 of 3 tries/);
});

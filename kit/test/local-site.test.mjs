import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { publicHosts, safeEnv } from '../lib/local-site.mjs';

test("finds the website's public domains in its config files", () => {
  const dir = mkdtempSync(join(tmpdir(), 'kit-hosts-'));
  try {
    writeFileSync(join(dir, 'wrangler.jsonc'), `{
      // the live site
      "vars": { "EMDASH_SITE_URL": "https://www.example.com" },
      "routes": [{ "pattern": "example.com", "custom_domain": true }, { "pattern": "*.example.org/*", "zone_name": "example.org" }],
    }`);
    writeFileSync(join(dir, 'astro.config.mjs'), "export default defineConfig({ site: 'https://docs.example.net', output: 'server' });");
    assert.deepEqual(publicHosts(dir).sort(), ['docs.example.net', 'example.com', 'example.org', 'www.example.com']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the local copy runs without Cloudflare, EmDash or database settings from the shell', () => {
  const saved = { ...process.env };
  Object.assign(process.env, { CLOUDFLARE_API_TOKEN: 't', CF_ACCOUNT_ID: 'a', EMDASH_TOKEN: 'e', DATABASE_URL: 'file:prod.db', NODE_ENV: 'production', KEEP_ME: '1' });
  try {
    const env = safeEnv({ forInstall: true });
    for (const k of ['CLOUDFLARE_API_TOKEN', 'CF_ACCOUNT_ID', 'EMDASH_TOKEN', 'DATABASE_URL', 'NODE_ENV']) assert.equal(env[k], undefined, k);
    assert.equal(env.KEEP_ME, '1');
    assert.equal(env.WRANGLER_SEND_METRICS, 'false');
  } finally {
    process.env = saved;
  }
});

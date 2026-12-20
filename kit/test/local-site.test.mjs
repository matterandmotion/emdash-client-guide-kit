import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { devLogTail, publicHosts, safeEnv } from '../lib/local-site.mjs';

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

test("finds the public domains in cloudflare.config.ts (EmDash 1.8's Cloudflare starters)", () => {
  const dir = mkdtempSync(join(tmpdir(), 'kit-hosts-'));
  try {
    writeFileSync(join(dir, 'cloudflare.config.ts'), `import { bindings, defineConfig, triggers } from "cf/config";
export default defineConfig({
  worker: {
    name: "my-site",
    domains: ["example.com", { hostname: "app.example.com", production: true, previews: false }],
    triggers: [triggers.fetch({ pattern: "shop.example.org/*", zone: "example.org" }), triggers.scheduled({ schedule: "* * * * *" })],
    env: { DB: bindings.d1({ name: "my-site" }), EMDASH_SITE_URL: "https://www.example.com" },
  },
});`);
    assert.deepEqual(publicHosts(dir).sort(), ['app.example.com', 'example.com', 'shop.example.org', 'www.example.com']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the local copy runs without Cloudflare, EmDash or database settings from the shell', () => {
  const saved = { ...process.env };
  Object.assign(process.env, { CLOUDFLARE_API_TOKEN: 't', CF_ACCOUNT_ID: 'a', EMDASH_TOKEN: 'e', DATABASE_URL: 'file:prod.db', NODE_ENV: 'production', KEEP_ME: '1', TZ: 'Asia/Tokyo' });
  try {
    const env = safeEnv({ forInstall: true });
    for (const k of ['CLOUDFLARE_API_TOKEN', 'CF_ACCOUNT_ID', 'EMDASH_TOKEN', 'DATABASE_URL', 'NODE_ENV']) assert.equal(env[k], undefined, k);
    assert.equal(env.KEEP_ME, '1');
    assert.equal(env.WRANGLER_SEND_METRICS, 'false');
    assert.equal(env.TZ, 'UTC', "the website's pages print dates in UTC, not the developer's zone");
  } finally {
    process.env = saved;
  }
});

test("a failed start shows the end of astro's dev log, without the stack trace", () => {
  const dir = mkdtempSync(join(tmpdir(), 'kit-devlog-'));
  try {
    const file = join(dir, 'dev.log');
    writeFileSync(file, [
      '[astro] Unable to load your Astro config',
      '',
      'Cannot find module ./missing.mjs',
      '  Location:',
      '    /site/node_modules/vite/dist/node/module-runner.js:1086:3',
      '  Stack trace:',
      '    at eval (/site/astro.config.mjs:116:7)',
      '    at async loadConfig (file:///site/node_modules/astro/dist/core/config/config.js:63:10)',
    ].join('\n'));
    assert.equal(devLogTail(8, file), '  [astro] Unable to load your Astro config\n  Cannot find module ./missing.mjs');
    assert.equal(devLogTail(8, join(dir, 'none.log')), '');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

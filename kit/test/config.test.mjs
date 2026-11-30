import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkConfig, KitError } from '../lib/config.mjs';

test('fills in the defaults and resolves the website repo', () => {
  const config = checkConfig({ title: 'Acme: Website Guide', site: { repo: '../acme' } }, '/guides/acme-guide');
  assert.equal(config.site.repo, '/guides/acme');
  assert.equal(config.site.ref, 'HEAD');
  assert.equal(config.site.port, 4340);
  assert.equal(config.language, 'en');
  assert.deepEqual(config.documented, { emdash: null, siteCommit: null });
});

test('keeps an absolute website repo path', () => {
  const config = checkConfig({ title: 'T', site: { repo: '/srv/acme', ref: 'main', port: 4400 } }, '/guides/x');
  assert.equal(config.site.repo, '/srv/acme');
  assert.equal(config.site.ref, 'main');
  assert.equal(config.site.port, 4400);
});

test('site.url is the live address, or left empty', () => {
  assert.equal(checkConfig({ title: 'T', site: { repo: 'r', url: 'https://www.example.com' } }, '/g').site.url, 'https://www.example.com');
  assert.equal(checkConfig({ title: 'T', site: { repo: 'r', url: '' } }, '/g').site.url, null);
  assert.throws(() => checkConfig({ title: 'T', site: { repo: 'r', url: 'example.com' } }, '/g'), /site.url/);
});

test('lists every problem at once', () => {
  assert.throws(
    () => checkConfig({ title: '', site: { port: 80 }, extra: true }),
    (err) => err instanceof KitError && /unknown setting "extra"/.test(err.message) && /"title"/.test(err.message) && /"site.repo"/.test(err.message) && /"site.port"/.test(err.message),
  );
});

test('the template config is valid', async () => {
  const { loadConfig } = await import('../lib/config.mjs');
  assert.doesNotThrow(() => loadConfig());
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parsePage, privacyProblems, resolveLink } from '../lib/built-site.mjs';
import { applies, checkCoverage, compareVersions, fieldsNotShown, requiredItems, syncCoverage } from '../lib/coverage.mjs';

const model = {
  collections: {
    projects: { label: 'Projects', supports: ['drafts', 'revisions'], fields: [{ slug: 'title' }, { slug: 'internal' }] },
    hidden: { label: 'Hidden', hidden: true, supports: [], fields: [] },
  },
  blockTypes: { faq: { label: 'FAQ', fields: [{ slug: 'q' }] } },
};
const profile = {
  emdash: '1.6.0', siteCommit: 'abc', authMode: 'passkey', languages: { all: ['de', 'en'] }, hiddenAdminAreas: ['menus'],
  plugins: [{ id: 'layout', adminPages: [{ path: '/', label: 'Layout' }] }],
  taxonomies: [{ name: 'category', label: 'Categories', collections: ['projects'] }, { name: 'tag', label: 'Tags', collections: [] }],
  menus: [], widgetAreas: [],
};

test('compares versions', () => {
  assert.equal(compareVersions('1.6.0', '1.5.9'), 1);
  assert.equal(compareVersions('1.10.0', '1.9.0'), 1);
  assert.equal(compareVersions('1.6', '1.6.0'), 0);
  assert.equal(compareVersions('1.5.0-beta.1', '1.5.0'), 0);
});

test('checklist conditions follow the site', () => {
  const site = { model, profile };
  assert.equal(applies({ appliesIf: { multilingual: true } }, site), true);
  assert.equal(applies({ appliesIf: { adminArea: 'menus' } }, site), false, 'menus are hidden');
  assert.equal(applies({ appliesIf: { collectionSupports: 'revisions' } }, site), true);
  assert.equal(applies({ appliesIf: { collectionSupports: 'seo' } }, site), false);
  assert.equal(applies({ appliesIf: { has: 'taxonomies' } }, site), true);
  assert.equal(applies({ appliesIf: { fieldKind: 'image' } }, { model: { collections: { a: { fields: [{ kind: 'repeater', fields: [{ kind: 'image' }] }] } } }, profile }), true, 'kinds inside list rows count');
  assert.equal(applies({ appliesIf: { fieldKind: 'portableText' } }, site), false);
  assert.equal(applies({ appliesIf: { adminLanguageChoice: true } }, site), true, 'no admin.locales: every language');
  assert.equal(applies({ appliesIf: { adminLanguageChoice: true } }, { model, profile: { ...profile, adminLanguages: ['en'] } }), false);
  assert.equal(applies({ since: '1.7.0' }, site), false, 'newer than the site');
  assert.equal(applies({ until: '1.6.0' }, site), false, 'gone in this version');
  assert.throws(() => applies({ id: 'x', appliesIf: { nonsense: 1 } }, site), /unknown appliesIf/);
});

test("required items: checklist items that apply, then the site's own parts", () => {
  const checklist = { items: [{ id: 'translations', title: 'T', appliesIf: { multilingual: true } }, { id: 'menus', title: 'M', appliesIf: { adminArea: 'menus' } }] };
  const ids = requiredItems({ checklist, model, profile }).map((i) => i.id);
  assert.deepEqual(ids, ['translations', 'collection:projects', 'block:faq', 'plugin-page:layout', 'taxonomy:category']);
});

test('syncs and checks coverage', () => {
  const required = [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }, { id: 'c', title: 'C' }, { id: 'd', title: 'D' }];
  const { coverage, added, stale } = syncCoverage({ items: { a: { status: 'documented', where: '/start/#ok' }, old: { status: 'todo' } } }, required);
  assert.deepEqual(added, ['b', 'c', 'd']);
  assert.deepEqual(stale, ['old']);
  coverage.items.b = { status: 'not-applicable' };
  coverage.items.c = { status: 'documented', where: '/start/#gone' };
  const resolve = (href) => (href.endsWith('#ok') ? null : 'no heading or anchor');
  const { errors, warnings } = checkCoverage({ coverage, required, resolve });
  assert.ok(errors.some((e) => e.startsWith('b: not-applicable needs a "reason"')));
  assert.ok(errors.some((e) => e.startsWith('c: /start/#gone')));
  assert.ok(errors.some((e) => e.startsWith('d: still to do')));
  assert.ok(!errors.some((e) => e.startsWith('a:')));
  assert.ok(warnings.some((w) => w.startsWith('old:')));
});

test('fields of documented collections must be shown or excused', () => {
  const coverage = { items: { 'collection:projects': { status: 'documented' }, 'block:faq': { status: 'not-applicable' } }, fields: { 'projects.internal': 'never shown on the site' } };
  assert.deepEqual(fieldsNotShown({ model, coverage, shown: new Set() }), ['projects.title']);
  assert.deepEqual(fieldsNotShown({ model, coverage, shown: new Set(['projects.title']) }), []);
});

test('reads field tables, screenshots, anchors and text from a built page', () => {
  const html = `<html><body><main><h2 id="publish">Publish</h2><a href="/start/#publish">x</a>
    <table class="kit-fields" data-collection="projects"><tbody><tr data-field="title"><td>Project name</td></tr></tbody></table>
    <table class="kit-fields" data-collection="projects" data-rows="gallery"><tr data-field="image"></tr></table>
    <img src="/a.webp" class="kit-screen" data-screen="home/page" alt="x"><div class="kit-screen-missing" role="img" data-screen="home/later"></div>
    <p>Write to office@client.de or jane@example.com. Token ec_pat_abcdefghijkl. Open http://localhost:4381/admin</p>
    <script>const hidden = "secret@client.de";</script></main></body></html>`;
  const page = parsePage(html);
  assert.ok(page.ids.has('publish'));
  assert.deepEqual(page.tables.map((t) => [t.collection, t.rows, t.fields]), [['projects', null, ['title']], ['projects', 'gallery', ['image']]]);
  assert.deepEqual(page.screens, [{ name: 'home/page', missing: false }, { name: 'home/later', missing: true }]);
  const pages = new Map([['/start/', page]]);
  assert.equal(resolveLink(pages, '/start/#publish'), null);
  assert.equal(resolveLink(pages, '/start#publish'), null);
  assert.match(resolveLink(pages, '/start/#nope'), /no heading/);
  assert.equal(resolveLink(pages, '/nowhere/'), 'no such page');
  assert.equal(resolveLink(pages, 'https://example.com/x'), null);
  assert.equal(resolveLink(pages, '#publish', '/start/'), null);
  const problems = privacyProblems(pages, []);
  assert.ok(problems.some((p) => p.includes('office@client.de')));
  assert.ok(!problems.some((p) => p.includes('jane@example.com')), 'example.com is always fine');
  assert.ok(!problems.some((p) => p.includes('secret@client.de')), 'script contents are not page text');
  assert.ok(problems.some((p) => p.includes('EmDash API token')));
  assert.ok(problems.some((p) => p.includes('local address')));
  assert.ok(!privacyProblems(pages, ['office@client.de']).some((p) => p.includes('office@client.de')));
});

test("the kit's checklist is well formed", () => {
  const list = JSON.parse(readFileSync(new URL('../checklist/emdash-admin.json', import.meta.url), 'utf8'));
  const ids = new Set();
  for (const item of list.items) {
    assert.match(item.id, /^[a-z0-9-]+$/, item.id);
    assert.ok(!ids.has(item.id), `duplicate ${item.id}`);
    ids.add(item.id);
    assert.ok(item.title && item.area && Array.isArray(item.cover) && item.cover.length, item.id);
    for (const c of item.changes ?? []) assert.match(c.version, /^\d+\.\d+\.\d+$/, `${item.id}: ${c.version}`);
    const versions = (item.changes ?? []).map((c) => c.version);
    assert.deepEqual(versions, [...versions].sort((a, b) => compareVersions(b, a)), `${item.id}: changes newest first`);
    assert.doesNotThrow(() => applies(item, { model, profile }), item.id);
  }
});

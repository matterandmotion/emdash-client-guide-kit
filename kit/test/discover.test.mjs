import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildModel, buildProfile, compareDiscoveries, normalizeField } from '../lib/discover.mjs';
import { kindWords } from '../lib/field-kinds.mjs';

test('normalizes a 1.6 manifest field with rows', () => {
  const f = normalizeField('gallery', {
    kind: 'repeater', label: 'Image sequence', required: false, translatable: false, type: 'repeater',
    validation: { subFields: [{ slug: 'image', type: 'image', label: 'Image', required: true }, { slug: 'caption', type: 'text', label: 'Caption' }], maxItems: 20 },
  });
  assert.deepEqual(f, {
    slug: 'gallery', label: 'Image sequence', kind: 'repeater', required: false, translatable: false, maxItems: 20,
    fields: [{ slug: 'image', label: 'Image', kind: 'image', required: true }, { slug: 'caption', label: 'Caption', kind: 'text', required: false }],
  });
});

test('notes the fields that offer a dark mode variant (images, rows, and rich text from 1.8)', () => {
  assert.equal(normalizeField('logo', { kind: 'image', label: 'Logo', options: { darkVariant: true } }).darkVariant, true);
  assert.equal(normalizeField('body', { kind: 'portableText', label: 'Body', options: { darkVariant: true } }).darkVariant, true);
  const rows = normalizeField('logos', { kind: 'repeater', label: 'Logos', validation: { subFields: [{ slug: 'logo', type: 'image', label: 'Logo', darkVariant: true }] } });
  assert.equal(rows.fields[0].darkVariant, true);
  assert.equal(normalizeField('photo', { kind: 'image', label: 'Photo' }).darkVariant, undefined);
});

test('normalizes 1.3 choices with labels, and plain choices', () => {
  const labelled = normalizeField('robots', { kind: 'select', label: 'Robots', options: [{ value: 'index, follow', label: 'Index, follow' }], validation: { options: ['index, follow'] } });
  assert.deepEqual(labelled.options, [{ value: 'index, follow', label: 'Index, follow' }]);
  const plain = normalizeField('size', { kind: 'select', label: 'Size', validation: { options: ['S', 'M'] } });
  assert.deepEqual(plain.options, [{ value: 'S', label: 'S' }, { value: 'M', label: 'M' }]);
});

test('normalizes references, numbers and blocks', () => {
  const ref = normalizeField('category', { kind: 'reference', label: 'Category', required: true, validation: { targetCollection: 'blog_categories', multiple: true } });
  assert.equal(ref.target, 'blog_categories');
  assert.equal(kindWords(ref), 'Links to entries');
  assert.equal(kindWords(normalizeField('n', { kind: 'number', label: 'N', integer: true })), 'Whole number');
  assert.deepEqual(normalizeField('body', { kind: 'blocks', label: 'Body', blockTypes: ['faq_item'], validation: { allowedTypes: ['faq_item', 'cta'] } }).blockTypes, ['faq_item', 'cta']);
});

test('builds the model from the manifest, the collection list and block types', () => {
  const model = buildModel({
    manifest: { collections: { faqs: { label: 'FAQs', labelSingular: 'FAQ', supports: ['drafts'], fields: { question: { kind: 'string', label: 'Question', required: true } } } } },
    collections: [{ slug: 'faqs', description: 'Questions on the home page.', group: 'Home' }],
    blockTypes: [{ slug: 'faq_item', label: 'FAQ item', currentVersion: 2, versions: [{ version: 1, fields: [] }, { version: 2, fields: [{ slug: 'q', label: 'Q', type: 'string' }] }] }],
  });
  assert.equal(model.collections.faqs.description, 'Questions on the home page.');
  assert.equal(model.collections.faqs.group, 'Home');
  assert.deepEqual(model.blockTypes.faq_item.fields.map((f) => f.slug), ['q'], "the current version's fields");
});

test('the profile keeps no people, and reads languages from either version', () => {
  const base = { emdash: '1.3.0', commit: 'abc', taxonomies: [], menus: [], widgetAreas: [], sections: [], redirects: [{}, {}], settings: { title: 'Site' } };
  const old = buildProfile({ ...base, manifest: { collections: {}, plugins: {}, contentLocale: { defaultLocale: 'en', implicit: true }, admin: { locales: ['en'] } } });
  assert.equal(old.languages, null);
  assert.equal(old.redirects, 2);
  const multi = buildProfile({
    ...base,
    manifest: {
      collections: {}, authMode: 'passkey', i18n: { defaultLocale: 'de', locales: ['de', 'en'], prefixDefaultLocale: false },
      admin: { hiddenNavItems: ['menus'] }, plugins: { 'layout-editor': { enabled: true, adminPages: [{ path: '/', label: 'Layout' }] } },
    },
  });
  assert.deepEqual(multi.languages, { default: 'de', all: ['de', 'en'], prefixDefault: false });
  assert.deepEqual(multi.plugins[0].adminPages, [{ path: '/', label: 'Layout' }]);
  assert.deepEqual(multi.hiddenAdminAreas, ['menus']);
  assert.ok(!JSON.stringify(multi).includes('@'), 'no email addresses');
});

test('lists what changed between two discoveries', () => {
  const model = (fields, extra = {}) => ({ collections: { projects: { label: 'Projects', fields }, ...extra }, blockTypes: {} });
  const profile = (over = {}) => ({ emdash: '1.5.0', siteCommit: 'a', plugins: [], hiddenAdminAreas: [], languages: null, authMode: 'passkey', taxonomies: [], menus: [], widgetAreas: [], ...over });
  const before = { model: model([{ slug: 'title', label: 'Title', kind: 'string', required: true }, { slug: 'old', label: 'Old', kind: 'string' }]), profile: profile() };
  const after = {
    model: model([{ slug: 'title', label: 'Project name', kind: 'string', required: true }, { slug: 'year', label: 'Year', kind: 'number' }], { news: { label: 'News', fields: [] } }),
    profile: profile({ emdash: '1.6.0', siteCommit: 'b', plugins: [{ id: 'layout', adminPages: [{ path: '/', label: 'Layout' }] }] }),
  };
  const lines = compareDiscoveries(before, after);
  for (const expected of [
    '~ EmDash 1.5.0 → 1.6.0',
    '+ field projects.year ("Year")',
    '- field projects.old ("Old")',
    '~ field projects.title: label "Title" → "Project name"',
    '+ collection news ("News", 0 fields)',
    '+ plugin admin page layout: "Layout"',
    '+ plugin layout',
  ]) assert.ok(lines.includes(expected), `missing: ${expected}\n${lines.join('\n')}`);
  assert.deepEqual(compareDiscoveries({ model: null, profile: null }, after), [], 'a first discovery has nothing to compare');
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contentOnly, danglingRefs, mediaRefs, personalData, pickContent, safeFilename, storageKeyOf } from '../lib/sample.mjs';

const content = {
  categories: [
    { id: 'categories:a', slug: 'a', status: 'published', data: { name: 'A' } },
    { id: 'categories:b', slug: 'b', status: 'published', data: { name: 'B' } },
    { id: 'categories:c', slug: 'c', status: 'published', data: { name: 'C' } },
  ],
  posts: [
    { id: 'posts:1', slug: '1', status: 'published', locale: 'en', data: { category: '$ref:categories:c' } },
    { id: 'posts:1:de', slug: '1', status: 'published', locale: 'de', translationOf: 'posts:1', data: { category: '$ref:categories:c' } },
    { id: 'posts:2', slug: '2', status: 'draft', locale: 'en', data: {} },
    { id: 'posts:2:de', slug: '2', status: 'published', locale: 'de', translationOf: 'posts:2', data: {} },
    { id: 'posts:3', slug: '3', status: 'published', locale: 'en', data: { related: ['$ref:posts:4'] } },
    { id: 'posts:4', slug: '4', status: 'published', locale: 'en', data: {} },
  ],
};

test('keeps published entries and drops drafts', () => {
  const { content: out, drafts } = pickContent(content);
  assert.equal(drafts, 1);
  assert.ok(!out.posts.some((e) => e.id === 'posts:2'));
  const orphan = out.posts.find((e) => e.id === 'posts:2:de');
  assert.ok(orphan, 'a published translation of a draft is kept');
  assert.equal(orphan.translationOf, undefined, '…without a link to the dropped draft');
  assert.deepEqual(danglingRefs(out), []);
});

test('a limit keeps translations and everything kept entries point at', () => {
  const { content: out, limited, added } = pickContent(content, { limit: 1 });
  assert.deepEqual(out.categories.map((e) => e.id), ['categories:a', 'categories:c'], 'c is kept because post 1 points at it');
  assert.deepEqual(out.posts.map((e) => e.id), ['posts:1', 'posts:1:de']);
  assert.ok(limited > 0);
  assert.equal(added, 1);
  assert.deepEqual(danglingRefs(out), []);
});

test('references are followed through chains', () => {
  const chain = {
    posts: [
      { id: 'p3', status: 'published', data: { next: '$ref:p4' } },
      { id: 'p4', status: 'published', data: { next: '$ref:p5' } },
      { id: 'p5', status: 'published', data: {} },
    ],
  };
  assert.deepEqual(pickContent(chain, { limit: 1 }).content.posts.map((e) => e.id), ['p3', 'p4', 'p5']);
});

test('only content keys go into a sample, without byline emails or empty taxonomies', () => {
  const exported = {
    $schema: 's', version: '1', collections: [{ slug: 'x' }], blockTypes: [], content: { x: [] },
    bylines: [{ slug: 'jo', displayName: 'Jo', email: 'jo@example.com' }],
    taxonomies: [{ name: 'tag', terms: [] }, { name: 'category', terms: [{ slug: 'a' }] }], menus: [], settings: { title: 'T' },
  };
  const out = contentOnly(exported);
  assert.deepEqual(Object.keys(out), ['$schema', 'version', 'content', 'bylines', 'taxonomies', 'settings']);
  assert.equal(out.bylines[0].email, undefined);
  assert.deepEqual(out.taxonomies.map((t) => t.name), ['category']);
});

test('finds media references and their storage keys', () => {
  const seed = { content: { x: [{ data: { hero: { $media: { url: '/_emdash/api/media/file/01ABC.jpg', filename: 'Hero shot.jpg' } }, list: [{ img: { $media: { url: 'https://cdn.example.com/a.png' } } }] } }] } };
  const refs = mediaRefs(seed);
  assert.equal(refs.length, 2);
  assert.equal(storageKeyOf(refs[0].url), '01ABC.jpg');
  assert.equal(storageKeyOf(refs[1].url), null);
  assert.equal(safeFilename('Hero shot.jpg', 'x'), 'Hero-shot.jpg');
  assert.equal(safeFilename('../..', 'fallback.jpg'), 'fallback.jpg');
  assert.equal(safeFilename('Grüne Wiese.jpg', 'x'), 'Grune-Wiese.jpg');
});

test('flags emails and phone numbers for review', () => {
  const found = personalData({ content: { people: [{ data: { bio: 'Write to jane@example.com or call +49 30 1234 5678.' } }] } });
  assert.deepEqual(found.map((f) => [f.kind, f.value]), [['email', 'jane@example.com'], ['phone', '+49 30 1234 5678']]);
  assert.equal(found[0].path, 'content.people[0].data.bio');
});

test('collections that look like people\'s data are recognised by whole words', async () => {
  const { looksLikePeopleData } = await import('../lib/sample.mjs');
  for (const [slug, label] of [['contact_submissions', 'Contact Submissions'], ['free_trial_submissions', 'Free Trial Submissions'], ['orders', 'Orders'], ['x', 'Booking requests'], ['enquiries', '']]) {
    assert.equal(looksLikePeopleData(slug, label), true, slug);
  }
  for (const [slug, label] of [['page_contact', 'Page — Contact'], ['team_members', 'Team'], ['services', 'Services'], ['page_free_trial', 'Page — Free trial'], ['testimonials', 'Testimonials'], ['clients', 'Our clients'], ['reviews', 'About — Customer reviews']]) {
    assert.equal(looksLikePeopleData(slug, label), false, slug);
  }
});

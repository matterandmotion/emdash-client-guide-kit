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

// emdash-cms/emdash#5267: once export-seed links terms itself, it may pick another anchor than
// the database's. Adding the kit's link too would make the pair point at each other.
test('leaves terms alone when the export already links their translation group', async () => {
  const { linkTermTranslations } = await import('../lib/sample.mjs');
  const taxonomies = [
    { name: 'category', locale: 'de', terms: [{ id: 'term:category:nachrichten:de', slug: 'nachrichten', label: 'Nachrichten', locale: 'de' }] },
    { name: 'category', locale: 'en', terms: [{ id: 'term:category:news:en', slug: 'news', label: 'News', locale: 'en', translationOf: 'term:category:nachrichten:de' }] },
  ];
  const dbTerms = [
    { taxonomy: 'category', id: 'A', slug: 'news', locale: 'en', group: 'A' },
    { taxonomy: 'category', id: 'B', slug: 'nachrichten', locale: 'de', group: 'A' },
  ];
  assert.equal(linkTermTranslations(taxonomies, dbTerms), 0);
  assert.equal(taxonomies[0].terms[0].translationOf, undefined, 'no link back to the term that links here');
  assert.equal(taxonomies[1].terms[0].translationOf, 'term:category:nachrichten:de');
});

test('links translated terms the way the database groups them', async () => {
  const { linkTermTranslations } = await import('../lib/sample.mjs');
  const taxonomies = [
    { name: 'category', locale: 'en', terms: [{ slug: 'news', label: 'News' }, { slug: 'campus', label: 'Campus' }] },
    { name: 'category', locale: 'de', terms: [{ slug: 'nachrichten', label: 'Nachrichten' }, { slug: 'nur-de', label: 'Nur DE' }] },
  ];
  const dbTerms = [
    { taxonomy: 'category', id: 'A', slug: 'news', locale: 'en', group: 'A' },
    { taxonomy: 'category', id: 'B', slug: 'nachrichten', locale: 'de', group: 'A' },
    { taxonomy: 'category', id: 'C', slug: 'campus', locale: 'en', group: 'C' },
    { taxonomy: 'category', id: 'D', slug: 'nur-de', locale: 'de', group: 'D' },
  ];
  assert.equal(linkTermTranslations(taxonomies, dbTerms), 1);
  assert.equal(taxonomies[1].terms[0].id, 'term:category:nachrichten:de');
  assert.equal(taxonomies[1].terms[0].translationOf, 'term:category:news:en');
  assert.equal(taxonomies[1].terms[1].translationOf, undefined);
  assert.equal(taxonomies[0].terms[0].translationOf, undefined, 'the source term links to nothing');
});

test('stored entry IDs become $ref: and term IDs are reported', async () => {
  const { rewriteStoredIds } = await import('../lib/sample.mjs');
  const content = {
    projects: [
      { id: 'projects:school:de', slug: 'school', locale: 'de', data: { title: 'School' } },
      { id: 'projects:school:en', slug: 'school', locale: 'en', translationOf: 'projects:school:de', data: { title: 'School' } },
    ],
    project_lists: [{ id: 'list-all', data: { items: [{ project: '01SCHOOLDE', column: '2' }], category: '01TERMGROUP', note: 'not an id' } }],
  };
  const ids = {
    entries: [
      { collection: 'projects', id: '01SCHOOLDE', slug: 'school', locale: 'de', group: '01SCHOOLDE' },
      { collection: 'projects', id: '01SCHOOLEN', slug: 'school', locale: 'en', group: '01SCHOOLDE' },
      { collection: 'project_lists', id: 'list-all', slug: null, locale: 'de', group: 'list-all' },
    ],
    terms: [{ taxonomy: 'category', id: '01TERMGROUP', slug: 'campus', locale: 'de', group: '01TERMGROUP' }],
  };
  const { rewritten, termRefs } = rewriteStoredIds(content, ids);
  assert.equal(rewritten, 1);
  assert.equal(content.project_lists[0].data.items[0].project, '$ref:projects:school:de');
  assert.deepEqual(termRefs, { '01TERMGROUP': { taxonomy: 'category', slug: 'campus', locale: 'de' } });
  assert.equal(content.project_lists[0].data.note, 'not an id');
});

test('flags test-like entries and redirects for review', async () => {
  const { reviewHints } = await import('../lib/sample.mjs');
  const hints = reviewHints({
    content: { archive: [{ slug: 'example-garden', data: { title: 'Example – Garden' } }, { slug: 'riverside-park', data: { title: 'Riverside Park' } }] },
    redirects: [{ source: '/archive/test-entry', destination: '/archive/example' }],
  });
  assert.equal(hints.length, 2);
  assert.match(hints[0], /Example/);
  assert.match(hints[1], /^redirects:/);
});

test('a stored ID whose entry was left out keeps its old value', async () => {
  const { restoreDroppedIds } = await import('../lib/sample.mjs');
  const content = { lists: [{ id: 'l', data: { items: [{ project: '$ref:projects:kept' }, { project: '$ref:projects:draft' }], link: '$ref:projects:draft-ref-field' } }], projects: [{ id: 'projects:kept', data: {} }] };
  const restored = restoreDroppedIds(content, { 'projects:kept': '01KEPT', 'projects:draft': '01DRAFT' });
  assert.equal(restored, 1);
  assert.equal(content.lists[0].data.items[0].project, '$ref:projects:kept');
  assert.equal(content.lists[0].data.items[1].project, '01DRAFT');
  assert.equal(content.lists[0].data.link, '$ref:projects:draft-ref-field', 'real references stay (and are reported as dangling)');
});

test('images that export-seed leaves as stored values become $media', async () => {
  const { restoreStoredMedia, mediaRefs } = await import('../lib/sample.mjs');
  const stored = (id, alt) => ({ provider: 'local', id, ...(alt ? { alt } : {}), mimeType: 'image/jpeg', filename: `${id}.jpg`, meta: { storageKey: `${id}.jpg` } });
  const asset = (id) => ({ _type: 'reference', _ref: id, url: `/_emdash/api/media/file/${id}.jpg`, provider: 'local' });
  const content = {
    pages: [
      {
        id: 'pages:home',
        data: {
          hero: { $media: { url: '/_emdash/api/media/file/H.jpg', filename: 'h.jpg' } },
          content: [
            { _type: 'hero', image: stored('M1', 'Atrium from below') },
            { _type: 'text', body: [{ _type: 'block', children: [] }, { _type: 'image', _key: 'i1', asset: asset('M2'), alt: 'Roof' }] },
            { _type: 'gallery', images: [{ _type: 'image', _key: 'g1', asset: asset('M1') }, { _key: 'g2', asset: { id: 'M2' } }] },
            { _type: 'hero', image: stored('GONE') },
            { _type: 'cta', link: { id: 'not-media', label: 'Contact' } },
          ],
        },
      },
    ],
  };
  const rows = [
    { id: 'M1', storageKey: 'M1.jpg', filename: 'atrium.jpg', alt: 'Library alt', caption: null },
    { id: 'M2', storageKey: 'M2.jpg', filename: 'roof.jpg', alt: null, caption: 'Library caption' },
  ];
  assert.deepEqual(restoreStoredMedia(content, rows), { restored: 4, unknown: 1 });
  const [hero, text, gallery, gone, cta] = content.pages[0].data.content;
  assert.deepEqual(hero.image, { $media: { url: '/_emdash/api/media/file/M1.jpg', filename: 'atrium.jpg', alt: 'Atrium from below' } }, "the value's own alt wins");
  assert.deepEqual(text.body[1], { _type: 'image', _key: 'i1', asset: { $media: { url: '/_emdash/api/media/file/M2.jpg', filename: 'roof.jpg', caption: 'Library caption' } }, alt: 'Roof' });
  assert.equal(gallery.images[0].asset.$media.filename, 'atrium.jpg');
  assert.equal(gallery.images[1].asset.$media.filename, 'roof.jpg', 'gallery images without _type too');
  assert.equal(gone.image.id, 'GONE', 'a value naming no media item is left as it is');
  assert.deepEqual(cta.link, { id: 'not-media', label: 'Contact' });
  assert.deepEqual(content.pages[0].data.hero, { $media: { url: '/_emdash/api/media/file/H.jpg', filename: 'h.jpg' } });
  assert.equal(mediaRefs({ content }).length, 5, 'step 4 now finds them');
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PENDING_MEDIA, extractFileMedia, mergeSeeds } from '../lib/seed.mjs';

const site = {
  version: '1',
  collections: [{ slug: 'projects', label: 'Projects', fields: [{ slug: 'title', type: 'string' }] }],
  taxonomies: [
    { name: 'category', label: 'Categories', locale: 'en', collections: ['projects'], terms: [{ slug: 'old', label: 'Old' }] },
    { name: 'category', label: 'Kategorien', locale: 'de', collections: ['projects'], terms: [] },
  ],
  menus: [{ name: 'main', items: [{ label: 'Home' }] }, { name: 'footer', items: [] }],
  settings: { title: 'Site', tagline: 'Old tagline' },
  content: { projects: [{ id: 'a', slug: 'a', data: { title: 'From the site seed' } }] },
};

test('without a sample, the website seed is used as it is', () => {
  assert.deepEqual(mergeSeeds(site, null), site);
  assert.equal(mergeSeeds(null, null), null);
});

test('the sample supplies content; the website seed keeps the model', () => {
  const sample = {
    content: { projects: [{ id: 'b', slug: 'b', data: { title: 'From the sample' } }] },
    taxonomies: [
      { name: 'category', label: 'Ignored label', locale: 'en', terms: [{ slug: 'new', label: 'New' }] },
      { name: 'tag', label: 'Tags', locale: 'en', terms: [{ slug: 't', label: 'T' }] },
    ],
    menus: [{ name: 'main', items: [{ label: 'Start' }] }],
    settings: { tagline: 'New tagline' },
  };
  const merged = mergeSeeds(site, sample);
  assert.deepEqual(merged.collections, site.collections);
  assert.deepEqual(merged.content, sample.content);
  const en = merged.taxonomies.find((t) => t.name === 'category' && t.locale === 'en');
  assert.equal(en.label, 'Categories', "the website's definition stays");
  assert.deepEqual(en.terms, [{ slug: 'new', label: 'New' }], "the sample's terms replace the website's");
  assert.ok(merged.taxonomies.find((t) => t.name === 'tag'), 'a taxonomy only the sample has is added');
  assert.deepEqual(merged.menus.map((m) => [m.name, m.items[0]?.label]), [['main', 'Start'], ['footer', undefined]]);
  assert.deepEqual(merged.settings, { title: 'Site', tagline: 'New tagline' });
  assert.equal(site.content.projects[0].data.title, 'From the site seed', 'the inputs are not changed');
});

test("the sample's collections follow the website seed's order", () => {
  const siteSeed = {
    collections: [{ slug: 'posts' }, { slug: 'authors' }, { slug: 'pages' }],
    content: { categories: [], authors: [], posts: [] },
  };
  const merged = mergeSeeds(siteSeed, { content: { extra: [], posts: [], pages: [], categories: [] } });
  assert.deepEqual(Object.keys(merged.content), ['categories', 'posts', 'pages', 'extra']);
});

test('a sample may not carry model keys', () => {
  assert.throws(() => mergeSeeds(site, { collections: [] }), /only holds content/);
});

test('a sample needs a website seed', () => {
  assert.throws(() => mergeSeeds(null, { content: {} }), /no seed file/);
});

test('file media in content are taken out with their place; URL media stay', () => {
  const seed = {
    content: {
      projects: [
        {
          id: 'p1',
          slug: 'p1',
          locale: 'de',
          data: {
            hero: { $media: { file: 'media/a/hero.jpg', alt: 'A hero', filename: 'hero.jpg' } },
            gallery: [{ image: { $media: { file: 'media/b/one.jpg' } }, caption: 'One' }],
            remote: { $media: { url: 'https://example.com/x.jpg' } },
          },
        },
        { id: 'p2', data: { title: 'No media' } },
      ],
    },
    settings: { logo: { $media: { file: 'media/logo.svg' } } },
  };
  const { seed: out, media, skipped } = extractFileMedia(seed, '/guide/sample');
  // a required image can't be null from EmDash 1.8: a stand-in until the media phase writes the file
  assert.deepEqual(out.content.projects[0].data.hero, PENDING_MEDIA);
  assert.deepEqual(out.content.projects[0].data.gallery[0].image, PENDING_MEDIA);
  assert.equal(out.content.projects[0].data.gallery[0].caption, 'One');
  assert.deepEqual(out.content.projects[0].data.remote, { $media: { url: 'https://example.com/x.jpg' } });
  assert.deepEqual(
    media.map((m) => [m.collection, m.entry.id, m.entry.locale, m.path.join('.'), m.file, m.alt ?? null]),
    [
      ['projects', 'p1', 'de', 'hero', '/guide/sample/media/a/hero.jpg', 'A hero'],
      ['projects', 'p1', 'de', 'gallery.0.image', '/guide/sample/media/b/one.jpg', null],
    ],
  );
  assert.deepEqual(skipped, ['settings.logo: media/logo.svg']);
  assert.equal(out.settings.logo, null);
  assert.ok(seed.content.projects[0].data.hero.$media, 'the input is not changed');
});

test('rich-text and gallery images keep an empty reference and are marked asset', () => {
  const file = (name) => ({ $media: { file: `media/${name}` } });
  const seed = {
    content: {
      posts: [
        {
          id: 'p1',
          data: {
            body: [{ _type: 'image', _key: 'i1', asset: file('a.jpg'), alt: 'A' }],
            gallery: { _type: 'gallery', images: [{ _key: 'g1', asset: file('b.jpg') }] },
            cover: file('c.jpg'),
          },
        },
      ],
    },
  };
  const { seed: out, media } = extractFileMedia(seed, '/guide/sample');
  assert.deepEqual(out.content.posts[0].data.body[0], { _type: 'image', _key: 'i1', asset: { _type: 'reference', _ref: '' }, alt: 'A' });
  assert.deepEqual(out.content.posts[0].data.gallery.images[0].asset, { _type: 'reference', _ref: '' });
  assert.deepEqual(out.content.posts[0].data.cover, PENDING_MEDIA);
  assert.deepEqual(media.map((m) => [m.path.join('.'), m.asset ?? false]), [
    ['body.0.asset', true],
    ['gallery.images.0.asset', true],
    ['cover', false],
  ]);
});

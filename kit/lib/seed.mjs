/**
 * Builds the local copy's seed: the website's own seed (its model and structure) combined with the
 * guide's sample seed (content for screenshots), in EmDash's seed format.
 *
 * Media files referenced as `{ "$media": { "file": ... } }` in content couldn't be loaded where the
 * site runs in workerd before EmDash 1.7.1 (https://github.com/emdash-cms/emdash/issues/5269), so
 * they're taken out of the seed here and loaded afterwards through the site's API
 * (kit/lib/media-phase.mjs). That works the same on every version, and keeps the files out of the
 * dev server's bundle, where EmDash 1.7.1 and later embed them on Cloudflare. `$media.url` references are
 * left to EmDash, which downloads public URLs itself.
 */
import { createHash } from 'node:crypto';
import { statSync } from 'node:fs';
import { resolve } from 'node:path';

/** Seed keys that hold content rather than the model; a sample seed may carry these. */
export const CONTENT_KEYS = ['content', 'bylines', 'taxonomies', 'menus', 'widgetAreas', 'sections', 'redirects', 'settings'];

const clone = (value) => structuredClone(value);

/** Replaces items of `base` with same-identity items of `extra` and appends the rest. */
function mergeList(base = [], extra = [], identity) {
  const out = base.map(clone);
  for (const item of extra) {
    const i = out.findIndex((b) => identity(b) === identity(item));
    if (i >= 0) out[i] = clone(item);
    else out.push(clone(item));
  }
  return out;
}

/**
 * Puts the sample's collections in the order the website's seed uses (its content, then its
 * collections), the rest after. EmDash applies content collection by collection, and an entry's
 * references can only point at entries made before it, so the website's own order is the one
 * known to work.
 */
export function orderContent(content, site) {
  const order = [...Object.keys(site.content ?? {}), ...(site.collections ?? []).map((c) => c.slug)];
  const rank = (slug) => {
    const i = order.indexOf(slug);
    return i < 0 ? order.length : i;
  };
  const slugs = Object.keys(content).sort((a, b) => rank(a) - rank(b));
  return Object.fromEntries(slugs.map((slug) => [slug, clone(content[slug])]));
}

/**
 * Combines the website's seed with the guide's sample seed. The website's seed always supplies
 * the model (collections, fields, block types, relations); the sample supplies content.
 *
 * - content and bylines: the sample's replace the website's as a whole.
 * - taxonomies: the website's definitions are kept; the sample's terms replace theirs (matched by
 *   name and locale). Taxonomies only the sample has are added.
 * - menus, widget areas, sections, redirects: the sample's replace the website's with the same
 *   name (or source), the rest are kept.
 * - settings: the sample's values win.
 *
 * @param {object | null} site the website's seed (null: the site has none)
 * @param {object | null} sample the guide's sample seed (null: none)
 */
export function mergeSeeds(site, sample) {
  if (!sample) return site ? clone(site) : null;
  if (!site) throw new Error("The guide has a sample seed but the website has no seed file: the sample's content needs the website's model.");
  for (const key of Object.keys(sample)) {
    if (!['$schema', 'version', 'meta', ...CONTENT_KEYS].includes(key)) {
      throw new Error(`The sample seed has "${key}". A sample seed only holds content (${CONTENT_KEYS.join(', ')}); the model always comes from the website's seed.`);
    }
  }
  const out = clone(site);
  if (sample.content) out.content = orderContent(sample.content, site);
  if (sample.bylines) out.bylines = clone(sample.bylines);
  if (sample.taxonomies) {
    const key = (t) => `${t.name}\u0000${t.locale ?? ''}`;
    const taxonomies = (out.taxonomies ?? []).map(clone);
    for (const t of sample.taxonomies) {
      const existing = taxonomies.find((b) => key(b) === key(t));
      if (existing) existing.terms = clone(t.terms ?? []);
      else taxonomies.push(clone(t));
    }
    out.taxonomies = taxonomies;
  }
  if (sample.menus) out.menus = mergeList(out.menus, sample.menus, (m) => `${m.name}\u0000${m.locale ?? ''}`);
  if (sample.widgetAreas) out.widgetAreas = mergeList(out.widgetAreas, sample.widgetAreas, (w) => w.name);
  if (sample.sections) out.sections = mergeList(out.sections, sample.sections, (s) => s.slug);
  if (sample.redirects) out.redirects = mergeList(out.redirects, sample.redirects, (r) => r.source);
  if (sample.settings) out.settings = { ...(out.settings ?? {}), ...clone(sample.settings) };
  return out;
}

/**
 * What an image or file field holds until the media phase writes the uploaded file's value. From
 * EmDash 1.8, seeding checks entries against their fields: a required image can't be empty, and
 * an image value is an object with an id.
 */
export const PENDING_MEDIA = Object.freeze({ id: 'kit-media-pending' });

/**
 * Takes every `$media.file` reference out of a seed's content entries, replacing it with
 * PENDING_MEDIA, and returns where each one was. File paths are resolved against `baseDir` (the folder of the
 * seed file, as EmDash would).
 *
 * The asset of a rich-text or gallery image (`{ _type: 'image', asset: { $media } }`) gets an
 * empty reference instead of null: seeding drops gallery images without one. Those are marked
 * `asset`, so the media phase writes a reference, as EmDash stores it there.
 *
 * @returns {{ seed: object, media: MediaRef[], skipped: string[] }}
 *
 * @typedef {{ collection: string, entry: { id: string, slug: string | null, locale: string | null, status: string },
 *             path: (string | number)[], file: string, alt?: string, caption?: string, filename?: string,
 *             asset?: true }} MediaRef
 */
export function extractFileMedia(seed, baseDir) {
  const out = clone(seed);
  const media = [];
  const skipped = [];
  const isFileRef = (v) => v && typeof v === 'object' && !Array.isArray(v) && v.$media && typeof v.$media.file === 'string';

  const walk = (value, path, visit) => {
    if (Array.isArray(value)) value.forEach((v, i) => (isFileRef(v) ? visit(value, i, path) : walk(v, [...path, i], visit)));
    else if (value && typeof value === 'object') {
      for (const k of Object.keys(value)) isFileRef(value[k]) ? visit(value, k, path) : walk(value[k], [...path, k], visit);
    }
  };

  for (const [collection, entries] of Object.entries(out.content ?? {})) {
    for (const entry of entries) {
      walk(entry.data, [], (parent, key, path) => {
        const ref = parent[key].$media;
        const asset = key === 'asset' && (parent._type === 'image' || path.at(-2) === 'images');
        media.push({
          collection,
          entry: { id: entry.id, slug: entry.slug ?? null, locale: entry.locale ?? null, status: entry.status ?? 'published' },
          path: [...path, key],
          file: resolve(baseDir, ref.file),
          ...(ref.alt ? { alt: ref.alt } : {}),
          ...(ref.caption ? { caption: ref.caption } : {}),
          ...(ref.filename ? { filename: ref.filename } : {}),
          ...(asset ? { asset: true } : {}),
        });
        parent[key] = asset ? { _type: 'reference', _ref: '' } : { ...PENDING_MEDIA };
      });
    }
  }
  // file references outside content entries (settings, bylines, sections) aren't loaded yet
  for (const key of CONTENT_KEYS.filter((k) => k !== 'content')) {
    if (out[key] === undefined) continue;
    walk(out[key], [key], (parent, k, path) => {
      skipped.push(`${[...path, k].join('.')}: ${parent[k].$media.file}`);
      parent[k] = null;
    });
  }
  return { seed: out, media, skipped };
}

/** A short fingerprint of the local seed and its media files: when it changes, the copy is reseeded. */
export function seedFingerprint(seed, media) {
  const hash = createHash('sha256');
  hash.update(JSON.stringify(seed ?? null));
  for (const m of media) {
    let size = -1;
    try {
      size = statSync(m.file).size;
    } catch {}
    hash.update(`\u0000${m.file}\u0000${size}`);
  }
  return hash.digest('hex').slice(0, 16);
}

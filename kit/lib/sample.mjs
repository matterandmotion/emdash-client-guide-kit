/**
 * Turns an `emdash export-seed --with-content` of the developer's local database into the guide's
 * sample seed: content only, published entries only (by default), optionally fewer entries per
 * collection, with every reference still pointing at an entry that's kept.
 */
import { CONTENT_KEYS } from './seed.mjs';

const REF = /"\$ref:([^"]+)"/g;

/** The ids an entry's data points at with `$ref:`. */
function refsOf(entry) {
  return [...JSON.stringify(entry.data ?? {}).matchAll(REF)].map((m) => m[1]);
}

/**
 * Picks the entries to keep.
 * @param {Record<string, any[]>} content an export's content, by collection
 * @param {{ keepDrafts?: boolean, limit?: number }} options
 * @returns {{ content: Record<string, any[]>, drafts: number, limited: number, added: number }}
 */
export function pickContent(content, { keepDrafts = false, limit } = {}) {
  const byId = new Map();
  for (const entries of Object.values(content)) for (const e of entries) byId.set(e.id, e);
  const usable = (e) => keepDrafts || (e.status ?? 'published') === 'published';
  let drafts = 0;
  for (const e of byId.values()) if (!usable(e)) drafts++;

  // 1. the first `limit` entries of each collection (counting originals, not translations)
  const kept = new Set();
  let limited = 0;
  for (const entries of Object.values(content)) {
    let count = 0;
    for (const e of entries) {
      // a translation counts as an original when its original isn't kept (a draft, say)
      const original = !e.translationOf || !byId.has(e.translationOf) || !usable(byId.get(e.translationOf));
      if (!usable(e) || !original) continue;
      if (limit === undefined || count < limit) {
        kept.add(e.id);
        count++;
      } else limited++;
    }
  }
  // 2. their translations, then everything kept entries point at, until nothing new is added
  const before = kept.size;
  let changed = true;
  while (changed) {
    changed = false;
    for (const e of byId.values()) {
      if (!usable(e) || kept.has(e.id)) continue;
      if (e.translationOf && kept.has(e.translationOf)) {
        kept.add(e.id);
        changed = true;
      }
    }
    for (const id of [...kept]) {
      const e = byId.get(id);
      for (const target of [...refsOf(e), ...(e.translationOf ? [e.translationOf] : [])]) {
        const t = byId.get(target);
        if (t && usable(t) && !kept.has(target)) {
          kept.add(target);
          changed = true;
        }
      }
    }
  }
  // limit only counted originals; translations kept for them aren't "added"
  const translations = [...kept].filter((id) => byId.get(id).translationOf && kept.has(byId.get(id).translationOf)).length;
  const added = Math.max(0, kept.size - before - translations);

  const out = {};
  for (const [collection, entries] of Object.entries(content)) {
    const picked = entries.filter((e) => kept.has(e.id)).map((e) => {
      const copy = structuredClone(e);
      if (copy.translationOf && !kept.has(copy.translationOf)) delete copy.translationOf;
      return copy;
    });
    if (picked.length) out[collection] = picked;
  }
  return { content: out, drafts, limited, added };
}

/** References to entries that aren't in the content (EmDash would refuse required ones). */
export function danglingRefs(content) {
  const ids = new Set(Object.values(content).flatMap((entries) => entries.map((e) => e.id)));
  const out = [];
  for (const [collection, entries] of Object.entries(content)) {
    for (const e of entries) for (const target of refsOf(e)) if (!ids.has(target)) out.push(`${collection} ${e.id} → ${target}`);
  }
  return out;
}

/** The content part of an export: what a sample seed may hold. Byline emails are dropped. */
export function contentOnly(exported) {
  const out = { $schema: exported.$schema ?? 'https://emdashcms.com/seed.schema.json', version: exported.version ?? '1' };
  for (const key of CONTENT_KEYS) {
    const value = exported[key];
    if (value === undefined || (Array.isArray(value) && !value.length)) continue;
    out[key] = structuredClone(value);
  }
  if (out.bylines) for (const b of out.bylines) delete b.email;
  if (out.taxonomies) out.taxonomies = out.taxonomies.filter((t) => (t.terms ?? []).length);
  if (!out.taxonomies?.length) delete out.taxonomies;
  return out;
}

/** Every `$media` reference in the content, as [parent object, key] pairs, with its URL. */
export function mediaRefs(seed) {
  const refs = [];
  const walk = (value) => {
    if (Array.isArray(value)) value.forEach(walk);
    else if (value && typeof value === 'object') {
      if (value.$media && typeof value.$media === 'object') refs.push(value.$media);
      else Object.values(value).forEach(walk);
    }
  };
  for (const key of CONTENT_KEYS) walk(seed[key]);
  return refs;
}

/** The storage key in a site-relative media URL (/_emdash/api/media/file/<key>), or null. */
export function storageKeyOf(url) {
  const m = /\/_emdash\/api\/media\/file\/([^/?#]+)$/.exec(url ?? '');
  return m ? decodeURIComponent(m[1]) : null;
}

/** A filename safe to keep in the guide repo. */
export function safeFilename(name, fallback) {
  const cleaned = String(name ?? '')
    .normalize('NFKD')
    .replace(/[^\w.\- ]+/g, '')
    .trim()
    .replace(/\s+/g, '-');
  return cleaned && !/^\.+$/.test(cleaned) ? cleaned : fallback;
}

const EMAIL = /[\w.+-]+@[\w-]+(\.[\w-]+)+/g;
const PHONE = /(\+\d[\d\s().-]{7,}\d)/g;

/** Strings in the sample that look like personal data, for the agent to review. */
export function personalData(seed) {
  const found = [];
  const walk = (value, path) => {
    if (typeof value === 'string') {
      for (const m of value.matchAll(EMAIL)) found.push({ path, kind: 'email', value: m[0] });
      for (const m of value.matchAll(PHONE)) found.push({ path, kind: 'phone', value: m[0].trim() });
    } else if (Array.isArray(value)) value.forEach((v, i) => walk(v, `${path}[${i}]`));
    else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) walk(v, path ? `${path}.${k}` : k);
  };
  for (const key of CONTENT_KEYS) if (seed[key] !== undefined) walk(seed[key], key);
  return found;
}

/** Words in a collection's name that mean it holds what people sent or are: left out of samples by default. */
const PEOPLE_WORDS = new Set(
  'submission submissions enquiry enquiries inquiry inquiries lead leads order orders booking bookings reservation reservations application applications applicant applicants subscriber subscribers signup signups registration registrations message messages payment payments invoice invoices ticket tickets response responses rsvp rsvps donation donations donor donors'.split(' '),
);

/** True when a collection's slug or label looks like people's data (form submissions, orders…). */
export function looksLikePeopleData(slug, label = '') {
  const words = `${slug} ${label ?? ''}`.toLowerCase().split(/[^a-z]+/);
  return words.some((w) => PEOPLE_WORDS.has(w));
}

/**
 * Reads entry, term and media IDs from a copy of a local EmDash database (SQLite, including
 * D1's local state), so references stored as plain IDs can be mapped. Returns null when Node has
 * no built-in SQLite. Only ever opens the copy.
 * @returns {Promise<{ entries: {collection: string, id: string, slug: string|null, locale: string|null, group: string|null}[], terms: {taxonomy: string, id: string, slug: string, locale: string|null, group: string|null}[], media: {id: string, storageKey: string, filename: string|null, alt: string|null, caption: string|null}[] } | null>}
 */
export async function readDatabaseIds(file, collections) {
  let DatabaseSync;
  const emit = process.emitWarning;
  process.emitWarning = (warning, ...rest) => (String(warning).includes('SQLite') ? undefined : emit.call(process, warning, ...rest));
  try {
    ({ DatabaseSync } = await import('node:sqlite'));
  } catch {
    return null;
  } finally {
    process.emitWarning = emit;
  }
  const db = new DatabaseSync(file);
  const entries = [];
  const terms = [];
  const media = [];
  try {
    for (const collection of collections) {
      if (!/^[a-z0-9_]+$/.test(collection)) continue;
      try {
        for (const r of db.prepare(`SELECT id, slug, locale, translation_group AS grp FROM ec_${collection}`).all()) {
          entries.push({ collection, id: r.id, slug: r.slug ?? null, locale: r.locale ?? null, group: r.grp ?? null });
        }
      } catch {}
    }
    try {
      for (const r of db.prepare('SELECT id, name, slug, locale, translation_group AS grp FROM taxonomies').all()) {
        terms.push({ taxonomy: r.name, id: r.id, slug: r.slug, locale: r.locale ?? null, group: r.grp ?? null });
      }
    } catch {}
    try {
      for (const r of db.prepare('SELECT id, storage_key AS storageKey, filename, alt, caption FROM media').all()) {
        if (r.storageKey) media.push({ id: r.id, storageKey: r.storageKey, filename: r.filename ?? null, alt: r.alt ?? null, caption: r.caption ?? null });
      }
    } catch {}
  } finally {
    db.close();
  }
  return { entries, terms, media };
}

const text = (v) => (typeof v === 'string' && v ? v : undefined);

/**
 * Turns the images and files that `emdash export-seed` leaves as stored values back into
 * `$media` references, so the sample carries their files. Before EmDash 1.7.1
 * (https://github.com/emdash-cms/emdash/issues/5278), the export converts only top-level
 * image and file fields and image sub-fields of repeaters: an image inside a blocks field, in
 * rich text or in a gallery keeps its stored value, which names a media item that a freshly
 * seeded local copy doesn't have, so the image would be missing there.
 *
 * Two stored shapes are recognised, when they name a media item of the database:
 * - an image or file value: `{ provider, id, …, meta: { storageKey } }`
 * - a rich-text or gallery image's asset: `{ _type: 'image', asset: { _ref, url }, alt }`
 *
 * @param {Record<string, object[]>} content the sample's content, changed in place
 * @param {{ id: string, storageKey: string, filename: string | null, alt: string | null, caption: string | null }[]} mediaRows
 * @returns {{ restored: number, unknown: number }} the values turned into `$media`, and those
 *   that look like media but name no media item of the database (left as they are)
 */
export function restoreStoredMedia(content = {}, mediaRows = []) {
  const byId = new Map(mediaRows.map((m) => [m.id, m]));
  let restored = 0;
  let unknown = 0;
  const ref = (row, alt, caption) => {
    restored++;
    const $media = { url: `/_emdash/api/media/file/${encodeURIComponent(row.storageKey)}` };
    if (row.filename) $media.filename = row.filename;
    if (alt ?? row.alt) $media.alt = alt ?? row.alt;
    if (caption ?? row.caption) $media.caption = caption ?? row.caption;
    return { $media };
  };
  const isStoredValue = (v) => typeof v.provider === 'string' && typeof v.id === 'string' && Boolean(v.meta?.storageKey || v.mimeType || v.filename);
  const restoreAsset = (image) => {
    const asset = image?.asset;
    if (!asset || typeof asset !== 'object' || asset.$media) return;
    const id = text(asset._ref) ?? text(asset.id);
    if (!id) return;
    const row = byId.get(id);
    if (row) image.asset = ref(row);
    else unknown++;
  };
  const walk = (value) => {
    if (Array.isArray(value)) return value.map(walk);
    if (!value || typeof value !== 'object' || value.$media) return value;
    if (isStoredValue(value)) {
      const row = byId.get(value.id);
      if (row) return ref(row, text(value.alt), text(value.caption));
      unknown++;
      return value;
    }
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = walk(v);
    if (out._type === 'image') restoreAsset(out);
    if (out._type === 'gallery' && Array.isArray(out.images)) for (const image of out.images) if (image?._type !== 'image') restoreAsset(image);
    return out;
  };
  for (const entries of Object.values(content)) {
    for (const entry of entries ?? []) if (entry?.data) entry.data = walk(entry.data);
  }
  return { restored, unknown };
}

const termSeedId = (taxonomy, slug, locale) => `term:${taxonomy}:${slug}${locale ? `:${locale}` : ''}`;

/**
 * Gives a sample's taxonomy terms the ids and translation links that `emdash export-seed`
 * leaves out, from the database's translation groups. Without them, each language's terms
 * become separate terms and multilingual sites list them twice. EmDash bug, fixed in 1.8.0:
 * https://github.com/emdash-cms/emdash/issues/5267 (from 1.8.0 the export links them itself, and
 * this adds nothing). A group the export already links is left as
 * it is: its anchor may differ from the database's, and a link back would make a loop.
 * @returns {number} the number of translation links added
 */
export function linkTermTranslations(taxonomies = [], dbTerms = []) {
  const byKey = new Map(dbTerms.map((t) => [`${t.taxonomy}\u0000${t.slug}\u0000${t.locale ?? ''}`, t]));
  const byId = new Map(dbTerms.map((t) => [t.id, t]));
  const inSample = new Set();
  for (const tax of taxonomies) for (const term of tax.terms ?? []) inSample.add(`${tax.name}\u0000${term.slug}\u0000${term.locale ?? tax.locale ?? ''}`);
  const rowOf = (tax, term) => byKey.get(`${tax.name}\u0000${term.slug}\u0000${term.locale ?? tax.locale ?? ''}`);
  const linkedByExport = new Set();
  for (const tax of taxonomies) {
    for (const term of tax.terms ?? []) if (term.translationOf && rowOf(tax, term)?.group) linkedByExport.add(rowOf(tax, term).group);
  }
  let linked = 0;
  for (const tax of taxonomies) {
    for (const term of tax.terms ?? []) {
      const locale = term.locale ?? tax.locale ?? null;
      term.id ??= termSeedId(tax.name, term.slug, locale);
      const db = rowOf(tax, term);
      if (!db || !db.group || db.group === db.id || term.translationOf || linkedByExport.has(db.group)) continue;
      const source = byId.get(db.group);
      if (!source || !inSample.has(`${tax.name}\u0000${source.slug}\u0000${source.locale ?? ''}`)) continue;
      term.translationOf = termSeedId(tax.name, source.slug, source.locale);
      linked++;
    }
  }
  return linked;
}

/**
 * Rewrites entry IDs stored as plain values in the sample's content (a JSON field, a list row's
 * text field holding an entry's ID or translation group) into `$ref:<seed id>`, which EmDash's
 * seed engine maps to the new entry. Term IDs can't be mapped that way: they're returned, with
 * what they name, for sample/local-data.mjs.
 * @returns {{ rewritten: number, termRefs: Record<string, {taxonomy: string, slug: string, locale: string|null}> }}
 */
export function rewriteStoredIds(content = {}, ids) {
  const seedIdOf = new Map();
  for (const [collection, entries] of Object.entries(content)) {
    for (const e of entries) {
      const row = ids.entries.find((r) => r.collection === collection && (r.id === e.id || (r.slug && r.slug === e.slug && (r.locale ?? null) === (e.locale ?? r.locale ?? null))));
      if (!row || row.id === e.id) continue; // an entry without a slug keeps its ID
      seedIdOf.set(row.id, e.id);
    }
  }
  const terms = new Map();
  for (const t of ids.terms) {
    terms.set(t.id, t);
    if (t.group) terms.set(t.group, ids.terms.find((x) => x.id === t.group) ?? t);
  }
  let rewritten = 0;
  const termRefs = {};
  const original = {};
  const walk = (value) => {
    if (typeof value === 'string') {
      if (seedIdOf.has(value)) {
        rewritten++;
        original[seedIdOf.get(value)] = value;
        return `$ref:${seedIdOf.get(value)}`;
      }
      if (terms.has(value)) {
        const t = terms.get(value);
        termRefs[value] = { taxonomy: t.taxonomy, slug: t.slug, locale: t.locale };
      }
      return value;
    }
    if (Array.isArray(value)) return value.map(walk);
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, walk(v)]));
    return value;
  };
  for (const entries of Object.values(content)) for (const e of entries) e.data = walk(e.data);
  return { rewritten, termRefs, original };
}

/**
 * After entries are picked: a stored ID rewritten to `$ref:` whose entry was left out (a draft,
 * say) goes back to the original ID, which the site treats as it treats any missing entry.
 * @returns {number} how many were put back
 */
export function restoreDroppedIds(content = {}, original = {}) {
  const kept = new Set(Object.values(content).flatMap((entries) => entries.map((e) => e.id)));
  let restored = 0;
  const walk = (value) => {
    if (typeof value === 'string' && value.startsWith('$ref:')) {
      const id = value.slice(5);
      if (!kept.has(id) && original[id]) {
        restored++;
        return original[id];
      }
      return value;
    }
    if (Array.isArray(value)) return value.map(walk);
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, walk(v)]));
    return value;
  };
  for (const entries of Object.values(content)) for (const e of entries) e.data = walk(e.data);
  return restored;
}

const TESTLIKE = /\b(test|tests|testing|testeintrag|beispiel|example|demo|dummy|lorem|ipsum|asdf|sample|placeholder|draft|todo|xxx)\b/i;

/** Things in a sample worth a second look before committing: test-like entries and redirects. */
export function reviewHints(seed) {
  const hints = [];
  for (const [collection, entries] of Object.entries(seed.content ?? {})) {
    for (const e of entries) {
      const title = typeof e.data?.title === 'string' ? e.data.title : typeof e.data?.name === 'string' ? e.data.name : '';
      if (TESTLIKE.test(e.slug ?? '') || TESTLIKE.test(title)) hints.push(`content.${collection}: "${title || e.slug}" looks like a test or example entry`);
    }
  }
  for (const r of seed.redirects ?? []) hints.push(`redirects: ${r.source} → ${r.destination} (keep only redirects the guide needs)`);
  return hints;
}

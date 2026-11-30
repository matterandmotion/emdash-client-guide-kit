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

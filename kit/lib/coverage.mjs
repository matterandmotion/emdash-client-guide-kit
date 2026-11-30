/**
 * What a guide must cover, and whether it does. The kit's checklist (kit/checklist/*.json) lists
 * the parts of the EmDash admin; discovery adds the site's own parts (collections, block types,
 * plugin admin pages, taxonomies, menus, widget areas). The guide's coverage.json says, for each,
 * where it's documented or why it doesn't apply.
 */

/** -1, 0 or 1, comparing two versions like 1.6.0 (pre-release suffixes ignored). */
export function compareVersions(a, b) {
  const parts = (v) => String(v).split('-')[0].split('.').map((n) => Number.parseInt(n, 10) || 0);
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) < (y[i] ?? 0) ? -1 : 1;
  }
  return 0;
}

const hasList = (profile, model, what) => {
  switch (what) {
    case 'taxonomies':
      return (profile.taxonomies ?? []).some((t) => (t.collections ?? []).length);
    case 'menus':
      return (profile.menus ?? []).length > 0;
    case 'widgetAreas':
      return (profile.widgetAreas ?? []).length > 0;
    case 'sections':
      return (profile.sections ?? []).length > 0;
    case 'blockTypes':
      return Object.keys(model.blockTypes ?? {}).length > 0;
    case 'plugins':
      return (profile.plugins ?? []).length > 0;
    case 'redirects':
      return (profile.redirects ?? 0) > 0;
    default:
      throw new Error(`appliesIf: unknown "has": ${what}`);
  }
};

/** True when some collection or block type has a field (or a list row field) of this kind. */
function usesFieldKind(model, kind) {
  const inFields = (fields = []) => fields.some((f) => f.kind === kind || inFields(f.fields));
  return [...Object.values(model.collections ?? {}), ...Object.values(model.blockTypes ?? {})].some((c) => inFields(c.fields));
}

/**
 * Whether a checklist item applies to this site. Every condition given must hold:
 *   multilingual: true|false     more than one content language
 *   adminArea: "menus"           that admin area isn't hidden (admin.hiddenNavItems)
 *   authMode / notAuthMode       how people sign in ("passkey", or a provider)
 *   collectionSupports: "seo"    some collection supports it (drafts, revisions, scheduling, seo…)
 *   has: "taxonomies"            the site has some (taxonomies, menus, widgetAreas, sections,
 *                                blockTypes, plugins, redirects)
 *   fieldKind: "portableText"    some field (or list row field) is of that kind
 *   adminLanguageChoice: true    the admin offers more than one language to choose from
 *   marketplace, coEditing: true|false
 */
export function applies(item, { model, profile }) {
  const conditions = item.appliesIf ?? {};
  for (const [key, value] of Object.entries(conditions)) {
    let ok;
    switch (key) {
      case 'multilingual':
        ok = ((profile.languages?.all?.length ?? 1) > 1) === value;
        break;
      case 'adminArea':
        ok = !(profile.hiddenAdminAreas ?? []).includes(value);
        break;
      case 'authMode':
        ok = profile.authMode === value;
        break;
      case 'notAuthMode':
        ok = profile.authMode !== value;
        break;
      case 'collectionSupports':
        ok = Object.values(model.collections ?? {}).some((c) => (c.supports ?? []).includes(value));
        break;
      case 'has':
        ok = hasList(profile, model, value);
        break;
      case 'fieldKind':
        ok = usesFieldKind(model, value);
        break;
      case 'adminLanguageChoice':
        // the admin offers every language unless the site's config limits it (admin.locales)
        ok = (profile.adminLanguages === null || profile.adminLanguages === undefined || profile.adminLanguages.length > 1) === value;
        break;
      case 'marketplace':
      case 'coEditing':
        ok = Boolean(profile[key]) === value;
        break;
      default:
        throw new Error(`checklist item ${item.id}: unknown appliesIf condition "${key}"`);
    }
    if (!ok) return false;
  }
  if (item.since && profile.emdash && compareVersions(profile.emdash, item.since) < 0) return false;
  if (item.until && profile.emdash && compareVersions(profile.emdash, item.until) >= 0) return false;
  return true;
}

/** Every item the guide must account for: checklist items that apply, then the site's own parts. */
export function requiredItems({ checklist, model, profile }) {
  const items = [];
  for (const item of checklist.items) {
    if (applies(item, { model, profile })) items.push({ id: item.id, title: item.title, area: item.area ?? 'EmDash', from: 'checklist' });
  }
  for (const [slug, c] of Object.entries(model.collections ?? {})) {
    if (!c.hidden) items.push({ id: `collection:${slug}`, title: `Collection "${c.label}"`, area: 'This site', from: 'site' });
  }
  for (const [slug, b] of Object.entries(model.blockTypes ?? {})) items.push({ id: `block:${slug}`, title: `Block type "${b.label}"`, area: 'This site', from: 'site' });
  for (const p of profile.plugins ?? []) {
    for (const page of p.adminPages ?? []) items.push({ id: `plugin-page:${p.id}${page.path === '/' ? '' : page.path}`, title: `Admin page "${page.label}" (plugin ${p.id})`, area: 'This site', from: 'site' });
  }
  for (const t of profile.taxonomies ?? []) {
    if ((t.collections ?? []).length) items.push({ id: `taxonomy:${t.name}`, title: `Taxonomy "${t.label}"`, area: 'This site', from: 'site' });
  }
  const seen = new Set();
  for (const m of profile.menus ?? []) {
    if (seen.has(`menu:${m.name}`)) continue;
    seen.add(`menu:${m.name}`);
    items.push({ id: `menu:${m.name}`, title: `Menu "${m.label ?? m.name}"`, area: 'This site', from: 'site' });
  }
  for (const w of profile.widgetAreas ?? []) items.push({ id: `widget-area:${w.name}`, title: `Widget area "${w.label ?? w.name}"`, area: 'This site', from: 'site' });
  // the same taxonomy can be listed once per language
  const unique = new Map();
  for (const item of items) if (!unique.has(item.id)) unique.set(item.id, item);
  return [...unique.values()];
}

export const STATUSES = ['documented', 'not-applicable', 'deferred', 'todo'];

/**
 * Adds missing items to a coverage file as "todo" and lists those it has that no longer apply.
 * @returns {{ coverage: object, added: string[], stale: string[] }}
 */
export function syncCoverage(coverage, required) {
  const out = { $schema: './kit/schema/coverage.schema.json', items: {}, fields: {}, ...structuredClone(coverage ?? {}) };
  out.items ??= {};
  out.fields ??= {};
  const added = [];
  for (const item of required) {
    if (!out.items[item.id]) {
      out.items[item.id] = { status: 'todo', title: item.title };
      added.push(item.id);
    }
  }
  const ids = new Set(required.map((i) => i.id));
  const stale = Object.keys(out.items).filter((id) => !ids.has(id));
  return { coverage: out, added, stale };
}

/**
 * Checks a coverage file against the required items and the built site.
 * @param {{ coverage: object, required: object[], resolve: (href: string) => string | null }} input
 *   resolve(href) returns null when the link works, or what's wrong
 */
export function checkCoverage({ coverage, required, resolve }) {
  const errors = [];
  const warnings = [];
  const items = coverage?.items ?? {};
  for (const item of required) {
    const entry = items[item.id];
    if (!entry) {
      errors.push(`${item.id}: not in coverage.json (npm run coverage adds it)`);
      continue;
    }
    if (!STATUSES.includes(entry.status)) errors.push(`${item.id}: unknown status "${entry.status}" (${STATUSES.join(', ')})`);
    else if (entry.status === 'todo') errors.push(`${item.id}: still to do (${item.title})`);
    else if (entry.status === 'documented') {
      const where = Array.isArray(entry.where) ? entry.where : entry.where ? [entry.where] : [];
      if (!where.length) errors.push(`${item.id}: documented, but "where" doesn't say on which page`);
      for (const href of where) {
        const problem = resolve(href);
        if (problem) errors.push(`${item.id}: ${href}: ${problem}`);
      }
    } else if (!entry.reason?.trim()) errors.push(`${item.id}: ${entry.status} needs a "reason"`);
    if (entry.status === 'deferred') warnings.push(`${item.id}: deferred (${entry.reason ?? 'no reason'})`);
  }
  const ids = new Set(required.map((i) => i.id));
  for (const id of Object.keys(items)) if (!ids.has(id)) warnings.push(`${id}: in coverage.json but no longer applies to this site (remove it, or run npm run coverage)`);
  return { errors, warnings };
}

/**
 * Fields of documented collections and block types that no <Fields> table shows and that
 * coverage.json doesn't excuse ("fields": { "collection.field": "why it's left out" }).
 * @param {Set<string>} shown "collection.field" or "block:slug.field" pairs found in the built pages
 */
export function fieldsNotShown({ model, coverage, shown }) {
  const items = coverage?.items ?? {};
  const excused = coverage?.fields ?? {};
  const missing = [];
  const consider = (key, fields, status) => {
    if (status !== 'documented') return;
    for (const f of fields) {
      const id = `${key}.${f.slug}`;
      if (!shown.has(id) && !excused[id]) missing.push(id);
    }
  };
  for (const [slug, c] of Object.entries(model.collections ?? {})) consider(slug, c.fields, items[`collection:${slug}`]?.status);
  for (const [slug, b] of Object.entries(model.blockTypes ?? {})) consider(`block:${slug}`, b.fields, items[`block:${slug}`]?.status);
  return missing;
}

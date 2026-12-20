/**
 * Turns what the local copy's admin reports (its manifest and schema API) into the guide's two
 * data files, and compares them with the previous ones.
 *
 * src/data/site/model.json    collections and block types with their fields, as the admin shows them
 * src/data/site/profile.json  everything else the guide depends on: EmDash version, languages,
 *                              plugins and their admin pages, hidden admin areas, taxonomies, menus…
 *
 * Neither file holds people (users, emails) or content.
 */

/** A list of choices as [{ value, label }], from either shape EmDash uses. */
function choices(field) {
  const raw = Array.isArray(field.options) ? field.options : field.validation?.options;
  if (!Array.isArray(raw)) return undefined;
  return raw.map((o) => (typeof o === 'object' && o !== null ? { value: String(o.value), label: String(o.label ?? o.value) } : { value: String(o), label: String(o) }));
}

/** One field, from a manifest field (kind) or a seed-style sub-field (type). */
export function normalizeField(slug, f) {
  const v = f.validation ?? {};
  const out = {
    slug,
    label: f.label ?? slug,
    kind: f.kind ?? f.type,
    required: Boolean(f.required),
  };
  if (f.translatable !== undefined) out.translatable = f.translatable !== false;
  if (f.integer) out.integer = true;
  const options = choices(f);
  if (options) out.options = options;
  if (v.minItems !== undefined) out.minItems = v.minItems;
  if (v.maxItems !== undefined) out.maxItems = v.maxItems;
  if (Array.isArray(v.subFields)) out.fields = v.subFields.map((s) => normalizeField(s.slug, s));
  const blockTypes = v.allowedTypes ?? f.blockTypes;
  if (Array.isArray(blockTypes)) out.blockTypes = blockTypes.map((b) => (typeof b === 'string' ? b : b.slug ?? b.name));
  if (v.targetCollection) out.target = v.targetCollection;
  if (v.multiple !== undefined) out.multiple = Boolean(v.multiple);
  if (f.widget) out.widget = f.widget;
  // an image field, an image in a list's rows, or the images in a rich text field (EmDash 1.8)
  // can have a second image for dark mode: options.darkVariant on fields, darkVariant on rows
  if (f.darkVariant === true || (f.options && !Array.isArray(f.options) && f.options.darkVariant === true)) out.darkVariant = true;
  return out;
}

/**
 * @param {{ manifest: any, collections: any[], blockTypes: any[] }} sources
 */
export function buildModel({ manifest, collections, blockTypes }) {
  const listed = new Map((collections ?? []).map((c) => [c.slug, c]));
  const out = { collections: {}, blockTypes: {} };
  for (const [slug, c] of Object.entries(manifest.collections ?? {})) {
    const extra = listed.get(slug) ?? {};
    out.collections[slug] = {
      label: c.label,
      labelSingular: c.labelSingular ?? c.label,
      ...(extra.description ? { description: extra.description } : {}),
      ...(c.group ?? extra.group ? { group: c.group ?? extra.group } : {}),
      ...(c.hidden ?? extra.hidden ? { hidden: true } : {}),
      supports: c.supports ?? [],
      ...(c.urlPattern ? { urlPattern: c.urlPattern } : {}),
      fields: Object.entries(c.fields ?? {}).map(([fieldSlug, f]) => normalizeField(fieldSlug, f)),
    };
  }
  for (const b of blockTypes ?? []) {
    const current = (b.versions ?? []).find((v) => v.version === b.currentVersion) ?? { fields: b.fields ?? [] };
    out.blockTypes[b.slug] = {
      label: b.label ?? b.slug,
      ...(b.category ? { category: b.category } : {}),
      fields: (current.fields ?? []).map((f) => normalizeField(f.slug, f)),
    };
  }
  return out;
}

const pick = (list, keys) => (list ?? []).map((item) => Object.fromEntries(keys.filter((k) => item[k] !== undefined && item[k] !== null).map((k) => [k, item[k]])));

/**
 * @param {{ manifest: any, emdash: string, commit: string, taxonomies: any[], menus: any[],
 *           widgetAreas: any[], sections: any[], redirects: any[], settings: any }} sources
 */
export function buildProfile({ manifest: m, emdash, commit, taxonomies, menus, widgetAreas, sections, redirects, settings }) {
  const i18n = m.i18n ?? (m.contentLocale && !m.contentLocale.implicit ? { defaultLocale: m.contentLocale.defaultLocale, locales: [m.contentLocale.defaultLocale] } : null);
  const plugins = Object.entries(m.plugins ?? {}).map(([id, p]) => ({
    id,
    ...(p.version ? { version: p.version } : {}),
    enabled: p.enabled !== false,
    ...(p.sandboxed ? { sandboxed: true } : {}),
    adminPages: (p.adminPages ?? []).map((page) => ({ path: page.path, label: page.label })),
    dashboardWidgets: (p.dashboardWidgets ?? []).map((w) => w.title ?? w.label ?? w.id ?? w),
    ...(p.editorPanels?.length ? { editorPanels: p.editorPanels.map((x) => x.label ?? x.title ?? x.id ?? x) } : {}),
    ...(p.editorActions?.length ? { editorActions: p.editorActions.map((x) => x.label ?? x.title ?? x.id ?? x) } : {}),
    ...(p.fieldWidgets?.length ? { fieldWidgets: p.fieldWidgets.map((x) => x.name ?? x.id ?? x) } : {}),
    ...(p.portableTextBlocks?.length ? { portableTextBlocks: p.portableTextBlocks.map((x) => x.label ?? x.type ?? x.name ?? x) } : {}),
  }));
  return {
    emdash,
    siteCommit: commit,
    ...(m.astroVersion ? { astro: m.astroVersion } : {}),
    siteTitle: settings?.title ?? m.siteTitle ?? m.admin?.siteName ?? null,
    authMode: m.authMode ?? 'passkey',
    ...(m.signupEnabled !== undefined ? { signupEnabled: m.signupEnabled } : {}),
    ...(m.staging !== undefined ? { staging: m.staging } : {}),
    ...(m.coEditing !== undefined ? { coEditing: m.coEditing } : {}),
    marketplace: Boolean(m.marketplace),
    languages: i18n ? { default: i18n.defaultLocale, all: i18n.locales, prefixDefault: Boolean(i18n.prefixDefaultLocale) } : null,
    adminLanguages: m.admin?.locales ?? null,
    hiddenAdminAreas: m.admin?.hiddenNavItems ?? [],
    collections: Object.keys(m.collections ?? {}),
    plugins,
    taxonomies: pick(taxonomies, ['name', 'label', 'labelSingular', 'hierarchical', 'collections', 'locale']),
    menus: pick(menus, ['name', 'label', 'locale']),
    widgetAreas: pick(widgetAreas, ['name', 'label', 'description']),
    sections: pick(sections, ['slug', 'title', 'label']),
    redirects: (redirects ?? []).length,
  };
}

const fieldMap = (fields) => new Map((fields ?? []).map((f) => [f.slug, f]));

function compareFields(where, before, after, lines) {
  const a = fieldMap(before);
  const b = fieldMap(after);
  for (const [slug, f] of b) if (!a.has(slug)) lines.push(`+ field ${where}.${slug} ("${f.label}")`);
  for (const [slug, f] of a) if (!b.has(slug)) lines.push(`- field ${where}.${slug} ("${f.label}")`);
  for (const [slug, f] of b) {
    const old = a.get(slug);
    if (!old) continue;
    if (old.label !== f.label) lines.push(`~ field ${where}.${slug}: label "${old.label}" → "${f.label}"`);
    if (old.kind !== f.kind) lines.push(`~ field ${where}.${slug}: kind ${old.kind} → ${f.kind}`);
    if (old.required !== f.required) lines.push(`~ field ${where}.${slug}: ${f.required ? 'now required' : 'no longer required'}`);
    if (old.translatable !== f.translatable) lines.push(`~ field ${where}.${slug}: ${f.translatable ? 'now per language' : 'now shared by all languages'}`);
    if (JSON.stringify(old.options ?? null) !== JSON.stringify(f.options ?? null)) lines.push(`~ field ${where}.${slug}: choices changed`);
    if (Boolean(old.darkVariant) !== Boolean(f.darkVariant)) lines.push(`~ field ${where}.${slug}: ${f.darkVariant ? 'now offers' : 'no longer offers'} a dark mode variant`);
    if (old.fields || f.fields) compareFields(`${where}.${slug}[]`, old.fields, f.fields, lines);
  }
}

function compareNamed(what, before = [], after = [], name, lines) {
  const a = new Set(before.map(name));
  const b = new Set(after.map(name));
  for (const n of b) if (!a.has(n)) lines.push(`+ ${what} ${n}`);
  for (const n of a) if (!b.has(n)) lines.push(`- ${what} ${n}`);
}

/** What changed between two discoveries, as lines: + added, - removed, ~ changed. */
export function compareDiscoveries(old, next) {
  const lines = [];
  if (!old?.model || !old?.profile) return lines;
  const [om, nm, op, np] = [old.model, next.model, old.profile, next.profile];
  if (op.emdash !== np.emdash) lines.push(`~ EmDash ${op.emdash} → ${np.emdash}`);
  if (op.siteCommit !== np.siteCommit) lines.push(`~ website commit ${String(op.siteCommit).slice(0, 12)} → ${String(np.siteCommit).slice(0, 12)}`);
  for (const slug of Object.keys(nm.collections)) {
    const c = nm.collections[slug];
    const o = om.collections[slug];
    if (!o) lines.push(`+ collection ${slug} ("${c.label}", ${c.fields.length} fields)`);
    else {
      if (o.label !== c.label) lines.push(`~ collection ${slug}: label "${o.label}" → "${c.label}"`);
      compareFields(slug, o.fields, c.fields, lines);
    }
  }
  for (const slug of Object.keys(om.collections)) if (!nm.collections[slug]) lines.push(`- collection ${slug} ("${om.collections[slug].label}")`);
  for (const slug of Object.keys(nm.blockTypes)) {
    if (!om.blockTypes[slug]) lines.push(`+ block type ${slug} ("${nm.blockTypes[slug].label}")`);
    else compareFields(`block ${slug}`, om.blockTypes[slug].fields, nm.blockTypes[slug].fields, lines);
  }
  for (const slug of Object.keys(om.blockTypes)) if (!nm.blockTypes[slug]) lines.push(`- block type ${slug}`);
  const pages = (p) => (p.plugins ?? []).flatMap((x) => x.adminPages.map((page) => `${x.id}: "${page.label}"`));
  compareNamed('plugin admin page', pages(op).map((x) => ({ x })), pages(np).map((x) => ({ x })), (o) => o.x, lines);
  compareNamed('plugin', op.plugins, np.plugins, (p) => p.id, lines);
  compareNamed('hidden admin area', (op.hiddenAdminAreas ?? []).map((x) => ({ x })), (np.hiddenAdminAreas ?? []).map((x) => ({ x })), (o) => o.x, lines);
  if (JSON.stringify(op.languages) !== JSON.stringify(np.languages)) lines.push(`~ languages ${JSON.stringify(op.languages?.all ?? null)} → ${JSON.stringify(np.languages?.all ?? null)}`);
  if (op.authMode !== np.authMode) lines.push(`~ sign-in ${op.authMode} → ${np.authMode}`);
  compareNamed('taxonomy', op.taxonomies, np.taxonomies, (t) => `${t.name}${t.locale ? ` (${t.locale})` : ''}`, lines);
  compareNamed('menu', op.menus, np.menus, (t) => `${t.name}${t.locale ? ` (${t.locale})` : ''}`, lines);
  compareNamed('widget area', op.widgetAreas, np.widgetAreas, (t) => t.name, lines);
  return lines;
}

/**
 * Compares a role's admin map with the Admin's (both written by `kit admin-map`), to list what
 * that role doesn't have. Pure functions: `kit roles` prints and saves what they return.
 */

const KINDS = ['headings', 'buttons', 'tabs', 'labels', 'texts'];

/** A readable name for a screen of the Admin's map: "Settings › General", "Dashboard", "editor: pages/home". */
export function screenName(admin, key) {
  if (!key.startsWith('/')) return key;
  const setting = (admin.settings ?? []).find((s) => s.path === key);
  if (setting) return `Settings › ${setting.text}`;
  const nav = (admin.nav ?? []).find((n) => n.path === key);
  if (nav) return nav.text.replace(/\s+\d+$/, ''); // without a count badge ("Comments 2")
  return key.replace('/_emdash/admin/', '').replace('/_emdash/admin', 'Dashboard') || key;
}

// a count after a name ("Redirects 0", "Comments 2") isn't a difference between roles
const bare = (x) => String(x).replace(/\s+\d+$/, '');
const minus = (a = [], b = [], ignore = new Set()) => {
  const other = new Set(b.map(bare));
  return [...new Set(a.map(bare))].filter((x) => !other.has(x) && !ignore.has(x));
};

/**
 * What a role sees that differs from the Admin.
 * @param {object} admin the Admin's map
 * @param {object} role the role's map
 * @param {string[]} [ignore] texts that differ only because the user does (names, addresses)
 */
export function compareMaps(admin, role, ignore = []) {
  const skip = new Set(ignore);
  const byPath = (list = []) => new Map(list.map((x) => [x.path, x]));
  const roleNav = byPath(role.nav);
  const adminNav = byPath(admin.nav);
  const roleSettings = byPath(role.settings);
  const adminSettings = byPath(admin.settings);
  const label = (x) => x.text.replace(/\s+\d+$/, '');
  const out = {
    sidebar: {
      missing: (admin.nav ?? []).filter((n) => !roleNav.has(n.path)).map(label),
      extra: (role.nav ?? []).filter((n) => !adminNav.has(n.path)).map(label),
    },
    settings: {
      missing: (admin.settings ?? []).filter((s) => !roleSettings.has(s.path)).map((s) => s.text),
      extra: (role.settings ?? []).filter((s) => !adminSettings.has(s.path)).map((s) => s.text),
      shown: (role.settings ?? []).map((s) => s.text),
    },
    accountMenu: { missing: minus(admin.accountMenu, role.accountMenu, skip), extra: minus(role.accountMenu, admin.accountMenu, skip) },
    header: { missing: minus(admin.header, role.header, skip), extra: minus(role.header, admin.header, skip) },
    denied: [],
    readOnly: [],
    elsewhere: [],
    instead: [],
    loading: [],
    failed: [],
    screens: {},
  };
  // the Settings screens list the settings rows and the sidebar's entries (Settings › Sidebars):
  // what's reported above isn't repeated there
  const reported = new Set([...skip, ...out.sidebar.missing, ...out.settings.missing]);
  for (const s of admin.settings ?? []) if (out.settings.missing.includes(s.text) && s.description) reported.add(s.description);
  for (const [key, a] of Object.entries(admin.screens ?? {})) {
    const r = role.screens?.[key];
    if (!r || a.error) continue;
    const name = screenName(admin, key);
    if (r.error) {
      out.failed.push({ screen: name, key, error: r.error });
      continue;
    }
    if (r.denied && !a.denied) {
      out.denied.push({ screen: name, key });
      continue;
    }
    // an entry this role may not edit (Authors and Contributors edit only their own)
    if ((r.texts ?? []).includes('Read-only') && !(a.texts ?? []).includes('Read-only')) {
      out.readOnly.push({ screen: name, key });
      continue;
    }
    if (r.at && a.at && r.at !== a.at) {
      out.elsewhere.push({ screen: name, key, at: r.at, atName: screenName(admin, r.at) });
      continue;
    }
    // still loading when the Admin's had loaded: the role's request failed (EmDash 1.6)
    const stuck = (r.texts ?? []).find((t) => /^Loading\b/i.test(t) && !(a.texts ?? []).includes(t));
    if (stuck) {
      out.loading.push({ screen: name, key, shows: stuck });
      continue;
    }
    // none of the Admin's headings: the role gets another screen, such as an error
    if (a.headings?.length && r.headings?.length && !r.headings.some((h) => a.headings.includes(h))) {
      out.instead.push({ screen: name, key, shows: [...r.headings, ...(r.texts ?? [])].slice(0, 4) });
      continue;
    }
    const missing = {};
    const extra = {};
    for (const kind of KINDS) {
      // Settings › Security lists the signed-in user's own passkeys: they differ by user, not role
      if (kind === 'texts' && key.endsWith('/settings/security')) continue;
      const ignore = key.startsWith('/_emdash/admin/settings') ? reported : skip;
      const m = minus(a[kind], r[kind], ignore);
      const e = minus(r[kind], a[kind], ignore);
      if (m.length) missing[kind] = m;
      if (e.length) extra[kind] = e;
    }
    if (Object.keys(missing).length || Object.keys(extra).length) out.screens[key] = { screen: name, missing, extra };
  }
  return out;
}

const list = (items) => items.join(' · ');
const parts = (byKind) => Object.entries(byKind).map(([kind, items]) => `${kind} ${items.map((i) => `"${i}"`).join(', ')}`).join('; ');

/** The comparison as lines to print, indented under a heading the caller prints. */
export function describeDiff(diff) {
  const lines = [];
  if (diff.sidebar.missing.length) lines.push(`Sidebar, not shown: ${list(diff.sidebar.missing)}`);
  if (diff.sidebar.extra.length) lines.push(`Sidebar, shown only to this role: ${list(diff.sidebar.extra)}`);
  if (diff.settings.missing.length) lines.push(`Settings, not shown: ${list(diff.settings.missing)}${diff.settings.shown.length ? ` (shown: ${list(diff.settings.shown)})` : ''}`);
  if (diff.denied.length) lines.push(`Says Access denied: ${list(diff.denied.map((d) => d.screen))}`);
  if (diff.readOnly?.length) lines.push(`Opens read-only: ${list(diff.readOnly.map((d) => d.screen))}`);
  for (const e of diff.elsewhere) lines.push(`${e.screen} opens ${e.atName} instead (${e.at})`);
  for (const e of diff.instead) lines.push(`${e.screen} shows ${e.shows.map((t) => `"${t}"`).join(', ')} instead`);
  if (diff.loading?.length) lines.push(`Doesn't load for this role (stays on "Loading…"): ${list(diff.loading.map((d) => d.screen))}`);
  if (diff.accountMenu.missing.length || diff.accountMenu.extra.length) {
    lines.push(`Account menu: ${[diff.accountMenu.missing.length ? `not shown ${list(diff.accountMenu.missing)}` : '', diff.accountMenu.extra.length ? `only this role ${list(diff.accountMenu.extra)}` : ''].filter(Boolean).join('; ')}`);
  }
  if (diff.header.missing.length) lines.push(`Bar above every screen, not shown: ${list(diff.header.missing)}`);
  const less = Object.values(diff.screens).filter((s) => Object.keys(s.missing).length);
  const more = Object.values(diff.screens).filter((s) => Object.keys(s.extra).length);
  if (less.length) {
    lines.push('Less on these screens:');
    for (const s of less) lines.push(`  ${s.screen}: ${parts(s.missing)}`);
  }
  if (more.length) {
    lines.push('More, or other words, on these screens:');
    for (const s of more) lines.push(`  ${s.screen}: ${parts(s.extra)}`);
  }
  for (const f of diff.failed) lines.push(`Couldn't map ${f.screen}: ${f.error}`);
  if (!lines.length) lines.push("Nothing differs from the Admin's view.");
  return lines;
}

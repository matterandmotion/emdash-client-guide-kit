/**
 * `kit discover`: reads the local copy's admin and writes src/data/site/model.json and
 * profile.json, then says what changed since the last time.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { parseArgs } from 'node:util';
import { KitError, loadConfig, ROOT } from '../lib/config.mjs';
import { buildModel, buildProfile, compareDiscoveries } from '../lib/discover.mjs';
import { getJson } from '../lib/local.mjs';
import { isServing, readSession, readState } from '../lib/local-site.mjs';

export const summary = "Read the local copy's admin into src/data/site/ and say what changed.";
export const usage = `Usage: npm run discover [-- --json]

Reads the running local copy of the website (start it with npm run site) and writes:

  src/data/site/model.json    collections and block types, with every field as the admin shows
                              it: label, kind, required, per language or shared, choices, rows
  src/data/site/profile.json  EmDash version, website commit, languages, sign-in, plugins and
                              their admin pages, hidden admin areas, taxonomies, menus, widget
                              areas, sections

Then lists what changed since the files were last written (+ added, - removed, ~ changed), so
the articles that describe those parts can be updated. Never stores people or content.

--json  print the changes as JSON instead`;

export const DATA_DIR = join(ROOT, 'src', 'data', 'site');
const FILES = { model: join(DATA_DIR, 'model.json'), profile: join(DATA_DIR, 'profile.json') };

const readJson = (file) => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null);

/** Every item of a list endpoint, following EmDash's cursor when there is one. */
async function listAll(url, token, key) {
  const items = [];
  let cursor;
  do {
    const data = await getJson(`${url}?limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`, { token });
    const page = Array.isArray(data) ? data : data?.[key] ?? data?.items ?? [];
    items.push(...page);
    cursor = Array.isArray(data) ? null : data?.nextCursor;
  } while (cursor);
  return items;
}

export async function run(args) {
  const { values } = parseArgs({ args, options: { json: { type: 'boolean' } } });
  loadConfig();
  const session = readSession();
  if (!session || !(await isServing(session.url))) throw new KitError('The local copy of the website isn\'t running. Start it with: npm run site');
  const { url, token } = session;
  const api = `${url}/_emdash/api`;

  const manifest = await getJson(`${api}/manifest`, { token });
  const [collections, blockTypes, taxonomies, menus, widgetAreas, sections, redirects, settings] = await Promise.all([
    listAll(`${api}/schema/collections`, token, 'items'),
    listAll(`${api}/schema/block-types`, token, 'items'),
    listAll(`${api}/taxonomies`, token, 'taxonomies'),
    listAll(`${api}/menus`, token, 'items'),
    listAll(`${api}/widget-areas`, token, 'items'),
    listAll(`${api}/sections`, token, 'items'),
    listAll(`${api}/redirects`, token, 'items'),
    getJson(`${api}/settings`, { token }),
  ]);

  const model = buildModel({ manifest, collections, blockTypes });
  const profile = buildProfile({
    manifest,
    emdash: manifest.version ?? session.emdash,
    commit: readState().commit ?? session.commit,
    taxonomies,
    menus,
    widgetAreas,
    sections,
    redirects,
    settings,
  });
  const before = { model: readJson(FILES.model), profile: readJson(FILES.profile) };
  const changes = compareDiscoveries(before, { model, profile });

  mkdirSync(DATA_DIR, { recursive: true });
  writeFileSync(FILES.model, `${JSON.stringify(model, null, 2)}\n`);
  writeFileSync(FILES.profile, `${JSON.stringify(profile, null, 2)}\n`);

  if (values.json) {
    console.log(JSON.stringify({ first: !before.model, changes }, null, 2));
    return 0;
  }
  const fields = Object.values(model.collections).reduce((n, c) => n + c.fields.length, 0);
  const adminPages = profile.plugins.flatMap((p) => p.adminPages.map((page) => `"${page.label}" (${p.id})`));
  console.log(`EmDash ${profile.emdash}, website ${String(profile.siteCommit).slice(0, 12)}`);
  console.log(`${Object.keys(model.collections).length} collections (${fields} fields), ${Object.keys(model.blockTypes).length} block types`);
  console.log(`Languages: ${profile.languages ? profile.languages.all.join(', ') : 'one'}; sign-in: ${profile.authMode}`);
  if (adminPages.length) console.log(`Plugin admin pages: ${adminPages.join(', ')}`);
  if (profile.hiddenAdminAreas.length) console.log(`Hidden admin areas: ${profile.hiddenAdminAreas.join(', ')}`);
  console.log(`Wrote ${relative(ROOT, FILES.model)} and ${relative(ROOT, FILES.profile)}`);
  if (!before.model) console.log('First discovery: nothing to compare with.');
  else if (!changes.length) console.log('No changes since the last discovery.');
  else console.log(`\nChanges since the last discovery:\n${changes.map((l) => `  ${l}`).join('\n')}`);

  const { documented } = loadConfig();
  if (documented.emdash && documented.emdash !== profile.emdash) {
    console.log(`\nnote: the guide describes EmDash ${documented.emdash}; the local copy runs ${profile.emdash}.`);
  }
  return 0;
}

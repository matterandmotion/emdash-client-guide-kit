/**
 * `kit admin-map`: records what each screen of the local copy's admin shows, so articles can use
 * the exact labels of this site's EmDash version.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { parseArgs } from 'node:util';
import { KitError, loadConfig, ROOT } from '../lib/config.mjs';
import { assertLocal, getJson } from '../lib/local.mjs';
import { PATHS, isServing, readSession } from '../lib/local-site.mjs';
import { checkRole, findEntry, ownedEntries, roleContext, roleLabel, sampleUser } from '../lib/roles.mjs';

export const summary = "Record every admin screen's headings, buttons, tabs and labels (read-only).";
export const usage = `Usage: npm run kit -- admin-map [--as <role>] [--entry <collection>/<slug or id>[/<locale>]]

Visits every screen of the local copy's admin, read-only: each sidebar entry, every settings
page, the areas the site hides, each collection's list and one of its entries' editor, and a
media file's details, and the bar above every screen with its account menu. Writes what each
shows (headings, buttons, tabs, labels) to .local-site/admin-map.json, and prints a short
version. Use it to write the admin's labels exactly as this site's EmDash version shows
them. The file holds content titles, so it stays in .local-site/ and is never committed.

--as     the admin as this role sees it: editor, author, contributor or subscriber (default:
         admin). Signs in as the local copy's sample user for that role, made the first time
         (see npm run kit -- help roles), and also visits every screen in the Admin's map, so
         the screens this role can't open show too. Writes .local-site/admin-map.<role>.json.
         To see what each role doesn't have, compared with the Admin: npm run kit -- roles
--entry  only this entry's list and editor (default: the first entry of each collection)`;

/** What a screen shows: runs in the page. */
function snapshot() {
  const visible = (e) => {
    const r = e.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const texts = (selector, root) => [
    ...new Set(
      [...root.querySelectorAll(selector)]
        .filter(visible)
        .map((e) => (e.innerText ?? e.textContent ?? '').replace(/\s+/g, ' ').trim())
        .filter((t) => t && t.length < 90),
    ),
  ];
  const main = document.querySelector('main') ?? document.body;
  const shown = new Set([...texts('h1, h2, h3, h4, button, [role=button], [role=tab], label, legend', main)]);
  // other short texts the screen shows itself, such as a notice ("Read-only") or a Dashboard
  // count's name; not numbers or times, which change between visits
  const other = [
    ...new Set(
      [...main.querySelectorAll('*')]
        .filter((e) => visible(e) && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()))
        .map((e) => [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(' ').replace(/\s+/g, ' ').trim())
        .filter((t) => t.length > 1 && t.length < 70 && !shown.has(t))
        // numbers, counts ("56 words", "3 items") and times change with the content and the clock
        .filter((t) => !/^[\d\s.,:%/+-]+$/.test(t) && !/^\d[\d,.]*\s+\S+(\s+\S+)?$/.test(t) && !/\b(ago|yesterday|today|now|tomorrow)\b/i.test(t)),
    ),
  ].slice(0, 300);
  return {
    // where the screen ended up (a role that can't open it may be sent elsewhere), and whether it
    // says the role may not see it (EmDash's admin-only screens)
    at: location.pathname,
    denied: /Access denied/i.test(main.innerText ?? ''),
    headings: texts('h1, h2, h3, h4', main),
    buttons: texts('button, [role=button]', main),
    tabs: texts('[role=tab]', main),
    labels: texts('label, legend', main).slice(0, 80),
    texts: other,
  };
}

function navLinks(selector) {
  return [...document.querySelectorAll(selector)]
    .filter((a) => a instanceof HTMLAnchorElement && !a.closest('main'))
    .map((a) => ({ text: (a.innerText ?? '').replace(/\s+/g, ' ').trim(), path: new URL(a.href).pathname }))
    .filter((a) => a.text);
}

/** The kit's browser, Playwright's Chromium (or Chrome, or KIT_CHROME). */
export async function launchBrowser() {
  let playwright;
  try {
    playwright = await import('playwright');
  } catch {
    throw new KitError('Playwright is missing: npm install');
  }
  const options = { headless: true };
  if (process.env.KIT_CHROME) return playwright.chromium.launch({ ...options, executablePath: process.env.KIT_CHROME });
  return playwright.chromium.launch(options).catch(() => playwright.chromium.launch({ ...options, channel: 'chrome' }));
}

const MAP_CONTEXT = { viewport: { width: 1440, height: 1000 }, locale: 'en-US' };

/**
 * A browser context signed in to the local copy's admin: as the Admin through EmDash's
 * development sign-in, or as the sample user for another role.
 * @returns {Promise<{ context: import('playwright').BrowserContext, userName: string }>}
 */
export async function signedIn(browser, { site, token, role = 'admin', config, options = MAP_CONTEXT }) {
  if (role !== 'admin') {
    const user = sampleUser(config, role);
    return { context: await roleContext(browser, options, { site, token, user }), userName: user.name, user };
  }
  const context = await browser.newContext(options);
  const page = await context.newPage();
  await page.goto(`${site}/_emdash/api/setup/dev-bypass?redirect=/_emdash/admin`, { timeout: 120_000 });
  await page.waitForURL(/\/_emdash\/admin/, { timeout: 120_000 });
  await page.waitForTimeout(2500);
  const welcome = page.locator('[role=dialog]:has-text("Welcome to EmDash")');
  if (await welcome.count()) {
    await welcome.locator('button:has-text("Get Started")').first().click().catch(() => {});
    // EmDash saves the dismissal with a request: let it finish before such requests are
    // blocked, or the dialog comes back on every screen
    await welcome.first().waitFor({ state: 'hidden', timeout: 10_000 }).catch(() => {});
    await page.waitForLoadState('networkidle').catch(() => {});
  }
  await page.close();
  return { context, userName: 'Dev Admin' };
}

/** The screens of a map that are plain admin addresses (not a list, an editor or a dialog). */
export const screenPaths = (map) => Object.keys(map?.screens ?? {}).filter((key) => key.startsWith('/'));

/**
 * Walks the admin in a signed-in context, read-only, and returns what each screen shows.
 * @param {import('playwright').BrowserContext} context
 * `entries`: entries whose editor to map besides the first of each collection, such as the ones
 * the sample users own; `entry` maps only that one.
 * @param {{ site: string, token: string, session: object, userName: string, entry?: string, entries?: string[][], alsoVisit?: string[] }} args
 */
export async function mapAdmin(context, { site, token, session, userName, entry, entries = [], alsoVisit = [] }) {
  const page = await context.newPage();
  const welcome = page.locator('[role=dialog]:has-text("Welcome to EmDash")');
  // read-only from here on, and only this machine
  await context.route('**/*', (route) => {
    const request = route.request();
    const u = new URL(request.url());
    if (!['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)) return route.abort();
    if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method()) && u.pathname.startsWith('/_emdash/api/') && !u.pathname.endsWith('/lock')) return route.abort();
    return route.continue();
  });
  const settle = async () => {
    await page.waitForLoadState('networkidle').catch(() => {});
    await page.waitForFunction(() => !/Loading configuration|Loading\.\.\.|Loading…/.test(document.body.innerText), null, { timeout: 30_000 }).catch(() => {});
    await page.waitForTimeout(1000);
    // if the welcome dialog still shows, close it without saving, so it isn't mapped as the screen
    if (await welcome.first().isVisible().catch(() => false)) {
      await page.keyboard.press('Escape');
      await welcome.first().waitFor({ state: 'hidden', timeout: 3000 }).catch(() => {});
    }
  };
  const visit = async (path) => {
    try {
      await page.goto(site + path, { timeout: 60_000 });
      await settle();
      return await page.evaluate(snapshot);
    } catch (err) {
      return { error: err.message.split('\n')[0] };
    }
  };

  const map = { emdash: session.emdash, siteCommit: session.commit, nav: [], settings: [], screens: {} };
  map.screens['/_emdash/admin'] = await visit('/_emdash/admin');
  map.nav = await page.evaluate(navLinks, 'a[href*="/_emdash/admin"]');
  map.screens['/_emdash/admin/settings'] = await visit('/_emdash/admin/settings');
  map.settings = await page.evaluate(
    (s) =>
      [...document.querySelectorAll(s)]
        .filter((a) => a instanceof HTMLAnchorElement)
        .map((a) => {
          const [name, ...rest] = (a.innerText ?? '').split('\n').map((l) => l.trim()).filter(Boolean);
          return { text: name ?? '', description: rest.join(' '), path: new URL(a.href).pathname };
        })
        .filter((a) => a.text),
    'a[href*="/_emdash/admin/settings/"]',
  );

  // one visit per screen: the logo's link (/_emdash/admin/) is the Dashboard's
  const bare = (path) => (path.length > 1 ? path.replace(/\/+$/, '') : path);
  const paths = new Set([...map.nav.map((n) => n.path), ...map.settings.map((s) => s.path), ...alsoVisit].map(bare));
  // areas a site can hide from the sidebar are still reachable by address
  for (const area of ['comments', 'menus', 'widgets', 'sections', 'bylines', 'redirects', 'media', 'calendar']) paths.add(`/_emdash/admin/${area}`);
  for (const path of [...paths].sort()) if (!map.screens[path]) map.screens[path] = await visit(path);

  // the bar above every screen, and the account menu, where people who aren't Admins find their
  // own settings (the sidebar shows Settings to Admins only)
  await visit('/_emdash/admin');
  map.header = await page.evaluate(() => {
    const bar = document.querySelector('header');
    const names = [...(bar?.querySelectorAll('button, a') ?? [])].map((e) => (e.getAttribute('aria-label') || e.innerText || '').replace(/\s+/g, ' ').trim());
    return [...new Set(names.filter(Boolean))];
  });
  const account = page.locator(`header button:has-text(${JSON.stringify(userName)})`).first();
  if (await account.count()) {
    await account.click().catch(() => {});
    await page.waitForTimeout(600);
    // EmDash 1.7 opens it as a popover (role=dialog) holding links and buttons
    map.accountMenu = await page.evaluate(() => {
      const box = [...document.querySelectorAll('[role=menu], [role=dialog]')].filter((e) => !/Welcome to EmDash/.test(e.innerText ?? '')).at(-1);
      const items = [...(box?.querySelectorAll('a, button, [role=menuitem]') ?? [])].map((e) => (e.innerText ?? '').replace(/\s+/g, ' ').trim());
      return [...new Set(items.filter(Boolean))];
    });
    await page.keyboard.press('Escape');
  }

  // each collection's list and one entry's editor (its panels differ from collection to collection)
  const collections = Object.keys((await getJson(`${site}/_emdash/api/manifest`, { token })).collections ?? {});
  const targets = entry ? [entry.split('/')] : [...collections.map((c) => [c]), ...entries];
  const editors = new Set();
  for (const [collection, slug, locale] of targets) {
    if (!map.screens[`list: ${collection}`]) map.screens[`list: ${collection}`] = await visit(`/_emdash/admin/content/${collection}`);
    const item = slug
      ? await findEntry(site, token, [collection, slug, locale])
      : (await getJson(`${site}/_emdash/api/content/${collection}?limit=1`, { token })).items?.[0];
    if (!item || editors.has(item.id)) continue;
    editors.add(item.id);
    map.screens[`editor: ${collection}/${item.slug ?? item.id}`] = await visit(`/_emdash/admin/content/${collection}/${item.id}`);
  }
  // a media file's details
  await visit('/_emdash/admin/media');
  const first = page.locator('main img').first();
  if (await first.count()) {
    await first.click().catch(() => {});
    await page.waitForTimeout(1200);
    map.screens['media file details'] = await page.evaluate(() => {
      const d = document.querySelector('[role=dialog]') ?? document.body;
      const t = (s) => [...new Set([...d.querySelectorAll(s)].map((e) => (e.innerText ?? '').replace(/\s+/g, ' ').trim()).filter((x) => x && x.length < 60))];
      return { headings: t('h2, h3, h4'), buttons: t('button'), tabs: t('[role=tab]'), labels: t('label') };
    });
  }
  await page.close();
  return map;
}

/** Where a role's map is kept: admin-map.json for the Admin, admin-map.<role>.json otherwise. */
export const mapFile = (role = 'admin') => join(PATHS.dir, role === 'admin' ? 'admin-map.json' : `admin-map.${role}.json`);

export function writeMap(role, map) {
  mkdirSync(PATHS.dir, { recursive: true });
  const file = mapFile(role);
  writeFileSync(file, `${JSON.stringify(map, null, 2)}\n`);
  return file;
}

export function readMap(role = 'admin') {
  try {
    return JSON.parse(readFileSync(mapFile(role), 'utf8'));
  } catch {
    return null;
  }
}

/** The local copy's session, or a KitError when it isn't running. */
export async function runningSession() {
  const session = readSession();
  if (!session || !(await isServing(session.url))) throw new KitError("The local copy of the website isn't running. Start it with: npm run site");
  assertLocal(session.url);
  return session;
}

export async function run(args) {
  const { values } = parseArgs({ args, options: { entry: { type: 'string' }, as: { type: 'string' } } });
  const role = checkRole(values.as ?? 'admin');
  const config = loadConfig();
  const session = await runningSession();
  const { url: site, token } = session;
  const browser = await launchBrowser();
  let map;
  let user;
  try {
    const { context, userName, user: u } = await signedIn(browser, { site, token, role, config });
    user = u;
    // a role's map also visits the Admin's screens, so the ones this role can't open show too
    const alsoVisit = role === 'admin' ? [] : screenPaths(readMap('admin'));
    map = await mapAdmin(context, { site, token, session, userName, entry: values.entry, entries: ownedEntries(config), alsoVisit });
    map.role = role;
    if (user) map.user = { name: user.name, email: user.email };
  } finally {
    await browser.close();
  }
  const file = writeMap(role, map);
  console.log(`EmDash ${map.emdash}: ${Object.keys(map.screens).length} screens, as ${role === 'admin' ? 'the Admin' : `${roleLabel(role)} (${user.name}, ${user.email})`}`);
  console.log(`Sidebar: ${map.nav.map((n) => n.text).join(' · ')}`);
  console.log(`Settings: ${map.settings.map((s) => s.text).join(' · ')}`);
  if (map.accountMenu?.length) console.log(`Account menu: ${map.accountMenu.join(' · ')}`);
  const denied = Object.entries(map.screens).filter(([, s]) => s.denied).map(([path]) => path);
  if (denied.length) console.log(`Access denied: ${denied.join(' · ')}`);
  if (role === 'admin') console.log("This is the Admin's view: other roles see less. To see what each doesn't have: npm run kit -- roles");
  else console.log("To compare it with the Admin's view, screen by screen: npm run kit -- roles");
  console.log(`Wrote ${relative(ROOT, file)} (headings, buttons, tabs and labels of each screen). It isn't committed.`);
  return 0;
}

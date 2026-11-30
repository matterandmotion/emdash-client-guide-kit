/**
 * `kit admin-map`: records what each screen of the local copy's admin shows, so articles can use
 * the exact labels of this site's EmDash version.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { parseArgs } from 'node:util';
import { KitError, ROOT } from '../lib/config.mjs';
import { assertLocal, getJson } from '../lib/local.mjs';
import { PATHS, isServing, readSession } from '../lib/local-site.mjs';

export const summary = "Record every admin screen's headings, buttons, tabs and labels (read-only).";
export const usage = `Usage: npm run kit -- admin-map [--entry <collection>/<slug or id>[/<locale>]]

Visits every screen of the local copy's admin, read-only: each sidebar entry, every settings
page, the areas the site hides, a list, an entry's editor and a media file's details. Writes
what each shows (headings, buttons, tabs, labels) to .local-site/admin-map.json, and prints a
short version. Use it to write the admin's labels exactly as this site's EmDash version shows
them. The file holds content titles, so it stays in .local-site/ and is never committed.

--entry  the entry whose editor to record (default: the first entry of the first collection)`;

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
  return {
    headings: texts('h1, h2, h3, h4', main),
    buttons: texts('button, [role=button]', main),
    tabs: texts('[role=tab]', main),
    labels: texts('label, legend', main).slice(0, 80),
  };
}

function navLinks(selector) {
  return [...document.querySelectorAll(selector)]
    .filter((a) => a instanceof HTMLAnchorElement && !a.closest('main'))
    .map((a) => ({ text: (a.innerText ?? '').replace(/\s+/g, ' ').trim(), path: new URL(a.href).pathname }))
    .filter((a) => a.text);
}

export async function run(args) {
  const { values } = parseArgs({ args, options: { entry: { type: 'string' } } });
  const session = readSession();
  if (!session || !(await isServing(session.url))) throw new KitError("The local copy of the website isn't running. Start it with: npm run site");
  const { url: site, token } = session;
  assertLocal(site);
  let playwright;
  try {
    playwright = await import('playwright');
  } catch {
    throw new KitError('Playwright is missing: npm install');
  }
  const browser = await playwright.chromium.launch({ headless: true }).catch(() => playwright.chromium.launch({ headless: true, channel: 'chrome' }));
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: 'en-US' });
  const page = await context.newPage();
  await page.goto(`${site}/_emdash/api/setup/dev-bypass?redirect=/_emdash/admin`, { timeout: 120_000 });
  await page.waitForURL(/\/_emdash\/admin/, { timeout: 120_000 });
  await page.waitForTimeout(2500);
  const welcome = page.locator('[role=dialog]:has-text("Welcome to EmDash") button:has-text("Get Started")');
  if (await welcome.count()) await welcome.first().click();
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

  const paths = new Set([...map.nav.map((n) => n.path), ...map.settings.map((s) => s.path)]);
  // areas a site can hide from the sidebar are still reachable by address
  for (const area of ['comments', 'menus', 'widgets', 'sections', 'bylines', 'redirects', 'media', 'calendar']) paths.add(`/_emdash/admin/${area}`);
  for (const path of [...paths].sort()) if (!map.screens[path]) map.screens[path] = await visit(path);

  // a list and an entry's editor
  const collections = Object.keys((await getJson(`${site}/_emdash/api/manifest`, { token })).collections ?? {});
  const [collection, slug, locale] = values.entry ? values.entry.split('/') : [collections[0]];
  if (collection) {
    map.screens[`list: ${collection}`] = await visit(`/_emdash/admin/content/${collection}`);
    const list = await getJson(`${site}/_emdash/api/content/${collection}?limit=100${locale ? `&locale=${locale}` : ''}`, { token });
    const item = (list.items ?? []).find((i) => !slug || i.slug === slug || i.id === slug);
    if (item) map.screens[`editor: ${collection}/${item.slug ?? item.id}`] = await visit(`/_emdash/admin/content/${collection}/${item.id}`);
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
  await browser.close();

  mkdirSync(PATHS.dir, { recursive: true });
  const file = join(PATHS.dir, 'admin-map.json');
  writeFileSync(file, `${JSON.stringify(map, null, 2)}\n`);
  console.log(`EmDash ${map.emdash}: ${Object.keys(map.screens).length} screens`);
  console.log(`Sidebar: ${map.nav.map((n) => n.text).join(' · ')}`);
  console.log(`Settings: ${map.settings.map((s) => s.text).join(' · ')}`);
  console.log(`Wrote ${relative(ROOT, file)} (headings, buttons, tabs and labels of each screen). It isn't committed.`);
  return 0;
}

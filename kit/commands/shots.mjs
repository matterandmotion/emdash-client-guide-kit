/**
 * `kit shots`: takes the guide's screenshots from the local copy of the website, so they can all
 * be taken again when the admin or the site changes.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { KitError, loadConfig, ROOT } from '../lib/config.mjs';
import { assertLocal, getJson } from '../lib/local.mjs';
import { isServing, publicHosts, readSession } from '../lib/local-site.mjs';
import { ROLES, checkRole, roleContext, sampleUser } from '../lib/roles.mjs';
import { HIDE_DEV_TOOLBAR, adminReady, fieldRect, hideFloatingAround, loadWholePage, panelRect, rowRect, selectorRect, visibleImages } from '../lib/shots-browser.mjs';

export const summary = 'Take the screenshots listed in shots/*.mjs from the local copy.';
export const usage = `Usage: npm run shots [-- <group>[:<prefix>] ...] [--list]

Takes the screenshots listed in shots/<group>.mjs from the running local copy of the website
(npm run site) into src/assets/screens/<name>.webp, and records in src/assets/screens/screens.json
which EmDash version and website commit each was taken from.

  npm run shots                    every shot
  npm run shots -- home pages      only shots/home.mjs and shots/pages.mjs
  npm run shots -- home:admin-     only shots in home.mjs whose name starts with admin-
  npm run shots -- --list          list the shots without taking them

Shots never change content: every admin request that would save, publish or delete is blocked,
and so is every request to the website's public domains.

A shot list (shots/<group>.mjs) exports an array of shots:

  export default [
    { name: 'home/page', kind: 'site', path: '/' },
    { name: 'home/admin-hero', entry: ['homepage', 'home'], fields: ['hero_title', 'hero_image'] },
  ];

  name      the file, relative to src/assets/screens, without .webp
  kind      "admin" (the default) or "site"

  Admin shots, where to go (one of):
    path      an admin path, e.g. "/_emdash/admin/media"
    list      a collection's list, e.g. "projects" (with locale: "en", that language)
    entry     [collection, slug or id, locale?]: that entry's editor
  Admin shots, what to capture (default: the window):
    fields    [first, last]: the editor's fields from first to last (by slug)
    field     one field (by slug)
    row       [list field, n]: the nth row (from 0) of a list field, e.g. ['gallery', 0]
    panel     a heading in the editor's right-hand panel, e.g. "Publish"
    selector  any CSS or Playwright selector (e.g. "main", "text=Personal", "div:has-text('Stats')")
    signedOut true: as someone not signed in sees the admin, e.g. the sign-in page with
              path: "/_emdash/admin" (a path, and optionally a selector, only)
    as        "editor", "author", "contributor" or "subscriber": the admin as that role sees
              it (default: the Admin's). Signs in as the local copy's sample user for the role
              (npm run kit -- help roles)
  Site shots:
    path      a page, e.g. "/en/projects"
    selector  the part of the page to capture (default: the window), with pad around it; the
              site's fixed header and floating bars are hidden for it
    signedIn  true: as a signed-in editor sees the page, with EmDash's toolbar (as the Admin)
    as        "editor", "author"…: signed in as that role (no signedIn needed)
    editMode  true (with signedIn or as): with the toolbar's Edit mode on. Off otherwise,
              whatever an earlier shot clicked
  Both:
    wait      a CSS selector to wait for first
    actions   steps before the shot: ['click', sel], ['hover', sel], ['press', key],
              ['scroll', sel], ['select', sel, value], ['select-label', sel, text],
              ['wait', ms], ['top'], ['to', sel, offset?] (scroll sel near the top; any
              selector, also inside the admin's scrolling area)
    width, height  the window (default 1280 × 820)
    pad       space around a part (default 12, 0 for a panel). An admin part taken with only a
              selector is captured as it is, without pad
    maxh      cut the shot to at most this height, from the top. A part that fills the window,
              such as the admin's main, is as tall as the window: lower height instead
    grow      with selector: grow the window until the element fits; block: "start" or "center".
              Inside the editor, use grow: true, block: 'center' to keep the sticky bar out"

Screenshots are taken at twice their size on the page, and stored as WebP at most 1600 px wide.
Times show in the website's time zone (UTC if it has none), and animations are stopped.`;

const SCREENS = join(ROOT, 'src', 'assets', 'screens');
const RECORD = join(SCREENS, 'screens.json');
const MAX_WIDTH = 1600;
const ACTION_TIMEOUT = 10_000;

/** Which step of a shot's actions failed, and why, in words an agent can act on. */
export function actionError(index, count, action, err) {
  const first = String(err?.message ?? err).split('\n')[0];
  const why = /Timeout \d+ms exceeded/.test(first)
    ? `nothing on the page matched ${JSON.stringify(action[1])} within ${ACTION_TIMEOUT / 1000} s, or it stayed hidden or covered. Check the selector on the page, or add a wait step before it`
    : first;
  return `action ${index + 1} of ${count}, ${JSON.stringify(action)}: ${why}`;
}

const noMatch = (selector) => `selector: nothing on the page matched ${JSON.stringify(selector)} within ${ACTION_TIMEOUT / 1000} s. Check it on the page, or wait for it first (wait: '<selector>')`;

/** Waits for a shot's `selector`, and says so plainly when nothing on the page matches it. */
async function findSelector(page, selector) {
  if (!selector) return;
  await page.locator(selector).first().waitFor({ state: 'attached', timeout: ACTION_TIMEOUT }).catch(() => {
    throw new KitError(noMatch(selector));
  });
}

/** The screenshots in `dir`, as names: "pages/pricing" for pages/pricing.webp. */
function imagesIn(dir, prefix = '') {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.isDirectory()) return imagesIn(join(dir, entry.name), `${prefix}${entry.name}/`);
    return entry.name.endsWith('.webp') ? [`${prefix}${entry.name.slice(0, -5)}`] : [];
  }).sort();
}

/** The shot lists in shots/, filtered by "group" or "group:prefix" arguments. */
export async function loadShots(selectors = []) {
  const dir = join(ROOT, 'shots');
  if (!existsSync(dir)) return [];
  const wanted = new Map();
  for (const s of selectors) {
    const [group, prefix = ''] = s.split(':');
    if (!wanted.has(group)) wanted.set(group, []);
    wanted.get(group).push(prefix);
  }
  const files = readdirSync(dir).filter((f) => f.endsWith('.mjs')).sort();
  for (const group of wanted.keys()) if (!files.includes(`${group}.mjs`)) throw new KitError(`No shot list shots/${group}.mjs`);
  const out = [];
  for (const file of files) {
    const group = file.replace(/\.mjs$/, '');
    if (wanted.size && !wanted.has(group)) continue;
    const mod = await import(pathToFileURL(join(dir, file)).href);
    const list = mod.default ?? mod.shots;
    if (!Array.isArray(list)) throw new KitError(`shots/${file} must export an array of shots (export default [...])`);
    const prefixes = wanted.get(group) ?? [''];
    for (const shot of list) {
      if (!shot?.name) throw new KitError(`shots/${file}: every shot needs a name`);
      const short = shot.name.split('/').at(-1);
      if (prefixes.some((p) => shot.name.startsWith(p) || short.startsWith(p))) out.push({ group, shot });
    }
  }
  const names = new Map();
  for (const { group, shot } of out) {
    if (names.has(shot.name)) throw new KitError(`Two shots are named ${shot.name} (shots/${names.get(shot.name)}.mjs and shots/${group}.mjs)`);
    names.set(shot.name, group);
  }
  return out;
}

/** Closes EmDash's "Welcome to EmDash" dialog if it shows (waiting up to `ms` for it). */
async function dismissWelcome(page, ms) {
  const dialog = page.locator('[role=dialog]:has-text("Welcome to EmDash")');
  try {
    if (ms) await dialog.first().waitFor({ state: 'visible', timeout: ms });
  } catch {
    return false;
  }
  if (!(await dialog.first().isVisible().catch(() => false))) return false;
  for (const label of ['Get Started', 'Close']) {
    const button = dialog.locator(`button:has-text("${label}")`);
    if (await button.count()) {
      await button.first().click();
      break;
    }
  }
  await dialog.first().waitFor({ state: 'hidden', timeout: 5000 }).catch(() => page.keyboard.press('Escape'));
  return true;
}

/** The website's time zone setting (Settings › General), or UTC when it has none. */
async function siteTimeZone(site, token) {
  try {
    const zone = (await getJson(`${site}/_emdash/api/settings`, { token }))?.timezone;
    if (zone) {
      new Intl.DateTimeFormat('en-US', { timeZone: zone }); // throws on an unknown zone
      return zone;
    }
  } catch {
    // older EmDash versions have no time zone setting
  }
  return 'UTC';
}

async function launch(chromium) {
  const options = { headless: true };
  if (process.env.KIT_CHROME) return chromium.launch({ ...options, executablePath: process.env.KIT_CHROME });
  try {
    return await chromium.launch(options);
  } catch (err) {
    try {
      return await chromium.launch({ ...options, channel: 'chrome' });
    } catch {
      throw new KitError(`No browser for screenshots. Install Playwright's: npx playwright install chromium\n(or point KIT_CHROME at a Chrome or Chromium executable)\n${err.message.split('\n')[0]}`);
    }
  }
}

export async function run(args) {
  const { positionals, values } = parseArgs({ args, allowPositionals: true, options: { list: { type: 'boolean' } } });
  const config = loadConfig();
  const shots = await loadShots(positionals);
  if (values.list) {
    for (const { group, shot } of shots) console.log(`${group.padEnd(12)} ${shot.name}`);
    console.log(`${shots.length} shots`);
    return 0;
  }
  if (!shots.length) throw new KitError(positionals.length ? 'No shots matched.' : 'No shots yet: add a shot list in shots/<group>.mjs (npm run shots -- --help shows the format).');
  for (const { group, shot } of shots) {
    if (shot.as === undefined) continue;
    try {
      shot.as = checkRole(shot.as);
    } catch (err) {
      throw new KitError(`shots/${group}.mjs, ${shot.name}: ${err.message}`);
    }
    if (shot.signedOut) throw new KitError(`shots/${group}.mjs, ${shot.name}: a signedOut shot can't also be taken as a role`);
  }

  const session = readSession();
  if (!session || !(await isServing(session.url))) throw new KitError("The local copy of the website isn't running. Start it with: npm run site");
  const { url: site, token } = session;
  assertLocal(site);
  const model = JSON.parse(readFileSync(join(ROOT, 'src', 'data', 'site', 'model.json'), 'utf8'));
  const blockedHosts = new Set(publicHosts());
  if (config.site.url) blockedHosts.add(new URL(config.site.url).hostname);

  let playwright;
  try {
    playwright = await import('playwright');
  } catch {
    throw new KitError('Playwright is missing: npm install');
  }
  let sharp;
  try {
    sharp = (await import('sharp')).default;
  } catch {
    throw new KitError('sharp is missing: npm install');
  }

  // dates and times in the admin show in the browser's time zone: use the website's own, so the
  // shots match what its editors see and don't give away where they were taken
  const timezoneId = await siteTimeZone(site, token);
  console.log(`Times in the screenshots are in the website's time zone, ${timezoneId}.`);
  const browser = await launch(playwright.chromium);
  const common = { deviceScaleFactor: 2, colorScheme: 'light', reducedMotion: 'reduce', timezoneId, locale: config.language === 'en' ? 'en-US' : config.language, viewport: { width: 1280, height: 820 } };
  const blocked = [];
  const external = new Set();
  const guard = (readOnly) => async (route) => {
    const request = route.request();
    const u = new URL(request.url());
    if (blockedHosts.has(u.hostname)) {
      blocked.push(`${request.method()} ${u.hostname}${u.pathname}`);
      return route.abort();
    }
    if (!['localhost', '127.0.0.1', '[::1]'].includes(u.hostname) && /^https?:$/.test(u.protocol)) external.add(u.hostname);
    const write = !['GET', 'HEAD', 'OPTIONS'].includes(request.method());
    if (readOnly && write && u.pathname.startsWith('/_emdash/api/') && !u.pathname.endsWith('/lock')) {
      console.log(`     blocked ${request.method()} ${u.pathname}`);
      return route.abort();
    }
    return route.continue();
  };

  // the admin, signed in with the development sign-in, read-only
  const admin = await browser.newContext(common);
  await admin.addInitScript(HIDE_DEV_TOOLBAR);
  const signIn = await admin.newPage();
  await signIn.goto(`${site}/_emdash/api/setup/dev-bypass?redirect=/_emdash/admin`, { timeout: 120_000 });
  await signIn.waitForURL(/\/_emdash\/admin/, { timeout: 120_000 });
  await signIn.waitForFunction(adminReady, null, { timeout: 90_000 });
  // a new user first sees a welcome dialog; dismiss it before the read-only guard is on, so
  // EmDash can remember that it was seen
  // the dialog can take a while to appear on a fresh database: look for it on a few loads
  for (let attempt = 0; attempt < 3; attempt++) {
    if (!(await dismissWelcome(signIn, attempt === 0 ? 15_000 : 6000))) break;
    await signIn.reload();
    await signIn.waitForFunction(adminReady, null, { timeout: 90_000 });
  }
  await signIn.close();
  await admin.route('**/*', guard(true));
  // the admin as another role sees it, signed in as the local copy's sample user for that role;
  // made when a shot needs it (a failed sign-in fails that role's other shots too, without retrying)
  const signedInAs = new Map([['admin', Promise.resolve(admin)]]);
  function contextAs(role = 'admin') {
    if (!signedInAs.has(role)) {
      signedInAs.set(role, (async () => {
        const context = await roleContext(browser, common, { site, token, user: sampleUser(config, role) });
        await context.addInitScript(HIDE_DEV_TOOLBAR);
        await context.route('**/*', guard(true));
        return context;
      })());
    }
    return signedInAs.get(role);
  }
  // sign in first as each role the shots need, and as every sample user that owns entries, so
  // those entries have the same owner in every shot, the Admin's too
  const upFront = new Set(shots.map(({ shot }) => shot.as).filter((role) => role && role !== 'admin'));
  for (const role of Object.keys(ROLES)) if (role !== 'admin' && sampleUser(config, role).owns.length) upFront.add(role);
  for (const role of upFront) await contextAs(role).catch((err) => console.log(`note: couldn't sign in as the sample ${role}: ${err.message.split('\n')[0]}`));
  // the website, as a visitor sees it
  const visitor = await browser.newContext(common);
  await visitor.addInitScript(HIDE_DEV_TOOLBAR);
  await visitor.route('**/*', guard(false));

  // the admin without signing in, read-only too; made when a shot needs it
  let signedOut;
  async function signedOutContext() {
    if (!signedOut) {
      signedOut = await browser.newContext(common);
      await signedOut.addInitScript(HIDE_DEV_TOOLBAR);
      await signedOut.route('**/*', guard(true));
    }
    return signedOut;
  }

  const ids = new Map();
  async function entryId(collection, slugOrId, locale) {
    const key = `${collection}\u0000${locale ?? ''}`;
    if (!ids.has(key)) {
      const found = new Map();
      let cursor;
      do {
        const query = new URLSearchParams({ limit: '100', ...(locale ? { locale } : {}), ...(cursor ? { cursor } : {}) });
        const page = await getJson(`${site}/_emdash/api/content/${collection}?${query}`, { token });
        for (const item of page.items ?? []) {
          found.set(item.id, item.id);
          if (item.slug) found.set(item.slug, item.id);
        }
        cursor = page.nextCursor;
      } while (cursor);
      ids.set(key, found);
    }
    const id = ids.get(key).get(slugOrId);
    if (!id) throw new KitError(`no ${collection} entry "${slugOrId}"${locale ? ` in ${locale}` : ''}`);
    return id;
  }

  async function act(page, actions = []) {
    for (const [i, action] of actions.entries()) {
      const [op, a, b] = action;
      // an action on something that isn't there fails after ACTION_TIMEOUT, not Playwright's 30 s
      const timeout = ACTION_TIMEOUT;
      try {
        if (op === 'click') await page.locator(a).first().click({ timeout });
        else if (op === 'hover') await page.locator(a).first().hover({ timeout });
        else if (op === 'press') await page.keyboard.press(a);
        else if (op === 'scroll') await page.locator(a).first().scrollIntoViewIfNeeded({ timeout });
        else if (op === 'select') await page.locator(a).first().selectOption(b, { timeout });
        else if (op === 'select-label') await page.locator(a).first().selectOption({ label: b }, { timeout });
        else if (op === 'top') await page.evaluate(() => scrollTo(0, 0));
        else if (op === 'to') {
          await page.locator(a).first().evaluate((el, offset) => {
            // the nearest ancestor that scrolls (the admin scrolls inside its main area), or the window
            let box = el.parentElement;
            while (box && !(box.scrollHeight > box.clientHeight && /(auto|scroll)/.test(getComputedStyle(box).overflowY))) box = box.parentElement;
            if (box) box.scrollTop += el.getBoundingClientRect().top - box.getBoundingClientRect().top - offset;
            else scrollTo(0, el.getBoundingClientRect().top + scrollY - offset);
          }, b ?? 80, { timeout });
        }
        else if (op === 'wait') await page.waitForTimeout(a);
        else throw new KitError(`unknown action ${op}`);
      } catch (err) {
        if (err instanceof KitError) throw err;
        throw new KitError(actionError(i, actions.length, action, err));
      }
      await page.waitForTimeout(250);
    }
    // the pointer stays where the last click left it, and its hover style would show in the
    // shot; move it away, unless the shot means to show a hover (a hover, then only waits)
    const last = actions.findLast(([op]) => op !== 'wait');
    if (last && last[0] !== 'hover') {
      await page.mouse.move(0, 0);
      await page.waitForTimeout(200);
    }
  }

  async function clip(page, rectFn, arg, { pad, width, maxh }) {
    let r;
    let height;
    for (height of [820, 1600, 2600, 4000]) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(350);
      // a selector is measured through Playwright's locator, so its selector syntax (text=…,
      // :has-text()) works here as it does everywhere else; the other parts are found in the page
      r = rectFn === selectorRect
        ? await page.locator(arg[0]).first().evaluate((el, block) => {
            el.scrollIntoView({ block });
            const b = el.getBoundingClientRect();
            return { x: b.left, y: b.top, r: b.right, b: b.bottom };
          }, arg[1], { timeout: ACTION_TIMEOUT }).catch(() => ({ error: noMatch(arg[0]) }))
        : await page.evaluate(rectFn, arg);
      if (r.error) throw new KitError(r.error);
      if (r.b + pad <= height - 4 || height === 4000) break;
    }
    const x = Math.max(r.x - pad, 0);
    const y = Math.max(r.y - pad, 0);
    const h = r.b - r.y + 2 * pad;
    return page.screenshot({ clip: { x, y, width: Math.min(r.r + pad, width) - x, height: maxh ? Math.min(h, maxh) : h } });
  }

  async function take(shot) {
    const width = shot.width ?? 1280;
    const height = shot.height ?? 820;
    // a panel sits right under the editor's bar or the panel above it, which a pad would show
    const pad = shot.pad ?? (shot.panel ? 0 : 12);
    if ((shot.kind ?? 'admin') === 'site') {
      // signedIn or as: the website as a signed-in editor sees it, with EmDash's toolbar (read-only)
      const signed = shot.signedIn || shot.as ? await contextAs(shot.as) : null;
      if (shot.editMode && !signed) throw new KitError('editMode needs signedIn: true (or as)');
      if (signed) {
        // EmDash keeps Edit mode in a cookie: every shot starts with it as the shot asks, off
        // by default, whatever an earlier shot clicked
        await signed.clearCookies({ name: 'emdash-edit-mode' });
        if (shot.editMode) await signed.addCookies([{ name: 'emdash-edit-mode', value: 'true', url: site }]);
      }
      const page = await (signed ?? visitor).newPage();
      await page.setViewportSize({ width, height });
      await page.goto(site + (shot.path ?? '/'), { waitUntil: 'load', timeout: 120_000 });
      // The first signed-in page can keep the dev server busy for minutes, compiling thousands
      // of small modules (the toolbar's icons in EmDash 1.7). Once they're compiled, the same
      // page loads in seconds: load it again rather than wait on a cold cache.
      const idle = await page.waitForLoadState('networkidle', { timeout: 60_000 }).then(() => true, () => false);
      if (!idle) await page.reload({ waitUntil: 'networkidle', timeout: 120_000 });
      await page.evaluate(loadWholePage);
      await page.waitForTimeout(800);
      if (shot.wait) await page.waitForSelector(shot.wait, { timeout: 60_000 });
      await act(page, shot.actions);
      await findSelector(page, shot.selector);
      let image;
      // a part of the page: the site's fixed header and floating bars would cover it
      if (shot.selector) await page.locator(shot.selector).first().evaluate(hideFloatingAround).catch(() => {});
      if (shot.selector && shot.grow) image = await clip(page, selectorRect, [shot.selector, shot.block ?? 'start'], { pad, width, maxh: shot.maxh });
      else if (shot.selector) {
        const el = page.locator(shot.selector).first();
        // with room around it when it fits in the window, as tall as it is when it doesn't
        const r = await el.evaluate((node, p) => {
          node.scrollIntoView({ block: 'start' });
          scrollBy(0, -p);
          const b = node.getBoundingClientRect();
          return { x: b.left, y: b.top, r: b.right, b: b.bottom };
        }, pad);
        await page.waitForTimeout(500);
        if (r.b - r.y + 2 * pad <= height) {
          const x = Math.max(r.x - pad, 0);
          const y = Math.max(r.y - pad, 0);
          image = await page.screenshot({ clip: { x, y, width: Math.min(r.r + pad, width) - x, height: Math.min(r.b + pad, height) - y } });
        } else image = await el.screenshot();
      } else image = await page.screenshot();
      await page.close();
      return image;
    }

    if (shot.signedOut) {
      // the admin as someone not signed in sees it: the sign-in page
      if (shot.entry || shot.list || shot.fields || shot.field || shot.row || shot.panel) throw new KitError('signedOut shots take a path, such as the sign-in page, not an entry or a list');
      const page = await (await signedOutContext()).newPage();
      await page.setViewportSize({ width, height });
      await page.goto(site + (shot.path ?? '/_emdash/admin'), { timeout: 120_000 });
      await page.waitForLoadState('networkidle');
      // the admin shows "Loading EmDash…" for a few seconds before the sign-in form
      await page.waitForSelector('button, input', { timeout: 90_000 });
      if (shot.wait) await page.waitForSelector(shot.wait, { timeout: 60_000 });
      await page.waitForTimeout(900);
      await act(page, shot.actions);
      await findSelector(page, shot.selector);
      const image = shot.selector ? await page.locator(shot.selector).first().screenshot() : await page.screenshot();
      await page.close();
      return image;
    }

    const page = await (await contextAs(shot.as)).newPage();
    await page.setViewportSize({ width, height });
    let target;
    if (shot.entry) {
      const [collection, slugOrId, locale] = shot.entry;
      if (!model.collections[collection]) throw new KitError(`no collection "${collection}" in model.json`);
      target = `${site}/_emdash/admin/content/${collection}/${await entryId(collection, slugOrId, locale)}`;
    } else if (shot.list) target = `${site}/_emdash/admin/content/${shot.list}`;
    else target = site + (shot.path ?? '/_emdash/admin');
    await page.goto(target, { timeout: 120_000 });
    await page.waitForLoadState('networkidle');
    await page.waitForFunction(adminReady, null, { timeout: 90_000 });
    if (shot.entry) await page.waitForSelector('fieldset label, fieldset legend', { timeout: 60_000 });
    if (shot.wait) await page.waitForSelector(shot.wait, { timeout: 60_000 });
    // the "a newer EmDash is available" notice is for the developer, not the guide's readers
    const notice = page.locator("button:has-text('Dismiss')");
    if (await notice.count()) await notice.first().click();
    await dismissWelcome(page, 0);
    if (await page.locator('[role=dialog]:has-text("Welcome to EmDash")').first().isVisible().catch(() => false)) {
      throw new KitError('EmDash\'s welcome dialog covers the admin. Run npm run shots again: it dismisses the dialog when it signs in.');
    }
    await page.waitForTimeout(900);
    if (shot.list && shot.locale) {
      await page.locator('main select, select').first().selectOption(shot.locale);
      await page.waitForTimeout(1500);
    }
    await act(page, shot.actions);
    await findSelector(page, shot.selector);
    await page.evaluate(visibleImages);

    let image;
    if (shot.row) {
      if (!shot.entry) throw new KitError('row needs an entry');
      const [listSlug, index = 0] = shot.row;
      const list = model.collections[shot.entry[0]].fields.find((f) => f.slug === listSlug);
      if (!list?.fields?.length) throw new KitError(`"${listSlug}" is not a list field of ${shot.entry[0]}`);
      const fields = model.collections[shot.entry[0]].fields;
      image = await clip(page, rowRect, { label: list.label, rowLabel: list.fields[0].label, index, fieldIndex: fields.indexOf(list), count: fields.length }, { pad, width, maxh: shot.maxh });
    } else if (shot.fields || shot.field) {
      if (!shot.entry) throw new KitError('fields and field need an entry');
      const fields = model.collections[shot.entry[0]].fields;
      const [first, last] = shot.fields ?? [shot.field, shot.field];
      const a = fields.findIndex((f) => f.slug === first);
      const b = fields.findIndex((f) => f.slug === last);
      if (a < 0 || b < 0) throw new KitError(`no field "${a < 0 ? first : last}" in ${shot.entry[0]}`);
      const indices = Array.from({ length: b - a + 1 }, (_, i) => a + i);
      image = await clip(page, fieldRect, { indices, labels: indices.map((i) => fields[i].label), count: fields.length }, { pad, width, maxh: shot.maxh });
    } else if (shot.panel) image = await clip(page, panelRect, shot.panel, { pad, width, maxh: shot.maxh });
    else if (shot.selector && shot.grow) image = await clip(page, selectorRect, [shot.selector, shot.block ?? 'start'], { pad, width, maxh: shot.maxh });
    else if (shot.selector) image = await page.locator(shot.selector).first().screenshot();
    else image = await page.screenshot();
    await page.close();
    return image;
  }

  const record = existsSync(RECORD) ? JSON.parse(readFileSync(RECORD, 'utf8')) : {};
  let failed = 0;
  for (const { group, shot } of shots) {
    try {
      const png = await take(shot);
      const file = join(SCREENS, `${shot.name}.webp`);
      mkdirSync(dirname(file), { recursive: true });
      const meta = await sharp(png).metadata();
      let image = sharp(png);
      // maxh for every kind of shot: panels, rows, fields and grow parts are clipped to it already
      const maxPx = shot.maxh ? Math.round(shot.maxh * common.deviceScaleFactor) : 0;
      if (maxPx && meta.height > maxPx) image = image.extract({ left: 0, top: 0, width: meta.width, height: maxPx });
      if (meta.width > MAX_WIDTH) image = image.resize({ width: MAX_WIDTH });
      await image.webp({ quality: 90 }).toFile(file);
      record[shot.name] = { emdash: session.emdash, siteCommit: session.commit };
      console.log(`ok   ${group}: ${shot.name}`);
    } catch (err) {
      failed++;
      console.log(`FAIL ${group}: ${shot.name}: ${err.message.split('\n')[0]}`);
    }
  }
  await browser.close();
  mkdirSync(SCREENS, { recursive: true });
  // a renamed or removed shot leaves its entry behind: drop entries without an image, and list
  // the images no shot list names any more
  for (const name of Object.keys(record)) if (!existsSync(join(SCREENS, `${name}.webp`))) delete record[name];
  const listed = new Set((await loadShots()).map(({ shot }) => shot.name));
  const unlisted = imagesIn(SCREENS).filter((name) => !listed.has(name));
  const sorted = Object.fromEntries(Object.keys(record).sort().map((k) => [k, record[k]]));
  writeFileSync(RECORD, `${JSON.stringify(sorted, null, 2)}\n`);

  if (blocked.length) console.log(`\nBlocked ${blocked.length} requests to the website's public domains (${[...blockedHosts].join(', ')}).`);
  if (external.size) console.log(`Pages also loaded files from: ${[...external].sort().join(', ')}`);
  if (unlisted.length) {
    console.log(`\nNo shot list names these images any more (renamed or removed?). Delete the ones no article uses:\n${unlisted.map((n) => `  ${relative(ROOT, SCREENS)}/${n}.webp`).join('\n')}`);
  }
  console.log(`\n${shots.length - failed} of ${shots.length} shots taken into ${relative(ROOT, SCREENS)}/. Look at each one before using it.`);
  return failed ? 1 : 0;
}

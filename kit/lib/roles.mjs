/**
 * Sample users for each role in the local copy, so the kit can show the admin as an Editor, an
 * Author or a Contributor sees it, not only as the Admin it signs in as. They're made with EmDash's
 * own flows, the way a person joins a site:
 *   1. the kit's Admin invites them; under `astro dev` EmDash keeps the invite email on this
 *      machine (its development email capture), where the kit reads the link
 *   2. they accept with a passkey, made by a virtual authenticator in the kit's browser
 *   3. later they sign in with that passkey again; the browser's session is kept in between
 * The users live only in the local copy's database: `npm run site -- reset` removes them, and the
 * next command that needs one makes it again. No email ever leaves the machine: the kit checks
 * first that EmDash keeps them (assertEmailsStayLocal).
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { KitError } from './config.mjs';
import { assertLocal, getJson } from './local.mjs';
import { PATHS } from './local-site.mjs';

/** EmDash's roles and their levels (@emdash-cms/auth Role). */
export const ROLES = { subscriber: 10, contributor: 20, author: 30, editor: 40, admin: 50 };
/** The roles below Admin that work in the admin, which `kit roles` compares by default. */
export const READER_ROLES = ['editor', 'author', 'contributor'];
export const ROLES_DIR = join(PATHS.dir, 'roles');
/** EmDash's development email provider, which keeps emails in memory instead of sending them. */
export const CONSOLE_EMAIL = 'emdash-console-email';

const capitalize = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** A role as the kit takes it ("editor"), or a KitError that lists the roles. */
export function checkRole(name) {
  const role = String(name ?? '').trim().toLowerCase();
  if (!Object.hasOwn(ROLES, role)) throw new KitError(`Unknown role "${name}". The roles are: ${Object.keys(ROLES).join(', ')}.`);
  return role;
}

/** How a role is named in the kit's messages: "Editor". */
export const roleLabel = (role) => capitalize(role);

/**
 * The sample user for a role, from guide.config.json → sampleUsers: a name, or a name and the
 * entries it owns ("posts/hello-world"). Named "Sample Editor" and so on by default. The address
 * is always <role>@example.com, a domain that can't receive email.
 */
export function sampleUser(config, role) {
  const set = config.sampleUsers?.[role];
  const name = (typeof set === 'string' ? set : set?.name) ?? `Sample ${roleLabel(role)}`;
  return { role, level: ROLES[role], name, email: `${role}@example.com`, owns: typeof set === 'object' && set?.owns ? [...set.owns] : [] };
}

/** Every entry the guide's sample users own, as [collection, slug or id, locale?]. */
export const ownedEntries = (config) =>
  Object.keys(ROLES).flatMap((role) => sampleUser(config, role).owns).map((entry) => entry.split('/'));

/** An entry of the local copy by collection and slug or id, through the Admin's API. */
export async function findEntry(site, token, [collection, slugOrId, locale]) {
  let cursor;
  do {
    const query = new URLSearchParams({ limit: '100', ...(locale ? { locale } : {}), ...(cursor ? { cursor } : {}) });
    const page = await getJson(`${site}/_emdash/api/content/${encodeURIComponent(collection)}?${query}`, { token });
    const item = (page.items ?? []).find((i) => i.id === slugOrId || i.slug === slugOrId);
    if (item) return item;
    cursor = page.nextCursor;
  } while (cursor);
  return null;
}

/**
 * Makes the sample user the owner of the entries it owns in guide.config.json, as the editor's
 * Ownership panel does. Changing only the owner leaves no draft: a published entry stays as it is.
 */
async function giveEntries(site, token, user, userId, log) {
  const given = [];
  for (const spec of user.owns) {
    const [collection, slugOrId, locale] = spec.split('/');
    let item;
    try {
      item = await findEntry(site, token, [collection, slugOrId, locale]);
    } catch (err) {
      throw new KitError(`sampleUsers.${user.role}.owns: "${spec}": ${err.message.split('\n')[0]}`);
    }
    if (!item) throw new KitError(`sampleUsers.${user.role}.owns: the local copy has no ${collection} entry "${slugOrId}"${locale ? ` in ${locale}` : ''}.`);
    if (item.authorId === userId) continue;
    await send(site, token, 'PUT', `/_emdash/api/content/${encodeURIComponent(collection)}/${item.id}${locale ? `?locale=${encodeURIComponent(locale)}` : ''}`, { authorId: userId });
    given.push(spec);
  }
  if (given.length) log(`The sample ${user.role} now owns ${given.join(', ')} in the local copy.`);
}

const LINKS = {
  invite: /\/invite\/accept\?token=([A-Za-z0-9_-]+)/,
  magic: /magic-link\/verify\?token=([A-Za-z0-9_-]+)/,
};

/**
 * The tokens of one kind of link ("invite" or "magic") in the emails the local copy kept for an
 * address, newest first. `items` is what GET /_emdash/api/dev/emails answers.
 */
export function tokensIn(items, to, kind) {
  const address = to.toLowerCase();
  return (items ?? [])
    .filter((item) => [item?.message?.to].flat().some((t) => String(t ?? '').toLowerCase() === address))
    .sort((a, b) => String(b.sentAt ?? '').localeCompare(String(a.sentAt ?? '')))
    .map((item) => `${item.message.text ?? ''}\n${item.message.html ?? ''}`.match(LINKS[kind])?.[1])
    .filter(Boolean);
}

/**
 * Whether EmDash keeps the local copy's emails on this machine, from what
 * GET /_emdash/api/settings/email answers: the development provider is chosen, or it's the only
 * one, or there's no provider at all (then nothing can be sent).
 */
export function emailsStayLocal(settings) {
  if (!settings || typeof settings !== 'object') return false;
  if (settings.selectedProviderId === CONSOLE_EMAIL) return true;
  const providers = (settings.providers ?? []).map((p) => p.pluginId);
  if (!settings.selectedProviderId && providers.length === 1 && providers[0] === CONSOLE_EMAIL) return true;
  return settings.available === false && providers.length === 0;
}

/** Throws unless EmDash keeps the local copy's emails on this machine instead of sending them. */
export async function assertEmailsStayLocal(site, token) {
  let settings;
  try {
    settings = await getJson(`${site}/_emdash/api/settings/email`, { token });
  } catch (err) {
    throw new KitError(`Couldn't check how the local copy sends email (${err.message.split('\n')[0]}), so the kit won't make sample users: an invite might leave this machine. Describe each role from the admin's source instead (kit/playbook/03-plan.md#what-each-role-sees).`);
  }
  if (!emailsStayLocal(settings)) {
    throw new KitError(`The local copy would send email through "${settings.selectedProviderId}", not keep it on this machine, so the kit won't invite sample users there: the invite could really be sent.\nIn the local copy's admin, Settings › Email, choose EmDash's development provider (${CONSOLE_EMAIL}), then run the command again. That changes only the local copy. Or describe each role from the admin's source (kit/playbook/03-plan.md#what-each-role-sees).`);
  }
}

async function devEmails(site, token) {
  try {
    return (await getJson(`${site}/_emdash/api/dev/emails`, { token })).items ?? [];
  } catch (err) {
    throw new KitError(`The local copy doesn't show the emails it kept (${err.message.split('\n')[0]}), so the kit can't make sample users with this EmDash version. Describe each role from the admin's source instead (kit/playbook/03-plan.md#what-each-role-sees).`);
  }
}

/** Waits up to `ms` for an email with a link of `kind` for `to` that isn't in `seen`. */
async function newToken(site, token, to, kind, seen, ms) {
  const until = Date.now() + ms;
  for (;;) {
    const found = tokensIn(await devEmails(site, token), to, kind).find((t) => !seen.has(t));
    if (found || Date.now() > until) return found ?? null;
    await sleep(500);
  }
}

async function send(site, token, method, path, body) {
  assertLocal(site);
  const response = await fetch(site + path, {
    method,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}`, origin: site, 'x-emdash-request': '1' },
    body: JSON.stringify(body),
  });
  const text = await response.text();
  if (!response.ok) throw new KitError(`${method} ${path} answered ${response.status}: ${text.slice(0, 300)}`);
  try {
    return JSON.parse(text)?.data;
  } catch {
    return null;
  }
}

/** The local copy's user with this address, through the Admin's API, or null. */
async function findUser(site, token, email) {
  const data = await getJson(`${site}/_emdash/api/admin/users?search=${encodeURIComponent(email)}`, { token });
  return (data.items ?? []).find((u) => u.email?.toLowerCase() === email.toLowerCase()) ?? null;
}

/**
 * Passkeys in the page (runs in the browser): accepts an invite with a new passkey
 * (mode "register"), adds one for the signed-in user (mode "add"), or signs in with one
 * (mode "signin"). The virtual authenticator answers.
 */
async function passkeyInPage({ mode, token, name }) {
  const fromB64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(s.length / 4) * 4, '=')), (c) => c.charCodeAt(0));
  const toB64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const post = async (path, body) => {
    const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json', 'x-emdash-request': '1' }, body: JSON.stringify(body) });
    const text = await r.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {}
    return { ok: r.ok, status: r.status, json, text: text.slice(0, 300) };
  };
  const ids = (list) => (list ?? []).map((c) => ({ ...c, id: fromB64(c.id) }));
  const create = async (opts) => {
    const cred = await navigator.credentials.create({
      publicKey: { ...opts, challenge: fromB64(opts.challenge), user: { ...opts.user, id: fromB64(opts.user.id) }, excludeCredentials: ids(opts.excludeCredentials) },
    });
    return {
      id: cred.id,
      rawId: toB64(cred.rawId),
      type: cred.type,
      response: { clientDataJSON: toB64(cred.response.clientDataJSON), attestationObject: toB64(cred.response.attestationObject), transports: cred.response.getTransports?.() ?? [] },
      ...(cred.authenticatorAttachment ? { authenticatorAttachment: cred.authenticatorAttachment } : {}),
    };
  };
  try {
    if (mode === 'register' || mode === 'add') {
      const [optionsPath, donePath, body] = mode === 'register'
        ? ['/_emdash/api/auth/invite/register-options', '/_emdash/api/auth/invite/complete', { token, name }]
        : ['/_emdash/api/auth/passkey/register/options', '/_emdash/api/auth/passkey/register/verify', { name }];
      const o = await post(optionsPath, body);
      if (!o.ok) return { error: `${optionsPath} answered ${o.status}: ${o.text}` };
      const credential = await create(o.json.data.options);
      const c = await post(donePath, { ...body, credential });
      return c.ok ? { ok: true } : { error: `${donePath} answered ${c.status}: ${c.text}` };
    }
    const o = await post('/_emdash/api/auth/passkey/options', {});
    if (!o.ok) return { error: `passkey/options answered ${o.status}: ${o.text}` };
    const opts = o.json.data.options;
    const cred = await navigator.credentials.get({ publicKey: { ...opts, challenge: fromB64(opts.challenge), allowCredentials: ids(opts.allowCredentials) } });
    const credential = {
      id: cred.id,
      rawId: toB64(cred.rawId),
      type: cred.type,
      response: {
        clientDataJSON: toB64(cred.response.clientDataJSON),
        authenticatorData: toB64(cred.response.authenticatorData),
        signature: toB64(cred.response.signature),
        ...(cred.response.userHandle ? { userHandle: toB64(cred.response.userHandle) } : {}),
      },
      ...(cred.authenticatorAttachment ? { authenticatorAttachment: cred.authenticatorAttachment } : {}),
    };
    const v = await post('/_emdash/api/auth/passkey/verify', { credential });
    return v.ok ? { ok: true } : { error: `passkey/verify answered ${v.status}: ${v.text}` };
  } catch (err) {
    return { error: String(err?.message ?? err) };
  }
}

/** Who the page is signed in as (runs in the browser). */
async function meInPage() {
  const r = await fetch('/_emdash/api/auth/me');
  if (!r.ok) return null;
  return (await r.json())?.data ?? null;
}

/** Marks EmDash's welcome dialog as seen, as its Get Started button does (runs in the browser). */
async function dismissWelcomeInPage() {
  await fetch('/_emdash/api/auth/me', { method: 'POST', headers: { 'content-type': 'application/json', 'x-emdash-request': '1' }, body: JSON.stringify({ action: 'dismissWelcome' }) });
}

/** Asks for a sign-in link (runs in the browser, so EmDash sees the browser's request). */
async function sendMagicLinkInPage(email) {
  const r = await fetch('/_emdash/api/auth/magic-link/send', { method: 'POST', headers: { 'content-type': 'application/json', 'x-emdash-request': '1' }, body: JSON.stringify({ email }) });
  return r.status;
}

async function verifyMagicLinkInPage(token) {
  const r = await fetch('/_emdash/api/auth/magic-link/verify', { method: 'POST', headers: { 'content-type': 'application/json', 'x-emdash-request': '1' }, body: JSON.stringify({ token }) });
  return r.ok ? null : `magic-link/verify answered ${r.status}: ${(await r.text()).slice(0, 300)}`;
}

const VIRTUAL_AUTHENTICATOR = {
  protocol: 'ctap2',
  transport: 'internal',
  hasResidentKey: true,
  hasUserVerification: true,
  isUserVerified: true,
  automaticPresenceSimulation: true,
};

/** A page on the local copy's own address that runs none of the admin's code. */
async function blankPage(context, site) {
  const page = await context.newPage();
  await page.goto(`${site}/_emdash/api/auth/mode`, { timeout: 120_000 });
  return page;
}

const savedFile = (role) => join(ROLES_DIR, `${role}.json`);

function readSaved(role) {
  try {
    return JSON.parse(readFileSync(savedFile(role), 'utf8'));
  } catch {
    return null;
  }
}

/**
 * A browser context signed in to the local copy as the sample user for `role` (not admin, which
 * the kit's development sign-in covers). Makes the user the first time, and keeps its passkey and
 * session in .local-site/roles/<role>.json for the next command. The welcome dialog is marked as
 * seen. Requests aren't limited yet: the caller adds its read-only guard afterwards.
 *
 * @param {import('playwright').Browser} browser
 * @param {object} options the context's options (viewport, locale…)
 * @param {{ site: string, token: string, user: ReturnType<typeof sampleUser>, log?: (s: string) => void }} args
 */
export async function roleContext(browser, options, { site, token, user, log = console.log }) {
  assertLocal(site);
  const saved = readSaved(user.role);
  let existing = await findUser(site, token, user.email);
  if (existing) {
    // the sample user as the guide names it, with its role, whatever changed it since
    const changes = {};
    if (existing.name !== user.name) changes.name = user.name;
    if (existing.role !== user.level) changes.role = user.level;
    if (Object.keys(changes).length) await send(site, token, 'PUT', `/_emdash/api/admin/users/${existing.id}`, changes);
    if (existing.disabled) throw new KitError(`The sample ${user.role}, ${user.email}, is disabled in the local copy. Enable it on the Users screen, or reset the local copy (npm run site -- reset).`);
    await giveEntries(site, token, user, existing.id, log);

    if (saved?.storageState && saved.email === user.email) {
      const context = await browser.newContext({ ...options, storageState: saved.storageState });
      const page = await blankPage(context, site);
      const me = await page.evaluate(meInPage).catch(() => null);
      await page.close();
      if (me?.email?.toLowerCase() === user.email && me.role === user.level) return context;
      await context.close();
    }
  }

  const context = await browser.newContext(options);
  const page = await blankPage(context, site);
  const cdp = await context.newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', { options: VIRTUAL_AUTHENTICATOR });
  let signedIn = false;

  if (!existing) {
    await assertEmailsStayLocal(site, token);
    log(`Making the sample ${user.role} in the local copy: ${user.name} (${user.email})`);
    const seen = new Set(tokensIn(await devEmails(site, token), user.email, 'invite'));
    const invited = await send(site, token, 'POST', '/_emdash/api/auth/invite', { email: user.email, role: user.level });
    // without any email provider, EmDash answers with the link instead of sending it
    const inviteToken = invited?.inviteUrl?.match(LINKS.invite)?.[1] ?? (await newToken(site, token, user.email, 'invite', seen, 15_000));
    if (!inviteToken) throw new KitError(`EmDash didn't keep the invite email for ${user.email} in the local copy, so the kit can't make the sample ${user.role}.`);
    const result = await page.evaluate(passkeyInPage, { mode: 'register', token: inviteToken, name: user.name });
    if (result.error) throw new KitError(`The sample ${user.role} couldn't accept the invite: ${result.error}`);
    signedIn = true;
    existing = await findUser(site, token, user.email);
    if (existing) await giveEntries(site, token, user, existing.id, log);
  } else if (saved?.credential && saved.email === user.email) {
    await cdp.send('WebAuthn.addCredential', { authenticatorId, credential: saved.credential });
    const result = await page.evaluate(passkeyInPage, { mode: 'signin' });
    signedIn = !result.error;
    if (!signedIn) log(`The sample ${user.role}'s passkey didn't sign in (${result.error}); using a sign-in link instead.`);
  }

  if (!signedIn) {
    // the user exists, but the kit has no passkey for it (made by hand, or .local-site/roles was
    // deleted): sign in with a link, as EmDash offers everyone
    await assertEmailsStayLocal(site, token);
    const seen = new Set(tokensIn(await devEmails(site, token), user.email, 'magic'));
    let linkToken = null;
    const until = Date.now() + 6 * 60_000;
    for (let tries = 0; !linkToken; tries++) {
      const status = await page.evaluate(sendMagicLinkInPage, user.email);
      if (status >= 400) throw new KitError(`EmDash refused a sign-in link for ${user.email} (${status}).`);
      linkToken = await newToken(site, token, user.email, 'magic', seen, 8000);
      if (linkToken) break;
      // EmDash sends at most 3 links in 5 minutes from one address, silently
      if (Date.now() > until) throw new KitError(`EmDash sent no sign-in link for ${user.email} within 6 minutes. Run the command again later, or reset the local copy (npm run site -- reset).`);
      if (tries === 0) log('Waiting for a sign-in link: EmDash sends at most 3 in 5 minutes.');
      await sleep(60_000);
    }
    const error = await page.evaluate(verifyMagicLinkInPage, linkToken);
    if (error) throw new KitError(`The sample ${user.role} couldn't sign in with its link: ${error}`);
    // a passkey for next time, so the next sign-in needs no email
    await cdp.send('WebAuthn.clearCredentials', { authenticatorId });
    const added = await page.evaluate(passkeyInPage, { mode: 'add', name: 'Guide kit' });
    if (added.error) log(`note: couldn't add a passkey for the sample ${user.role} (${added.error}); the next sign-in uses a link again.`);
  }

  const me = await page.evaluate(meInPage);
  if (me?.email?.toLowerCase() !== user.email || me.role !== user.level) {
    throw new KitError(`Signing in as the sample ${user.role} didn't work: the local copy says ${me ? `${me.email}, role ${me.role}` : 'nobody is signed in'}.`);
  }
  if (me.isFirstLogin) await page.evaluate(dismissWelcomeInPage);
  // the passkey, with its use count, for the next sign-in
  const { credentials } = await cdp.send('WebAuthn.getCredentials', { authenticatorId });
  const credential = credentials?.[0] ?? null;
  await page.close();
  mkdirSync(ROLES_DIR, { recursive: true });
  writeFileSync(savedFile(user.role), `${JSON.stringify({ role: user.role, email: user.email, id: existing?.id, credential, storageState: await context.storageState() }, null, 2)}\n`);
  return context;
}

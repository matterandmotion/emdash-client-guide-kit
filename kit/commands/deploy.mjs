/**
 * `kit deploy`: publishes the guide to Cloudflare Workers behind the Access app made by
 * `kit access setup`, then checks from outside that no address of it shows the guide to someone
 * who hasn't signed in. `kit deploy verify` runs only that last check.
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { parseArgs } from 'node:util';
import { appsAhead, findSetup, protectionProblems } from '../lib/access.mjs';
import { cloudflareApi, credentials, readWranglerConfig, WRANGLER_VERSION } from '../lib/cloudflare.mjs';
import { KitError, ROOT } from '../lib/config.mjs';

export const summary = 'Publish the guide to Cloudflare behind Access, then check it stays private.';
export const usage = `Usage: npm run deploy [-- verify] [--env-file <path>]

Publishes the guide to the Cloudflare Worker named in wrangler.jsonc:
  1. checks that an Access app protects the Worker and lets in only the people on its list
     (npm run access -- setup makes it), and that no other Access app on one of the guide's
     addresses lets people in without it; refuses to deploy otherwise
  2. npm run check, which builds the guide; stops if it fails
  3. wrangler deploy (wrangler ${WRANGLER_VERSION} through npx, unless the guide installs its own)
  4. verify: waits for the deploy to spread, then asks every address of the guide for its home
     page several times without signing in: the workers.dev address, custom domains, routes and
     the latest preview. Every answer must send the visitor to Cloudflare Access or refuse. If
     any shows the guide, the command turns off the workers.dev address and previews, and fails.

  verify   step 4 only; changes nothing

Options:
  --env-file <path>   a file with CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN (see npm run access -- help)`;

const log = (line = '') => console.log(line);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Runs wrangler: the guide's own if it installs one, otherwise a fixed version through npx. */
function wrangler(args) {
  const local = join(ROOT, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
  const env = { ...process.env, WRANGLER_SEND_METRICS: 'false' };
  let command;
  let commandArgs;
  if (existsSync(local)) [command, commandArgs] = [process.execPath, [local, ...args]];
  else {
    // under `npm run`, npm says where it is; npx sits next to it
    const npx = process.env.npm_execpath && join(dirname(process.env.npm_execpath), 'npx-cli.js');
    const pkg = `wrangler@${WRANGLER_VERSION}`;
    if (npx && existsSync(npx)) [command, commandArgs] = [process.execPath, [npx, '--yes', pkg, ...args]];
    else [command, commandArgs] = ['npx', ['--yes', pkg, ...args]];
  }
  const result = spawnSync(command, commandArgs, { cwd: ROOT, env, stdio: 'inherit', shell: command === 'npx' && process.platform === 'win32' });
  if (result.error) throw new KitError(`Couldn't run wrangler: ${result.error.message}`);
  return result.status ?? 1;
}

/** Every address the Worker answers on, from Cloudflare and wrangler.jsonc. */
export async function addressesOf(cf, config) {
  const name = encodeURIComponent(config.name);
  const urls = [];
  const script = (await cf.get(`/workers/scripts/${name}/subdomain`, { allow404: true })) ?? { enabled: false, previews_enabled: false };
  const account = script.enabled || script.previews_enabled ? await cf.get('/workers/subdomain') : null;
  if (script.enabled) urls.push({ label: 'workers.dev', url: `https://${config.name}.${account.subdomain}.workers.dev/` });
  const domains = (await cf.get('/workers/domains', { query: { service: config.name } })) ?? [];
  for (const d of domains) urls.push({ label: 'custom domain', url: `https://${d.hostname}/` });
  for (const host of config.hosts) {
    if (!urls.some((u) => new URL(u.url).hostname === host)) urls.push({ label: 'route', url: `https://${host}/` });
  }
  if (script.previews_enabled) {
    const deployments = await cf.get(`/workers/scripts/${name}/deployments`, { allow404: true });
    const version = deployments?.deployments?.[0]?.versions?.[0]?.version_id;
    if (version) urls.push({ label: 'preview of the latest version', url: `https://${version.slice(0, 8)}-${config.name}.${account.subdomain}.workers.dev/` });
  }
  return { urls, script };
}

/**
 * Asks `url` for a page without signing in. `private` when it redirects to Access sign-in or
 * refuses; `public` when it answers with anything else; `unknown` when it can't be reached.
 */
export function classify(status, location, url) {
  if ([301, 302, 303, 307, 308].includes(status) && location) {
    const to = new URL(location, url);
    if (to.hostname.endsWith('.cloudflareaccess.com') || to.pathname.startsWith('/cdn-cgi/access/')) return { verdict: 'private', how: 'sends visitors to Access sign-in' };
    return { verdict: 'public', how: `redirects to ${to.href}` };
  }
  if (status === 401 || status === 403) return { verdict: 'private', how: `refuses (${status})` };
  if (status === 404 || status >= 500) return { verdict: 'unknown', how: `answers ${status}` };
  return { verdict: 'public', how: `answers ${status} without sign-in` };
}

export async function probe(url, { fetchImpl = fetch, tries = 3, wait = 5_000 } = {}) {
  let last;
  for (let i = 1; i <= tries; i++) {
    try {
      const res = await fetchImpl(url, { redirect: 'manual', headers: { 'user-agent': 'emdash-client-guide-kit verify' } });
      last = classify(res.status, res.headers.get('location'), url);
      if (last.verdict !== 'unknown') return last;
    } catch (err) {
      last = { verdict: 'unknown', how: `can't be reached (${err.cause?.code ?? err.message})` };
    }
    if (i < tries) await sleep(wait); // a new address can take a moment to answer
  }
  return last;
}

/**
 * Asks `url` several times. Right after a change, Cloudflare's locations can answer differently
 * for a while, so one private answer proves little: any public answer counts.
 */
export async function checkAddress(url, { fetchImpl = fetch, rounds = 4, gap = 10_000 } = {}) {
  const seen = [];
  for (let i = 0; i < rounds; i++) {
    if (i) await sleep(gap);
    const r = await probe(url, { fetchImpl, wait: Math.min(gap, 5_000) });
    if (r.verdict === 'public') return r;
    seen.push(r);
  }
  const ok = seen.filter((r) => r.verdict === 'private');
  if (!ok.length) return seen.at(-1);
  return { verdict: 'private', how: `${ok[0].how} (${ok.length} of ${rounds} tries${ok.length < rounds ? '; the others got no answer' : ''})` };
}

/** The hostnames the Worker will answer on once deployed with this wrangler.jsonc. */
async function plannedHosts(cf, config) {
  const hosts = [...config.hosts];
  if (config.workersDev || config.previewUrls) {
    const { subdomain } = await cf.get('/workers/subdomain');
    if (config.workersDev) hosts.push(`${config.name}.${subdomain}.workers.dev`);
    if (config.previewUrls) hosts.push(`00000000-${config.name}.${subdomain}.workers.dev`);
  }
  const domains = (await cf.get('/workers/domains', { query: { service: config.name } })) ?? [];
  hosts.push(...domains.map((d) => d.hostname));
  return [...new Set(hosts)];
}

export async function verify(cf, config, { lock, settle = 0, rounds = 3, gap = 5_000 }) {
  const { urls, script } = await addressesOf(cf, config);
  if (!urls.length) {
    log('The Worker has no address yet: no workers.dev address, custom domain or route. Nothing to check.');
    return 0;
  }
  if (settle) {
    log(`Waiting ${settle / 1000} seconds for the deploy to reach Cloudflare's network…`);
    await sleep(settle);
  }
  log(`Checking ${urls.length} address(es) without signing in, ${rounds} times each:`);
  const results = [];
  for (const u of urls) {
    const r = await checkAddress(u.url, { rounds, gap });
    results.push({ ...u, ...r });
    log(`  ${r.verdict === 'private' ? 'ok     ' : r.verdict === 'public' ? 'PUBLIC ' : 'UNSURE '} ${u.url} (${u.label}): ${r.how}`);
  }
  const exposed = results.filter((r) => r.verdict === 'public');
  const unsure = results.filter((r) => r.verdict === 'unknown');
  if (exposed.length) {
    log('\nThe guide can be read without signing in.');
    if (lock && (script.enabled || script.previews_enabled)) {
      await cf.post(`/workers/scripts/${encodeURIComponent(config.name)}/subdomain`, { enabled: false, previews_enabled: false });
      log('Turned off its workers.dev address and previews. Deploying again turns them back on.');
    }
    const others = exposed.filter((r) => r.label !== 'workers.dev' && !r.label.startsWith('preview'));
    if (others.length) log(`Still public: ${others.map((r) => r.url).join(', ')}. Remove them under the Worker's Domains & Routes in the dashboard now.`);
    log('Then look for an Access app in the Zero Trust dashboard that lets these addresses through (a bypass or "everyone" rule, or a hostname app).');
    return 1;
  }
  if (unsure.length) {
    log(`\nCouldn't confirm ${unsure.length} address(es). Run npm run deploy -- verify again in a minute.`);
    return 1;
  }
  log('\nPrivate: every address asks for sign-in.');
  return 0;
}

export async function run(args) {
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options: { 'env-file': { type: 'string' } } });
  const action = positionals[0] ?? 'deploy';
  if (!['deploy', 'verify'].includes(action)) throw new KitError(usage);
  const config = readWranglerConfig();
  const cf = cloudflareApi(credentials({ envFile: values['env-file'] }));
  if (action === 'verify') return verify(cf, config, { lock: false });

  const found = await findSetup(cf, config.name);
  if (!found.app) {
    throw new KitError(`Nothing in Access protects the Worker "${config.name}" yet, so the guide would be public. Run first: npm run access -- setup <people…>`);
  }
  const problems = protectionProblems(found.app);
  // apps on one of the guide's hostnames (or its previews) decide before the guide's own app
  const ahead = appsAhead(found.apps, found.worker.id, await plannedHosts(cf, config));
  for (const app of ahead) {
    const own = protectionProblems(app).filter((p) => !/has no allow policy/.test(p) || protectionProblems(app).length === 1);
    if (own.length) problems.push(`the Access app "${app.name}" covers some of the guide's addresses and decides before "${found.app.name}": ${own.join('; ')}`);
  }
  if (problems.length) {
    throw new KitError(
      `Not deploying, because the guide wouldn't stay private:\n${problems.map((p) => `  - ${p}`).join('\n')}\n` +
        'Change or delete those Access apps in the Zero Trust dashboard (Access › Applications), then deploy again.',
    );
  }
  log(`Access: "${found.app.name}" protects the Worker "${config.name}".`);
  for (const app of ahead) log(`Note: the Access app "${app.name}" decides who gets in on some of the guide's addresses, instead of its readers list.`);
  log('');

  log('Checking the guide (npm run check)…');
  const check = spawnSync(process.execPath, [join(ROOT, 'kit', 'bin', 'kit.mjs'), 'check'], { cwd: ROOT, stdio: 'inherit' });
  if (check.status !== 0) throw new KitError('npm run check failed. Fix what it found, then deploy again.');

  log('\nDeploying (wrangler deploy)…');
  if (wrangler(['deploy']) !== 0) throw new KitError('wrangler deploy failed; its messages are above.');
  log('');
  return verify(cf, config, { lock: true, settle: 20_000, rounds: 4, gap: 10_000 });
}

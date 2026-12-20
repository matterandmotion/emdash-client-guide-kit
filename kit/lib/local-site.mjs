/**
 * The local copy of the website: a snapshot of the website repo at one commit, with its own
 * dependencies and a fresh database, running in dev mode on localhost. It lives in .local-site/
 * and never shares anything with the website repo or the developer's own dev database.
 */
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, openSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { connect } from 'node:net';
import { KitError, ROOT } from './config.mjs';
import { binOf } from './emdash-cli.mjs';
import { getJson, waitFor } from './local.mjs';
import { packageManagerAt, readAt } from './site-repo.mjs';

export const DIR = join(ROOT, '.local-site');
export const PATHS = {
  dir: DIR,
  site: join(DIR, 'site'),
  xdg: join(DIR, 'xdg'),
  state: join(DIR, 'state.json'),
  session: join(DIR, 'session.json'),
  installLog: join(DIR, 'install.log'),
  devLog: join(DIR, 'dev.log'),
  pid: join(DIR, 'dev.pid'),
  work: join(DIR, 'work'),
};

const readJson = (file, fallback) => {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
};
export const readState = () => readJson(PATHS.state, {});
export const writeState = (state) => {
  mkdirSync(DIR, { recursive: true });
  writeFileSync(PATHS.state, `${JSON.stringify(state, null, 2)}\n`);
};
/** The local copy's address and sign-in token, written by `kit site`. */
export const readSession = () => readJson(PATHS.session, null);

/**
 * The website's Cloudflare config, in any of its forms: Wrangler's files, or cloudflare.config.ts
 * (the Cloudflare CLI's, which EmDash's Cloudflare starters use from 1.8).
 */
export const CLOUDFLARE_CONFIGS = ['wrangler.jsonc', 'wrangler.json', 'wrangler.toml', 'cloudflare.config.ts', 'cloudflare.config.mts', 'cloudflare.config.js', 'cloudflare.config.mjs'];

/** The text of every Cloudflare config file in `dir`, joined. */
export const cloudflareConfig = (dir) => CLOUDFLARE_CONFIGS.map((f) => (existsSync(join(dir, f)) ? readFileSync(join(dir, f), 'utf8') : '')).join('\n');

/** Environment variables that could point the local copy at real resources. */
const UNSAFE_ENV = /^(CLOUDFLARE_|CF_|EMDASH_|DATABASE_URL$|NODE_ENV$)/;

/**
 * The environment the local copy runs in: no Cloudflare credentials, no EmDash or database
 * settings from this shell, and an empty config folder, so Wrangler finds no saved login.
 * `forInstall` keeps the normal config folder, which package managers read registry settings from.
 * The server runs in UTC, as hosted servers do: dates the website's pages print come out as they
 * do live, not in the developer's own time zone, which screenshots would otherwise give away.
 */
export function safeEnv({ forInstall = false } = {}) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !UNSAFE_ENV.test(k)));
  env.TZ = 'UTC';
  env.WRANGLER_SEND_METRICS = 'false';
  env.ASTRO_TELEMETRY_DISABLED = '1';
  if (!forInstall) {
    mkdirSync(PATHS.xdg, { recursive: true });
    env.XDG_CONFIG_HOME = PATHS.xdg;
  }
  return env;
}

/** Warnings about things outside the kit's control that could still reach real resources. */
export function safetyNotes() {
  const notes = [];
  if (existsSync(join(homedir(), '.wrangler'))) {
    notes.push('~/.wrangler exists (an older Wrangler login). The local copy hides the usual login folder but not this one; it only matters if the site uses remote bindings.');
  }
  const envFiles = existsSync(PATHS.site) ? readdirSync(PATHS.site).filter((f) => /^(\.env|\.dev\.vars)/.test(f) && !/example|sample|template/.test(f)) : [];
  if (envFiles.length) notes.push(`The website repo commits ${envFiles.join(', ')}; the local copy reads it. Check it holds no real credentials.`);
  if (/["']?(remote|experimental_remote)["']?\s*[:=]\s*true/.test(cloudflareConfig(PATHS.site))) {
    notes.push('The website\'s Cloudflare config marks a binding as remote: in dev it would use the real Cloudflare resource. The local copy has no Cloudflare login, so it should fail to connect rather than reach it; check with the developer before going on.');
  }
  return notes;
}

const LOCKFILES = ['package-lock.json', 'npm-shrinkwrap.json', 'pnpm-lock.yaml', 'yarn.lock', 'bun.lock', 'bun.lockb', 'package.json', 'pnpm-workspace.yaml'];

/** A fingerprint of the website's dependencies at a commit: when it changes, they're reinstalled. */
export function dependencyHash(repo, commit) {
  const hash = createHash('sha256');
  for (const file of LOCKFILES) hash.update(`${file}\u0000${readAt(repo, commit, file) ?? ''}\u0000`);
  return hash.digest('hex').slice(0, 16);
}

/**
 * Unpacks the website at `commit` into .local-site/site with `git archive`, which reads the
 * repo without touching its working tree. Everything already there is removed first (the local
 * database included), except node_modules when `keepModules` is set.
 */
export async function unpackSnapshot(repo, commit, { keepModules }) {
  mkdirSync(PATHS.site, { recursive: true });
  for (const name of readdirSync(PATHS.site)) {
    if (keepModules && name === 'node_modules') continue;
    rmSync(join(PATHS.site, name), { recursive: true, force: true });
  }
  await new Promise((resolvePromise, reject) => {
    const archive = spawn('git', ['-C', repo, 'archive', '--format=tar', commit], { stdio: ['ignore', 'pipe', 'pipe'] });
    const tar = spawn('tar', ['-x', '-f', '-', '-C', PATHS.site], { stdio: ['pipe', 'ignore', 'pipe'] });
    archive.stdout.pipe(tar.stdin);
    let errors = '';
    archive.stderr.on('data', (d) => (errors += d));
    tar.stderr.on('data', (d) => (errors += d));
    let pending = 2;
    const done = (code) => {
      if (code !== 0) reject(new KitError(`Unpacking the website at ${commit.slice(0, 7)} failed: ${errors.trim()}`));
      else if (--pending === 0) resolvePromise();
    };
    archive.on('close', done);
    tar.on('close', done);
  });
  if (existsSync(join(PATHS.site, '.gitmodules'))) {
    console.log('note: the website uses git submodules; git archive leaves them out of the local copy.');
  }
}

/** Installs the website's dependencies in the snapshot with its own package manager. */
export function installDependencies(pm) {
  const site = PATHS.site;
  const has = (f) => existsSync(join(site, f));
  const commands = {
    npm: has('package-lock.json') || has('npm-shrinkwrap.json') ? ['npm', ['ci', '--no-audit', '--no-fund']] : ['npm', ['install', '--no-audit', '--no-fund']],
    pnpm: ['pnpm', ['install', '--frozen-lockfile']],
    yarn: has('.yarnrc.yml') ? ['yarn', ['install', '--immutable']] : ['yarn', ['install', '--frozen-lockfile']],
    bun: ['bun', ['install', '--frozen-lockfile']],
  };
  const [cmd, args] = commands[pm];
  const log = openSync(PATHS.installLog, 'w');
  const result = spawnSync(cmd, args, { cwd: site, env: safeEnv({ forInstall: true }), stdio: ['ignore', log, log], shell: process.platform === 'win32' });
  if (result.error?.code === 'ENOENT') throw new KitError(`The website uses ${pm}, which isn't installed here.`);
  if (result.status !== 0) {
    const tail = readFileSync(PATHS.installLog, 'utf8').trim().split('\n').slice(-15).join('\n');
    throw new KitError(`${cmd} ${args.join(' ')} failed in the local copy (full log: ${PATHS.installLog}):\n${tail}`);
  }
}

/** True when something accepts connections on the port, on IPv4 or IPv6 loopback. */
export async function portInUse(port) {
  const tryHost = (host) =>
    new Promise((resolvePromise) => {
      const socket = connect({ port, host });
      socket.once('connect', () => {
        socket.destroy();
        resolvePromise(true);
      });
      socket.once('error', () => resolvePromise(false));
    });
  return (await tryHost('127.0.0.1')) || (await tryHost('::1'));
}

export const siteUrl = (port) => `http://localhost:${port}`;

/** True when the local copy answers EmDash's health check. */
export async function isServing(url) {
  try {
    const response = await fetch(`${url}/_emdash/api/health`);
    return response.ok;
  } catch {
    return false;
  }
}

function supportsBackground(astro, env) {
  try {
    return execFileSync(process.execPath, [astro.file, 'dev', '--help'], { cwd: PATHS.site, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).includes('--background');
  } catch {
    return false;
  }
}

/** Starts `astro dev` in the snapshot, in the background, and waits until EmDash answers. */
export async function startServer(port) {
  const env = safeEnv();
  const astro = binOf(PATHS.site, 'astro');
  let started = false;
  if (supportsBackground(astro, env)) {
    // Right after a stop, the old server's processes can still be letting go, and the new one
    // exits before it's ready; a second try a few seconds later starts it.
    for (let attempt = 1; !started; attempt++) {
      const result = spawnSync(process.execPath, [astro.file, 'dev', '--background', '--port', String(port)], { cwd: PATHS.site, env, encoding: 'utf8' });
      const output = (result.stderr || result.stdout).trim();
      started = result.status === 0;
      // astro gives a background server 30 seconds, which a first start (dependencies to
      // optimise, a fresh database) can need more than: then start it ourselves, without a limit
      if (started || /failed to start within/.test(output)) break;
      if (attempt === 1) {
        await new Promise((r) => setTimeout(r, 3000));
        continue;
      }
      const tail = devLogTail();
      throw new KitError(`astro dev didn't start, twice:\n${output.split('\n').slice(-15).join('\n')}${tail ? `\nThe end of its log (.local-site/site/.astro/dev.log):\n${tail}` : ''}`);
    }
  }
  if (!started) {
    const log = openSync(PATHS.devLog, 'w');
    const child = spawn(process.execPath, [astro.file, 'dev', '--port', String(port)], { cwd: PATHS.site, env, detached: true, stdio: ['ignore', log, log] });
    writeFileSync(PATHS.pid, String(child.pid));
    child.unref();
  }
  await waitFor(`${siteUrl(port)}/_emdash/api/health`);
}

/** Stops the local copy's dev server, if it runs. */
export function stopServer() {
  if (existsSync(PATHS.pid)) {
    const pid = Number(readFileSync(PATHS.pid, 'utf8'));
    try {
      process.kill(-pid);
    } catch {}
    rmSync(PATHS.pid, { force: true });
    return;
  }
  if (!existsSync(join(PATHS.site, 'node_modules', 'astro'))) return;
  const astro = binOf(PATHS.site, 'astro');
  spawnSync(process.execPath, [astro.file, 'dev', 'stop'], { cwd: PATHS.site, env: safeEnv(), stdio: 'ignore' });
}

/**
 * The website's public host names, as far as its config files say: Cloudflare routes, custom
 * domains and EMDASH_SITE_URL, and Astro's `site`. Screenshots block requests to them, so nothing reaches the
 * live site even when the copy writes absolute URLs into its pages.
 */
export function publicHosts(dir = PATHS.site) {
  const hosts = new Set();
  const read = (name) => (existsSync(join(dir, name)) ? readFileSync(join(dir, name), 'utf8') : '');
  const addUrl = (value) => {
    const cleaned = value.trim().replace(/\/\*.*$/, '').replace(/^\*\./, '');
    try {
      hosts.add(new URL(/^https?:\/\//.test(cleaned) ? cleaned : `https://${cleaned}`).hostname);
    } catch {}
  };
  const cloudflare = cloudflareConfig(dir);
  for (const m of cloudflare.matchAll(/["']?(?:pattern|hostname)["']?\s*[:=]\s*["'`]([^"'`]+)["'`]/g)) addUrl(m[1]);
  for (const m of cloudflare.matchAll(/["']?EMDASH_SITE_URL["']?\s*[:=]\s*["'`]([^"'`]+)["'`]/g)) addUrl(m[1]);
  // cloudflare.config.ts: domains: ["example.com", { hostname: "app.example.com", … }]
  for (const list of cloudflare.matchAll(/\bdomains\s*:\s*\[([\s\S]*?)\]/g)) {
    for (const m of list[1].matchAll(/["'`]([a-z0-9*][a-z0-9.*-]*\.[a-z]{2,})["'`]/gi)) addUrl(m[1]);
  }
  const astro = ['astro.config.mjs', 'astro.config.ts', 'astro.config.js'].map(read).join('\n');
  for (const m of astro.matchAll(/\bsite\s*:\s*["'`](https?:\/\/[^"'`]+)["'`]/g)) addUrl(m[1]);
  for (const local of ['localhost', '127.0.0.1']) hosts.delete(local);
  return [...hosts];
}

/** Waits for a stopped dev server to let go of its port. */
export async function waitUntilFree(port, timeoutMs = 30_000) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    if (!(await portInUse(port))) return;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new KitError(`The local copy didn't stop: port ${port} is still in use.`);
}

/**
 * Makes sure .local-site/site holds the website at `commit` with its dependencies installed,
 * stopping a running copy first when anything has to change. `fresh` unpacks again even when the
 * commit is the same, which throws the local database away (node_modules is kept when the
 * dependencies are unchanged). Returns the updated state.
 */
export async function prepareSnapshot({ repo, commit, port, fresh = false, why = 'a fresh database', log }) {
  let state = readState();
  const deps = dependencyHash(repo, commit);
  const current = state.commit === commit && existsSync(join(PATHS.site, 'package.json'));
  const needsUnpack = !current || fresh;
  const needsInstall = needsUnpack ? state.deps !== deps : state.deps !== deps || !existsSync(join(PATHS.site, 'node_modules'));
  if ((needsUnpack || needsInstall) && ((await isServing(siteUrl(port))) || existsSync(PATHS.pid))) {
    log('Stopping the running local copy');
    stopServer();
    await waitUntilFree(port);
  }
  if (needsUnpack) {
    const keepModules = state.deps === deps && existsSync(join(PATHS.site, 'node_modules'));
    log(`Unpacking ${current ? why : `the website at ${commit.slice(0, 12)}`}`);
    await unpackSnapshot(repo, commit, { keepModules });
    state = { commit, deps: keepModules ? deps : null };
    writeState(state);
  }
  if (state.deps !== deps || !existsSync(join(PATHS.site, 'node_modules'))) {
    const pm = packageManagerAt(repo, commit);
    log(`Installing the website's dependencies with ${pm} (log: ${PATHS.installLog.slice(ROOT.length + 1)})`);
    installDependencies(pm);
    state.deps = deps;
    writeState(state);
  }
  return state;
}

/**
 * Signs in to the local copy with EmDash's development sign-in, which only works in dev mode.
 * On a fresh database it also applies the seed. Returns an API token for the kit's commands.
 */
export async function devSignIn(url) {
  try {
    const data = await getJson(`${url}/_emdash/api/setup/dev-bypass?token=1`);
    if (!data?.token) throw new KitError('The development sign-in worked but returned no API token (this EmDash may be too old for the kit).');
    return data.token;
  } catch (err) {
    if (err.status === 403) throw new KitError("EmDash refused the development sign-in: the local copy isn't running in dev mode.");
    const cause = devLogErrors();
    if (cause) throw new KitError(`${err.message}\nEmDash's dev log says (applying the seed happens here):\n${cause}`);
    throw err;
  }
}

/** The last lines of astro's background dev log, without stack traces: why the server stopped. */
export function devLogTail(lines = 8, file = join(PATHS.site, '.astro', 'dev.log')) {
  if (!existsSync(file)) return '';
  return readFileSync(file, 'utf8')
    .split('\n')
    .filter((line) => line.trim() && !/^\s+at /.test(line) && !/^\s*(Location|Stack trace):\s*$/.test(line) && !/node_modules\//.test(line))
    .slice(-lines)
    .map((l) => `  ${l.trim()}`)
    .join('\n');
}

/** The error lines at the end of the local copy's dev server log, if any. */
export function devLogErrors(lines = 6) {
  for (const file of [join(PATHS.site, '.astro', 'dev.log'), PATHS.devLog]) {
    if (!existsSync(file)) continue;
    const errors = readFileSync(file, 'utf8')
      .split('\n')
      .filter((line) => /error|failed/i.test(line) && !/^\s+at /.test(line));
    if (errors.length) return errors.slice(-lines).map((l) => `  ${l.trim()}`).join('\n');
  }
  return '';
}

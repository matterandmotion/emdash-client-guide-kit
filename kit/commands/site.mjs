/**
 * `kit site`: the local copy of the website, for screenshots and for reading its content model.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { KitError, loadConfig, ROOT } from '../lib/config.mjs';
import { binOf, emdashCli } from '../lib/emdash-cli.mjs';
import {
  PATHS, dependencyHash, devSignIn, installDependencies, isServing, portInUse, readSession, readState, safeEnv, safetyNotes, siteUrl,
  startServer, stopServer, unpackSnapshot, writeState,
} from '../lib/local-site.mjs';
import { runMediaPhase } from '../lib/media-phase.mjs';
import { extractFileMedia, mergeSeeds, seedFingerprint } from '../lib/seed.mjs';
import { checkRepo, findSeedPath, packageManagerAt, readAt, resolveCommit } from '../lib/site-repo.mjs';

export const summary = 'Start, stop or reset the local copy of the website.';
export const usage = `Usage: npm run site [-- start | stop | status | reset]

start (the default)
  Makes sure the local copy of the website is running at http://localhost:<site.port>, and
  starts or rebuilds it when needed:
  1. unpacks the website repo at site.ref into .local-site/site (git archive: the repo itself
     is only read), when the commit changed;
  2. installs its dependencies with its own package manager, when they changed;
  3. writes the local seed: the website's seed file, with the guide's sample/seed.json (if any)
     supplying the content; a changed seed resets the copy's database;
  4. runs astro dev without Cloudflare credentials and signs in with EmDash's development
     sign-in, which applies the seed on a fresh database;
  5. loads the sample's media files through the site's API, then runs sample/local-data.mjs
     (if any) once.
  The address and an API token for the kit's other commands go to .local-site/session.json.

stop     Stops the local copy. Its database is kept.
status   Says whether it runs, and what it holds.
reset    Throws away the local copy's database and starts again from the seed.`;

const log = (line) => console.log(line);

function siteSeed(repo, commit) {
  const path = findSeedPath(repo, commit);
  if (!path) return { seed: null, baseDir: PATHS.site, path: null };
  const text = readAt(repo, commit, path);
  try {
    return { seed: JSON.parse(text), baseDir: join(PATHS.site, dirname(path)), path };
  } catch (err) {
    throw new KitError(`The website's seed file ${path} isn't valid JSON: ${err.message}`);
  }
}

function sampleSeed() {
  const file = join(ROOT, 'sample', 'seed.json');
  if (!existsSync(file)) return { seed: null, baseDir: dirname(file) };
  try {
    return { seed: JSON.parse(readFileSync(file, 'utf8')), baseDir: dirname(file) };
  } catch (err) {
    throw new KitError(`sample/seed.json isn't valid JSON: ${err.message}`);
  }
}

/** The seed the local copy starts from, and the file media to load after it. */
export function localSeed(repo, commit) {
  const site = siteSeed(repo, commit);
  const sample = sampleSeed();
  const fromSite = site.seed ? extractFileMedia(site.seed, site.baseDir) : { seed: null, media: [], skipped: [] };
  const fromSample = sample.seed ? extractFileMedia(sample.seed, sample.baseDir) : { seed: null, media: [], skipped: [] };
  let seed;
  try {
    seed = mergeSeeds(fromSite.seed, fromSample.seed);
  } catch (err) {
    throw new KitError(err.message);
  }
  const media = sample.seed?.content ? fromSample.media : fromSite.media;
  const skipped = [...fromSite.skipped, ...fromSample.skipped];
  return { seed, media, skipped, sitePath: site.path, hasSample: Boolean(sample.seed), fingerprint: seedFingerprint(seed, media) };
}

async function start({ reset = false } = {}) {
  const config = loadConfig();
  const { repo, port } = config.site;
  checkRepo(repo);
  const commit = resolveCommit(repo, config.site.ref);
  const url = siteUrl(port);
  let state = readState();
  const deps = dependencyHash(repo, commit);
  const local = localSeed(repo, commit);

  // state.dbSeed: the seed the database has been given; state.ready: the seed whose whole setup
  // (seed, media, local data) finished. Anything in between means a half-made database.
  const snapshotCurrent = state.commit === commit && existsSync(join(PATHS.site, 'package.json'));
  const ready = state.ready === local.fingerprint;
  const running = await isServing(url);
  if (!reset && snapshotCurrent && ready && running && readSession()) {
    await status();
    return 0;
  }

  if (running || existsSync(PATHS.pid)) {
    log('Stopping the running local copy');
    stopServer();
    await waitUntilFree(port);
  }
  if (!snapshotCurrent || reset || (state.dbSeed && !ready)) {
    const keepModules = state.deps === deps && existsSync(join(PATHS.site, 'node_modules'));
    const why = !snapshotCurrent
      ? `the website at ${commit.slice(0, 12)}`
      : reset
        ? 'reset: a fresh database'
        : state.dbSeed === local.fingerprint
          ? 'the last setup did not finish: a fresh database'
          : 'the seed changed: a fresh database';
    log(`Unpacking ${why}`);
    await unpackSnapshot(repo, commit, { keepModules });
    state = { commit, deps: keepModules ? deps : null };
    writeState(state);
  }
  if (state.deps !== deps || !existsSync(join(PATHS.site, 'node_modules'))) {
    const pm = packageManagerAt(repo, commit);
    log(`Installing the website's dependencies with ${pm} (log: ${relative(ROOT, PATHS.installLog)})`);
    installDependencies(pm);
    state.deps = deps;
    writeState(state);
  }
  for (const note of safetyNotes()) log(`note: ${note}`);

  if (local.seed) {
    mkdirSync(join(PATHS.site, '.emdash'), { recursive: true });
    writeFileSync(join(PATHS.site, '.emdash', 'seed.json'), JSON.stringify(local.seed));
    log(`Seed: ${local.sitePath ?? 'none'} from the website${local.hasSample ? ', content from sample/seed.json' : ''}`);
  } else log("Seed: the website has none; EmDash's built-in default applies");
  for (const s of local.skipped) log(`note: media file not loaded (only content entries are supported so far): ${s}`);

  if (await portInUse(port)) throw new KitError(`Port ${port} is already in use by something else. Stop it, or set another site.port in guide.config.json.`);
  const emdashVersion = binOf(PATHS.site, 'emdash').version;
  const fresh = state.ready !== local.fingerprint;
  state = { ...state, dbSeed: local.fingerprint, emdash: emdashVersion };
  writeState(state);
  log(`Starting the local copy (EmDash ${emdashVersion}) at ${url}`);
  await startServer(port);
  const token = await devSignIn(url);
  writeFileSync(PATHS.session, `${JSON.stringify({ url, token, emdash: emdashVersion, commit }, null, 2)}\n`);

  if (fresh) {
    const emdash = emdashCli({ siteDir: PATHS.site, url, token, env: safeEnv() });
    const files = new Set(local.media.map((m) => m.file)).size;
    if (files) {
      log(`Loading ${files} media files through the site's API`);
      await runMediaPhase({ emdash, media: local.media, workDir: PATHS.work, log });
    }
    const hook = join(ROOT, 'sample', 'local-data.mjs');
    if (existsSync(hook)) {
      log('Running sample/local-data.mjs');
      const { default: addData } = await import(pathToFileURL(hook).href);
      if (typeof addData !== 'function') throw new KitError('sample/local-data.mjs must export a default async function.');
      await addData({ url, token, emdash, log });
    }
    state = { ...state, ready: local.fingerprint, mediaFiles: files, localData: existsSync(hook) };
    writeState(state);
  }
  await status();
  return 0;
}

/** Waits for a stopped dev server to let go of its port. */
async function waitUntilFree(port, timeoutMs = 30_000) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    if (!(await portInUse(port))) return;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new KitError(`The local copy didn't stop: port ${port} is still in use.`);
}

async function status() {
  const config = loadConfig();
  const url = siteUrl(config.site.port);
  const state = readState();
  const running = await isServing(url);
  if (!state.commit) {
    log('No local copy yet. Start one with: npm run site');
    return running ? 1 : 0;
  }
  log(`Local copy:  ${running ? 'running' : 'stopped'} at ${url} (admin: ${url}/_emdash/admin)`);
  log(`Website:     ${state.commit.slice(0, 12)}, EmDash ${state.emdash ?? 'unknown'}`);
  const setup = state.ready
    ? `ready${state.mediaFiles ? `, ${state.mediaFiles} media files loaded` : ''}${state.localData ? ', sample/local-data.mjs ran' : ''}`
    : state.dbSeed
      ? 'not finished (the next start begins again with a fresh database)'
      : 'not seeded yet';
  log(`Content:     ${setup}`);
  log(`Session:     ${relative(ROOT, PATHS.session)} (address and API token for the kit's commands)`);
  return 0;
}

export async function run(args) {
  const { positionals } = parseArgs({ args, allowPositionals: true, options: {} });
  const action = positionals[0] ?? 'start';
  if (action === 'start') return start();
  if (action === 'reset') return start({ reset: true });
  if (action === 'status') return status();
  if (action === 'stop') {
    stopServer();
    log('Stopped the local copy. Its database is kept; npm run site starts it again.');
    return 0;
  }
  throw new KitError(`Unknown action "${action}". ${usage}`);
}

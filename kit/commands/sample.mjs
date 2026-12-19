/**
 * `kit sample export`: makes the guide's sample seed (sample/seed.json and sample/media/) from a
 * copy of the developer's local dev database, so the screenshots show the client's real content.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, extname, isAbsolute, join, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { KitError, loadConfig, ROOT } from '../lib/config.mjs';
import { binOf } from '../lib/emdash-cli.mjs';
import { PATHS, isServing, prepareSnapshot, safeEnv, siteUrl, startServer, stopServer, waitUntilFree } from '../lib/local-site.mjs';
import { contentOnly, danglingRefs, linkTermTranslations, looksLikePeopleData, mediaRefs, personalData, pickContent, readDatabaseIds, restoreDroppedIds, restoreStoredMedia, reviewHints, rewriteStoredIds, safeFilename, storageKeyOf } from '../lib/sample.mjs';
import { checkRepo, resolveCommit } from '../lib/site-repo.mjs';

export const summary = "export: sample/seed.json from a copy of a local database (npm run sample:export).";
export const usage = `Usage: npm run sample:export -- [options]

Makes the guide's sample content from the developer's local dev database of the website, so
screenshots show the client's real content. The database is copied first; the copy is what's
read. Writes sample/seed.json (content only, in EmDash's seed format) and sample/media/ (the
media files it uses, made smaller), replacing what was there. Then run npm run site, which
rebuilds the local copy with it.

Options:
  --database <file>  the local database to copy, relative to the website repo or absolute.
                     Without it, the kit only lists the ones it finds (SQLite files, and D1's
                     local state in .wrangler/ or .cloudflare/) and changes nothing: ask the
                     developer which one to use, and whether it holds data copied from the
                     live site.
  --skip <a,b>       leave these collections out
  --include <a,b>    keep collections the kit leaves out because their name looks like
                     people's data (submissions, forms, orders, customers, messages, bookings…),
                     after checking they hold none
  --uploads <dir>    a folder holding the database's media files, when they aren't in the
                     website repo's usual places
  --limit <n>        keep at most n entries per collection (plus their translations and every
                     entry they link to)
  --max-size <px>    the longest side of images in sample/media (default 1600: screenshots
                     are taken at twice an 800 px column)
  --keep-drafts      keep unpublished entries too (default: published only)

Media files are found in the website repo's local folders by their storage key, or, for sites
on Cloudflare R2, by briefly running the local copy on a copy of their local state
(.wrangler/state, or .cloudflare/state for sites with cloudflare.config.ts). Images inside
blocks, rich text and galleries come along too (before EmDash 1.7.1, export-seed left those
pointing at the database's media items).
Check the review list at the end: anything personal must come out of sample/seed.json.`;

const log = (line) => console.log(line);
const mb = (bytes) => `${(bytes / 1e6).toFixed(1)} MB`;

/** Where Cloudflare's local dev keeps D1 and R2 data: Wrangler's folder, and the Cloudflare CLI's (cloudflare.config.ts). */
const DEV_STATE_DIRS = ['.wrangler/state', '.cloudflare/state'];

/** Local databases in the website repo, newest first. */
function databaseCandidates(repo) {
  const found = [];
  const add = (dir, test) => {
    const full = join(repo, dir);
    if (!existsSync(full)) return;
    for (const name of readdirSync(full)) {
      if (!test(name)) continue;
      const file = join(full, name);
      const s = statSync(file);
      if (s.isFile()) found.push({ file, rel: relative(repo, file), size: s.size, mtime: s.mtime });
    }
  };
  for (const state of DEV_STATE_DIRS) add(`${state}/v3/d1/miniflare-D1DatabaseObject`, (n) => n.endsWith('.sqlite') && n !== 'metadata.sqlite');
  for (const dir of ['.', '.emdash', 'data']) add(dir, (n) => /\.(db|sqlite)$/.test(n));
  return found.sort((a, b) => b.mtime - a.mtime);
}

/** Folders the website repo ignores (its local data), except dependencies and build output. */
function ignoredFolders(repo) {
  let out = '';
  try {
    out = execFileSync('git', ['-C', repo, 'ls-files', '--others', '--ignored', '--exclude-standard', '--directory'], { encoding: 'utf8', maxBuffer: 64 << 20 });
  } catch {
    return [];
  }
  const skip = /^(node_modules|\.wrangler|\.cloudflare|dist|\.astro|\.git|\.local-site|\.next|\.cache|\.vercel|\.netlify)\/$/;
  return out.split('\n').filter((l) => l.endsWith('/') && !skip.test(l)).map((l) => join(repo, l));
}

/** Finds files named after storage keys under the given folders (a few levels deep). */
function findByName(folders, keys, depth = 5) {
  const wanted = new Set(keys);
  const found = new Map();
  const walk = (dir, level) => {
    if (level > depth || found.size === wanted.size) return;
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const full = join(dir, e.name);
      if (e.isDirectory() && e.name !== 'node_modules') walk(full, level + 1);
      else if (e.isFile() && wanted.has(e.name) && !found.has(e.name)) found.set(e.name, full);
    }
  };
  for (const folder of folders) walk(folder, 0);
  return found;
}

/** Downloads media files by key from a short-lived local copy running on a copy of the website's dev state. */
async function fetchFromDevState({ repo, commit, port, keys, into, states }) {
  log(`Running the local copy on a copy of the website's ${states.join(' and ')} to fetch ${keys.length} media files`);
  await prepareSnapshot({ repo, commit, port, fresh: true, why: 'a fresh copy of the website for the dev data', log });
  for (const state of states) cpSync(join(repo, state), join(PATHS.site, state), { recursive: true });
  const url = siteUrl(port);
  const found = new Map();
  try {
    await startServer(port);
    for (const key of keys) {
      const response = await fetch(`${url}/_emdash/api/media/file/${encodeURIComponent(key)}`);
      if (!response.ok) continue;
      const file = join(into, key);
      writeFileSync(file, Buffer.from(await response.arrayBuffer()));
      found.set(key, file);
    }
  } finally {
    stopServer();
    await waitUntilFree(port).catch(() => {});
    // throw the copied dev data away; npm run site starts from a fresh database
    await prepareSnapshot({ repo, commit, port, fresh: true, why: 'the website again for a fresh database (dev data removed)', log });
  }
  return found;
}

const RASTER = new Set(['.jpg', '.jpeg', '.png', '.webp', '.avif', '.tif', '.tiff']);

/** Copies a media file into sample/media, making raster images at most `maxSize` px and dropping their metadata. */
async function writeMedia(sharp, source, target, maxSize) {
  const ext = extname(target).toLowerCase();
  if (!sharp || !RASTER.has(ext)) {
    copyFileSync(source, target);
    return;
  }
  let image = sharp(source, { failOn: 'none' }).rotate().resize({ width: maxSize, height: maxSize, fit: 'inside', withoutEnlargement: true });
  if (ext === '.jpg' || ext === '.jpeg') image = image.jpeg({ quality: 78, mozjpeg: true });
  else if (ext === '.png') image = image.png({ compressionLevel: 9 });
  else if (ext === '.webp') image = image.webp({ quality: 78 });
  else if (ext === '.avif') image = image.avif({ quality: 55 });
  await image.toFile(target);
}

export async function run(args) {
  const { positionals, values } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      database: { type: 'string' },
      uploads: { type: 'string' },
      limit: { type: 'string' },
      'max-size': { type: 'string' },
      'keep-drafts': { type: 'boolean' },
      skip: { type: 'string' },
      include: { type: 'string' },
    },
  });
  if ((positionals[0] ?? 'export') !== 'export') throw new KitError(`Unknown action "${positionals[0]}". ${usage}`);
  const limit = values.limit === undefined ? undefined : Number(values.limit);
  if (limit !== undefined && !(Number.isInteger(limit) && limit > 0)) throw new KitError('--limit must be a whole number above 0.');
  const maxSize = values['max-size'] === undefined ? 1600 : Number(values['max-size']);
  if (!(Number.isInteger(maxSize) && maxSize >= 200)) throw new KitError('--max-size must be a whole number of pixels, 200 or more.');

  const config = loadConfig();
  const { repo, port } = config.site;
  checkRepo(repo);
  const commit = resolveCommit(repo, config.site.ref);

  // 1. the database to read, copied first
  let database = values.database ? (isAbsolute(values.database) ? values.database : resolve(repo, values.database)) : null;
  if (!database) {
    // never choose for the developer: which database holds the real content is theirs to say
    const candidates = databaseCandidates(repo);
    const list = candidates.map((c) => `  ${c.rel}  (${mb(c.size)}, changed ${c.mtime.toISOString().slice(0, 16).replace('T', ' ')} UTC)`).join('\n');
    log(
      candidates.length
        ? `Local databases in the website repo, newest first:\n${list}\n\nAsk the developer which one holds the site's content (and whether it holds data copied from the live site), then run:\n  npm run sample:export -- --database <file>`
        : 'Found no local database in the website repo. Ask the developer where it is, then run: npm run sample:export -- --database <file>',
    );
    return 0;
  }
  if (!existsSync(database)) throw new KitError(`No database at ${database}.`);
  const work = join(PATHS.dir, 'export');
  rmSync(work, { recursive: true, force: true });
  mkdirSync(join(work, 'media'), { recursive: true });
  const copy = join(work, basename(database));
  for (const suffix of ['', '-wal', '-shm']) if (existsSync(database + suffix)) copyFileSync(database + suffix, copy + suffix);
  log(`Copied ${relative(repo, database) || database} (${mb(statSync(database).size)}); reading the copy`);

  // 2. export it with the website's own EmDash
  await prepareSnapshot({ repo, commit, port, log });
  const cli = binOf(PATHS.site, 'emdash');
  const result = spawnSync(process.execPath, [cli.file, 'export-seed', '--database', copy, '--with-content=all'], {
    cwd: PATHS.site,
    env: safeEnv(),
    encoding: 'utf8',
    maxBuffer: 1 << 30,
  });
  if (result.status !== 0) throw new KitError(`emdash export-seed failed:\n${result.stderr.trim().split('\n').slice(-8).join('\n')}`);
  let exported;
  try {
    exported = JSON.parse(result.stdout);
  } catch {
    throw new KitError(`emdash export-seed didn't print a seed:\n${result.stdout.slice(0, 300)}`);
  }

  // 3. content only, published only, limited if asked
  const sample = contentOnly(exported);
  const include = new Set((values.include ?? '').split(',').map((s) => s.trim()).filter(Boolean));
  const skip = new Set((values.skip ?? '').split(',').map((s) => s.trim()).filter(Boolean));
  const labels = Object.fromEntries((exported.collections ?? []).map((c) => [c.slug, c.label ?? c.slug]));
  for (const name of [...include, ...skip]) if (!sample.content?.[name]) throw new KitError(`--include/--skip: no collection "${name}" in the export (${Object.keys(sample.content ?? {}).join(', ')})`);
  const leftOut = [];
  for (const slug of Object.keys(sample.content ?? {})) {
    const people = looksLikePeopleData(slug, labels[slug]);
    if (skip.has(slug) || (people && !include.has(slug))) {
      leftOut.push(`${slug}${people && !skip.has(slug) ? ' (looks like people\'s data)' : ''}`);
      delete sample.content[slug];
    }
  }
  // what export-seed leaves out, from the database copy: the links between translated terms,
  // and entry IDs that content stores as plain values. They become $ref: before entries are
  // picked, so --limit keeps the entries they name and seeding maps them to the new IDs.
  const ids = await readDatabaseIds(copy, Object.keys(sample.content ?? {}));
  let linked = 0;
  let stored = { rewritten: 0, termRefs: {} };
  if (ids) {
    linked = linkTermTranslations(sample.taxonomies, ids.terms);
    stored = rewriteStoredIds(sample.content ?? {}, ids);
  }
  const picked = pickContent(sample.content ?? {}, { keepDrafts: values['keep-drafts'], limit });
  sample.content = picked.content;
  const putBack = restoreDroppedIds(sample.content, stored.original);
  // images inside blocks, rich text and galleries, which export-seed leaves as stored values
  // naming the database's media items: as $media, step 4 brings their files along
  const storedMedia = ids ? restoreStoredMedia(sample.content, ids.media) : { restored: 0, unknown: 0 };
  const dangling = danglingRefs(sample.content);
  const idsFile = join(ROOT, 'sample', 'ids.json');
  rmSync(idsFile, { force: true });

  // 4. the media files it uses
  const refs = mediaRefs(sample);
  const localRefs = refs.filter((r) => storageKeyOf(r.url));
  const keys = [...new Set(localRefs.map((r) => storageKeyOf(r.url)))];
  const folders = [...(values.uploads ? [resolve(repo, values.uploads)] : []), ...ignoredFolders(repo)];
  const found = findByName(folders, keys);
  const missing = keys.filter((k) => !found.has(k));
  const states = DEV_STATE_DIRS.filter((state) => existsSync(join(repo, state)));
  if (missing.length && states.length) {
    if (await isServing(siteUrl(port))) log('The local copy is running; it will be stopped (start it again with npm run site afterwards).');
    const fetched = await fetchFromDevState({ repo, commit, port, keys: missing, into: join(work, 'media'), states });
    for (const [k, v] of fetched) found.set(k, v);
  }
  const stillMissing = keys.filter((k) => !found.has(k));

  let sharp = null;
  try {
    sharp = (await import('sharp')).default;
  } catch {
    log('note: sharp is not installed; media files are copied at full size.');
  }
  const mediaDir = join(ROOT, 'sample', 'media');
  rmSync(mediaDir, { recursive: true, force: true });
  let before = 0;
  let after = 0;
  const names = new Map();
  for (const ref of localRefs) {
    const key = storageKeyOf(ref.url);
    if (!found.has(key)) {
      ref.missing = true;
      continue;
    }
    if (!names.has(key)) {
      const name = safeFilename(ref.filename, key);
      const target = join(mediaDir, key, extname(name) ? name : `${name}${extname(key)}`);
      mkdirSync(join(mediaDir, key), { recursive: true });
      await writeMedia(sharp, found.get(key), target, maxSize);
      before += statSync(found.get(key)).size;
      after += statSync(target).size;
      names.set(key, relative(join(ROOT, 'sample'), target).split('\\').join('/'));
    }
    ref.file = names.get(key);
    delete ref.url;
  }
  // a reference whose file wasn't found would fail to load: leave the field empty instead
  const dropMissing = (value) => {
    if (Array.isArray(value)) return value.map(dropMissing);
    if (value && typeof value === 'object') {
      if (value.$media?.missing) return null;
      return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, dropMissing(v)]));
    }
    return value;
  };
  for (const key of Object.keys(sample)) if (!['$schema', 'version'].includes(key)) sample[key] = dropMissing(sample[key]);

  mkdirSync(join(ROOT, 'sample'), { recursive: true });
  writeFileSync(join(ROOT, 'sample', 'seed.json'), `${JSON.stringify(sample, null, 2)}\n`);
  if (Object.keys(stored.termRefs).length) writeFileSync(idsFile, `${JSON.stringify({ about: 'Term IDs the sample content stores as plain values, and the term each named in the developer\'s database. Seeding gives terms new IDs: sample/local-data.mjs can look each up by taxonomy, slug and locale and write the new ID.', terms: stored.termRefs }, null, 2)}\n`);
  rmSync(work, { recursive: true, force: true });

  // 5. what was written, and what to review
  const counts = Object.entries(sample.content).map(([c, e]) => `${c} ${e.length}`).join(', ');
  log(`\nWrote sample/seed.json: ${counts || 'no content'}`);
  if (leftOut.length) log(`  left out these collections: ${leftOut.join(', ')} (--include <slug> keeps one that holds no personal data)`);
  if (picked.drafts) log(`  left out ${picked.drafts} unpublished entries${values['keep-drafts'] ? '' : ' (--keep-drafts keeps them)'}`);
  if (limit) log(`  --limit ${limit}: left out ${picked.limited}; kept ${picked.added} more because kept entries link to them`);
  log(`Wrote sample/media/: ${names.size} files, ${mb(after)} (from ${mb(before)}; images at most ${maxSize} px, metadata removed)`);
  if (after > 50e6) log(`  that's a lot for a git repo; --limit <n> keeps fewer entries per collection`);
  if (stillMissing.length) log(`  ${stillMissing.length} media files weren't found and those fields are left empty: ${stillMissing.slice(0, 5).join(', ')}${stillMissing.length > 5 ? '…' : ''} (point at their folder with --uploads)`);
  const external = refs.length - localRefs.length;
  if (external) log(`  ${external} media references point at other sites; EmDash downloads them when seeding`);
  if (dangling.length) log(`  warning: ${dangling.length} references point at entries that aren't in the sample: ${dangling.slice(0, 3).join('; ')}`);
  if (!ids) log('  note: this Node has no built-in SQLite, so term translations, stored IDs and images inside blocks and rich text were not restored (Node 22.13 or newer has it)');
  if (storedMedia.restored) log(`  carried over ${storedMedia.restored} images and files inside blocks, rich text and galleries (export-seed leaves those out)`);
  if (storedMedia.unknown) log(`  warning: ${storedMedia.unknown} images name media items the database doesn't have; they won't show in the local copy`);
  if (linked) log(`  linked ${linked} translated taxonomy terms (export-seed leaves those links out)`);
  if (stored.rewritten) log(`  ${stored.rewritten - putBack} entry IDs stored in content now point at the seeded entries${putBack ? `; ${putBack} name entries left out (drafts…) and keep their old ID, as on the live site` : ''}`);
  if (Object.keys(stored.termRefs).length) log(`  ${Object.keys(stored.termRefs).length} term IDs stored in content can't be mapped by seeding: see sample/ids.json, and fix them in sample/local-data.mjs`);

  const personal = personalData(sample);
  if (personal.length) {
    log(`\nReview before committing: ${personal.length} strings look like personal data. Remove or replace any that aren't public:`);
    for (const p of personal.slice(0, 30)) log(`  ${p.path}: ${p.kind} ${p.value}`);
    if (personal.length > 30) log(`  … and ${personal.length - 30} more`);
  } else log('\nNo email addresses or phone numbers found. Still read sample/seed.json for anything private before committing.');
  const hints = reviewHints(sample);
  if (hints.length) {
    log('\nAlso check (remove what the guide doesn\'t need):');
    for (const h of hints.slice(0, 30)) log(`  ${h}`);
  }
  log('\nNext: npm run site (rebuilds the local copy with this sample)');
  return 0;
}

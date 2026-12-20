/**
 * Loads the seed's file media into the local copy through the site's own API: uploads each file
 * once (`emdash media upload`), then writes the image values into the entries that use them
 * (`emdash content update`). Used instead of EmDash's `$media.file`, which only exists from EmDash
 * 1.5 and, before 1.7.1, didn't work where the site runs in workerd (kit/lib/seed.mjs says more).
 */
import { copyFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';

/** Runs `task` over `items`, `limit` at a time, in order of completion. */
async function eachLimit(items, limit, task) {
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      await task(items[i], i);
    }
  });
  await Promise.all(workers);
}

/** Sets `value` at `path` inside `target`, creating objects and arrays on the way. */
export function setAt(target, path, value) {
  let node = target;
  for (let i = 0; i < path.length - 1; i++) {
    const key = path[i];
    if (node[key] === null || typeof node[key] !== 'object') node[key] = typeof path[i + 1] === 'number' ? [] : {};
    node = node[key];
  }
  node[path.at(-1)] = value;
}

/** The value EmDash stores for an image or file field, built from an uploaded media item. */
export function mediaValue(item, ref) {
  return {
    provider: 'local',
    id: item.id,
    ...(ref.alt ?? item.alt ? { alt: ref.alt ?? item.alt } : {}),
    ...(ref.caption ? { caption: ref.caption } : {}),
    ...(item.width ? { width: item.width } : {}),
    ...(item.height ? { height: item.height } : {}),
    mimeType: item.mimeType,
    filename: item.filename,
    meta: { storageKey: item.storageKey },
  };
}

/** The asset EmDash stores for a rich-text or gallery image, built from an uploaded media item. */
export function assetValue(item) {
  const url = `/_emdash/api/media/file/${item.storageKey.split('/').map(encodeURIComponent).join('/')}`;
  return { _type: 'reference', _ref: item.id, url, provider: 'local' };
}

/**
 * @param {object} options
 * @param {(...args: string[]) => Promise<any>} options.emdash the site's CLI (kit/lib/emdash-cli.mjs)
 * @param {import('./seed.mjs').MediaRef[]} options.media
 * @param {string} options.workDir a scratch folder (removed afterwards)
 * @param {(line: string) => void} options.log
 */
export async function runMediaPhase({ emdash, media, workDir, log }) {
  if (!media.length) return { files: 0, entries: 0 };
  rmSync(workDir, { recursive: true, force: true });
  mkdirSync(workDir, { recursive: true });

  // 1. upload each distinct file once, under its original filename
  const files = [...new Set(media.map((m) => m.file))];
  const uploaded = new Map();
  let done = 0;
  await eachLimit(files, 4, async (file, i) => {
    const ref = media.find((m) => m.file === file);
    const dir = join(workDir, String(i));
    mkdirSync(dir);
    const named = join(dir, ref.filename || basename(file));
    copyFileSync(file, named);
    const args = ['media', 'upload', named];
    if (ref.alt) args.push('--alt', ref.alt);
    if (ref.caption) args.push('--caption', ref.caption);
    uploaded.set(file, await emdash(...args));
    if (++done % 25 === 0 || done === files.length) log(`  uploaded ${done} of ${files.length} media files`);
  });

  // 2. find each entry and write its media fields
  const byEntry = new Map();
  for (const m of media) {
    const key = `${m.collection}\u0000${m.entry.id}`;
    if (!byEntry.has(key)) byEntry.set(key, []);
    byEntry.get(key).push(m);
  }
  const idsBySlug = new Map();
  async function findId(collection, entry) {
    if (!entry.slug) return entry.id; // EmDash keeps the seed's id when an entry has no slug
    const listKey = `${collection}\u0000${entry.locale ?? ''}`;
    if (!idsBySlug.has(listKey)) {
      const ids = new Map();
      let cursor;
      do {
        const args = ['content', 'list', collection, '--limit', '100'];
        if (entry.locale) args.push('--locale', entry.locale);
        if (cursor) args.push('--cursor', cursor);
        const page = await emdash(...args);
        for (const item of page.items ?? []) ids.set(item.slug, item.id);
        cursor = page.nextCursor;
      } while (cursor);
      idsBySlug.set(listKey, ids);
    }
    return idsBySlug.get(listKey).get(entry.slug);
  }

  let entries = 0;
  const missing = [];
  // one entry at a time: translations share some fields, and saving one copies those to the
  // others, so parallel saves of one translation group collide
  await eachLimit([...byEntry.values()], 1, async (refs) => {
    const { collection, entry } = refs[0];
    const id = await findId(collection, entry);
    if (!id) {
      missing.push(`${collection} ${entry.locale ?? ''}/${entry.slug ?? entry.id}`);
      return;
    }
    for (let attempt = 1; ; attempt++) {
      try {
        await writeMedia(collection, id, entry, refs);
        break;
      } catch (err) {
        if (attempt >= 3 || !/changed while|conflict|_rev|revision/i.test(err.message)) throw err;
      }
    }
    entries++;
  });

  async function writeMedia(collection, id, entry, refs) {
    const current = await emdash('content', 'get', collection, id, '--raw');
    const patch = {};
    for (const ref of refs) {
      const [field, ...rest] = ref.path;
      if (!(field in patch)) patch[field] = structuredClone(current.data?.[field] ?? null);
      const value = ref.asset ? assetValue(uploaded.get(ref.file)) : mediaValue(uploaded.get(ref.file), ref);
      if (rest.length) {
        if (patch[field] === null || typeof patch[field] !== 'object') patch[field] = typeof rest[0] === 'number' ? [] : {};
        setAt(patch[field], rest, value);
      } else patch[field] = value;
    }
    const file = join(workDir, `${collection}-${id}.json`);
    writeFileSync(file, JSON.stringify(patch));
    const args = ['content', 'update', collection, id, '--rev', current._rev, '--file', file];
    if (entry.status !== 'published') args.push('--draft');
    await emdash(...args);
  }
  rmSync(workDir, { recursive: true, force: true });
  if (missing.length) log(`  couldn't find ${missing.length} entries to add media to: ${missing.slice(0, 5).join(', ')}`);
  return { files: files.length, entries, missing };
}

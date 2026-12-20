/**
 * Reads and checks guide.config.json (described by kit/schema/guide.config.schema.json).
 *
 *   const config = loadConfig();
 *   config.site.repo   // absolute path to the website repo
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The guide's root folder: the one that holds kit/ and guide.config.json. */
export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const CONFIG_FILE = join(ROOT, 'guide.config.json');

/** A problem the person running the command can fix; printed without a stack trace. */
export class KitError extends Error {}

/**
 * Whether the guide's own packages are installed (`npm install` in the guide). The kit's commands
 * run without them, but the guide's build needs them, and so does the local copy: it lives inside
 * the guide, and its dev server also reads the guide's tsconfig.json, whose base config is in
 * the guide's node_modules.
 */
export const guidePackagesInstalled = (root = ROOT) => existsSync(join(root, 'node_modules', 'astro', 'package.json'));

const DEFAULTS = { language: 'en', ref: 'HEAD', port: 4340 };

/**
 * Checks a parsed config and fills in the defaults. Throws a KitError listing every problem.
 * @param {unknown} raw
 * @param {string} [root] the folder relative paths are resolved from
 */
export function checkConfig(raw, root = ROOT) {
  const problems = [];
  const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
  if (!isObject(raw)) throw new KitError('guide.config.json must hold a JSON object.');

  const known = ['$schema', 'title', 'description', 'language', 'site', 'contact', 'documented', 'privacy', 'sampleUsers'];
  for (const key of Object.keys(raw)) if (!known.includes(key)) problems.push(`unknown setting "${key}"`);

  if (typeof raw.title !== 'string' || !raw.title.trim()) problems.push('"title" must be a non-empty string');
  for (const key of ['description', 'language', 'contact']) {
    if (raw[key] !== undefined && typeof raw[key] !== 'string') problems.push(`"${key}" must be a string`);
  }

  const site = raw.site;
  if (!isObject(site)) problems.push('"site" must be an object with at least "repo"');
  else {
    for (const key of Object.keys(site)) if (!['repo', 'url', 'ref', 'port'].includes(key)) problems.push(`unknown setting "site.${key}"`);
    if (site.url !== undefined && site.url !== '' && !/^https?:\/\/[^/\s]+/.test(site.url)) problems.push('"site.url" must be the live website\'s address, starting with https://');
    if (typeof site.repo !== 'string' || !site.repo.trim()) problems.push('"site.repo" must be the path to the website repo');
    if (site.ref !== undefined && (typeof site.ref !== 'string' || !site.ref.trim())) problems.push('"site.ref" must be a non-empty string');
    if (site.port !== undefined && !(Number.isInteger(site.port) && site.port >= 1024 && site.port <= 65535)) {
      problems.push('"site.port" must be a whole number from 1024 to 65535');
    }
  }

  const documented = raw.documented;
  if (documented !== undefined) {
    if (!isObject(documented)) problems.push('"documented" must be an object');
    else {
      for (const key of Object.keys(documented)) if (!['emdash', 'siteCommit'].includes(key)) problems.push(`unknown setting "documented.${key}"`);
      for (const key of ['emdash', 'siteCommit']) {
        const v = documented[key];
        if (v !== undefined && v !== null && typeof v !== 'string') problems.push(`"documented.${key}" must be a string or null`);
      }
    }
  }

  const privacy = raw.privacy;
  if (privacy !== undefined) {
    if (!isObject(privacy)) problems.push('"privacy" must be an object');
    else {
      for (const key of Object.keys(privacy)) if (key !== 'allow') problems.push(`unknown setting "privacy.${key}"`);
      if (privacy.allow !== undefined && !(Array.isArray(privacy.allow) && privacy.allow.every((a) => typeof a === 'string'))) problems.push('"privacy.allow" must be a list of email addresses');
    }
  }

  const sampleUsers = raw.sampleUsers;
  if (sampleUsers !== undefined) {
    const roles = ['editor', 'author', 'contributor', 'subscriber'];
    if (!isObject(sampleUsers)) problems.push('"sampleUsers" must be an object, such as { "editor": "Mia Sato" }');
    else {
      for (const [role, user] of Object.entries(sampleUsers)) {
        const at = `"sampleUsers.${role}"`;
        if (!roles.includes(role)) problems.push(`${at}: the roles are ${roles.join(', ')} (the Admin is the kit's own)`);
        else if (typeof user === 'string') {
          if (!user.trim()) problems.push(`${at} must be a name`);
        } else if (!isObject(user)) problems.push(`${at} must be a name, or { "name": …, "owns": […] }`);
        else {
          for (const key of Object.keys(user)) if (!['name', 'owns'].includes(key)) problems.push(`unknown setting ${at.slice(0, -1)}.${key}"`);
          if (user.name !== undefined && (typeof user.name !== 'string' || !user.name.trim())) problems.push(`${at.slice(0, -1)}.name" must be a name`);
          if (user.owns !== undefined && !(Array.isArray(user.owns) && user.owns.every((e) => typeof e === 'string' && /^[^/\s]+\/[^/\s]+(\/[^/\s]+)?$/.test(e)))) {
            problems.push(`${at.slice(0, -1)}.owns" must list entries as "<collection>/<slug or id>", such as "posts/hello-world"`);
          }
        }
      }
    }
  }

  if (problems.length) throw new KitError(`guide.config.json has problems:\n${problems.map((p) => `  - ${p}`).join('\n')}`);

  return {
    title: raw.title,
    description: raw.description ?? '',
    language: raw.language ?? DEFAULTS.language,
    site: {
      repo: isAbsolute(site.repo) ? site.repo : resolve(root, site.repo),
      url: site.url || null,
      ref: site.ref ?? DEFAULTS.ref,
      port: site.port ?? DEFAULTS.port,
    },
    contact: raw.contact ?? '',
    documented: { emdash: documented?.emdash ?? null, siteCommit: documented?.siteCommit ?? null },
    privacy: { allow: privacy?.allow ?? [] },
    sampleUsers: { ...(sampleUsers ?? {}) },
  };
}

/** Reads guide.config.json from the guide's root and checks it. */
export function loadConfig(file = CONFIG_FILE) {
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    throw new KitError(`No guide.config.json at ${file}.`);
  }
  let raw;
  try {
    raw = JSON.parse(text);
  } catch (err) {
    throw new KitError(`guide.config.json isn't valid JSON: ${err.message}`);
  }
  return checkConfig(raw, dirname(file));
}

/**
 * Changes settings in guide.config.json, keeping the rest of the file as it is.
 * @param {(raw: any) => void} change edits the parsed file in place
 */
export function updateConfigFile(change, file = CONFIG_FILE) {
  const raw = JSON.parse(readFileSync(file, 'utf8'));
  change(raw);
  checkConfig(raw, dirname(file));
  writeFileSync(file, `${JSON.stringify(raw, null, 2)}\n`);
}

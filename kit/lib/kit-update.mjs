/**
 * Plans and applies `kit update`: brings a guide's kit to a newer version without touching what
 * belongs to the guide. Three versions of each file take part:
 * - the guide's own copy
 * - the base: the file as the guide's current kit version shipped it (null when unknown)
 * - the target: the file as the new kit version ships it
 *
 * The target's kit/manifest.json says which files are the kit's (`kitFiles`, replaced) and
 * which are the template's starting points that belong to the guide (`templateFiles`: added
 * when missing, updated only when the guide never changed them).
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, rmdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, sep } from 'node:path';

export const DEFAULT_REPOSITORY = 'https://github.com/matterandmotion/emdash-client-guide-kit';
// Manifests before 0.3.0 don't list their files; these are what those versions shipped.
const KIT_FILES = ['kit', 'AGENTS.md', 'CLAUDE.md', 'CONTRIBUTING.md', 'CHANGELOG.md'];
const TEMPLATE_FILES = ['.github/workflows/test.yml', '.gitignore', '.node-version', 'astro.config.mjs', 'public/_headers', 'src/content.config.ts', 'src/styles/custom.css', 'tsconfig.json', 'wrangler.jsonc'];
const PACKAGE_SECTIONS = ['scripts', 'dependencies', 'devDependencies', 'engines'];
// npm before this wrote lockfiles without some optional packages, which `npm ci` on GitHub's
// runners then refuses.
export const NPM_LOCKFILE_OK = '11.21.0';

/** Compares "1.2.3" (or "v1.2.3") versions: negative, 0 or positive. */
export function compareVersions(a, b) {
  const parts = (v) => String(v).replace(/^v/, '').split(/[.-]/).slice(0, 3).map((n) => Number.parseInt(n, 10) || 0);
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
}

export function readManifest(root) {
  const file = join(root, 'kit', 'manifest.json');
  if (!existsSync(file)) return null;
  return JSON.parse(readFileSync(file, 'utf8'));
}

/** Every file under `rel` (a file or a folder) in `root`, as forward-slash paths. */
function filesUnder(root, rel) {
  const path = join(root, rel);
  if (!existsSync(path)) return [];
  if (!statSync(path).isDirectory()) return [rel];
  const out = [];
  for (const entry of readdirSync(path, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.DS_Store') continue;
    out.push(...filesUnder(root, `${rel}/${entry.name}`));
  }
  return out;
}

const read = (root, rel) => (root && existsSync(join(root, rel)) ? readFileSync(join(root, rel)) : null);
const same = (a, b) => a !== null && b !== null && a.equals(b);

/**
 * What `kit update` would change in the guide at `guide`, for the kit at `target`, with `base`
 * (the guide's current kit version, or null) to tell the guide's own changes from the kit's.
 */
export function planUpdate({ guide, base, target }) {
  const manifest = readManifest(target);
  if (!manifest) throw new Error(`${target} has no kit/manifest.json`);
  const kitFiles = manifest.kitFiles ?? KIT_FILES;
  const templateFiles = manifest.templateFiles ?? TEMPLATE_FILES;

  const inTarget = new Set(kitFiles.flatMap((rel) => filesUnder(target, rel)));
  const inGuide = new Set(kitFiles.flatMap((rel) => filesUnder(guide, rel)));
  const kit = { add: [], change: [], remove: [], editedHere: base ? [] : null };
  for (const rel of [...inTarget].sort()) {
    if (!inGuide.has(rel)) kit.add.push(rel);
    else if (!same(read(guide, rel), read(target, rel))) kit.change.push(rel);
  }
  for (const rel of [...inGuide].sort()) if (!inTarget.has(rel)) kit.remove.push(rel);
  if (base) {
    for (const rel of [...inGuide].sort()) {
      const original = read(base, rel);
      if (!same(read(guide, rel), original) && (inTarget.has(rel) ? !same(read(guide, rel), read(target, rel)) : true)) kit.editedHere.push(rel);
    }
  }

  const template = { add: [], update: [], customized: [] };
  for (const rel of templateFiles) {
    const [mine, original, next] = [read(guide, rel), read(base, rel), read(target, rel)];
    if (next === null || same(mine, next)) continue;
    if (mine === null) {
      // the guide deleted a file its kit version already had: respect that
      if (original === null) template.add.push(rel);
    } else if (same(mine, original)) template.update.push(rel);
    // the guide changed it; worth a look only when the kit changed it too (or we can't tell)
    else if (original === null || !same(original, next)) template.customized.push({ file: rel, kitChanged: original !== null });
  }

  const pkg = mergePackage(readJson(guide, 'package.json'), base ? readJson(base, 'package.json') : null, readJson(target, 'package.json'));

  return {
    from: readManifest(guide)?.version ?? null,
    to: manifest.version,
    baseKnown: Boolean(base),
    kitFiles,
    kit,
    template,
    package: pkg,
  };
}

function readJson(root, rel) {
  const text = read(root, rel);
  return text === null ? null : JSON.parse(text.toString('utf8'));
}

/**
 * Brings the kit's package.json changes into the guide's: adds what the kit added, updates what
 * the guide left as the kit had it, and lists the rest for the developer.
 */
export function mergePackage(mine, original, next) {
  const result = { pkg: mine, changes: [], conflicts: [], notes: [] };
  if (!mine || !next) return result;
  const pkg = structuredClone(mine);
  for (const section of PACKAGE_SECTIONS) {
    const [m, o, n] = [mine[section] ?? {}, original?.[section] ?? {}, next[section] ?? {}];
    for (const [key, value] of Object.entries(n)) {
      if (m[key] === value) continue;
      const name = `${section}.${key}`;
      if (m[key] === undefined) {
        if (original && o[key] !== undefined) result.notes.push(`${name}: removed in this guide; the kit has ${JSON.stringify(value)}`);
        else {
          pkg[section] = { ...(pkg[section] ?? {}), [key]: value };
          result.changes.push({ name, from: null, to: value });
        }
      } else if (original && m[key] === o[key]) {
        pkg[section][key] = value;
        result.changes.push({ name, from: m[key], to: value });
      } else result.conflicts.push({ name, mine: m[key], kit: value });
    }
    if (original) {
      for (const key of Object.keys(o)) {
        if (n[key] === undefined && m[key] === o[key]) result.notes.push(`${section}.${key}: the kit no longer uses it; remove it if this guide doesn't either`);
      }
    }
  }
  if (result.changes.length) result.pkg = pkg;
  return result;
}

/** Applies a plan: copies files from `target` into `guide`, removes the kit's old files. */
export function applyUpdate({ guide, target, plan }) {
  const copy = (rel) => {
    mkdirSync(dirname(join(guide, rel)), { recursive: true });
    writeFileSync(join(guide, rel), readFileSync(join(target, rel)));
  };
  for (const rel of [...plan.kit.add, ...plan.kit.change, ...plan.template.add, ...plan.template.update]) copy(rel);
  for (const rel of plan.kit.remove) {
    rmSync(join(guide, rel));
    // drop folders the removal left empty, up to the guide's root
    for (let dir = dirname(join(guide, rel)); dir !== guide && readdirSync(dir).length === 0; dir = dirname(dir)) rmdirSync(dir);
  }
  if (plan.package.changes.length) writeFileSync(join(guide, 'package.json'), `${JSON.stringify(plan.package.pkg, null, 2)}\n`);
}

/** The CHANGELOG sections after `from`, up to `to`, plus "Unreleased" when the target has one. */
export function changelogSince(text, from, to) {
  const sections = text.split(/^(?=## )/m).slice(1);
  return sections
    .filter((section) => {
      const name = section.match(/^## (\S+)/)?.[1] ?? '';
      if (name === 'Unreleased') return true;
      return compareVersions(name, from ?? '0.0.0') > 0 && compareVersions(name, to) <= 0;
    })
    .map((s) => s.trimEnd())
    .join('\n\n');
}

/** A diff of one file between two folders, labelled with its path. Empty when they're equal. */
export function diffBetween(rel, fromRoot, toRoot) {
  const [a, b] = [join(fromRoot, rel), join(toRoot, rel)];
  try {
    execFileSync('git', ['diff', '--no-index', '--no-color', a, b], { encoding: 'utf8' });
    return '';
  } catch (err) {
    if (err.status !== 1) throw err;
    // git labels the files by their full paths; show the guide-relative one instead
    const label = (p) => p.split(sep).join('/').replace(/^\//, '');
    return err.stdout.replaceAll(label(a), rel).replaceAll(label(b), rel).replace(/^diff --git .*\n(index .*\n)?/m, '');
  }
}

/** The npm version from npm's user agent (set under `npm run`), or `npm --version`. */
export function npmVersion() {
  const agent = process.env.npm_config_user_agent?.match(/\bnpm\/(\d+\.\d+\.\d+)/);
  if (agent) return agent[1];
  try {
    return execFileSync('npm', ['--version'], { encoding: 'utf8', shell: process.platform === 'win32' }).trim();
  } catch {
    return null;
  }
}


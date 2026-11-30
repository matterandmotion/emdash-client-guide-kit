/**
 * Read-only access to the website's git repository. Nothing here writes to it: files are read
 * from a commit with `git show`, never from the working tree, so uncommitted changes and local
 * databases in the website repo are never touched.
 */
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { KitError } from './config.mjs';

/** Runs git in the website repo and returns its output (trimmed). */
export function git(repo, args, { encoding = 'utf8' } = {}) {
  try {
    const out = execFileSync('git', ['-C', repo, ...args], { encoding, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 256 << 20 });
    return encoding ? out.trim() : out;
  } catch (err) {
    const message = String(err.stderr || err.message).trim();
    throw new KitError(`git ${args.join(' ')} failed in ${repo}: ${message}`);
  }
}

/** Checks the website repo exists and is a git repository. */
export function checkRepo(repo) {
  if (!existsSync(repo)) throw new KitError(`The website repo isn't there: ${repo} (site.repo in guide.config.json).`);
  try {
    execFileSync('git', ['-C', repo, 'rev-parse', '--git-dir'], { stdio: 'ignore' });
  } catch {
    throw new KitError(`${repo} isn't a git repository. site.repo must point at the website's git checkout.`);
  }
}

/** The full commit hash a ref (HEAD, a branch, a tag) points at. */
export function resolveCommit(repo, ref) {
  return git(repo, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]);
}

/** A file's text at a commit, or null when the commit has no such file. */
export function readAt(repo, commit, path) {
  try {
    return execFileSync('git', ['-C', repo, 'show', `${commit}:${path}`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 256 << 20 });
  } catch {
    return null;
  }
}

/** The website's package.json at a commit (parsed), or null. */
export function packageJsonAt(repo, commit) {
  const text = readAt(repo, commit, 'package.json');
  if (text === null) return null;
  try {
    return JSON.parse(text);
  } catch {
    throw new KitError(`The website's package.json at ${commit.slice(0, 7)} isn't valid JSON.`);
  }
}

/**
 * Where EmDash finds the website's seed file, in EmDash's own order: .emdash/seed.json, then
 * package.json's "emdash": { "seed": ... }, then seed/seed.json. Returns the repo-relative path,
 * or null when the site has none (EmDash then uses its built-in default).
 */
export function findSeedPath(repo, commit) {
  const has = (path) => readAt(repo, commit, path) !== null;
  if (has('.emdash/seed.json')) return '.emdash/seed.json';
  const declared = packageJsonAt(repo, commit)?.emdash?.seed;
  if (typeof declared === 'string' && has(declared.replace(/^\.\//, ''))) return declared.replace(/^\.\//, '');
  if (has('seed/seed.json')) return 'seed/seed.json';
  return null;
}

/** The website's package manager, from the lockfile at a commit. */
export function packageManagerAt(repo, commit) {
  const declared = packageJsonAt(repo, commit)?.packageManager;
  if (typeof declared === 'string') {
    const name = declared.split('@')[0];
    if (['npm', 'pnpm', 'yarn', 'bun'].includes(name)) return name;
  }
  if (readAt(repo, commit, 'pnpm-lock.yaml') !== null) return 'pnpm';
  if (readAt(repo, commit, 'yarn.lock') !== null) return 'yarn';
  if (readAt(repo, commit, 'bun.lock') !== null || readAt(repo, commit, 'bun.lockb') !== null) return 'bun';
  return 'npm';
}

/** The EmDash version range the website asks for in package.json, or null. */
export function emdashRangeAt(repo, commit) {
  const pkg = packageJsonAt(repo, commit);
  return pkg?.dependencies?.emdash ?? pkg?.devDependencies?.emdash ?? null;
}

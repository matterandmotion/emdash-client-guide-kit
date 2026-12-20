/**
 * `kit update`: brings this guide's kit to a newer version. Shows the plan; changes files only
 * with --apply. Everything it needs is imported up front, because it replaces kit/ while running.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { guidePackagesInstalled, KitError, ROOT } from '../lib/config.mjs';
import { applyUpdate, changelogSince, compareVersions, DEFAULT_REPOSITORY, diffBetween, NPM_LOCKFILE_OK, npmVersion, planUpdate, readManifest } from '../lib/kit-update.mjs';

export const summary = "Bring this guide's kit to a newer version. Shows what would change; --apply does it.";
export const usage = `Usage: npm run kit -- update [<version>] [--apply] [--from <folder>]

Brings this guide's kit to a newer version, the latest release unless <version> (e.g. 0.3.0)
names one. Without --apply it only shows what would change.

  --apply          make the changes, then run npm install if package.json changed
  --from <folder>  take the new kit from a copy of the kit's repo on this machine, not GitHub
  --guide <folder> the guide to update (default: the one this kit is in). To update a guide
                   made before 0.3.0, which has no update command yet, run the newer kit's
                   command on it:
                     git clone --depth 1 https://github.com/matterandmotion/emdash-client-guide-kit ../kit-new
                     node ../kit-new/kit/bin/kit.mjs update --guide . --from ../kit-new

What it changes:
  - replaces the kit's own files: kit/, AGENTS.md, CLAUDE.md, CONTRIBUTING.md, CHANGELOG.md
  - adds the template's new files (for example wrangler.jsonc), and updates the ones this guide
    never changed
  - adds the kit's new npm scripts and dependencies to package.json
It never touches the guide's own files: the articles, screenshots, shots/, sample/,
guide.config.json, coverage.json, NOTES.md, README.md.

A file both this guide and the kit changed is left as it is, with the kit's change shown, to
bring over by hand. --apply needs those files committed in git, so the update is one change to
review and, if needed, undo.`;

function git(args, options = {}) {
  return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...options });
}

/** Clones one tag of the kit into a new folder under `into`; null when that fails. */
function cloneTag(url, version, into) {
  const dir = mkdtempSync(join(into, `kit-${version}-`));
  try {
    git(['-c', 'advice.detachedHead=false', 'clone', '--quiet', '--depth', '1', '--branch', `v${version}`, url, dir]);
    return dir;
  } catch {
    return null;
  }
}

function npm(args, cwd) {
  // under `npm run`, npm says where it is
  const cli = process.env.npm_execpath;
  const [command, commandArgs] = cli && existsSync(cli) ? [process.execPath, [cli, ...args]] : ['npm', args];
  const result = spawnSync(command, commandArgs, { cwd, stdio: 'inherit', shell: command === 'npm' && process.platform === 'win32' });
  return result.status ?? 1;
}

export async function run(args) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: { apply: { type: 'boolean' }, from: { type: 'string' }, guide: { type: 'string' } },
  });
  const guide = resolve(values.guide ?? ROOT);
  const current = readManifest(guide);
  if (!current) throw new KitError(`${guide} has no kit/manifest.json, so it isn't a guide made with the kit.`);
  if (!existsSync(join(guide, 'guide.config.json'))) throw new KitError(`${guide} has no guide.config.json, so it isn't a guide.`);
  const url = current.repository ?? DEFAULT_REPOSITORY;
  const wanted = positionals[0]?.replace(/^v/, '');

  const temp = mkdtempSync(join(tmpdir(), 'kit-update-'));
  try {
    // the new kit
    let target;
    let released = null;
    try {
      released = [...git(['ls-remote', '--tags', '--refs', url]).matchAll(/refs\/tags\/v(\d+\.\d+\.\d+)$/gm)].map((m) => m[1]).sort(compareVersions);
    } catch {
      if (!values.from) throw new KitError(`Couldn't reach ${url}. Check the connection, or use --from with a copy of the kit.`);
    }
    if (values.from) {
      target = resolve(values.from);
      if (!readManifest(target)) throw new KitError(`${target} has no kit/manifest.json; --from needs a copy of the kit's repo.`);
    } else {
      const version = wanted ?? released.at(-1);
      if (!version) throw new KitError(`${url} has no released versions yet.`);
      if (!released.includes(version)) throw new KitError(`The kit has no version ${version}. Released: ${released.join(', ')}.`);
      const order = compareVersions(version, current.version);
      if (order === 0) {
        console.log(`This guide already has kit ${current.version}${wanted ? '' : ', the latest'}.`);
        return 0;
      }
      if (order < 0) throw new KitError(`This guide has kit ${current.version}, newer than ${version}. The update command doesn't go back.`);
      target = cloneTag(url, version, temp);
      if (!target) throw new KitError(`Couldn't download kit ${version} from ${url}.`);
    }
    const next = readManifest(target);
    if (compareVersions(next.version, current.version) < 0) {
      throw new KitError(`This guide has kit ${current.version}, newer than the ${next.version} in ${target}. The update command doesn't go back.`);
    }

    // the guide's current version as released, to tell the guide's changes from the kit's
    const base = released?.includes(current.version) ? cloneTag(url, current.version, temp) : null;

    const plan = planUpdate({ guide, base, target });
    const changedPaths = [...plan.kit.add, ...plan.kit.change, ...plan.kit.remove, ...plan.template.add, ...plan.template.update, ...(plan.package.changes.length ? ['package.json'] : [])];
    const byHand = plan.template.customized.length + plan.package.conflicts.length;

    console.log(`Kit ${current.version} → ${next.version}${values.from ? ` (from ${target})` : ''}\n`);
    if (!base) {
      console.log(`Kit ${current.version} couldn't be fetched as released, so this guide's own changes to the kit's files can't be told apart. Files that differ are listed, not changed.\n`);
    }
    printPlan(plan, { base, target, guide });
    if (!changedPaths.length) {
      console.log(byHand ? '\nNothing for the update to change. The kit changes shown above are for bringing over by hand.' : 'Nothing to change.');
      return 0;
    }

    if (!values.apply) {
      console.log(`\nNothing was changed. To make these changes, run the same command with --apply.`);
      return 0;
    }

    // only on top of committed files, so the update can be reviewed and undone with git
    let dirty;
    try {
      // the kit's own files and folders, and exactly the other files the update writes
      const paths = [...plan.kitFiles, ...plan.template.add, ...plan.template.update, 'package.json'];
      dirty = git(['status', '--porcelain', '--', ...paths], { cwd: guide }).trim();
    } catch {
      throw new KitError('The guide isn\'t in a git repo. Keep it in git, so the update can be reviewed and undone.');
    }
    if (dirty) throw new KitError(`Commit or put aside these changes first, so the update is one change to review:\n${dirty}`);

    applyUpdate({ guide, target, plan });
    console.log(`\nUpdated to kit ${next.version}.`);
    if (plan.package.changes.length) {
      console.log('\npackage.json changed; running npm install.\n');
      if (npm(['install'], guide) !== 0) throw new KitError('npm install failed. Fix what it reports, then run it again.');
    } else if (!guidePackagesInstalled(guide)) {
      // package.json is as it was: install what package-lock.json names, and leave it unchanged
      const ci = existsSync(join(guide, 'package-lock.json'));
      console.log(`\nThe guide's packages aren't installed; running npm ${ci ? 'ci' : 'install'}.\n`);
      if (npm([ci ? 'ci' : 'install'], guide) !== 0) throw new KitError(`npm ${ci ? 'ci' : 'install'} failed. Fix what it reports, then run it again.`);
    }
    const npmNow = npmVersion();
    if (plan.package.changes.length && npmNow && compareVersions(npmNow, NPM_LOCKFILE_OK) < 0) {
      console.log(`\nnpm ${npmNow} wrote package-lock.json. Lockfiles from npm before ${NPM_LOCKFILE_OK} can fail "npm ci" on GitHub Actions; if the guide's CI fails there, run: npx npm@latest install --package-lock-only`);
    }

    const changelog = existsSync(join(target, 'CHANGELOG.md')) ? changelogSince(readFileSync(join(target, 'CHANGELOG.md'), 'utf8'), current.version, next.version) : '';
    console.log(`\nNext:
1. Read what changed in the kit (below), and do what its notes ask of a guide.
2. Bring over by hand the kit's changes listed above as "changed by both", if any.
3. npm test, then npm run check.
4. Look at the changes (git diff), then commit them as one: "Update the kit to ${next.version}".`);
    if (changelog) console.log(`\n--- What changed in the kit (CHANGELOG.md) ---\n\n${changelog}`);
    return 0;
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

function printPlan(plan, { base, target, guide }) {
  const { kit, template } = plan;
  const count = kit.add.length + kit.change.length + kit.remove.length;
  console.log(`The kit's own files (kit/, AGENTS.md, CLAUDE.md, CONTRIBUTING.md, CHANGELOG.md): ${count ? `${kit.change.length} changed, ${kit.add.length} added, ${kit.remove.length} removed` : 'no changes'}`);
  if (kit.add.length) console.log(`  added: ${kit.add.join(', ')}`);
  if (kit.remove.length) console.log(`  removed: ${kit.remove.join(', ')}`);
  if (kit.editedHere?.length) {
    console.log('  Edited in this guide, and replaced by the update (move anything this guide needs out of them):');
    for (const rel of kit.editedHere) console.log(`    ${rel}`);
  }

  if (template.add.length || template.update.length || template.customized.length) {
    console.log("\nThe template's files, which belong to the guide:");
    if (template.add.length) console.log(`  added: ${template.add.join(', ')}`);
    if (template.update.length) console.log(`  updated (this guide never changed them): ${template.update.join(', ')}`);
    for (const { file, kitChanged } of template.customized) {
      if (kitChanged) {
        console.log(`  ${file}: changed by both this guide and the kit, so left as it is. The kit's change, to bring over by hand:\n`);
        console.log(indent(diffBetween(file, base, target)));
      } else {
        console.log(`  ${file} differs from the new kit's, and it's unknown which side changed it. Left as it is. The difference:\n`);
        console.log(indent(diffBetween(file, guide, target)));
      }
    }
  }

  const pkg = plan.package;
  if (pkg.changes.length || pkg.conflicts.length || pkg.notes.length) {
    console.log('\npackage.json:');
    for (const c of pkg.changes) console.log(`  ${c.name}: ${c.from === null ? `added, ${JSON.stringify(c.to)}` : `${JSON.stringify(c.from)} → ${JSON.stringify(c.to)}`}`);
    for (const c of pkg.conflicts) console.log(`  ${c.name}: left at ${JSON.stringify(c.mine)}; the kit now has ${JSON.stringify(c.kit)}`);
    for (const note of pkg.notes) console.log(`  ${note}`);
  }
}

const indent = (text) => text.trimEnd().split('\n').map((l) => `    ${l}`).join('\n');


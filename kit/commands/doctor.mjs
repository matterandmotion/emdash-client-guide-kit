/**
 * `kit doctor`: checks that this machine and guide.config.json are ready for the other commands,
 * and says what the kit can see of the website. Reads only; changes nothing.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { guidePackagesInstalled, loadConfig, KitError, ROOT } from '../lib/config.mjs';
import { compareVersions, NPM_LOCKFILE_OK, npmVersion } from '../lib/kit-update.mjs';
import { checkRepo, emdashRangeAt, findSeedPath, packageManagerAt, resolveCommit } from '../lib/site-repo.mjs';

export const summary = 'Check this machine, guide.config.json and the website repo. Changes nothing.';
export const usage = `Usage: npm run kit -- doctor

Checks Node, git, tar and npm, reads guide.config.json, and looks at the website repo it names:
the commit to document, its package manager, the EmDash version it asks for and where its seed
file is. Exits with 1 when something needs fixing.`;

const MIN_NODE = [22, 12, 0];

function hasCommand(cmd, args = ['--version']) {
  try {
    execFileSync(cmd, args, { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

export async function run() {
  let ok = true;
  const good = (label, detail = '') => console.log(`ok       ${label}${detail ? `: ${detail}` : ''}`);
  const bad = (label, detail) => {
    ok = false;
    console.log(`PROBLEM  ${label}: ${detail}`);
  };

  try {
    const kit = JSON.parse(readFileSync(`${ROOT}/kit/manifest.json`, 'utf8'));
    good('kit', `${kit.version} (checked against EmDash ${kit.emdashVerified.join(', ')})`);
  } catch {
    bad('kit', 'kit/manifest.json is missing or unreadable; the kit/ folder may be incomplete');
  }
  if (guidePackagesInstalled()) good("the guide's packages", 'installed');
  else bad("the guide's packages", 'not installed (no node_modules): run npm install. The build and the local copy need them');

  const node = process.versions.node.split('.').map(Number);
  const newEnough = node[0] > MIN_NODE[0] || (node[0] === MIN_NODE[0] && (node[1] > MIN_NODE[1] || (node[1] === MIN_NODE[1] && node[2] >= MIN_NODE[2])));
  if (newEnough) good('Node', process.versions.node);
  else bad('Node', `${process.versions.node} is too old; the kit needs ${MIN_NODE.join('.')} or newer`);
  if (hasCommand('git')) good('git');
  else bad('git', 'not found; install git');
  if (hasCommand('tar')) good('tar');
  else bad('tar', 'not found; the local copy of the website is unpacked with tar');
  const npm = npmVersion();
  if (npm && compareVersions(npm, NPM_LOCKFILE_OK) < 0) {
    console.log(`note     npm ${npm}: package-lock.json files it writes can fail "npm ci" on GitHub Actions. npm ${NPM_LOCKFILE_OK} or newer avoids that (npm install -g npm@latest).`);
  } else if (npm) good('npm', npm);

  let config;
  try {
    config = loadConfig();
    good('guide.config.json', `"${config.title}"`);
  } catch (err) {
    if (!(err instanceof KitError)) throw err;
    bad('guide.config.json', err.message);
    return ok ? 0 : 1;
  }

  try {
    checkRepo(config.site.repo);
    good('website repo', config.site.repo);
  } catch (err) {
    if (!(err instanceof KitError)) throw err;
    bad('website repo', err.message);
    return 1;
  }

  let commit;
  try {
    commit = resolveCommit(config.site.repo, config.site.ref);
    good('commit to document', `${config.site.ref} = ${commit.slice(0, 12)}`);
  } catch {
    bad('commit to document', `"${config.site.ref}" (site.ref) isn't a commit, branch or tag in the website repo`);
    return 1;
  }

  const range = emdashRangeAt(config.site.repo, commit);
  if (range) good('EmDash', `the website asks for ${range}`);
  else bad('EmDash', "the website's package.json doesn't list emdash: is this an EmDash site?");
  good('package manager', packageManagerAt(config.site.repo, commit));
  const seed = findSeedPath(config.site.repo, commit);
  if (seed) good('seed file', seed);
  else console.log("note     seed file: none found; EmDash's built-in default seed applies");

  if (config.documented.siteCommit && config.documented.siteCommit !== commit) {
    console.log(`note     the guide describes ${config.documented.siteCommit.slice(0, 12)}; the website is now at ${commit.slice(0, 12)}`);
  }
  return ok ? 0 : 1;
}

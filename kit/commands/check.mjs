/**
 * `kit check`: builds the guide and checks it covers what it must, matches the admin, and
 * publishes nothing private.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { loadConfig, ROOT } from '../lib/config.mjs';
import { articleProblems } from '../lib/articles.mjs';
import { binOf } from '../lib/emdash-cli.mjs';
import { privacyProblems, readBuiltSite, resolveLink } from '../lib/built-site.mjs';
import { checkCoverage, fieldsNotShown, requiredItems } from '../lib/coverage.mjs';
import { FILE as COVERAGE, loadChecklist, loadDiscovery } from './coverage.mjs';

export const summary = 'Build the guide and check coverage, fields, screenshots, links and privacy.';
export const usage = `Usage: npm run check [-- --no-build]

First reads the articles for components used without an import, which the build reports
badly. Then builds the guide (npm run build), and checks:
  coverage     every item in coverage.json for this site is documented (on a page that
               exists) or has a reason; nothing is left "todo"   (npm run coverage)
  fields       every field of a documented collection or block type is in a <Fields> table,
               or listed under "fields" in coverage.json with a reason
  screenshots  none still to take; warns about ones taken from another EmDash version or
               website commit than discovery found
  links        every link inside the guide reaches a page and anchor that exist
  privacy      no email address (except guide.config.json's contact and privacy.allow), API
               token, private key or localhost address on any page
  versions     warns when guide.config.json's "documented" differs from what discovery found

Exits with 1 when anything fails. --no-build checks the last build in dist/.`;

const DIST = join(ROOT, 'dist');

export async function run(args) {
  const { values } = parseArgs({ args, options: { 'no-build': { type: 'boolean' } } });
  const config = loadConfig();
  const errors = [];
  const warnings = [];
  const report = (group, list, into) => list.forEach((line) => into.push(`${group}: ${line}`));

  const sourceProblems = articleProblems(ROOT);
  if (sourceProblems.length) {
    console.log(`The articles won't build:\n${sourceProblems.map((p) => `  ${p}`).join('\n')}`);
    return 1;
  }

  if (!values['no-build']) {
    console.log('Building the guide…');
    const astro = binOf(ROOT, 'astro').file;
    const result = spawnSync(process.execPath, [astro, 'build'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 256 << 20 });
    const output = `${result.stdout}\n${result.stderr}`;
    if (result.status !== 0) {
      const tail = output.split('\n').filter((l) => !/^\s+at /.test(l)).slice(-15).join('\n');
      console.log(`\nThe build failed:\n${tail}`);
      return 1;
    }
  }
  const pages = readBuiltSite(DIST);
  if (!pages) {
    console.log('No dist/ to check: run without --no-build.');
    return 1;
  }

  const { model, profile } = loadDiscovery();
  const required = requiredItems({ checklist: loadChecklist(), model, profile });
  const coverage = existsSync(COVERAGE) ? JSON.parse(readFileSync(COVERAGE, 'utf8')) : null;
  if (!coverage) errors.push('coverage: no coverage.json yet (npm run coverage makes it)');
  else {
    const result = checkCoverage({ coverage, required, resolve: (href) => resolveLink(pages, href) });
    report('coverage', result.errors, errors);
    report('coverage', result.warnings, warnings);
  }

  const shown = new Set();
  for (const page of pages.values()) {
    for (const t of page.tables) {
      if (t.rows) continue;
      const key = t.block ? `block:${t.block}` : t.collection;
      for (const f of t.fields) shown.add(`${key}.${f}`);
    }
  }
  if (coverage) {
    const missing = fieldsNotShown({ model, coverage, shown });
    if (missing.length) errors.push(`fields: ${missing.length} fields of documented collections are in no <Fields> table and not excused under "fields" in coverage.json: ${missing.slice(0, 12).join(', ')}${missing.length > 12 ? ', …' : ''}`);
  }

  const record = existsSync(join(ROOT, 'src', 'assets', 'screens', 'screens.json')) ? JSON.parse(readFileSync(join(ROOT, 'src', 'assets', 'screens', 'screens.json'), 'utf8')) : {};
  const missingShots = new Set();
  const oldShots = new Set();
  for (const [route, page] of pages) {
    for (const s of page.screens) {
      if (s.missing) missingShots.add(`${s.name} (on ${route})`);
      else {
        const r = record[s.name];
        if (r && (r.emdash !== profile.emdash || r.siteCommit !== profile.siteCommit)) oldShots.add(`${s.name} (EmDash ${r.emdash}, ${String(r.siteCommit).slice(0, 7)})`);
      }
    }
  }
  report('screenshots', [...missingShots].map((s) => `still to take: ${s}`), errors);
  if (oldShots.size) warnings.push(`screenshots: ${oldShots.size} taken from another version than EmDash ${profile.emdash} at ${String(profile.siteCommit).slice(0, 7)}: ${[...oldShots].slice(0, 6).join(', ')}${oldShots.size > 6 ? ', …' : ''} (npm run shots)`);

  const broken = new Set();
  for (const [route, page] of pages) {
    for (const href of page.links) {
      const problem = resolveLink(pages, href, route);
      if (problem) broken.add(`${route} → ${href}: ${problem}`);
    }
  }
  report('links', [...broken], errors);

  const allow = [...config.privacy.allow, ...(/@/.test(config.contact) ? [config.contact] : [])];
  report('privacy', privacyProblems(pages, allow), errors);

  if (config.documented.emdash !== profile.emdash || config.documented.siteCommit !== profile.siteCommit) {
    warnings.push(
      `versions: guide.config.json says the guide documents EmDash ${config.documented.emdash ?? '(not set)'} at ${config.documented.siteCommit?.slice(0, 7) ?? '(not set)'}; discovery found EmDash ${profile.emdash} at ${String(profile.siteCommit).slice(0, 7)}. Set "documented" once the guide describes it.`,
    );
  }

  for (const w of warnings) console.log(`warning  ${w}`);
  for (const e of errors) console.log(`FAIL     ${e}`);
  console.log(
    errors.length
      ? `\n${errors.length} problems, ${warnings.length} warnings. The guide isn't ready.`
      : `\nAll checks pass (${pages.size} pages, ${required.length} coverage items)${warnings.length ? `, with ${warnings.length} warnings` : ''}.`,
  );
  return errors.length ? 1 : 0;
}

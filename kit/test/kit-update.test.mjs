import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { ROOT } from '../lib/config.mjs';
import { applyUpdate, changelogSince, compareVersions, mergePackage, planUpdate, readManifest } from '../lib/kit-update.mjs';

function folder(files) {
  const dir = mkdtempSync(join(tmpdir(), 'kit-update-'));
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), typeof text === 'string' ? text : `${JSON.stringify(text, null, 2)}\n`);
  }
  return dir;
}

const manifest = (version, lists = {}) => ({ name: 'emdash-client-guide-kit', version, ...lists });
const LISTS = { kitFiles: ['kit', 'AGENTS.md'], templateFiles: ['.gitignore', 'astro.config.mjs', 'wrangler.jsonc'] };

// the guide's kit as released, the guide with its own changes, and the new kit
const baseFiles = {
  'kit/manifest.json': manifest('0.2.0'),
  'kit/a.txt': '1',
  'kit/old/gone.txt': 'x',
  'AGENTS.md': 'A1',
  '.gitignore': 'g1',
  'astro.config.mjs': 'c1',
  'package.json': { scripts: { kit: 'k' }, dependencies: { astro: '^1.0.0' } },
};
const guideFiles = {
  ...baseFiles,
  'kit/a.txt': '1, edited in the guide',
  'astro.config.mjs': 'c1 with the guide sidebar',
  'guide.config.json': { title: 'Acme' },
  'package.json': { name: 'acme-guide', scripts: { kit: 'k' }, dependencies: { astro: '^1.0.0', extra: '^3.0.0' } },
};
const targetFiles = {
  'kit/manifest.json': manifest('0.3.0', LISTS),
  'kit/a.txt': '2',
  'kit/new.txt': 'n',
  'AGENTS.md': 'A2',
  '.gitignore': 'g2',
  'astro.config.mjs': 'c2',
  'wrangler.jsonc': 'w',
  'package.json': { scripts: { kit: 'k', deploy: 'd' }, dependencies: { astro: '^2.0.0' } },
};

test('compares versions', () => {
  assert.ok(compareVersions('0.10.0', '0.9.1') > 0);
  assert.equal(compareVersions('v0.2.0', '0.2.0'), 0);
  assert.ok(compareVersions('0.2.0', '1.0.0') < 0);
});

test('plans an update: replaces the kit, adds and updates template files, keeps what the guide changed', () => {
  const [base, guide, target] = [folder(baseFiles), folder(guideFiles), folder(targetFiles)];
  const plan = planUpdate({ guide, base, target });
  assert.equal(plan.from, '0.2.0');
  assert.equal(plan.to, '0.3.0');
  assert.deepEqual(plan.kit, { add: ['kit/new.txt'], change: ['AGENTS.md', 'kit/a.txt', 'kit/manifest.json'], remove: ['kit/old/gone.txt'], editedHere: ['kit/a.txt'] });
  assert.deepEqual(plan.template, { add: ['wrangler.jsonc'], update: ['.gitignore'], customized: [{ file: 'astro.config.mjs', kitChanged: true }] });
  assert.deepEqual(plan.package.changes, [{ name: 'scripts.deploy', from: null, to: 'd' }, { name: 'dependencies.astro', from: '^1.0.0', to: '^2.0.0' }]);

  applyUpdate({ guide, target, plan });
  const text = (rel) => readFileSync(join(guide, rel), 'utf8');
  assert.equal(text('kit/a.txt'), '2');
  assert.equal(text('kit/new.txt'), 'n');
  assert.equal(existsSync(join(guide, 'kit/old')), false, 'an emptied folder goes too');
  assert.equal(text('wrangler.jsonc'), 'w');
  assert.equal(text('.gitignore'), 'g2');
  assert.equal(text('astro.config.mjs'), 'c1 with the guide sidebar');
  assert.deepEqual(JSON.parse(text('guide.config.json')), { title: 'Acme' });
  assert.deepEqual(JSON.parse(text('package.json')), { name: 'acme-guide', scripts: { kit: 'k', deploy: 'd' }, dependencies: { astro: '^2.0.0', extra: '^3.0.0' } });
  assert.equal(readManifest(guide).version, '0.3.0');
});

test('without the released base, changes nothing it can\'t tell is the kit\'s', () => {
  const [guide, target] = [folder(guideFiles), folder(targetFiles)];
  const plan = planUpdate({ guide, base: null, target });
  assert.equal(plan.kit.editedHere, null);
  assert.deepEqual(plan.template, { add: ['wrangler.jsonc'], update: [], customized: [{ file: '.gitignore', kitChanged: false }, { file: 'astro.config.mjs', kitChanged: false }] });
  assert.deepEqual(plan.package.changes, [{ name: 'scripts.deploy', from: null, to: 'd' }]);
  assert.deepEqual(plan.package.conflicts, [{ name: 'dependencies.astro', mine: '^1.0.0', kit: '^2.0.0' }]);
});

test('merges package.json: respects what the guide removed or changed', () => {
  const original = { scripts: { a: 'a', b: 'b', gone: 'g' }, dependencies: { x: '^1' } };
  const mine = { scripts: { a: 'mine', gone: 'g' }, dependencies: { x: '^1' } };
  const next = { scripts: { a: 'a2', b: 'b2' }, dependencies: { x: '^2' } };
  const merged = mergePackage(mine, original, next);
  assert.deepEqual(merged.changes, [{ name: 'dependencies.x', from: '^1', to: '^2' }]);
  assert.deepEqual(merged.conflicts, [{ name: 'scripts.a', mine: 'mine', kit: 'a2' }]);
  assert.match(merged.notes.join('\n'), /scripts\.b: removed in this guide/);
  assert.match(merged.notes.join('\n'), /scripts\.gone: the kit no longer uses it/);
  assert.deepEqual(merged.pkg.scripts, { a: 'mine', gone: 'g' });
});

test('shows the CHANGELOG sections since the guide\'s version', () => {
  const text = '# Changelog\n\nIntro.\n\n## Unreleased\n\n- next\n\n## 0.3.0\n\n- three\n\n## 0.2.0\n\n- two\n\n## 0.1.0\n\n- one\n';
  assert.equal(changelogSince(text, '0.1.0', '0.3.0'), '## Unreleased\n\n- next\n\n## 0.3.0\n\n- three\n\n## 0.2.0\n\n- two');
  assert.equal(changelogSince(text.replace('## Unreleased\n\n- next\n\n', ''), '0.2.0', '0.3.0'), '## 0.3.0\n\n- three');
});

// Only in the kit's own repo (a guide has many files of its own): every file outside kit/ must
// be listed in the manifest as the kit's, the template's or the guide's, so `kit update` knows
// what to do with it.
const config = JSON.parse(readFileSync(join(ROOT, 'guide.config.json'), 'utf8'));
test('the manifest says who owns every file of the template', { skip: config.site?.repo !== '../website' && 'this is a guide' }, () => {
  const kit = readManifest(ROOT);
  const listed = [...kit.kitFiles, ...kit.templateFiles, ...kit.guideFiles, 'package.json', 'package-lock.json'];
  const files = execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(Boolean);
  const unlisted = files.filter((f) => !listed.some((l) => f === l || f.startsWith(`${l}/`)));
  assert.deepEqual(unlisted, []);
  for (const rel of kit.templateFiles) assert.ok(files.includes(rel), `${rel} is listed but not in the repo`);
});

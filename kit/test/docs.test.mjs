import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { ROOT } from '../lib/config.mjs';

/** The kit's own documents: what agents and developers read. */
function documents() {
  const files = ['AGENTS.md', 'CLAUDE.md', 'CONTRIBUTING.md', 'README.md', 'kit/README.md'].map((f) => join(ROOT, f));
  for (const dir of ['kit/playbook', 'kit/templates']) {
    for (const f of readdirSync(join(ROOT, dir))) if (f.endsWith('.md')) files.push(join(ROOT, dir, f));
  }
  return files;
}

/** GitHub's heading anchors: lowercase, punctuation dropped, spaces to hyphens. */
function anchors(markdown) {
  return new Set(
    [...markdown.replace(/```[\s\S]*?```/g, '').matchAll(/^#{1,6}\s+(.+)$/gm)].map((m) =>
      m[1].trim().toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, '').replace(/\s/g, '-'),
    ),
  );
}

test('links between the kit\'s documents resolve, anchors included', () => {
  const problems = [];
  for (const file of documents()) {
    const text = readFileSync(file, 'utf8').replace(/```[\s\S]*?```/g, '');
    for (const m of text.matchAll(/\]\(([^)\s]+)\)/g)) {
      const href = m[1];
      if (/^[a-z]+:/i.test(href) || href.startsWith('/')) continue; // external, or a guide page
      const [path, anchor] = href.split('#');
      // templates are copied to the guide's root, so their links start there
      const base = file.includes(`${join('kit', 'templates')}`) ? ROOT : dirname(file);
      const target = path ? resolve(base, path) : file;
      if (!existsSync(target)) problems.push(`${file.slice(ROOT.length + 1)}: ${href} (no such file)`);
      else if (anchor && target.endsWith('.md') && !anchors(readFileSync(target, 'utf8')).has(anchor)) problems.push(`${file.slice(ROOT.length + 1)}: ${href} (no such heading)`);
    }
  }
  assert.deepEqual(problems, []);
});

test('every command the documents mention exists', async () => {
  const scripts = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).scripts;
  const kitSource = readFileSync(join(ROOT, 'kit', 'bin', 'kit.mjs'), 'utf8');
  const kitCommands = new Set([...kitSource.matchAll(/^\s+'?([a-z-]+)'?: \(\) => import/gm)].map((m) => m[1]));
  const builtins = new Set(['install', 'ci', 'test']);
  const problems = [];
  for (const file of documents()) {
    const text = readFileSync(file, 'utf8');
    for (const m of text.matchAll(/npm run ([a-z:-]+)(?: -- ([a-z-]+))?/g)) {
      const [, script, sub] = m;
      if (!scripts[script] && !builtins.has(script)) problems.push(`${file.slice(ROOT.length + 1)}: npm run ${script}`);
      if (script === 'kit' && sub && !kitCommands.has(sub) && sub !== 'help') problems.push(`${file.slice(ROOT.length + 1)}: npm run kit -- ${sub}`);
    }
  }
  assert.deepEqual(problems, []);
});

test('the kit version and the newest changelog entry agree', () => {
  const { version } = JSON.parse(readFileSync(join(ROOT, 'kit', 'manifest.json'), 'utf8'));
  const newest = /^## (\d+\.\d+\.\d+)/m.exec(readFileSync(join(ROOT, 'CHANGELOG.md'), 'utf8'))?.[1];
  assert.equal(version, newest);
});

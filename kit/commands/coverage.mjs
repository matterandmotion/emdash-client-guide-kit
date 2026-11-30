/**
 * `kit coverage`: keeps coverage.json in step with what the guide must cover.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { KitError, ROOT } from '../lib/config.mjs';
import { compareVersions, requiredItems, syncCoverage } from '../lib/coverage.mjs';

export const summary = 'Add what the guide must cover to coverage.json, and list what is left.';
export const usage = `Usage: npm run coverage [-- --details] [--all]

Works out what this guide must account for:
- the items of the kit's EmDash checklist (kit/checklist/) that apply to this site
  (its languages, hidden admin areas, sign-in, what its collections support…);
- the site's own parts, from npm run discover: each collection, block type, plugin admin
  page, taxonomy, menu and widget area.

Adds each missing one to coverage.json as "todo", lists any that no longer apply, and prints
what's still to do. For each item, set:
  "status": "documented", "where": "/page/#anchor"           it's covered there
  "status": "not-applicable", "reason": "…"                   it doesn't apply to this site
  "status": "deferred", "reason": "…"                         left for later (check warns)
Fields deliberately left out of the field tables go under "fields": { "collection.field": "why" }.

--details  for each item still to do, also print what an article about it should cover, the
           EmDash docs page, and what changed in which EmDash version (marking the changes
           this site's version has)
--all      list every item, not only those still to do (with --details: after an EmDash
           update, to recheck the articles that are already written)`;

export const FILE = join(ROOT, 'coverage.json');

/** The kit's checklists, merged. */
export function loadChecklist() {
  const dir = join(ROOT, 'kit', 'checklist');
  const items = [];
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.json')).sort()) {
    const list = JSON.parse(readFileSync(join(dir, file), 'utf8'));
    items.push(...list.items);
  }
  const ids = new Set();
  for (const item of items) {
    if (ids.has(item.id)) throw new KitError(`The kit's checklist has two items "${item.id}".`);
    ids.add(item.id);
  }
  return { items };
}

/** The discovered model and profile; throws when discovery hasn't run. */
export function loadDiscovery() {
  const dir = join(ROOT, 'src', 'data', 'site');
  const read = (name) => {
    const file = join(dir, name);
    if (!existsSync(file)) throw new KitError(`src/data/site/${name} is missing. Run: npm run site, then npm run discover`);
    return JSON.parse(readFileSync(file, 'utf8'));
  };
  return { model: read('model.json'), profile: read('profile.json') };
}

export async function run(args = []) {
  const { values } = parseArgs({ args, options: { details: { type: 'boolean' }, all: { type: 'boolean' } } });
  const { model, profile } = loadDiscovery();
  const checklist = loadChecklist();
  const byId = new Map(checklist.items.map((i) => [i.id, i]));
  const required = requiredItems({ checklist, model, profile });
  const current = existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf8')) : null;
  const { coverage, added, stale } = syncCoverage(current, required);
  writeFileSync(FILE, `${JSON.stringify(coverage, null, 2)}\n`);

  const counts = {};
  for (const item of required) {
    const status = coverage.items[item.id].status;
    counts[status] = (counts[status] ?? 0) + 1;
  }
  console.log(`coverage.json: ${required.length} items for this site (EmDash ${profile.emdash}): ${Object.entries(counts).map(([s, n]) => `${n} ${s}`).join(', ')}`);
  if (added.length) console.log(`Added ${added.length} as todo.`);
  if (stale.length) console.log(`No longer apply (remove them): ${stale.join(', ')}`);
  const areas = [...new Set(required.map((i) => i.area))];
  const todo = required.filter((i) => values.all || coverage.items[i.id].status === 'todo').sort((a, b) => areas.indexOf(a.area) - areas.indexOf(b.area));
  if (todo.length) {
    console.log(values.all ? '\nEvery item:' : '\nStill to do:');
    let area;
    for (const item of todo) {
      if (item.area !== area) console.log(`  ${(area = item.area)}`);
      console.log(`    ${item.id.padEnd(34)} ${item.title}${values.all ? `  [${coverage.items[item.id].status}]` : ''}`);
      const detail = values.details && byId.get(item.id);
      if (detail) {
        for (const c of detail.cover) console.log(`      - ${c}`);
        if (detail.docs) console.log(`      docs: ${detail.docs}`);
        for (const ch of detail.changes ?? []) {
          const has = compareVersions(profile.emdash, ch.version) >= 0;
          console.log(`      ${has ? `${ch.version} (this site has it)` : `${ch.version} (not on this site)`}: ${ch.note}`);
        }
      }
    }
  }
  return 0;
}

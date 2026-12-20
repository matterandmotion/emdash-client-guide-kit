/**
 * `kit roles`: what each role sees in the admin, compared with the Admin, from the local copy
 * itself, so articles say what an Editor or an Author really has.
 */
import { writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { parseArgs } from 'node:util';
import { loadConfig, ROOT } from '../lib/config.mjs';
import { PATHS } from '../lib/local-site.mjs';
import { compareMaps, describeDiff } from '../lib/role-diff.mjs';
import { READER_ROLES, ROLES, checkRole, ownedEntries, roleLabel, sampleUser } from '../lib/roles.mjs';
import { launchBrowser, mapAdmin, runningSession, screenPaths, signedIn, writeMap } from './admin-map.mjs';

export const summary = "What each role (Editor, Author…) doesn't have in the admin, compared with the Admin.";
export const usage = `Usage: npm run kit -- roles [--role editor,author,contributor] [--entry <collection>/<slug or id>]

Maps the local copy's admin as the Admin, then as each role (the same walk as admin-map), and
lists what each role doesn't have:
  - sidebar entries and Settings rows
  - screens that say Access denied, show an error, don't load, open another screen, or open
    read-only (an entry an Author or a Contributor doesn't own)
  - the headings, buttons, tabs and labels missing from a screen, such as an editor panel, a
    Dashboard count or a button
Writes the maps (.local-site/admin-map.json, admin-map.<role>.json) and the comparison
(.local-site/roles.json). Takes a minute or two for each role.

--role   the roles to compare, separated by commas (default: editor,author,contributor; also
         subscriber)
--entry  only this entry's list and editor (default: the first entry of each collection)

To sign in as a role, the kit makes a sample user for it in the local copy, the way a person
joins a site: the Admin invites it, and it accepts with a passkey made in the kit's browser. The
invite email stays on this machine (EmDash keeps the local copy's emails); the kit checks that
first, and stops if the local copy would send email. The users are named "Sample Editor" and so
on, or as guide.config.json → sampleUsers says, with the address <role>@example.com. They show
on the Users screen and in author lists like any user. npm run site -- reset removes them; the
next command that needs one makes it again.

What a map can't show: what a role may do once a screen is open (save, publish, delete someone
else's entry). For that, see kit/playbook/03-plan.md#what-each-role-sees.`;

export async function run(args) {
  const { values } = parseArgs({ args, options: { role: { type: 'string' }, entry: { type: 'string' } } });
  const roles = [...new Set((values.role ?? READER_ROLES.join(',')).split(',').map((r) => checkRole(r)).filter((r) => r !== 'admin'))];
  const config = loadConfig();
  const session = await runningSession();
  const { url: site, token } = session;
  const browser = await launchBrowser();
  const maps = {};
  const entries = ownedEntries(config);
  try {
    // every sample user first, so the entries they own are theirs in every map, the Admin's too
    const signed = {};
    for (const role of roles) signed[role] = await signedIn(browser, { site, token, role, config });
    console.log('Mapping the admin as the Admin');
    const admin = await signedIn(browser, { site, token, config });
    maps.admin = await mapAdmin(admin.context, { site, token, session, userName: admin.userName, entry: values.entry, entries });
    maps.admin.role = 'admin';
    await admin.context.close();
    writeMap('admin', maps.admin);
    for (const role of roles) {
      const { context, userName, user } = signed[role];
      console.log(`Mapping the admin as ${roleLabel(role)}: ${user.name}`);
      maps[role] = await mapAdmin(context, { site, token, session, userName, entry: values.entry, entries, alsoVisit: screenPaths(maps.admin) });
      maps[role].role = role;
      maps[role].user = { name: user.name, email: user.email };
      await context.close();
      writeMap(role, maps[role]);
    }
  } finally {
    await browser.close();
  }

  const result = { emdash: session.emdash, siteCommit: session.commit, roles: {} };
  console.log(`\nEmDash ${session.emdash}. Compared with the Admin's admin (${Object.keys(maps.admin.screens).length} screens):`);
  // names and addresses differ with the user, not the role (the Ownership panel shows the owner's)
  const people = ['Dev Admin', 'dev@emdash.local', ...Object.keys(ROLES).filter((r) => r !== 'admin').flatMap((r) => [sampleUser(config, r).name, sampleUser(config, r).email])];
  for (const role of roles) {
    const user = maps[role].user;
    const diff = compareMaps(maps.admin, maps[role], people);
    result.roles[role] = { user, ...diff };
    console.log(`\n${roleLabel(role)} (${user.name}, ${user.email}):`);
    for (const line of describeDiff(diff)) console.log(`  ${line}`);
  }
  // an entry the role doesn't own opens read-only for Authors and Contributors
  const readOnly = roles.filter((role) => Object.entries(maps[role].screens).some(([key, screen]) => key.startsWith('editor:') && (screen.texts ?? []).includes('Read-only')));
  for (const role of readOnly) {
    const editable = Object.entries(maps[role].screens).filter(([key, screen]) => key.startsWith('editor:') && !(screen.texts ?? []).includes('Read-only')).map(([key]) => key.slice('editor: '.length));
    console.log(
      editable.length
        ? `\n${roleLabel(role)}: entries it doesn't own open read-only. It can edit its own: ${editable.join(', ')}. Take its editor shots on those.`
        : `\n${roleLabel(role)}: entries it doesn't own open read-only, and it owns none. To show the editor as this role uses it, give the sample ${role} entries of its own: guide.config.json → sampleUsers.${role}.owns (kit/playbook/03-plan.md#what-each-role-sees).`,
    );
  }
  const file = join(PATHS.dir, 'roles.json');
  writeFileSync(file, `${JSON.stringify(result, null, 2)}\n`);
  console.log(`\nWrote ${relative(ROOT, file)} and each role's map (admin-map.<role>.json). They aren't committed.`);
  console.log("A map shows what each role can see, not what it may do on a screen: see kit/playbook/03-plan.md#what-each-role-sees.");
  return 0;
}

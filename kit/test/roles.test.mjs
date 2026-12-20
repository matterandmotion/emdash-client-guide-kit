import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KitError } from '../lib/config.mjs';
import { compareMaps, describeDiff, screenName } from '../lib/role-diff.mjs';
import { checkRole, emailsStayLocal, ownedEntries, sampleUser, tokensIn } from '../lib/roles.mjs';

test('roles are taken in any case, and an unknown one lists the roles', () => {
  assert.equal(checkRole(' Editor '), 'editor');
  assert.throws(() => checkRole('owner'), (err) => err instanceof KitError && /editor/.test(err.message) && /contributor/.test(err.message));
});

test('a sample user is named by the guide, or "Sample <Role>", at <role>@example.com', () => {
  assert.deepEqual(sampleUser({ sampleUsers: {} }, 'editor'), { role: 'editor', level: 40, name: 'Sample Editor', email: 'editor@example.com', owns: [] });
  assert.equal(sampleUser({ sampleUsers: { author: 'Sam Lee' } }, 'author').name, 'Sam Lee');
  assert.equal(sampleUser({}, 'contributor').level, 20);
  const config = { sampleUsers: { author: { name: 'Sam Lee', owns: ['posts/my-draft'] }, contributor: { owns: ['posts/idea', 'pages/about/fr'] } } };
  assert.deepEqual(sampleUser(config, 'author'), { role: 'author', level: 30, name: 'Sam Lee', email: 'author@example.com', owns: ['posts/my-draft'] });
  assert.equal(sampleUser(config, 'contributor').name, 'Sample Contributor');
  assert.deepEqual(ownedEntries(config), [['posts', 'idea'], ['pages', 'about', 'fr'], ['posts', 'my-draft']]);
});

test('links are read from the emails kept for one address, newest first', () => {
  const items = [
    { message: { to: 'editor@example.com', subject: 'Sign in', text: 'Sign in: http://localhost:4392/_emdash/api/auth/magic-link/verify?token=new_1-x' }, sentAt: '2026-12-20T10:05:00.000Z' },
    { message: { to: 'Editor@Example.com', subject: 'Sign in', text: 'http://localhost:4392/_emdash/api/auth/magic-link/verify?token=old' }, sentAt: '2026-12-20T10:00:00.000Z' },
    { message: { to: 'author@example.com', subject: 'Invite', text: 'http://localhost:4392/_emdash/admin/invite/accept?token=other' }, sentAt: '2026-12-20T10:06:00.000Z' },
    { message: { to: 'editor@example.com', subject: 'Invite', text: '', html: '<a href="http://localhost:4392/_emdash/admin/invite/accept?token=inv&amp;x=1">Accept</a>' }, sentAt: '2026-12-20T09:00:00.000Z' },
  ];
  // listed oldest first here: the order of the list doesn't matter, sentAt does
  assert.deepEqual(tokensIn([...items].reverse(), 'editor@example.com', 'magic'), ['new_1-x', 'old']);
  assert.deepEqual(tokensIn(items, 'editor@example.com', 'invite'), ['inv']);
  assert.deepEqual(tokensIn(items, 'author@example.com', 'magic'), []);
  assert.deepEqual(tokensIn(undefined, 'a@example.com', 'invite'), []);
});

test('emails stay local only with EmDash\'s development provider, or none at all', () => {
  const console_ = { pluginId: 'emdash-console-email' };
  const smtp = { pluginId: 'emdash-builtin-smtp' };
  assert.equal(emailsStayLocal({ available: true, providers: [console_, smtp], selectedProviderId: 'emdash-console-email' }), true);
  // EmDash 1.3: only the stored choice is reported, and the sole provider may not be stored yet
  assert.equal(emailsStayLocal({ available: true, providers: [console_], selectedProviderId: null }), true);
  assert.equal(emailsStayLocal({ available: false, providers: [], selectedProviderId: null }), true);
  assert.equal(emailsStayLocal({ available: true, providers: [console_, smtp], selectedProviderId: 'emdash-builtin-smtp' }), false);
  assert.equal(emailsStayLocal({ available: true, providers: [console_, { pluginId: 'resend' }], selectedProviderId: 'resend' }), false);
  assert.equal(emailsStayLocal({ available: true, providers: [console_, smtp], selectedProviderId: null }), false);
  assert.equal(emailsStayLocal(null), false);
});

const ADMIN = {
  nav: [
    { text: 'Dashboard', path: '/_emdash/admin' },
    { text: 'Comments 2', path: '/_emdash/admin/comments' },
    { text: 'Redirects', path: '/_emdash/admin/redirects' },
    { text: 'Users', path: '/_emdash/admin/users' },
  ],
  settings: [
    { text: 'General', description: 'Site identity', path: '/_emdash/admin/settings/general' },
    { text: 'Security', path: '/_emdash/admin/settings/security' },
  ],
  header: ['View Site', 'Dev Admin'],
  accountMenu: ['Security Settings', 'Settings', 'Log out'],
  screens: {
    '/_emdash/admin': { at: '/_emdash/admin', denied: false, headings: ['Dashboard', 'Users'], buttons: ['Page'], tabs: [], labels: [] },
    '/_emdash/admin/users': { at: '/_emdash/admin/users', denied: false, headings: ['Users'], buttons: ['Invite User'], tabs: [], labels: [] },
    '/_emdash/admin/redirects': { at: '/_emdash/admin/redirects', denied: false, headings: ['Redirects'], buttons: [], tabs: ['Redirects 0'], labels: [] },
    '/_emdash/admin/content-types': { at: '/_emdash/admin/content-types', denied: false, headings: ['Content Types'], buttons: ['New Content Type'], tabs: [], labels: [] },
    '/_emdash/admin/plugins-manager': { at: '/_emdash/admin/plugins-manager', denied: false, headings: ['Plugins'], buttons: [], tabs: [], labels: [], texts: ['No plugins configured'] },
    '/_emdash/admin/settings/general': { at: '/_emdash/admin/settings/general', denied: false, headings: ['General'], buttons: ['Save'], tabs: [], labels: ['Site title'] },
    '/_emdash/admin/settings': { at: '/_emdash/admin/settings', denied: false, headings: ['Settings'], buttons: [], tabs: [], labels: [], texts: ['General', 'Site identity', 'Security', 'Personal'] },
    '/_emdash/admin/media': { at: '/_emdash/admin/media', denied: false, headings: ['Media Library'], buttons: [], tabs: ['Main library 4'], labels: [], texts: ['Users'] },
    'editor: pages/home': { at: '/_emdash/admin/content/pages/1', headings: ['Publish', 'Ownership'], buttons: ['Publish now'], tabs: [], labels: ['Owner', 'Dev Admin'], texts: [] },
    'list: pages': { error: 'Timeout' },
  },
};
const EDITOR = {
  nav: [
    { text: 'Dashboard', path: '/_emdash/admin' },
    { text: 'Comments 2', path: '/_emdash/admin/comments' },
  ],
  settings: [{ text: 'Security', path: '/_emdash/admin/settings/security' }],
  header: ['View Site', 'Sample Editor'],
  accountMenu: ['Security Settings', 'Settings', 'Log out'],
  screens: {
    '/_emdash/admin': { at: '/_emdash/admin', denied: false, headings: ['Dashboard'], buttons: ['Page'], tabs: [], labels: [] },
    '/_emdash/admin/users': { at: '/_emdash/admin/users', denied: true, headings: ['Access denied'], buttons: [], tabs: [], labels: [] },
    '/_emdash/admin/redirects': { at: '/_emdash/admin', denied: false, headings: ['Dashboard'], buttons: [], tabs: [], labels: [] },
    '/_emdash/admin/content-types': { at: '/_emdash/admin/content-types', denied: false, headings: ['Error'], buttons: ['Retry'], tabs: [], labels: [], texts: ['Insufficient permissions'] },
    '/_emdash/admin/plugins-manager': { at: '/_emdash/admin/plugins-manager', denied: false, headings: ['Plugins'], buttons: [], tabs: [], labels: [], texts: ['Loading plugins...'] },
    '/_emdash/admin/settings/general': { error: 'net::ERR_ABORTED' },
    '/_emdash/admin/settings': { at: '/_emdash/admin/settings', denied: false, headings: ['Settings'], buttons: [], tabs: [], labels: [], texts: ['Security', 'Personal'] },
    '/_emdash/admin/media': { at: '/_emdash/admin/media', denied: false, headings: ['Media Library'], buttons: [], tabs: ['Main library 2'], labels: [], texts: [] },
    'editor: pages/home': { at: '/_emdash/admin/content/pages/1', headings: ['Publish'], buttons: [], tabs: [], labels: ['Sample Editor'], texts: ['Read-only', "Your role can't edit this entry."] },
    'list: pages': { headings: ['Pages'] },
  },
};

test("a role's map is compared with the Admin's: what it doesn't have, screen by screen", () => {
  const diff = compareMaps(ADMIN, EDITOR, ['Dev Admin', 'Sample Editor']);
  assert.deepEqual(diff.sidebar, { missing: ['Redirects', 'Users'], extra: [] });
  assert.deepEqual(diff.settings, { missing: ['General'], extra: [], shown: ['Security'] });
  assert.deepEqual(diff.header, { missing: [], extra: [] });
  assert.deepEqual(diff.accountMenu, { missing: [], extra: [] });
  assert.deepEqual(diff.denied, [{ screen: 'Users', key: '/_emdash/admin/users' }]);
  assert.deepEqual(diff.elsewhere, [{ screen: 'Redirects', key: '/_emdash/admin/redirects', at: '/_emdash/admin', atName: 'Dashboard' }]);
  assert.deepEqual(diff.instead, [{ screen: 'content-types', key: '/_emdash/admin/content-types', shows: ['Error', 'Insufficient permissions'] }]);
  assert.deepEqual(diff.readOnly, [{ screen: 'editor: pages/home', key: 'editor: pages/home' }]);
  assert.deepEqual(diff.loading, [{ screen: 'plugins-manager', key: '/_emdash/admin/plugins-manager', shows: 'Loading plugins...' }]);
  assert.deepEqual(diff.failed, [{ screen: 'Settings › General', key: '/_emdash/admin/settings/general', error: 'net::ERR_ABORTED' }]);
  // a count after a name ("Main library 4") isn't a difference, and the Settings screen doesn't
  // repeat the rows reported above; elsewhere a name such as "Users" is still a difference
  assert.deepEqual(diff.screens, {
    '/_emdash/admin': { screen: 'Dashboard', missing: { headings: ['Users'] }, extra: {} },
    '/_emdash/admin/media': { screen: 'media', missing: { texts: ['Users'] }, extra: {} },
  });
  assert.deepEqual(describeDiff(diff), [
    'Sidebar, not shown: Redirects · Users',
    'Settings, not shown: General (shown: Security)',
    'Says Access denied: Users',
    'Opens read-only: editor: pages/home',
    'Redirects opens Dashboard instead (/_emdash/admin)',
    'content-types shows "Error", "Insufficient permissions" instead',
    'Doesn\'t load for this role (stays on "Loading…"): plugins-manager',
    'Less on these screens:',
    '  Dashboard: headings "Users"',
    '  media: texts "Users"',
    "Couldn't map Settings › General: net::ERR_ABORTED",
  ]);
});

test('the same map has nothing to report, and screens get readable names', () => {
  assert.deepEqual(describeDiff(compareMaps(ADMIN, ADMIN)), ["Nothing differs from the Admin's view."]);
  assert.equal(screenName(ADMIN, '/_emdash/admin/comments'), 'Comments');
  assert.equal(screenName(ADMIN, '/_emdash/admin/settings/general'), 'Settings › General');
  assert.equal(screenName(ADMIN, '/_emdash/admin/widgets'), 'widgets');
  assert.equal(screenName(ADMIN, 'list: pages'), 'list: pages');
});

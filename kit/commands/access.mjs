/**
 * `kit access`: who may read the published guide, kept in Cloudflare Access. `setup` prepares
 * the guide's Worker and its Access app once; `list`, `add` and `remove` change the readers.
 */
import { parseArgs } from 'node:util';
import { changePeople, describeRule, findSetup, includeRules, parsePeople, peopleOf } from '../lib/access.mjs';
import { cloudflareApi, credentials, enableWorkersDev, readWranglerConfig } from '../lib/cloudflare.mjs';
import { KitError } from '../lib/config.mjs';

export const summary = 'Who may read the published guide (Cloudflare Access): setup, list, add, remove.';
export const usage = `Usage: npm run access -- <action> [people…] [options]

Who may read the published guide. The list lives in Cloudflare Access, never in this repo.

  setup <people…>    Once, before the first deploy. Creates the guide's Worker (empty, with no
                     address yet), an Access policy that lets these people in, and an Access app
                     that protects every address of the Worker, previews included. Turns on
                     One-time PIN sign-in (a code sent by email) and the workers.dev address in
                     wrangler.jsonc. Run it again to see what's set up; it changes nothing then.
  list               Who may read the guide, and who has signed in.
  add <people…>      Let more people in.
  remove <people…>   Take people out, and sign them out of Access now.

People are email addresses (name@client.com) or whole domains (@client.com).

Options:
  --env-file <path>   a file with CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN, kept outside
                      the repo (or put them in the environment, or in the guide's .env)
  --add-one-time-pin  setup: turn on One-time PIN even though the account has other Access
                      apps, which then offer it too (their policies still decide who gets in)

The API token needs, on this account: Workers Scripts Edit, Access: Apps and Policies Edit, and
Access: Organizations, Identity Providers, and Groups Edit. See kit/playbook/08-publishing.md.`;

const log = (line = '') => console.log(line);

function show(people) {
  const lines = [...people.emails.map((e) => `  ${e}`), ...people.domains.map((d) => `  anyone @${d}`)];
  return lines.length ? lines.join('\n') : '  (nobody)';
}

/** The fields of a reusable policy to send back when changing its include rules. */
function policyBody(policy, include) {
  const keep = ['name', 'decision', 'exclude', 'require', 'approval_groups', 'approval_required', 'isolation_required', 'purpose_justification_required', 'purpose_justification_prompt', 'session_duration', 'mfa_config'];
  const body = { include };
  for (const key of keep) if (policy[key] !== undefined && policy[key] !== null) body[key] = policy[key];
  return body;
}

async function teamDomain(cf) {
  let org;
  try {
    org = await cf.get('/access/organizations', { allow404: true });
  } catch (err) {
    if (/403|not allowed/i.test(err.message)) throw err;
    org = null;
  }
  if (!org?.auth_domain) {
    throw new KitError(
      "Zero Trust isn't set up on this Cloudflare account. Open Zero Trust in the dashboard, pick a team name and the Free plan " +
        '(it asks for a payment method, but the Free plan costs nothing), then run this again.',
    );
  }
  return org.auth_domain;
}

async function setup(cf, wrangler, people, { addOneTimePin }) {
  const domain = await teamDomain(cf);
  const found = await findSetup(cf, wrangler.name);
  if (found.app) {
    log(`Already set up: the Access app "${found.app.name}" protects the Worker "${wrangler.name}".`);
    log(found.policy ? `Readers:\n${show(peopleOf(found.policy.include))}` : 'Its policies are edited in the Zero Trust dashboard.');
    log('\nChange the readers with: npm run access -- add | remove | list');
    return 0;
  }
  if (!people.emails.length && !people.domains.length) {
    throw new KitError('Say who may read the guide: npm run access -- setup name@client.com @client.com');
  }

  // sign-in with a code sent by email, so the client's team needs no account anywhere
  const idps = await cf.all('/access/identity_providers');
  let otp = idps.find((idp) => idp.type === 'onetimepin');
  if (!otp) {
    if (found.apps.length && !addOneTimePin) {
      throw new KitError(
        `This account already has ${found.apps.length} Access app(s), and One-time PIN sign-in isn't on. Turning it on lets ` +
          "people sign in to those apps with an email code too (their policies still decide who gets in). If that's fine, " +
          'run setup again with --add-one-time-pin. Or turn it on yourself under Zero Trust › Integrations › Identity providers.',
      );
    }
    otp = await cf.post('/access/identity_providers', { name: 'One-time PIN', type: 'onetimepin', config: {} });
    log('Turned on One-time PIN sign-in (a code sent by email).');
  }

  let worker = found.worker;
  if (worker) log(`The Worker "${wrangler.name}" already exists. Nothing in Access protected it until now.`);
  else {
    worker = await cf.post('/workers/workers', { name: wrangler.name, subdomain: { enabled: false, previews_enabled: false } });
    log(`Created the Worker "${wrangler.name}". It's empty and has no address yet.`);
  }

  const policy = await cf.post('/access/policies', {
    name: `${wrangler.name} readers`,
    decision: 'allow',
    include: includeRules(people),
    exclude: [],
    require: [],
  });
  let app;
  try {
    app = await cf.post('/access/apps', {
      type: 'self_hosted',
      name: `Website guide: ${wrangler.name}`,
      destinations: [{ type: 'worker', worker_id: worker.id }],
      policies: [{ id: policy.id, precedence: 1 }],
      allowed_idps: [otp.id],
      auto_redirect_to_identity: true,
      app_launcher_visible: false,
      session_duration: '24h',
    });
  } catch (err) {
    await cf.delete(`/access/policies/${policy.id}`).catch(() => {});
    throw err;
  }
  log(`Created the Access app "${app.name}". It protects every address of the Worker, previews included.`);
  log(`Readers (policy "${policy.name}"):\n${show(people)}`);
  log(`They sign in at ${domain} with a code sent to their email.`);

  if (!wrangler.hosts.length && !wrangler.workersDev && enableWorkersDev()) {
    log('\nTurned on the workers.dev address in wrangler.jsonc ("workers_dev": true). Commit that change.');
  }
  log('\nNext: npm run deploy');
  return 0;
}

async function list(cf, wrangler) {
  const found = await findSetup(cf, wrangler.name);
  if (!found.app) {
    log(`Nothing in Access protects the Worker "${wrangler.name}" yet. Run: npm run access -- setup <people…>`);
    return 1;
  }
  log(`Access app: ${found.app.name}`);
  if (!found.policy) {
    log(`Its policies: ${(found.app.policies ?? []).map((p) => p.name).join(', ')}. Edit them in the Zero Trust dashboard.`);
    return 0;
  }
  const people = peopleOf(found.policy.include);
  log(`Readers (policy "${found.policy.name}"):\n${show(people)}`);
  if (people.other.length) log(`Also let in by rules the kit doesn't manage: ${people.other.map(describeRule).join(', ')}`);

  const users = await cf.all('/access/users');
  const allowed = (email) => people.emails.includes(email) || people.domains.includes(email.split('@')[1]);
  const readers = users.filter((u) => u.email && allowed(u.email.toLowerCase()));
  log('\nSigned in at least once:');
  log(readers.length ? readers.map((u) => `  ${u.email}${u.last_successful_login ? `, last on ${u.last_successful_login.slice(0, 10)}` : ''}`).join('\n') : '  nobody yet');
  const seats = users.filter((u) => u.access_seat || u.gateway_seat).length;
  log(`\nSeats in use on this Cloudflare account (all apps): ${seats}. The Free plan has 50.`);
  return 0;
}

async function change(cf, wrangler, people, action) {
  if (!people.emails.length && !people.domains.length) throw new KitError(`Say who to ${action}: npm run access -- ${action} name@client.com`);
  const found = await findSetup(cf, wrangler.name);
  if (!found.app) throw new KitError(`Nothing in Access protects the Worker "${wrangler.name}" yet. Run: npm run access -- setup <people…>`);
  if (!found.policy) throw new KitError(`The Access app "${found.app.name}" doesn't use a single reusable policy, so the kit leaves it alone. Edit it in the Zero Trust dashboard.`);

  const current = peopleOf(found.policy.include);
  const next = changePeople(current, action === 'add' ? { add: people } : { remove: people });
  if (action === 'remove') {
    const absent = [...people.emails.filter((e) => !current.emails.includes(e)), ...people.domains.filter((d) => !current.domains.includes(d)).map((d) => `@${d}`)];
    if (absent.length) log(`Not on the list: ${absent.join(', ')}`);
    if (!next.emails.length && !next.domains.length && !current.other.length) {
      throw new KitError('That would leave nobody able to read the guide. Add someone first, or delete the Access app and the Worker in the dashboard.');
    }
  }
  await cf.put(`/access/policies/${found.policy.id}`, policyBody(found.policy, [...includeRules(next), ...current.other]));
  log(`Readers now:\n${show(next)}`);

  if (action === 'remove') {
    // people taken off the list keep their session until it ends; end it now, and free their seat
    const stillAllowed = (email) => next.emails.includes(email) || next.domains.includes(email.split('@')[1]);
    const gone = (email) => (people.emails.includes(email) || people.domains.includes(email.split('@')[1])) && !stillAllowed(email);
    const users = (await cf.all('/access/users')).filter((u) => u.email && gone(u.email.toLowerCase()));
    for (const user of users) {
      await cf.post('/access/organizations/revoke_user', { email: user.email });
      if (user.access_seat) await cf.patch('/access/seats', [{ seat_uid: user.seat_uid, access_seat: false, gateway_seat: Boolean(user.gateway_seat) }]);
      log(`Signed out ${user.email}${user.access_seat ? ' and freed their seat' : ''}.`);
    }
  }
  return 0;
}

export async function run(args) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: { 'env-file': { type: 'string' }, 'add-one-time-pin': { type: 'boolean' } },
  });
  const [action, ...rest] = positionals;
  if (!['setup', 'list', 'add', 'remove'].includes(action)) throw new KitError(usage);
  const wrangler = readWranglerConfig();
  const cf = cloudflareApi(credentials({ envFile: values['env-file'] }));
  if (action === 'list') return list(cf, wrangler);
  const people = parsePeople(rest);
  if (action === 'setup') return setup(cf, wrangler, people, { addOneTimePin: values['add-one-time-pin'] });
  return change(cf, wrangler, people, action);
}

/**
 * Cloudflare Access for a guide's Worker: who may read the guide, and finding the Access app
 * and policy that protect it. The list of readers lives only in Cloudflare, never in the repo.
 */
import { KitError } from './config.mjs';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DOMAIN = /^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

/**
 * Reads the people given on the command line: an email address, or `@domain` for everyone
 * with an address at that domain.
 * @param {string[]} items
 * @returns {{ emails: string[], domains: string[] }}
 */
export function parsePeople(items) {
  const emails = new Set();
  const domains = new Set();
  const bad = [];
  for (const item of items.flatMap((i) => i.split(',')).map((i) => i.trim().toLowerCase()).filter(Boolean)) {
    if (item.startsWith('@')) {
      if (DOMAIN.test(item.slice(1))) domains.add(item.slice(1));
      else bad.push(item);
    } else if (EMAIL.test(item)) emails.add(item);
    else bad.push(item);
  }
  if (bad.length) {
    throw new KitError(`Not an email address or @domain: ${bad.join(', ')}. Give addresses (name@client.com) or whole domains (@client.com).`);
  }
  return { emails: [...emails], domains: [...domains] };
}

/** The policy's `include` rules for these people. */
export function includeRules({ emails, domains }) {
  return [...emails.map((email) => ({ email: { email } })), ...domains.map((domain) => ({ email_domain: { domain } }))];
}

/**
 * The people a policy's `include` rules let in. Rules the kit doesn't write (groups, IP ranges,
 * "everyone"…) are returned in `other`, so they can be kept and reported.
 */
export function peopleOf(include = []) {
  const emails = [];
  const domains = [];
  const other = [];
  for (const rule of include) {
    if (rule.email?.email) emails.push(rule.email.email.toLowerCase());
    else if (rule.email_domain?.domain) domains.push(rule.email_domain.domain.toLowerCase());
    else other.push(rule);
  }
  return { emails, domains, other };
}

/** Merges `add` into `current` and takes out `remove`. */
export function changePeople(current, { add = { emails: [], domains: [] }, remove = { emails: [], domains: [] } }) {
  const emails = new Set([...current.emails, ...add.emails]);
  const domains = new Set([...current.domains, ...add.domains]);
  for (const e of remove.emails) emails.delete(e);
  for (const d of remove.domains) domains.delete(d);
  return { emails: [...emails].sort(), domains: [...domains].sort() };
}

/** Describes a rule the kit doesn't manage, for reports. */
export function describeRule(rule) {
  const [kind] = Object.keys(rule);
  return kind ?? 'an empty rule';
}

/** The Access apps that protect this Worker as a whole (a `worker` destination). */
export function appsForWorker(apps, workerId) {
  return apps.filter((app) => (app.destinations ?? []).some((d) => d.type === 'worker' && d.worker_id === workerId));
}

/**
 * Checks that the Worker's Access app only lets in the people on its allow policies: no bypass
 * or "everyone" rule, at least one allow policy. Returns the problems found.
 */
export function protectionProblems(app) {
  const problems = [];
  const policies = app.policies ?? [];
  if (!policies.length) problems.push(`the Access app "${app.name}" has no policy`);
  for (const policy of policies) {
    if (policy.decision === 'bypass') problems.push(`the policy "${policy.name}" bypasses sign-in`);
    if (policy.decision === 'non_identity') problems.push(`the policy "${policy.name}" lets requests in without signing in (service auth)`);
    if ((policy.include ?? []).some((rule) => rule.everyone)) problems.push(`the policy "${policy.name}" includes everyone`);
  }
  if (!policies.some((p) => p.decision === 'allow')) problems.push(`the Access app "${app.name}" has no allow policy`);
  return problems;
}

/**
 * Finds the Worker, its Access app and the reusable policy the kit manages.
 * @param {ReturnType<import('./cloudflare.mjs').cloudflareApi>} cf
 * @param {string} name the Worker's name
 */
export async function findSetup(cf, name) {
  const worker = await cf.get(`/workers/workers/${encodeURIComponent(name)}`, { allow404: true });
  const allApps = await cf.all('/access/apps');
  if (!worker) return { worker: null, apps: allApps, app: null, policy: null };
  const apps = appsForWorker(allApps, worker.id);
  if (apps.length > 1) {
    throw new KitError(`More than one Access app protects the Worker "${name}" (${apps.map((a) => a.name).join(', ')}). Keep one, in the Zero Trust dashboard.`);
  }
  const app = apps[0] ?? null;
  let policy = null;
  if (app) {
    const reusable = (app.policies ?? []).filter((p) => p.reusable !== false && p.id);
    if (reusable.length === 1 && (app.policies ?? []).length === 1) policy = await cf.get(`/access/policies/${reusable[0].id}`);
  }
  return { worker, apps: allApps, app, policy };
}

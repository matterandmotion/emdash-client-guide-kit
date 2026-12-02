/**
 * The Cloudflare side of publishing: credentials, a small API client, and reading the guide's
 * wrangler.jsonc. Used by `kit access` and `kit deploy`. Never prints the API token.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { KitError, ROOT } from './config.mjs';

export const WRANGLER_FILE = join(ROOT, 'wrangler.jsonc');
/** The Worker name the template ships with; it must be changed before anything is created. */
export const PLACEHOLDER_NAME = 'rename-me-website-guide';
/** The wrangler version `kit deploy` runs when the guide doesn't install its own. */
export const WRANGLER_VERSION = '4.163.0';

/** True when git ignores `file` in the guide repo (or there's no git repo to commit it to). */
function ignoredByGit(file) {
  try {
    execFileSync('git', ['check-ignore', '-q', file], { cwd: ROOT, stdio: 'ignore' });
    return true;
  } catch (err) {
    return err.status === 128; // not a git repo
  }
}

/**
 * Reads CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN from the environment, after loading
 * `envFile` (or the guide's .env, if git ignores it).
 * @param {{ envFile?: string }} [options]
 */
export function credentials({ envFile } = {}) {
  const file = envFile ? resolve(envFile) : join(ROOT, '.env');
  if (envFile && !existsSync(file)) throw new KitError(`No file at ${file} (--env-file).`);
  if (existsSync(file)) {
    const inside = !relative(ROOT, file).startsWith('..') && !isAbsolute(relative(ROOT, file));
    if (inside && !ignoredByGit(file)) {
      throw new KitError(`${relative(ROOT, file)} holds credentials but git doesn't ignore it. Add it to .gitignore, or keep it outside the repo.`);
    }
    process.loadEnvFile(file);
  }
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID?.trim();
  const token = process.env.CLOUDFLARE_API_TOKEN?.trim();
  const missing = [!accountId && 'CLOUDFLARE_ACCOUNT_ID', !token && 'CLOUDFLARE_API_TOKEN'].filter(Boolean);
  if (missing.length) {
    throw new KitError(
      `Set ${missing.join(' and ')}: in the environment, in a file outside the repo passed with ` +
        '--env-file <path>, or in the guide\'s .env (git ignores it). kit/playbook/08-publishing.md lists the token\'s permissions.',
    );
  }
  return { accountId, token };
}

/** The permission a token needs for each kind of request, for clearer "not allowed" errors. */
function permissionFor(path) {
  if (/^\/access\/(apps|policies)/.test(path)) return 'Access: Apps and Policies';
  if (/^\/access\//.test(path)) return 'Access: Organizations, Identity Providers, and Groups';
  if (/^\/workers\//.test(path)) return 'Workers Scripts';
  return null;
}

/**
 * A client for one account's part of the Cloudflare API.
 *   const cf = cloudflareApi(creds);
 *   const apps = await cf.all('/access/apps');
 * Paths are relative to /accounts/{id}. Returns `result`; throws a KitError with Cloudflare's
 * messages. `allow404: true` returns null instead of throwing on "not found".
 */
export function cloudflareApi({ accountId, token }, { fetchImpl = fetch } = {}) {
  const base = `https://api.cloudflare.com/client/v4/accounts/${accountId}`;
  async function request(method, path, body, { allow404 = false, query } = {}) {
    const url = new URL(base + path);
    for (const [k, v] of Object.entries(query ?? {})) if (v !== undefined) url.searchParams.set(k, String(v));
    let res;
    try {
      res = await fetchImpl(url, {
        method,
        headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch (err) {
      throw new KitError(`Couldn't reach the Cloudflare API (${method} ${path}): ${err.message}`);
    }
    const data = await res.json().catch(() => ({}));
    if (res.status === 404 && allow404) return null;
    if (!res.ok || data.success === false) {
      const messages = (data.errors ?? []).map((e) => `${e.code ? `${e.code} ` : ''}${e.message}`).join('; ') || res.statusText;
      let hint = '';
      if (res.status === 401) hint = '\nThe API token is invalid or expired.';
      if (res.status === 403) {
        const permission = permissionFor(path);
        hint = `\nThe API token isn't allowed to do this${permission ? `: it needs "${permission}" (Edit) on this account` : ''}.`;
      }
      throw new KitError(`Cloudflare refused ${method} ${path} (${res.status}): ${messages}${hint}`);
    }
    return { result: data.result, info: data.result_info };
  }
  return {
    get: async (path, options) => (await request('GET', path, undefined, options))?.result ?? null,
    post: async (path, body, options) => (await request('POST', path, body, options))?.result,
    put: async (path, body, options) => (await request('PUT', path, body, options))?.result,
    patch: async (path, body, options) => (await request('PATCH', path, body, options))?.result,
    delete: async (path, options) => (await request('DELETE', path, undefined, options))?.result,
    /** Every item of a paged list. */
    async all(path, query = {}) {
      const items = [];
      for (let page = 1; ; page++) {
        const { result, info } = await request('GET', path, undefined, { query: { ...query, page, per_page: 50 } });
        items.push(...(result ?? []));
        const total = info?.total_pages ?? (info?.total_count !== undefined ? Math.ceil(info.total_count / 50) : 1);
        if (!result?.length || page >= total) return items;
      }
    },
  };
}

/** Removes comments and trailing commas from JSONC, leaving strings alone. */
export function stripJsonc(text) {
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === '\\' ? 2 : 1;
      out += text.slice(i, j + 1);
      i = j;
    } else if (c === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i++;
      out += '\n';
    } else if (c === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      i = end === -1 ? text.length : end + 1;
    } else out += c;
  }
  return out.replace(/,(\s*[}\]])/g, '$1');
}

/**
 * The guide's wrangler.jsonc, with what the kit needs from it.
 * @returns {{ name: string, workersDev: boolean, previewUrls: boolean, hosts: string[], raw: object }}
 */
export function readWranglerConfig(file = WRANGLER_FILE) {
  if (!existsSync(file)) throw new KitError(`No wrangler.jsonc in the guide (${file}). The kit's template has one; copy it from there.`);
  let raw;
  try {
    raw = JSON.parse(stripJsonc(readFileSync(file, 'utf8')));
  } catch (err) {
    throw new KitError(`wrangler.jsonc isn't valid JSON with comments: ${err.message}`);
  }
  const name = raw.name;
  if (typeof name !== 'string' || !/^[a-z0-9][a-z0-9-]{0,62}$/.test(name)) {
    throw new KitError('"name" in wrangler.jsonc must be the Worker\'s name: lowercase letters, digits and dashes.');
  }
  if (name === PLACEHOLDER_NAME) {
    throw new KitError(
      `Give the guide's Worker its own name in wrangler.jsonc first ("name", now "${PLACEHOLDER_NAME}"), ` +
        'for example "acme-website-guide". Another guide deployed to the same account under the same name would be replaced.',
    );
  }
  if (raw.main) throw new KitError('wrangler.jsonc has "main": the kit deploys the guide as static files only. Remove it.');
  if (raw.env) throw new KitError('wrangler.jsonc has "env" sections, which the kit doesn\'t support. Remove them.');
  const routes = [raw.route, ...(raw.routes ?? [])].filter(Boolean);
  const hosts = [];
  for (const route of routes) {
    const pattern = typeof route === 'string' ? route : route.pattern;
    const host = String(pattern ?? '').replace(/^https?:\/\//, '').split('/')[0];
    if (host && !host.includes('*')) hosts.push(host);
  }
  return {
    name,
    // wrangler's defaults: workers.dev on unless routes are set; previews follow workers.dev
    workersDev: raw.workers_dev ?? routes.length === 0,
    previewUrls: raw.preview_urls ?? raw.workers_dev ?? routes.length === 0,
    hosts,
    raw,
  };
}

/** Turns `"workers_dev": false` into true in wrangler.jsonc, keeping the rest of the file. */
export function enableWorkersDev(file = WRANGLER_FILE) {
  const text = readFileSync(file, 'utf8');
  const next = text.replace(/("workers_dev"\s*:\s*)false/, '$1true');
  if (next === text) return false;
  writeFileSync(file, next);
  return true;
}

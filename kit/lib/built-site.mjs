/**
 * Reads the built guide (dist/) for `kit check`: its pages and anchors, links, field tables,
 * screenshots, and the text readers will see.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const decode = (s) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');

function htmlFiles(dir) {
  const out = [];
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const full = join(d, e.name);
      if (e.isDirectory()) walk(full);
      else if (e.name.endsWith('.html')) out.push(full);
    }
  };
  walk(dir);
  return out;
}

/** The address a built file is served at: dist/a/b/index.html → /a/b/ */
export function routeOf(dist, file) {
  const rel = relative(dist, file).split(sep).join('/');
  if (rel === 'index.html') return '/';
  if (rel.endsWith('/index.html')) return `/${rel.slice(0, -'index.html'.length)}`;
  return `/${rel.replace(/\.html$/, '')}`;
}

/** Parses one page. Exported for the tests. */
export function parsePage(html) {
  const ids = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => decode(m[1])));
  const links = [...html.matchAll(/<a\s[^>]*href="([^"]+)"/g)].map((m) => decode(m[1]));
  const tables = [];
  for (const m of html.matchAll(/<table class="kit-fields"([^>]*)>([\s\S]*?)<\/table>/g)) {
    const attr = (name) => decode(new RegExp(`data-${name}="([^"]*)"`).exec(m[1])?.[1] ?? '') || null;
    tables.push({
      collection: attr('collection'),
      block: attr('block'),
      rows: attr('rows'),
      fields: [...m[2].matchAll(/data-field="([^"]+)"/g)].map((f) => decode(f[1])),
    });
  }
  const screens = [...html.matchAll(/<(img|div)\s[^>]*data-screen="([^"]+)"[^>]*>/g)].map((m) => ({
    name: decode(m[2]),
    missing: m[0].includes('kit-screen-missing'),
  }));
  // the main content's text, without scripts, styles or markup
  const main = /<main[\s\S]*?<\/main>/.exec(html)?.[0] ?? html;
  const text = decode(
    main
      .replace(/<script[\s\S]*?<\/script>/g, ' ')
      .replace(/<style[\s\S]*?<\/style>/g, ' ')
      .replace(/<[^>]+>/g, ' '),
  ).replace(/\s+/g, ' ');
  return { ids, links, tables, screens, text };
}

/** Every page of the built guide, by address. */
export function readBuiltSite(dist) {
  if (!existsSync(dist)) return null;
  const pages = new Map();
  for (const file of htmlFiles(dist)) pages.set(routeOf(dist, file), parsePage(readFileSync(file, 'utf8')));
  return pages;
}

/**
 * Checks an internal link (`/start/signing-in/#passkeys`, or relative to `from`). Returns null
 * when it works, or what's wrong. External links and other schemes are not checked.
 */
export function resolveLink(pages, href, from = '/') {
  if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith('//')) return null;
  const [rawPath, anchor] = href.split('#');
  let path = rawPath.split('?')[0];
  if (path === '') path = from;
  else if (!path.startsWith('/')) path = new URL(path, `https://guide${from}`).pathname;
  if (/\.(png|jpe?g|webp|avif|svg|gif|pdf|css|js|ico|xml|txt|json)$/i.test(path)) return null;
  const candidates = [path, path.endsWith('/') ? path : `${path}/`];
  const key = candidates.find((p) => pages.has(p));
  if (!key) return 'no such page';
  if (anchor && !pages.get(key).ids.has(decodeURIComponent(anchor))) return `no heading or anchor #${anchor} on that page`;
  return null;
}

const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}/gi;
const SECRETS = [
  { kind: 'an EmDash API token', re: /ec_pat_[A-Za-z0-9_-]{8,}/g },
  { kind: 'a bearer token', re: /Bearer\s+[A-Za-z0-9._-]{20,}/g },
  { kind: 'a private key', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/g },
  { kind: 'a local address', re: /\b(?:localhost|127\.0\.0\.1)(?::\d+)?\b/g },
];
const SAFE_DOMAINS = /@(example\.(com|org|net)|[\w-]+\.example)$/i;

/** Things in the guide's text that shouldn't be published. `allow` lists addresses that may appear. */
export function privacyProblems(pages, allow = []) {
  const allowed = new Set(allow.map((a) => a.toLowerCase()));
  const problems = [];
  for (const [route, page] of pages) {
    for (const m of page.text.matchAll(EMAIL)) {
      const address = m[0].toLowerCase();
      if (!allowed.has(address) && !SAFE_DOMAINS.test(address)) problems.push(`${route}: email address ${m[0]} (allow it in guide.config.json "privacy.allow" if it's meant to be there)`);
    }
    for (const { kind, re } of SECRETS) for (const m of page.text.matchAll(re)) problems.push(`${route}: ${kind} (${m[0].slice(0, 24)}…)`);
  }
  return [...new Set(problems)];
}

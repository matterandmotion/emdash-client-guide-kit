/**
 * Talking to the local copy of the website, and only to it.
 */
import { KitError } from './config.mjs';

/** Throws unless the URL points at this machine. */
export function assertLocal(url) {
  const { hostname } = new URL(url);
  if (!['localhost', '127.0.0.1', '[::1]', '::1'].includes(hostname)) {
    throw new KitError(`Refusing ${url}: the kit only talks to a local copy of the website (localhost).`);
  }
}

/**
 * GETs JSON from the local copy. EmDash wraps API answers in { success, data }; this returns data.
 * @param {string} url
 * @param {{ token?: string }} [options]
 */
export async function getJson(url, { token } = {}) {
  assertLocal(url);
  const response = await fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  const text = await response.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    throw new KitError(`${url} answered ${response.status} with something that isn't JSON: ${text.slice(0, 200)}`);
  }
  if (!response.ok || body?.success === false) {
    const message = body?.error?.message ?? body?.message ?? text.slice(0, 200);
    const error = new KitError(`${url} answered ${response.status}: ${message}`);
    error.status = response.status;
    error.code = body?.error?.code;
    throw error;
  }
  return body && typeof body === 'object' && 'data' in body ? body.data : body;
}

/** Waits until the local copy answers, or throws after `timeoutMs`. */
export async function waitFor(url, { timeoutMs = 180_000, everyMs = 1000 } = {}) {
  assertLocal(url);
  const until = Date.now() + timeoutMs;
  let last = '';
  while (Date.now() < until) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
      last = `answered ${response.status}`;
    } catch (err) {
      last = err.cause?.code ?? err.message;
    }
    await new Promise((r) => setTimeout(r, everyMs));
  }
  throw new KitError(`${url} didn't answer within ${Math.round(timeoutMs / 1000)} s (last: ${last}).`);
}

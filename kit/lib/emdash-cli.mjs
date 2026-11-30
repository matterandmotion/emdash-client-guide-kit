/**
 * Runs the EmDash CLI installed in the local copy of the website, so every call uses the same
 * EmDash version as the site. Remote commands always go to the local copy.
 */
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';
import { KitError } from './config.mjs';
import { assertLocal } from './local.mjs';

const run = promisify(execFile);

/** The JavaScript file behind a package's command (its "bin"), inside the local copy. */
export function binOf(siteDir, pkg, name = pkg) {
  let manifest;
  try {
    manifest = JSON.parse(readFileSync(join(siteDir, 'node_modules', pkg, 'package.json'), 'utf8'));
  } catch {
    throw new KitError(`${pkg} isn't installed in the local copy (${siteDir}). Run: npm run site -- reset`);
  }
  const bin = typeof manifest.bin === 'string' ? manifest.bin : manifest.bin?.[name];
  if (!bin) throw new KitError(`${pkg} has no "${name}" command.`);
  return { file: join(siteDir, 'node_modules', pkg, bin), version: manifest.version, dir: dirname(join(siteDir, 'node_modules', pkg, 'package.json')) };
}

/**
 * An EmDash CLI bound to the local copy: `await emdash('content', 'list', 'posts')` returns the
 * parsed JSON. `--url`, `--token` and `--json` are added.
 */
export function emdashCli({ siteDir, url, token, env }) {
  assertLocal(url);
  const { file } = binOf(siteDir, 'emdash');
  return async (...args) => {
    try {
      const { stdout } = await run(process.execPath, [file, ...args, '--url', url, '--token', token, '--json'], {
        cwd: siteDir,
        env,
        maxBuffer: 256 << 20,
      });
      return stdout.trim() ? JSON.parse(stdout) : null;
    } catch (err) {
      let message = String(err.stderr || err.stdout || err.message).trim();
      try {
        message = JSON.parse(err.stdout).error.message;
      } catch {}
      throw new KitError(`emdash ${args.slice(0, 3).join(' ')} failed: ${message.split('\n').slice(-3).join(' ')}`);
    }
  };
}

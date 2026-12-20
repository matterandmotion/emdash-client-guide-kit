#!/usr/bin/env node
/**
 * The kit's commands. Run them through npm (`npm run kit -- <command>`) or directly
 * (`node kit/bin/kit.mjs <command>`). `help` lists them.
 */
import { KitError } from '../lib/config.mjs';

// When the output is piped into something that stops reading (`| head`), keep working quietly
// instead of crashing halfway through a command.
for (const stream of [process.stdout, process.stderr]) {
  stream.on('error', (err) => {
    if (err.code === 'EPIPE') stream.write = () => true;
    else throw err;
  });
}

const COMMANDS = {
  doctor: () => import('../commands/doctor.mjs'),
  site: () => import('../commands/site.mjs'),
  discover: () => import('../commands/discover.mjs'),
  sample: () => import('../commands/sample.mjs'),
  shots: () => import('../commands/shots.mjs'),
  coverage: () => import('../commands/coverage.mjs'),
  check: () => import('../commands/check.mjs'),
  'admin-map': () => import('../commands/admin-map.mjs'),
  roles: () => import('../commands/roles.mjs'),
  access: () => import('../commands/access.mjs'),
  deploy: () => import('../commands/deploy.mjs'),
  update: () => import('../commands/update.mjs'),
};

async function help() {
  const lines = ['Usage: npm run kit -- <command> [options]', '', 'Commands:'];
  for (const [name, load] of Object.entries(COMMANDS)) {
    const command = await load();
    lines.push(`  ${name.padEnd(16)}${command.summary}`);
  }
  lines.push(`  ${'help'.padEnd(16)}This list. "help <command>" shows a command's options.`);
  lines.push('', 'Short forms: npm run site | discover | sample:export | shots | coverage | check | access | deploy');
  console.log(lines.join('\n'));
}

async function main(argv) {
  const [name, ...args] = argv;
  if (!name || name === 'help' || name === '--help' || name === '-h') {
    const topic = args[0];
    if (topic && COMMANDS[topic]) console.log((await COMMANDS[topic]()).usage);
    else await help();
    return 0;
  }
  if (!COMMANDS[name]) {
    console.error(`Unknown command "${name}".\n`);
    await help();
    return 2;
  }
  const command = await COMMANDS[name]();
  // `npm run <script> -- --flag` passes the flags on; called directly, a leading -- may stay
  if (args[0] === '--') args.shift();
  if (args.includes('--help') || args.includes('-h')) {
    console.log(command.usage);
    return 0;
  }
  return (await command.run(args)) ?? 0;
}

main(process.argv.slice(2)).then(
  (code) => process.exit(code),
  (err) => {
    if (err instanceof KitError) console.error(`\n${err.message}`);
    else console.error(err);
    process.exit(1);
  },
);

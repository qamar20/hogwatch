#!/usr/bin/env node
// The `hogwatch` command (after `npm link`): runs server/src/cli.ts with this repo's tsx, from any folder.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const child = spawn(`${root}node_modules/.bin/tsx`, [`${root}server/src/cli.ts`, ...process.argv.slice(2)], {
  stdio: 'inherit',
});
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
child.on('exit', (code, signal) => process.exit(code ?? (signal ? 1 : 0)));

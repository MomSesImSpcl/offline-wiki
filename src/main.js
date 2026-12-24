#!/usr/bin/env node
/** Command line: offline-wiki [folder] [--port 8420] */
import { statSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { createWikiServer } from './server.js';

function fail(message) {
  console.error(message);
  process.exit(1);
}

let args;
try {
  args = parseArgs({ allowPositionals: true, options: { port: { type: 'string', default: '8420' } } });
} catch (error) {
  fail(`${error.message}\nUsage: offline-wiki [folder] [--port 8420]`);
}
const root = resolve(args.positionals[0] ?? '.');
const port = Number(args.values.port);
if (!Number.isInteger(port) || port < 0 || port > 65535) fail(`Not a port number: ${args.values.port}`);
if (!statSync(root, { throwIfNoEntry: false })?.isDirectory()) fail(`Not a folder: ${root}`);

const server = createWikiServer(root);
server.on('error', error => fail(error.code === 'EADDRINUSE' ? `Port ${port} is in use. Choose another one with --port.` : error.message));
server.listen(port, '127.0.0.1', () => console.log(`Wiki of ${root}: http://localhost:${server.address().port}/  (Ctrl+C stops it)`));

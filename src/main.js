#!/usr/bin/env node
/** Command line; see USAGE. */
import { statSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { createWikiServer } from './server.js';
import { check, updateLists } from './upkeep.js';
import { Wiki } from './wiki.js';

const USAGE = `Usage:
  offline-wiki [folder] [--port 8420]   show the wiki in the browser
  offline-wiki search <folder> <words>  find pages, typos allowed
  offline-wiki index [folder]           update the page lists between <!-- pages --> and <!-- /pages -->
  offline-wiki check [folder]           report problems; exit code 1 when there are errors`;

function fail(message) {
  console.error(message);
  process.exit(1);
}

let args;
try {
  args = parseArgs({ allowPositionals: true, options: { port: { type: 'string', default: '8420' }, help: { type: 'boolean', short: 'h' } } });
} catch (error) {
  fail(`${error.message}\n${USAGE}`);
}
if (args.values.help) {
  console.log(USAGE);
  process.exit();
}
const command = ['search', 'index', 'check'].includes(args.positionals[0]) ? args.positionals.shift() : 'show';
const [folder = '.', ...words] = args.positionals;
const root = resolve(folder);
if (!statSync(root, { throwIfNoEntry: false })?.isDirectory()) fail(`Not a folder: ${root}`);
if (command === 'search' ? !words.length : words.length) fail(USAGE);

try {
  ({ show, search, index, check: report })[command]();
} catch (error) {
  fail(error.message);
}

function show() {
  const port = Number(args.values.port);
  if (!Number.isInteger(port) || port < 0 || port > 65535) fail(`Not a port number: ${args.values.port}`);
  const server = createWikiServer(root);
  server.on('error', error => fail(error.code === 'EADDRINUSE' ? `Port ${port} is in use. Choose another one with --port.` : error.message));
  server.listen(port, '127.0.0.1', () => console.log(`Wiki of ${root}: http://localhost:${server.address().port}/  (Ctrl+C stops it)`));
}

function search() {
  const pages = new Wiki(root).search(words.join(' '));
  for (const page of pages.slice(0, 10)) console.log(`${page.path}: ${page.title}\n  ${page.summary}`);
  if (!pages.length) console.log('No page matches. Try synonyms before you create a page.');
  if (pages.length > 10) console.log(`${pages.length - 10} weaker matches not shown.`);
}

function index() {
  const updated = updateLists(new Wiki(root));
  console.log(updated.length ? `Updated ${updated.join(', ')}` : 'All page lists are up to date.');
}

function report() {
  const wiki = new Wiki(root);
  const { errors, hints } = check(wiki);
  for (const line of errors) console.log(`error  ${line}`);
  for (const line of hints) console.log(`hint   ${line}`);
  console.log(`${wiki.pages.size} pages, ${errors.length} errors, ${hints.length} hints`);
  if (errors.length) process.exitCode = 1;
}

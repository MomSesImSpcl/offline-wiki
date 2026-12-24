import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, test } from 'node:test';
import { createWikiServer } from '../src/server.js';

const root = mkdtempSync(join(tmpdir(), 'offline-wiki-'));
const write = (path, text) => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
};
let server, base;
const get = path => fetch(base + path, { redirect: 'manual' });
const html = async path => (await get(path)).text();
const titles = async query => (await (await get(`/~/suggest?q=${encodeURIComponent(query)}`)).json()).map(p => p.title);

before(async () => {
  write('README.md', '# Bakery & Co\n\nEverything about the bakery.\n\n- [Bread](goods/bread.md#how-it-works)\n- [Goods](goods/)\n- [Cake](goods/cake.md)\n- [Code](../src/oven.js)\n');
  write('goods/README.md', '# Goods\n\nWhat the bakery sells.\n');
  write('goods/bread.md', [
    '# Bread', '', '**Type:** product', '**Related:** [Oven](../tools/big%20oven.md)', '',
    'A loaf made from *flour*.', '', '## How it works', '', 'Knead & bake.', '', '### Notes', '', '## How it works', '',
    '<script>alert(1)</script>', '', '[bad](javascript:alert(1)) ![Loaf](loaf.png)',
  ].join('\r\n'));
  write('goods/loaf.png', 'image');
  write('tools/big oven.md', '# Oven\n\nBakes at high temperature.\n');
  write('.hidden/secret.md', '# Secret\n');
  write('notes.txt', 'private');
  server = createWikiServer(root);
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => {
  server.close();
  server.closeAllConnections();
  rmSync(root, { recursive: true });
});

test('a folder opens its README', async () => {
  assert.equal((await get('/')).headers.get('location'), '/README.md');
  assert.equal((await get('/goods')).headers.get('location'), '/goods/README.md');
});

test('header fields become the infobox and headings the contents', async () => {
  const page = await html('/goods/bread.md');
  assert.match(page, /<th scope="row">Type<\/th><td>product<\/td>/);
  assert.match(page, /<th scope="row">Related<\/th><td><a href="\/tools\/big%20oven\.md">Oven<\/a>/);
  assert.doesNotMatch(page, /<strong>Type/);
  assert.match(page, /<li class="depth2"><a href="#how-it-works">/);
  assert.match(page, /<li class="depth3"><a href="#notes">/);
  assert.match(page, /<h2 id="how-it-works-1">/);
  assert.equal(page.match(/<h1/g).length, 1);
});

test('links go to pages, missing pages are red, files outside the wiki are not links', async () => {
  const page = await html('/README.md');
  assert.match(page, /<title>Bakery &#38; Co<\/title>/);
  assert.match(page, /<a href="\/goods\/bread\.md#how-it-works">Bread/);
  assert.match(page, /<a href="\/goods\/README\.md">Goods/);
  assert.match(page, /<a class="new" href="\/goods\/cake\.md"/);
  assert.match(page, /<span class="outside"[^>]*>Code/);
});

test('a page lists what links to it', async () => {
  assert.match(await html('/tools/big%20oven.md'), /What links here:<\/b> <ul><li><a href="\/goods\/bread\.md">Bread/);
});

test('search finds typos, word starts and text, best match first', async () => {
  assert.equal((await titles('braed'))[0], 'Bread');
  assert.deepEqual(await titles('hgih temperture'), ['Oven']);
  assert.deepEqual(await titles('!?'), []);
  assert.equal((await titles('flo'))[0], 'Bread');
  assert.equal((await titles('oven'))[0], 'Oven');
  assert.deepEqual(await titles('secret'), []);
  assert.match(await html('/~/search?q=%3Cb%3E'), /No page matches “&#60;b&#62;”/);
});

test('changed, new and deleted files show without a restart', async () => {
  write('tea.md', '# Tea\n\nHot drink.\n');
  assert.deepEqual(await titles('tea'), ['Tea']);
  write('tea.md', '# Coffee\n\nAnother drink entirely.\n');
  assert.deepEqual(await titles('coffee'), ['Coffee']);
  rmSync(join(root, 'tea.md'));
  assert.deepEqual(await titles('coffee'), []);
  assert.equal((await get('/tea.md')).status, 404);
});

test('only pages and images of the folder are served', async () => {
  assert.equal((await get('/goods/loaf.png')).headers.get('content-type'), 'image/png');
  for (const path of ['/notes.txt', '/.hidden/secret.md', '/..%2f..%2fpackage.json', '/%2e%2e/README.md/x']) assert.equal((await get(path)).status, 404, path);
  assert.equal((await get('/%zz')).status, 400);
});

test('scripts in pages cannot run and other host names are refused', async () => {
  const response = await get('/goods/bread.md');
  assert.match(response.headers.get('content-security-policy'), /script-src 'self'/);
  assert.doesNotMatch(await response.text(), /href="javascript:/);
  const status = await new Promise(done => request(base, { headers: { Host: 'evil.example' } }, res => { res.resume(); done(res.statusCode); }).end());
  assert.equal(status, 403);
  assert.equal((await fetch(base, { method: 'POST' })).status, 405);
});

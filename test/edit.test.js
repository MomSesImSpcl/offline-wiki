import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { createWikiServer } from '../src/server.js';

const BREAD = '# Bread\n\n**Type:** product\n**Tier:** core\n\nA loaf.\n\n## Baking\n\nHot & <fast>.\n\n### Time\n\nOne hour.\n\n## Notes\n\nNone.\n';
let root, server, base;
const write = (path, text) => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
};
const read = path => readFileSync(join(root, path), 'utf8');
const get = async path => (await fetch(base + path)).text();
const post = (path, form, origin = base) => fetch(base + path, { method: 'POST', body: new URLSearchParams(form), headers: { Origin: origin }, redirect: 'manual' });
const unescape = html => html.replace(/&#(\d+);/g, (_, code) => String.fromCharCode(code));

/** The form of an edit page as a browser would send it: line breaks as CRLF. */
const openForm = async path => formIn(await get(path));
function formIn(html) {
  const form = Object.fromEntries([...html.matchAll(/<input type="hidden" name="(\w+)" value="([^"]*)">/g)].map(([, name, value]) => [name, unescape(value).replaceAll('\n', '\r\n')]));
  form.text = unescape(/<textarea name="text"[^>]*>\n([^]*?)<\/textarea>/.exec(html)[1]).replaceAll('\n', '\r\n');
  return form;
}

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'offline-wiki-'));
  write('README.md', '# Bakery\n\nAll about it.\n\n<!-- pages -->\n<!-- /pages -->\n');
  write('goods/bread.md', BREAD);
  server = createWikiServer(root);
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  base = `http://127.0.0.1:${server.address().port}`;
});
afterEach(() => {
  server.close();
  server.closeAllConnections();
  rmSync(root, { recursive: true });
});

test('a section edit changes only that section, subsections included', async () => {
  assert.match(await get('/goods/bread.md'), /<h2 id="baking">Baking <a class="edit" href="\/~\/edit\?page=goods%2Fbread\.md&#38;section=1"/);
  const form = await openForm('/~/edit?page=goods/bread.md&section=1');
  assert.equal(form.text, '## Baking\r\n\r\nHot & <fast>.\r\n\r\n### Time\r\n\r\nOne hour.');
  const response = await post('/~/edit', { ...form, text: '## Baking bread\r\n\r\nSlow.' });
  assert.equal(response.status, 303);
  assert.equal(response.headers.get('location'), '/goods/bread.md#baking-bread');
  assert.equal(read('goods/bread.md'), BREAD.replace('## Baking\n\nHot & <fast>.\n\n### Time\n\nOne hour.', '## Baking bread\n\nSlow.'));
});

test('saving without a change leaves the file byte for byte, with its line breaks and byte order mark', async () => {
  const text = `\uFEFF${BREAD.replaceAll('\n', '\r\n')}`;
  write('goods/bread.md', text);
  for (const section of ['', '&section=0', '&section=1', '&section=3']) {
    assert.equal((await post('/~/edit', await openForm(`/~/edit?page=goods/bread.md${section}`))).status, 303);
    assert.equal(read('goods/bread.md'), text, section);
  }
  await post('/~/edit', { ...await openForm('/~/edit?page=goods/bread.md&section=3'), text: '## Notes\n\nSome.' });
  assert.equal(read('goods/bread.md'), text.replace('None.', 'Some.'));
});

test('a change elsewhere on the page by someone else is kept', async () => {
  const form = await openForm('/~/edit?page=goods/bread.md&section=3');
  write('goods/bread.md', BREAD.replace('A loaf.', 'A loaf made by an agent.'));
  assert.equal((await post('/~/edit', { ...form, text: '## Notes\n\nMine.' })).status, 303);
  assert.equal(read('goods/bread.md'), BREAD.replace('A loaf.', 'A loaf made by an agent.').replace('None.', 'Mine.'));
});

test('a change of the same text by someone else stops the save and shows both versions', async () => {
  for (const [query, mine] of [['&section=3', '## Notes\n\nMine.'], ['', '# Bread\n\nMine.\n']]) {
    write('goods/bread.md', BREAD);
    const form = await openForm(`/~/edit?page=goods/bread.md${query}`);
    const theirs = BREAD.replace('None.', 'Theirs.');
    write('goods/bread.md', theirs);
    const response = await post('/~/edit', { ...form, text: mine });
    const html = await response.text();
    assert.equal(response.status, 409);
    assert.equal(read('goods/bread.md'), theirs);
    assert.match(html, /readonly[^>]*>[^<]*Theirs\./);
    assert.match(html, /name="text"[^>]*>[^<]*Mine\./);
    assert.equal((await post('/~/edit', formIn(html))).status, 303);
    assert.equal(read('goods/bread.md'), query ? BREAD.replace('None.', 'Mine.') : mine);
  }
});

test('nothing is lost when the section or page is gone', async () => {
  const form = await openForm('/~/edit?page=goods/bread.md&section=3');
  write('goods/bread.md', '# Bread\n\nShort.\n');
  let response = await post('/~/edit', { ...form, text: '## Notes\n\nMine.' });
  assert.equal(response.status, 409);
  assert.match(await response.text(), /readonly[^>]*>[^<]*Mine\./);
  assert.equal(read('goods/bread.md'), '# Bread\n\nShort.\n');
  rmSync(join(root, 'goods/bread.md'));
  response = await post('/~/edit', { ...form, text: 'Mine.' });
  assert.equal(response.status, 409);
  assert.match(await response.text(), /Mine\./);
  assert.equal(existsSync(join(root, 'goods/bread.md')), false);
});

test('an empty page and a file that is not UTF-8 are not saved', async () => {
  const form = await openForm('/~/edit?page=goods/bread.md');
  assert.equal((await post('/~/edit', { ...form, text: ' ' })).status, 422);
  assert.equal(read('goods/bread.md'), BREAD);
  writeFileSync(join(root, 'goods/bread.md'), Buffer.from([0x23, 0x20, 0xe4, 0x0a]));
  assert.equal((await fetch(`${base}/~/edit?page=goods/bread.md`)).status, 500);
});

test('a new page shows similar pages first and starts from the fields of its neighbors', async () => {
  assert.match(await get('/~/new?folder=goods'), /<option value="goods" selected>/);
  const html = await get('/~/new?title=Braed+rolls&folder=goods');
  assert.match(html, /Is it one of these\?[^]*<a href="\/goods\/bread\.md">Bread</);
  assert.match(html, /name="path" value="goods\/braed-rolls\.md"/);
  assert.match(html, /# Braed rolls\n\n\*\*Type:\*\* \n\*\*Tier:\*\* \n\*\*Aliases:\*\* \n/);
  assert.match(await get('/goods/rye-bread.md'), /href="\/~\/new\?title=Rye\+bread&#38;path=goods%2Frye-bread\.md">Create it/);
});

test('a created page is saved and listed, empty fields are not shown', async () => {
  const response = await post('/~/new', { title: 'Rolls', path: 'goods/small/rolls.md', text: '# Rolls\r\n\r\n**Type:** \r\n**Aliases:** buns\r\n\r\nSmall breads.\r\n\r\n' });
  assert.equal(response.headers.get('location'), '/goods/small/rolls.md');
  assert.equal(read('goods/small/rolls.md'), '# Rolls\n\n**Type:** \n**Aliases:** buns\n\nSmall breads.\n');
  assert.match(read('README.md'), /- \[Rolls\]\(goods\/small\/rolls\.md\): Small breads\./);
  assert.doesNotMatch(await get('/goods/small/rolls.md'), /<th scope="row">Type/);
});

test('a new page needs a title, a summary and a free, safe file name', async () => {
  const text = '# Rolls\n\nSmall breads.\n';
  for (const path of ['../rolls.md', '/rolls.md', 'a/../../rolls.md', 'a\\rolls.md', 'C:/rolls.md', '.git/rolls.md', 'rolls.txt', 'rolls.md:x.md', 'con.md', '~/rolls.md', 'a//rolls.md', '']) {
    const response = await post('/~/new', { title: 'Rolls', path, text });
    assert.equal(response.status, 422, path);
    assert.match(await response.text(), /Small breads\./);
  }
  assert.equal((await post('/~/new', { path: 'rolls.md', text: 'Small breads.' })).status, 422);
  assert.equal((await post('/~/new', { path: 'rolls.md', text: '# Rolls\n' })).status, 422);
  assert.equal((await post('/~/new', { path: 'goods/bread.md', text })).status, 422);
  assert.equal(read('goods/bread.md'), BREAD);
  assert.equal(existsSync(join(root, 'rolls.md')), false);
});

test('other websites cannot save', async () => {
  const form = await openForm('/~/edit?page=goods/bread.md');
  for (const origin of ['https://evil.example', 'null']) assert.equal((await post('/~/edit', { ...form, text: '# Gone\n' }, origin)).status, 403);
  assert.equal((await fetch(`${base}/~/edit`, { method: 'POST', body: new URLSearchParams(form) })).status, 403);
  assert.equal((await post('/~/new', { path: 'x.md', text: '# X\n\nX.\n' }, 'https://evil.example')).status, 403);
  assert.equal((await post('/~/edit', { ...form, text: 'x'.repeat(5_000_001) })).status, 413);
  assert.equal(read('goods/bread.md'), BREAD);
});

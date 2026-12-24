import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { check, updateLists } from '../src/upkeep.js';
import { Wiki } from '../src/wiki.js';

let root;
beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'offline-wiki-')); });
afterEach(() => rmSync(root, { recursive: true }));
const write = (path, text) => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
};
const read = path => readFileSync(join(root, path), 'utf8');
const body = path => {
  const wiki = new Wiki(root);
  return wiki.render(wiki.pages.get(path)).body;
};
const run = (...args) => spawnSync(process.execPath, [fileURLToPath(new URL('../src/main.js', import.meta.url)), ...args], { encoding: 'utf8' });

test('titles and aliases link on their first mention in a section', () => {
  write('oven.md', '# Oven\n\n**Aliases:** stove, baking oven\n\nBakes. The oven is hot.\n');
  write('bread.md', '# Bread\n\nPut it in the baking\noven & wait. Ovens differ.\n\n## The oven\n\nA Stove, `oven`, [an oven](other.md), ovenproof, pre-oven.\n');
  const bread = body('bread.md');
  assert.match(bread, /<p>Put it in the <a href="\/oven\.md">baking\noven<\/a> &amp; wait\. Ovens differ\./);
  assert.match(bread, /<h2 id="the-oven">The oven <a class="edit"/);
  assert.match(bread, /A <a href="\/oven\.md">Stove<\/a>, <code>oven<\/code>, <a class="new"[^>]*>an oven<\/a>, ovenproof, pre-oven\./);
  assert.doesNotMatch(body('oven.md'), /<a /);
  const wiki = new Wiki(root);
  assert.deepEqual(wiki.linksTo(wiki.pages.get('oven.md')).map(p => p.path), ['bread.md']);
  assert.equal(wiki.search('stove')[0].path, 'oven.md');
});

test('the longest term wins, plurals match, and a page can keep its title from linking', () => {
  write('police.md', '# Police\n\nOfficers.\n');
  write('raid.md', '# Police raid\n\nA search.\n');
  write('store.md', '# Store\n\n**Autolink:** off\n**Aliases:** shop\n\nSells things.\n');
  write('a.md', '# A page\n\nPolice raids hit the store or shop.\n');
  assert.equal(body('a.md'), '<p><a href="/raid.md">Police raids</a> hit the store or <a href="/store.md">shop</a>.</p>\n');
  const wiki = new Wiki(root);
  assert.deepEqual(wiki.render(wiki.pages.get('store.md')).fields.map(f => f.name), ['Aliases']);
});

test('a term claimed twice links nowhere until one page gives it up', () => {
  write('a.md', '# Till\n\nTakes money.\n');
  write('b.md', '# Register\n\n**Aliases:** till\n\nTakes money.\n');
  write('c.md', '# Shop\n\nA till.\n');
  const wiki = new Wiki(root);
  assert.equal(wiki.render(wiki.pages.get('c.md')).body, '<p>A till.</p>\n');
  assert.match(check(wiki).errors.join('\n'), /a\.md, b\.md: all claim "till"/);
  write('b.md', '# Register\n\nTakes money.\n');
  wiki.refresh();
  assert.match(wiki.render(wiki.pages.get('c.md')).body, /<a href="\/a\.md">till/);
});

test('index fills the page list and leaves the rest of the file alone', () => {
  write('README.md', '# Wiki\r\n\r\nAll about it.\r\n\r\n```\r\n<!-- pages -->\r\n<!-- /pages -->\r\n```\r\n\r\n<!-- pages -->\r\n- old\r\n<!-- /pages -->\r\n\r\nThe end.\r\n');
  write('b (new).md', '# B [x]\n\nSecond\npage.\n');
  write('a.md', '# A\n\nFirst page.\n');
  write('sub/README.md', '# Sub\n\nA folder.\n\n- [C](c.md)\n');
  write('sub/c.md', '# C\n\nIn the folder.\n');
  write('deep/er/d.md', '# D\n\nWithout a folder page.\n');
  assert.match(check(new Wiki(root)).errors.join('\n'), /README\.md: page list is out of date/);
  assert.deepEqual(updateLists(new Wiki(root)), ['README.md']);
  assert.equal(read('README.md'), [
    '# Wiki', '', 'All about it.', '', '```', '<!-- pages -->', '<!-- /pages -->', '```', '', '<!-- pages -->', '',
    '- [A](a.md): First page.', '- [B \\[x\\]](b%20%28new%29.md): Second page.', '- [D](deep/er/d.md): Without a folder page.', '- [Sub](sub/README.md): A folder.',
    '', '<!-- /pages -->', '', 'The end.', '',
  ].join('\r\n'));
  assert.deepEqual(updateLists(new Wiki(root)), []);
  assert.deepEqual(check(new Wiki(root)).errors, []);
});

test('index refuses a list without an end instead of eating the page', () => {
  const text = '# Wiki\n\nAll.\n\n<!-- pages -->\n\nPrecious text.\n';
  write('README.md', text);
  assert.throws(() => updateLists(new Wiki(root)), /README\.md: <!-- pages --> has no/);
  assert.equal(read('README.md'), text);
});

test('check finds what is broken', () => {
  write('README.md', '# Wiki\n\nAll about it. See [A](a.md#uses), [title](a.md#a), [B](b.md#none), [gone](gone.md), [top](#nope), [code](../missing.js).\n');
  write('a.md', `# A\n\n${'Long. '.repeat(60)}\n\n## Uses\n`);
  write('b.md', 'No title.\n');
  write('c.md', '# C\n\n## Only a heading\n');
  write('GENERAL.md', '# General\n\nKeep in mind.\n');
  const { errors, hints } = check(new Wiki(root));
  assert.deepEqual(errors.sort(), [
    'README.md: dead link #nope: that page has no such section',
    'README.md: dead link ../missing.js',
    'README.md: dead link b.md#none: that page has no such section',
    'README.md: dead link gone.md',
    'README.md: does not list GENERAL.md',
    'README.md: does not list c.md',
    'b.md: no title; start the page with "# Title"',
    'c.md: no summary; write a short paragraph below the title and header fields',
  ].sort());
  assert.equal(hints.length, 2);
  assert.match(hints.join('\n'), /a\.md: the summary has 359 characters/);
  assert.match(hints.join('\n'), /GENERAL\.md: about 6 tokens/);
});

test('the command line reports, searches and sets the exit code', () => {
  write('README.md', '# Wiki\n\nAll about it.\n\n<!-- pages -->\n<!-- /pages -->\n');
  write('oven.md', '# Oven\n\n**Aliases:** stove\n\nBakes.\n');
  assert.equal(run('check', root).status, 1);
  assert.match(run('index', root).stdout, /Updated README\.md/);
  assert.equal(run('check', root).status, 0);
  assert.match(run('search', root, 'stvoe').stdout, /^oven\.md: Oven\n  Bakes\./);
  assert.equal(run('search', root).status, 1);
  assert.equal(run(join(root, 'nope')).status, 1);
});

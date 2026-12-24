/** Keeps a wiki in order: writes the page lists of folder pages and finds problems. */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { markdown, slugOf } from './wiki.js';

const START = '<!-- pages -->';
const END = '<!-- /pages -->';
const MAX = { summary: 300, list: 50, page: 20000 };

const folderOf = page => posix.dirname(page.path).replace(/^\.$/, '');
const escapeMarkdown = text => text.replace(/[\\`*_[\]<>]/g, '\\$&');

/** Pages a folder page lists: those in its folder, and for each subfolder its own folder page, or its pages if it has none. */
function listedPages(wiki, folder, except) {
  const pages = [];
  const subfolders = new Set();
  for (const page of wiki.pages.values()) {
    const parent = folderOf(page);
    if (parent === folder) pages.push(page);
    else if (!folder || parent.startsWith(`${folder}/`)) subfolders.add(posix.join(folder, parent.slice(folder ? folder.length + 1 : 0).split('/')[0]));
  }
  for (const subfolder of subfolders) {
    const index = wiki.pageAt(subfolder);
    pages.push(...index ? [index] : listedPages(wiki, subfolder));
  }
  return pages.filter(page => page !== except).sort((a, b) => a.title.localeCompare(b.title, 'en') || (a.path < b.path ? -1 : 1));
}

/** A folder page's file with its page list brought up to date, or null when it has no list markers. */
function withPageList(wiki, page) {
  const original = readFileSync(join(wiki.root, page.path), 'utf8');
  const text = original.replaceAll('\r\n', '\n');
  // The parser tells real markers from ones shown in a code block.
  let offset = 0;
  let start = -1;
  let end = -1;
  for (const token of markdown.lexer(text)) {
    const mark = token.type === 'html' ? token.raw.trim() : '';
    if (mark === START && start < 0) start = offset + START.length;
    else if (mark === END && start >= 0 && end < 0) end = offset;
    offset += token.raw.length;
  }
  if (start < 0) return null;
  if (end < 0 || !text.startsWith(END, end)) throw new Error(`${page.path}: ${START} has no ${END} after it`);

  const list = listedPages(wiki, folderOf(page), page).map(p => {
    const path = posix.relative(folderOf(page), p.path).split('/').map(encodeURIComponent).join('/').replace(/[()]/g, c => `%${c.charCodeAt(0).toString(16)}`);
    return `- [${escapeMarkdown(p.title)}](${path})${p.summary ? `: ${escapeMarkdown(p.summary)}` : ''}`;
  });
  const updated = `${text.slice(0, start)}\n\n${list.join('\n')}\n\n${text.slice(end)}`;
  return { changed: updated !== text, text: original.includes('\r\n') ? updated.replaceAll('\n', '\r\n') : updated };
}

/** Rewrites outdated page lists; returns the paths written. */
export function updateLists(wiki) {
  const outdated = [...wiki.pages.values()].filter(page => wiki.isFolderPage(page))
    .map(page => ({ path: page.path, list: withPageList(wiki, page) })).filter(({ list }) => list?.changed);
  for (const { path, list } of outdated) writeFileSync(join(wiki.root, path), list.text);
  return outdated.map(({ path }) => path);
}

/** Errors to fix and hints to consider, each a "path: message" line. */
export function check(wiki) {
  const errors = [];
  const hints = [];
  if (!wiki.pageAt('')) errors.push('README.md: the wiki has no main page');

  for (const page of wiki.pages.values()) {
    const error = message => errors.push(`${page.path}: ${message}`);
    const hint = message => hints.push(`${page.path}: ${message}`);
    if (!page.hasTitle) error('no title; start the page with "# Title"');
    if (!page.summary) error('no summary; write a short paragraph below the title and header fields');
    if (page.summary.length > MAX.summary) hint(`the summary has ${page.summary.length} characters; aim for ${MAX.summary} at most`);
    if (page.size > MAX.page) hint(`the page has ${page.size} characters; consider splitting it`);

    for (const { href, path, hash, target } of wiki.render(page).links) {
      if (!target && !existsSync(join(wiki.root, path))) error(`dead link ${href}`);
      if (target && hash.length > 1) {
        const ids = [slugOf(target.title), ...wiki.render(target).contents.map(c => c.id)];
        if (!ids.includes(decode(hash.slice(1)))) error(`dead link ${href}: that page has no such section`);
      }
    }

    if (wiki.isFolderPage(page)) {
      const list = withPageList(wiki, page);
      if (list?.changed) error('page list is out of date; run the index command');
      const count = listedPages(wiki, folderOf(page), page).length;
      if (count > MAX.list) hint(`the folder has ${count} pages to choose from; consider subfolders`);
      for (const listed of listedPages(wiki, folderOf(page), page)) {
        if (!list && !wiki.render(page).links.some(link => link.target === listed)) error(`does not list ${listed.path}`);
      }
    }
  }
  for (const [term, pages] of wiki.duplicates) errors.push(`${pages.map(p => p.path).join(', ')}: all claim "${term}" as title or alias, so it links nowhere`);

  const general = wiki.pages.get('GENERAL.md');
  if (general) hints.push(`GENERAL.md: about ${Math.round(general.size / 4)} tokens, read for every task (for information, there is no limit)`);
  return { errors, hints };
}

function decode(text) {
  try { return decodeURIComponent(text); } catch { return text; }
}

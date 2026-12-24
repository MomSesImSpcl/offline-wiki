/** Changes pages from the browser. A save replaces only the text the user was shown, never what someone else changed since. */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { markdown, parse } from './wiki.js';

const lines = text => text.replace(/\r\n?/g, '\n');
const firstLine = text => text.split('\n', 1)[0].trim();

/** A file's text with plain line breaks, and a write that keeps its own line breaks and byte order mark. */
export function openFile(path) {
  let raw;
  try {
    raw = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(readFileSync(path));
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error instanceof TypeError ? new Error(`${path} is not UTF-8 text, so saving could damage it`) : error;
  }
  const mark = raw.startsWith('\uFEFF') ? '\uFEFF' : '';
  const eol = raw.includes('\r\n') ? '\r\n' : '\n';
  return { text: lines(raw.slice(mark.length)), write: text => writeFileSync(path, mark + text.replaceAll('\n', eol)) };
}

/** A page's sections in heading order, each up to the next heading of its level or above. */
function sectionsOf(text) {
  const headings = [];
  let offset = 0;
  for (const token of markdown.lexer(text)) {
    if (token.type === 'heading') headings.push({ start: offset, depth: token.depth });
    offset += token.raw.length;
  }
  return headings.map(({ start, depth }, i) => ({
    start,
    original: text.slice(start, headings.slice(i + 1).find(next => next.depth <= depth)?.start ?? text.length),
  }));
}

/** The text to edit: one section by its number among the page's headings, or the whole page. */
export function startEdit(wiki, path, section) {
  const { text } = openFile(join(wiki.root, path));
  const found = /^\d+$/.test(section) ? sectionsOf(text)[section] : undefined;
  return found ? { ...found, whole: false } : { start: 0, original: text, whole: true };
}

/**
 * Saves an edit of the text the user was shown (original, at start).
 * Returns the saved text, an error, or a conflict with the text as it is now (null when it is gone).
 */
export function saveEdit(wiki, { path, start, original, text, whole }) {
  original = lines(original);
  text = lines(text);
  const file = wiki.pages.has(path) ? openFile(join(wiki.root, path)) : null;
  if (!file) return { conflict: null };
  if (whole && !text.trim()) return { error: 'A page cannot be empty. To remove it, delete its file.' };
  const first = file.text.indexOf(original);
  const at = whole ? (file.text === original ? 0 : -1)
    : !original.trim() ? -1
    : file.text.startsWith(original, start) ? start
    : first === file.text.lastIndexOf(original) ? first : -1;
  if (at < 0) {
    if (whole) return { conflict: { start: 0, original: file.text } };
    const same = sectionsOf(file.text).filter(s => firstLine(s.original) === firstLine(original));
    return { conflict: same.length === 1 ? same[0] : null };
  }
  // Keep the blank lines before the next heading, even if the user removed them.
  const saved = text.trim() ? text.trimEnd() + original.slice(original.trimEnd().length) : '';
  if (saved !== original) file.write(file.text.slice(0, at) + saved + file.text.slice(at + original.length));
  return { saved };
}

const badName = name => /^\.|[. ]$|[<>:"|?*\\\x00-\x1f]|^$/.test(name) || /^(~|node_modules|(con|prn|aux|nul|com\d|lpt\d)(\..*)?)$/i.test(name);

/** Creates a page; returns an error when it cannot. */
export function createPage(wiki, path, text) {
  if (!/\.md$/i.test(path) || path.split('/').some(badName)) return { error: 'The file must be a path inside the wiki that ends in .md, without special characters.' };
  const page = parse(path, lines(text));
  if (!page.hasTitle) return { error: 'The page needs a title: a first line like "# Title".' };
  if (!page.summary) return { error: 'The page needs a summary: a short paragraph below the title and fields.' };
  const file = join(wiki.root, path);
  try {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, `${lines(text).trim()}\n`, { flag: 'wx' });
  } catch (error) {
    if (error.code === 'EEXIST') return { error: `${path} exists already. Edit that page or choose another file name.` };
    throw error;
  }
  return {};
}

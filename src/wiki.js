/** Reads a folder of Markdown files: its pages, the links between them, and fuzzy search over them. */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, posix } from 'node:path';
import { Marked } from '../vendor/marked/marked.esm.js';
import MiniSearch from '../vendor/minisearch/index.js';

const PAGE = /\.(md|markdown)$/i;
const IMAGE = /\.(png|jpe?g|gif|svg|webp|avif)$/i;
const FIELD = /^\*\*([^*]+):\*\*\s*(.*)$/;
const markdown = new Marked();

export const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
export const urlOf = path => '/' + path.split('/').map(encodeURIComponent).join('/');

/** Text of inline tokens without markup. */
const plain = tokens => tokens.map(t => t.tokens ? plain(t.tokens) : t.type === 'html' ? '' : t.type === 'br' ? ' ' : t.text ?? '').join('');

/** Path a link points to, relative to the wiki folder ("../x" when it leaves it), or null for web links and anchors. */
export function resolveLink(from, href) {
  if (/^([a-z][a-z0-9+.-]*:|\/\/|#)/i.test(href)) return null;
  let path = href.split(/[?#]/)[0];
  try { path = decodeURIComponent(path); } catch { /* a literal % in a file name */ }
  return posix.normalize(path.startsWith('/') ? path.slice(1) : posix.join(posix.dirname(from), path));
}

function parse(path, text) {
  const tokens = markdown.lexer(text.replace(/^\uFEFF/, ''));
  const heading = tokens.find(t => t.type === 'heading' && t.depth === 1);
  let body = tokens.filter(t => t !== heading);

  // "**Name:** value" lines directly under the title become the infobox.
  const first = tokens.slice(tokens.indexOf(heading) + 1).find(t => t.type !== 'space');
  const rows = first?.type === 'paragraph' ? first.text.split('\n').map(line => FIELD.exec(line.trim())) : [];
  const fields = rows.every(Boolean) ? rows.map(([, name, value]) => ({ name, value })) : [];
  if (fields.length) body = body.filter(t => t !== first);

  const lead = body.find(t => t.type === 'paragraph' || t.type === 'heading');
  const links = new Set();
  markdown.walkTokens(tokens, t => { if (t.type === 'link') links.add(resolveLink(path, t.href)); });
  return {
    path, body, fields, links,
    title: heading ? plain(heading.tokens) : posix.basename(path).replace(PAGE, ''),
    summary: lead?.type === 'paragraph' ? plain(lead.tokens) : '',
    text: markdown.parser(tokens).replace(/<[^>]+>|&[^;\s]+;/g, ' '),
  };
}

export class Wiki {
  pages = new Map();
  images = new Set();
  #stamps = new Map();
  #index = new MiniSearch({
    idField: 'path',
    fields: ['title', 'summary', 'text'],
    searchOptions: { boost: { title: 4, summary: 2 }, prefix: true, fuzzy: term => term.length > 3 ? 0.2 : false },
  });

  constructor(root) {
    this.root = root;
    this.refresh();
  }

  /** Picks up files added, changed or deleted since the last call. */
  // shortcut: checks every file per request (about 0.1 ms each), switch to fs.watch when a wiki has thousands of pages.
  refresh() {
    const found = new Set();
    this.images.clear();
    const walk = dir => {
      for (const entry of readdirSync(join(this.root, dir), { withFileTypes: true })) {
        if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
        const path = posix.join(dir, entry.name);
        if (entry.isDirectory()) walk(path);
        else if (entry.isFile() && IMAGE.test(path)) this.images.add(path);
        else if (entry.isFile() && PAGE.test(path)) found.add(path);
      }
    };
    walk('');
    for (const path of this.pages.keys()) {
      if (found.has(path)) continue;
      this.pages.delete(path);
      this.#stamps.delete(path);
      this.#index.discard(path);
    }
    for (const path of found) {
      const { mtimeMs, size } = statSync(join(this.root, path));
      const stamp = `${mtimeMs} ${size}`;
      if (this.#stamps.get(path) === stamp) continue;
      const page = parse(path, readFileSync(join(this.root, path), 'utf8'));
      if (this.pages.has(path)) this.#index.replace(page);
      else this.#index.add(page);
      this.pages.set(path, page);
      this.#stamps.set(path, stamp);
    }
  }

  /** The page at a path; for a folder, its README.md or index.md. */
  pageAt(path) {
    return this.pages.get(path) ?? this.pages.get(posix.join(path, 'README.md')) ?? this.pages.get(posix.join(path, 'index.md'));
  }

  /** Pages matching all words, typos allowed; pages matching any word when none has all. */
  search(query) {
    // Two swapped letters count as two typos, too many for a short word, so try each swap as a word of its own.
    const swaps = word => word.length > 3 ? Array.from({ length: word.length - 1 }, (_, i) => word.slice(0, i) + word[i + 1] + word[i] + word.slice(i + 2)) : [];
    const queries = MiniSearch.getDefault('tokenize')(query).filter(Boolean)
      .map(word => ({ combineWith: 'OR', queries: [word, { fuzzy: false, boostTerm: () => 0.5, queries: swaps(word) }] }));
    const all = this.#index.search({ combineWith: 'AND', queries });
    return (all.length ? all : this.#index.search({ combineWith: 'OR', queries })).map(hit => this.pages.get(hit.id));
  }

  linksTo(page) {
    return [...this.pages.values()]
      .filter(p => p !== page && [...p.links].some(link => link !== null && this.pageAt(link) === page))
      .sort((a, b) => a.title.localeCompare(b.title));
  }

  /** HTML of a page's body and infobox values, and its headings for the table of contents. */
  render(page) {
    const wiki = this;
    const contents = [];
    const used = new Map();
    const html = new Marked({
      renderer: {
        heading({ tokens, depth }) {
          const text = plain(tokens);
          // Same ids as GitHub, so links to a section work in both places.
          const slug = text.toLowerCase().replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, '').replaceAll(' ', '-');
          const count = used.get(slug) ?? 0;
          used.set(slug, count + 1);
          const id = count ? `${slug}-${count}` : slug;
          contents.push({ id, text, depth });
          return `<h${depth} id="${esc(id)}">${this.parser.parseInline(tokens)}</h${depth}>\n`;
        },
        link({ href, tokens }) {
          const text = this.parser.parseInline(tokens);
          const path = resolveLink(page.path, href);
          if (path === null) {
            if (href.startsWith('#')) return `<a href="${esc(href)}">${text}</a>`;
            return /^(https?:|mailto:|\/\/)/i.test(href) ? `<a class="external" href="${esc(href)}" rel="noreferrer">${text}</a>` : text;
          }
          const target = wiki.pageAt(path)?.path ?? (wiki.images.has(path) ? path : null);
          const hash = href.includes('#') ? href.slice(href.indexOf('#')) : '';
          if (target) return `<a href="${esc(urlOf(target) + hash)}">${text}</a>`;
          if (PAGE.test(path) && !path.startsWith('../')) return `<a class="new" href="${esc(urlOf(path))}" title="${esc(path)} (page does not exist)">${text}</a>`;
          return `<span class="outside" title="Not part of this wiki: ${esc(path)}">${text}</span>`;
        },
      },
    });
    return {
      body: html.parser(page.body),
      fields: page.fields.map(({ name, value }) => ({ name, html: html.parseInline(value) })),
      contents,
    };
  }
}

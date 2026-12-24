/** Reads a folder of Markdown files: its pages, the links between them, and fuzzy search over them. */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, posix } from 'node:path';
import { Marked, Renderer } from '../vendor/marked/marked.esm.js';
import MiniSearch from '../vendor/minisearch/index.js';

const PAGE = /\.(md|markdown)$/i;
const IMAGE = /\.(png|jpe?g|gif|svg|webp|avif)$/i;
const FIELD = /^\*\*([^*]+):\*\*\s*(.*)$/;
export const markdown = new Marked();
const defaults = new Renderer();

export const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
export const urlOf = path => '/' + path.split('/').map(encodeURIComponent).join('/');

/** Address of the editor for a page, or for one of its sections. */
export const editUrl = (page, section) => `/~/edit?${new URLSearchParams({ page: page.path, ...section !== undefined && { section } })}`;

/** Text of inline tokens without markup. */
const plain = tokens => tokens.map(t => t.tokens ? plain(t.tokens) : t.type === 'html' ? '' : t.type === 'br' ? ' ' : t.text ?? '').join('');

/** Id of a heading, made as GitHub does, so links to a section work in both places. */
export const slugOf = text => text.toLowerCase().replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, '').replaceAll(' ', '-');

/** How a title or alias is compared: case and line breaks do not matter. */
const termKey = text => text.toLowerCase().replace(/\s+/g, ' ').trim();

/** Path a link points to, relative to the wiki folder ("../x" when it leaves it), or null for web links and anchors. */
export function resolveLink(from, href) {
  if (/^([a-z][a-z0-9+.-]*:|\/\/|#)/i.test(href)) return null;
  let path = href.split(/[?#]/)[0];
  try { path = decodeURIComponent(path); } catch { /* a literal % in a file name */ }
  return posix.normalize(path.startsWith('/') ? path.slice(1) : posix.join(posix.dirname(from), path));
}

export function parse(path, text) {
  const tokens = markdown.lexer(text.replace(/^\uFEFF/, ''));
  const heading = tokens.find(t => t.type === 'heading' && t.depth === 1);
  let body = tokens.filter(t => t !== heading);

  // "**Name:** value" lines directly under the title become the infobox.
  const first = tokens.slice(tokens.indexOf(heading) + 1).find(t => t.type !== 'space');
  const rows = first?.type === 'paragraph' ? first.text.split('\n').map(line => FIELD.exec(line.trim())) : [];
  const fields = rows.every(Boolean) ? rows.map(([, name, value]) => ({ name, value })) : [];
  const field = name => fields.find(f => f.name.toLowerCase() === name)?.value ?? '';
  if (fields.length) body = body.filter(t => t !== first);

  const lead = body.find(t => t.type === 'paragraph' || t.type === 'heading');
  return {
    path, body,
    headings: tokens.filter(t => t.type === 'heading'),
    size: text.length,
    fields: fields.filter(f => f.value && f.name.toLowerCase() !== 'autolink'),
    fieldNames: fields.map(f => f.name),
    title: heading ? plain(heading.tokens) : posix.basename(path).replace(PAGE, ''),
    hasTitle: Boolean(heading),
    aliases: field('aliases').split(',').map(alias => alias.trim()).filter(Boolean),
    linkTitle: !/^(off|no)$/i.test(field('autolink')),
    summary: lead?.type === 'paragraph' ? plain(lead.tokens).replace(/\s+/g, ' ').trim() : '',
    text: markdown.parser(tokens).replace(/<[^>]+>|&[^;\s]+;/g, ' '),
  };
}

export class Wiki {
  pages = new Map();
  images = new Set();
  /** Titles and aliases claimed by more than one page, which therefore link nowhere: term to pages. */
  duplicates = new Map();
  #terms = new Map();
  #pattern = null;
  #rendered = new Map();
  #stamps = new Map();
  #index = new MiniSearch({
    idField: 'path',
    fields: ['title', 'aliases', 'summary', 'text'],
    searchOptions: { boost: { title: 4, aliases: 4, summary: 2 }, prefix: true, fuzzy: term => term.length > 3 ? 0.2 : false },
  });

  constructor(root) {
    this.root = root;
    this.refresh();
  }

  /** Picks up files added, changed or deleted since the last call. */
  // shortcut: checks every file per request (about 0.1 ms each), switch to fs.watch when a wiki has thousands of pages.
  refresh() {
    const found = new Set();
    const images = new Set();
    let changed = false;
    const walk = dir => {
      for (const entry of readdirSync(join(this.root, dir), { withFileTypes: true })) {
        if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
        const path = posix.join(dir, entry.name);
        if (entry.isDirectory()) walk(path);
        else if (entry.isFile() && IMAGE.test(path)) images.add(path);
        else if (entry.isFile() && PAGE.test(path)) found.add(path);
      }
    };
    walk('');
    if (images.size !== this.images.size || [...images].some(path => !this.images.has(path))) changed = true;
    this.images = images;
    for (const path of this.pages.keys()) {
      if (found.has(path)) continue;
      this.pages.delete(path);
      this.#stamps.delete(path);
      this.#index.discard(path);
      changed = true;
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
      changed = true;
    }
    if (!changed) return;
    this.#rendered.clear();
    this.#collectTerms();
  }

  /** Titles and aliases that become links wherever a page mentions them. */
  #collectTerms() {
    const owners = new Map();
    for (const page of this.pages.values()) {
      const terms = page.linkTitle && !this.isFolderPage(page) ? [page.title, ...page.aliases] : page.aliases;
      for (const key of new Set(terms.map(termKey))) owners.set(key, [...owners.get(key) ?? [], page]);
    }
    this.duplicates = new Map([...owners].filter(([, pages]) => pages.length > 1));
    this.#terms = new Map([...owners].filter(([, pages]) => pages.length === 1).map(([key, [page]]) => [key, page]));
    // Longest first, so "police raid" wins over "police"; an added "s" still matches.
    const words = [...this.#terms.keys()].sort((a, b) => b.length - a.length)
      .map(key => key.replace(/[.*+?^${}()|[\]\\\/]/g, '\\$&').replaceAll(' ', '\\s+'));
    this.#pattern = words.length ? new RegExp(`(?<![\\p{L}\\p{N}_-])(?:${words.join('|')})s?(?![\\p{L}\\p{N}_-])`, 'giu') : null;
  }

  /** The page at a path; for a folder, its README.md or index.md. */
  pageAt(path) {
    return this.pages.get(path) ?? this.pages.get(posix.join(path, 'README.md')) ?? this.pages.get(posix.join(path, 'index.md'));
  }

  /** Whether a page is the README.md or index.md that stands for its folder. */
  isFolderPage(page) {
    return this.pageAt(posix.dirname(page.path)) === page;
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
      .filter(p => p !== page && this.render(p).targets.has(page))
      .sort((a, b) => a.title.localeCompare(b.title));
  }

  /**
   * HTML of a page's body and infobox values, its headings for the table of contents, the links written in it,
   * and the pages it links to, automatic links included. Kept until a file changes.
   */
  // shortcut: "What links here" renders every page once after each change, keep links per page when a wiki has thousands.
  render(page) {
    if (!this.#rendered.has(page)) this.#rendered.set(page, this.#render(page));
    return this.#rendered.get(page);
  }

  #render(page) {
    const wiki = this;
    const contents = [];
    const links = [];
    const targets = new Set();
    const used = new Map();
    const linkedInSection = new Set();
    let autolink = true;

    const withoutAutolinks = write => {
      const before = autolink;
      autolink = false;
      try { return write(); } finally { autolink = before; }
    };
    const anchor = (target, hash, text) => {
      targets.add(target);
      linkedInSection.add(target);
      return `<a href="${esc(urlOf(target.path) + hash)}">${text}</a>`;
    };
    const html = new Marked({
      renderer: {
        heading(token) {
          const { tokens, depth } = token;
          linkedInSection.clear();
          const text = plain(tokens);
          const slug = slugOf(text);
          const count = used.get(slug) ?? 0;
          used.set(slug, count + 1);
          const id = count ? `${slug}-${count}` : slug;
          contents.push({ id, text, depth });
          const section = page.headings.indexOf(token);
          const edit = section < 0 ? '' : ` <a class="edit" href="${esc(editUrl(page, section))}" aria-label="Edit section ${esc(text)}">edit</a>`;
          return `<h${depth} id="${esc(id)}">${withoutAutolinks(() => this.parser.parseInline(tokens))}${edit}</h${depth}>\n`;
        },
        link({ href, tokens }) {
          const text = withoutAutolinks(() => this.parser.parseInline(tokens));
          const path = resolveLink(page.path, href);
          const hash = href.includes('#') ? href.slice(href.indexOf('#')) : '';
          if (path === null) {
            if (href.startsWith('#')) {
              links.push({ href, path: page.path, hash, target: page });
              return `<a href="${esc(href)}">${text}</a>`;
            }
            return /^(https?:|mailto:|\/\/)/i.test(href) ? `<a class="external" href="${esc(href)}" rel="noreferrer">${text}</a>` : text;
          }
          const target = wiki.pageAt(path);
          links.push({ href, path, hash, target });
          if (target) return anchor(target, hash, text);
          if (wiki.images.has(path)) return `<a href="${esc(urlOf(path))}">${text}</a>`;
          if (PAGE.test(path) && !path.startsWith('../')) return `<a class="new" href="${esc(urlOf(path))}" title="${esc(path)} (page does not exist)">${text}</a>`;
          return `<span class="outside" title="Not part of this wiki: ${esc(path)}">${text}</span>`;
        },
        text(token) {
          if (!autolink || !wiki.#pattern || token.tokens || token.escaped) return false;
          let result = '';
          let end = 0;
          for (const match of token.text.matchAll(wiki.#pattern)) {
            const key = termKey(match[0]);
            const target = wiki.#terms.get(key) ?? wiki.#terms.get(key.slice(0, -1));
            if (!target || target === page || linkedInSection.has(target)) continue;
            result += defaults.text({ text: token.text.slice(end, match.index) }) + anchor(target, '', defaults.text({ text: match[0] }));
            end = match.index + match[0].length;
          }
          return result + defaults.text({ text: token.text.slice(end) });
        },
      },
    });
    const fields = withoutAutolinks(() => page.fields.map(({ name, value }) => ({ name, html: html.parseInline(value) })));
    linkedInSection.clear();
    return { body: html.parser(page.body), fields, contents, links, targets };
  }
}

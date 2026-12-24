/** HTML of the wiki's screens. */
import { posix } from 'node:path';
import { editUrl, esc, slugOf, urlOf } from './wiki.js';

const link = page => `<a href="${esc(urlOf(page.path))}">${esc(page.title)}</a>`;

function layout(wiki, { title, main, aside = '', query = '', tools = '', folder = '' }) {
  const name = wiki.pageAt('')?.title ?? 'Wiki';
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title === name ? name : `${title} - ${name}`)}</title>
<link rel="stylesheet" href="/~/style.css">
<script src="/~/client.js" defer></script>
</head>
<body>
<a class="skip" href="#~content">Jump to content</a>
<header>
<a class="brand" href="/">${esc(name)}</a>
<form id="~search" action="/~/search" role="search">
<input name="q" type="search" value="${esc(query)}" placeholder="Search" aria-label="Search" autocomplete="off">
<button>Search</button>
<div id="~suggestions"></div>
</form>
<nav aria-label="Site"><a href="/">Main page</a> <a href="/~/pages">All pages</a> <a href="${esc(`/~/new?${new URLSearchParams({ folder })}`)}">New page</a></nav>
</header>
<div class="columns">
<aside>${aside}</aside>
<main id="~content" tabindex="-1">
<h1>${esc(title)}${tools}</h1>
${main}
</main>
</div>
</body>
</html>`;
}

/** Folder pages above a page, like "Rules › Systems › Store". */
function breadcrumb(wiki, page) {
  const folders = posix.dirname(page.path).split('/').filter(part => part !== '.');
  const parts = folders.map((name, i) => {
    const index = wiki.pageAt(folders.slice(0, i + 1).join('/'));
    return index === page ? '' : index ? link(index) : esc(name);
  }).filter(Boolean);
  return parts.length ? `<nav class="breadcrumb" aria-label="Breadcrumb">${parts.join(' › ')}</nav>` : '';
}

export function pageHtml(wiki, page) {
  const { body, fields, contents } = wiki.render(page);
  const from = wiki.linksTo(page);
  const infobox = fields.length ? `<table class="infobox"><caption>${esc(page.title)}</caption>${
    fields.map(f => `<tr><th scope="row">${esc(f.name)}</th><td>${f.html}</td></tr>`).join('')}</table>` : '';
  return layout(wiki, {
    title: page.title,
    tools: ` <a class="edit" href="${esc(editUrl(page))}" aria-label="Edit the whole page">edit</a>`,
    folder: posix.dirname(page.path),
    aside: `<nav class="contents" aria-label="Contents"><h2>Contents</h2><ul><li><a href="#">(Top)</a></li>${
      contents.map(c => `<li class="depth${c.depth}"><a href="#${esc(encodeURIComponent(c.id))}">${esc(c.text)}</a></li>`).join('')}</ul></nav>`,
    main: `${breadcrumb(wiki, page)}
<article>${infobox}${body}</article>
<nav class="backlinks" aria-label="What links here"><b>What links here:</b> ${from.length ? `<ul>${from.map(p => `<li>${link(p)}</li>`).join('')}</ul>` : 'no pages'}</nav>
<footer>Source: <code>${esc(page.path)}</code></footer>`,
  });
}

const results = pages => `<ul class="results">${pages.map(p => `<li>${link(p)}<p>${esc(p.summary)}</p><small>${esc(p.path)}</small></li>`).join('')}</ul>`;

export function searchHtml(wiki, query) {
  const pages = query.trim() ? wiki.search(query) : [];
  return layout(wiki, {
    title: 'Search results',
    query,
    main: pages.length ? `<p>${pages.length} ${pages.length === 1 ? 'page' : 'pages'} for “${esc(query)}”.</p>${results(pages)}` : `<p>No page matches “${esc(query)}”.</p>`,
  });
}

/** "goods/rye-bread.md" to "Rye bread". */
const titleFrom = path => posix.basename(path).replace(/\.\w+$/, '').replace(/[-_]+/g, ' ').replace(/^./u, c => c.toUpperCase());

export function missingHtml(wiki, path) {
  const similar = wiki.search(titleFrom(path)).slice(0, 10);
  return layout(wiki, {
    title: 'Page not found',
    main: `<p>This wiki has no page <code>${esc(path)}</code>.${/\.md$/i.test(path) ? ` <a href="${esc(`/~/new?${new URLSearchParams({ title: titleFrom(path), path })}`)}">Create it</a>` : ''}</p>${similar.length ? `<h2>Similar pages</h2>${results(similar)}` : ''}`,
  });
}

export function allPagesHtml(wiki) {
  const folders = Map.groupBy([...wiki.pages.values()].sort((a, b) => a.path.localeCompare(b.path)), p => posix.dirname(p.path));
  return layout(wiki, {
    title: 'All pages',
    main: [...folders].map(([folder, pages]) =>
      `<h2>${folder === '.' ? 'Top level' : esc(folder)}</h2><ul class="pages">${pages.map(p => `<li>${link(p)}</li>`).join('')}</ul>`).join(''),
  });
}

const notice = message => message ? `<p class="notice" role="alert">${esc(message)}</p>` : '';
const hidden = values => Object.entries(values).map(([name, value]) => `<input type="hidden" name="${name}" value="${esc(value)}">`).join('');
// HTML drops the first line break inside a textarea, so add one.
const editor = (label, text, attributes = 'name="text"') => `<label>${label}<textarea ${attributes} rows="${Math.min(30, text.split('\n').length + 4)}">\n${esc(text)}</textarea></label>`;

const editForm = (page, { start, original, whole }, text) => `<form class="editor" method="post" action="/~/edit">
${hidden({ page: page.path, start, original, whole: whole ? 1 : '' })}
${editor('Markdown', text)}
<p><button>Save</button> <a href="${esc(urlOf(page.path))}">Cancel</a></p>
</form>`;

export function editHtml(wiki, page, edit, { text = edit.original.trimEnd(), error } = {}) {
  return layout(wiki, { title: `Edit ${page.title}`, main: `${notice(error)}${editForm(page, edit, text)}` });
}

/** Someone changed the text while the user edited it: both versions, and the user's one to adapt. */
export function conflictHtml(wiki, path, current, { text, whole }) {
  const page = wiki.pages.get(path);
  const what = whole ? 'page' : 'section';
  return layout(wiki, {
    title: 'Not saved: changed meanwhile',
    main: current
      ? `${notice(`Someone changed this ${what} while you were editing it. Nothing is overwritten yet.`)}
<p>Copy what you want to keep from the text in the file into your version, then save. Your version then replaces the ${what}.</p>
${editor('In the file now', current.original.trimEnd(), 'readonly')}
<h2>Your version</h2>${editForm(page, { ...current, whole }, text)}`
      : `${notice(`This ${page ? 'section' : 'page'} is no longer in the wiki, so there is nothing to save to.`)}
<p>Copy your version from here${page ? ` and add it to <a href="${esc(editUrl(page))}">the page</a>` : ''}.</p>
${editor('Your version', text, 'readonly')}`,
  });
}

/** First asks for a title, then shows similar pages above the editor, so nobody writes a page twice. */
export function newHtml(wiki, { title = '', folder = '', path, text, error }) {
  title = title.trim();
  folder = folder === '.' ? '' : folder;
  if (!title && text === undefined) {
    const folders = [...new Set([...wiki.pages.keys()].map(p => posix.dirname(p)))].sort();
    return layout(wiki, {
      title: 'New page',
      main: `<form class="editor" action="/~/new">
<label>Title<input name="title" required autofocus></label>
<label>Folder<select name="folder">${folders.map(f => `<option value="${esc(f)}"${f === (folder || '.') ? ' selected' : ''}>${f === '.' ? 'Top level' : esc(f)}</option>`).join('')}</select></label>
<p><button>Continue</button></p>
</form>`,
    });
  }
  path ||= posix.join(folder, `${slugOf(title) || 'page'}.md`);
  // Offer the header fields a neighbor page has.
  const neighbor = [...wiki.pages.values()].find(p => posix.dirname(p.path) === posix.dirname(path) && p.fieldNames.length);
  const names = [...new Set([...neighbor?.fieldNames ?? [], 'Aliases'])].filter(name => name.toLowerCase() !== 'autolink');
  text ??= `# ${title}\n\n${names.map(name => `**${name}:** `).join('\n')}\n\n`;
  const similar = wiki.search(title).slice(0, 5);
  return layout(wiki, {
    title: 'New page',
    folder,
    main: `${notice(error)}${similar.length ? `<section class="similar"><h2>Is it one of these?</h2><p>If a page covers the topic already, extend it instead.</p>${results(similar)}</section>` : ''}
<form class="editor" method="post" action="/~/new">
${hidden({ title })}
<label>File<input name="path" value="${esc(path)}" required></label>
${editor('Markdown: title, fields, then a summary of one to three sentences', text)}
<p><button>Create page</button></p>
</form>`,
  });
}

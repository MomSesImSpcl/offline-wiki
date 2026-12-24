/** HTML of the wiki's screens. */
import { posix } from 'node:path';
import { esc, urlOf } from './wiki.js';

const link = page => `<a href="${esc(urlOf(page.path))}">${esc(page.title)}</a>`;

function layout(wiki, { title, main, aside = '', query = '' }) {
  const name = wiki.pageAt('')?.title ?? 'Wiki';
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title === name ? name : `${title} - ${name}`)}</title>
<link rel="stylesheet" href="/~/style.css">
<script src="/~/search.js" defer></script>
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
<nav aria-label="Site"><a href="/">Main page</a> <a href="/~/pages">All pages</a></nav>
</header>
<div class="columns">
<aside>${aside}</aside>
<main id="~content" tabindex="-1">
<h1>${esc(title)}</h1>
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

export function missingHtml(wiki, path) {
  const similar = wiki.search(posix.basename(path).replace(/\.\w+$/, '').replace(/[-_]/g, ' ')).slice(0, 10);
  return layout(wiki, {
    title: 'Page not found',
    main: `<p>This wiki has no page <code>${esc(path)}</code>.</p>${similar.length ? `<h2>Similar pages</h2>${results(similar)}` : ''}`,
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

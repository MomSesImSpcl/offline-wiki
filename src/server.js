/** Serves a wiki folder over HTTP, to this computer only. */
import { createReadStream, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';
import { createPage, saveEdit, startEdit } from './edit.js';
import { allPagesHtml, conflictHtml, editHtml, missingHtml, newHtml, pageHtml, searchHtml } from './html.js';
import { updateLists } from './upkeep.js';
import { Wiki, slugOf, urlOf } from './wiki.js';

const TYPES = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
  '.svg': 'image/svg+xml', '.webp': 'image/webp', '.avif': 'image/avif',
};
const ASSETS = {
  '/~/style.css': ['text/css', readFileSync(new URL('style.css', import.meta.url))],
  '/~/client.js': ['text/javascript', readFileSync(new URL('client.js', import.meta.url))],
};
const MAX_FORM = 5_000_000;

async function readForm(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size <= MAX_FORM) chunks.push(chunk);
  }
  if (size > MAX_FORM) return null;
  return Object.fromEntries(new URLSearchParams(Buffer.concat(chunks).toString('utf8')));
}

export function createWikiServer(root) {
  const wiki = new Wiki(root);

  /** Page lists show titles and summaries, so they follow every save. */
  function afterSave() {
    wiki.refresh();
    try {
      if (updateLists(wiki).length) wiki.refresh();
    } catch (error) {
      console.error(`The page is saved, but a page list is not up to date: ${error.message}`);
    }
  }

  async function handle(req, res) {
    const send = (status, type, body) => res.writeHead(status, { 'Content-Type': `${type}; charset=utf-8` }).end(body);
    // Pages may hold any HTML, so no script but the wiki's own may run.
    res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'self'; script-src 'self'; connect-src 'self'; img-src 'self' https: data:; form-action 'self'; base-uri 'none'; frame-ancestors 'self'");
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');

    // Another host name means a website that points its own domain at this server to read the wiki.
    if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(req.headers.host ?? '')) return send(403, 'text/plain', 'Open the wiki at localhost.');

    let url, path;
    try {
      url = new URL(`http://localhost${req.url}`);
      path = decodeURIComponent(url.pathname).slice(1);
    } catch {
      return send(400, 'text/plain', 'Bad address.');
    }
    const redirect = to => res.writeHead(303, { Location: to }).end();

    if (req.method === 'POST' && ['~/edit', '~/new'].includes(path)) {
      // Any website can send a form here; only the wiki's own pages carry this origin.
      if (req.headers.origin !== `http://${req.headers.host}`) return send(403, 'text/plain', 'Save from the wiki itself.');
      const form = await readForm(req);
      if (!form) return send(413, 'text/plain', 'The page is too large.');
      wiki.refresh();
      if (path === '~/new') {
        const { title = '', path: file = '', text = '' } = form;
        const { error } = createPage(wiki, file, text);
        if (error) return send(422, 'text/html', newHtml(wiki, { title, path: file, text, error }));
        afterSave();
        return redirect(urlOf(file));
      }
      const { page: file = '', original = '', text = '' } = form;
      const edit = { path: file, start: Math.max(0, parseInt(form.start, 10) || 0), original, text, whole: form.whole === '1' };
      const { saved, conflict, error } = saveEdit(wiki, edit);
      if (error) return send(422, 'text/html', editHtml(wiki, wiki.pages.get(file), edit, { text, error }));
      if (conflict !== undefined) return send(409, 'text/html', conflictHtml(wiki, file, conflict, edit));
      afterSave();
      const heading = edit.whole ? '' : slugOf(/^#+\s+(.*?)\s*$/m.exec(saved)?.[1] ?? '');
      return redirect(urlOf(file) + (heading && `#${encodeURIComponent(heading)}`));
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(405, 'text/plain', 'Method not allowed.');
    if (ASSETS[url.pathname]) return send(200, ...ASSETS[url.pathname]);

    wiki.refresh();
    const query = url.searchParams.get('q') ?? '';
    if (path === '~/search') return send(200, 'text/html', searchHtml(wiki, query));
    if (path === '~/new') return send(200, 'text/html', newHtml(wiki, { title: url.searchParams.get('title') ?? '', folder: url.searchParams.get('folder') ?? '', path: url.searchParams.get('path') ?? '' }));
    if (path === '~/edit') {
      const file = url.searchParams.get('page') ?? '';
      const page = wiki.pages.get(file);
      return page ? send(200, 'text/html', editHtml(wiki, page, startEdit(wiki, file, url.searchParams.get('section') ?? ''))) : send(404, 'text/html', missingHtml(wiki, file));
    }
    if (path === '~/pages') return send(200, 'text/html', allPagesHtml(wiki));
    if (path === '~/suggest') {
      return send(200, 'application/json', JSON.stringify(wiki.search(query).slice(0, 8).map(p => ({ url: urlOf(p.path), title: p.title, summary: p.summary }))));
    }
    // Only files the wiki listed itself are served, so a path cannot leave its folder.
    if (wiki.images.has(path)) {
      res.writeHead(200, { 'Content-Type': TYPES[extname(path).toLowerCase()] });
      return createReadStream(join(root, path)).on('error', () => res.destroy()).pipe(res);
    }
    const page = wiki.pageAt(path);
    if (page && page.path !== path) return res.writeHead(302, { Location: urlOf(page.path) }).end();
    if (page) return send(200, 'text/html', pageHtml(wiki, page));
    if (path === '') return res.writeHead(302, { Location: '/~/pages' }).end();
    send(404, 'text/html', missingHtml(wiki, path));
  }

  return createServer(async (req, res) => {
    try {
      await handle(req, res);
    } catch (error) {
      console.error(error);
      if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(`The wiki could not do this: ${error.message}`);
    }
  });
}

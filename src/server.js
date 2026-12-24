/** Serves a wiki folder over HTTP, to this computer only. */
import { createReadStream, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';
import { allPagesHtml, missingHtml, pageHtml, searchHtml } from './html.js';
import { Wiki, urlOf } from './wiki.js';

const TYPES = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
  '.svg': 'image/svg+xml', '.webp': 'image/webp', '.avif': 'image/avif',
};
const ASSETS = {
  '/~/style.css': ['text/css', readFileSync(new URL('style.css', import.meta.url))],
  '/~/search.js': ['text/javascript', readFileSync(new URL('search.js', import.meta.url))],
};

export function createWikiServer(root) {
  const wiki = new Wiki(root);

  function handle(req, res) {
    const send = (status, type, body) => res.writeHead(status, { 'Content-Type': `${type}; charset=utf-8` }).end(body);
    // Pages may hold any HTML, so no script but the wiki's own may run.
    res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'self'; script-src 'self'; connect-src 'self'; img-src 'self' https: data:; form-action 'self'; base-uri 'none'; frame-ancestors 'self'");
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');

    // Another host name means a website that points its own domain at this server to read the wiki.
    if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(req.headers.host ?? '')) return send(403, 'text/plain', 'Open the wiki at localhost.');
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(405, 'text/plain', 'Method not allowed.');

    let url, path;
    try {
      url = new URL(`http://localhost${req.url}`);
      path = decodeURIComponent(url.pathname).slice(1);
    } catch {
      return send(400, 'text/plain', 'Bad address.');
    }
    if (ASSETS[url.pathname]) return send(200, ...ASSETS[url.pathname]);

    wiki.refresh();
    const query = url.searchParams.get('q') ?? '';
    if (path === '~/search') return send(200, 'text/html', searchHtml(wiki, query));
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

  return createServer((req, res) => {
    try {
      handle(req, res);
    } catch (error) {
      console.error(error);
      if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(`The wiki could not show this page: ${error.message}`);
    }
  });
}

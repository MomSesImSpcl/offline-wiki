# offline-wiki

Shows a folder of Markdown files as a Wikipedia-style wiki in your browser. The `.md` files stay the only source: people read the wiki, coding agents read and edit the files directly.

It runs on your computer only, needs no internet, no `npm install` and no build step, and writes no HTML files. A changed `.md` file shows on the next page load.

## Start

Needs [Node.js](https://nodejs.org) 22 or newer.

```
git clone https://github.com/MomSesImSpcl/offline-wiki
node offline-wiki/src/main.js path/to/docs
```

Then open http://localhost:8420/. Use `--port` to choose another port, for example to have the wikis of two projects open at once. Without a folder, it shows the current one.

## What you get

- **Main page:** the folder's `README.md` (or `index.md`). Its title is the wiki's name. Every subfolder's `README.md` is that folder's page.
- **Contents:** a table of contents beside every page, made from its headings.
- **Infobox:** `**Name:** value` lines directly under the title become the box at the top right. Any names work:
  ```markdown
  # Bread

  **Type:** product
  **Related:** [Oven](../tools/oven.md)

  A loaf made from flour. This first paragraph is the page's summary in search results.
  ```
- **Links:** normal relative Markdown links. Links to pages that do not exist are red. Files outside the folder are shown as text with a dotted line.
- **What links here:** every page lists the pages that link to it.
- **Search:** finds pages by title, summary and text, also with typos and partial words. A missing page suggests similar ones.
- **All pages:** every page, by folder.

Hidden folders and `node_modules` are skipped. Dark mode follows your system.

## Security

The server answers only this computer, serves only the Markdown files and images of the folder, and blocks scripts inside pages.

## Limits

- Search does not know synonyms: "loaf" finds "Bread" only if the page says "loaf".
- Images load from the folder or over `https`; the latter need internet.
- YAML front matter is not read; it shows as text.
- Every page load checks all files for changes. That is fine for hundreds of pages, slow for many thousands.

## Develop

Run the tests with `node --test`. `src/wiki.js` reads the files, `src/html.js` builds the screens, `src/server.js` serves them. Libraries are in [vendor](vendor/README.md).

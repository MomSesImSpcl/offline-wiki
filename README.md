# offline-wiki

Shows a folder of Markdown files as a Wikipedia-style wiki in your browser. The `.md` files stay the only source: people read and edit the wiki in the browser, coding agents read and edit the files directly.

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
  **Aliases:** loaf, sourdough

  A loaf made from flour. This first paragraph is the page's summary in search results.
  ```
- **Links:** normal relative Markdown links. Links to pages that do not exist are red. Files outside the folder are shown as text with a dotted line.
- **Automatic links:** the first mention of a page's title or aliases in each section links to that page. There is no list of link words to keep: each page names its own aliases. `**Autolink:** off` stops a page's title from linking, for everyday words; its aliases still link. Titles of folder pages never link by themselves.
- **What links here:** every page lists the pages that link to it.
- **Search:** finds pages by title, aliases, summary and text, also with typos and partial words. A missing page suggests similar ones.
- **All pages:** every page, by folder.
- **Editing:** every page and every section has an `edit` link that opens its Markdown. A save changes only that text in the `.md` file and brings the page lists up to date. If someone else, such as an agent, changed the same text meanwhile, nothing is overwritten: you see both versions and decide. Changes elsewhere on the page are kept.
- **New page:** asks for a title, shows similar pages so no topic gets two pages, then opens an editor with the header fields its neighbors use. A page needs a title and a summary.

Hidden folders and `node_modules` are skipped. Dark mode follows your system.

## Commands

```
node offline-wiki/src/main.js search path/to/docs <words>
node offline-wiki/src/main.js index path/to/docs
node offline-wiki/src/main.js check path/to/docs
```

- **`search`** prints the best pages with their summaries, for agents and scripts.
- **`index`** writes the list of pages, with their summaries, into every folder's `README.md` that has these two lines. Everything outside them stays as it is.
  ```markdown
  <!-- pages -->
  <!-- /pages -->
  ```
- **`check`** reports errors: dead links, missing titles or summaries, a word claimed by two pages, pages their folder's `README.md` does not list, outdated page lists. It also gives hints on long summaries, long pages and crowded folders. The exit code is 1 only for errors, so it can run in CI.

## For coding agents

The [wiki skill](skills/wiki/SKILL.md) tells an agent how to read the wiki without loading all of it and how to extend it: search first, one fact on one page, summary and aliases, then `index` and `check`.

- **Claude Code:** `/plugin marketplace add MomSesImSpcl/offline-wiki`, then `/plugin install offline-wiki@offline-wiki`.
- **Other agents:** clone this repository and point the agent's rules to `skills/wiki/SKILL.md`.

Name the wiki's folder in your project's `AGENTS.md` or `CLAUDE.md`, for example: "The wiki is in `docs/`. Use the `wiki` skill to read or change it."

`GENERAL.md` in the wiki's folder is the page agents read for every task. It holds only facts that could lead to a wrong decision on another page if unknown.

## Security

The server answers only this computer, serves only the Markdown files and images of the folder, and blocks scripts inside pages. It writes only Markdown files inside the folder, and only for forms sent from the wiki itself, not from other websites.

## Limits

- The browser saves files and nothing more: committing them is up to you. Pages are renamed and deleted as files.
- Search does not guess synonyms: "loaf" finds "Bread" only if the page says "loaf" or lists it as an alias.
- Images load from the folder or over `https`; the latter need internet.
- YAML front matter is not read; it shows as text.
- Every page load checks all files for changes. That is fine for hundreds of pages, slow for many thousands.

## Develop

Run the tests with `node --test`. `src/wiki.js` reads the files, `src/html.js` builds the screens, `src/server.js` serves them, `src/edit.js` saves changes, `src/upkeep.js` holds `index` and `check`. Libraries are in [vendor](vendor/README.md).

---
name: wiki
description: Read, extend or tidy a project's wiki, a folder of linked Markdown pages shown with offline-wiki. Use before adding, changing, renaming, splitting or removing a wiki page, when the user states a fact, rule or decision that belongs in the wiki, when choosing which wiki pages to read for a task, and to open the wiki in the browser.
---

# Wiki

The wiki is a folder of `.md` files. The files are the only source; the browser view is made from them. The project's rules (`AGENTS.md`, `CLAUDE.md`, the wiki's own rules page) name the folder. They win over this skill, for example on page fields, templates or who decides.

Commands, with `<wiki>` for that folder:

```
node "${CLAUDE_PLUGIN_ROOT}/src/main.js" search <wiki> <words>
node "${CLAUDE_PLUGIN_ROOT}/src/main.js" index <wiki>
node "${CLAUDE_PLUGIN_ROOT}/src/main.js" check <wiki>
node "${CLAUDE_PLUGIN_ROOT}/src/main.js" <wiki>          (browser view and editor on localhost, keeps running)
```

If that path does not exist, use `src/main.js` in the folder two levels above this file.

## Read

1. `GENERAL.md` in the wiki folder, if there is one: facts that can affect any page.
2. Find the page with `search`, or go from the main page (`README.md`) to a folder's `README.md`. Both show each page's summary, so choose from summaries.
3. Open only the pages you need. The summary is at the top of each page; read on only when the task needs the details. Never load whole folders.

## Extend

People edit the same files in the browser. Read a page right before you change it, change only the lines you mean to, and never write back a whole page from memory.

1. **Search first**, with the topic and two or three synonyms. If a page covers the topic, extend it. Create a page only for a topic of its own.
2. **One fact, one page.** Put it on the page that owns the topic. Elsewhere, mention the topic by name instead of repeating the fact. A rule that covers many pages stays on its own page; do not restate it on the pages it covers. If the new fact contradicts a page, ask the user which one holds; do not keep both.
3. **Write the page** in the form below.
4. **Update the summary** if the change makes it wrong or incomplete.
5. **Check `GENERAL.md`:** does a line need adding, changing or removing? A line belongs there only if not knowing it could lead to a wrong decision on another page. One short line per fact, linked to the page that owns it. There is no size limit, but every task reads it, so leave out anything that is merely useful.
6. **Run `index`, then `check`.** Fix every error. Hints are for your judgement; tell the user about a split instead of doing it unasked.

After renaming or removing a page, `check` lists the links to fix.

## Page form

```markdown
# Bread

**Type:** product
**Aliases:** loaf, sourdough

A loaf made from flour, water and yeast. The bakery's best seller.

## How it works
```

- **Title:** the name people use for the topic, unique in the wiki.
- **Fields:** optional `**Name:** value` lines directly below the title. The project decides which.
- **Aliases:** other words for the same topic: synonyms, short forms, old names. They make the page findable and link to it. Leave out plain plurals with "s", which match anyway, and words that often mean something else. A word may belong to one page only.
- **Summary:** the first paragraph, one to three sentences (300 characters at most): what it is and what matters about it. Someone who reads only this must know whether to open the page.
- **Folder page:** each folder's `README.md`. `<!-- pages -->` and `<!-- /pages -->`, each on a line of its own, hold the generated page list; never edit between them.
- File names in lowercase with hyphens, unless the project does otherwise.

## Links

The browser view links the first mention of every page title and alias in each section by itself. There is no list of link words to maintain.

- Do not add Markdown links just to make words clickable.
- Do write a relative Markdown link where a reader of the file has to open the other page to understand this one, or where the text does not use its title or an alias. Agents read the files and do not see automatic links.
- If a page's title is an everyday word that would link almost everywhere, add `**Autolink:** off` to that page. Its aliases still link.

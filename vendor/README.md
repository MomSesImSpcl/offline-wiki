# Vendored libraries

Copied unchanged from npm (only the source map comment is removed), so the wiki needs no `npm install`.

| Folder | Package | File in the package | License |
| --- | --- | --- | --- |
| `marked` | marked 18.4.4 | `lib/marked.esm.js` | MIT and BSD-3-Clause, see `marked/LICENSE` |
| `minisearch` | minisearch 7.3.0 | `dist/es/index.js` | MIT, see `minisearch/LICENSE` |

To update one, run `npm pack <package>`, unpack it, copy the file and its license over, change the version here and run `node --test`.

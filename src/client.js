/** Shows matching pages under the search box while typing, and warns before an unsaved edit is lost. */
const form = document.getElementById('~search');
const list = document.getElementById('~suggestions');
const input = form.elements.q;

input.addEventListener('input', async () => {
  const query = input.value;
  const pages = query.trim() ? await (await fetch(`/~/suggest?q=${encodeURIComponent(query)}`)).json() : [];
  if (query !== input.value) return; // a newer search is on its way
  list.replaceChildren(...pages.map(page => {
    const link = document.createElement('a');
    const summary = document.createElement('small');
    link.href = page.url;
    link.textContent = page.title;
    summary.textContent = page.summary;
    link.append(summary);
    return link;
  }));
});

const editor = document.querySelector('.editor[method=post]');
let unsaved = Boolean(editor && document.querySelector('.notice')); // a save that did not go through
editor?.addEventListener('input', () => { unsaved = true; });
editor?.addEventListener('submit', () => { unsaved = false; });
addEventListener('beforeunload', event => { if (unsaved) event.preventDefault(); });

form.addEventListener('keydown', event => { if (event.key === 'Escape') list.replaceChildren(); });

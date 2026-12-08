// The Footnotes and Endnotes views of the side panel. Each note is a card
// with its number and text; choosing a card edits that note right there,
// with the same note editor the pop-up uses. One note is edited at a time.
import { getNotes } from './endnote-model.js';
import { kindOf, kindName } from './note-labels.js';
import { reveal } from './folding.js';

// Brings a note's superscript in the text into view, unless it already is.
function showReference(editor, key) {
  const entry = getNotes(editor.state).find(({ node }) => node.attrs.key === key);
  if (entry) reveal(editor.view, entry.pos);
  const ref = document.getElementById('fd-ref-' + key);
  const scroller = document.getElementById('editor-scroll');
  if (!ref || !scroller) return;
  const box = ref.getBoundingClientRect(), view = scroller.getBoundingClientRect();
  if (box.top >= view.top + 8 && box.bottom <= view.bottom - 8) return;
  ref.scrollIntoView({ block: 'center', inline: 'nearest' });
}

export function attachNotesPanel(editor, endnotes, kind) {
  const section = document.querySelector(`.fd-notes-view[data-kind="${kind}"]`);
  const list = section.querySelector('ol');
  const count = section.querySelector('output');
  const empty = section.querySelector('.fd-panel-empty');
  const cards = new Map();
  let painted = null, timer = 0;

  const notes = () => getNotes(editor.state).filter(({ node }) => kindOf(node.attrs) === kind);

  function card(key) {
    const li = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.note = key;
    const number = document.createElement('span');
    number.className = 'fd-note-card-number';
    const text = document.createElement('div');
    text.className = 'fd-note-card-text';
    button.append(number, text);
    li.append(button);
    return { li, button, number, text, html: null, label: null };
  }
  function paint() {
    clearTimeout(timer);
    if (section.hidden) return;
    const entries = notes();
    const signature = entries.map(e => e.node.attrs.key + e.number + e.node.attrs.html).join('\u0001');
    if (painted === signature) return;
    const keep = new Set(entries.map(({ node }) => node.attrs.key));
    for (const [key, c] of cards) if (!keep.has(key)) { c.li.remove(); cards.delete(key); }
    entries.forEach(({ node, number }, i) => {
      const key = node.attrs.key;
      let c = cards.get(key);
      if (!c) { c = card(key); cards.set(key, c); }
      const label = kindName(kind) + ' ' + number;
      if (c.label !== label) {
        c.label = label;
        c.number.textContent = String(number);
        c.button.setAttribute('aria-label', 'Edit ' + label);
      }
      // The card being edited shows the editor instead of its text.
      if (c.html !== node.attrs.html && !c.li.contains(document.getElementById('fd-note-panel'))) {
        c.html = node.attrs.html;
        c.text.innerHTML = node.attrs.html || '<p></p>';
        if (!c.text.textContent.trim()) c.text.textContent = 'Empty ' + kindName(kind).toLowerCase();
      }
      if (list.children[i] !== c.li) list.insertBefore(c.li, list.children[i] || null);
    });
    painted = signature;
    count.textContent = String(entries.length);
    empty.hidden = entries.length > 0;
  }
  // Typing in a note changes the document on every key; refresh after a pause.
  // A card whose note was being edited shows its new text once editing ends.
  const stale = () => [...cards.values()].some(c => c.html === null && !c.li.contains(document.getElementById('fd-note-panel')));
  editor.on('transaction', ({ transaction }) => {
    if (section.hidden) return;
    if (!transaction.docChanged) { if (stale()) { painted = null; paint(); } return; }
    clearTimeout(timer);
    timer = setTimeout(paint, 150);
  });
  list.addEventListener('click', event => {
    if (event.target.closest('#fd-note-panel')) return;
    const button = event.target.closest('[data-note]');
    if (!button) return;
    event.preventDefault();
    const c = cards.get(button.dataset.note);
    if (!c) return;
    c.html = null; // repaint its text when editing ends
    showReference(editor, button.dataset.note);
    endnotes.show(button.dataset.note, false, c.li);
  });

  return {
    isEmpty: () => notes().length === 0,
    shown() { painted = null; paint(); },
    hidden() {
      if (endnotes.docked && section.contains(document.getElementById('fd-note-panel'))) endnotes.close(false);
    },
    refresh() { painted = null; paint(); },
  };
}

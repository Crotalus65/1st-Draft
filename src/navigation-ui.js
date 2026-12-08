// The Navigation view of the side panel: the document's headings, indented
// by level, and under each heading a box per body paragraph showing its first
// three lines in smaller text. Clicking a heading or box puts the cursor
// there. The triangle beside a heading is the same fold as the triangle
// beside it in the text, so folding in either place folds both.
import { TextSelection } from 'prosemirror-state';
import { headingsOf, foldedPositions, toggleFold, reveal } from './folding.js';

const PREVIEW_CHARS = 360;

// Headings and body paragraphs at the top level of the document, in order.
function outline(doc) {
  const items = [];
  const sections = new Map(headingsOf(doc).map(h => [h.pos, h]));
  doc.forEach((node, pos) => {
    if (node.type.name === 'heading') {
      const h = sections.get(pos);
      items.push({ kind: 'heading', pos, level: h.level, text: node.textContent, foldable: h.sectionEnd > h.end, sectionEnd: h.sectionEnd });
    } else if (node.type.name === 'paragraph') {
      const text = node.textContent.trim();
      if (text) items.push({ kind: 'paragraph', pos, text: text.slice(0, PREVIEW_CHARS) });
    }
  });
  return items;
}

export function attachNavigation(editor, { onParagraphs = () => {} } = {}) {
  const section = document.getElementById('fd-navigation');
  const tree = section.querySelector('.fd-nav-tree');
  const empty = section.querySelector('.fd-panel-empty');
  const paragraphsBox = section.querySelector('input[name="paragraphs"]');
  let showParagraphs = true, items = [], painted = '', timer = 0, currentRow = null, lastFolds = '';

  function paint() {
    clearTimeout(timer);
    if (section.hidden) return;
    const { doc } = editor.state;
    const folds = new Set(foldedPositions(editor.state));
    items = outline(doc);
    const signature = JSON.stringify([showParagraphs, [...folds], items.map(i => [i.kind, i.level, i.text, i.foldable])]);
    if (signature === painted) { markCurrent(); return; }
    painted = signature;
    const rows = [];
    // A folded heading hides the rows under it until its section ends.
    let hiddenUntil = -1;
    for (const [index, item] of items.entries()) {
      if (item.pos < hiddenUntil) continue;
      if (item.kind === 'paragraph' && !showParagraphs) continue;
      const row = document.createElement('div');
      row.className = 'fd-nav-' + item.kind;
      row.dataset.index = String(index);
      row.setAttribute('role', 'treeitem');
      if (item.kind === 'heading') {
        row.dataset.level = String(item.level);
        row.style.setProperty('--fd-nav-level', String(item.level - 1));
        const folded = folds.has(item.pos);
        if (item.foldable) {
          const twisty = document.createElement('button');
          twisty.type = 'button';
          twisty.className = 'fd-nav-twisty';
          twisty.dataset.fold = String(index);
          twisty.setAttribute('aria-label', (folded ? 'Expand ' : 'Collapse ') + (item.text || 'heading'));
          twisty.setAttribute('aria-expanded', String(!folded));
          twisty.tabIndex = -1;
          row.append(twisty);
          row.setAttribute('aria-expanded', String(!folded));
        }
        const go = document.createElement('button');
        go.type = 'button';
        go.className = 'fd-nav-go';
        go.textContent = item.text || 'Untitled heading';
        row.append(go);
        if (folded) hiddenUntil = item.sectionEnd;
      } else {
        const go = document.createElement('button');
        go.type = 'button';
        go.className = 'fd-nav-go';
        const lines = document.createElement('span');
        lines.textContent = item.text;
        go.append(lines);
        row.append(go);
      }
      // Indent paragraph boxes under the heading they belong to.
      const parent = items.slice(0, index).findLast(i => i.kind === 'heading');
      if (item.kind === 'paragraph') row.style.setProperty('--fd-nav-level', String(parent ? parent.level : 0));
      rows.push(row);
    }
    tree.replaceChildren(...rows);
    empty.hidden = rows.length > 0 || items.length > 0;
    currentRow = null;
    markCurrent();
  }
  // Highlights the heading or paragraph that holds the cursor.
  function markCurrent() {
    if (section.hidden) return;
    const head = editor.state.selection.head;
    let index = -1;
    for (const [i, item] of items.entries()) {
      if (item.pos > head) break;
      if (item.kind === 'paragraph' && !showParagraphs) continue;
      index = i;
    }
    let row = tree.querySelector(`[data-index="${index}"]`);
    // Inside a folded section the folded heading is the nearest row.
    while (!row && index > 0) row = tree.querySelector(`[data-index="${--index}"]`);
    if (row === currentRow) return;
    currentRow?.removeAttribute('aria-current');
    currentRow = row;
    if (row) {
      row.setAttribute('aria-current', 'location');
      if (!section.contains(document.activeElement)) row.scrollIntoView({ block: 'nearest' });
    }
  }

  function go(item) {
    const { view } = editor;
    reveal(view, item.pos);
    const tr = view.state.tr;
    const end = item.pos + 1 + view.state.doc.nodeAt(item.pos).content.size;
    view.dispatch(tr.setSelection(TextSelection.create(tr.doc, Math.min(item.pos + 1, end))));
    view.focus();
    // Bring the heading or paragraph to the top of the window.
    view.nodeDOM(item.pos)?.scrollIntoView?.({ block: 'start' });
  }
  tree.addEventListener('mousedown', event => {
    // Keep the text's selection until a row is chosen.
    if (event.target.closest('button')) event.preventDefault();
  });
  tree.addEventListener('click', event => {
    const twisty = event.target.closest('.fd-nav-twisty');
    if (twisty) {
      const item = items[Number(twisty.dataset.fold)];
      if (item) toggleFold(editor.view, item.pos);
      return;
    }
    const row = event.target.closest('[data-index]');
    const item = row && items[Number(row.dataset.index)];
    if (item) go(item);
  });
  // Arrow keys move between rows; Left and Right fold and unfold headings.
  tree.addEventListener('keydown', event => {
    const rows = [...tree.querySelectorAll('.fd-nav-go')];
    const at = rows.indexOf(document.activeElement);
    if (at < 0) return;
    const row = rows[at].parentElement;
    const item = items[Number(row.dataset.index)];
    let next = null;
    if (event.key === 'ArrowDown') next = rows[at + 1];
    else if (event.key === 'ArrowUp') next = rows[at - 1];
    else if (event.key === 'Home') next = rows[0];
    else if (event.key === 'End') next = rows.at(-1);
    else if ((event.key === 'ArrowLeft' || event.key === 'ArrowRight') && item?.kind === 'heading' && item.foldable) {
      const folded = foldedPositions(editor.state).includes(item.pos);
      if (folded === (event.key === 'ArrowRight')) toggleFold(editor.view, item.pos);
      paint();
      tree.querySelector(`[data-index="${row.dataset.index}"] .fd-nav-go`)?.focus();
      event.preventDefault();
      return;
    } else return;
    event.preventDefault();
    next?.focus();
  });
  paragraphsBox.addEventListener('change', () => {
    showParagraphs = paragraphsBox.checked;
    onParagraphs(showParagraphs);
    painted = '';
    paint();
  });

  editor.on('transaction', ({ transaction }) => {
    if (section.hidden) return;
    // Folding shows at once; typing refreshes after a pause.
    const folds = foldedPositions(editor.state).join();
    if (folds !== lastFolds) { lastFolds = folds; paint(); }
    else if (transaction.docChanged) { clearTimeout(timer); timer = setTimeout(paint, 300); }
    else markCurrent();
  });

  return {
    isEmpty: () => false,
    shown() { painted = ''; paint(); },
    setParagraphs(value) { showParagraphs = !!value; paragraphsBox.checked = showParagraphs; },
    refresh() { painted = ''; paint(); },
  };
}

import { Editor } from 'stilo-editor';
import { styledExtensions } from './named-styles.js';
import { connectClipboard } from './style-clipboard.js';
import { effectActive } from './text-effects.js';
import { createToolbar, DEFAULT_ITEMS } from 'stilo-editor/ui';
import { closeHistory } from 'prosemirror-history';
import { TextSelection } from 'prosemirror-state';
import { getNotes, makeEntry, makeSection } from './endnote-model.js';
import { kindOf, kindName } from './note-labels.js';
import { ensureEndnoteStyle } from './style-catalog.js';
import { groupByBreak, titledByHeading } from './section-break.js';
import { reveal } from './folding.js';

export function attachEndnotes(editor, stylesChanged) {
  let pasteSpecial;
  const scroller = document.getElementById('editor-scroll');
  const section = makeSection(document);
  const footnotes = makeSection(document, 'footnote');
  section.hidden = true;
  scroller.append(section);
  const panel = document.getElementById('fd-note-panel');
  const heading = panel.querySelector('h2');
  const noteHost = panel.querySelector('.fd-endnote-text');
  const tools = panel.querySelector('.fd-note-tools');
  const rows = new Map();
  let openKey = null, inner = null, toolbar = null, anchorAtList = false;
  let updatingParent = false;
  // A note edited from the side panel: the same editor, docked in its card.
  let docked = false;
  function undock() {
    if (!docked) return;
    docked = false;
    panel.classList.remove('fd-docked');
    document.body.append(panel);
    panel.setAttribute('popover', 'manual');
  }
  // In a card the link form opens under the note's text, which can be below
  // the bottom of the panel; the form comes into view when it opens.
  new MutationObserver(records => {
    if (!docked) return;
    for (const { target } of records)
      if (target.classList.contains('stilo-link-popover') && !target.hidden) target.scrollIntoView({ block: 'nearest' });
  }).observe(noteHost, { attributes: true, attributeFilter: ['hidden'], subtree: true });
  let displayed = [], hosts = [];
  // The two lists at a section break, kept with the element that shows it.
  const atBreaks = new WeakMap();

  function lookup(key) { return getNotes(editor.state).find(entry => entry.node.attrs.key === key); }
  function nearCaret() {
    const { $from } = editor.state.selection;
    for (const node of [$from.nodeAfter, $from.nodeBefore]) if (node?.type.name === 'endnote') return node.attrs.key;
    return null;
  }
  function returnTo(key) {
    const entry = lookup(key);
    if (!entry) return;
    const tr = editor.state.tr;
    editor.view.dispatch(tr.setSelection(TextSelection.create(tr.doc, entry.pos + 1)).scrollIntoView());
    editor.focus();
    document.getElementById('fd-ref-' + key)?.scrollIntoView({ block: 'nearest' });
  }
  function close(restore = true) {
    if (!openKey) return;
    const key = openKey;
    openKey = null;
    if (docked) undock(); else panel.hidePopover();
    toolbar.destroy(); inner.destroy();
    inner = toolbar = null;
    noteHost.replaceChildren(); tools.replaceChildren();
    editor.view.dispatch(closeHistory(editor.state.tr));
    if (restore) returnTo(key);
  }
  function position() {
    if (!openKey || docked) return;
    const anchor = document.getElementById((anchorAtList ? 'fd-en-' : 'fd-ref-') + openKey);
    if (!anchor) return;
    const rect = anchor.getBoundingClientRect();
    const w = panel.offsetWidth, h = panel.offsetHeight, pad = 8;
    const x = Math.max(pad, Math.min(rect.left, window.innerWidth - w - pad));
    const y = rect.bottom + h + pad <= window.innerHeight ? rect.bottom + 5 : rect.top - h - 5;
    panel.style.left = x + 'px';
    panel.style.top = Math.max(pad, Math.min(y, window.innerHeight - h - pad)) + 'px';
  }
  function labelPanel({ node, number }) {
    const kind = kindOf(node.attrs);
    const name = kindName(kind);
    panel.dataset.noteKind = kind;
    // Docked in a side panel card, the heading is just the number, level
    // with Done; the card's own number and text are hidden while editing.
    heading.textContent = docked ? String(number) : name + ' ' + number;
    if (docked) heading.setAttribute('aria-label', name + ' ' + number);
    else heading.removeAttribute('aria-label');
    inner.view.dom.setAttribute('aria-label', name + ' text');
  }
  function show(key, atList = false, dock = null) {
    const entry = lookup(key);
    if (!entry) return;
    if (openKey === key && docked === !!dock) { inner.focus(); return; }
    close(false);
    openKey = key; anchorAtList = atList;
    if (dock) {
      docked = true;
      panel.removeAttribute('popover');
      panel.classList.add('fd-docked');
      dock.append(panel);
    }
    inner = new Editor({ element: noteHost, extensions: styledExtensions(), content: entry.node.attrs.html });
    pasteSpecial=connectClipboard(inner,stylesChanged);
    labelPanel(entry);
    inner.view.dom.setAttribute('role', 'textbox');
    inner.view.dom.setAttribute('aria-multiline', 'true');
    inner.view.dom.setAttribute('spellcheck', 'true');
    toolbar = createToolbar(inner, { container: tools, sticky: false, items: [['bold', 'italic', 'underline'].map(id => ({ ...DEFAULT_ITEMS[id], isActive: ed => effectActive(ed.state, id, true) })).concat('link')] });
    // The first note edit starts its own undo group, even immediately after
    // a paste or a reference insertion at the same paragraph position.
    let firstEdit = true;
    inner.on('input', () => {
      const current = lookup(key);
      const html = inner.getHTML();
      if (!current || current.node.attrs.html === html) return;
      updatingParent = true;
      try {
        const tr = firstEdit ? closeHistory(editor.state.tr) : editor.state.tr;
        firstEdit = false;
        editor.view.dispatch(tr.setNodeMarkup(current.pos, null, { ...current.node.attrs, html }));
      } finally { updatingParent = false; }
    });
    if (!docked) panel.showPopover();
    position();
    inner.focus('end');
  }
  // A folded heading can hide the section break that lists a note.
  function revealList(key) {
    const { state, view } = editor;
    const group = groupByBreak(state.doc, getNotes(state)).find(({ notes }) => notes.some(({ node }) => node.attrs.key === key));
    if (group?.pos != null) reveal(view, group.pos);
  }
  function jump(key) {
    close(false);
    revealList(key);
    const entry = document.getElementById('fd-en-' + key);
    if (entry) { entry.focus({ preventScroll: true }); entry.scrollIntoView({ block: 'nearest' }); }
  }
  // Puts a group's notes in its two lists, and counts them by kind.
  function fill(notes, lists, live) {
    const counts = { endnote: 0, footnote: 0 };
    for (const { node, number } of notes) {
      const kind = kindOf(node.attrs), i = counts[kind]++;
      const list = lists[kind].lastElementChild;
      const key = node.attrs.key;
      live.add(key);
      let row = rows.get(key);
      if (!row || row.node !== node || row.number !== number) {
        const element = makeEntry(document, node.attrs, number, true);
        if (row) row.element.replaceWith(element);
        row = { element, node, number };
        rows.set(key, row);
      }
      if (list.children[i] !== row.element) list.insertBefore(row.element, list.children[i] || null);
    }
    return counts;
  }
  function render() {
    const { doc } = editor.state;
    const entries = getNotes(editor.state), groups = groupByBreak(doc, entries);
    const end = groups.pop();
    // Where the lists are: a break's element, and whether a heading above it
    // is the title of its notes.
    const places = groups.map(({ pos, notes }) => ({ host: editor.view.nodeDOM(pos)?.firstElementChild, count: notes.length,
      titled: titledByHeading(doc.resolve(pos).nodeBefore, new Set(notes.map(({ node }) => kindOf(node.attrs))).size) }));
    if (!openKey && displayed.length === entries.length && displayed.every((entry, i) => entry.node === entries[i].node && entry.number === entries[i].number) &&
        hosts.length === places.length && hosts.every((old, i) => old.host === places[i].host && old.count === places[i].count && old.titled === places[i].titled)) return;
    displayed = entries;
    hosts = places;
    if (entries.some(({node}) => !rows.has(node.attrs.key)) && ensureEndnoteStyle()) stylesChanged();
    const live = new Set();
    groups.forEach(({ notes }, at) => {
      const { host, titled } = places[at];
      if (!host) return;
      let lists = atBreaks.get(host);
      if (!lists) {
        lists = { footnote: makeSection(document, 'footnote'), endnote: makeSection(document) };
        atBreaks.set(host, lists);
        host.append(lists.footnote, lists.endnote);
      }
      const counts = fill(notes, lists, live);
      for (const kind of ['footnote', 'endnote']) {
        lists[kind].hidden = !counts[kind];
        lists[kind].classList.toggle('fd-titled', titled);
      }
    });
    const counts = fill(end.notes, { footnote: footnotes, endnote: section }, live);
    for (const [key, row] of rows) if (!live.has(key)) { row.element.remove(); rows.delete(key); }
    if (counts.footnote && !footnotes.isConnected) section.before(footnotes);
    if (!counts.footnote) footnotes.remove();
    footnotes.classList.toggle('stilo-content', !!counts.footnote);
    section.hidden = !counts.endnote;
    section.classList.toggle('stilo-content', !!end.notes.length);
    scroller.classList.toggle('fd-has-notes', !!end.notes.length);
    if (openKey) {
      const row = rows.get(openKey);
      if (!row) { close(false); return; }
      labelPanel(row);
      if (!updatingParent && inner.getHTML() !== row.node.attrs.html) {
        inner.setHTML(row.node.attrs.html, { resetHistory: true, emitInput: false });
        inner.focus('end');
      }
    }
  }
  // resetHistory changes EditorState without an input/transaction event.
  // The file loader calls render once after setting its new state.
  editor.on('transaction', ({ transaction }) => { if (transaction.docChanged) render(); });
  function insert(kind = 'endnote') {
    if (openKey) { inner.focus(); return; }
    const { state } = editor;
    const pos = state.selection.to;
    const $pos = state.doc.resolve(pos);
    if ($pos.parent.type.spec.code || !$pos.parent.canReplaceWith($pos.index(), $pos.index(), state.schema.nodes.endnote)) return false;
    const key = crypto.randomUUID();
    const tr = closeHistory(state.tr).insert(pos, state.schema.nodes.endnote.create({ key, kind, html: '' }));
    tr.setSelection(TextSelection.create(tr.doc, pos + 1));
    editor.view.dispatch(tr.scrollIntoView());
    show(key);
    return true;
  }
  function follow(event) {
    const ref = event.target.closest('sup[data-fd-note]');
    if (!ref) return;
    event.preventDefault(); event.stopPropagation();
    jump(ref.dataset.fdNote);
  }
  editor.view.dom.addEventListener('click', follow, true);
  editor.view.dom.addEventListener('keydown', event => {
    // The lists at a section break have buttons and links of their own.
    if (event.target.closest('.fd-endnotes')) return;
    if (event.key === 'Enter' && (event.target.closest('sup[data-fd-note]') || editor.state.selection.node?.type.name === 'endnote')) {
      const key = event.target.closest('sup[data-fd-note]')?.dataset.fdNote || editor.state.selection.node.attrs.key;
      event.preventDefault(); event.stopPropagation(); jump(key);
    }
  }, true);
  scroller.addEventListener('click', event => {
    if (!event.target.closest('.fd-endnotes')) return;
    const edit = event.target.closest('[data-edit-note]');
    const back = event.target.closest('a[role="doc-backlink"]');
    if (edit) show(edit.dataset.editNote, true);
    if (back) { event.preventDefault(); close(false); returnTo(back.closest('li').id.slice(6)); }
  });
  // Note bodies are rendered outside contenteditable. Keep a citation link
  // from navigating the document window away from an unsaved manuscript.
  function openCitation(event) {
    const link = event.target.closest('.fd-endnote-text a[href]');
    if (!link) return;
    event.preventDefault();
    const href = link.getAttribute('href');
    if (/^(?:https?:|mailto:|tel:)/i.test(href)) window.open(href, '_blank', 'noopener');
    else if (href.startsWith('#')) document.getElementById(href.slice(1))?.scrollIntoView({block: 'nearest'});
  }
  scroller.addEventListener('click', openCitation);
  scroller.addEventListener('auxclick', event => { if (event.button === 1) openCitation(event); });
  panel.querySelector('[data-note-done]').onclick = () => close();
  function history(redo) {
    if (redo) editor.commands.redo(); else editor.commands.undo();
    if (inner) inner.focus(); else editor.focus();
  }
  panel.addEventListener('beforeinput', event => {
    if (['historyUndo', 'historyRedo'].includes(event.inputType) && !event.target.matches('input,textarea')) {
      event.preventDefault(); event.stopPropagation(); history(event.inputType === 'historyRedo');
    }
  }, true);
  panel.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !panel.querySelector('.stilo-popover:not([hidden])')) {
      event.preventDefault(); event.stopPropagation(); close();
    }
    const key = event.key.toLowerCase();
    if ((event.ctrlKey || event.metaKey) && !event.altKey && ['z', 'y'].includes(key) && !event.target.matches('input,textarea')) {
      event.preventDefault(); event.stopPropagation();
      history(key === 'y' || event.shiftKey);
    }
  }, true);
  document.addEventListener('pointerdown', event => {
    if (openKey && !panel.contains(event.target) && !event.target.closest('dialog[open],#fd-zoom-reset,#fd-window-header,.fd-menu-popup')) close(false);
  }, true);
  new ResizeObserver(position).observe(panel);
  window.addEventListener('resize', position);
  scroller.addEventListener('scroll', position, { passive: true });
  return { insert, show, nearCaret, render, close, revealList, section, footnotes, get openKey() { return openKey; }, get docked() { return docked; }, get pasteSpecial(){return pasteSpecial;}, get activeEditor() { return inner; } };
}

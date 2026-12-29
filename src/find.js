// Quote-tolerant Find and Replace for the editor.
import { SearchQuery } from 'prosemirror-search';
import { convertTypography, smartTypographyOn } from './smarttypography.js';
import { commentsOf } from './comments.js';

import { closeHistory } from 'prosemirror-history';
import { TextSelection } from 'prosemirror-state';
import { noteMatches, paintNotes, markNote, replaceNotes, splitReplacement } from './note-search.js';

function quoteTolerantPattern(text) {
  let out = '';
  for (const ch of text) {
    if ("'’‘ʼ".includes(ch)) out += "['’‘ʼ]";
    else if ('"“”„'.includes(ch)) out += '["“”„]';
    else out += ch.replace(/[.*+?^${}()|[\]\\]/, '\\$&');
  }
  return out;
}

// Find and Replace has a strip of its own under the toolbar while it is
// open (chrome.css, 3.11.0), so it no longer covers a match in the first
// lines of a document. Opening it moves the top of the text area down;
// the text is scrolled by the same amount, so the lines being read stay
// where they are on the screen. At the very top of a document there is
// nothing to scroll, and the first lines simply move down into view.
function keepTextSteady() {
  const host = document.getElementById('toolbar'), scroller = document.getElementById('editor-scroll');
  if (!host || !scroller) return;
  let room = 0;
  new MutationObserver(() => {
    const bar = host.querySelector(':scope > .stilo-find-bar');
    const above = bar && !bar.hidden && document.body.dataset.toolbarPlace !== 'bottom';
    let now = 0;
    if (above) {
      const style = getComputedStyle(bar);
      now = bar.getBoundingClientRect().height + parseFloat(style.marginTop) + parseFloat(style.marginBottom);
    }
    const change = Math.round(now - room);
    room = now;
    if (change && (change < 0 || scroller.scrollTop > 0)) scroller.scrollTop += change;
  }).observe(host, { subtree: true, childList: true, attributes: true, attributeFilter: ['hidden'] });
}

// Use the same literal (including straight/curly quotes) and word edges in
// both places. SearchQuery scans one text block at a time. Stilo's prefilter
// tests literal inclusion, so give it the empty string for a regexp.
function compile({ text, caseSensitive, wholeWord }) {
  const word = '[\\p{L}\\p{N}_]';
  const source = (wholeWord ? '(?<!' + word + ')' : '') + quoteTolerantPattern(text) +
    (wholeWord ? '(?!' + word + ')' : '');
  const pattern = new RegExp(source, caseSensitive ? 'gu' : 'giu');
  const query = new SearchQuery({ search: source, regexp: true, caseSensitive });
  return { pattern, body: { valid: true, search: '', caseSensitive,
    findNext: query.findNext.bind(query), findPrev: query.findPrev.bind(query) } };
}

function bodyMatches(doc, query) {
  const hits = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return;
    const state = { doc: node };
    for (let start = 0; start < node.content.size;) {
      const match = query.findNext(state, start);
      if (!match) break;
      hits.push({ from: pos + 1 + match.from, to: pos + 1 + match.to });
      start = match.to;
    }
    return false;
  });
  return hits;
}

// Separate steps keep review anchors between hits intact. Reverse order
// keeps coordinates valid, even when the replacement changes the length.
function replaceBody(tr, hits, replacement) {
  for (const { from, to } of hits.reverse()) {
    const parts = [];
    tr.doc.nodesBetween(from, to, (node, pos) => {
      if (node.isText) parts.push({ node, from: Math.max(0, from - pos), to: Math.min(to - pos, node.nodeSize) });
    });
    const chunks = splitReplacement(replacement, parts);
    const content = chunks.flatMap((text, i) => text ? [tr.doc.type.schema.text(text, parts[i].node.marks)] : []);
    tr.replaceWith(from, to, content);
  }
}

// `revealNote` opens a folded section that hides the list a note is in.
export function installFind(editor, { revealNote = () => {} } = {}) {
  keepTextSteady();
  const key = editor.state.plugins.map(p => p.key).find(k => k.startsWith('stiloSearch'));
  const commands = editor.commands;
  const clear = commands.clearSearch;
  let scope = 'all', options, query, indexed, hits = [], active = -1, timer;
  let count, notice;
  const inBody = () => scope === 'all' || scope === 'text';
  const bodyQuery = () => inBody() ? query.body : new SearchQuery({ search: '' });

  function paint() {
    if (!count) return;
    const hit = hits[active], n = hits.length.toLocaleString();
    const value = !query ? '' : !hits.length ? 'No results' : !hit ? 'Results: ' + n
      : (active + 1).toLocaleString() + ' of ' + n + (hit.note ? ' · ' + hit.note.label : '');
    if (count.textContent !== value) count.textContent = value;
    markNote(hit, false);
  }
  function index() {
    clearTimeout(timer);
    if (!query || indexed === editor.state.doc) return;
    const doc = indexed = editor.state.doc;
    const notes = noteMatches(editor.state, query.pattern, scope);
    hits = inBody() ? bodyMatches(doc, query.body).concat(notes) : notes;
    paintNotes(notes);
    const sel = editor.state.selection;
    active = sel.empty ? -1 : hits.findIndex(h => !h.note && h.from === sel.from && h.to === sel.to);
    let comments = 0;
    for (const c of commentsOf(doc)) comments += Array.from(c.text.matchAll(query.pattern)).length;
    if (notice) {
      notice.hidden = comments === 0;
      notice.textContent = comments ? comments + ' in comments' : '';
    }
    paint();
  }
  function reset() {
    clearTimeout(timer);
    query = indexed = options = null;
    hits = []; active = -1;
    CSS.highlights.delete('fd-notes');
    if (notice) { notice.hidden = true; notice.textContent = ''; }
    paint();
    return clear();
  }
  function search(input) {
    if (!input.text || input.text.includes('\ufffc')) return reset();
    options = input;
    query = compile(input);
    indexed = null;
    editor.view.dispatch(editor.state.tr.setMeta(key, bodyQuery()));
    index();
    // Stilo writes its own body count at the end of the input event.
    queueMicrotask(paint);
    return true;
  }
  function show(i) {
    if (!hits.length) return false;
    active = (i + hits.length) % hits.length;
    const hit = hits[active];
    const { state, view } = editor;
    if (hit.note) {
      // Keep keyboard focus in Find. The list below the text is always
      // available, regardless of which panels the writer chose to open.
      if (!state.selection.empty)
        view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, state.selection.to)).setMeta('fdFind', true));
      revealNote(hit.note.node.attrs.key);
      markNote(hit, true);
    } else {
      view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, hit.from, hit.to))
        .setMeta('fdFind', true).setMeta('stiloSearchReveal', true).scrollIntoView());
    }
    paint();
    return true;
  }
  function navigate(step) {
    index();
    if (active >= 0) return show(active + step);
    const { from, to } = editor.state.selection;
    if (step > 0) {
      const i = hits.findIndex(h => h.note || h.from >= to);
      return show(i === -1 ? 0 : i);
    }
    return show(hits.findLastIndex(h => !h.note && h.to <= from));
  }
  function replace(text, all) {
    index();
    if (!editor.isEditable || !hits.length) return false;
    if (!all && active < 0) return navigate(1);
    const replacement = smartTypographyOn() ? convertTypography(text).text : text;
    const old = hits[active];
    const batch = all ? hits : [old];
    const next = !all && hits.length > 1 ? hits[(active + 1) % hits.length] : null;
    const tr = closeHistory(editor.state.tr);
    replaceNotes(tr, batch.filter(h => h.note), replacement);
    replaceBody(tr, batch.filter(h => !h.note), replacement);
    if (tr.docChanged) {
      const before = editor.state.doc;
      editor.view.dispatch(tr.setMeta(key, bodyQuery()));
      if (editor.state.doc === before) return false; // canceled removal
      editor.view.dispatch(closeHistory(editor.state.tr));
      index();
    }
    active = -1;
    if (next) {
      const shift = old.note && old.note === next.note && old.run === next.run && next.from > old.from
        ? replacement.length - (old.to - old.from) : 0;
      const at = next.note ? next.from + shift : tr.mapping.map(next.from);
      const i = hits.findIndex(h => h.from === at && h.run === next.run &&
        h.note?.node.attrs.key === next.note?.node.attrs.key);
      if (i >= 0) return show(i);
    }
    paint();
    return true;
  }
  for (const [name, fn] of Object.entries({
    setSearch: search, clearSearch: reset, findNext: () => navigate(1), findPrevious: () => navigate(-1),
    replaceNext: text => replace(text, false), replaceAll: text => replace(text, true),
  })) {
    fn.can = () => name === 'setSearch' || name === 'clearSearch' || hits.length > 0;
    commands[name] = fn;
  }
  editor.on('transaction', ({ transaction: tr }) => {
    if (!query) return;
    if (tr.docChanged) {
      active = -1;
      clearTimeout(timer);
      timer = setTimeout(index, 160);
    } else if (tr.selectionSet && !tr.getMeta('fdFind')) {
      const { from, to } = editor.state.selection;
      active = from === to ? -1 : hits.findIndex(h => !h.note && h.from === from && h.to === to);
    }
    queueMicrotask(paint);
  });

  // The toolbar can be rebuilt when the writer changes fonts or styles.
  function mount(host) {
    if (query) reset();
    const bar = host.querySelector('.stilo-find-bar');
    if (!bar) return;
    count = bar.querySelector('.stilo-find-bar__count');
    notice = document.createElement('span');
    notice.className = 'fd-find-elsewhere';
    notice.setAttribute('role', 'status');
    notice.title = 'Comments are counted separately. Open Comments in a side panel to edit them.';
    notice.hidden = true;
    count.after(notice);
    const picker = document.createElement('select');
    picker.setAttribute('aria-label', 'Search in');
    picker.className = 'fd-find-scope';
    for (const [value, label] of [['all', 'Manuscript and notes'], ['text', 'Manuscript only'],
      ['footnote', 'Footnotes only'], ['endnote', 'Endnotes only']]) picker.add(new Option(label, value));
    picker.value = scope;
    picker.onchange = () => {
      scope = picker.value;
      if (options) search(options);
      bar.querySelector('.stilo-find-bar__input--find').focus();
    };
    bar.querySelector('.stilo-find-bar__input--replace').parentElement.append(picker);
  }
  return { key, mount };
}

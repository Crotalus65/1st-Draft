// Collapsible headings. A triangle beside a heading folds away everything
// after it until the next heading of the same or a higher level, as in Word.
//
// Folding only changes what the screen shows: the folded text stays in the
// document, so saving, exports, print, the word count and snapshots are
// untouched. Folds are never saved and every document opens unfolded.
// Only headings at the top level of the document fold (not a heading inside
// a list item or table cell).
//
// Guards, so that hidden text is never changed unseen:
// - An edit typed, pasted, cut or dropped that would change folded text
//   (for example Delete with a selection that crosses a folded section, or
//   Delete at the end of a folded heading) is not made. The sections it
//   touches unfold instead, and the same key then works on visible text.
// - Arrow keys and Page Up/Down skip over folded text.
// - Anything else that puts the cursor in folded text (Find, a comment or
//   note link, Undo, the Navigation panel) unfolds that section.
import { defineExtension } from 'stilo-editor';
import { Plugin, PluginKey, Selection, NodeSelection } from 'prosemirror-state';
import { Decoration, DecorationSet } from 'prosemirror-view';
import { isHistoryTransaction } from 'prosemirror-history';

export const foldKey = new PluginKey('fdFolds');
const EMPTY = { folds: [], ranges: [], hidden: [], decorations: DecorationSet.empty };
const NAVIGATION_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown', 'Home', 'End']);

// The top-level headings of a document: position, level, the end of the
// heading itself and the end of its section.
const outlines = new WeakMap();
export function headingsOf(doc) {
  let list = outlines.get(doc);
  if (list) return list;
  list = [];
  doc.forEach((node, pos) => {
    if (node.type.name === 'heading') list.push({ pos, level: node.attrs.level || 1, end: pos + node.nodeSize, node });
  });
  // Each section ends where a heading of the same or a higher level starts.
  const open = [];
  for (const heading of list) {
    while (open.length && open.at(-1).level >= heading.level) open.pop().sectionEnd = heading.pos;
    open.push(heading);
  }
  for (const heading of open) heading.sectionEnd = doc.content.size;
  outlines.set(doc, list);
  return list;
}

function build(doc, positions) {
  if (!positions.length) return EMPTY;
  const byPos = new Map(headingsOf(doc).map(h => [h.pos, h]));
  const folds = [...new Set(positions)].filter(pos => byPos.has(pos)).sort((a, b) => a - b);
  if (!folds.length) return EMPTY;
  const ranges = folds.map(pos => {
    const h = byPos.get(pos);
    return { pos, from: h.end, to: h.sectionEnd };
  });
  // Folds inside folds overlap; the screen hides their union.
  const hidden = [];
  for (const { from, to } of ranges) {
    if (to <= from) continue;
    const last = hidden.at(-1);
    if (last && from <= last.to) last.to = Math.max(last.to, to);
    else hidden.push({ from, to });
  }
  const decorations = [];
  for (const pos of folds) decorations.push(Decoration.node(pos, byPos.get(pos).end, { 'data-fold': 'closed' }));
  for (const { from, to } of hidden) {
    doc.nodesBetween(from, to, (node, pos) => {
      if (pos >= from && pos < to) decorations.push(Decoration.node(pos, pos + node.nodeSize, { class: 'fd-folded' }));
      return false;
    });
  }
  return { folds, ranges, hidden, decorations: DecorationSet.create(doc, decorations) };
}

export function foldState(state) { return foldKey.getState(state) || EMPTY; }
export function foldedPositions(state) { return foldState(state).folds; }
export function isFolded(state, pos) { return foldState(state).folds.includes(pos); }

// Whether a position (or the node starting there) is out of sight.
function hiddenAt(state, pos, node = false) {
  return foldState(state).hidden.find(r => node ? pos >= r.from && pos < r.to : pos > r.from && pos < r.to);
}
export function isHidden(state, pos) { return !!hiddenAt(state, pos, true); }
function selectionHidden(state) {
  const sel = state.selection;
  return sel instanceof NodeSelection ? hiddenAt(state, sel.from, true) : hiddenAt(state, sel.head);
}
// Every fold whose section covers a position, outer folds included.
function foldsCovering(state, pos) {
  return foldState(state).ranges.filter(r => pos >= r.from && pos < r.to).map(r => r.pos);
}

export function setFolded(view, pos, folded) {
  const { state } = view;
  if (folded === isFolded(state, pos)) return;
  const heading = headingsOf(state.doc).find(h => h.pos === pos);
  if (folded && !heading) return;
  const tr = state.tr.setMeta(foldKey, folded ? { fold: pos } : { unfold: [pos] });
  // Folding the section with the cursor in it leaves the cursor on the heading.
  if (folded && state.selection.from >= heading.end && state.selection.from < heading.sectionEnd)
    tr.setSelection(Selection.near(tr.doc.resolve(heading.end - 1), -1));
  view.dispatch(tr);
}
export function toggleFold(view, pos) { setFolded(view, pos, !isFolded(view.state, pos)); }
export function unfoldAll(view) {
  if (foldedPositions(view.state).length) view.dispatch(view.state.tr.setMeta(foldKey, { clear: true }));
}
// Opens whatever folds hide a position, for example before jumping there.
export function reveal(view, pos) {
  const covering = foldsCovering(view.state, pos);
  if (covering.length) view.dispatch(view.state.tr.setMeta(foldKey, { unfold: covering }));
}

// The folded sections a transaction would change, in the old document.
function touchedFolds(tr, state) {
  const { ranges } = foldState(state);
  let live = ranges.filter(r => r.to > r.from).map(r => ({ ...r }));
  const touched = new Set();
  tr.mapping.maps.forEach(map => {
    map.forEach((start, end) => {
      for (const r of live) {
        const removes = end > start && start < r.to && end > r.from;
        const inserts = start > r.from && start < r.to;
        if (removes || inserts) touched.add(r.pos);
      }
    });
    live = live.map(r => ({ ...r, from: map.map(r.from, 1), to: map.map(r.to, -1) }));
  });
  return [...touched];
}

// The top-level heading whose triangle is under the pointer: the strip just
// left of the heading, on its first line.
const HEADINGS = new Set(['H1', 'H2', 'H3', 'H4', 'H5', 'H6']);
function headingAtMargin(view, event) {
  const zoom = parseFloat(view.dom.style.zoom) || 1;
  for (const element of view.dom.children) {
    if (!HEADINGS.has(element.tagName)) continue;
    const rect = element.getBoundingClientRect();
    if (event.clientY < rect.top || event.clientY > rect.bottom) continue;
    const line = parseFloat(getComputedStyle(element).lineHeight) * zoom || rect.height;
    if (event.clientX < rect.left && event.clientX >= rect.left - 14 && event.clientY <= rect.top + Math.max(line, 16)) return element;
    return null;
  }
  return null;
}

export const foldingExtension = defineExtension({
  name: 'fdFolding',
  plugins: () => {
    let editingUntil = 0, navigation = null, view = null;
    const editing = () => Date.now() <= editingUntil;
    const markEditing = () => { editingUntil = Date.now() + 50; return false; };
    function unfoldLater(positions) {
      setTimeout(() => {
        if (view && !view.isDestroyed) view.dispatch(view.state.tr.setMeta(foldKey, { unfold: positions }));
      }, 0);
    }
    return [new Plugin({
      key: foldKey,
      state: {
        init: () => EMPTY,
        apply(tr, value, _old, state) {
          const meta = tr.getMeta(foldKey);
          if (!meta && (!tr.docChanged || !value.folds.length)) return value;
          let positions = value.folds;
          if (tr.docChanged) positions = positions.map(pos => tr.mapping.mapResult(pos, 1)).filter(r => !r.deleted).map(r => r.pos);
          if (meta?.clear) positions = [];
          if (meta?.fold !== undefined) positions = [...positions, meta.fold];
          if (meta?.unfold) positions = positions.filter(pos => !meta.unfold.includes(pos));
          return build(state.doc, positions);
        },
      },
      filterTransaction(tr, state) {
        if (!editing() || !tr.docChanged || isHistoryTransaction(tr) || tr.getMeta('appendedTransaction')) return true;
        if (!foldState(state).hidden.length) return true;
        const touched = touchedFolds(tr, state);
        if (!touched.length) return true;
        unfoldLater(touched);
        return false;
      },
      appendTransaction(trs, oldState, state) {
        if (!foldState(state).hidden.length) return null;
        const range = selectionHidden(state);
        if (!range) return null;
        const keyed = navigation && Date.now() - navigation.time < 150;
        if (keyed && !trs.some(tr => tr.docChanged)) {
          // Step over the folded text in the direction the cursor was going.
          const forward = state.selection.head >= oldState.selection.head;
          const { doc } = state;
          let target = forward && range.to < doc.content.size ? Selection.findFrom(doc.resolve(range.to), 1, true) : null;
          if (!target || hiddenAt(state, target.head)) target = Selection.findFrom(doc.resolve(range.from), -1, true);
          if (target && !hiddenAt(state, target.head)) return state.tr.setSelection(target).scrollIntoView();
        }
        const sel = state.selection;
        return state.tr.setMeta(foldKey, { unfold: foldsCovering(state, sel instanceof NodeSelection ? sel.from : sel.head) });
      },
      view(editorView) {
        view = editorView;
        return { destroy() { view = null; } };
      },
      props: {
        decorations: state => foldState(state).decorations,
        handleDOMEvents: {
          keydown(_view, event) {
            if (NAVIGATION_KEYS.has(event.key)) navigation = { time: Date.now() };
            return markEditing();
          },
          paste: markEditing, cut: markEditing, drop: markEditing,
          // Typing over a selection that reaches into folded text: the browser
          // would change the hidden page text itself, so stop it here.
          beforeinput(editorView, event) {
            markEditing();
            const { from, to } = editorView.state.selection;
            const hidden = foldState(editorView.state).ranges.filter(r => r.to > r.from && from < r.to && to > r.from);
            if (!hidden.length) return false;
            event.preventDefault();
            editorView.dispatch(editorView.state.tr.setMeta(foldKey, { unfold: hidden.map(r => r.pos) }));
            return true;
          },
          // The triangle sits in the margin to the left of each heading.
          mousedown(editorView, event) {
            if (event.button !== 0) return false;
            const heading = headingAtMargin(editorView, event);
            if (!heading) return false;
            let pos;
            try { pos = editorView.posAtDOM(heading, 0) - 1; } catch { return false; }
            if (editorView.state.doc.nodeAt(pos)?.type.name !== 'heading') return false;
            event.preventDefault();
            toggleFold(editorView, pos);
            return true;
          },
        },
      },
    })];
  },
});

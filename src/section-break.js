// A section break (1.3.0) ends a section: the footnotes and endnotes before
// it are listed there, instead of after everything else at the end of the
// document. In an article whose notes come before its references, it goes
// between the two. After each chapter, it gives every chapter its own notes.
//
// On screen the break is a dashed line with the section's notes just above
// it. The line never prints. The lists themselves are drawn by
// endnotes-ui.js, which also draws the ones at the end of the document.
//
// The break is a block between two others at the top level of the text. The
// document never begins or ends with one and never has two together: its
// content expression says so (named-styles.js), so the editor's own commands
// keep to it.
import { defineExtension } from 'stilo-editor';
import { closeHistory } from 'prosemirror-history';
import { Fragment, Slice } from 'prosemirror-model';
import { NodeSelection, Plugin, Selection, TextSelection } from 'prosemirror-state';

export const isBreak = node => node?.type.name === 'sectionBreak';

// A break can start the numbers of the footnotes after it again at 1, those
// of the endnotes, or both (1.3.1). Its `restart` is false, 'footnote',
// 'endnote', or true for both kinds, which was all that 1.3.0 had.
const KINDS = ['footnote', 'endnote'];
export const restarts = (node, kind) => node?.attrs?.restart === true || node?.attrs?.restart === kind;
// The value for a break with some kinds changed: { footnote: true }.
export function withRestart(node, changes) {
  const on = KINDS.filter(kind => changes[kind] ?? restarts(node, kind));
  return on.length === KINDS.length || (on[0] ?? false);
}
// `number` is a counter from note-labels.js that has come to a break.
export function restartNumbers(number, node) {
  for (const kind of KINDS) if (restarts(node, kind)) number.restart(kind);
}

const cached = new WeakMap();
// The section breaks of a document, in order: [{ pos, node }].
export function breaksOf(doc) {
  if (cached.has(doc)) return cached.get(doc);
  const list = [];
  doc.forEach((node, pos) => { if (isBreak(node)) list.push({ pos, node }); });
  cached.set(doc, list);
  return list;
}
// Whether a kind of note starts again at every break of the document: true,
// false, or null when some breaks do that and others do not. This is what
// Notes → Note Numbering… shows, and what the next break will do. A document
// without a break has the choice made there for its first one.
export const AT_BREAKS = 'fd:section-break';
const chosen = (doc, kind) => doc.attrs.noteSettings?.[kind]?.[AT_BREAKS] === 'restart';
export function restartsEverywhere(doc, kind) {
  const breaks = breaksOf(doc), on = breaks.filter(({ node }) => restarts(node, kind)).length;
  return breaks.length ? on === breaks.length || (on ? null : false) : chosen(doc, kind);
}
// The same choice for every break, as part of a transaction.
export function restartAtBreaks(tr, changes) {
  for (const { pos, node } of breaksOf(tr.doc)) {
    const restart = withRestart(node, changes);
    if (restart !== node.attrs.restart) tr.setNodeAttribute(pos, 'restart', restart);
  }
  return tr;
}
// The notes each break lists, and last those for the end of the document,
// whose pos is null. `notes` are in reading order.
export function groupByBreak(doc, notes) {
  const groups = [];
  let next = 0;
  for (const { pos } of breaksOf(doc)) {
    const from = next;
    while (next < notes.length && notes[next].pos < pos) next++;
    groups.push({ pos, notes: notes.slice(from, next) });
  }
  groups.push({ pos: null, notes: notes.slice(next) });
  return groups;
}
// A heading typed just before the break is the title of the notes under it,
// in place of the automatic one. With footnotes and endnotes both, each list
// still needs its own.
export function titledByHeading(before, kinds) {
  return kinds === 1 && !!before && (before.type?.name === 'heading' || /^H[1-6]$/.test(before.tagName)) &&
    !!before.textContent.trim();
}

// ------------------------------------------------------------------ HTML --
// The editor's own HTML has the break as a horizontal line with a data-type,
// which survives its importer. A saved page or the clipboard has a hidden
// element instead, so that no other program shows a stray line.
const TOKEN = 'fd-section';
export const BREAK = `hr[data-type~="${TOKEN}"]`;
const STORED = '[data-fd-section-break]';
export const restartToken = restart => restart === true ? 'restart' : restart ? `restart-${restart}s` : '';
export function breakAttrs(el) {
  const tokens = el.dataset.type.split(/\s+/), named = kind => tokens.includes('restart') || tokens.includes(restartToken(kind));
  return { restart: withRestart(null, { footnote: named('footnote'), endnote: named('endnote') }), footnotes: tokens.includes('footnotes') };
}
export function hideBreaks(root) {
  for (const hr of root.querySelectorAll(BREAK)) {
    const div = hr.ownerDocument.createElement('div');
    div.setAttribute('data-fd-section-break', hr.dataset.type.split(/\s+/).filter(t => t !== TOKEN).join(' '));
    div.hidden = true;
    hr.replaceWith(div);
  }
}
// `whole` is a complete document, which must not begin or end with a break.
// Anything pasted is fitted into the text by the editor.
export function restoreBreaks(root, whole = false) {
  for (const div of root.querySelectorAll(STORED)) {
    const before = div.previousElementSibling;
    if (whole && (div.parentElement !== root || !before || !div.nextElementSibling || before.matches(BREAK))) { div.remove(); continue; }
    const hr = div.ownerDocument.createElement('hr');
    hr.setAttribute('data-type', (TOKEN + ' ' + div.getAttribute('data-fd-section-break')).trim());
    div.replaceWith(hr);
  }
}

// ---------------------------------------------------------------- editor --
const element = (tag, className, attrs = {}) => {
  const el = document.createElement(tag);
  el.className = className;
  for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
  return el;
};

export function createSectionBreaks() {
  let remove = () => {};

  function breakView(node, _view, getPos) {
    const dom = element('div', 'fd-section-break', { contenteditable: 'false' });
    const notes = element('div', 'fd-section-notes');
    const line = element('div', 'fd-section-line');
    const label = element('span', 'fd-section-label');
    const button = element('button', 'fd-section-remove', { type: 'button', title: 'Remove this section break', 'aria-label': 'Remove this section break' });
    button.textContent = 'Remove';
    // A click on the button leaves the cursor in the text.
    button.addEventListener('mousedown', event => event.preventDefault());
    button.addEventListener('click', () => remove(getPos()));
    line.append(label, button);
    dom.append(notes, line);
    const paint = () => {
      const { restart } = node.attrs;
      label.textContent = 'Section break' + (restart ? ` · ${restart === true ? 'note' : restart} numbers restart` : '');
    };
    paint();
    return {
      dom,
      update(next) {
        if (next.type !== node.type) return false;
        node = next;
        paint();
        return true;
      },
      selectNode: () => dom.classList.add('ProseMirror-selectednode'),
      deselectNode: () => dom.classList.remove('ProseMirror-selectednode'),
      // The notes have links and buttons of their own. A click on the line
      // selects the break.
      stopEvent: event => !!event.target.closest?.('.fd-section-notes, button'),
      ignoreMutation: () => true,
    };
  }

  function likeTheRest(node, doc) {
    const changes = {};
    for (const kind of KINDS) {
      const rule = restartsEverywhere(doc, kind);
      // A document with no breaks and no choice takes the break as it is.
      if (rule || rule === false && breaksOf(doc).length) changes[kind] = rule;
    }
    const restart = withRestart(node, changes);
    return restart === node.attrs.restart ? node : node.type.create({ ...node.attrs, restart });
  }

  // With the break selected, anything typed or pasted goes into the text
  // after it instead of taking its place.
  function stepOff(view) {
    const { selection, doc, tr } = view.state;
    if (isBreak(selection.node)) view.dispatch(tr.setSelection(Selection.near(doc.resolve(selection.to), 1)));
    return false;
  }
  let arrow = false; // while an arrow key is being handled
  const plugin = () => new Plugin({
    props: {
      nodeViews: { sectionBreak: breakView },
      handleKeyPress: stepOff,
      handlePaste: stepOff,
      handleDOMEvents: {
        keydown(_view, event) {
          arrow = /^Arrow/.test(event.key);
          if (arrow) queueMicrotask(() => { arrow = false; });
          return false;
        },
      },
      // A list, table or quotation cannot hold a break. Anywhere else, a
      // pasted one does what the breaks of this document do.
      transformPasted(slice, view) {
        const { doc, selection } = view.state, blocks = [];
        slice.content.forEach(node => {
          if (!isBreak(node)) blocks.push(node);
          else if (selection.$from.depth < 2) blocks.push(likeTheRest(node, doc));
        });
        return blocks.every((node, i) => node === slice.content.maybeChild(i)) && blocks.length === slice.content.childCount
          ? slice : new Slice(Fragment.from(blocks), slice.openStart, slice.openEnd);
      },
    },
    // Text that arrives without a key press: an input method, the emoji
    // panel or dictation. This comes before the editor reads the event.
    view(view) {
      const early = event => { if (event.type !== 'beforeinput' || event.inputType.startsWith('insert')) stepOff(view); };
      for (const type of ['beforeinput', 'compositionstart']) view.dom.addEventListener(type, early, true);
      return { destroy() { for (const type of ['beforeinput', 'compositionstart']) view.dom.removeEventListener(type, early, true); } };
    },
    // The arrow keys step over the break to the text on its other side.
    appendTransaction(transactions, old, state) {
      const { selection, doc } = state;
      if (!arrow || !isBreak(selection.node) || transactions.some(tr => tr.docChanged)) return null;
      const onward = old.selection.head <= selection.from;
      const beyond = Selection.findFrom(doc.resolve(onward ? selection.to : selection.from), onward ? 1 : -1);
      return beyond ? state.tr.setSelection(beyond).scrollIntoView() : null;
    },
  });

  // Backspace just after the break and Delete just before it select it first,
  // so that one key too many does not move a section's notes. The next press
  // removes it, and the cursor goes back to where it was.
  const erase = back => (state, dispatch, view) => {
    const { selection, doc, tr } = state;
    if (isBreak(selection.node)) {
      const at = selection.from;
      closeHistory(tr).delete(at, at + 1);
      dispatch?.(tr.setSelection(Selection.near(tr.doc.resolve(at), back ? 1 : -1)).scrollIntoView());
      return true;
    }
    const { $from } = selection;
    if (!(selection instanceof TextSelection) || !selection.empty || $from.depth !== 1 ||
        $from.parentOffset !== (back ? 0 : $from.parent.content.size)) return false;
    const beside = back ? $from.before() - 1 : $from.after();
    if (beside < 0 || beside >= doc.content.size || !isBreak(doc.nodeAt(beside))) return false;
    if (dispatch) {
      dispatch(tr.setSelection(NodeSelection.create(doc, beside)));
      // The line itself: the notes above it can be longer than the window.
      view?.nodeDOM(beside)?.lastElementChild?.scrollIntoView({ block: 'nearest' });
    }
    return true;
  };
  // Alt+Up and Alt+Down move a selected break past one block, as they move a
  // paragraph, but never past the only block of a section.
  const stay = step => ({ selection, doc }) => {
    if (!isBreak(selection.node)) return false;
    const beyond = doc.maybeChild(selection.$from.index() + 2 * step);
    return !beyond || isBreak(beyond);
  };
  const extensions = [
    defineExtension({
      name: 'sectionBreak',
      nodes: () => ({
        sectionBreak: {
          atom: true,
          // restart: see above.
          // footnotes: Writer keeps the section's footnotes in the section
          // too, though none restart. Set only by a Writer document.
          attrs: { restart: { default: false }, footnotes: { default: false } },
          parseDOM: [{ tag: BREAK, priority: 60, getAttrs: breakAttrs }],
          toDOM: ({ attrs }) => ['hr', { 'data-type': [TOKEN, restartToken(attrs.restart), attrs.footnotes && 'footnotes'].filter(Boolean).join(' ') }],
        },
      }),
      plugins: () => [plugin()],
    })(),
    // Ahead of the editor's own keys.
    defineExtension({
      name: 'sectionBreakKeys',
      priority: 1100,
      keymap: () => ({
        Backspace: erase(true), 'Mod-Backspace': erase(true), 'Shift-Backspace': erase(true),
        Delete: erase(false), 'Mod-Delete': erase(false),
        'Alt-ArrowUp': stay(-1), 'Alt-ArrowDown': stay(1),
      }),
    })(),
  ];

  // `status` shows a message in the status bar.
  function connect(editor, status) {
    const at = pos => { const node = pos == null ? null : editor.state.doc.nodeAt(pos); return isBreak(node) ? node : null; };

    // A break at the cursor, or at the end of the selection: above a block
    // whose start the cursor is at, below one whose end it is at. A paragraph
    // is divided in between. A heading belongs to what follows it, so there
    // the break goes above. A list, a table, a quotation or a code block is
    // never divided.
    function insert() {
      const { state, view } = editor;
      const { selection: { $to, node } } = state;
      const tr = closeHistory(state.tr);
      let place = $to.pos, after = null;
      if ($to.depth) {
        const block = $to.node(1), start = $to.before(1);
        if ($to.pos - $to.depth === start) place = start;
        else if ($to.pos + $to.depth === $to.after(1)) place = $to.after(1);
        else if (block.type.name === 'heading') place = start;
        else if (block.type.name === 'paragraph') { tr.split($to.pos); place = $to.pos + 1; }
        else {
          place = $to.after(1);
          after = { table: 'table', blockquote: 'quotation', codeBlock: 'code block', figure: 'picture' }[block.type.name] || 'list';
        }
      }
      if (!tr.doc.textBetween(0, place, '', '\ufffc')) return status('A section break needs text before it.');
      const $place = tr.doc.resolve(place);
      if (isBreak(node) || isBreak($place.nodeBefore) || isBreak($place.nodeAfter)) return status('There is already a section break here.');
      const { sectionBreak, paragraph } = state.schema.nodes, changes = {};
      for (const kind of KINDS) changes[kind] = restartsEverywhere(state.doc, kind) ?? chosen(state.doc, kind);
      const added = sectionBreak.create({ restart: withRestart(null, changes) });
      tr.insert(place, place === tr.doc.content.size ? [added, paragraph.create()] : added);
      view.dispatch(tr.setSelection(Selection.near(tr.doc.resolve(place + 1), 1)));
      // The notes are in their new place by now, and may have moved the cursor.
      view.dispatch(view.state.tr.scrollIntoView());
      editor.focus();
      if (after) status(`The section break is below this ${after}.`);
    }

    // The menu command removes the selected break, or the one that ends the
    // section the cursor is in, or in the last section the one before it.
    function removeAt(pos) {
      const { state, view } = editor;
      const { doc, selection } = state, breaks = breaksOf(doc);
      if (pos == null) pos = isBreak(selection.node) ? selection.from
        : (breaks.find(b => b.pos >= selection.head) ?? breaks.at(-1))?.pos;
      if (!at(pos)) return status('This document has no section breaks.');
      const index = breaks.findIndex(b => b.pos === pos);
      let notes = false;
      doc.nodesBetween(index ? breaks[index - 1].pos : 0, pos, child => { if (child.type.name === 'endnote') notes = true; return !notes; });
      const tr = closeHistory(state.tr).delete(pos, pos + 1);
      if (selection.node && selection.from === pos) tr.setSelection(Selection.near(tr.doc.resolve(pos), 1));
      view.dispatch(tr);
      status('Section break removed.' + (!notes ? '' : index + 1 < breaks.length
        ? ' Its notes are now listed at the next one.' : ' Its notes are now listed at the end of the document.'));
    }
    remove = pos => { removeAt(pos); };

    return {
      insert,
      remove(pos) { removeAt(pos); editor.focus(); },
      // For one break: the right-click commands of its line.
      restart(pos, kind) {
        const node = at(pos);
        if (node) editor.view.dispatch(closeHistory(editor.state.tr).setNodeAttribute(pos, 'restart', withRestart(node, { [kind]: !restarts(node, kind) })));
        editor.focus();
      },
      // The break whose line a mouse event is on.
      under(event) {
        const dom = event.target.closest?.('.fd-section-line')?.parentElement;
        return dom ? breaksOf(editor.state.doc).find(({ pos }) => editor.view.nodeDOM(pos) === dom) || null : null;
      },
    };
  }
  return { extensions, connect };
}

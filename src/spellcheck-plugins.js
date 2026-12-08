// 1st Draft — the ProseMirror side of Ignore and the quiet recheck
// (spec §4.14). Ported from an earlier editor (IgnoredSpelling.ts and
// QuietRecheck.ts), adapted from TipTap extensions to raw ProseMirror
// plugins fed through stilo's ExtensionSpec.plugins hook.

import { Plugin, PluginKey, TextSelection } from 'prosemirror-state';
import { Decoration, DecorationSet } from 'prosemirror-view';
import { AddMarkStep, RemoveMarkStep, ReplaceStep } from 'prosemirror-transform';
import { defineExtension } from 'stilo-editor';
import { findIgnoredRanges, ignoredForms, NO_IGNORED_FORMS, normalizeIgnoredWord } from './ignored-spelling.js';
import {
  cancelSpellingRecheck, createSpellingFiller, keepCaretOutOfIgnoredWords,
  postponeSpellingRecheck, quietRecheckKey, recheckSpelling, recheckSpellingQuietly, recheckSpellingSoon,
} from './spelling.js';

/**
 * "Ignore" for the spelling checker. Chromium has no way to ignore a word
 * short of adding it to the dictionary. It does leave a word unmarked when
 * the word starts inside an element that has spell checking switched off, so
 * the first letter of every occurrence of an ignored word is wrapped (as a
 * decoration, not as document content) in <span spellcheck="false">. Nothing
 * is saved with the document.
 *
 * Only the first letter, because Chromium runs its background checks only
 * while the caret is at a place where spell checking is on: with the whole
 * word wrapped, they would stop whenever the caret rests inside an ignored
 * word or at its end, which is where it is right after the word is typed.
 * With one letter wrapped, the caret can only be "inside" the wrapper at its
 * two edges, and there the selection is rewritten to name the same place
 * from outside (keepCaretOutOfIgnoredWords in spelling.js).
 *
 * The catch: when a wrapper appears or disappears, or text is typed against
 * one, ProseMirror rewrites the text nodes beside it, and Chromium drops
 * every spelling underline in a text node that is rewritten. Chromium puts
 * them back by itself only when the change was typed and the paragraph is
 * short. In every other case the editor asks for a full recheck
 * (spelling.js): at once after Ignore, and once editing has paused after
 * anything else.
 */

export const ignoredSpellingKey = new PluginKey('ignoredSpelling');

// Chromium rechecks a paragraph of up to 1,024 characters around typed text;
// in a longer one only the part near the cursor.
const SELF_HEALING_BLOCK = 900;
// Above this many changed blocks (new content, a large paste) start afresh.
const REBUILD_ABOVE = 50;

const ATTRIBUTES = { spellcheck: 'false', 'data-ignored-spelling': '' };
const COMBINING_MARK = /\p{M}/u;

/** The text of a block, one character per document position inside it. */
function blockText(block) {
  let text = '';
  block.forEach((child) => { text += child.isText ? child.text : '￼'.repeat(child.nodeSize); });
  return text;
}

/** The first letter of each ignored word in a block (with its combining marks): what gets wrapped. */
function wrapperRanges(block, pos, forms) {
  const text = blockText(block);
  return findIgnoredRanges(text, forms).map(([from, to]) => {
    let end = from + ((text.codePointAt(from) ?? 0) > 0xFFFF ? 2 : 1);
    while (end < to && COMBINING_MARK.test(text.charAt(end))) end++;
    return [pos + 1 + from, pos + 1 + Math.min(end, to)];
  });
}

function buildAll(doc, forms) {
  if (forms === NO_IGNORED_FORMS) return DecorationSet.empty;
  const decorations = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    for (const [from, to] of wrapperRanges(node, pos, forms)) decorations.push(Decoration.inline(from, to, ATTRIBUTES));
    return false;
  });
  return decorations.length ? DecorationSet.create(doc, decorations) : DecorationSet.empty;
}

/** The ranges of the new document that a transaction changed. */
function changedRanges(tr) {
  const ranges = [];
  tr.mapping.maps.forEach((map, index) => {
    const rest = tr.mapping.slice(index + 1);
    map.forEach((_oldStart, _oldEnd, newStart, newEnd) => { ranges.push([rest.map(newStart, -1), rest.map(newEnd, 1)]); });
  });
  return ranges;
}

function updateForEdit(tr, state) {
  const doc = tr.doc;
  const ranges = changedRanges(tr);
  let decorations = state.decorations.map(tr.mapping, doc);
  // The text blocks that the changes reach, including the ones next to a
  // change (blocks that were joined or split).
  const blocks = new Map();
  for (const [from, to] of ranges) {
    doc.nodesBetween(Math.max(0, from - 1), Math.min(doc.content.size, to + 1), (node, pos) => {
      if (blocks.size > REBUILD_ABOVE) return false;
      if (!node.isTextblock) return true;
      blocks.set(pos, node);
      return false;
    });
    if (blocks.size > REBUILD_ABOVE) break;
  }
  if (blocks.size > REBUILD_ABOVE) {
    const rebuilt = buildAll(doc, state.forms);
    if (rebuilt === DecorationSet.empty && state.decorations === DecorationSet.empty) return state;
    return { ...state, decorations: rebuilt, revision: state.revision + 1, cause: 'edit', longestBlock: Infinity };
  }
  let disturbed = false;
  let longestBlock = 0;
  for (const [pos, block] of blocks) {
    const end = pos + block.nodeSize;
    const existing = decorations.find(pos, end).sort((a, b) => a.from - b.from);
    const fresh = wrapperRanges(block, pos, state.forms);
    const same = existing.length === fresh.length && existing.every((decoration, index) => decoration.from === fresh[index][0] && decoration.to === fresh[index][1]);
    if (!same) decorations = decorations.remove(existing).add(doc, fresh.map(([from, to]) => Decoration.inline(from, to, ATTRIBUTES)));
    // A wrapper appeared or went, or the edit is right beside one: the text
    // nodes next to it are rewritten.
    if (!same || ranges.some(([from, to]) => existing.some((decoration) => decoration.from <= to + 1 && decoration.to >= from - 1))) {
      disturbed = true;
      longestBlock = Math.max(longestBlock, block.content.size);
    }
  }
  if (disturbed) return { ...state, decorations, revision: state.revision + 1, cause: 'edit', longestBlock };
  return decorations === state.decorations ? state : { ...state, decorations };
}

// The words ignored in this window: the saved list every window shares, with
// any chosen since.
let ignoredNow = new Set();

function ignoredSpellingPlugin() {
  return new Plugin({
    key: ignoredSpellingKey,
    state: {
      // A document that is opened or restored starts a new editor state.
      // It starts with the words already ignored (3.11.0: the list is kept
      // from one session to the next), marked in the new text.
      init: (_config, editorState) => {
        const forms = ignoredForms(ignoredNow);
        return { words: ignoredNow, forms, decorations: buildAll(editorState.doc, forms), revision: 0, cause: 'edit', longestBlock: 0 };
      },
      apply: (tr, state, _oldState, newState) => {
        const meta = tr.getMeta(ignoredSpellingKey);
        if (meta?.words && meta.words !== state.words) {
          const forms = ignoredForms(meta.words);
          return { ...state, words: meta.words, forms, decorations: buildAll(newState.doc, forms), revision: state.revision + 1, cause: 'ignore', longestBlock: 0 };
        }
        // Nothing is ignored in most documents: no work at all.
        if (!tr.docChanged || state.words.size === 0) return state;
        return updateForEdit(tr, state);
      },
    },
    props: {
      decorations: (editorState) => ignoredSpellingKey.getState(editorState)?.decorations,
    },
    view: (editorView) => {
      // True while the browser itself is applying typed input: from its
      // "beforeinput" event until the end of that task, which includes
      // ProseMirror reading the change.
      let typed = false;
      const typing = () => {
        typed = true;
        window.setTimeout(() => { typed = false; }, 0);
      };
      editorView.dom.addEventListener('beforeinput', typing, true);
      // Wherever the selection goes while words are ignored, it must not
      // end inside a wrapper.
      const caretMoved = () => {
        if (ignoredSpellingKey.getState(editorView.state)?.decorations !== DecorationSet.empty) keepCaretOutOfIgnoredWords(editorView.dom);
      };
      document.addEventListener('selectionchange', caretMoved);
      return {
        update: (view, previousState) => {
          const previous = ignoredSpellingKey.getState(previousState);
          const current = ignoredSpellingKey.getState(view.state);
          if (!previous || !current) return;
          // ProseMirror has just put the selection back in its own way.
          caretMoved();
          if (current.revision === previous.revision) {
            // Still editing: a recheck that is waiting keeps waiting.
            if (view.state.doc !== previousState.doc) postponeSpellingRecheck(view.dom);
            return;
          }
          if (current.cause === 'ignore') recheckSpelling(view.dom);
          // Typed into a short paragraph: Chromium rechecks it by itself.
          else if (!typed || current.longestBlock > SELF_HEALING_BLOCK) recheckSpellingSoon(view.dom);
          else postponeSpellingRecheck(view.dom);
        },
        destroy: () => {
          editorView.dom.removeEventListener('beforeinput', typing, true);
          document.removeEventListener('selectionchange', caretMoved);
          cancelSpellingRecheck(editorView.dom);
        },
      };
    },
  });
}

/**
 * The Ignore action (spec §4.14.3): add a word and rebuild. Returns the form
 * the word is kept under, for the list that every window and session shares
 * (3.11.0), or '' when there is nothing to add.
 */
export function ignoreSpellingWord(view, word) {
  const state = ignoredSpellingKey.getState(view.state);
  const current = state?.words ?? new Set();
  const normalized = normalizeIgnoredWord(word || '');
  if (!normalized || normalized.length > 100 || /\s/.test(normalized)) return '';
  if (current.has(normalized)) return normalized;
  const next = new Set(current);
  next.add(normalized);
  ignoredNow = next;
  view.dispatch(view.state.tr.setMeta(ignoredSpellingKey, { words: next }));
  return normalized;
}

/** The whole list, as saved: at startup, and when another window or Settings changes it. */
export function setIgnoredSpellingWords(view, words) {
  const current = ignoredSpellingKey.getState(view.state)?.words ?? new Set();
  const next = new Set((Array.isArray(words) ? words : []).map(word => normalizeIgnoredWord(String(word))).filter(Boolean));
  if (next.size === current.size && [...next].every(word => current.has(word))) return;
  ignoredNow = next;
  view.dispatch(view.state.tr.setMeta(ignoredSpellingKey, { words: next }));
}

/** Test/debug handle: the words ignored in this window's session. */
export function ignoredSpellingWords(view) {
  return [...(ignoredSpellingKey.getState(view.state)?.words ?? [])];
}

// ---------------------------------------------------------------------------
// QuietRecheck: red lines after changes that are not typed.
//
// Typing goes into the page's text directly, and Chromium keeps its spelling
// marks around it. Formatting a word, Undo and Redo, splitting or joining
// paragraphs and the like make ProseMirror build pieces of the paragraph
// anew, and new text has no marks. Chromium rechecks only around the caret,
// so in a long paragraph the red lines farther away were gone until the next
// whole-document check. This plugin asks for that check (the quiet one of
// spelling.js) after every such change, and keeps the invisible filler that
// the quiet check works with at the end of the editor element.
// ---------------------------------------------------------------------------

/** Plain typing and deleting inside one paragraph leave the marks alone; everything else may not. */
function rebuildsText(transaction) {
  if (!transaction.docChanged) return false;
  if (transaction.getMeta('history$')) return true;
  return transaction.steps.some((step, index) => {
    if (step instanceof AddMarkStep || step instanceof RemoveMarkStep) return true;
    if (!(step instanceof ReplaceStep)) return true;
    const { from, to, slice } = step;
    if (slice.openStart > 0 || slice.openEnd > 0) return true;
    let blocks = false;
    slice.content.forEach((node) => { if (!node.isInline) blocks = true; });
    if (blocks) return true;
    const before = transaction.docs[index];
    const start = before.resolve(from);
    return !start.parent.isTextblock || !start.sameParent(before.resolve(to));
  });
}

function quietRecheckPlugin() {
  let shown = null;
  return new Plugin({
    key: quietRecheckKey,
    state: {
      // Whether the filler currently holds its long text. Toggled by the
      // meta dispatched from recheckSpellingQuietly (spelling.js); the
      // widget key changes with it so ProseMirror re-renders the filler
      // itself instead of the DOM being changed behind its back.
      init: () => ({ long: false }),
      apply: (tr, value) => (tr.getMeta(quietRecheckKey)?.toggle ? { long: !value.long } : value),
    },
    props: {
      decorations(state) {
        const long = quietRecheckKey.getState(state)?.long ?? false;
        return DecorationSet.create(state.doc, [
          Decoration.widget(state.doc.content.size, () => createSpellingFiller(long), {
            side: 1,
            key: long ? 'spelling-filler-long' : 'spelling-filler',
            ignoreSelection: true,
          }),
        ]);
      },
    },
    view(view) {
      shown = view;
      return { destroy() { if (shown === view) shown = null; } };
    },
    appendTransaction(transactions) {
      if (shown && transactions.some(rebuildsText)) recheckSpellingQuietly(shown);
      return null;
    },
  });
}

/**
 * Re-sync a dangling DOM selection. When a command replaces the DOM node
 * that holds the caret without changing the document selection (e.g.
 * toggling a paragraph into a code block keeps the same cursor position, so
 * the mapped selection keeps object identity and ProseMirror skips the DOM
 * sync), the browser is left with a selection anchored in a removed node.
 * Chromium re-bases it lazily — for a code block, to the <pre> element —
 * and the next keystroke then lands OUTSIDE the contentDOM, which
 * ProseMirror cannot parse and discards: typed characters vanish (observed
 * with the quiet recheck's frame pump running). The repair: when the DOM
 * selection's anchor is no longer inside the editor, hand ProseMirror a
 * fresh selection object at the same place so it re-renders the caret.
 */
function selectionRepairPlugin() {
  return new Plugin({
    key: new PluginKey('selectionRepair'),
    view(view) {
      // If the collapsed DOM caret is missing, dangling (its node was
      // removed), or sitting on an element where ProseMirror would not put
      // it (e.g. <pre> instead of inside its <code>), move it to the spot
      // ProseMirror considers current. A text-node caret inside the editor
      // is always left alone: equivalent spots have different DOM
      // representations, and ProseMirror reads either correctly.
      const repair = () => {
        if (view.composing || view.input.mouseSelecting) return;
        const domSelection = document.getSelection();
        if (!domSelection?.isCollapsed) return;
        const anchor = domSelection.anchorNode;
        if (!anchor) return;
        const sel = view.state.selection;
        if (!(sel instanceof TextSelection) || !sel.empty) return;
        const inside = view.dom.contains(anchor);
        if (!inside && anchor.isConnected) return; // find bar or elsewhere — not ours
        if (inside && anchor.nodeType !== 1) return; // text-node caret: fine
        const expected = view.domAtPos(sel.from);
        if (inside && anchor === expected.node && domSelection.anchorOffset === expected.offset) return;
        domSelection.setBaseAndExtent(expected.node, expected.offset, expected.node, expected.offset);
      };
      // The caret can be left pointing at a node ProseMirror is replacing
      // (e.g. the paragraph a code block toggle just swapped out): the doc
      // selection keeps object identity, ProseMirror skips its DOM sync, and
      // Chromium re-bases the caret onto the wrapper element — the <pre>,
      // not its <code>. The Selection API then reports the right place, but
      // Chromium's editing layer has already locked the next insertion to
      // the wrapper, where the text is schema-invalid; ProseMirror reads it
      // as a foreign mutation, re-renders, and the typed characters vanish.
      // The only trustworthy signal is the beforeinput target range, which
      // names the actual insertion container. An element target is valid
      // only when it is the content element of a textblock (an empty
      // paragraph); anything else (pre, blockquote, list item, cell…) gets
      // redirected through ProseMirror, which inserts at the doc selection.
      const onBeforeInput = (event) => {
        if (view.composing) return;
        if (event.inputType !== 'insertText' && event.inputType !== 'deleteContentBackward' && event.inputType !== 'deleteContentForward') return;
        const range = event.getTargetRanges?.()[0];
        if (!range) return;
        const container = range.startContainer;
        if (container.nodeType !== 1) return; // text-node target: fine
        const desc = container.pmViewDesc;
        if (!desc) return; // not ProseMirror-rendered: not our problem
        if (desc.contentDOM === container && desc.node?.isTextblock) return; // e.g. empty paragraph
        event.preventDefault();
        const { selection } = view.state;
        if (event.inputType === 'insertText') {
          view.dispatch(view.state.tr.insertText(event.data ?? '', selection.from, selection.to));
        } else {
          view.dispatch(view.state.tr.deleteSelection());
        }
      };
      view.dom.addEventListener('beforeinput', onBeforeInput, true);
      return {
        update: repair, // covers caret placement by mouse and menu commands
        destroy() { view.dom.removeEventListener('beforeinput', onBeforeInput, true); },
      };
    },
  });
}

export const SpellcheckExtension = defineExtension({
  name: 'spellcheckSupport',
  plugins: () => [ignoredSpellingPlugin(), quietRecheckPlugin(), selectionRepairPlugin()],
});

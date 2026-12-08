import { defineExtension } from 'stilo-editor';
import { Plugin } from 'prosemirror-state';
import { isHistoryTransaction } from 'prosemirror-history';
import { commentsOf } from './comments.js';
import { getNotes } from './endnote-model.js';
import { kindOf } from './note-labels.js';

// Check the actual edit before it enters the document or its undo history.
// This also covers native Cut, paste, forward Delete and typing over a selection.
export const reviewRemoval = defineExtension({
  name: 'reviewRemoval',
  plugins: () => [new Plugin({
    filterTransaction(tr, state) {
      if (!tr.docChanged || !tr.mapping.maps.length || isHistoryTransaction(tr) ||
          tr.getMeta('appendedTransaction')) return true;

      const notes = getNotes(state);
      const comments = commentsOf(state.doc);
      if (!notes.length && !comments.length) return true;

      const removedNotes = new Map();
      for (const {pos, node} of notes) {
        const next = tr.mapping.map(pos, 1);
        if (tr.doc.nodeAt(next)?.attrs.key !== node.attrs.key) {
          removedNotes.set(node.attrs.key, kindOf(node.attrs));
        }
      }
      // A drag or list conversion can move a reference intact across a range.
      if (removedNotes.size) {
        tr.doc.descendants(node => {
          if (node.type.name === 'endnote') removedNotes.delete(node.attrs.key);
        });
      }
      const counts = {footnote: 0, endnote: 0, comment: 0};
      for (const kind of removedNotes.values()) counts[kind]++;

      const cut = tr.getMeta('uiEvent') === 'cut' && !state.selection.empty;
      for (const entry of comments) {
        if (entry.orphan) continue;
        const from = tr.mapping.mapResult(entry.from, 1);
        const to = tr.mapping.mapResult(entry.to, -1);
        const cutAnchor = cut && entry.from >= state.selection.from && entry.to <= state.selection.to;
        const lostAnchor = entry.from === entry.to
          ? from.deletedAcross
          : from.pos >= to.pos && (from.deleted || to.deleted);
        if (cutAnchor || lostAnchor) counts.comment++;
      }

      if (!counts.footnote && !counts.endnote && !counts.comment) return true;
      return window.firstDraft?.confirmReviewRemoval(counts) ??
        window.confirm('This edit will remove notes or comments from the passage. Continue?');
    },
  })],
})();

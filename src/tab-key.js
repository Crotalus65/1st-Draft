// Tab in the manuscript (3.5.5). In a list it indents the item and in a table
// it moves to the next cell, as before; anywhere else it types a tab
// character, which ODT and Word keep as a real tab. Shift+Tab outdents a list
// item, or removes a tab just before the cursor. Either way the key stays in
// the text, so it never moves the focus to buttons or note markers.
import { defineExtension } from 'stilo-editor';

function inside(state, ...names) {
  const { $from } = state.selection;
  for (let d = $from.depth; d > 0; d--) if (names.includes($from.node(d).type.name)) return true;
  return false;
}

export const tabKeyExtension = defineExtension({
  name: 'fdTabKey',
  keymap: ({ editor }) => ({
    Tab: () => {
      const { state } = editor;
      if (inside(state, 'tableCell', 'tableHeader')) { editor.commands.goToNextCell(); return true; }
      if (inside(state, 'listItem')) { editor.commands.sinkListItem(); return true; }
      if (!editor.isEditable || !state.selection.$from.parent.isTextblock) return true;
      editor.view.dispatch(state.tr.insertText('\t').scrollIntoView());
      return true;
    },
    'Shift-Tab': () => {
      const { state } = editor;
      if (inside(state, 'tableCell', 'tableHeader')) { editor.commands.goToPreviousCell(); return true; }
      if (inside(state, 'listItem')) { editor.commands.liftListItem(); return true; }
      const { $from, empty } = state.selection;
      if (editor.isEditable && empty && $from.parent.isTextblock && $from.parentOffset > 0 &&
          $from.parent.textBetween($from.parentOffset - 1, $from.parentOffset) === '\t')
        editor.view.dispatch(state.tr.delete($from.pos - 1, $from.pos));
      return true;
    },
  }),
});

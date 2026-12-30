// 1st Draft — right-click context menu template (spec §4.6.5, §4.9.4).
// A pure function with no Electron imports so the verification suite can
// assert the template shape directly; main.js wires the clicks.
//
// Order: spelling suggestions, separator, Bold, Italic, separator, Paragraph… /
// Edit Style… / Clone Formatting / Update Style to Match / New Style from
// Paragraph…, separator,
// Cut / Copy / Paste. Select All is Ctrl+A only (3.3.0). The Bold/Italic
// accelerators are hints only (registerAccelerator: false) so stilo's own
// keymap stays the single handler — no double-toggle.
// The line of a section break has only its own commands (1.3.0).

const listChoices = require('../shared/list-choices.js');

function buildContextMenuTemplate(params, actions) {
  const template = [];
  if (params.list?.kind === 'sectionBreak') {
    const restart = (kind, name) => ({ label: `Restart ${name} After This Break`, type: 'checkbox', checked: params.list[kind],
      click: () => actions.command({ action: 'section:restart', kind }) });
    return [
      restart('footnote', 'Footnotes'),
      restart('endnote', 'Endnotes'),
      { type: 'separator' },
      { label: 'Remove Section Break', click: () => actions.command('section:remove-here') },
    ];
  }
  if (params.misspelledWord) {
    const suggestions = params.dictionarySuggestions || [];
    for (const suggestion of suggestions.slice(0, 5)) {
      template.push({ label: suggestion, click: () => actions.replaceMisspelling(suggestion) });
    }
    if (suggestions.length === 0) {
      template.push({ label: 'No spelling suggestions', enabled: false });
    }
    template.push({ type: 'separator' });
    // §4.14.3: Ignore leaves every occurrence of the word alone. From 3.11.0
    // the word is kept (Settings → Spelling lists them) and is ignored in
    // every window; it was for one window and one session. There is still no
    // custom dictionary, so no "Add to Dictionary".
    template.push({ label: 'Ignore', click: () => actions.ignoreWord(params.misspelledWord) });
    template.push({ type: 'separator' });
  }
  if (params.isEditable) {
    template.push(
      { label: 'Bold', accelerator: 'CmdOrCtrl+B', registerAccelerator: false, click: () => actions.command('format:bold') },
      { label: 'Italic', accelerator: 'CmdOrCtrl+I', registerAccelerator: false, click: () => actions.command('format:italic') },
      { type: 'separator' },
      { label: 'Paragraph…', click: () => actions.command('paragraph:format') },
      { label: 'Edit Style…', click: () => actions.command('paragraph:editStyle') },
      { label: 'Clone Formatting', click: () => actions.command('format:clone') },
      { label: 'Update Style to Match', click: () => actions.command('paragraph:updateStyle') },
      { label: 'New Style from Paragraph…', click: () => actions.command('paragraph:newStyle') },
      { type: 'separator' },
      ...(params.list && Object.hasOwn(listChoices, params.list.kind) ? [{
        label: params.list.kind === 'orderedList' ? 'Numbering Style' : 'Bullet Style',
        submenu: listChoices[params.list.kind].map(([value, label]) => ({
          label, type: 'checkbox', checked: value === params.list.value,
          click: () => actions.command({ action: 'list:style', kind: params.list.kind, value }),
        })),
      }, { type: 'separator' }] : []),
      { label: 'Cut', role: 'cut', enabled: params.editFlags.canCut },
      { label: 'Copy', role: 'copy', enabled: params.editFlags.canCopy },
      { label: 'Paste', role: 'paste', enabled: params.editFlags.canPaste },
    );
  } else if (params.selectionText) {
    template.push({ label: 'Copy', role: 'copy' });
  }
  return template;
}

module.exports = { buildContextMenuTemplate };

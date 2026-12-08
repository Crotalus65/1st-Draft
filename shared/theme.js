// Each theme owns two complete screen palettes. The same catalog supplies
// the editor labels, color defaults, file validation, and CSS variable names.
const groups = {
  'Writing area': [
    ['paper', 'Drafting surface', '#ffffff', '#202426'],
    ['surround', 'Space around the text', '#ffffff', '#202426'],
    ['ink', 'Default text', '#000000', '#ffffff'],
    ['caret', 'Insertion cursor', '#202825', '#e7f0eb'],
    ['drop', 'Drag insertion line', '#246348', '#95d9b2'],
    ['selection', 'Selection background', '#facc1566', '#facc1566'],
    ['selection-text', 'Selected text', '#18201b', '#ffffff'],
    ['spelling', 'Spelling underline', '#d93025', '#ff827e'],
  ],
  'Find and Replace': [
    ['find-current', 'Current match', '#ffb347', '#9e6a03'],
    ['find-other', 'Other matches', '#fff1a8', '#bb800966'],
    ['find-panel', 'Panel', '#f3f6f4', '#292f31'],
    ['find-field', 'Fields', '#ffffff', '#303738'],
    ['find-text', 'Field text', '#283c35', '#dde7e2'],
    ['find-button', 'Buttons', '#e6eee8', '#38423f'],
    ['find-button-text', 'Button labels and icons', '#283c35', '#dde7e2'],
    ['find-count', 'Result count', '#59636e', '#b8c4bd'],
  ],
  'Links and document details': [
    ['link', 'Hyperlink text', '#1556a0', '#86bafa'],
    ['link-line', 'Hyperlink underline', '#1556a0', '#86bafa'],
    ['rule', 'Horizontal rule', '#d1d9e0', '#53605a'],
    ['quote', 'Quotation bar', '#d1d9e0', '#64766d'],
    ['marker', 'Bullets and numbers', '#263b31', '#dbe6df'],
    ['task-box', 'Task checkbox', '#327452', '#95d9b2'],
    ['task-check', 'Task checkmark', '#ffffff', '#18221d'],
    ['task-done', 'Completed task text', '#59636e', '#a6b5ac'],
    ['code', 'Code background', '#eef1f4', '#313a40'],
  ],
  'Tables and images': [
    ['table-line', 'Table grid lines', '#d1d9e0', '#53605a'],
    ['table-head', 'Header cells', '#f6f8fa', '#2c3634'],
    ['table-cell', 'Body cells', '#ffffff00', '#20242600'],
    ['table-selection', 'Selected cells', '#0969da26', '#388bfd48'],
    ['table-control', 'Row and column controls', '#f4f7f5', '#303b36'],
    ['table-control-ink', 'Control icons and resize guides', '#3c6552', '#acd9bf'],
    ['image-outline', 'Selected image outline', '#5998ce', '#8dc8f7'],
    ['image-handle', 'Image resize handles', '#24382e', '#d5e5da'],
    ['image-caption', 'Image captions', '#59636e', '#aebcb4'],
  ],
  'Comments': [
    ['comment-line', 'Passage underline', '#b28b32', '#dbb85a'],
    ['comment-point', 'Cursor marker', '#896816', '#e7c972'],
    ['comment-text', 'Comment text', '#24382c', '#e4ece7'],
    ['comment-quote', 'Quoted passage border', '#91af98', '#759982'],
    ['comment-quote-text', 'Quoted passage text', '#506856', '#c1cfc5'],
    ['comment-byline', 'Author and date', '#536759', '#b5c5bb'],
    ['comment-heading', 'Popup heading', '#246348', '#95d9b2'],
    ['comment-border', 'Popup border', '#afc1b3', '#5a6c60'],
    ['comment-done', 'Done button', '#246348', '#95d9b2'],
    ['comment-done-text', 'Done lettering', '#ffffff', '#18221d'],
  ],
  // The side panel's own boxes. Its Done buttons are under Comments,
  // Footnotes and Endnotes.
  'Side panel': [
    ['comment-sidebar', 'Panel background', '#f7f9f6', '#252b2b'],
    ['comment-card', 'Boxes (cards)', '#ffffff', '#303738'],
    ['panel-text', 'Box text and icons', '#24382c', '#e4ece7'],
    ['panel-card-border', 'Box borders', '#cbd6ce', '#56635d'],
    ['panel-linked', 'Linked or edited box outline', '#b28b32', '#dbb85a'],
    ['panel-current', 'Current heading, lit button', '#dfede3', '#385141'],
    ['panel-tab', 'Selected view tab, lit icon', '#246348', '#95d9b2'],
  ],
  'Footnotes': [
    ['foot-heading', 'Popup heading', '#a32f3b', '#ffa4aa'],
    ['foot-border', 'Popup border', '#c98c92', '#9e7076'],
    ['foot-done', 'Done button', '#a32f3b', '#ffa4aa'],
    ['foot-done-text', 'Done lettering', '#ffffff', '#30181b'],
    ['foot-ref', 'Superscript reference', '#236348', '#96dcba'],
    ['foot-number', 'Note number', '#283c35', '#dce8e0'],
    ['foot-line', 'Separator line', '#bec9c1', '#53605a'],
    ['foot-back', 'Back to text link', '#236348', '#96dcba'],
  ],
  'Endnotes': [
    ['end-heading', 'Popup heading', '#683d95', '#d4acf8'],
    ['end-border', 'Popup border', '#bb9fcf', '#9178a5'],
    ['end-done', 'Done button', '#683d95', '#d4acf8'],
    ['end-done-text', 'Done lettering', '#ffffff', '#261a30'],
    ['end-ref', 'Superscript reference', '#236348', '#96dcba'],
    ['end-number', 'Note number', '#283c35', '#dce8e0'],
    ['end-line', 'Separator line', '#bec9c1', '#53605a'],
    ['end-back', 'Back to text link', '#236348', '#96dcba'],
  ],
  'Title bar': [
    ['title-bar', 'Active background', '#335b4e', '#243d35'],
    ['title-text', 'Active document title', '#ffffff', '#ecf3eb'],
    ['title-symbol', 'Active window buttons', '#ffffff', '#e2efe8'],
    ['title-inactive', 'Inactive background', '#e2e8e4', '#292f2d'],
    ['title-inactive-text', 'Inactive document title', '#45574e', '#bac8bf'],
    ['title-inactive-symbol', 'Inactive window buttons', '#45574e', '#bac8bf'],
  ],
  'Menu bar': [
    ['menubar', 'Bar background', '#f3f6f4', '#252c2a'],
    ['menubar-text', 'Menu names', '#253a30', '#dce8e0'],
    ['menubar-active', 'Hovered or open menu', '#d9e8de', '#385345'],
    ['menubar-active-text', 'Hovered or open menu text', '#193d26', '#f1fff5'],
    ['menubar-border', 'Bottom divider', '#c9d6cf', '#45574f'],
  ],
  'Toolbar': [
    ['toolbar', 'Bar background', '#f9fbfd', '#202728'],
    ['toolbar-icon', 'Icons', '#283c35', '#dde7e2'],
    ['toolbar-label', 'Labels', '#283c35', '#dde7e2'],
    ['toolbar-arrow', 'Dropdown arrows', '#43594f', '#bfcdc5'],
    ['toolbar-divider', 'Group dividers', '#dce3e0', '#41494a'],
    ['toolbar-active', 'Active formatting fill', '#dcece3', '#354d42'],
    ['toolbar-active-icon', 'Active formatting icon', '#185c42', '#a6e9bf'],
  ],
  'Status bar and zoom': [
    ['status', 'Bar background', '#fafafa', '#262c2e'],
    ['status-border', 'Top border', '#dddddd', '#41494a'],
    ['status-count', 'Word count', '#555555', '#c4cdca'],
    ['status-message', 'Temporary messages', '#435c4d', '#c4dfce'],
    ['status-divider', 'Divider', '#a1a6a3', '#7b8882'],
    ['zoom-text', 'Zoom lettering and arrows', '#47544c', '#c4cdca'],
    ['zoom-fill', 'Zoom button fill', '#ffffff', '#303738'],
    ['zoom-border', 'Zoom button outline', '#c9d1cb', '#53615a'],
  ],
  'Dropdowns and pickers': [
    ['menu', 'Menu background', '#f6f8f7', '#293130'],
    ['menu-text', 'Option text', '#263d32', '#dde7e2'],
    ['menu-selected', 'Selected row', '#dfede3', '#324a3b'],
    ['menu-highlight-text', 'Highlighted command text', '#173323', '#f1fff5'],
    ['menu-disabled', 'Disabled commands', '#657269', '#a3b0a8'],
    ['menu-shortcut', 'Keyboard shortcuts', '#506159', '#b3c7bb'],
    ['menu-check', 'Checkmarks', '#246348', '#95d9b2'],
    ['menu-heading', 'Section headings', '#52685a', '#acbfb2'],
    ['menu-separator', 'Separators', '#cdd8d0', '#49574d'],
    ['picker-grid', 'Table picker grid', '#dce5df', '#435048'],
    ['picker-grid-active', 'Selected grid squares', '#85b69b', '#85af95'],
    ['swatch-border', 'Swatch outlines', '#829587', '#83978a'],
  ],
  'Dialogs and popups': [
    ['dialog', 'Panel background', '#ffffff', '#292f31'],
    ['dialog-header', 'Header background', '#f5f8f5', '#242b2a'],
    ['dialog-footer', 'Footer background', '#f6f8f5', '#252b2b'],
    ['dialog-ink', 'Panel text', '#25372e', '#e4ece7'],
    ['dialog-title', 'Headings', '#20362a', '#edf4f0'],
    ['dialog-muted', 'Secondary text', '#52665a', '#b5c5bb'],
    ['dialog-border', 'Borders', '#cbd6ce', '#56635d'],
    ['shadow', 'Shadows', '#19302338', '#00000070'],
    ['backdrop', 'Window dimming', '#1a272047', '#00000091'],
  ],
  'Buttons and fields': [
    ['button', 'Button fill', '#ffffff', '#303738'],
    ['button-ink', 'Button lettering', '#293d31', '#e1e9e4'],
    ['button-border', 'Button borders', '#bfcbc2', '#58675f'],
    ['accent', 'Primary button', '#246348', '#95d9b2'],
    ['accent-ink', 'Primary button lettering', '#ffffff', '#18221d'],
    ['field', 'Field fill', '#ffffff', '#303738'],
    ['field-text', 'Field text', '#25372e', '#e4ece7'],
    ['field-border', 'Field borders', '#b9c6bd', '#58675f'],
    ['placeholder', 'Placeholder text', '#627267', '#a5b5aa'],
    ['error', 'Errors', '#ae3232', '#ffa0a6'],
    ['focus', 'Keyboard focus outline', '#236b50', '#91d8b0'],
    ['hover', 'Hover fill', '#eaf2ed', '#35423c'],
    ['pressed', 'Pressed fill', '#d4e6db', '#435c4e'],
    ['selected', 'Selected controls', '#dfede3', '#385141'],
    ['disabled', 'Disabled text and icons', '#909a94', '#84908a'],
  ],
  'Scrollbars': [
    ['scroll-track', 'Track', '#f1f4f2', '#242a2b'],
    ['scroll-thumb', 'Thumb', '#b5c1b9', '#5a6761'],
    ['scroll-hover', 'Thumb on hover', '#839489', '#84938a'],
  ],
};

const rows = Object.values(groups).flat();
// Colors added after themes were first saved take their look from the color
// that used to paint the same thing, unless the theme names them itself.
const successors = {
  'panel-text': 'comment-text', 'panel-card-border': 'dialog-border', 'panel-linked': 'comment-line',
  'panel-current': 'selected', 'panel-tab': 'accent',
};
const defaults = Object.fromEntries(['light', 'dark'].map((mode, i) =>
  [mode, Object.fromEntries(rows.map(row => [row[0], row[i + 2]]))]));
function cleanColor(value) {
  if (typeof value !== 'string' || !/^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(value)) return null;
  const hex = value.slice(1).toLowerCase();
  return '#' + (hex.length <= 4 ? [...hex].map(c => c + c).join('') : hex);
}
// Older presets acquired their own window colors from the closest existing
// swatches. Never replace a color explicitly chosen by the author.
const inherited = {
  'title-bar':'status', 'title-text':'status-count', 'title-symbol':'status-count',
  'title-inactive':'toolbar', 'title-inactive-text':'toolbar-label', 'title-inactive-symbol':'toolbar-icon',
  'menubar':'toolbar', 'menubar-text':'toolbar-label', 'menubar-active':'toolbar-active',
  'menubar-active-text':'toolbar-active-icon', 'menubar-border':'toolbar-divider',
  'menu-highlight-text':'menu-text', 'menu-disabled':'disabled', 'menu-shortcut':'menu-heading',
};
// Palette entries that earlier versions had and this one no longer uses.
const retired = new Set(['comment-resolved']);
function validateTheme(theme) {
  if (!theme || theme.format !== '1st Draft Theme' || ![1, 2].includes(theme.version))
    throw Error('Choose a 1st Draft theme file (version 1 or 2).');
  const palettes = {};
  for (const mode of ['light', 'dark']) {
    const colors = theme.palettes?.[mode];
    if (!colors || typeof colors !== 'object' || Array.isArray(colors)) throw Error('The theme needs both a light and a dark palette.');
    palettes[mode] = { ...defaults[mode] };
    for (const [key, value] of Object.entries(colors)) {
      if (retired.has(key)) continue;
      const color = cleanColor(value);
      if (!Object.hasOwn(defaults[mode], key) || !color) throw Error('Invalid ' + mode + ' palette entry: ' + key);
      palettes[mode][key] = color;
    }
    for (const [key, source] of Object.entries(successors))
      if (!Object.hasOwn(colors, key)) palettes[mode][key] = palettes[mode][source];
    if (theme.version === 1) {
      for (const [key, source] of Object.entries(inherited))
        if (!Object.hasOwn(colors, key)) palettes[mode][key] = palettes[mode][source];
    }
  }
  return { format: '1st Draft Theme', version: 2, palettes };
}
function defaultTheme() {
  return validateTheme({format: '1st Draft Theme', version: 2, palettes: { light: {}, dark: {} }});
}
module.exports = { groups, defaults, cleanColor, validateTheme, defaultTheme };

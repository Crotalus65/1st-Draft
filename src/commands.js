// The one list of commands behind the toolbar, the Control Panel and the
// Customize Toolbar dialog (3.7.0). renderer.js builds the working buttons
// from these ids (commandItem), so a command behaves the same wherever it
// sits. A toolbar layout is a list of ids, with '|' for a separator.

export const SEPARATOR = '|';

// What the customizer shows for each command, in the side panel's groups.
// Font and Font size head Text, and Style heads Paragraph, where the
// Control Panel has its own menus for them (3.10.0; they were a Format
// group before). Settings and Dark Mode are about the program, not the
// file: they have a group of their own here, and in the Control Panel they
// are the two buttons in the panel's heading (3.11.0; they were in File).
// kind: 'button' (an icon), 'menu' (a menu or box without an icon, drawn
// with a small menu-box marker) or 'iconMenu' (an icon with a ▾ that opens
// a menu or pop-up). glyph: the Fluent icon.
export const COMMAND_GROUPS = [
  { id: 'file', label: 'File', commands: [
    ['newDocument', 'New', 'button', 'document_add'],
    ['open', 'Open', 'button', 'folder_open'],
    ['save', 'Save', 'button', 'save'],
    ['saveAs', 'Save As', 'button', 'save_edit'],
    ['revert', 'Revert to Saved', 'button', 'arrow_reset'],
    ['print', 'Print', 'button', 'print'],
  ] },
  { id: 'edit', label: 'Edit', commands: [
    ['find', 'Find and Replace', 'button', 'search'],
    ['undo', 'Undo', 'button', 'arrow_undo'],
    ['redo', 'Redo', 'button', 'arrow_redo'],
    ['cut', 'Cut', 'button', 'cut'],
    ['copy', 'Copy', 'button', 'copy'],
    ['paste', 'Paste', 'button', 'clipboard_paste'],
  ] },
  { id: 'text', label: 'Text', commands: [
    ['fontFamily', 'Font', 'menu'],
    ['fontSize', 'Font size', 'menu'],
    ['bold', 'Bold', 'button', 'text_bold'],
    ['italic', 'Italic', 'button', 'text_italic'],
    ['underline', 'Underline', 'button', 'text_underline'],
    ['strike', 'Strikethrough', 'button', 'text_strikethrough'],
    ['superscript', 'Superscript', 'button', 'text_superscript'],
    ['subscript', 'Subscript', 'button', 'text_subscript'],
    ['textColor', 'Text color', 'iconMenu', 'text_color'],
    ['highlight', 'Highlight', 'iconMenu', 'highlight'],
    ['characters', 'Special character', 'button', 'omega'],
    ['clearFormatting', 'Clear formatting', 'button', 'text_clear_formatting'],
    ['formatPainter', 'Clone Formatting', 'button', 'paint_brush'],
  ] },
  { id: 'insert', label: 'Insert', commands: [
    ['table', 'Table', 'iconMenu', 'table'],
    ['image', 'Image', 'button', 'image'],
    ['horizontalRule', 'Horizontal line', 'button', 'subtract'],
    ['footnote', 'Insert Footnote', 'button', 'text_footnote'],
    ['endnote', 'Insert Endnote', 'button', 'document_endnote'],
    ['sectionBreak', 'Insert Section Break', 'button', 'document_page_break'],
    ['comment', 'Add Comment', 'button', 'comment_add'],
    ['link', 'Link', 'button', 'link'],
  ] },
  { id: 'paragraph', label: 'Paragraph', commands: [
    ['heading', 'Style', 'menu'],
    ['textAlign', 'Alignment', 'iconMenu', 'text_align_left'],
    ['align-left', 'Align left', 'button', 'text_align_left'],
    ['align-center', 'Center', 'button', 'text_align_center'],
    ['align-right', 'Align right', 'button', 'text_align_right'],
    ['align-justify', 'Justify', 'button', 'text_align_justify'],
    ['lineHeight', 'Line spacing', 'iconMenu', 'text_line_spacing'],
    ['lineHeightLess', 'Less line spacing', 'button', 'arrow_autofit_height_in'],
    ['lineHeightMore', 'More line spacing', 'button', 'arrow_autofit_height'],
    ['bulletList', 'Bulleted list', 'button', 'text_bullet_list_ltr'],
    ['orderedList', 'Numbered list', 'button', 'text_number_list_ltr'],
    ['taskList', 'Checklist', 'button', 'task_list_square_ltr'],
    ['outdent', 'Decrease indent', 'button', 'text_indent_decrease_ltr'],
    ['indent', 'Increase indent', 'button', 'text_indent_increase_ltr'],
  ] },
  { id: 'program', label: 'Program', commands: [
    ['darkMode', 'Dark Mode', 'button', 'dark_theme'],
    ['settings', 'Settings', 'button', 'settings'],
  ] },
].map(group => ({ ...group, commands: group.commands.map(([id, label, kind, glyph]) => ({ id, label, kind, glyph, group: group.id })) }));

const BY_ID = new Map(COMMAND_GROUPS.flatMap(group => group.commands.map(command => [command.id, command])));
export const describe = id => BY_ID.get(id) || null;
export const isCommand = id => BY_ID.has(id);

// The built-in layout used on first launch and by Reset to defaults.
export const DEFAULT_TOOLBAR = [
  'heading', 'fontFamily', 'fontSize', '|',
  'formatPainter', 'clearFormatting', 'bold', 'italic', '|',
  'textColor', 'highlight', '|',
  'textAlign', 'lineHeight', '|',
  'bulletList', 'orderedList', 'link', 'comment', 'table', 'image', 'characters', '|',
  'find',
];

// A layout as saved: known commands only, each once, and no separator at
// either end or next to another.
export function normalizeLayout(list) {
  if (!Array.isArray(list)) return [...DEFAULT_TOOLBAR];
  const out = [], seen = new Set();
  for (const id of list) {
    if (id === SEPARATOR) {
      if (out.length && out[out.length - 1] !== SEPARATOR) out.push(SEPARATOR);
    } else if (typeof id === 'string' && isCommand(id) && !seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  while (out[out.length - 1] === SEPARATOR) out.pop();
  return out;
}
// The toolbar's groups: the layout split at its separators.
export function layoutGroups(list) {
  const groups = [[]];
  for (const id of list) {
    if (id === SEPARATOR) groups.push([]);
    else groups[groups.length - 1].push(id);
  }
  return groups.filter(group => group.length);
}
export const sameLayout = (a, b) => JSON.stringify(normalizeLayout(a)) === JSON.stringify(normalizeLayout(b));

// A saved toolbar (.1stM).
export const TOOLBAR_FILE = '1st Draft toolbar';
export function toolbarFile(list) {
  return JSON.stringify({ format: TOOLBAR_FILE, version: 1, items: normalizeLayout(list) }, null, 2);
}
// The commands of a .1stM file; names this version doesn't know are skipped.
export function readToolbarFile(text) {
  let parsed;
  try { parsed = JSON.parse(String(text).replace(/^﻿/, '')); } catch { throw Error('This file is not a 1st Draft toolbar.'); }
  if (parsed?.format !== TOOLBAR_FILE || !Array.isArray(parsed.items)) throw Error('This file is not a 1st Draft toolbar.');
  const items = normalizeLayout(parsed.items);
  const skipped = parsed.items.filter(id => id !== SEPARATOR && !isCommand(id)).length;
  return { items, skipped };
}

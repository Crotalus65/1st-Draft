// Help (3.11.0). The menu used to be About and held only the version. It
// now opens one dialog with three pages: the user guide (the README that
// ships beside the program), the keyboard shortcuts, about a dozen of which
// were written down nowhere, and the license notices of the bundled
// libraries, which were in the program but could not be read.
import { Marked } from 'marked';
import guide from '../README.md';
import { wireTabs } from './tabs.js';

// Every key here is checked by tests/verify-help.mjs. Each row is a name
// and the keys for it; several keys for one command are alternatives.
export const SHORTCUTS = [
  { title: 'Files', rows: [
    ['New document', 'Ctrl+N'],
    ['Open', 'Ctrl+O'],
    ['Save', 'Ctrl+S'],
    ['Save As', 'Ctrl+Shift+S'],
    ['Print', 'Ctrl+P'],
    ['Close Window', 'Ctrl+W'],
  ] },
  { title: 'Editing', rows: [
    ['Undo', 'Ctrl+Z'],
    ['Redo', 'Ctrl+Y', 'Ctrl+Shift+Z'],
    ['Cut, Copy, Paste', 'Ctrl+X', 'Ctrl+C', 'Ctrl+V'],
    ['Paste as plain text', 'Ctrl+Shift+V'],
    ['Select All', 'Ctrl+A'],
    ['Find and Replace', 'Ctrl+F'],
    ['Next match, previous match', 'Enter', 'Shift+Enter'],
    ['Move the paragraph up, down', 'Alt+Up', 'Alt+Down'],
    ['Line break inside a paragraph', 'Shift+Enter'],
    ['Tab character, or indent a list item', 'Tab'],
    ['Remove a tab, or outdent a list item', 'Shift+Tab'],
  ] },
  { title: 'Text', rows: [
    ['Bold', 'Ctrl+B'],
    ['Italic', 'Ctrl+I'],
    ['Underline', 'Ctrl+U'],
    ['Superscript', 'Ctrl+.'],
    ['Subscript', 'Ctrl+,'],
    ['Highlight', 'Ctrl+Shift+H'],
    ['Inline code', 'Ctrl+E'],
    ['Link', 'Ctrl+K'],
    ['Clear formatting', 'Ctrl+\\'],
  ] },
  { title: 'Paragraphs', rows: [
    ['Heading 1 to Heading 6', 'Ctrl+Alt+1', 'Ctrl+Alt+6'],
    ['Body Text', 'Ctrl+Alt+0'],
    ['Block quotation', 'Ctrl+Shift+B'],
    ['Code block', 'Ctrl+Alt+C'],
    ['Bulleted list', 'Ctrl+Shift+8'],
    ['Numbered list', 'Ctrl+Shift+7'],
    ['Checklist', 'Ctrl+Shift+9'],
    ['Check or clear a checklist item', 'Ctrl+Enter'],
    ['Align left, center, right, justify', 'Ctrl+Shift+L', 'Ctrl+Shift+E', 'Ctrl+Shift+R', 'Ctrl+Shift+J'],
    ['Paragraph Styles', 'Ctrl+Alt+M'],
  ] },
  { title: 'Notes and comments', rows: [
    ['Insert Footnote', 'Ctrl+Alt+F'],
    ['Insert Endnote', 'Ctrl+Alt+N'],
    ['Add Comment', 'Ctrl+Shift+M'],
    ['Finish a note or comment', 'Esc'],
  ] },
  { title: 'Window and menus', rows: [
    ['Zoom in, zoom out', 'Ctrl+=', 'Ctrl+-'],
    ['Zoom 100%', 'Ctrl+0'],
    ['Menu bar', 'Alt', 'F10'],
    ['Open a menu: File, Edit, Format, Styles, Notes, Help', 'Alt+F', 'Alt+E', 'Alt+O', 'Alt+S', 'Alt+N', 'Alt+H'],
    ['Right-click menu at the cursor', 'Shift+F10'],
    ['User Guide', 'F1'],
  ] },
];
// Typed at the start of a paragraph, or around words.
export const TYPING = [
  { title: 'At the start of a paragraph, followed by a space', rows: [
    ['Heading 1 (## for Heading 2, up to ###### for Heading 6)', '#'],
    ['Block quotation', '>'],
    ['Bulleted list', '-', '*', '+'],
    ['Numbered list; another number, as in 27., starts there', '1.'],
    ['Checklist item; [x] for one already checked', '[ ]'],
    ['Code block', '```'],
  ] },
  // The editor makes the line at the third hyphen (1.0.0 lists it, and the
  // plus sign above). Smart Typography has to be off: with it on, two
  // hyphens make a dash and a third gives the three hyphens back as text.
  { title: 'At the start of a paragraph, with nothing after', rows: [
    ['Horizontal line, while Format → Smart Typography is off', '---'],
  ] },
  { title: 'Around words', rows: [
    ['Bold', '**bold**'],
    ['Italic', '*italic*', '_italic_'],
    ['Inline code', '`code`'],
    ['Strikethrough', '~~struck~~'],
    ['Highlight', '==marked=='],
  ] },
];

function element(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (key === 'text') el.textContent = value;
    else if (key === 'class') el.className = value;
    else el.setAttribute(key, value);
  }
  el.append(...children);
  return el;
}
function table(group, joiner) {
  const body = element('tbody');
  for (const [name, ...keys] of group.rows) {
    const cell = element('td', { class: 'fd-help-keys' });
    keys.forEach((key, at) => {
      if (at) cell.append(joiner(name, at, keys.length));
      cell.append(element('kbd', { text: key }));
    });
    body.append(element('tr', {}, element('th', { scope: 'row', text: name }), cell));
  }
  return element('table', { class: 'fd-help-table' }, element('caption', { text: group.title }), body);
}
// "Heading 1 to Heading 6" names a range of keys; every other row lists
// alternatives or the keys of the commands it names, in order.
const between = name => / to /.test(name) ? ' to ' : ' ';
function shortcutsPage() {
  const page = document.createDocumentFragment();
  for (const group of SHORTCUTS) page.append(table(group, between));
  page.append(element('h3', { text: 'While typing' }),
    element('p', { class: 'fd-help-note', text: 'These are typed as text. Backspace straight afterward gives the characters back as you typed them.' }));
  for (const group of TYPING) page.append(table(group, () => ' or '));
  return page;
}

// The README as far as its notes for programmers, with a list of its
// sections at the top. Its first heading (the name and version) is the
// dialog's own.
function guidePage() {
  const text = String(guide).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const user = text.split(/^## Rebuild and verify\s*$/m)[0].replace(/^# .*\n/, '');
  const holder = element('div', { class: 'fd-help-guide' });
  holder.innerHTML = new Marked({ gfm: true, async: false }).parse(user);
  const contents = element('ul');
  [...holder.querySelectorAll('h2')].forEach((heading, at) => {
    heading.id = 'fd-guide-' + at;
    heading.tabIndex = -1;
    const link = element('button', { type: 'button', class: 'fd-help-link', text: heading.textContent });
    link.addEventListener('click', () => { heading.scrollIntoView({ block: 'start' }); heading.focus({ preventScroll: true }); });
    contents.append(element('li', {}, link));
  });
  // Links in the guide open in the browser, never in the document window.
  for (const link of holder.querySelectorAll('a[href]')) { link.target = '_blank'; link.rel = 'noopener'; }
  const page = document.createDocumentFragment();
  page.append(element('nav', { class: 'fd-help-contents', 'aria-label': 'Sections of the guide' }, contents), holder);
  return page;
}

// `focusText` returns the keyboard to the manuscript when Help closes.
export function attachHelp(bridge, { focusText = () => {} } = {}) {
  const dialog = document.getElementById('fd-help');
  const version = dialog.querySelector('.fd-help-version');
  const built = new Set();
  let info = null;
  async function licenses(page) {
    info ??= await bridge.helpInfo?.().catch(() => null) || { version: '', notices: '' };
    page.querySelector('pre').textContent = info.notices || 'The license notices are in THIRD-PARTY-NOTICES.txt, inside the program.';
  }
  // A page is built the first time it is shown.
  function fill(name) {
    if (built.has(name)) return;
    built.add(name);
    const page = tabs.page(name);
    if (name === 'guide') page.replaceChildren(guidePage());
    else if (name === 'shortcuts') page.replaceChildren(shortcutsPage());
    else void licenses(page);
  }
  const tabs = wireTabs(dialog, name => {
    if (!dialog.open) return;
    fill(name);
    tabs.page(name).scrollTop = 0;
  });
  dialog.querySelector('[data-close]').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => focusText());

  // Opens on one page: 'guide', 'shortcuts' or 'licenses'.
  async function show(name = 'guide') {
    fill(tabs.show(name));
    if (!dialog.open) dialog.showModal();
    tabs.page(tabs.current).scrollTop = 0;
    tabs.page(tabs.current).focus({ preventScroll: true });
    info ??= await bridge.helpInfo?.().catch(() => null) || { version: '', notices: '' };
    version.textContent = info.version ? '1st Draft ' + info.version : '1st Draft';
  }
  return { show, get open() { return dialog.open; } };
}

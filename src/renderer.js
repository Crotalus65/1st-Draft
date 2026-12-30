// 1st Draft — renderer: the stilo-editor surface, the custom toolbar
// (spec §4.2), and the document open/save flow talking to the Electron
// main process through window.firstDraft (see preload.js and bridge.js).
// Split out: find.js (quote-tolerant Find), statusbar.js (word count and
// zoom), recovery.js (unsaved-work snapshots), html-file.js (HTML export).

import 'stilo-editor/style.css';
import './chrome.css';
import './themes.css';
import './window-chrome.css';
import { attachWindowMenus } from './window-menus.js';
import { preferencesUI } from './preferences.js';
import { watchDraftColors } from './screen-colors.js';
import endnoteCss from './endnote-print.txt';
import { createNoteModel, prepareNoteHTML } from './endnote-model.js';
import { AT_BREAKS, breaksOf, createSectionBreaks, restartAtBreaks, restarts } from './section-break.js';
import { createComments, restoreComments } from './comments.js';
import { attachComments } from './comments-ui.js';
import { importMarkdown } from './markdown.js';
import { importText } from './text-import.js';
import { importRTF } from './rtf-import.js';
import { attachFileDrop } from './file-drop.js';
import { reviewRemoval } from './review-removal.js';
import { foldingExtension } from './folding.js';
import { tabKeyExtension } from './tab-key.js';
import { attachFormatPainter } from './format-painter.js';
import { exportDOCX } from './docx-export.js';
import { importODT } from './odt-import.js';
import { importDOCX, releaseSpaces } from './docx-import.js';
import { readDocumentFonts, setDocumentFonts, documentFamilies, fontsForExport } from './document-fonts.js';
import { attachEndnotes } from './endnotes-ui.js';
import { attachStylesPanel } from './styles-panel.js';
import { attachSidePanel } from './side-panel.js';
import { attachNotesPanel } from './notes-panel.js';
import { attachNavigation } from './navigation-ui.js';
import { attachControlPanel } from './control-panel.js';
import { attachStatusbar } from './statusbar.js';
import { bridge } from './bridge.js';
import { createRecovery } from './recovery.js';
import { wrapDocument as wrapHtml, unwrapDocument, embedRelativePictures } from './html-file.js';
import { installFind } from './find.js';
import { DEFAULT_TOOLBAR, COMMAND_GROUPS, describe, normalizeLayout, layoutGroups, sameLayout } from './commands.js';
import { openToolbarCustomizer } from './toolbar-customizer.js';
import { fluentItem, toolbarWidth, compactFontSize, reserveStyleWidth, showToolbar, toolbarShown, keepPopupsAbove, MESSAGES } from './toolbar.js';
import { titleCase } from './title-case.js';
import { attachHelp } from './help.js';
import { wirePrompts } from './prompts.js';
import { Editor } from 'stilo-editor';
import { openParagraphDialog, matchTarget, updateStyleToMatch, newStyleSeed, stripOwnRuns, stepParagraph, nextStep, paragraphValue } from './paragraph-format.js';
import { styledExtensions, currentParagraph, currentCharacter, blockRole, setParagraph, setCharacter, reconcileStyles } from './named-styles.js';
import { contextList, changeListStyle, carryListStyles } from './list-styles.js';
import { connectClipboard } from './style-clipboard.js';
import { stylePreviewCSS, migrateLegacy, preserveOlderRuns, roles } from './style-catalog.js';
import { exportODT } from './odt.js';
import { createToolbar, lineHeightDropdown } from 'stilo-editor/ui';
import { attachRecentFonts, fontChoiceMenu } from './recent-fonts.js';
import { withRecentFont } from '../shared/recent-fonts.js';
import {
  getManifest, resetManifest, setManifest, setStyleProps, setStyleName, applyStyles,
  cssFromManifest, extractStylesFromDoc, openStylesDialog,
} from './styles.js';
import {
  SmartTypographyExtension, applySmartTypography,
  setSmartTypography, smartTypographyOn,
} from './smarttypography.js';
import {
  SpellcheckExtension, ignoreSpellingWord, ignoredSpellingWords, setIgnoredSpellingWords,
} from './spellcheck-plugins.js';
import { recheckSpelling, recheckSpellingSoon } from './spelling.js';
import { baseName, textKind, stripDocumentExtension } from '../shared/file-types.js';

// ---------------------------------------------------------------- toolbar --
// The style dropdown lists the paragraph and character styles in this document.
// Spec §4.6.1: underline/superscript/textCase icons and the undo/redo pair
// are also gone (all live in the Format/Edit menus now) so the toolbar fits
// one line in a narrow window.
// The selected font source is shared across all document windows.

const LINE_SPACING = [1, 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 2];

// Fallback when the Fonts folder is missing/empty or the bridge is absent:
// stilo's generics.
const FALLBACK_FONTS = [
  { fontFamily: 'sans-serif', labelKey: 'font.sansSerif' },
  { fontFamily: 'serif', labelKey: 'font.serif' },
  { fontFamily: 'monospace', labelKey: 'font.monospace' },
];

// Validate unknown faces once in Chromium. Later windows register the known
// good faces immediately; Chromium loads each face when text first uses it.
let fontRequest = 0;
let registeredFaces = [];
async function refreshFonts() {
  const request = ++fontRequest;
  let items = FALLBACK_FONTS;
  const newFaces = [];
  try {
    const catalog = await bridge.fontsList();
    let names = catalog.installed;
    if (!names) {
      const {faces, verified} = catalog;
      const accepted = new Set();
      async function register(info) {
        try {
          const face = new FontFace(info.family, 'url("' + info.url + '")', {weight:info.weight, style:info.style, ...(info.stretch && {stretch:info.stretch})});
          if (!verified) await face.load();
          newFaces.push(face);
          accepted.add(info.id);
        } catch { /* skip unsupported or corrupt faces */ }
      }
      for (let i = 0; i < faces.length && request === fontRequest; i += 4)
        await Promise.all(faces.slice(i, i + 4).map(register));
      if (request !== fontRequest) return;
      if (!verified) await bridge.fontsVerified([...accepted]);
      names = [...new Set(faces.filter(f => accepted.has(f.id)).map(f => f.family))].sort((a,b) => a.localeCompare(b));
    }
    if (names.length) items = names.map(family => ({
      fontFamily: "'" + family.replaceAll('\\','\\\\').replaceAll("'", "\\'") + "'", labelKey:family,
    }));
  } catch (error) {
    if (request === fontRequest) flashStatus('Could not list fonts. ' + error.message);
  }
  if (request !== fontRequest) return;
  for (const face of registeredFaces) document.fonts.delete(face);
  for (const face of newFaces) document.fonts.add(face);
  registeredFaces = newFaces;
  folderFonts = items;
  updateFontMenu();
  if (toolbar) rebuildToolbar();
}

const noteModel = createNoteModel();
const sectionBreaks = createSectionBreaks();
const commentModel = createComments();
const editor = new Editor({
  element: document.querySelector('#editor'),
  // §4.13/§4.14: 1st Draft's own extensions ride stilo's documented hooks
  // (inputRules, plugins) — smart typography and the spellcheck support
  // plugins (Ignore decorations + quiet recheck filler).
  extensions: [styledExtensions(true), noteModel.extension, sectionBreaks.extensions, commentModel.extension, foldingExtension(), tabKeyExtension(), reviewRemoval, SmartTypographyExtension(), SpellcheckExtension()],
  content: '',
});

noteModel.connect(editor);
const stylesChanged = () => { applyStyles(); rebuildToolbar(); setDirty(true); };
const pasteSpecial = connectClipboard(editor, stylesChanged);
commentModel.connect(editor);
const comments = attachComments(editor);
const endnotes = attachEndnotes(editor, stylesChanged);
const sections = sectionBreaks.connect(editor, message => flashStatus(message));
// The side panel (side-panel.js) and its views.
const navigation = attachNavigation(editor, { onParagraphs: on => { sidePanel.paragraphs = on; } });
// The Control Panel (control-panel.js). Its buttons are built from the
// toolbar's own items and the menu commands (controlGroups, below).
const controlPanel = attachControlPanel(editor, {
  menus: () => ({ paragraph: paragraphStyleMenu(), character: characterStyleMenu(), font: [fontMenu(), 'fontSize'] }),
  groups: () => controlGroups(),
  openDialog: (kind, { select, create }) => {
    endnotes.close(false); comments.close();
    openStylesManager(kind, create ? { props: {}, apply: () => {} } : undefined, select);
  },
  // The style at the cursor, for Modify…. A heading or quotation with no
  // style of its own opens on the first style.
  marked: kind => kind === 'character' ? currentCharacter(editor) || null : currentParagraph(editor),
  openParagraph: () => {
    endnotes.close(false); comments.close();
    openParagraphDialog({ editor, getFonts: () => fontFamilyNames, spacing: LINE_SPACING, onChange: () => setDirty(true) });
  },
  onChange: () => setDirty(true),
  onClosed: list => { sidePanel.closed = list; },
  onOrder: list => sidePanel.saveOrder(list),
  keepPainting: () => painter.keepOn(),
  setupFontControls,
  afterBuild: () => {
    previewStyleMenus(document.getElementById('fd-control'));
    updateStyleLabel();
    painter?.refresh();
  },
});
const stylesPanel = attachStylesPanel(editor, {
  edit(kind, select) {
    endnotes.close(false); comments.close();
    openStylesManager(kind, select ? undefined : { props: {}, apply() {} }, select);
  },
  confirm: confirmUpdateStyle, changed: stylesChanged, status: message => flashStatus(message),
  onClosed: list => { sidePanel.styleClosed = list; },
});
const panelViews = {
  styles: stylesPanel,
  comments: { isEmpty: () => comments.count() === 0, shown: focus => comments.shown(focus), hidden: () => comments.hidden(), refresh: () => comments.refresh() },
  footnotes: attachNotesPanel(editor, endnotes, 'footnote'),
  endnotes: attachNotesPanel(editor, endnotes, 'endnote'),
  navigation, control: controlPanel,
};
const sidePanel = attachSidePanel({ views: panelViews, remember: value => { void bridge.rememberPanel?.(value); } });
function refreshPanel() {
  for (const view of Object.values(panelViews)) view.refresh?.();
  sidePanel.refreshTabs();
}
{
  // Gray out empty views shortly after the document changes.
  let tabTimer = 0;
  editor.on('transaction', ({ transaction }) => {
    if (!transaction.docChanged) return;
    clearTimeout(tabTimer);
    tabTimer = setTimeout(() => sidePanel.refreshTabs(), 250);
  });
}
const liveNoteCss = document.createElement('style');
liveNoteCss.textContent = endnoteCss;
document.head.append(liveNoteCss);

// §4.14: the recheck machinery flips the editor's spellcheck attribute to
// make Chromium check the whole document again. ProseMirror never sets the
// attribute (Chromium's computed default is on, but the flip needs a
// literal "true" to flip back to), so set it explicitly.
editor.view.dom.setAttribute('spellcheck', 'true');

// §4.14.1: pasted text gets spellchecked. Chromium's own after-paste pass
// covers only ~128 characters around the caret; this asks for the whole
// document, shortly after the paste lands.
editor.view.dom.addEventListener('paste', () => recheckSpellingSoon(editor.view.dom, 400));

const { key: stiloSearchKey, mount: mountFind } = installFind(editor, { revealNote: endnotes.revealList });

// The font menu names the font in use at the cursor (3.7.2), like TextMaker:
// a font applied to the text, or else the one its style gives it.
const GENERIC_FONTS = { serif: 'Serif', 'sans-serif': 'Sans serif', monospace: 'Monospace' };
function fontInUse(ed) {
  try {
    const view = ed?.view?.domAtPos ? ed.view : editor.view;
    let node = view.domAtPos(view.state.selection.from).node;
    if (node.nodeType !== 1) node = node.parentElement;
    const first = getComputedStyle(node).fontFamily.split(',')[0].trim().replace(/^["']|["']$/g, '');
    return GENERIC_FONTS[first.toLowerCase()] || first || null;
  } catch { return null; }
}
function fontMenu() {
  const menu = fontChoiceMenu(toolbarFonts, fontFamilyNames, family => {
    recentFonts = withRecentFont(recentFonts, family);
    void bridge.useFont(family);
  });
  return { ...menu, getValueLabel: ed => menu.getValueLabel(ed) ?? fontInUse(ed) };
}
function setupFontControls(host) {
  compactFontSize(host);
  attachRecentFonts(host, fontFamilyNames, () => recentFonts);
}
function stylesDropdown() {
  const entries=Object.entries(getManifest().styles);
  const item=([id,s])=>({
    id:id==='body'?'paragraph':id,labelKey:s.name,
    run:ed=>s.kind==='paragraph'?setParagraph(ed,id):setCharacter(ed,id),
    isActive:ed=>s.kind==='character'?currentCharacter(ed)===id:!currentCharacter(ed)&&currentParagraph(ed)===id,
    isEnabled:ed=>ed.isEditable,
  });
  const divider={id:'character-styles',labelKey:'Character Styles',run:()=>{},isEnabled:()=>false};
  // A heading or quotation with no style of its own shows its kind, as the
  // Control Panel does (3.11.0; the box used to fall back to its own name).
  return {id:'heading',kind:'dropdown',labelKey:'Style',options:[
    ...entries.filter(([,s])=>s.kind==='paragraph').map(item),divider,
    ...entries.filter(([,s])=>s.kind==='character').map(item),
  ],getValueLabel:ed=>roles[blockRole(ed.state)] || getManifest().styles.body?.name || null};
}
// Stilo creates the labels once per menu build. Only the value in a
// closed picker needs to change as the cursor moves between styles.
function previewStyleMenus(host) {
  const combined = host.id === 'toolbar';
  const menus = combined ? '.stilo-dropdown__menu:has([data-option="character-styles"])' : '.fd-control-style .stilo-dropdown__menu';
  for (const menu of host.querySelectorAll(menus)) {
    menu.classList.add('fd-style-options');
    for (const option of menu.querySelectorAll('[data-option]')) {
      const key = option.dataset.option;
      if (combined ? key === 'character-styles' : key === 'none') continue;
      const id = combined ? (key === 'paragraph' ? 'body' : key) : key.slice('style-'.length);
      option.querySelector('.stilo-dropdown__label').style.cssText = stylePreviewCSS(id);
    }
  }
}
function updateStyleLabel() {
  const paragraph = currentParagraph(editor), character = currentCharacter(editor);
  function show(selector, id) {
    const label = document.querySelector(selector + ' .stilo-dropdown__value');
    if (!label) return;
    if (label.dataset.previewId !== (id || '')) {
      label.dataset.previewId = id || '';
      label.style.cssText = stylePreviewCSS(id);
    }
    return label;
  }
  const label = show('#toolbar [data-item="heading"]', character || paragraph);
  if (label) {
    const m = getManifest();
    const value = m.styles[character]?.name || m.styles[paragraph]?.name || roles[blockRole(editor.state)] || m.styles.body.name;
    if (label.textContent !== value) label.textContent = value;
  }
  show('#fd-control [data-item="paragraphStyle"]', paragraph);
  show('#fd-control [data-item="characterStyle"]', character);
}
editor.on('transaction', () => queueMicrotask(updateStyleLabel));
let toolbar = null;
let painter = null; // Clone Formatting, attached once the status bar exists
let folderFonts = FALLBACK_FONTS;
let toolbarFonts = FALLBACK_FONTS;
let recentFonts = [];
let fontFamilyNames = FALLBACK_FONTS.map((font) => font.fontFamily);

function updateFontMenu() {
  const names=folderFonts.map(f=>folderFonts===FALLBACK_FONTS?f.fontFamily:f.labelKey);
  const known=new Set(names.map(n=>n.toLowerCase()));
  const added=documentFamilies().filter(name=>!known.has(name.toLowerCase()));
  fontFamilyNames=[...names,...added];
  toolbarFonts=[...folderFonts,...added.map(name=>({fontFamily:JSON.stringify(name),labelKey:name}))];
}

// The toolbar is built from its layout (3.7.0): Styles → Customize Toolbar…
// sets it, and Data/toolbar.json keeps it for every window.
let toolbarLayout = [...DEFAULT_TOOLBAR];
// Find, Link and Image open the find bar, link box and picture box that the
// Control Panel and the menus also use. When they are not on the toolbar
// they are kept on it, hidden.
const SERVICE_ITEMS = ['find', 'link', 'image'];
function rebuildToolbar(layout = toolbarLayout) {
  toolbarLayout = normalizeLayout(layout);
  toolbar?.destroy();
  const groups = layoutGroups(toolbarLayout).map(group => group.map(id => commandItem(id, 'toolbar')));
  const missing = SERVICE_ITEMS.filter(id => !toolbarLayout.includes(id));
  if (missing.length) groups.push(missing.map(id => commandItem(id, 'toolbar')));
  const host = document.querySelector('#toolbar');
  toolbar = createToolbar(editor, { container: host, items: groups, messages: MESSAGES });
  mountFind(host);
  for (const id of missing) host.querySelector(`.stilo-toolbar [data-item="${id}"]`)?.closest('.stilo-toolbar__group')?.classList.add('fd-service');
  setupFontControls(host); previewStyleMenus(host); reserveStyleWidth(host); updateStyleLabel();
  const brush = host.querySelector('[data-item="formatPainter"]');
  brush?.addEventListener('dblclick', () => painter.keepOn());
  painter?.refresh();
  controlPanel?.refresh();
  stylesPanel.refresh();
}
const currentLayout = () => [...toolbarLayout];

// ------------------------------------------------- toolbar and panel items --
function noteItem(kind) {
  // The tooltip shows the Notes menu's key (3.11.0), as Add Comment's does.
  return { id: kind, kind: 'button', labelKey: kind === 'footnote' ? 'Insert Footnote' : 'Insert Endnote',
    shortcut: kind === 'footnote' ? 'Mod-Alt-f' : 'Mod-Alt-n',
    isEnabled: ed => ed.isEditable && !ed.state.selection.$to.parent.type.spec.code,
    run: () => { comments.close(); if (endnotes.insert(kind) === false) flashStatus('Place the cursor in a paragraph to insert a note.'); } };
}
function commentItem() {
  return { id: 'comment', kind: 'button', labelKey: 'Add Comment', shortcut: 'Mod-Shift-m', run: () => { endnotes.close(false); comments.add(); } };
}
function painterItem() {
  return { id: 'formatPainter', kind: 'button', labelKey: 'Clone Formatting', isActive: () => !!painter?.active,
    isEnabled: ed => ed.isEditable, run: () => painter.toggle() };
}

// The Control Panel has separate paragraph and character style menus.
function styleOption(id, s) {
  return { id: 'style-' + id, labelKey: s.name,
    run: ed => s.kind === 'paragraph' ? setParagraph(ed, id) : setCharacter(ed, id),
    isActive: ed => s.kind === 'character' ? currentCharacter(ed) === id : currentParagraph(ed) === id,
    isEnabled: ed => ed.isEditable };
}
function paragraphStyleMenu() {
  const m = getManifest();
  return { id: 'paragraphStyle', kind: 'dropdown', labelKey: 'Paragraph style',
    options: Object.entries(m.styles).filter(([, s]) => s.kind === 'paragraph').map(([id, s]) => styleOption(id, s)),
    // A heading or quotation with no style of its own shows its kind.
    getValueLabel: ed => roles[blockRole(ed.state)] || m.styles.body?.name || null };
}
function characterStyleMenu() {
  const m = getManifest();
  return { id: 'characterStyle', kind: 'dropdown', labelKey: 'Character style',
    options: [
      { id: 'none', labelKey: 'No character style', run: ed => setCharacter(ed, null), isActive: ed => !currentCharacter(ed), isEnabled: ed => ed.isEditable },
      ...Object.entries(m.styles).filter(([, s]) => s.kind === 'character').map(([id, s]) => styleOption(id, s)),
    ] };
}

// A command button for the Control Panel. `run` gets no editor: menu
// commands act on the window. Buttons that type keep the caret in the text.
const command = (id, labelKey, icon, run, extra = {}) =>
  ({ id, kind: 'button', labelKey, icon: [['use', { href: '#fd-icon-' + icon, width: '24', height: '24', fill: 'currentColor', stroke: 'none' }]], run: () => run(), ...extra });
const darkNow = () => matchMedia('(prefers-color-scheme: dark)').matches;
// Link and Image open the main toolbar's own pop-ups (they sit by the text,
// so they work while the toolbar is hidden or does not show them).
function mainToolbarButton(item) {
  const button = document.querySelector(`#toolbar [data-item="${item}"]`);
  if (button && button.getAttribute('aria-disabled') !== 'true') button.click();
}
const inList = () => editor.isActive('listItem') || editor.isActive('taskItem');
function indent(direction) {
  if (inList()) { if (direction > 0) editor.commands.sinkListItem(); else editor.commands.liftListItem(); return; }
  if (stepParagraph(editor, 'indentEm', direction)) setDirty(true);
}
const canStep = (ed, key, direction) => nextStep(key, paragraphValue(ed.state, key) ?? (key === 'lineHeight' ? null : 0), direction) !== null;
function lineSpacing(direction) {
  if (stepParagraph(editor, 'lineHeight', direction)) setDirty(true);
}

// The working button or menu for a command, on the toolbar or in the
// Control Panel (`where`). Most are the same in both places.
function commandItem(id, where) {
  const info = describe(id);
  const glyph = info?.glyph;
  const button = (run, extra) => command(id, info.label, glyph, run, extra);
  const onToolbar = where === 'toolbar';
  switch (id) {
    case 'heading': return fluentItem(stylesDropdown());
    case 'fontFamily': return fluentItem(fontMenu());
    case 'textAlign': return fluentItem('textAlign');
    case 'lineHeight': return fluentItem(lineHeightDropdown(LINE_SPACING));
    // On the toolbar these are Stilo's own; in the panel they ask the toolbar.
    case 'find': return onToolbar ? fluentItem('find') : button(() => runAction('find'), { shortcut: 'Mod-f' });
    case 'link': return onToolbar ? fluentItem('link') : button(() => mainToolbarButton('link'), { shortcut: 'Mod-k',
      isActive: () => editor.isActive('link'),
      isEnabled: () => editor.isEditable && (editor.isActive('link') || editor.commands.setLink.can({ href: 'https://example.com' })) });
    case 'image': return onToolbar ? fluentItem('image') : button(() => mainToolbarButton('image'), { isEnabled: ed => ed.isEditable });
    case 'footnote': case 'endnote': return fluentItem(noteItem(id));
    case 'sectionBreak': return button(() => runAction('section:insert'), { isEnabled: ed => ed.isEditable });
    case 'comment': return fluentItem(commentItem());
    case 'formatPainter': return fluentItem(painterItem());
    case 'newDocument': return button(() => bridge.panelCommand('new'), { shortcut: 'Mod-n' });
    case 'open': return button(() => runAction('open'), { shortcut: 'Mod-o' });
    case 'save': return button(() => runAction('save'), { shortcut: 'Mod-s' });
    case 'saveAs': return button(() => runAction('saveAs'), { shortcut: 'Mod-Shift-s' });
    case 'revert': return button(() => runAction('revert'), { isEnabled: () => state.dirty && !!(state.path || state.importedFrom) });
    case 'print': return button(() => runAction('print'), { shortcut: 'Mod-p' });
    case 'settings': return button(() => runAction('settings'));
    case 'darkMode': return button(() => bridge.panelCommand('darkMode'), { isActive: darkNow });
    case 'cut': case 'copy': return button(() => bridge.panelCommand(id), { shortcut: id === 'cut' ? 'Mod-x' : 'Mod-c' });
    case 'paste': return button(() => bridge.panelCommand('paste'), { shortcut: 'Mod-v', isEnabled: ed => ed.isEditable });
    case 'align-left': case 'align-center': case 'align-right': case 'align-justify': {
      const value = id.slice(6);
      return button(() => editor.commands.setTextAlign(value), {
        shortcut: { left: 'Mod-Shift-l', center: 'Mod-Shift-e', right: 'Mod-Shift-r', justify: 'Mod-Shift-j' }[value],
        isActive: ed => (ed.getAttributes('heading').textAlign ?? ed.getAttributes('paragraph').textAlign ?? 'left') === value,
        isEnabled: ed => ed.isEditable && ed.commands.setTextAlign.can(value) });
    }
    case 'lineHeightLess': case 'lineHeightMore': {
      const direction = id === 'lineHeightMore' ? 1 : -1;
      return button(() => lineSpacing(direction), { isEnabled: ed => ed.isEditable && canStep(ed, 'lineHeight', direction) });
    }
    case 'outdent': case 'indent': {
      const direction = id === 'indent' ? 1 : -1;
      return button(() => indent(direction), { isEnabled: ed => ed.isEditable &&
        (inList() ? editor.commands[direction > 0 ? 'sinkListItem' : 'liftListItem'].can() : canStep(ed, 'indentEm', direction)) });
    }
    // Stilo's own: fontSize, undo, redo, bold … characters, table, the lists.
    default: return fluentItem(id);
  }
}
// The Control Panel's button groups: every command of the shared list except
// the toolbar-only forms. The panel has wide menus of its own for the style,
// the font and the size (at the top of Paragraph and of Text, 3.10.0), and
// its own alignment buttons and spacing rows.
const TOOLBAR_ONLY = new Set(['heading', 'fontFamily', 'fontSize', 'textAlign', 'lineHeight', 'lineHeightLess', 'lineHeightMore']);
function controlGroups() {
  return Object.fromEntries(COMMAND_GROUPS.map(group =>
    [group.id, group.commands.filter(c => !TOOLBAR_ONLY.has(c.id)).map(c => commandItem(c.id, 'panel'))]));
}

async function initializeWindow() {
  watchDraftColors();
  // Ask for everything startup needs at once instead of one request at a time.
  const styles = bridge.newDocumentStyles?.();
  const appearance = bridge.appearance?.();
  await Promise.all([preferences.initialize(), attachWindowMenus(bridge)]);
  const look = await appearance;
  preferences.receiveToolbar(look?.toolbar);
  sidePanel.start(look?.panel);
  // The zoom a window last used (3.11.0).
  if (look?.zoom && look.zoom !== 1) applyZoom(look.zoom, { remember: false });
  // The editable document and its toolbar never wait for font validation.
  const fontsReady = refreshFonts();

  const initial = await styles;
  if (initial?.styles) setManifest(initial.styles);
  const noteSettings = defaultNoteSettings();
  if (noteSettings) {
    const draft = editor.getJSON();
    draft.attrs = { ...draft.attrs, noteSettings };
    editor.setJSON(draft, { resetHistory: true, emitInput: false });
  }
  applyStyles();
  rebuildToolbar(look?.toolbarItems ?? DEFAULT_TOOLBAR);
  if (initial?.error) flashStatus(initial.error);
  editor.focus('start');
  reportPristine();
  await bridge.editorReady(toolbarWidth());
  await fontsReady;
}

function openStylesManager(kind = 'paragraph', create, select) {
  openStylesDialog({
    kind, getFonts: () => fontFamilyNames,
    spacing: LINE_SPACING,
    onCommit: (before, after) => {
      reconcileStyles(editor,before,after);
      rebuildToolbar(); setDirty(true);
    },
    loadStylesFile: () => bridge.stylesShowLoad(),
    saveStylesFile: (json) => bridge.stylesShowSave(json),
    create, select,
  });
}

// ------------------------------------------- right-click paragraph commands --
// The four commands act on the manuscript, not on a note or comment field.
let contextInManuscript = false, contextPos = null, listTarget = null, breakTarget = null;
document.addEventListener('contextmenu', event => {
  contextInManuscript = editor.view.dom.contains(event.target);
  listTarget = contextList(editor, event);
  // The line of a section break has a menu of its own.
  breakTarget = sections.under(event);
  bridge.setContextList?.(listTarget ? { kind: listTarget.kind, value: listTarget.value }
    : breakTarget ? { kind: 'sectionBreak', footnote: restarts(breakTarget.node, 'footnote'), endnote: restarts(breakTarget.node, 'endnote') } : null);
  // Right-click → Clone Formatting picks up the formatting where you clicked
  // (or at the start of the selection, when you clicked inside it).
  const { selection } = editor.state;
  const hit = contextInManuscript ? editor.view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos : null;
  contextPos = hit == null ? null : !selection.empty && hit >= selection.from && hit <= selection.to ? selection.from : hit;
}, true);
function paragraphCommand(action) {
  if (!contextInManuscript || !editor.isEditable) {
    flashStatus('Paragraph formatting applies to the manuscript text.');
    return;
  }
  endnotes.close(false); comments.close();
  if (action === 'paragraph:format') {
    openParagraphDialog({ editor, getFonts: () => fontFamilyNames, spacing: LINE_SPACING, onChange: () => setDirty(true) });
    return;
  }
  if (action === 'paragraph:editStyle') {
    // The Paragraph Styles dialog, open on this paragraph's style.
    const target = matchTarget(editor);
    if (!target) return;
    if (!target.id || !getManifest().styles[target.id]) { flashStatus('This paragraph has no style of its own to edit.'); return; }
    openStylesManager('paragraph', undefined, target.id);
    return;
  }
  if (action === 'paragraph:updateStyle') {
    const target = matchTarget(editor);
    if (!target) return;
    const style = getManifest().styles[target.id];
    if (!style) { flashStatus('This paragraph has no style to update.'); return; }
    if (!Object.keys(target.props).length) { flashStatus('This paragraph already matches ' + style.name + '.'); return; }
    confirmUpdateStyle(style.name, () => {
      updateStyleToMatch(editor, target, setStyleProps);
      applyStyles(); rebuildToolbar(); setDirty(true);
    });
    return;
  }
  const seed = newStyleSeed(editor);
  if (!seed) return;
  openStylesManager('paragraph', {
    props: seed.props, role: seed.role,
    apply: id => { stripOwnRuns(editor, seed.target); setParagraph(editor, id); setDirty(true); editor.view.focus(); },
  });
}
function confirmUpdateStyle(name, run, kind = 'paragraph') {
  const prompt = document.getElementById('fd-update-style');
  const chars = kind === 'character';
  prompt.querySelector('h2').textContent = chars ? 'Update “' + name + '” to match the selected text?' : 'Update \u201c' + name + '\u201d to match this paragraph?';
  prompt.querySelector('p').textContent = (chars ? 'All text using this character style will change. ' : 'Every paragraph that uses this style will change. ') +
    'Ctrl+Z can\u2019t undo a style change.';
  prompt.onclick = event => {
    const choice = event.target.closest('[data-choice]')?.dataset.choice;
    if (!choice) return;
    prompt.close();
    if (choice === 'update') run();
    editor.view.focus();
  };
  prompt.oncancel = () => editor.view.focus();
  prompt.showModal();
  prompt.querySelector('[data-choice="cancel"]').focus();
}

// --------------------------------------------------------- document state --

const state = {
  importedFrom: null,
  fidelity: {},
  path: null,   // current file path, null for an untitled document
  dirty: false, // unsaved changes exist
};


const { updateStatusbar, flashStatus, updateLocation, updateSaveState, applyZoom, getZoom } = attachStatusbar(editor, endnotes, state,
  { rememberZoom: factor => { void bridge.rememberZoom?.(factor); } });
const help = attachHelp(bridge, { focusText: () => editor.focus() });
painter = attachFormatPainter(editor, { onChange: () => setDirty(true), status: flashStatus });

// Notes → Note Numbering…: what changed for each kind of note. `again` is
// whether it starts again at each section break.
const preferences = preferencesUI(bridge, refreshFonts, editor, (formats, again) => {
  const { doc, tr } = editor.state;
  const opts=structuredClone(doc.attrs.noteSettings || {});
  for (const [kind,format] of Object.entries(formats)) opts[kind]={...opts[kind],'style:num-format':format};
  for (const [kind,on] of Object.entries(again)) opts[kind]={...opts[kind],[AT_BREAKS]:on?'restart':'continue'};
  editor.view.dispatch(restartAtBreaks(tr,again).setDocAttribute('noteSettings',opts));
  if (Object.keys(again).length && !breaksOf(doc).length) flashStatus('This takes effect when you insert a section break.');
}, settings => {
  // Kept from one session to the next, and the same in every window
  // (3.11.0): Format → Smart Typography and the words Ignore was chosen for.
  setSmartTypography(settings.smartTypography !== false);
  setIgnoredSpellingWords(editor.view, settings.ignoredWords);
});

const recovery = createRecovery(editor, bridge, state);
const flushDraft = recovery.flush;
function setDirty(dirty) {
  if (dirty) recovery.schedule();
  else recovery.cancel();
  if (state.dirty === dirty) return;
  state.dirty = dirty;
  updateSaveState();
  bridge.setDirty(dirty);
  reportPristine();
}

// A pristine document (untitled + empty + never edited) is replaced in place
// by File → Open and Open recent; anything else opens files in a new
// window (spec §4.9.3). The main process makes that call, so it needs to
// know. Typed-then-fully-deleted still counts as edited (dirty stays set).
function reportPristine() {
  bridge.setPristine(!state.path && !state.importedFrom && !state.dirty && editor.getText().trim() === '');
}

editor.on('input', () => setDirty(true));

// ------------------------------------------------------- file format (§4.1) --
const wrapDocument = (bodyHtml, title, includeComments = true) => wrapHtml(editor, bodyHtml, title, includeComments);

// Full load path (spec §4.5): extract the style manifest from the head
// (regenerating CSS — raw style blocks are never injected), then load the
// body into the editor. Files without a manifest get the defaults.
function loadFileText(text, path) {
  let body = text, rows = [], fonts = [], noteSettings = null;
  try {
    const doc = new DOMParser().parseFromString(text, 'text/html');
    const review = doc.getElementById('firstdraft-comments');
    if (review) { try { rows = JSON.parse(review.textContent); } catch {} }
    const numbering = doc.getElementById('firstdraft-note-settings');
    if (numbering) { try { noteSettings = JSON.parse(numbering.textContent); } catch {} }
    fonts = readDocumentFonts(doc);
    const previous = extractStylesFromDoc(doc);
    const root = doc.querySelector('.stilo-content') || doc.body;
    if (root && previous) {
      if (!(previous.version >= 2)) migrateLegacy(root);
      preserveOlderRuns(root, previous);
    }
    body = root ? prepareNoteHTML(root) : text;
  } catch {
    resetManifest();
    applyStyles();
  }
  loadContent(body, path, rows, fonts, noteSettings);
}

function suggestedName() {
  const name = state.path || state.importedFrom;
  return name ? stripDocumentExtension(baseName(name)) + '.odt' : 'Untitled.odt';
}

// ------------------------------------------------------------ file actions --

function defaultNoteSettings() {
  const chosen = {};
  for (const kind of ['footnote', 'endnote']) {
    const format = preferences.settings[kind + 'Format'];
    if (format === 'a' || format === 'i') chosen[kind] = { 'style:num-format': format };
    if (preferences.settings[kind + 'Restart']) chosen[kind] = { ...chosen[kind], [AT_BREAKS]: 'restart' };
  }
  return Object.keys(chosen).length ? chosen : null;
}

// `body` is HTML, or a finished document (JSON) from the text and RTF readers.
function loadContent(body, path, rows, fonts, noteSettings, placeComments) {
  comments.close();
  state.importedFrom = path || null;
  state.fidelity = {};
  setDocumentFonts(fonts);
  updateFontMenu();
  endnotes.close(false);
  if (typeof body !== 'string') editor.setJSON(body, { resetHistory: true, emitInput: false });
  else {
    if (/<(?:ol|ul)\b/i.test(body)) {
      const parsed = new DOMParser().parseFromString(body, 'text/html');
      carryListStyles(parsed.body);
      body = parsed.body.innerHTML;
    }
    editor.setHTML(body, { resetHistory: true, emitInput: false });
    if (placeComments) releaseSpaces(editor, { resetHistory: true, emitInput: false });
  }
  const restored = restoreComments(editor.state.doc,rows);
  if (restored.length || editor.state.doc.attrs.comments?.length) {
    editor.view.dispatch(editor.state.tr.setDocAttribute('comments',restored).setMeta('addToHistory',false));
  }
  // Word comments arrive as markers in the text; they become anchored comments.
  if (placeComments) {
    const tr = placeComments(editor.state);
    if (tr) editor.view.dispatch(tr.setMeta('addToHistory',false));
  }
  if (noteSettings && typeof noteSettings === 'object' && !Array.isArray(noteSettings)) {
    editor.view.dispatch(editor.state.tr.setDocAttribute('noteSettings',noteSettings).setMeta('addToHistory',false));
  }
  finishLoading(null);
}
function finishLoading(path) {
  markSnapshotBaseline();
  comments.refresh();
  endnotes.render();
  refreshPanel();
  state.path = path || null;
  updateLocation();
  setDirty(false);
  bridge.setPath(state.path);
  reportPristine();
  // setHTML suppresses `input` (emitInput: false), so refresh the word
  // count explicitly — otherwise it keeps the previous document's count
  // (spec §4.12.5).
  updateStatusbar();
  // §4.14.2: an opened file gets a full spellcheck; the request defers
  // itself until the caret is in the editor and the editor is on screen.
  recheckSpelling(editor.view.dom);
}

function odtBytes(includeComments = true) {
  return exportODT(editor,suggestedName(),names => fontsForExport(names,bridge.exportFonts),
    state.path || state.importedFrom,{fidelity:state.fidelity,includeComments});
}
let saveQueue = Promise.resolve();
function save(forceDialog = false, clean = false) {
  const write = async () => {
    if (!forceDialog && !clean && state.path && !state.dirty) return true;
    const savedDoc = editor.state.doc, savedStyles = JSON.stringify(getManifest());
    try {
      const bytes = await odtBytes(!clean);
      if (clean) return !!(await bridge.cleanCopy(bytes)).path;
      let result = (!forceDialog && state.path) ? await bridge.save(bytes) : {needsPath:true};
      if (result.needsPath) result = await bridge.showSaveAs(bytes,suggestedName());
      if (result.canceled || !result.path) return false;
      state.path = result.path;
      state.importedFrom = null;
      updateLocation();
      setDirty(editor.state.doc !== savedDoc || JSON.stringify(getManifest()) !== savedStyles);
      await bridge.setPath(result.path);
      reportPristine();
      return true;
    } catch (error) {
      await bridge.saveError(String(error.message || error));
      return false;
    }
  };
  saveQueue = saveQueue.then(write,write);
  return saveQueue;
}

// Open (spec §4.9.3): the main process shows the dialog, then decides — a
// pristine window is replaced in place (it sends doc:load, handled below);
// anything else opens in a second window. Open can
// never discard work, so there is no unsaved-changes prompt here.
async function openDocument() {
  await bridge.showOpen();
}

// ------------------------------------------------------------ menu wiring --

bridge.onMenuAction(async (action) => {
  if (document.querySelector('dialog:modal')) return;
  // Object payloads carry data (a word, a note); strings are plain actions.
  if (action && typeof action === 'object') {
    if (action.action === 'endnote:edit') endnotes.show(action.key);
    else if (action.action === 'list:style') changeListStyle(editor, listTarget, action.kind, action.value);
    else if (action.action === 'section:restart') { if (breakTarget) sections.restart(breakTarget.pos, action.kind); }
    else if (action.action === 'spelling:ignore') {
      // Left alone here at once, and in every window and session from now
      // on (3.11.0): the main process keeps the list.
      const word = ignoreSpellingWord(editor.view, action.word);
      if (word) void bridge.ignoreWord?.(word);
    }
    return;
  }
  await runAction(action);
});

// A menu command, also run by the Control Panel's buttons.
async function runAction(action) {
  const target = endnotes.activeEditor || editor;
  switch (action) {
    case 'settings': endnotes.close(false); comments.close(); preferences.showSettings(); break;
    case 'notes:numbering': endnotes.close(false); comments.close(); preferences.showNumbering(); break;
    case 'help:guide': case 'help:shortcuts': case 'help:licenses':
      endnotes.close(false); comments.close(); void help.show(action.slice(5)); break;
    case 'theme': endnotes.close(false); comments.close(); preferences.showTheme(); break;
    case 'toolbar:customize': customizeToolbar(); break;
    case 'find': {
      endnotes.close(false);
      const button = document.querySelector('#toolbar [data-item="find"]');
      if (button?.getAttribute('aria-expanded') !== 'true') button?.click();
      else {
        const field = document.querySelector('#toolbar .stilo-find-bar__input--find');
        field?.focus();
        field?.select();
      }
      break;
    }
    case 'undo': case 'redo': {
      // A text box (a comment, Find, a dialog field) has its own undo.
      const field = document.activeElement;
      if (field?.matches('input, textarea')) { document.execCommand(action); break; }
      target.commands[action]();
      target.focus();
      break;
    }
    case 'comment:add': endnotes.close(false); comments.add(); break;
    case 'comment:panel': sidePanel.open('comments'); break;
    case 'cleanCopy': await save(false,true); break;
    case 'endnote:insert': case 'footnote:insert': {
      const kind = action === 'footnote:insert' ? 'footnote' : 'endnote';
      comments.close();
      if (endnotes.insert(kind) === false) flashStatus('Place the cursor in a paragraph to insert a note.');
      break;
    }
    case 'endnote:edit-here': {
      const key = endnotes.nearCaret();
      if (key) endnotes.show(key); else flashStatus('Place the cursor beside a note reference.');
      break;
    }
    case 'section:insert': endnotes.close(false); comments.close(); sections.insert(); break;
    case 'section:remove': endnotes.close(false); comments.close(); sections.remove(); break;
    case 'section:remove-here': if (breakTarget) sections.remove(breakTarget.pos); break;
    case 'open': await openDocument(); break;
    case 'save': await save(false); break;
    case 'saveAs': await save(true); break;
    case 'revert': await revertToSaved(); break;
    case 'exportPdf':
      await document.fonts.ready;
      await bridge.exportPdf(suggestedName());
      break;
    case 'print':
      await document.fonts.ready;
      await bridge.print(suggestedName().replace(/\.odt$/i, ''));
      break;
    case 'printPreview':
      await document.fonts.ready;
      await bridge.printPreview(suggestedName().replace(/\.odt$/i, ''));
      break;
    case 'format:clone':
      if (!contextInManuscript || !editor.isEditable) { flashStatus('Clone Formatting works on the manuscript text.'); break; }
      endnotes.close(false); comments.close(); painter.pickUp(contextPos ?? editor.state.selection.from); break;
    case 'paragraph:format': case 'paragraph:editStyle': case 'paragraph:updateStyle': case 'paragraph:newStyle': paragraphCommand(action); break;
    case 'styles': case 'styles:character': endnotes.close(false); openStylesManager(action==='styles'?'paragraph':'character'); break;
    case 'paste:markdown': case 'paste:source': {
      const data=await bridge.readClipboard();
      const paste=endnotes.activeEditor ? endnotes.pasteSpecial : pasteSpecial;
      paste(action==='paste:markdown'?'markdown':'source',data);
      break;
    }
    case 'exportDocx': {
      const name = suggestedName().replace(/\.odt$/i,'');
      try { await bridge.exportDocx(name, await exportDOCX(editor, name, {fidelity: state.fidelity})); }
      catch (error) { await bridge.saveError('Word export failed: ' + (error.message || error)); }
      break;
    }
    case 'exportHtml': {
      const name = suggestedName().replace(/\.odt$/i,'');
      await bridge.exportHtml(name,await embedRelativePictures(wrapDocument(editor.getHTML(),name)));
      break;
    }
    case 'format:bold': target.commands.toggleBold(); target.focus(); break;
    case 'format:italic': target.commands.toggleItalic(); target.focus(); break;
    case 'format:underline': target.commands.toggleUnderline(); target.focus(); break;
    case 'format:superscript': target.commands.toggleSuperscript(); target.focus(); break;
    case 'format:subscript': target.commands.toggleSubscript(); target.focus(); break;
    case 'format:case:upper': target.commands.setTextCase('upper'); target.focus(); break;
    case 'format:case:lower': target.commands.setTextCase('lower'); target.focus(); break;
    // The program's own Title Case: small words stay small (3.11.0).
    case 'format:case:title': titleCase(target); target.focus(); break;
    case 'format:case:sentence': target.commands.setTextCase('sentence'); target.focus(); break;
    // §4.13.2: convert the whole document, report through the status bar.
    case 'format:applySmartTypography': {
      const count = applySmartTypography(editor);
      flashStatus(count === 0
        ? 'Smart Typography: nothing to convert'
        : `Smart Typography: ${count} ${count === 1 ? 'change' : 'changes'}`);
      editor.focus();
      break;
    }
  }
}

wirePrompts(bridge, () => save(false), flushDraft);
attachFileDrop(bridge, { status: flashStatus });
bridge.onRecentFonts(names => { recentFonts = names; });
// A Control Panel group was moved in another window (3.10.0): this one follows.
bridge.onPanelOrder?.(list => controlPanel.setOrder(list));
keepPopupsAbove();
// Another window (or this one) saved a customized toolbar.
bridge.onToolbarItems?.(list => {
  if (document.getElementById('fd-toolbar-customizer')) return;
  rebuildToolbar(list ?? DEFAULT_TOOLBAR);
});
document.getElementById('fd-customize-toolbar')?.addEventListener('click', () => customizeToolbar());
function customizeToolbar() {
  endnotes.close(false); comments.close();
  openToolbarCustomizer({
    layout: currentLayout(),
    preview: list => rebuildToolbar(list),
    commit: list => {
      rebuildToolbar(list);
      void bridge.setToolbarItems?.(sameLayout(list, DEFAULT_TOOLBAR) ? null : list);
    },
    loadFile: () => bridge.toolbarShowLoad(),
    saveFile: json => bridge.toolbarShowSave(json),
    // With the toolbar Off it shows while the dialog is open.
    reveal: () => {
      if (toolbarShown()) return null;
      showToolbar(true);
      return () => showToolbar(false);
    },
  });
}
{
  const toggle = document.getElementById('fd-toolbar-toggle');
  // A click leaves the caret where it was, like the zoom buttons. Showing
  // the toolbar again puts it back where Settings last placed it.
  toggle.addEventListener('mousedown', event => event.preventDefault());
  toggle.addEventListener('click', () => {
    const visible = toolbarShown();
    showToolbar(!visible);
    void bridge.setToolbarVisible?.(!visible);
  });
}

// A file passed on the command line / via "Open with".
async function loadDiskDocument({path, content, odt, docx, snapshot}, canReplace = () => true) {
  if (docx) {
    const imported = await importDOCX(content);
    if (!canReplace()) return null;
    setManifest(imported.styles); applyStyles();
    loadContent(imported.html, path, [], [], defaultNoteSettings(), editorState => imported.comments(editorState));
    rebuildToolbar();
    return {copy: true, trackedChanges: imported.trackedChanges};
  }
  if (odt) {
    const imported = await importODT(content,editor.schema);
    if (!canReplace()) return null;
    comments.close(); endnotes.close(false);
    setManifest(imported.manifest); applyStyles();
    setDocumentFonts(imported.fonts); updateFontMenu();
    editor.setJSON(imported.doc.toJSON(),{resetHistory:true,emitInput:false});
    state.fidelity = imported.fidelity;
    // Only a document 1st Draft wrote itself is saved in place. Anything from
    // Writer, and every snapshot, is edited as a copy.
    const {native, issues, trackedChanges} = imported.fidelity;
    const copy = !native || issues.length > 0 || !!snapshot;
    state.importedFrom = copy ? path : null;
    finishLoading(copy ? null : path);
    rebuildToolbar();
    return {copy, trackedChanges};
  }
  // Markdown, Rich Text, HTML or plain text (3.11.0: a text file keeps its
  // lines and its angle brackets, and an RTF file is read, not shown as code).
  const kind = textKind(path, content);
  if (kind === 'markdown') {
    const imported = importMarkdown(content);
    const html = await embedRelativePictures(imported.html);
    if (!canReplace()) return null;
    setManifest(imported.styles); applyStyles();
    loadContent(html,path,[],[],defaultNoteSettings());
  } else if (kind === 'rtf' || kind === 'text') {
    const imported = kind === 'rtf' ? importRTF(content).doc : importText(content);
    if (!canReplace()) return null;
    resetManifest(); applyStyles();
    loadContent(imported,path,[],[],defaultNoteSettings());
  } else {
    const html=await embedRelativePictures(content);
    if (!canReplace()) return null;
    loadFileText(html,path);
  }
  rebuildToolbar();
  return {copy: false, kind};
}

function revertToSaved() {
  const run = async () => {
    if (!state.dirty || !(state.path || state.importedFrom)) return;
    const revision=recovery.revision(), original=state.path || state.importedFrom;
    const reply=await bridge.readSaved();
    if (reply.error) return flashStatus('Could not revert: ' + reply.error);
    if (reply.canceled) return;
    const unchanged=() => revision === recovery.revision() && original === (state.path || state.importedFrom);
    try {
      const info=await loadDiskDocument(reply,unchanged);
      if (!info) return flashStatus('Revert canceled because the draft changed.');
      await bridge.finishRevert(reply.token,info);
      editor.focus();
      flashStatus('Reverted to the saved file.');
    } catch (err) { flashStatus('Could not revert: '+err.message); }
  };
  const result=saveQueue.then(run);
  saveQueue=result.catch(()=>{});
  return result;
}

bridge.onLoadDocument(async (payload) => {
  try {
    const info = await loadDiskDocument(payload);
    await bridge.importResult(payload.path,null,info);
  } catch (error) {
    await bridge.importResult(payload.path,String(error.message || error));
  } finally {
    if (payload.startup) await bridge.fitWindow(toolbarWidth());
  }
});

bridge.onRestoreDraft?.(async ({snapshot, path, importedFrom}) => {
  try {
    const restored = editor.schema.nodeFromJSON(snapshot.content);
    restored.check();
    setManifest(snapshot.styles);
    applyStyles();
    setDocumentFonts(snapshot.fonts);
    updateFontMenu();
    editor.setJSON(restored.toJSON(), {resetHistory:true,emitInput:false});
    state.path = path; state.importedFrom = importedFrom; state.fidelity = snapshot.fidelity || {};
    state.dirty = true;
    updateLocation();
    comments.refresh(); endnotes.render(); rebuildToolbar(); refreshPanel(); updateStatusbar();
    const selection = snapshot.selection;
    if (selection && selection.from >= 0 && selection.to <= restored.content.size)
      editor.commands.select(selection.from, selection.to);
    await bridge.restoredDraft(null);
    await bridge.fitWindow(toolbarWidth());
    document.getElementById('editor-scroll').scrollTop = snapshot.scroll || 0;
    recheckSpelling(editor.view.dom);
  } catch (error) {
    await bridge.restoredDraft(String(error.message || error));
    await bridge.fitWindow(toolbarWidth());
  }
});

// Dated snapshots (main/snapshots.js): every few hours, and once more when a
// saved document closes, the main process asks for the current text. Nothing
// is sent when the draft is empty or has not changed since it was opened or
// last copied. A window that is closing waits for the answer, and takes no
// more typing meanwhile.
let snapshotOf = null;
const snapshotKey = () => ({ doc: editor.state.doc, styles: JSON.stringify(getManifest()) });
function markSnapshotBaseline() { snapshotOf = snapshotKey(); }
async function sendSnapshot() {
  const now = snapshotKey();
  if (snapshotOf && snapshotOf.doc === now.doc && snapshotOf.styles === now.styles) return;
  if (!state.path && !state.importedFrom && editor.getText().trim() === '') return;
  try {
    const reply = await bridge.writeSnapshot(await odtBytes(true));
    if (reply && !reply.error) snapshotOf = now;
  } catch { /* the next interval tries again */ }
}
let snapshotQueue = Promise.resolve();
bridge.onSnapshotRequest?.(closing => {
  snapshotQueue = snapshotQueue.then(sendSnapshot);
  if (!closing) return;
  document.body.inert = true;
  void snapshotQueue.then(() => bridge.snapshotDone());
});

// Debug/testing handle (also used by the automated verification suite).
window.__firstDraft = {
  editor, state, comments, sidePanel, endnotes, wrapDocument, unwrapDocument, save, applyZoom,
  exportODT:()=>odtBytes(), pasteSpecial, setParagraph:id=>setParagraph(editor,id),setCharacter:id=>setCharacter(editor,id),
  getZoom, updateStatusbar, loadFileText, openStylesManager, rebuildToolbar, paragraphCommand, controlPanel, painter: () => painter,
  setContextInManuscript: on => { contextInManuscript = on; },
  applySmartTypography: () => applySmartTypography(editor),
  setSmartTypography, smartTypographyOn, flashStatus,
  ignoreWord: (word) => ignoreSpellingWord(editor.view, word),
  ignoredWords: () => ignoredSpellingWords(editor.view),
  recheckSpelling: () => recheckSpelling(editor.view.dom),
  stiloSearchKey,
  styles: {
    getManifest, setStyleProps, setStyleName, applyStyles, cssFromManifest, resetManifest,
    // JSON round-trip used by the Load… and Save As… dialog buttons and the tests.
    exportStyles: () => JSON.stringify(getManifest(), null, 2),
    importStyles: (json) => { setManifest(JSON.parse(json)); applyStyles(); rebuildToolbar(); },
  },
};

void initializeWindow();

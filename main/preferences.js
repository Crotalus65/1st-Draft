// Portable preferences in Data/: settings.json, theme.json and toolbar.json
// (toolbar icon size, toolbar shown or hidden and where it sits, dark mode
// and the side panel last used). Shared by every document window.
const { nativeTheme, Menu } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { validateTheme, defaultTheme } = require('../shared/theme.js');
const { installedFonts } = require('./installed-fonts.js');
const { withRecentFont } = require('../shared/recent-fonts.js');
const { dataDir, portableBase } = require('./paths.js');
const { atomicWrite } = require('./file-io.js');
const windows = require('./windows.js');
const menu = require('./menu.js');
const chrome = require('./window-chrome.js');

const ICON_SIZES = ['small', 'default', 'large'];
// Settings → Toolbar location: above or below the text (3.5.10). "Off" is
// toolbarVisible false, which the status bar button also switches.
const TOOLBAR_PLACES = ['top', 'bottom'];
const TOOLBAR_ALIGNMENTS = ['left', 'center', 'right'];
const NOTE_FORMATS = ['1', 'a', 'i'];
const FONT_SOURCES = ['portable', 'installed', 'builtin'];
// Side panel text: its size and typeface.
const PANEL_TEXT = ['small', 'larger'], PANEL_FONT = ['sans', 'serif'];
// Snapshot interval in hours and days to keep: whole numbers from 1 to 99.
const inRange = value => Number.isInteger(value) && value >= 1 && value <= 99;
let recentFonts = [];

// Words the spelling checker has been told to ignore (3.11.0: they used to
// be forgotten when the window closed). Plain words, each once.
const IGNORED_LIMIT = 5000;
function ignoredList(list) {
  const seen = new Set(), words = [];
  for (const item of Array.isArray(list) ? list : []) {
    if (typeof item !== 'string') continue;
    const word = item.trim();
    if (!word || word.length > 100 || /[\u0000-\u001f\s]/.test(word) || seen.has(word)) continue;
    seen.add(word);
    words.push(word);
    if (words.length >= IGNORED_LIMIT) break;
  }
  return words;
}
// Document zoom, as the status bar allows it: 50% to 400%.
const ZOOM = { min: 0.5, max: 4 };
const validZoom = value => Number.isFinite(value) && value >= ZOOM.min && value <= ZOOM.max ? Math.round(value * 100) / 100 : null;

const state = {
  settings: {
    fontSource: 'portable', startup: 'restore', startupStyles: null, footnoteFormat: '1', endnoteFormat: '1',
    // Whether they start again at each section break (1.3.1).
    footnoteRestart: false, endnoteRestart: false,
    snapshots: true, snapshotHours: 1, snapshotDays: 30, importNotice: true,
    panelText: 'small', panelFont: 'sans', removePrintPageNumbers: false,
    // Remembered from 3.11.0: Format → Smart Typography, and the words
    // chosen with Ignore on a spelling mark.
    smartTypography: true, ignoredWords: [],
  },
  theme: defaultTheme(),
  iconSize: 'default',
  // The zoom a window last used; new windows and the next session start
  // with it (3.11.0).
  zoom: 1,
  toolbarVisible: true,
  toolbarPlace: 'top',
  toolbarAlignment: 'left',
  // Styles → Customize Toolbar… (3.7.0): command ids and '|' separators, or
  // null for the standard toolbar. The renderer skips ids it doesn't know.
  toolbarItems: null,
  // The side panel a new window starts with: open or closed, its view, its
  // width in pixels, whether Navigation lists paragraphs, which Control
  // Panel groups are closed and the order they are in.
  panel: { version: 2, left: { open: false, view: 'styles', width: 280 }, last: 'right', styleClosed: [],
    open: false, view: 'control', width: 280, paragraphs: true, closed: [], order: ['file', 'edit', 'text', 'insert', 'paragraph'] },
};
const PANEL_VIEWS = ['control', 'navigation', 'comments', 'footnotes', 'endnotes', 'styles'];
// The Control Panel's groups (3.6.0), which can each be closed, in their
// standard order. They can be moved up and down (3.10.0). The Format group
// of 3.6.2 to 3.9 is gone: its menus are in Text and Paragraph.
const CONTROL_GROUPS = ['file', 'edit', 'text', 'insert', 'paragraph'];
// A saved order: the known groups, each once, as the list has them; any it
// leaves out follow in the standard order.
function groupOrder(list) {
  const given = list.filter((group, at) => CONTROL_GROUPS.includes(group) && list.indexOf(group) === at);
  return [...given, ...CONTROL_GROUPS.filter(group => !given.includes(group))];
}
const PANEL_WIDTH = { min: 200, max: 640 };
function validPanel(value, base = state.panel) {
  const next = { ...base };
  if (typeof value?.open === 'boolean') next.open = value.open;
  // The Styles view became the Control Panel in 3.6.0.
  const view = value?.view === 'styles' && value.version !== 2 ? 'control' : value?.view;
  if (value?.left) {
    const left = next.left = { ...base.left };
    if (PANEL_VIEWS.includes(value.left.view)) left.view = value.left.view;
    if (typeof value.left.open === 'boolean') left.open = value.left.open;
    if (Number.isFinite(value.left.width)) left.width = Math.round(Math.min(PANEL_WIDTH.max, Math.max(PANEL_WIDTH.min, value.left.width)));
  }
  if (['left', 'right'].includes(value?.last)) next.last = value.last;
  if (Array.isArray(value?.styleClosed)) next.styleClosed = ['paragraph', 'character'].filter(k => value.styleClosed.includes(k));
  if (PANEL_VIEWS.includes(view)) next.view = view;
  if (Number.isFinite(value?.width)) next.width = Math.round(Math.min(PANEL_WIDTH.max, Math.max(PANEL_WIDTH.min, value.width)));
  if (typeof value?.paragraphs === 'boolean') next.paragraphs = value.paragraphs;
  if (Array.isArray(value?.closed)) next.closed = CONTROL_GROUPS.filter(group => value.closed.includes(group));
  // An empty list says nothing about the order, so the last one stands.
  if (Array.isArray(value?.order) && value.order.length) next.order = groupOrder(value.order);
  return next;
}

function readPreference(file) {
  try { return JSON.parse(fs.readFileSync(path.join(dataDir(), file), 'utf8')); }
  catch { return null; }
}

function load() {
  nativeTheme.themeSource = 'light';
  const appearance = readPreference('toolbar.json');
  if (ICON_SIZES.includes(appearance?.iconSize)) state.iconSize = appearance.iconSize;
  if (appearance?.theme === 'dark') nativeTheme.themeSource = 'dark';
  if (appearance?.toolbarVisible === false) state.toolbarVisible = false;
  if (validZoom(appearance?.zoom)) state.zoom = validZoom(appearance.zoom);
  if (TOOLBAR_PLACES.includes(appearance?.toolbarPlace)) state.toolbarPlace = appearance.toolbarPlace;
  if (TOOLBAR_ALIGNMENTS.includes(appearance?.toolbarAlignment)) state.toolbarAlignment = appearance.toolbarAlignment;
  state.panel = validPanel(appearance?.panel);
  state.toolbarItems = validItems(appearance?.toolbarItems);

  const previous = readPreference('settings.json');
  const { settings } = state;
  if (FONT_SOURCES.includes(previous?.fontSource)) settings.fontSource = previous.fontSource;
  if (typeof previous?.snapshots === 'boolean') settings.snapshots = previous.snapshots;
  if (typeof previous?.importNotice === 'boolean') settings.importNotice = previous.importNotice;
  if (typeof previous?.removePrintPageNumbers === 'boolean') settings.removePrintPageNumbers = previous.removePrintPageNumbers;
  if (typeof previous?.smartTypography === 'boolean') settings.smartTypography = previous.smartTypography;
  settings.ignoredWords = ignoredList(previous?.ignoredWords);
  if (PANEL_TEXT.includes(previous?.panelText)) settings.panelText = previous.panelText;
  if (PANEL_FONT.includes(previous?.panelFont)) settings.panelFont = previous.panelFont;
  for (const key of ['snapshotHours', 'snapshotDays'])
    if (inRange(previous?.[key])) settings[key] = previous[key];
  if (previous?.startup === 'new') settings.startup = 'new';
  if (typeof previous?.startupStyles === 'string' && /\.1stS$/i.test(previous.startupStyles)) settings.startupStyles = previous.startupStyles;
  for (const key of ['footnoteFormat', 'endnoteFormat'])
    if (NOTE_FORMATS.includes(previous?.[key])) settings[key] = previous[key];
  for (const key of ['footnoteRestart', 'endnoteRestart'])
    if (typeof previous?.[key] === 'boolean') settings[key] = previous[key];
  const stored = readPreference('theme.json');
  if (stored) { try { state.theme = validateTheme(stored); } catch { /* use the built-in pair */ } }
}

function saveAppearance() {
  try {
    const target = path.join(dataDir(), 'toolbar.json');
    fs.writeFileSync(target + '.tmp', JSON.stringify({
      iconSize: state.iconSize, theme: nativeTheme.themeSource, toolbarVisible: state.toolbarVisible,
      toolbarPlace: state.toolbarPlace, toolbarAlignment: state.toolbarAlignment,
      panel: state.panel, toolbarItems: state.toolbarItems, zoom: state.zoom,
    }) + '\n');
    fs.renameSync(target + '.tmp', target);
  } catch { /* keep the session preference on read-only portable media */ }
}

function startFreshPanel() {
  state.panel = { ...state.panel, view: 'control', last: 'right',
    left: { ...state.panel.left, view: 'styles', open: false } };
  saveAppearance();
}

function setDarkMode(enabled) {
  nativeTheme.themeSource = enabled ? 'dark' : 'light';
  saveAppearance();
  menu.refreshChecks();
}

const setIconSize = iconSize => setToolbarLayout({ iconSize });

// The customized toolbar: a list of plain ids, in every open window at once.
function validItems(list) {
  if (!Array.isArray(list) || list.length > 300) return null;
  return list.filter(id => typeof id === 'string' && /^(\||[a-zA-Z][\w-]{0,40})$/.test(id));
}
function setToolbarItems(list) {
  const next = list === null ? null : validItems(list);
  if (JSON.stringify(next) === JSON.stringify(state.toolbarItems)) return;
  state.toolbarItems = next;
  saveAppearance();
  windows.broadcast('toolbar:items', next);
}
// Settings, the Styles menu and the status bar all edit the same layout.
const toolbarLayout = () => ({
  visible: state.toolbarVisible, place: state.toolbarPlace,
  alignment: state.toolbarAlignment, iconSize: state.iconSize,
});
function setToolbarLayout(layout) {
  const next = { ...toolbarLayout() };
  if (typeof layout?.visible === 'boolean') next.visible = layout.visible;
  if (TOOLBAR_PLACES.includes(layout?.place)) next.place = layout.place;
  if (TOOLBAR_ALIGNMENTS.includes(layout?.alignment)) next.alignment = layout.alignment;
  if (ICON_SIZES.includes(layout?.iconSize)) next.iconSize = layout.iconSize;
  const resized = next.iconSize !== state.iconSize;
  if (!resized && next.visible === state.toolbarVisible && next.place === state.toolbarPlace &&
      next.alignment === state.toolbarAlignment) return next;
  state.toolbarVisible = next.visible;
  state.toolbarPlace = next.place;
  state.toolbarAlignment = next.alignment;
  state.iconSize = next.iconSize;
  saveAppearance();
  if (resized) {
    const choice = Menu.getApplicationMenu()?.getMenuItemById('styles-icons-' + next.iconSize);
    if (choice && !choice.checked) choice.checked = true;
    menu.refreshChecks();
  }
  windows.broadcast('toolbar:layout', next);
  return next;
}
const setToolbarVisible = visible => setToolbarLayout({ visible });

const snapshot = () => ({ settings: state.settings, theme: state.theme });

// Changes run one at a time; every window hears about the result.
let queue = Promise.resolve();
function update(change) {
  const task = queue.then(async () => {
    try {
      await change();
      windows.broadcast('preferences:changed', snapshot());
      return snapshot();
    } catch (error) { return { error: error.message }; }
  });
  queue = task.catch(() => {});
  return task;
}

// A setting changed outside the Settings dialog (a menu check mark, Ignore
// on a spelling mark). It takes effect in every window at once and is saved;
// on read-only media it still holds until 1st Draft closes.
function remember(change) {
  return update(async () => {
    state.settings = change(state.settings);
    try { await atomicWrite(path.join(dataDir(), 'settings.json'), JSON.stringify(state.settings)); }
    catch { /* keep the session's choice on read-only portable media */ }
  });
}
// Format → Smart Typography (3.11.0): one choice for every window, kept.
async function setSmartTypography(on) {
  await remember(settings => ({ ...settings, smartTypography: !!on }));
  const item = Menu.getApplicationMenu()?.getMenuItemById('fmt-smart-typography');
  if (item) item.checked = state.settings.smartTypography;
  menu.refreshChecks();
}

function register(handleDocument) {
  const { readStyleSet } = require('./presets.js');
  handleDocument('fonts:use', (_doc, family) => {
    const next = withRecentFont(recentFonts, family);
    if (next === recentFonts) return;
    recentFonts = next;
    windows.broadcast('fonts:recent', recentFonts);
  });
  // A saved frame belongs to this document. The last-used layout remains
  // the default for New. Only the Control Panel group order is shared live.
  handleDocument('toolbar:appearance', doc => {
    doc.panel ??= validPanel(doc.frame?.panel);
    doc.zoom ??= validZoom(doc.frame?.zoom) ?? state.zoom;
    return { toolbar: toolbarLayout(),
      panel: { ...doc.panel, order: state.panel.order }, toolbarItems: state.toolbarItems, zoom: doc.zoom };
  });
  // The zoom a window last used becomes the zoom new windows start with.
  // Windows already open keep their own.
  handleDocument('view:zoom', (doc, factor) => {
    const next = validZoom(factor);
    if (next === null) return;
    doc.zoom = next;
    if (next === state.zoom) return;
    state.zoom = next;
    saveAppearance();
  });
  // Ignore on a spelling mark: the word joins the list every window uses.
  handleDocument('spelling:ignore', (_doc, word) => remember(settings => ({ ...settings, ignoredWords: ignoredList([...settings.ignoredWords, word]) })));
  handleDocument('toolbar:setItems', (_doc, list) => setToolbarItems(list));
  handleDocument('toolbar:setVisible', (_doc, visible) => setToolbarVisible(visible));
  handleDocument('toolbar:setLayout', (_doc, layout) => setToolbarLayout(layout));
  // The panel a window last used becomes the starting panel of new windows.
  // The order of the Control Panel's groups is the same in every window: a
  // move in one shows in the others at once (3.10.0). The window that made
  // the move is not told, so a quick second move there is never undone.
  handleDocument('panel:remember', (doc, value) => {
    const next = validPanel(value, { ...(doc.panel || state.panel), order: state.panel.order });
    doc.panel = next;
    if (JSON.stringify(next) === JSON.stringify(state.panel)) return;
    const moved = next.order.join() !== state.panel.order.join();
    state.panel = next;
    saveAppearance();
    if (!moved) return;
    for (const other of windows.all())
      if (other !== doc && other.ready) other.win.webContents.send('panel:order', next.order);
  });
  handleDocument('preferences:get', snapshot);
  handleDocument('preferences:settings', (doc, patch) => update(async () => {
    const current = state.settings, next = { ...current };
    if (FONT_SOURCES.includes(patch?.fontSource)) next.fontSource = patch.fontSource;
    if (typeof patch?.snapshots === 'boolean') next.snapshots = patch.snapshots;
    if (typeof patch?.importNotice === 'boolean') next.importNotice = patch.importNotice;
    if (typeof patch?.removePrintPageNumbers === 'boolean') next.removePrintPageNumbers = patch.removePrintPageNumbers;
    if (Array.isArray(patch?.ignoredWords)) next.ignoredWords = ignoredList(patch.ignoredWords);
    if (PANEL_TEXT.includes(patch?.panelText)) next.panelText = patch.panelText;
    if (PANEL_FONT.includes(patch?.panelFont)) next.panelFont = patch.panelFont;
    for (const key of ['snapshotHours', 'snapshotDays']) {
      if (patch?.[key] === undefined) continue;
      if (!inRange(patch[key])) throw Error('Snapshot hours and days must be whole numbers from 1 to 99.');
      next[key] = patch[key];
    }
    if (['new', 'restore'].includes(patch?.startup)) next.startup = patch.startup;
    for (const key of ['footnoteFormat', 'endnoteFormat'])
      if (NOTE_FORMATS.includes(patch?.[key])) next[key] = patch[key];
    for (const key of ['footnoteRestart', 'endnoteRestart'])
      if (typeof patch?.[key] === 'boolean') next[key] = patch[key];
    if (patch?.startupStyles === null) next.startupStyles = null;
    else if (patch?.startupStyles && patch.startupStyles !== current.startupStyles) {
      if (patch.startupStyles !== doc.chosenStyle) throw Error('Choose the style file again.');
      await readStyleSet(path.resolve(portableBase(), doc.chosenStyle));
      next.startupStyles = doc.chosenStyle;
    }
    if (next.fontSource === 'installed' && current.fontSource !== 'installed') await installedFonts();
    await atomicWrite(path.join(dataDir(), 'settings.json'), JSON.stringify(next));
    state.settings = next;
    if (next.removePrintPageNumbers !== current.removePrintPageNumbers) require('./documents.js').refreshPrintPreviews();
    if (['snapshots', 'snapshotHours', 'snapshotDays'].some(key => next[key] !== current[key]))
      require('./snapshots.js').settingsChanged();
  }));
  handleDocument('preferences:theme', (_doc, patch) => update(async () => {
    const palettes = {};
    for (const mode of ['light', 'dark']) palettes[mode] = { ...state.theme.palettes[mode], ...patch?.[mode] };
    const next = validateTheme({ ...state.theme, palettes });
    await atomicWrite(path.join(dataDir(), 'theme.json'), JSON.stringify(next));
    state.theme = next;
    for (const doc of windows.all()) chrome.syncCaption(doc, state.theme);
  }));
}

Object.assign(module.exports, { ICON_SIZES, load, startFreshPanel, register, setDarkMode, setSmartTypography, setIconSize, setToolbarVisible, setToolbarLayout, toolbarLayout, snapshot });
Object.defineProperties(module.exports, {
  recentFonts: { get: () => recentFonts },
  settings: { get: () => state.settings, enumerable: true },
  theme: { get: () => state.theme, enumerable: true },
  iconSize: { get: () => state.iconSize, enumerable: true },
  toolbarVisible: { get: () => state.toolbarVisible, enumerable: true },
  toolbarPlace: { get: () => state.toolbarPlace, enumerable: true },
});

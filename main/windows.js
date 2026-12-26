// Document windows: one document per window. Each renderer owns its editor
// and undo history; the main process keeps per-window state here, keyed by
// BrowserWindow, including while another window has keyboard focus. Also
// owns the close and quit handshake.
const { app, BrowserWindow, screen, Menu, dialog, ipcMain, shell } = require('electron');
const path = require('node:path');
const crypto = require('node:crypto');
const fs = require('node:fs');
const chrome = require('./window-chrome.js');
const { placement } = require('./window-frame.js');
const { buildContextMenuTemplate } = require('./contextmenu.js');
const preferences = require('./preferences.js');
const session = require('./session-flow.js');
const { APP_ID, dataDir } = require('./paths.js');

const ROOT = path.join(__dirname, '..');
const documents = new Map();
const flags = { quitting: false, quitCommitted: false };

const all = () => documents.values();
const count = () => documents.size;
const first = () => documents.values().next().value;
const forWindow = win => documents.get(win);
const focused = () => documents.get(BrowserWindow.getFocusedWindow());

function broadcast(channel, ...args) {
  for (const doc of documents.values()) if (doc.ready) doc.win.webContents.send(channel, ...args);
}

// IPC handler for a request from a document window.
function handleDocument(channel, handler) {
  ipcMain.handle(channel, (event, ...args) => {
    const doc = documents.get(BrowserWindow.fromWebContents(event.sender));
    return doc ? handler(doc, ...args) : { canceled: true };
  });
}

// A menu click aimed at the focused document (or the only one).
function onDocument(action) {
  return (item, win) => {
    const target = win || BrowserWindow.getFocusedWindow();
    const doc = target ? documents.get(target) : (documents.size === 1 ? first() : null);
    if (doc && !doc.confirming && !flags.quitting) return action(doc, item);
  };
}

function documentName(doc) {
  if (doc.path) return path.basename(doc.path);
  if (doc.importedFrom) return path.basename(doc.importedFrom) +
    (doc.protectedPath ? (require('./snapshots.js').isSnapshot(doc.protectedPath) ? ' (snapshot)' : ' (working copy)') : ' (imported)');
  return 'Untitled';
}

function updateTitle(doc) {
  doc.win.setTitle(`${documentName(doc)}${doc.dirty ? ' *' : ''} — 1st Draft`);
  chrome.syncCaption(doc, preferences.theme);
  updateRevertMenu(doc);
}

function updateRevertMenu(doc) {
  const available = !!(doc.dirty && (doc.path || doc.importedFrom));
  const item = Menu.getApplicationMenu()?.getMenuItemById('file-revert');
  if (item && doc.win.isFocused()) item.enabled = available;
  if (available === doc.canRevert) return;
  doc.canRevert = available;
  if (doc.ready && chrome.customFrame)
    doc.win.webContents.send('chrome:menus', chrome.applicationRows(doc));
}

function sendMenu(doc, action) {
  doc.win.webContents.send('menu:action', action);
}

// A failed external Open can be the very first action. Give its message a
// document window, and deliver it after that window has installed its UI.
function reportError(doc, title, detail, optOut) {
  if (!doc || doc.win.isDestroyed()) doc = createWindow();
  const message = { title, detail, optOut };
  if (doc.ready) doc.win.webContents.send('app:notice', message);
  else doc.pendingNotices.push(message);
}

// ---- closing and quitting ----
function askClose(doc, canKeep) {
  doc.confirming = true;
  doc.win.focus();
  return new Promise(resolve => {
    doc.closeReply = resolve;
    doc.win.webContents.send('app:confirm-close', documentName(doc), canKeep);
  });
}
function finishClose(doc) {
  doc.allowClose = true;
  doc.win.close();
}
// Two quick title-bar clicks are processed in order, so the second may
// become the final window and retain the session.
let closeQueue = Promise.resolve();
function enqueueWindowClose(doc) {
  if (doc.closeQueued || flags.quitting) return;
  doc.closeQueued = true;
  closeQueue = closeQueue.then(async () => {
    if (doc.win.isDestroyed() || flags.quitting) return;
    if (documents.size === 1 && !doc.keepWindow) await requestQuit();
    else await closeOne(doc);
  }).catch(error => session.warning(doc, error)).finally(() => { doc.closeQueued = false; });
}
async function closeOne(doc) {
  if (doc.closing || flags.quitting) return;
  doc.closing = true;
  try {
    await doc.whenShown;
    await doc.importing;
    if (doc.win.isDestroyed() || (doc.dirty && await askClose(doc, false) === 'cancel')) return;
    try { await session.store.change(next => next.delete(doc.id)); }
    catch (error) {
      const result = await dialog.showMessageBox(doc.win, {
        type: 'warning', title: 'Could not update the session', message: error.message,
        detail: 'This document may appear again at startup if you close it now.',
        buttons: ['Keep window open', 'Close anyway'], defaultId: 0, cancelId: 0,
      });
      if (result.response !== 1) return;
    }
    if (!doc.dirty) await require('./snapshots.js').closing(doc);
    if (doc.keepWindow && documents.size === 1) {
      // Ctrl+W closes the document. The replacement is a fresh document
      // with this window's layout, even if another window was resized last.
      const next = preferences.settings.startup === 'restore' ? { ...frameOf(doc), zoom: doc.zoom } : null;
      createWindow(undefined, next);
    }
    const closed = new Promise(resolve => doc.win.once('closed', resolve));
    finishClose(doc);
    await closed;
  } catch (error) { session.warning(doc, error); }
  finally { doc.closing = doc.confirming = doc.keepWindow = false; }
}
async function requestQuit() {
  if (flags.quitting || flags.quitCommitted) return;
  const closing = [...documents.values()].find(doc => doc.closing);
  if (closing) { closing.win.focus(); return; }
  flags.quitting = true;
  const records = [];
  try {
    await session.started();
    const store = session.store;
    const active = focused()?.id || store.active;
    for (const doc of documents.values()) {
      await doc.whenShown;
      await doc.importing;
      if (doc.win.isDestroyed()) continue;
      const choice = doc.dirty ? await askClose(doc, preferences.settings.startup === 'restore') : 'saved';
      if (choice === 'cancel') return;
      records.push({ doc, choice });
      doc.win.setEnabled(false);
    }
    store.focus(active);
    // Where the windows are now is where they return (main/window-frame.js).
    // The window being worked in is recorded on its own as well: a session
    // that ends with no document to bring back still has a window to place.
    const front = records.find(({ doc }) => doc.id === active) || records[0];
    store.place(front ? frameOf(front.doc) : null);
    try {
      await store.change(next => {
        for (const { doc, choice } of records) {
          if (doc.recoveryFailed) continue;
          if (choice === 'keep') {
            // The draft was written when it last changed; the window may have moved since.
            const kept = next.get(doc.id);
            if (kept) next.set(doc.id, { ...kept, frame: frameOf(doc) });
            continue;
          }
          if (doc.path || doc.importedFrom) next.set(doc.id, { ...session.record(doc), snapshot: null });
          else next.delete(doc.id);
        }
      });
    } catch (error) {
      const answer = await dialog.showMessageBox({
        type: 'warning', title: 'Could not update the session', message: error.message,
        detail: 'Your saved documents are on disk. Quitting now will leave the last recovery session in place.',
        buttons: ['Return to 1st Draft', 'Quit anyway'], defaultId: 0, cancelId: 0,
      });
      if (answer.response !== 1) return;
    }
    await Promise.all(records.map(({ doc }) => doc.dirty ? null : require('./snapshots.js').closing(doc)));
    flags.quitCommitted = true;
    for (const { doc } of records) finishClose(doc);
    app.quit();
  } finally {
    if (!flags.quitCommitted) {
      flags.quitting = false;
      for (const doc of documents.values()) {
        doc.confirming = false;
        if (!doc.win.isDestroyed()) doc.win.setEnabled(true);
      }
    }
  }
}

// ---- creating and showing ----
const initialWindowWidth = 1100;
const openingHeight = width => Math.round(width * 9 / 16);
const OPENING_MIN_WIDTH = 1024, OPENING_MAX_WIDTH = 1440;

// Taskbar pinning. The portable .exe unpacks the app to a temporary folder
// and runs it from there, so Windows would otherwise pin that temporary copy,
// which is gone after quitting. These window properties tell the taskbar to
// pin and relaunch the portable .exe the user keeps instead.
//
// The taskbar icon comes from Data/1st Draft.ico, a copy of the app icon that
// stays put when the .exe is replaced or renamed. Windows caches the icon of
// an app ID, and an icon read from a file that later disappears shows as a
// blank page.
let relaunchIcon;
function taskbarIcon(launcher) {
  if (relaunchIcon !== undefined) return relaunchIcon;
  relaunchIcon = launcher;
  try {
    const bundled = fs.readFileSync(path.join(ROOT, 'dist', 'icon.ico'));
    const target = path.join(dataDir(), '1st Draft.ico');
    let current = null;
    try { current = fs.readFileSync(target); } catch { /* first run */ }
    if (!current || !current.equals(bundled)) fs.writeFileSync(target, bundled);
    relaunchIcon = target;
  } catch { /* read-only folder: use the icon inside the .exe */ }
  return relaunchIcon;
}
function pinToLauncher(win) {
  const launcher = process.env.PORTABLE_EXECUTABLE_FILE;
  if (process.platform !== 'win32' || !launcher) return;
  win.setAppDetails({
    appId: APP_ID, appIconPath: taskbarIcon(launcher), appIconIndex: 0,
    relaunchCommand: '"' + launcher + '"', relaunchDisplayName: '1st Draft',
  });
}

// `frame` is where a restored window was (main/window-frame.js). A window
// made for any other reason opens at the opening size.
let nextFrame = null;
function placeNext(frame) { nextFrame = frame || null; }
function createWindow(id = crypto.randomUUID(), frame = null) {
  frame ||= nextFrame;
  nextFrame = null;
  const win = new BrowserWindow({
    width: initialWindowWidth,
    height: openingHeight(initialWindowWidth),
    minWidth: 480,
    minHeight: 400,
    ...chrome.frameOptions(preferences.theme),
    show: false,
    icon: path.join(ROOT, 'dist', 'icon.png'),
    // Chromium also paints this color behind the print margins. The screen
    // stylesheet provides the dark canvas before a document window is shown.
    backgroundColor: '#ffffff',
    webPreferences: {
      preload: path.join(ROOT, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: true,
      // Electron starts with no font for the generic families, and on
      // Windows the generic monospace then falls back to the serif face, so
      // Font → Monospace showed serif text. Name the Windows faces outright.
      defaultFontFamily: {
        standard: 'Times New Roman', serif: 'Times New Roman', sansSerif: 'Arial', monospace: 'Consolas',
      },
    },
  });
  pinToLauncher(win);
  const doc = {
    win,
    id,
    frame,
    path: null,
    dirty: false,
    pristine: true,
    ready: false,
    pendingDocument: null,
    pendingImport: null,
    importedFrom: null,
    protectedPath: null,
    fileDigest: null,
    shown: false,
    pendingNotices: [],
    confirming: false,
    allowClose: false,
    keepWindow: false,
  };
  doc.whenShown = new Promise(resolve => { doc.didShow = resolve; });
  documents.set(win, doc);
  if (chrome.customFrame) win.removeMenu();
  updateTitle(doc);
  // Keep the plain-text paste shortcut available in the focused editing surface.
  win.webContents.on('before-input-event', (event, input) => {
    const modifier = process.platform === 'darwin' ? input.meta : input.control;
    if (input.type === 'keyDown' && modifier && input.shift && !input.alt && input.key.toLowerCase() === 'v') {
      event.preventDefault();
      win.webContents.pasteAndMatchStyle();
    }
  });
  win.on('page-title-updated', event => event.preventDefault());
  // A minimized window no longer says whether it was maximized.
  win.on('maximize', () => { doc.maximized = true; });
  win.on('unmaximize', () => { doc.maximized = false; });
  win.on('blur', () => { doc.contextCommands = null; chrome.syncCaption(doc, preferences.theme); });
  win.on('focus', () => {
    updateRevertMenu(doc);
    chrome.syncCaption(doc, preferences.theme);
    if (!flags.quitting) session.store?.focus(doc.id);
  });
  win.on('close', event => {
    if (doc.allowClose) return;
    event.preventDefault();
    enqueueWindowClose(doc);
  });
  win.on('closed', () => {
    doc.didShow();
    doc.importFinished?.();
    doc.closeReply?.('cancel');
    documents.delete(win);
  });

  win.webContents.on('context-menu', (_event, params) => {
    if (doc.confirming) return;
    const list = doc.contextList;
    doc.contextList = null;
    const template = buildContextMenuTemplate({ ...params, list }, {
      replaceMisspelling: word => win.webContents.replaceMisspelling(word),
      ignoreWord: word => sendMenu(doc, { action: 'spelling:ignore', word }),
      command: action => sendMenu(doc, action),
    });
    const note = /#fd-en-([a-f0-9-]{36})$/i.exec(params.linkURL || '');
    if (note) template.unshift({ label: 'Edit Note', click: () => sendMenu(doc, { action: 'endnote:edit', key: note[1] }) }, { type: 'separator' });
    chrome.showContext(doc, template, params);
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });
  win.loadFile(path.join(ROOT, 'dist', 'index.html'));
  return doc;
}

// A window's frame for the session: where it is while neither maximized nor
// minimized, and whether it is maximized. A window snapped to half the screen
// is recorded where it is; its "normal" bounds are those from before the snap.
function frameOf(doc) {
  const { win } = doc;
  if (win.isDestroyed()) return null;
  if (!doc.shown) return doc.frame || null;
  const minimized = win.isMinimized();
  const maximized = minimized ? !!doc.maximized : win.isMaximized();
  const { x, y, width, height } = maximized || minimized || win.isFullScreen() ? win.getNormalBounds() : win.getBounds();
  return { x, y, width, height, maximized, panel: doc.panel };
}

// A restored window returns to its frame. Returns false when it has none that
// can be used, and the window then opens the ordinary way.
function showRestored(doc) {
  const { win } = doc;
  const [minWidth, minHeight] = win.getMinimumSize();
  const saved = placement(doc.frame, screen.getAllDisplays().map(display => display.workArea), [minWidth, minHeight]);
  if (!saved) return false;
  const { bounds } = saved;
  if (bounds.width < minWidth || bounds.height < minHeight)
    win.setMinimumSize(Math.min(bounds.width, minWidth), Math.min(bounds.height, minHeight));
  win.setBounds(bounds);
  // A window sent to a screen with another scaling can come out a different
  // size the first time; asking again settles it.
  const now = win.getBounds();
  if (now.width !== bounds.width || now.height !== bounds.height) win.setBounds(bounds);
  doc.shown = true;
  if (saved.maximized) win.maximize();
  win.show();
  doc.didShow();
  return true;
}

function fitAndShow(doc, requestedWidth) {
  if (doc.shown) return;
  if (doc.frame && showRestored(doc)) return;
  const { win } = doc, frame = win.getBounds();
  const area = screen.getDisplayMatching(frame).workArea;
  const border = frame.width - win.getContentBounds().width;
  const ideal = Number.isFinite(requestedWidth) ? Math.ceil(requestedWidth) + border : frame.width;
  const [minWidth, minHeight] = win.getMinimumSize();
  // The whole window opens at 16:9, sized from the toolbar but never
  // narrower than 576p (1,024 x 576) or wider than 810p (1,440 x 810). A
  // smaller screen still wins.
  const width = Math.min(area.width, Math.max(minWidth, OPENING_MIN_WIDTH, Math.min(OPENING_MAX_WIDTH, ideal)));
  const height = Math.min(area.height, Math.max(minHeight, openingHeight(width)));
  if (width < minWidth || height < minHeight)
    win.setMinimumSize(Math.min(width, minWidth), Math.min(height, minHeight));
  const x = Math.max(area.x, Math.min(area.x + area.width - width, Math.round(frame.x + (frame.width - width) / 2)));
  const y = Math.max(area.y, Math.min(area.y + area.height - height, Math.round(frame.y + (frame.height - height) / 2)));
  win.setBounds({ x, y, width, height });
  doc.shown = true;
  win.show();
  doc.didShow();
}

function register() {
  ipcMain.on('menu:contextList', (event, target) => {
    const doc = documents.get(BrowserWindow.fromWebContents(event.sender));
    if (doc) doc.contextList = target;
    event.returnValue = true;
  });
  handleDocument('window:fit', (doc, width) => fitAndShow(doc, width));
  handleDocument('window:ready', (doc, width) => {
    doc.ready = true;
    chrome.syncCaption(doc, preferences.theme);
    doc.win.webContents.send('preferences:changed', preferences.snapshot());
    doc.win.webContents.send('toolbar:layout', preferences.toolbarLayout());
    doc.win.webContents.send('fonts:recent', preferences.recentFonts);
    for (const notice of doc.pendingNotices.splice(0)) doc.win.webContents.send('app:notice', notice);
    if (doc.pendingDraft) {
      doc.win.webContents.send('session:restore', doc.pendingDraft);
      doc.pendingDraft = null;
    } else if (doc.pendingDocument) {
      doc.win.webContents.send('doc:load', { ...doc.pendingDocument, startup: true });
      doc.pendingDocument = null;
    } else fitAndShow(doc, width);
  });
  handleDocument('app:close-choice', (doc, choice) => {
    if (!doc.closeReply) return;
    if (choice === 'keep' && (!flags.quitting || !doc.dirty)) choice = 'cancel';
    if (choice === 'saved' && doc.dirty) choice = 'cancel';
    const finish = doc.closeReply;
    doc.closeReply = null;
    finish(['discard', 'saved', 'keep'].includes(choice) ? choice : 'cancel');
  });
}

Object.assign(module.exports, {
  flags, all, count, first, forWindow, focused, broadcast, handleDocument, onDocument,
  documentName, updateTitle, sendMenu, reportError, requestQuit, createWindow, placeNext, frameOf, register,
});

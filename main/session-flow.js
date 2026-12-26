// Session restore and crash recovery: which documents were open, and the
// recovery snapshot of each unsaved one (stored by session.js in Data/).
const { dialog } = require('electron');
const { createSession } = require('./session.js');
const { dataDir } = require('./paths.js');
const { atomicWrite, sameFile } = require('./file-io.js');
const windows = require('./windows.js');
const preferences = require('./preferences.js');

let store;
let startup = Promise.resolve();

// `frame` is where the document's window is (main/window-frame.js), so that a
// restored session puts it back there.
const record = doc => ({
  id: doc.id, path: doc.path, importedFrom: doc.importedFrom,
  protectedPath: doc.protectedPath, fileDigest: doc.fileDigest, resourceBase: doc.resourceBase || null,
  frame: windows.frameOf(doc),
});

function warning(doc, error) {
  if (doc.sessionWarning || doc.win.isDestroyed()) return;
  doc.sessionWarning = true;
  windows.reportError(doc, 'Could not update session recovery', error.message);
}

// A saved document is remembered without a snapshot.
function rememberClean(doc) {
  if (doc.restoring || doc.pendingImport || doc.dirty || !store) return;
  if (!doc.path && !doc.importedFrom) return;
  store.save(record(doc), null).catch(error => warning(doc, error));
}

function init() {
  store = createSession(dataDir(), atomicWrite);
}

async function start(file, openFile) {
  await store.load();
  let previous = store.list();
  const active = store.active;
  let restore = preferences.settings.startup === 'restore';
  const drafts = previous.filter(item => item.snapshot);
  if (!restore && drafts.length) {
    const answer = await dialog.showMessageBox({
      type: 'question', title: 'Recover unsaved work',
      message: '1st Draft found unsaved work from your previous session.',
      detail: 'Restore the session to recover your edits. Starting a new session discards those recovery copies.',
      buttons: ['Restore session', 'Start new session'], defaultId: 0, cancelId: 0, noLink: true,
    });
    restore = answer.response === 0;
  }
  if (!restore) preferences.startFreshPanel();
  if (!restore && previous.length) { await store.change(next => next.clear()); previous = []; }
  // A restored session with no document in it still returns its one window
  // to where the last window was.
  if (restore && !previous.length) windows.placeNext(store.frame);
  for (const item of previous) {
    if (!item.snapshot) {
      const original = item.path || item.importedFrom;
      if (original) await openFile(original, null, item.id, item.frame);
    } else {
      try {
        const snapshot = await store.readDraft(item.snapshot);
        const doc = windows.createWindow(item.id, item.frame);
        Object.assign(doc, {
          path: item.path, importedFrom: item.importedFrom, protectedPath: item.protectedPath,
          fileDigest: item.fileDigest, resourceBase: item.resourceBase, dirty: true, pristine: false, restoring: true,
        });
        doc.pendingDraft = { snapshot, path: doc.path, importedFrom: doc.importedFrom };
        windows.updateTitle(doc);
      } catch (error) { windows.reportError(windows.first(), 'Could not read a recovered draft', error.message); }
    }
  }
  store.sweep().catch(() => {});
  const open = [...windows.all()].find(doc => file && [doc.path, doc.pendingImport, doc.importedFrom].some(p => sameFile(file, p)));
  if (file && !open) await openFile(file);
  else if (!windows.count()) windows.createWindow();
  else {
    const target = open || [...windows.all()].find(doc => doc.id === active);
    if (target) Promise.all([...windows.all()].map(doc => doc.whenShown)).then(() => {
      if (!target.win.isDestroyed() && !windows.flags.quitting) target.win.focus();
    });
  }
  // Only the first window of a session without documents takes the last frame.
  windows.placeNext(null);
}

function register(handleDocument) {
  handleDocument('session:draft', async (doc, draft) => {
    if (doc.restoring || !doc.dirty || !draft?.content || doc.allowClose) return {};
    // The renderer omits unchanged embedded fonts; the snapshot file still
    // holds the complete draft.
    if (Array.isArray(draft.fonts)) doc.draftFonts = draft.fonts;
    else draft = { ...draft, fonts: doc.draftFonts || [] };
    try {
      const size = await store.save(record(doc), draft);
      doc.sessionWarning = false;
      return { size };
    } catch (error) { warning(doc, error); return { error: error.message }; }
  });
  handleDocument('session:restored', (doc, error) => {
    doc.restoring = false;
    if (error) {
      doc.recoveryFailed = true;
      doc.dirty = false;
      doc.path = doc.importedFrom = null;
      windows.reportError(doc, 'Could not open the recovered draft', error);
    }
    windows.updateTitle(doc);
  });
}

Object.assign(module.exports, {
  init, start, register, record, warning, rememberClean,
  setStartup(task) { startup = task; },
  started: () => startup,
});
Object.defineProperty(module.exports, 'store', { get: () => store, enumerable: true });

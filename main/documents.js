// Opening, saving, exporting and printing documents. All dialogs and file
// access happen here; the editor window sends its content as bytes or text.
const { app, dialog, clipboard, ipcMain, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { pathToFileURL, fileURLToPath } = require('node:url');
const { isOdt, isDocx, isDocument } = require('../shared/file-types.js');
const { digest, sameFile, atomicWrite, withExtension, suggestedPath, decodeText } = require('./file-io.js');
const { isInside } = require('./paths.js');
const recents = require('./recents.js');
const windows = require('./windows.js');
const session = require('./session-flow.js');
const menu = require('./menu.js');
const snapshots = require('./snapshots.js');
const preferences = require('./preferences.js');

const ODT_FILTER = [{ name: 'OpenDocument Text', extensions: ['odt'] }];
const OPEN_FILTERS = [
  { name: 'Documents', extensions: ['odt', 'docx', 'md', 'markdown', 'html', 'htm', 'txt', 'rtf'] },
  ...ODT_FILTER,
  { name: 'Word document', extensions: ['docx'] },
  { name: 'Markdown', extensions: ['md', 'markdown'] },
  { name: 'HTML document', extensions: ['html', 'htm'] },
  { name: 'Plain text', extensions: ['txt'] },
  { name: 'Rich Text Format', extensions: ['rtf'] },
  { name: 'All files', extensions: ['*'] },
];
// The shared @page rule supplies the margins and footer. Request the matching
// sheet from each output device so Chromium can render at actual size.
const PRINT_OPTIONS = { pageSize: 'Letter', landscape: false, printBackground: true };
const PDF_OPTIONS = { ...PRINT_OPTIONS, preferCSSPageSize: true, displayHeaderFooter: false };
const IMAGE_TYPES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif' };

// The preview, the printer and PDF export render the same live document.
// Scope a footer override to one job so a simultaneous export stays numbered.
function withPrintLayout(doc, removePageNumbers, render) {
  const job = (doc.printQueue || Promise.resolve()).then(async () => {
    const contents = doc.win.webContents;
    const sheet = removePageNumbers
      ? await contents.insertCSS('@page { @bottom-center { content: none !important; } }')
      : null;
    try { return await render(contents); }
    finally {
      if (sheet && !contents.isDestroyed()) await contents.removeInsertedCSS(sheet);
    }
  });
  doc.printQueue = job.then(() => {}, () => {});
  return job;
}

function sendToPrinter(doc, options) {
  return withPrintLayout(doc, preferences.settings.removePrintPageNumbers, contents =>
    new Promise((resolve, reject) => {
      contents.print({ ...PRINT_OPTIONS, ...options }, (success, reason) => {
        if (success) resolve();
        else reject(new Error(reason || 'Check the selected printer and try again.'));
      });
    }));
}

// File → Print Preview and File → Print… use the PDF page layout with the
// selected print footer, shown read-only in Chromium's PDF viewer under
// a bar of our own: printer, copies and Print. Printing goes straight to the
// chosen printer, so the Windows print dialog (which can never show a
// preview for this kind of app) only opens for More settings…. The PDF is a
// temporary file, deleted when the preview closes. Each document window has
// at most one preview; asking again redraws it.
const PREVIEW_PAGE = path.join(__dirname, 'preview', 'preview.html');
// Content size for a Letter page (816 × 1056 px) at 67%: 547 × 708, plus the
// thumbnails, the viewer's toolbar and our Print bar.
const PREVIEW_SIZE = { width: 800, height: 860 };
const NARROW_THUMBNAILS = `new Promise(done => {
  let tries = 0;
  (function narrow() {
    const root = document.querySelector('pdf-viewer')?.shadowRoot;
    const box = root?.querySelector('#sidenav-container'), nav = root?.querySelector('#sidenav');
    if (box && nav) { box.style.width = nav.style.width = nav.style.minWidth = '168px'; return done(true); }
    if (++tries < 60) setTimeout(narrow, 50); else done(false);
  })();
})`;
let lastPrinter = null;
async function printPreview(doc, title, refreshWindow) {
  const request = doc.previewRequest = Symbol();
  const current = () => doc.previewRequest === request && !doc.win.isDestroyed() && !refreshWindow?.isDestroyed();
  const removePageNumbers = preferences.settings.removePrintPageNumbers;
  const file = path.join(app.getPath('temp'), `1st Draft preview ${crypto.randomUUID()}.pdf`);
  try {
    const pdf = await withPrintLayout(doc, removePageNumbers, contents => contents.printToPDF(PDF_OPTIONS));
    if (!current()) return;
    await fs.promises.writeFile(file, pdf);
  } catch (error) {
    if (current()) windows.reportError(doc, 'Could not show the print preview', error.message);
    return;
  }
  if (!current() || removePageNumbers !== preferences.settings.removePrintPageNumbers) {
    await fs.promises.rm(file, { force: true }).catch(() => {});
    if (current()) return printPreview(doc, title, refreshWindow);
    return;
  }
  const caption = 'Print Preview' + (title ? ' — ' + title : '');
  let win = doc.previewWindow;
  const fresh = !win || win.isDestroyed();
  if (fresh) {
    // One whole Letter page at 67% beside narrower thumbnails, inside the
    // screen's work area, centered on it.
    const work = require('electron').screen.getDisplayMatching(doc.win.getBounds()).workArea;
    const width = Math.min(work.width - 16, PREVIEW_SIZE.width), height = Math.min(work.height - 48, PREVIEW_SIZE.height);
    win = doc.previewWindow = new BrowserWindow({
      parent: doc.win, width, height, useContentSize: true,
      x: Math.round(work.x + (work.width - width) / 2), y: Math.round(work.y + Math.max(8, (work.height - height - 40) / 2)),
      minWidth: 480, minHeight: 300, title: caption, show: false, autoHideMenuBar: true,
      icon: path.join(__dirname, '..', 'dist', 'icon.png'), backgroundColor: '#525659',
      webPreferences: { plugins: true, contextIsolation: true, nodeIntegration: false, sandbox: true,
        preload: path.join(__dirname, 'preview', 'preview-preload.js') },
    });
    // Chromium's viewer gives its thumbnails 300 px; 168 px is plenty.
    win.webContents.on('did-frame-finish-load', (_event, isMainFrame, processId, routingId) => {
      if (isMainFrame) return;
      const frame = require('electron').webFrameMain.fromId(processId, routingId);
      if (frame?.url.startsWith('chrome-extension://')) frame.executeJavaScript(NARROW_THUMBNAILS).catch(() => {});
    });
    win.removeMenu();
    win.previewOf = doc;
    // The title stays "Print Preview — name", not the temporary file's name.
    win.on('page-title-updated', event => event.preventDefault());
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', event => event.preventDefault());
    // The pages frame shows only the preview PDF (the PDF viewer's own
    // frames are internal chrome-extension: pages).
    win.webContents.on('will-frame-navigate', event => {
      if (event.isMainFrame) return;
      if (/^(?:https?|file|ftp|data|javascript):/i.test(event.url) && event.url.replace(/#.*$/, '') !== pathToFileURL(win.previewFile || '').href)
        event.preventDefault();
    });
    win.once('ready-to-show', () => win.show());
    win.on('closed', () => {
      if (win.previewFile) fs.promises.rm(win.previewFile, { force: true }).catch(() => {});
      if (doc.previewWindow === win) doc.previewWindow = null;
    });
  } else if (!refreshWindow) win.focus();
  win.previewTitle = title;
  const previous = win.previewFile;
  win.previewFile = file;
  win.setTitle(caption);
  try {
    if (fresh) win.previewReady = win.loadFile(PREVIEW_PAGE);
    await win.previewReady;
    if (current() && !win.isDestroyed()) win.webContents.send('preview:file', pathToFileURL(file).href + '#zoom=67');
  } catch (error) { if (!win.isDestroyed()) windows.reportError(doc, 'Could not show the print preview', error.message); }
  if (previous) setTimeout(() => fs.promises.rm(previous, { force: true }).catch(() => {}), 1500);
  return { file };
}
function refreshPrintPreviews() {
  for (const doc of windows.all()) {
    const win = doc.previewWindow;
    if (win && !win.isDestroyed()) void printPreview(doc, win.previewTitle, win);
  }
}
// The document whose preview sent a request.
function previewDocument(event) {
  const win = BrowserWindow.fromWebContents(event.sender);
  const doc = win?.previewOf;
  return doc && !doc.win.isDestroyed() && doc.previewWindow === win ? doc : null;
}
function registerPreview() {
  ipcMain.handle('preview:printers', async event => {
    const doc = previewDocument(event);
    if (!doc) return { printers: [] };
    const printers = await doc.win.webContents.getPrintersAsync();
    const chosen = printers.find(p => p.name === lastPrinter)?.name
      ?? printers.find(p => p.isDefault)?.name ?? printers[0]?.name ?? null;
    return { printers: printers.map(({ name, displayName }) => ({ name, displayName })), chosen };
  });
  ipcMain.handle('preview:print', async (event, options) => {
    const doc = previewDocument(event);
    if (!doc) return { error: 'The document window is closed.' };
    const deviceName = typeof options?.deviceName === 'string' ? options.deviceName : '';
    const copies = Number.isInteger(options?.copies) && options.copies >= 1 && options.copies <= 99 ? options.copies : 1;
    if (deviceName) lastPrinter = deviceName;
    try { await sendToPrinter(doc, { silent: true, deviceName, copies }); return {}; }
    catch (error) { return { error: error.message }; }
  });
  // The Windows print dialog, for two-sided printing, trays and the like.
  ipcMain.handle('preview:printerSettings', event => {
    const doc = previewDocument(event);
    if (doc) return printWithDialog(doc);
  });
  ipcMain.handle('preview:close', event => { BrowserWindow.fromWebContents(event.sender)?.close(); });
}
async function printWithDialog(doc) {
  try { await sendToPrinter(doc, { silent: false }); }
  catch (error) {
    if (!doc.win.isDestroyed() && !/cancelled|canceled/i.test(error.message))
      windows.reportError(doc, 'Could not print the document', error.message);
  }
}

function pushRecent(file) {
  if (recents.push(file)) menu.build();
}

// What to say when a file cannot be read. A file that is gone (moved,
// renamed or deleted) is named plainly and leaves Open Recent (3.11.0);
// one on a drive that is not connected stays, because it will be back.
function openFailure(filePath, err) {
  if (err.code !== 'ENOENT') return ['Could not open the document', `${filePath}\n${err.message}`];
  const drive = path.parse(filePath).root;
  if (drive && !fs.existsSync(drive))
    return ['Could not open the document', `${filePath}\n\nThe drive ${drive} is not connected. Connect it and try again.`];
  const listed = recents.remove(filePath);
  if (listed) menu.build();
  return ['Could not find the document', `${filePath}\n\nIt may have been moved, renamed or deleted.` +
    (listed ? ' It has been taken off the Open Recent list.' : '')];
}

// Read before choosing the destination. A user can type into, or close, a
// formerly blank window while a file on a slow drive is being read.
// `frame` places the window of a document that a restored session brings back.
async function openFile(filePath, source = null, restoreId = null, frame = null) {
  const odt = isOdt(filePath);
  let content, onDisk;
  try {
    content = await fs.promises.readFile(filePath);
    onDisk = digest(content);
    if (!odt && !isDocx(filePath)) content = decodeText(content);
  } catch (err) {
    if (restoreId) await session.store.change(next => next.delete(restoreId)).catch(() => {});
    windows.reportError(source || windows.first(), ...openFailure(filePath, err));
    return { canceled: true };
  }
  if (source?.win.isDestroyed()) return { canceled: true };
  const reuse = source?.pristine && !source.pendingImport && !source.path && !source.dirty;
  const doc = reuse ? source : windows.createWindow(restoreId || undefined, frame);
  doc.reopening = !!restoreId;
  doc.pristine = false;
  doc.pendingImport = filePath;
  doc.importing = new Promise(resolve => { doc.importFinished = resolve; });
  doc.resourceBase = filePath;
  doc.fileDigest = onDisk;
  // A snapshot from the Backup folder opens as a copy: Save asks for a name,
  // so the snapshot itself never changes.
  const payload = { path: filePath, content, odt, docx: isDocx(filePath), snapshot: odt && snapshots.isSnapshot(filePath) };
  if (doc.ready) doc.win.webContents.send('doc:load', payload);
  else doc.pendingDocument = payload;
  return { loaded: true };
}

// A file passed on the command line, or by a second launch.
function findFileArg(argv) {
  const hit = argv.slice(app.isPackaged ? 1 : 2).find(a => isDocument(a) && fs.existsSync(a));
  return hit ? path.resolve(hit) : null;
}
// A document that is already open comes to the front instead of opening
// twice. If another program has changed the file since, the window no longer
// shows what is on disk, and the file opens anew.
async function openOnce(file, source) {
  const holders = [...windows.all()].filter(doc => [doc.path, doc.pendingImport, doc.importedFrom].some(p => sameFile(file, p)));
  const onDisk = holders.length ? await fs.promises.readFile(file).then(digest, () => null) : null;
  const open = holders.find(doc => !onDisk || !doc.fileDigest || doc.fileDigest === onDisk);
  if (!open || open.win.isDestroyed()) return openFile(file, source);
  if (open.win.isMinimized()) open.win.restore();
  open.win.focus();
  return { loaded: true };
}
function launchDocument(filePath) {
  if (windows.flags.quitting) return;
  if (filePath) void openOnce(filePath);
  else windows.createWindow();
}

// A Writer or Word document opens as a copy, so its original is never
// overwritten. The notice can be turned off from the notice or Settings.
function explainCopy(doc, info) {
  if (require('./preferences.js').settings.importNotice === false) return;
  // Rich Text (3.11.0) brings less with it than Writer or Word.
  if (info?.kind === 'rtf') {
    windows.reportError(doc, 'Opened as a copy',
      '1st Draft keeps the text of a Rich Text file with its headings, bold, italic and underline, links, lists and notes. Pictures, comments, table grids and other formatting are not imported. Save will ask for a new filename.',
      'importNotice');
    return;
  }
  const tracked = Number(info?.trackedChanges) > 0 ? '\n\nTracked changes were accepted.' : '';
  windows.reportError(doc, 'Opened as a copy',
    '1st Draft keeps the text, styles, notes and comments. Other formatting and layout are not imported and won\'t be saved. Save will ask for a new filename.' + tracked,
    'importNotice');
}

async function writeOdt(doc, chosen, bytes, clean = false) {
  try {
    const file = withExtension(chosen, 'odt');
    if (sameFile(file, doc.protectedPath)) throw Error('Choose a different filename to keep the original Writer document.');
    if (clean && (sameFile(file, doc.path) || sameFile(file, doc.importedFrom))) throw Error('Give the clean copy its own filename.');
    const data = Buffer.from(bytes);
    await atomicWrite(file, data, async () => {
      if (sameFile(file, doc.path) && doc.fileDigest) {
        let current;
        try { current = digest(await fs.promises.readFile(file)); }
        catch (err) { if (err.code !== 'ENOENT') throw err; }
        if (current && current !== doc.fileDigest)
          throw Error('This file has changed on disk since you opened it. Use Save As to keep both versions, or reopen the file to use the changes on disk.');
      }
    });
    if (!clean) {
      doc.path = file;
      doc.fileDigest = digest(data);
      doc.importedFrom = null;
      windows.updateTitle(doc);
    }
    pushRecent(file);
    return { path: file };
  } catch (err) {
    windows.reportError(doc, 'Could not save the document', err.message);
    return { canceled: true };
  }
}

async function exportFile(doc, ext, suggestedName, makeData) {
  const label = ext === 'docx' ? 'Word' : ext.toUpperCase();
  const result = await dialog.showSaveDialog(doc.win, {
    title: 'Export as ' + label,
    defaultPath: suggestedPath(doc.path || doc.importedFrom || suggestedName, ext),
    filters: [{ name: label + ' document', extensions: ext === 'html' ? ['html', 'htm'] : [ext] }],
  });
  if (result.canceled || !result.filePath || doc.win.isDestroyed()) return { canceled: true };
  try {
    const file = withExtension(result.filePath, ext);
    if ([doc.path, doc.protectedPath, doc.importedFrom].some(source => sameFile(file, source)))
      throw Error('Give the exported document its own filename.');
    await atomicWrite(file, await makeData());
    return { path: file };
  } catch (err) { windows.reportError(doc, 'Could not export ' + label, err.message); return { canceled: true }; }
}

// A picture referenced by a relative path, from the document's own folder or
// below. Anything else stays a link.
async function readImage(doc, src) {
  const source = doc.resourceBase || doc.path || doc.importedFrom;
  if (!source || typeof src !== 'string' || /^[a-z][a-z0-9+.-]*:/i.test(src) || src.startsWith('//')) return null;
  let url;
  try {
    url = new URL(src, pathToFileURL(source));
    if (url.protocol !== 'file:') return null;
    const file = fileURLToPath(url), type = IMAGE_TYPES[path.extname(file).toLowerCase()];
    if (!type || !isInside(path.relative(path.dirname(source), file))) return { url: url.href };
    const data = await fs.promises.readFile(file);
    const head = data.subarray(0, 12);
    const valid = head.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))
      || (head[0] === 255 && head[1] === 216) || head.toString('ascii', 0, 3) === 'GIF' || head.toString('ascii', 8, 12) === 'WEBP';
    return valid ? { bytes: data, type } : { url: url.href };
  } catch { return url ? { url: url.href } : null; }
}

// Files dropped on a document window (3.11.0) open as File → Open would open
// them: the first takes the place of a blank, untouched window, the rest get
// windows of their own, and one that is already open comes to the front.
const DROP_LIMIT = 12;
async function openDropped(doc, files) {
  if (doc.confirming || windows.flags.quitting || !Array.isArray(files)) return { opened: 0 };
  let opened = 0;
  for (const file of files.slice(0, DROP_LIMIT)) {
    if (typeof file !== 'string' || !path.isAbsolute(file) || !isDocument(file)) continue;
    await openOnce(file, doc.win.isDestroyed() ? null : doc);
    opened++;
  }
  return { opened };
}

// File → Open starts in the folder of the last document opened or saved.
// Without a folder Electron would start in Downloads every time.
async function openFolder() {
  for (const file of recents.list()) {
    const folder = path.dirname(file);
    if (await fs.promises.access(folder).then(() => true, () => false)) return folder;
  }
  return app.getPath('documents');
}

// For Paste as Markdown and Paste as HTML Source.
async function readClipboard() {
  const data = { text: '', html: '' };
  for (const item of await clipboard.read()) {
    if (!data.text && item.types.includes('text/plain')) data.text = await (await item.getType('text/plain')).text();
    if (!data.html && item.types.includes('text/html')) data.html = await (await item.getType('text/html')).text();
  }
  return data;
}

function register(handleDocument) {
  handleDocument('doc:showOpen', async doc => {
    const result = await dialog.showOpenDialog(doc.win, {
      title: 'Open document', defaultPath: await openFolder(), filters: OPEN_FILTERS, properties: ['openFile'],
    });
    if (result.canceled || !result.filePaths.length || doc.win.isDestroyed()) return { canceled: true };
    return openOnce(result.filePaths[0], doc);
  });
  handleDocument('doc:openDropped', openDropped);
  handleDocument('doc:importResult', (doc, file, error, info = {}) => {
    if (doc.pendingImport !== file) return;
    doc.pendingImport = null;
    doc.importFinished?.();
    const odt = isOdt(file);
    if (error) {
      doc.pristine = !doc.dirty && !doc.path && !doc.importedFrom;
      windows.reportError(doc, odt ? 'Could not open OpenDocument Text' : isDocx(file) ? 'Could not open the Word document' : 'Could not open the document', String(error));
      return;
    }
    const snapshot = odt && snapshots.isSnapshot(file);
    const protectedFile = odt && (!!info?.copy || snapshot);
    doc.path = odt && !protectedFile ? file : null;
    doc.importedFrom = doc.path ? null : file;
    doc.protectedPath = protectedFile ? file : null;
    doc.pristine = false;
    if ((protectedFile || isDocx(file) || info?.kind === 'rtf') && !snapshot) explainCopy(doc, info);
    windows.updateTitle(doc);
    if (!doc.reopening && !snapshot) pushRecent(file);
    doc.reopening = false;
    session.rememberClean(doc);
  });
  handleDocument('doc:readSaved', async doc => {
    const file = doc.path || doc.importedFrom;
    if (!file || !doc.dirty || doc.pendingImport) return { canceled: true };
    const answer = await dialog.showMessageBox(doc.win, {
      type: 'question', title: 'Revert to Saved', message: 'Discard edits and reopen ' + path.basename(file) + '?',
      detail: 'The file on disk will replace this draft and its undo history.', buttons: ['Cancel', 'Revert'],
      defaultId: 0, cancelId: 0, noLink: true,
    });
    if (answer.response !== 1 || doc.win.isDestroyed()) return { canceled: true };
    try {
      const odt = isOdt(file), docx = isDocx(file);
      const data = await fs.promises.readFile(file);
      const content = odt || docx ? data : decodeText(data);
      const token = crypto.randomUUID();
      doc.revertRead = { file, token, fileDigest: digest(data) };
      return { path: file, odt, docx, content, token, snapshot: odt && snapshots.isSnapshot(file) };
    } catch (err) { return { error: err.message }; }
  });
  handleDocument('doc:finishRevert', (doc, token, info) => {
    const read = doc.revertRead;
    if (!read || read.token !== token) return;
    doc.revertRead = null;
    doc.fileDigest = read.fileDigest;
    doc.resourceBase = read.file;
    const snapshot = isOdt(read.file) && snapshots.isSnapshot(read.file);
    const protectedFile = isOdt(read.file) && (!!info?.copy || snapshot);
    if (protectedFile) {
      if (!snapshot && !sameFile(read.file, doc.protectedPath)) explainCopy(doc, info);
      doc.protectedPath = read.file;
    } else if (sameFile(read.file, doc.protectedPath)) {
      doc.protectedPath = null;
    }
    doc.path = isOdt(read.file) && !protectedFile ? read.file : null;
    doc.importedFrom = doc.path ? null : read.file;
    doc.dirty = false;
    doc.pristine = false;
    windows.updateTitle(doc);
    session.rememberClean(doc);
  });
  // The renderer waits synchronously (the edit must be accepted or refused
  // before it lands), but the dialog itself is async so other windows and
  // the main process stay responsive while it is open.
  ipcMain.on('review:confirm-removal', async (event, counts) => {
    const doc = windows.forWindow(BrowserWindow.fromWebContents(event.sender));
    const parts = [];
    for (const name of ['footnote', 'endnote', 'comment']) {
      const n = counts?.[name];
      if (Number.isSafeInteger(n) && n > 0) parts.push(n + ' ' + name + (n === 1 ? '' : 's'));
    }
    if (!doc || !parts.length || doc.win.isDestroyed()) { event.returnValue = false; return; }
    try {
      const answer = await dialog.showMessageBox(doc.win, {
        type: 'question', title: 'Remove annotated text?',
        message: 'This edit will remove ' + new Intl.ListFormat('en').format(parts) + ' from the passage.',
        detail: 'Continue with this edit?', buttons: ['Cancel', 'Continue'], defaultId: 0, cancelId: 0, noLink: true,
      });
      event.returnValue = answer.response === 1;
    } catch { event.returnValue = false; }
  });
  handleDocument('doc:save', (doc, content) =>
    doc.path ? writeOdt(doc, doc.path, content) : { needsPath: true });
  handleDocument('doc:showSaveAs', async (doc, content, suggestedName) => {
    const snapshot = !doc.path && snapshots.isSnapshot(doc.protectedPath);
    const suffix = !doc.path && doc.protectedPath && !snapshot ? ' - 1st Draft' : '';
    // Restoring a snapshot: suggest the document it was taken from.
    const original = snapshot && snapshots.originalOf(doc.protectedPath);
    const result = await dialog.showSaveDialog(doc.win, {
      title: 'Save document as',
      defaultPath: original || suggestedPath(doc.path || doc.importedFrom || suggestedName, 'odt', suffix),
      filters: ODT_FILTER,
    });
    if (result.canceled || !result.filePath || doc.win.isDestroyed()) return { canceled: true };
    return writeOdt(doc, result.filePath, content);
  });
  handleDocument('doc:cleanCopy', async (doc, content) => {
    const result = await dialog.showSaveDialog(doc.win, {
      title: 'Save a Copy Without Comments', defaultPath: suggestedPath(doc.path || doc.importedFrom, 'odt', ' - clean'), filters: ODT_FILTER,
    });
    if (result.canceled || !result.filePath || doc.win.isDestroyed()) return { canceled: true };
    return writeOdt(doc, result.filePath, content, true);
  });
  handleDocument('doc:exportPdf', (doc, name) =>
    exportFile(doc, 'pdf', name, () => withPrintLayout(doc, false, contents => contents.printToPDF(PDF_OPTIONS))));
  handleDocument('doc:printPreview', printPreview);
  registerPreview();
  handleDocument('doc:exportHtml', (doc, name, html) => exportFile(doc, 'html', name, () => html));
  handleDocument('doc:exportDocx', (doc, name, bytes) => exportFile(doc, 'docx', name, () => Buffer.from(bytes)));
  handleDocument('doc:exportImage', readImage);
  handleDocument('doc:readClipboard', readClipboard);
  handleDocument('doc:saveError', (doc, message) => windows.reportError(doc, 'Could not save the document', String(message)));
  // File → Print… opens the preview, with its Print button ready.
  handleDocument('doc:print', (doc, title) => printPreview(doc, title));

  // Document state reported by the editor.
  handleDocument('state:setDirty', (doc, dirty) => {
    if (doc.restoring) return;
    doc.dirty = Boolean(dirty);
    if (!doc.dirty) session.rememberClean(doc);
    if (doc.dirty) doc.pristine = false;
    windows.updateTitle(doc);
  });
  handleDocument('state:setPristine', (doc, pristine) => {
    doc.pristine = Boolean(pristine) && !doc.path && !doc.importedFrom && !doc.pendingImport && !doc.dirty;
  });
  handleDocument('state:setPath', (doc, filePath) => {
    if (doc.restoring) return;
    doc.path = filePath && isOdt(filePath) && !sameFile(filePath, doc.protectedPath) ? filePath : null;
    if (doc.path) { doc.pristine = false; doc.importedFrom = null; }
    windows.updateTitle(doc);
  });
}

// File → Open Snapshot…: pick a dated copy from the Backup folder. It opens
// in its own window beside the current draft for comparing.
async function openSnapshot(doc) {
  const result = await dialog.showOpenDialog(doc.win, {
    title: 'Open snapshot', defaultPath: snapshots.folderFor(doc), filters: ODT_FILTER, properties: ['openFile'],
  });
  if (result.canceled || !result.filePaths.length || doc.win.isDestroyed()) return;
  await openOnce(result.filePaths[0], doc);
}

Object.assign(module.exports, { register, openFile, openOnce, openSnapshot, launchDocument, findFileArg, refreshPrintPreviews });

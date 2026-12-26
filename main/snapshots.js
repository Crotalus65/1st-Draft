// Dated snapshots in the Backup folder beside the executable.
//
// While snapshots are on, each document window is asked for a copy of its
// current text every few hours (Settings). A window that has not changed
// since its last snapshot, or since it was opened, sends nothing. Copies are
// ordinary ODT files named after the document and the time:
//
//   Backup/Chapter 1/Chapter 1 2026-11-30 14-05.odt
//
// Each folder also holds source.txt, the document's own path, so a snapshot
// opened for restoring suggests the original file in Save As. Another
// document with the same name gets a folder of its own, "Chapter 1 (2)".
// Snapshots older than the chosen number of days are deleted.
//
// A saved document that changed since its last snapshot gets one more when
// its window closes.
const fs = require('node:fs');
const path = require('node:path');
const { portableFolder, portableBase, isInside } = require('./paths.js');
const { atomicWrite, sameFile } = require('./file-io.js');
const { stripDocumentExtension } = require('../shared/file-types.js');
const windows = require('./windows.js');
const preferences = require('./preferences.js');

const SOURCE = 'source.txt';
// FD_HOUR_MS shortens an hour for the automated checks.
const hour = () => Number(process.env.FD_HOUR_MS) || 3600e3;
const DAY = 24 * 3600e3;
let timer = null;

const backupDir = () => path.join(portableBase(), 'Backup');
const isSnapshot = file => !!file && isInside(path.relative(backupDir(), file));
const settings = () => preferences.settings;

// A folder and file name that Windows accepts.
function safeName(name) {
  const clean = String(name).replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim()
    .replace(/[. ]+$/, '').slice(0, 100);
  return /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(clean) || !clean ? 'Untitled' : clean;
}
const pad = n => String(n).padStart(2, '0');
function stamp(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}-${pad(date.getMinutes())}`;
}

// The window's own file, or none for an untitled draft or an opened snapshot.
function sourceOf(doc) {
  const file = doc.path || doc.importedFrom || doc.protectedPath;
  return file && !isSnapshot(file) ? file : null;
}

function schedule(doc, now = Date.now()) {
  doc.snapshotDue = now + settings().snapshotHours * hour();
}

function tick() {
  if (!settings().snapshots) return;
  const now = Date.now();
  for (const doc of windows.all()) {
    if (!doc.ready || doc.restoring || doc.pendingImport || doc.win.isDestroyed()) continue;
    if (isSnapshot(doc.path || doc.importedFrom || doc.protectedPath)) continue;
    if (doc.snapshotDue === undefined) schedule(doc, now);
    if (now < doc.snapshotDue) continue;
    schedule(doc, now);
    doc.win.webContents.send('snapshot:request');
  }
}

// The document's own folder in Backup, whether or not it exists yet.
function ownFolder(source) {
  const name = safeName(source ? stripDocumentExtension(path.basename(source)) : 'Untitled');
  for (let i = 1; ; i++) {
    const folder = path.join(portableFolder('Backup'), i === 1 ? name : `${name} (${i})`);
    if (!fs.existsSync(folder)) return { folder, name };
    const owner = originalOf(path.join(folder, SOURCE));
    // Untitled drafts share the folder that names no document.
    if (owner ? sameFile(owner, source) : !source || name !== 'Untitled') return { folder, name };
  }
}

// One at a time, so that two windows never settle on the same folder.
let writing = Promise.resolve();
function write(doc, bytes) {
  const task = writing.then(() => writeNow(doc, bytes));
  writing = task.catch(() => {});
  return task;
}
async function writeNow(doc, bytes) {
  if (!settings().snapshots || !bytes) return {};
  const source = sourceOf(doc);
  if (!source && (doc.path || doc.importedFrom || doc.protectedPath)) return {};
  const { folder, name } = ownFolder(source);
  await fs.promises.mkdir(folder, { recursive: true });
  if (source && !originalOf(path.join(folder, SOURCE))) await atomicWrite(path.join(folder, SOURCE), source + '\n');
  const base = name + ' ' + stamp(new Date());
  let file = path.join(folder, base + '.odt');
  for (let i = 2; fs.existsSync(file); i++) file = path.join(folder, `${base} (${i}).odt`);
  await atomicWrite(file, Buffer.from(bytes));
  await prune();
  return { file };
}

// The last snapshot of a window that is about to close. The document is
// saved by now, so a snapshot that fails or stalls does not hold it up.
const CLOSING_LIMIT = 15e3;
async function closing(doc) {
  if (!settings().snapshots || !doc.ready || doc.restoring || doc.win.isDestroyed() || !sourceOf(doc)) return;
  if (doc.win.webContents.isCrashed()) return;
  let limit;
  await Promise.race([
    new Promise(resolve => {
      doc.snapshotDone = resolve;
      doc.win.webContents.send('snapshot:request', true);
    }),
    new Promise(resolve => { limit = setTimeout(resolve, CLOSING_LIMIT); }),
  ]);
  clearTimeout(limit);
  doc.snapshotDone = null;
}

// Delete snapshots older than the chosen number of days, and folders that
// no longer hold any.
async function prune() {
  if (!settings().snapshots) return;
  const limit = Date.now() - settings().snapshotDays * DAY;
  const root = backupDir();
  const folders = await fs.promises.readdir(root, { withFileTypes: true }).catch(() => []);
  for (const entry of folders) {
    if (!entry.isDirectory()) continue;
    const folder = path.join(root, entry.name);
    const names = await fs.promises.readdir(folder).catch(() => []);
    let kept = 0;
    for (const name of names) {
      if (!/\.odt$/i.test(name)) continue;
      const file = path.join(folder, name);
      const stat = await fs.promises.stat(file).catch(() => null);
      if (stat && stat.mtimeMs < limit) await fs.promises.unlink(file).catch(() => { kept++; });
      else kept++;
    }
    if (!kept && names.every(name => name === SOURCE || /\.odt$/i.test(name))) {
      await fs.promises.rm(folder, { recursive: true, force: true }).catch(() => {});
    }
  }
}

// The original file of the snapshot's document, when it is known.
function originalOf(file) {
  try {
    const source = fs.readFileSync(path.join(path.dirname(file), SOURCE), 'utf8').trim();
    return source && path.isAbsolute(source) ? source : null;
  } catch { return null; }
}

// The folder Open Snapshot… starts in: the current document's snapshots.
function folderFor(doc) {
  const { folder } = ownFolder(doc && sourceOf(doc));
  return fs.existsSync(folder) ? folder : portableFolder('Backup');
}

// Settings changed: restart every window's interval and apply the new limit.
function settingsChanged() {
  const now = Date.now();
  for (const doc of windows.all()) schedule(doc, now);
  void prune();
}

function start() {
  void prune();
  clearInterval(timer);
  timer = setInterval(tick, Math.min(60e3, hour() / 4));
  timer.unref?.();
}

function register(handleDocument) {
  handleDocument('snapshot:write', async (doc, bytes) => {
    try { return await write(doc, bytes); }
    catch (error) {
      if (!doc.snapshotDone) windows.reportError(doc, 'Could not save a snapshot', error.message);
      return { error: error.message };
    }
  });
  handleDocument('snapshot:done', doc => doc.snapshotDone?.());
}

Object.assign(module.exports, { start, register, closing, isSnapshot, originalOf, folderFor, settingsChanged, safeName, stamp });

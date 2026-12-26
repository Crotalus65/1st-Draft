// Safe file writes and file identity.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { stripDocumentExtension } = require('../shared/file-types.js');

const digest = data => crypto.createHash('sha256').update(data).digest('hex');

function destination(file) {
  try { return fs.realpathSync.native(file); }
  catch { return path.resolve(file); }
}
function fileIdentity(file) {
  const real = destination(file);
  return process.platform === 'win32' ? real.toLowerCase() : real;
}
function sameFile(a, b) { return !!a && !!b && fileIdentity(a) === fileIdentity(b); }

// A virus scanner, a sync client or a preview pane can hold a file for a
// moment, and Windows then refuses the rename with one of these errors. Try
// again for about two seconds before reporting it.
const BUSY = new Set(['EPERM', 'EACCES', 'EBUSY']);
const RETRIES = [50, 100, 200, 350, 500, 800];
async function whenFree(action) {
  for (const delay of RETRIES) {
    try { return await action(); }
    catch (error) { if (!BUSY.has(error.code)) throw error; }
    await new Promise(resolve => setTimeout(resolve, delay));
  }
  return action();
}

// Write beside the target, then rename over it. Writes to the same file
// queue behind each other; check() can veto the rename. The new text is on
// the disk itself before it takes the old file's place, so a power cut
// leaves one or the other.
const writes = new Map();
async function atomicWrite(file, data, check) {
  const target = destination(file), key = fileIdentity(target);
  const operation = (writes.get(key) || Promise.resolve()).catch(() => {}).then(async () => {
    const temp = path.join(path.dirname(target), '.firstdraft-' + crypto.randomUUID() + '.tmp');
    try {
      await fs.promises.writeFile(temp, data, { flag: 'wx', flush: true });
      await whenFree(async () => {
        if (check) await check();
        await fs.promises.rename(temp, target);
      });
    } finally { await fs.promises.unlink(temp).catch(() => {}); }
  });
  writes.set(key, operation);
  try { await operation; }
  finally { if (writes.get(key) === operation) writes.delete(key); }
}

// The chosen name gets the extension unless it already ends with it. A dot
// elsewhere in the name ("Draft v1.5") is part of the name.
function withExtension(file, ext) {
  const current = path.extname(file).toLowerCase();
  if (current === '.' + ext || (ext === 'html' && current === '.htm')) return file;
  return file + '.' + ext;
}

// The default name offered by Save As, Export and Save a Copy.
function suggestedPath(source, ext, suffix = '') {
  return stripDocumentExtension(source || 'Untitled') + suffix + '.' + ext;
}

// Text as it is found on a Windows disk (3.11.0): UTF-8 with or without a
// byte-order mark, UTF-16 with one, or the older one-byte Windows-1252 that
// Notepad called ANSI. Markdown, HTML, plain text and Rich Text are read
// this way.
const CP1252 = '\u20AC\u0081\u201A\u0192\u201E\u2026\u2020\u2021\u02C6\u2030\u0160\u2039\u0152\u008D\u017D\u008F' +
  '\u0090\u2018\u2019\u201C\u201D\u2022\u2013\u2014\u02DC\u2122\u0161\u203A\u0153\u009D\u017E\u0178';
function decodeText(data) {
  if (data[0] === 0xEF && data[1] === 0xBB && data[2] === 0xBF) return data.toString('utf8', 3);
  if (data[0] === 0xFF && data[1] === 0xFE) return data.toString('utf16le', 2);
  if (data[0] === 0xFE && data[1] === 0xFF) {
    const pairs = Buffer.from(data.subarray(2, 2 + ((data.length - 2) & ~1)));
    return pairs.swap16().toString('utf16le');
  }
  try { return new TextDecoder('utf-8', { fatal: true }).decode(data); }
  catch { return data.toString('latin1').replace(/[\x80-\x9f]/g, ch => CP1252[ch.charCodeAt(0) - 0x80]); }
}

module.exports = { digest, sameFile, atomicWrite, withExtension, suggestedPath, decodeText };

// 1.2.2. A file held by another program, documents that share a name, a
// document opened twice, the last snapshot on closing, blank lines and
// spacing from Word, header columns, and the pace of recovery copies.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { _electron } from 'playwright-core';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';

const profile = mkdtempSync(join(tmpdir(), 'fd-122-'));
const docs = mkdtempSync(join(tmpdir(), 'fd-122-docs-'));
const backup = join(profile, 'Backup');
const errors = [];
let count = 0;
const check = (label, ok, detail) => {
  assert.ok(ok, label + (detail === undefined ? '' : ': ' + JSON.stringify(detail)));
  console.log('PASS ' + label);
  count++;
};
async function launch() {
  const app = await _electron.launch({
    args: [resolve(process.env.FD_TEST_ENTRY || '.'), '--no-sandbox', '--disable-gpu'],
    env: { ...process.env, FD_PORTABLE_DIR: profile },
  });
  // Every rename in the main process goes through here. While `busy` holds a
  // number, that many renames onto a matching file fail as a locked file does.
  await app.evaluate(() => {
    const fs = process.mainModule.require('node:fs');
    const rename = fs.promises.rename;
    globalThis.lock = { match: null, busy: 0, code: 'EPERM', failed: 0, renamed: [] };
    fs.promises.rename = async (from, to) => {
      const lock = globalThis.lock;
      if (lock.match && String(to).endsWith(lock.match) && lock.busy > 0) {
        lock.busy--; lock.failed++;
        throw Object.assign(Error(lock.code + ': operation not permitted, rename'), { code: lock.code });
      }
      lock.renamed.push(String(to));
      return rename(from, to);
    };
  });
  return app;
}
let app = await launch();
async function ready(p) {
  p.setDefaultTimeout(10000);
  p.on('pageerror', e => errors.push(String(e)));
  await p.locator('#toolbar [data-item=bold]').waitFor();
  await p.waitForFunction(() => window.__firstDraft);
  return p;
}
const onWindow = async (p, action, arg) => {
  const win = await app.browserWindow(p);
  try { return await win.evaluate(action, arg); } finally { await win.dispose(); }
};
async function click(p, id) {
  const target = await onWindow(p, w => w.id);
  await app.evaluate(({ Menu, BrowserWindow }, [target, id]) => {
    const w = BrowserWindow.fromId(target); w.focus();
    Menu.getApplicationMenu().getMenuItemById(id).click({}, w);
  }, [target, id]);
}
const choose = (file) => app.evaluate(({ dialog }, file) => {
  dialog.showOpenDialog = async (_win, options) => { globalThis.asked = options; return { canceled: false, filePaths: [file] }; };
  dialog.showSaveDialog = async (_win, options) => { globalThis.asked = options; return { canceled: false, filePath: file }; };
}, file);
async function open(p, file) { await choose(file); await click(p, 'file-open'); }
async function openInNew(p, file) {
  const next = app.waitForEvent('window');
  await open(p, file);
  const q = await ready(await next);
  await q.waitForFunction(name => document.querySelector('#fd-file-location')?.textContent.includes(name), basename(file));
  return q;
}
async function saveAs(p, file) {
  await choose(file);
  assert.equal(await p.evaluate(() => window.__firstDraft.save(true)), true);
}
async function until(label, test, ms = 8000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await test()) return; await new Promise(r => setTimeout(r, 50)); }
  throw Error('Timed out: ' + label);
}
async function type(p, words) {
  await p.locator('#editor .ProseMirror').click();
  await p.keyboard.press('Control+End');
  await p.keyboard.insertText(words);
  await until('the title marks unsaved changes', () => onWindow(p, w => w.getTitle().includes(' *')));
}
const notice = p => p.locator('#fd-notice[open]');
const windows = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length);
const words = file => strFromU8(unzipSync(readFileSync(file))['content.xml']);
const snapshotsIn = name => existsSync(join(backup, name)) ? readdirSync(join(backup, name)).filter(n => n.endsWith('.odt')) : [];
async function close(p) {
  const id = await onWindow(p, w => w.id);
  await click(p, 'file-close-window');
  await until('the window closes', () => app.evaluate(({ BrowserWindow }, id) => !BrowserWindow.fromId(id), id));
}

try {
  let p = await ready(await app.firstWindow());

  // ---- a file another program holds for a moment
  const novel = join(docs, 'Novel');
  mkdirSync(novel);
  const chapter = join(novel, 'Chapter 1.odt');
  await type(p, 'First novel.');
  await saveAs(p, chapter);
  for (const code of ['EPERM', 'EBUSY', 'EACCES']) {
    await type(p, ' ' + code);
    await app.evaluate((_e, code) => Object.assign(globalThis.lock, { match: 'Chapter 1.odt', busy: 2, code, failed: 0 }), code);
    assert.equal(await p.evaluate(() => window.__firstDraft.save()), true);
    const failed = await app.evaluate(() => globalThis.lock.failed);
    check(`a save that meets ${code} twice waits and succeeds`, failed === 2 && words(chapter).includes(code) && !(await notice(p).count()));
  }
  await type(p, ' Locked.');
  await app.evaluate(() => Object.assign(globalThis.lock, { match: 'Chapter 1.odt', busy: 99, code: 'EPERM', failed: 0 }));
  assert.equal(await p.evaluate(() => window.__firstDraft.save()), false);
  await notice(p).waitFor();
  check('a file that stays locked is reported, and the old file is untouched',
    /EPERM/.test(await notice(p).innerText()) && !words(chapter).includes('Locked.'));
  await notice(p).locator('button').click();
  check('no temporary file is left beside it', readdirSync(novel).join() === 'Chapter 1.odt', readdirSync(novel));
  await app.evaluate(() => Object.assign(globalThis.lock, { match: 'session.json', busy: 2, failed: 0 }));
  await type(p, ' Recovery.');
  await until('the recovery copy', () => app.evaluate(() => globalThis.lock.failed === 2 && globalThis.lock.busy === 0));
  await p.waitForTimeout(600);
  check('a recovery copy waits for a locked file too', !(await notice(p).count()));
  await app.evaluate(() => { globalThis.lock.match = null; });
  assert.equal(await p.evaluate(() => window.__firstDraft.save()), true);

  // ---- the document is already open
  await open(p, chapter);
  await p.waitForTimeout(500);
  check('File → Open brings an open document forward', await windows() === 1);
  check('and its dialog starts in the folder of the last document', await app.evaluate(() => globalThis.asked.defaultPath) === novel);
  // Another program has changed the file since: it opens as it is on disk.
  const parts = unzipSync(readFileSync(chapter)), ours = readFileSync(chapter);
  parts['content.xml'] = strToU8(strFromU8(parts['content.xml']).replace('First novel.', 'Edited elsewhere.'));
  writeFileSync(chapter, zipSync({ mimetype: [parts.mimetype, { level: 0 }], ...parts }));
  const changed = await openInNew(p, chapter);
  check('unless the file has changed on disk since', (await changed.evaluate(() => window.__firstDraft.editor.getText())).includes('Edited elsewhere.'));
  await close(changed);
  writeFileSync(chapter, ours);
  let q = await (async () => {
    const next = app.waitForEvent('window');
    await click(p, 'file-new');
    return ready(await next);
  })();
  await onWindow(p, w => w.minimize());
  await app.evaluate(({ Menu, BrowserWindow }) => {
    const recent = Menu.getApplicationMenu().getMenuItemById('file-open-recent').submenu.items[0];
    recent.click({}, BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0]);
  });
  await until('Open Recent restores the window', () => onWindow(p, w => !w.isMinimized()));
  await p.waitForTimeout(300);
  check('Open Recent brings an open document forward, also from the taskbar', await windows() === 2);

  // ---- two documents with one name
  const other = join(docs, 'Other novel');
  mkdirSync(other);
  const second = join(other, 'Chapter 1.odt');
  await type(q, 'Second novel.');
  await saveAs(q, second);
  await type(q, ' Changed.');
  assert.equal(await q.evaluate(() => window.__firstDraft.save()), true);
  check('no snapshot is due yet', !snapshotsIn('Chapter 1').length && !snapshotsIn('Chapter 1 (2)').length);

  // ---- the last snapshot, on closing
  await close(q);
  check('closing a document that changed leaves a snapshot',
    snapshotsIn('Chapter 1').length === 1 && words(join(backup, 'Chapter 1', snapshotsIn('Chapter 1')[0])).includes('Second novel. Changed.'));
  q = await openInNew(p, second);
  await close(q);
  check('closing an unchanged document leaves none', snapshotsIn('Chapter 1').length === 1);
  q = await openInNew(p, second);
  await type(q, ' Discarded.');
  await click(q, 'file-close-window');
  await q.locator('#fd-close-dialog [data-choice=discard]').click();
  await until('the window closes', async () => await windows() === 1);
  check('discarded edits leave none either', snapshotsIn('Chapter 1').length === 1);

  // The two novels never share a folder.
  await type(p, ' More.');
  assert.equal(await p.evaluate(() => window.__firstDraft.save()), true);
  await p.evaluate(async () => window.firstDraft.writeSnapshot(new Uint8Array(await window.__firstDraft.exportODT())));
  check('another document with the same name gets its own folder',
    snapshotsIn('Chapter 1').length === 1 && snapshotsIn('Chapter 1 (2)').length === 1 &&
    readFileSync(join(backup, 'Chapter 1', 'source.txt'), 'utf8').trim() === second &&
    readFileSync(join(backup, 'Chapter 1 (2)', 'source.txt'), 'utf8').trim() === chapter);
  await p.evaluate(async () => window.firstDraft.writeSnapshot(new Uint8Array(await window.__firstDraft.exportODT())));
  check('and keeps using it', snapshotsIn('Chapter 1 (2)').length === 2 && !existsSync(join(backup, 'Chapter 1 (3)')));
  const copy = join(backup, 'Chapter 1 (2)', snapshotsIn('Chapter 1 (2)')[0]);
  const next = app.waitForEvent('window');
  await choose(copy);
  await click(p, 'file-open-snapshot');
  check('Open Snapshot starts in that folder', await app.evaluate(() => globalThis.asked.defaultPath) === join(backup, 'Chapter 1 (2)'));
  q = await ready(await next);
  await q.waitForFunction(() => document.querySelector('#fd-file-location')?.textContent.includes('Chapter 1'));
  await choose(join(docs, 'Restored.odt'));
  await q.evaluate(() => window.__firstDraft.save(true));
  check('and Save suggests the document the snapshot came from', await app.evaluate(() => globalThis.asked.defaultPath) === chapter);
  await close(q);

  // ---- a Word document, spaced by hand
  const run = (text, props = '') => `<w:r>${props && `<w:rPr>${props}</w:rPr>`}<w:t xml:space="preserve">${text}</w:t></w:r>`;
  const para = (...runs) => `<w:p>${runs.join('')}</w:p>`;
  const cell = text => `<w:tc><w:tcPr/>${para(run(text))}</w:tc>`;
  const row = (setting, ...cells) => `<w:tr><w:trPr>${setting}</w:trPr>${cells.map(cell).join('')}</w:tr>`;
  const word = join(docs, 'Typed.docx');
  writeFileSync(word, zipSync({
    '[Content_Types].xml': strToU8('<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'),
    '_rels/.rels': strToU8('<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'),
    'word/_rels/document.xml.rels': strToU8('<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://example.com/" TargetMode="External"/></Relationships>'),
    'word/document.xml': strToU8('<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body>' +
      para(run('One.  Two spaces.')) + '<w:p/>' + '<w:p><w:pPr/></w:p>' +
      para('<w:r><w:tab/></w:r>', run('Tabbed '), run('underlined', '<w:u w:val="single"/>'), run(' plain', '<w:u w:val="none"/>')) +
      para('<w:r><w:br w:type="page"/></w:r>') +
      para('<w:hyperlink r:id="r2">' + run('link', '<w:u w:val="single"/>') + '</w:hyperlink>') +
      '<w:tbl>' + row('<w:tblHeader/>', 'h1', 'h2') + row('<w:tblHeader w:val="0"/>', 'a1', 'a2') + row('<w:tblHeader w:val="false"></w:tblHeader>', 'b1', 'b2') + '</w:tbl>' +
      para(run('End.')) + '</w:body></w:document>'),
  }));
  q = await openInNew(p, word);
  await notice(q).locator('button').click();
  const shape = page => page.evaluate(() => {
    const blocks = [];
    window.__firstDraft.editor.state.doc.forEach(node => blocks.push(
      node.type.name === 'table'
        ? node.content.content.map(r => r.content.content.map(c => (c.type.name === 'tableHeader' ? '#' : '') + c.textContent).join('|')).join('/')
        : node.textContent));
    return blocks;
  });
  const marks = page => page.evaluate(() => {
    const found = {};
    window.__firstDraft.editor.state.doc.descendants(n => { if (n.isText) found[n.text] = n.marks.map(m => m.type.name).sort().join(); });
    return found;
  });
  const read = await shape(q), look = await marks(q);
  check('Word: blank paragraphs, double spaces and tabs are kept, a page break adds nothing',
    JSON.stringify(read.slice(0, 5)) === JSON.stringify(['One.  Two spaces.', '', '', '\tTabbed underlined plain', 'link']), read);
  check('Word: underlined text is underlined', look.underlined === 'underline' && look[' plain'] === '', look);
  check('Word: a link gets no second underline', look.link === 'link', look);
  check('Word: a row marked "not a header" is an ordinary row', read[5] === '#h1|#h2/a1|a2/b1|b2', read[5]);

  // The same document out to Word and back.
  const exported = join(docs, 'Exported.docx');
  await choose(exported);
  await click(q, 'file-export-docx');
  await until('the export', () => existsSync(exported));
  const headerRows = strFromU8(unzipSync(readFileSync(exported))['word/document.xml']).match(/<w:tblHeader[^>]*>/g);
  check('Word export marks the header row alone', headerRows?.length === 1 && !/val="(?:0|false)"/.test(headerRows[0]), headerRows);
  await type(q, ' ');
  let r = await openInNew(q, exported);
  await notice(r).locator('button').click();
  check('and the exported file reads back the same', JSON.stringify((await shape(r)).slice(0, 6)) === JSON.stringify(read.slice(0, 6)), await shape(r));
  await close(r);

  // ---- header cells beyond the first row
  const table = join(docs, 'Table.odt');
  const cellOf = (type, text) => ({ type, content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });
  await q.evaluate(json => window.__firstDraft.editor.setJSON(json), { type: 'doc', content: [{ type: 'table', content: [
    { type: 'tableRow', content: [cellOf('tableHeader', 'corner'), cellOf('tableHeader', 'top')] },
    { type: 'tableRow', content: [cellOf('tableHeader', 'side'), cellOf('tableCell', 'x')] },
    { type: 'tableRow', content: [cellOf('tableHeader', 'last'), cellOf('tableCell', 'y')] },
  ] }] });
  await saveAs(q, table);
  await close(q);
  q = await openInNew(p, table);
  check('ODT: a header column comes back', (await shape(q))[0] === '#corner|#top/#side|x/#last|y', await shape(q));
  check('ODT: and the document is still saved in place', await q.evaluate(() => window.__firstDraft.state.path) === table);
  await close(q);

  // ---- recovery copies
  const pace = async (page, label) => {
    await app.evaluate(() => { globalThis.lock.renamed = []; });
    for (let i = 0; i < 12; i++) { await page.keyboard.insertText(' word' + i); await page.waitForTimeout(600); }
    const files = await app.evaluate(() => globalThis.lock.renamed.filter(f => /Drafts/.test(f)).length);
    console.log(`${label}: ${files} recovery copies in 12 words`);
    return files;
  };
  await p.locator('#editor .ProseMirror').click();
  const small = await pace(p, 'a short document');
  check('a short document is copied at each pause, as before', small >= 9, small);
  const dot = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  const picture = 'data:image/png;base64,' + Buffer.concat([dot, randomBytes(1e6)]).toString('base64');
  await p.evaluate(src => {
    const e = window.__firstDraft.editor;
    const pictures = Array.from({ length: 6 }, (_, i) => ({ type: 'paragraph', content: [{ type: 'image', attrs: { src, alt: 'p' + i } }] }));
    e.setJSON({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Pictures.' }] }, ...pictures] });
    e.commands.select(3, 3);
    e.view.focus();
  }, picture);
  const draftFiles = () => existsSync(join(profile, 'Data', 'Drafts')) ? readdirSync(join(profile, 'Data', 'Drafts')).filter(n => n.endsWith('.json')) : [];
  await until('the first large copy', () => draftFiles().some(n => statSync(join(profile, 'Data', 'Drafts', n)).size > 5e6));
  const large = await pace(p, 'an 8 MB document');
  check('a large document is copied less often', large <= 2, large);
  await p.waitForTimeout(3600);
  const drafts = draftFiles();
  check('and its last words are in the copy after a pause',
    drafts.length === 1 && readFileSync(join(profile, 'Data', 'Drafts', drafts[0]), 'utf8').includes('word11'));

  // ---- quitting takes the last snapshot too
  await p.evaluate(() => window.__firstDraft.editor.setJSON({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Before quitting.' }] }] }));
  assert.equal(await p.evaluate(() => window.__firstDraft.save()), true);
  const before = snapshotsIn('Chapter 1 (2)').length;
  const closed = app.waitForEvent('close');
  await click(p, 'file-exit');
  await closed;
  const names = snapshotsIn('Chapter 1 (2)').sort((a, b) => a.length - b.length || a.localeCompare(b));
  check('Exit leaves a snapshot of a document that changed',
    names.length === before + 1 && names.some(n => words(join(backup, 'Chapter 1 (2)', n)).includes('Before quitting.')), names);

  assert.deepEqual(errors, []);
  console.log(`\nVERIFY OK: ${count} checks for 1.2.2`);
} finally {
  // app.close would wait for the unsaved-changes prompt after a failed check.
  await app.evaluate(({ app }) => app.exit(0)).catch(() => {});
}

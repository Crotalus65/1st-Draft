// 3.11.0: files that opened wrongly, or not at all.
//  - A plain-text file was read as HTML: every line break was lost and
//    anything in angle brackets was swallowed. It now opens line for line.
//  - A Rich Text file opened as raw code. It is now read: text, headings,
//    emphasis, links, lists and notes.
//  - Text that is not UTF-8 (UTF-16, Windows-1252) is decoded.
//  - A file dropped on the window opens as File → Open would open it.
//  - A recent file that has gone says so in plain words and leaves the list.
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { tmpdir } from 'node:os';
import { _electron } from 'playwright-core';

const dir = mkdtempSync(join(tmpdir(), 'fd-open-files-'));
const profile = mkdtempSync(join(tmpdir(), 'fd-open-profile-'));
const entry = process.env.FD_TEST_ENTRY || '.';
const launch = (folder, ...files) => _electron.launch({
  args: [entry, '--no-sandbox', '--disable-gpu', ...files],
  env: { ...process.env, FD_PORTABLE_DIR: folder },
});
const fixture = name => { const file = join(dir, name); copyFileSync(join('tests', name), file); return file; };
const write = (name, data) => { const file = join(dir, name); writeFileSync(file, data); return file; };

// ------------------------------------------------------------ the files --
const LINES = ['First line with <b>angle brackets</b> & an ampersand.', '', '\tIndented with a tab,  two  spaces.', 'Last line.'];
const notes = write('Chapter notes.txt', LINES.join('\r\n') + '\r\n\r\n');
const dropped = write('Dropped.txt', 'Dropped line one\nDropped line two\n');
// "Café “q” – naïve" and "next" in Windows-1252, which is not valid UTF-8.
const latin = write('latin.txt', Buffer.from([0x43, 0x61, 0x66, 0xE9, 0x20, 0x93, 0x71, 0x94, 0x20, 0x96, 0x20, 0x6E, 0x61, 0xEF, 0x76, 0x65, 0x0A, 0x6E, 0x65, 0x78, 0x74]));
const utf16 = text => Buffer.concat([Buffer.from([0xFF, 0xFE]), Buffer.from(text, 'utf16le')]);
const little = write('utf16-le.txt', utf16('Ünïcode line\r\nSecond — line'));
const big = write('utf16-be.txt', Buffer.from(utf16('Big-endian line\r\nSecond line')).swap16());
const withBom = write('utf8-bom.txt', Buffer.concat([Buffer.from([0xEF, 0xBB, 0xBF]), Buffer.from('BOM line\nSecond', 'utf8')]));
const oldMac = write('old-mac.txt', 'one\rtwo\rthree');
const plainLog = write('session.log', 'A log line\n<not a tag> stays\n\nafter a blank line\n');
const htmlAnyway = write('saved-page.dat', '<!DOCTYPE html><html><body><p>Read as <b>HTML</b></p><p>Second</p></body></html>');
const rtfAsText = write('really-rtf.txt', readFileSync(join('tests', 'rich-text-wordpad.rtf')));
const textAsRtf = write('really-text.rtf', 'Only words.\nNo code.\n');
const word = fixture('rich-text-word.rtf');
const wordpad = fixture('rich-text-wordpad.rtf');
const textedit = fixture('rich-text-textedit.rtf');
const other = fixture('rich-text-other.rtf');
const writer = fixture('rich-text-writer.rtf');
const markdown = write('Outline.md', '# Outline\n\nA paragraph.\n');
const pdf = write('paper.pdf', '%PDF-1.4');
const picture = write('dot.png', Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEklEQVR4nGP4z8DAwMDAgA4AAPkB/2Ji8f0AAAAASUVORK5CYII=', 'base64'));
const gone = write('Gone tomorrow.txt', 'Here today.\n');
const never = join(dir, 'Never existed.txt');

let app = await launch(profile);
const errors = [];
let checks = 0;
function check(label, ok, detail = '') {
  assert.ok(ok, label + (detail ? ' — ' + detail : ''));
  console.log('PASS ' + label);
  checks++;
}
async function ready(p) {
  p.setDefaultTimeout(10000);
  p.on('pageerror', e => errors.push(e.message));
  await p.locator('#toolbar [data-item=bold]').waitFor({ state: 'attached' });
  await p.waitForFunction(() => window.__firstDraft?.sidePanel);
  return p;
}
async function windowId(p) {
  const handle = await app.browserWindow(p), id = await handle.evaluate(w => w.id);
  await handle.dispose();
  return id;
}
async function menu(p, id) {
  const wid = await windowId(p);
  await app.evaluate(({ Menu, BrowserWindow }, [wid, id]) => {
    const w = BrowserWindow.fromId(wid); w.focus(); Menu.getApplicationMenu().getMenuItemById(id).click({}, w);
  }, [wid, id]);
}
// The window's own title (the page's <title> never changes).
async function windowTitle(p) {
  const handle = await app.browserWindow(p), title = await handle.evaluate(w => w.getTitle());
  await handle.dispose();
  return title;
}
const count = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().filter(w => !w.getParentWindow()).length);
const loaded = (p, file) => p.waitForFunction(file => { const s = window.__firstDraft?.state; return s && (s.path === file || s.importedFrom === file); }, file);
const pick = file => app.evaluate(({ dialog }, file) => {
  dialog.showOpenDialog = async (_w, options) => { globalThis.lastOpenDialog = options; return { canceled: false, filePaths: [file] }; };
}, file);
// File → Open in a blank, untouched window: the file takes its place.
async function openHere(p, file) {
  await pick(file);
  await menu(p, 'file-open');
  await loaded(p, file);
  await p.waitForTimeout(250);
}
// File → Open from a window in use: the file gets a window of its own.
async function openBeside(p, file) {
  await pick(file);
  const opening = app.waitForEvent('window');
  await menu(p, 'file-open');
  const fresh = await ready(await opening);
  await loaded(fresh, file);
  await fresh.waitForTimeout(250);
  return fresh;
}
async function shut(p) {
  const handle = await app.browserWindow(p);
  await handle.evaluate(w => w.destroy());
  await handle.dispose().catch(() => {});
}
const notice = p => p.evaluate(() => {
  const d = document.querySelector('#fd-notice[open]');
  return d ? { title: d.querySelector('h2').textContent, detail: d.querySelector('p').textContent } : null;
});
const closeNotice = p => p.evaluate(() => document.querySelector('#fd-notice[open] button')?.click());
// One string for each block: a paragraph's text (a line break as ⏎), or the
// kind of block it is.
const blocks = p => p.evaluate(() => window.__firstDraft.editor.getJSON().content.map(node =>
  node.type === 'paragraph' ? (node.content || []).map(part => part.type === 'text' ? part.text : part.type === 'hardBreak' ? '⏎' : '').join('')
    : node.type === 'heading' ? 'h' + node.attrs.level + ':' + (node.content || []).map(part => part.text || '').join('') : node.type));
const html = async p => (await p.evaluate(() => window.__firstDraft.editor.getHTML())).replace(/ data-type="fd-[^"]*"/g, '').replace(/ style="[^"]*"/g, '');
const state = p => p.evaluate(() => {
  const s = window.__firstDraft.state;
  return { path: s.path, importedFrom: s.importedFrom, dirty: s.dirty };
});
const noteNodes = p => p.evaluate(() => {
  const out = [];
  window.__firstDraft.editor.state.doc.descendants(node => { if (node.type.name === 'endnote') out.push({ kind: node.attrs.kind, html: node.attrs.html }); });
  return out;
});
const lists = p => p.evaluate(() => {
  const out = [];
  window.__firstDraft.editor.state.doc.descendants((node, _pos, parent) => {
    if (node.type.name === 'orderedList' || node.type.name === 'bulletList')
      out.push({ type: node.type.name, items: node.childCount, nested: parent.type.name === 'listItem', start: node.attrs.start ?? null, format: node.attrs.format ?? null, suffix: node.attrs.suffix ?? null });
  });
  return out;
});
const statusText = p => p.locator('#fd-status-text').textContent();
const recentLabels = () => app.evaluate(({ Menu }) => Menu.getApplicationMenu().getMenuItemById('file-open-recent').submenu.items.map(item => item.label));
// A drag from a folder, dropped in the middle of `target`.
async function drop(p, target, files, pause = 900) {
  const box = await p.locator(target).first().boundingBox();
  const x = Math.round(box.x + box.width / 2), y = Math.round(box.y + box.height / 2);
  const session = await p.context().newCDPSession(p);
  const data = { items: [], files, dragOperationsMask: 1 };
  for (const type of ['dragEnter', 'dragOver', 'drop']) await session.send('Input.dispatchDragEvent', { type, x, y, data });
  await session.detach().catch(() => {});
  await p.waitForTimeout(pause);
}

try {
  const first = await ready(await app.firstWindow());

  // --------------------------------------------------- 1. plain text --
  await openHere(first, notes);
  const filters = await app.evaluate(() => globalThis.lastOpenDialog.filters);
  const named = name => filters.find(filter => filter.name === name)?.extensions.join();
  check('File → Open lists text and Rich Text among its documents',
    filters[0].name === 'Documents' && ['txt', 'rtf', 'odt', 'docx', 'md', 'html'].every(type => filters[0].extensions.includes(type)), JSON.stringify(filters[0]));
  check('and has a filter for each', named('Plain text') === 'txt' && named('Rich Text Format') === 'rtf' && filters.at(-1).name === 'All files');
  check('A text file opens with one paragraph for each line', JSON.stringify(await blocks(first)) === JSON.stringify(LINES), JSON.stringify(await blocks(first)));
  check('Angle brackets and the ampersand are text, not markup',
    (await html(first)).includes('&lt;b&gt;angle brackets&lt;/b&gt; &amp; an ampersand') && !/<(?:b|strong)>/.test(await html(first)), await html(first));
  check('A tab and doubled spaces are kept', (await first.evaluate(() => window.__firstDraft.editor.getText())).includes('\tIndented with a tab,  two  spaces.'));
  check('The blank lines at the end of the file add no paragraphs', (await blocks(first)).length === LINES.length);
  let now = await state(first);
  check('It took the place of the blank window, clean, as a copy to be saved under a new name',
    await count() === 1 && now.path === null && now.importedFrom === notes && now.dirty === false, JSON.stringify(now));
  check('Plain text needs no explanation: there is no notice', await notice(first) === null);
  check('The window is named for the file', (await windowTitle(first)).includes('Chapter notes.txt'), await windowTitle(first));
  check('It has the styles of a new document', await first.evaluate(() =>
    Object.values(window.__firstDraft.styles.getManifest().styles).map(style => style.name).join())
      === 'Body Text,Heading 1,Heading 2,Heading 3,Heading 4,Block Quote,Code Block');
  await app.evaluate(({ dialog }) => { dialog.showSaveDialog = async (_w, options) => { globalThis.lastSaveDialog = options; return { canceled: true }; }; });
  await menu(first, 'file-save');
  await first.waitForTimeout(400);
  const proposed = await app.evaluate(() => globalThis.lastSaveDialog?.defaultPath || '');
  check('Save asks for a name and suggests an .odt beside it', basename(proposed) === 'Chapter notes.odt', proposed);
  check('The text file itself is untouched', readFileSync(notes, 'utf8') === LINES.join('\r\n') + '\r\n\r\n');
  check('It is on the Open Recent list', (await recentLabels()).some(label => label.includes('Chapter notes.txt')), (await recentLabels()).join(' | '));

  let p = await openBeside(first, plainLog);
  check('A text file of any other extension keeps its lines too',
    JSON.stringify(await blocks(p)) === JSON.stringify(['A log line', '<not a tag> stays', '', 'after a blank line']), JSON.stringify(await blocks(p)));
  await shut(p);
  p = await openBeside(first, htmlAnyway);
  check('A file that says it is HTML is still read as HTML, whatever its name',
    JSON.stringify(await blocks(p)) === JSON.stringify(['Read as HTML', 'Second']) && (await html(p)).includes('<strong>HTML</strong>'), await html(p));
  await shut(p);

  // ---------------------------------------------------- 2. encodings --
  for (const [file, lines, label] of [
    [latin, ['Café “q” – naïve', 'next'], 'Windows-1252 text'],
    [little, ['Ünïcode line', 'Second — line'], 'UTF-16 text (little-endian)'],
    [big, ['Big-endian line', 'Second line'], 'UTF-16 text (big-endian)'],
    [withBom, ['BOM line', 'Second'], 'UTF-8 text with a byte-order mark'],
    [oldMac, ['one', 'two', 'three'], 'Text with old Mac line ends'],
  ]) {
    p = await openBeside(first, file);
    check(label + ' is read correctly', JSON.stringify(await blocks(p)) === JSON.stringify(lines), JSON.stringify(await blocks(p)));
    await shut(p);
  }

  // ---------------------------------------------------- 3. Rich Text --
  const wordBytes = readFileSync(word);
  p = await openBeside(first, word);
  let copy = await notice(p);
  check('A Rich Text file opens as a copy and says what it keeps',
    copy?.title === 'Opened as a copy' && /Rich Text/.test(copy.detail) && /Save will ask for a new filename/.test(copy.detail), JSON.stringify(copy));
  await closeNotice(p);
  const wordBlocks = await blocks(p);
  const wordHtml = await html(p);
  const wordText = await p.evaluate(() => window.__firstDraft.editor.getText());
  check('It is read, not shown as code', !/\\rtf|\\pard?\b|fonttbl|colortbl|Times New Roman/.test(wordText), wordText.slice(0, 200));
  check('Its headings are headings', wordBlocks[0] === 'h1:The Café Chapter' && wordBlocks.includes('h2:A table follows'), JSON.stringify(wordBlocks));
  check('Bold, italic, underline and strikethrough are kept',
    ['<strong>bold</strong>', '<em>italic</em>', '<u>underlined</u>', '<s>struck</s>'].every(part => wordHtml.includes(part)), wordHtml.slice(0, 400));
  check('So are subscript and superscript', wordHtml.includes('H<sub>2</sub>O') && wordHtml.includes('E=mc<sup>2</sup>'));
  check('Quotation marks, dashes, accents, braces and a backslash come through',
    ['“Quoted” — dash', '100°', '{braces}', 'back\\slash', 'Café'].every(part => wordText.includes(part)), wordText.slice(0, 300));
  check('A link keeps its address, and no underline of its own',
    /<a [^>]*href="https:\/\/www\.example\.org\/a%20b"[^>]*>Example site<\/a>/.test(wordHtml), wordHtml.match(/<a [^>]*>.*?<\/a>/)?.[0]);
  let found = await lists(p);
  check('Bullets become a bulleted list', found[0].type === 'bulletList' && found[0].items === 2 && wordHtml.includes('Bullet A'), JSON.stringify(found));
  check('Numbers become a numbered list, with the lettered list inside it',
    found[1].type === 'orderedList' && found[1].items === 2 && found[1].format === '1' && found[1].suffix === '.'
      && found[2].type === 'orderedList' && found[2].nested && found[2].format === 'a' && found[2].suffix === ')', JSON.stringify(found));
  check('The typed bullets and numbers of the file are not left in the text', !/[•·]\s*Bullet A|1\.\s*Numbered one/.test(wordText));
  let kept = await noteNodes(p);
  check('A footnote and an endnote become notes, with their formatting',
    kept.map(note => note.kind).join() === 'footnote,endnote' && kept[0].html === '<p>A real footnote, with <em>Title</em>.</p><p>Second paragraph of it.</p>'
      && kept[1].html === '<p>The endnote.</p>', JSON.stringify(kept));
  check('A table arrives as rows with a tab between the cells', wordBlocks.includes('A1\tB1') && wordBlocks.includes('A2\tB2'));
  check('A line break inside a paragraph stays one', wordBlocks.some(line => line.startsWith('Line one⏎line two')), wordBlocks.at(-1));
  now = await state(p);
  check('It is an unsaved copy of the file', now.path === null && now.importedFrom === word && now.dirty === false);
  await menu(p, 'file-save');
  await p.waitForTimeout(400);
  check('Save suggests an .odt and leaves the Rich Text file alone',
    basename(await app.evaluate(() => globalThis.lastSaveDialog?.defaultPath || '')) === 'rich-text-word.odt' && readFileSync(word).equals(wordBytes));
  await shut(p);

  p = await openBeside(first, wordpad);
  await closeNotice(p);
  let got = await blocks(p);
  check('A WordPad file: code pages, Cyrillic and the euro sign',
    got[1] === 'Second line with café and Привет and € euro.' && (await html(p)).includes('<strong>WordPad title</strong>') && (await html(p)).includes('<em>Last</em> line'), JSON.stringify(got));
  found = await lists(p);
  check('Its bullets are a list of two items', found.length === 1 && found[0].type === 'bulletList' && found[0].items === 2);
  await shut(p);

  p = await openBeside(first, textedit);
  await closeNotice(p);
  got = await blocks(p);
  check('A TextEdit file: curly quotes, backslash line ends, tabs and spaces',
    got[0] === 'A TextEdit line with “curly” quotes and bold text.' && got[1] === 'A second paragraph ended by a backslash-newline.'
      && got.at(-1) === 'Tabs\tinside\ttext and   three spaces.', JSON.stringify(got));
  await shut(p);

  p = await openBeside(first, other);
  await closeNotice(p);
  got = await blocks(p);
  found = await lists(p);
  kept = await noteNodes(p);
  check('Unicode with a two-byte fallback, and a document that keeps its notes at the end',
    got[0].startsWith('Привет world') && kept.length === 1 && kept[0].kind === 'endnote' && kept[0].html === '<p>Note becomes an endnote.</p>', JSON.stringify([got[0], kept]));
  check('A Roman list keeps its number: iv, v', found.length === 1 && found[0].format === 'i' && found[0].start === 4 && found[0].items === 2, JSON.stringify(found));
  check('A section number such as 2.1 stays as typed', got.includes('2.1 Numbered heading-like paragraph'), JSON.stringify(got));
  check('An outline level makes a heading without a heading style', got.includes('h3:Heading three by outline level') && got.at(-1) === 'Body by outline level nine');
  await shut(p);

  p = await openBeside(first, writer);
  await closeNotice(p);
  got = await blocks(p);
  found = await lists(p);
  kept = await noteNodes(p);
  const writerHtml = await html(p);
  check('A file saved by LibreOffice Writer: headings, emphasis, a link and a footnote',
    got[0] === 'h1:Chapter One' && got.includes('h2:A Section') && writerHtml.includes('<em>first</em>') && writerHtml.includes('<strong>bold</strong>')
      && /<a [^>]*href="https:\/\/example\.com\/page\?a=1&amp;b=2"[^>]*>link<\/a>/.test(writerHtml)
      && kept.length === 1 && kept[0].kind === 'footnote' && kept[0].html === '<p>The note text with <em>emphasis</em>.</p>', JSON.stringify([got, kept]));
  check('Its nested bullets and its numbered list',
    found.map(list => list.type + (list.nested ? '*' : '') + list.items).join() === 'bulletList2,bulletList*1,orderedList2', JSON.stringify(found));
  check('Its Unicode text, to an emoji', got.at(-1) === 'Text with “quotes” — dashes – and unicode: café, naïve, Привет, 日本語, 😀.', got.at(-1));
  await shut(p);

  p = await openBeside(first, rtfAsText);
  check('Rich Text under another name is still read as Rich Text', (await blocks(p))[1] === 'Second line with café and Привет and € euro.');
  await closeNotice(p);
  await shut(p);
  p = await openBeside(first, textAsRtf);
  check('and plain words named .rtf open as plain text', JSON.stringify(await blocks(p)) === JSON.stringify(['Only words.', 'No code.']) && await notice(p) === null);
  await shut(p);

  // ------------------------------------------- 4. dropping on a window --
  const opening = app.waitForEvent('window');
  await menu(first, 'file-new');
  const blank = await ready(await opening);
  await blank.waitForTimeout(400);
  let open = await count();
  await drop(blank, '#editor', [dropped]);
  await loaded(blank, dropped);
  check('A text file dropped on a blank window opens in it',
    await count() === open && JSON.stringify(await blocks(blank)) === JSON.stringify(['Dropped line one', 'Dropped line two']), JSON.stringify(await blocks(blank)));
  check('as File → Open would: a clean copy, on the Open Recent list',
    (await state(blank)).dirty === false && (await recentLabels()).some(label => label.includes('Dropped.txt')));

  let arriving = app.waitForEvent('window');
  await drop(blank, '#toolbar', [textedit]);
  let extra = await ready(await arriving);
  await loaded(extra, textedit);
  await extra.waitForTimeout(250);
  check('A file dropped on a window in use gets a window of its own (here, dropped on the toolbar)',
    await count() === open + 1 && (await blocks(extra))[0] === 'A TextEdit line with “curly” quotes and bold text.');
  check('The window it was dropped on keeps its document', JSON.stringify(await blocks(blank)) === JSON.stringify(['Dropped line one', 'Dropped line two']));
  check('A dropped Rich Text file gives the same notice', (await notice(extra))?.title === 'Opened as a copy');
  await closeNotice(extra);
  await shut(extra);
  await blank.waitForTimeout(300);

  open = await count();
  await drop(blank, '#statusbar', [pdf]);
  check('A file 1st Draft cannot read is refused in the status bar',
    await statusText(blank) === '1st Draft cannot open “paper.pdf”. Drop an ODT, Word, Markdown, HTML, text or RTF file.', await statusText(blank));
  check('and nothing opens', await count() === open && JSON.stringify(await blocks(blank)) === JSON.stringify(['Dropped line one', 'Dropped line two']));

  await drop(blank, '#editor', [notes]);
  check('Dropping a file that is already open opens no second copy', await count() === open);

  const both = [];
  const collect = page => both.push(page);
  app.on('window', collect);
  await drop(blank, '#fd-menubar', [markdown, latin], 1800);
  app.off('window', collect);
  check('Two files dropped together open in two windows', await count() === open + 2 && both.length === 2, String(await count() - open));
  for (const page of both) await ready(page);
  for (const page of both) await page.waitForFunction(() => !!window.__firstDraft?.state.importedFrom);
  const titles = (await Promise.all(both.map(page => windowTitle(page)))).join(' | ');
  check('one for each file', titles.includes('Outline.md') && titles.includes('latin.txt'), titles);
  for (const page of both) await shut(page);
  await blank.waitForTimeout(300);

  // Edited text is never replaced by a drop.
  const scratchOpening = app.waitForEvent('window');
  await menu(first, 'file-new');
  const scratch = await ready(await scratchOpening);
  await scratch.waitForTimeout(400);
  await scratch.locator('#editor .ProseMirror').click();
  await scratch.keyboard.type('Unsaved words', { delay: 30 });
  open = await count();
  arriving = app.waitForEvent('window');
  await drop(scratch, '#editor', [oldMac]);
  extra = await ready(await arriving);
  await loaded(extra, oldMac);
  check('A drop on a window with unsaved typing leaves the typing alone',
    await count() === open + 1 && (await scratch.evaluate(() => window.__firstDraft.editor.getText())) === 'Unsaved words');
  await shut(extra);

  // A dialog is waiting for an answer: nothing opens behind it.
  await menu(scratch, 'file-settings');
  await scratch.locator('#fd-settings[open]').waitFor();
  open = await count();
  await drop(scratch, '#fd-settings', [big]);
  check('Nothing opens while a dialog is waiting for an answer', await count() === open && await scratch.locator('#fd-settings[open]').isVisible());
  await scratch.locator('#fd-settings [data-cancel]').click();
  await scratch.waitForTimeout(300);
  check('nor after it closes', await count() === open);

  // A picture is the editor's: it goes into the text.
  await drop(scratch, '#editor', [picture], 1200);
  check('A dropped picture opens no window and is not refused',
    await count() === open && !/cannot open/.test(await statusText(scratch)), await statusText(scratch));
  check('It is placed in the text', await scratch.evaluate(() => {
    let pictures = 0;
    window.__firstDraft.editor.state.doc.descendants(node => { if (node.type.name === 'image') pictures++; });
    return pictures;
  }) === 1);
  await shut(scratch);
  await shut(blank);
  await first.waitForTimeout(300);

  // ------------------------------- 5. a recent file that has gone --
  p = await openBeside(first, gone);
  await shut(p);
  await first.waitForTimeout(300);
  check('The file is on the Open Recent list', (await recentLabels()).some(label => label.includes('Gone tomorrow.txt')));
  rmSync(gone);
  const firstId = await windowId(first);
  await app.evaluate(({ Menu, BrowserWindow }, [id, name]) => {
    const item = Menu.getApplicationMenu().getMenuItemById('file-open-recent').submenu.items.find(entry => entry.label.includes(name));
    item.click({}, BrowserWindow.fromId(id));
  }, [firstId, 'Gone tomorrow.txt']);
  await first.locator('#fd-notice[open]').waitFor();
  let missing = await notice(first);
  check('Choosing it after it was deleted says so in plain words',
    missing.title === 'Could not find the document' && missing.detail.includes(gone) && /It may have been moved, renamed or deleted\./.test(missing.detail), JSON.stringify(missing));
  check('with no error code', !/ENOENT|no such file/i.test(missing.title + missing.detail));
  check('and says it has left the list', /It has been taken off the Open Recent list\./.test(missing.detail));
  check('Open Recent no longer offers it', !(await recentLabels()).some(label => label.includes('Gone tomorrow.txt')), (await recentLabels()).join(' | '));
  check('The other recent files are still there', (await recentLabels()).some(label => label.includes('old-mac.txt')), (await recentLabels()).join(' | '));
  check('The list on disk has dropped it too', !readFileSync(join(profile, 'Data', 'recent-files.json'), 'utf8').includes('Gone tomorrow'));
  await closeNotice(first);
  check('The window that was asked keeps its document', JSON.stringify(await blocks(first)) === JSON.stringify(LINES) && await count() === 1);

  await pick(never);
  await menu(first, 'file-open');
  await first.locator('#fd-notice[open]').waitFor();
  missing = await notice(first);
  check('A missing file that was never on the list gets the same message, without that sentence',
    missing.title === 'Could not find the document' && /moved, renamed or deleted/.test(missing.detail) && !/Open Recent/.test(missing.detail), JSON.stringify(missing));
  await closeNotice(first);
  check('No page errors', errors.length === 0, errors.join(' | '));
} finally {
  await app.evaluate(({ app }) => app.exit(0)).catch(() => {});
}

// ---------------------------------- 6. Open with… and the command line --
// A text or Rich Text file given to the program opens at startup.
app = await launch(mkdtempSync(join(tmpdir(), 'fd-open-profile-')), writer);
try {
  const p = await ready(await app.firstWindow());
  await loaded(p, writer);
  check('A Rich Text file passed to the program opens at startup',
    (await blocks(p))[0] === 'h1:Chapter One' && await count() === 1, JSON.stringify((await blocks(p)).slice(0, 2)));
} finally {
  await app.evaluate(({ app }) => app.exit(0)).catch(() => {});
}
app = await launch(mkdtempSync(join(tmpdir(), 'fd-open-profile-')), notes);
try {
  const p = await ready(await app.firstWindow());
  await loaded(p, notes);
  check('and so does a text file', JSON.stringify(await blocks(p)) === JSON.stringify(LINES));
  check('No page errors at startup', errors.length === 0, errors.join(' | '));
} finally {
  await app.evaluate(({ app }) => app.exit(0)).catch(() => {});
}
assert.ok(existsSync(notes));
console.log(checks + ' file-opening checks passed. Files: ' + dir);

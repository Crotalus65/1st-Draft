// Word export and import, and opening Writer documents as copies, through
// the real File menu. Exports are read back by 1st Draft's own Word reader.
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { unzipSync, strFromU8 } from 'fflate';
import { _electron } from 'playwright-core';

const dir = process.env.FD_TEST_OUTPUT || mkdtempSync(join(tmpdir(), 'fd-word-test-'));
mkdirSync(dir, { recursive: true });
const profile = mkdtempSync(join(tmpdir(), 'fd-word-profile-'));
const fixture = name => { const file = join(dir, name); copyFileSync(join('tests', name), file); return file; };
mkdirSync(join(profile, 'Fonts'), { recursive: true });
copyFileSync(join('tests', 'fonts', 'CrimsonPro-Black.woff2'), join(profile, 'Fonts', 'CrimsonPro-Black.woff2'));
const app = await _electron.launch({ args: [process.env.FD_TEST_ENTRY || '.', '--no-sandbox', '--disable-gpu'],
  env: { ...process.env, FD_PORTABLE_DIR: profile } });
const errors = [];
let checks = 0;
const check = (label, ok) => { assert.ok(ok, label); console.log('PASS ' + label); checks++; };
async function ready(p) {
  p.setDefaultTimeout(10000);
  p.on('pageerror', e => errors.push(e.message));
  await p.locator('#toolbar [data-item=bold]').waitFor();
  return p;
}
async function menu(p, id) {
  const handle = await app.browserWindow(p), wid = await handle.evaluate(w => w.id);
  await handle.dispose();
  await app.evaluate(({ Menu, BrowserWindow }, [wid, id]) => {
    const w = BrowserWindow.fromId(wid); w.focus(); Menu.getApplicationMenu().getMenuItemById(id).click({}, w);
  }, [wid, id]);
}
async function fresh(p) { const opening = app.waitForEvent('window'); await menu(p, 'file-new'); return ready(await opening); }
async function open(p, file) {
  await app.evaluate(({ dialog }, file) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] }); }, file);
  await menu(p, 'file-open');
  await p.waitForFunction(file => { const s = window.__firstDraft.state; return s.path === file || s.importedFrom === file; }, file);
  await p.waitForTimeout(300);
}
async function saveTo(file) {
  await app.evaluate(({ dialog }, file) => { dialog.showSaveDialog = async (_w, opts) => { globalThis.lastSaveDialog = opts; return { canceled: false, filePath: file }; }; }, file);
}
async function wrote(file) {
  for (let i = 0; i < 200 && !existsSync(file); i++) await new Promise(r => setTimeout(r, 40));
  assert.ok(existsSync(file), file);
}
const notice = p => p.evaluate(() => {
  const d = document.querySelector('#fd-notice[open]');
  return d ? { title: d.querySelector('h2').textContent, detail: d.querySelector('p').textContent,
    optOut: !d.querySelector('.fd-notice-optout').hidden } : null;
});
const closeNotice = (p, never = false) => p.evaluate(never => {
  const d = document.querySelector('#fd-notice[open]');
  if (!d) return;
  d.querySelector('.fd-notice-optout input').checked = never;
  d.querySelector('button').click();
}, never);
const state = p => p.evaluate(() => {
  const e = window.__firstDraft.editor, s = window.__firstDraft.state, notes = [];
  e.state.doc.descendants(n => { if (n.type.name === 'endnote') notes.push({ kind: n.attrs.kind, label: n.attrs.label, text: n.attrs.html.replace(/<[^>]+>/g, '') }); });
  return { path: s.path, importedFrom: s.importedFrom, text: e.getText(), notes,
    comments: (e.state.doc.attrs.comments || []).map(c => ({ text: c.text, author: c.author, quote: c.quote, resolved: c.resolved })),
    styles: Object.values(window.__firstDraft.styles.getManifest().styles).map(s => s.name) };
});
const docxPart = (file, part) => { const f = unzipSync(readFileSync(file))[part]; return f ? strFromU8(f) : ''; };

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEklEQVR4nGP4z8DAwMDAgA4AAPkB/2Ji8f0AAAAASUVORK5CYII=';

try {
  let p = await ready(await app.firstWindow());

  // ---- Export: a document with every kind of content 1st Draft has.
  await p.evaluate(({ png }) => {
    const fd = window.__firstDraft, m = fd.styles.getManifest();
    m.styles.sAbstract = { name: 'Abstract', kind: 'paragraph', role: 'paragraph', props: { ...m.styles.body.props, italic: true, indentEm: 2 } };
    m.styles.sTerm = { name: 'Term', kind: 'character', role: 'paragraph', props: { bold: true, color: '#1f4e79' } };
    fd.styles.applyStyles();
    const note = (kind, label, text) => `<span data-type="fd-endnote" title="${crypto.randomUUID()}">${JSON.stringify([kind, label, '<p>' + text + '</p>']).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</span>`;
    fd.editor.setHTML(`<h1>Export Heading</h1>
      <p data-type="fd-p-sAbstract">An abstract in a custom style.</p>
      <p>Plain <strong>bold</strong> <em>italic</em> <mark data-color="#ffff00" style="background-color:#ffff00">marked</mark> and <a href="https://example.com/">a link</a>.${note('footnote', null, 'A numbered footnote.')} Starred.${note('footnote', '*', 'A starred footnote.')} Ended.${note('endnote', null, 'An endnote.')}</p>
      <p>Comment on these words here.</p>
      <ul><li><p>Bullet one</p></li><li><p>Bullet two</p></li></ul>
      <ol><li><p>Number one</p></li><li><p>Number two</p></li></ol>
      <table><tbody><tr><th colspan="2"><p>Merged header</p></th></tr><tr><td><p>A</p></td><td><p>B</p></td></tr></tbody></table>
      <hr><p><img src="${png}" alt="Tiny picture" width="40" height="40"></p>
      <blockquote><p>A quotation.</p></blockquote><pre><code>code block</code></pre>`, { emitInput: false });
    // Ad hoc formatting on the abstract, and a character style on "bold".
    const ed = fd.editor, tr = ed.state.tr;
    let abstract = null;
    ed.state.doc.descendants((n, pos) => { if (abstract == null && n.type.name === 'paragraph' && n.textContent.startsWith('An abstract')) abstract = pos; });
    tr.setNodeMarkup(abstract, null, { ...ed.state.doc.nodeAt(abstract).attrs, fdDirect: { align: 'justify', fontSizePt: 11 } });
    ed.view.dispatch(tr);
    // A comment on "these words" carrying the resolved flag older versions saved.
    let from = null;
    ed.state.doc.descendants((n, pos) => { if (n.isText && from == null && n.text.includes('these words')) from = pos + n.text.indexOf('these words'); });
    ed.view.dispatch(ed.state.tr.setDocAttribute('comments', [{ id: crypto.randomUUID(), text: 'Clarify this.', quote: 'these words',
      from, to: from + 'these words'.length, author: 'Rick', date: '2026-11-30T12:00:00Z', resolved: true, orphan: false }]));
  }, { png: PNG });
  const exported = join(dir, 'Export.docx');
  await saveTo(exported);
  await menu(p, 'file-export-docx');
  await wrote(exported);
  const documentXml = docxPart(exported, 'word/document.xml'), stylesXml = docxPart(exported, 'word/styles.xml');
  check('File → Export → Word (.docx) writes a Word document', documentXml.includes('Export Heading'));
  check('The export dialog is titled for Word', await app.evaluate(() => globalThis.lastSaveDialog?.title === 'Export as Word' &&
    globalThis.lastSaveDialog.filters[0].extensions[0] === 'docx'));
  check('Headings use Word\'s own Heading styles', documentXml.includes('<w:pStyle w:val="Heading1"/>') && /w:styleId="Heading1"/.test(stylesXml));
  check('A custom paragraph style keeps its name in Word', /<w:name w:val="Abstract"\/>/.test(stylesXml) && /<w:name w:val="Term"\/>/.test(stylesXml));
  check('Ad hoc paragraph formatting is direct formatting on that paragraph',
    /<w:p>(?:(?!<\/w:p>).)*<w:jc w:val="both"\/>(?:(?!<\/w:p>).)*An abstract/.test(documentXml));
  check('Bold, italic and highlight carry over', documentXml.includes('<w:b/>') && documentXml.includes('<w:i/>') && documentXml.includes('<w:highlight w:val="yellow"/>'));
  check('Links are Word hyperlinks', documentXml.includes('<w:hyperlink') && docxPart(exported, 'word/_rels/document.xml.rels').includes('https://example.com/'));
  check('Footnotes and endnotes are real Word notes', docxPart(exported, 'word/footnotes.xml').includes('A numbered footnote.') &&
    docxPart(exported, 'word/endnotes.xml').includes('An endnote.'));
  check('A note with its own label keeps the label', documentXml.includes('w:customMarkFollows="1"') && docxPart(exported, 'word/footnotes.xml').includes('>*</w:t>'));
  check('Comments are anchored Word comments with their author, and none is marked resolved',
    documentXml.includes('<w:commentRangeStart w:id="1"/>') && documentXml.includes('<w:commentRangeEnd w:id="1"/>') &&
    docxPart(exported, 'word/comments.xml').includes('w:author="Rick"') && !('word/commentsExtended.xml' in unzipSync(readFileSync(exported))));
  check('Lists use Word numbering', documentXml.includes('<w:numPr>') && docxPart(exported, 'word/numbering.xml').includes('w:val="bullet"'));
  check('Tables keep merged cells', documentXml.includes('<w:gridSpan w:val="2"/>'));
  check('Pictures are embedded', documentXml.includes('<w:drawing>') && Object.keys(unzipSync(readFileSync(exported))).some(f => f.startsWith('word/media/')));
  check('The page is US Letter with one-inch margins', /<w:pgSz w:w="12240" w:h="15840"/.test(documentXml) && documentXml.includes('w:left="1440"'));

  // ---- Import: the export comes back with its notes, comments and styles.
  p = await fresh(p);
  await open(p, exported);
  let shown = await notice(p);
  check('A Word document opens as a copy with the explanation', shown?.title === 'Opened as a copy' &&
    shown.detail.startsWith('1st Draft keeps the text, styles, notes and comments.') && shown.optOut);
  await closeNotice(p);
  let s = await state(p);
  check('A Word document never becomes the save target', s.path === null && s.importedFrom === exported);
  check('Exported text reads back', s.text.includes('Export Heading') && s.text.includes('Bullet two') && s.text.includes('Merged header'));
  check('Exported notes read back as notes', s.notes.map(n => n.kind + ':' + n.text).join('|') === 'footnote:A numbered footnote.|footnote:A starred footnote.|endnote:An endnote.');
  check('Exported comment reads back on the same words', s.comments.length === 1 && s.comments[0].quote === 'these words' && s.comments[0].author === 'Rick' && s.comments[0].resolved === undefined);
  check('A note with its own label reads back with it', s.notes[1]?.label === '*');
  check('Exported custom style reads back by name', s.styles.includes('Abstract'));

  // ---- Import of a document made by Word-writing software.
  p = await fresh(p);
  const sample = fixture('word-sample.docx');
  await open(p, sample);
  shown = await notice(p);
  check('Tracked changes are reported as accepted', shown?.detail.endsWith('Tracked changes were accepted.'));
  await closeNotice(p);
  s = await state(p);
  check('Accepted changes: insertions kept, deletions gone', s.text.includes('Kept inserted end.') && !s.text.includes('deleted'));
  check('A Word table of contents is left out', !/\bContents\b/.test(s.text));
  check('An equation leaves a marker with its text', s.text.includes('Energy: [Formula: E = mc2] as shown.'));
  check('A ranged Word comment covers its words', s.comments.length === 1 && s.comments[0].quote === 'essential to scholarship' && s.comments[0].author === 'Dana Reviewer');
  check('A Word footnote becomes a 1st Draft footnote', s.notes.length === 1 && s.notes[0].kind === 'footnote' && s.notes[0].text === 'Smith, On Drafting, 2020.');
  check('A Word paragraph style keeps its name', s.styles.includes('Abstract') && s.styles.includes('Heading 1'));
  // Save goes to a new .odt, and the Word file is untouched.
  const before = readFileSync(sample);
  const savedCopy = join(dir, 'From Word.odt');
  await saveTo(savedCopy);
  await menu(p, 'file-save');
  await wrote(savedCopy);
  check('Save asks for a new .odt name and leaves the Word file alone',
    (await app.evaluate(() => globalThis.lastSaveDialog?.defaultPath || '')).endsWith('word-sample.odt') && readFileSync(sample).equals(before));

  // ---- Paragraph typography from an actual Word-template package. Its
  // independently named theme part supplies different heading and body faces.
  p = await fresh(p);
  await open(p, fixture('word-style-fonts.docx'));
  await closeNotice(p);
  const readFonts = page => page.evaluate(() => {
    const fd = window.__firstDraft, { styles } = fd.styles.getManifest();
    const result = {};
    for (const el of fd.editor.view.dom.querySelectorAll('p,h1')) {
      const id = el.dataset.type?.match(/(?:^| )fd-p-([^ ]+)/)?.[1] || 'body';
      const style = styles[id], css = getComputedStyle(el);
      result[el.textContent] = { name: style.name, family: style.props.fontFamily, size: style.props.fontSizePt,
        drawn: css.fontFamily.replaceAll('"', ''), margin: parseFloat(css.marginLeft),
        quoted: !!el.closest('blockquote'), numbered: !!el.closest('ol > li'), italic: !!el.querySelector('em') };
    }
    return result;
  });
  const fonts = await readFonts(p);
  const face = (text, family) => fonts[text]?.family === family && fonts[text]?.drawn === family;
  check('Plain paragraphs take the Word default style, including its size',
    face('Ordinary prose', 'Georgia') && fonts['Ordinary prose'].size === 13);
  check('A style follows two parents through Normal and keeps its absolute indent at its own size',
    face('Citation with emphasis', 'Georgia') && fonts['Citation with emphasis'].size === 18 &&
    fonts['Citation with emphasis'].margin === 48 && fonts['Citation with emphasis'].italic);
  check('A heading resolves its theme font ahead of the stored fallback name', face('Chapter heading', 'Trebuchet MS') && fonts['Chapter heading'].name === 'Heading 1');
  check('Body Text keeps its own face alongside the Word default style',
    face('Named body text', 'Times New Roman') && fonts['Named body text'].name === 'Body Text' && fonts['Ordinary prose'].name === 'Normal');
  check('Both Word quotation styles keep their own faces and quotation structure',
    face('Intense Quote passage', 'Verdana') && face('Quote passage', 'Book Antiqua') &&
    fonts['Intense Quote passage'].quoted && fonts['Quote passage'].quoted);
  check('A styled list keeps both the numbering and the font', face('A numbered item', 'Courier New') && fonts['A numbered item'].numbered);
  check('An independent style uses the document defaults and body theme font',
    face('Independent paragraph', 'Calibri') && fonts['Independent paragraph'].size === 11);
  check('Fonts specified only for high ANSI and explicit fallbacks for unavailable theme faces import',
    face('High ANSI passage', 'Garamond') && face('Missing Theme passage', 'Tahoma'));
  check('A family with a separate number in its name renders under that name', face('Numbered Face passage', 'Source Serif 4'));
  check('An empty styled paragraph keeps its font for typing', face('', 'Georgia') && fonts[''].name === 'Long Citation');
  // Edit the imported definition. Every paragraph using it must respond, then
  // the native ODT must restore those definitions and assignments when opened.
  await menu(p, 'styles-manage');
  await p.locator('#fd-styles-overlay[open]').waitFor();
  await p.selectOption('#fd-style-select', { label: 'Long Citation' });
  const familyPicker = p.locator('#fd-styles-overlay .fd-font-select');
  check('Paragraph Styles shows the inherited font by name', await familyPicker.inputValue() === 'Georgia');
  await familyPicker.selectOption({ label: 'Crimson Pro Black' });
  await p.locator('#fd-styles-ok').click();
  await p.locator('#fd-styles-overlay').waitFor({ state: 'detached' });
  const edited = await readFonts(p);
  check('Changing an imported style changes both citations and leaves ordinary prose in Georgia',
    edited['Citation with emphasis'].drawn === 'Crimson Pro Black' && edited['Second citation'].drawn === 'Crimson Pro Black' && edited['Ordinary prose'].drawn === 'Georgia');
  const savedFonts = join(dir, 'Paragraph fonts.odt'), reopenedFonts = join(dir, 'Reopened fonts.odt');
  await saveTo(savedFonts);
  await menu(p, 'file-save');
  await wrote(savedFonts);
  copyFileSync(savedFonts, reopenedFonts);
  p = await fresh(p);
  await open(p, reopenedFonts);
  assert.deepEqual(await readFonts(p), edited, 'Paragraph typography after ODT save and reopen');
  check('Word paragraph fonts survive a native ODT save and reopen', (await state(p)).path === reopenedFonts);

  // ---- Writer documents open as copies; 1st Draft's own files do not.
  p = await fresh(p);
  const writer = fixture('writer-notes.odt');
  await open(p, writer);
  shown = await notice(p);
  check('A Writer document opens as a working copy with the same explanation', shown?.title === 'Opened as a copy' &&
    (await state(p)).path === null && (await state(p)).importedFrom === writer);
  check('The working copy is named in the title bar', (await (await app.browserWindow(p)).evaluate(w => w.getTitle())).includes('(working copy)'));
  await closeNotice(p);
  p = await fresh(p);
  // The saved file is still open in another window, and would come to the front.
  const again = join(dirname(savedCopy), 'Again.odt');
  copyFileSync(savedCopy, again);
  await open(p, again);
  check('A file 1st Draft saved opens in place with no notice', (await state(p)).path === again && !(await notice(p)));

  // ---- Clean-ups for text from Writer.
  p = await fresh(p);
  await open(p, fixture('writer-frames.odt'));
  await closeNotice(p);
  s = await state(p);
  check('Text from a text box gets its own paragraph', s.text.includes('A drawing shape with text follows.\n\nText inside a frame: sidebar note.') &&
    !s.text.includes('note.A drawing'));
  p = await fresh(p);
  await open(p, fixture('writer-objects.odt'));
  await closeNotice(p);
  s = await state(p);
  check('A formula leaves a marker with its text', s.text.includes('A formula follows: [Formula: E = m c^2] inline.'));
  check('A chart leaves a marker in its own paragraph', /\n\[Chart\]$/.test(s.text.trim()) || s.text.includes('\n[Chart]\n'));
  p = await fresh(p);
  await open(p, fixture('writer-contents.odt'));
  s = await state(p);
  check('A Writer table of contents and index are left out', !s.text.includes('Table of Contents') && !s.text.includes('Introduction\t1') &&
    !s.text.includes('Alphabetical Index') && s.text.includes('Drafting is a process worth indexing'));
  check('A Writer bibliography keeps its title and entries', s.text.includes('Bibliography') && s.text.includes('Smith, J., On Drafting, 2020'));

  // ---- "Don't show this again" turns the notice off, and Settings turns it back on.
  await closeNotice(p, true);
  await p.waitForTimeout(300);
  const settings = JSON.parse(readFileSync(join(profile, 'Data', 'settings.json'), 'utf8'));
  check('"Don\'t show this again" is remembered', settings.importNotice === false);
  // A file that is open already would come to the front, so each window gets its own.
  const another = name => { const file = join(dirname(savedCopy), name + '.odt'); copyFileSync(writer, file); return file; };
  p = await fresh(p);
  await open(p, another('Notes 2'));
  check('With the notice off, a Writer document still opens as a copy, quietly', !(await notice(p)) && (await state(p)).path === null);
  await p.evaluate(async () => { await window.firstDraft.saveSettings({ importNotice: true }); });
  p = await fresh(p);
  await open(p, another('Notes 3'));
  check('Settings can turn the notice back on', (await notice(p))?.title === 'Opened as a copy');
  await closeNotice(p);

  // ---- The style picker has room for "New paragraph style".
  const widths = await p.evaluate(() => {
    const fd = window.__firstDraft, m = fd.styles.getManifest(), button = document.querySelector('#toolbar [data-item="heading"]');
    const before = button.getBoundingClientRect().width;
    m.styles.sNew = { name: 'New paragraph style', kind: 'paragraph', role: 'paragraph', props: { ...m.styles.body.props } };
    fd.styles.applyStyles(); fd.rebuildToolbar(); fd.setParagraph('sNew');
    return new Promise(r => requestAnimationFrame(() => r({ before, after: document.querySelector('#toolbar [data-item="heading"]').getBoundingClientRect().width,
      label: document.querySelector('#toolbar [data-item="heading"] .stilo-dropdown__value').textContent })));
  });
  check('Choosing "New paragraph style" does not widen the style picker', widths.label === 'New paragraph style' && Math.abs(widths.after - widths.before) < 1);

  check('No page errors', errors.length === 0);
  console.log(`${checks} Word checks passed.`);
} catch (error) {
  console.error(error);
  if (errors.length) console.error(errors);
  process.exitCode = 1;
} finally {
  await app.evaluate(({ app }) => app.exit(0)).catch(() => {});
}

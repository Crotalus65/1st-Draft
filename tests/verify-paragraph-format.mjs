// 3.3.0 right-click paragraph commands: Paragraph…, Update Style to Match and
// New Style from Paragraph…, through the real right-click menu, plus undo,
// Enter, ODT round trip and HTML export of the paragraph's own formatting.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { unzipSync, strFromU8 } from 'fflate';
import { _electron } from 'playwright-core';

const dir = process.env.FD_TEST_OUTPUT || mkdtempSync(join(tmpdir(), 'fd-paragraph-test-'));
mkdirSync(dir, { recursive: true });
const app = await _electron.launch({
  args: [process.env.FD_TEST_ENTRY || '.', '--no-sandbox', '--disable-gpu'],
  env: { ...process.env, FD_PORTABLE_DIR: mkdtempSync(join(tmpdir(), 'fd-paragraph-profile-')) },
});
setTimeout(() => { console.error('Timed out'); process.exit(2); }, 150000).unref();
const errors = [];
let checks = 0;
const check = (label, ok, detail = '') => { assert.ok(ok, label + (detail ? ' ' + detail : '')); console.log('PASS ' + label); checks++; };

async function ready(p) {
  p.setDefaultTimeout(8000);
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
// Right-click inside paragraph n (0-based) and choose a row of the popup.
async function rightClick(p, n, label) {
  const box = await p.locator('#editor .ProseMirror > *').nth(n).boundingBox();
  await p.mouse.click(box.x + 8, box.y + box.height / 2);
  await p.mouse.click(box.x + 8, box.y + box.height / 2, { button: 'right' });
  const row = p.locator('.fd-menu-popup').getByText(label, { exact: true });
  await row.waitFor();
  await row.click();
}
const blocks = p => p.evaluate(() => window.__firstDraft.editor.getJSON().content.map(b => ({
  type: b.type, style: b.attrs?.fdStyle ?? null, direct: b.attrs?.fdDirect ?? null,
  align: b.attrs?.textAlign ?? null, lineHeight: b.attrs?.lineHeight ?? null,
  text: (b.content || []).map(t => t.text).join(''),
  marks: [...new Set((b.content || []).flatMap(t => (t.marks || []).map(m => m.type)))],
})));
const computed = (p, n) => p.evaluate(n => {
  const el = document.querySelectorAll('#editor .ProseMirror > *')[n], s = getComputedStyle(el);
  return { size: s.fontSize, style: s.fontStyle, weight: s.fontWeight, align: s.textAlign, color: s.color,
    marginTop: s.marginTop, marginBottom: s.marginBottom, marginLeft: s.marginLeft, marginRight: s.marginRight, lineHeight: s.lineHeight };
}, n);
const manifest = p => p.evaluate(() => structuredClone(window.__firstDraft.styles.getManifest()));

try {
  const p = await ready(await app.firstWindow());
  // A small style set: Body Text, a centered Caption, and Heading 1.
  await p.evaluate(() => {
    const w = window.__firstDraft;
    w.styles.importStyles(JSON.stringify({ version: 3, styles: {
      body: { name: 'Body Text', kind: 'paragraph', role: 'paragraph', props: { fontSizePt: 12, spaceAfterEm: 0.5 } },
      caption: { name: 'Caption', kind: 'paragraph', role: 'paragraph', props: { fontSizePt: 10, align: 'center' } },
      h1: { name: 'Heading 1', kind: 'paragraph', role: 'h1', props: { fontSizePt: 20, bold: true } },
    } }));
    w.editor.setJSON({ type: 'doc', content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'First body paragraph.' }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'Second body paragraph.' }] },
      { type: 'paragraph', attrs: { fdStyle: 'caption' }, content: [{ type: 'text', text: 'Figure one caption.' }] },
      { type: 'paragraph', attrs: { fdStyle: 'caption' }, content: [{ type: 'text', text: 'Figure two caption.' }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'Mixed ' }, { type: 'text', text: 'bold', marks: [{ type: 'bold' }] }, { type: 'text', text: ' word.' }] },
    ] }, { resetHistory: true });
  });

  // --- Paragraph… -----------------------------------------------------------
  await rightClick(p, 1, 'Paragraph…');
  const dialog = p.locator('#fd-paragraph-overlay');
  await dialog.waitFor();
  check('Paragraph… opens a dialog with Typography, Paragraph layout and Colors only',
    JSON.stringify(await dialog.locator('legend').allTextContents()) === JSON.stringify(['Typography', 'Paragraph layout', 'Colors']) &&
    await dialog.locator('#fd-style-select, #fd-style-new, #fd-styles-load').count() === 0);
  check('the dialog names the style and shows its values as placeholders',
    (await dialog.locator('#fd-paragraph-style').textContent()).includes('Body Text') &&
    await dialog.locator('[data-field=fontSizePt]').getAttribute('placeholder') === 'Style (12)' &&
    await dialog.locator('[data-field=fontSizePt]').inputValue() === '');
  if (process.env.FD_TEST_OUTPUT) await p.screenshot({ path: join(dir, 'paragraph-dialog.png') });
  await dialog.locator('[data-field=fontSizePt]').fill('18');
  await dialog.locator('[data-field=italic]').check();
  await dialog.locator('[data-field=align]').selectOption('right');
  await dialog.locator('[data-field=spaceBeforeEm]').fill('2');
  await dialog.locator('[data-field=lineHeight]').selectOption('2');
  await dialog.locator('.fd-color-trigger[data-field=color]').click();
  await dialog.locator('.stilo-color-picker__value').fill('#aa0000');
  await dialog.locator('.stilo-color-picker__apply').click();
  await dialog.locator('#fd-paragraph-ok').click();
  await dialog.waitFor({ state: 'detached' });
  let b = await blocks(p);
  check('OK gives the paragraph its own formatting',
    JSON.stringify(b[1].direct) === JSON.stringify({ italic: true, fontSizePt: 18, spaceBeforeEm: 2, color: '#aa0000' }) &&
    b[1].align === 'right' && b[1].lineHeight === '2', JSON.stringify(b[1]));
  check('other paragraphs are untouched', !b[0].direct && !b[0].align && !b[2].direct && !b[3].direct);
  let c = await computed(p, 1);
  check('the formatting shows on screen', c.size === '24px' && c.style === 'italic' && c.align === 'right' &&
    c.color === 'rgb(170, 0, 0)' && c.marginTop === '48px', JSON.stringify(c));
  check('the document is marked as edited', await p.evaluate(() => window.__firstDraft.state.dirty));

  // Reopening shows the values.
  await rightClick(p, 1, 'Paragraph…');
  check('reopening Paragraph… shows the paragraph’s values',
    await dialog.locator('[data-field=fontSizePt]').inputValue() === '18' &&
    await dialog.locator('[data-field=align]').inputValue() === 'right' &&
    await dialog.locator('[data-field=italic]').isChecked());
  await dialog.locator('#fd-paragraph-cancel').click();
  await dialog.waitFor({ state: 'detached' });

  // Undo and redo.
  await p.keyboard.press('Control+z');
  b = await blocks(p);
  if (b.length !== 5) console.log(JSON.stringify(b));
  check('Ctrl+Z removes the paragraph formatting in one step', !b[1].direct && !b[1].align && !b[1].lineHeight);
  await p.keyboard.press('Control+y');
  b = await blocks(p);
  check('Ctrl+Y puts it back', b[1].direct?.fontSizePt === 18 && b[1].align === 'right');

  // Enter carries the formatting to the next paragraph.
  await p.evaluate(() => { const e = window.__firstDraft.editor; const end = e.state.doc.child(0).nodeSize + e.state.doc.child(1).nodeSize - 1; e.commands.select(end, end); e.focus(); });
  await p.keyboard.press('Enter');
  await p.keyboard.insertText('Carried on.');
  b = await blocks(p);
  check('Enter carries the paragraph’s own formatting to the next paragraph',
    b[2].text === 'Carried on.' && JSON.stringify(b[2].direct) === JSON.stringify(b[1].direct) && b[2].align === 'right' && b[2].lineHeight === '2',
    JSON.stringify(b[2]));
  for (let i = 0; i < 3 && (await blocks(p)).length > 5; i++) await p.keyboard.press('Control+z');
  b = await blocks(p);
  check('undoing the new paragraph restores the document', b.length === 5 && b[2].text === 'Figure one caption.' &&
    b[1].direct?.fontSizePt === 18, JSON.stringify(b.map(x => x.text)));

  // ODT round trip and HTML export.
  const saved = await computed(p, 1);
  const bytes = await p.evaluate(async () => Array.from(await window.__firstDraft.exportODT()));
  const file = join(dir, 'Paragraphs.odt');
  writeFileSync(file, Uint8Array.from(bytes));
  const xml = strFromU8(unzipSync(readFileSync(file))['content.xml']);
  writeFileSync(join(dir, 'content.xml'), xml);
  const auto = xml.match(/<style:style [^>]*style:family="paragraph"[^>]*>(?:(?!<\/style:style>).)*<\/style:style>/gs) || [];
  check('ODT stores the formatting as an automatic paragraph style', auto.some(s => /style:parent-style-name=/.test(s) &&
    s.includes('fo:text-align="end"') && s.includes('fo:line-height="200%"') && s.includes('fo:font-size="18pt"') &&
    s.includes('fo:color="#aa0000"') && s.includes('fo:font-style="italic"') && s.includes('fo:margin-bottom="9pt"')), auto.join('\n'));
  const html = await p.evaluate(() => window.__firstDraft.wrapDocument(window.__firstDraft.editor.getHTML(), 'x'));
  check('HTML export keeps the formatting', /font-size: 18pt/.test(html) && /text-align: right/.test(html));

  const opening = app.waitForEvent('window');
  await menu(p, 'file-new');
  const q = await ready(await opening);
  await app.evaluate(({ dialog }, file) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] }); }, file);
  await menu(q, 'file-open');
  await q.waitForFunction(file => window.__firstDraft.state.path === file, file);
  const reopened = await blocks(q);
  const second = reopened.find(x => x.text === 'Second body paragraph.');
  c = await computed(q, reopened.indexOf(second));
  check('reopening the ODT brings the formatting back', c.size === '24px' && c.style === 'italic' && c.align === 'right' &&
    c.color === 'rgb(170, 0, 0)' && c.marginTop === '48px' && c.lineHeight === '48px', JSON.stringify({ second, c }));
  check('reopened, spacing that repeats the style still follows it, and the toolbar holds alignment and line spacing',
    JSON.stringify(second.direct) === JSON.stringify({ italic: true, fontSizePt: 18, spaceBeforeEm: 2, color: '#aa0000' }) &&
    second.align === 'right' && second.lineHeight === '2' && c.marginBottom === saved.marginBottom, JSON.stringify({ second, c, saved }));
  await q.close();

  // Clear paragraph formatting.
  await rightClick(p, 1, 'Paragraph…');
  await dialog.locator('#fd-paragraph-clear').click();
  b = await blocks(p);
  c = await computed(p, 1);
  check('Clear paragraph formatting returns the paragraph to its style',
    !b[1].direct && !b[1].align && !b[1].lineHeight && c.size === '16px' && c.style === 'normal');

  // A left override on a centered style.
  await rightClick(p, 2, 'Paragraph…');
  check('Alignment says what the style uses', (await dialog.locator('[data-field=align] option').first().textContent()) === 'Style: Center');
  await dialog.locator('[data-field=align]').selectOption('left');
  await dialog.locator('#fd-paragraph-ok').click();
  b = await blocks(p);
  check('Left on a centered style is kept with the paragraph', b[2].direct?.align === 'left' && !b[2].align &&
    (await computed(p, 2)).align === 'left' && (await computed(p, 3)).align === 'center');
  await p.keyboard.press('Control+z');

  // Several paragraphs at once; a value they don't share starts empty.
  await p.evaluate(() => { const e = window.__firstDraft.editor; e.commands.select(3, e.state.doc.child(0).nodeSize + e.state.doc.child(1).nodeSize + 4); });
  await p.evaluate(() => window.__firstDraft.setContextInManuscript(true));
  await p.evaluate(() => window.__firstDraft.paragraphCommand('paragraph:format'));
  check('a selection across styles shows which paragraphs it covers', (await dialog.locator('#fd-paragraph-style').textContent()).startsWith('3 paragraphs'));
  await dialog.locator('[data-field=rightIndentEm]').fill('3');
  await dialog.locator('#fd-paragraph-ok').click();
  b = await blocks(p);
  check('Paragraph… applies to every selected paragraph', [0, 1, 2].every(i => b[i].direct?.rightIndentEm === 3) && !b[3].direct);
  await p.keyboard.press('Control+z');

  // Typography that changes is taken off the paragraph's text.
  await p.evaluate(() => { const e = window.__firstDraft.editor; const d = e.state.doc; const s = d.child(0).nodeSize; e.commands.select(s + 1, s + d.child(1).nodeSize - 1); e.commands.toggleBold(); });
  await rightClick(p, 1, 'Paragraph…');
  check('bold applied to the whole text shows as ticked', await dialog.locator('[data-field=bold]').isChecked());
  await dialog.locator('[data-field=bold]').uncheck();
  await dialog.locator('#fd-paragraph-ok').click();
  b = await blocks(p);
  check('unticking Bold removes it from the text', !b[1].marks.includes('bold') && !('bold' in (b[1].direct || {})) && (await computed(p, 1)).weight === '400', JSON.stringify([b[1], await computed(p, 1)]));

  // --- Update Style to Match ---------------------------------------------------
  // Caption 1 made italic and red from the toolbar.
  await p.evaluate(() => {
    const e = window.__firstDraft.editor, d = e.state.doc;
    const at = d.child(0).nodeSize + d.child(1).nodeSize;
    e.commands.select(at + 1, at + d.child(2).nodeSize - 1);
    e.commands.toggleItalic(); e.commands.setColor('#0000ff');
  });
  const prompt = p.locator('#fd-update-style');
  await rightClick(p, 2, 'Update Style to Match');
  await prompt.waitFor();
  check('Update Style to Match asks first, naming the style', (await prompt.locator('h2').textContent()).includes('Caption') &&
    await p.evaluate(() => document.activeElement.dataset.choice) === 'cancel');
  await prompt.getByText('Cancel', { exact: true }).click();
  check('Cancel leaves the style alone', !(await manifest(p)).styles.caption.props.italic);
  await rightClick(p, 2, 'Update Style to Match');
  await prompt.getByText('Update', { exact: true }).click();
  const m = await manifest(p);
  b = await blocks(p);
  check('Update copies whole-paragraph toolbar formatting into the style', m.styles.caption.props.italic === true && m.styles.caption.props.color === '#0000ff' &&
    m.styles.caption.props.align === 'center' && m.styles.caption.props.fontSizePt === 10, JSON.stringify(m.styles.caption));
  check('the paragraph now follows the style, without its own formatting', !b[2].marks.length && !b[2].direct);
  c = await computed(p, 3);
  check('every paragraph in the style changes', c.style === 'italic' && c.color === 'rgb(0, 0, 255)');
  await rightClick(p, 4, 'Update Style to Match');
  check('a paragraph with only part of its text bold has nothing to update', !(await prompt.isVisible()) &&
    !(await manifest(p)).styles.body.props.bold);

  // --- New Style from Paragraph… --------------------------------------------------
  await rightClick(p, 0, 'Paragraph…');
  await dialog.locator('[data-field=indentEm]').fill('2');
  await dialog.locator('#fd-paragraph-ok').click();
  const styles = p.locator('#fd-styles-overlay');
  await rightClick(p, 0, 'New Style from Paragraph…');
  await styles.waitFor();
  check('New Style from Paragraph… opens Paragraph Styles with a new style ready to name',
    await styles.locator('#fd-style-name').inputValue() === 'New paragraph style' &&
    await p.evaluate(() => document.activeElement.id) === 'fd-style-name' &&
    await styles.locator('[data-field=indentEm]').inputValue() === '2' &&
    await styles.locator('[data-field=fontSizePt]').inputValue() === '12');
  await styles.locator('#fd-styles-cancel').click();
  check('Cancel creates nothing', Object.keys((await manifest(p)).styles).length === 3 && (await blocks(p))[0].direct?.indentEm === 2);
  await rightClick(p, 0, 'New Style from Paragraph…');
  await styles.locator('#fd-style-name').fill('Block Quote Plain');
  await styles.locator('#fd-styles-ok').click();
  const after = await manifest(p);
  const id = Object.keys(after.styles).find(k => after.styles[k].name === 'Block Quote Plain');
  b = await blocks(p);
  check('OK creates the style and gives it to the paragraph', id && after.styles[id].props.indentEm === 2 &&
    b[0].style === id && !b[0].direct, JSON.stringify({ id, b0: b[0] }));
  check('the toolbar shows the new style', await p.locator('#toolbar [data-item="heading"] .stilo-dropdown__value').textContent() === 'Block Quote Plain');
  await rightClick(p, 0, 'Edit Style…');
  await styles.waitFor();
  check('Edit Style… opens Paragraph Styles on the paragraph\'s own style',
    await styles.locator('#fd-style-select').inputValue() === id && await styles.locator('#fd-style-name').inputValue() === 'Block Quote Plain');
  await styles.locator('#fd-styles-cancel').click();

  // A heading keeps its role in a new style.
  await p.evaluate(() => { const e = window.__firstDraft.editor; e.commands.select(1, 1); window.__firstDraft.setParagraph('h1'); });
  await rightClick(p, 0, 'New Style from Paragraph…');
  check('a new style from a heading keeps the heading role', await styles.locator('[data-field="Paragraph role"]').inputValue() === 'h1');
  await styles.locator('#fd-styles-cancel').click();

  // Outside the manuscript the commands do nothing.
  await p.evaluate(() => { window.__firstDraft.setContextInManuscript(false); window.__firstDraft.paragraphCommand('paragraph:format'); });
  check('the commands only act on the manuscript', !(await dialog.isVisible()));

  check('no renderer errors', errors.length === 0, JSON.stringify(errors));
  console.log(`\n${checks} paragraph formatting checks passed.`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  // Edited windows would ask about unsaved changes; the test needs no answer.
  app.process().kill('SIGKILL');
  process.exit(process.exitCode ?? 0);
}

// 3.7.2: a document from Writer or TextMaker whose own "Body Text" style is
// based on the default paragraph style. It used to import as two styles
// named Body Text, so the Styles dialog refused every change ("Give each
// style in a group a distinct name"), and its 100% line spacing was drawn
// as a CSS line-height of 1, much tighter than single spacing.
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { _electron } from 'playwright-core';

const profile = mkdtempSync(join(tmpdir(), 'fd-imported-'));
const app = await _electron.launch({
  args: [process.env.FD_TEST_ENTRY || '.', '--no-sandbox', '--disable-gpu'],
  env: { ...process.env, FD_PORTABLE_DIR: profile },
});
let checks = 0;
function check(label, ok, detail = '') {
  assert.ok(ok, label + (detail ? ' ' + detail : ''));
  console.log('PASS ' + label);
  checks++;
}
const errors = [];
try {
  const page = await app.firstWindow();
  page.on('pageerror', error => errors.push(error.message));
  await page.waitForFunction(() => window.__firstDraft?.editor);
  const file = resolve('tests/writer-body-text.odt');
  await app.evaluate(({ dialog }, file) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] }); }, file);
  await app.evaluate(({ BrowserWindow, Menu }) => Menu.getApplicationMenu().getMenuItemById('file-open').click({}, BrowserWindow.getAllWindows()[0]));
  await page.waitForFunction(() => window.__firstDraft.editor.getText().includes('pervasive'));
  const styles = await page.evaluate(() => Object.values(window.__firstDraft.styles.getManifest().styles)
    .filter(s => s.kind === 'paragraph').map(s => ({ name: s.name, lineHeight: s.props.lineHeight ?? null })));
  const names = styles.map(s => s.name);
  check('Every paragraph style has its own name', new Set(names.map(n => n.toLowerCase())).size === names.length, JSON.stringify(names));
  check('The document keeps its Body Text', names.filter(n => n === 'Body Text').length === 1);
  check('Its base style is the Default Paragraph Style', names.includes('Default Paragraph Style'), JSON.stringify(names));
  check('100% is single spacing, not a line height of 1', styles.find(s => s.name === 'Body Text').lineHeight === null, JSON.stringify(styles));
  check('Other spacing is kept', styles.find(s => s.name === 'Loose').lineHeight === 1.5, JSON.stringify(styles));
  const leading = await page.evaluate(() => {
    const p = document.querySelector('#editor .ProseMirror p');
    return { lh: getComputedStyle(p).lineHeight, size: parseFloat(getComputedStyle(p).fontSize) };
  });
  check('The text is drawn at the font\'s own leading', leading.lh === 'normal' || parseFloat(leading.lh) > leading.size * 1.1, JSON.stringify(leading));

  // The Styles dialog accepts a change to Body Text's font.
  await page.waitForTimeout(300);
  await page.evaluate(() => document.querySelector('#fd-notice[open] button')?.click());
  await app.evaluate(({ BrowserWindow, Menu }) => Menu.getApplicationMenu().getMenuItemById('styles-manage').click({}, BrowserWindow.getAllWindows()[0]));
  await page.locator('#fd-styles-overlay[open]').waitFor();
  await page.selectOption('#fd-style-select', { label: 'Body Text' });
  await page.locator('#fd-styles-ok').click();
  await page.locator('#fd-styles-overlay').waitFor({ state: 'detached', timeout: 3000 });
  check('The Styles dialog accepts OK', true);

  // A style set that already has duplicate names opens with them numbered.
  const fixed = await page.evaluate(() => {
    const s = window.__firstDraft.styles;
    s.importStyles(JSON.stringify({ version: 3, styles: { body: { name: 'Body Text', kind: 'paragraph', props: {} },
      a: { name: 'Body Text', kind: 'paragraph', props: {} }, b: { name: 'body text', kind: 'paragraph', props: {} } } }));
    return Object.values(s.getManifest().styles).map(x => x.name);
  });
  check('Duplicate names in a style set are numbered', JSON.stringify(fixed) === '["Body Text","Body Text 2","body text 3"]', JSON.stringify(fixed));

  // 3.7.3: TextMaker writes a default style for characters (Times New Roman
  // 10 pt). Links and italic words used to take it instead of the
  // paragraph's font.
  const opened = app.waitForEvent('window');
  await app.evaluate(({ dialog }, file) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] }); }, resolve('tests/textmaker-defaults.odt'));
  await app.evaluate(({ BrowserWindow, Menu }) => Menu.getApplicationMenu().getMenuItemById('file-open').click({}, BrowserWindow.getAllWindows()[0]));
  const second = await opened;
  second.on('pageerror', error => errors.push(error.message));
  await second.waitForFunction(() => window.__firstDraft?.editor.getText().includes('italic words'));
  await second.waitForTimeout(300);
  await second.evaluate(() => document.querySelector('#fd-notice[open] button')?.click());
  const runs = await second.evaluate(() => {
    const p = document.querySelector('#editor .ProseMirror p'), font = el => getComputedStyle(el);
    const deepest = text => [...p.querySelectorAll('*')].filter(e => e.textContent === text).pop();
    const link = deepest('someone@example.edu'), italic = deepest('the italic words');
    return { para: font(p).fontFamily, link: font(link).fontFamily, linkSize: font(link).fontSize, italic: font(italic).fontFamily,
      italicStyle: font(italic).fontStyle, size: font(p).fontSize, color: font(link).color };
  });
  check('A link keeps its paragraph\'s font and size', runs.link === runs.para && runs.linkSize === runs.size && /Noto Sans/.test(runs.para), JSON.stringify(runs));
  check('It is still blue', runs.color === 'rgb(0, 0, 255)', JSON.stringify(runs));
  check('Italic words keep the paragraph\'s font', runs.italic === runs.para && runs.italicStyle === 'italic', JSON.stringify(runs));
  check('No page errors', errors.length === 0, errors.join('\n'));
  console.log(`${checks} imported style checks passed.`);
} finally {
  await app.evaluate(({ app }) => app.exit(0)).catch(() => {});
}

// Compare the actual Chromium pages from Print Preview, the printer callbacks
// and Export → PDF. The test printer captures a PDF instead of sending paper.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { _electron } from 'playwright-core';

const profile = mkdtempSync(join(tmpdir(), 'fd-numbering-'));
const settingsFile = join(profile, 'Data', 'settings.json');
mkdirSync(join(profile, 'Data'));
writeFileSync(settingsFile, JSON.stringify({ startup: 'restore', panelFont: 'serif' }));
const launch = () => _electron.launch({
  args: [process.env.FD_TEST_ENTRY || '.', '--no-sandbox', '--disable-gpu'],
  env: { ...process.env, FD_PORTABLE_DIR: profile },
});

function pages(file, numbered) {
  const text = execFileSync('pdftotext', ['-layout', file, '-'], { encoding: 'utf8' });
  const sheets = text.trimEnd().split('\f');
  assert.ok(sheets.length >= 2, 'The sample spans multiple pages');
  return sheets.map((sheet, i) => {
    const lines = sheet.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    if (numbered) assert.equal(lines.pop(), `Page ${i + 1} of ${sheets.length}`);
    assert.ok(!lines.some(line => /^Page \d+ of \d+$/.test(line)), 'No extra footer on page ' + (i + 1));
    return lines;
  });
}

let app = await launch();
async function documentWindow() {
  const page = await app.firstWindow();
  await page.waitForFunction(() => !!window.__firstDraft?.editor);
  return page;
}
async function menu(page, command) {
  const handle = await app.browserWindow(page);
  const id = await handle.evaluate(win => win.id);
  await handle.dispose();
  await app.evaluate(({ BrowserWindow, Menu }, { id, command }) => {
    const win = BrowserWindow.fromId(id);
    win.focus();
    Menu.getApplicationMenu().getMenuItemById(command).click({}, win);
  }, { id, command });
}
async function settings(page) {
  await menu(page, 'file-settings');
  const dialog = page.locator('#fd-settings[open]');
  await dialog.waitFor();
  // 3.11.0: printing is on the Files page of Settings.
  await dialog.getByRole('tab', { name: 'Files', exact: true }).click();
  return { dialog, checkbox: dialog.getByRole('checkbox', { name: 'Remove page numbers when printing', exact: true }) };
}
async function changeSetting(page, checked, action) {
  const { dialog, checkbox } = await settings(page);
  await checkbox.setChecked(checked);
  await dialog.getByRole('button', { name: action, exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
}
const previewSource = page => page.locator('#pages').getAttribute('src');
async function newPreviewFile(page, previous) {
  await page.waitForFunction(last => {
    const src = document.getElementById('pages').getAttribute('src');
    return src?.startsWith('file:') && src !== last;
  }, previous);
  return fileURLToPath(new URL(await previewSource(page)));
}

try {
  const document = await documentWindow();
  const initial = await settings(document);
  assert.equal(await initial.checkbox.isChecked(), false, 'An older profile starts unticked');
  await initial.checkbox.check();
  await initial.dialog.getByRole('button', { name: 'Cancel' }).click();
  const saved = await settings(document);
  assert.equal(await saved.checkbox.isChecked(), false, 'Cancel discards the tick');
  await saved.dialog.getByRole('button', { name: 'Cancel' }).click();

  const lines = Array.from({ length: 145 }, (_, i) => 'Line ' + (i + 1) + ' of the manuscript.');
  await document.evaluate(html => window.__firstDraft.editor.setHTML(html), '<p>' + lines.join('<br>') + '</p>');
  await app.evaluate(({ BrowserWindow }) => {
    const contents = BrowserWindow.getAllWindows()[0].webContents;
    contents.getPrintersAsync = async () => [{ name: 'Test printer', displayName: 'Test printer', isDefault: true }];
    contents.print = async (options, done) => {
      try {
        const pdf = await contents.printToPDF({ pageSize: options.pageSize, printBackground: true, preferCSSPageSize: true });
        globalThis.fdTestPrint = { silent: options.silent, data: pdf.toString('base64') };
        done(true);
      } catch (error) { done(false, error.message); }
    };
  });
  const nextWindow = app.waitForEvent('window');
  await document.evaluate(() => window.firstDraft.print('Numbering test'));
  const preview = await nextWindow;
  const body = pages(await newPreviewFile(preview, ''), true);
  assert.deepEqual(body.flat(), lines);
  async function printerOutput(silent, numbered) {
    await app.evaluate(() => { globalThis.fdTestPrint = null; });
    if (silent) {
      const reply = await preview.evaluate(() => window.preview.print({ deviceName: 'Test printer', copies: 1 }));
      assert.deepEqual(reply, {});
    } else {
      await preview.evaluate(() => window.preview.printerSettings());
    }
    const result = await app.evaluate(() => globalThis.fdTestPrint);
    assert.equal(result.silent, silent);
    const file = join(profile, 'print-capture.pdf');
    writeFileSync(file, Buffer.from(result.data, 'base64'));
    assert.deepEqual(pages(file, numbered), body);
  }
  await printerOutput(true, true);
  console.log('PASS an existing profile prints a numbered footer on every page by default; Cancel leaves it numbered');

  const secondWindow = app.waitForEvent('window');
  await menu(document, 'file-new');
  const second = await secondWindow;
  await second.waitForFunction(() => !!window.__firstDraft?.editor);
  const original = await previewSource(preview);
  await changeSetting(second, true, 'OK');
  assert.deepEqual(pages(await newPreviewFile(preview, original), false), body);
  const persisted = JSON.parse(readFileSync(settingsFile, 'utf8'));
  assert.equal(persisted.removePrintPageNumbers, true);
  assert.equal(persisted.panelFont, 'serif');
  await printerOutput(false, false);
  const exportFile = join(profile, 'numbered-export.pdf');
  await app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath });
  }, exportFile);
  const [exported] = await Promise.all([
    document.evaluate(() => window.firstDraft.exportPdf('Numbered export')),
    printerOutput(true, false),
  ]);
  assert.equal(exported.path, exportFile);
  assert.deepEqual(pages(exportFile, true), body);
  console.log('PASS applying in another window refreshes the open preview, both printer paths omit every footer, and simultaneous PDF export stays numbered');

  const unnumbered = await previewSource(preview);
  await changeSetting(document, false, 'OK');
  assert.deepEqual(pages(await newPreviewFile(preview, unnumbered), true), body);
  await printerOutput(false, true);
  await changeSetting(document, true, 'OK');
  await app.evaluate(({ app }) => app.exit(0));
  app = await launch();
  const restored = await settings(await documentWindow());
  assert.equal(await restored.checkbox.isChecked(), true);
  console.log('PASS unticking restores all numbered footers and the saved preference survives a restart');
} finally {
  await app.evaluate(({ app }) => app.exit(0)).catch(() => {});
}

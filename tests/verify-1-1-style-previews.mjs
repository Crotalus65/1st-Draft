// Compare the editor's computed typography with the actual controls a writer sees.
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron } from 'playwright-core';

const profile = mkdtempSync(join(tmpdir(), 'fd-style-previews-'));
const app = await _electron.launch({
  args: [process.env.FD_TEST_ENTRY || '.', '--no-sandbox', '--disable-gpu'],
  env: { ...process.env, FD_PORTABLE_DIR: profile },
});
const errors = [];
try {
  const p = await app.firstWindow();
  p.on('pageerror', e => errors.push(e.message));
  p.setDefaultTimeout(8000);
  await p.locator('#toolbar [data-item=heading]').waitFor();
  await p.emulateMedia({ colorScheme: null });
  const win = await app.browserWindow(p);
  await win.evaluate(w => w.setContentSize(1230, 760));
  await win.dispose();
  await p.locator('#fd-panel-toggle').click();
  await p.locator('#fd-left-panel-toggle').click();
  const panel = p.locator('#fd-style-panel');
  const row = id => panel.locator('[data-style-id="' + id + '"]');
  const read = locator => locator.evaluate(el => {
    const s = getComputedStyle(el);
    return [s.color, s.fontStyle, s.fontFamily, s.fontWeight, s.textDecorationLine, s.fontSize, s.backgroundColor, s.textAlign];
  });
  const toolbar = p.locator('#toolbar [data-item=heading]');
  const control = p.locator('#fd-control [data-item=paragraphStyle]');
  const toolbarOption = p.locator('#toolbar [data-option=paragraph] .stilo-dropdown__label');
  const controlOption = p.locator('#fd-control [data-option=style-body] .stilo-dropdown__label');
  const second = p.locator('#editor .ProseMirror > p').nth(1);
  const preview = row('body').locator('.fd-catalog-name');
  const confirm = p.locator('#fd-update-style');
  const dialog = p.locator('#fd-styles-overlay');
  const shot = async name => {
    if (process.env.FD_TEST_OUTPUT) await p.screenshot({ path: join(process.env.FD_TEST_OUTPUT, name + '.png') });
  };

  await p.evaluate(() => {
    const { editor: e } = window.__firstDraft;
    e.setHTML('<p>Red sample</p><p>Another paragraph</p>', { resetHistory: true });
    e.commands.select(1, 11);
    e.commands.toggleItalic();
    e.commands.setColor('#cc0000');
    e.focus();
  });
  await row('body').getByText('Update Style to Match', { exact: true }).click();
  await confirm.locator('[data-choice=update]').click();
  const red = await read(second);
  assert.deepEqual(red.slice(0, 2), ['rgb(204, 0, 0)', 'italic']);
  console.log('PASS Updating a style captures red italics and changes other paragraphs');
  assert.deepEqual(await read(preview), red);
  assert.deepEqual(await read(toolbarOption), red);
  assert.deepEqual(await read(controlOption), red);
  for (const picker of [toolbar, control])
    assert.deepEqual((await read(picker.locator('.stilo-dropdown__value'))).slice(0, 5), red.slice(0, 5));
  console.log('PASS Both menus, closed selectors and the Styles panel match the document');
  await toolbar.click();
  await shot('style-list');
  await p.keyboard.press('Escape');
  await row('body').getByText('Edit Style', { exact: true }).click();
  const style = dialog.locator('#fd-style-select');
  const current = style.locator('selectedcontent span');
  const name = dialog.locator('#fd-style-name');
  const cancel = dialog.locator('#fd-styles-cancel');
  const ok = dialog.locator('#fd-styles-ok');
  assert.deepEqual((await read(current)).slice(0, 5), red.slice(0, 5));
  await style.click();
  assert.deepEqual(await read(style.locator('option[value=body] span')), red);
  await shot('style-dialog');
  await p.keyboard.press('Escape');
  await dialog.locator('[data-field=italic]').uncheck();
  assert.equal((await read(current))[1], 'normal');
  await cancel.click();
  assert.deepEqual(await read(preview), red);
  console.log('PASS The style dialog previews unsaved changes and Cancel keeps the saved style');

  const newParagraph = panel.getByRole('button', { name: 'New Paragraph Style', exact: true });
  const newCharacter = panel.getByRole('button', { name: 'New Character Style', exact: true });
  await newParagraph.click();
  assert.equal(await name.inputValue(), 'New paragraph style');
  assert.ok(await name.evaluate(n => document.activeElement === n && n.selectionEnd === n.value.length));
  await name.fill('Rubric');
  const id = await style.inputValue();
  await dialog.locator('[data-field=fontSizePt]').fill('16');
  await dialog.locator('[data-field=bold]').check();
  await dialog.locator('[data-field=underline]').check();
  await dialog.locator('[data-field=align]').selectOption('center');
  await dialog.locator('.fd-color-trigger[data-field=background]').click();
  await dialog.locator('.stilo-color-picker__value').fill('#ffeebb');
  await dialog.locator('.stilo-color-picker__apply').click();
  assert.equal(await current.textContent(), 'Rubric');
  assert.equal((await read(current))[6], 'rgb(255, 238, 187)');
  await ok.click();
  assert.deepEqual(await read(second), red);
  await p.evaluate(() => window.__firstDraft.editor.commands.select(16, 16));
  await row(id).locator('.fd-catalog-name').click();
  const sample = await read(second);
  assert.deepEqual(sample.slice(3), ['700', 'underline', '21.3333px', 'rgb(255, 238, 187)', 'center']);
  assert.equal((await read(toolbar.locator('.stilo-dropdown__value')))[1], 'normal');
  const copies = [
    row(id).locator('.fd-catalog-name'),
    p.locator('#toolbar [data-option="' + id + '"] .stilo-dropdown__label'),
    p.locator('#fd-control [data-option="style-' + id + '"] .stilo-dropdown__label'),
  ];
  for (const label of copies) assert.deepEqual(await read(label), sample);
  console.log('PASS A new paragraph style appears in both menus and the panel with its size, weight, underline, fill and alignment');
  await newCharacter.click();
  assert.equal(await name.inputValue(), 'New character style');
  await name.fill('Emphasis');
  await dialog.locator('[data-field=italic]').selectOption('on');
  await ok.click();
  await newCharacter.click();
  assert.equal(await name.inputValue(), 'New character style');
  await cancel.click();
  assert.ok(await newParagraph.isVisible() && await newCharacter.isVisible());
  console.log('PASS New Paragraph Style and New Character Style remain available with populated lists');
  await shot('style-panel');
  await p.emulateMedia({ colorScheme: 'dark' });
  for (const label of copies) assert.deepEqual(await read(label), await read(second));
  assert.deepEqual(await read(preview), await read(p.locator('#editor .ProseMirror > p').first()));
  assert.notEqual((await read(preview))[0], red[0]);
  console.log('PASS Dark mode uses the same screen colors as the editor');
  await shot('style-dark');
  await p.emulateMedia({ colorScheme: null });
  const file = join(profile, 'Preview.odt');
  writeFileSync(file, Uint8Array.from(await p.evaluate(async () => Array.from(await window.__firstDraft.exportODT()))));
  const opening = app.waitForEvent('window');
  await app.evaluate(({ BrowserWindow, Menu }) => Menu.getApplicationMenu().getMenuItemById('file-new').click({}, BrowserWindow.getFocusedWindow()));
  const q = await opening;
  q.setDefaultTimeout(8000);
  q.on('pageerror', e => errors.push(e.message));
  await q.locator('#toolbar [data-item=heading]').waitFor();
  await app.evaluate(({ BrowserWindow, Menu, dialog }, file) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] });
    Menu.getApplicationMenu().getMenuItemById('file-open').click({}, BrowserWindow.getFocusedWindow());
  }, file);
  await q.waitForFunction(file => window.__firstDraft.state.path === file, file);
  const reopened = q.locator('#editor .ProseMirror > p');
  assert.deepEqual(await read(reopened.first()), red);
  assert.deepEqual(await read(reopened.nth(1)), sample);
  assert.deepEqual(await read(q.locator('#toolbar [data-option=paragraph] .stilo-dropdown__label')), red);
  assert.deepEqual(await read(q.getByRole('button', { name: 'Apply Rubric', exact: true })), sample);
  console.log('PASS Red italics and the new style still match after reopening the ODT');

  const before = (await toolbar.boundingBox()).width;
  await p.evaluate(id => {
    const fd = window.__firstDraft;
    const manifest = JSON.parse(fd.styles.exportStyles());
    manifest.styles[id].name = 'Extra large '.repeat(8).trim();
    manifest.styles[id].props.fontSizePt = 96;
    fd.styles.importStyles(JSON.stringify(manifest));
    fd.editor.commands.select(16, 16);
  }, id);
  assert.equal((await read(second))[5], '128px');
  assert.equal((await read(copies[0]))[5], '32px');
  assert.equal((await toolbar.boundingBox()).width, before);
  assert.ok(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
  console.log('PASS A 96-point style keeps its size in the manuscript without widening the toolbar or panel');
  assert.deepEqual(errors, []);
} finally {
  await app.evaluate(({ app }) => app.exit(0)).catch(() => {});
}

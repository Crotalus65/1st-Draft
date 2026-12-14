// Exercise the real menu, status button, saved preferences, and document outputs.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { _electron } from 'playwright-core';
import { strFromU8, unzipSync } from 'fflate';

const out = resolve(process.env.FD_TEST_OUTPUT || mkdtempSync(join(tmpdir(), 'fd-display-output-')));
mkdirSync(out, { recursive: true });
const portable = mkdtempSync(join(tmpdir(), 'fd-display-'));
mkdirSync(join(portable, 'Data'));
const preferences = join(portable, 'Data', 'toolbar.json');
writeFileSync(preferences, '{"iconSize":"large"}'); // settings from 2.1.1
let app;

async function launch() {
  app = await _electron.launch({
    args: [process.env.FD_TEST_ENTRY || '.', '--no-sandbox', '--disable-gpu'],
    env: { ...process.env, FD_PORTABLE_DIR: portable },
  });
  return ready(await app.firstWindow());
}
async function ready(page) {
  // Allow the Electron theme to reach Chromium instead of Playwright's emulated preference.
  await page.emulateMedia({ colorScheme: null });
  await page.locator('#toolbar [data-item="bold"]').waitFor();
  return page;
}
async function stop() {
  if (app) await app.evaluate(({ app }) => app.exit(0)).catch(() => {});
}
async function menu(page, item) {
  const window = await app.browserWindow(page);
  const id = await window.evaluate(win => win.id);
  await window.dispose();
  await app.evaluate(({ Menu, BrowserWindow }, { id, item }) => {
    const win = BrowserWindow.fromId(id);
    win.focus();
    Menu.getApplicationMenu().getMenuItemById(item).click({}, win);
  }, { id, item });
}
async function theme(page, dark) {
  await page.waitForFunction(dark => getComputedStyle(document.documentElement).colorScheme.includes(dark ? 'dark' : 'light'), dark);
  const menuChecked = await app.evaluate(({ Menu }) => Menu.getApplicationMenu().getMenuItemById('styles-dark-mode').checked);
  assert.equal(menuChecked, dark);
}
async function writeFromMenu(page, item, name) {
  const path = join(out, name);
  assert.ok(!existsSync(path), 'Use an empty output folder.');
  await app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath });
  }, path);
  await menu(page, item);
  for (let i = 0; i < 150 && !existsSync(path); i++) await page.waitForTimeout(60);
  assert.ok(existsSync(path), name);
  return readFileSync(path);
}
const markup = page => page.evaluate(() => {
  const { editor, wrapDocument } = window.__firstDraft;
  return wrapDocument(editor.getHTML(), 'Display test');
});
const contentXml = bytes => strFromU8(unzipSync(bytes)['content.xml']);
const renderedPdf = name => execFileSync('pdftoppm', ['-r', '96', join(out, name)], { maxBuffer: 8 * 1024 * 1024 });
const button = page => page.getByRole('button', { name: /Reset zoom to 100%/ });
const zoom = page => button(page).textContent();
const selected = page => page.evaluate(() => {
  const w = window.__firstDraft;
  return [w.editor.state.selection.from, w.editor.state.selection.to, w.editor.view.hasFocus()];
});

try {
  let page = await launch();
  await theme(page, false);
  assert.equal(await page.locator('#toolbar').getAttribute('data-icon-size'), 'large');
  const order = await app.evaluate(({ Menu }) => {
    const file = Menu.getApplicationMenu().items.find(item => item.label === 'File').submenu;
    if (file.items.some(item => item.id === 'file-clean-copy')) return [];
    return file.getMenuItemById('file-export').submenu.items.map(item => item.id);
  });
  assert.deepEqual(order, ['file-export-pdf', 'file-export-html', 'file-export-docx', 'file-clean-copy']);

  await page.evaluate(() => {
    const w = window.__firstDraft;
    w.loadFileText('<h2>Interview notes</h2><p>One two three four. <span style="color:#17284a">Ink</span> <mark style="background-color:#ffe599">Highlight</mark></p>', null);
    w.styles.setStyleProps('body', { color: '#252530' });
    w.styles.applyStyles();
    w.editor.commands.select(2, 5);
    w.editor.focus();
    w.flashStatus('Editing report');
  });
  const selection = await selected(page);
  await page.keyboard.press('Control+=');
  assert.equal(await zoom(page), '110%');
  await button(page).click();
  assert.equal(await zoom(page), '100%');
  assert.deepEqual(await selected(page), selection);
  assert.equal(await page.locator('#fd-status-text').textContent(), 'Editing report');
  await page.keyboard.press('Control+-');
  await button(page).focus();
  await page.keyboard.press('Space');
  assert.equal(await zoom(page), '100%');
  assert.equal(await page.evaluate(() => window.__firstDraft.state.dirty), false);

  await menu(page, 'edit-add-comment');
  const bubble = page.locator('#fd-comment-bubble:popover-open');
  await bubble.getByRole('textbox').fill('Reviewer note');
  await bubble.getByRole('button', { name: 'Done' }).click();
  await menu(page, 'edit-comments');
  await writeFromMenu(page, 'file-save-as', 'Reviewed.odt');
  await page.waitForFunction(() => !window.__firstDraft.state.dirty);
  const original = await markup(page);
  const htmlLight = await writeFromMenu(page, 'file-export-html', 'Light.html');
  await writeFromMenu(page, 'file-export-pdf', 'Light.pdf');
  const lightInk = await page.locator('#editor span[style*="color:"]').first().evaluate(el => getComputedStyle(el).color);
  const lightBody = await page.locator('#editor .ProseMirror > p').evaluate(el => getComputedStyle(el).color);

  await menu(page, 'styles-dark-mode');
  await theme(page, true);
  await page.waitForFunction(before => getComputedStyle(document.querySelector('#editor span[style*="color:"]')).color !== before, lightInk);
  assert.notEqual(await page.locator('#editor .ProseMirror > p').evaluate(el => getComputedStyle(el).color), lightBody);
  assert.match(await page.locator('#editor mark').evaluate(el => getComputedStyle(el).backgroundColor), /^oklch\(/);
  assert.equal(await markup(page), original);
  assert.ok(!await page.evaluate(() => window.__firstDraft.state.dirty));
  assert.deepEqual(await writeFromMenu(page, 'file-export-html', 'Dark.html'), htmlLight);
  await writeFromMenu(page, 'file-export-pdf', 'Dark.pdf');
  assert.ok(renderedPdf('Light.pdf').equals(renderedPdf('Dark.pdf')), 'The full printed sheet, including its margins, is identical in both themes');
  const clean = await writeFromMenu(page, 'file-clean-copy', 'Clean.odt');
  const reviewed = readFileSync(join(out, 'Reviewed.odt'));
  assert.doesNotMatch(contentXml(clean), /office:annotation/);
  assert.match(contentXml(reviewed), /Reviewer note/);
  assert.deepEqual(unzipSync(clean)['styles.xml'], unzipSync(reviewed)['styles.xml']);
  assert.match(contentXml(clean), /#17284a/);
  assert.match(contentXml(clean), /#ffe599/);
  assert.equal(await markup(page), original);
  assert.equal(await page.evaluate(() => window.__firstDraft.state.path), join(out, 'Reviewed.odt'));

  const nextWindow = app.waitForEvent('window');
  await menu(page, 'file-new');
  const second = await ready(await nextWindow);
  await theme(second, true);
  await second.keyboard.press('Control+=');
  assert.equal(await zoom(second), '110%');
  assert.equal(await zoom(page), '100%');
  await menu(page, 'styles-dark-mode');
  await theme(page, false);
  await theme(second, false);
  assert.equal(await page.locator('#editor span[style*="color:"]').first().evaluate(el => getComputedStyle(el).color), lightInk);
  await menu(second, 'styles-dark-mode');
  await menu(page, 'styles-icons-small');
  // Wait for the debounced zoom write before terminating Electron. Since
  // 3.11.0 a restart uses the last zoom chosen, including in another window.
  const saved = () => JSON.parse(readFileSync(preferences, 'utf8'));
  for (let i = 0; i < 100 && saved().zoom !== 1.1; i++) await second.waitForTimeout(25);
  const kept = saved();
  assert.equal(kept.zoom, 1.1);
  assert.deepEqual({ iconSize: kept.iconSize, theme: kept.theme, toolbarVisible: kept.toolbarVisible }, { iconSize: 'small', theme: 'dark', toolbarVisible: true });
  assert.ok(['comments', 'footnotes', 'endnotes', 'navigation', 'control'].includes(kept.panel?.view) && kept.panel.width >= 200);
  await stop();

  page = await launch();
  await theme(page, true);
  assert.equal(await page.locator('#toolbar').getAttribute('data-icon-size'), 'small');
  assert.equal(await zoom(page), '110%');
  await menu(page, 'styles-dark-mode');
  await stop();
  page = await launch();
  await theme(page, false);
  console.log('Passed zoom input, focus, per-window zoom, theme switching, migration and restart, and HTML, PDF and clean ODT export checks.');
  console.log('Light.pdf and Dark.pdf are matching-layout fixtures in ' + out);
} finally {
  await stop();
}

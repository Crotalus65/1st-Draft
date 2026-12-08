// 3.5.10: no stray horizontal scroll bar under the status bar, separate
// footnote and endnote toolbar buttons, a clearer side panel button, the
// toolbar location setting (top, bottom or off) and File → Print Preview.
import { includeToolbarCommands } from './toolbar-profile.mjs';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron } from 'playwright-core';

const profile = mkdtempSync(join(tmpdir(), 'fd-toolbar-'));
includeToolbarCommands(profile, 'footnote', 'endnote');
const launch = () => _electron.launch({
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
async function ready(page) {
  page.on('pageerror', error => errors.push(error.message));
  await page.locator('#toolbar [data-item=bold]').waitFor({ state: 'attached' });
  await page.waitForFunction(() => window.__firstDraft?.sidePanel);
  return page;
}
async function menu(app, command) {
  await app.evaluate(({ BrowserWindow, Menu }, command) => {
    const win = BrowserWindow.getAllWindows().find(w => !w.getParentWindow());
    win.focus();
    Menu.getApplicationMenu().getMenuItemById(command).click({}, win);
  }, command);
}
const noSideways = page => page.evaluate(() => {
  const root = document.documentElement;
  return root.scrollWidth <= root.clientWidth && root.scrollHeight <= root.clientHeight
    && document.body.scrollWidth <= document.body.clientWidth;
});
const order = page => page.evaluate(() => ['toolbar', 'fd-document-area', 'statusbar']
  .map(id => [id, document.getElementById(id).getBoundingClientRect().top])
  .sort((a, b) => a[1] - b[1]).map(([id]) => id).join(' '));
const appearance = () => JSON.parse(readFileSync(join(profile, 'Data', 'toolbar.json'), 'utf8'));
async function setLocation(page, value) {
  await page.evaluate(() => window.__firstDraft.editor.commands.blur?.());
  const app = page.__app;
  await menu(app, 'file-settings');
  await page.locator('#fd-settings[open]').waitFor();
  // 3.11.0: the toolbar's place is on the Appearance page of Settings.
  await page.locator('#fd-settings [role=tab][data-tab=appearance]').click();
  await page.locator(`[name=toolbarLocation][value=${value}]`).check();
  await page.locator('#fd-settings [data-apply]').click();
  await page.locator('#fd-settings').waitFor({ state: 'hidden' });
}

let app = await launch();
try {
  let page = await ready(await app.firstWindow());
  page.__app = app;

  // -------------------------------------- 1. no bar under the status bar --
  check('The window has no scroll bar of its own', await noSideways(page));
  await page.locator('#fd-panel-toggle').click();
  await page.locator('#fd-side-panel').waitFor();
  check('Nor with the side panel open', await noSideways(page));
  check('The status bar is the last thing in the window', await page.evaluate(() =>
    Math.abs(document.getElementById('statusbar').getBoundingClientRect().bottom - innerHeight) < 1));

  // ------------------------------------------- 3. the side panel button --
  const arrow = await page.evaluate(() => {
    const button = document.getElementById('fd-panel-toggle'), strip = document.getElementById('fd-panel-strip');
    const svg = button.querySelector('svg').getBoundingClientRect(), box = strip.getBoundingClientRect();
    return { solid: !!button.querySelector('svg path[fill=currentColor]'), opacity: Number(getComputedStyle(button).opacity),
      inside: svg.left >= box.left - 0.5 && svg.right <= box.right + 0.5, height: svg.height,
      flipped: getComputedStyle(button.querySelector('svg')).scale };
  });
  check('The side panel button is a solid triangle', arrow.solid);
  check('It is darker than before', arrow.opacity >= 0.7, String(arrow.opacity));
  check('It is bigger than before and fits in its strip', arrow.height >= 14 && arrow.inside, JSON.stringify(arrow));
  check('It points right while the panel is open', arrow.flipped === '-1 1', arrow.flipped);
  await page.locator('#fd-panel-toggle').click();
  await page.locator('#fd-side-panel').waitFor({ state: 'hidden' });
  check('And left while it is closed', await page.evaluate(() =>
    getComputedStyle(document.querySelector('#fd-panel-toggle svg')).scale) === 'none');

  // ------------------------------------- 2. footnote and endnote buttons --
  const buttons = await page.evaluate(() => [...document.querySelectorAll('#toolbar [data-item]')].map(b => b.dataset.item));
  check('A custom toolbar can put Footnote and Endnote side by side',
    buttons.indexOf('endnote') === buttons.indexOf('footnote') + 1, buttons.join(' '));
  check('They have different icons', await page.evaluate(() =>
    document.querySelector('#toolbar [data-item=footnote] use').getAttribute('href') === '#fd-icon-text_footnote'
    && document.querySelector('#toolbar [data-item=endnote] use').getAttribute('href') === '#fd-icon-document_endnote'));
  check('Their tooltips name them', await page.locator('#toolbar [data-item=footnote]').getAttribute('aria-label') === 'Insert Footnote'
    && await page.locator('#toolbar [data-item=endnote]').getAttribute('aria-label') === 'Insert Endnote');
  check('The note choice dialog is gone', await page.locator('#fd-note-choice').count() === 0);
  await page.evaluate(() => window.__firstDraft.loadFileText('<p>First paragraph of text.</p><p>Second paragraph.</p>', null));
  for (const kind of ['footnote', 'endnote']) {
    await page.locator('#editor .ProseMirror p').first().click();
    await page.keyboard.press('End');
    await page.locator(`#toolbar [data-item=${kind}]`).click();
    await page.locator('#fd-note-panel .ProseMirror').waitFor();
    check(`The ${kind} button opens a new ${kind} straight away`,
      (await page.textContent('#fd-note-heading')).startsWith(kind[0].toUpperCase() + kind.slice(1)));
    await page.keyboard.insertText(`A ${kind}.`);
    await page.locator('#fd-note-panel [data-note-done]').click();
    await page.locator('#fd-note-panel').waitFor({ state: 'hidden' });
  }
  const kinds = await page.evaluate(() => {
    const out = [];
    window.__firstDraft.editor.state.doc.descendants(n => { if (n.type.name === 'endnote') out.push(n.attrs.kind); });
    return out;
  });
  check('One footnote and one endnote were added', kinds.sort().join() === 'endnote,footnote', kinds.join());

  // ----------------------------------------------- 4. toolbar location --
  check('The toolbar starts at the top', await order(page) === 'toolbar fd-document-area statusbar');
  await menu(app, 'file-settings');
  await page.locator('#fd-settings[open]').waitFor();
  check('Settings shows Top as the toolbar location', await page.locator('[name=toolbarLocation][value=top]').isChecked());
  await page.locator('#fd-settings [data-cancel]').click();
  await setLocation(page, 'bottom');
  check('Bottom puts the toolbar between the text and the status bar', await order(page) === 'fd-document-area toolbar statusbar');
  check('The toolbar touches the status bar', await page.evaluate(() =>
    Math.abs(document.getElementById('toolbar').getBoundingClientRect().bottom - document.getElementById('statusbar').getBoundingClientRect().top) < 1));
  check('Bottom is kept in Data/toolbar.json', appearance().toolbarPlace === 'bottom' && appearance().toolbarVisible === true);
  check('Still no scroll bar with the toolbar at the bottom', await noSideways(page));
  check('The status bar button shows the bottom icon', await page.locator('#fd-toolbar-toggle use').getAttribute('href') === '#fd-icon-panel_bottom_contract');
  // A menu on a bottom toolbar opens upward, inside the window.
  await page.locator('#toolbar [data-item=heading]').click();
  const menuBox = await page.locator('.stilo-dropdown__menu:not([hidden])').first().boundingBox();
  const barTop = await page.evaluate(() => document.getElementById('toolbar').getBoundingClientRect().top);
  check('Its menus open upward', menuBox && menuBox.y + menuBox.height <= barTop + 1, JSON.stringify(menuBox));
  await page.keyboard.press('Escape');
  await page.locator('#editor .ProseMirror').click();
  await page.keyboard.press('Control+f');
  const find = await page.locator('#toolbar .stilo-find-bar').boundingBox();
  check('Find and Replace opens above a bottom toolbar', find && find.y + find.height <= barTop + 1, JSON.stringify(find));
  await page.keyboard.press('Escape');

  await page.locator('#fd-toolbar-toggle').click();
  check('The status bar button still hides the toolbar', !(await page.locator('#toolbar').isVisible()));
  await menu(app, 'file-settings');
  await page.locator('#fd-settings[open]').waitFor();
  check('Settings then shows Off', await page.locator('[name=toolbarLocation][value=off]').isChecked());
  await page.locator('#fd-settings [data-cancel]').click();
  await page.locator('#fd-toolbar-toggle').click();
  check('Showing it again puts it back at the bottom', await order(page) === 'fd-document-area toolbar statusbar');

  await setLocation(page, 'off');
  check('Off hides the toolbar', !(await page.locator('#toolbar').isVisible()) && appearance().toolbarVisible === false);
  check('Off keeps the last place', appearance().toolbarPlace === 'bottom');
  await page.locator('#editor .ProseMirror').click();
  await page.keyboard.press('Control+f');
  check('Find and Replace still opens with the toolbar off', await page.locator('#toolbar .stilo-find-bar').isVisible());
  await page.keyboard.press('Escape');

  // Every window follows; a new window and a restart open the same way.
  await app.evaluate(({ app }) => app.exit(0)).catch(() => {});
  app = await launch();
  page = await ready(await app.firstWindow());
  page.__app = app;
  check('Off survives a restart', !(await page.locator('#toolbar').isVisible()));
  await setLocation(page, 'top');
  check('Top puts it back above the text', await order(page) === 'toolbar fd-document-area statusbar'
    && await page.locator('#toolbar').isVisible() && appearance().toolbarPlace === 'top');
  check('The status bar button shows the top icon', await page.locator('#fd-toolbar-toggle use').getAttribute('href') === '#fd-icon-panel_top_contract');

  // ------------------------------------------------- 5. print preview --
  await page.evaluate(() => window.__firstDraft.loadFileText('<h1>Preview</h1>' + '<p>Text for the printed pages.</p>'.repeat(80), null));
  const [preview] = await Promise.all([app.waitForEvent('window', { timeout: 20000 }), menu(app, 'file-print-preview')]);
  await preview.waitForLoadState();
  // The window shows once Chromium's PDF viewer has drawn the first page.
  for (let i = 0; i < 100 && !(await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows().find(w => w.getParentWindow())?.isVisible())); i++) await page.waitForTimeout(100);
  const info = await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows().find(w => w.getParentWindow());
    return win && { title: win.getTitle(), visible: win.isVisible(), file: win.previewFile, menu: win.isMenuBarVisible() };
  });
  check('Print Preview opens a window of its own', info?.visible, JSON.stringify(info));
  check('Its title names the document', info.title === 'Print Preview — Untitled', info.title);
  const file = info.file;
  check('It shows a PDF of the document', /\.pdf$/i.test(file) && existsSync(file) && readFileSync(file).subarray(0, 5).toString() === '%PDF-', file);
  const pdf = readFileSync(file, 'latin1');
  const pages = (pdf.match(/\/Type\s*\/Page[^s]/g) || []).length;
  check('The PDF has several Letter pages', pages >= 2 && /\/MediaBox\s*\[\s*0 0 612 792\s*\]/.test(pdf), String(pages));
  await menu(app, 'file-print-preview');
  await page.waitForTimeout(1500);
  const count = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().filter(w => w.getParentWindow()).length);
  check('Asking again reuses the preview window', count === 1, String(count));
  const file2 = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(w => w.getParentWindow()).previewFile);
  await page.waitForTimeout(1200);
  check('The earlier temporary PDF is deleted', file2 !== file && !existsSync(file), file2);
  // The bar over the pages: printer, copies, Print (3.7.1).
  const bar = await preview.evaluate(() => ({
    frame: document.getElementById('pages').src, print: !!document.getElementById('print'),
    printer: document.getElementById('printer').options.length, copies: document.getElementById('copies').value,
  }));
  check('The preview shows the PDF under a Print bar', bar.frame.endsWith('.pdf#zoom=67') && bar.print && bar.printer >= 1 && bar.copies === '1', JSON.stringify(bar));
  const fit = await app.evaluate(async ({ BrowserWindow, screen }) => {
    const win = BrowserWindow.getAllWindows().find(w => w.getParentWindow());
    const work = screen.getDisplayMatching(win.getBounds()).workArea, b = win.getBounds();
    const viewer = win.webContents.mainFrame.framesInSubtree.find(f => f.url.startsWith('chrome-extension://'));
    const inside = await viewer.executeJavaScript(`(() => { const r = document.querySelector('pdf-viewer').shadowRoot;
      return { side: r.querySelector('#sidenav').getBoundingClientRect().width, zoom: r.querySelector('viewer-toolbar')?.shadowRoot?.querySelector('input#zoom-input, #zoom-controls input')?.value ?? null }; })()`);
    return { onScreen: b.x >= work.x && b.y >= work.y && b.x + b.width <= work.x + work.width && b.y + b.height <= work.y + work.height,
      content: win.getContentSize(), ...inside };
  });
  check('The preview window fits on the screen', fit.onScreen, JSON.stringify(fit));
  check('Its thumbnails are narrower', fit.side > 100 && fit.side <= 170, JSON.stringify(fit));
  check('It opens at 67%', fit.zoom === null || /^67/.test(fit.zoom), JSON.stringify(fit));
  // File → Print… opens the same preview instead of the Windows dialog.
  let printed = null;
  await app.evaluate(({ BrowserWindow }) => {
    const doc = BrowserWindow.getAllWindows().find(w => !w.getParentWindow());
    globalThis.__printCalls = [];
    doc.webContents.print = (options, done) => { globalThis.__printCalls.push(options); done?.(true, ''); };
    doc.webContents.getPrintersAsync = async () => [{ name: 'Office', displayName: 'Office laser', isDefault: false }, { name: 'Home', displayName: 'Home inkjet', isDefault: true }];
  });
  await menu(app, 'file-print');
  await page.waitForTimeout(1200);
  printed = await app.evaluate(() => globalThis.__printCalls.length);
  check('File → Print… does not open the Windows dialog', printed === 0, String(printed));
  check('It reuses the preview window', await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().filter(w => w.getParentWindow()).length) === 1);
  await preview.reload();
  await preview.waitForFunction(() => !document.getElementById('print').disabled);
  check('The default printer is chosen', await preview.evaluate(() => document.getElementById('printer').value) === 'Home');
  await preview.selectOption('#printer', 'Office');
  await preview.fill('#copies', '2');
  await preview.click('#print');
  await preview.locator('#status', { hasText: 'Sent to Office laser' }).waitFor();
  const call = await app.evaluate(() => globalThis.__printCalls[0]);
  check('Print sends straight to the chosen printer', call.silent === true && call.deviceName === 'Office' && call.copies === 2 && call.pageSize === 'Letter', JSON.stringify(call));
  await preview.click('#settings');
  await page.waitForTimeout(300);
  check('More settings… opens the Windows dialog', await app.evaluate(() => globalThis.__printCalls[1]?.silent === false));
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(w => w.getParentWindow()).close());
  await page.waitForTimeout(800);
  check('Closing the preview deletes its temporary PDF', !existsSync(file2));
  check('The document window is untouched', (await page.title()).includes('1st Draft'));

  check('No page errors', errors.length === 0, errors.join('; '));
  console.log(`\n${checks} checks passed.`);
} finally {
  await app.evaluate(({ app }) => app.exit(0)).catch(() => {});
}

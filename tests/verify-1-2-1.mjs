// Appearance and document state in real editor windows. Simulate the file pickers.
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron } from 'playwright-core';

const profile = mkdtempSync(join(tmpdir(), 'fd-appearance-'));
const prefs = join(profile, 'Data', 'toolbar.json');
const items = ['bold', 'italic', 'underline', '|', 'undo', 'redo'];
mkdirSync(join(profile, 'Data'));
writeFileSync(prefs, JSON.stringify({ toolbarItems: items, iconSize: 'small' }));
const stored = () => JSON.parse(readFileSync(prefs, 'utf8'));
const errors = [];
const launch = () => _electron.launch({
  args: [process.env.FD_TEST_ENTRY || '.', '--no-sandbox', '--disable-gpu'],
  env: { ...process.env, FD_PORTABLE_DIR: profile },
});
let app = await launch();
async function ready(page) {
  page.on('pageerror', error => errors.push(error.message));
  page.setDefaultTimeout(15000);
  await page.locator('#toolbar [data-item=bold]').waitFor();
  return page;
}
async function menu(page, id) {
  const win = await app.browserWindow(page);
  const wid = await win.evaluate(w => w.id);
  await win.dispose();
  await app.evaluate(({ BrowserWindow, Menu }, [id, wid]) => {
    const w = BrowserWindow.fromId(wid);
    w.focus();
    Menu.getApplicationMenu().getMenuItemById(id).click({}, w);
  }, [id, wid]);
}
async function appearance(page) {
  await page.bringToFront();
  await menu(page, 'file-settings');
  await page.locator('#fd-settings [data-tab=appearance]').click();
}
const radio = (p, name, value) => p.locator('#fd-settings [name=' + name + '][value=' + value + ']');
async function layout(p, alignment, size, place) {
  await p.waitForFunction(([alignment, size, place]) => {
    const bar = document.getElementById('toolbar');
    return bar.dataset.alignment === alignment && bar.dataset.iconSize === size &&
      (bar.offsetHeight ? document.body.dataset.toolbarPlace : 'off') === place;
  }, [alignment, size, place]);
}
// Measure the visible groups on each line, including a short final line.
async function checkRows(p, alignment, wrapped = false) {
  const rows = await p.locator('#toolbar').evaluate(bar => {
    const box = bar.getBoundingClientRect(), lines = new Map();
    for (const group of bar.querySelectorAll('.stilo-toolbar > .stilo-toolbar__group')) {
      const r = group.getBoundingClientRect();
      if (!r.width) continue;
      const center = r.top + r.height / 2;
      const y = [...lines.keys()].find(y => Math.abs(y - center) < 2) ?? center;
      const row = lines.get(y) || [Infinity, Infinity];
      lines.set(y, [Math.min(row[0], r.left - box.left), Math.min(row[1], box.right - r.right)]);
    }
    return [...lines.values()];
  });
  assert.ok(wrapped ? rows.length > 1 : rows.length === 1, JSON.stringify(rows));
  for (const [left, right] of rows) {
    assert.ok(Math.min(left, right) >= -1);
    if (alignment === 'center') assert.ok(Math.abs(left - right) < 2, JSON.stringify(rows));
    else assert.ok((alignment === 'left' ? left : right) < 18, JSON.stringify(rows));
  }
}
async function dot(p, state, label) {
  const status = p.locator('#fd-save-state[data-state=' + state + ']');
  await status.waitFor();
  assert.equal(await status.getAttribute('aria-label'), label);
  assert.equal(await status.getAttribute('title'), label);
  assert.ok(await status.evaluate(el => {
    const location = el.nextElementSibling, r = el.getBoundingClientRect();
    return location.id === 'fd-file-location' && r.left > 0 && r.right < innerWidth &&
      location.getBoundingClientRect().left - r.right <= 6 &&
      parseInt(getComputedStyle(el, '::before').width) > 0;
  }));
}
async function shot(p, selector, name) {
  if (process.env.FD_TEST_OUTPUT) await p.locator(selector).screenshot({path: join(process.env.FD_TEST_OUTPUT, name + '.png')});
}
const pick = file => app.evaluate(({dialog}, file) => {
  dialog.showSaveDialog = async () => ({ canceled: !file, filePath: file });
}, file);
async function exit() {
  const closed = app.waitForEvent('close');
  await app.evaluate(({app}) => app.exit(0)).catch(() => {});
  await closed;
}
try {
  const p = await ready(await app.firstWindow());
  await layout(p, 'left', 'small', 'top');
  await checkRows(p, 'left');
  await dot(p, 'neutral', 'New document. No changes yet.');
  const second = app.waitForEvent('window');
  await menu(p, 'file-new');
  const q = await ready(await second);
  await appearance(p);
  assert.ok(await radio(p, 'toolbarAlignment', 'left').isChecked());
  assert.ok(await radio(p, 'iconSize', 'small').isChecked());
  await radio(p, 'toolbarLocation', 'bottom').check();
  await radio(p, 'toolbarAlignment', 'center').check();
  await radio(p, 'iconSize', 'large').check();
  await layout(p, 'center', 'large', 'bottom');
  await checkRows(p, 'center');
  await shot(p, '#fd-settings', 'appearance');
  await layout(q, 'left', 'small', 'top');
  assert.equal(stored().iconSize, 'small');
  await p.locator('#fd-settings [data-cancel]').click();
  await layout(p, 'left', 'small', 'top');
  await appearance(p);
  await radio(p, 'toolbarAlignment', 'right').check();
  await checkRows(p, 'right');
  await p.keyboard.press('Escape');
  await layout(p, 'left', 'small', 'top');
  console.log('Preview, Cancel and Escape passed.');

  await appearance(p);
  await radio(p, 'toolbarLocation', 'bottom').check();
  await radio(p, 'toolbarAlignment', 'center').check();
  await radio(p, 'iconSize', 'large').check();
  await p.locator('#fd-settings [data-apply]').click();
  await p.locator('#fd-settings').waitFor({state:'hidden'});
  await layout(q, 'center', 'large', 'bottom');
  assert.ok(await app.evaluate(({Menu}) => Menu.getApplicationMenu().getMenuItemById('styles-icons-large').checked));
  assert.deepEqual(stored().toolbarItems, items);
  assert.equal(stored().toolbarAlignment, 'center');
  await p.locator('#fd-toolbar-toggle').click();
  await layout(q, 'center', 'large', 'off');
  await p.locator('#fd-toolbar-toggle').click();
  await layout(q, 'center', 'large', 'bottom');
  await appearance(p);
  await radio(p, 'toolbarAlignment', 'right').check();
  await menu(q, 'styles-icons-default');
  await layout(p, 'right', 'default', 'bottom');
  assert.ok(await radio(p, 'iconSize', 'default').isChecked());
  await p.bringToFront();
  await p.locator('#fd-settings [data-cancel]').click();
  await layout(p, 'center', 'default', 'bottom');
  await p.evaluate(() => {
    const bar = document.querySelector('#toolbar');
    bar.style.width = '640px';
    window.__firstDraft.rebuildToolbar(null);
  });
  await checkRows(p, 'center', true);
  await shot(p, '#toolbar', 'wrapped');
  await appearance(p);
  await radio(p, 'toolbarAlignment', 'right').check();
  await checkRows(p, 'right', true);
  await p.locator('#fd-settings [data-apply]').click();
  await layout(q, 'right', 'default', 'bottom');
  console.log('Alignment, wrapping, menu and window synchronization passed.');

  await q.bringToFront();
  await q.evaluate(() => window.__firstDraft.loadFileText('<p>Introduction</p>', 'source.html'));
  await dot(q, 'neutral', 'Unchanged copy. Save to create an ODT file.');
  const type = text => q.evaluate(text => window.__firstDraft.editor.commands.insertText(text), text);
  const unsaved = () => dot(q, 'unsaved', 'Unsaved changes');
  await type('First edit. ');
  await unsaved();
  await shot(q, '#statusbar', 'unsaved');
  await pick(null);
  assert.equal(await q.evaluate(() => window.__firstDraft.save(true)), false);
  await unsaved();
  await pick(join(profile, 'missing', 'failed.odt'));
  assert.equal(await q.evaluate(() => window.__firstDraft.save(true)), false);
  await q.locator('#fd-notice button').click();
  await unsaved();
  await pick(join(profile, 'copy.odt'));
  assert.equal(await q.evaluate(() => window.__firstDraft.save(false, true)), true);
  await unsaved();

  const target = join(profile, 'Manuscript with a long name '.repeat(4) + 'draft.odt');
  await app.evaluate(({dialog}) => {
    dialog.showSaveDialog = () => new Promise(resolve => { dialog.finishSave = resolve; });
  });
  await q.evaluate(() => { window.saving = window.__firstDraft.save(true); });
  await app.evaluate(async ({dialog}) => {
    for (let i = 0; !dialog.finishSave && i < 200; i++) await new Promise(r => setTimeout(r, 25));
    if (!dialog.finishSave) throw Error('Save dialog failed to open');
  });
  await type('Late edit. ');
  await app.evaluate(({dialog}, filePath) => dialog.finishSave({ canceled: false, filePath }), target);
  assert.equal(await q.evaluate(() => window.saving), true);
  await unsaved();
  assert.equal(await q.evaluate(() => window.__firstDraft.save()), true);
  await dot(q, 'saved', 'All changes saved');
  await shot(q, '#statusbar', 'saved');
  assert.equal(await q.locator('#fd-file-location').getAttribute('title'), target);
  // At minimum width, a long notice must leave room for the dot and path.
  const win = await app.browserWindow(q);
  await win.evaluate(w => w.setContentSize(480, 520));
  await win.dispose();
  await q.emulateMedia({colorScheme: 'dark'});
  await q.evaluate(() => window.__firstDraft.flashStatus('A very long notice. '.repeat(12)));
  await dot(q, 'saved', 'All changes saved');
  const path = q.locator('#fd-file-location');
  assert.ok(await path.evaluate(el => el.clientWidth > 0 && el.clientWidth < el.scrollWidth));
  await shot(q, '#statusbar', 'narrow');
  await type('Another edit. ');
  await unsaved();
  await shot(q, '#statusbar', 'narrow-unsaved');
  await q.evaluate(() => window.__firstDraft.save());
  await dot(q, 'saved', 'All changes saved');
  console.log('Imports, cancellation, failure, copy, edits during Save As and ordinary saves passed.');

  await exit();
  app = await launch();
  const reopened = await ready(await app.firstWindow());
  await layout(reopened, 'right', 'default', 'bottom');
  await checkRows(reopened, 'right');
  assert.deepEqual(errors, []);
  console.log('Saved toolbar restored on restart.');
} finally {
  await exit();
}

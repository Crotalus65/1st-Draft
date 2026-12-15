// Dated snapshots in Backup/ and the built-in fonts option. FD_HOUR_MS makes
// an "hour" two seconds long so the interval can be observed.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, utimesSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { _electron } from 'playwright-core';
import { unzipSync, strFromU8 } from 'fflate';

const HOUR = 2000;
const dir = mkdtempSync(join(tmpdir(), 'fd-snapshots-'));
const backup = join(dir, 'Backup');
const docs = mkdtempSync(join(tmpdir(), 'fd-snapshot-docs-'));
const errors = [];
let count = 0;
const check = (label, ok) => { assert.ok(ok, label); console.log('PASS ' + label); count++; };
const app = await _electron.launch({
  args: [resolve(process.env.FD_TEST_ENTRY || '.'), '--no-sandbox', '--disable-gpu'],
  env: { ...process.env, FD_PORTABLE_DIR: dir, FD_HOUR_MS: String(HOUR) },
});
async function ready(p) {
  p.setDefaultTimeout(8000);
  p.on('pageerror', e => errors.push(String(e)));
  await p.locator('#toolbar [data-item=bold]').waitFor();
  await p.waitForFunction(() => window.__firstDraft);
  return p;
}
async function menu(p, id) {
  const win = await app.browserWindow(p);
  const target = await win.evaluate(w => w.id);
  await win.dispose();
  await app.evaluate(({ Menu, BrowserWindow }, [target, id]) => {
    const w = BrowserWindow.fromId(target); w.focus(); Menu.getApplicationMenu().getMenuItemById(id).click({}, w);
  }, [target, id]);
}
async function picker(file, mode) {
  await app.evaluate(({ dialog }, [file, mode]) => {
    const method = mode === 'open' ? 'showOpenDialog' : 'showSaveDialog';
    dialog[method] = async (_win, options) => {
      globalThis.lastPicker = options;
      return mode === 'open' ? { canceled: false, filePaths: [file] } : { canceled: false, filePath: file };
    };
  }, [file, mode]);
}
const list = folder => existsSync(folder) ? readdirSync(folder).filter(n => n.endsWith('.odt')).sort() : [];
async function waitFor(test, label, ms = 8000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (test()) return true; await new Promise(r => setTimeout(r, 100)); }
  throw Error('Timed out: ' + label);
}
const text = file => strFromU8(unzipSync(readFileSync(file))['content.xml']);
async function type(p, words) {
  await p.locator('#editor .ProseMirror').click();
  await p.keyboard.press('Control+End');
  await p.keyboard.insertText(words);
}

try {
  const p = await ready(await app.firstWindow());
  const prefs = await p.evaluate(() => window.firstDraft.getPreferences());
  check('snapshots are on by default, every hour, kept 30 days',
    prefs.settings.snapshots === true && prefs.settings.snapshotHours === 1 && prefs.settings.snapshotDays === 30);
  check('out-of-range snapshot settings are refused',
    !!(await p.evaluate(() => window.firstDraft.saveSettings({ snapshotHours: 0 }))).error &&
    !!(await p.evaluate(() => window.firstDraft.saveSettings({ snapshotDays: 100 }))).error);

  // An empty untitled window is never copied.
  await new Promise(r => setTimeout(r, HOUR * 1.6));
  check('an empty untitled draft makes no snapshot', list(join(backup, 'Untitled')).length === 0);

  await type(p, 'An untitled opening.');
  await waitFor(() => list(join(backup, 'Untitled')).length === 1, 'untitled snapshot');
  const [first] = list(join(backup, 'Untitled'));
  check('an edited untitled draft is copied to Backup/Untitled with the date and time',
    /^Untitled \d{4}-\d\d-\d\d \d\d-\d\d\.odt$/.test(first) && text(join(backup, 'Untitled', first)).includes('An untitled opening.'));
  await new Promise(r => setTimeout(r, HOUR * 2.2));
  check('an unchanged draft is not copied again', list(join(backup, 'Untitled')).length === 1);

  // Save under a name: later snapshots go to that document's folder.
  const original = join(docs, 'Chapter 1.odt');
  await picker(original, 'save');
  await menu(p, 'file-save');
  await p.waitForFunction(() => !window.__firstDraft.state.dirty && window.__firstDraft.state.path);
  const folder = join(backup, 'Chapter 1');
  mkdirSync(folder, { recursive: true });
  const stale = join(folder, 'Chapter 1 2020-01-01 09-00.odt');
  writeFileSync(stale, 'old');
  const old = (Date.now() - 31 * 24 * 3600e3) / 1000;
  utimesSync(stale, old, old);
  await type(p, ' Second thoughts.');
  await waitFor(() => list(folder).some(n => n !== 'Chapter 1 2020-01-01 09-00.odt'), 'named snapshot');
  // The copy lands first; source.txt and the clearing of old copies follow
  // it a moment later.
  await waitFor(() => existsSync(join(folder, 'source.txt')) && !existsSync(stale), 'the snapshot\'s source.txt and the clearing of old copies');
  check('a saved document is copied to Backup/<its name> with its path recorded',
    readFileSync(join(folder, 'source.txt'), 'utf8').trim() === original &&
    text(join(folder, list(folder).at(-1))).includes('Second thoughts.'));
  check('a backup leaves the manuscript marked unsaved',
    await p.locator('#fd-save-state').getAttribute('data-state') === 'unsaved');
  check('snapshots older than the chosen days are deleted', !existsSync(stale));

  // Open Snapshot… opens the copy in its own window, protected from Save.
  const snap = join(folder, list(folder).at(-1));
  await picker(snap, 'open');
  const opened = app.waitForEvent('window');
  await menu(p, 'file-open-snapshot');
  check('Open Snapshot… starts in the current document\'s snapshot folder',
    await app.evaluate(() => globalThis.lastPicker.defaultPath) === folder);
  const s = await ready(await opened);
  await s.waitForFunction(file => window.__firstDraft.state.importedFrom === file, snap);
  const title = await (await app.browserWindow(s)).evaluate(w => w.getTitle());
  check('a snapshot opens beside the draft as a copy marked (snapshot)',
    title.includes('(snapshot)') && !(await s.evaluate(() => window.__firstDraft.state.path)));
  check('an untouched snapshot has a neutral save indicator',
    await s.locator('#fd-save-state').getAttribute('data-state') === 'neutral');
  const restored = join(docs, 'Restored.odt');
  await picker(restored, 'save');
  await type(s, ' Restored edit.');
  await menu(s, 'file-save');
  await s.waitForFunction(() => !window.__firstDraft.state.dirty);
  check('Save on a snapshot asks for a name and suggests the original document',
    await app.evaluate(() => globalThis.lastPicker.defaultPath) === original && existsSync(restored) &&
    !text(snap).includes('Restored edit.'));

  // Turning snapshots off stops new copies.
  assert.ok(!(await p.evaluate(() => window.firstDraft.saveSettings({ snapshots: false }))).error);
  const before = list(folder).length;
  await type(p, ' After switching off.');
  await new Promise(r => setTimeout(r, HOUR * 2.5));
  check('with snapshots off, nothing more is copied', list(folder).length === before);

  // Settings dialog: the snapshot controls and the built-in fonts choice.
  await menu(p, 'file-settings');
  const dialog = p.locator('#fd-settings');
  await dialog.waitFor();
  // 3.11.0: Settings has pages. Snapshots are on Files, the fonts on General.
  const settingsPage = name => dialog.locator('[role=tab][data-tab=' + name + ']').click();
  await settingsPage('files');
  check('Settings shows the snapshot switch off and the hour and day fields disabled',
    !(await dialog.locator('[name=snapshots]').isChecked()) && await dialog.locator('[name=snapshotHours]').isDisabled());
  await dialog.locator('[name=snapshots]').check();
  await dialog.locator('[name=snapshotHours]').fill('3');
  await dialog.locator('[name=snapshotDays]').fill('7');
  await settingsPage('general');
  await dialog.getByLabel('Use only the built-in fonts (serif, sans serif and monospace)').check();
  await dialog.locator('[data-apply]').click();
  await dialog.waitFor({ state: 'hidden' });
  const saved = JSON.parse(readFileSync(join(dir, 'Data', 'settings.json'), 'utf8'));
  check('OK stores the snapshot choices and the font choice in Data/settings.json',
    saved.snapshots === true && saved.snapshotHours === 3 && saved.snapshotDays === 7 && saved.fontSource === 'builtin');
  await p.waitForTimeout(300);
  await p.locator('#toolbar [data-item=fontFamily]').click();
  const fonts = (await p.getByRole('menu', { name: 'Font', exact: true }).getByRole('menuitemradio').allTextContents()).map(n => n.trim());
  console.log('Font menu: ' + fonts.join(', '));
  const monoFace = await p.evaluate(() => getComputedStyle(document.querySelector('.stilo-dropdown__option--monospace .stilo-dropdown__label')).fontFamily);
  await p.keyboard.press('Escape');
  check('the Monospace entry is drawn in Consolas, then Courier New (3.5.8)', monoFace.startsWith('Consolas, "Courier New"'), monoFace);
  check('Monospace text is drawn in Consolas, then Courier New, but saved as monospace', await p.evaluate(() => {
    const e = window.__firstDraft.editor;
    e.setJSON({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Mono', marks: [{ type: 'textStyle', attrs: { fontFamily: 'monospace', fontSize: null, color: null } }] }] }] });
    const span = document.querySelector('#editor .ProseMirror p span');
    return getComputedStyle(span).fontFamily.startsWith('Consolas, "Courier New"') && e.getHTML().includes('font-family: monospace');
  }));
  check('built-in fonts only lists serif, sans serif and monospace',
    fonts.join('|') === 'Default|Sans serif|Serif|Monospace' && (await p.evaluate(() => window.firstDraft.fontsList())).installed.length === 0);
  await menu(p, 'file-settings');
  await dialog.waitFor();
  check('Settings opens on the page it was last left on (3.11.0)',
    await dialog.locator('[role=tab][aria-selected=true]').getAttribute('data-tab') === 'general');
  await settingsPage('files');
  await dialog.locator('[name=snapshotDays]').fill('0');
  await settingsPage('appearance');
  await dialog.locator('[data-apply]').click();
  check('Settings refuses a day count outside 1 to 99',
    await dialog.isVisible() && /1 to 99/.test(await dialog.locator('.fd-pref-status').innerText()));
  check('a refused field is shown on its own page, with the cursor in it (3.11.0)',
    await dialog.locator('[role=tab][aria-selected=true]').getAttribute('data-tab') === 'files'
      && await dialog.locator('[name=snapshotDays]').evaluate(node => node === document.activeElement && node.offsetParent !== null));
  await dialog.locator('[data-cancel]').click();

  check('no renderer errors', errors.length === 0);
  console.log(count + ' snapshot and font checks passed.');
} finally {
  await app.evaluate(({ app }) => app.exit(0)).catch(() => {});
}

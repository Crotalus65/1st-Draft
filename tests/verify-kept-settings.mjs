// 3.11.0: Settings, and what used to reset with every session.
//  - Settings was one list about two and a half screens long. It has four
//    pages, each of which fits the window, and its button says OK.
//  - Note numbering, a choice for one document, left Settings for a dialog of
//    its own on the Notes menu.
//  - Zoom, Smart Typography on or off, and the words chosen with Ignore are
//    kept from one session to the next.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron } from 'playwright-core';

const profile = mkdtempSync(join(tmpdir(), 'fd-kept-'));
const launch = (folder = profile) => _electron.launch({
  args: [process.env.FD_TEST_ENTRY || '.', '--no-sandbox', '--disable-gpu'],
  env: { ...process.env, FD_PORTABLE_DIR: folder },
});
let checks = 0;
function check(label, ok, detail = '') {
  assert.ok(ok, label + (detail ? ' — ' + detail : ''));
  console.log('PASS ' + label);
  checks++;
}
const errors = [];
let app;
async function ready(page) {
  page.setDefaultTimeout(10000);
  await page.emulateMedia({ colorScheme: null });
  page.on('pageerror', error => errors.push(error.message));
  await page.locator('#toolbar [data-item=bold]').waitFor({ state: 'attached' });
  await page.waitForFunction(() => window.__firstDraft?.sidePanel);
  await page.waitForTimeout(300);
  return page;
}
async function windowId(page) {
  const handle = await app.browserWindow(page), id = await handle.evaluate(win => win.id);
  await handle.dispose();
  return id;
}
async function menu(page, command) {
  const id = await windowId(page);
  await app.evaluate(({ BrowserWindow, Menu }, [id, command]) => {
    const win = BrowserWindow.fromId(id); win.focus(); Menu.getApplicationMenu().getMenuItemById(command).click({}, win);
  }, [id, command]);
}
async function another(page) {
  const opening = app.waitForEvent('window');
  await menu(page, 'file-new');
  return ready(await opening);
}
async function shut(page) {
  const handle = await app.browserWindow(page);
  await handle.evaluate(win => win.destroy());
  await handle.dispose().catch(() => {});
}
const stop = () => app.evaluate(({ app }) => app.exit(0)).catch(() => {});
const saved = (file, folder = profile) => JSON.parse(readFileSync(join(folder, 'Data', file), 'utf8'));
// A saved value reaches the disk a moment after the click.
async function kept(page, read, want) {
  const now = () => { try { return JSON.stringify(read()); } catch { return ''; } };
  for (let i = 0; i < 100 && now() !== JSON.stringify(want); i++) await page.waitForTimeout(25);
  return now() === JSON.stringify(want);
}
const setDoc = (page, content, at = 1) => page.evaluate(([content, at]) => {
  const ed = window.__firstDraft.editor; ed.setHTML(content, { resetHistory: true }); ed.commands.select(at, at); ed.focus();
}, [content, at]);
const html = page => page.evaluate(() => window.__firstDraft.editor.getHTML());
const inText = page => page.evaluate(() => !!document.activeElement?.closest('#editor .ProseMirror'));
async function typedQuotes(page) {
  await setDoc(page, '<p></p>');
  await page.waitForTimeout(250);
  await page.keyboard.type('"q" a--b', { delay: 40 });
  await page.waitForTimeout(200);
  return (await html(page)).replace(/<\/?p[^>]*>/g, '');
}
const smartChecked = () => app.evaluate(({ Menu }) => Menu.getApplicationMenu().getMenuItemById('fmt-smart-typography').checked);
const zoomShown = page => page.locator('#fd-zoom-reset').textContent();
// The zoom is on the text itself, never on the toolbar or the status bar.
const pageZoom = page => page.evaluate(() => Number(document.querySelector('#editor .ProseMirror').style.zoom || 1));
// The words the spelling checker is told to leave alone, in the order they
// stand in the text. (The first letter of each is wrapped; see
// src/spellcheck-plugins.js.)
const wrapped = page => page.evaluate(() => [...document.querySelectorAll('#editor [data-ignored-spelling]')].map(span => {
  const block = span.closest('p'), range = document.createRange();
  range.setStart(block, 0);
  range.setEndBefore(span);
  return /^[\p{L}\p{N}’']+/u.exec(block.textContent.slice(range.toString().length))[0];
}));
const marked = page => page.locator('#editor [data-ignored-spelling]').count();
const ignore = async (page, word) => {
  const id = await windowId(page);
  // What the right-click menu's Ignore sends for a word Chromium has marked.
  await app.evaluate(({ BrowserWindow }, [id, word]) => BrowserWindow.fromId(id).webContents.send('menu:action', { action: 'spelling:ignore', word }), [id, word]);
  await page.waitForTimeout(300);
};
const WORDS = '<p>Qarth and Qarth’s walls, then Asshai and asshai, and qarth.</p>';

app = await launch();
try {
  let page = await ready(await app.firstWindow());
  const settings = page.locator('#fd-settings');
  const tab = name => settings.locator('[role=tab][data-tab=' + name + ']');
  const shownTab = () => settings.locator('[role=tab][aria-selected=true]').getAttribute('data-tab');
  const openSettings = async (on = page) => { await menu(on, 'file-settings'); await on.locator('#fd-settings[open]').waitFor(); };

  // ------------------------------------------------ 1. Settings pages --
  await openSettings();
  check('Settings has four pages', (await settings.locator('[role=tab]').allTextContents()).join('|') === 'General|Appearance|Files|Spelling');
  check('It opens on General', await shownTab() === 'general' && await settings.locator('[role=tabpanel]:visible').count() === 1);
  const groups = {};
  const fits = {};
  for (const name of ['general', 'appearance', 'files', 'spelling']) {
    await tab(name).click();
    groups[name] = (await settings.locator('[role=tabpanel]:visible legend').allTextContents()).join('|');
    fits[name] = await settings.locator('.fd-preference-body').evaluate(body => body.scrollHeight - body.clientHeight);
  }
  check('General: startup, styles for new documents and the font menu',
    groups.general === 'When 1st Draft starts|Styles for new documents|Fonts in the font menu', groups.general);
  check('Appearance: the toolbar and the side panel text', groups.appearance === 'Toolbar|Side panel text', groups.appearance);
  check('Files: snapshots, documents from other programs and printing',
    groups.files === 'Snapshots|Documents from other programs|Printing', groups.files);
  check('Spelling: the ignored words', groups.spelling === 'Ignored words', groups.spelling);
  check('Every page fits the default window without scrolling', Object.values(fits).every(extra => extra <= 0), JSON.stringify(fits));
  const box = await settings.boundingBox();
  const view = page.viewportSize() || await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  check('The dialog is inside the window', box.y >= 0 && box.y + box.height <= view.height && box.x >= 0 && box.x + box.width <= view.width, JSON.stringify([box, view]));
  check('Its buttons are Cancel and OK', (await settings.locator('footer button').allTextContents()).join('|') === 'Cancel|OK');
  check('Note numbering is no longer among the settings', await settings.locator('[name=footnoteFormat],[name=endnoteFormat]').count() === 0
    && !/numbering/i.test(await settings.innerHTML()));
  check('The default styles are described as they now are',
    (await settings.locator('label', { has: page.locator('[name=styleSource][value=default]') }).textContent()).trim() === 'Default (Body Text, Heading 1 to 4, Block Quote and Code Block)');
  // The tabs work from the keyboard.
  await tab('general').click();
  await tab('general').focus();
  await page.keyboard.press('ArrowRight');
  check('Right Arrow moves to the next page', await shownTab() === 'appearance'
    && await page.evaluate(() => document.activeElement.dataset.tab) === 'appearance');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  check('Left Arrow from the first page goes round to the last', await shownTab() === 'spelling');
  await page.keyboard.press('Home');
  check('Home returns to the first', await shownTab() === 'general');
  check('A page’s first control is one Tab away',
    await (async () => { await page.keyboard.press('Tab'); return page.evaluate(() => document.activeElement.name); })() === 'startup');

  // Changes on two pages are saved by the one OK.
  await settings.locator('[name=startup][value=new]').check();
  await tab('files').click();
  await settings.locator('[name=snapshotHours]').fill('2');
  await tab('appearance').click();
  await settings.locator('[name=panelText][value=larger]').check();
  await settings.locator('[data-apply]').click();
  await settings.waitFor({ state: 'hidden' });
  const after = saved('settings.json');
  check('OK saves the changes made on every page', after.startup === 'new' && after.snapshotHours === 2 && after.panelText === 'larger', JSON.stringify(after));
  check('and closes the dialog with the caret back in the text', await inText(page));
  await openSettings();
  check('Settings opens again on the page it was left on', await shownTab() === 'appearance');
  await settings.locator('[name=panelText][value=small]').check();
  await tab('general').click();
  await settings.locator('[name=startup][value=restore]').check();
  await settings.locator('[data-cancel]').click();
  await settings.waitFor({ state: 'hidden' });
  check('Cancel discards the changes made on every page',
    saved('settings.json').startup === 'new' && saved('settings.json').panelText === 'larger');
  // Back to the defaults for the rest of this file.
  await openSettings();
  await settings.locator('[name=startup][value=restore]').check();
  await tab('appearance').click();
  await settings.locator('[name=panelText][value=small]').check();
  await settings.locator('[data-apply]').click();
  await settings.waitFor({ state: 'hidden' });
  // Customize Theme says OK as well.
  await menu(page, 'styles-theme');
  const theme = page.locator('#fd-theme-editor');
  await theme.waitFor();
  check('Customize Theme has OK where it had Apply', await theme.locator('[data-apply]').textContent() === 'OK');
  await theme.locator('[data-cancel]').click();
  await theme.waitFor({ state: 'hidden' });

  // ---------------------------------------------- 2. Note Numbering --
  await setDoc(page, '<p>alpha beta gamma</p>', 6);
  await menu(page, 'edit-insert-footnote');
  await page.locator('#fd-note-panel:popover-open').waitFor();
  await page.keyboard.type('First note', { delay: 20 });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(250);
  await page.evaluate(() => { const ed = window.__firstDraft.editor; ed.commands.select(13, 13); ed.focus(); });
  await menu(page, 'edit-insert-endnote');
  await page.locator('#fd-note-panel:popover-open').waitFor();
  await page.keyboard.type('Second note', { delay: 20 });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(250);
  const labels = () => page.locator('#editor sup[data-fd-note] a').allTextContents();
  check('A footnote and an endnote start as 1 and 1', (await labels()).join() === '1,1', (await labels()).join());
  const numbering = page.locator('#fd-note-numbering');
  await menu(page, 'notes-numbering');
  await numbering.waitFor();
  check('Notes → Note Numbering… opens a dialog of its own',
    await numbering.locator('h2').textContent() === 'Note Numbering' && (await numbering.locator('footer button').allTextContents()).join('|') === 'Cancel|OK');
  check('It has the two choices, for this document, and what happens at a section break', (await numbering.locator('label').allTextContents()).map(label => label.trim().split(/ (?=1)/)[0]).join() === 'Footnotes,Endnotes,Restart footnotes,Restart endnotes'
    && (await numbering.locator('legend').allTextContents()).join() === 'In this document,At each section break');
  check('It shows the document’s numbering', await numbering.locator('[name=footnoteFormat]').inputValue() === '1'
    && await numbering.locator('[name=endnoteFormat]').inputValue() === '1');
  await numbering.locator('[name=footnoteFormat]').selectOption('a');
  await numbering.locator('[data-cancel]').click();
  await numbering.waitFor({ state: 'hidden' });
  check('Cancel changes nothing', (await labels()).join() === '1,1' && saved('settings.json').footnoteFormat === '1');
  await menu(page, 'notes-numbering');
  await numbering.waitFor();
  await numbering.locator('[name=footnoteFormat]').selectOption('a');
  await numbering.locator('[name=endnoteFormat]').selectOption('i');
  await numbering.locator('[data-apply]').click();
  await numbering.waitFor({ state: 'hidden' });
  check('OK renumbers the notes in the text: a and i', (await labels()).join() === 'a,i', (await labels()).join());
  check('The document carries the choice', await page.evaluate(() => {
    const now = window.__firstDraft.editor.state.doc.attrs.noteSettings;
    return now.footnote['style:num-format'] + now.endnote['style:num-format'];
  }) === 'ai');
  check('The caret is back in the text', await inText(page));
  check('It becomes the numbering of new documents too',
    await kept(page, () => [saved('settings.json').footnoteFormat, saved('settings.json').endnoteFormat], ['a', 'i']));
  await menu(page, 'notes-numbering');
  await numbering.waitFor();
  check('Opened again, the dialog shows a and i', await numbering.locator('[name=footnoteFormat]').inputValue() === 'a'
    && await numbering.locator('[name=endnoteFormat]').inputValue() === 'i');
  await page.keyboard.press('Escape');
  await numbering.waitFor({ state: 'hidden' });
  let second = await another(page);
  check('A new document starts with that numbering', await second.evaluate(() => {
    const now = window.__firstDraft.editor.state.doc.attrs.noteSettings;
    return now.footnote['style:num-format'] + now.endnote['style:num-format'];
  }) === 'ai');
  await shut(second);
  await page.waitForTimeout(200);

  // -------------------------------------------------------- 3. zoom --
  check('A first session starts at 100%', await zoomShown(page) === '100%' && await pageZoom(page) === 1);
  await page.locator('#fd-zoom-up').click();
  await page.locator('#fd-zoom-up').click();
  check('Two clicks on the zoom arrow: 120%', await zoomShown(page) === '120%' && await pageZoom(page) === 1.2, await zoomShown(page));
  check('The zoom is written to Data/toolbar.json', await kept(page, () => saved('toolbar.json').zoom, 1.2), String(saved('toolbar.json').zoom));
  second = await another(page);
  check('A new window opens at the same zoom', await zoomShown(second) === '120%' && await pageZoom(second) === 1.2, await zoomShown(second));
  await second.keyboard.press('Control+-');
  await second.waitForTimeout(100);
  check('Zooming one window leaves the other alone', await zoomShown(second) === '110%' && await zoomShown(page) === '120%');
  check('The last zoom used is the one kept', await kept(second, () => saved('toolbar.json').zoom, 1.1), String(saved('toolbar.json').zoom));
  await shut(second);
  await page.waitForTimeout(200);

  // -------------------------------------------- 4. Smart Typography --
  check('Smart Typography starts on', await smartChecked() === true && await typedQuotes(page) === '“q” a—b', await typedQuotes(page));
  second = await another(page);
  await menu(page, 'fmt-smart-typography');
  await page.waitForFunction(() => !window.__firstDraft.smartTypographyOn());
  check('Format → Smart Typography switches it off', await smartChecked() === false && await typedQuotes(page) === '"q" a--b', await typedQuotes(page));
  await second.waitForFunction(() => !window.__firstDraft.smartTypographyOn());
  check('in every open window', await typedQuotes(second) === '"q" a--b');
  check('The choice is written to Data/settings.json', await kept(page, () => saved('settings.json').smartTypography, false));
  const third = await another(page);
  check('A window opened afterward has it off too', await third.evaluate(() => window.__firstDraft.smartTypographyOn()) === false);
  await shut(third);
  await shut(second);
  await page.waitForTimeout(200);

  // ----------------------------------------------- 5. ignored words --
  await setDoc(page, WORDS);
  check('No word is ignored at first', await marked(page) === 0 && saved('settings.json').ignoredWords.length === 0);
  await ignore(page, 'Qarth’s');
  check('Ignore on a marked word leaves every form of it alone: Qarth, Qarth’s, and not qarth',
    (await wrapped(page)).join() === 'Qarth,Qarth’s', (await wrapped(page)).join());
  check('The word is kept in Data/settings.json, without its possessive', await kept(page, () => saved('settings.json').ignoredWords, ['Qarth']), JSON.stringify(saved('settings.json').ignoredWords));
  second = await another(page);
  await setDoc(second, WORDS);
  await second.waitForTimeout(200);
  check('A window opened afterward ignores it as well', (await wrapped(second)).join() === 'Qarth,Qarth’s', (await wrapped(second)).join());
  await ignore(second, 'asshai');
  check('A word ignored in one window is ignored in the other at once',
    (await wrapped(page)).join() === 'Qarth,Qarth’s,Asshai,asshai', (await wrapped(page)).join());
  // Settings → Spelling lists them, to take one off or to type one in.
  await openSettings();
  await tab('spelling').click();
  const list = settings.locator('[name=ignoredWords]');
  check('Settings → Spelling lists the ignored words, one on a line, in alphabetical order', await list.inputValue() === 'asshai\nQarth', JSON.stringify(await list.inputValue()));
  await list.fill('asshai\nQarth\ntwo words');
  await tab('general').click();
  await settings.locator('[data-apply]').click();
  check('Two words on one line are refused, on the Spelling page, with the cursor in the list',
    await settings.isVisible() && await shownTab() === 'spelling' && /line of its own/.test(await settings.locator('.fd-pref-status').textContent())
      && await page.evaluate(() => document.activeElement.name) === 'ignoredWords', await settings.locator('.fd-pref-status').textContent());
  await list.fill('  walls \n\nasshai\nwalls\nthen');
  await settings.locator('[data-apply]').click();
  await settings.waitFor({ state: 'hidden' });
  check('Deleting a line and typing new ones changes the list',
    await kept(page, () => [...saved('settings.json').ignoredWords].sort(), ['asshai', 'then', 'walls']), JSON.stringify(saved('settings.json').ignoredWords));
  await page.waitForTimeout(300);
  check('The removed word is checked again and the new ones are left alone, here',
    (await wrapped(page)).join() === 'walls,then,Asshai,asshai', (await wrapped(page)).join());
  check('and in the other window', (await wrapped(second)).join() === 'walls,then,Asshai,asshai', (await wrapped(second)).join());
  await openSettings();
  check('The list opens tidied: no blank lines, no word twice', await list.inputValue() === 'asshai\nthen\nwalls', JSON.stringify(await list.inputValue()));
  await list.fill('asshai');
  await settings.locator('[data-cancel]').click();
  await settings.waitFor({ state: 'hidden' });
  check('Cancel leaves the list as it was', saved('settings.json').ignoredWords.length === 3 && (await wrapped(page)).length === 4);
  await shut(second);
  await page.waitForTimeout(300);
  check('No page errors in the first session', errors.length === 0, errors.join(' | '));
} finally { await stop(); }

// ------------------------------------------------- 6. the next session --
app = await launch();
try {
  const page = await ready(await app.firstWindow());
  check('The next session opens at the zoom last used', await zoomShown(page) === '110%' && await pageZoom(page) === 1.1, await zoomShown(page));
  check('Smart Typography is still off: the menu', await smartChecked() === false && await page.evaluate(() => window.__firstDraft.smartTypographyOn()) === false);
  check('and the typing', await typedQuotes(page) === '"q" a--b', await typedQuotes(page));
  await setDoc(page, WORDS);
  await page.waitForTimeout(250);
  check('The ignored words are still ignored', (await wrapped(page)).join() === 'walls,then,Asshai,asshai', (await wrapped(page)).join());
  check('The program holds the same list', (await page.evaluate(() => window.__firstDraft.ignoredWords())).sort().join() === 'asshai,then,walls');
  // Switch it back on and return to 100% for the session after this.
  await menu(page, 'fmt-smart-typography');
  await page.waitForFunction(() => window.__firstDraft.smartTypographyOn());
  check('Switched on again, it converts again', await smartChecked() === true && await typedQuotes(page) === '“q” a—b');
  await page.locator('#fd-zoom-reset').click();
  check('Reset zoom is kept as 100%', await zoomShown(page) === '100%' && await kept(page, () => saved('toolbar.json').zoom, 1));
  check('Smart Typography on is kept', await kept(page, () => saved('settings.json').smartTypography, true));
  check('No page errors in the second session', errors.length === 0, errors.join(' | '));
} finally { await stop(); }

app = await launch();
try {
  const page = await ready(await app.firstWindow());
  check('The session after that: 100%, with Smart Typography on',
    await zoomShown(page) === '100%' && await smartChecked() === true && await page.evaluate(() => window.__firstDraft.smartTypographyOn()) === true);
} finally { await stop(); }

// --------------------------------- 7. files from before, and damaged ones --
// A profile written by 3.10.0 has none of the new values.
const older = mkdtempSync(join(tmpdir(), 'fd-kept-older-'));
mkdirSync(join(older, 'Data'), { recursive: true });
writeFileSync(join(older, 'Data', 'settings.json'), JSON.stringify({ fontSource: 'portable', startup: 'new', footnoteFormat: 'i', snapshots: false }));
writeFileSync(join(older, 'Data', 'toolbar.json'), JSON.stringify({ iconSize: 'default', theme: 'light', toolbarVisible: true, toolbarPlace: 'top' }));
app = await launch(older);
try {
  const page = await ready(await app.firstWindow());
  check('A profile from 3.10.0 starts at 100% with Smart Typography on and nothing ignored',
    await zoomShown(page) === '100%' && await smartChecked() === true && (await page.evaluate(() => window.__firstDraft.ignoredWords())).length === 0);
  check('and keeps its own settings', await page.evaluate(async () => {
    const { settings } = await window.firstDraft.getPreferences();
    return settings.startup === 'new' && settings.footnoteFormat === 'i' && settings.snapshots === false;
  }));
} finally { await stop(); }

// Values that make no sense are not used.
const damaged = mkdtempSync(join(tmpdir(), 'fd-kept-damaged-'));
mkdirSync(join(damaged, 'Data'), { recursive: true });
writeFileSync(join(damaged, 'Data', 'settings.json'), JSON.stringify({ smartTypography: 'no', ignoredWords: ['Fine', 7, 'two words', '', 'Fine', 'x'.repeat(101), 'Also’s'] }));
writeFileSync(join(damaged, 'Data', 'toolbar.json'), JSON.stringify({ zoom: 40 }));
app = await launch(damaged);
try {
  const page = await ready(await app.firstWindow());
  check('A zoom outside 50% to 400% is not used', await zoomShown(page) === '100%' && await pageZoom(page) === 1, await zoomShown(page));
  const { settings } = await page.evaluate(() => window.firstDraft.getPreferences());
  check('A Smart Typography value that is not on or off counts as on', settings.smartTypography === true && await smartChecked() === true, String(settings.smartTypography));
  check('Only real words are read from a damaged list', settings.ignoredWords.join() === 'Fine,Also’s' || settings.ignoredWords.join() === 'Fine,Also', settings.ignoredWords.join());
  check('No page errors', errors.length === 0, errors.join(' | '));
} finally { await stop(); }
console.log(checks + ' settings checks passed.');

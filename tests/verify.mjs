// 1st Draft — automated verification (spec §7, gate 3).
// Drives the real Electron app via playwright-core and asserts the
// spec-critical behaviors. Run: xvfb-run -a node verify.mjs

import { unzipSync,strFromU8 } from 'fflate';
import { _electron as electron } from 'playwright-core';
import { writeFileSync, readFileSync, renameSync, mkdtempSync, mkdirSync, copyFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const { buildContextMenuTemplate } = createRequire(import.meta.url)('../main/contextmenu.js');

let passed = 0, failed = 0;
function check(name, ok, detail = '') {
  if (ok) { passed++; console.log(`  PASS  ${name}`); }
  else { failed++; console.log(`  FAIL  ${name} ${detail}`); }
}

// Poll a node-side condition (filesystem, processes) until it holds.
async function waitFor(fn, timeout = 20000, interval = 250) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    const v = fn();
    if (v) return v;
    await new Promise((r) => setTimeout(r, interval));
  }
  return null;
}

// v7/v8: a prepared "portable folder" standing in for the exe's folder —
// font fixtures in Fonts/ and a default.json in Styles/ (spec §4.6/§4.7).
// Font fixtures are cross-platform: Liberation Sans on Linux, Arial on
// Windows — both are full Regular/Bold/Italic/Bold-Italic family sets.
// The "separate" face proves non-classic faces get their own menu entry.
const FONT_FIXTURE_SETS = [
  {
    dir: '/usr/share/fonts/truetype/liberation',
    faces: { regular: 'LiberationSans-Regular.ttf', bold: 'LiberationSans-Bold.ttf', italic: 'LiberationSans-Italic.ttf', boldItalic: 'LiberationSans-BoldItalic.ttf' },
    family: 'Liberation Sans',
    separate: { path: '/usr/share/fonts/truetype/dejavu/DejaVuSansCondensed.ttf', family: 'DejaVu Sans Condensed' },
  },
  {
    dir: 'C:\\Windows\\Fonts',
    faces: { regular: 'arial.ttf', bold: 'arialbd.ttf', italic: 'ariali.ttf', boldItalic: 'arialbi.ttf' },
    family: 'Arial',
    separate: null,
  },
];
const fx = FONT_FIXTURE_SETS.find((s) =>
  Object.values(s.faces).every((f) => existsSync(join(s.dir, f)))
  && (!s.separate || existsSync(s.separate.path)));

const portableDir = mkdtempSync(join(tmpdir(), 'fd-portable-'));
mkdirSync(join(portableDir, 'Fonts'), { recursive: true });
if (fx) {
  for (const f of Object.values(fx.faces)) copyFileSync(join(fx.dir, f), join(portableDir, 'Fonts', f));
  if (fx.separate) copyFileSync(fx.separate.path, join(portableDir, 'Fonts', fx.separate.path.split(/[\\/]/).pop()));
}
writeFileSync(join(portableDir, 'Fonts', 'Broken.ttf'), 'this is not a font');
mkdirSync(join(portableDir, 'Styles'), { recursive: true });
writeFileSync(join(portableDir, 'Styles', 'default.json'),
  JSON.stringify({ version: 1, styles: { h4: { name: 'Zwischentitel', props: { fontSizePt: 14, bold: true } } } }));
const emptyDir = mkdtempSync(join(tmpdir(), 'fd-empty-'));

// Seed the recent-files list in Data/.
const recentA = join(portableDir, 'recent-a.html');
const recentB = join(portableDir, 'recent-b.html');
writeFileSync(recentA, '<p>Recent Alpha</p>');
writeFileSync(recentB, '<p>Recent Beta</p>');
const recentsFile = join(portableDir, 'Data', 'recent-files.json');
mkdirSync(join(portableDir, 'Data'), { recursive: true });
writeFileSync(recentsFile, JSON.stringify([recentA, recentB]));

const app = await electron.launch({
  args: [process.env.FD_TEST_ENTRY || '.', '--no-sandbox','--disable-gpu'],
  env: { ...process.env, FD_PORTABLE_DIR: portableDir },
});
const page = await app.firstWindow();
const consoleErrors = [];
page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
page.on('pageerror', (e) => consoleErrors.push(String(e)));
const requests = [];
page.on('request', (r) => requests.push(r.url()));

await page.waitForSelector('.stilo-content', { timeout: 15000 });
await page.waitForTimeout(1000);

// 1. Renderer loads without errors
check('renderer loads, no console errors', consoleErrors.length === 0, JSON.stringify(consoleErrors));
// A new document has Body Text and Heading 1 to 3 (3.11.0), and Heading 4,
// Block Quote and Code Block (1.0.0).
check('a blank document has the built-in styles and ignores Styles/default.json', await page.evaluate(() =>
  Object.keys(window.__firstDraft.styles.getManifest().styles).join() === 'body,h1,h2,h3,h4,quote,codeBlock'));
const legacyStyleSet = readFileSync(join(portableDir, 'Styles', 'default.json'), 'utf8');
const loadLegacyStyles = () => page.evaluate(json => window.__firstDraft.styles.importStyles(json), legacyStyleSet);

// 1b. Data folder present; recent files read from it.
check('Data folder created on startup', existsSync(join(portableDir, 'Data')));
check('recent-files.json read from Data', existsSync(recentsFile));

// 2. Removed toolbar icons absent (spec §4.2 + §4.6.1: underline,
// superscript, textCase, undo and redo joined the removal list in v7)
const itemIds = await page.$$eval('[data-item]', (els) => els.map((e) => e.dataset.item));
for (const removed of ['strike', 'code', 'subscript', 'codeBlock', 'fullscreen', 'underline', 'superscript', 'textCase', 'undo', 'redo', 'taskList', 'footnote', 'endnote', 'horizontalRule']) {
  check(`icon removed: ${removed}`, !itemIds.includes(removed), `found in [${itemIds}]`);
}
for (const kept of ['bold', 'italic', 'link', 'clearFormatting', 'textColor', 'highlight', 'find']) {
  check(`icon kept: ${kept}`, itemIds.includes(kept));
}

const tIdx = (id) => itemIds.indexOf(id);
check('The default toolbar groups lists, Link, Comment, Table, Image and Special Character',
  itemIds.slice(tIdx('bulletList'), tIdx('characters') + 1).join() === 'bulletList,orderedList,link,comment,table,image,characters',
  itemIds.join());
check('Quote remains in the style menu', tIdx('blockquote') === -1);
check('link left the bold/italic group', tIdx('link') > tIdx('highlight'), `link=${tIdx('link')} highlight=${tIdx('highlight')}`);
check('Find is the last toolbar item', itemIds.at(-1) === 'find', itemIds.at(-1));

// 2c. v13 (spec §4.12.2): the package description becomes the exe's
// FileDescription, which is what Windows shows in the "Open with" dialog —
// it must be just "1st Draft".
const pkgMeta = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
check('package description is "1st Draft"', pkgMeta.description === '1st Draft', pkgMeta.description);

// 2b. v10 (spec §4.9.1): Open recent — submenu shape, pristine in-place
// load, non-pristine spawn, Clear, and save-pushes-recent. Runs before any
// gate types into the document: the pristine-load gate needs a fresh window.
const recMenuShape = await app.evaluate(({ Menu }) => {
  const file = Menu.getApplicationMenu().items.find((i) => i.label === 'File');
  const rec = file.submenu.items.find((i) => i.id === 'file-open-recent');
  return rec.submenu.items.map((i) => ({ label: i.label, id: i.id || null, enabled: i.enabled, type: i.type || 'normal' }));
});
check('Open recent lists seeded files, numbered, with Clear',
  recMenuShape[0]?.label === `&1 ${recentA}` && recMenuShape[1]?.label === `&2 ${recentB}`
  && recMenuShape.some((i) => i.id === 'open-recent-clear'), JSON.stringify(recMenuShape));

const firstId = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].id);
await app.evaluate(({ Menu }) => {
  const file = Menu.getApplicationMenu().items.find((i) => i.label === 'File');
  file.submenu.items.find((i) => i.id === 'file-open-recent').submenu.items[0].click();
});
await page.waitForTimeout(1000);
const titleAfterRecent = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getTitle());
check('recent on pristine window loads in place', titleAfterRecent.includes('recent-a.html'), titleAfterRecent);
const textAfterRecent = await page.evaluate(() => window.__firstDraft.editor.getText());
check('in-place recent load has the file content', textAfterRecent.includes('Recent Alpha'), textAfterRecent.slice(0, 60));
check('pristine open uses the same window', await app.evaluate(({ BrowserWindow }, id) => BrowserWindow.getAllWindows().length === 1 && !!BrowserWindow.fromId(id), firstId));
check('in-place open records the recent', JSON.parse(readFileSync(recentsFile, 'utf8'))[0] === recentA);

// File -> Open recent on an edited document uses another renderer managed
// by this same main process. Save in it without touching the first document.
await page.click('.stilo-content');
await page.keyboard.type('keep me');
const setSize = size => app.evaluate(({ Menu }, size) => Menu.getApplicationMenu().getMenuItemById('styles-icons-' + size).click(), size);
const waitSize = (window, size) => window.waitForFunction(size => document.getElementById('toolbar').dataset.iconSize === size, size);
const toolbarMetrics = window => window.evaluate(() => {
  const button = document.querySelector('#toolbar [data-item="bold"]');
  const svg = button.querySelector('svg');
  const symbol = document.querySelector(svg.querySelector('use').getAttribute('href'));
  return [svg.getBoundingClientRect().width, button.getBoundingClientRect().width, symbol.getAttribute('viewBox')];
});
const sizeMenu = await app.evaluate(({ Menu }) =>
  Menu.getApplicationMenu().getMenuItemById('styles-icon-size').submenu.items.map(i => [i.label, i.type, i.checked]));
check('Styles offers Small, Default and Large with Default selected', JSON.stringify(sizeMenu) === JSON.stringify([['Small','radio',false],['Default','radio',true],['Large','radio',false]]));
check('Default uses 20 px art in a 30 px button', JSON.stringify(await toolbarMetrics(page)) === '[20,30,"0 0 20 20"]');
await setSize('small');
await waitSize(page, 'small');
check('Small uses 16 px art and a smaller button', JSON.stringify(await toolbarMetrics(page)) === '[16,26,"0 0 16 16"]');
const secondEvent = app.waitForEvent('window');
await app.evaluate(({ Menu, BrowserWindow }, id) => {
  Menu.getApplicationMenu().getMenuItemById('file-open-recent').submenu.items[1].click({}, BrowserWindow.fromId(id));
}, firstId);
const secondPage = await secondEvent;
await secondPage.waitForFunction(path => window.__firstDraft?.state.importedFrom === path, recentB);
check('Open recent creates a second window in the same app', await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length === 2));
await waitSize(secondPage, 'small');
check('new windows inherit the selected toolbar size', (await toolbarMetrics(secondPage))[0] === 16);
await setSize('large');
await Promise.all([waitSize(page, 'large'), waitSize(secondPage, 'large')]);
check('Large updates both windows with 24 px art and larger targets', JSON.stringify(await toolbarMetrics(secondPage)) === '[24,36,"0 0 24 24"]'
  && (await toolbarMetrics(page))[0] === 24);
check('toolbar size persists portably and leaves document zoom alone', JSON.parse(readFileSync(join(portableDir, 'Data', 'toolbar.json'))).iconSize === 'large'
  && await page.evaluate(() => window.__firstDraft.getZoom() === 1) && !await secondPage.evaluate(() => window.__firstDraft.state.dirty));
await setSize('default');
await waitSize(page, 'default');
const stillMine = await page.evaluate(() => window.__firstDraft.editor.getText());
check('first document and its unsaved changes survive Open recent', stillMine.includes('keep me') && stillMine.includes('Recent Alpha') && await page.evaluate(() => window.__firstDraft.state.dirty));
await secondPage.click('.stilo-content');
await secondPage.keyboard.type('second edit');
const secondId = await app.evaluate(({ BrowserWindow }, id) => BrowserWindow.getAllWindows().find(w => w.id !== id).id, firstId);
const secondOdt = join(portableDir, 'recent-b.odt');
await app.evaluate(({dialog}, f) => {dialog.showSaveDialog = async () => ({filePath:f,canceled:false});},secondOdt);
await app.evaluate(({ Menu, BrowserWindow }, id) => {
  Menu.getApplicationMenu().items.find(i => i.label === 'File').submenu.items.find(i => i.label === 'Save').click({}, BrowserWindow.fromId(id));
}, secondId);
await secondPage.waitForFunction(() => !window.__firstDraft.state.dirty);
check('Save writes only the selected window', strFromU8(unzipSync(readFileSync(secondOdt))['content.xml']).includes('second edit') && !readFileSync(recentA, 'utf8').includes('keep me'));
check('saving another window leaves the original dirty', await page.evaluate(() => window.__firstDraft.state.dirty));
await Promise.all([secondPage.waitForEvent('close'), app.evaluate(({ Menu, BrowserWindow }, id) => Menu.getApplicationMenu().getMenuItemById('file-close-window').click({}, BrowserWindow.fromId(id)), secondId)]);
await page.bringToFront();

// Clear is immediately visible to all windows and persists in Data/.
await app.evaluate(({ Menu }) => Menu.getApplicationMenu().getMenuItemById('open-recent-clear').click());
await page.waitForTimeout(300);
const afterClear = await app.evaluate(({ Menu }) => {
  const file = Menu.getApplicationMenu().items.find((i) => i.label === 'File');
  return file.submenu.items.find((i) => i.id === 'file-open-recent')
    .submenu.items.map((i) => ({ label: i.label, enabled: i.enabled }));
});
check('Clear empties the recents menu', afterClear.length === 1 && afterClear[0].label === 'No recent files' && afterClear[0].enabled === false, JSON.stringify(afterClear));
const fileCleared = await waitFor(() => { try { return JSON.parse(readFileSync(recentsFile, 'utf8')).length === 0; } catch { return false; } }, 5000);
check('Clear empties recent-files.json', Boolean(fileCleared));

// Saving pushes the path into recents (spec §4.9.1).
const savePath = join(portableDir, 'saved-doc.odt');
await page.evaluate((p) => { window.__firstDraft.state.path = p; return window.firstDraft.setPath(p); }, savePath);
await page.evaluate(() => window.__firstDraft.save());
await page.waitForTimeout(300);
const afterSave = JSON.parse(readFileSync(recentsFile, 'utf8'));
check('saving pushes the file into recents', afterSave[0] === savePath, JSON.stringify(afterSave));

// Hide the actual folder after the first scan. A new window must get both
// its menu and usable font bytes from memory.
await page.waitForFunction(async () => (await window.firstDraft.fontsList()).verified);
const fontDir = join(portableDir, 'Fonts');
renameSync(fontDir, fontDir + '-away');
const newEvent = app.waitForEvent('window');
await app.evaluate(({ Menu, BrowserWindow }, id) => Menu.getApplicationMenu().getMenuItemById('file-new').click({}, BrowserWindow.fromId(id)), firstId);
const newPage = await newEvent;
await newPage.waitForSelector('[data-item="fontFamily"]');
const newId = await app.evaluate(({ BrowserWindow }, id) => BrowserWindow.getAllWindows().find(w => w.id !== id).id, firstId);
check('File → New opens a blank editor in the same app', await newPage.evaluate(() => !window.__firstDraft.state.path && window.__firstDraft.editor.getText().trim() === ''));
check('New leaves the original file open', await app.evaluate(({ BrowserWindow }, id) => BrowserWindow.fromId(id).getTitle().includes('saved-doc.odt'), firstId));
if (fx) {
  await newPage.waitForFunction(family => [...document.fonts].some(face => face.family.includes(family)), fx.family);
  const selectedFont = await newPage.evaluate(async family => {
    const faces = await document.fonts.load(`italic bold 14px "${family}"`);
    return faces.length > 0 && faces.every(face => face.status === 'loaded');
  }, fx.family);
  check('new window can render a portable font with the source folder gone', selectedFont);
}
renameSync(fontDir + '-away', fontDir);
await app.evaluate(({ Menu, BrowserWindow }, id) => Menu.getApplicationMenu().getMenuItemById('fmt-smart-typography').click({}, BrowserWindow.fromId(id)), newId);
await newPage.waitForFunction(() => !window.__firstDraft.smartTypographyOn());
// 3.11.0: Smart Typography is one setting for every window, and it is kept.
await page.waitForFunction(() => !window.__firstDraft.smartTypographyOn());
check('Smart Typography toggle reaches every open document', true);
check('Smart Typography off is kept in Data/settings.json',
  JSON.parse(readFileSync(join(portableDir, 'Data', 'settings.json'), 'utf8')).smartTypography === false);
check('the Format menu check mark follows it', await app.evaluate(({ Menu }) =>
  Menu.getApplicationMenu().getMenuItemById('fmt-smart-typography').checked) === false);
await app.evaluate(({ Menu, BrowserWindow }, id) => Menu.getApplicationMenu().getMenuItemById('fmt-smart-typography').click({}, BrowserWindow.fromId(id)), firstId);
await page.waitForFunction(() => window.__firstDraft.smartTypographyOn());
await newPage.waitForFunction(() => window.__firstDraft.smartTypographyOn());
check('switching it on again reaches both documents and the settings file',
  JSON.parse(readFileSync(join(portableDir, 'Data', 'settings.json'), 'utf8')).smartTypography === true);
// Open the file dialog for this window while deliberately focusing the other.
// The selected path must be applied to the originating pristine editor.
await app.evaluate(({ dialog, Menu, BrowserWindow }, { path, targetId, otherId }) => {
  const original = dialog.showOpenDialog;
  dialog.showOpenDialog = async (owner) => {
    dialog.showOpenDialog = original;
    if (owner.id !== targetId) throw new Error('wrong dialog owner');
    BrowserWindow.fromId(otherId).focus();
    return { filePaths: [path], canceled: false };
  };
  Menu.getApplicationMenu().getMenuItemById('file-open').click({}, BrowserWindow.fromId(targetId));
}, { path: secondOdt, targetId: newId, otherId: firstId });
await newPage.waitForFunction(path => window.__firstDraft.state.path === path, secondOdt);
check('Open dialog follows its own window through a focus change', await page.evaluate(path => window.__firstDraft.state.path === path, savePath) && app.windows().length === 2);
await newPage.evaluate(() => window.__firstDraft.editor.commands.undo());
check('loaded window has independent undo history', await newPage.evaluate(() => window.__firstDraft.editor.getText().includes('second edit')));

// Exercise the Windows Open-with handoff delivered by Electron's single-instance event.
const externalEvent = app.waitForEvent('window');
await app.evaluate(({ app }, filePath) => app.emit('second-instance', {}, [], '', { filePath }), recentA);
const externalPage = await externalEvent;
await externalPage.waitForFunction(path => window.__firstDraft?.state.importedFrom === path, recentA);
check('external file handoff opens in a third independent window', app.windows().length === 3 && await externalPage.evaluate(() => window.__firstDraft.editor.getText().includes('Recent Alpha')));
const externalId = await app.evaluate(({ BrowserWindow }, ids) => BrowserWindow.getAllWindows().find(w => !ids.includes(w.id)).id, [firstId, newId]);
await externalPage.locator('.stilo-content').click();
await externalPage.keyboard.type('discard me');
await externalPage.waitForFunction(() => window.__firstDraft.state.dirty);
await app.evaluate(({ BrowserWindow }, id) => { BrowserWindow.fromId(id).close(); BrowserWindow.fromId(id).close(); }, externalId);
const externalPrompt = externalPage.locator('#fd-close-dialog');
await externalPrompt.waitFor();
check('repeated close prompts only the edited document and names its file', await externalPrompt.locator('h2').textContent() === 'Save changes to recent-a.html (imported)?'
  && !await page.locator('#fd-close-dialog').isVisible() && !await newPage.locator('#fd-close-dialog').isVisible());
// Discard can destroy the WebContents before Chromium acknowledges the
// mouse-up to Playwright. Require the close event in either case.
await Promise.all([externalPage.waitForEvent('close'), externalPrompt.getByRole('button', { name: 'Don’t save' }).click().catch(error => {
  if (!externalPage.isClosed() || !String(error).includes('has been closed')) throw error;
})]);
check('Don’t save closes just that window and preserves the disk file', app.windows().length === 2 && !readFileSync(recentA, 'utf8').includes('discard me'));


await Promise.all([newPage.waitForEvent('close'), app.evaluate(({ Menu, BrowserWindow }, id) => Menu.getApplicationMenu().getMenuItemById('file-close-window').click({}, BrowserWindow.fromId(id)), newId)]);
await page.bringToFront();

// 2c. v10 (spec §4.9.4): context-menu template — suggestions → Ignore →
// Bold/Italic → Cut/Copy/Paste, with hint-only accelerators wired to the
// format commands. (v14/§4.14.3 added the session-only Ignore item.)
const fired = [];
const ignored = [];
const ctxTpl = buildContextMenuTemplate(
  { misspelledWord: 'teh', dictionarySuggestions: ['the', 'tea'], isEditable: true, editFlags: { canCut: true, canCopy: true, canPaste: true } },
  { replaceMisspelling: () => {}, ignoreWord: (w) => ignored.push(w), command: (a) => fired.push(a) },
);
const ctxShape = ctxTpl.map((i) => i.label || i.type);
check('context menu order: suggestions → Ignore → Bold/Italic → paragraph commands → Cut/Copy/Paste, no Select All',
  JSON.stringify(ctxShape) === JSON.stringify(['the', 'tea', 'separator', 'Ignore', 'separator', 'Bold', 'Italic', 'separator',
    'Paragraph…', 'Edit Style…', 'Clone Formatting', 'Update Style to Match', 'New Style from Paragraph…', 'separator', 'Cut', 'Copy', 'Paste']),
  JSON.stringify(ctxShape));
const ctxIgnore = ctxTpl.find((i) => i.label === 'Ignore');
check('Ignore fires with the misspelled word', (ctxIgnore.click(), ignored.join(',') === 'teh'), JSON.stringify({ ignored }));
const ctxBold = ctxTpl.find((i) => i.label === 'Bold');
const ctxItalic = ctxTpl.find((i) => i.label === 'Italic');
check('context menu Bold/Italic are hint-only and fire format commands',
  ctxBold.accelerator === 'CmdOrCtrl+B' && ctxBold.registerAccelerator === false
  && ctxItalic.accelerator === 'CmdOrCtrl+I' && ctxItalic.registerAccelerator === false
  && (ctxBold.click(), ctxItalic.click(), fired.join(',') === 'format:bold,format:italic'), JSON.stringify({ fired }));
const ctxPlain = buildContextMenuTemplate({ isEditable: true, editFlags: { canCut: false, canCopy: false, canPaste: true } }, { replaceMisspelling: () => {}, ignoreWord: () => {}, command: () => {} });
check('context menu without misspelling starts with Bold/Italic', ctxPlain[0].label === 'Bold' && ctxPlain[1].label === 'Italic');

await loadLegacyStyles();

await page.locator('[data-item="heading"]').click();
await page.waitForTimeout(300);
const styleOptions = await page.locator('[role="menu"]:visible [role="menuitemradio"]:visible').allTextContents().then((a) => a.map((t) => t.trim()));
await page.keyboard.press('Escape');
console.log('  styles menu options:', JSON.stringify(styleOptions));
// Compare against the manifest's names (a default.json rename must show up
// in the menu for EVERY style, not just H1–H3)
const manifestNames = await page.evaluate(() => {
  const s = window.__firstDraft.styles.getManifest().styles;
  return ['body', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'quote', 'codeBlock', 'inlineCode'].map((id) => s[id].name);
});
check('styles menu lists all ten styles (manifest names)', manifestNames.every((n) => styleOptions.some((o) => o.startsWith(n))), JSON.stringify({ styleOptions, manifestNames }));

// Legacy style sets are categorized by their editable style types.
await page.locator('[data-item="heading"]').click();
await page.waitForTimeout(300);
const menuRows=await page.locator('[role="menu"]:visible [role^="menuitem"]:visible').evaluateAll(els=>els.map(e=>({text:e.textContent.trim(),disabled:e.getAttribute('aria-disabled')==='true'})));
const headerIdx=menuRows.findIndex(r=>r.text==='Character Styles');
check('Character Styles divider precedes the inline heading',headerIdx===menuRows.length-2&&menuRows[headerIdx].disabled&&menuRows.at(-1).text==='Inline Heading');
check('Quote and Endnote are paragraph styles',menuRows.slice(0,headerIdx).some(r=>r.text==='Quote')&&menuRows.slice(0,headerIdx).some(r=>r.text==='Endnote'));
// Playwright won't click an aria-disabled element (rightly) — dispatch the
// click at DOM level so stilo's own inertness guard is what gets tested.
await page.evaluate(() => document.querySelector('.stilo-dropdown__option--character-styles').click());
await page.waitForTimeout(200);
const htmlAfterHeaderClick = await page.evaluate(() => window.__firstDraft.editor.getHTML());
check('clicking the Character Styles divider applies nothing', !/<blockquote|<code>|<pre>/.test(htmlAfterHeaderClick), htmlAfterHeaderClick.slice(0, 80));
await page.keyboard.press('Escape');

// 3b. v9: the newly reachable styles apply from the menu. v10: the embedded
// default names changed (§4.9.5) — the menu shows Title/Subtitle/Heading 1–3
// (h3–h5)/Zwischentitel (planted h4 rename)/Body Text 2/Quote/Endnote/
// Inline Heading.
let menuHtml;
await page.click('.stilo-content');
await page.keyboard.type('menu style test');
await page.locator('[data-item="heading"]').click();
await page.getByRole('menuitemradio', { name: /^Heading 3/ }).click();
menuHtml = await page.evaluate(() => window.__firstDraft.editor.getHTML());
check('menu applies Heading 3 (h3)', /<h3/.test(menuHtml), menuHtml.slice(0, 140));
await page.locator('[data-item="heading"]').click();
await page.getByRole('menuitemradio', { name: /^Quote/ }).click();
menuHtml = await page.evaluate(() => window.__firstDraft.editor.getHTML());
check('menu applies Quote', /<blockquote/.test(menuHtml), menuHtml.slice(0, 140));
await page.locator('[data-item="heading"]').click();
await page.getByRole('menuitemradio', { name: 'Endnote',exact:true }).click();
menuHtml = await page.evaluate(() => window.__firstDraft.editor.getHTML());
check('menu applies legacy Endnote as an independent paragraph style', /fd-p-codeBlock/.test(menuHtml), menuHtml.slice(0, 140));
await page.click('.stilo-content');
await page.keyboard.press('Control+Alt+0'); // back to Body Text (menu has two "Body Text…" entries)
await page.keyboard.press('Control+a');
await page.locator('[data-item="heading"]').click();
await page.getByRole('menuitemradio', { name: /^Inline Heading/ }).click();
menuHtml = await page.evaluate(() => window.__firstDraft.editor.getHTML());
check('menu applies Inline Heading character style to selection', /fd-c-inlineCode/.test(menuHtml), menuHtml.slice(0, 160));
await page.keyboard.press('Control+a');
await page.keyboard.press('Backspace');

// 4. Ctrl+Alt+4/5/6 shortcuts still work (spec §4.2)
await page.click('.stilo-content');
await page.keyboard.type('Heading shortcut test');
await page.keyboard.press('Control+Alt+4');
await page.waitForTimeout(200);
let html = await page.evaluate(() => window.__firstDraft.editor.getHTML());
check('Ctrl+Alt+4 makes <h4>', /<h4/.test(html), html.slice(0, 120));
await page.keyboard.press('Control+Alt+0'); // back to paragraph

// 5. Removed-icon commands still available via commands API (shortcuts intact)
const strikeOk = await page.evaluate(() => {
  const ed = window.__firstDraft.editor;
  ed.commands.setParagraph?.();
  return ed.commands.toggleStrike() !== undefined; // command exists and runs
});
check('strike command exists though icon removed', strikeOk);

// 5b. v4: no amber focus ring on the editable area (spec §4.3.1)
const focusOutline = await page.evaluate(() => {
  const cs = getComputedStyle(document.querySelector('.stilo-content'));
  return `${cs.outlineWidth} ${cs.outlineStyle}`;
});
check('no focus outline on editor', /0px|none/.test(focusOutline), focusOutline);

// 5c. v4/v5: pageless layout — margins 1/8in (12px) all around, no max-width
const layout = await page.evaluate(() => {
  const cs = getComputedStyle(document.querySelector('#editor'));
  return { maxWidth: cs.maxWidth, top: cs.paddingTop, left: cs.paddingLeft, bottom: cs.paddingBottom, right: cs.paddingRight };
});
check('pageless: no max-width', layout.maxWidth === 'none', JSON.stringify(layout));
check('pageless: 1/8in margins all around', [layout.top, layout.left, layout.bottom, layout.right].every((v) => v === '12px'), JSON.stringify(layout));

// 5d. v4: text reflows when the window resizes
const widthBefore = await page.evaluate(() => document.querySelector('.stilo-content').getBoundingClientRect().width);
await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1500, 900));
await page.waitForTimeout(400);
const widthAfter = await page.evaluate(() => document.querySelector('.stilo-content').getBoundingClientRect().width);
check('text reflows with window resize', widthAfter - widthBefore > 300, `${widthBefore} -> ${widthAfter}`);
await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1100, 800));

// 5e. v8 (spec §4.7): the four faces of one family (Regular/Bold/Italic/
// Bold Italic) group into ONE menu entry; non-classic faces get their own;
// an unparseable file is skipped gracefully. "Default" first; the v5 cap
// rule (max-height + overflow) still applies to the dropdown menu.
check('font fixtures available for grouping gates', Boolean(fx));
await page.locator('[data-item="fontFamily"]').click();
await page.waitForTimeout(300);
const fontMenu = await page.locator('[role="menu"][aria-label="Font"]:visible [role="menuitemradio"]:visible').allTextContents().then((a) => a.map((t) => t.trim()));
const fontMenuBox = await page.evaluate(() => {
  const m = document.querySelector('[role="menu"][aria-label="Font"]');
  const cs = getComputedStyle(m);
  return { height: m.getBoundingClientRect().height, overflowY: cs.overflowY, maxHeight: cs.maxHeight };
});
await page.keyboard.press('Escape');
const familyOptions = fontMenu.filter((t) => t !== 'Default');
const expectedFamilies = fx
  ? [fx.family, ...(fx.separate ? [fx.separate.family] : [])].sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }))
  : [];
check('four faces group into one family menu entry', JSON.stringify(familyOptions) === JSON.stringify(expectedFamilies), JSON.stringify({ familyOptions, expectedFamilies }));
check('unparseable font file skipped gracefully', !familyOptions.includes('Broken'), JSON.stringify(familyOptions));
check('font menu: Default first', fontMenu[0] === 'Default', fontMenu[0]);
check('font menu cap rule intact (max-height + auto overflow)', fontMenuBox.overflowY === 'auto' && fontMenuBox.maxHeight !== 'none', JSON.stringify(fontMenuBox));
const faceDescs = await page.evaluate(() => {
  const out = [];
  document.fonts.forEach((f) => out.push(`${f.family.replace(/^"|"$/g, '')}|${f.weight}|${f.style}`));
  return [...new Set(out)].sort();
});
const wantDescs = fx ? [`${fx.family}|400|italic`, `${fx.family}|400|normal`, `${fx.family}|700|italic`, `${fx.family}|700|normal`] : [];
check('four real faces registered with weight/style descriptors', wantDescs.length > 0 && wantDescs.every((d) => faceDescs.includes(d)), JSON.stringify(faceDescs));

// 5f. v8: applying a folder font reaches the document HTML
await page.click('.stilo-content');
await page.keyboard.press('Control+a');
await page.keyboard.type('folder font test');
await page.keyboard.press('Control+a');
await page.locator('[data-item="fontFamily"]').click();
await page.getByRole('menuitemradio', { name: fx.family, exact: true }).click();
html = await page.evaluate(() => window.__firstDraft.editor.getHTML());
check('folder font applied to selection', new RegExp(`font-family[^;]*${fx.family.replace(' ', '\\s?')}`).test(html), html.slice(0, 160));
await page.keyboard.press('Control+a');
await page.keyboard.press('Backspace');

// 5g. v4: line spacing menu has exactly the approved values
await page.locator('[data-item="lineHeight"]').click();
await page.waitForTimeout(300);
const spacingOptions = await page.locator('[role="menu"][aria-label="Line spacing"]:visible [role="menuitemradio"]:visible').allTextContents().then((a) => a.map((t) => t.trim()));
await page.keyboard.press('Escape');
const expectedSpacing = ['Default', '1', '1.1', '1.2', '1.3', '1.4', '1.5', '1.6', '1.7', '1.8', '1.9', '2'];
check('line spacing menu values', JSON.stringify(spacingOptions) === JSON.stringify(expectedSpacing), JSON.stringify(spacingOptions));

// 5h. v5: a mid-range spacing value (1.3) applies to the document
await page.click('.stilo-content');
await page.keyboard.type('spacing test');
await page.keyboard.press('Control+a');
await page.locator('[data-item="lineHeight"]').click();
await page.getByRole('menuitemradio', { name: '1.3', exact: true }).click();
html = await page.evaluate(() => window.__firstDraft.editor.getHTML());
check('line spacing 1.3 applied', /line-height:\s*1\.3/.test(html), html.slice(0, 160));
await page.keyboard.press('Control+a');
await page.keyboard.press('Backspace');

// 5i. v5: status bar format and live word count
// (settle past the selection/input debounces: the previous test's
// Control+A + Backspace leaves a transient "X of Y" selection reading)
await page.waitForTimeout(400);
const sb0 = await page.textContent('#statusbar');
check('status bar displays words, zoom, then document path', /^\d+ words? \| 100% \| .+/.test(sb0.trim()), sb0);
await page.click('.stilo-content');
await page.keyboard.type('one two three four five');
await page.waitForTimeout(500);
const sb1 = await page.textContent('#statusbar');
check('word count updates live', sb1.startsWith('5 words | '), sb1);

// 5i2. v13 (spec §4.12.6): with text selected the status bar shows
// "X of Y words"; collapsing the selection returns to the plain total.
await page.keyboard.press('Home');
await page.keyboard.press('Control+Shift+ArrowRight');
await page.waitForTimeout(400);
const sbSel = await page.textContent('#statusbar');
check('selection shows "X of Y words"', sbSel.startsWith('1 of 5 words | '), sbSel);
await page.keyboard.press('ArrowRight');
await page.waitForTimeout(400);
const sbCol = await page.textContent('#statusbar');
check('collapsed selection back to total', sbCol.startsWith('5 words | '), sbCol);

// 5i3. v13 (spec §4.12.5): opening a file refreshes the word count —
// setHTML suppresses `input`, so the load path must update it explicitly.
await page.evaluate(() => window.__firstDraft.loadFileText('<p>alpha beta gamma</p>', null));
await page.waitForTimeout(300);
const sbOpen = await page.textContent('#statusbar');
check('word count refreshes on file open', sbOpen.startsWith('3 words | '), sbOpen);

// 5i4. v13 (spec §4.12.4): text selection is pastel yellow #FACC15 @ 40%.
const selBg = await page.evaluate(() => getComputedStyle(document.querySelector('.stilo-content'), '::selection').backgroundColor);
check('selection color is #FACC15 @ 40%', selBg === 'rgba(250, 204, 21, 0.4)', selBg);

// ---------------------------------------------------------------------------
// 5k. v14 (spec §4.13.1): Smart Typography as you type
// ---------------------------------------------------------------------------
const htmlNow = () => page.evaluate(() => window.__firstDraft.editor.getHTML());
const clearDocSt = async () => {
  await page.click('.stilo-content');
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Backspace');
  await page.waitForTimeout(150);
};

await clearDocSt();
await page.keyboard.type('"Hello"');
await page.waitForTimeout(300);
let smh = await htmlNow();
check('smart typography: double quotes curl as typed', smh.includes('“Hello”'), smh.slice(0, 120));

await clearDocSt();
await page.keyboard.type("don't");
await page.waitForTimeout(300);
smh = await htmlNow();
check('smart typography: apostrophe curls', smh.includes('don’t'), smh.slice(0, 120));

await clearDocSt();
await page.keyboard.type('a--b...');
await page.waitForTimeout(300);
smh = await htmlNow();
check('smart typography: -- becomes em dash, ... becomes ellipsis', smh.includes('a—b…'), smh.slice(0, 120));

await clearDocSt();
await page.keyboard.type('---');
await page.waitForTimeout(300);
smh = await htmlNow();
check('smart typography: third hyphen restores literal --- (no horizontal rule)', smh.includes('<p>---</p>'), smh.slice(0, 120));

// Toggle off via the Format menu checkbox. Electron's programmatic click()
// toggles `checked` itself before invoking the handler — do NOT set checked.
await clearDocSt();
await app.evaluate(({ Menu }) => {
  Menu.getApplicationMenu().getMenuItemById('fmt-smart-typography').click();
});
await page.waitForTimeout(200);
await page.keyboard.type('"off"');
await page.waitForTimeout(300);
smh = await htmlNow();
check('toggle off: quotes stay straight', smh.includes('"off"'), smh.slice(0, 120));
const smartState = await page.evaluate(() => window.__firstDraft.smartTypographyOn());
check('toggle reached the renderer', smartState === false, String(smartState));
await app.evaluate(({ Menu }) => {
  Menu.getApplicationMenu().getMenuItemById('fmt-smart-typography').click();
});
await page.waitForTimeout(200);
check('toggle back on', await page.evaluate(() => window.__firstDraft.smartTypographyOn()) === true);

// No conversion inside Code Block or Inline Code (§4.13.1).
await clearDocSt();
await page.evaluate(() => window.__firstDraft.editor.commands.toggleCodeBlock());
await page.keyboard.type('"cb" --');
await page.waitForTimeout(300);
smh = await htmlNow();
check('smart typography: no conversion in code block', smh.includes('"cb" --'), smh.slice(0, 160));
await page.evaluate(() => window.__firstDraft.editor.commands.toggleCodeBlock());
await clearDocSt();
await page.evaluate(() => window.__firstDraft.editor.commands.toggleCode());
await page.keyboard.type('"ic"');
await page.waitForTimeout(300);
smh = await htmlNow();
check('smart typography: no conversion in inline code', smh.includes('"ic"'), smh.slice(0, 160));
await page.evaluate(() => window.__firstDraft.editor.commands.toggleCode());

// 5k2. v14 (spec §4.13.2): Apply Smart Typography — whole document, one undo
// step, code skipped, status-bar report, dirty flag set.
await page.evaluate(() => window.__firstDraft.setSmartTypography(false)); // typed text stays straight
await clearDocSt();
await page.keyboard.type('He said "don\'t -- really..." ok.');
await page.waitForTimeout(300);
const applyCount = await page.evaluate(() => window.__firstDraft.applySmartTypography());
smh = await htmlNow();
check('apply: converts straight quotes/dash/ellipsis', applyCount === 5 && smh.includes('“don’t — really…”'), `count=${applyCount} ${smh.slice(0, 140)}`);
check('apply: marks the document dirty', await page.evaluate(() => window.__firstDraft.state.dirty) === true);
await page.keyboard.press('Control+z');
await page.waitForTimeout(300);
smh = await htmlNow();
check('apply: one undo step restores the original', smh.includes('"don\'t -- really..."'), smh.slice(0, 140));
await page.keyboard.press('Control+y').catch(() => {});
await page.waitForTimeout(200);

// Code content is skipped by Apply (via the file-load path for real <pre>).
await page.evaluate(() => window.__firstDraft.loadFileText('<pre><code>"keep" --</code></pre><p>"convert"</p>', null));
await page.waitForTimeout(300);
await page.evaluate(() => window.__firstDraft.applySmartTypography());
await page.waitForTimeout(200);
smh = await htmlNow();
check('apply: code block untouched, prose converted', smh.includes('<code>"keep" --</code>') && smh.includes('“convert”'), smh.slice(0, 200));

// Menu path: Apply reports through the status bar (spec §4.13.2).
await page.evaluate(() => window.__firstDraft.loadFileText('<p>It\'s a "test"...</p>', null));
await page.waitForTimeout(300);
await app.evaluate(({ Menu }) => Menu.getApplicationMenu().getMenuItemById('fmt-apply-smart').click());
await page.waitForTimeout(300);
const flashText = await page.textContent('#fd-status-text');
check('apply via menu: status bar reports the change count', /^Smart Typography: 4 changes$/.test(flashText.trim()), flashText);
smh = await htmlNow();
check('apply via menu: document converted', smh.includes('It’s a “test”…'), smh.slice(0, 140));
await page.waitForTimeout(3400); // flash lifetime is 3s
const afterFlash = await page.textContent('#statusbar');
check('status bar reverts to word count after the report', /^\d+ words? \| 100% \| .+/.test(afterFlash.trim()), afterFlash);
await page.evaluate(() => window.__firstDraft.setSmartTypography(true));

// ---------------------------------------------------------------------------
// 5l. v14 (spec §4.13.3): Find and Replace stays quote-tolerant
// ---------------------------------------------------------------------------
check('stilo search plugin key discovered', typeof (await page.evaluate(() => window.__firstDraft.stiloSearchKey)) === 'string');
await clearDocSt();
await page.keyboard.type("don't can't"); // smart on → curly apostrophes
await page.waitForTimeout(300);
const searchMatches = async (term, opts = {}) => {
  await page.evaluate(([t, o]) => window.__firstDraft.editor.commands.setSearch({ text: t, ...o }), [term, opts]);
  await page.waitForTimeout(250);
  return page.$$eval('.stilo-search-match', (els) => els.length);
};
check('find: straight query matches curly apostrophe', await searchMatches("don't") === 1, `term=don't`);
check('find: curly query matches too', await searchMatches('don’t') === 1, 'term=don’t');
check('find: whole word still applies on the tolerant path', await searchMatches("on't", { wholeWord: true }) === 0 && await searchMatches("can't", { wholeWord: true }) === 1);
check('find: terms without quotes stay literal', await searchMatches('n.t') === 0, 'n.t is literal text, not a regexp');
// Replace on a curly match; replacement text is smartified (§4.13.3).
await searchMatches("can't");
await page.evaluate(() => window.__firstDraft.editor.commands.replaceNext("won't")); // selects the match
await page.waitForTimeout(200);
await page.evaluate(() => window.__firstDraft.editor.commands.replaceNext("won't")); // replaces it
await page.waitForTimeout(300);
smh = await htmlNow();
check('replace works on a curly match and smartifies the replacement', smh.includes('won’t'), smh.slice(0, 140));
await page.evaluate(() => window.__firstDraft.editor.commands.clearSearch());

// ---------------------------------------------------------------------------
// 5m. v14 (spec §4.14): spellcheck — Ignore decorations and recheck flips
// ---------------------------------------------------------------------------
check('editor element carries spellcheck="true" for the recheck flip',
  await page.evaluate(() => window.__firstDraft.editor.view.dom.getAttribute('spellcheck')) === 'true');

// The recheck machinery flips the spellcheck attribute off/on; observe it.
await page.evaluate(() => {
  window.__spellcheckFlips = 0;
  new MutationObserver((ms) => {
    for (const m of ms) if (m.attributeName === 'spellcheck') window.__spellcheckFlips++;
  }).observe(window.__firstDraft.editor.view.dom, { attributes: true });
});
// Paste (a synthetic ClipboardEvent exercises 1st Draft's paste listener).
await page.click('.stilo-content');
await page.evaluate(() => {
  const dt = new DataTransfer();
  dt.setData('text/plain', 'pasted words');
  window.__firstDraft.editor.view.dom.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
});
await page.waitForTimeout(900); // paste recheck is scheduled at 400ms
const flipsAfterPaste = await page.evaluate(() => window.__spellcheckFlips);
check('paste triggers a whole-document spellcheck (attribute flip)', flipsAfterPaste >= 2, `flips=${flipsAfterPaste}`);

// Opening a file flips too (loadContent → recheckSpelling).
await page.evaluate(() => { window.__spellcheckFlips = 0; });
await page.evaluate(() => window.__firstDraft.loadFileText('<p>freshly opened words</p>', null));
await page.waitForTimeout(500);
const flipsAfterOpen = await page.evaluate(() => window.__spellcheckFlips);
check('file open triggers a whole-document spellcheck (attribute flip)', flipsAfterOpen >= 2, `flips=${flipsAfterOpen}`);

// Session-only Ignore: decorations wrap the first letter of every occurrence
// (normalized: possessives and capitalized forms covered), never saved.
await clearDocSt();
await page.keyboard.type("Zxqwv and zxqwv's");
await page.waitForTimeout(300);
await page.evaluate(() => window.__firstDraft.ignoreWord('zxqwv'));
await page.waitForTimeout(300);
const ignoredSpans = await page.$$eval('[data-ignored-spelling]', (els) => els.map((e) => e.textContent));
check('Ignore wraps the first letter of every occurrence (any case, possessive)',
  ignoredSpans.length === 2 && ignoredSpans.every((s) => s === 'Z' || s === 'z'), JSON.stringify(ignoredSpans));
check('ignored words list is session-scoped in the renderer',
  JSON.stringify(await page.evaluate(() => window.__firstDraft.ignoredWords())) === JSON.stringify(['zxqwv']));
smh = await htmlNow();
check('Ignore decorations never leak into saved HTML', !smh.includes('data-ignored-spelling') && !smh.includes('spellcheck='), smh.slice(0, 160));
// main.js carries the feature switch the recheck flip depends on.
const mainSrc = readFileSync(new URL('../main.js', import.meta.url), 'utf8');
check('main.js enables UnrestrictSpellingAndGrammarForTesting', mainSrc.includes('UnrestrictSpellingAndGrammarForTesting'));

await clearDocSt();


// 5j. v5: document-only zoom — wheel, keyboard, reset; chrome unaffected
const toolbarH0 = await page.evaluate(() => document.querySelector('#toolbar').getBoundingClientRect().height);
await page.mouse.move(550, 400);
await page.keyboard.down('Control');
await page.mouse.wheel(0, -240);
await page.keyboard.up('Control');
await page.waitForTimeout(300);
const zoom1 = await page.evaluate(() => ({
  factor: window.__firstDraft.getZoom(),
  css: getComputedStyle(document.querySelector('.stilo-content')).zoom,
  toolbarH: document.querySelector('#toolbar').getBoundingClientRect().height,
}));
check('Ctrl+wheel zooms document to 110%', zoom1.factor === 1.1 && zoom1.css === '1.1', JSON.stringify(zoom1));
check('toolbar does not scale with zoom', Math.abs(zoom1.toolbarH - toolbarH0) < 1, `${toolbarH0} -> ${zoom1.toolbarH}`);
const sb2 = await page.textContent('#statusbar');
check('status bar shows zoom %', sb2.includes('| 110% | '), sb2);
await page.keyboard.press('Control+=');
const zoom2 = await page.evaluate(() => window.__firstDraft.getZoom());
check('Ctrl+= zooms in to 120%', zoom2 === 1.2, `zoom=${zoom2}`);
await page.keyboard.press('Control+-');
await page.keyboard.press('Control+0');
const zoom3 = await page.evaluate(() => window.__firstDraft.getZoom());
check('Ctrl+- / Ctrl+0 return to 100%', zoom3 === 1, `zoom=${zoom3}`);

// 5k. v5: zoom never leaks into saved HTML or print/PDF output
await page.evaluate(() => window.__firstDraft.applyZoom(2));
html = await page.evaluate(() => window.__firstDraft.editor.getHTML());
check('saved HTML has no zoom artifact', !/zoom/i.test(html));
await page.emulateMedia({ media: 'print' });
const printZoom = await page.evaluate(() => getComputedStyle(document.querySelector('.stilo-content')).zoom);
const sbPrint = await page.evaluate(() => getComputedStyle(document.querySelector('#statusbar')).display);
await page.emulateMedia({ media: 'screen' });
check('print/PDF forces 100% zoom, hides status bar', printZoom === '1' && sbPrint === 'none', `${printZoom}/${sbPrint}`);
await page.evaluate(() => window.__firstDraft.applyZoom(1));

// The explicitly loaded legacy sheet restores its original heading typography.
await loadLegacyStyles();
// v10 (§4.9.5): h2 is now "Subtitle" 28pt bold → 37.33px.
await page.evaluate(() => window.__firstDraft.editor.setHTML('<h2 data-type="fd-p-h2">Default look</h2>', { resetHistory: true, emitInput: false }));
const h2Default = await page.evaluate(() => {
  const cs = getComputedStyle(document.querySelector('.stilo-content h2'));
  return { size: cs.fontSize, weight: cs.fontWeight, marginTop: cs.marginTop };
});
check('1st Draft defaults applied to headings (Subtitle 28pt bold)', Math.abs(parseFloat(h2Default.size) - 37.333) < 0.02 && h2Default.weight === '700', JSON.stringify(h2Default));

// 5m. v6: redefining a style propagates instantly
await page.evaluate(() => {
  const { styles } = window.__firstDraft;
  styles.setStyleProps('h2', { color: '#123456' });
  styles.applyStyles();
});
const h2Color = await page.evaluate(() => getComputedStyle(document.querySelector('.stilo-content h2')).color);
check('redefine H2 color propagates', h2Color === 'rgb(18, 52, 86)', h2Color);

// 5n. v6: style definitions + rename travel inside the saved file
const round = await page.evaluate(() => {
  const p = window.__firstDraft;
  p.styles.setStyleName('h2', 'Section');
  const file = p.wrapDocument(p.editor.getHTML(), 'styles-test');
  p.loadFileText(file, null);          // simulate save → close → reopen
  p.rebuildToolbar();
  const cs = getComputedStyle(document.querySelector('.stilo-content h2'));
  return {
    hasStyleBlock: file.includes('id="firstdraft-styles"') && file.includes('id="firstdraft-style-manifest"'),
    hasColor: file.includes('#123456'),
    colorAfterReload: cs.color,
    nameAfterReload: p.styles.getManifest().styles.h2.name,
  };
});
check('saved file embeds style block + manifest', round.hasStyleBlock && round.hasColor);
check('redefined style survives save→reopen', round.colorAfterReload === 'rgb(18, 52, 86)', round.colorAfterReload);
check('renamed style survives save→reopen', round.nameAfterReload === 'Section', round.nameAfterReload);

// 5o. v6: renamed style appears in the toolbar styles dropdown
await page.locator('[data-item="heading"]').click();
await page.waitForTimeout(300);
const styleMenuNames = await page.locator('[role="menu"]:visible [role="menuitemradio"]:visible').allTextContents().then((a) => a.map((t) => t.trim()));
await page.keyboard.press('Escape');
check('toolbar dropdown shows renamed style', styleMenuNames.some((t) => t.startsWith('Section')), JSON.stringify(styleMenuNames));

// 5p. v6: malicious CSS in a foreign file is neutralized
const evil = await page.evaluate(() => {
  const p = window.__firstDraft;
  const bad = `<!DOCTYPE html><html><head><style id="firstdraft-styles">.stilo-content h2 { background: url(http://evil.example/x); }</style><script type="application/json" id="firstdraft-style-manifest">{"version":1,"styles":{"h2":{"name":"Evil","props":{"fontFamily":"serif; background: url(http://evil.example/y)"}}}}</script></head><body><main class="stilo-content"><h2>evil</h2></main></body></html>`;
  p.loadFileText(bad, null);
  return document.getElementById('firstdraft-user-styles').textContent;
});
check('url() stripped from loaded style definitions', !/url\s*\(/i.test(evil), evil.slice(0, 200));

// 5q. v6: styles dialog opens, commits, and marks the document dirty
await page.evaluate(() => { window.__firstDraft.loadFileText('<p>clean</p>', null); window.__firstDraft.state.dirty = false; });
await page.evaluate(() => window.__firstDraft.openStylesManager());
await page.waitForSelector('#fd-styles-overlay', { timeout: 5000 });
check('styles dialog opens', true);
// v7 (spec §4.6.3): Load…/Save… buttons live in the dialog (the native file
// dialogs behind them are a manual gate — they can't be driven headless)
check('styles dialog has Load…/Save… buttons',
  (await page.locator('#fd-styles-load').count()) === 1 && (await page.locator('#fd-styles-save').count()) === 1);
await page.locator('#fd-styles-overlay button', { hasText: 'OK' }).click();
await page.waitForTimeout(300);
const dirtyAfterStyles = await page.evaluate(() => window.__firstDraft.state.dirty);
check('style edit sets dirty flag', dirtyAfterStyles === true);

// Compare the actual toolbar palette to the style palette, then exercise
// staged changes, a custom hex color, None and a document round trip.
await loadLegacyStyles();
const stockColors = await page.locator('#toolbar .stilo-color-picker').first().locator('.stilo-color-picker__swatch').evaluateAll(nodes => nodes.map(n => n.getAttribute('aria-label')));
async function manageQuote() {
  await app.evaluate(({ Menu, BrowserWindow }, id) => Menu.getApplicationMenu().getMenuItemById('styles-manage').click({}, BrowserWindow.fromId(id)), firstId);
  await page.locator('#fd-style-select').selectOption('quote');
}
const dialogBox = page.locator('#fd-styles-overlay');
const palette = dialogBox.locator('#fd-style-palette');
const colorField = key => dialogBox.locator('button[data-field="' + key + '"]');
await manageQuote();
const oldQuote = await page.evaluate(() => JSON.stringify(window.__firstDraft.styles.getManifest().styles.quote.props));
await colorField('color').click();
const styleColorNames = await palette.locator('.stilo-color-picker__swatch').evaluateAll(nodes => nodes.map(n => n.getAttribute('aria-label')));
check('Manage Styles offers the same 32 named swatches as the toolbar', styleColorNames.length === 32 && JSON.stringify(styleColorNames) === JSON.stringify(stockColors));
await palette.getByRole('button', { name: 'Blue', exact: true }).click();
await colorField('background').click();
await page.keyboard.press('Escape');
check('Escape closes the palette and keeps Manage Styles open', !await palette.isVisible() && await dialogBox.isVisible());
await dialogBox.getByRole('button', { name: 'Cancel', exact: true }).click();
check('canceling a style color leaves its original value intact', await page.evaluate(() => JSON.stringify(window.__firstDraft.styles.getManifest().styles.quote.props)) === oldQuote);
await manageQuote();
await colorField('color').click();
await palette.getByRole('button', { name: 'Red', exact: true }).click();
await colorField('background').click();
await palette.getByRole('textbox', { name: 'Hex color' }).fill('#123abc');
await palette.getByRole('button', { name: 'Apply', exact: true }).click();
await colorField('borderColor').click();
await palette.getByRole('button', { name: 'None', exact: true }).click();
await dialogBox.getByRole('button', { name: 'OK', exact: true }).click();
const colorRoundtrip = await page.evaluate(() => {
  const p = window.__firstDraft;
  const file = p.wrapDocument('<blockquote><p>Color sample</p></blockquote>', 'Colors');
  p.loadFileText(file, null);
  const props = p.styles.getManifest().styles.quote.props;
  const style = getComputedStyle(document.querySelector('.stilo-content blockquote p'));
  return [props.color, props.background, props.borderColor, style.backgroundColor, style.borderLeftStyle];
});
check('text, custom fill and cleared Quote border survive saving and reopening', JSON.stringify(colorRoundtrip) === '["#ef4444","#123abc",null,"rgb(18, 58, 188)","none"]', JSON.stringify(colorRoundtrip));

// Save the edited style set through the manager, reset its working copy,
// then reload and apply it. The Windows path pickers return fixture paths.
const stylePath = join(portableDir, 'Styles', 'color-sample.1stS');
await app.evaluate(({ dialog }, path) => {
  dialog.showSaveDialog = async () => ({ canceled: false, filePath: path });
  dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] });
}, stylePath);
await manageQuote();
await dialogBox.locator('#fd-styles-save').click();
await dialogBox.getByRole('status').filter({ hasText: 'Saved' }).waitFor();
check('saved style set contains picked colors and explicit no border', JSON.parse(readFileSync(stylePath, 'utf8')).styles.quote.props.borderColor === null);
await dialogBox.getByRole('button', { name: 'Reset to defaults' }).click();
check('reset restores the built-in paragraph styles', (await dialogBox.locator('#fd-style-select option').allTextContents()).join()
  === 'Body Text,Heading 1,Heading 2,Heading 3,Heading 4,Block Quote,Code Block');
await dialogBox.locator('#fd-styles-load').click();
await dialogBox.getByRole('status').filter({ hasText: 'Loaded' }).waitFor();
await dialogBox.locator('#fd-style-select').selectOption('quote');
check('reloading repaints the swatches from the style file', /#123abc/i.test(await colorField('background').innerText()) && /None/.test(await colorField('borderColor').innerText()));
await dialogBox.getByRole('button', { name: 'OK', exact: true }).click();

// The explicitly reloaded style set preserves the heading rename.
const baseName = await page.evaluate(() => window.__firstDraft.styles.getManifest().styles.h4.name);
check('an explicitly loaded legacy set preserves its heading name', baseName === 'Zwischentitel', baseName);

// 5s. v7 (spec §4.6.3): styles JSON export/import round trip
const io = await page.evaluate(() => {
  const p = window.__firstDraft;
  const json = p.styles.exportStyles();
  p.styles.importStyles(json.replace('Zwischentitel', 'Rubrik'));
  return { json: json.length > 50, name: p.styles.getManifest().styles.h4.name };
});
check('styles export/import round trip', io.json && io.name === 'Rubrik', JSON.stringify(io));

// 5s2. v11 (spec §4.10.1): editable paragraph indent (indentEm) — CSS
// generation, rendered result, and document round trip.
const indent = await page.evaluate(() => {
  const p = window.__firstDraft;
  p.styles.setStyleProps('body', { indentEm: 1.5 });
  p.styles.applyStyles();
  p.editor.setHTML('<p>Indented</p>', { resetHistory: true, emitInput: false });
  const css = document.getElementById('firstdraft-user-styles').textContent;
  const px = getComputedStyle(document.querySelector('.stilo-content p')).marginLeft;
  const file = p.wrapDocument(p.editor.getHTML(), 'indent-test');
  p.loadFileText(file, null);            // simulate save → close → reopen
  return {
    rule: /margin-left:\s*1\.5em/.test(css),
    px,
    after: p.styles.getManifest().styles.body.props.indentEm,
    pxAfter: getComputedStyle(document.querySelector('.stilo-content p')).marginLeft,
  };
});
check('indentEm emits a margin-left rule', indent.rule);
check('indent renders (1.5em at 12pt = 24px)', indent.px === '24px', indent.px);
check('indent survives save→reopen', indent.after === 1.5 && indent.pxAfter === '24px', JSON.stringify(indent));

// 5s3. v11 (spec §4.10.1): the dialog exposes Indent for the block styles
// but not for the character style Inline Code.
await page.evaluate(() => window.__firstDraft.openStylesManager());
await page.waitForSelector('#fd-styles-overlay', { timeout: 5000 });
const indentLabels = async (id) => {
  await page.selectOption('#fd-style-select', id);
  await page.waitForTimeout(150);
  return page.locator('#fd-style-form label span').allTextContents();
};
const bodyLabels = await indentLabels('body');
check('dialog shows Indent (em) for block styles', bodyLabels.some((t) => t.toLowerCase().includes('indent')), JSON.stringify(bodyLabels));
await page.locator('#fd-styles-cancel').click();
await page.evaluate(()=>window.__firstDraft.openStylesManager('character'));
const inlineLabels = await indentLabels('inlineCode');
check('dialog hides Indent (em) for Inline Code', !inlineLabels.some((t) => t.toLowerCase().includes('indent')), JSON.stringify(inlineLabels));
await page.locator('#fd-styles-overlay button', { hasText: 'Cancel' }).click();
await page.waitForTimeout(200);
// Leave the manifest clean for the gates that follow.
await page.evaluate(() => window.__firstDraft.loadFileText('<p>clean</p>', null));

// 5t. v7 (spec §4.6.1): Format menu — position, items, shortcut hints shown
// but not registered (stilo's keymap stays the single handler)
const fmt = await app.evaluate(({ Menu }) => {
  const m = Menu.getApplicationMenu();
  const idx = m.items.findIndex((i) => i.label === 'Format');
  const fmtMenu = m.items[idx];
  return {
    labels: m.items.map((i) => i.label),
    idx,
    sub: fmtMenu ? fmtMenu.submenu.items.map((i) => ({ id: i.id, label: i.label, hint: i.accelerator || null, reg: i.registerAccelerator })) : [],
  };
});
check('Format menu sits between Edit and Styles',
  fmt.idx === 2 && fmt.labels[1] === 'Edit' && fmt.labels[3] === 'Styles', JSON.stringify(fmt.labels));
const fmtIds = fmt.sub.map((s) => s.id).filter(Boolean);
check('Format menu has the mark group', ['fmt-bold', 'fmt-italic', 'fmt-underline', 'fmt-superscript', 'fmt-subscript'].every((id) => fmtIds.includes(id)), JSON.stringify(fmtIds));
const menuShape = await app.evaluate(({ Menu }) => {
  const top = Menu.getApplicationMenu().items;
  const submenu = (label) => top.find(item => item.label === label).submenu;
  const cases = submenu('Format').items.at(-1);
  const notes = submenu('Notes').items;
  return {
    caseLabel: cases.label,
    cases: cases.submenu.items.map(item => item.label),
    notes: notes.map(item => item.type === 'separator' ? '|' : item.label),
    noteShortcuts: notes.filter(item => item.accelerator).map(item => [item.label,item.accelerator]),
    editIds: submenu('Edit').items.map(item => item.id),
    editRoles: submenu('Edit').items.map(item => item.role),
    help: submenu('Help').items.map(item => item.type === 'separator' ? '|' : item.label),
    helpKeys: submenu('Help').items.filter(item => item.accelerator).map(item => [item.label, item.accelerator]),
    versionEnabled: submenu('Help').items.at(-1).enabled,
  };
});
// 3.11.0: About became Help; Footnote comes first and has a shortcut; the
// note numbering is on this menu.
check('Notes immediately follows Styles and Help is last', fmt.labels.join('|') === 'File|Edit|Format|Styles|Notes|Help');
check('Notes groups the editing and review commands with a separator',
  menuShape.notes.join('/') === 'Insert Footnote/Insert Endnote/Edit Note at Cursor/Note Numbering…/|/Insert Section Break/Remove Section Break/|/Add Comment/Show Comments', menuShape.notes.join('/'));
check('Notes gives the footnote, endnote and comment shortcuts',
  JSON.stringify(menuShape.noteShortcuts) === JSON.stringify([['Insert Footnote','CmdOrCtrl+Alt+F'],['Insert Endnote','CmdOrCtrl+Alt+N'],['Add Comment','CmdOrCtrl+Shift+M']]));
check('Edit contains no duplicate note, comment or case menu entries',
  !menuShape.editIds.some(id => ['edit-insert-endnote','edit-insert-footnote','edit-edit-endnote','edit-add-comment','edit-comments','edit-change-case'].includes(id)));
const releaseVersion = JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8')).version;
check('Help lists the guide, the shortcuts and the notices, then the version',
  menuShape.help.join('/') === 'User Guide/Keyboard Shortcuts/License Notices/|/1st Draft ' + releaseVersion && menuShape.versionEnabled === false, menuShape.help.join('/'));
check('F1 is the key for the User Guide', JSON.stringify(menuShape.helpKeys) === JSON.stringify([['User Guide','F1']]));
check('Change Case is the last Format item with all four native submenu entries',
  menuShape.caseLabel === 'Change Case' && menuShape.cases.join('|') === 'UPPERCASE|lowercase|Title Case|Sentence case');
check('Edit retains standard editing commands', ['cut', 'copy', 'paste', 'selectall'].every(role => menuShape.editRoles.includes(role)));
// 3.6.2: Undo and Redo run the editor's history, not Chromium's typing-only undo.
check('Edit → Undo and Redo use the editor history', ['edit-undo', 'edit-redo'].every(id => menuShape.editIds.includes(id)));
const boldItem = fmt.sub.find((s) => s.id === 'fmt-bold');
check('shortcut hints shown but not registered', Boolean(boldItem.hint) && boldItem.reg === false, JSON.stringify(boldItem));

// Smart Typography is a checkbox and starts checked in a fresh window.
const fmtIdsFull = await app.evaluate(({ Menu }) => {
  const fmtMenu = Menu.getApplicationMenu().items.find((i) => i.label === 'Format');
  return fmtMenu.submenu.items.map((i) => ({ id: i.id || null, type: i.type, checked: i.checked }));
});
const smartItem = fmtIdsFull.find((s) => s.id === 'fmt-smart-typography');
const applyItem = fmtIdsFull.find((s) => s.id === 'fmt-apply-smart');
check('Smart Typography is a checked-by-default checkbox', smartItem?.type === 'checkbox' && smartItem.checked === true, JSON.stringify(smartItem));
check('Apply Smart Typography sits under the toggle',
  fmtIdsFull.findIndex((s) => s.id === 'fmt-apply-smart') === fmtIdsFull.findIndex((s) => s.id === 'fmt-smart-typography') + 1
  && fmtIdsFull.findIndex((s) => s.id === 'fmt-smart-typography') > fmtIdsFull.findIndex((s) => s.id === 'fmt-subscript'),
  JSON.stringify(fmtIdsFull.map((s) => s.id)));

// 5u. v7 (spec §4.6.1): Format menu commands work end to end
await page.click('.stilo-content');
await page.keyboard.press('Control+a');
await page.keyboard.press('Backspace');
await page.keyboard.type('hello world');
await page.keyboard.press('Control+a');
for (const [id, label, expected] of [
  ['fmt-case-upper','UPPERCASE','HELLO WORLD'],
  ['fmt-case-lower','lowercase','hello world'],
  ['fmt-case-title','Title Case','Hello World'],
  ['fmt-case-sentence','Sentence case','Hello world'],
]) {
  await page.keyboard.press('Control+a');
  await app.evaluate(({ Menu }, id) => {
    const format = Menu.getApplicationMenu().items.find(item => item.label === 'Format');
    format.submenu.getMenuItemById(id).click();
  }, id);
  await page.waitForFunction(value => window.__firstDraft.editor.getText().trim() === value, expected);
  check('Format → Change Case → ' + label + ' converts the selection', await page.evaluate(value => window.__firstDraft.editor.getText().trim() === value,expected));
}
await app.evaluate(({ Menu }) => Menu.getApplicationMenu().getMenuItemById('fmt-bold').click());
await page.waitForTimeout(200);
html = await page.evaluate(() => window.__firstDraft.editor.getHTML());
check('Format menu Bold applies', /<strong>/.test(html), html.slice(0, 120));
await app.evaluate(({ Menu }) => Menu.getApplicationMenu().getMenuItemById('fmt-underline').click());
await page.waitForTimeout(200);
html = await page.evaluate(() => window.__firstDraft.editor.getHTML());
check('Format menu Underline applies', /<u>/.test(html), html.slice(0, 140));
const focusBack = await page.evaluate(() => {
  const ae = document.activeElement;
  return Boolean(ae && (ae.classList.contains('ProseMirror') || ae.closest('.ProseMirror')));
});
check('focus returns to editor after menu command', focusBack);
await page.keyboard.press('Control+a');
await page.keyboard.press('Backspace');

// 5v. v7 (spec §4.6.1): toolbar is a single row at the default window width
const rowAt = async (w) => {
  await app.evaluate(({ BrowserWindow }, width) => BrowserWindow.getAllWindows()[0].setSize(width, 800), w);
  await page.waitForTimeout(250);
  return page.evaluate(() => document.querySelector('#toolbar').getBoundingClientRect().height);
};
const h1100 = await rowAt(1100);
check('toolbar single row at default width (1100px)', h1100 <= 50, `height=${h1100}`);
const h800 = await rowAt(800);
console.log(`  info: toolbar height at 800px window = ${h800}px`);
await rowAt(1100);

// 5w. v7 (spec §4.6.5): spellcheck context-menu handler is registered (live
// suggestions are a manual gate — the Linux build sandbox has no hunspell
// dictionaries; Windows uses the OS spellchecker)
const ctxHandlers = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.listenerCount('context-menu'));
check('context-menu handler registered (spelling suggestions)', ctxHandlers >= 1, `count=${ctxHandlers}`);

// 5x. v7 (spec §4.6.2/4.6.4): empty portable folder — folders are created
// and the font menu falls back to the generic list. Second app instance.
await setSize('large');
await waitSize(page, 'large');
mkdirSync(join(emptyDir, 'Data'), { recursive: true });
copyFileSync(join(portableDir, 'Data', 'toolbar.json'), join(emptyDir, 'Data', 'toolbar.json'));
const app2 = await electron.launch({
  args: [process.env.FD_TEST_ENTRY || '.', '--no-sandbox','--disable-gpu'],
  env: { ...process.env, FD_PORTABLE_DIR: emptyDir },
});
const page2 = await app2.firstWindow();
await page2.waitForSelector('.stilo-content', { timeout: 15000 });
await page2.waitForTimeout(1500);
await waitSize(page2, 'large');
check('fresh launch restores saved size', (await toolbarMetrics(page2))[0] === 24);
await setSize('default');
check('Fonts folder auto-created', existsSync(join(emptyDir, 'Fonts')));
check('Styles folder auto-created', existsSync(join(emptyDir, 'Styles')));
check('Data folder auto-created', existsSync(join(emptyDir, 'Data')));
await page2.locator('[data-item="fontFamily"]').click();
await page2.waitForTimeout(300);
const genericFonts = await page2.locator('[role="menu"][aria-label="Font"]:visible [role="menuitemradio"]:visible').allTextContents().then((a) => a.map((t) => t.trim()));
await page2.keyboard.press('Escape');
check('empty Fonts folder → generic fallback list',
  genericFonts.length === 4 && genericFonts[0] === 'Default' && /sans/i.test(genericFonts[1]), JSON.stringify(genericFonts));
await page2.locator('.stilo-content').click();
await page2.keyboard.type('Font size sample');
await page2.keyboard.press('Control+a');
const sizeBox = page2.locator('.stilo-font-size__input');
check('font size uses one visible control', await page2.locator('.stilo-font-size button:visible').count() === 0);
await sizeBox.click();
await sizeBox.fill('11.5');
await sizeBox.press('Enter');
check('font-size box applies fractional sizes', /11.5pt/.test(await page2.evaluate(() => window.__firstDraft.editor.getHTML())));
await sizeBox.click();
await page2.locator('.stilo-font-size__option[data-size="18"]').click();
check('font-size list applies a preset', /18pt/.test(await page2.evaluate(() => window.__firstDraft.editor.getHTML())));
await page2.locator('[data-item="fontFamily"]').focus();
await page2.keyboard.press('ArrowRight');
check('keyboard navigation reaches the compact size field', await sizeBox.evaluate(e => document.activeElement === e));
await sizeBox.evaluate(e => e.setSelectionRange(e.value.length, e.value.length));
await page2.keyboard.press('ArrowRight');
check('keyboard navigation moves from size to the Clone Formatting brush', await page2.evaluate(() => document.activeElement.dataset.item === 'formatPainter'));
await page2.keyboard.press('ArrowRight');
check('keyboard navigation moves from the brush to Clear Formatting', await page2.evaluate(() => document.activeElement.dataset.item === 'clearFormatting'));

const builtin=await page2.evaluate(()=>window.__firstDraft.styles.getManifest().styles);
// 3.11.0: Heading 1 to 3 are built in beside Body Text, drawn exactly as a
// heading with no style of its own always was.
// 1.0.0: Heading 4, Block Quote and Code Block too (tests/verify-built-in-styles.mjs).
check('empty portable folder has Body Text, Heading 1 to 4, Block Quote and Code Block',Object.keys(builtin).join()==='body,h1,h2,h3,h4,quote,codeBlock'&&builtin.body.name==='Body Text'
  &&[1,2,3,4].every(level=>builtin['h'+level].name==='Heading '+level&&builtin['h'+level].role==='h'+level)
  &&builtin.quote.name==='Block Quote'&&builtin.quote.role==='quote'&&builtin.codeBlock.name==='Code Block'&&builtin.codeBlock.role==='codeBlock');
check('the built-in headings keep the sizes headings always had',
  [builtin.h1.props.fontSizePt,builtin.h2.props.fontSizePt,builtin.h3.props.fontSizePt,builtin.h4.props.fontSizePt].join()==='24,19.2,16.2,14.16'
  &&[1,2,3,4].every(level=>builtin['h'+level].props.bold===true&&builtin['h'+level].props.spaceBeforeEm===0.6&&builtin['h'+level].props.spaceAfterEm===0.25),
  JSON.stringify([builtin.h1.props,builtin.h2.props,builtin.h3.props,builtin.h4.props]));
check('Body Text preserves its original size and spacing',builtin.body.props.fontSizePt===12&&builtin.body.props.spaceAfterEm===0.6);
await app2.evaluate(({ app }) => app.exit(0));

// 6. Dirty tracking → title bar '*'
await page.evaluate(() => window.__firstDraft.editor.setHTML('<p>x</p>', { resetHistory: true, emitInput: false }));
await page.click('.stilo-content');
await page.keyboard.type('dirty');
await page.waitForTimeout(400);
const title = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getTitle());
check('dirty mark in title', title.includes('*'), title);

// 7. Save-format round trip: wrap → unwrap preserves content
const roundTrip = await page.evaluate(() => {
  const { wrapDocument, unwrapDocument } = window.__firstDraft;
  const body = '<h4>Round trip</h4><p style="text-align:center">centered</p>';
  const file = wrapDocument(body, 'test');
  const back = unwrapDocument(file).replace(/\s+/g, ' ').trim();
  return { standalone: file.startsWith('<!DOCTYPE html>') && file.includes('<style>'), back };
});
check('saved file is standalone HTML with inlined CSS', roundTrip.standalone);
check('round trip preserves h4 + alignment', roundTrip.back.includes('<h4>Round trip</h4>') && roundTrip.back.includes('text-align:center'), roundTrip.back.slice(0, 200));

// 8. unwrap accepts a plain external HTML file
const external = await page.evaluate(() => window.__firstDraft.unwrapDocument('<html><head><title>t</title></head><body><p>external</p></body></html>'));
check('opens arbitrary .html (body extracted)', external.includes('<p>external</p>'), external.slice(0, 80));

// 9. PDF generation works with print CSS (main-process printToPDF)
const pdf = await app.evaluate(async ({ BrowserWindow }) => {
  const w = BrowserWindow.getAllWindows()[0];
  const buf = await w.webContents.printToPDF({ printBackground: true });
  return { len: buf.length, head: buf.subarray(0, 5).toString() };
});
check('printToPDF produces a PDF', pdf.head === '%PDF-' && pdf.len > 5000, JSON.stringify(pdf));

// 10. Offline: no network requests beyond file://
const externalReqs = requests.filter((u) => !u.startsWith('file://') && !u.startsWith('data:') && !u.startsWith('devtools://') && !u.startsWith('firstdraft-font://session/'));
check('fully offline (no external requests)', externalReqs.length === 0, JSON.stringify(externalReqs));

// Exercise the actual document-owned modal. Only the OS path chooser is stubbed.
const requestClose = () => app.evaluate(({ Menu, BrowserWindow }, id) =>
  Menu.getApplicationMenu().getMenuItemById('file-close-window').click({}, BrowserWindow.fromId(id)), firstId);
const prompt = page.locator('#fd-close-dialog');
await page.evaluate(async () => {
  window.__firstDraft.state.path = null;
  await window.firstDraft.setPath(null);
});
await requestClose();
await prompt.waitFor();
check('unsaved prompt names the draft and focuses Save', await prompt.locator('h2').textContent() === 'Save changes to Untitled?'
  && await page.evaluate(() => document.activeElement.dataset.choice === 'save'));
await page.keyboard.press('Tab');
check('Tab reaches Don’t save', await page.evaluate(() => document.activeElement.dataset.choice === 'discard'));
await page.keyboard.press('Tab');
check('Tab reaches Cancel', await page.evaluate(() => document.activeElement.dataset.choice === 'cancel'));
await page.keyboard.press('Escape');
await prompt.waitFor({ state: 'hidden' });
check('Escape keeps the original dirty window without adding another', await app.evaluate(({ BrowserWindow }, id) => BrowserWindow.getAllWindows().length === 1 && BrowserWindow.fromId(id)?.getTitle().includes('*'), firstId));
await requestClose();
await prompt.getByRole('button', { name: 'Cancel', exact: true }).click();
await prompt.waitFor({ state: 'hidden' });
check('Cancel returns to the original document', await page.evaluate(() => window.__firstDraft.state.dirty));
await app.evaluate(({ dialog }) => { dialog.showSaveDialog = async () => ({ canceled: true }); });
await requestClose();
await prompt.waitFor();
await page.keyboard.press('Enter');
await prompt.waitFor({ state: 'hidden' });
check('canceling Save As during close retains unsaved edits', await page.evaluate(() => window.__firstDraft.state.dirty) && app.windows().length === 1);

// A failed save explains the error in the owning window and permits retry.
await app.evaluate(({ dialog }, path) => { dialog.showSaveDialog = async () => ({ filePath: path, canceled: false }); }, join(portableDir, 'no-such-dir', 'draft.odt'));
await requestClose();
await prompt.getByRole('button', { name: 'Save', exact: true }).click();
const errorNotice = page.locator('#fd-notice');
await errorNotice.waitFor();
check('failed save uses a 1st Draft alert and preserves the dirty draft', await errorNotice.locator('h2').textContent() === 'Could not save the document'
  && await page.evaluate(() => window.__firstDraft.state.dirty));
await errorNotice.getByRole('button', { name: 'OK' }).click();

// Save on last-window Ctrl+W writes the file and leaves one new blank window.
const closePath = join(portableDir, 'close-save.odt');
await app.evaluate(({ dialog }, path) => {
  dialog.showSaveDialog = async (_owner, options) => {
    globalThis.closeSaveOptions = options;
    return { filePath: path, canceled: false };
  };
}, closePath);
const blankEvent = app.waitForEvent('window');
await app.evaluate(({ Menu, BrowserWindow }, id) => Menu.getApplicationMenu().getMenuItemById('file-close-window').click({}, BrowserWindow.fromId(id)), firstId);
await prompt.getByRole('button', { name: 'Save', exact: true }).click().catch(error => {
  if (!page.isClosed() || !String(error).includes('has been closed')) throw error;
});
const blank = await blankEvent;
await blank.waitForSelector('[data-item="fontFamily"]');
check('save-on-close writes the document', strFromU8(unzipSync(readFileSync(closePath))['content.xml']).includes('dirty'));
check('Save from the unsaved-changes prompt also defaults to ODT',
  await app.evaluate(() => globalThis.closeSaveOptions.defaultPath === 'Untitled.odt' &&
    globalThis.closeSaveOptions.filters[0].extensions[0] === 'odt'));
check('Close Window on last leaves one fresh blank editor', app.windows().length === 1 && await blank.evaluate(() => !window.__firstDraft.state.dirty && !window.__firstDraft.state.path && !window.__firstDraft.editor.getText().trim()));
const quitEvent = app.waitForEvent('close');
await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close()).catch(() => {});
await quitEvent;
check('title-bar close on last window exits', true);

console.log(`\n${passed} passed, ${failed} failed`);
writeFileSync(join(tmpdir(), 'firstdraft-verify-result.json'), JSON.stringify({ passed, failed }));
process.exit(failed ? 1 : 0);

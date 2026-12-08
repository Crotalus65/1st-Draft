// 3.7.0: Styles → Customize Toolbar…. The toolbar is built from a saved
// list of commands; the dialog adds, removes, orders and separates them with
// a live preview, Cancel puts the old toolbar back, every window follows,
// and .1stM files carry a toolbar from one copy of 1st Draft to another.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron } from 'playwright-core';
import { DEFAULT_TOOLBAR, COMMAND_GROUPS, layoutGroups, readToolbarFile } from '../src/commands.js';

const profile = mkdtempSync(join(tmpdir(), 'fd-customize-'));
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
  await page.locator('#toolbar [data-item=bold], #toolbar [data-item=find]').first().waitFor({ state: 'attached' });
  await page.waitForFunction(() => window.__firstDraft?.sidePanel);
  return page;
}
async function menu(app, page, command) {
  const id = await (await app.browserWindow(page)).evaluate(win => win.id);
  await app.evaluate(({ BrowserWindow, Menu }, { command, id }) => {
    const win = BrowserWindow.fromId(id);
    win.focus();
    Menu.getApplicationMenu().getMenuItemById(command).click({}, win);
  }, { command, id });
}
const KNOWN = new Set(COMMAND_GROUPS.flatMap(group => group.commands.map(command => command.id)));
// The toolbar's shown groups, as command ids.
const shown = page => page.evaluate(known => [...document.querySelectorAll('#toolbar > .stilo-toolbar > .stilo-toolbar__group:not(.fd-service)')]
  .map(group => [...new Set([...group.querySelectorAll('[data-item]')].map(item => item.dataset.item))].filter(id => known.includes(id)))
  .filter(group => group.length), [...KNOWN]);
const rows = page => page.evaluate(() => [...document.querySelectorAll('#fd-cz-toolbar [data-index]')].map(row => row.dataset.id || '|'));
const free = page => page.evaluate(() => [...document.querySelectorAll('#fd-cz-available [data-id]')].map(row => row.dataset.id));
const saved = () => JSON.parse(readFileSync(join(profile, 'Data', 'toolbar.json'), 'utf8')).toolbarItems;
const settle = page => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
async function open(app, page) {
  await menu(app, page, 'styles-customize-toolbar');
  await page.locator('#fd-toolbar-customizer[open]').waitFor();
}
const closed = page => page.locator('#fd-toolbar-customizer').waitFor({ state: 'detached' });
const pickFree = (page, id) => page.locator(`#fd-cz-available [data-id="${id}"]`).dispatchEvent('mousedown');
const pickRow = (page, index) => page.locator(`#fd-cz-toolbar [data-index="${index}"]`).dispatchEvent('mousedown');
async function addAfter(page, index, id) {
  await pickRow(page, index);
  await pickFree(page, id);
  await page.locator('#fd-cz-add').click();
}
const noSideways = page => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth
  && document.body.scrollWidth <= document.body.clientWidth);
async function typeParagraph(page) {
  await page.evaluate(() => {
    const { editor } = window.__firstDraft;
    editor.setHTML('<p>One two three four five.</p>', { resetHistory: true });
    editor.commands.select(3, 3); editor.focus();
  });
}

let app = await launch();
try {
  let page = await ready(await app.firstWindow());

  // ------------------------------------------- 1. the standard toolbar --
  const preset = JSON.parse(readFileSync(new URL('./default-toolbar.1stM', import.meta.url), 'utf8')).items;
  const standard = layoutGroups(preset);
  check('A fresh profile starts with the 3.7.5 preset, including its group boundaries', JSON.stringify(await shown(page)) === JSON.stringify(standard), JSON.stringify(await shown(page)));
  check('Every command has a Fluent icon or a menu box', COMMAND_GROUPS.every(group => group.commands.every(c => c.kind === 'menu' || c.glyph)));
  check('Alignment comes as a menu and as four buttons', ['textAlign', 'align-left', 'align-center', 'align-right', 'align-justify'].every(id => KNOWN.has(id)));
  check('Line spacing comes as a menu and as two buttons', ['lineHeight', 'lineHeightLess', 'lineHeightMore'].every(id => KNOWN.has(id)));
  check('Change Case and Smart Typography stay in the menus', ![...KNOWN].some(id => /case|smart/i.test(id)));

  // 3.7.2: the font box names the font in use, from the style or the text.
  await page.evaluate(json => window.__firstDraft.styles.importStyles(json), readFileSync('Styles/Academic.1stS', 'utf8'));
  await page.evaluate(() => { const ed = window.__firstDraft.editor; ed.setHTML('<p>Plain body text.</p><p>Other <span style="font-family: Courier New">mono</span></p>'); ed.commands.select(3); ed.focus(); });
  await settle(page);
  const fontLabel = () => page.evaluate(() => document.querySelector('#toolbar [data-item="fontFamily"] .stilo-dropdown__value')?.textContent);
  check('The font box names the style\'s font', await fontLabel() === 'Serif', await fontLabel());
  await page.evaluate(() => { const ed = window.__firstDraft.editor; ed.commands.select(26); ed.focus(); });
  await settle(page);
  check('And a font applied to the text', await fontLabel() === 'Courier New', await fontLabel());
  await page.locator('#toolbar [data-item="heading"]:visible').click();
  await settle(page);
  check('The style menu draws each name in its own font', await page.evaluate(() => {
    const options = [...document.querySelectorAll('#toolbar .stilo-dropdown__menu:not([hidden]) .stilo-dropdown__option')];
    const font = name => { const o = options.find(o => o.textContent.trim() === name); return getComputedStyle(o.querySelector('[style*=font]') || o.querySelector('*') || o).fontFamily; };
    return /serif/.test(font('Body Text')) && !/sans/.test(font('Body Text')) && /sans-serif/.test(font('Heading 1'));
  }));
  await page.keyboard.press('Escape');
  await page.evaluate(() => { const fd = window.__firstDraft; fd.styles.resetManifest(); fd.styles.applyStyles(); fd.rebuildToolbar(); });

  // ------------------------------------------------------ 2. the dialog --
  await open(app, page);
  check('The dialog lists the toolbar in order, with its separators', JSON.stringify(await rows(page)) === JSON.stringify(DEFAULT_TOOLBAR));
  const left = await free(page);
  check('Available commands are only those not on the toolbar', left.length === KNOWN.size - DEFAULT_TOOLBAR.filter(id => id !== '|').length
    && left.every(id => !DEFAULT_TOOLBAR.includes(id)), String(left.length));
  const groupNames = await page.evaluate(() => [...document.querySelectorAll('#fd-cz-available .fd-cz-group')].map(g => g.textContent).join(','));
  // 3.11.0: Dark Mode and Settings left File for a group of their own.
  check('They are in the Control Panel groups, then Program', groupNames === 'File,Edit,Text,Insert,Paragraph,Program', groupNames);
  check('Program holds Dark Mode and Settings', await page.evaluate(() => {
    const groups = [...document.querySelectorAll('#fd-cz-available .fd-cz-group')];
    const program = groups.find(group => group.textContent === 'Program');
    const ids = [];
    for (let node = program.nextElementSibling; node && !node.classList.contains('fd-cz-group'); node = node.nextElementSibling) ids.push(node.dataset.id);
    return ids.join();
  }) === 'darkMode,settings');
  check('Style, Font and Font size show a menu box', await page.locator('#fd-cz-toolbar [data-id=heading] .fd-cz-menu').count() === 1
    && await page.locator('#fd-cz-toolbar [data-id=fontSize] .fd-cz-menu').count() === 1);
  check('Menus with an icon show the icon and a ▾', await page.locator('#fd-cz-toolbar [data-id=textAlign] .fd-cz-picture svg').count() === 1
    && await page.locator('#fd-cz-toolbar [data-id=textAlign] .fd-cz-drop').textContent() === '▾');
  const box = await page.evaluate(() => {
    const dialog = document.getElementById('fd-toolbar-customizer').getBoundingClientRect();
    return { top: dialog.top, bar: document.getElementById('toolbar').getBoundingClientRect().bottom };
  });
  check('The dialog sits below the toolbar so the preview shows', box.top >= box.bar, JSON.stringify(box));
  check('Reset is off while the toolbar is standard', await page.locator('#fd-cz-reset').isDisabled());

  // Add Center after Style; the toolbar previews the change.
  await addAfter(page, 0, 'align-center');
  check('An added command follows the chosen row', (await rows(page))[1] === 'align-center');
  check('It is no longer offered on the left', !(await free(page)).includes('align-center'));
  check('The toolbar shows it at once', (await shown(page))[0].includes('align-center'), JSON.stringify(await shown(page)));
  await page.locator('#fd-cz-cancel').click();
  await closed(page);
  check('Cancel puts the old toolbar back', JSON.stringify(await shown(page)) === JSON.stringify(standard));
  check('Nothing is saved', !existsSync(join(profile, 'Data', 'toolbar.json')) || saved() == null);

  // Escape also cancels.
  await open(app, page);
  await addAfter(page, 0, 'undo');
  await page.keyboard.press('Escape');
  await closed(page);
  check('Escape cancels too', JSON.stringify(await shown(page)) === JSON.stringify(standard));

  // 3.10.0: the Control Panel has no Format group. Taken off the toolbar,
  // Font and Font size are offered at the head of Text and Style at the head
  // of Paragraph, where the panel has its own menus for them.
  await open(app, page);
  for (const id of ['heading', 'fontFamily', 'fontSize']) {
    await pickRow(page, (await rows(page)).indexOf(id));
    await page.locator('#fd-cz-remove').click();
  }
  const offered = await page.evaluate(() => [...document.querySelectorAll('#fd-cz-available [role=group]')].map(box =>
    [box.querySelector('.fd-cz-group').textContent, [...box.querySelectorAll('[data-id]')].map(row => row.dataset.id)]));
  check('Off the toolbar, Font and Font size head Text and Style heads Paragraph', offered.map(([name]) => name).join() === 'File,Edit,Text,Insert,Paragraph,Program'
    && offered[2][1].slice(0, 2).join() === 'fontFamily,fontSize' && offered[4][1][0] === 'heading', JSON.stringify(offered));
  await page.locator('#fd-cz-cancel').click();
  await closed(page);
  check('and Cancel puts them back', JSON.stringify(await shown(page)) === JSON.stringify(standard));

  // ------------------------------------------- 3. a toolbar of one's own --
  await open(app, page);
  await pickRow(page, (await rows(page)).indexOf('find'));
  await page.locator('#fd-cz-remove').click();
  check('Remove takes Find off the toolbar', !(await rows(page)).includes('find') && (await free(page)).includes('find'));
  const trailing = (await rows(page)).length - 1;
  check('The trailing separator is no longer drawn', await page.locator(`#fd-cz-toolbar [data-index="${trailing}"].fd-cz-idle`).count() === 1);
  await pickRow(page, trailing);
  await page.locator('#fd-cz-remove').click();
  check('Separators are removed like commands', (await rows(page)).at(-1) === 'characters');
  // Add Undo and Redo after Style, then a separator.
  await pickRow(page, 0);
  await pickFree(page, 'undo');
  await page.locator('#fd-cz-add').click();
  check('The next command is offered after an add', await page.evaluate(() =>
    document.querySelector('#fd-cz-available [aria-selected=true]')?.dataset.id) === 'redo');
  await page.locator('#fd-cz-add').click();
  check('Repeated adds keep their order', JSON.stringify((await rows(page)).slice(1, 3)) === '["undo","redo"]', JSON.stringify(await rows(page)));
  await page.locator('#fd-cz-separator').click();
  check('Add separator puts one after the chosen row', (await rows(page))[3] === '|');
  // Move undo/redo/separator to the very top.
  await pickRow(page, 0);
  await page.locator('#fd-cz-down').click();
  await page.locator('#fd-cz-down').click();
  await page.locator('#fd-cz-down').click();
  check('Move down moves a command', JSON.stringify((await rows(page)).slice(0, 4)) === '["undo","redo","|","heading"]', JSON.stringify(await rows(page)));
  check('Move up is offered, Move down too', !(await page.locator('#fd-cz-up').isDisabled()));
  // The four alignment buttons and both spacing buttons after Line spacing.
  let at = (await rows(page)).indexOf('lineHeight');
  for (const id of ['align-left', 'align-center', 'align-right', 'align-justify', 'lineHeightLess', 'lineHeightMore'])
    await addAfter(page, at++, id);
  // Keyboard: Ctrl+Up moves, Delete removes, Enter adds.
  await pickRow(page, (await rows(page)).indexOf('characters'));
  await page.locator('#fd-cz-toolbar').focus();
  await page.keyboard.press('Control+ArrowUp');
  check('Ctrl+Up moves a command up', (await rows(page)).at(-2) === 'characters');
  await page.keyboard.press('Delete');
  check('Delete removes it', !(await rows(page)).includes('characters'));
  await page.locator('#fd-cz-available').focus();
  await pickFree(page, 'characters');
  await page.keyboard.press('Enter');
  check('Enter adds it back', (await rows(page)).includes('characters'));
  // Double-click moves across too.
  await page.locator('#fd-cz-available [data-id="strike"]').dblclick();
  check('Double-click adds', (await rows(page)).includes('strike'));
  await page.locator(`#fd-cz-toolbar [data-id="strike"]`).dblclick();
  check('Double-click removes', !(await rows(page)).includes('strike'));
  check('Reset is offered now', !(await page.locator('#fd-cz-reset').isDisabled()));
  const mine = await rows(page);
  await page.locator('#fd-cz-ok').click();
  await closed(page);
  await settle(page);
  check('OK keeps the toolbar', JSON.stringify((await shown(page)).flat()) === JSON.stringify(mine.filter(id => id !== '|')),
    JSON.stringify(await shown(page)));
  check('It is saved in Data/toolbar.json', JSON.stringify(saved()) === JSON.stringify(mine));
  check('Each command is on the toolbar once', await page.evaluate(() =>
    document.querySelectorAll('#toolbar > .stilo-toolbar [data-item="undo"]').length) === 1);

  // --------------------------------------------- 4. the buttons all work --
  await typeParagraph(page);
  await page.locator('#toolbar [data-item="align-center"]').click();
  check('Center centers the paragraph', await page.evaluate(() =>
    window.__firstDraft.editor.state.doc.firstChild.attrs.textAlign) === 'center');
  check('The cursor stays in the text', await page.evaluate(() => document.activeElement.closest('#editor') !== null));
  await settle(page);
  check('Center shows as on', await page.locator('#toolbar [data-item="align-center"]').getAttribute('aria-pressed') === 'true');
  await page.locator('#toolbar [data-item="align-justify"]').click();
  check('Justify justifies it', await page.evaluate(() => window.__firstDraft.editor.state.doc.firstChild.attrs.textAlign) === 'justify');
  const spacing = () => page.evaluate(() => window.__firstDraft.editor.state.doc.firstChild.attrs.lineHeight);
  const before = await spacing();
  await page.locator('#toolbar [data-item="lineHeightMore"]').click();
  const more = await spacing();
  check('More line spacing opens the paragraph up', more !== before && Number(more) > 1, `${before} → ${more}`);
  await page.locator('#toolbar [data-item="lineHeightLess"]').click();
  check('Less line spacing closes it again', Number(await spacing()) < Number(more), String(await spacing()));
  const attrs = () => page.evaluate(() => JSON.stringify(window.__firstDraft.editor.state.doc.firstChild.attrs));
  const done = await attrs();
  await page.locator('#toolbar [data-item="undo"]').click();
  const undone = await attrs();
  check('Undo on the toolbar undoes', undone !== done, undone);
  await page.locator('#toolbar [data-item="redo"]').click();
  check('Redo on the toolbar redoes', await attrs() === done, await attrs());
  check('The alignment menu still works beside the buttons', await page.locator('#toolbar [data-item="textAlign"]').count() === 1);
  // Find, Link and Image work without their buttons.
  await page.evaluate(() => window.__firstDraft.editor.focus());
  await page.keyboard.press('Control+f');
  check('Ctrl+F opens the find bar with Find off the toolbar', await page.locator('#toolbar .stilo-find-bar__input--find').isVisible());
  check('No Find button shows', !(await page.locator('#toolbar [data-item="find"]').isVisible()));
  await page.keyboard.press('Escape');

  // ----------------------------------------------- 5. every window agrees --
  const next = app.waitForEvent('window');
  await menu(app, page, 'file-new');
  const second = await ready(await next);
  check('A new window opens with the same toolbar', JSON.stringify(await shown(second)) === JSON.stringify(await shown(page)));
  await open(app, second);
  await pickRow(second, (await rows(second)).indexOf('bold'));
  await second.locator('#fd-cz-remove').click();
  await second.locator('#fd-cz-ok').click();
  await closed(second);
  await page.waitForFunction(() => !document.querySelector('#toolbar > .stilo-toolbar [data-item="bold"]'));
  check('A change in one window shows in the others', true);
  await second.close();

  // --------------------------------------------------- 6. .1stM files --
  const file = join(profile, 'Mine.1stM');
  await app.evaluate(({ dialog }, file) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: file });
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] });
  }, file);
  await open(app, page);
  await page.locator('#fd-cz-save').click();
  await page.locator('#fd-cz-status', { hasText: 'Saved Mine.1stM' }).waitFor();
  const written = JSON.parse(readFileSync(file, 'utf8'));
  check('Save As writes a 1st Draft toolbar file', written.format === '1st Draft toolbar' && written.version === 1
    && JSON.stringify(written.items) === JSON.stringify(saved()));
  check('Saving goes to the Toolbars folder by default', await app.evaluate(async ({ dialog }) => typeof dialog.showSaveDialog === 'function') && existsSync(join(profile, 'Toolbars')));
  writeFileSync(file, JSON.stringify({ format: '1st Draft toolbar', version: 1, items: ['bold', 'wordArt', '|', 'italic', 'bold', '|', '|', 'table'] }));
  await page.locator('#fd-cz-load').click();
  await page.locator('#fd-cz-status', { hasText: 'Loaded Mine.1stM' }).waitFor();
  check('Load reads the file, skips unknown commands and repeats', JSON.stringify(await rows(page)) === '["bold","|","italic","|","table"]', JSON.stringify(await rows(page)));
  check('It says what it skipped', /1 command this version does not know was left out/.test(await page.locator('#fd-cz-status').textContent()));
  check('The loaded toolbar shows at once', JSON.stringify(await shown(page)) === '[["bold"],["italic"],["table"]]', JSON.stringify(await shown(page)));
  writeFileSync(file, '{"styles": {}}');
  await page.locator('#fd-cz-load').click();
  await page.locator('#fd-cz-status', { hasText: 'not a 1st Draft toolbar' }).waitFor();
  check('Another kind of file is refused and the list stays', JSON.stringify(await rows(page)) === '["bold","|","italic","|","table"]');
  check('readToolbarFile skips what it does not know', readToolbarFile('{"format":"1st Draft toolbar","items":["x","bold"]}').skipped === 1);
  await page.locator('#fd-cz-reset').click();
  check('Reset brings back the exact preset including separators', JSON.stringify(await rows(page)) === JSON.stringify(preset));
  await page.locator('#fd-cz-ok').click();
  await closed(page);
  check('The standard toolbar is saved as no customization', saved() === null);
  check('And shows', JSON.stringify(await shown(page)) === JSON.stringify(standard));

  // ------------------------------------------------- 7. a wide toolbar --
  await open(app, page);
  for (const id of await free(page)) { await pickFree(page, id); await page.locator('#fd-cz-add').click(); }
  check('Every command can be on the toolbar', (await free(page)).length === 0
    && await page.locator('#fd-cz-available .fd-cz-empty').isVisible());
  const wrap = await page.evaluate(() => {
    const bar = document.querySelector('#toolbar > .stilo-toolbar'), buttons = [...bar.querySelectorAll('[data-item]')];
    return { rows: new Set(buttons.map(b => Math.round(b.getBoundingClientRect().top))).size,
      width: buttons.every(b => b.getBoundingClientRect().right <= innerWidth || !b.getClientRects().length),
      sizes: [bar.scrollWidth, bar.clientWidth, innerWidth, Math.max(...buttons.map(b => b.getBoundingClientRect().right))] };
  });
  check('A toolbar wider than the window wraps', wrap.rows > 1 && wrap.width, JSON.stringify(wrap));
  check('The window does not scroll sideways', await noSideways(page));
  const fits = await page.evaluate(() => {
    const dialog = document.getElementById('fd-toolbar-customizer').getBoundingClientRect();
    return dialog.top >= document.getElementById('toolbar').getBoundingClientRect().bottom && dialog.bottom <= innerHeight;
  });
  check('The dialog still fits below the taller toolbar', fits);
  await page.locator('#fd-cz-ok').click();
  await closed(page);
  await page.screenshot({ path: join(profile, 'wide-toolbar.png') });

  // ---------------------------------------- 8. toolbar at the bottom, or off --
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('toolbar:layout', { visible: true, place: 'bottom' }));
  await page.waitForFunction(() => document.body.dataset.toolbarPlace === 'bottom');
  await open(app, page);
  const above = await page.evaluate(() => document.getElementById('fd-toolbar-customizer').getBoundingClientRect().bottom
    <= document.getElementById('toolbar').getBoundingClientRect().top + 0.5);
  check('With the toolbar at the bottom the dialog sits above it', above);
  await page.locator('#fd-cz-cancel').click();
  await closed(page);
  // Every menu on a bottom toolbar opens upward, and none moves the window.
  await page.evaluate(json => window.__firstDraft.styles.importStyles(json), readFileSync('Styles/Academic.1stS', 'utf8'));
  await page.evaluate(() => { const ed = window.__firstDraft.editor; ed.setHTML('<p>Text.</p>'.repeat(150)); ed.commands.select(ed.state.doc.content.size - 2); ed.focus(); });
  const upward = [];
  for (const id of ['heading', 'fontFamily', 'fontSize', 'textColor', 'highlight', 'textAlign', 'lineHeight', 'table', 'characters']) {
    const trigger = page.locator(`#toolbar > .stilo-toolbar [data-item="${id}"]:visible`).last();
    if (!(await trigger.count())) continue;
    await trigger.click();
    await page.waitForTimeout(250);
    upward.push(await page.evaluate(id => {
      const bar = document.getElementById('toolbar').getBoundingClientRect();
      const pops = [...document.querySelectorAll('#toolbar .stilo-popover:not([hidden])')].filter(p => !p.closest('.stilo-find-bar'));
      const ok = pops.every(p => { const b = p.getBoundingClientRect(); return b.bottom <= bar.top + 1 && b.top >= 0; });
      return { id, open: pops.length, ok, still: document.documentElement.scrollTop === 0 && document.body.scrollTop === 0 };
    }, id));
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
  }
  check('Every toolbar menu opens upward from a bottom toolbar', upward.every(u => u.ok && u.still) && upward.filter(u => u.open).length >= 7, JSON.stringify(upward));
  // Even one that Stilo places downward is moved above the toolbar.
  await page.locator('#toolbar > .stilo-toolbar [data-item="heading"]:visible').click();
  await page.waitForTimeout(250);
  await page.evaluate(() => { const p = document.querySelector('#toolbar .stilo-dropdown__menu:not([hidden])'); p.style.top = '40px'; });
  await page.waitForTimeout(250);
  check('A menu placed downward is put back above the toolbar', await page.evaluate(() => {
    const p = document.querySelector('#toolbar .stilo-dropdown__menu:not([hidden])').getBoundingClientRect();
    return p.bottom <= document.getElementById('toolbar').getBoundingClientRect().top + 1;
  }));
  await page.evaluate(() => { document.documentElement.scrollTop = 200; document.body.scrollTop = 200; });
  check('The window itself cannot be scrolled', await page.evaluate(() => document.documentElement.scrollTop === 0 && document.body.scrollTop === 0));
  await page.keyboard.press('Escape');
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('toolbar:layout', { visible: false, place: 'top' }));
  await page.waitForFunction(() => document.getElementById('toolbar').classList.contains('fd-toolbar-hidden'));
  await open(app, page);
  check('With the toolbar Off it shows while the dialog is open', !(await page.evaluate(() =>
    document.getElementById('toolbar').classList.contains('fd-toolbar-hidden'))));
  await pickRow(page, 0);
  await page.locator('#fd-cz-remove').click();
  await page.locator('#fd-cz-ok').click();
  await closed(page);
  check('And goes away again after', await page.evaluate(() => document.getElementById('toolbar').classList.contains('fd-toolbar-hidden')));
  const kept = saved();
  check('The change was kept', Array.isArray(kept) && kept[0] === 'fontFamily', JSON.stringify(kept?.slice(0, 3)));
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('toolbar:layout', { visible: true, place: 'top' }));

  // From Settings as well.
  await menu(app, page, 'file-settings');
  await page.locator('#fd-settings[open]').waitFor();
  // 3.11.0: the toolbar's settings are on the Appearance page.
  await page.locator('#fd-settings [role=tab][data-tab=appearance]').click();
  await page.locator('#fd-customize-toolbar').click();
  await page.locator('#fd-toolbar-customizer[open]').waitFor();
  check('Settings → Appearance → Toolbar opens the customizer', true);
  await page.keyboard.press('Escape');
  await closed(page);
  check('Escape closes only the customizer', await page.locator('#fd-settings[open]').isVisible());
  await page.locator('#fd-settings [data-cancel]').click();

  // ------------------------------------------- 9. light and dark looks --
  await page.emulateMedia({ colorScheme: null });
  await open(app, page);
  await page.screenshot({ path: join(profile, 'customizer-light.png') });
  await menu(app, page, 'styles-dark-mode');
  await page.waitForFunction(() => matchMedia('(prefers-color-scheme: dark)').matches);
  await settle(page);
  await page.screenshot({ path: join(profile, 'customizer-dark.png') });
  const contrast = await page.evaluate(() => {
    const row = document.querySelector('#fd-cz-toolbar [data-id]'), list = document.getElementById('fd-cz-toolbar');
    return [getComputedStyle(row).color, getComputedStyle(list).backgroundColor];
  });
  check('Dark Mode draws the lists dark with light text', /rgb\((\d+)/.exec(contrast[1])[1] < 90 && /rgb\((\d+)/.exec(contrast[0])[1] > 160, JSON.stringify(contrast));
  await page.keyboard.press('Escape');
  await closed(page);
  await menu(app, page, 'styles-dark-mode');
  console.log('Screenshots in ' + profile);
} finally {
  await app.evaluate(({ app }) => app.exit(0)).catch(() => {});
}

// --------------------------------------------------- 10. after a restart --
app = await launch();
try {
  const page = await ready(await app.firstWindow());
  check('The customized toolbar comes back after a restart',
    JSON.stringify((await shown(page)).flat()) === JSON.stringify(saved().filter(id => id !== '|')));
} finally {
  await app.evaluate(({ app }) => app.exit(0)).catch(() => {});
}
check('No page errors', errors.length === 0, errors.join('\n'));
console.log(`${checks} checks passed.`);

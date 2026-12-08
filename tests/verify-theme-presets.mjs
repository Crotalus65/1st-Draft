// Load the release themes in a real editor, using the portable launcher's
// directory convention. Only the native system file pickers are substituted.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {basename, dirname, join, resolve} from 'node:path';
import {_electron} from 'playwright-core';
import catalog from '../shared/theme.js';

const root = mkdtempSync(join(tmpdir(), '1st Draft portable '));
const out = resolve(process.env.FD_TEST_OUTPUT || join(root, 'checks'));
const themes = join(root, 'Themes');
const styles = join(root, 'Styles');
mkdirSync(out, {recursive:true});
cpSync(new URL('../Themes/', import.meta.url), themes, {recursive:true});
const app = await _electron.launch({
  args:[resolve(process.env.FD_TEST_ENTRY || '.'), '--no-sandbox', '--disable-gpu'],
  env:{...process.env, FD_PORTABLE_DIR:'', PORTABLE_EXECUTABLE_DIR:root},
});
const readJson = file => JSON.parse(readFileSync(file, 'utf8'));
const keys = Object.values(catalog.groups).flat().map(([key]) => key).sort();
const errors = [];

async function menu(id) {
  await app.evaluate(({Menu, BrowserWindow}, id) => {
    const win = BrowserWindow.getAllWindows()[0];
    win.focus();
    Menu.getApplicationMenu().getMenuItemById(id).click({}, win);
  }, id);
}

async function picker(open, file, type) {
  const ext = type === 'theme' ? '1stT' : '1stS';
  const directory = type === 'theme' ? themes : styles;
  await app.evaluate(({dialog}, {open, file, ext, directory}) => {
    const method = open ? 'showOpenDialog' : 'showSaveDialog';
    const original = dialog[method];
    dialog[method] = async (owner, options) => {
      dialog[method] = original;
      if (!owner || owner.isDestroyed()) throw Error('Missing document owner');
      const initial = open ? options.defaultPath : options.defaultPath.replace(/[/\\][^/\\]+$/, '');
      if (initial !== directory) throw Error('Unexpected starting folder ' + initial);
      const extensions = options.filters.map(f => f.extensions.join(',')).join('|');
      if (extensions !== (open ? ext + '|json' : ext)) throw Error('Unexpected preset filters ' + extensions);
      if (!open && !options.defaultPath.endsWith('.' + ext)) throw Error('Wrong suggested filename');
      return open ? {canceled:false, filePaths:[file]} : {canceled:false, filePath:file};
    };
  }, {open, file, ext, directory});
}

function compareSheets(bytes, id) {
  const pdfFile = join(out, id + '.pdf');
  writeFileSync(pdfFile, Buffer.from(bytes, 'base64'));
  const image = execFileSync('pdftoppm', ['-r', '72', pdfFile], {maxBuffer:16 * 1024 * 1024});
  return createHash('sha256').update(image).digest('hex');
}

try {
  const page = await app.firstWindow();
  page.setDefaultTimeout(8000);
  page.on('pageerror', error => errors.push(String(error)));
  await page.emulateMedia({colorScheme:null});
  await page.locator('#toolbar [data-item=bold]').waitFor();
  const menus = await app.evaluate(({Menu}) => Object.fromEntries(Menu.getApplicationMenu().items.map(item =>
    [item.label, item.submenu.items.map(entry => entry.type === 'separator' ? '|' : entry.id || entry.label)])));
  assert.deepEqual(menus.File.slice(menus.File.indexOf('file-print'), menus.File.indexOf('file-exit')),
    ['file-print', '|', 'file-settings', '|', 'file-close-window']);
  assert.deepEqual(menus.Styles.slice(menus.Styles.indexOf('styles-icon-size'), menus.Styles.indexOf('styles-dark-mode')),
    ['styles-icon-size', '|', 'styles-theme']);
  // 3.11.0: About became Help, which ends with the version.
  assert.equal(menus.About, undefined);
  assert.deepEqual(menus.Help, ['help-guide', 'help-shortcuts', 'help-licenses', '|', 'help-version']);
  assert.equal(await app.evaluate(({Menu}) => Menu.getApplicationMenu().getMenuItemById('help-version').label),
    '1st Draft ' + JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8')).version);

  await menu('file-settings');
  const settings = page.locator('#fd-settings');
  for (const value of ['portable', 'restore']) assert.ok(await settings.locator('input[value="' + value + '"]').isChecked());
  for (const value of ['installed', 'new']) assert.ok(await settings.locator('input[value="' + value + '"]').isVisible());
  await settings.locator('[data-cancel]').click();
  console.log('PASS native menu order, dividers, Help version and initial File settings');

  await page.evaluate(() => window.__firstDraft.loadFileText(
    '<h1>Field notes</h1><p>The first <mark style="background-color:#ffe599">field notebook</mark> records the day’s observations.</p>' +
    '<blockquote><p>Look closely before drawing a conclusion.</p></blockquote>' +
    '<p>Compare the <a href="https://example.org/">catalogue entry</a> with the original sketch.</p>' +
    '<hr><ul><li><p>Record the date and place.</p></li></ul>', null));
  const html = () => page.evaluate(() => window.__firstDraft.wrapDocument(window.__firstDraft.editor.getHTML(), 'Field notes'));
  const initialHtml = await html();
  const dialog = page.locator('#fd-theme-editor');
  const find = page.locator('#toolbar .stilo-find-bar__input--find');
  const properties = [
    ['#editor > .ProseMirror','backgroundColor','paper'], ['#editor','backgroundColor','surround'],
    ['#editor p','color','ink'], ['#editor .ProseMirror','caretColor','caret'],
    ['#editor a','color','link'], ['#editor a','textDecorationColor','link-line'],
    ['#editor blockquote','borderLeftColor','quote'], ['#editor hr','borderTopColor','rule'],
    ['#toolbar .stilo-toolbar','backgroundColor','toolbar'], ['#statusbar','backgroundColor','status'],
    ['#statusbar','color','status-count'], ['#fd-zoom-reset','backgroundColor','zoom-fill'],
    ['#fd-zoom-reset','color','zoom-text'], ['#fd-comments','backgroundColor','comment-sidebar'],
    ['#fd-comment-bubble [data-done]','backgroundColor','comment-done'],
    ['#fd-settings','backgroundColor','dialog'], ['#fd-settings h2','color','dialog-title'],
    ['.stilo-search-match--current','backgroundColor','find-current'],
    ['.stilo-find-bar__input--find','backgroundColor','find-field'],
    ['.stilo-find-bar__input--find','color','find-text'],
  ];
  const print = () => app.evaluate(async ({BrowserWindow}) => (await BrowserWindow.getAllWindows()[0].webContents
    .printToPDF({preferCSSPageSize:true, printBackground:true})).toString('base64'));
  const printHash = compareSheets(await print(), 'before-search');
  for (const name of ['desert','ocean','neon','navy-blue','rich-crimson']) {
    const file = join(themes, name + '.1stT');
    const theme = readJson(file);
    await menu('styles-theme');
    await picker(true, file, 'theme');
    await dialog.locator('[data-load]').click();
    await dialog.getByText('Loaded ' + basename(file) + '. Choose OK to use it.').waitFor();
    const copy = join(themes, name + '.v2');
    await picker(false, copy, 'theme');
    await dialog.locator('[data-save]').click();
    await dialog.getByText('Saved both palettes to ' + basename(copy) + '.1stT.').waitFor();
    assert.deepEqual(readJson(copy + '.1stT'), theme);
    await dialog.locator('[data-apply]').click();
    await dialog.waitFor({state:'hidden'});
    assert.deepEqual((await page.evaluate(() => window.firstDraft.getPreferences())).theme, theme);
    assert.deepEqual(readJson(join(root, 'Data', 'theme.json')), theme);
    await menu('edit-find-replace');
    await find.fill('field');
    await page.locator('.stilo-find-bar__count').filter({hasText:'2'}).waitFor();
    await find.press('Enter');
    await page.locator('.stilo-search-match--current').first().waitFor();
    for (const mode of ['light','dark']) {
      const palette = theme.palettes[mode];
      assert.deepEqual(Object.keys(palette).sort(), keys);
      if (await page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches) !== (mode === 'dark'))
        await menu('styles-dark-mode');
      await page.waitForFunction(dark => matchMedia('(prefers-color-scheme: dark)').matches === dark, mode === 'dark');
      // Let the toolbar finish its short CSS color transitions after switching.
      await page.evaluate(async () => {
        await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
        await Promise.allSettled(document.getAnimations().filter(a => a instanceof CSSTransition).map(a => a.finished));
      });
      const mismatches = await page.evaluate(({palette, properties}) => {
        const probe = document.createElement('div');
        document.body.append(probe);
        const resolveColor = input => { probe.style.color = input; return getComputedStyle(probe).color; };
        const mismatches = [];
        const check = (name, actual, expected) => { if (actual !== expected) mismatches.push({name, actual, expected}); };
        for (const [key, value] of Object.entries(palette))
          check(key, resolveColor('var(--fd-c-' + key + ')'), resolveColor(value));
        for (const [selector, prop, key] of properties)
          check(selector + ' ' + prop, getComputedStyle(document.querySelector(selector))[prop], resolveColor(palette[key]));
        probe.remove();
        return mismatches;
      }, {palette, properties});
      assert.deepEqual(mismatches, [], name + ' ' + mode + ': ' + JSON.stringify(mismatches));
      assert.equal(await html(), initialHtml);
      assert.equal(await page.evaluate(() => window.__firstDraft.state.dirty), false);
      await page.screenshot({path:join(out, name + '-' + mode + '.png')});
      const currentHash = compareSheets(await print(), name + '-' + mode);
      assert.equal(currentHash, printHash, 'Printed manuscript changed under ' + name + ' ' + mode);
      console.log('PASS ' + name + ' ' + mode + ' — ' + keys.length + ' palette colors, editor controls, HTML and printed manuscript');
    }
    await find.press('Escape');
    await menu('styles-dark-mode');
  }

  const legacyTheme = join(themes, 'Old theme.json');
  cpSync(join(themes,'ocean.1stT'), legacyTheme);
  await picker(true, legacyTheme, 'theme');
  const reopened = await page.evaluate(() => window.firstDraft.loadTheme());
  assert.deepEqual(reopened.theme, readJson(legacyTheme));
  await picker(false, legacyTheme, 'theme');
  assert.equal((await page.evaluate(t => window.firstDraft.saveThemeFile(t), reopened.theme)).name, 'Old theme.1stT');
  assert.deepEqual(readJson(join(themes,'Old theme.1stT')), readJson(legacyTheme));

  const legacyStyles = join(styles, 'Old styles.json');
  mkdirSync(dirname(legacyStyles), {recursive:true});
  const savedStyles = {version:2, styles:{Body:{kind:'paragraph'}}};
  writeFileSync(legacyStyles, JSON.stringify(savedStyles));
  await picker(true, legacyStyles, 'styles');
  const old = await page.evaluate(() => window.firstDraft.stylesShowLoad());
  assert.deepEqual(JSON.parse(old.content), savedStyles);
  await picker(false, legacyStyles, 'styles');
  assert.equal((await page.evaluate(json => window.firstDraft.stylesShowSave(json), old.content)).path, join(styles,'Old styles.1stS'));
  assert.deepEqual(readJson(legacyStyles), savedStyles);
  const upper = join(styles, 'CASE.1STS');
  await picker(false, upper, 'styles');
  assert.equal((await page.evaluate(json => window.firstDraft.stylesShowSave(json), old.content)).path, upper);
  assert.ok(existsSync(upper));
  await picker(true, upper, 'styles');
  assert.deepEqual(JSON.parse((await page.evaluate(() => window.firstDraft.stylesShowLoad())).content), savedStyles);
  await picker(true, upper, 'theme');
  assert.match((await page.evaluate(() => window.firstDraft.loadTheme())).error, /Choose a \.1stT/);

  const copy = join(themes, 'Keep');
  writeFileSync(copy + '.1stT', 'existing file');
  await app.evaluate(({dialog}) => {
    const native = dialog.showMessageBox;
    dialog.showMessageBox = async (_owner, options) => {
      dialog.showMessageBox = native;
      if (options.message !== 'Replace Keep.1stT?' || options.cancelId !== 0) throw Error('Wrong target or default');
      return {response:0};
    };
  });
  await picker(false, copy, 'theme');
  assert.equal((await page.evaluate(t => window.firstDraft.saveThemeFile(t), reopened.theme)).canceled, true);
  assert.equal(readFileSync(copy + '.1stT','utf8'), 'existing file');
  assert.deepEqual(errors, []);
  console.log('PASS portable preset paths and filters, legacy imports, dotted and uppercase names, wrong type and overwrite cancellation');
} finally {
  await app.evaluate(({app}) => app.exit(0)).catch(() => {});
}

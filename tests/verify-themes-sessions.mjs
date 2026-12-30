// Exercise the actual menus and renderers. Native file pickers return temporary
// paths so their defaults can be inspected without writing to a real profile.
import assert from 'node:assert/strict';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync, copyFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve, dirname, basename} from 'node:path';
import {execFileSync} from 'node:child_process';
import {_electron} from 'playwright-core';
import catalog from '../shared/theme.js';

const out = resolve(process.env.FD_TEST_OUTPUT || mkdtempSync(join(tmpdir(),'fd-230-tests-')));
mkdirSync(out, {recursive:true});
const portable = mkdtempSync(join(tmpdir(),'fd-230-portable-'));
const themeFile = join(portable,'Themes','Paired.1stT');
const styleFile = join(portable,'Styles','Manuscript.1stS');
const odt = join(out,'Manuscript.odt');
const sessionPath = join(portable,'Data','session.json');
const manifest = () => JSON.parse(readFileSync(sessionPath,'utf8'));
const tmp = mkdtempSync(join(tmpdir(),'fd-session-entry-'));
const entry = resolve(process.env.FD_TEST_ENTRY || '.');
writeFileSync(join(tmp,'package.json'),JSON.stringify({name:'firstdraft-test', main:'test.cjs'}));
writeFileSync(join(tmp,'test.cjs'), `
  const {dialog} = require('electron');
  const original = dialog.showMessageBox;
  dialog.showMessageBox = (...args) => {
    if (args.at(-1).title === 'Recover unsaved work') {
      require('node:fs').writeFileSync(process.env.FD_RECOVERY_SEEN, 'asked');
      return Promise.resolve({response:Number(process.env.FD_RECOVERY_CHOICE)});
    }
    return original(...args);
  };
  require(${JSON.stringify(entry)});
`);
const errors = [];
let app;
async function ready(page) {
  page.on('pageerror', error => errors.push(error.message));
  await page.emulateMedia({colorScheme:null});
  await page.locator('#toolbar [data-item=bold]').waitFor();
  return page;
}
async function launch(choice = 0, file) {
  const args = [tmp, '--no-sandbox','--disable-gpu'];
  if (file) args.push(file);
  app = await _electron.launch({args,env:{...process.env,FD_PORTABLE_DIR:portable,
    FD_RECOVERY_SEEN:join(out,'asked-' + choice),FD_RECOVERY_CHOICE:String(choice)}});
  return ready(await app.firstWindow());
}
async function kill() {
  if (app) await app.evaluate(({app}) => app.exit(0)).catch(() => {});
}
async function menu(page,id) {
  const win = await app.browserWindow(page);
  const wid = await win.evaluate(w => w.id);
  await win.dispose();
  await app.evaluate(({Menu,BrowserWindow}, [wid,id]) => {
    const w = BrowserWindow.fromId(wid); w.focus();
    Menu.getApplicationMenu().getMenuItemById(id).click({},w);
  }, [wid,id]);
}
async function pick(which, file, expectedDir) {
  await app.evaluate(({dialog}, {which,file,expectedDir}) => {
    const original = dialog[which];
    dialog[which] = async (_window, options) => {
      dialog[which] = original;
      const actual = which === 'showOpenDialog' ? options.defaultPath : options.defaultPath?.replace(/[\\/][^\\/]+$/, '');
      if (expectedDir && actual !== expectedDir) throw Error('Unexpected initial directory: ' + actual);
      if (expectedDir) {
        const extension = /(?:^|[\/\\])Themes$/.test(expectedDir) ? '1stT' : '1stS';
        const expected = which === 'showOpenDialog' ? [[extension],['json']] : [[extension]];
        if (JSON.stringify(options.filters.map(f => f.extensions)) !== JSON.stringify(expected))
          throw Error('Unexpected preset filters: ' + JSON.stringify(options.filters));
        if (which === 'showSaveDialog' && !options.defaultPath.endsWith('.' + extension))
          throw Error('Unexpected suggested filename: ' + options.defaultPath);
      }
      return which === 'showOpenDialog' ? {canceled:false,filePaths:[file]} : {canceled:false,filePath:file};
    };
  },{which,file,expectedDir});
}
async function waitFor(test, name = 'condition') {
  for (let i=0;i<200;i++) { if (await test()) return; await new Promise(resolve=>setTimeout(resolve,50)); }
  throw Error('Timed out waiting for ' + name);
}
async function fresh(page) {
  const event = app.waitForEvent('window'); await menu(page,'file-new'); return ready(await event);
}
const css = (page, selector, prop, pseudo) => page.locator(selector).first().evaluate((el,[prop,pseudo]) => getComputedStyle(el,pseudo)[prop],[prop,pseudo]);
const colors = page => page.locator('#fd-theme-editor');
async function setColor(page, key, value) {
  const dlg = colors(page);
  const group = Object.entries(catalog.groups).find(([,rows]) => rows.some(row => row[0] === key))[0];
  await dlg.getByRole('combobox').selectOption(group);
  await dlg.locator('input[data-key="' + key + '"]').fill(value);
}
async function settings(page, value) {
  await menu(page,'file-settings');
  const dlg = page.locator('#fd-settings');
  await dlg.locator('input[value="' + value + '"]').check();
  await dlg.locator('[data-apply]').click();
  await dlg.waitFor({state:'hidden'});
}
async function fontNames(page) {
  await page.locator('#toolbar [data-item=fontFamily]').click();
  const names = await page.getByRole('menu',{name:'Font',exact:true}).getByRole('menuitemradio').allTextContents();
  await page.keyboard.press('Escape');
  return names.map(name=>name.trim());
}
const text = page => page.evaluate(() => window.__firstDraft.editor.getText());
const dirty = page => page.evaluate(() => window.__firstDraft.state.dirty);
async function enter(page, value) {
  await page.locator('#editor .ProseMirror').click();
  await page.keyboard.press('Control+End');
  await page.keyboard.insertText(value);
  await page.waitForFunction(() => window.__firstDraft.state.dirty);
}
async function getWindows(count) {
  await waitFor(()=>app.windows().length===count,'window count ' + count);
  const pages = await Promise.all(app.windows().map(ready));
  for (const p of pages) await p.waitForFunction(()=>!!window.__firstDraft.editor.getText().trim());
  return pages;
}
async function quit(page) {
  const done = app.waitForEvent('close'); await menu(page,'file-exit'); await done;
}
try {
  let page = await launch();
  const initial = await page.evaluate(() => window.firstDraft.getPreferences());
  assert.deepEqual(initial.settings,{fontSource:'portable',startup:'restore',startupStyles:null,footnoteFormat:'1',endnoteFormat:'1',footnoteRestart:false,endnoteRestart:false,snapshots:true,snapshotHours:1,snapshotDays:30,importNotice:true,panelText:'small',panelFont:'sans',removePrintPageNumbers:false,smartTypography:true,ignoredWords:[]});
  assert.deepEqual(await fontNames(page), ['Default','Sans serif','Serif','Monospace']);
  let second = await fresh(page);
  await menu(page,'styles-theme');
  let dlg = colors(page);
  for (const [name, rows] of Object.entries(catalog.groups)) {
    await dlg.getByRole('combobox').selectOption(name);
    assert.equal(await dlg.locator('input[type=color]').count(),rows.length);
  }
  await setColor(page,'paper','#f2e6d5');
  await setColor(page,'surround','#ddcaaf');
  await setColor(page,'ink','#123456');
  await setColor(page,'toolbar','#483520');
  await setColor(page,'zoom-text','#ac2244');
  await setColor(page,'selection','#1100aa80');
  await dlg.getByRole('spinbutton',{name:'Selection background opacity percent'}).fill('25');
  assert.equal(await dlg.locator('input[data-key=selection]').inputValue(),'#1100aa40');
  await dlg.getByRole('spinbutton',{name:'Selection background opacity percent'}).fill('50');
  await setColor(page,'foot-heading','#ff4400');
  await setColor(page,'end-heading','#5800ec');
  await setColor(page,'comment-line','#6c731a');
  await setColor(page,'scroll-hover','#111b99');
  const originalBg = await css(second,'#editor > .ProseMirror','backgroundColor');
  assert.equal(await css(page,'#editor > .ProseMirror','backgroundColor'),'rgb(242, 230, 213)');
  assert.equal(originalBg, 'rgb(255, 255, 255)');
  await dlg.getByRole('button',{name:'Dark palette'}).click();
  await setColor(page,'paper','#302922');
  await setColor(page,'find-current','#2e785a');
  assert.equal(await css(page,'#editor > .ProseMirror','backgroundColor'),'rgb(48, 41, 34)');
  await pick('showSaveDialog',themeFile,dirname(themeFile));
  await dlg.locator('[data-save]').click();
  await waitFor(()=>existsSync(themeFile),'theme file');
  const preset = JSON.parse(readFileSync(themeFile));
  assert.equal(Object.keys(preset.palettes.light).length,Object.values(catalog.groups).flat().length);
  assert.equal(preset.palettes.dark.paper,'#302922');
  assert.equal(preset.palettes.light.paper,'#f2e6d5');
  await dlg.locator('[data-cancel]').click();
  assert.equal(await css(page,'#editor > .ProseMirror','backgroundColor'),originalBg);
  await menu(page,'styles-theme');
  const invalid = join(out,'not-a-theme.json');
  writeFileSync(invalid,JSON.stringify({styles:{}}));
  await pick('showOpenDialog',invalid,dirname(themeFile));
  await dlg.locator('[data-load]').click();
  await dlg.locator('[role=status][data-error]').waitFor();
  await pick('showOpenDialog',themeFile,dirname(themeFile));
  await dlg.locator('[data-load]').click();
  await dlg.locator('[data-apply]').click();
  await waitFor(async()=>await css(second,'#editor > .ProseMirror','backgroundColor') === 'rgb(242, 230, 213)');
  assert.equal(await css(second,'#editor','backgroundColor'),'rgb(221, 202, 175)');
  assert.equal(await css(second,'#fd-zoom-up','color'),'rgb(172, 34, 68)');
  assert.equal(await css(second,'#toolbar .stilo-toolbar','backgroundColor'),'rgb(72, 53, 32)');
  assert.equal(await css(second,'#editor p','color'),'rgb(18, 52, 86)');
  assert.match(await css(second,'#editor p','backgroundColor','::selection'), /^rgba\(17, 0, 170, 0\.50?2?\)$/);
  assert.equal(await dirty(page),false);
  await menu(page,'styles-dark-mode');
  await waitFor(async()=>await css(second,'#editor > .ProseMirror','backgroundColor') === 'rgb(48, 41, 34)');
  await menu(page,'styles-theme');
  await dlg.getByRole('searchbox').fill('resize');
  assert.ok(await dlg.locator('input[data-key=image-handle]').isVisible());
  await dlg.getByRole('searchbox').fill('');
  await dlg.locator('[data-reset]').click();
  await page.keyboard.press('Escape');
  assert.equal(await css(page,'#editor > .ProseMirror','backgroundColor'),'rgb(48, 41, 34)');
  await menu(page,'styles-dark-mode');
  await menu(page,'styles-theme');
  await dlg.screenshot({path:join(out,'theme-editor.png')});
  await dlg.locator('[data-cancel]').click();
  console.log('PASS all theme controls, independent palettes, preview, Save As, invalid/valid Load, Cancel, Apply, reset, search and cross-window changes');

  await settings(page,'installed');
  await waitFor(async()=>(await fontNames(second)).length > 6,'installed font menu');
  await menu(page,'styles-character');
  const styles = page.locator('#fd-styles-overlay');
  await pick('showSaveDialog',styleFile,dirname(styleFile));
  await styles.locator('#fd-styles-save').click();
  await waitFor(()=>existsSync(styleFile),'style file');
  await page.keyboard.press('Escape');
  for (const kind of ['styles-manage','styles-character']) {
    await menu(page,kind);
    await pick('showOpenDialog',styleFile,dirname(styleFile));
    await styles.locator('#fd-styles-load').click();
    await styles.getByText('Loaded ' + basename(styleFile)).waitFor();
    await pick('showSaveDialog',styleFile,dirname(styleFile));
    await styles.locator('#fd-styles-save').click();
    await styles.getByText('Saved ' + basename(styleFile)).waitFor();
    await page.keyboard.press('Escape');
  }
  await menu(page,'file-settings');
  await page.locator('#fd-settings').screenshot({path:join(out,'settings.png')});
  await page.keyboard.press('Escape');
  await settings(second,'portable');
  await waitFor(async ()=>(await fontNames(page)).length===4,'portable font menu');
  console.log('PASS font source changes in two windows and both Load/Save style folders for both style managers');

  await enter(page, 'Research manuscript');
  await page.keyboard.press('Control+a');
  const selection = await page.evaluate(()=>window.__firstDraft.editor.state.selection.toJSON());
  for (const [button, expected] of [['up','110%'],['down','100%'],['down','90%'],['reset','100%']]) {
    await page.locator('#fd-zoom-' + button).click();
    assert.equal(await page.locator('#fd-zoom-reset').textContent(),expected);
  }
  assert.deepEqual(await page.evaluate(()=>window.__firstDraft.editor.state.selection.toJSON()),selection);
  for (const [value, button] of [[0.5,'down'],[4,'up']]) {
    await page.evaluate(n=>window.__firstDraft.applyZoom(n), value);
    assert.ok(await page.locator('#fd-zoom-' + button).isDisabled());
  }
  await page.locator('#fd-zoom-reset').click();
  await pick('showSaveDialog',odt); await menu(page,'file-save');
  await waitFor(async()=>existsSync(odt) && !await dirty(page),'original save');
  const original = readFileSync(odt);
  const print = () => app.evaluate(async ({BrowserWindow}) => {
    const w = BrowserWindow.getFocusedWindow(); return (await w.webContents.printToPDF({preferCSSPageSize:true,printBackground:true})).toString('base64');
  });
  writeFileSync(join(out,'themed.pdf'),Buffer.from(await print(),'base64'));
  await menu(page,'styles-dark-mode');
  writeFileSync(join(out,'themed-dark.pdf'),Buffer.from(await print(),'base64'));
  const pixels = file => execFileSync('pdftoppm',['-r','72',join(out,file)],{maxBuffer:6e6});
  assert.ok(pixels('themed.pdf').equals(pixels('themed-dark.pdf')));
  const html = await page.evaluate(()=>window.__firstDraft.wrapDocument(window.__firstDraft.editor.getHTML(),'Test'));
  assert.doesNotMatch(html,/var\(--fd-c-|#f2e6d5|#302922/);
  console.log('PASS Zoom arrows, limits, reset and selection; paired custom themes produce identical printed sheets and theme-free HTML');

  await enter(second,'Unpublished draft');
  await menu(second,'edit-insert-footnote');
  const note = second.locator('#fd-note-panel');
  await note.locator('[contenteditable=true]').fill('A source note');
  await note.locator('[data-note-done]').click();
  await menu(second,'edit-add-comment');
  const bubble = second.locator('#fd-comment-bubble');
  await bubble.locator('textarea').fill('Check the citation');
  await bubble.locator('[data-done]').click();
  await enter(page,' — pending change');
  // Stage a discard in the first window; cancel the second one. Both survive.
  await menu(page,'file-exit');
  await page.locator('#fd-close-dialog [data-choice=discard]').click();
  await second.locator('#fd-close-dialog [data-choice=cancel]').click();
  assert.equal(app.windows().length,2);
  assert.ok(await dirty(page) && await dirty(second));
  await menu(page,'file-exit');
  await page.locator('#fd-close-dialog [data-choice=discard]').click();
  const ended = app.waitForEvent('close');
  await second.locator('#fd-close-dialog [data-choice=keep]').click().catch(()=>{});
  await ended;
  assert.ok(original.equals(readFileSync(odt)));
  assert.equal(manifest().documents.length,2);
  assert.equal(manifest().documents.filter(d=>d.snapshot).length,1);
  await launch(0,odt);
  let pages = await getWindows(2);
  page = pages[0];
  const firstIsDraft = (await text(page)).includes('Unpublished draft');
  second = firstIsDraft ? page : pages[1]; page = firstIsDraft ? pages[1] : page;
  assert.equal(await text(page),'Research manuscript');
  assert.ok(await dirty(second));
  assert.equal(await page.locator('#fd-save-state').getAttribute('data-state'), 'saved');
  assert.equal(await second.locator('#fd-save-state').getAttribute('data-state'), 'unsaved');
  assert.equal(await second.locator('#editor-scroll [data-kind=footnote] .fd-endnote-text').innerText(),'A source note');
  assert.equal(await second.evaluate(()=>window.__firstDraft.editor.state.doc.attrs.comments[0].text),'Check the citation');
  assert.equal((await second.evaluate(()=>window.firstDraft.getPreferences())).theme.palettes.dark.paper,'#302922');
  console.log('PASS multiwindow Exit, canceled discard, explicit Keep draft, clean disk reopen, file-association deduplication, footnotes and comments restored');
  await settings(page,'new');
  await enter(second,' after interruption');
  await waitFor(()=>manifest().documents.some(d=>d.snapshot && readFileSync(join(portable,'Data','Drafts',d.snapshot+'.json'),'utf8').includes('after interruption')),'disk recovery snapshot');
  await kill();
  await launch(0);
  pages = await getWindows(2);
  assert.ok(existsSync(join(out,'asked-0')));
  const recovered = (await Promise.all(pages.map(text))).join(' ');
  assert.match(recovered,/after interruption/);
  await kill();
  page = await launch(1);
  assert.ok(existsSync(join(out,'asked-1')));
  assert.equal(app.windows().length,1);
  assert.equal(await text(page),'');
  assert.equal(manifest().documents.length,0);
  await quit(page);
  page = await launch();
  assert.equal(await text(page),'');
  assert.ok(original.equals(readFileSync(odt)));
  console.log('PASS crash recovery in Start New mode, explicit recovery/discard decisions and subsequent blank startup');

  // Restore the original digest and the restricted Save As target, even
  // after a crash. The two documents have independent protection.
  await settings(page,'restore');
  await settings(page,'installed');
  const protectedFile = join(out,'Guarded.odt');
  copyFileSync(resolve('tests/writer-protected.odt'), protectedFile);
  await pick('showOpenDialog',protectedFile);
  await menu(page,'file-open');
  await page.locator('#fd-notice button').click();
  await enter(page,'Recovered working copy');
  const opening = app.waitForEvent('window');
  await pick('showOpenDialog',odt);
  await menu(page,'file-open');
  second = await ready(await opening);
  await second.waitForFunction(file=>window.__firstDraft.state.path===file,odt);
  await enter(second,'Unwritten manuscript changes');
  await waitFor(()=>manifest().documents.filter(d=>d.snapshot).length===2,'both drafts');
  await kill();
  const elsewhere = Buffer.concat([original, Buffer.from('\n')]);
  writeFileSync(odt,elsewhere);
  await launch();
  pages = await getWindows(2);
  const protectedPage = (await text(pages[0])).includes('Recovered working copy') ? pages[0] : pages[1];
  const conflictPage = pages.find(p=>p!==protectedPage);
  assert.equal((await protectedPage.evaluate(()=>window.firstDraft.getPreferences())).settings.fontSource,'installed');
  await waitFor(async()=>(await fontNames(protectedPage)).length>6,'installed fonts after restart');
  await pick('showSaveDialog',protectedFile);
  await menu(protectedPage,'file-save');
  await protectedPage.locator('#fd-notice').getByText(/different filename/).waitFor();
  await protectedPage.locator('#fd-notice button').click();
  assert.ok(readFileSync(protectedFile).equals(readFileSync(resolve('tests/writer-protected.odt'))));
  await menu(conflictPage,'file-save');
  await conflictPage.locator('#fd-notice').getByText(/changed on disk/).waitFor();
  await conflictPage.locator('#fd-notice button').click();
  assert.ok(readFileSync(odt).equals(elsewhere));
  assert.deepEqual(errors,[]);
  console.log('PASS restored draft protects a Writer working-copy original and detects external disk changes; installed-font preference persists');
} finally { await kill(); }

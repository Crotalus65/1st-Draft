// Check first-show geometry and the actual DOM caret after a theme dialog closes.
// The native file picker supplies a fixture path; the rest uses 1st Draft's UI.
import assert from 'node:assert/strict';
import {copyFileSync, mkdirSync, mkdtempSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {_electron} from 'playwright-core';

const portable = mkdtempSync(join(tmpdir(), '1st Draft opening '));
mkdirSync(join(portable, 'Data'));
mkdirSync(join(portable, 'Themes'));
writeFileSync(join(portable, 'Data', 'toolbar.json'), JSON.stringify({iconSize:'small', theme:'light'}));
const preset = join(portable, 'Themes', 'navy-blue.1stT');
copyFileSync(new URL('../Themes/navy-blue.1stT', import.meta.url), preset);
const file = join(portable, 'Manuscript.html');
writeFileSync(file, '<p>Manuscript opened from disk.</p>');
const args = [resolve(process.env.FD_TEST_ENTRY || '.'), '--no-sandbox', '--disable-gpu'];
if (process.env.FD_TEST_SCALE) args.push('--force-device-scale-factor=' + process.env.FD_TEST_SCALE);
const app = await _electron.launch({args, env:{...process.env, FD_PORTABLE_DIR:portable}});
const errors = [];
const menu = (page, name) => page.getByRole('menubar').getByRole('menuitem',{name,exact:true});
const command = (page, name, role='menuitem') => page.locator('.fd-menu-popup:popover-open').getByRole(role,{name,exact:true});
const themeDialog = page => page.locator('#fd-theme-editor');

async function geometry(page, size) {
  page.on('pageerror', error => errors.push(error.message));
  await page.waitForFunction(size => document.getElementById('toolbar').dataset.iconSize === size, size);
  await page.locator('#toolbar [data-item=bold]').waitFor();
  const window = await app.browserWindow(page);
  await window.evaluate(win => win.isVisible() || new Promise(done => win.once('show', done)));
  const {bounds, content, area, min, scale} = await app.evaluate(({BrowserWindow,screen},id) => {
    const win=BrowserWindow.fromId(id), bounds=win.getBounds(), display=screen.getDisplayMatching(bounds);
    return {bounds, content:win.getContentBounds(), area:display.workArea, min:win.getMinimumSize(), scale:display.scaleFactor};
  },await window.evaluate(win=>win.id));
  const toolbar = await page.locator('#toolbar [role=toolbar]').evaluate(bar => {
    const saved=bar.style.cssText;
    bar.style.width='max-content'; bar.style.maxWidth='none'; bar.style.flexWrap='nowrap';
    const width=Math.ceil(bar.getBoundingClientRect().width);
    bar.style.cssText=saved;
    return width;
  });
  // 16:9 from the toolbar width, kept between 1,024 (576p) and 1,440 (810p) wide.
  const width = Math.min(area.width, Math.max(min[0], 1024, Math.min(1440, toolbar + bounds.width - content.width)));
  const height = Math.min(area.height, Math.max(min[1], Math.round(bounds.width * 9 / 16)));
  // Converting both edges of a window between physical and logical pixels can round twice.
  assert.ok(Math.abs(bounds.width - width) <= 2 && Math.abs(bounds.height - height) <= 2, JSON.stringify({bounds,width,height}));
  assert.ok(bounds.x >= area.x-1 && bounds.y >= area.y-1 &&
    bounds.x+bounds.width <= area.x+area.width+1 && bounds.y+bounds.height <= area.y+area.height+1,
    JSON.stringify({bounds,area}));
  const statusFits = await page.locator('#statusbar').evaluate(el => el.getBoundingClientRect().bottom <= innerHeight + 1);
  assert.ok(statusFits, 'The status bar must fit inside the window');
  console.log(size, JSON.stringify({bounds,area,scale,toolbar}));
  return window;
}
async function icon(page, label) {
  await menu(page,'Styles').click();
  await command(page,'Toolbar Icon Size').hover();
  await command(page,label,'menuitemradio').click();
  await page.waitForFunction(value => document.getElementById('toolbar').dataset.iconSize === value, label.toLowerCase());
}
async function pick(path) {
  await app.evaluate(({dialog}, path) => {
    const original = dialog.showOpenDialog;
    dialog.showOpenDialog = async () => {
      dialog.showOpenDialog = original;
      return {canceled:false,filePaths:[path]};
    };
  }, path);
}
async function showTheme(page) {
  await menu(page,'Styles').click();
  await command(page,'Customize Theme…').click();
  await themeDialog(page).waitFor();
}
async function applyPreset(page) {
  await showTheme(page);
  await pick(preset);
  const dialog=themeDialog(page);
  await dialog.locator('[data-load]').click();
  await dialog.getByText(/Loaded navy-blue/).waitFor();
  await dialog.locator('[data-apply]').click();
  await dialog.waitFor({state:'hidden'});
}
async function caret(page) {
  return page.evaluate(() => {
    const {view}=window.__firstDraft.editor, sel=getSelection();
    return {
      editing:view.hasFocus() && view.dom.contains(sel.anchorNode) && view.dom.contains(sel.focusNode),
      selection:[view.state.selection.anchor, view.state.selection.head], text:sel.toString()
    };
  });
}
const text = page => page.evaluate(() => window.__firstDraft.editor.getText());
try {
  const first = await app.firstWindow();
  const firstWindow = await geometry(first,'small');
  // An icon-size change is global. It must not resize windows the user already placed.
  const manual = await firstWindow.evaluate(win => {
    const b=win.getBounds();
    win.setSize(Math.max(480,b.width-89), Math.max(400,b.height-67));
    return win.getSize();
  });
  await icon(first,'Default');
  assert.deepEqual(await firstWindow.evaluate(win=>win.getSize()),manual);
  const next = app.waitForEvent('window');
  await first.keyboard.press('Control+n');
  const second = await next;
  await geometry(second,'default');
  await second.locator('#editor > .ProseMirror p').click();
  await second.keyboard.type('Keep this draft.');
  await icon(second,'Large');
  const opened = app.waitForEvent('window');
  await pick(file);
  await menu(second,'File').click(); await command(second,'Open…').click();
  const third = await opened;
  await third.getByText('Manuscript opened from disk.').waitFor();
  const thirdWindow = await geometry(third,'large');
  assert.deepEqual(await firstWindow.evaluate(win=>win.getSize()),manual);
  console.log('PASS opening via startup, File > New and File > Open, with independent manual sizing');

  await thirdWindow.evaluate(win=>win.focus());
  await third.evaluate(() => window.__firstDraft.loadFileText('<p></p>',null));
  await applyPreset(third);
  assert.deepEqual(await caret(third),{editing:true,selection:[1,1],text:''});
  const point = await third.locator('#editor > .ProseMirror').boundingBox();
  await third.mouse.click(point.x+point.width/2, point.y+point.height*0.7);
  await third.keyboard.type('First click.');
  assert.equal(await text(third),'First click.');
  await third.evaluate(() => {
    const w=window.__firstDraft;
    w.loadFileText('<p>ABCDE</p><p>Second target.</p>',null);
    w.editor.commands.select(5,2);
    w.editor.focus();
  });
  const before = await caret(third);
  assert.equal(before.text,'BCD');
  await applyPreset(third);
  assert.deepEqual(await caret(third),before);
  await third.keyboard.type('x');
  assert.equal(await text(third),'AxE\n\nSecond target.');
  await applyPreset(third);
  const target = await third.locator('#editor > .ProseMirror p').nth(1).evaluate(p => {
    const range=document.createRange(); range.setStart(p.firstChild,3); range.collapse(true);
    const r=range.getBoundingClientRect(); return {x:r.x,y:r.y+r.height/2};
  });
  await third.mouse.click(target.x,target.y);
  await third.keyboard.type('!');
  assert.equal(await text(third),'AxE\n\nSec!ond target.');
  for (const close of ['cancel','escape']) {
    const selection=await caret(third);
    await showTheme(third);
    if (close === 'cancel') await themeDialog(third).locator('[data-cancel]').click();
    else await third.keyboard.press('Escape');
    await themeDialog(third).waitFor({state:'hidden'});
    assert.deepEqual(await caret(third),selection);
  }
  await third.locator('#fd-status-text').click();
  await applyPreset(third);
  assert.equal((await caret(third)).editing,true);
  await third.keyboard.press('Control+f');
  const find=third.locator('.stilo-find-bar__input--find');
  await find.fill('target');
  await showTheme(third);
  await themeDialog(third).locator('[data-apply]').click();
  await themeDialog(third).waitFor({state:'hidden'});
  assert.ok(await find.evaluate(el=>el === document.activeElement), 'Preserve focus in the Find field');
  assert.deepEqual(errors,[]);
  console.log('PASS blank-page first click, single-click text placement, immediate typing, backward selection, Cancel, Escape and Find focus');
} finally {
  await app.evaluate(({app}) => app.exit(0)).catch(()=>{});
}

// GUI regression checks for the Edit menu, shortcuts and independent endnote typography.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron } from 'playwright-core';
import { unzipSync, strFromU8 } from 'fflate';
import { writeClipboard } from './clipboard.mjs';

const portable = mkdtempSync(join(tmpdir(), 'firstdraft-editing-'));
const output = process.env.FD_TEST_OUTPUT || portable;
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
mkdirSync(output, { recursive: true });
const app = await _electron.launch({
  args: [process.env.FD_TEST_ENTRY || '.', '--no-sandbox', '--disable-gpu'],
  env: { ...process.env, FD_PORTABLE_DIR: portable },
});
let count = 0;
function check(label, condition) {
  assert.ok(condition, label);
  console.log('PASS ' + label);
  count++;
}

try {
  const page = await app.firstWindow();
  page.setDefaultTimeout(6500);
  const errors = [];
  page.on('pageerror', error => errors.push(String(error)));
  const body = page.locator('#editor .ProseMirror');
  const toolbar = page.locator('#toolbar');
  const findButton = toolbar.locator('[data-item="find"]');
  const panel = toolbar.getByRole('search');
  const find = panel.locator('.stilo-find-bar__input--find');
  const noteEditor = page.locator('#fd-note-panel .ProseMirror');
  const firstNote = page.locator('#editor-scroll > .fd-endnotes li').first();
  await findButton.waitFor();
  const handle = await app.browserWindow(page);
  const winId = await handle.evaluate(w => w.id);
  await handle.dispose();
  async function menu(id) {
    await app.evaluate(({ BrowserWindow, Menu }, [id, winId]) => {
      const w = BrowserWindow.fromId(winId);
      w.focus();
      Menu.getApplicationMenu().getMenuItemById(id).click({}, w);
    }, [id, winId]);
  }
  async function saveDialog(file) {
    await app.evaluate(({ dialog }, path) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: path });
    }, file);
  }
  const edit = await app.evaluate(({ Menu }) => {
    const items = Menu.getApplicationMenu().items.find(i => i.label === 'Edit').submenu.items;
    const roles = items.flatMap(i => [i.role, ...(i.submenu?.items || []).map(s => s.role)]);
    return { roles, find: items.find(i => i.id === 'edit-find-replace')?.label };
  });
  check('Edit contains Find and Replace', edit.find === 'Find and Replace…');
  check('Delete and Paste and Match Style have no Edit menu entries',
    !edit.roles.includes('delete') && !edit.roles.includes('pasteandmatchstyle') && !edit.roles.includes('pasteAndMatchStyle'));

  await body.click();
  await page.keyboard.insertText('alpha and alpha');
  await findButton.click();
  await find.waitFor();
  // 3.11.0: the search panel has a strip of its own under the toolbar's
  // buttons and above the text, so it never lies over a match.
  async function aligned() {
    await panel.evaluate(el => Promise.all(el.getAnimations().map(animation => animation.finished)));
    const [tools, bar, text] = await Promise.all([toolbar.locator('> .stilo-toolbar').boundingBox(), panel.boundingBox(), page.locator('#editor-scroll').boundingBox()]);
    return Math.abs(tools.x - bar.x) < 16 && bar.y >= tools.y + tools.height - 1 && bar.y + bar.height <= text.y + 1 &&
      bar.x + bar.width <= await page.evaluate(() => window.innerWidth);
  }
  check('The Find button opens the search panel below the left edge of the toolbar, above the text', await aligned());
  await find.fill('alpha');
  await panel.locator('.stilo-find-bar__input--replace').fill('beta');
  await panel.locator('.stilo-find-bar__count').filter({hasText: '2'}).waitFor();
  await panel.getByRole('button', { name: /^Replace all$/i }).click();
  check('Replace All works in the left-hand panel', await page.evaluate(() => window.__firstDraft.editor.getText()) === 'beta and beta');
  await menu('edit-find-replace');
  check('the menu refocuses an already open Find field', await find.evaluate(e => document.activeElement === e));
  await page.keyboard.press('Escape');
  await panel.waitFor({ state: 'hidden' });
  await app.evaluate(({ BrowserWindow }, id) => BrowserWindow.fromId(id).setContentSize(520, 700), winId);
  await menu('edit-find-replace');
  await find.waitFor();
  check('the Edit command opens the same left-hand panel in a narrow window', await aligned());
  await page.keyboard.press('Escape');
  await body.focus();
  await page.keyboard.press('Control+f');
  await find.waitFor();
  check('Ctrl+F opens Find and Replace', await aligned());
  await page.keyboard.press('Escape');
  await app.evaluate(({ BrowserWindow }, id) => BrowserWindow.fromId(id).setContentSize(1000, 760), winId);

  await page.evaluate(() => {
    const e = window.__firstDraft.editor;
    e.setHTML('<p>Z</p>', { resetHistory: true });
    e.focus('start');
  });
  await page.keyboard.press('Delete');
  check('the Delete key still deletes text', (await body.innerText()).trim() === '');
  await writeClipboard(app, { text:'Plain marker', html:'<b>Rich marker</b>' });
  await body.press('Control+Shift+v');
  await page.waitForFunction(() => window.__firstDraft.editor.getText() === 'Plain marker');
  check('Ctrl+Shift+V uses the plain clipboard representation', await body.locator('b,strong').count() === 0);
  await writeClipboard(app, { text: 'NativeSample', html: '<b>formatted</b>' });
  await app.evaluate(({ BrowserWindow }, id) => {
    const w = BrowserWindow.fromId(id);
    w.focus();
    for (const type of ['keyDown', 'keyUp'])
      w.webContents.sendInputEvent({ type, keyCode: 'V', modifiers: ['control', 'shift'] });
  }, winId);
  await page.waitForFunction(() => window.__firstDraft.editor.getText() === 'Plain markerNativeSample');
  check('the native Electron keyboard shortcut pastes plain text once', await body.locator('b,strong').count() === 0);

  await page.evaluate(() => {
    const e = window.__firstDraft.editor;
    e.setHTML('<p>BodySpecimen</p>', { resetHistory: true });
    e.focus('end');
  });
  await page.evaluate(() => {
    const s = window.__firstDraft.styles;
    s.setStyleProps('body', {fontFamily:'serif',fontSizePt:18,bold:true,italic:true,color:'#324658',background:'#fbf8ef',
      lineHeight:1.5,align:'right',firstLineEm:0.3,indentEm:1,rightIndentEm:0.5,spaceBeforeEm:0.4,spaceAfterEm:0.8});
    s.applyStyles();
  });
  await menu('edit-insert-endnote');
  await noteEditor.waitFor();
  await page.keyboard.insertText('NoteSpecimen');
  const fields = ['fontFamily','fontSize','fontWeight','fontStyle','color','backgroundColor','lineHeight','textAlign',
    'textIndent','marginTop','marginBottom','marginLeft','marginRight','borderLeftWidth','textDecorationLine'];
  async function liveAppearance() {
    return page.evaluate(properties => {
      return ['#editor .ProseMirror > p','#fd-note-panel .ProseMirror > p','.fd-endnotes li .fd-endnote-text > p']
        .map(q => { const style=getComputedStyle(document.querySelector(q)); return properties.map(k => style[k]); });
    }, fields);
  }
  let [main, popup, notes] = await liveAppearance();
  check('the note editor and note list match every tested Body Text property on first insertion',
    JSON.stringify(main) === JSON.stringify(popup) && JSON.stringify(main) === JSON.stringify(notes));
  const style = await page.evaluate(() => window.__firstDraft.styles.getManifest().styles.endnoteText);
  check('the first note creates an independent style with a copy of the current body settings',
    style.name === 'Endnote Text' && style.role === 'note' && !('basedOn' in style) && !('next' in style) && style.props.fontSizePt === 18 && style.props.fontFamily === 'serif');
  await page.keyboard.press('Escape');
  await page.evaluate(() => {
    const s = window.__firstDraft.styles;
    s.setStyleProps('body', {fontFamily:'monospace',fontSizePt:22,italic:false,align:'left'});
    s.applyStyles();
  });
  await firstNote.getByRole('button').click();
  [main,popup,notes] = await liveAppearance();
  check('existing notes keep the copied appearance when Body Text changes',
    main[0].startsWith('Consolas') && parseFloat(main[1]) > 29 && popup[0] === 'serif' && popup[1] === '24px' && popup[3] === 'italic' && JSON.stringify(popup) === JSON.stringify(notes));
  await page.keyboard.press('Escape');

  await page.evaluate(() => {
    const s = window.__firstDraft.styles;
    s.setStyleProps('body', {fontFamily:'serif',fontSizePt:18,bold:true,italic:true,color:'#324658',background:'#fbf8ef',
      lineHeight:1.5,align:'right',firstLineEm:0.3,indentEm:1,rightIndentEm:0.5,spaceBeforeEm:0.4,spaceAfterEm:0.8});
    s.applyStyles();
  });

  async function exportSample(label, expectedSize) {
    const base = join(output, label);
    await saveDialog(base + '.html');
    await menu('file-export-html');
    for (let i=0; i<100 && !existsSync(base+'.html'); i++) await page.waitForTimeout(40);
    const sizes = await app.evaluate(async ({ BrowserWindow }, path) => {
      const preview = new BrowserWindow({ show:false });
      try {
        await preview.loadFile(path);
        return await preview.webContents.executeJavaScript(
          "['main > p', '.fd-endnote-text > p'].map(q => getComputedStyle(document.querySelector(q)).fontSize)");
      } finally { preview.destroy(); }
    }, base + '.html');
    const expectedPx = expectedSize * 96 / 72;
    check(label + ' HTML preserves the manuscript and endnote sizes',
      sizes[0] === '24px' && Math.abs(parseFloat(sizes[1]) - expectedPx) < 0.01);
    await saveDialog(base + '.pdf');
    const pdf = await page.evaluate(() => window.firstDraft.exportPdf('sample'));
    check(label + ' PDF writes successfully', !!pdf.path && readFileSync(pdf.path).subarray(0,5).toString() === '%PDF-');
    await saveDialog(base + '.odt');
    await menu('file-save-as');
    const timeout = Date.now() + 6500;
    while (!existsSync(base + '.odt') && Date.now() < timeout) await new Promise(r => setTimeout(r, 30));
    const z = unzipSync(readFileSync(base + '.odt'));
    assert.ok(strFromU8(z['meta.xml']).includes('1st Draft ' + version));
    const odt = await page.evaluate(([sx,cx]) => {
      const ns = (key) => 'urn:oasis:names:tc:opendocument:xmlns:' + key + ':1.0';
      const xml = s => new DOMParser().parseFromString(s, 'application/xml');
      const styles = xml(sx);
      const note = [...styles.getElementsByTagNameNS(ns('style'),'style')]
        .find(el => el.getAttributeNS(ns('style'),'display-name') === 'Endnote Text');
      const size = note.getElementsByTagNameNS(ns('style'),'text-properties')[0]?.getAttributeNS(ns('xsl-fo-compatible'),'font-size');
      const config = styles.getElementsByTagNameNS(ns('text'),'notes-configuration')[0];
      const body = xml(cx).getElementsByTagNameNS(ns('text'),'note-body')[0];
      return [note.getAttributeNS(ns('style'),'parent-style-name'),size || null,
        config.getAttributeNS(ns('text'),'default-style-name'),body.firstElementChild.getAttributeNS(ns('text'),'style-name'),
        note.getAttributeNS(ns('style'),'next-style-name')];
    }, [strFromU8(z['styles.xml']),strFromU8(z['content.xml'])]);
    check(label + ' ODT uses a native note and an independent note style at the specified size',
      odt[0] === null && odt[1] === expectedSize+'pt' &&
      odt[2] === 'FD_endnoteText' && odt[3] === odt[2] && odt[4] === null);
  }
  await exportSample('copied',18);
  await menu('styles-manage');
  const dialog = page.locator('#fd-styles-overlay');
  await dialog.locator('#fd-style-select').selectOption('endnoteText');
  await dialog.locator('[data-field=fontSizePt]').fill('11');
  await dialog.getByRole('button',{name:'OK',exact:true}).click();
  await firstNote.getByRole('button').click();
  [main,popup,notes] = await liveAppearance();
  check('an explicit note size overrides just the note size in the popup and list',
    main[1] === '24px' && Math.abs(parseFloat(notes[1])-14.6667)<0.01 && popup[1] === notes[1] && main[0] === notes[0]);
  await page.keyboard.press('Escape');
  await exportSample('custom',11);
  check('no renderer errors', errors.length === 0);
  console.log(count + ' editing checks passed. Fixtures: ' + output);
} finally {
  await app.evaluate(({app}) => app.exit(0)).catch(() => {});
}

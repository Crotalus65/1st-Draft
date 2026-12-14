// Real Electron menus, keyboard input, clipboard and ODT reader/writer.
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { _electron } from 'playwright-core';
import { unzipSync, strFromU8 } from 'fflate';

const out = resolve(process.env.FD_TEST_OUTPUT || mkdtempSync(join(tmpdir(), 'fd-list-revision-')));
mkdirSync(out, { recursive: true });
const profile = mkdtempSync(join(tmpdir(), 'fd-list-settings-'));
const errors = [];
let app, page;
async function launch() {
  app = await _electron.launch({ args: [process.env.FD_TEST_ENTRY || '.', '--no-sandbox', '--disable-gpu'],
    env: { ...process.env, FD_PORTABLE_DIR: profile } });
  page = await ready(await app.firstWindow());
}
async function ready(p) {
  p.on('pageerror', error => errors.push(error.message));
  p.setDefaultTimeout(9000);
  await p.locator('#toolbar [data-item=bold]').waitFor();
  return p;
}
async function quit() { await app?.evaluate(({app}) => app.exit(0)).catch(() => {}); }
async function menu(id) {
  const handle = await app.browserWindow(page), wid = await handle.evaluate(w => w.id);
  await handle.dispose();
  await app.evaluate(({BrowserWindow,Menu}, [wid,id]) => {
    const win = BrowserWindow.fromId(wid); win.focus();
    Menu.getApplicationMenu().getMenuItemById(id).click({}, win);
  }, [wid,id]);
}
async function fresh() {
  const opening = app.waitForEvent('window');
  await menu('file-new'); page = await ready(await opening);
  await page.bringToFront();
}
async function open(file) {
  await fresh();
  await app.evaluate(({dialog}, path) => { dialog.showOpenDialog = async () => ({ canceled:false, filePaths:[path] }); }, file);
  await menu('file-open');
  await page.waitForFunction(path => [window.__firstDraft.state.path, window.__firstDraft.state.importedFrom].includes(path), file);
}
async function save(name) {
  const file = join(out,name);
  await app.evaluate(({dialog},path) => { dialog.showSaveDialog = async () => ({ canceled:false, filePath:path }); }, file);
  await page.evaluate(() => window.__firstDraft.save(true));
  assert.equal(await page.evaluate(() => window.__firstDraft.state.path),file);
  return file;
}
async function copyForReopen(file) {
  const name = file.replace(/\.odt$/, '-reopen.odt');
  writeFileSync(name,readFileSync(file));
  await open(name);
}
const pm = () => page.locator('#editor .ProseMirror');
async function rightClick(target, label, choice) {
  await target.click({button:'right',position:{x:5,y:5}});
  await page.locator('.fd-menu-popup:popover-open').getByText(label,{exact:true}).click();
  if (choice) await page.locator('.fd-menu-popup:popover-open').getByText(choice,{exact:true}).click();
}
function values() {
  return pm().locator(':scope > p').allTextContents();
}
async function setText(html) {
  await page.evaluate(html => { const e=window.__firstDraft.editor;e.setHTML(html);e.focus('end'); },html);
}
// 3.11.0: Settings has pages, so a setting's page is chosen first; the note
// numbering has its own dialog on the Notes menu.
async function applyPreferences(fn, tab, command='file-settings', dialog='#fd-settings') {
  await menu(command);
  const form=page.locator(dialog);
  if (tab) await form.locator('[role=tab][data-tab='+tab+']').click();
  await fn(form);
  await form.locator('[data-apply]').click(); await form.waitFor({state:'hidden'});
}
async function exportFile(name, command) {
  const file = join(out, name);
  rmSync(file, { force:true });
  await app.evaluate(({dialog},path) => { dialog.showSaveDialog = async () => ({ canceled:false, filePath:path }); }, file);
  await menu(command);
  for (let i = 0; i < 150 && !existsSync(file); i++) await page.waitForTimeout(50);
  assert.ok(existsSync(file), name);
  return file;
}
async function pdf(name) {
  const handle=await app.browserWindow(page);
  const bytes=await handle.evaluate(async w=>Array.from(await w.webContents.printToPDF({pageSize:'Letter',printBackground:true})));
  await handle.dispose();
  writeFileSync(join(out,name),Buffer.from(bytes));
}
try {
  await launch();
  await page.locator('#fd-panel-toggle').click();
  assert.equal(await page.locator('#fd-side-panel .fd-panel-tabs [aria-selected=true]').getAttribute('data-view'), 'control');
  await page.locator('#fd-side-panel .fd-panel-tabs [data-view=navigation]').click();
  await page.waitForTimeout(120);
  await quit(); await launch();
  assert.equal(await page.locator('#fd-side-panel .fd-panel-tabs [aria-selected=true]').getAttribute('data-view'), 'navigation');
  await applyPreferences(async form => { await form.locator('[name=startup][value=new]').check(); });
  await quit(); await launch();
  assert.equal(await page.locator('#fd-side-panel .fd-panel-tabs [aria-selected=true]').getAttribute('data-view'), 'control');
  await page.locator('#fd-panel-toggle').click();
  await applyPreferences(async form => { await form.locator('[name=importNotice]').uncheck(); }, 'files');
  console.log('PASS first, restored and fresh sessions select the correct sidebar tab');

  await setText('<p>First paragraph</p><p>Second paragraph</p>');
  await page.keyboard.press('Control+a');
  assert.equal(await page.evaluate(()=>window.__firstDraft.editor.state.selection.toJSON().type),'all');
  await rightClick(pm().locator('p').first(),'Paragraph…');
  const format=page.locator('#fd-paragraph-overlay');
  await format.locator('[data-field=fontSizePt]').fill('17');
  await format.locator('#fd-paragraph-ok').click();
  assert.deepEqual(await page.evaluate(()=>window.__firstDraft.editor.getJSON().content.map(p=>p.attrs.fdDirect.fontSizePt)),[17,17]);
  for (const cmd of ['Edit Style…','New Style from Paragraph…']) {
    await pm().locator('p').first().click(); await page.keyboard.press('Control+a');
    await rightClick(pm().locator('p').first(),cmd);
    await page.locator('#fd-styles-overlay').waitFor();
    await page.keyboard.press('Escape');
  }
  console.log('PASS Ctrl+A formats the full selection and opens the style commands');

  const sample=readFileSync(new URL('./paste-blank-lines.txt',import.meta.url),'utf8').replace(/\r\n?/g,'\n');
  for (const [shortcut,text] of [['Control+v',sample],['Control+Shift+v',sample.replaceAll('\n','\r\n')]]) {
    await setText('<p></p>');
    await app.evaluate(({clipboard},text)=>{clipboard.clear();clipboard.writeText(text);},text);
    await page.keyboard.press(shortcut);
    await page.waitForFunction(()=>window.__firstDraft.editor.getText().includes('Matthew'));
    assert.deepEqual(await values(),sample.split('\n'));
  }
  await copyForReopen(await save('Pasted text.odt'));
  assert.deepEqual(await values(),sample.split('\n'));
  console.log('PASS both paste shortcuts retain every line and blank paragraph after ODT reopen');

  await fresh();
  await pm().click();
  await page.keyboard.type('27. ');
  await page.keyboard.insertText('Answer one');
  await page.keyboard.press('Enter');
  await page.keyboard.insertText('Answer two');
  await page.keyboard.press('Enter');
  await page.keyboard.insertText('Answer three');
  let list=pm().locator('ol').first();
  assert.equal(await list.getAttribute('start'),'27');
  await rightClick(list.locator('p').first(),'Numbering Style','a. b. c.');
  assert.equal(await list.getAttribute('type'),'a');
  assert.equal(await list.getAttribute('start'),'27');
  await pdf('Editor starting at 27.pdf');
  await exportFile('Start at 27.pdf','file-export-pdf');
  const docx=await exportFile('Start at 27.docx','file-export-docx');
  const numbering=strFromU8(unzipSync(readFileSync(docx))['word/numbering.xml']);
  assert.match(numbering,/<w:numFmt w:val="lowerLetter"/);
  assert.match(numbering,/<w:start w:val="27"/);
  const native=await save('Start at 27.odt');
  const parts=unzipSync(readFileSync(native));
  assert.match(strFromU8(parts['content.xml']),/text:start-value="27"/);
  assert.match(strFromU8(parts['styles.xml']),/style:num-format="a"/);
  await copyForReopen(native);
  list=pm().locator('ol').first();
  assert.equal(await list.getAttribute('start'),'27');
  assert.equal(await list.getAttribute('type'),'a');
  assert.deepEqual(await page.evaluate(()=>window.__firstDraft.state.fidelity.issues),[]);
  assert.ok(await page.evaluate(()=>window.__firstDraft.state.fidelity.native));
  await rightClick(list.locator('p').first(),'Numbering Style','A. B. C.');
  assert.equal(await list.getAttribute('type'),'A');
  assert.equal(await list.getAttribute('start'),'27');
  await page.keyboard.press('Control+z');
  assert.equal(await list.getAttribute('type'),'a');
  console.log('PASS converting a decimal list starting at 27, native ODT and Undo');

  await open(fileURLToPath(new URL('./writer-list-numbering.odt',import.meta.url)));
  const overview=()=>page.evaluate(()=>{
    const lists=[];
    window.__firstDraft.editor.state.doc.descendants(n=>{
      if(n.type.name==='orderedList') lists.push({first:n.firstChild.firstChild.textContent,...n.attrs,
        restarts:Array.from({length:n.childCount},(_,i)=>n.child(i).attrs.restart)});
    }); return lists;
  });
  const before=await overview();
  assert.equal(before.find(n=>n.first==='TEST_UPTRUE_25').letterSync,true);
  assert.equal(before.find(n=>n.first==='TEST_LOWDEFAULT_25').letterSync,false);
  const answers=before.find(n=>n.first==='TEST_ANSWER_25');
  assert.deepEqual([answers.start,answers.format,answers.prefix,answers.suffix],[25,'a','(',')']);
  const continued=before.find(n=>n.first==='TEST_CONTINUATION');
  assert.equal(continued.start,28); assert.ok(continued.continueFrom);
  assert.deepEqual(continued.restarts,[null,5,null]);
  assert.equal(before.find(n=>n.first==='TEST_FIRST_25').listId,continued.continueFrom);
  await pdf('Editor imported lists.pdf');
  const imported=await save('Writer lists saved in 1st Draft.odt');
  await copyForReopen(imported);
  assert.deepEqual((await overview()).map(({listId,continueFrom,...n})=>n),
    before.map(({listId,continueFrom,...n})=>n));
  const prior=pm().getByText('TEST_FIRST_27',{exact:true});
  await prior.click(); await page.keyboard.press('End'); await page.keyboard.press('Enter');
  await page.keyboard.insertText('New linked item');
  assert.equal((await overview()).find(n=>n.first==='TEST_CONTINUATION').start,29);
  console.log('PASS imported alphabetic modes, affixes, nesting, restart and live continuation');

  await setText('<ul><li><p>Bullet A</p></li><li><p>Bullet B</p></li></ul>');
  for (const [label,char] of [['Solid circle  •','•'],['Open circle  ◦','◦'],['Square  ▪','▪']]) {
    await rightClick(pm().locator('li p').first(),'Bullet Style',label);
    assert.equal(await page.evaluate(()=>window.__firstDraft.editor.getJSON().content[0].attrs.bullet),char);
  }
  await copyForReopen(await save('Square bullets.odt'));
  assert.equal(await page.evaluate(()=>window.__firstDraft.editor.getJSON().content[0].attrs.bullet),'▪');
  await rightClick(pm().locator('li p').first(),'Bullet Style','Automatic');
  assert.equal(await page.evaluate(()=>window.__firstDraft.editor.getJSON().content[0].attrs.bullet),null);
  console.log('PASS all bullet choices and ODT reopen');

  await fresh();
  await applyPreferences(async form => {
    await form.locator('[name=footnoteFormat]').selectOption('i');
    await form.locator('[name=endnoteFormat]').selectOption('i');
  }, null, 'notes-numbering', '#fd-note-numbering');
  await fresh();
  const notes=await page.evaluate(()=>window.__firstDraft.editor.state.doc.attrs.noteSettings);
  assert.equal(notes.footnote['style:num-format'],'i'); assert.equal(notes.endnote['style:num-format'],'i');
  await page.evaluate(()=>{
    const ed=window.__firstDraft.editor;
    const content=[];
    for(let i=0;i<4;i++) for(const kind of ['footnote','endnote'])
      content.push({type:'endnote',attrs:{kind,key:crypto.randomUUID(),html:'<p>'+kind+'</p>'}});
    ed.setJSON({type:'doc',attrs:ed.getJSON().attrs,content:[{type:'paragraph',content}]});
  });
  const labels=()=>pm().locator('sup[data-fd-note] a').allTextContents();
  const expected=['i','i','ii','ii','iii','iii','iv','iv'];
  assert.deepEqual(await labels(),expected);
  await copyForReopen(await save('Roman notes.odt'));
  assert.deepEqual(await labels(),expected);
  assert.deepEqual(errors,[]);
  console.log('PASS independent Roman footnotes and endnotes, defaults and ODT reopen');
} finally { await quit(); }

// Two genuine Writer fixtures exercise the public Open, Save, Export and clipboard paths.
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { unzipSync,zipSync,strFromU8,strToU8 } from 'fflate';
import { _electron } from 'playwright-core';
const dir = process.env.FD_TEST_OUTPUT || mkdtempSync(join(tmpdir(),'fd-native-test-'));
mkdirSync(dir,{recursive:true});
const working = join(dir,'Fieldwork.odt'), protectedFile = join(dir,'Archive.odt'), writerFile = join(dir,'Writer notes.odt');
copyFileSync('tests/writer-notes.odt',writerFile);
copyFileSync('tests/writer-protected.odt',protectedFile);
const original = readFileSync(protectedFile);
const app = await _electron.launch({args:[process.env.FD_TEST_ENTRY||'.','--no-sandbox','--disable-gpu'],
  env:{...process.env,FD_PORTABLE_DIR:mkdtempSync(join(tmpdir(),'fd-native-profile-'))}});
await app.evaluate(({dialog})=>{ const native=dialog.showMessageBox; dialog.showMessageBox=async (_win,opts)=>{
    if (opts.title !== 'Remove annotated text?') return native.call(dialog,_win,opts);
    return {response:1};
  }; });
const errors = [];
let checks = 0;
const check = (label,ok) => {assert.ok(ok,label); console.log('PASS '+label); checks++;};
async function ready(p) {
  p.setDefaultTimeout(8000);
  p.on('pageerror',e=>errors.push(e.message));
  await p.locator('#toolbar [data-item=bold]').waitFor();
  return p;
}
async function menu(p,id) {
  const handle = await app.browserWindow(p), wid = await handle.evaluate(w=>w.id);
  await handle.dispose();
  await app.evaluate(({Menu,BrowserWindow},[wid,id])=>{
    const w=BrowserWindow.fromId(wid); w.focus(); Menu.getApplicationMenu().getMenuItemById(id).click({},w);
  },[wid,id]);
}
async function fresh(p) {
  const opening=app.waitForEvent('window'); await menu(p,'file-new'); return ready(await opening);
}
async function open(p,file) {
  await app.evaluate(({dialog},file)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[file]});},file);
  await menu(p,'file-open');
  await p.waitForFunction(file=>{const s=window.__firstDraft.state;return s.path===file||s.importedFrom===file||document.querySelector('#fd-notice[open]');},file);
}
async function picker(file) {
  await app.evaluate(({dialog},file)=>{
    globalThis.nativeTestDialog=null;
    dialog.showSaveDialog=async(_w,opts)=>{globalThis.nativeTestDialog=opts;return file ? {canceled:false,filePath:file} : {canceled:true};};
  },file);
}
async function wrote(file) {
  for(let i=0;i<160&&!existsSync(file);i++) await new Promise(r=>setTimeout(r,40));
  assert.ok(existsSync(file),file);
}
const state = p => p.evaluate(()=>({path:window.__firstDraft.state.path,dirty:window.__firstDraft.state.dirty,issues:window.__firstDraft.state.fidelity?.issues}));
const markers = p=>p.locator('#editor sup[data-fd-note] a').allTextContents();
const content = file=>strFromU8(unzipSync(readFileSync(file))['content.xml']);
const notice = p=>p.locator('#fd-notice');
async function clip(p,action) {
  const w = await app.browserWindow(p);
  await w.evaluate((w,action)=>{w.focus();w.webContents[action]();},action); await w.dispose();
  await p.waitForTimeout(100);
}
async function popupAccent(popup, rgb) {
  const heading = popup.getByRole('heading'), done = popup.getByRole('button',{name:'Done',exact:true});
  return await heading.evaluate(el => getComputedStyle(el).color) === rgb &&
    await done.evaluate(el => getComputedStyle(el).backgroundColor) === rgb &&
    await done.evaluate(el => getComputedStyle(el).color) === 'rgb(255, 255, 255)';
}
async function typeBody(p,text) {
  await p.bringToFront();
  await p.locator('#editor .ProseMirror p').first().click();
  await p.evaluate(()=>{const e=window.__firstDraft.editor;e.commands.select(1,1);e.focus();});
  await p.keyboard.insertText(text);
  await p.waitForFunction(text=>window.__firstDraft.editor.getText().includes(text.trim()),text);
}
try {
  const a=await ready(await app.firstWindow());
  // A Writer document opens as a copy; its first Save makes a 1st Draft file.
  await open(a,writerFile);await notice(a).waitFor();
  check('A Writer document opens as a copy with the short explanation',
    !(await state(a)).path && (await notice(a).innerText()).includes('Opened as a copy'));
  await notice(a).getByRole('button').click();
  await picker(working);await menu(a,'file-save');await wrote(working);
  await a.waitForFunction(file=>window.__firstDraft.state.path===file,working);
  check('Writer notes survive as decimal footnotes, a custom symbol and a separate Roman endnote',
    (await state(a)).path===working && (await markers(a)).join('|')==='1|*|i|2');
  check('Footnotes and endnotes have separate lists in the continuous editor',
    await a.locator('#editor-scroll section[data-kind=footnote] li').count()===3 &&
    await a.locator('#editor-scroll section[data-kind=endnote] li').count()===1);
  const first=a.locator('section[data-kind=footnote] li').first();
  check('A multi-paragraph Writer footnote retains its named character style and link',
    await first.locator('.fd-endnote-text p').count()===2 && await first.locator('.fd-endnote-text a').getAttribute('href')==='https://example.org/interview' &&
    await first.getByText('Field Notes',{exact:true}).evaluate(e=>getComputedStyle(e).fontStyle)==='italic');
  await first.getByRole('button').click();
  check('The opening letters of a hanging-indent Writer footnote can paint into its margin',
    await a.locator('#fd-note-panel .ProseMirror > p').first().evaluate(p => {
      const style = getComputedStyle(p), r = document.createRange();
      r.setStart(p.firstChild,0); r.setEnd(p.firstChild,1);
      return parseFloat(style.textIndent)<0 && style.contentVisibility==='visible' &&
        r.getBoundingClientRect().left >= p.closest('.ProseMirror').getBoundingClientRect().left;
    }));
  if (process.env.FD_TEST_OUTPUT) await a.locator('#fd-note-panel').screenshot({path:join(dir,'footnote-popup.png')});
  const notePopup = a.locator('#fd-note-panel:popover-open');
  check('An imported footnote has a red heading and Done button',await popupAccent(notePopup,'rgb(163, 47, 59)'));
  check('The popup preserves the manuscript ink in a styled Writer footnote',
    await notePopup.locator('.ProseMirror p').first().evaluate(el=>getComputedStyle(el).color) ===
    await first.locator('.fd-endnote-text p').first().evaluate(el=>getComputedStyle(el).color));
  check('The popup identifies an actual footnote',await a.locator('#fd-note-panel h2').innerText()==='Footnote 1');
  await a.locator('#fd-note-panel .ProseMirror').press('Control+End');
  await a.keyboard.insertText(' Revised in 1st Draft.');
  await a.keyboard.press('Escape');
  const endEntry = a.locator('section[data-kind=endnote] li').first();
  await endEntry.getByRole('button').click();
  check('The shared popup switches from red to purple when editing an endnote',
    await notePopup.getByRole('heading').innerText() === 'Endnote i' && await popupAccent(notePopup,'rgb(104, 61, 149)'));
  if (process.env.FD_TEST_OUTPUT) await notePopup.screenshot({path:join(dir,'endnote-popup.png')});
  await notePopup.getByRole('button',{name:'Done',exact:true}).click();
  await menu(a,'edit-edit-endnote');
  check('Edit Note at Cursor opens the same purple endnote after Done returns to its reference',
    await notePopup.getByRole('heading').innerText() === 'Endnote i' && await popupAccent(notePopup,'rgb(104, 61, 149)'));
  await a.keyboard.press('Escape');
  await a.evaluate(()=>{const e=window.__firstDraft.editor;e.commands.select(1,17);e.focus();});
  await menu(a,'edit-add-comment');
  const comment = a.locator('#fd-comment-bubble:popover-open');
  check('Notes → Add Comment has a green heading and Done button',
    await comment.getByRole('heading').innerText() === 'Add Comment' && await popupAccent(comment,'rgb(36, 99, 72)'));
  if (process.env.FD_TEST_OUTPUT) await comment.screenshot({path:join(dir,'comment-popup.png')});
  await comment.getByRole('button',{name:'Done',exact:true}).click();
  await a.locator('#editor .ProseMirror p').first().click();
  await a.evaluate(()=>{const e=window.__firstDraft.editor;e.commands.select(1,1);e.focus();});
  await menu(a,'edit-insert-footnote');
  await a.locator('#fd-note-panel .ProseMirror').waitFor();
  check('Notes → Insert Footnote restores the red accent after the endnote and comment',
    await notePopup.getByRole('heading').innerText() === 'Footnote 1' && await popupAccent(notePopup,'rgb(163, 47, 59)'));
  await a.keyboard.insertText('New first footnote.');await a.keyboard.press('Escape');
  check('Inserting before existing notes renumbers only the footnotes and leaves the custom mark in place',
    (await markers(a)).join('|')==='1|2|*|i|3' && (await first.innerText()).includes('New first footnote.'));
  await picker(null);await menu(a,'file-save');
  await a.waitForFunction(()=>!window.__firstDraft.state.dirty);
  check('Ctrl+S updates the Writer file as native ODT without opening Save As',
    !(await app.evaluate(()=>globalThis.nativeTestDialog)) && (await state(a)).path===working &&
    /Revised in 1st Draft/.test(content(working)));
  copyFileSync(working,join(dir,'Edited-notes.odt'));
  const parts=unzipSync(readFileSync(working)),styles=strFromU8(parts['styles.xml']);
  check('Writer page size, asymmetric margins, note settings and document title survive the edit',
    styles.includes('8.2681in') && styles.includes('11.6929in') && styles.includes('fo:break-before="page"') &&
    /style:num-format="i"/.test(styles) && strFromU8(parts['meta.xml']).includes('Fieldwork manuscript'));
  check('The file contains distinct native note classes and the original special label',
    (content(working).match(/text:note-class="footnote"/g)||[]).length===4 &&
    (content(working).match(/text:note-class="endnote"/g)||[]).length===1 && content(working).includes('text:label="*"'));
  const b=await fresh(a);
  await a.locator('#editor .ProseMirror').press('Control+a');await clip(a,'copy');
  await b.locator('#editor .ProseMirror').focus();await clip(b,'paste');
  await b.waitForFunction(()=>document.querySelectorAll('#editor sup[data-fd-note]').length===5);
  check('Copying across manuscripts keeps both note kinds and the symbol, using destination numbering',
    (await markers(b)).join('|')==='1|2|*|1|3' && await b.locator('section[data-kind=footnote] li').count()===4);
  const aKeys=await a.locator('#editor sup[data-fd-note]').evaluateAll(xs=>xs.map(e=>e.dataset.fdNote));
  const bKeys=await b.locator('#editor sup[data-fd-note]').evaluateAll(xs=>xs.map(e=>e.dataset.fdNote));
  check('Pasted notes have independent identities', bKeys.every(k=>!aKeys.includes(k)));
  const html=join(dir,'Fieldwork.html');
  await typeBody(a,'HTML export test. ');await picker(html);await menu(a,'file-export-html');await wrote(html);
  check('HTML export keeps the ODT active and unsaved edits dirty',
    (await state(a)).dirty && (await state(a)).path===working && readFileSync(html,'utf8').includes('data-fd-kind="footnote"'));
  const old=join(dir,'Old draft.htm');copyFileSync(html,old);
  const h=await fresh(a);await open(h,old);
  check('An older HTML draft opens with both note types, links and its numbering conventions',
    !(await state(h)).path && (await markers(h)).join('|')==='1|2|*|i|3');
  const migrated=join(dir,'Old draft.odt');await picker(migrated);await menu(h,'file-save');await wrote(migrated);
  check('The first Save migrates an HTML draft to ODT and preserves the original HTML',
    (await app.evaluate(()=>globalThis.nativeTestDialog.defaultPath))===migrated && readFileSync(old).equals(readFileSync(html)));
  const broken=await fresh(h);await open(broken,protectedFile);await notice(broken).waitFor();
  if (process.env.FD_TEST_OUTPUT) await notice(broken).screenshot({path:join(dir,'working-copy.png')});
  check('Opening a Writer document with tracked changes says they were accepted',
    !(await state(broken)).path && /Opened as a copy/.test(await notice(broken).innerText()) && /Tracked changes were accepted\./.test(await notice(broken).innerText()));
  await notice(broken).getByRole('button').click();
  await typeBody(broken,'Working copy. ');
  await picker(null);await menu(broken,'file-save');
  for(let i=0;i<80&&!await app.evaluate(()=>globalThis.nativeTestDialog);i++) await broken.waitForTimeout(40);
  assert.equal(await app.evaluate(()=>globalThis.nativeTestDialog?.defaultPath),join(dir,'Archive - 1st Draft.odt'),
    JSON.stringify({document:await state(broken),notice:await notice(broken).innerText().catch(()=>''), dialog:await app.evaluate(()=>globalThis.nativeTestDialog)}));
  check('Canceling a protected Save preserves edits and proposes a distinct filename',
    (await state(broken)).dirty && (await app.evaluate(()=>globalThis.nativeTestDialog?.defaultPath))===join(dir,'Archive - 1st Draft.odt'));
  await picker(protectedFile);await menu(broken,'file-save-as');await notice(broken).waitFor();
  check('Selecting the protected original by hand is refused and leaves it byte-for-byte intact',
    readFileSync(protectedFile).equals(original) && (await state(broken)).dirty);
  await notice(broken).getByRole('button').click();
  const safe=join(dir,'Archive - 1st Draft.odt');await picker(safe);await menu(broken,'file-save');await wrote(safe);
  await broken.waitForFunction(()=>!window.__firstDraft.state.dirty);
  check('Saving a separate working copy retains native notes and preserves the Writer original',
    (await state(broken)).path===safe && readFileSync(protectedFile).equals(original) &&
    content(safe).includes('Working copy.') && content(safe).includes('text:note-class="footnote"'));
  await picker(protectedFile);await menu(broken,'file-clean-copy');await notice(broken).waitFor();
  check('Clean Copy also protects the source after the working copy has its own filename',readFileSync(protectedFile).equals(original));
  await notice(broken).getByRole('button').click();
  // The copy itself is open in this window, and would come to the front.
  const second=join(dir,'Archive again.odt');copyFileSync(safe,second);
  const after=await fresh(broken);await open(after,second);
  check('Reopening the independent ODT permits normal editing and in-place Save',(await state(after)).path===second && !await notice(after).isVisible());
  const changed=unzipSync(readFileSync(working));
  changed['content.xml']=strToU8(strFromU8(changed['content.xml']).replace('Opening passage.','Changed outside.'));
  changed['styles.xml']=strToU8(strFromU8(changed['styles.xml']).replaceAll('style:num-format="i"','style:num-format="I"'));
  changed.mimetype=[changed.mimetype,{level:0}];
  const external=zipSync(changed);writeFileSync(working,external);
  await menu(a,'file-save');await notice(a).waitFor();
  check('An edit made in another app while the file is open survives an attempted overwrite',
    (await state(a)).dirty && readFileSync(working).equals(Buffer.from(external)) && (await notice(a).innerText()).includes('changed on disk'));
  await notice(a).getByRole('button').click();
  const reread=await fresh(a);await open(reread,working);
  check('External ODF edits are authoritative when a 1st Draft manuscript is reopened',
    (await reread.locator('#editor').innerText()).includes('Changed outside.') && (await markers(reread)).includes('I'));
  const byPage=join(dir,'Page numbering.odt');
  const byPageParts=unzipSync(readFileSync('tests/writer-notes.odt'));
  byPageParts['styles.xml']=strToU8(strFromU8(byPageParts['styles.xml']).replace('text:start-numbering-at="document"','text:start-numbering-at="page"'));
  byPageParts.mimetype=[byPageParts.mimetype,{level:0}];
  writeFileSync(byPage,zipSync(byPageParts));
  const pageNotes=await fresh(reread);await open(pageNotes,byPage);
  check('Pageless drafting still has a continuous footnote sequence for Writer per-page numbering',
    (await markers(pageNotes)).join('|')==='1|*|i|2');
  if (await notice(pageNotes).isVisible()) await notice(pageNotes).getByRole('button').click();
  await typeBody(pageNotes,'Per-page test. ');
  const byPageCopy=join(dir,'Page numbering - 1st Draft.odt');
  await picker(byPageCopy);await menu(pageNotes,'file-save');await wrote(byPageCopy);
  check('The saved copy carries Writer’s per-page restart setting',
    strFromU8(unzipSync(readFileSync(byPageCopy))['styles.xml']).includes('text:start-numbering-at="page"'));
  check('No renderer exceptions', errors.length===0);
  console.log(checks+' native ODT checks passed.');
} finally {await app.evaluate(({app})=>app.exit(0)).catch(()=>{});}

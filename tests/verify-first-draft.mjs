// The Electron UI exercises the application. Only native file and confirmation
// dialogs are answered by the test so it can run unattended.
import { includeToolbarCommands } from './toolbar-profile.mjs';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,renameSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {_electron} from 'playwright-core';
import {unzipSync,strFromU8} from 'fflate';

const dir=mkdtempSync(join(tmpdir(),'first-draft-'));
includeToolbarCommands(dir, 'footnote', 'endnote', 'taskList');
const output=process.env.FD_TEST_OUTPUT || dir;
mkdirSync(output,{recursive:true});
mkdirSync(join(dir,'Styles'));
const markdown=join(dir,'Research notes.md'), odt=join(output,'Research notes.odt');
const source=[
  '# First heading','## Second heading','### Third heading','#### Fourth heading','##### Fifth heading','###### Sixth heading',
  '> Quoted material.','Here is `sample` with **emphasis**.','```text\nfirst line\n  second line\n```',
  '- ordinary item\n- [x] completed\n- [ ] pending','1. ordinary number','Review passage','Body tail'
].join('\n\n');
writeFileSync(markdown,source);
const template=join(dir,'Styles','Teaching.1stS');
writeFileSync(template,JSON.stringify({version:3,styles:{
  body:{name:'Body Text',kind:'paragraph',role:'paragraph',props:{fontSizePt:15}},
  seminar:{name:'Seminar',kind:'paragraph',role:'paragraph',props:{fontFamily:'Georgia',fontSizePt:26}}
}}));
const version=JSON.parse(readFileSync(new URL('../package.json',import.meta.url))).version;
const errors=[];
const app=await _electron.launch({args:[resolve(process.env.FD_TEST_ENTRY || '.'),'--no-sandbox','--disable-gpu'],env:{...process.env,FD_PORTABLE_DIR:dir}});
async function ready(p) {
  p.setDefaultTimeout(7000);
  p.on('pageerror',e=>{errors.push(String(e)); console.error(e);});
  await p.locator('#toolbar [data-item=bold]').waitFor();
  await p.waitForFunction(()=>window.__firstDraft);
  return p;
}
async function menu(p,id) {
  const win=await app.browserWindow(p);
  const target=await win.evaluate(w=>w.id);
  await win.dispose();
  await app.evaluate(({Menu,BrowserWindow},[target,id])=>{
    const w=BrowserWindow.fromId(target); w.focus(); Menu.getApplicationMenu().getMenuItemById(id).click({},w);
  },[target,id]);
}
async function picker(file,mode='open') {
  await app.evaluate(({dialog},[file,mode])=>{
    const method=mode==='open'?'showOpenDialog':'showSaveDialog';
    dialog[method]=async (_win,options)=>{
      globalThis.lastPicker=options;
      return mode==='open'?{canceled:false,filePaths:[file]}:{canceled:false,filePath:file};
    };
  },[file,mode]);
}
const manuscript=p=>p.locator('#editor .ProseMirror');
const location=p=>p.locator('#fd-file-location');
const notes=p=>p.locator('#editor sup[data-fd-note] a');
async function select(p,text,portion='all') {
  await p.evaluate(([text,portion])=>{
    const e=window.__firstDraft.editor;
    let start;
    e.state.doc.descendants((n,pos)=>{if (start===undefined && n.isText && n.text.includes(text)) start=pos+n.text.indexOf(text);});
    if (start===undefined) throw Error('Missing text: '+text);
    e.focus();
    e.commands.select(portion==='end'?start+text.length:start,portion==='start'?start:start+text.length);
  },[text,portion]);
}
async function reviewFixture(p) {
  await select(p,'Review passage');
  await p.locator('#toolbar [data-item=comment]').click();
  await p.locator('#fd-comment-bubble textarea').fill('Check the citation.');
  await p.locator('#fd-comment-bubble [data-done]').click();
  for(const kind of ['footnote','endnote']) {
    await select(p,'Review passage','end');
    await p.locator('#toolbar [data-item='+kind+']').click();
    await p.locator('#fd-note-panel .ProseMirror').waitFor();
    await p.keyboard.insertText('An editable '+kind+'.');
    await p.locator('#fd-note-panel [data-note-done]').click();
  }
}
async function rangeWithNotes(p) {
  await p.evaluate(()=>{
    const e=window.__firstDraft.editor;
    e.state.doc.descendants((n,pos)=>{if(n.isTextblock && n.textContent==='Review passage') {
      e.focus(); e.commands.select(pos+1,pos+n.nodeSize-1);
    }});
  });
}
async function answer(review=0,revert=0) {
  await app.evaluate(({dialog},[review,revert])=>{
    globalThis.warnings=[];
    dialog.showMessageBox=async (_w,opts)=>{globalThis.warnings.push(opts);
      return {response:opts.title==='Remove annotated text?'?review:revert};};
  },[review,revert]);
}
async function newPage(p) {
  const next=app.waitForEvent('window'); await menu(p,'file-new'); return ready(await next);
}
async function setStyles(p,kind,id,name,size) {
  await menu(p,kind==='character'?'styles-character':'styles-manage');
  const panel=p.locator('#fd-styles-overlay');
  await panel.locator('header select').selectOption(id);
  await panel.locator('#fd-style-name').fill(name);
  await panel.locator('[data-field="fontSizePt"]').fill(String(size));
  await panel.locator('#fd-styles-ok').click();
}
try {
  const p=await ready(await app.firstWindow());
  await answer();
  const ids=await app.evaluate(({Menu})=>Menu.getApplicationMenu().items.map(i=>[i.label,i.submenu.items.map(s=>s.id||s.label)]));
  const file=ids.find(([label])=>label==='File')[1];
  assert.equal(file[file.indexOf('file-save-as')+1],'file-revert');
  // 3.11.0: About became Help; the version is its last, grayed line.
  assert.equal(ids.some(([label])=>label==='About'),false);
  assert.deepEqual(ids.find(([label])=>label==='Help')[1],['help-guide','help-shortcuts','help-licenses','','help-version']);
  assert.deepEqual(await app.evaluate(({Menu})=>{ const item=Menu.getApplicationMenu().getMenuItemById('help-version'); return [item.label,item.enabled]; }),['1st Draft '+version,false]);
  assert.equal(await location(p).innerText(),'Untitled');
  await picker(markdown); await menu(p,'file-open');
  await p.waitForFunction(path=>document.querySelector('#fd-file-location').textContent===path,markdown);
  assert.ok((await app.evaluate(()=>globalThis.lastPicker.filters)).some(f=>f.extensions.includes('md')));
  await select(p,'Body tail','end');
  await p.keyboard.insertText(' change before saving');
  await answer(0,1);
  renameSync(markdown,markdown+'.away');
  await menu(p,'file-revert');
  await p.locator('#statusbar').getByText(/Could not revert/).waitFor();
  assert.ok(await manuscript(p).innerText().then(t=>t.includes('change before saving')));
  assert.ok(await p.evaluate(()=>window.__firstDraft.state.dirty));
  renameSync(markdown+'.away',markdown);
  await menu(p,'file-revert');
  await p.waitForFunction(()=>!window.__firstDraft.state.dirty && !window.__firstDraft.editor.getText().includes('change before saving'));
  assert.equal(await p.evaluate(()=>window.__firstDraft.state.importedFrom),markdown);
  const m=await p.evaluate(()=>window.__firstDraft.styles.getManifest());
  for(const id of ['h1','h2','h3','h4','h5','h6','quote','codeBlock','inlineCode'])
    assert.ok(m.styles[id] && m.defaults[id]===id,id);
  assert.equal(await manuscript(p).locator('pre').innerText(),'first line\n  second line');
  assert.equal(await manuscript(p).locator('p code').innerText(),'sample');
  assert.equal(await manuscript(p).locator('input[type=checkbox]:checked').count(),1);
  await setStyles(p,'paragraph','codeBlock','Source excerpt',17);
  await setStyles(p,'character','inlineCode','Inline excerpt',14);
  console.log('PASS Markdown file import, extracted named styles, editable block and inline code');
  await p.evaluate(()=>{
    const styles=window.__firstDraft.styles;
    styles.setStyleProps('h1',{fontSizePt:27,fontFamily:'Georgia'}); styles.applyStyles();
  });
  for(const [label,list,role] of [['First heading','orderedList','h1'],['Second heading','bulletList','h2'],['Third heading','taskList','h3']]) {
    await select(p,label,'end'); await p.locator('#toolbar [data-item='+list+']').click();
    const block=manuscript(p).locator('li '+role).filter({hasText:label});
    await block.waitFor();
    const [text,marker]=await block.evaluate(n=>{
      const item=n.closest('li'),box=item.querySelector(':scope > input');
      return [getComputedStyle(n), box?getComputedStyle(box):getComputedStyle(item,'::marker')].map(s=>[s.fontFamily,s.fontSize,s.fontWeight]);
    });
    assert.deepEqual(marker,text,[list,text,marker].join(' '));
  }
  await select(p,'ordinary item','end');
  await p.locator('#toolbar [data-item=heading]').click();
  await p.locator('#toolbar [data-option=h1]').click();
  const restyled=manuscript(p).locator('li h1').filter({hasText:'ordinary item'});
  assert.equal(await restyled.evaluate(n=>getComputedStyle(n.closest('li'),'::marker').fontSize),'36px');
  await select(p,'first line','start');
  await p.locator('#toolbar [data-item=taskList]').click();
  const listedCode=manuscript(p).locator('li pre');
  assert.equal(await listedCode.innerText(),'first line\n  second line');
  const boxSize=await listedCode.evaluate(n=>[
    getComputedStyle(n.closest('li').querySelector('input')).fontSize, getComputedStyle(n).fontSize
  ]);
  assert.equal(boxSize[0],boxSize[1]);
  console.log('PASS all three lists start on headings and their markers follow paragraph typography');
  await menu(p,'file-settings');
  const prefs=p.locator('#fd-settings');
  await picker(template); await prefs.locator('[data-choose-style]').click();
  await prefs.getByText('Teaching.1stS',{exact:false}).waitFor();
  assert.equal(await prefs.locator('[name=footnoteFormat]').count(),0,'note numbering is no longer among the settings');
  assert.equal(await prefs.locator('[data-apply]').innerText(),'OK');
  await prefs.locator('[data-apply]').click(); await prefs.waitFor({state:'hidden'});
  // 3.11.0: the numbering is the document's, on Notes → Note Numbering….
  await menu(p,'notes-numbering');
  const numbering=p.locator('#fd-note-numbering');
  await numbering.locator('[name=footnoteFormat]').selectOption('a');
  await numbering.locator('[data-apply]').click(); await numbering.waitFor({state:'hidden'});
  await reviewFixture(p);
  assert.deepEqual((await notes(p).allTextContents()).sort(),['1','a']);
  const fresh=await newPage(p);
  await fresh.waitForFunction(()=>window.__firstDraft.styles.getManifest().styles.seminar);
  assert.equal(await fresh.evaluate(()=>window.__firstDraft.editor.state.doc.attrs.noteSettings.footnote['style:num-format']),'a');
  assert.equal(await fresh.evaluate(()=>window.__firstDraft.state.dirty),false);
  await manuscript(fresh).click(); await fresh.keyboard.insertText('Custom list paragraph');
  await select(fresh,'Custom list paragraph','end');
  await fresh.locator('#toolbar [data-item=heading]').click();
  await fresh.locator('#toolbar [data-option=seminar]').click();
  for (const list of ['orderedList','bulletList','taskList']) {
    await fresh.locator('#toolbar [data-item='+list+']').click();
    const font=await fresh.locator('#editor li').evaluate(li=>{
      const box=li.querySelector(':scope > input'), style=box?getComputedStyle(box):getComputedStyle(li,'::marker');
      return [style.fontFamily,parseFloat(style.fontSize)];
    });
    assert.equal(font[0],'Georgia'); assert.ok(Math.abs(font[1]-26*96/72)<0.01);
    await fresh.locator('#toolbar [data-item='+list+']').click();
  }
  await menu(fresh,'file-settings');
  await fresh.locator('#fd-settings [name=styleSource][value=default]').check();
  await fresh.locator('#fd-settings [data-apply]').click();
  await fresh.locator('#fd-settings').waitFor({state:'hidden'});
  const standard=await newPage(fresh);
  assert.deepEqual(await standard.evaluate(()=>Object.keys(window.__firstDraft.styles.getManifest().styles)),['body','h1','h2','h3','h4','quote','codeBlock']);
  assert.ok(await p.evaluate(()=>window.__firstDraft.styles.getManifest().styles.h1));
  await manuscript(standard).click(); await standard.keyboard.insertText('Anchor at the boundary');
  await select(standard,'the boundary','start');
  await standard.locator('#toolbar [data-item=comment]').click();
  await standard.locator('#fd-comment-bubble textarea').fill('A point comment');
  await standard.locator('#fd-comment-bubble [data-done]').click();
  await answer();
  await select(standard,'the boundary');
  await standard.keyboard.press('Control+x');
  assert.ok(await manuscript(standard).innerText().then(text=>text.includes('the boundary')));
  let single=await app.evaluate(()=>globalThis.warnings);
  assert.equal(single.length,1); assert.match(single[0].message,/1 comment/);
  await answer(1);
  await select(standard,'the boundary');
  await standard.keyboard.press('Control+x');
  await standard.waitForFunction(()=>!window.__firstDraft.editor.getText().includes('the boundary'));
  assert.equal(await standard.evaluate(()=>window.__firstDraft.editor.state.doc.attrs.comments.length),0);
  console.log('PASS shared note button, separate numbering, portable startup template and factory Default');
  await p.bringToFront(); await picker(odt,'save'); await menu(p,'file-save');
  await p.waitForFunction(file=>window.__firstDraft.state.path===file,odt);
  assert.equal(await location(p).textContent(),odt);
  assert.equal(readFileSync(markdown,'utf8'),source);
  assert.equal(await app.evaluate(()=>globalThis.lastPicker.defaultPath),join(dir,'Research notes.odt'));
  const packageFiles=unzipSync(readFileSync(odt));
  const content=strFromU8(packageFiles['content.xml']), styles=strFromU8(packageFiles['styles.xml']);
  assert.match(content,/text:note-class="footnote"/); assert.match(content,/text:note-class="endnote"/);
  assert.match(content,/text:note-citation>a</);
  assert.match(styles,/Source excerpt/); assert.match(styles,/Inline excerpt/);
  assert.match(strFromU8(packageFiles['meta.xml']).replaceAll('&amp;','&'),new RegExp('1st Draft '+version));
  assert.equal(await location(p).getAttribute('title'),odt);
  const original=await p.evaluate(()=>window.__firstDraft.editor.state.doc.toJSON());
  await answer(0);
  await rangeWithNotes(p); await p.keyboard.press('Delete');
  assert.deepEqual(await p.evaluate(()=>window.__firstDraft.editor.state.doc.toJSON()),original);
  let warnings=await app.evaluate(()=>globalThis.warnings);
  assert.equal(warnings.length,1);
  assert.match(warnings[0].message,/1 footnote.*1 endnote.*1 comment/);
  assert.equal(warnings[0].defaultId,0);
  await rangeWithNotes(p); await p.keyboard.insertText('replacement');
  assert.equal(await manuscript(p).getByText('Review passage',{exact:false}).count(),1);
  assert.deepEqual(await p.evaluate(()=>window.__firstDraft.editor.state.doc.toJSON()),original);
  await answer(1);
  await rangeWithNotes(p); await p.keyboard.press('Backspace');
  await p.waitForFunction(()=>!document.querySelector('#editor sup[data-fd-note]'));
  assert.ok(await p.evaluate(()=>window.__firstDraft.editor.state.doc.attrs.comments[0].orphan));
  await p.keyboard.press('Control+z');
  await p.waitForFunction(()=>document.querySelectorAll('#editor sup[data-fd-note]').length===2);
  assert.equal(await p.evaluate(()=>!!window.__firstDraft.editor.state.doc.attrs.comments[0].orphan),false);
  assert.equal((await app.evaluate(()=>globalThis.warnings)).length,1);
  await answer();
  await select(p,'Body tail','end'); await p.keyboard.insertText(' unsaved suffix');
  await menu(p,'file-revert');
  await p.waitForFunction(()=>window.__firstDraft.editor.state.doc.textContent.includes('unsaved suffix'));
  await answer(0,1);
  await menu(p,'file-revert');
  await p.waitForFunction(()=>!window.__firstDraft.state.dirty && !window.__firstDraft.editor.state.doc.textContent.includes('unsaved suffix'));
  assert.equal(await location(p).textContent(),odt);
  assert.equal(await manuscript(p).locator('pre').innerText(),'first line\n  second line');
  assert.equal(await manuscript(p).locator('p code').innerText(),'sample');
  assert.equal(await manuscript(p).locator('li h1').count(),2);
  assert.equal(await manuscript(p).locator('li pre').count(),1);
  assert.equal(await p.evaluate(()=>window.__firstDraft.styles.getManifest().styles.codeBlock.props.fontSizePt),17);
  assert.equal(await p.evaluate(()=>window.__firstDraft.styles.getManifest().styles.inlineCode.props.fontSizePt),14);
  assert.equal(await p.evaluate(()=>window.__firstDraft.editor.commands.undo.can()),false);
  assert.deepEqual((await notes(p).allTextContents()).sort(),['1','a']);
  assert.deepEqual(errors,[]);
  console.log('PASS native ODT save, path, independent anchor warnings, Cancel, Continue, Undo, Revert and complete ODT reopen');
} finally {
  await app.evaluate(({app})=>app.exit(0)).catch(()=>{});
}

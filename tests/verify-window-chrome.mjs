// Exercises the visible application menus, real editor selections and Chromium's
// spelling menu. On Linux an installed Chromium/Hunspell .bdic allows offline QA.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {execFileSync} from 'node:child_process';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {strFromU8,unzipSync} from 'fflate';
import {_electron} from 'playwright-core';
import catalog from '../shared/theme.js';
import { readClipboard } from './clipboard.mjs';

const root=mkdtempSync(join(tmpdir(),'1st Draft chrome '));
const out=resolve(process.env.FD_TEST_OUTPUT || join(root,'check'));
mkdirSync(out,{recursive:true});
const dictionary = process.env.FD_SPELL_DICTIONARY || '/usr/share/hunspell-bdic/en_US.bdic';
let server, dictUrl, app;
if (existsSync(dictionary)) {
  const bytes = readFileSync(dictionary);
  server=createServer((_req,res)=>{res.setHeader('Content-Type','application/octet-stream');res.end(bytes);});
  await new Promise(done=>server.listen(0,'127.0.0.1',done));
  dictUrl='http://127.0.0.1:'+server.address().port+'/';
}
const errors=[];
const body=p=>p.locator('#editor .ProseMirror');
const bar=p=>p.getByRole('menubar');
const item=(p,name)=>p.locator('.fd-menu-popup:popover-open').getByRole('menuitem',{name,exact:true});
const menu=(p,name)=>bar(p).getByRole('menuitem',{name,exact:true}).click();
const text=p=>p.evaluate(()=>window.__firstDraft.editor.getText());
const selected=p=>p.evaluate(()=>getSelection().toString());
const dialog=(p,id)=>p.locator('#'+id);
const source=resolve(process.env.FD_TEST_ENTRY || '.');
const screenshot=(p,name)=>p.screenshot({path:join(out,name+'.png')});
const saved=file=>strFromU8(unzipSync(readFileSync(file))['content.xml']).replaceAll('<text:s/>',' ');
function readTheme(name) { return JSON.parse(readFileSync(new URL('../Themes/'+name+'.1stT',import.meta.url))); }

async function ready(p) {
  p.on('pageerror',e=>errors.push(e.message));
  p.setDefaultTimeout(7500); await p.emulateMedia({colorScheme:null});
  await bar(p).waitFor(); return p;
}
async function focus(p) {
  const w=await app.browserWindow(p); await w.evaluate(bw=>bw.focus()); await w.dispose();
  await p.waitForFunction(()=>document.hasFocus());
}
async function saveTo(p,path) {
  await app.evaluate(({dialog}, path)=>{
    const orig=dialog.showSaveDialog;
    dialog.showSaveDialog=async()=>{dialog.showSaveDialog=orig;return {canceled:false,filePath:path};};
  },path);
  await p.keyboard.press('Control+Shift+s');
  await p.waitForFunction(()=>!window.__firstDraft.state.dirty);
  assert.ok(existsSync(path));
}
async function choose(p,from,to) {
  await p.evaluate(([from,to])=>{const ed=window.__firstDraft.editor;ed.commands.select(from,to);ed.view.focus();},[from,to]);
}
async function wordPoint(p,word,last=false) {
  return p.evaluate(({word,last})=>{
    const walk=document.createTreeWalker(document.querySelector('#editor .ProseMirror'),NodeFilter.SHOW_TEXT);
    let n,point;
    while(n=walk.nextNode()) {
      const at=last?n.data.lastIndexOf(word):n.data.indexOf(word);
      if(at<0)continue;
      const range=document.createRange();range.setStart(n,at);range.setEnd(n,at+word.length);
      const r=range.getBoundingClientRect();point={x:r.x+r.width/2,y:r.y+r.height/2};
      if(!last)break;
    }
    if(!point)throw Error('Word missing '+word);
    return point;
  },{word,last});
}
async function right(p,word,last=false) {
  const {x,y}=await wordPoint(p,word,last);await p.mouse.click(x,y,{button:'right'});
  await p.getByRole('menu',{name:'Context menu'}).waitFor();
}
async function setMode(p,dark) {
  if(await p.evaluate(()=>matchMedia('(prefers-color-scheme:dark)').matches)===dark)return;
  await menu(p,'Styles');await p.getByRole('menuitemcheckbox',{name:'Dark Mode'}).click();
  await p.waitForFunction(d=>matchMedia('(prefers-color-scheme:dark)').matches===d,dark);
}
async function assertOverlay(p,bg,ink) {
  const w=await app.browserWindow(p);
  try {
    for(let i=0;i<100;i++){
      const v=await w.evaluate(bw=>bw.lastTestOverlay);
      if(v?.color===bg && v?.symbolColor===ink)return;
      await new Promise(done=>setTimeout(done,25));
    }
    assert.deepEqual(await w.evaluate(bw=>bw.lastTestOverlay),{color:bg,symbolColor:ink,height:32});
  } finally { await w.dispose(); }
}

try {
  app=await _electron.launch({args:[source,'--no-sandbox','--disable-gpu',...(process.env.FD_QA_SCALE?['--force-device-scale-factor='+process.env.FD_QA_SCALE]:[])],
    env:{...process.env,FD_PORTABLE_DIR:root}});
  const a=await ready(await app.firstWindow()); await focus(a);
  await app.evaluate(({BrowserWindow,session},url)=>{
    const update=BrowserWindow.prototype.setTitleBarOverlay;
    BrowserWindow.prototype.setTitleBarOverlay=function(options){this.lastTestOverlay=options;return update.call(this,options);};
    if (url) {
      session.defaultSession.setSpellCheckerDictionaryDownloadURL(url);
      session.defaultSession.setSpellCheckerLanguages([]);
      session.defaultSession.setSpellCheckerLanguages(['en-US']);
    }
  },dictUrl);
  assert.deepEqual(await bar(a).getByRole('menuitem').allTextContents(),['File','Edit','Format','Styles','Notes','Help']);
  await body(a).click();await a.keyboard.insertText('Copper ink. The second word is copper.');
  await choose(a,1,7);
  await a.keyboard.press('Alt+f');
  await item(a,'Open Recent').waitFor();
  await item(a,'Open Recent').focus();
  await item(a,'Open Recent').press('Home');
  await a.keyboard.press('ArrowDown');await a.keyboard.press('ArrowDown');await a.keyboard.press('ArrowRight');
  await item(a,'No recent files').waitFor();
  assert.equal(await item(a,'No recent files').getAttribute('aria-disabled'),'true');
  await a.keyboard.press('Escape');await a.keyboard.press('Escape');
  assert.equal(await selected(a),'Copper');
  assert.ok(await body(a).evaluate(el=>el===document.activeElement));
  await a.keyboard.press('F10');await a.keyboard.press('ArrowRight');await a.keyboard.press('ArrowDown');
  await item(a,'Undo').waitFor();await a.keyboard.press('Escape');
  await menu(a,'Format');await item(a,'Italic').click();
  await a.waitForFunction(()=>/<(?:i|em)>Copper<\/(?:i|em)>/.test(window.__firstDraft.editor.getHTML()));
  assert.equal(await selected(a),'Copper');
  await right(a,'Copper');await item(a,'Bold').click();
  await a.waitForFunction(()=>['strong','b'].some(s=>document.querySelector('#editor '+s)?.textContent==='Copper'));
  console.log('PASS menu order, keyboard switching, nested menus, disabled rows, Escape and exact selection for both menu types');

  const left=join(root,'Field notes.odt'), other=join(root,'Second.odt');
  await saveTo(a,left);
  const secondEvent=app.waitForEvent('window');await a.keyboard.press('Control+n');
  const b=await ready(await secondEvent);await focus(b);await body(b).click();await b.keyboard.insertText('Second manuscript');await saveTo(b,other);
  await focus(a);await body(a).press('Control+End');await a.keyboard.insertText(' Added to the first alone.');
  await a.keyboard.press('Control+s');await a.waitForFunction(()=>!window.__firstDraft.state.dirty);
  assert.match(saved(left),/first alone/);assert.doesNotMatch(saved(other),/first alone/);
  assert.match(await a.locator('#fd-window-title').textContent(),/Field notes\.odt — 1st Draft/);
  await a.keyboard.insertText(' Draft');await a.waitForFunction(()=>document.querySelector('#fd-window-title').textContent.includes(' *'));
  await menu(a,'File');await item(a,'Open Recent').hover();
  await a.locator('.fd-menu-popup:popover-open').getByRole('menuitem',{name:new RegExp('Second\\.odt')}).waitFor();
  await a.keyboard.press('Escape');await a.keyboard.press('Escape');
  console.log('PASS actual Ctrl+N and Ctrl+S, recent file submenu, per-document title, and unsaved marker');

  if (dictUrl) {
  const spellText='One teh example and another teh example.';
  await body(b).click();await focus(b);
  await b.evaluate(s=>window.__firstDraft.loadFileText('<p>'+s+'</p>',null),spellText);
  await body(b).press('Control+End');await b.keyboard.insertText(' ');
  let suggestion=false;
  for(let i=0;i<25;i++) {
    await right(b,'teh',true);
    if(await item(b,'the').count()){suggestion=true;break;}
    await b.keyboard.press('Escape');await new Promise(done=>setTimeout(done,200));
  }
  assert.ok(suggestion,'Chromium must supply a spelling suggestion (set FD_SPELL_DICTIONARY on Linux)');
  await item(b,'the').click();
  await b.waitForFunction(()=>window.__firstDraft.editor.getText().includes('another the example'));
  assert.match(await text(b),/One teh example/);
  await right(b,'teh');await item(b,'Ignore').click();
  await b.waitForFunction(()=>window.__firstDraft.ignoredWords().includes('teh'));
  await a.waitForFunction(()=>window.__firstDraft.ignoredWords().includes('teh'));
  await choose(b,5,8);await b.keyboard.press('Shift+F10');
  await b.getByRole('menu',{name:'Context menu'}).waitFor();
  await b.keyboard.press('Escape');
  assert.equal(await selected(b),'teh');
  console.log('PASS Chromium spelling suggestion changes only the clicked occurrence, Ignore reaches every open window, and Shift+F10 restores the selection');
  } else console.log('SKIP Chromium spelling suggestions (no dictionary; set FD_SPELL_DICTIONARY to an en_US .bdic file)');

  await focus(a);
  const old=readTheme('desert');old.version=1;
  for(const p of Object.values(old.palettes))for(const key of Object.keys(p))
    if(key.startsWith('title-')||key.startsWith('menubar')||['menu-highlight-text','menu-disabled','menu-shortcut'].includes(key))delete p[key];
  old.palettes.light.status='#623145';old.palettes.dark.toolbar='#123854';
  const upgraded=catalog.validateTheme(old);
  assert.equal(upgraded.palettes.light['title-bar'],'#623145');assert.equal(upgraded.palettes.dark.menubar,'#123854');
  const oldPath=join(root,'Classic.1stT');writeFileSync(oldPath,JSON.stringify(old));
  await menu(a,'Styles');await item(a,'Customize Theme…').click();
  const settings=dialog(a,'fd-theme-editor');
  await app.evaluate(({dialog},path)=>{const old=dialog.showOpenDialog;dialog.showOpenDialog=async()=>{
    dialog.showOpenDialog=old;return {canceled:false,filePaths:[path]};};},oldPath);
  await settings.locator('[data-load]').click();
  await settings.getByText(/Loaded Classic/).waitFor();
  await settings.getByRole('combobox').selectOption('Title bar');
  await settings.locator('.fd-menu-preview').waitFor();
  assert.equal(await settings.locator('[data-key=title-bar]').inputValue(),'#623145');
  // The popup must be usable in a modal without losing its field selection.
  const hex = settings.locator('[data-key=title-bar]');
  await hex.focus(); await hex.evaluate(el => el.setSelectionRange(1,7)); await hex.press('Shift+F10');
  await settings.getByRole('menu',{name:'Context menu'}).waitFor();
  await item(a,'Copy').click();
  assert.equal(await readClipboard(app),'623145');
  await settings.locator('[data-key=title-symbol]').fill('#ffecab');await assertOverlay(a,'#623145','#ffecab');
  assert.notEqual((await b.evaluate(()=>window.firstDraft.getPreferences())).theme.palettes.light['title-bar'],'#623145');
  await focus(b); await assertOverlay(a,upgraded.palettes.light['title-inactive'],upgraded.palettes.light['title-inactive-symbol']);
  await focus(a); await assertOverlay(a,'#623145','#ffecab');
  await settings.locator('[data-cancel]').click();
  assert.equal((await a.evaluate(()=>window.firstDraft.getPreferences())).theme.palettes.light['title-bar'],catalog.defaultTheme().palettes.light['title-bar']);
  console.log('PASS old .1stT upgrade, local native-button preview, Cancel, and separation between document windows');

  for(const name of ['desert','ocean','neon','Reading Room','navy-blue','rich-crimson']) {
    const theme=readTheme(name);
    const file=join(root,name+'.1stT');writeFileSync(file,JSON.stringify(theme));
    await menu(a,'Styles');await item(a,'Customize Theme…').click();
    await app.evaluate(({dialog},path)=>{const old=dialog.showOpenDialog;dialog.showOpenDialog=async()=>{
      dialog.showOpenDialog=old;return {canceled:false,filePaths:[path]};};},file);
    await settings.locator('[data-load]').click(); await settings.getByText(/Loaded /).waitFor();
    await settings.getByRole('combobox').selectOption('Menu bar');
    for (const mode of ['light','dark']) {
      await settings.locator('[data-mode="'+mode+'"]').click();
      await settings.locator('.fd-menu-preview').screenshot({
        path:join(out,name.toLowerCase().replace(' ','-')+'-'+mode+'-preview.png'),
        style:'.fd-menu-preview { width: 280px; }',
      });
    }
    if (name === 'neon') await settings.screenshot({path:join(out,'theme-dialog.png')});
    await settings.locator('[data-apply]').click();await settings.waitFor({state:'hidden'});
    for (const mode of ['light','dark']) {
      await setMode(a,mode==='dark');
      const p=theme.palettes[mode];
      await assertOverlay(a,p['title-bar'],p['title-symbol']);
      await assertOverlay(b,p['title-inactive'],p['title-inactive-symbol']);
      await menu(a,'File');
      await item(a,'Open…').hover();
      const wrong=await a.evaluate(p=>{
        const test=(s,k,attr)=>{const el=document.querySelector(s);const c=p[k].slice(1).match(/../g).map(v=>parseInt(v,16)).join(', ');
          return getComputedStyle(el)[attr]==='rgb('+c+')'?[]:[s+' '+attr];};
        return [...test('#fd-window-title','title-text','color'),...test('#fd-menubar','menubar','backgroundColor'),
          ...test('#fd-menubar [aria-expanded=true]','menubar-active','backgroundColor'),
          ...test('.fd-menu-popup','menu','backgroundColor'),...test('.fd-menu-command[data-current]','menu-highlight-text','color'),
          ...test('.fd-menu-command[data-current]','menu-selected','backgroundColor'),...test('.fd-menu-popup [role=separator]','menu-separator','backgroundColor')];
      },p);
      assert.deepEqual(wrong,[]);
      await screenshot(a,name.toLowerCase().replace(' ','-')+'-'+mode);
      await a.keyboard.press('Escape');
    }
  }
  console.log('PASS all supplied light and dark palettes, active and inactive overlays, File highlight, menu text and dividers');
  await menu(a,'Styles'); await item(a,'Toolbar Icon Size').hover();
  await a.getByRole('menuitemradio',{name:'Large'}).click();
  await a.waitForFunction(()=>document.getElementById('toolbar').dataset.iconSize==='large');
  await menu(a,'Styles'); await item(a,'Toolbar Icon Size').hover();
  assert.equal(await a.getByRole('menuitemradio',{name:'Large'}).getAttribute('aria-checked'),'true');
  await a.getByRole('menuitemradio',{name:'Default'}).click();
  await menu(a,'Format'); await a.getByRole('menuitemcheckbox',{name:'Smart Typography'}).click();
  await menu(a,'Format'); assert.equal(await a.getByRole('menuitemcheckbox',{name:'Smart Typography'}).getAttribute('aria-checked'),'false');
  await a.keyboard.press('Escape'); await focus(b); await menu(b,'Format');
  // 3.11.0: Smart Typography is one setting for every window, and is kept.
  assert.equal(await b.getByRole('menuitemcheckbox',{name:'Smart Typography'}).getAttribute('aria-checked'),'false'); await b.keyboard.press('Escape');
  await focus(a); await right(a,'Copper'); await menu(a,'Notes'); await item(a,'Insert Footnote').click();
  const note=a.locator('#fd-note-panel:popover-open .ProseMirror');
  await note.click(); await a.keyboard.insertText('Note passage'); await note.press('Control+a');
  await menu(a,'Format'); await item(a,'Italic').click();
  assert.equal(await note.locator('em,i').first().textContent(),'Note passage');
  await a.locator('#fd-note-panel [data-note-done]').click();
  console.log('PASS radio and per-window checkmarks, switching from a context menu to Notes, and formatting the active footnote');

  await menu(a,'File');
  const pdf=join(out,'Menu-open.pdf');
  const bytes=await app.evaluate(async({BrowserWindow})=>(await BrowserWindow.getFocusedWindow().webContents.printToPDF({preferCSSPageSize:true})).toString('base64'));
  writeFileSync(pdf,Buffer.from(bytes,'base64'));
  const printed=execFileSync('pdftotext',[pdf,'-'],{encoding:'utf8'});
  assert.match(printed,/The second word is copper/); assert.match(printed,/Note passage/);assert.doesNotMatch(printed,/1st Draft|Open Recent|Settings|Ctrl\+S/);
  const exported=await a.evaluate(()=>window.__firstDraft.wrapDocument(window.__firstDraft.editor.getHTML(),'Manuscript'));
  assert.doesNotMatch(exported,/id="fd-window-header"|fd-menu-popup|--fd-c-title-bar/);
  await a.keyboard.press('Escape');
  console.log('PASS open menus and window titles stay out of printed pages and exported HTML');

  await a.emulateMedia({forcedColors:'active',colorScheme:null});
  await menu(a,'File');await item(a,'Print…').hover();
  const system=await a.evaluate(()=>{
    const probe=document.createElement('i');document.body.append(probe);
    const color=name=>{probe.style.color=name;return getComputedStyle(probe).color;};
    const current=document.querySelector('.fd-menu-command[data-current]'),css=getComputedStyle(current);
    const result=css.color===color('HighlightText')&&css.backgroundColor===color('Highlight');probe.remove();return result;
  });assert.ok(system);await a.keyboard.press('Escape');
  await a.emulateMedia({forcedColors:'none',colorScheme:null});
  const w=await app.browserWindow(a);await w.evaluate(win=>win.setContentSize(480,400));await w.dispose();
  await menu(a,'File');await item(a,'Open Recent').hover();await a.locator('.fd-menu-popup:popover-open').nth(1).waitFor();
  const fit=await a.locator('.fd-menu-popup:popover-open').evaluateAll(e=>e.every(el=>{const r=el.getBoundingClientRect();return r.x>=0&&r.right<=innerWidth&&r.y>=0&&r.bottom<=innerHeight;}));
  assert.ok(fit);assert.deepEqual(errors,[]);
  console.log('PASS Windows system-color emulation, nested menus in a 480 × 400 window and clean renderer console');
} finally {
  if(app) await app.evaluate(({app})=>app.exit(0)).catch(()=>{});
  server?.close();
}

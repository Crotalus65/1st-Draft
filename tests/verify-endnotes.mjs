// End-to-end GUI regression tests. Run npm run bundle first. The operating
// system clipboard, Electron menus, file I/O and PDF renderer are real;
// only the native file-chooser responses are supplied by the fixture.
import { includeToolbarCommands } from './toolbar-profile.mjs';
import { unzipSync,strFromU8 } from 'fflate';
import { _electron as electron } from 'playwright-core';
import { copyFileSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync, renameSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readClipboard, writeClipboard } from './clipboard.mjs';

const dir = mkdtempSync(join(tmpdir(), 'firstdraft-endnotes-'));
const stylesDir = join(dir, 'Styles');
mkdirSync(stylesDir);
const styleFile = (name, heading, notePoints) => writeFileSync(join(stylesDir, name), JSON.stringify({ styles: {
  h4: { name: heading }, endnoteText: { name: 'Endnote Text', props: { fontSizePt: notePoints } },
} }));
styleFile('default.json', 'Base heading', 10);
styleFile('Research.json', 'Research heading', 13);
styleFile('Other.json', 'Other heading', 11);
const preference = join(dir, 'Data', 'style-set.json');
const oldPreference = JSON.stringify({ file: 'Other.json' }) + '\n';
mkdirSync(join(dir, 'Data'));
writeFileSync(preference, oldPreference);
includeToolbarCommands(dir, 'endnote');
const launch = () => electron.launch({
  args: [process.env.FD_TEST_ENTRY || '.', '--no-sandbox', '--disable-gpu'],
  env: { ...process.env, FD_PORTABLE_DIR: dir },
});
let app;
let count = 0;
const errors = [];
function check(name, condition) { assert.ok(condition, name); console.log('  PASS  ' + name); count++; }
async function ready(p) {
  p.setDefaultTimeout(6500);
  p.on('pageerror', e => errors.push(String(e)));
  await p.locator('#toolbar [data-item="endnote"]').waitFor();
  await p.waitForFunction(() => !!window.__firstDraft);
  return p;
}
async function id(p) { const w = await app.browserWindow(p); try { return await w.evaluate(w => w.id); } finally { await w.dispose(); } }
async function menu(p, command) {
  await app.evaluate(({ BrowserWindow, Menu }, [target, command]) =>
    Menu.getApplicationMenu().getMenuItemById(command).click({}, BrowserWindow.fromId(target)), [await id(p), command]);
}
async function openNew(p) {
  const next = app.waitForEvent('window'); await menu(p, 'file-new'); return ready(await next);
}
const docText = p => p.locator('#editor .ProseMirror').innerText();
const noteItems = p => p.locator('#editor-scroll > .fd-endnotes > ol > li');
const keys = p => p.locator('#editor sup[data-fd-note]').evaluateAll(ns => ns.map(n => n.dataset.fdNote));
const numbers = p => p.locator('#editor sup[data-fd-note] a').allTextContents();
const notes = p => noteItems(p).locator(':scope > .fd-endnote-text').allInnerTexts();
const active = p => p.locator('#fd-note-panel .ProseMirror');
const focusBody = p => p.locator('#editor .ProseMirror').focus();
async function select(p, index, how = 'end') {
  await p.bringToFront();
  await app.evaluate(({BrowserWindow}, id) => BrowserWindow.fromId(id).focus(), await id(p));
  await p.waitForFunction(() => document.hasFocus());
  await p.evaluate(([index, how]) => {
    const ed = window.__firstDraft.editor, tr = ed.state.tr;
    let offset = 0;
    for (let i=0; i<index; i++) offset += tr.doc.child(i).nodeSize;
    const start = offset + 1, end = offset + tr.doc.child(index).nodeSize - 1;
    const Selection = ed.state.selection.constructor.near(tr.doc.resolve(start)).constructor;
    const from = how === 'all' || how === 'start' ? start : end;
    ed.view.dispatch(tr.setSelection(Selection.create(tr.doc, from, how === 'all' ? end : from)));
    ed.focus();
  }, [index, how]);
}
async function add(p, index, value, fromMenu = false) {
  await select(p,index);
  if (fromMenu) await menu(p,'edit-insert-endnote');
  else {
    await p.locator('#toolbar [data-item="endnote"]').click();
  }
  await active(p).waitFor();
  await p.keyboard.insertText(value);
  await p.keyboard.press('Escape');
  await p.locator('#fd-note-panel').waitFor({ state:'hidden' });
}
async function clip(p, op) {
  await p.bringToFront();
  const target = await id(p);
  await app.evaluate(({BrowserWindow}, id) => BrowserWindow.fromId(id).focus(), target);
  await p.waitForFunction(() => document.hasFocus());
  if (op !== 'paste') await app.evaluate(({clipboard}) => clipboard.clear());
  await app.evaluate(({BrowserWindow}, [id, op]) => BrowserWindow.fromId(id).webContents[op](), [target, op]);
  if (op !== 'paste') await readClipboard(app, 'text/html');
}
async function configureSave(path) {
  await app.evaluate(({dialog},path)=>{dialog.showSaveDialog=async()=>({canceled:false,filePath:path});},path);
}
async function configureOpen(path) {
  await app.evaluate(({dialog},path)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[path]});},path);
}
async function manage(p,file,commit) {
  await configureOpen(join(stylesDir,file));
  await menu(p,'styles-manage');
  await p.locator('#fd-styles-load').click();
  await p.locator('#fd-styles-io-status').filter({hasText:'Loaded'}).waitFor();
  await p.locator('#fd-styles-overlay').getByRole('button',{name:commit?'OK':'Cancel',exact:true}).click();
}
// The name of the style with the id h4: Heading 4 in a new document (1.0.0),
// and each test style set's own heading once that set is loaded.
const heading = p => p.evaluate(()=>window.__firstDraft.styles.getManifest().styles.h4?.name);
// The built-in styles: Body Text and Heading 1 to 3 (3.11.0); Heading 4,
// Block Quote and Code Block (1.0.0).
const onlyBody = p => p.evaluate(()=>Object.keys(window.__firstDraft.styles.getManifest().styles).join() === 'body,h1,h2,h3,h4,quote,codeBlock');

try {
  app = await launch();
  await app.evaluate(({dialog})=>{ const native=dialog.showMessageBox; dialog.showMessageBox=async (_win,opts)=>{
    if (opts.title !== 'Remove annotated text?') return native.call(dialog,_win,opts);
    return {response:1};
  }; });
  const a = await ready(await app.firstWindow());
  check('startup ignores both a valid previous preference and Styles/default.json', await onlyBody(a));
  await focusBody(a);
  for (const [i,t] of ['Alpha.','Bravo.','Charlie.','Delta.'].entries()) {
    if (i) await a.keyboard.press('Enter'); await a.keyboard.insertText(t);
  }
  await add(a,0,'Adams first.',true); await add(a,1,'Brown second.'); await add(a,3,'Davis last.');
  const originals = await keys(a);
  await add(a,2,'Clark middle.');
  check('inserted reference 3 shifts the previous 3 to 4', (await numbers(a)).join() === '1,2,3,4' && (await keys(a))[3] === originals[2]);
  check('every number still resolves to the correct note', (await notes(a)).join('|') === 'Adams first.|Brown second.|Clark middle.|Davis last.');
  check('Escape returns the caret immediately after the reference', await a.evaluate(()=>window.__firstDraft.editor.state.selection.$from.nodeBefore?.type.name==='endnote'));
  const marker = a.locator('#editor sup[data-fd-note] a').nth(2);
  await marker.click();
  check('clicking a reference focuses its own footer entry', await noteItems(a).nth(2).evaluate(el=>el===document.activeElement));
  await noteItems(a).nth(2).getByRole('button',{name:'Edit endnote 3'}).click();
  await active(a).waitFor();
  await a.keyboard.press('Control+a');
  await writeClipboard(app,{html:'<p>Clark, <em>A Working Title</em>, 23. <a href="https://example.org/source">Source</a></p><p>Clark second paragraph.</p>'});
  await clip(a,'paste');
  await active(a).locator('em').waitFor();
  await a.locator('[data-note-done]').click();
  check('rich note retains italics, a link and a second paragraph', await noteItems(a).nth(2).locator('.fd-endnote-text p').count()===2
    && await noteItems(a).nth(2).locator('em').textContent()==='A Working Title'
    && await noteItems(a).nth(2).locator('.fd-endnote-text a').getAttribute('href')==='https://example.org/source');
  await app.evaluate(({shell})=>{shell.openExternal=async url=>{globalThis.__fdOpenedCitation=url;};});
  await noteItems(a).nth(2).locator('.fd-endnote-text a').click();
  check('opening a citation leaves the manuscript in its window', await app.evaluate(async ()=>{
    for(let i=0;i<60 && !globalThis.__fdOpenedCitation;i++) await new Promise(r=>setTimeout(r,10));
    return globalThis.__fdOpenedCitation==='https://example.org/source';
  }) && (await keys(a)).length===4);
  await noteItems(a).nth(2).getByRole('link',{name:'Back to reference 3'}).click();
  check('backlink restores the insertion point after the right marker', await a.evaluate(()=>window.__firstDraft.editor.state.selection.$from.nodeBefore?.attrs.key) === (await keys(a))[2]);
  await menu(a,'edit-edit-endnote');
  await active(a).waitFor(); await a.keyboard.press('Escape');
  check('Edit Note at Cursor opens the in-place editor from the reference', !await a.locator('#fd-note-panel').isVisible());
  const fullIds=await keys(a);
  await select(a,1); await a.keyboard.press('Backspace');
  check('deleting a marker removes its body and closes the numbering gap', (await numbers(a)).join()==='1,2,3' && !(await notes(a)).includes('Brown second.'));
  await a.keyboard.press('Control+z');
  check('Undo restores the same note and ID', (await keys(a)).join()===fullIds.join());
  await a.keyboard.press('Control+y');
  check('Redo removes the same note again', (await keys(a)).length===3);
  await a.keyboard.press('Control+z');
  const b = await openNew(a);
  await focusBody(b); await b.keyboard.insertText('Destination.'); await add(b,0,'Destination original.');
  await select(a,2,'all'); await clip(a,'copy');
  const clipboardHtml=await readClipboard(app,'text/html');
  check('operating-system HTML clipboard carries the selected note and its rich body', clipboardHtml.includes('data-fd-endnotes') && clipboardHtml.includes('A Working Title') && !clipboardHtml.includes('Adams first.'));
  await select(b,0); await b.keyboard.press('Enter'); await clip(b,'paste');
  await b.waitForFunction(()=>document.querySelectorAll('#editor sup[data-fd-note]').length===2);
  check('paste between two open documents renumbers and assigns an independent ID', (await numbers(b)).join()==='1,2' && (await keys(b))[1]!==fullIds[2] && (await docText(b)).includes('Charlie.'));
  check('cross-window paste retains note italics, link and paragraphs', await noteItems(b).nth(1).locator('em').count()===1 && await noteItems(b).nth(1).locator('.fd-endnote-text p').count()===2 && await noteItems(b).nth(1).locator('.fd-endnote-text a').count()===1);
  await noteItems(b).nth(1).getByRole('button').click(); await b.keyboard.insertText(' B copy only.'); await b.keyboard.press('Escape');
  check('editing a pasted note cannot change the original', (await notes(b))[1].includes('B copy only.') && !(await notes(a))[2].includes('B copy only.'));
  await select(b,1); await b.keyboard.press('Enter'); await clip(b,'paste');
  await b.waitForFunction(()=>document.querySelectorAll('#editor sup[data-fd-note]').length===3);
  check('repeated paste creates separate notes with contiguous numbers', new Set(await keys(b)).size===3 && (await numbers(b)).join()==='1,2,3');
  await select(a,1,'all'); await clip(a,'cut');
  await a.waitForFunction(()=>document.querySelectorAll('#editor sup[data-fd-note]').length===3);
  await select(a,3); await a.keyboard.press('Enter'); await clip(a,'paste');
  await a.waitForFunction(()=>document.querySelectorAll('#editor sup[data-fd-note]').length===4);
  check('cut and paste within a document moves the original reference and body', (await keys(a)).at(-1)===originals[1] && (await notes(a)).at(-1)==='Brown second.');
  await select(a,4,'all'); await clip(a,'cut');
  await select(b,2); await b.keyboard.press('Enter'); await clip(b,'paste');
  await b.waitForFunction(()=>document.querySelectorAll('#editor sup[data-fd-note]').length===4);
  check('cut across documents removes the source note and adds it to the destination', (await notes(b)).at(-1)==='Brown second.' && !(await notes(a)).includes('Brown second.'));
  await select(b,1,'all'); await clip(b,'copy'); await select(b,0,'start'); await clip(b,'paste');
  await b.waitForFunction(()=>document.querySelectorAll('#editor sup[data-fd-note]').length===5);
  check('copying before the original preserves unique IDs in the same window', new Set(await keys(b)).size===5);
  const batchWindow = await openNew(b);
  await a.bringToFront();
  await focusBody(a); await a.keyboard.press('Control+a'); await clip(a,'copy');
  await focusBody(batchWindow); await clip(batchWindow,'paste');
  await batchWindow.waitForFunction(()=>document.querySelectorAll('#editor sup[data-fd-note]').length===3);
  check('one clipboard selection carries multiple notes in reading order', (await numbers(batchWindow)).join()==='1,2,3'
    && (await notes(batchWindow)).join('|')===(await notes(a)).join('|') && (await keys(batchWindow)).every(k=>!fullIds.includes(k)));
  await noteItems(batchWindow).first().getByRole('button').click();
  await batchWindow.keyboard.insertText(' Extra draft.');
  await batchWindow.keyboard.press('Control+z');
  check('Undo inside the pop-up updates the visible endnote as well', !(await notes(batchWindow))[0].includes('Extra draft.'));
  await batchWindow.keyboard.press('Control+y');
  check('Redo inside the pop-up restores the note edit', (await notes(batchWindow))[0].includes('Extra draft.'));
  const during=join(dir,'while-editing.odt');
  await configureSave(during);
  await batchWindow.evaluate(()=>window.__firstDraft.save(true));
  check('saving with the note editor open includes the latest keystrokes', strFromU8(unzipSync(readFileSync(during))['content.xml']).includes('Extra draft.'));
  await batchWindow.keyboard.press('Escape');
  await focusBody(batchWindow); await batchWindow.keyboard.press('Control+a'); await batchWindow.keyboard.press('Delete');
  check('deleting every reference hides the endnotes heading', !await batchWindow.locator('#editor-scroll > .fd-endnotes').isVisible());
  await batchWindow.keyboard.press('Control+z');
  check('undo restores a whole block of notes together', (await keys(batchWindow)).length===3);

  await batchWindow.evaluate(()=>window.__firstDraft.loadFileText('<p>Orphan reference<sup>5</sup>.</p><section data-fd-endnotes="1"><h2>Endnotes</h2><p>Unpaired note text stays readable.</p></section>',null));
  const unpaired = await batchWindow.evaluate(()=>window.__firstDraft.editor.getHTML());
  assert.ok(unpaired.includes('Unpaired note text stays readable.'), unpaired);
  check('incomplete or hand-edited note markup retains its readable text', !(await keys(batchWindow)).length);

  await manage(a,'Research.json',false);
  const afterCancel=await openNew(a);
  check('canceling a loaded style set leaves the document and new windows untouched', await heading(a)==='Heading 4' && await onlyBody(afterCancel));
  await manage(a,'Research.json',true);
  const fresh=await openNew(a);
  check('loading styles affects only the receiving document', await heading(a)==='Research heading' && await onlyBody(fresh) && await heading(b)==='Heading 4');
  check('loading styles leaves the old preference file intact', readFileSync(preference,'utf8')===oldPreference);
  check('Endnote Text style changes the appearance of notes', Math.abs(await noteItems(a).first().locator('p').first().evaluate(el=>parseFloat(getComputedStyle(el).fontSize))-17.333)<0.1);
  const file=join(dir,'A.html'), twin=join(dir,'B.odt');
  await manage(b,'Other.json',true);
  await configureSave(file); await menu(a,'file-export-html');
  for (let i=0;i<100 && !existsSync(file);i++) await a.waitForTimeout(40);
  check('Export writes HTML',existsSync(file));
  await configureSave(twin); check('save B writes ODT', await b.evaluate(()=>window.__firstDraft.save(true)));
  const browserCheck=await app.evaluate(async ({BrowserWindow},path)=>{
    const win=new BrowserWindow({show:false,webPreferences:{nodeIntegration:false,javascript:false}});
    try{await win.loadFile(path);
      const tools=win.webContents.debugger;
      tools.attach();
      const {root}=await tools.sendCommand('DOM.getDocument',{depth:-1});
      const nodes=[];
      function walk(n){nodes.push(n); for(const child of n.children||[]) walk(child);}
      walk(root);
      const attrs=n=>Object.fromEntries((n.attributes||[]).flatMap((key,i,arr)=>i%2?[]:[[key,arr[i+1]]]));
      const elements=nodes.map(n=>({node:n, ...attrs(n)}));
      const refs=elements.filter(n=>n.role==='doc-noteref');
      return {count:refs.length, paired:refs.every((r,i)=>{const li=elements.find(n=>'#'+n.id===r.href);
        const back=elements.find(n=>n.role==='doc-backlink'&&n.href==='#'+r.id);
        return li?.node.nodeName==='LI' && !!back && r.node.children?.[0]?.nodeValue===String(i+1);}),
        headings:elements.filter(n=>n['data-fd-endnotes']==='1').length,
        em:elements.find(n=>n.node.nodeName==='EM')?.node.children?.[0]?.nodeValue};}
    finally{win.destroy();}
  },file);
  check('standalone HTML has numbered, reciprocal links and one endnotes section without scripts', browserCheck.count===3 && browserCheck.paired && browserCheck.headings===1 && browserCheck.em==='A Working Title');
  const fixture=readFileSync(file,'utf8');
  const stateBefore=await keys(a);
  await a.evaluate(([html,path])=>window.__firstDraft.loadFileText(html,path),[fixture,file]);
  check('HTML round trip restores the same IDs and formatted bodies', (await keys(a)).join()===stateBefore.join() && await noteItems(a).locator('em').count()===1);
  const pdf=join(dir,'output.pdf');
  await noteItems(a).first().getByRole('button').click();
  await configureSave(pdf);
  await a.evaluate(()=>window.firstDraft.exportPdf('output'));
  check('PDF export while editing creates a PDF', readFileSync(pdf).subarray(0,5).toString()==='%PDF-');
  const extracted=spawnSync('pdftotext',[pdf,'-'],{encoding:'utf8'});
  if (!extracted.error) check('PDF prints the note text once, with no pop-up or navigation controls',
    extracted.status===0 && (extracted.stdout.match(/Adams first\./g)||[]).length===1 && extracted.stdout.includes('Clark second paragraph.') && !/Back to text|\bDone\b/.test(extracted.stdout));
  const stress=await openNew(a);
  await stress.evaluate(() => {
    const ps=[], items=[];
    for(let i=1;i<=120;i++){
      const k=crypto.randomUUID(), body='Source '+i+'. '+('Long-form citation text. '.repeat(12));
      ps.push('<p>Claim '+i+'.<sup data-fd-note="'+k+'"><a href="#fd-en-'+k+'">'+i+'</a></sup></p>');
      items.push('<li id="fd-en-'+k+'"><div class="fd-endnote-text"><p>'+body+'</p></div></li>');
    }
    window.__firstDraft.loadFileText('<main class="stilo-content">'+ps.join('')+'<section data-fd-endnotes="1"><h2>Endnotes</h2><ol>'+items.join('')+'</ol></section></main>', null);
  });
  await add(stress,59,'Inserted halfway.');
  check('a long document updates note 61 and continues through 121', (await notes(stress))[60]==='Inserted halfway.' && (await numbers(stress)).at(-1)==='121');
  const longPdf=join(dir,'long.pdf');
  await configureSave(longPdf); await stress.evaluate(()=>window.firstDraft.exportPdf('long'));
  const longText=spawnSync('pdftotext',[longPdf,'-'],{encoding:'utf8'});
  if (!longText.error) check('multi-page print includes both ends of a 121-note list', longText.status===0 && longText.stdout.includes('Source 1.') && longText.stdout.includes('Source 120.') && longText.stdout.includes('Inserted halfway.'));
  await a.keyboard.press('Escape');
  await a.evaluate(()=>window.__firstDraft.loadFileText('<pre>Old code block text.</pre><p>Plain x<sup>2</sup>.</p>',null));
  check('legacy Endnote blocks and mathematical superscripts stay ordinary text', (await keys(a)).length===0 && await a.locator('#editor pre').count()===1 && await a.locator('#editor sup').count()===1);
  check('The native menu omits the legacy conversion command',
    await app.evaluate(({Menu}) => !Menu.getApplicationMenu().getMenuItemById('edit-convert-endnote')));
  await app.evaluate(({app})=>app.exit(0)); app=await launch();
  const restarted=await openNew(await ready(await app.firstWindow()));
  check('a new document after relaunch starts with the built-in styles even after loading styles', await onlyBody(restarted));
  renameSync(join(stylesDir,'Other.json'),join(stylesDir,'Other.off'));
  // B.odt itself is open in a restored window, and would come to the front.
  const again=join(dir,'Again B.odt'); copyFileSync(twin,again); await configureOpen(again);
  await restarted.evaluate(()=>window.firstDraft.showOpen());
  await restarted.waitForFunction(()=>window.__firstDraft.state.path?.endsWith('B.odt'));
  check('reopening ODT preserves its own styles and independent notes with its style sheet removed', await heading(restarted)==='Other heading' && (await keys(restarted)).length===5 && new Set(await keys(restarted)).size===5);
  renameSync(join(stylesDir,'Research.json'),join(stylesDir,'Research.off'));
  const fallback=await openNew(restarted);
  check('a missing style sheet has no effect on new documents', await onlyBody(fallback));
  const external=join(dir,'external.html'); writeFileSync(external,'<p>External prose</p>');
  await configureOpen(external); await fallback.evaluate(()=>window.firstDraft.showOpen());
  await fallback.waitForFunction(()=>window.__firstDraft.state.importedFrom?.endsWith('external.html'));
  check('HTML without embedded styles starts with the built-in styles', await onlyBody(fallback));
  await configureOpen(file);
  const oldDoc = app.waitForEvent('window'); await fallback.evaluate(()=>window.firstDraft.showOpen());
  const manuscript = await ready(await oldDoc);
  await manuscript.waitForFunction(()=>window.__firstDraft.state.importedFrom?.endsWith('A.html'));
  check('HTML retains its embedded style definitions without the original JSON', await heading(manuscript)==='Research heading');
  writeFileSync(join(stylesDir,'Research.json'),'{bad');
  const damaged=await openNew(fallback);
  check('an invalid JSON file in Styles has no effect on a new document', await onlyBody(damaged));
  renameSync(join(stylesDir,'default.json'),join(stylesDir,'default.off'));
  const builtIn=await openNew(damaged);
  check('missing default uses the built-in style set', await onlyBody(builtIn));
  check('no renderer errors across the GUI scenarios', errors.length===0);
  console.log(count+' endnote and document-style checks passed. Fixtures: '+dir);
} finally { if(app) await app.evaluate(({app})=>app.exit(0)).catch(()=>{}); }

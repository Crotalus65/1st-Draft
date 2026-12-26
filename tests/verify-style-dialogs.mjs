// Exercise the real Chromium font popup, independent defaults, and 1.9.2 style sheets.
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { _electron } from 'playwright-core';
import { unzipSync, strFromU8 } from 'fflate';
import { writeClipboard } from './clipboard.mjs';

const portable = mkdtempSync(join(tmpdir(), 'firstdraft-independent-'));
const output = process.env.FD_TEST_OUTPUT;
if (output) mkdirSync(output, { recursive: true });
const fontDir = process.env.FD_TEST_FONTS || '/usr/share/fonts/truetype/noto';
const installed = existsSync(fontDir) ? readdirSync(fontDir).filter(f => /\.ttf$/i.test(f)) : [];
const staged = fontDir.endsWith('/noto') ? installed.filter(f => /^NotoSans.*-Regular\.ttf$/.test(f)) : installed;
mkdirSync(join(portable, 'Fonts'));
for (const font of staged.slice(0, 40)) copyFileSync(join(fontDir, font), join(portable, 'Fonts', font));
const app = await _electron.launch({
  args: [process.env.FD_TEST_ENTRY || '.', '--no-sandbox', '--disable-gpu'],
  env: { ...process.env, FD_PORTABLE_DIR: portable },
});
let count = 0;
function check(label, ok) { assert.ok(ok, label); console.log('PASS ' + label); count++; }
try {
  const page = await app.firstWindow();
  page.setDefaultTimeout(7000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const dialog = page.locator('#fd-styles-overlay');
  const style = dialog.locator('#fd-style-select');
  const name = dialog.getByLabel('Name', { exact: true });
  const font = dialog.getByLabel('Font', { exact: true });
  const show = kind => page.evaluate(k => window.__firstDraft.openStylesManager(k), kind);
  const ok = () => dialog.locator('#fd-styles-ok').click();
  const add = async text => {
    await dialog.locator('#fd-style-new').click();
    await name.fill(text);
    return style.inputValue();
  };
  async function screenshot(file) {
    if (output) await page.screenshot({path:join(output,file)});
  }
  async function picker(kind) {
    // Machines without a large font folder can still exercise the popup.
    const genuine = await font.locator('option').count();
    if (genuine < 27)
      await font.evaluate(el => { for (let i=1;i<=35;i++) el.add(new Option('Test font '+i, 'Test font '+i)); });
    await font.click();
    await page.waitForFunction(() => document.querySelector('.fd-font-select').matches(':open'));
    const metrics = await font.evaluate(el => {
      const style = getComputedStyle(el,'::picker(select)');
      const first = el.options[0].getBoundingClientRect();
      return { height:parseFloat(style.height), option:first.height, firstY:first.y, x:first.x + first.width / 2,
        y:first.y + 44, scroll:style.overflowY, count:el.length };
    });
    const rows = Math.round((metrics.height - 2) / metrics.option);
    check(kind + ' font popup fits 10–12 rows (' + rows + ' of ' + metrics.count + ')',
      rows >= 10 && rows <= 12 && metrics.scroll === 'auto' && metrics.count > rows);
    await screenshot(kind + '-font.png');
    await page.mouse.move(metrics.x,metrics.y);
    await page.mouse.wheel(0,270);
    await page.waitForFunction(y => document.querySelector('.fd-font-select option').getBoundingClientRect().y < y - 12, metrics.firstY);
    check(kind + ' font list scrolls with the mouse', true);
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    check(kind + ' last font can be selected from the keyboard', await font.evaluate(el => el.selectedIndex === el.length-1));
    await font.selectOption('');
    await font.click();
    await page.keyboard.press('Escape');
    check(kind + ' Escape closes only the font list', await dialog.isVisible() && !await font.evaluate(e => e.matches(':open')));
  }

  await page.locator('#toolbar [data-item=bold]').waitFor();
  if (staged.length >= 30 && fontDir.endsWith('/noto')) {
    await page.waitForFunction(() => document.fonts.size >= 35);
    await page.waitForFunction(() => document.querySelectorAll('#toolbar [data-item=fontFamily] [data-option]').length >= 30 ||
      document.querySelectorAll('#toolbar [data-option*="Noto"]').length >= 30, undefined, {timeout:1500}).catch(() => {});
  }
  await screenshot('toolbar.png');
  await show('paragraph');
  await dialog.getByLabel('Size (pt)').fill('21');
  await dialog.getByRole('checkbox',{name:'Bold'}).check();
  await dialog.getByRole('checkbox',{name:'Underline'}).check();
  await ok();
  await show('paragraph');
  const para = await add('Interview Transcript');
  const facing = await dialog.innerText();
  check('paragraph manager shows only independent settings', !/Based on|Next paragraph style|Inherit/i.test(facing));
  check('New paragraph starts at 12 pt regular even after Body Text was changed',
    await dialog.getByLabel('Size (pt)').inputValue() === '' &&
    await dialog.getByLabel('Size (pt)').getAttribute('placeholder') === 'Default (12)' &&
    !await dialog.getByRole('checkbox',{name:'Bold'}).isChecked() &&
    !await dialog.getByRole('checkbox',{name:'Underline'}).isChecked());
  await picker('paragraph');
  await dialog.getByLabel('Size (pt)').fill('16');
  await dialog.getByRole('checkbox',{name:'Italic'}).check();
  await dialog.getByLabel('Left indent (em)').fill('1');
  await screenshot('paragraph.png');
  const plain = await add('Reference List');
  check('New also ignores the paragraph style currently selected', await dialog.getByLabel('Left indent (em)').inputValue() === '' &&
    !await dialog.getByRole('checkbox',{name:'Italic'}).isChecked());
  const bw = await app.browserWindow(page);
  await bw.evaluate(w => w.setContentSize(480,400));
  await dialog.locator('[data-field=borderColor]').scrollIntoViewIfNeeded();
  check('the narrow dialog reaches the colors and keeps OK on screen', await dialog.evaluate(d => {
    const r=d.getBoundingClientRect(), btn=d.querySelector('#fd-styles-ok').getBoundingClientRect();
    const f=d.querySelector('#fd-style-form'); return r.width<=innerWidth && r.height<=innerHeight &&
      f.scrollWidth<=f.clientWidth && btn.y>=0 && btn.bottom<=innerHeight && f.scrollHeight>f.clientHeight;
  }));
  await screenshot('narrow.png');
  await bw.evaluate(w => w.setContentSize(1100,780));
  await bw.dispose();
  await ok();
  await show('character');
  const char = await add('Book Title');
  // 1.0.0: a new character style follows its paragraph (tests/verify-character-follow.mjs).
  // The styles here are the other kind, the same in every paragraph.
  const follow = dialog.locator('[data-field=follow]');
  check('a new character style has “Use the paragraph’s font and size” ticked, and its Font is the paragraph’s',
    await follow.isChecked() && await font.isDisabled());
  await follow.uncheck();
  check('unticked, the Font can be chosen', !await follow.isChecked() && await font.isEnabled());
  check('character manager has no parent or paragraph controls', !/Based on|Next paragraph style|Paragraph layout/i.test(await dialog.innerText()));
  await picker('character');
  await dialog.getByRole('combobox',{name:'Italic'}).selectOption('on');
  await screenshot('character.png');
  await add('Term');
  check('New character inherits even from an italic character style',
    await dialog.getByRole('combobox',{name:'Italic'}).inputValue() === 'inherit' && await font.inputValue()==='');
  await ok();
  const readSample = () => page.evaluate(() => {
    return Array.from(document.querySelectorAll('#editor .ProseMirror > p')).map(block => {
      const elem=block.querySelector('[data-type^="fd-c-"]') || block;
      const css=getComputedStyle(elem);
      return [parseFloat(css.fontSize),css.fontStyle,css.fontWeight,css.marginLeft,css.textDecorationLine];
    });
  });
  await page.evaluate(([p,c,q]) => {
    window.__firstDraft.editor.setHTML('<p>Body</p><p data-type="fd-p-'+p+'">Quote</p><p data-type="fd-p-'+q+'">List</p><p>Look <span data-type="fd-c-'+c+'">Book</span> here</p>');
  },[para,char,plain]);
  let sample=await readSample();
  check('the document renders each paragraph and character using its own size, emphasis and indent',
    sample[0][0]===28 && sample[0][2]==='700' && Math.abs(sample[1][0]-21.333)<0.02 &&
    sample[1][1]==='italic' && sample[2][0]===16 && sample[2][2]==='400' && sample[3][0]===16 && sample[3][1]==='italic' && sample[3][2]==='400');
  check('a plain character style interrupts an underlined paragraph without changing its surrounding words',
    await page.evaluate(() => {
      const b=document.querySelector('#editor .ProseMirror > p:has([data-type^="fd-c-"])');
      if (!b?.querySelector('.fd-paragraph-run')) throw Error(b?.outerHTML || 'Missing styled paragraph');
      return getComputedStyle(b).textDecorationLine==='none' && getComputedStyle(b.querySelector('.fd-paragraph-run')).textDecorationLine==='underline' &&
        getComputedStyle(b.querySelector('[data-type^="fd-c-"]')).textDecorationLine==='none';
    }));
  await show('paragraph');
  await dialog.getByLabel('Size (pt)').fill('26');
  await ok();
  check('editing Body Text leaves other named styles unchanged', JSON.stringify((await readSample()).slice(1))===JSON.stringify(sample.slice(1)));
  const old = {version:2, defaults:{quote:'child'}, styles:{
    body:{name:'Body Text',kind:'paragraph',role:'paragraph',props:{fontSizePt:19,fontFamily:'serif'}},
    child:{name:'Extract',kind:'paragraph',role:'quote',basedOn:'parent',next:'body',props:{italic:false}},
    parent:{name:'Transcript',kind:'paragraph',role:'paragraph',basedOn:'body',props:{indentEm:2,italic:true}},
    title:{name:'Book Title',kind:'character',role:'paragraph',basedOn:'emphasis',props:{underline:true}},
    emphasis:{name:'Emphasis',kind:'character',role:'paragraph',props:{italic:true}},
  }};
  const sheet=join(portable,'Old.json');
  const saved=join(portable,'Independent.1stS');
  writeFileSync(sheet,JSON.stringify(old));
  await app.evaluate(({dialog},[src,dest])=>{
    dialog.showOpenDialog=async()=>({canceled:false,filePaths:[src]});
    dialog.showSaveDialog=async()=>({canceled:false,filePath:dest});
  },[sheet,saved]);
  await show('paragraph');
  await dialog.locator('#fd-styles-load').click();
  await dialog.getByRole('status').filter({hasText:'Loaded'}).waitFor();
  await dialog.locator('#fd-styles-save').click();
  await dialog.getByRole('status').filter({hasText:'Saved'}).waitFor();
  await ok();
  const data=JSON.parse(readFileSync(saved,'utf8')), defs=data.styles;
  check('a 1.9.2 sheet saves both groups without parent or next-style links', data.version===3 &&
    Object.values(defs).every(s=>!Object.hasOwn(s,'basedOn') && !Object.hasOwn(s,'next')));
  check('old children retain parent settings, their own overrides and their structural role',
    defs.child.props.fontSizePt===19 && defs.child.props.indentEm===2 && defs.child.props.italic===false &&
    data.defaults.quote==='child' && defs.title.props.italic && defs.title.props.underline);
  const savedBefore = JSON.stringify(defs.child.props);
  await show('paragraph');
  await style.selectOption('parent');
  await dialog.getByLabel('Left indent (em)').fill('4');
  await ok();
  check('changing the old parent leaves the migrated child untouched', await page.evaluate(()=>
    JSON.stringify(window.__firstDraft.styles.getManifest().styles.child.props))===savedBefore);
  const legacyHtml = '<p>Body text with <span data-type="fd-c-title">body title</span>.</p>' +
    '<h1>Big <span data-type="fd-c-title">heading title</span></h1>' +
    '<blockquote><p data-type="fd-p-child">Extract</p></blockquote>';
  async function oldDocument(path) {
    await page.evaluate(([m, html, path]) => {
      const content='<html><head><script type="application/json" id="firstdraft-style-manifest">'+JSON.stringify(m)+'</script></head><body>'+html+'</body></html>';
      window.__firstDraft.loadFileText(content,path);
    },[old, legacyHtml, path]);
    return page.evaluate(() => {
      const w=window.__firstDraft, e=w.editor, spans=[...e.view.dom.querySelectorAll('[data-type^="fd-c-"]')];
      const appearance=spans.map(s=>[parseFloat(getComputedStyle(s).fontSize),getComputedStyle(s).fontWeight,getComputedStyle(s).fontStyle]);
      const file=w.wrapDocument(e.getHTML(),'Archive');
      w.loadFileText(file,null);
      const after=[...e.view.dom.querySelectorAll('[data-type^="fd-c-"]')].map(s=>parseFloat(getComputedStyle(s).fontSize));
      return {appearance,after,version:w.styles.getManifest().version, file};
    });
  }
  for (const ext of ['html','htm']) {
    const fixture=await oldDocument(join(portable,'Older.'+ext));
    check('older '+ext.toUpperCase()+' preserves an italic character style at two different original sizes',
      fixture.version===3 && Math.abs(fixture.appearance[0][0]-19*96/72)<0.01 &&
      Math.abs(fixture.appearance[1][0]-38*96/72)<0.01 && fixture.appearance[1][1]==='700' &&
      fixture.appearance.every(s=>s[2]==='italic') && fixture.after.every((n,i)=>n===fixture.appearance[i][0]));
    if (output) writeFileSync(join(output,'migrated.'+ext),fixture.file);
  }
  const bytes=Uint8Array.from(await page.evaluate(async()=>Array.from(await window.__firstDraft.exportODT())));
  if (output) writeFileSync(join(output,'migrated.odt'), bytes);
  const zipped=unzipSync(bytes);
  check('ODT preserves both sizes of the migrated character style', await page.evaluate(([content, styles])=>{
    const parse=s=>new DOMParser().parseFromString(s,'application/xml');
    const c=parse(content), s=parse(styles);
    const ns=k=>'urn:oasis:names:tc:opendocument:xmlns:'+k+':1.0';
    const nodes=(root,k,name)=>Array.from(root.getElementsByTagNameNS(ns(k),name));
    const all=[...nodes(c,'style','style'),...nodes(s,'style','style')];
    function sizeFor(label) {
      const span=nodes(c,'text','span').find(e=>e.textContent.replace(/\s/g,'')===label.replace(/\s/g,''));
      const id=span?.getAttributeNS(ns('text'),'style-name');
      const def=all.find(e=>e.getAttributeNS(ns('style'),'name')===id);
      return def && nodes(def,'style','text-properties')[0]?.getAttributeNS(ns('xsl-fo-compatible'),'font-size');
    }
    return sizeFor('headingtitle')==='38pt' && sizeFor('bodytitle')==='19pt';
  },[strFromU8(zipped['content.xml']),strFromU8(zipped['styles.xml'])]));
  // Real OS clipboard from a 1.9.2 client, which did not write a version attribute.
  const html=await page.evaluate(m=>{
    const p=document.createElement('p');
    p.dataset.fdClipboard=JSON.stringify(m.styles);
    p.dataset.type='fd-p-child';
    p.innerHTML='<span data-type="fd-c-title">Copied archive</span>';
    window.__firstDraft.loadFileText('<p></p>',null);
    window.__firstDraft.editor.focus('end');
    return p.outerHTML;
  },old);
  await writeClipboard(app,{text:'Copied archive',html});
  const windowHandle=await app.browserWindow(page);
  await windowHandle.evaluate(w=>{w.focus();w.webContents.paste();});
  await windowHandle.dispose();
  await page.waitForFunction(()=>window.__firstDraft.editor.getText().includes('Copied archive'));
  check('older rich clipboard imports independent paragraph and character definitions', await page.evaluate(()=>{
    const w=window.__firstDraft, m=w.styles.getManifest();
    return m.styles.child.props.indentEm===2 && m.styles.child.props.fontSizePt===19 &&
      !('basedOn' in m.styles.child) && m.styles.title.props.italic && !m.styles.parent && !m.styles.emphasis &&
      w.editor.getHTML().includes('fd-p-child');
  }));
  check('no renderer errors', errors.length===0);
  console.log(count+' independent style and dialog checks passed.');
} finally { await app.evaluate(({app})=>app.exit(0)).catch(()=>{}); }

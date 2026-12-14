// 1.2.0. Check what the writer actually sees, as well as stored formatting.
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron } from 'playwright-core';
import { unzipSync, strFromU8 } from 'fflate';

const profile = mkdtempSync(join(tmpdir(), 'fd-effects-'));
const app = await _electron.launch({
  args: [process.env.FD_TEST_ENTRY || '.', '--no-sandbox', '--disable-gpu'],
  env: { ...process.env, FD_PORTABLE_DIR: profile },
});
const errors = [];
async function ready(page) {
  page.on('pageerror', e => errors.push(e.message));
  page.setDefaultTimeout(10000);
  await page.locator('#toolbar [data-item=heading]').waitFor();
  await page.emulateMedia({ colorScheme: 'light' });
  return page;
}
async function menu(id, path) {
  await app.evaluate(({ BrowserWindow, Menu, dialog }, [id, path]) => {
    if (id === 'file-open') dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] });
    if (id.startsWith('file-export')) dialog.showSaveDialog = async () => ({ canceled: false, filePath: path });
    Menu.getApplicationMenu().getMenuItemById(id).click({}, BrowserWindow.getFocusedWindow());
  }, [id, path]);
}
try {
  let p = await ready(await app.firstWindow());
  await p.waitForTimeout(250);
  const set = (html, from = 5, to = from) => p.evaluate(([html, from, to]) => {
    const e = window.__firstDraft.editor;
    if (html) e.setHTML(html, { resetHistory: true });
    e.commands.select(from, to);
    e.view.focus();
  }, [html, from, to]);
  const read = (word = 'lex', index = 0) => p.evaluate(([word, index]) => {
    const root = document.querySelector('#editor .ProseMirror');
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      if (!walker.currentNode.data.includes(word) || index-- > 0) continue;
      const el = walker.currentNode.parentElement, s = getComputedStyle(el);
      let underline = false;
      for (let a = el; a && a !== root; a = a.parentElement)
        if (getComputedStyle(a).textDecorationLine.includes('underline')) underline = true;
      return [s.fontStyle, s.fontWeight, underline, s.color, s.fontSize];
    }
    return null;
  }, [word, index]);
  const key = k => p.keyboard.press('Control+' + k);
  const button = (key, root = '#toolbar') => p.locator(root + ' [data-item=' + key + ']').first();
  const panel = p.locator('#fd-style-panel');
  const dialog = p.locator('#fd-styles-overlay');
  const field = key => dialog.locator('[data-field=' + key + ']');
  const done = () => dialog.locator('#fd-styles-ok').click();
  const apply = id => p.evaluate(id => window.__firstDraft.setCharacter(id), id);
  const mark = (text, id) => '<span data-type="fd-c-' + id + '">' + text + '</span>';
  const html = '<h3>On lex and law</h3>';
  await p.evaluate(() => {
    const f = window.__firstDraft, m = JSON.parse(f.styles.exportStyles());
    Object.assign(m.styles.h3.props, { italic: true, underline: true, color: '#993300', background: '#ffeeaa' });
    m.styles.old = { kind: 'character', name: 'Legacy', follow: true, props: { italic: false } };
    f.styles.importStyles(JSON.stringify(m));
  });
  await set(html);
  const original = await read();
  assert.deepEqual(original.slice(0, 4), ['italic', '700', true, 'rgb(153, 51, 0)']);
  const waitButton = on => p.waitForFunction(on =>
    document.querySelector('#toolbar [data-item=italic]').getAttribute('aria-pressed') === String(on), on);
  await waitButton(true);
  await button('italic').click();
  assert.deepEqual(await read(), ['normal', ...original.slice(1)]);
  assert.deepEqual(await read('and'), original);
  await waitButton(false);
  await key('z');
  assert.deepEqual(await read(), original);
  await key('y');
  assert.equal((await read())[0], 'normal');
  await set(null, 5);
  await menu('fmt-italic');
  await p.waitForFunction(() => window.__firstDraft.editor.state.doc.firstChild.childCount === 1);
  assert.deepEqual(await read(), original);
  await key('b');
  await key('u');
  assert.deepEqual(await read(), ['italic', '400', false, ...original.slice(3)]);
  assert.deepEqual(await read('and'), original);
  await key('b');
  await key('u');
  assert.deepEqual(await read(), original);
  if (!await p.locator('#fd-control').isVisible()) await p.locator('#fd-panel-toggle').click();
  const panelItalic = button('italic', '#fd-control');
  await panelItalic.click();
  assert.equal((await read())[0], 'normal');
  await waitButton(false);
  await panelItalic.click();
  assert.deepEqual(await read(), original);
  await p.locator('#fd-panel-toggle').click();
  console.log('PASS Word under the cursor, toolbar, Control Panel, menu, shortcuts, undo and redo');

  await set(html, 4, 7);
  await key('i');
  assert.equal((await read())[0], 'normal');
  assert.deepEqual(await read('and'), original);
  await key('i');
  await set(html, 15);
  await key('i');
  await p.keyboard.insertText('X');
  assert.equal((await read('X'))[0], 'normal');
  assert.deepEqual(await read(), original);
  await set('<p>On élève, now</p>', 6);
  await key('i');
  assert.equal((await read('élève'))[0], 'italic');
  assert.equal((await read(','))[0], 'normal');
  await set('<p>One <strong>two</strong> three</p>', 1, 14);
  await key('b');
  for (const word of ['One', 'two', 'three']) assert.equal((await read(word))[1], '700');
  await key('b');
  for (const word of ['One', 'two', 'three']) assert.equal((await read(word))[1], '400');
  console.log('PASS Selection, new typing at a boundary, Unicode and mixed formatting');

  await set(html);
  await apply('old');
  assert.deepEqual(await read(), original);
  await p.locator('#fd-left-panel-toggle').click();
  await panel.getByRole('button', { name: 'New Character Style', exact: true }).click();
  const latin = await dialog.locator('#fd-style-select').inputValue();
  await dialog.locator('#fd-style-name').fill('Latin');
  assert.equal(await field('bold').inputValue(), 'inherit');
  assert.equal(await field('italic').inputValue(), 'inherit');
  await field('italic').selectOption('reverse');
  assert.ok((await field('background').getAttribute('aria-label')).startsWith('Text highlighting'));
  if (process.env.FD_TEST_OUTPUT) await dialog.screenshot({ path: join(process.env.FD_TEST_OUTPUT, 'effects.png') });
  await done();
  await set(html);
  await panel.locator('[data-style-id="' + latin + '"] .fd-catalog-name').click();
  assert.deepEqual(await read(), ['normal', ...original.slice(1)]);
  await key('i');
  assert.deepEqual(await read(), original);
  await key('i');
  assert.equal((await read())[0], 'normal');
  await p.evaluate(() => window.__firstDraft.setParagraph('body'));
  assert.equal((await read())[0], 'italic');
  await p.evaluate(() => window.__firstDraft.setParagraph('h3'));
  assert.deepEqual(await read(), ['normal', ...original.slice(1)]);
  console.log('PASS Legacy inheritance, Reverse, paragraph switches and direct precedence');

  const edit = async id => panel.locator('[data-style-id="' + id + '"]').getByText('Edit Style', { exact: true }).click();
  await edit(latin);
  assert.equal(await field('italic').inputValue(), 'reverse');
  await field('bold').selectOption('off');
  await field('underline').selectOption('off');
  await field('italic').selectOption('on');
  await done();
  assert.deepEqual(await read(), ['italic', '400', false, ...original.slice(3)]);
  await edit(latin);
  for (const k of ['bold', 'italic', 'underline']) await field(k).selectOption('reverse');
  await done();
  assert.deepEqual((await read()).slice(0, 3), ['normal', '400', false]);
  await edit('h3');
  assert.ok((await field('background').getAttribute('aria-label')).startsWith('Paragraph shading'));
  await dialog.locator('#fd-styles-cancel').click();
  console.log('PASS Four choices, live style changes and separate color controls');

  const row = id => panel.locator('[data-style-id="' + id + '"]');
  const match = async id => {
    await row(id).getByText('Update Style to Match', { exact: true }).click();
    await p.locator('#fd-update-style [data-choice=update]').click();
  };
  const style = id => p.evaluate(id => window.__firstDraft.styles.getManifest().styles[id], id);
  await set(html + '<h3>Second</h3>', 1, 15);
  await key('i');
  await p.evaluate(() => window.__firstDraft.editor.commands.setHighlight({ color: '#33cc77' }));
  await match('h3');
  assert.equal((await style('h3')).props.background, '#ffeeaa');
  assert.equal((await style('h3')).props.italic, false);
  assert.equal((await read('Second'))[0], 'normal');
  assert.equal(await p.locator('#editor mark').count(), 1);
  const bg = await row('h3').locator('.fd-catalog-name').evaluate(el => getComputedStyle(el).backgroundColor);
  assert.equal(bg, 'rgb(255, 238, 170)');
  await edit('h3');
  await field('italic').check();
  await done();
  assert.equal((await read())[0], 'italic');
  await set(html, 4, 7);
  await key('i');
  await match('old');
  assert.equal((await style('old')).effects.italic, 'off');
  await set(html);
  await apply('old');
  assert.deepEqual(await read(), ['normal', ...original.slice(1)]);
  console.log('PASS Explicit off in both Update Style commands, shading and independent highlights');

  await set('<h3>On ' + mark('lex', latin) + ' and law</h3><p>Body ' + mark('verbum', latin) + '</p>' +
    '<h3>On ' + mark('ius', latin) + ' and reform</h3><h3>On norma and justice</h3>');
  const selectWord = async word => p.evaluate(word => {
    const e = window.__firstDraft.editor;
    let pos;
    e.state.doc.descendants((n, at) => { if (n.isText && n.text.includes(word)) pos = at + n.text.indexOf(word); });
    if (!pos) throw Error('Missing word ' + word);
    e.commands.select(pos, pos + word.length);
    e.view.focus();
  }, word);
  await selectWord('ius');
  await key('i');
  await selectWord('norma');
  await key('i');
  await key('u');
  const checkSample = async () => {
    assert.deepEqual((await read('lex')).slice(0, 3), ['normal', '400', false]);
    assert.deepEqual((await read('verbum')).slice(0, 3), ['italic', '700', true]);
    assert.deepEqual((await read('ius')).slice(0, 3), ['italic', '400', false]);
    assert.deepEqual((await read('norma')).slice(0, 3), ['normal', '700', false]);
    assert.deepEqual(await read('justice'), original);
  };
  await checkSample();
  await selectWord('verbum');
  const copied = await p.evaluate(() => {
    const { view, state } = window.__firstDraft.editor;
    const frag = view.props.clipboardSerializer.serializeFragment(state.selection.content().content);
    const el = frag.querySelector('[data-type^="fd-c-"]');
    return [el.style.fontStyle, el.style.fontWeight, el.style.textDecorationLine];
  });
  assert.deepEqual(copied, ['italic', 'bold', 'underline']);
  console.log('PASS Clipboard supplies the resolved Reverse appearance to other applications');
  const exported = await p.evaluate(() => {
    const f = window.__firstDraft;
    const sample = f.wrapDocument(f.editor.getHTML(), 'Latin');
    const frame = document.createElement('iframe');
    document.body.append(frame);
    frame.contentDocument.open();
    frame.contentDocument.write(sample);
    frame.contentDocument.close();
    const results = Array.from(frame.contentDocument.querySelectorAll('[data-type^="fd-c-"]'), el => {
      const s = frame.contentWindow.getComputedStyle(el);
      return [el.textContent, s.fontStyle, s.fontWeight, s.textDecorationLine];
    });
    frame.remove();
    return results;
  });
  assert.deepEqual(exported, [['lex', 'normal', '400', 'none'], ['verbum', 'italic', '700', 'underline'],
    ['ius', 'italic', '400', 'none']]);
  console.log('PASS Standalone HTML renders each character style in its own paragraph');
  const docx = join(profile, 'effects.docx');
  await menu('file-export-docx', docx);
  for (let i = 0; i < 100 && !existsSync(docx); i++) await p.waitForTimeout(100);
  const docFiles = unzipSync(readFileSync(docx));
  const wordRuns = strFromU8(docFiles['word/document.xml']).split('<w:r>');
  const runOf = word => wordRuns.find(run => run.split('</w:r>')[0].includes('>' + word + '<'));
  assert.match(runOf('norma'), /<w:i w:val="false"/);
  assert.match(runOf('norma'), /<w:u w:val="none"/);
  assert.match(runOf('lex'), /<w:rStyle /);
  assert.match(runOf('verbum'), /<w:u /);
  assert.match(runOf('ius'), /<w:i\/>/);
  assert.match(strFromU8(docFiles['word/styles.xml']), /<w:name w:val="Latin"\/>.*?<w:b\/>.*?<w:i\/>/);
  console.log('PASS Word file contains the named style, native toggles and direct exceptions');

  // Move a manual exception to a paragraph where it happens to look
  // identical to the default. It must still be an exception after loading.
  await selectWord('norma');
  await p.evaluate(() => window.__firstDraft.setParagraph('body'));
  const file = join(profile, 'effects.odt');
  writeFileSync(file, Uint8Array.from(await p.evaluate(async () => Array.from(await window.__firstDraft.exportODT()))));
  const content = strFromU8(unzipSync(readFileSync(file))['content.xml']);
  assert.match(content, /fo:font-style="normal"/);
  assert.match(content, /fo:font-style="italic"/);
  const opening = app.waitForEvent('window');
  await menu('file-new');
  p = await ready(await opening);
  await menu('file-open', file);
  await p.waitForFunction(file => window.__firstDraft.state.path === file, file);
  await selectWord('norma');
  await p.evaluate(() => window.__firstDraft.setParagraph('h3'));
  await checkSample();
  assert.equal((await style(latin)).effects.italic, 'reverse');
  await selectWord('verbum');
  await p.evaluate(() => window.__firstDraft.setParagraph('h3'));
  assert.deepEqual((await read('verbum')).slice(0, 3), ['normal', '400', false]);
  await selectWord('lex');
  await p.evaluate(() => window.__firstDraft.setParagraph('body'));
  assert.deepEqual((await read('lex')).slice(0, 3), ['italic', '700', true]);
  await selectWord('norma');
  await key('i');
  assert.deepEqual((await read('norma')).slice(0, 3), ['italic', '700', false]);
  assert.deepEqual(errors, []);
  console.log('PASS ODT reopens with live Reverse styles and independent manual overrides');
} finally {
  await app.evaluate(({ app }) => app.exit(0)).catch(() => {});
}

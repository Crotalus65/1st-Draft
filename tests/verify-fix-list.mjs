// 3.11.0: the fix list, item by item. Items with a file of their own:
//   opening by dropping a file, text and Rich Text files,
//   a recent file that has moved ............. verify-open-files.mjs
//   Help .................................... verify-help.mjs
//   Settings pages; zoom, Smart Typography
//   and ignored words kept ................... verify-kept-settings.mjs
//   the Control Panel ........................ verify-control-panel.mjs
// The rest are here, under the letters and numbers of the list.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron } from 'playwright-core';

const profile = mkdtempSync(join(tmpdir(), 'fd-fix-list-'));
const launch = (folder = profile) => _electron.launch({
  args: [process.env.FD_TEST_ENTRY || '.', '--no-sandbox', '--disable-gpu'],
  env: { ...process.env, FD_PORTABLE_DIR: folder },
});
let checks = 0;
function check(label, ok, detail = '') {
  assert.ok(ok, label + (detail ? ' — ' + detail : ''));
  console.log('PASS ' + label);
  checks++;
}
const errors = [];
let app = await launch();
async function ready(page) {
  page.setDefaultTimeout(10000);
  await page.emulateMedia({ colorScheme: null });
  page.on('pageerror', error => errors.push(error.message));
  await page.locator('#toolbar [data-item=heading]').waitFor({ state: 'attached' });
  await page.waitForFunction(() => window.__firstDraft?.sidePanel);
  await page.waitForTimeout(300);
  return page;
}
const stop = () => app.evaluate(({ app }) => app.exit(0)).catch(() => {});

try {
  const page = await ready(await app.firstWindow());
  const wait = ms => page.waitForTimeout(ms);
  const menu = id => app.evaluate(({ BrowserWindow, Menu }, id) => {
    const win = BrowserWindow.getAllWindows().find(w => !w.getParentWindow());
    win.focus();
    Menu.getApplicationMenu().getMenuItemById(id).click({}, win);
  }, id);
  const raw = () => page.evaluate(() => window.__firstDraft.editor.getHTML());
  const html = async () => (await raw()).replace(/ data-type="fd-[^"]*"/g, '').replace(/ style="[^"]*"/g, '');
  const text = () => page.evaluate(() => window.__firstDraft.editor.getText());
  const inText = () => page.evaluate(() => !!document.activeElement?.closest('#editor .ProseMirror'));
  const caret = () => page.evaluate(() => window.__firstDraft.editor.state.selection.from);
  const select = (from, to = from) => page.evaluate(([from, to]) => {
    const ed = window.__firstDraft.editor; ed.commands.select(from, to); ed.focus();
  }, [from, to]);
  async function setDoc(content, from = 1, to = from) {
    await page.evaluate(([content, from, to]) => {
      const ed = window.__firstDraft.editor;
      ed.setHTML(content, { resetHistory: true });
      ed.commands.select(from, to);
      ed.focus();
    }, [content, from, to]);
    await wait(80);
  }
  // Typed at human speed: characters typed at once after a new document arrive out of order.
  async function type(sample) { await wait(250); await page.keyboard.type(sample, { delay: 40 }); await wait(150); }
  const rect = selector => page.evaluate(selector => {
    const node = document.querySelector(selector);
    if (!node) return null;
    const box = node.getBoundingClientRect();
    return { left: box.left, top: box.top, right: box.right, bottom: box.bottom, width: box.width, height: box.height };
  }, selector);
  const apart = (a, b) => a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top;
  const panel = view => page.evaluate(view => window.__firstDraft.sidePanel.open(view, { focus: false }), view).then(() => wait(350));
  const styleBox = () => page.evaluate(() => {
    const box = document.querySelector('#toolbar [data-item=heading]');
    return { shown: box.querySelector('.stilo-dropdown__value').textContent, label: box.getAttribute('aria-label'), title: box.title };
  });
  async function chooseStyle(option) {
    await page.locator('#toolbar [data-item=heading]').click();
    await page.locator('.stilo-dropdown__menu:not([hidden]) [data-option=' + option + ']').click();
    await wait(150);
  }
  // A color from the theme, as the browser computes it.
  const themeColor = name => page.evaluate(name => {
    const probe = document.createElement('span');
    probe.style.color = 'var(' + name + ')';
    document.body.append(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  }, name);

  // ============================================================= (a) 2 ==
  // A notice when Find skips matches: "3 more in notes".
  await setDoc('<p>A draft is a draft.</p><p>Second Draft paragraph, don’t stop.</p>', 3);
  await menu('edit-insert-footnote');
  await page.locator('#fd-note-panel:popover-open').waitFor();
  await page.keyboard.type('The draft of drafts.', { delay: 15 });
  await page.keyboard.press('Escape');
  await wait(250);
  await select(14);
  await menu('edit-insert-endnote');
  await page.locator('#fd-note-panel:popover-open').waitFor();
  await page.keyboard.type('A Draft, and don’t forget it.', { delay: 15 });
  await page.keyboard.press('Escape');
  await wait(250);
  await page.evaluate(() => {
    const ed = window.__firstDraft.editor;
    let from = 0;
    ed.state.doc.descendants((node, pos) => { if (node.isText && node.text.includes('Second')) from = pos + node.text.indexOf('Second'); });
    ed.commands.select(from, from + 6);
    ed.focus();
  });
  await menu('edit-add-comment');
  await page.locator('#fd-comment-bubble:popover-open').waitFor();
  await page.keyboard.type('Is this draft final?', { delay: 15 });
  await page.keyboard.press('Escape');
  await wait(250);
  await select(1);
  const find = page.locator('#toolbar .stilo-find-bar');
  const findInput = find.locator('.stilo-find-bar__input--find');
  const count = find.locator('.stilo-find-bar__count');
  const elsewhere = find.locator('.fd-find-elsewhere');
  async function search(term) {
    if (!(await find.isVisible())) { await page.keyboard.press('Control+f'); await find.waitFor(); }
    await findInput.fill('');
    await findInput.pressSequentially(term, { delay: 25 });
    await wait(450);
    return { count: await count.textContent(), notice: await elsewhere.isVisible() ? await elsewhere.textContent() : '' };
  }
  let found = await search('draft');
  check('(a)2 Find counts the text and says what it left out: “3 more in notes, 1 in comments”',
    found.count === 'Results: 3' && found.notice === '3 more in notes, 1 in comments', JSON.stringify(found));
  check('The notice stands beside the count and explains itself in a tooltip',
    await elsewhere.getAttribute('role') === 'status' && /side panel/.test(await elsewhere.getAttribute('title'))
      && await page.evaluate(() => document.querySelector('.stilo-find-bar__count').nextElementSibling.classList.contains('fd-find-elsewhere')));
  await find.locator('[aria-label="Whole word"]').click();
  await wait(350);
  check('Whole word applies to the notes too (“drafts” no longer counts)', await elsewhere.textContent() === '2 more in notes, 1 in comments', await elsewhere.textContent());
  await find.locator('[aria-label="Match case"]').click();
  await wait(350);
  check('and so does Match case', await count.textContent() === 'Results: 2' && await elsewhere.textContent() === '1 more in notes, 1 in comments',
    await count.textContent() + ' / ' + await elsewhere.textContent());
  await find.locator('[aria-label="Whole word"]').click();
  await find.locator('[aria-label="Match case"]').click();
  found = await search('drafts');
  check('A word found only in a note: “1 in notes”, without “more”', found.notice === '1 in notes' && !/^Results/.test(found.count), JSON.stringify(found));
  found = await search('final');
  check('A word found only in a comment: “1 in comments”', found.notice === '1 in comments', JSON.stringify(found));
  found = await search("don't");
  check('A straight apostrophe finds the curly one in the notes as it does in the text', found.count === 'Results: 1' && found.notice === '1 more in notes', JSON.stringify(found));
  found = await search('paragraph');
  check('Nothing is added when the notes and comments have no match', found.count === 'Results: 1' && found.notice === '' && !(await elsewhere.isVisible()), JSON.stringify(found));
  found = await search('draft');
  await page.evaluate(() => {
    const ed = window.__firstDraft.editor;
    let at = -1, node = null;
    ed.state.doc.descendants((child, pos) => { if (child.type.name === 'endnote' && child.attrs.kind === 'endnote') { at = pos; node = child; } });
    ed.view.dispatch(ed.state.tr.setNodeMarkup(at, null, { ...node.attrs, html: '<p>Nothing here.</p>' }));
  });
  await wait(600);
  check('A note changed while Find is open is counted again', await elsewhere.textContent() === '2 more in notes, 1 in comments', await elsewhere.textContent());
  await page.keyboard.press('Escape');
  await wait(200);
  check('Closing Find returns to the text', !(await find.isVisible()) && await inText());

  // ============================================================= (c) 3 ==
  // Find no longer covers its own match in the first lines.
  await setDoc('<p>match on the first line</p><p>match on the second</p>' + '<p>filler</p>'.repeat(60) + '<p>the last match</p>', 1);
  found = await search('match');
  assert.equal(found.count, 'Results: 3');
  await page.keyboard.press('Enter');
  await wait(200);
  let bar = await rect('#toolbar .stilo-find-bar'), hit = await rect('.stilo-search-match--current'), area = await rect('#editor-scroll');
  check('(c)3 Find and Replace has a strip of its own under the toolbar', bar.bottom <= area.top + 0.5 && bar.top >= (await rect('#toolbar > .stilo-toolbar')).bottom - 0.5,
    JSON.stringify([bar, area]));
  check('A match on the first line is in full view below it', hit.top >= bar.bottom && apart(bar, hit) && hit.top >= area.top, JSON.stringify([bar, hit]));
  await page.keyboard.press('Enter');
  await wait(200);
  hit = await rect('.stilo-search-match--current');
  check('and so is the match on the second line', apart(bar, hit) && hit.top >= area.top && (await count.textContent()) === '2 of 3');
  check('The strip is part of the layout, not a box floating over the text',
    await find.evaluate(node => getComputedStyle(node).position) === 'static');
  await page.keyboard.press('Escape');
  await wait(200);
  // Opening it in the middle of a document does not move the lines being read.
  await page.evaluate(() => { document.getElementById('editor-scroll').scrollTop = 600; });
  await wait(100);
  const line = () => page.evaluate(() => {
    const top = document.getElementById('editor-scroll').getBoundingClientRect().top;
    const first = [...document.querySelectorAll('#editor .ProseMirror > p')].find(p => p.getBoundingClientRect().top >= top + 40);
    return { text: first.textContent, index: [...first.parentElement.children].indexOf(first), top: first.getBoundingClientRect().top };
  });
  const before = await line();
  await page.keyboard.press('Control+f');
  await find.waitFor();
  await wait(200);
  const during = await page.evaluate(index => document.querySelectorAll('#editor .ProseMirror > p')[index].getBoundingClientRect().top, before.index);
  check('Opening Find in the middle of a document leaves the lines where they were on the screen', Math.abs(during - before.top) <= 1, before.top + ' → ' + during);
  await page.keyboard.press('Escape');
  await wait(200);
  const afterward = await page.evaluate(index => document.querySelectorAll('#editor .ProseMirror > p')[index].getBoundingClientRect().top, before.index);
  check('and closing it puts them back', Math.abs(afterward - before.top) <= 1, before.top + ' → ' + afterward);
  // With the toolbar at the bottom the strip is above it, and the last line stays clear.
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('toolbar:layout', { visible: true, place: 'bottom' }));
  await wait(300);
  await select(1);
  found = await search('last match');
  assert.equal(found.count, 'Results: 1');
  await page.keyboard.press('Enter');
  await wait(300);
  bar = await rect('#toolbar .stilo-find-bar'); hit = await rect('.stilo-search-match--current'); area = await rect('#editor-scroll');
  const row = await rect('#toolbar > .stilo-toolbar');
  check('With the toolbar at the bottom, the strip sits between the text and the toolbar',
    bar.top >= area.bottom - 0.5 && bar.bottom <= row.top + 0.5, JSON.stringify([area, bar, row]));
  check('and a match on the last line is in full view above it', apart(bar, hit) && hit.bottom <= bar.top, JSON.stringify([hit, bar]));
  await page.keyboard.press('Escape');
  await wait(200);
  // With the toolbar off, Find shows its strip alone and takes it away again.
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('toolbar:layout', { visible: false, place: 'top' }));
  await wait(300);
  await select(1);
  check('(the toolbar is off)', !(await page.locator('#toolbar').isVisible()));
  found = await search('first line');
  assert.equal(found.count, 'Results: 1');
  await page.keyboard.press('Enter');
  await wait(300);
  bar = await rect('#toolbar .stilo-find-bar'); hit = await rect('.stilo-search-match--current'); area = await rect('#editor-scroll');
  check('With the toolbar off, Find shows its strip alone and the first line stays clear',
    !(await page.locator('#toolbar > .stilo-toolbar').isVisible()) && bar.bottom <= area.top + 0.5 && apart(bar, hit) && hit.top >= area.top, JSON.stringify([bar, hit, area]));
  await page.keyboard.press('Escape');
  await wait(250);
  check('and takes it away again', !(await page.locator('#toolbar').isVisible()) && await inText());
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('toolbar:layout', { visible: true, place: 'top' }));
  await wait(300);

  // ============================================================= (b) 1 ==
  // Headings are in the default styles.
  // (The notes above gave this document an Endnote Text style; start as a new document does.)
  await page.evaluate(() => { const fd = window.__firstDraft; fd.styles.resetManifest(); fd.styles.applyStyles(); fd.rebuildToolbar(); });
  await setDoc('<p>Chapter title</p><p>Words that follow.</p>', 3);
  await page.locator('#toolbar [data-item=heading]').click();
  const offered = await page.locator('.stilo-dropdown__menu:not([hidden]) [data-option]').evaluateAll(nodes => nodes.map(node => node.textContent.trim()));
  await page.keyboard.press('Escape');
  // (1.0.0 added Heading 4, Block Quote and Code Block: tests/verify-built-in-styles.mjs.)
  const builtIn = 'Body Text|Heading 1|Heading 2|Heading 3|Heading 4|Block Quote|Code Block';
  check('(b)1 A new document’s Style menu offers Body Text and Heading 1 to 3',
    offered.slice(0, 7).join('|') === builtIn, offered.join('|'));
  await panel('control');
  await page.locator('#fd-control [data-item=paragraphStyle]').click();
  const inPanel = await page.locator('.stilo-dropdown__menu:not([hidden]) [data-option]').evaluateAll(nodes => nodes.map(node => node.textContent.trim()));
  await page.keyboard.press('Escape');
  check('The Control Panel’s Paragraph style menu offers the same ones', inPanel.join('|') === builtIn, inPanel.join('|'));
  await select(3);
  await chooseStyle('h2');
  check('Choosing Heading 2 makes a real second-level heading', (await raw()).startsWith('<h2 data-type="fd-p-h2">Chapter title</h2>'), await raw());
  await panel('navigation');
  check('Navigation has an outline to show', (await page.locator('#fd-navigation .fd-nav-heading .fd-nav-go').allTextContents()).join() === 'Chapter title'
    && await page.locator('#fd-navigation .fd-nav-heading').getAttribute('data-level') === '2');
  check('and the heading can be folded', await page.locator('#fd-navigation .fd-nav-twisty').count() === 1);
  // A heading from the menu looks exactly as a typed heading always has.
  const look = selector => page.evaluate(selector => {
    const style = getComputedStyle(document.querySelector(selector));
    return [style.fontSize, style.fontWeight, style.marginTop, style.marginBottom, style.fontFamily, style.lineHeight, style.color].join('|');
  }, selector);
  for (const level of [1, 2, 3]) {
    // Neither heading is first or follows another heading, so both get the same spacing rules.
    await setDoc('<p>intro</p><p>From the menu</p><p>between</p><h' + level + '>Typed with number signs</h' + level + '><p>after</p>', 10);
    await chooseStyle('h' + level);
    const named = await look('#editor h' + level + '[data-type]'), plain = await look('#editor h' + level + ':not([data-type])');
    check(`Heading ${level} from the menu looks exactly like a heading typed with ${'#'.repeat(level)}`, named === plain, named + ' ≠ ' + plain);
  }
  check('at the sizes headings have always had: 24, 19.2 and 16.2 points', await page.evaluate(() => {
    const { styles } = window.__firstDraft.styles.getManifest();
    return [styles.h1.props.fontSizePt, styles.h2.props.fontSizePt, styles.h3.props.fontSizePt].join();
  }) === '24,19.2,16.2');

  // ============================================================= (b) 2 ==
  // Enter after a heading gives body text, however the heading was made.
  await setDoc('<p>From the menu</p>', 3);
  await chooseStyle('h1');
  // Pauses, so that Ctrl+Z takes each step back by itself.
  await wait(700);
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await wait(700);
  await type('body');
  check('(b)2 Enter after a heading chosen from the Style menu gives Body Text',
    (await raw()) === '<h1 data-type="fd-p-h1">From the menu</h1><p>body</p>', await raw());
  check('The Style box says Body Text there', (await styleBox()).shown === 'Body Text');
  await wait(700);
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await wait(150);
  check('Ctrl+Z takes the new paragraph back and leaves the heading', (await raw()) === '<h1 data-type="fd-p-h1">From the menu</h1>', await raw());
  await setDoc('<p></p>', 1);
  await type('# Typed');
  await page.keyboard.press('Enter');
  await type('body');
  check('Enter after a heading typed with # gives Body Text, as before', (await html()) === '<h1>Typed</h1><p>body</p>', await html());
  await setDoc('<p>By key</p>', 3);
  await page.keyboard.press('Control+Alt+2');
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await type('body');
  check('and after one made with Ctrl+Alt+2', (await html()) === '<h2>By key</h2><p>body</p>', await html());
  await setDoc('<h2 data-type="fd-p-h2">Split here</h2>', 7);
  await wait(200);
  await page.keyboard.press('Enter');
  await wait(150);
  check('Enter in the middle of a heading still splits it into two headings',
    /^<h2 data-type="fd-p-h2">Split ?<\/h2><h2 data-type="fd-p-h2">here<\/h2>$/.test(await raw()), await raw());
  await setDoc('<h2 data-type="fd-p-h2">Start</h2>', 1);
  await wait(200);
  await page.keyboard.press('Enter');
  await wait(150);
  check('Enter at the start of a heading opens a line above it and leaves the heading a heading',
    /^<p[^>]*><\/p><h2 data-type="fd-p-h2">Start<\/h2>$/.test(await raw()), await raw());
  // A paragraph style of the writer's own still carries on to the next paragraph.
  await page.evaluate(() => {
    const fd = window.__firstDraft, manifest = structuredClone(fd.styles.getManifest());
    manifest.styles.lead = { name: 'Lead', kind: 'paragraph', role: 'paragraph', props: { ...manifest.styles.body.props, italic: true } };
    fd.styles.importStyles(JSON.stringify(manifest));
  });
  await setDoc('<p>Opening</p>', 3);
  await chooseStyle('lead');
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await type('next');
  check('A paragraph style still continues after Enter', (await raw()) === '<p data-type="fd-p-lead">Opening</p><p data-type="fd-p-lead">next</p>', await raw());
  await page.evaluate(() => { const fd = window.__firstDraft; fd.styles.resetManifest(); fd.styles.applyStyles(); fd.rebuildToolbar(); });

  // ============================================================= (c) 4 ==
  // The toolbar Style box names the heading the cursor is in.
  await setDoc('<p></p>', 1);
  await type('# Head');
  let box = await styleBox();
  check('(c)4 In a heading typed in a new document the Style box says Heading 1, not “Text style”',
    box.shown === 'Heading 1' && box.label === 'Style: Heading 1' && box.title === 'Style', JSON.stringify(box));
  await panel('control');
  check('as the Control Panel does', await page.locator('#fd-control [data-item=paragraphStyle] .stilo-dropdown__value').textContent() === 'Heading 1');
  await setDoc('<h1>One</h1><h2>Two</h2><h3>Three</h3><h4>Four</h4><h5>Five</h5><h6>Six</h6><p>Body</p><blockquote><p>Quote</p></blockquote><pre><code>code</code></pre><ul><li><p>item</p></li></ul>', 2);
  const places = await page.evaluate(() => {
    const out = [];
    window.__firstDraft.editor.state.doc.descendants((node, pos) => { if (node.isTextblock) out.push(pos + 1); });
    return out;
  });
  const names = [];
  for (const place of places) { await select(place); await wait(120); names.push((await styleBox()).shown); }
  // (From 1.0.0 a quotation and a code block have styles in a new document, and the box names those.)
  check('It names every level, and the other kinds of paragraph',
    names.join('|') === 'Heading 1|Heading 2|Heading 3|Heading 4|Heading 5|Heading 6|Body Text|Block Quote|Code Block|Body Text', names.join('|'));
  // A document whose styles have none for them still says what each paragraph is.
  await page.evaluate(() => window.__firstDraft.styles.importStyles(JSON.stringify({ version: 3, styles: { body: { name: 'Body Text', kind: 'paragraph', role: 'paragraph', props: {} } } })));
  const kinds = [];
  for (const place of places) { await select(place); await wait(120); kinds.push((await styleBox()).shown); }
  check('With no styles for them, it names the kind of paragraph',
    kinds.join('|') === 'Heading 1|Heading 2|Heading 3|Heading 4|Heading 5|Heading 6|Body Text|Block quotation|Code block|Body Text', kinds.join('|'));
  await page.evaluate(() => { const fd = window.__firstDraft; fd.styles.resetManifest(); fd.styles.applyStyles(); fd.rebuildToolbar(); });
  check('“Text style” is nowhere on the toolbar', !/Text style/.test(await page.locator('#toolbar').innerHTML()));

  // ===================================================== (b) 7, (c) 5 ==
  // One name for one thing, and no wrong shortcut hints.
  const title = (host, item) => page.locator(host + ' [data-item=' + item + ']').first().getAttribute('title');
  await panel('control');
  check('(b)7 The toolbar and the Control Panel both say “Find and Replace”',
    await title('#toolbar', 'find') === 'Find and Replace (Ctrl+F)' && await title('#fd-control', 'find') === 'Find and Replace (Ctrl+F)'
      && await find.getAttribute('aria-label') === 'Find and Replace');
  check('The Edit menu says the same', await app.evaluate(({ Menu }) => Menu.getApplicationMenu().getMenuItemById('edit-find-replace').label) === 'Find and Replace…');
  check('Special character has one name in both places',
    await title('#toolbar', 'characters') === 'Special character' && await title('#fd-control', 'characters') === 'Special character');
  check('(c)5 Strikethrough’s tooltip no longer claims Ctrl+Shift+S, which is Save As',
    await title('#fd-control', 'strike') === 'Strikethrough' && await title('#fd-control', 'saveAs') === 'Save As (Ctrl+Shift+S)');
  check('Redo’s tooltip says Ctrl+Y, as the Edit menu does',
    await title('#fd-control', 'redo') === 'Redo (Ctrl+Y)' && await app.evaluate(({ Menu }) => Menu.getApplicationMenu().getMenuItemById('edit-redo').accelerator) === 'CmdOrCtrl+Y');
  check('The note buttons show the Notes menu’s keys, Footnote first',
    await title('#fd-control', 'footnote') === 'Insert Footnote (Ctrl+Alt+F)' && await title('#fd-control', 'endnote') === 'Insert Endnote (Ctrl+Alt+N)');
  // Every key a tooltip promises is one Help lists (and verify-help.mjs presses).
  await menu('help-shortcuts');
  await page.locator('#fd-help[open]').waitFor();
  const listed = new Set(await page.locator('#fd-help-shortcuts kbd').allTextContents());
  await page.keyboard.press('Escape');
  await page.locator('#fd-help').waitFor({ state: 'hidden' });
  const hints = await page.evaluate(() => [...document.querySelectorAll('#toolbar [data-item][title], #fd-control [data-item][title]')]
    .map(node => node.title).filter(tip => /\((?:Ctrl|Alt|Shift|F\d)/.test(tip)));
  const unknown = [...new Set(hints)].filter(tip => !listed.has(/\(([^)]+)\)$/.exec(tip)[1]));
  check('Every key shown in a tooltip is on Help’s Keyboard Shortcuts page', hints.length > 25 && unknown.length === 0, unknown.join(' | '));
  const labels = await app.evaluate(({ Menu }) => {
    const menu = Menu.getApplicationMenu(), label = id => menu.getMenuItemById(id)?.label;
    return { recent: label('file-open-recent'), snapshot: label('file-open-snapshot'), edit: label('edit-edit-endnote'),
      exports: menu.getMenuItemById('file-export').submenu.items.map(item => item.label), smart: [label('fmt-smart-typography'), label('fmt-apply-smart')] };
  });
  check('File says “Open Recent” beside “Open Snapshot…”', labels.recent === 'Open Recent' && labels.snapshot === 'Open Snapshot…', JSON.stringify(labels));
  check('Every Export command that asks for a filename ends in an ellipsis', labels.exports.every(label => label.endsWith('…')), labels.exports.join(' | '));
  check('Edit Note at Cursor asks nothing more, so it has none', labels.edit === 'Edit Note at Cursor');
  await menu('styles-manage');
  const stylesDialog = page.locator('#fd-styles-overlay');
  await stylesDialog.waitFor();
  check('The Styles dialog says Load…, Save As… and Reset to defaults',
    [await stylesDialog.locator('#fd-styles-load').textContent(), await stylesDialog.locator('#fd-styles-save').textContent(), await stylesDialog.locator('#fd-styles-reset').textContent()].join('|')
      === 'Load…|Save As…|Reset to defaults');
  await stylesDialog.locator('#fd-styles-cancel').click();
  await stylesDialog.waitFor({ state: 'hidden' });

  // ============================================================= (c) 2 ==
  // Clicks that used to drop the cursor. (The Control Panel's title, spacing
  // label and grayed − and + are in verify-control-panel.mjs.)
  await panel('navigation');
  const blankIn = selector => page.evaluate(selector => {
    const host = document.querySelector(selector), box = host.getBoundingClientRect();
    const y = box.top + box.height / 2;
    for (let x = box.right - 4; x > box.left + 4; x -= 6) if (document.elementFromPoint(x, y) === host) return { x, y };
    return null;
  }, selector);
  const center = async selector => { const box = await rect(selector); return { x: box.left + Math.min(box.width / 2, 12), y: box.top + box.height / 2 }; };
  for (let i = 0; i < 5; i++) await page.locator('#fd-zoom-down').click();
  check('(the zoom is at its lowest, so the zoom-out arrow is grayed)', await page.locator('#fd-zoom-down').getAttribute('aria-disabled') === 'true'
    && await page.locator('#fd-zoom-down').evaluate(node => !node.disabled));
  const spots = [
    ['the word count in the status bar', await center('#fd-status-text')],
    ['the file path in the status bar', await center('#fd-file-location')],
    ['blank status-bar space', await blankIn('#statusbar')],
    ['blank menu-bar space', await blankIn('#fd-menubar')],
    ['the side panel’s title', await center('#fd-navigation-heading')],
    ['blank side-panel space', await blankIn('#fd-navigation')],
    ['a grayed zoom arrow', await center('#fd-zoom-down')],
  ];
  for (const [name, point] of spots) {
    assert.ok(point, 'no place to click for ' + name);
    await setDoc('<p>Some text here.</p>', 6);
    await page.mouse.click(point.x, point.y);
    await wait(100);
    const kept = await inText() && await caret() === 6;
    await page.keyboard.type('X');
    await wait(60);
    check(`(c)2 A click on ${name} leaves the cursor in the text, and typing goes on`, kept && (await text()) === 'Some Xtext here.', await text());
  }
  await page.locator('#fd-zoom-reset').click();
  // The buttons there still work from the mouse and the keyboard.
  await setDoc('<p>Some text here.</p>', 6);
  await page.locator('#fd-zoom-up').click();
  check('The zoom arrows still zoom, and keep the cursor too', await page.locator('#fd-zoom-reset').textContent() === '110%' && await inText());
  await page.locator('#fd-zoom-reset').click();
  await page.locator('#fd-menubar [role=menuitem]').first().click();
  check('A click on a menu name still opens the menu', await page.locator('.fd-menu-popup:popover-open').count() === 1);
  await page.keyboard.press('Escape');
  await wait(150);

  // ============================================================= (c) 7 ==
  // Title Case, and apostrophes that open a word.
  async function titled(content) {
    await setDoc(content, 1);
    await page.keyboard.press('Control+a');
    await menu('fmt-case-title');
    await wait(150);
    return html();
  }
  check('(c)7 Title Case keeps the small words small: The Lord of the Rings',
    await titled('<p>the lord of the rings</p>') === '<p>The Lord of the Rings</p>', await html());
  await page.keyboard.press('Control+z');
  await wait(120);
  check('One Ctrl+Z takes it back', (await html()) === '<p>the lord of the rings</p>', await html());
  for (const [from, to] of [
    ['a tale of two cities: a story of the french revolution', 'A Tale of Two Cities: A Story of the French Revolution'],
    ['WAR AND PEACE', 'War and Peace'],
    ['what are you waiting for', 'What Are You Waiting For'],
    ['state-of-the-art design', 'State-of-the-Art Design'],
    ['the old man and the sea — a novella', 'The Old Man and the Sea — A Novella'],
    ['rock ’n’ roll is here to stay', 'Rock ’n’ Roll Is Here to Stay'],
    ['don’t look back in anger', 'Don’t Look Back in Anger'],
  ]) check(`Title Case: ${to}`, await titled('<p>' + from + '</p>') === '<p>' + to + '</p>', await html());
  check('Each selected paragraph is a title of its own',
    await titled('<p>of mice and men</p><p>the sound and the fury</p>') === '<p>Of Mice and Men</p><p>The Sound and the Fury</p>', await html());
  check('Bold and italic stay where they were',
    await titled('<p>the <strong>lord of</strong> the <em>rings</em></p>') === '<p>The <strong>Lord of</strong> the <em>Rings</em></p>', await html());
  check('A heading is put in title case and stays a heading',
    await titled('<h2>the history of the decline and fall</h2>') === '<h2>The History of the Decline and Fall</h2>', await html());
  await setDoc('<p>the lord of the rings</p>', 1);
  await page.keyboard.press('Control+a');
  await menu('fmt-case-upper');
  await wait(120);
  check('UPPERCASE is as it was', (await html()) === '<p>THE LORD OF THE RINGS</p>', await html());
  // Apostrophes. A decade and the ’tis family open with an apostrophe; a
  // quoted word still opens with a quotation mark.
  await setDoc('<p></p>', 1);
  await type("In the '90s, 'tis said, 'twas so. 'Twasn't 'quoted' or 'tissue' then.");
  check('Typed: ’90s, ’tis, ’twas and ’Twasn’t get apostrophes; ‘quoted’ and ‘tissue’ keep their quotation marks',
    (await text()) === 'In the ’90s, ’tis said, ’twas so. ’Twasn’t ‘quoted’ or ‘tissue’ then.', await text());
  await page.evaluate(() => {
    const ed = window.__firstDraft.editor;
    ed.setJSON({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: "The '80s and '90s. 'Tis 'true' enough, isn't it?" }] }] });
    ed.commands.selectAll?.();
    ed.focus();
  });
  await page.keyboard.press('Control+a');
  await menu('fmt-apply-smart');
  await wait(200);
  check('Format → Apply Smart Typography makes the same choices', (await text()) === 'The ’80s and ’90s. ’Tis ‘true’ enough, isn’t it?', await text());

  // ============================================================ NEXT 1 ==
  // The side panel's note editor: number, B I U link and Done on one line.
  await setDoc('<p>alpha beta gamma delta</p>', 6);
  await menu('edit-insert-footnote');
  await page.locator('#fd-note-panel:popover-open').waitFor();
  const parts = async () => ({ card: await rect('#fd-note-panel'), number: await rect('#fd-note-panel h2'), tools: await rect('#fd-note-panel .fd-note-tools'),
    done: await rect('#fd-note-panel [data-note-done]'), words: await rect('#fd-note-panel .fd-endnote-text') });
  const popup = await parts();
  check('NEXT 1 (The note box that opens in the text is as it was: its buttons under its heading)',
    popup.tools.top >= popup.number.bottom - 1 && popup.words.top >= popup.tools.bottom - 1, JSON.stringify(popup));
  await page.keyboard.type('Note text', { delay: 15 });
  await page.keyboard.press('Escape');
  await wait(250);
  for (const view of ['footnotes', 'endnotes']) {
    if (view === 'endnotes') {
      await page.evaluate(() => window.__firstDraft.sidePanel.close());
      await wait(300);
      await select(12);
      await menu('edit-insert-endnote');
      await page.locator('#fd-note-panel:popover-open').waitFor();
      await page.keyboard.type('End text', { delay: 15 });
      await page.keyboard.press('Escape');
      await wait(250);
    }
    await panel(view);
    await page.locator('.fd-panel-view:not([hidden]) li button').first().click();
    await page.locator('#fd-note-panel.fd-docked').waitFor();
    await wait(250);
    const docked = await parts();
    const middle = box => box.top + box.height / 2;
    check(`In the ${view === 'footnotes' ? 'Footnotes' : 'Endnotes'} panel the number, the four buttons and Done are on one line`,
      Math.abs(middle(docked.number) - middle(docked.tools)) <= 3 && Math.abs(middle(docked.done) - middle(docked.tools)) <= 3, JSON.stringify(docked));
    check('in that order: the number at the left, the buttons beside Done at the right',
      docked.number.right <= docked.tools.left && docked.tools.right <= docked.done.left && docked.done.right <= docked.card.right
        && docked.done.left - docked.tools.right < 16 && docked.number.left - docked.card.left < 20, JSON.stringify(docked));
    check('The buttons are Bold, Italic, Underline and Link', (await page.locator('#fd-note-panel .fd-note-tools [data-item]:visible').evaluateAll(nodes =>
      nodes.map(node => node.dataset.item))).join() === 'bold,italic,underline,link');
    check('The note’s text starts right under that line', docked.words.top - docked.card.top <= 50 && docked.words.top >= docked.done.bottom - 1, String(docked.words.top - docked.card.top));
    check('which makes the box a line shorter than the one in the text', docked.words.top - docked.card.top < popup.words.top - popup.card.top - 20,
      (docked.words.top - docked.card.top) + ' against ' + (popup.words.top - popup.card.top));
    // The buttons work where they now are.
    await page.locator('#fd-note-panel .fd-endnote-text .ProseMirror').click();
    await page.keyboard.press('Control+a');
    await page.locator('#fd-note-panel .fd-note-tools [data-item=bold]').click();
    await wait(120);
    check('Bold works from there', /<strong>/.test(await page.locator('#fd-note-panel .fd-endnote-text .ProseMirror').innerHTML()));
    await page.locator('#fd-note-panel .fd-note-tools [data-item=link]').click();
    const form = page.locator('#fd-note-panel .stilo-link-popover:visible');
    await form.waitFor();
    await wait(250);
    const formBox = await form.boundingBox(), cardBox = await rect('#fd-note-panel'), viewBox = await rect('.fd-panel-view:not([hidden])');
    check('Link opens its address line inside the box, under the note, where all of it can be seen',
      formBox.x >= cardBox.left - 1 && formBox.x + formBox.width <= cardBox.right + 1 && formBox.y >= docked.words.top
        && formBox.x + formBox.width <= viewBox.right + 1, JSON.stringify([formBox, cardBox]));
    await page.keyboard.type('https://example.org/', { delay: 5 });
    await page.keyboard.press('Enter');
    await wait(250);
    check('and makes the link', /<a [^>]*href="https:\/\/example\.org\/"/.test(await page.locator('#fd-note-panel .fd-endnote-text .ProseMirror').innerHTML()));
    await page.locator('#fd-note-panel [data-note-done]').click();
    await wait(300);
    check('Done closes the box and keeps the note', !(await page.locator('#fd-note-panel.fd-docked').isVisible())
      && /<strong>.*<\/strong>|<a /.test(await page.locator('.fd-panel-view:not([hidden]) li .fd-note-card-text').first().innerHTML()));
  }
  const noteCard = await (async () => {
    await page.locator('.fd-panel-view:not([hidden]) li button').first().click();
    await page.locator('#fd-note-panel.fd-docked').waitFor();
    const style = await page.evaluate(() => {
      const css = getComputedStyle(document.getElementById('fd-note-panel'));
      return { widths: [css.borderTopWidth, css.borderRightWidth, css.borderBottomWidth, css.borderLeftWidth].join(), style: css.borderTopStyle, radius: css.borderRadius };
    });
    await page.keyboard.press('Escape');
    await wait(250);
    return style;
  })();

  // ============================================================ NEXT 2 ==
  // The side panel's comment box: one thin border all the way round, in the
  // color the theme assigns, like the note boxes.
  await setDoc('<p>alpha beta gamma delta</p><p>second paragraph</p>', 7, 11);
  await menu('edit-add-comment');
  await page.locator('#fd-comment-bubble:popover-open').waitFor();
  await page.keyboard.type('A comment to edit.', { delay: 15 });
  await page.keyboard.press('Escape');
  await wait(250);
  await panel('comments');
  const linkedColor = await themeColor('--fd-c-panel-linked');
  const card = () => page.evaluate(() => {
    const item = document.querySelector('#fd-comments li'), css = getComputedStyle(item), button = getComputedStyle(item.querySelector(':scope > button'));
    const bubble = document.getElementById('fd-comment-bubble'), field = bubble.querySelector('textarea');
    const box = node => { const r = node.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }; };
    const fieldCss = field ? getComputedStyle(field) : null;
    return { classes: item.className, widths: [css.borderTopWidth, css.borderRightWidth, css.borderBottomWidth, css.borderLeftWidth].join(),
      colors: [...new Set([css.borderTopColor, css.borderRightColor, css.borderBottomColor, css.borderLeftColor])].join(), style: css.borderTopStyle, radius: css.borderRadius,
      buttonOutline: button.outlineStyle + ' ' + button.outlineWidth + ' ' + button.outlineColor, item: box(item),
      docked: bubble.classList.contains('fd-docked'), overflow: getComputedStyle(bubble).overflow, field: field && box(field),
      ring: fieldCss && { style: fieldCss.outlineStyle, width: parseFloat(fieldCss.outlineWidth), offset: parseFloat(fieldCss.outlineOffset), focused: document.activeElement === field } };
  });
  await select(8);
  await wait(200);
  let comment = await card();
  check('NEXT 2 (A comment the cursor is in keeps its outline in the theme’s “linked” color)',
    /fd-linked/.test(comment.classes) && comment.buttonOutline === 'solid 2px ' + linkedColor, JSON.stringify(comment));
  await page.locator('#fd-comments li button').first().click();
  await page.locator('#fd-comment-bubble.fd-docked textarea').waitFor();
  await wait(300);
  comment = await card();
  check('While a comment is edited in the panel its box has one thin border, on all four sides',
    /fd-editing/.test(comment.classes) && comment.widths === '1px,1px,1px,1px' && comment.style === 'solid', JSON.stringify(comment));
  check('in the color the theme assigns to a linked or edited box', comment.colors === linkedColor, comment.colors + ' / ' + linkedColor);
  check('with the same width and corners as the note boxes', comment.widths === noteCard.widths && comment.style === noteCard.style && comment.radius === noteCard.radius,
    JSON.stringify([comment.radius, noteCard]));
  check('The card’s own heavy outline is off while it is edited', /^none/.test(comment.buttonOutline), comment.buttonOutline);
  const reach = comment.ring.width + comment.ring.offset;
  check('The comment field’s outline goes all the way round: nothing cuts it off',
    comment.ring.focused && comment.ring.style === 'solid' && comment.overflow === 'visible'
      && comment.field.left - reach >= comment.item.left && comment.field.right + reach <= comment.item.right
      && comment.field.top - reach >= comment.item.top && comment.field.bottom + reach <= comment.item.bottom, JSON.stringify(comment));
  // What is really drawn: the pixels just outside each edge of the field are the outline's color.
  const ringColor = await page.evaluate(() => getComputedStyle(document.querySelector('#fd-comment-bubble textarea')).outlineColor);
  const shot = await page.screenshot({ clip: { x: Math.floor(comment.item.left) - 2, y: Math.floor(comment.item.top) - 2,
    width: Math.ceil(comment.item.right - comment.item.left) + 4, height: Math.ceil(comment.item.bottom - comment.item.top) + 4 } });
  const drawn = await page.evaluate(async ([data, item, field, reach, ringColor, borderColor]) => {
    const image = new Image();
    image.src = 'data:image/png;base64,' + data;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width; canvas.height = image.height;
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    const originX = Math.floor(item.left) - 2, originY = Math.floor(item.top) - 2;
    const scale = image.width / (Math.ceil(item.right - item.left) + 4);
    const rgb = color => color.match(/\d+/g).slice(0, 3).map(Number);
    const near = (pixel, color) => rgb(color).every((value, at) => Math.abs(value - pixel[at]) <= 24);
    const at = (x, y) => context.getImageData(Math.floor((x - originX) * scale), Math.floor((y - originY) * scale), 1, 1).data;
    // Looks along a short line across an edge for a pixel of the wanted color.
    const crosses = (x, y, dx, dy, length, color) => Array.from({ length }, (_, step) => at(x + dx * step, y + dy * step)).some(pixel => near(pixel, color));
    const midX = (field.left + field.right) / 2, midY = (field.top + field.bottom) / 2, span = Math.ceil(reach) + 1;
    const ring = [crosses(midX, field.top - 0.5, 0, -1, span, ringColor), crosses(field.right + 0.5, midY, 1, 0, span, ringColor),
      crosses(midX, field.bottom + 0.5, 0, 1, span, ringColor), crosses(field.left - 0.5, midY, -1, 0, span, ringColor)];
    const cardMidX = (item.left + item.right) / 2, cardMidY = (item.top + item.bottom) / 2;
    const border = [crosses(cardMidX, item.top - 1, 0, 1, 4, borderColor), crosses(item.right + 1, cardMidY, -1, 0, 4, borderColor),
      crosses(cardMidX, item.bottom + 1, 0, -1, 4, borderColor), crosses(item.left - 1, cardMidY, 1, 0, 4, borderColor)];
    return { ring, border };
  }, [shot.toString('base64'), comment.item, comment.field, reach, ringColor, linkedColor]);
  check('On the screen the field’s outline is there above, right, below and left of it', drawn.ring.every(Boolean), JSON.stringify(drawn.ring));
  check('and so is the box’s border, top, right, bottom and left', drawn.border.every(Boolean), JSON.stringify(drawn.border));
  await page.keyboard.press('Escape');
  await wait(300);
  // Dark Mode uses the dark palette's color for the same border.
  await menu('styles-dark-mode');
  await page.waitForFunction(() => matchMedia('(prefers-color-scheme: dark)').matches);
  await wait(300);
  const darkColor = await themeColor('--fd-c-panel-linked');
  await page.locator('#fd-comments li button').first().click();
  await page.locator('#fd-comment-bubble.fd-docked textarea').waitFor();
  await wait(300);
  comment = await card();
  check('Dark Mode draws the same border in the dark palette’s color', darkColor !== linkedColor && comment.colors === darkColor && comment.widths === '1px,1px,1px,1px', comment.colors + ' / ' + darkColor);
  await page.keyboard.press('Escape');
  await wait(250);
  await menu('styles-dark-mode');
  await page.waitForFunction(() => !matchMedia('(prefers-color-scheme: dark)').matches);
  await page.evaluate(() => window.__firstDraft.sidePanel.close());
  await wait(300);
  // A note reference inside the commented passage left a small empty box in
  // the card's description of the passage.
  await setDoc('<p>alpha beta gamma</p>', 9);
  await menu('edit-insert-footnote');
  await page.locator('#fd-note-panel:popover-open').waitFor();
  await page.keyboard.type('A note inside the passage.', { delay: 10 });
  await page.keyboard.press('Escape');
  await wait(250);
  await select(7, 12);
  await menu('edit-add-comment');
  await page.locator('#fd-comment-bubble:popover-open').waitFor();
  await page.keyboard.type('About beta.', { delay: 10 });
  await page.keyboard.press('Escape');
  await wait(250);
  await panel('comments');
  const described = await page.locator('#fd-comments li small:not(.fd-comment-where)').first().textContent();
  check('A comment card describes its passage without a box where a note reference stands',
    described === 'beta' && !described.includes(String.fromCharCode(0xFFFC)), JSON.stringify(described));
  await page.evaluate(() => window.__firstDraft.sidePanel.close());
  await wait(300);

  check('No page errors', errors.length === 0, errors.join(' | '));
} finally { await stop(); }

// ------------------------------------------------- on a custom toolbar --
// The same names and hints when the commands are put on the toolbar.
const custom = mkdtempSync(join(tmpdir(), 'fd-fix-list-toolbar-'));
mkdirSync(join(custom, 'Data'), { recursive: true });
writeFileSync(join(custom, 'Data', 'toolbar.json'), JSON.stringify({ iconSize: 'default', theme: 'light', toolbarVisible: true, toolbarPlace: 'top',
  toolbarItems: ['heading', '|', 'undo', 'redo', 'strike', '|', 'footnote', 'endnote', 'comment', 'characters', 'find'] }));
app = await launch(custom);
try {
  const page = await ready(await app.firstWindow());
  const tips = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('#toolbar .stilo-toolbar [data-item]')].map(node => [node.dataset.item, node.title])));
  check('On the toolbar: Redo (Ctrl+Y), Strikethrough with no key, the note keys, Special character and Find and Replace',
    tips.redo === 'Redo (Ctrl+Y)' && tips.undo === 'Undo (Ctrl+Z)' && tips.strike === 'Strikethrough' && tips.footnote === 'Insert Footnote (Ctrl+Alt+F)'
      && tips.endnote === 'Insert Endnote (Ctrl+Alt+N)' && tips.characters === 'Special character' && tips.find === 'Find and Replace (Ctrl+F)' && tips.heading === 'Style',
    JSON.stringify(tips));
  check('No page errors', errors.length === 0, errors.join(' | '));
} finally { await stop(); }
console.log(checks + ' fix-list checks passed.');

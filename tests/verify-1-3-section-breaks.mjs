// 1.3. Section breaks: putting one in and taking it out, the keys beside it,
// the notes it lists and their numbers, and the way it travels through the
// clipboard, HTML, PDF, ODT, Writer and Word. Also three faults in the
// numbers of notes: endnotes in Word files, endnotes from Writer sections,
// and footnotes that Writer started again on every page. From 1.3.1 the
// footnotes and the endnotes can each start again in every section.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { _electron } from 'playwright-core';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { readClipboard, writeClipboard } from './clipboard.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const profile = mkdtempSync(join(tmpdir(), 'fd-sections-'));
const docs = mkdtempSync(join(tmpdir(), 'fd-sections-docs-'));
mkdirSync(join(profile, 'Data'));
writeFileSync(join(profile, 'Data', 'settings.json'), JSON.stringify({ importNotice: false }));
const errors = [];
let count = 0;
const check = (label, ok, detail) => {
  assert.ok(ok, label + (detail === undefined ? '' : ': ' + JSON.stringify(detail)));
  console.log('PASS ' + label);
  count++;
};
const same = (label, actual, expected) => check(label, actual === expected, { actual, expected });

let app, page;
async function until(label, test, ms = 10000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await test()) return; await new Promise(r => setTimeout(r, 40)); }
  throw Error('Timed out: ' + label);
}
async function launch() {
  app = await _electron.launch({
    args: [resolve(process.env.FD_TEST_ENTRY || '.'), '--no-sandbox', '--disable-gpu'],
    env: { ...process.env, FD_PORTABLE_DIR: profile },
  });
  // Removing notes with the text around them asks first. Here it goes ahead.
  await app.evaluate(({ dialog }) => { dialog.showMessageBox = async () => ({ response: 1 }); });
  return ready(await app.firstWindow());
}
async function ready(p) {
  p.setDefaultTimeout(10000);
  p.on('pageerror', e => errors.push(String(e)));
  await p.locator('#toolbar [data-item=bold]').waitFor();
  await p.waitForFunction(() => window.__firstDraft?.sidePanel);
  await p.evaluate(tools);
  return p;
}

// In the page: documents built from a short notation, and what is on screen.
function tools() {
  const { editor: ed, endnotes } = window.__firstDraft, s = ed.schema, n = s.nodes;
  const inline = parts => parts.map(x => typeof x === 'string' ? s.text(x) : x);
  const note = (kind, text) => n.endnote.create({ key: crypto.randomUUID(), kind, html: '<p>' + text + '</p>' });
  const make = {
    p: (...parts) => n.paragraph.create(null, inline(parts)), h: (...parts) => n.heading.create({ level: 1 }, inline(parts)),
    en: text => note('endnote', text), fn: text => note('footnote', text), brk: attrs => n.sectionBreak.create(attrs || null),
    list: (...items) => n.bulletList.create(null, items.map(t => n.listItem.create(null, make.p(t)))),
    quote: (...items) => n.blockquote.create(null, items.map(t => make.p(t))), code: t => n.codeBlock.create(null, s.text(t)),
    line: () => n.horizontalRule.create(),
    table: () => n.table.create(null, [0, 1].map(r => n.tableRow.create(null, [0, 1].map(c => n.tableCell.create(null, make.p('c' + r + c)))))),
  };
  const start = i => { let pos = 0; for (let k = 0; k < i; k++) pos += ed.state.doc.child(k).nodeSize; return pos; };
  // The place `offset` characters into the first text of block i, or its end.
  const place = (i, offset) => {
    const { doc } = ed.state;
    let pos = start(i) + 1;
    if (offset === 'end') { pos = start(i + 1) - 1; while (!doc.resolve(pos).parent.isTextblock) pos--; return pos; }
    while (!doc.resolve(pos).parent.isTextblock) pos++;
    return pos + offset;
  };
  const short = { paragraph: 'p', heading: 'h', bulletList: 'list', blockquote: 'quote', codeBlock: 'code', horizontalRule: 'line' };
  const listed = section => section.hidden || !section.getClientRects().length ? [] : [
    ...(getComputedStyle(section.querySelector('h2')).display === 'none' ? [] : ['[' + section.querySelector('h2').textContent + ']']),
    ...Array.from(section.querySelectorAll('li'), li => li.dataset.citation + ' ' + li.querySelector('.fd-endnote-text').textContent)];
  window.T = {
    // As opening a file does: a new history, and the lists drawn once.
    set(build) {
      const doc = s.topNodeType.create(null, new Function(...Object.keys(make), 'return [' + build + ']')(...Object.values(make)));
      doc.check();
      ed.setJSON(doc.toJSON(), { resetHistory: true });
      endnotes.render();
    },
    at(i, offset = 0, j = i, to = offset) { ed.commands.select(place(i, offset), place(j, to)); ed.focus(); },
    select(i) { ed.commands.selectNode(start(i)); ed.focus(); },
    // The blocks of the document. A § is a section break, §r one that
    // restarts the numbers, §F one for footnotes alone and §E for endnotes.
    shape() {
      const out = [];
      ed.state.doc.check();
      ed.state.doc.forEach(b => out.push(b.type.name === 'sectionBreak' ? '§' + ({ true: 'r', footnote: 'F', endnote: 'E' }[b.attrs.restart] || '') + (b.attrs.footnotes ? 'f' : '')
        : (short[b.type.name] || b.type.name) + ':' + b.textContent));
      return out.join(' ');
    },
    cursor() {
      const { selection } = ed.state;
      if (selection.node) return selection.node.type.name;
      return selection.$from.parent.textContent + '@' + selection.$from.parentOffset + (selection.empty ? '' : '…');
    },
    // Top to bottom, the text and the notes as they show.
    screen: () => Array.from(document.querySelectorAll('#editor .ProseMirror > :not(.fd-folded), #editor-scroll > .fd-endnotes'), el =>
      el.matches('.fd-section-break') ? [...Array.from(el.querySelectorAll('.fd-endnotes'), listed).flat(), '§'] : el.matches('.fd-endnotes') ? listed(el) : [el.textContent.trim()])
      .flat().filter(Boolean).join(' | '),
    status: () => document.getElementById('fd-status-text').textContent,
  };
}
// A block that the window has not drawn yet has no place for typed text, so
// a new document is drawn before anything else happens to it.
const drawn = () => page.evaluate(() => Promise.race([
  new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))), new Promise(r => setTimeout(r, 300))]));
async function T(name, ...args) {
  const result = await page.evaluate(([name, args]) => window.T[name](...args), [name, args]);
  if (name === 'set') await drawn();
  return result;
}
const shape = () => T('shape'), cursor = () => T('cursor'), screen = () => T('screen'), status = () => T('status');
async function press(...keys) { for (const key of keys) await page.keyboard.press(key, { delay: 40 }); await page.waitForTimeout(60); }
async function menu(id) {
  await app.evaluate(({ BrowserWindow, Menu }, id) => {
    const w = BrowserWindow.getAllWindows()[0];
    w.focus();
    Menu.getApplicationMenu().getMenuItemById(id).click({}, w);
  }, id);
  await page.waitForTimeout(80);
}
const INSERT = 'notes-insert-section', REMOVE = 'notes-remove-section';
const line = (at = 0) => page.locator('.fd-section-line').nth(at);
async function rightClick(target) {
  await target.click({ button: 'right', position: { x: 40, y: 6 } });
  const items = page.locator('.fd-menu-popup [role^=menuitem]');
  await items.first().waitFor();
  return items;
}
async function save(id, file) {
  await app.evaluate(({ dialog }, file) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: file }); }, file);
  if (id) await menu(id); else assert.equal(await page.evaluate(() => window.__firstDraft.save(true)), true);
  await until('writing ' + file, () => existsSync(file) && readFileSync(file).length > 0);
  await page.waitForTimeout(150);
  return file;
}
// Opens a file in its own window, runs the checks on it, and closes it.
async function withFile(file, checks) {
  await app.evaluate(({ dialog }, file) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] }); }, file);
  const next = app.waitForEvent('window'), first = page;
  await menu('file-open');
  page = await ready(await next);
  await page.waitForFunction(name => document.getElementById('fd-file-location').textContent.endsWith(name), file.split(/[\\/]/).pop());
  await page.waitForTimeout(150);
  await checks();
  await close();
  page = first;
}
// Closes the window. Changes in it are not saved.
async function close() {
  const w = await app.browserWindow(page), closed = page.waitForEvent('close');
  const changed = await page.evaluate(() => window.__firstDraft.state.dirty);
  await w.evaluate(w => { w.focus(); w.close(); });
  // The window can be gone before the click has returned.
  if (changed) await page.locator('#fd-close-dialog [data-choice="discard"]').click().catch(() => {});
  await closed;
}
// A document that is open comes to the front, so a copy of it is opened.
function copyOf(file) {
  const copy = file.replace(/(\.\w+)$/, ' copy$1');
  copyFileSync(file, copy);
  return copy;
}
const part = (file, name) => strFromU8(unzipSync(readFileSync(file))[name]);

const ARTICLE = `h('Body'), p('One', en('End one.'), ' two', en('End two.'), ' foot', fn('Foot one.')), h('References'), p('Ref')`;
const THREE = `p('One', en('n1')), brk(), p('Two', en('n2')), brk(), p('Three', en('n3'))`;

try {
  page = await launch();

  // ---- putting one in
  await T('set', ARTICLE);
  same('without a break, the notes come last', await screen(), 'Body | One1 two2 foot1 | References | Ref | [Footnotes] | 1. Foot one. | [Endnotes] | 1. End one. | 2. End two.');
  await T('at', 1, 'end');
  await menu(INSERT);
  same('Notes → Insert Section Break lists them there instead', await screen(), 'Body | One1 two2 foot1 | [Footnotes] | 1. Foot one. | [Endnotes] | 1. End one. | 2. End two. | § | References | Ref');
  same('and the cursor goes on after it', await cursor(), 'References@0');
  check('in view', await page.evaluate(() => {
    const box = getSelection().getRangeAt(0).getBoundingClientRect(), area = document.getElementById('editor-scroll').getBoundingClientRect();
    return box.top >= area.top && box.bottom <= area.bottom;
  }));
  await press('Control+z');
  same('one Undo takes it out', await shape(), 'h:Body p:One two foot h:References p:Ref');
  await press('Control+y');
  same('and Redo puts it back', await shape(), 'h:Body p:One two foot § h:References p:Ref');
  await menu(INSERT);
  check('there is never a second one in the same place', await shape() === 'h:Body p:One two foot § h:References p:Ref' && /already/.test(await status()), await status());

  for (const [label, build, at, shapeAfter, cursorAfter] of [
    ['at the start of a heading it goes above', ARTICLE, [2, 0], 'h:Body p:One two foot § h:References p:Ref', 'References@0'],
    ['and in the middle of a heading too', ARTICLE, [2, 4], 'h:Body p:One two foot § h:References p:Ref', 'References@0'],
    ['in the middle of a paragraph it divides it', `p('OneTwo'), p('x')`, [0, 3], 'p:One § p:Two p:x', 'Two@0'],
    ['at the end of the document it adds a paragraph to go on in', `p('One')`, [0, 'end'], 'p:One § p:', '@0'],
    ['in an empty paragraph it goes above', `p('One'), p(), p('x')`, [1, 0], 'p:One § p: p:x', '@0'],
    ['at the start of a list it goes above', `p('One'), list('a', 'b'), p('x')`, [1, 0], 'p:One § list:ab p:x', 'a@0'],
    ['inside a list it goes below', `p('One'), list('aa', 'b'), p('x')`, [1, 1], 'p:One list:aab § p:x', 'x@0'],
    ['inside a table it goes below', `p('One'), table()`, [1, 1], 'p:One table:c00c01c10c11 § p:', '@0'],
    ['inside a quotation it goes below', `p('One'), quote('q', 'r'), p('x')`, [1, 'end'], 'p:One quote:qr § p:x', 'x@0'],
    ['inside a code block it goes below', `p('One'), code('let x'), p('x')`, [1, 2], 'p:One code:let x § p:x', 'x@0'],
    ['with a selection it goes at its end', `p('One'), p('Two'), p('x')`, [0, 1, 1, 'end'], 'p:One p:Two § p:x', 'x@0'],
  ]) {
    await T('set', build);
    await T('at', ...at);
    await menu(INSERT);
    check(label, await shape() === shapeAfter && await cursor() === cursorAfter, [await shape(), await cursor()]);
  }
  await T('set', `p('One'), p('Two')`);
  await T('at', 0, 0);
  await menu(INSERT);
  check('it needs text before it', await shape() === 'p:One p:Two' && /needs text before/.test(await status()));

  // ---- the button
  await page.evaluate(() => window.__firstDraft.sidePanel.open('control'));
  await T('at', 0, 'end');
  await page.locator('#fd-control [data-item="sectionBreak"]').click();
  same('the Control Panel has a button for it', await shape(), 'p:One § p:Two');
  same('with a name of its own', await page.locator('#fd-control [data-item="sectionBreak"]').getAttribute('aria-label'), 'Insert Section Break');
  check('and an icon', await page.evaluate(() => {
    const use = document.querySelector('#fd-control [data-item="sectionBreak"] use');
    return !!document.querySelector(use.getAttribute('href'))?.innerHTML;
  }));

  // ---- taking one out
  for (const [label, at, shapeAfter, message] of [
    ['Notes → Remove Section Break takes the one that ends this section', [0, 1], 'p:One p:Two § p:Three', /at the next one/],
    ['in the second section too', [2, 1], 'p:One § p:Two p:Three', /at the end of the document/],
    ['and in the last section the one above', [4, 1], 'p:One § p:Two p:Three', /at the end of the document/],
  ]) {
    await T('set', THREE);
    await T('at', ...at);
    const before = await cursor();
    await menu(REMOVE);
    check(label, await shape() === shapeAfter && message.test(await status()) && await cursor() === before, [await shape(), await status(), await cursor()]);
  }
  same('its notes join the next list', await screen(), 'One1 | [Endnotes] | 1. n1 | § | Two2 | Three3 | [Endnotes] | 2. n2 | 3. n3');
  await menu(REMOVE);
  await menu(REMOVE);
  check('with none left it says so', await shape() === 'p:One p:Two p:Three' && /no section breaks/.test(await status()));

  await T('set', THREE);
  await T('at', 4, 2);
  await page.locator('.fd-section-remove').first().click();
  check('the Remove button on the line takes that one, and the cursor stays', await shape() === 'p:One p:Two § p:Three' && await cursor() === 'Three@2' &&
    await page.evaluate(() => document.activeElement.classList.contains('ProseMirror')));
  let items = await rightClick(line());
  same('a right-click on the line has its own commands', (await items.allInnerTexts()).join('/'), 'Restart Footnotes After This Break/Restart Endnotes After This Break/Remove Section Break');
  await items.last().click();
  same('the last one removes it', await shape(), 'p:One p:Two p:Three');

  // ---- keys
  const two = `p('One', en('n1')), brk(), p('Two')`;
  for (const [key, block, offset] of [['Backspace', 2, 0], ['Control+Backspace', 2, 0], ['Delete', 0, 'end'], ['Control+Delete', 0, 'end']]) {
    await T('set', two);
    await T('at', block, offset);
    const before = await cursor();
    await press(key);
    check(`${key} beside a break only selects it`, await shape() === 'p:One § p:Two' && await cursor() === 'sectionBreak');
    await press(key);
    check('and again removes it, with the cursor where it was', await shape() === 'p:One p:Two' && await cursor() === before, await cursor());
  }
  await press('Control+z');
  check('Undo brings it back with its notes', await shape() === 'p:One § p:Two' && /1\. n1 \| §/.test(await screen()));
  await T('select', 1);
  await press('x');
  same('typing with it selected goes on after it', await shape(), 'p:One § p:xTwo');
  await T('select', 1);
  await page.keyboard.insertText('é');
  await page.waitForTimeout(80);
  same('and so does text that comes without a key', await shape(), 'p:One § p:éxTwo');
  await T('select', 1);
  await writeClipboard(app, { text: 'plain ', html: null });
  await press('Control+v');
  await until('the paste', async () => (await shape()).includes('plain'));
  same('and a paste', await shape(), 'p:One § p:plain éxTwo');
  for (const [key, block, offset, to] of [['ArrowRight', 0, 'end', 'Two@0'], ['ArrowDown', 0, 1, 'Two@0'], ['ArrowLeft', 2, 0, 'One@4'], ['ArrowUp', 2, 1, 'One@4']]) {
    await T('set', two);
    await T('at', block, offset);
    await press(key);
    same(`${key} steps over it`, await cursor(), to);
  }
  await T('set', `p('A'), p('One', en('n1')), brk(), p('Two'), p('B')`);
  await T('at', 1, 1);
  await press('Alt+ArrowDown');
  same('Alt+Down moves a paragraph past it', await shape(), 'p:A § p:One p:Two p:B');
  await T('select', 1);
  await press('Alt+ArrowUp', 'Alt+ArrowUp');
  same('Alt+Up never moves it above the only paragraph', await shape(), 'p:A § p:One p:Two p:B');
  await press('Alt+ArrowDown');
  same('and Alt+Down moves the break itself', await shape(), 'p:A p:One § p:Two p:B');
  await T('at', 0, 1, 3, 1);
  await press('Delete');
  same('deleting across it takes it too', await shape(), 'p:Awo p:B');
  await press('Control+z');
  same('and Undo brings everything back', await shape(), 'p:A p:One § p:Two p:B');
  await T('at', 3, 0, 4, 'end');
  await press('Delete');
  same('a section left without text keeps an empty paragraph', await shape(), 'p:A p:One § p:');

  // ---- its notes
  await T('set', THREE);
  same('numbers go on past a break', await screen(), 'One1 | [Endnotes] | 1. n1 | § | Two2 | [Endnotes] | 2. n2 | § | Three3 | [Endnotes] | 3. n3');
  const ticks = async items => (await items.evaluateAll(all => all.map(item => item.getAttribute('aria-checked')))).join();
  items = await rightClick(line());
  same('restarting them is off', await ticks(items), 'false,false,');
  await items.nth(1).click();
  await page.waitForTimeout(80);
  same('Restart Endnotes After This Break starts them again', await screen(), 'One1 | [Endnotes] | 1. n1 | § | Two1 | [Endnotes] | 1. n2 | § | Three2 | [Endnotes] | 2. n3');
  check('the line says so', /endnote numbers restart/.test(await line().innerText()) && !/restart/.test(await line(1).innerText()));
  items = await rightClick(line());
  same('and the command is checked', await ticks(items), 'false,true,');
  await page.keyboard.press('Escape');
  await T('at', 0, 1);
  await press('Control+z');
  check('Undo takes the restart back', /Two2/.test(await screen()));

  // ---- each kind of note on its own, in every section (1.3.1)
  const BOTH = `h('A'), p('One', fn('f1'), en('e1'), fn('f2')), brk(), h('B'), p('Two', fn('f3'), en('e2')), brk(), h('C'), p('Three', fn('f4'), en('e3'))`;
  const texts = () => page.evaluate(() => Array.from(document.querySelectorAll('#editor .ProseMirror > p'), p => p.textContent).join(' '));
  const dialog = page.locator('#fd-note-numbering'), foot = dialog.locator('[name=footnoteRestart]'), end = dialog.locator('[name=endnoteRestart]');
  const state = () => dialog.locator('input').evaluateAll(all => all.map(box => box.indeterminate ? 'some' : box.checked ? 'on' : 'off').join());
  async function numbering(change, ok = true) {
    await menu('notes-numbering');
    await dialog.waitFor();
    const before = await state();
    await change?.();
    await dialog.locator(ok ? '[data-apply]' : '[data-cancel]').click();
    await dialog.waitFor({ state: 'hidden' });
    await page.waitForTimeout(80);
    return before;
  }
  await T('set', BOTH);
  same('both kinds of note run on past a break', await texts(), 'One112 Two32 Three43');
  same('Note Numbering has both restarts off', await numbering(() => foot.check(), false), 'off,off');
  same('and Cancel leaves them off', await texts() + await shape(), 'One112 Two32 Three43h:A p:One § h:B p:Two § h:C p:Three');
  await numbering(() => foot.check());
  same('Restart footnotes starts those again in every section, and the endnotes run on', await screen(), 'A | One112 | [Footnotes] | 1. f1 | 2. f2 | [Endnotes] | 1. e1 | § | ' +
    'B | Two12 | [Footnotes] | 1. f3 | [Endnotes] | 2. e2 | § | C | Three13 | [Footnotes] | 1. f4 | [Endnotes] | 3. e3');
  check('each line says so', /footnote numbers restart/.test(await line().innerText()) && /footnote numbers restart/.test(await line(1).innerText()));
  await T('at', 1, 1);
  await press('Control+z');
  same('one Undo runs them on again', await shape(), 'h:A p:One § h:B p:Two § h:C p:Three');
  await numbering(() => end.check());
  same('Restart endnotes does the same for the endnotes alone', await texts(), 'One112 Two31 Three41');
  await numbering(() => foot.check());
  same('and with both, everything starts again', await texts() + ' ' + await shape(), 'One112 Two11 Three11 h:A p:One §r h:B p:Two §r h:C p:Three');
  same('it shows what is set', await numbering(() => end.uncheck()), 'on,on');
  await T('at', 7, 'end');
  await menu(INSERT);
  same('a new break does what the others do', await shape(), 'h:A p:One §F h:B p:Two §F h:C p:Three §F p:');
  items = await rightClick(line(1));
  same('its right-click commands show it too', await ticks(items), 'true,false,');
  await items.first().click();
  await page.waitForTimeout(80);
  same('one break can differ', await texts(), 'One112 Two12 Three23 ');
  same('Note Numbering then shows neither yes nor no, and OK alone changes nothing', await numbering() + ' ' + await shape(), 'some,off h:A p:One §F h:B p:Two § h:C p:Three §F p:');
  await numbering(() => end.check());
  same('nor does the other choice', await shape(), 'h:A p:One §r h:B p:Two §E h:C p:Three §r p:');
  await numbering(() => foot.check());
  same('until it is made for all of them', await shape(), 'h:A p:One §r h:B p:Two §r h:C p:Three §r p:');

  // A pasted break does what the breaks of its new document do.
  await T('set', `p('One', fn('f1')), brk({ restart: true }), p('Two')`);
  await T('at', 0, 0, 2, 0);
  await press('Control+c');
  for (const [label, build, after] of [
    ['a pasted break runs on where the others do', `p('x', en('n')), brk(), p('y')`, 'p:x § p:One § p:y'],
    ['and starts again where they do', `p('x', en('n')), brk({ restart: 'footnote' }), p('y')`, 'p:x §F p:One §F p:y'],
    ['and keeps its own way where there are none', `p('x')`, 'p:x p:One §r p:'],
  ]) {
    await T('set', build);
    const last = build.includes('brk') ? 2 : 0;
    if (last) await T('at', last, 0); else await T('at', 0, 'end');
    await press(...(last ? ['Control+v'] : ['Enter', 'Control+v']));
    await until('the paste', async () => (await shape()).includes('One'));
    same(label, await shape(), after);
  }

  // Before there is a break, the choice waits for the first one, in the file too.
  await T('set', `p('One', fn('f1')), p('Two', fn('f2'))`);
  await numbering(() => foot.check());
  check('without a break the choice is kept for the first one', /when you insert a section break/.test(await status()) && await texts() === 'One1 Two2');
  await withFile(copyOf(await save(null, join(docs, 'waiting.odt'))), async () => {
    await T('at', 0, 'end');
    await menu(INSERT);
    same('and is still there in the file', await shape() + ' ' + await texts(), 'p:One §F p:Two One1 Two1');
  });
  const setting = name => JSON.parse(readFileSync(join(profile, 'Data', 'settings.json'), 'utf8'))[name];
  check('it is the choice for new documents too', setting('footnoteRestart') === true && setting('endnoteRestart') === true);
  const next = app.waitForEvent('window'), first = page;
  await menu('file-new');
  page = await ready(await next);
  await page.keyboard.insertText('New');
  await menu(INSERT);
  same('as the next one shows', await shape(), 'p:New §r p:');
  await close();
  page = first;
  await T('set', BOTH);
  await numbering(async () => { await foot.check(); await end.check(); });
  await numbering(async () => { await foot.uncheck(); await end.uncheck(); });
  check('and off again', await texts() === 'One112 Two32 Three43' && setting('footnoteRestart') === false && setting('endnoteRestart') === false);

  await T('set', `p('One', en('n1')), h('Notes'), brk(), h('References')`);
  same('a heading typed above the break is the title of the notes', await screen(), 'One1 | Notes | 1. n1 | § | References');
  await T('at', 0, 0);
  await menu('edit-insert-footnote');
  await page.keyboard.insertText('A footnote');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(100);
  same('with footnotes and endnotes both, each list keeps its own', await screen(), '1One1 | Notes | [Footnotes] | 1. A footnote | [Endnotes] | 1. n1 | § | References');
  await page.locator('.fd-section-notes [data-kind="endnote"] [data-edit-note]').click();
  await page.keyboard.insertText(' edited');
  await page.locator('[data-note-done]').click();
  await page.waitForTimeout(100);
  check('Edit works in a list at a break', /1\. n1 edited \| §/.test(await screen()), await screen());
  await page.locator('.fd-section-notes [data-kind="footnote"] a[role="doc-backlink"]').click();
  same('Back to text too', await cursor(), 'One@1');
  await page.evaluate(() => { const ed = window.__firstDraft.editor; ed.view.dispatch(ed.state.tr.setMeta(ed.state.plugins.find(p => p.key.startsWith('fdFolds')).spec.key, { fold: ed.state.doc.child(0).nodeSize })); });
  await page.waitForTimeout(80);
  same('folding the heading hides the notes and the break', await screen(), '1One1 | Notes | References');
  await page.locator('#editor .ProseMirror sup[data-fd-kind="footnote"] a').click();
  await page.waitForTimeout(80);
  check('a click on a note number unfolds them', /1\. A footnote/.test(await screen()) && await page.evaluate(() => document.activeElement.textContent.startsWith('A footnote')));
  await T('set', `p('alpha', en('alpha one')), brk(), p('alpha', en('alpha two'), fn('alpha foot'))`);
  await menu('edit-find-replace');
  await page.locator('.stilo-find-bar__input--find').fill('alpha');
  const seen = [];
  for (let i = 0; i < 5; i++) { await page.keyboard.press('Enter'); await page.waitForTimeout(60); seen.push((await page.locator('.stilo-find-bar__count').innerText()).replace(/^\d of \d( · )?/, '')); }
  same('Find goes through the notes in the order they show', seen.join('/'), '//Endnote 1/Footnote 1/Endnote 2');
  await page.keyboard.press('Escape');

  // ---- the clipboard
  const FULL = `h('Body'), p('One', en('End one.')), h('Notes'), brk({ restart: true }), h('References'), p('Ref', en('End two.'))`;
  const FULLSCREEN = 'Body | One1 | Notes | 1. End one. | § | References | Ref1 | [Endnotes] | 1. End two.';
  await T('set', FULL);
  await T('at', 0, 0);
  await press('Control+a', 'Control+c');
  const copied = await readClipboard(app, 'text/html');
  check('other programs get the notes before the references, and no stray line', !/<hr/.test(copied) &&
    copied.indexOf('End one.') < copied.indexOf('References') && copied.indexOf('References') < copied.indexOf('End two.'));
  await T('set', `p()`);
  await T('at', 0, 0);
  await press('Control+v');
  await until('the paste', async () => (await shape()).includes('References'));
  same('a pasted break is the same as it was', await screen(), FULLSCREEN);
  await T('set', `p('x'), list('item'), p('y')`);
  await T('at', 1, 'end');
  await press('Control+v');
  await until('the paste', async () => (await shape()).includes('References'));
  check('a list takes the text without the break', !(await shape()).includes('§'), await shape());
  await T('set', two);
  await T('select', 1);
  await press('Control+x');
  same('Cut takes a selected break', await shape(), 'p:One p:Two');
  await T('at', 1, 'end');
  await press('Control+v');
  await until('the paste', async () => (await shape()).includes('§'));
  same('and Paste puts it somewhere else', await shape(), 'p:One p:Two § p:');

  // ---- HTML and PDF
  await T('set', FULL);
  const html = await save('file-export-html', join(docs, 'article.html')), text = readFileSync(html, 'utf8'), main = text.slice(text.indexOf('<main'));
  const order = main.match(/<h[12][^>]*>[^<]*|End (?:one|two)\.|data-fd-section-break="[^"]*" hidden|<hr/g).map(s => s.replace(/<h[12][^>]*>/, '')).join(' | ');
  same('HTML has the notes at the break, under the typed title', order, 'Body | Notes | End one. | data-fd-section-break="restart" hidden | References | Endnotes | End two.');
  await withFile(html, async () => same('and opens again as it was', await screen(), FULLSCREEN));
  await T('set', `p('One', fn('f'), en('e')), brk({ restart: 'footnote' }), p('Two', fn('f'), en('e')), brk({ restart: 'endnote' }), p('Three', fn('f'), en('e'))`);
  await withFile(await save('file-export-html', join(docs, 'kinds.html')), async () => same('with one kind of note restarting too', await shape() + ' ' + await texts(), 'p:One §F p:Two §E p:Three One11 Two12 Three21'));
  await T('set', FULL);
  await page.emulateMedia({ media: 'print' });
  const printed = await page.evaluate(() => {
    const top = el => el.getBoundingClientRect().top, [first, second] = document.querySelectorAll('.fd-endnotes li');
    const [body, notes, references] = document.querySelectorAll('#editor .ProseMirror > h1');
    return { line: document.querySelector('.fd-section-line').getClientRects().length, buttons: document.querySelector('.fd-note-actions').getClientRects().length,
      order: top(body) < top(notes) && top(notes) < top(first) && top(first) < top(references) && top(references) < top(second) };
  });
  await page.emulateMedia({ media: null });
  check('in print the line does not show', printed.line === 0 && printed.buttons === 0 && printed.order, printed);
  const pdf = await save('file-export-pdf', join(docs, 'article.pdf'));
  const reader = spawnSync('pdftotext', ['-layout', pdf, '-'], { encoding: 'utf8' });
  if (reader.error || reader.status !== 0) console.log('SKIP the words of the PDF: no pdftotext here');
  else same('the PDF has the notes before the references', reader.stdout.split('\n').map(l => l.trim()).filter(l => l && !/^Page \d/.test(l)).join(' | ').replace(/\s+/g, ' '),
    'Body | One1 | Notes | 1. End one. | References | Ref1 | Endnotes | 1. End two.');

  // ---- ODT
  const odt = await save(null, join(docs, 'article.odt')), content = part(odt, 'content.xml');
  check('ODT has Writer sections that collect their endnotes', (content.match(/<text:section /g) || []).length === 2 &&
    /<text:notes-configuration text:note-class="endnote"\/>/.test(content) && /text:note-class="endnote" text:start-value="1"/.test(content));
  await withFile(copyOf(odt), async () => {
    same('and opens again as it was', await screen(), FULLSCREEN);
    check('to be saved in place', await page.evaluate(() => !!window.__firstDraft.state.path));
  });
  const CHAPTERS = `h('1'), p('a', en('1a'), 'b', en('1b')), brk({ restart: true }), h('2'), p('c', en('2a')), brk(), h('3'), p('d', en('3a')), brk({ restart: true }), h('4'), p('e', en('4a'))`;
  await T('set', CHAPTERS);
  const chapters = await save(null, join(docs, 'chapters.odt'));
  const styles = Object.fromEntries(Array.from(part(chapters, 'content.xml').matchAll(/<style:style style:name="(\w+)" style:family="section">.*?text:note-class="endnote"(?: text:start-value="(\d+)")?/g), m => [m[1], m[2] || '-']));
  same('once numbers restart, each section says where its own begin', Array.from(part(chapters, 'content.xml').matchAll(/<text:section text:style-name="(\w+)"/g), m => styles[m[1]]).join(), '-,1,2,1');
  await withFile(copyOf(chapters), async () => same('and only the breaks that restart come back so', await shape(), 'h:1 p:ab §r h:2 p:c § h:3 p:d §r h:4 p:e'));
  // Footnotes, endnotes, or first the one and then the other. Some sections
  // have no notes, so that their numbers alone do not tell what was chosen.
  const sectionsOf = file => {
    const xml = part(file, 'content.xml');
    const layouts = Object.fromEntries(Array.from(xml.matchAll(/<style:style style:name="(\w+)" style:family="section">(.*?)<\/style:style>/g), ([, name, layout]) =>
      [name, Array.from(layout.matchAll(/note-class="(foot|end)note"(?: text:start-value="(\d+)")?/g), m => m[1] + (m[2] || '')).join('+')]));
    return Array.from(xml.matchAll(/<text:section text:style-name="(\w+)"/g), m => layouts[m[1]]).join(' ');
  };
  const oneToFour = (...breaks) => ['One', 'Two', 'Three', 'Four'].map((t, i) => (i === 1 ? `p('Two')` : `p('${t}', fn('f'), en('e'))`) + (i < 3 ? `, brk({ restart: ${breaks[i]} })` : '')).join(', ');
  for (const [label, breaks, inWriter, after] of [
    ['footnotes that restart have a first number in every section', [`'footnote'`, `'footnote'`, `'footnote'`], 'foot+end foot1+end foot1+end foot1+end', 'p:One §F p:Two §F p:Three §F p:Four'],
    ['endnotes that restart leave the footnotes to the page', [`'endnote'`, `'endnote'`, `'endnote'`], 'end end1 end1 end1', 'p:One §E p:Two §E p:Three §E p:Four'],
    ['each kind has its own first numbers', [`'footnote'`, 'false', `'endnote'`], 'foot+end foot1+end foot1+end foot2+end1', 'p:One §F p:Two § p:Three §E p:Four'],
  ]) {
    await T('set', oneToFour(...breaks));
    const file = await save(null, join(docs, label + '.odt'));
    same(label, sectionsOf(file), inWriter);
    await withFile(copyOf(file), async () => same('and the breaks come back as they were', await shape(), after));
  }
  // Version 1.3.0 wrote no list of the breaks, and restarted both kinds at once.
  await T('set', oneToFour('true', 'false', 'false'));
  const older = await save(null, join(docs, 'from-1-3-0.odt')), oldFiles = unzipSync(readFileSync(older));
  oldFiles['content.xml'] = strToU8(strFromU8(oldFiles['content.xml']).replace(/<text:notes-configuration text:note-class="footnote"[^>]*>/g, ''));
  oldFiles['meta.xml'] = strToU8(strFromU8(oldFiles['meta.xml']).replace(/&quot;breaks&quot;:\[.*?\],|"breaks":\[.*?\],/, ''));
  check('a file from 1.3.0 has no list of its breaks', !strFromU8(oldFiles['meta.xml']).includes('breaks'));
  writeFileSync(older, zipSync(oldFiles));
  await withFile(copyOf(older), async () => check('and both kinds restart as they did there', (await shape()).startsWith('p:One §r p:Two'), await shape()));
  await T('set', `p('One', en('n1'), fn('f1')), p('Two')`);
  const unbroken = await save(null, join(docs, 'plain.odt'));
  check('without a break there is no section', !part(unbroken, 'content.xml').includes('<text:section'));
  check('Writer is told to count footnotes through the document, not by the page',
    /<text:notes-configuration text:note-class="footnote"[^>]* text:start-numbering-at="document"/.test(part(unbroken, 'styles.xml')));

  // ---- a document from Writer
  const writer = join(docs, 'writer-sections.odt');
  copyFileSync(join(here, 'writer-sections.odt'), writer);
  await withFile(writer, async () => {
    same('Writer’s sections become breaks, with their own numbering', await screen(),
      'First chapter | Alphai and betaii with an aside1. | [Footnotes] | 1. Foot alpha. | [Endnotes] | i. End alpha. | ii. End beta. | § | ' +
      'Second chapter | Gammai with an aside1. | [Footnotes] | 1. Foot gamma. | [Endnotes] | i. End gamma. | § | References | Author, A. 2020.ii | [Endnotes] | ii. End last.');
    same('the second lists its footnotes there in Writer as well', await shape(), 'h:First chapter p:Alpha and beta with an aside. §r h:Second chapter p:Gamma with an aside. §f h:References p:Author, A. 2020. p:');
    const again = part(await save(null, join(docs, 'writer-again.odt')), 'content.xml');
    check('and goes back to Writer that way', /<text:notes-configuration text:note-class="footnote" text:start-value="1"\/><text:notes-configuration text:note-class="endnote" text:start-value="1"\/>/.test(again));
  });

  // ---- Word
  await T('set', FULL);
  const docx = await save('file-export-docx', join(docs, 'article.docx'));
  const ends = Array.from(part(docx, 'word/document.xml').matchAll(/<w:sectPr\b.*?<\/w:sectPr>/gs), m => m[0]);
  check('Word gets a section, continued on the same page', ends.length === 2 && ends[1].includes('<w:type w:val="continuous"/>'));
  check('the paragraph before the break ends it', /<w:sectPr\b(?:(?!<w:p[ >]).)*<\/w:pPr>(?:(?!<w:p[ >]).)*Notes/s.test(part(docx, 'word/document.xml')));
  check('its endnotes come at the end of the section', /<w:endnotePr><w:pos w:val="sectEnd"\/><\/w:endnotePr>(?:<w:compat|<\/w:settings)/.test(part(docx, 'word/settings.xml')));
  check('they are numbered 1, 2, 3 and start again where the break says', ends.every(s => /<w:endnotePr><w:numFmt w:val="decimal"\/>/.test(s)) &&
    !ends[0].includes('numRestart') && (ends[1].match(/<w:numRestart w:val="eachSect"\/>/g) || []).length === 2);
  await withFile(docx, async () => same('and Word gives the break back', await screen(), FULLSCREEN));
  await T('set', oneToFour(`'footnote'`, 'false', `'endnote'`));
  const kinds = await save('file-export-docx', join(docs, 'kinds.docx'));
  same('Word restarts only the kind that was chosen', Array.from(part(kinds, 'word/document.xml').matchAll(/<w:sectPr\b.*?<\/w:sectPr>/gs), ([layout]) =>
    ['footnote', 'endnote'].filter(kind => new RegExp(`<w:${kind}Pr>(?:(?!</w:${kind}Pr>).)*numRestart`).test(layout)).join('+') || '-').join(), '-,footnote,-,endnote');
  await withFile(kinds, async () => same('and gives that back too', await shape(), 'p:One §F p:Two § p:Three §E p:Four'));
  await T('set', `p('One', en('n1'), en('n2')), p('Two')`);
  const plain = await save('file-export-docx', join(docs, 'plain.docx'));
  check('without a break, endnotes are still 1, 2, 3 and not i, ii, iii', /<w:endnotePr><w:numFmt w:val="decimal"\/><\/w:endnotePr>/.test(part(plain, 'word/document.xml')) &&
    !part(plain, 'word/settings.xml').includes('sectEnd'));
  // As Word itself writes it: the end of a section in its last paragraph, or
  // in an empty one of its own.
  const w = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"', files = unzipSync(readFileSync(plain));
  const para = (t, end = '', note = '') => `<w:p>${end && `<w:pPr><w:sectPr>${end}</w:sectPr></w:pPr>`}${t && `<w:r><w:t>${t}</w:t></w:r>`}${note && `<w:r><w:endnoteReference w:id="${note}"/></w:r>`}</w:p>`;
  const size = '<w:pgSz w:w="12240" w:h="15840"/>', word = (name, place) => {
    const file = join(docs, name);
    files['word/document.xml'] = strToU8(`<w:document ${w}><w:body>${para('One', '', 1)}${para('Two', size)}${para('\ue004Refs')}${para('', size)}${para('Late', '', 2)}<w:sectPr><w:endnotePr><w:numRestart w:val="eachSect"/></w:endnotePr>${size}</w:sectPr></w:body></w:document>`);
    files['word/settings.xml'] = strToU8(`<w:settings ${w}><w:endnotePr>${place}</w:endnotePr></w:settings>`);
    writeFileSync(file, zipSync(files));
    return file;
  };
  await withFile(word('by-section.docx', '<w:pos w:val="sectEnd"/>'), async () => same('a Word document with endnotes at the end of its sections opens with breaks', await shape(), 'p:One p:Two § p:\ue004Refs §E p:Late'));
  await withFile(word('by-document.docx', ''), async () => check('one with sections for its pages alone does not', !(await shape()).includes('§'), await shape()));

  // ---- a draft that was never saved
  await T('set', FULL);
  await T('at', 5, 'end');
  await page.keyboard.insertText(' kept');
  const data = join(profile, 'Data'), read = (...file) => readFileSync(join(data, ...file), 'utf8');
  await until('the recovery copy', () => { try {
    return JSON.parse(read('session.json')).documents.some(({ snapshot }) => snapshot && read('Drafts', snapshot + '.json').includes(' kept'));
  } catch { return false; } });
  await app.evaluate(({ app }) => app.exit(0)).catch(() => {});
  page = await launch();
  await page.waitForFunction(() => window.__firstDraft.editor.getText().includes('kept'));
  same('only the open document comes back', app.windows().length, 1);
  await page.waitForTimeout(150);
  same('a break is in the recovered draft', await shape(), 'h:Body p:One h:Notes §r h:References p:Ref kept');

  assert.deepEqual(errors, []);
  console.log(`All ${count} section break checks passed.`);
} finally {
  await app?.evaluate(({ app }) => app.exit(0)).catch(() => {});
}

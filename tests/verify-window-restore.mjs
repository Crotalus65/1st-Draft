// 1.0.0: a restored session returns every window to where it was.
//  - "Restore the previous session" brought the documents back and opened each
//    window at the opening size, wherever it had been and however large. Each
//    window now returns to the place and size it had at exit, and comes back
//    maximized if it was.
//  - The frame is kept with each document in Data/session.json, and once more
//    for the window last worked in, so that a session with no document to
//    bring back still returns its one window.
//  - A window that could no longer be reached (a monitor gone, a damaged
//    record) is brought back onto a screen; anything else is left exactly as
//    recorded.
//  - With "Start a new session" nothing is restored, as before.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { _electron } from 'playwright-core';

const entry = resolve(process.env.FD_TEST_ENTRY || '.');
// The test display has no window manager, so no window there is ever
// maximized or minimized. This entry stands in for one: a maximized window
// reports the whole screen and remembers the bounds it had before.
const managed = mkdtempSync(join(tmpdir(), 'fd-frame-entry-'));
writeFileSync(join(managed, 'package.json'), JSON.stringify({ name: 'firstdraft-test', main: 'test.cjs' }));
writeFileSync(join(managed, 'test.cjs'), `
  const { BrowserWindow, screen } = require('electron');
  const proto = BrowserWindow.prototype;
  const real = { getBounds: proto.getBounds, getNormalBounds: proto.getNormalBounds, show: proto.show };
  const normal = new WeakMap();
  globalThis.maximizeCalls = [];
  proto.maximize = function () {
    globalThis.maximizeCalls.push({ id: this.id, visible: this.isVisible(), bounds: real.getBounds.call(this) });
    if (!normal.has(this)) normal.set(this, real.getBounds.call(this));
    real.show.call(this);
    this.emit('maximize');
  };
  proto.unmaximize = function () { if (normal.delete(this)) this.emit('unmaximize'); };
  proto.isMaximized = function () { return normal.has(this) && !this.pretendMinimized; };
  proto.isMinimized = function () { return !!this.pretendMinimized; };
  proto.getNormalBounds = function () { return normal.get(this) || real.getBounds.call(this); };
  proto.getBounds = function () { return normal.has(this) ? screen.getPrimaryDisplay().workArea : real.getBounds.call(this); };
  require(${JSON.stringify(entry)});
`);

let checks = 0;
function check(label, ok, detail = '') {
  assert.ok(ok, label + (detail ? ' — ' + detail : ''));
  console.log('PASS ' + label);
  checks++;
}
const errors = [];
let app;
const pause = ms => new Promise(done => setTimeout(done, ms));
function profile(name) {
  const folder = mkdtempSync(join(tmpdir(), `fd-frame-${name}-`));
  mkdirSync(join(folder, 'Data'));
  return folder;
}
const session = folder => JSON.parse(readFileSync(join(folder, 'Data', 'session.json'), 'utf8'));
function rewrite(folder, edit) {
  const data = session(folder);
  edit(data);
  writeFileSync(join(folder, 'Data', 'session.json'), JSON.stringify(data) + '\n');
}
async function ready(page) {
  page.setDefaultTimeout(15000);
  page.on('pageerror', error => errors.push(error.message));
  await page.emulateMedia({ colorScheme: null });
  await page.locator('#toolbar [data-item=bold]').waitFor({ state: 'attached' });
  await page.waitForFunction(() => window.__firstDraft?.sidePanel);
  const win = await app.browserWindow(page);
  await win.evaluate(w => w.isVisible() || new Promise(done => w.once('show', done)));
  await win.dispose();
  await page.waitForTimeout(300);
  return page;
}
async function launch(folder, { files = [], wm = false } = {}) {
  app = await _electron.launch({
    args: [wm ? managed : entry, '--no-sandbox', '--disable-gpu', ...files],
    env: { ...process.env, FD_PORTABLE_DIR: folder },
  });
  return ready(await app.firstWindow());
}
async function pages(count) {
  for (let i = 0; i < 100 && app.windows().length < count; i++) await pause(100);
  assert.equal(app.windows().length, count, 'number of windows');
  const list = [];
  for (const page of app.windows()) list.push(await ready(page));
  return list;
}
async function windowId(page) {
  const handle = await app.browserWindow(page), id = await handle.evaluate(win => win.id);
  await handle.dispose();
  return id;
}
const inWindow = async (page, action, arg) => app.evaluate(({ BrowserWindow }, [id, source, arg]) =>
  new Function('win', 'arg', `return (${source})(win, arg)`)(BrowserWindow.fromId(id), arg), [await windowId(page), String(action), arg]);
const frame = page => inWindow(page, win => ({ ...win.getBounds(), visible: win.isVisible(), maximized: win.isMaximized() }));
async function place(page, rect) {
  await inWindow(page, (win, rect) => win.setBounds(rect), rect);
  await pause(250);
}
const same = (a, b, slack = 2) => !!a && !!b && ['x', 'y', 'width', 'height'].every(key => Math.abs(a[key] - b[key]) <= slack);
const show = value => JSON.stringify(value);
async function menu(page, command) {
  const id = await windowId(page);
  await app.evaluate(({ BrowserWindow, Menu }, [id, command]) => {
    const win = BrowserWindow.fromId(id); win.focus(); Menu.getApplicationMenu().getMenuItemById(command).click({}, win);
  }, [id, command]);
}
// File → Exit from a window, with an answer for each unsaved document that
// asks. The window is brought forward first, as it is when someone uses its menu.
async function exit(page, answers = []) {
  await inWindow(page, win => win.focus());
  await until(() => inWindow(page, win => win.isFocused()), 'the window to come forward');
  const ended = app.waitForEvent('close');
  await menu(page, 'file-exit');
  for (const [asked, choice] of answers) await asked.locator(`#fd-close-dialog [data-choice=${choice}]`).click();
  await ended;
}
const kill = () => app.evaluate(({ app }) => app.exit(0)).catch(() => {});
const text = page => page.evaluate(() => window.__firstDraft.editor.view.dom.innerText.trim());
async function type(page, words) {
  await page.evaluate(() => window.__firstDraft.editor.focus());
  await page.waitForTimeout(250);
  await page.keyboard.type(words, { delay: 40 });
}
async function until(test, what) {
  for (let i = 0; i < 100; i++) { try { if (await test()) return; } catch { /* not written yet */ } await pause(100); }
  assert.fail('Timed out waiting for ' + what);
}
const another = (page, filePath) => {
  const opening = app.waitForEvent('window');
  return app.evaluate(({ app }, filePath) => app.emit('second-instance', {}, [], '', { filePath }), filePath).then(() => opening).then(ready);
};
const opening = bounds => bounds.width >= 1024 && bounds.width <= 1440 && Math.abs(bounds.height - Math.round(bounds.width * 9 / 16)) <= 2;

try {
  // ---- 1. One saved document ----
  const one = profile('one');
  const chapter = join(one, 'Chapter.md'), notes = join(one, 'Notes.txt');
  writeFileSync(chapter, '# Chapter one\n\nThe first chapter.\n');
  writeFileSync(notes, 'Notes for the chapter.\n');
  let page = await launch(one, { files: [chapter] });
  const area = await app.evaluate(({ screen }) => screen.getPrimaryDisplay().workArea);
  assert.ok(area.width >= 1100 && area.height >= 760, 'These checks need a screen of at least 1100 x 760: ' + show(area));
  const A = { x: area.x + 40, y: area.y + 30, width: 900, height: 640 };
  const B = { x: area.x + 180, y: area.y + 110, width: 760, height: 520 };
  const C = { x: area.x + 96, y: area.y + 64, width: 820, height: 600 };
  const first = await frame(page);
  check('A window that is not restored opens at the opening size', opening(first) && first.visible, show(first));
  await place(page, A);
  check('The window can be given another place and size', same(await frame(page), A), show(await frame(page)));
  await exit(page);
  let saved = session(one);
  check('Exit records where the document’s window was', saved.documents.length === 1 && same(saved.documents[0].frame, A) && saved.documents[0].frame.maximized === false,
    show(saved.documents[0]?.frame));
  check('Exit records the window last worked in as well', same(saved.frame, A), show(saved.frame));

  page = await launch(one);
  let now = await frame(page);
  check('The restored document’s window returns to its place and size', same(now, A) && now.visible, show(now));
  check('The document itself is back', /The first chapter/.test(await text(page)));
  await exit(page);
  page = await launch(one);
  check('It is still there after a second restart with nothing touched', same(await frame(page), A), show(await frame(page)));

  // ---- 2. Two windows, each with its own frame; a new window still opens the ordinary way ----
  let second = await another(page, notes);
  const fresh = await frame(second);
  check('A document opened during a restored session gets a window of the opening size', opening(fresh) && !same(fresh, A), show(fresh));
  await place(second, B);
  await place(page, C);
  await exit(page);
  saved = session(one);
  const frameFor = name => saved.documents.find(item => (item.path || item.importedFrom || '').endsWith(name))?.frame;
  check('Each document is recorded with its own window', same(frameFor('Chapter.md'), C) && same(frameFor('Notes.txt'), B), show(saved.documents.map(item => item.frame)));
  page = await launch(one);
  let both = await pages(2);
  let byText = {};
  for (const item of both) byText[/first chapter/.test(await text(item)) ? 'chapter' : 'notes'] = item;
  check('Both windows return, each to its own place and size', same(await frame(byText.chapter), C) && same(await frame(byText.notes), B),
    show([await frame(byText.chapter), await frame(byText.notes)]));
  await until(async () => await app.evaluate(({ BrowserWindow }) => BrowserWindow.getFocusedWindow()?.id ?? null) === await windowId(byText.chapter), 'the window last worked in to be in front');
  check('The window last worked in is the one in front', true);

  // ---- 3. Closing one window takes it out of the session; the other keeps its frame ----
  const closing = byText.notes.waitForEvent('close');
  await menu(byText.notes, 'file-close-window');
  await closing;
  const D = { x: area.x + 12, y: area.y + 20, width: 1000, height: 700 };
  await place(byText.chapter, D);
  await exit(byText.chapter);
  saved = session(one);
  check('A closed document leaves no window behind in the record', saved.documents.length === 1 && same(saved.documents[0].frame, D), show(saved.documents.map(item => item.frame)));
  page = await launch(one);
  check('Only the remaining document returns, where it was', (await pages(1)).length === 1 && same(await frame(page), D), show(await frame(page)));

  // ---- 4. A window left partly off the screen is restored exactly; one that cannot be reached is brought back ----
  const hanging = { x: area.x + area.width - 300, y: area.y + 90, width: 800, height: 560 };
  await place(page, hanging);
  await exit(page);
  page = await launch(one);
  check('A window hanging off the edge of the screen returns exactly there', same(await frame(page), hanging), show(await frame(page)));
  await exit(page);
  rewrite(one, data => { data.documents[0].frame = { x: area.x + area.width + 4000, y: area.y + area.height + 3000, width: 900, height: 640, maximized: false }; });
  page = await launch(one);
  now = await frame(page);
  check('A window recorded on a screen that is gone is brought onto this one at the same size',
    now.width === 900 && now.height === 640 && now.x >= area.x && now.y >= area.y && now.x + now.width <= area.x + area.width && now.y + now.height <= area.y + area.height, show(now));
  await exit(page);
  rewrite(one, data => { data.documents[0].frame = { x: area.x - 5000, y: area.y - 4000, width: area.width + 900, height: area.height + 700, maximized: false }; });
  page = await launch(one);
  now = await frame(page);
  check('One that is also too large is shrunk to the screen', same(now, area), show(now));
  await exit(page);

  // ---- 5. A record that is not a frame: the window opens the ordinary way and the document still returns ----
  for (const [label, bad] of [['no frame at all', undefined], ['words', 'wide'], ['text for numbers', { x: '10', y: 10, width: 900, height: 640 }],
    ['a negative size', { x: 10, y: 10, width: -900, height: 640 }], ['a missing number', { x: 10, y: 10, width: 900 }], ['an empty list', []]]) {
    rewrite(one, data => { if (bad === undefined) delete data.documents[0].frame; else data.documents[0].frame = bad; data.frame = bad ?? null; });
    page = await launch(one);
    now = await frame(page);
    check(`A record with ${label} gives a window of the opening size, with its document`, opening(now) && now.visible && /The first chapter/.test(await text(page)), show(now));
    await exit(page);
  }

  // ---- 6. The rules themselves, for arrangements this display cannot show ----
  page = await launch(one);
  const cases = [
    // [frame, work areas, minimum]
    [{ x: 2000, y: 100, width: 900, height: 700, maximized: false }, [{ x: 0, y: 0, width: 1920, height: 1040 }, { x: 1920, y: 0, width: 1280, height: 984 }], [480, 400]],
    [{ x: 2000, y: 100, width: 900, height: 700, maximized: true }, [{ x: 0, y: 0, width: 1920, height: 1040 }], [480, 400]],
    [{ x: 1500, y: 60, width: 1000, height: 700, maximized: false }, [{ x: 0, y: 0, width: 1920, height: 1040 }, { x: 1920, y: 0, width: 1280, height: 984 }], [480, 400]],
    [{ x: -7, y: 0, width: 974, height: 1047, maximized: false }, [{ x: 0, y: 0, width: 1920, height: 1040 }], [480, 400]],
    [{ x: 300, y: -200, width: 900, height: 700, maximized: false }, [{ x: 0, y: 0, width: 1920, height: 1040 }], [480, 400]],
    [{ x: 100.4, y: 80.6, width: 200, height: 100, maximized: false }, [{ x: 0, y: 0, width: 1920, height: 1040 }], [480, 400]],
    [{ x: 100, y: 80, width: 900, height: 700, maximized: false }, [], [480, 400]],
    [{ x: 2400, y: 1200, width: 1400, height: 900, maximized: false }, [{ x: 0, y: 0, width: 1366, height: 728 }], [480, 400]],
    [{ x: -1700, y: 300, width: 800, height: 600, maximized: false }, [{ x: -1920, y: 0, width: 1920, height: 1040 }, { x: 0, y: 0, width: 1920, height: 1040 }], [480, 400]],
    [{ x: -1700, y: 300, width: 800, height: 600, maximized: false }, [{ x: 0, y: 0, width: 1920, height: 1040 }], [480, 400]],
  ];
  const placed = await app.evaluate((_electron, [file, cases]) => {
    const { placement } = process.mainModule.require(file);
    return cases.map(item => placement(...item));
  }, [join(entry, 'main', 'window-frame.js'), cases]);
  const rule = (index, bounds, maximized = false) => placed[index] && same(placed[index].bounds, bounds, 0) && placed[index].maximized === maximized;
  check('Rule: a window on a second monitor stays there', rule(0, { x: 2000, y: 100, width: 900, height: 700 }), show(placed[0]));
  check('Rule: with that monitor gone it moves to the one that is left, still maximized if it was', rule(1, { x: 1020, y: 100, width: 900, height: 700 }, true), show(placed[1]));
  check('Rule: a window lying across two monitors is left as it is', rule(2, { x: 1500, y: 60, width: 1000, height: 700 }), show(placed[2]));
  check('Rule: a window snapped to half the screen, edges and all, is left as it is', rule(3, { x: -7, y: 0, width: 974, height: 1047 }), show(placed[3]));
  check('Rule: a window whose title strip is above the screen is moved down into it', rule(4, { x: 300, y: 0, width: 900, height: 700 }), show(placed[4]));
  check('Rule: a recorded size below the smallest a window may have is raised to it', rule(5, { x: 100, y: 81, width: 480, height: 400 }), show(placed[5]));
  check('Rule: with no screen to go by, the window opens the ordinary way', placed[6] === null, show(placed[6]));
  check('Rule: a window from a larger screen is fitted to a smaller one', rule(7, { x: 0, y: 0, width: 1366, height: 728 }), show(placed[7]));
  check('Rule: a window on a monitor to the left stays there', rule(8, { x: -1700, y: 300, width: 800, height: 600 }), show(placed[8]));
  check('Rule: with that monitor gone it comes to the left edge of the one that is left', rule(9, { x: 0, y: 300, width: 800, height: 600 }), show(placed[9]));
  await exit(page);

  // ---- 7. An unsaved draft that is kept returns to its window, even one moved after the draft was written ----
  const draft = profile('draft');
  page = await launch(draft);
  await place(page, A);
  await type(page, 'Unsaved words');
  await until(() => session(draft).documents.some(item => item.snapshot), 'the draft to be written');
  check('A draft is recorded with the window it is in', same(session(draft).documents[0].frame, A), show(session(draft).documents[0].frame));
  await place(page, B);
  await exit(page, [[page, 'keep']]);
  saved = session(draft);
  check('Keeping the draft at exit records where its window is then', saved.documents.length === 1 && !!saved.documents[0].snapshot && same(saved.documents[0].frame, B), show(saved.documents[0]?.frame));
  page = await launch(draft);
  check('The kept draft returns to that window', same(await frame(page), B) && /Unsaved words/.test(await text(page)), show(await frame(page)));

  // ---- 8. After a crash the draft returns to the window recorded with it ----
  await place(page, C);
  await type(page, ' and more');
  await until(() => readFileSync(join(draft, 'Data', 'Drafts', session(draft).documents[0].snapshot + '.json'), 'utf8').includes('and more'), 'the later draft to be written');
  await kill();
  page = await launch(draft);
  check('A draft recovered after a crash returns to the window it was last recorded in', same(await frame(page), C) && /Unsaved words and more/.test(await text(page)), show(await frame(page)));
  await exit(page, [[page, 'discard']]);
  saved = session(draft);
  check('Discarding it leaves no document, and still records the window', saved.documents.length === 0 && same(saved.frame, C), show(saved));

  // ---- 9. A session with no document: the one window returns to where the last one was ----
  page = await launch(draft);
  now = await frame(page);
  check('With no document to bring back, the empty window returns to where the last window was', same(now, C) && await text(page) === '', show(now));
  const extra = app.waitForEvent('window');
  await menu(page, 'file-new');
  const made = await ready(await extra);
  check('File → New then opens a window of the opening size', opening(await frame(made)), show(await frame(made)));
  const gone = made.waitForEvent('close');
  await menu(made, 'file-close-window');
  await gone;
  await place(page, D);
  await exit(page);
  check('An empty window is recorded too', session(draft).documents.length === 0 && same(session(draft).frame, D), show(session(draft).frame));
  page = await launch(draft, { files: [chapter] });
  check('Started by opening a document, that session’s one window is where the last window was',
    (await pages(1)).length === 1 && same(await frame(page), D) && /The first chapter/.test(await text(page)), show(await frame(page)));
  await exit(page);

  // ---- 10. Maximized, and minimized ----
  const big = profile('maximized');
  const manuscript = join(big, 'Manuscript.md');
  writeFileSync(manuscript, 'A manuscript in a maximized window.\n');
  page = await launch(big, { files: [manuscript], wm: true });
  await place(page, A);
  await inWindow(page, win => win.maximize());
  check('The stand-in window manager reports the window maximized', (await frame(page)).maximized && same(await frame(page), area), show(await frame(page)));
  await exit(page);
  saved = session(big);
  check('A maximized window is recorded as maximized, with the bounds it returns to when restored down',
    saved.documents[0].frame.maximized === true && same(saved.documents[0].frame, A) && saved.frame.maximized === true, show(saved.documents[0].frame));
  page = await launch(big, { wm: true });
  const calls = await app.evaluate(() => globalThis.maximizeCalls);
  const id = await windowId(page);
  now = await frame(page);
  check('It comes back maximized', now.maximized && now.visible && calls.length === 1 && calls[0].id === id, show({ now, calls }));
  check('It was given its restored-down bounds first, and was not shown before being maximized', same(calls[0].bounds, A) && calls[0].visible === false, show(calls[0]));
  check('Restoring it down gives those bounds', same(await inWindow(page, win => { win.unmaximize(); return win.getBounds(); }), A));
  await inWindow(page, win => win.maximize());
  await inWindow(page, win => { win.pretendMinimized = true; });
  await exit(page);
  saved = session(big);
  check('A maximized window that is minimized at exit is still recorded as maximized', saved.documents[0].frame.maximized === true && same(saved.documents[0].frame, A), show(saved.documents[0].frame));
  page = await launch(big, { wm: true });
  check('It comes back maximized and on the screen, not minimized', (await frame(page)).maximized && (await frame(page)).visible);
  await inWindow(page, win => win.unmaximize());
  await place(page, B);
  await inWindow(page, win => { win.pretendMinimized = true; });
  await exit(page);
  saved = session(big);
  check('A window minimized at exit is recorded with the place it returns to', saved.documents[0].frame.maximized === false && same(saved.documents[0].frame, B), show(saved.documents[0].frame));
  page = await launch(big, { wm: true });
  now = await frame(page);
  check('It comes back at that place, on the screen', same(now, B) && now.visible && !now.maximized && (await app.evaluate(() => globalThis.maximizeCalls)).length === 0, show(now));
  await exit(page);

  // ---- 11. "Start a new session": nothing is restored, windows included ----
  const plain = profile('new');
  writeFileSync(join(plain, 'Data', 'settings.json'), JSON.stringify({ startup: 'new' }));
  const letter = join(plain, 'Letter.txt');
  writeFileSync(letter, 'A letter.\n');
  page = await launch(plain, { files: [letter] });
  await place(page, B);
  await exit(page);
  page = await launch(plain);
  now = await frame(page);
  check('With “Start a new session” the window opens at the opening size, empty', opening(now) && await text(page) === '' && (await pages(1)).length === 1, show(now));
  await exit(page);
  page = await launch(plain, { files: [letter] });
  check('And so does a document opened at startup', opening(await frame(page)) && /A letter/.test(await text(page)), show(await frame(page)));
  await exit(page);

  assert.deepEqual(errors, [], 'No page errors');
  console.log(`\nAll ${checks} window restore checks passed.`);
} finally {
  await kill();
}

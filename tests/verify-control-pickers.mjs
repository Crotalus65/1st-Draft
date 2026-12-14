// Reproduce the narrow-window case with long lists in the real Control Panel.
// 3.10.0: the font and size menus are in Text and the style menus in
// Paragraph, so by default they sit lower in the panel and are reached by
// scrolling it; the same checks run again with Paragraph and Text moved to
// the top.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron } from 'playwright-core';

const app = await _electron.launch({
  args: [process.env.FD_TEST_ENTRY || '.', '--no-sandbox', '--disable-gpu'],
  env: { ...process.env, FD_PORTABLE_DIR: mkdtempSync(join(tmpdir(), 'fd-pickers-')) },
});
const pickers = ['paragraphStyle', 'characterStyle', 'fontFamily', 'fontSize'];
try {
  const page = await app.firstWindow();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.waitForFunction(() => window.__firstDraft?.controlPanel);
  const win = await app.browserWindow(page);
  const panel = page.locator('#fd-control');
  const menu = panel.locator('.fd-control-menus .stilo-popover:not([hidden])');
  const settle = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  async function resize(width, height) {
    await win.evaluate((w, [width, height]) => w.setContentSize(width, height), [width, height]);
    await page.waitForFunction(([width, height]) => innerWidth === width && innerHeight === height, [width, height]);
    await settle();
  }
  async function open(id) {
    const trigger = id === 'fontSize' ? panel.locator('.stilo-font-size__input') : panel.locator(`[data-item="${id}"]`);
    await trigger.click();
    await menu.waitFor({ state: 'visible' });
    await settle();
  }
  async function close() {
    await page.keyboard.press('Escape');
    await menu.waitFor({ state: 'hidden' });
  }
  // Scrolls the panel to put a menu's button just under the panel heading
  // ('top'), at the bottom of the panel ('bottom'), or out of view 'above'
  // or 'below'. Says where the button ended up: 'in', 'above' or 'below'.
  async function put(id, where) {
    const at = await panel.evaluate((section, [id, where]) => {
      const trigger = id === 'fontSize' ? section.querySelector('.stilo-font-size__input') : section.querySelector(`[data-item="${id}"]`);
      const upper = section.querySelector('header').getBoundingClientRect().bottom;
      const lower = section.getBoundingClientRect().bottom;
      const box = trigger.getBoundingClientRect();
      section.scrollTop += { top: box.top - upper - 6, bottom: box.bottom - lower + 6, above: box.bottom - upper + 12, below: box.top - lower - 12 }[where];
      const now = trigger.getBoundingClientRect();
      return now.bottom <= upper ? 'above' : now.top >= lower ? 'below' : 'in';
    }, [id, where]);
    await settle();
    return at;
  }
  const order = () => page.evaluate(() => [...document.querySelectorAll('#fd-control .fd-control-group')].map(g => g.dataset.group).join());
  async function geometry(label) {
    const g = await menu.evaluate(list => {
      const section = list.closest('#fd-control');
      const box = list.getBoundingClientRect();
      const anchor = list.parentElement.querySelector('[aria-expanded="true"]').getBoundingClientRect();
      const upper = section.querySelector('header').getBoundingClientRect().bottom;
      const lower = section.getBoundingClientRect().bottom;
      const hit = y => list.contains(document.elementFromPoint(box.left + box.width / 2, y));
      return { top: box.top, bottom: box.bottom, height: box.height, upper, lower, anchorTop: anchor.top,
        anchorBottom: anchor.bottom, scrolls: list.scrollHeight > list.clientHeight, hit: hit(box.top + 4) && hit(box.bottom - 4) };
    });
    const detail = label + ' ' + JSON.stringify(g);
    assert.ok(g.top >= g.upper && g.bottom <= g.lower && g.hit, detail);
    const down = g.top >= g.anchorBottom, up = g.bottom <= g.anchorTop;
    assert.ok(down || up, detail);
    // If it opens up, the list would not have fit below. If it opens down,
    // a long list has either reached its normal height or used the roomier side.
    if (up) assert.ok(g.height > g.lower - g.anchorBottom - 9, detail);
    return { ...g, down };
  }

  await page.locator('#fd-panel-toggle').click();
  await page.locator('#fd-side-panel .fd-panel-tabs [data-view=control]').click();
  await page.evaluate(font => {
    const fd = window.__firstDraft;
    // Use the same licensed test face under several family names to exercise
    // a long font menu on a machine with any number of installed fonts.
    const faces = Array.from({ length: 18 }, (_, i) =>
      `@font-face{font-family:"Test family ${i}";font-style:normal;font-weight:400;src:url("data:font/ttf;base64,${font}")}`);
    fd.loadFileText('<html><head><style id="firstdraft-embedded-fonts">' + faces.join('\n') +
      '</style></head><body><p>Picker test</p></body></html>', null);
    const manifest = JSON.parse(fd.styles.exportStyles());
    for (const kind of ['paragraph', 'character']) {
      for (let i = 0; i < 22; i++) manifest.styles[kind + i] = { kind, name: kind + ' ' + i, props: {} };
    }
    fd.styles.importStyles(JSON.stringify(manifest));
  }, readFileSync(new URL('./fonts/CrimsonPro[wght].ttf', import.meta.url), 'base64'));

  assert.equal(await order(), 'file,edit,text,insert,paragraph');
  await resize(1040, 750);
  await open('fontFamily');
  const wide = await geometry('Wide window');
  assert.ok(wide.down);
  await resize(520, 400);
  // The font menu is the third group down: in the small window it takes
  // scrolling to see it. At the bottom of the panel its list opens upward,
  // just under the panel heading downward.
  assert.equal(await put('fontFamily', 'bottom'), 'in');
  const narrow = await geometry('Resized with the font list open');
  assert.ok(narrow.scrolls && narrow.height < wide.height && !narrow.down, JSON.stringify(narrow));
  assert.equal(await put('fontFamily', 'top'), 'in');
  const turned = await geometry('Font menu scrolled to the top of the small panel');
  assert.ok(turned.scrolls && turned.down, JSON.stringify(turned));
  // Back in the large window the open list grows again, to the height a
  // list opened afresh there gets. (The panel stays at the narrow width the
  // small window gave it, so the buttons above the menu wrap as they did
  // not before and the menu sits lower than at the start.)
  await resize(1040, 750);
  await panel.evaluate(el => { el.scrollTop = 0; });
  await settle();
  const grown = await geometry('Expanded with the font list open');
  assert.ok(grown.height > narrow.height && grown.height > turned.height, JSON.stringify([narrow, turned, grown]));
  await close();
  await open('fontFamily');
  assert.equal((await geometry('Opened afresh in the large window')).height, grown.height);
  await close();
  console.log('PASS An open font list changes sides, shrinks and grows with its window');

  // Exercise section scrolling separately from scrolling the options, in a
  // window short enough for the panel to scroll: the font menu can go up
  // under the panel heading, the style menu down past the bottom.
  await resize(1040, 520);
  for (const [id, side] of [['fontFamily', 'above'], ['paragraphStyle', 'below']]) {
    await open(id);
    const from = await panel.evaluate(el => el.scrollTop);
    await panel.evaluate((el, by) => { el.scrollTop += by; }, side === 'above' ? 18 : -18);
    await settle();
    assert.notEqual(await panel.evaluate(el => el.scrollTop), from, id + ' panel scrolled');
    await geometry('Scrolled panel ' + id);
    assert.equal(await put(id, side), side, id + ' scrolls out of view ' + side);
    await menu.waitFor({ state: 'hidden' });
    assert.equal(await put(id, side === 'above' ? 'top' : 'bottom'), 'in');
    await menu.waitFor({ state: 'visible' });
    await geometry(id + ' back in view from ' + side);
    await close();
  }
  console.log('PASS Scrolling the panel keeps a list with its trigger');

  async function narrowPickers(label) {
    for (const place of ['top', 'bottom', 'off']) {
      await win.evaluate((w, place) => w.webContents.send('toolbar:layout', {
        visible: place !== 'off', place: place === 'bottom' ? 'bottom' : 'top',
      }), place);
      await resize(520, 400);
      for (const id of pickers) {
        await panel.evaluate(el => { el.scrollTop = 0; });
        await open(id);
        const box = await geometry(label + place + ' ' + id);
        assert.ok(box.scrolls, id + ' should scroll');
        // And with its button at either end of the panel's view.
        for (const end of ['top', 'bottom']) {
          assert.equal(await put(id, end), 'in');
          const at = await geometry(label + place + ' ' + id + ' at the ' + end);
          assert.ok(at.scrolls, id + ' should scroll at the ' + end);
        }
        await close();
      }
      console.log('PASS ' + (label ? label + 'all' : 'All') + ' four narrow-window pickers clear the title bar, toolbar and status bar with the toolbar ' + place);
    }
  }
  await narrowPickers('');
  // 3.10.0: again with Paragraph and Text moved to the top, where the menus
  // were before, and then back in the standard order for the rest.
  await resize(1040, 750);
  const mover = (group, step) => panel.locator(`[data-group="${group}"] [data-move="${step}"]`);
  for (let i = 0; i < 4; i++) await mover('paragraph', -1).click();
  for (let i = 0; i < 2; i++) await mover('text', -1).click();
  assert.equal(await order(), 'paragraph,text,file,edit,insert');
  await narrowPickers('With Paragraph and Text moved up, ');
  await resize(1040, 750);
  for (let i = 0; i < 4; i++) await mover('paragraph', 1).click();
  for (let i = 0; i < 2; i++) await mover('text', 1).click();
  assert.equal(await order(), 'file,edit,text,insert,paragraph');

  await win.evaluate(w => w.webContents.send('toolbar:layout', { visible: true, place: 'top' }));
  await settle();
  for (const id of ['paragraphStyle', 'characterStyle', 'fontFamily']) {
    await page.evaluate(() => { const ed = window.__firstDraft.editor; ed.commands.select(1, 7); ed.focus(); });
    await open(id);
    const last = menu.getByRole('menuitemradio').last();
    const name = (await last.innerText()).trim();
    await page.keyboard.press('End');
    assert.ok(await last.evaluate(el => {
      const r = el.getBoundingClientRect();
      return document.activeElement === el && el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
    }), id + ' last option is reachable');
    await geometry(id + ' after End');
    if (id === 'fontFamily') await last.click();
    else await page.keyboard.press('Enter');
    await menu.waitFor({ state: 'hidden' });
    await page.waitForFunction(({ id, name }) =>
      document.querySelector(`#fd-control [data-item="${id}"] .stilo-dropdown__value`).textContent.trim() === name, { id, name });
    console.log('PASS The last option in ' + id + ' can be reached and applied');
  }

  await resize(675, 540);
  await win.evaluate(w => w.webContents.setZoomFactor(1.35));
  await page.evaluate(() => { document.documentElement.dataset.panelText = 'larger'; });
  for (const id of pickers) {
    await open(id);
    await geometry('Scaled window ' + id);
    await close();
  }
  console.log('PASS Larger panel text and 135% window scaling keep the lists inside the panel');
  await win.dispose();
  assert.deepEqual(errors, []);
} finally {
  await app.evaluate(({ app }) => app.exit(0)).catch(() => {});
}

// Exercise both real font pickers, including their shared session state.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron } from 'playwright-core';

const profile = mkdtempSync(join(tmpdir(), 'fd-recent-fonts-'));
mkdirSync(join(profile, 'Data'));
writeFileSync(join(profile, 'Data', 'settings.json'), JSON.stringify({ startup: 'new', fontSource: 'builtin', importNotice: false }));
const launch = file => _electron.launch({
  args: [process.env.FD_TEST_ENTRY || '.', '--no-sandbox', '--disable-gpu', ...(file ? [file] : [])], env: { ...process.env, FD_PORTABLE_DIR: profile },
});
const base = ['Default', 'Sans serif', 'Serif', 'Monospace'];
const embedded = ['Draft Face', 'Draft-Face', '漢字', '書体', 'Fieldwork Serif', "O'Brien Serif"];
const fontData = readFileSync(new URL('./fonts/CrimsonPro[wght].ttf', import.meta.url), 'base64');
const fixture = join(profile, 'Picker fonts.html');
const faces = embedded.map(name => '@font-face{font-family:"' + name + '";font-style:normal;font-weight:400;src:url("data:font/ttf;base64,' + fontData + '")}');
writeFileSync(fixture, '<html><head><style id="firstdraft-embedded-fonts">' + faces.join('\n') +
  '</style></head><body><p><span style="font-family: serif">Sample text.</span></p></body></html>');
const errors = [];

async function ready(p) {
  p.setDefaultTimeout(8000);
  p.on('pageerror', e => errors.push(e.message));
  await p.locator('#toolbar [data-item=fontFamily]').waitFor({ state: 'attached' });
  await p.waitForFunction(() => window.__firstDraft?.editor);
  return p;
}
async function fresh(app, from) {
  const next = app.waitForEvent('window');
  const win = await app.browserWindow(from);
  const id = await win.evaluate(w => w.id);
  await win.dispose();
  await app.evaluate(({ Menu, BrowserWindow }, id) => Menu.getApplicationMenu().getMenuItemById('file-new').click({}, BrowserWindow.fromId(id)), id);
  return ready(await next);
}
async function showPanel(p) {
  if (!(await p.locator('#fd-side-panel').isVisible())) await p.locator('#fd-panel-toggle').click();
  await p.locator('#fd-side-panel .fd-panel-tabs [data-view=control]').click();
}
async function picker(p, where = '#toolbar', openKey) {
  const host = p.locator(where);
  const trigger = host.locator('[data-item=fontFamily]');
  if (openKey) await trigger.press(openKey);
  else await trigger.click();
  const menu = host.getByRole('menu', { name: 'Font', exact: true });
  await menu.waitFor();
  return menu;
}
const names = locator => locator.getByRole('menuitemradio').allTextContents().then(items => items.map(s => s.trim()));
async function layout(menu, expected, catalog) {
  const recent = menu.getByRole('group', { name: 'Recent fonts', exact: true });
  assert.deepEqual(await names(recent), expected);
  assert.deepEqual(await names(menu), [...expected, ...catalog.filter(name => !expected.includes(name))]);
  assert.equal(await menu.getByRole('separator').count(), expected.length ? 1 : 0);
  if (expected.length) assert.ok(await recent.evaluate(el =>
    el === el.parentElement.firstElementChild && el.nextElementSibling.tagName === 'HR'
    && getComputedStyle(el.nextElementSibling).borderTopWidth === '1px'));
}
const selectedFont = p => p.evaluate(() => window.__firstDraft.editor.getAttributes('textStyle').fontFamily?.replace(/^["']|["']$/g, '') ?? null);
async function pick(p, where, name) {
  const menu = await picker(p, where);
  await menu.getByRole('menuitemradio', { name, exact: true }).click();
  await menu.waitFor({ state: 'hidden' });
}

let app = await launch(fixture);
try {
  const a = await ready(await app.firstWindow());
  await a.waitForFunction(file => window.__firstDraft.state.importedFrom === file || window.__firstDraft.state.path === file, fixture);
  const b = await fresh(app, a);
  await a.evaluate(() => {
    const ed = window.__firstDraft.editor;
    ed.commands.select(1, 7);
    ed.focus();
  });
  await showPanel(a);
  const catalog = [...base, ...embedded];
  for (const where of ['#toolbar', '#fd-control']) {
    await layout(await picker(a, where), [], catalog);
    await a.keyboard.press('Escape');
  }
  console.log('PASS Opening a document and inspecting either picker leaves recents empty');

  await pick(a, '#toolbar', 'Draft Face');
  let menu = await picker(a, '#fd-control');
  await layout(menu, ['Draft Face'], catalog);
  assert.equal(await menu.getByRole('menuitemradio', { name: 'Draft Face', exact: true }).getAttribute('aria-checked'), 'true');
  await menu.getByRole('menuitemradio', { name: 'Draft-Face', exact: true }).click();
  assert.equal(await selectedFont(a), 'Draft-Face');
  await pick(a, '#toolbar', '漢字');
  await pick(a, '#fd-control', '書体');
  assert.equal(await selectedFont(a), '書体');
  await pick(a, '#toolbar', 'Draft Face');
  menu = await picker(a, '#fd-control', 'ArrowDown');
  await layout(menu, ['Draft Face', '書体', '漢字', 'Draft-Face'], catalog);
  const active = () => a.evaluate(() => document.activeElement.textContent.trim());
  assert.equal(await active(), 'Draft Face');
  await a.keyboard.press('ArrowDown');
  assert.equal(await active(), '書体');
  await a.keyboard.press('End');
  assert.equal(await active(), 'Fieldwork Serif');
  await a.keyboard.press('ArrowDown');
  assert.equal(await active(), 'Draft Face');
  await a.keyboard.press('ArrowUp');
  assert.equal(await active(), 'Fieldwork Serif');
  await a.keyboard.press('Home');
  await a.keyboard.press('ArrowDown');
  await a.keyboard.press('Enter');
  await menu.waitFor({ state: 'hidden' });
  assert.equal(await selectedFont(a), '書体');
  console.log('PASS Reselection, check marks, keyboard order and non-Latin families work in both pickers');

  await pick(a, '#fd-control', 'Serif');
  await pick(a, '#toolbar', 'Default');
  assert.equal(await selectedFont(a), null);
  const before = ['Serif', '書体', 'Draft Face', '漢字'];
  menu = await picker(a, '#toolbar');
  await layout(menu, before, catalog);
  console.log('PASS A fifth family displaces the oldest and Default clears the font without entering the list');
  await pick(b, '#toolbar', 'Monospace');
  await layout(menu, before, catalog);
  await a.keyboard.press('Escape');
  const next = ['Monospace', 'Serif', '書体', 'Draft Face'];
  await layout(await picker(a, '#fd-control'), next, catalog);
  await a.keyboard.press('Escape');
  console.log('PASS Other windows share choices and leave an already-open menu steady');

  const c = await fresh(app, b);
  await layout(await picker(c), ['Monospace', 'Serif'], base);
  await c.keyboard.press('Escape');
  await c.locator('#fd-toolbar-toggle').click();
  await showPanel(c);
  await pick(c, '#fd-control', 'Sans serif');
  await layout(await picker(a, '#fd-control'), ['Sans serif', 'Monospace', 'Serif', '書体'], catalog);
  await a.keyboard.press('Escape');
  console.log('PASS New windows filter out unavailable document fonts and the Control Panel works with the toolbar hidden');

  for (const name of embedded.slice(0, 4)) await pick(a, '#fd-control', name);
  await layout(await picker(c, '#fd-control', 'ArrowDown'), [], base);
  assert.equal(await c.evaluate(() => document.activeElement.textContent.trim()), 'Default');
  await c.keyboard.press('Escape');
  console.log('PASS Keyboard focus stays in the menu when all recent families belong to another document');

  for (const page of [a, b, c]) await page.evaluate(() => {
    window.firstDraft.onConfirmClose(() => { void window.firstDraft.closeChoice('discard'); });
  });
  const quit = app.waitForEvent('close');
  await app.evaluate(({ app }) => { app.quit(); });
  await quit;
  app = await launch();
  const restarted = await ready(await app.firstWindow());
  await showPanel(restarted);
  await layout(await picker(restarted, '#fd-control'), [], base);
  assert.deepEqual(errors, []);
  console.log('PASS A fresh application session with the same profile starts with an empty list');
} finally {
  await app.evaluate(({ app }) => app.exit(0)).catch(() => {});
}

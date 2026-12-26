// 3.5.0: collapsible headings, the toolbar's show/hide button, the opening
// window size and the side panel (Comments, Footnotes, Endnotes, Navigation
// and Styles views; Styles is the Control Panel since 3.6.0).
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron } from 'playwright-core';
import { unzipSync, strFromU8 } from 'fflate';
import { writeClipboard } from './clipboard.mjs';

const profile = mkdtempSync(join(tmpdir(), 'fd-panel-'));
const launch = () => _electron.launch({
  args: [process.env.FD_TEST_ENTRY || '.', '--no-sandbox', '--disable-gpu'],
  env: { ...process.env, FD_PORTABLE_DIR: profile },
});
const app = await launch();
let checks = 0;
function check(label, ok, detail = '') {
  assert.ok(ok, label + (detail ? ' ' + detail : ''));
  console.log('PASS ' + label);
  checks++;
}
const errors = [];
async function ready(page) {
  page.on('pageerror', error => errors.push(error.message));
  await page.locator('#toolbar [data-item=bold]').waitFor({ state: 'attached' });
  await page.waitForFunction(() => window.__firstDraft?.sidePanel);
  return page;
}
async function menu(page, command) {
  const win = await app.browserWindow(page);
  const id = await win.evaluate(w => w.id);
  await win.dispose();
  await app.evaluate(({ BrowserWindow, Menu }, { id, command }) => {
    const win = BrowserWindow.fromId(id);
    win.focus();
    Menu.getApplicationMenu().getMenuItemById(command).click({}, win);
  }, { id, command });
}
const text = page => page.evaluate(() => window.__firstDraft.editor.getText());
const hiddenBlocks = page => page.evaluate(() => [...document.querySelectorAll('#editor .ProseMirror > *')]
  .filter(e => getComputedStyle(e).display === 'none').map(e => e.textContent));
const select = (page, from, to = from) => page.evaluate(([from, to]) => {
  const ed = window.__firstDraft.editor; ed.commands.select(from, to); ed.focus();
}, [from, to]);
// Clicks the triangle in the margin left of a top-level heading.
async function triangle(page, name) {
  const heading = page.locator('#editor .ProseMirror > :is(h1,h2,h3,h4,h5,h6)', { hasText: name }).first();
  await heading.hover();
  const box = await heading.boundingBox();
  if (!box) throw Error('No heading box for ' + name + ': ' + await page.evaluate(() => document.querySelector('#editor').innerHTML.slice(0, 300)));
  const line = await heading.evaluate(h => parseFloat(getComputedStyle(h).lineHeight));
  await page.mouse.click(box.x - 6, box.y + (Number.isFinite(line) ? line : box.height) / 2);
}
const SAMPLE = '<h1>Introduction</h1><p>Intro text one.</p><p>Intro text two.</p>' +
  '<h2>Background</h2><p>Background text with needle inside.</p>' +
  '<h2>Method</h2><p>Method text.</p><h1>Results</h1><p>Results text.</p>';

try {
  let page = await ready(await app.firstWindow());

  // ---------------------------------------------------------- window size --
  const bounds = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getBounds());
  check('A new window opens between 1,024 and 1,440 pixels wide', bounds.width >= 1024 && bounds.width <= 1440, JSON.stringify(bounds));
  check('A new window opens at 16:9', Math.abs(bounds.height - Math.round(bounds.width * 9 / 16)) <= 2, JSON.stringify(bounds));

  // ------------------------------------------------- show or hide toolbar --
  const toggle = page.locator('#fd-toolbar-toggle');
  check('The toolbar button sits at the right end of the status bar', await page.evaluate(() => {
    const bar = document.getElementById('statusbar'), button = document.getElementById('fd-toolbar-toggle');
    return bar.lastElementChild === button && bar.getBoundingClientRect().right - button.getBoundingClientRect().right < 16;
  }));
  check('The status bar text is unchanged', /^\d+ words? \| 100% \| Untitled$/.test((await page.textContent('#statusbar')).trim()));
  await toggle.click();
  check('The button hides the toolbar', !(await page.locator('#toolbar').isVisible()));
  check('Its label offers to show the toolbar again', await toggle.getAttribute('aria-label') === 'Show the toolbar');
  check('The choice is kept in Data/toolbar.json',
    JSON.parse(readFileSync(join(profile, 'Data', 'toolbar.json'), 'utf8')).toolbarVisible === false);
  await page.locator('#editor .ProseMirror').click();
  await page.keyboard.press('Control+f');
  const findBar = page.locator('#toolbar .stilo-find-bar');
  await findBar.waitFor();
  check('Ctrl+F shows the Find and Replace bar on its own', await findBar.isVisible() &&
    !(await page.locator('#toolbar .stilo-toolbar').isVisible()));
  check('The find field has the focus', await page.evaluate(() => document.activeElement?.classList.contains('stilo-find-bar__input--find')));
  await page.keyboard.press('Escape');
  await findBar.waitFor({ state: 'hidden' });
  check('Closing Find hides the bar again', !(await page.locator('#toolbar').isVisible()));
  const next = app.waitForEvent('window');
  await page.keyboard.press('Control+n');
  const second = await ready(await next);
  check('A new window also starts without the toolbar', !(await second.locator('#toolbar').isVisible()));
  const secondBounds = await (await app.browserWindow(second)).evaluate(w => w.getBounds());
  check('A window without the toolbar still opens at the toolbar width', secondBounds.width === bounds.width, JSON.stringify(secondBounds));
  await second.locator('#fd-toolbar-toggle').click();
  await page.locator('#toolbar .stilo-toolbar').waitFor();
  check('Showing the toolbar again applies to every window', await page.locator('#toolbar .stilo-toolbar').isVisible());
  await second.close();

  // -------------------------------------------------- collapsible headings --
  await page.evaluate(html => window.__firstDraft.loadFileText(html, null), SAMPLE);
  const original = await text(page);
  await triangle(page, 'Introduction');
  check('The triangle folds a heading down to the next heading of its level',
    JSON.stringify(await hiddenBlocks(page)) === JSON.stringify(['Intro text one.', 'Intro text two.', 'Background', 'Background text with needle inside.', 'Method', 'Method text.']),
    JSON.stringify(await hiddenBlocks(page)));
  check('Folding does not change the document', await text(page) === original &&
    !(await page.evaluate(() => window.__firstDraft.state.dirty)));
  check('A folded heading keeps its triangle showing', await page.locator('#editor h1[data-fold="closed"]').evaluate(h => getComputedStyle(h, '::before').opacity !== '0'));
  await page.emulateMedia({ media: 'print' });
  check('Print and PDF show folded text', (await hiddenBlocks(page)).length === 0);
  await page.emulateMedia({ media: 'screen' });
  const odt = await page.evaluate(async () => Array.from(await window.__firstDraft.exportODT()));
  const content = strFromU8(unzipSync(Uint8Array.from(odt))['content.xml']);
  check('A saved document keeps the folded text', content.includes('Background text with needle inside.'));

  // Delete at the end of a folded heading would join hidden text: it unfolds.
  await select(page, 13);
  await page.keyboard.press('Delete');
  await page.waitForTimeout(100);
  check('Delete at a folded heading unfolds it and deletes nothing', (await hiddenBlocks(page)).length === 0 && await text(page) === original);
  await triangle(page, 'Introduction');
  await page.keyboard.press('Control+a');
  await page.keyboard.type('x');
  await page.waitForTimeout(100);
  check('Typing over a selection that crosses a fold unfolds it first', (await hiddenBlocks(page)).length === 0 && await text(page) === original);
  await page.keyboard.press('Control+a');
  await triangle(page, 'Background');
  await page.keyboard.press('Backspace');
  await page.waitForTimeout(100);
  check('Backspace over a selection that crosses a fold unfolds it first', (await hiddenBlocks(page)).length === 0 && await text(page) === original);

  await triangle(page, 'Background');
  await page.locator('#editor .ProseMirror > h2', { hasText: 'Background' }).click();
  await page.keyboard.press('End');
  await page.keyboard.press('ArrowDown');
  await page.waitForTimeout(100);
  check('Arrow keys step over folded text', (await hiddenBlocks(page)).length === 1 &&
    await page.evaluate(() => window.getSelection().anchorNode?.parentElement?.closest('h2')?.textContent) === 'Method');
  await page.keyboard.press('Control+f');
  await page.locator('#toolbar .stilo-find-bar__input--find').fill('needle');
  await page.waitForFunction(() => /1/.test(document.querySelector('#toolbar .stilo-find-bar__count')?.textContent || ''));
  await page.keyboard.press('Enter');
  await page.waitForTimeout(200);
  check('Find opens a folded section to show the match', (await hiddenBlocks(page)).length === 0);
  await page.keyboard.press('Escape');
  await triangle(page, 'Results');
  await page.keyboard.press('Control+z');
  check('Undo is not affected by folding', await text(page) === original);
  await page.evaluate(html => window.__firstDraft.loadFileText(html, null), SAMPLE);
  check('A document always opens unfolded', (await hiddenBlocks(page)).length === 0 &&
    await page.locator('#editor [data-fold="closed"]').count() === 0);

  // ------------------------------------------------------------ side panel --
  const panel = page.locator('#fd-side-panel');
  check('The side panel starts closed', !(await panel.isVisible()));
  await page.locator('#fd-panel-toggle').click();
  check('The thin strip button opens it', await panel.isVisible());
  const tab = view => panel.locator(`.fd-panel-tabs [data-view="${view}"]`);
  const positions = await panel.getByRole('tab').evaluateAll(tabs =>
    tabs.map(t => ({ view: t.dataset.view, x: t.getBoundingClientRect().left })));
  assert.deepEqual(positions.map(t => t.view), ['control', 'navigation', 'comments', 'footnotes', 'endnotes', 'styles']);
  check('The six side-panel tabs follow the requested left-to-right order',
    positions.every((t, i) => i === 0 || positions[i - 1].x < t.x));
  check('Empty views are grayed out', await tab('footnotes').getAttribute('aria-disabled') === 'true' &&
    await tab('endnotes').getAttribute('aria-disabled') === 'true' && await tab('navigation').getAttribute('aria-disabled') === 'false');
  await tab('navigation').press('Home');
  check('Home opens the Control Panel', await tab('control').getAttribute('aria-selected') === 'true');
  await tab('control').press('ArrowRight');
  check('Right from the Control Panel opens Navigation', await tab('navigation').getAttribute('aria-selected') === 'true');

  // Navigation
  await tab('navigation').click();
  const rows = page.locator('.fd-nav-tree > *');
  check('Navigation lists the headings and paragraph boxes', await rows.count() === 9);
  await page.locator('.fd-nav-paragraph', { hasText: 'Method text.' }).locator('button').click();
  check('A paragraph box puts the cursor in that paragraph', await page.evaluate(() =>
    window.getSelection().anchorNode?.parentElement?.closest('p')?.textContent) === 'Method text.');
  check('The paragraph with the cursor is marked', await page.locator('.fd-nav-tree [aria-current]').textContent() === 'Method text.');
  await page.locator('.fd-nav-heading', { hasText: 'Introduction' }).locator('.fd-nav-twisty').click();
  check('Folding in Navigation folds the text too', (await hiddenBlocks(page)).length === 6 && await rows.count() === 3);
  await triangle(page, 'Introduction');
  check('Unfolding in the text unfolds Navigation', await rows.count() === 9);
  await page.locator('.fd-panel-option input').uncheck();
  check('Show paragraphs can be turned off', await rows.count() === 4);
  await page.locator('.fd-panel-option input').check();
  await triangle(page, 'Background');
  await page.locator('.fd-nav-paragraph', { hasText: 'needle' }).waitFor({ state: 'detached' });
  await page.locator('.fd-nav-heading', { hasText: 'Background' }).locator('.fd-nav-go').click();
  check('Navigation can reach a folded heading', await page.evaluate(() =>
    window.getSelection().anchorNode?.parentElement?.closest('h2')?.textContent) === 'Background');

  // Control Panel (the Styles view until 3.6.0): the style menus.
  await tab('control').click();
  const paragraphMenu = page.locator('#fd-control [data-item="paragraphStyle"]');
  await select(page, 16);
  await page.waitForTimeout(50);
  check('The Control Panel shows the style at the cursor', (await paragraphMenu.textContent()).trim() === 'Body Text');
  await select(page, 3);
  await page.waitForTimeout(50);
  check('A heading without a style of its own shows its kind', (await paragraphMenu.textContent()).trim() !== 'Body Text');
  await paragraphMenu.click();
  await page.locator('#fd-control [role="menuitemradio"]', { hasText: 'Body Text' }).click();
  check('Choosing a style applies it', await page.evaluate(() => window.__firstDraft.editor.state.doc.firstChild.type.name) === 'paragraph');
  await page.keyboard.press('Control+z');
  await select(page, 16);
  await page.locator('#fd-control [data-modify="paragraph"]').click();
  await page.locator('#fd-styles-overlay').waitFor();
  check('Modify… opens the Styles dialog on the style at the cursor',
    await page.locator('#fd-style-select option:checked').textContent() === 'Body Text');
  await page.locator('#fd-styles-cancel').click();
  await page.locator('#fd-control [data-new="character"]').click();
  await page.locator('#fd-styles-overlay').waitFor();
  check('New… opens the dialog with a new style to name',
    await page.locator('#fd-style-name').inputValue() === 'New character style');
  await page.locator('#fd-styles-cancel').click();

  // Comments, edited in the panel.
  await select(page, 15, 20);
  await menu(page, 'edit-add-comment');
  await page.locator('#fd-comment-bubble textarea').fill('First thought.');
  await page.locator('#fd-comment-bubble [data-done]').click();
  await menu(page, 'edit-comments');
  check('Show Comments opens the panel on Comments', await page.locator('#fd-comments').isVisible() &&
    await tab('comments').getAttribute('aria-selected') === 'true');
  await page.locator('#fd-comments li button').first().click();
  const docked = page.locator('#fd-comments li #fd-comment-bubble textarea');
  check('Choosing a comment edits it in its card', await docked.isVisible());
  await docked.press('End');
  await docked.pressSequentially(' More.');
  check('Typing in the card keeps its focus', await page.evaluate(() => document.activeElement?.closest('#fd-comments') !== null));
  await page.locator('#fd-comments #fd-comment-bubble [data-done]').click();
  check('The comment keeps the edit', await page.evaluate(() => window.__firstDraft.editor.state.doc.attrs.comments[0].text) === 'First thought. More.');
  check('The card shows the new text', await page.locator('#fd-comments li').first().textContent().then(t => t.includes('First thought. More.')));

  // Footnotes and endnotes, edited in the panel.
  await select(page, 30);
  await menu(page, 'edit-insert-footnote');
  await page.locator('#fd-note-panel:popover-open').getByRole('textbox').pressSequentially('Footnote words');
  await page.locator('#fd-note-panel').getByRole('button', { name: 'Done' }).click();
  await page.waitForTimeout(300);
  check('A view becomes available once it has something in it', await tab('footnotes').getAttribute('aria-disabled') === 'false');
  await tab('footnotes').click();
  const card = page.locator('#fd-footnotes-view li').first();
  check('Footnotes lists each note with its number', (await card.textContent()).startsWith('1Footnote words'));
  await card.locator('button').first().click();
  const noteBox = card.locator('#fd-note-panel .ProseMirror');
  await noteBox.waitFor();
  check('Choosing a note opens its editor in the card', await noteBox.isVisible());
  check('The note number sits in the editing box, level with Done', await card.evaluate(li => {
    const panel = li.querySelector('#fd-note-panel'), h2 = panel.querySelector('h2'), done = panel.querySelector('[data-note-done]');
    const a = h2.getBoundingClientRect(), b = done.getBoundingClientRect();
    return h2.textContent === '1' && getComputedStyle(h2).visibility === 'visible' &&
      Math.abs((a.top + a.bottom) / 2 - (b.top + b.bottom) / 2) < 4 && li.querySelector(':scope > button').offsetParent === null;
  }));
  await page.keyboard.press('End');
  await page.keyboard.type(' added');
  await card.getByRole('button', { name: 'Done' }).click();
  await page.waitForTimeout(300);
  check('The note keeps the edit and its card shows it', (await card.textContent()).includes('Footnote words added') &&
    await page.evaluate(() => { let html = ''; window.__firstDraft.editor.state.doc.descendants(n => { if (n.type.name === 'endnote') html = n.attrs.html; }); return html; }) === '<p>Footnote words added</p>');
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(300);
  check('Undo reverses a note edit made in the panel', (await card.textContent()).includes('Footnote words') && !(await card.textContent()).includes('added'));

  // Choosing a note scrolls the text to its superscript, in a long document.
  await page.evaluate(() => {
    const filler = Array.from({ length: 60 }, (_, i) => `<p>Filler paragraph ${i + 1} with enough words to take a line.</p>`).join('');
    window.__firstDraft.loadFileText('<p>Top of the draft.</p>' + filler + '<p>Last paragraph.</p>', null);
  });
  const last = await page.evaluate(() => window.__firstDraft.editor.state.doc.content.size - 2);
  for (const [command, kind] of [['edit-insert-footnote', 'footnotes'], ['edit-insert-endnote', 'endnotes']]) {
    await select(page, last);
    await menu(page, command);
    await page.locator('#fd-note-panel:popover-open').getByRole('textbox').pressSequentially('Far note');
    await page.locator('#fd-note-panel').getByRole('button', { name: 'Done' }).click();
    await page.evaluate(() => { document.getElementById('editor-scroll').scrollTop = 0; });
    await page.waitForTimeout(300);
    await tab(kind).click();
    await page.locator(`#fd-${kind}-view li > button`).first().click();
    await page.waitForTimeout(200);
    check(`Choosing a ${kind.slice(0, -1)} in the panel scrolls its superscript into view`, await page.evaluate(() => {
      const ref = document.querySelector('#editor sup[data-fd-note] a');
      const box = ref.getBoundingClientRect(), view = document.getElementById('editor-scroll').getBoundingClientRect();
      return document.getElementById('editor-scroll').scrollTop > 0 && box.top >= view.top && box.bottom <= view.bottom;
    }));
    await page.locator(`#fd-${kind}-view #fd-note-panel`).getByRole('button', { name: 'Done' }).click();
  }

  // A comment far down the page: the bubble stays put while typing and
  // pasting, inside the text area, and the panel scrolls the text back to it.
  const lowPoint = await page.evaluate(() => {
    let at = 0;
    window.__firstDraft.editor.state.doc.descendants((n, pos) => { if (n.isText && n.text.startsWith('Filler paragraph 50 ')) at = pos + 6; });
    return at;
  });
  // Scroll down the way a reader does, a screen at a time.
  for (let i = 0; i < 40; i++) {
    const done = await page.evaluate(at => {
      const scroller = document.getElementById('editor-scroll'), area = scroller.getBoundingClientRect();
      const gap = window.__firstDraft.editor.view.coordsAtPos(at).top - (area.top + area.height * 0.85);
      scroller.scrollTop += Math.max(-area.height / 2, Math.min(area.height / 2, gap));
      return Math.abs(gap) < 2;
    }, lowPoint);
    if (done) break;
    await page.waitForTimeout(60);
  }
  await select(page, lowPoint);
  await menu(page, 'edit-add-comment');
  const bubble = page.locator('#fd-comment-bubble:popover-open');
  const placed = async () => page.evaluate(() => {
    const b = document.getElementById('fd-comment-bubble').getBoundingClientRect(), a = document.getElementById('editor-scroll').getBoundingClientRect();
    const v = window.__firstDraft.editor.view, c = v.state.doc.attrs.comments.at(-1);
    return { top: Math.round(b.top), inside: b.top >= a.top && b.bottom <= a.bottom, h: Math.round(b.height), c: c && Math.round(v.coordsAtPos(c.from).top) };
  });
  const opened = await placed();
  await bubble.locator('textarea').pressSequentially('A far comment.');
  await page.waitForTimeout(150);
  await writeClipboard(app, { text: 'Pasted text that runs long. '.repeat(30) });
  await page.keyboard.press('Control+v');
  await page.waitForTimeout(150);
  const settled = await placed();
  // The box opens above this low comment and grows upward with its text, so
  // its edge next to the comment stays put.
  check('Typing and pasting in a new comment leave its box beside the comment, growing away from it, inside the text area',
    opened.inside && settled.inside && settled.h > opened.h &&
      Math.abs(settled.top + settled.h - (opened.top + opened.h)) <= 4 &&
      Math.abs(settled.top + settled.h + 7 - settled.c) <= 4, JSON.stringify([opened, settled]));
  check('The popup shows only the lead-in words and no scroll bars', await page.evaluate(() => {
    const bubble = document.getElementById('fd-comment-bubble');
    const bars = [bubble, ...bubble.querySelectorAll('*')].filter(e => e.scrollHeight > e.clientHeight + 1 &&
      /auto|scroll/.test(getComputedStyle(e).overflowY) && getComputedStyle(e).scrollbarWidth !== 'none');
    return !bubble.querySelector('blockquote .fd-comment-where') && bars.length === 0;
  }));
  await bubble.locator('[data-done]').click();
  check('Typing in the text of a document with comments redraws only the paragraph typed in', await page.evaluate(() => {
    const view = window.__firstDraft.editor.view, before = [...view.dom.children];
    view.dispatch(view.state.tr.insertText('x', 3));
    const after = [...view.dom.children];
    return after.length === before.length && after.every((el, i) => el === before[i]);
  }));
  await page.keyboard.press('Control+z');
  await page.evaluate(() => { document.getElementById('editor-scroll').scrollTop = 0; });
  await page.waitForTimeout(300);
  await tab('comments').click();
  await page.locator('#fd-comments li > button').filter({ hasText: 'A far comment.' }).click();
  await page.waitForTimeout(200);
  check('Choosing a comment in the panel scrolls the text to it', await page.evaluate(() => {
    const view = window.__firstDraft.editor.view, c = view.state.doc.attrs.comments.find(c => c.text.startsWith('A far comment.'));
    const box = view.coordsAtPos(c.from), area = document.getElementById('editor-scroll').getBoundingClientRect();
    return document.getElementById('editor-scroll').scrollTop > 0 && box.top >= area.top && box.bottom <= area.bottom;
  }));
  await page.locator('#fd-comments #fd-comment-bubble [data-done]').click();

  // Comments linked between the panel and the text.
  await page.evaluate(() => window.__firstDraft.loadFileText('<h1>Mechanical Solidarity</h1><p>Durkheim argued that the individual does not stand out.</p><h2>Ancient Israel</h2><p>The unit was the family, clan, or nation.</p>', null));
  await page.waitForTimeout(150);
  const at = text => page.evaluate(t => { let found = null; window.__firstDraft.editor.state.doc.descendants((n, pos) => { if (found == null && n.isText && n.text.includes(t)) found = pos + n.text.indexOf(t); }); return found; }, text);
  const clan = await at('the family, clan');
  await select(page, clan, clan + 'the family, clan'.length);
  await page.keyboard.press('Control+Shift+M');
  await page.waitForTimeout(100);
  check('With the panel on Comments, a new comment is written in its own card',
    await page.locator('#fd-comments li #fd-comment-bubble').isVisible() && !(await page.locator('#fd-comment-bubble:popover-open').count()));
  await page.keyboard.type('Check Robinson.');
  await page.locator('#fd-comments #fd-comment-bubble [data-done]').click();
  const point = await at(' does not stand');
  await select(page, point);
  await page.keyboard.press('Control+Shift+M');
  await page.keyboard.type('Whose phrase?');
  await page.locator('#fd-comments #fd-comment-bubble [data-done]').click();
  await select(page, 3);
  await page.keyboard.press('Control+Shift+M');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(100);
  check('A new comment left empty takes its card away with it', await page.locator('#fd-comments li').count() === 2);
  const cardTexts = await page.locator('#fd-comments li').allInnerTexts();
  check('A card names its heading, and a comment at a point shows the words before it',
    cardTexts[0].startsWith('Mechanical Solidarity\nDurkheim argued that the individual \u25b8') && cardTexts[1].startsWith('Ancient Israel\nthe family, clan'), JSON.stringify(cardTexts));
  await select(page, clan + 3);
  await page.waitForTimeout(100);
  check('The cursor in a commented passage highlights its card and the passage',
    (await page.locator('#fd-comments li.fd-linked').innerText()).includes('Check Robinson.') && await page.locator('.fd-comment-range.fd-comment-lit').count() === 1);
  await page.locator('#fd-comments li').first().hover();
  await page.waitForTimeout(100);
  check('Pointing at a card highlights its marker in the text', await page.locator('.fd-comment-point.fd-comment-lit').count() === 1);
  await page.locator('.fd-comment-point').click();
  await page.waitForTimeout(100);
  check('The card being edited is one box holding the description and the comment', await page.evaluate(() => {
    const li = document.querySelector('#fd-comments li.fd-editing'), bubble = li?.querySelector('#fd-comment-bubble');
    return !!bubble && getComputedStyle(li).borderTopStyle === 'solid' && getComputedStyle(bubble).borderTopStyle === 'none' &&
      getComputedStyle(li.querySelector(':scope > button')).borderTopStyle === 'none';
  }));
  check('Clicking a marker in the text edits the comment in its card',
    await page.locator('#fd-comments li.fd-editing #fd-comment-bubble textarea').inputValue() === 'Whose phrase?');
  await page.locator('#fd-comments #fd-comment-bubble [data-done]').click();
  await tab('navigation').click();
  await page.waitForTimeout(100);
  check('Away from Comments, nothing in the text is highlighted', await page.locator('.fd-comment-lit').count() === 0);

  // Tab indents in the text instead of moving the focus.
  await page.evaluate(() => window.__firstDraft.loadFileText('<p>Tabbed line.</p><ul><li><p>One</p></li><li><p>Two</p></li></ul>', null));
  await select(page, 1);
  await page.keyboard.press('Tab');
  check('Tab in a paragraph types a tab and keeps the focus in the text', await page.evaluate(() =>
    window.__firstDraft.editor.state.doc.firstChild.textContent === '\tTabbed line.' && document.activeElement?.closest('.ProseMirror') !== null));
  await page.keyboard.press('Shift+Tab');
  check('Shift+Tab removes that tab', await page.evaluate(() => window.__firstDraft.editor.state.doc.firstChild.textContent) === 'Tabbed line.');
  const two = await page.evaluate(() => { let at = null; window.__firstDraft.editor.state.doc.descendants((n, pos) => { if (at == null && n.isText && n.text === 'Two') at = pos; }); return at; });
  await select(page, two);
  await page.keyboard.press('Tab');
  check('Tab in a list indents the item', await page.evaluate(() => window.__firstDraft.editor.state.doc.child(1).childCount) === 1);

  // Settings → Side panel text.
  const panelFont = () => page.evaluate(() => { const cs = getComputedStyle(document.getElementById('fd-side-panel')); return { size: cs.fontSize, family: cs.fontFamily }; });
  const small = await panelFont();
  await page.evaluate(() => window.firstDraft.saveSettings({ panelText: 'larger', panelFont: 'serif' }));
  await page.waitForFunction(() => document.documentElement.dataset.panelText === 'larger');
  const larger = await panelFont();
  check('Settings can make the side panel text larger and serif', small.size === '13px' && larger.size === '16px' && /Georgia/.test(larger.family) && !/Georgia/.test(small.family), JSON.stringify([small, larger]));
  await page.evaluate(() => window.firstDraft.saveSettings({ panelText: 'small', panelFont: 'sans' }));
  await page.waitForFunction(() => document.documentElement.dataset.panelText === 'small');

  // Resize, close, and the panel a new window starts with.
  const strip = await page.locator('#fd-panel-strip').boundingBox();
  const before = (await panel.boundingBox()).width;
  await page.mouse.move(strip.x + 4, strip.y + 40);
  await page.mouse.down();
  await page.mouse.move(strip.x - 76, strip.y + 40, { steps: 5 });
  await page.mouse.up();
  const after = (await panel.boundingBox()).width;
  check('Dragging the strip resizes the panel', Math.abs(after - before - 80) <= 2, `${before} -> ${after}`);
  const saved = JSON.parse(readFileSync(join(profile, 'Data', 'toolbar.json'), 'utf8')).panel;
  check('The panel width and view are remembered', saved.width === Math.round(after) && saved.view === 'navigation' && saved.open === true, JSON.stringify(saved));
  const third = app.waitForEvent('window');
  await page.keyboard.press('Control+n');
  const fresh = await ready(await third);
  check('A new window starts with the panel as it was left', await fresh.locator('#fd-side-panel').isVisible() &&
    Math.round((await fresh.locator('#fd-side-panel').boundingBox()).width) === saved.width);
  await fresh.locator('#fd-navigation [data-close]').click();
  check('The close button closes the panel', !(await fresh.locator('#fd-side-panel').isVisible()));
  check('Print leaves the panel out', await page.evaluate(() => {
    const sheet = [...document.styleSheets].flatMap(s => { try { return [...s.cssRules]; } catch { return []; } });
    return sheet.some(r => r.media?.mediaText === 'print' && r.cssText.includes('#fd-side-panel'));
  }));
  check('No page errors', errors.length === 0, errors.join('\n'));
  console.log(`\n${checks} panel and folding checks passed.`);
} finally {
  await app.evaluate(({ app }) => app.exit(0)).catch(() => {});
}

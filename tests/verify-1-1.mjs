// Interactions that span the two panels, the manuscript and rich notes.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron } from 'playwright-core';
import { unzipSync, strFromU8 } from 'fflate';

const profile = mkdtempSync(join(tmpdir(), 'fd-panels-'));
mkdirSync(join(profile, 'Data'));
writeFileSync(join(profile, 'Data/toolbar.json'), JSON.stringify({ panel: { view: 'styles', width: 281 } }));
const app = await _electron.launch({
  args: [process.env.FD_TEST_ENTRY || '.', '--no-sandbox', '--disable-gpu'],
  env: { ...process.env, FD_PORTABLE_DIR: profile },
});
const file = join(profile, 'Test.odt'), errors = [];
let checks = 0;
function check(label, ok) {
  assert.ok(ok, label);
  console.log('PASS ' + label);
  checks++;
}
async function ready(p) {
  p.setDefaultTimeout(9000);
  p.on('pageerror', e => errors.push(e.message));
  await p.locator('#toolbar [data-item=find]').waitFor();
  await p.waitForTimeout(250);
  return p;
}
async function menu(p, id) {
  const win = await app.browserWindow(p);
  const wid = await win.evaluate(w => w.id);
  await win.dispose();
  await app.evaluate(({ BrowserWindow, Menu }, [wid, id]) => {
    const w = BrowserWindow.fromId(wid);
    w.focus();
    Menu.getApplicationMenu().getMenuItemById(id).click({}, w);
  }, [wid, id]);
}
const panels = p => p.evaluate(() => ['#fd-left-side-panel', '#fd-side-panel'].map(id => {
  const el = document.querySelector(id);
  return [el.querySelector('[role=tab][aria-selected=true]')?.dataset.view, el.offsetWidth];
}));
async function resize(p, bounds) {
  const handle = await app.browserWindow(p);
  await handle.evaluate((w, b) => w.setBounds(b), bounds);
  await handle.dispose();
  await p.waitForTimeout(200);
}
const facts = p => p.evaluate(() => {
  const notes = [...document.querySelectorAll('#editor-scroll .fd-endnotes li[data-citation]')];
  return { body: window.__firstDraft.editor.state.doc.textContent,
    notes: notes.map(el => el.querySelector('.fd-endnote-text').textContent),
    numbers: notes.map(n => n.dataset.citation),
    link: notes[0]?.querySelector('.fd-endnote-text a')?.getAttribute('href'),
    emphasis: notes[0]?.querySelector('em')?.textContent,
    bold: notes[1]?.querySelector('strong')?.textContent };
});
try {
  const p = await ready(await app.firstWindow());
  const bounds = { x: 84, y: 51, width: 1250, height: 840 };
  await resize(p, bounds);
  const left = p.locator('#fd-left-side-panel'), right = p.locator('#fd-side-panel');
  const tab = (panel, view) => panel.locator('[role=tab][data-view=' + view + ']');
  await p.locator('#fd-panel-toggle').click();
  check('A legacy Styles preference still selects Control Panel on the right', (await panels(p))[1][0] === 'control');
  await p.locator('#fd-left-panel-toggle').click();
  check('The left opens on Styles and both panels have six tabs', await tab(left, 'styles').getAttribute('aria-selected') === 'true'
    && await left.getByRole('tab').count() === 6 && await right.getByRole('tab').count() === 6);
  await p.evaluate(() => {
    const w = window.__firstDraft, e = w.editor, styles = JSON.parse(w.styles.exportStyles());
    styles.styles.emphasis = { kind: 'character', name: 'Emphasis', follow: true, props: { italic: true } };
    w.styles.importStyles(JSON.stringify(styles));
    e.setHTML('<p><strong>Example</strong> text.</p><p><em>Italic paragraph.</em></p><h1>Chapter</h1>', { resetHistory: true });
    e.commands.select(1, 8);
    e.focus();
  });
  const row = id => p.locator('#fd-style-panel [data-style-id=' + id + ']');
  const action = (id, text) => row(id).getByText(text, { exact: true }).click();
  const confirm = p.locator('#fd-update-style');
  const ok = () => confirm.locator('[data-choice=update]').click();
  await action('emphasis', 'Update Style to Match');
  check('The character update names the destination before changing it', (await confirm.innerText()).includes('Emphasis'));
  await ok();
  const getStyle = id => p.evaluate(id => window.__firstDraft.styles.getManifest().styles[id], id);
  const emphasis = await getStyle('emphasis');
  check('Uniform bold replaces italic and respects paragraph inheritance', emphasis.follow && emphasis.props.bold && !emphasis.props.italic && !emphasis.props.fontFamily);
  await p.evaluate(() => window.__firstDraft.editor.commands.select(1, 12));
  await action('emphasis', 'Update Style to Match');
  check('A mixed selection cannot redefine a character style', !await confirm.isVisible() && (await getStyle('emphasis')).props.bold);
  await p.evaluate(() => window.__firstDraft.editor.commands.select(9, 13));
  await action('emphasis', 'Emphasis');
  check('Applying a character style keeps the selection and highlights its name', await row('emphasis').locator('[aria-pressed=true]').count() === 1 &&
    await p.locator('#editor [data-type="fd-c-emphasis"]').textContent() === 'text');
  await p.evaluate(() => { const e = window.__firstDraft.editor, at = e.state.doc.firstChild.nodeSize + 1; e.commands.select(at, at); });
  await action('h1', 'Update Style to Match');
  await ok();
  const heading = await getStyle('h1');
  check('Matching another paragraph changes the target style and retains the heading role', heading.role === 'h1' && heading.props.italic &&
    !heading.props.bold && await p.locator('#editor h1').textContent() === 'Chapter' && await p.locator('#editor p em').count() === 1);
  await action('h2', 'Edit Style');
  check('Edit Style opens the definition named in the panel', await p.locator('#fd-style-select').inputValue() === 'h2');
  await p.locator('#fd-styles-overlay').getByText('Cancel', { exact: true }).click();
  await action('h2', 'Heading 2');
  check('A click applies a paragraph style', await p.locator('#editor h2').count() === 1);
  await p.locator('#fd-style-panel [data-kind=character] h3 button').click();
  check('Character Styles collapses independently', !await row('emphasis').isVisible() && await row('body').isVisible());
  await tab(right, 'styles').click();
  check('Choosing a view already open on the other side swaps the panels',
    (await panels(p)).map(r => r[0]).join() === 'control,styles' && await p.locator('#fd-style-panel').count() === 1);
  await resize(p, { ...bounds, width: 550 });
  check('A narrow window keeps room to write', !await left.isVisible() && await right.isVisible() && (await p.locator('#editor-scroll').boundingBox()).width >= 310);
  await resize(p, bounds);
  check('Both views return with space', await left.isVisible() && await right.isVisible());
  const grip = await p.locator('#fd-left-panel-strip').boundingBox();
  await p.mouse.move(grip.x + 4, grip.y + 35);
  await p.mouse.down(); await p.mouse.move(grip.x + 56, grip.y + 35, { steps: 4 }); await p.mouse.up();
  await p.waitForTimeout(150);
  check('Resizing on the left leaves the right width alone', JSON.stringify(await panels(p)) === JSON.stringify([['control',332],['styles',281]]));
  await p.evaluate(() => {
    const ed = window.__firstDraft.editor;
    ed.setHTML('<p>The violet draft has a note.</p><p>Here is a second note.</p>', { resetHistory: true });
    const tr = ed.state.tr;
    const add = (kind, pos, html) => tr.insert(pos, ed.state.schema.nodes.endnote.create({ key: crypto.randomUUID(), kind, html }));
    add('endnote', ed.state.doc.content.size - 1, '<p><strong>violet</strong> and violet.</p><p>Don’t erase.</p>');
    add('footnote', ed.state.doc.firstChild.nodeSize - 1, '<p><em>vio</em>let and <a href="https://example.org/violet">violet</a>.</p>');
    ed.view.dispatch(tr);
    ed.commands.select(1,1);
    ed.focus();
  });
  await p.evaluate(() => window.__firstDraft.editor.commands.select(5, 11));
  await menu(p, 'edit-add-comment');
  await p.locator('#fd-comment-bubble textarea').fill('Leave violet here.');
  await p.locator('#fd-comment-bubble [data-done]').click();
  await tab(left, 'comments').click();
  await tab(right, 'control').click();
  check('Comments on the left work alongside the Control Panel on the right',
    await left.locator('#fd-comments li').count() === 1 && await right.locator('#fd-control').isVisible());
  await left.locator('#fd-comments li button').first().click();
  await left.locator('#fd-comment-bubble textarea').fill('Keep violet in this comment.');
  await tab(right, 'comments').click();
  check('Switching sides keeps the comment edit and a single Comments view',
    (await panels(p)).map(r => r[0]).join() === 'control,comments' &&
    await p.locator('#fd-comments').count() === 1 && (await right.locator('#fd-comments li').textContent()).includes('Keep violet'));
  await tab(right, 'styles').click();
  await p.evaluate(() => window.__firstDraft.editor.commands.select(1, 1));
  const original = await facts(p);
  await menu(p, 'edit-find-replace');
  const find = p.locator('.stilo-find-bar__input--find'), replacement = p.locator('.stilo-find-bar__input--replace');
  const scope = p.locator('.fd-find-scope'), count = p.locator('.stilo-find-bar__count');
  const all = p.getByRole('button', { name: 'Replace all', exact: true });
  const single = p.getByRole('button', { name: 'Replace', exact: true });
  await find.fill('violet'); await replacement.fill('orange');
  await count.filter({ hasText: 'Results: 5' }).waitFor();
  check('Manuscript and notes is the default, counting visible text only', await scope.inputValue() === 'all' &&
    await p.evaluate(() => CSS.highlights.get('fd-notes').size === 4));
  await find.press('Enter'); await find.press('Enter');
  check('Next reaches the footnote, including a match split by italic formatting', /2 of 5.*Footnote/.test(await count.textContent())
    && await p.evaluate(() => [...CSS.highlights.get('fd-current-note')][0].toString() === 'violet'));
  await find.press('Shift+Enter');
  check('Previous returns to the body', await count.textContent() === '1 of 5');
  await find.press('Shift+Enter');
  check('Previous wraps to the last endnote', /5 of 5.*Endnote/.test(await count.textContent()));
  await single.click();
  check('Replace changes only the active hit', (await facts(p)).notes[1].includes('violet and orange'));
  const undo = () => p.evaluate(() => window.__firstDraft.editor.commands.undo());
  await undo(); assert.deepEqual(await facts(p), original);
  for (const [kind, n, changed] of [['text',1,0], ['footnote',2,1], ['endnote',2,2]]) {
    await scope.selectOption(kind);
    check(kind + ' scope has the correct count', (await count.textContent()).includes(String(n)));
    await all.click();
    const now = await facts(p);
    check(kind + ' replacement changes only the selected scope',
      [now.body, ...now.notes].every((t, i) => t.includes('orange') === (i === changed)));
    await undo(); assert.deepEqual(await facts(p), original);
  }
  await scope.selectOption('footnote');
  await replacement.fill('a much longer phrase');
  await all.click();
  check('Length changes leave the next match and link address intact',
    (await facts(p)).notes[0] === 'a much longer phrase and a much longer phrase.' && (await facts(p)).link === original.link);
  await undo(); assert.deepEqual(await facts(p), original);
  await replacement.fill('');
  await all.click();
  check('An empty replacement removes the matches without deleting a note',
    (await facts(p)).notes[0].trim() === 'and .' && (await facts(p)).numbers.join() === original.numbers.join());
  await undo(); assert.deepEqual(await facts(p), original);
  await replacement.fill('orange');
  await scope.selectOption('all');
  await all.click();
  const after = await facts(p);
  check('Replace all leaves review comments alone',
    await p.evaluate(() => window.__firstDraft.editor.state.doc.attrs.comments[0]?.text === 'Keep violet in this comment.'));
  check('All five occurrences changed without altering the hyperlink target, numbers or formatting',
    (after.body + after.notes.join('')).match(/orange/g)?.length === 5 && after.link === original.link &&
    after.emphasis === 'ora' && after.bold === 'orange' && after.numbers.join() === original.numbers.join());
  await undo(); assert.deepEqual(await facts(p), original);
  await p.evaluate(() => window.__firstDraft.editor.commands.redo());
  check('A single Undo and Redo includes manuscript and both notes', JSON.stringify(await facts(p)) === JSON.stringify(after));
  await find.fill("don't"); await count.filter({ hasText: 'Results: 1' }).waitFor();
  await find.press('Escape');
  check('Closing Find clears note highlights', await p.evaluate(() => !CSS.highlights.has('fd-notes') && !CSS.highlights.has('fd-current-note')));
  await app.evaluate(({ dialog }, path) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: path }); }, file);
  assert.equal(await p.evaluate(() => window.__firstDraft.save(true)), true);
  const content = strFromU8(unzipSync(readFileSync(file))['content.xml']);
  check('The ODT keeps native note classes, emphasis and the link destination', content.includes('text:note-class="footnote"') &&
    content.includes('text:note-class="endnote"') && content.includes('https://example.org/violet') && content.includes('orange'));
  await p.locator('#fd-zoom-up').click();
  const layout = await panels(p);
  const another = app.waitForEvent('window');
  await menu(p, 'file-new');
  const second = await ready(await another);
  await second.locator('#fd-left-panel-toggle').click();
  await second.locator('#fd-zoom-up').click();
  await Promise.all([second.waitForEvent('close'), menu(second, 'file-close-window')]);
  await p.waitForTimeout(200);
  const opening = app.waitForEvent('window');
  await menu(p, 'file-close-window');
  const blank = await ready(await opening);
  const handle = await app.browserWindow(blank), actual = await handle.evaluate(w => w.getBounds());
  await handle.dispose();
  check('Close Window creates a blank at the same nonstandard size and position', Object.keys(bounds).every(k => Math.abs(actual[k]-bounds[k])<=2) &&
    await blank.evaluate(() => !window.__firstDraft.state.path && !window.__firstDraft.editor.getText().trim()));
  check('Both panels, section state and zoom follow the closing window, even after use of a second window',
    JSON.stringify(await panels(blank)) === JSON.stringify(layout) && await blank.locator('#fd-zoom-reset').textContent() === '110%' &&
    await blank.locator('#fd-catalog-character').isHidden());
  await app.evaluate(({ dialog }, file) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] }); }, file);
  await menu(blank, 'file-open');
  await blank.waitForFunction(() => window.__firstDraft.state.path?.endsWith('Test.odt'));
  const reopened = await facts(blank);
  check('Reopening the saved ODT restores both note texts, formatting, links and numbers',
    reopened.notes.join('|') === after.notes.join('|') && reopened.link === after.link && reopened.bold === after.bold &&
    reopened.emphasis === after.emphasis && reopened.numbers.join() === after.numbers.join());
  check('No renderer errors', errors.length === 0);
  console.log(checks + ' checks passed.');
} finally {
  await app.evaluate(({ app }) => app.exit(0)).catch(() => {});
}

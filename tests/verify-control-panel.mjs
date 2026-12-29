// 3.6.0: the side panel's Control Panel (formerly Styles). Most checks run
// with the toolbar turned off, the way the panel is meant to be used.
// 3.10.0: the font and size menus are at the top of Text, the style menus at
// the top of Paragraph (no Format group), and the chevrons in each heading
// move its section up or down.
// 3.11.0: the character style menu is in Text, under the font and size;
// Dark Mode and Settings are in the panel's heading, not in File; a grayed
// spacing button is aria-disabled; and no click on the panel takes the caret.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron } from 'playwright-core';

const profile = mkdtempSync(join(tmpdir(), 'fd-control-'));
const launch = (folder = profile) => _electron.launch({
  args: [process.env.FD_TEST_ENTRY || '.', '--no-sandbox', '--disable-gpu'],
  env: { ...process.env, FD_PORTABLE_DIR: folder },
});
let checks = 0;
function check(label, ok, detail = '') {
  assert.ok(ok, label + (detail ? ' ' + detail : ''));
  console.log('PASS ' + label);
  checks++;
}
const errors = [];
async function ready(page) {
  page.setDefaultTimeout(10000);
  // Playwright pins pages to light; let them follow the app's Dark Mode.
  await page.emulateMedia({ colorScheme: null });
  page.on('pageerror', error => errors.push(error.message));
  await page.locator('#toolbar [data-item=bold]').waitFor({ state: 'attached' });
  await page.waitForFunction(() => window.__firstDraft?.sidePanel);
  return page;
}
const doc = page => page.evaluate(() => window.__firstDraft.editor.getJSON());
const html = page => page.evaluate(() => window.__firstDraft.editor.getHTML());
const text = page => page.evaluate(() => window.__firstDraft.editor.getText());
const select = (page, from, to = from) => page.evaluate(([from, to]) => {
  const ed = window.__firstDraft.editor; ed.commands.select(from, to); ed.focus();
}, [from, to]);
const setDoc = (page, content) => page.evaluate(content => {
  const ed = window.__firstDraft.editor; ed.setHTML(content); ed.commands.select(1, 1); ed.focus();
}, content);
// The caret is still in the text after a panel button.
const inText = page => page.evaluate(() => !!document.activeElement?.closest('#editor .ProseMirror'));
const appearance = (folder = profile) => JSON.parse(readFileSync(join(folder, 'Data', 'toolbar.json'), 'utf8'));
const settle = page => page.waitForTimeout(80);
// The sections from top to bottom.
const sections = page => page.evaluate(() => [...document.querySelectorAll('#fd-control .fd-control-group')].map(g => g.dataset.group).join());
// The saved panel reaches Data/toolbar.json a moment after the click.
async function remembered(page, key, want, folder = profile) {
  const now = () => { try { return JSON.stringify(appearance(folder).panel[key]); } catch { return ''; } };
  for (let i = 0; i < 80 && now() !== want; i++) await page.waitForTimeout(25);
  return now() === want;
}
const attr = (page, key) => page.evaluate(key => {
  const { $from } = window.__firstDraft.editor.state.selection;
  return $from.parent.attrs[key];
}, key);

let app = await launch();
try {
  let page = await ready(await app.firstWindow());
  // Replacing a document that has notes asks first; the checks answer Continue.
  await app.evaluate(({ dialog }) => { dialog.showMessageBox = async () => ({ response: 1 }); });
  const panel = page.locator('#fd-control');
  const button = item => panel.locator(`.stilo-toolbar__button[data-item="${item}"]`).first();
  // Button states follow the text on the next frame.
  const pressed = async item => { await settle(page); return await button(item).getAttribute('aria-pressed') === 'true'; };
  const menuLabel = async item => { await settle(page); return (await panel.locator(`[data-item="${item}"]`).textContent()).trim(); };
  const disabled = async item => { await settle(page); return await button(item).getAttribute('aria-disabled') === 'true'; };

  // ------------------------------------------------ the view and its parts --
  await page.locator('#fd-toolbar-toggle').click();
  check('The toolbar can be off while the panel is used', !(await page.locator('#toolbar').isVisible()));
  const tab = page.locator('#fd-side-panel .fd-panel-tabs [data-view="control"]');
  check('The panel has a Control Panel tab', await tab.getAttribute('aria-label') === 'Control Panel');
  check('Styles has a separate tab', await page.locator('#fd-side-panel [role=tab][data-view=styles]').count() === 1);
  await page.locator('#fd-panel-toggle').click();
  await tab.click();
  check('The tab opens the Control Panel', await panel.isVisible() && (await page.textContent('#fd-control-heading')).trim() === 'Control Panel');
  // 3.10.0: the wide menus are at the top of Text and of Paragraph.
  const menusIn = group => page.evaluate(group =>
    [...document.querySelectorAll(`#fd-control [data-group="${group}"] .fd-control-menus [data-item]`)].map(e => e.dataset.item)
      .filter((v, i, a) => a.indexOf(v) === i).join(','), group);
  // 3.11.0: the character style formats words, so it is with the font.
  check('Text has the font and size menus, then the character style', await menusIn('text') === 'fontFamily,fontSize,characterStyle', await menusIn('text'));
  check('Paragraph has the paragraph style menu', await menusIn('paragraph') === 'paragraphStyle', await menusIn('paragraph'));
  check('The character style is under the font, in its own row', await page.evaluate(() => {
    const box = item => document.querySelector(`#fd-control [data-group="text"] [data-item="${item}"]`).getBoundingClientRect();
    return box('characterStyle').top >= box('fontFamily').bottom && box('characterStyle').bottom <= box('bold').top;
  }));
  check('Paragraph and character styles each keep Modify… and New…', await page.evaluate(() =>
    ['paragraph', 'character'].every(kind => document.querySelector(`#fd-control [data-modify="${kind}"]`)?.title.startsWith('Modify…')
      && document.querySelector(`#fd-control [data-new="${kind}"]`)?.title.startsWith('New…'))));
  // 3.6.1: the menus are compact, one row each at any panel width or text size.
  const oneRow = () => page.evaluate(() => [...document.querySelectorAll('#fd-control .fd-control-row')].every(row => {
    const tops = [...row.children].map(c => Math.round(c.getBoundingClientRect().top + c.getBoundingClientRect().height / 2));
    return Math.max(...tops) - Math.min(...tops) <= 3;
  }));
  const menusHeight = group => page.evaluate(group =>
    document.querySelector(`#fd-control [data-group="${group}"] .fd-control-menus`).getBoundingClientRect().height, group);
  check('Each style menu has Modify and New on its own row, and font and size share one', await oneRow());
  check('Text has two short rows of menus and Paragraph one', await menusHeight('text') <= 2 * 30 + 6 && await menusHeight('paragraph') <= 30,
    `${await menusHeight('text')} ${await menusHeight('paragraph')}`);
  await page.evaluate(() => { document.documentElement.dataset.panelText = 'larger'; document.getElementById('fd-side-panel').style.width = '200px'; });
  await settle(page);
  check('Still one row each with larger panel text at the narrowest width', await oneRow() && !(await page.evaluate(() => {
    const v = document.getElementById('fd-control'); return v.scrollWidth > v.clientWidth; })));
  await page.evaluate(() => { document.documentElement.dataset.panelText = 'small'; document.getElementById('fd-side-panel').style.width = ''; });
  const groups = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('#fd-control .fd-control-group')].map(g =>
    [g.querySelector('.fd-control-heading').textContent, [...new Set([...g.querySelectorAll('.stilo-toolbar [data-item]')].map(b => b.dataset.item))].join(' ')])));
  assert.deepEqual(groups, {
    File: 'newDocument open save saveAs revert print',
    Edit: 'find undo redo cut copy paste',
    Text: 'fontFamily fontSize characterStyle bold italic underline strike superscript subscript textColor highlight characters clearFormatting formatPainter',
    Insert: 'table image horizontalRule footnote endnote sectionBreak comment link',
    Paragraph: 'paragraphStyle align-left align-center align-right align-justify bulletList orderedList taskList outdent indent',
  });
  check('The groups are File, Edit, Text, Insert and Paragraph with the agreed menus and buttons', true);
  // 3.11.0: Dark Mode and Settings are about the program, not the file.
  check('Dark Mode and Settings are in the panel\'s heading, between its title and the close button', await page.evaluate(() => {
    const header = document.querySelector('#fd-control > header');
    const items = [...header.querySelectorAll('.fd-control-program [data-item]')].map(b => b.dataset.item).join();
    const box = el => el.getBoundingClientRect();
    const dark = box(header.querySelector('[data-item="darkMode"]')), gear = box(header.querySelector('[data-item="settings"]'));
    return items === 'darkMode,settings' && box(header.querySelector('h2')).right <= dark.left && dark.right <= gear.left
      && gear.right <= box(header.querySelector('[data-close]')).left && Math.abs(dark.top - gear.top) < 1;
  }));
  check('They have names and tooltips', await page.evaluate(() => ['Dark Mode', 'Settings'].every((name, i) => {
    const b = document.querySelectorAll('#fd-control > header .fd-control-program [data-item]')[i];
    return b.getAttribute('aria-label') === name && b.title === name;
  })));
  check('They come in that order, and the Format group is gone', await sections(page) === 'file,edit,text,insert,paragraph'
    && await panel.locator('.fd-control-heading', { hasText: 'Format' }).count() === 0, await sections(page));
  check('In Text and in Paragraph the menus come first, above the buttons', await page.evaluate(() =>
    [['text', 'characterStyle', 'bold'], ['paragraph', 'paragraphStyle', 'align-left']].every(([group, menu, first]) => {
      const body = document.getElementById('fd-control-' + group);
      const box = item => body.querySelector(`[data-item="${item}"]`).getBoundingClientRect();
      return body.firstElementChild.matches('.fd-control-menus') && body.children[1].matches('.fd-control-buttons')
        && box(menu).height > 0 && box(menu).bottom <= box(first).top;
    })));
  check('Paragraph has Line spacing, Space above, Space below and Paragraph…', await page.evaluate(() =>
    [...document.querySelectorAll('#fd-control .fd-stepper')].map(r => r.dataset.key).join() === 'lineHeight,spaceBeforeEm,spaceAfterEm'
    && document.querySelector('#fd-control [data-paragraph]').textContent === 'Paragraph…'));
  check('Every button has a name and a tooltip', await page.evaluate(() =>
    [...document.querySelectorAll('#fd-control .stilo-toolbar__button, #fd-control .fd-stepper button, #fd-control .fd-control-move button')]
      .every(b => (b.getAttribute('aria-label') || b.textContent).trim() && (b.title || b.closest('.stilo-dropdown, .stilo-font-size')))));
  check('Every icon is drawn', await page.evaluate(() =>
    [...document.querySelectorAll('#fd-control use')].every(u => document.querySelector(u.getAttribute('href'))?.childElementCount > 0)));

  // ------------------------------------------------------------ the text --
  await setDoc(page, '<p>Alpha beta gamma delta.</p><p>Second paragraph.</p>');
  await select(page, 7, 11);
  await button('bold').click();
  check('Bold applies to the selection', /<strong>beta<\/strong>/.test(await html(page)));
  check('Bold shows it is on', await pressed('bold'));
  check('The caret stays in the text after a button', await inText(page));
  for (const [item, tag] of [['italic', 'em'], ['underline', 'u'], ['strike', 's'], ['superscript', 'sup']]) {
    await button(item).click();
    await settle(page);
    check(`${item} applies and shows it is on`, new RegExp(`<${tag}>`).test(await html(page)) && await pressed(item), await html(page) + await pressed(item));
    await button(item).click();
  }
  await button('subscript').click();
  check('Subscript applies', /<sub>/.test(await html(page)));
  await button('clearFormatting').click();
  check('Clear formatting removes it', !/<(strong|sub)>/.test(await html(page)) && !(await pressed('bold')));

  // Text color and highlight from their pop-ups.
  await select(page, 1, 6);
  await panel.locator('.stilo-split__arrow[data-item="textColor"]').click();
  const picker = panel.locator('.stilo-color-picker:visible');
  await picker.waitFor();
  const box = await picker.boundingBox();
  const size = await page.evaluate(() => [innerWidth, innerHeight]);
  check('The color pop-up opens inside the window', box.x >= 0 && box.y >= 0 && box.x + box.width <= size[0] && box.y + box.height <= size[1], JSON.stringify(box));
  await picker.locator('.stilo-color-picker__swatch').nth(8).click();
  check('A color from the pop-up colors the text', /color: ?(rgb\(|#)/i.test(await html(page)));
  check('The caret is back in the text after the pop-up', await inText(page));
  await panel.locator('.stilo-split__arrow[data-item="highlight"]').click();
  await panel.locator('.stilo-color-picker:visible .stilo-color-picker__swatch').nth(18).click();
  check('Highlight from the pop-up', /<mark/.test(await html(page)));

  // Special characters.
  await select(page, 1);
  await button('characters').click();
  const chars = panel.locator('.stilo-char-picker');
  await chars.waitFor();
  const first = await chars.locator('.stilo-char-picker__char').first().textContent();
  await chars.locator('.stilo-char-picker__char').first().click();
  check('Special character inserts a character', (await text(page)).startsWith(first));
  await page.keyboard.press('Escape');

  // Clone Formatting: the panel brush and the toolbar brush show the same state.
  await select(page, 3);
  await button('formatPainter').click();
  check('Clone Formatting turns on in the panel and the toolbar', await pressed('formatPainter') &&
    await page.locator('#toolbar [data-item="formatPainter"]').getAttribute('aria-pressed') === 'true');
  await page.keyboard.press('Escape');
  await settle(page);
  check('Esc turns it off in both', !(await pressed('formatPainter')) &&
    await page.locator('#toolbar [data-item="formatPainter"]').getAttribute('aria-pressed') === 'false');

  // ---------------------------------------------------------- the menus --
  await setDoc(page, '<p>Styled words here.</p>');
  await page.evaluate(() => {
    const { styles } = window.__firstDraft;
    const m = JSON.parse(styles.exportStyles());
    m.styles.emph = { kind: 'character', name: 'Emphatic', props: { italic: true } };
    m.styles.memo = { kind: 'paragraph', name: 'Memo', props: { fontFamily: 'serif' } };
    styles.importStyles(JSON.stringify(m));
  });
  await settle(page);
  await select(page, 1, 7);
  await panel.locator('[data-item="characterStyle"]').click();
  await panel.locator('[role="menuitemradio"]', { hasText: 'Emphatic' }).click();
  check('The character style menu applies a style', (await menuLabel('characterStyle')) === 'Emphatic');
  check('The caret is back in the text after a menu', await inText(page));
  await panel.locator('[data-item="paragraphStyle"]').click();
  const memo = panel.locator('[role="menuitemradio"]', { hasText: 'Memo' });
  check('Style names are shown in their own font', /serif/.test(await memo.evaluate(e => e.style.fontFamily || getComputedStyle(e).fontFamily)));
  const menuBox = await panel.locator('.stilo-dropdown__menu:visible').boundingBox();
  const triggerBox = await panel.locator('[data-item="paragraphStyle"]').boundingBox();
  check('The style menu is as wide as its button', menuBox.width >= triggerBox.width - 1);
  await memo.click();
  check('The paragraph style menu applies a style', await page.evaluate(() => window.__firstDraft.editor.state.doc.firstChild.attrs.fdStyle) === 'memo');
  await panel.locator('[data-item="characterStyle"]').click();
  await panel.locator('[role="menuitemradio"]', { hasText: 'No character style' }).click();
  check('No character style removes it', !/fd-character|data-fd-character/.test(await html(page)) &&
    (await menuLabel('characterStyle')) === 'No character style',
    await html(page) + ' / ' + await panel.locator('[data-item="characterStyle"]').textContent() + JSON.stringify(await page.evaluate(() => window.__firstDraft.editor.state.selection.toJSON())));
  await panel.locator('[data-modify="character"]').click();
  await page.locator('#fd-styles-overlay').waitFor();
  check('Character Modify… opens the character styles', (await page.locator('#fd-styles-overlay h2').first().textContent()).includes('Character'));
  await page.locator('#fd-styles-cancel').click();
  await panel.locator('[data-new="paragraph"]').click();
  await page.locator('#fd-styles-overlay').waitFor();
  check('Paragraph New… opens with a new style to name', await page.locator('#fd-style-name').inputValue() === 'New paragraph style');
  await page.locator('#fd-styles-cancel').click();
  await select(page, 1, 7);
  await panel.locator('[data-item="fontFamily"]').click();
  await panel.locator('[role="menuitemradio"]', { hasText: 'Monospace' }).click();
  check('The font menu sets the font', /font-family: ?monospace/.test(await html(page)));
  const sizeField = panel.locator('.stilo-font-size__input');
  await sizeField.fill('18');
  await sizeField.press('Enter');
  check('The size field sets the size', /font-size: ?18pt/.test(await html(page)));
  check('The panel hides the size − and + buttons, like the toolbar', !(await panel.locator('.stilo-font-size__decrease').isVisible()));

  // Edit → Undo and Redo use the editor's history (3.6.2): Chromium's own
  // Undo skipped a style change.
  const editMenu = id => app.evaluate(({ BrowserWindow, Menu }, id) => {
    const win = BrowserWindow.getAllWindows().find(w => !w.getParentWindow());
    win.focus();
    Menu.getApplicationMenu().getMenuItemById(id).click({}, win);
  }, id);
  await page.evaluate(() => { const ed = window.__firstDraft.editor; ed.setHTML('<p>Undo me.</p>', { resetHistory: true }); ed.commands.select(3); ed.focus(); });
  await panel.locator('[data-item="paragraphStyle"]').click();
  await panel.locator('[role="menuitemradio"]', { hasText: 'Memo' }).click();
  await settle(page);
  const styleOf = () => page.evaluate(() => window.__firstDraft.editor.state.doc.firstChild.attrs.fdStyle);
  check('A style is applied', await styleOf() === 'memo');
  await editMenu('edit-undo');
  await settle(page);
  check('Edit → Undo undoes a paragraph style change', await styleOf() === null);
  await editMenu('edit-redo');
  await settle(page);
  check('Edit → Redo puts it back', await styleOf() === 'memo');
  await button('bold').click();
  await editMenu('edit-undo');
  await settle(page);
  check('Edit → Undo undoes formatting from a button', !/<strong>/.test(await html(page)));
  check('Edit → Undo shows Ctrl+Z', await app.evaluate(({ Menu }) => Menu.getApplicationMenu().getMenuItemById('edit-undo').accelerator) === 'CmdOrCtrl+Z');

  // ---------------------------------------------------------- paragraph --
  await setDoc(page, '<p>One paragraph.</p><p>Two paragraph.</p>');
  await select(page, 3);
  await button('align-center').click();
  check('Center centers the paragraph and shows it', await attr(page, 'textAlign') === 'center' && await pressed('align-center') && !(await pressed('align-left')));
  await button('align-justify').click();
  check('Justify', await attr(page, 'textAlign') === 'justify' && await pressed('align-justify'));
  await button('align-left').click();
  check('Left', await pressed('align-left') && !(await pressed('align-justify')));
  const value = key => panel.locator(`.fd-stepper[data-key="${key}"] output`).textContent();
  const step = (key, dir) => panel.locator(`.fd-stepper[data-key="${key}"] [data-step="${dir}"]`).click();
  check('Line spacing shows Normal', await value('lineHeight') === 'Normal');
  await step('lineHeight', 1);
  check('More line spacing steps to 1.2', await value('lineHeight') === '1.2' && Number(await attr(page, 'lineHeight')) === 1.2);
  await step('lineHeight', 1);
  await step('lineHeight', -1);
  check('Less line spacing steps back', await value('lineHeight') === '1.2');
  check('The caret stays in the text after a step', await inText(page));
  check('Space below starts at the style’s 0.6 em', await value('spaceAfterEm') === '0.6 em');
  await step('spaceAfterEm', 1);
  check('More space below', await value('spaceAfterEm') === '0.75 em' && (await attr(page, 'fdDirect'))?.spaceAfterEm === 0.75);
  const lessAbove = panel.locator('.fd-stepper[data-key="spaceBeforeEm"] [data-step="-1"]');
  check('Less space above is off at 0', await lessAbove.getAttribute('aria-disabled') === 'true');
  // 3.11.0: grayed out, not disabled, so that a click on it leaves the caret
  // in the text; a click on a spacing label or on the panel's title does too.
  check('It is grayed out with aria-disabled and stays an ordinary button', !(await lessAbove.evaluate(b => b.disabled))
    && Number(await lessAbove.evaluate(b => getComputedStyle(b).opacity)) < 0.6);
  const clickAt = async (locator, dx = 4, dy = 4) => { const b = await locator.boundingBox(); await page.mouse.click(b.x + dx, b.y + dy); await settle(page); };
  await clickAt(lessAbove, 8, 8);
  check('A click on the grayed button changes nothing and leaves the caret in the text', await inText(page) && await value('spaceBeforeEm') === '0 em');
  await clickAt(panel.locator('.fd-stepper-label').first());
  check('A click on a spacing label leaves the caret in the text', await inText(page));
  await clickAt(page.locator('#fd-control-heading'));
  check('A click on the panel\'s title leaves the caret in the text', await inText(page));
  await clickAt(page.locator('#fd-control .fd-control-spacing'), 2, 2);
  check('A click on the space between the spacing rows leaves the caret in the text', await inText(page));
  await step('spaceBeforeEm', 1);
  check('More space above', await value('spaceBeforeEm') === '0.25 em');
  await page.keyboard.press('Control+z');
  await settle(page);
  check('Ctrl+Z undoes a step', await value('spaceBeforeEm') === '0 em');
  await select(page, 3, 22);
  await step('spaceAfterEm', -1);
  check('A step changes every selected paragraph', await page.evaluate(() =>
    window.__firstDraft.editor.state.doc.content.content.map(n => n.attrs.fdDirect?.spaceAfterEm ?? null).join()) === '0.5,0.5');
  await select(page, 3);
  check('Decrease indent is off at no indent', await disabled('outdent'));
  await button('indent').click();
  check('Increase indent indents the paragraph', (await attr(page, 'fdDirect'))?.indentEm === 2 && !(await disabled('outdent')));
  await button('outdent').click();
  check('Decrease indent takes it back', !(await attr(page, 'fdDirect'))?.indentEm);
  await panel.locator('[data-paragraph]').click();
  await page.locator('#fd-paragraph-overlay').waitFor();
  check('Paragraph… opens the Paragraph dialog for exact values', await page.locator('#fd-paragraph-overlay').isVisible());
  await page.locator('#fd-paragraph-cancel').click();

  // Lists, and indent inside a list.
  await setDoc(page, '<p>First</p><p>Second</p>');
  await select(page, 2, 12);
  await button('bulletList').click();
  check('Bulleted list makes a list and shows it', /<ul>/.test(await html(page)) && await pressed('bulletList'));
  await page.evaluate(() => { const ed = window.__firstDraft.editor; ed.commands.select(ed.state.doc.content.size - 3); ed.focus(); });
  await button('indent').click();
  check('In a list, Increase indent moves the item a level in', /<ul>.*<ul>/s.test(await html(page)));
  await button('outdent').click();
  check('In a list, Decrease indent moves it back out', !/<ul>.*<ul>/s.test(await html(page)));
  await button('orderedList').click();
  check('Numbered list', /<ol/.test(await html(page)) && await pressed('orderedList'));
  await button('taskList').click();
  check('Checklist', /data-type="taskList"|task/i.test(await html(page)));

  // ------------------------------------------------------------- insert --
  await setDoc(page, '<p>Insert here.</p>');
  await select(page, 7);
  await button('table').click();
  const grid = panel.locator('.stilo-table-menu');
  await grid.waitFor();
  await grid.locator('.stilo-table-menu__cell[data-rows="2"][data-columns="3"]').click();
  check('Table inserts a table from its pop-up', await page.locator('#editor table tr').count() === 2);
  await setDoc(page, '<p>Insert here.</p>');
  await select(page, 7);
  await button('horizontalRule').click();
  check('Horizontal line', await page.locator('#editor hr').count() === 1);
  await select(page, 3);
  await button('footnote').click();
  await settle(page);
  check('Insert Footnote', (await page.evaluate(() => JSON.stringify(window.__firstDraft.editor.getJSON()))).includes('footnote'));
  await page.keyboard.press('Escape');
  await select(page, 3);
  await button('endnote').click();
  await settle(page);
  check('Insert Endnote', (await page.evaluate(() => JSON.stringify(window.__firstDraft.editor.getJSON()))).includes('endnote'));
  await page.keyboard.press('Escape');
  await setDoc(page, '<p>Comment on this.</p>');
  await select(page, 1, 8);
  await button('comment').click();
  await settle(page);
  await page.locator('#fd-comment-bubble textarea').waitFor();
  await page.locator('#fd-comment-bubble textarea').fill('Panel comment.');
  await page.locator('#fd-comment-bubble [data-done]').click();
  check('Add Comment', await page.evaluate(() => window.__firstDraft.comments.count()) === 1);
  await tab.click();
  await select(page, 1, 8);
  await button('link').click();
  const linkForm = page.locator('.stilo-link-popover:visible');
  await linkForm.waitFor();
  check('Link opens the link box with the toolbar off', await linkForm.isVisible());
  await linkForm.locator('input[type="url"], input').first().fill('https://example.org');
  await linkForm.locator('input').first().press('Enter');
  check('Link adds a link', /href="https:\/\/example.org"/.test(await html(page)));
  await select(page, 3);
  await settle(page);
  check('Link shows it is on inside a link', await pressed('link'));
  await select(page, 12);
  await button('image').click();
  check('Image opens the picture box with the toolbar off', await page.locator('.stilo-image-dialog').isVisible());
  await page.keyboard.press('Escape');
  check('One link box, one find bar and one picture box exist', await page.evaluate(() =>
    document.querySelectorAll('.stilo-link-popover').length === 1 && document.querySelectorAll('.stilo-find-bar').length === 1
    && document.querySelectorAll('.stilo-image-dialog').length === 1));

  // --------------------------------------------------------------- edit --
  await setDoc(page, '<p>Copy me.</p>');
  await select(page, 1, 5);
  await button('copy').click();
  await select(page, 9);
  await button('paste').click();
  await page.waitForFunction(() => window.__firstDraft.editor.getText().includes('me.Copy'));
  check('Copy and Paste', (await text(page)).trim() === 'Copy me.Copy');
  await select(page, 1, 6);
  await button('cut').click();
  await page.waitForFunction(() => !window.__firstDraft.editor.getText().startsWith('Copy '));
  check('Cut', (await text(page)).trim() === 'me.Copy');
  await button('undo').click();
  check('Undo', (await text(page)).trim() === 'Copy me.Copy');
  await button('redo').click();
  check('Redo', (await text(page)).trim() === 'me.Copy');
  await button('find').click();
  check('Find and Replace opens with the toolbar off', await page.locator('.stilo-find-bar:not([hidden])').isVisible());
  await page.keyboard.press('Escape');
  await page.locator('#editor .ProseMirror').click();
  await page.keyboard.press('Control+f');
  check('Ctrl+F still opens just one find bar', await page.locator('.stilo-find-bar:not([hidden])').count() === 1);
  await page.keyboard.press('Escape');

  // --------------------------------------------------------------- file --
  check('Revert to Saved is off for an untitled document', await disabled('revert'));
  await app.evaluate(({ dialog }) => {
    globalThis.__asked = [];
    dialog.showOpenDialog = async (...args) => { globalThis.__asked.push('open'); return { canceled: true, filePaths: [] }; };
    dialog.showSaveDialog = async (...args) => { globalThis.__asked.push('save'); return { canceled: true }; };
  });
  await button('open').click();
  await button('saveAs').click();
  await page.waitForTimeout(300);
  check('Open and Save As show their dialogs', (await app.evaluate(() => globalThis.__asked.join())) === 'open,save');
  await button('settings').click();
  await page.locator('#fd-settings[open]').waitFor();
  check('Settings opens Settings', await page.locator('#fd-settings').isVisible());
  await page.locator('#fd-settings [data-cancel]').click();
  const darkBefore = await app.evaluate(({ nativeTheme }) => nativeTheme.themeSource);
  await button('darkMode').click();
  await page.waitForFunction(() => matchMedia('(prefers-color-scheme: dark)').matches);
  await settle(page);
  check('Dark Mode switches to dark and shows it', darkBefore === 'light' && await pressed('darkMode'));
  check('The Styles menu’s Dark Mode check follows', await app.evaluate(({ Menu }) => Menu.getApplicationMenu().getMenuItemById('styles-dark-mode').checked));
  check('Dark Mode is remembered', appearance().theme === 'dark');
  const colors = await page.evaluate(() => {
    const css = getComputedStyle(document.documentElement);
    const probe = document.createElement('i');
    document.body.append(probe);
    const resolve = name => { probe.style.color = css.getPropertyValue(name); return getComputedStyle(probe).color; };
    const out = { text: resolve('--fd-c-panel-text'), tab: resolve('--fd-c-panel-tab'),
      icon: getComputedStyle(document.querySelector('#fd-control [data-item="italic"] .stilo-icon')).color };
    probe.remove();
    return out;
  });
  check('Panel icons use the side panel text color', colors.icon === colors.text, JSON.stringify(colors));
  await button('darkMode').click();
  await page.waitForFunction(() => !matchMedia('(prefers-color-scheme: dark)').matches);
  check('Light Mode again', !(await pressed('darkMode')) && !(await app.evaluate(({ Menu }) => Menu.getApplicationMenu().getMenuItemById('styles-dark-mode').checked)));

  // ------------------------------------------------- groups and widths --
  const heading = name => panel.locator('.fd-control-heading', { hasText: name });
  await heading('Edit').click();
  check('A group heading closes its group', await heading('Edit').getAttribute('aria-expanded') === 'false' && !(await button('undo').isVisible()));
  await heading('Insert').click();
  check('Closed groups are remembered', JSON.stringify(appearance().panel.closed) === '["edit","insert"]');
  await heading('Paragraph').click();
  check('Closing Paragraph hides its style menu with its buttons', !(await panel.locator('[data-item="paragraphStyle"]').isVisible())
    && !(await button('align-left').isVisible()) && await panel.locator('[data-item="characterStyle"]').isVisible());
  await heading('Paragraph').click();
  check('and opening it shows them again', await panel.locator('[data-item="paragraphStyle"]').isVisible() && await button('align-left').isVisible());
  await heading('Text').click();
  check('Closing Text hides the font, the size and the character style with its buttons', !(await panel.locator('[data-item="fontFamily"]').isVisible())
    && !(await panel.locator('.stilo-font-size__input').isVisible()) && !(await panel.locator('[data-item="characterStyle"]').isVisible())
    && !(await button('bold').isVisible()));
  await heading('Text').click();
  check('and opening it shows them again', await panel.locator('[data-item="fontFamily"]').isVisible() && await panel.locator('.stilo-font-size__input').isVisible());
  await heading('Insert').click();
  check('Opening a group again', await button('table').isVisible() && JSON.stringify(appearance().panel.closed) === '["edit"]');
  const rows = () => page.evaluate(() => new Set([...document.querySelectorAll('#fd-control [data-group="file"] .stilo-toolbar__button')].map(b => Math.round(b.getBoundingClientRect().top))).size);
  const sideways = () => page.evaluate(() => { const v = document.getElementById('fd-control'); return v.scrollWidth > v.clientWidth; });
  await page.evaluate(() => { const p = document.getElementById('fd-side-panel'); p.style.width = '200px'; });
  await settle(page);
  const narrow = await rows();
  check('At the narrowest width nothing sticks out sideways', !(await sideways()));
  await page.evaluate(() => { const p = document.getElementById('fd-side-panel'); p.style.width = '460px'; });
  await settle(page);
  const wide = await rows();
  check('Buttons wrap into more rows when the panel is narrower', narrow > wide, `${narrow} vs ${wide}`);
  check('At a wide width nothing sticks out sideways', !(await sideways()));
  await page.evaluate(() => { document.getElementById('fd-side-panel').style.width = ''; window.__firstDraft.sidePanel.open('control'); });

  // ------------------------------------------------ moving the sections --
  // 3.10.0: two chevrons at the right end of each heading, Move up and Move down.
  const mover = (group, step) => panel.locator(`[data-group="${group}"] .fd-control-move [data-move="${step}"]`);
  const off = async (group, step) => await mover(group, step).getAttribute('aria-disabled') === 'true';
  // A real click at the chevron's place, grayed out or not.
  const press = async (group, step) => {
    await mover(group, step).scrollIntoViewIfNeeded();
    const box = await mover(group, step).boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await settle(page);
  };
  check('Every heading has a Move up and a Move down chevron, named in full', await page.evaluate(() =>
    [...document.querySelectorAll('#fd-control .fd-control-group')].every(g => {
      const name = g.querySelector('.fd-control-heading').textContent;
      const movers = [...g.querySelectorAll('.fd-control-move button')];
      return movers.length === 2 && movers.every((b, i) => b.title === `Move the ${name} section ${i ? 'down' : 'up'}`
        && b.getAttribute('aria-label') === b.title && b.dataset.move === (i ? '1' : '-1') && b.querySelector('svg use'));
    })));
  check('The chevrons sit inside the shaded heading at its right end, after the name', await page.evaluate(() =>
    [...document.querySelectorAll('#fd-control .fd-control-group')].every(g => {
      const bar = g.querySelector('.fd-control-bar').getBoundingClientRect();
      const name = g.querySelector('.fd-control-heading span').getBoundingClientRect();
      const [up, down] = [...g.querySelectorAll('.fd-control-move button')].map(b => b.getBoundingClientRect());
      return getComputedStyle(g.querySelector('.fd-control-bar')).backgroundColor !== 'rgba(0, 0, 0, 0)'
        && name.left - bar.left < 40 && name.right < up.left && up.right <= down.left + 1 && down.right <= bar.right && bar.right - down.right <= 6
        && [up, down].every(b => b.width >= 20 && b.height >= 20 && b.top >= bar.top && b.bottom <= bar.bottom);
    })));
  check('The Move up chevron points up and the Move down chevron points down', await page.evaluate(() => {
    const turn = step => getComputedStyle(document.querySelector(`#fd-control [data-move="${step}"] svg`)).rotate;
    return document.querySelector('#fd-control [data-move="-1"] use').getAttribute('href') === '#fd-icon-chevron_down'
      && turn(-1) === '180deg' && turn(1) === 'none';
  }));
  const grayed = () => page.evaluate(() => [...document.querySelectorAll('#fd-control .fd-control-move button')]
    .map(b => b.getAttribute('aria-disabled') === 'true' ? 'x' : '-').join(''));
  check('Move up is grayed out on the first section and Move down on the last, and no other', await grayed() === 'x--------x', await grayed());
  check('A grayed-out chevron looks it', await page.evaluate(() => {
    const look = b => [Number(getComputedStyle(b.querySelector('svg')).opacity), getComputedStyle(b).cursor];
    const [dim, cursor] = look(document.querySelector('#fd-control [data-group="file"] [data-move="-1"]'));
    const [lit, pointer] = look(document.querySelector('#fd-control [data-group="file"] [data-move="1"]'));
    return dim < 0.4 && lit > 0.7 && cursor === 'default' && pointer === 'pointer';
  }));
  await mover('edit', 1).hover();
  check('A chevron lights up under the pointer, and a grayed-out one does not', await page.evaluate(() =>
    getComputedStyle(document.querySelector('#fd-control [data-group="edit"] [data-move="1"]')).backgroundColor !== 'rgba(0, 0, 0, 0)')
    && await (async () => { await mover('file', -1).hover({ force: true }); return page.evaluate(() =>
      getComputedStyle(document.querySelector('#fd-control [data-group="file"] [data-move="-1"]')).backgroundColor === 'rgba(0, 0, 0, 0)'); })());

  await setDoc(page, '<p>Still here.</p>');
  await select(page, 3);
  await press('paragraph', -1);
  check('Move up puts a section above the one before it', await sections(page) === 'file,edit,text,paragraph,insert', await sections(page));
  check('The caret stays in the text after a move', await inText(page));
  check('The order is remembered', await remembered(page, 'order', '["file","edit","text","paragraph","insert"]'), JSON.stringify(appearance().panel));
  check('Insert is last now, so its Move down is grayed out and Paragraph’s is not', await grayed() === 'x--------x' && await off('insert', 1) && !(await off('paragraph', 1)));
  check('A moved section keeps its menus, buttons and spacing rows', await page.evaluate(() => {
    const g = document.querySelector('#fd-control [data-group="paragraph"]');
    return !!g.querySelector('[data-item="paragraphStyle"]') && !!g.querySelector('[data-item="align-left"]') && g.querySelectorAll('.fd-stepper').length === 3;
  }) && await panel.locator('[data-item="paragraphStyle"]').isVisible());
  await press('paragraph', -1);
  await press('paragraph', -1);
  await press('paragraph', -1);
  check('A section can go all the way to the top', await sections(page) === 'paragraph,file,edit,text,insert' && await off('paragraph', -1) && !(await off('file', -1)), await sections(page));
  await press('paragraph', -1);
  check('A grayed-out chevron does nothing and leaves the caret in the text', await sections(page) === 'paragraph,file,edit,text,insert' && await inText(page));
  await press('file', 1);
  check('Move down puts a section below the one after it', await sections(page) === 'paragraph,edit,file,text,insert', await sections(page));
  check('A closed section stays closed when it or its neighbors move', await heading('Edit').getAttribute('aria-expanded') === 'false' && !(await button('undo').isVisible())
    && await heading('File').getAttribute('aria-expanded') === 'true');
  await press('edit', 1);
  check('A closed section moves too', await sections(page) === 'paragraph,file,edit,text,insert' && await heading('Edit').getAttribute('aria-expanded') === 'false', await sections(page));
  await press('edit', -1);

  // The menus and buttons work where they are now.
  await setDoc(page, '<p>Moved menus.</p>');
  await select(page, 1, 6);
  await panel.locator('[data-item="paragraphStyle"]').click();
  const moved = await page.evaluate(() => {
    const list = document.querySelector('#fd-control .fd-control-menus .stilo-popover:not([hidden])').getBoundingClientRect();
    const trigger = document.querySelector('#fd-control [data-item="paragraphStyle"]').getBoundingClientRect();
    return { beside: Math.abs(list.left - trigger.left) <= 2 && (Math.abs(list.top - trigger.bottom) <= 6 || Math.abs(trigger.top - list.bottom) <= 6),
      inside: list.top >= 0 && list.bottom <= innerHeight && list.height > 20 };
  });
  check('In a moved section a style list opens right by its menu', moved.beside && moved.inside, JSON.stringify(moved));
  await panel.locator('[role="menuitemradio"]', { hasText: 'Memo' }).click();
  check('and applies the style', await page.evaluate(() => window.__firstDraft.editor.state.doc.firstChild.attrs.fdStyle) === 'memo');
  await panel.locator('[data-item="fontFamily"]').click();
  await panel.locator('[role="menuitemradio"]', { hasText: 'Monospace' }).click();
  await button('bold').click();
  check('The font menu and the buttons work after the moves', /font-family: ?monospace/.test(await html(page)) && /<strong>/.test(await html(page)) && await inText(page));
  await select(page, 3);
  await panel.locator('[data-modify="paragraph"]').click();
  await page.locator('#fd-styles-overlay').waitFor();
  check('Modify… still opens the style at the cursor', await page.locator('#fd-style-select option:checked').textContent() === 'Memo');
  await page.locator('#fd-styles-cancel').click();
  // A pop-up left open follows its button when the section moves (from the
  // keyboard: a click on a chevron is a click outside the pop-up and closes it).
  await panel.locator('.stilo-split__arrow[data-item="textColor"]').click();
  await panel.locator('.stilo-color-picker:visible').waitFor();
  const beside = () => page.evaluate(() => {
    const pop = document.querySelector('#fd-control .stilo-color-picker').closest('.stilo-popover').getBoundingClientRect();
    const arrow = document.querySelector('#fd-control .stilo-split__arrow[data-item="textColor"]').getBoundingClientRect();
    return { near: Math.abs(pop.top - arrow.bottom) <= 6 || Math.abs(arrow.top - pop.bottom) <= 6, inside: pop.top >= 0 && pop.bottom <= innerHeight && pop.left >= 0 && pop.right <= innerWidth,
      top: Math.round(pop.top), arrow: Math.round(arrow.top) };
  });
  const before = await beside();
  await mover('text', -1).focus();
  await page.keyboard.press('Enter');
  await settle(page);
  const after = await beside();
  check('An open pop-up follows its button when the section moves', await sections(page) === 'paragraph,edit,text,file,insert' && before.near && after.near && after.inside
    && after.arrow !== before.arrow && await panel.locator('.stilo-color-picker:visible').count() === 1, JSON.stringify([before, after, await sections(page)]));
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.__firstDraft.editor.focus());
  await press('text', 1);
  check('A click on a chevron closes an open pop-up', await panel.locator('.stilo-color-picker:visible').count() === 0 && await sections(page) === 'paragraph,edit,file,text,insert', await sections(page));

  // Keyboard: Tab goes heading, Move up, Move down, and a chevron keeps the
  // focus, so Enter or Space moves the section again.
  await heading('File').focus();
  const focused = () => page.evaluate(() => document.activeElement?.getAttribute('aria-label'));
  await page.keyboard.press('Tab');
  const afterHeading = await focused();
  await page.keyboard.press('Tab');
  check('Tab goes from a heading to its Move up chevron and then its Move down chevron', afterHeading === 'Move the File section up' && await focused() === 'Move the File section down', afterHeading + ', ' + await focused());
  await mover('insert', -1).focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  check('Enter on a chevron moves its section, and the chevron keeps the focus', await sections(page) === 'paragraph,edit,insert,file,text'
    && await page.evaluate(() => document.activeElement?.matches('[data-group="insert"] [data-move="-1"]')), await sections(page));
  await page.keyboard.press('Space');
  check('Space moves it too', await sections(page) === 'paragraph,insert,edit,file,text', await sections(page));
  await page.keyboard.press('Enter');
  check('At the top the chevron is grayed out and still holds the focus', await sections(page) === 'insert,paragraph,edit,file,text' && await off('insert', -1)
    && await page.evaluate(() => document.activeElement?.matches('[data-group="insert"] [data-move="-1"]')), await sections(page));
  await page.keyboard.press('Enter');
  await page.keyboard.press('Space');
  check('Enter or Space on the grayed-out chevron does nothing', await sections(page) === 'insert,paragraph,edit,file,text');
  await page.evaluate(() => window.__firstDraft.editor.focus());

  // In a short panel the moved section stays in view.
  await page.evaluate(() => { document.getElementById('fd-control').style.maxHeight = '260px'; });
  await settle(page);
  const inView = group => page.evaluate(group => {
    const view = document.getElementById('fd-control');
    const bar = view.querySelector(`[data-group="${group}"] .fd-control-bar`).getBoundingClientRect();
    return bar.top >= view.querySelector('header').getBoundingClientRect().bottom - 1 && bar.bottom <= view.getBoundingClientRect().bottom + 1;
  }, group);
  check('The short panel scrolls', await page.evaluate(() => { const v = document.getElementById('fd-control'); return v.scrollHeight > v.clientHeight + 100; }));
  await panel.evaluate(view => { view.scrollTop = 0; });
  for (let i = 0; i < 4; i++) {
    await press('insert', 1);
    assert.ok(await inView('insert'), 'Insert stays in view on the way down, step ' + (i + 1));
  }
  check('A section moved down stays in view all the way to the bottom', await sections(page) === 'paragraph,edit,file,text,insert' && await off('insert', 1), await sections(page));
  for (let i = 0; i < 4; i++) {
    await press('insert', -1);
    assert.ok(await inView('insert'), 'Insert stays in view on the way up, step ' + (i + 1));
  }
  check('and all the way back up, clear of the panel heading', await sections(page) === 'insert,paragraph,edit,file,text', await sections(page));
  await page.evaluate(() => { document.getElementById('fd-control').style.maxHeight = ''; });
  check('The last order is the one remembered', await remembered(page, 'order', '["insert","paragraph","edit","file","text"]'), JSON.stringify(appearance().panel));

  // A new window starts with the same groups closed, in the same order.
  const next = app.waitForEvent('window');
  await button('newDocument').click();
  const fresh = await ready(await next);
  check('New opens a new window', (await app.windows()).length >= 2);
  await fresh.locator('#fd-control').waitFor();
  check('It starts on the Control Panel with Edit still closed', await fresh.locator('#fd-control .fd-control-heading', { hasText: 'Edit' }).getAttribute('aria-expanded') === 'false');
  check('and with the sections in the same order', await sections(fresh) === 'insert,paragraph,edit,file,text'
    && await fresh.locator('#fd-control [data-group="insert"] [data-move="-1"]').getAttribute('aria-disabled') === 'true'
    && await fresh.locator('#fd-control [data-group="text"] [data-move="1"]').getAttribute('aria-disabled') === 'true', await sections(fresh));
  // Every open window keeps the same order.
  const follows = (win, want) => win.waitForFunction(want =>
    [...document.querySelectorAll('#fd-control .fd-control-group')].map(g => g.dataset.group).join() === want, want, { timeout: 5000 }).then(() => true, () => false);
  // Counts the sections lifted out and put back in a window from here on.
  const lifted = win => win.evaluate(() => {
    window.__lifted = 0;
    new MutationObserver(records => { for (const record of records) window.__lifted += record.addedNodes.length; })
      .observe(document.querySelector('#fd-control .fd-control-groups'), { childList: true });
  });
  await lifted(page);
  await fresh.locator('#fd-control [data-group="text"] [data-move="-1"]').click();
  check('A move in one window shows in the other at once', await sections(fresh) === 'insert,paragraph,edit,text,file'
    && await follows(page, 'insert,paragraph,edit,text,file') && await off('file', 1) && !(await off('text', 1)), await sections(page));
  check('One move there lifts one section here', await page.evaluate(() => window.__lifted) === 1, String(await page.evaluate(() => window.__lifted)));
  check('and that order is the one remembered', await remembered(page, 'order', '["insert","paragraph","edit","text","file"]'), JSON.stringify(appearance().panel));
  await press('text', 1);
  check('and the other way round', await sections(page) === 'insert,paragraph,edit,file,text' && await follows(fresh, 'insert,paragraph,edit,file,text'), await sections(fresh));
  // Quick moves in a row in one window all stand, and nothing comes back
  // from the other windows to undo one: each move lifts one neighbor.
  await lifted(fresh);
  await fresh.evaluate(() => { for (let i = 0; i < 3; i++) document.querySelector('#fd-control [data-group="text"] [data-move="-1"]').click(); });
  check('Quick moves in a row all stand, here and in the other window', await follows(fresh, 'insert,text,paragraph,edit,file')
    && await follows(page, 'insert,text,paragraph,edit,file') && await remembered(page, 'order', '["insert","text","paragraph","edit","file"]'), await sections(fresh) + ' / ' + await sections(page));
  await fresh.evaluate(() => { for (let i = 0; i < 3; i++) document.querySelector('#fd-control [data-group="text"] [data-move="1"]').click(); });
  check('and back again', await follows(fresh, 'insert,paragraph,edit,file,text') && await follows(page, 'insert,paragraph,edit,file,text')
    && await remembered(page, 'order', '["insert","paragraph","edit","file","text"]'), await sections(fresh) + ' / ' + await sections(page));
  await fresh.waitForTimeout(150);
  check('The window that moves a section is not sent its own move back', await fresh.evaluate(() => window.__lifted) === 6, String(await fresh.evaluate(() => window.__lifted)));
  // Closing or opening a group in one window leaves the order alone.
  await fresh.locator('#fd-control .fd-control-heading', { hasText: 'File' }).click();
  await fresh.locator('#fd-control .fd-control-heading', { hasText: 'File' }).click();
  check('Closing and opening a group does not disturb the order', await remembered(page, 'order', '["insert","paragraph","edit","file","text"]')
    && await sections(page) === 'insert,paragraph,edit,file,text' && await sections(fresh) === 'insert,paragraph,edit,file,text');
  await fresh.close();

  // Clicking in the panel's empty space leaves the document as it was.
  await setDoc(page, '<p>Still here.</p>');
  await select(page, 3);
  await panel.locator('.fd-control-heading', { hasText: 'File' }).click();
  await panel.locator('.fd-control-heading', { hasText: 'File' }).click();
  check('A group heading keeps the caret in the text', await inText(page));

  check('No page errors', errors.length === 0, errors.join('\n'));
} finally {
  await app.evaluate(({ app }) => app.exit(0)).catch(() => {});
}

// --------------------------------------------------- after a restart --
app = await launch();
try {
  const page = await ready(await app.firstWindow());
  await page.locator('#fd-control').waitFor();
  check('The order comes back after a restart', await sections(page) === 'insert,paragraph,edit,file,text', await sections(page));
  check('with the same group closed', await page.locator('#fd-control .fd-control-heading', { hasText: 'Edit' }).getAttribute('aria-expanded') === 'false');
} finally {
  await app.evaluate(({ app }) => app.exit(0)).catch(() => {});
}

// ------------------------------------- settings saved by an earlier version --
// 3.9 kept a closed Format group and no order.
const settingsFolder = panel => {
  const folder = mkdtempSync(join(tmpdir(), 'fd-control-old-'));
  mkdirSync(join(folder, 'Data'), { recursive: true });
  writeFileSync(join(folder, 'Data', 'toolbar.json'), JSON.stringify({ iconSize: 'default', theme: 'light', toolbarVisible: true, toolbarPlace: 'top', panel, toolbarItems: null }));
  return folder;
};
const older = settingsFolder({ open: true, view: 'control', width: 280, paragraphs: true, closed: ['format', 'edit'] });
app = await launch(older);
try {
  const page = await ready(await app.firstWindow());
  await page.locator('#fd-control').waitFor();
  check('Settings from 3.9 open in the standard order', await sections(page) === 'file,edit,text,insert,paragraph', await sections(page));
  check('Its closed groups stay closed', await page.locator('#fd-control .fd-control-heading', { hasText: 'Edit' }).getAttribute('aria-expanded') === 'false');
  check('A Format group closed in 3.9 does not hide the menus', await page.locator('#fd-control [data-item="fontFamily"]').isVisible()
    && await page.locator('#fd-control [data-item="paragraphStyle"]').isVisible() && await page.locator('#fd-control [data-item="characterStyle"]').isVisible());
  await page.locator('#fd-control .fd-control-heading', { hasText: 'Insert' }).click();
  check('The next save drops Format and writes the order', await remembered(page, 'closed', '["edit","insert"]', older)
    && await remembered(page, 'order', '["file","edit","text","insert","paragraph"]', older), JSON.stringify(appearance(older).panel));
  check('No page errors with the earlier settings', errors.length === 0, errors.join('\n'));
} finally {
  await app.evaluate(({ app }) => app.exit(0)).catch(() => {});
}
// A damaged order: unknown names and repeats are dropped, missing sections follow.
const damaged = settingsFolder({ open: true, view: 'control', width: 280, paragraphs: true, closed: [], order: ['paragraph', 'format', 'paragraph', 7, 'insert'] });
app = await launch(damaged);
try {
  const page = await ready(await app.firstWindow());
  await page.locator('#fd-control').waitFor();
  check('A damaged order is repaired', await sections(page) === 'paragraph,insert,file,edit,text', await sections(page));
  check('No page errors with the damaged order', errors.length === 0, errors.join('\n'));
} finally {
  await app.evaluate(({ app }) => app.exit(0)).catch(() => {});
}
console.log(`\n${checks} Control Panel checks passed.`);

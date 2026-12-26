// 3.11.0: Help. The menu that was About (the version and nothing else) now
// opens one dialog with three pages: the user guide, the keyboard shortcuts
// and the license notices of the bundled libraries. Every key the shortcuts
// page lists is pressed here, so the page cannot promise a key that does
// nothing: a row this file has no check for fails the run.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron } from 'playwright-core';
import { readClipboard, writeClipboard } from './clipboard.mjs';

const profile = mkdtempSync(join(tmpdir(), 'fd-help-'));
const version = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8').replace(/\r\n?/g, '\n');
const app = await _electron.launch({
  args: [process.env.FD_TEST_ENTRY || '.', '--no-sandbox', '--disable-gpu'],
  env: { ...process.env, FD_PORTABLE_DIR: profile },
});
let checks = 0;
function check(label, ok, detail = '') {
  assert.ok(ok, label + (detail ? ' — ' + detail : ''));
  console.log('PASS ' + label);
  checks++;
}
const errors = [];
try {
  const page = await app.firstWindow();
  page.setDefaultTimeout(10000);
  await page.emulateMedia({ colorScheme: null });
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.locator('#toolbar [data-item=bold]').waitFor({ state: 'attached' });
  await page.waitForFunction(() => window.__firstDraft?.sidePanel);
  await page.waitForTimeout(400);

  const wait = ms => page.waitForTimeout(ms);
  const menu = id => app.evaluate(({ BrowserWindow, Menu }, id) => {
    const win = BrowserWindow.getAllWindows().find(w => !w.getParentWindow());
    win.focus();
    Menu.getApplicationMenu().getMenuItemById(id).click({}, win);
  }, id);
  const raw = () => page.evaluate(() => window.__firstDraft.editor.getHTML());
  // The text's HTML without style names and inline styles.
  const html = async () => (await raw()).replace(/ data-type="fd-[^"]*"/g, '').replace(/ style="[^"]*"/g, '');
  const text = () => page.evaluate(() => window.__firstDraft.editor.getText());
  const inText = () => page.evaluate(() => !!document.activeElement?.closest('#editor .ProseMirror'));
  async function setDoc(content = '<p>alpha beta gamma</p>', from = 7, to = 11) {
    await page.evaluate(([content, from, to]) => {
      const ed = window.__firstDraft.editor;
      ed.setHTML(content, { resetHistory: true });
      ed.commands.select(from, to);
      ed.focus();
    }, [content, from, to]);
    await wait(80);
  }
  // A key as Help writes it (Ctrl+Shift+S, Alt+Up, Esc) as Playwright presses it.
  const names = { Ctrl: 'Control', Esc: 'Escape', Up: 'ArrowUp', Down: 'ArrowDown' };
  const K = label => label.split('+').map((part, at, all) =>
    names[part] ?? (at === all.length - 1 && part.length === 1 ? part.toLowerCase() : part)).join('+');
  async function press(label) { await page.keyboard.press(K(label)); await wait(150); }
  // Typed at human speed: characters typed at once after a new document arrive out of order.
  async function typed(sample, content = '<p></p>') {
    await setDoc(content, 1, 1);
    await wait(250);
    await page.keyboard.type(sample, { delay: 40 });
    await wait(150);
  }
  // How often a key ran a menu command, with the command itself replaced by a
  // counter, so Ctrl+P prints nothing and Ctrl+W closes nothing.
  async function ran(id, act) {
    await app.evaluate(({ Menu }, id) => {
      const item = Menu.getApplicationMenu().getMenuItemById(id);
      globalThis.__helpRan = 0;
      globalThis.__helpKept = item.click;
      item.click = () => { globalThis.__helpRan++; };
    }, id);
    const restore = () => app.evaluate(({ Menu }, id) => {
      Menu.getApplicationMenu().getMenuItemById(id).click = globalThis.__helpKept;
      return globalThis.__helpRan;
    }, id);
    try { await act(); await wait(200); }
    catch (error) { await restore(); throw error; }
    return restore();
  }

  // ------------------------------------------------------- 1. the menu --
  const top = await app.evaluate(({ Menu }) => Menu.getApplicationMenu().items.map(item => item.label));
  check('The last menu is Help; there is no About', top.at(-1) === 'Help' && !top.includes('About'), top.join());
  check('The window draws it at the end of the menu bar',
    (await page.locator('#fd-menubar [role=menuitem]').allTextContents()).join() === 'File,Edit,Format,Styles,Notes,Help');
  await setDoc();
  await page.keyboard.press('Alt+h');
  const popup = page.locator('.fd-menu-popup:popover-open');
  await popup.waitFor();
  const rows = await popup.locator('[role^=menuitem]').evaluateAll(nodes => nodes.map(node =>
    [node.querySelector('.fd-menu-label')?.textContent ?? node.textContent, node.getAttribute('aria-disabled') === 'true']));
  check('Alt+H opens it: User Guide, Keyboard Shortcuts, License Notices and the version',
    rows.map(row => row[0]).join('|').startsWith('User Guide') && rows.length === 4
      && /Keyboard Shortcuts/.test(rows[1][0]) && /License Notices/.test(rows[2][0]) && rows[3][0].includes('1st Draft ' + version), JSON.stringify(rows));
  check('The version is a line to read, not a command', rows[3][1] === true && rows.slice(0, 3).every(row => row[1] === false));
  check('User Guide shows its key, F1', /F1/.test(await popup.locator('[role^=menuitem]').first().textContent()));

  // ------------------------------------------------- 2. the user guide --
  await popup.locator('[role^=menuitem]').first().click();
  const help = page.locator('#fd-help');
  await help.waitFor();
  const selected = () => help.locator('[role=tab][aria-selected=true]').textContent();
  check('User Guide opens Help on its first page', await help.evaluate(node => node.open) && await selected() === 'User Guide');
  check('The dialog has three pages', (await help.locator('[role=tab]').allTextContents()).join('|') === 'User Guide|Keyboard Shortcuts|License Notices');
  await page.waitForFunction(wanted => document.querySelector('#fd-help .fd-help-version').textContent === wanted, '1st Draft ' + version);
  check('The version is at the foot of the dialog', await help.locator('.fd-help-version').isVisible());
  const user = readme.split(/^## Rebuild and verify\s*$/m)[0];
  const wanted = [...user.matchAll(/^## (.+)$/gm)].map(match => match[1].trim());
  const guide = help.locator('#fd-help-guide');
  const sections = await guide.locator('.fd-help-guide h2').allTextContents();
  check('The guide is the README that ships with the program, section for section',
    wanted.length > 10 && sections.join('|') === wanted.join('|'), sections.length + ' of ' + wanted.length);
  check('It stops before the notes for programmers',
    readme.includes('## Rebuild and verify') && !(await guide.innerText()).includes('Rebuild and verify'));
  check('It opens with a list of its sections',
    (await guide.locator('.fd-help-contents button').allTextContents()).join('|') === wanted.join('|'));
  const target = wanted[Math.min(8, wanted.length - 1)];
  const exactly = title => new RegExp('^' + title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$');
  await guide.locator('.fd-help-contents button').filter({ hasText: exactly(target) }).click();
  await wait(200);
  const offset = await guide.evaluate((node, title) => {
    const heading = [...node.querySelectorAll('.fd-help-guide h2')].find(h => h.textContent === title);
    return heading.getBoundingClientRect().top - node.getBoundingClientRect().top;
  }, target);
  check('Choosing a section scrolls to it', offset > -4 && offset < 60, String(offset));
  // A line of plain prose from the README, to see that the text itself is there.
  const prose = user.split('\n').find(line => line.length > 80 && !/[*`[\]_<>|#\\]/.test(line) && !/^\s*(?:[-+]|\d+\.)\s/.test(line));
  const flat = value => value.replace(/\s+/g, ' ');
  check('The guide holds what the README says', !!prose && flat(await guide.innerText()).includes(flat(prose.trim())), prose?.slice(0, 60));
  // The tabs are a keyboard tab list.
  await help.locator('[role=tab][aria-selected=true]').focus();
  await page.keyboard.press('ArrowRight');
  check('Right Arrow on the tabs shows Keyboard Shortcuts', await selected() === 'Keyboard Shortcuts'
    && await help.locator('#fd-help-shortcuts').isVisible() && !(await guide.isVisible()));
  await page.keyboard.press('End');
  check('End shows License Notices', await selected() === 'License Notices');
  await page.keyboard.press('Home');
  check('Home goes back to the User Guide', await selected() === 'User Guide' && await guide.isVisible());
  await page.keyboard.press('Escape');
  await help.waitFor({ state: 'hidden' });
  check('Esc closes Help and the caret is back in the text', await inText());
  await page.keyboard.type('X', { delay: 40 });
  check('Typing goes on where it stopped', (await text()).includes('X'), await text());

  // ------------------------------------------------------ 3. licenses --
  await menu('help-licenses');
  await help.waitFor();
  check('Help → License Notices opens on that page', await selected() === 'License Notices');
  const notices = help.locator('#fd-help-licenses pre');
  await page.waitForFunction(() => document.querySelector('#fd-help-licenses pre').textContent.length > 1000);
  const shown = await notices.textContent();
  const bundled = readFileSync(new URL('../dist/THIRD-PARTY-NOTICES.txt', import.meta.url), 'utf8');
  check('It shows the bundled notices in full', shown.trim() === bundled.trim() && shown.length > 20000, shown.length + ' characters');
  check('They name the editor’s libraries and their licenses', /^prosemirror-history /m.test(shown) && /^fflate /m.test(shown) && /^marked /m.test(shown) && /MIT License/.test(shown));
  check('The page scrolls', await help.locator('#fd-help-licenses').evaluate(node => node.scrollHeight > node.clientHeight + 200));
  await help.locator('[data-close]').click();
  await help.waitFor({ state: 'hidden' });
  check('Close puts the caret back in the text', await inText());

  // ------------------------------------------- 4. keyboard shortcuts --
  await menu('help-shortcuts');
  await help.waitFor();
  check('Help → Keyboard Shortcuts opens on that page', await selected() === 'Keyboard Shortcuts');
  const tables = await help.locator('#fd-help-shortcuts table').evaluateAll(nodes => nodes.map(table => ({
    title: table.querySelector('caption').textContent,
    rows: [...table.querySelectorAll('tbody tr')].map(row => [row.querySelector('th').textContent, ...[...row.querySelectorAll('kbd')].map(key => key.textContent)]),
  })));
  check('The keys are grouped by what they are for', tables.map(table => table.title).join('|')
    === 'Files|Editing|Text|Paragraphs|Notes and comments|Window and menus|At the start of a paragraph, followed by a space|At the start of a paragraph, with nothing after|Around words',
    tables.map(table => table.title).join('|'));
  check('The typing shortcuts have their own heading and say how to take one back',
    await help.locator('#fd-help-shortcuts h3').textContent() === 'While typing'
      && /Backspace straight afterward/.test(await help.locator('#fd-help-shortcuts .fd-help-note').textContent()));
  await page.keyboard.press('Escape');
  await help.waitFor({ state: 'hidden' });

  // ----------------------------------- 5. every key that Help lists --
  const strong = /<strong>beta<\/strong>/;
  const command = id => async (name, [key]) => {
    await setDoc();
    check(`${key} runs ${name}`, await ran(id, () => page.keyboard.press(K(key))) === 1);
  };
  const mark = pattern => async (name, [key]) => {
    await setDoc();
    await press(key);
    check(`${key}: ${name}`, pattern.test(await html()), await html());
  };
  const block = (pattern, content) => async (name, [key]) => {
    await setDoc(content);
    await press(key);
    check(`${key}: ${name}`, pattern.test(await raw()), await raw());
  };
  const zoom = () => page.locator('#fd-zoom-reset').textContent();
  const noteState = () => page.evaluate(() => {
    const kinds = [];
    window.__firstDraft.editor.state.doc.descendants(node => { if (node.type.name === 'endnote') kinds.push(node.attrs.kind); });
    return { open: !!document.querySelector('#fd-note-panel')?.matches(':popover-open'), title: document.querySelector('#fd-note-panel h2')?.textContent, kinds: kinds.join() };
  });
  const probes = {
    // Files: each key runs its File command.
    'New document': command('file-new'),
    'Open': command('file-open'),
    'Save': command('file-save'),
    'Save As': command('file-save-as'),
    'Print': command('file-print'),
    'Close Window': command('file-close-window'),
    // Editing
    'Undo': async (name, [key]) => {
      await setDoc();
      await press('Ctrl+B');
      assert.match(await html(), strong);
      await press(key);
      check(`${key}: Undo`, !strong.test(await html()));
    },
    'Redo': async (name, keys) => {
      check('Redo has both keys, Ctrl+Y first as in the menu and the tooltip', keys.join() === 'Ctrl+Y,Ctrl+Shift+Z');
      for (const key of keys) {
        await setDoc();
        await press('Ctrl+B');
        await press('Ctrl+Z');
        assert.doesNotMatch(await html(), strong);
        await press(key);
        check(`${key}: Redo`, strong.test(await html()));
      }
    },
    'Cut, Copy, Paste': async (name, keys) => {
      assert.equal(keys.join(), 'Ctrl+X,Ctrl+C,Ctrl+V');
      const clip = () => readClipboard(app);
      await app.evaluate(({ clipboard }) => clipboard.clear());
      await setDoc();
      await press('Ctrl+C');
      check('Ctrl+C: Copy', await clip() === 'beta' && (await text()) === 'alpha beta gamma');
      await app.evaluate(({ clipboard }) => clipboard.clear());
      await press('Ctrl+X');
      check('Ctrl+X: Cut', await clip() === 'beta' && (await text()) === 'alpha  gamma');
      await press('Ctrl+V');
      check('Ctrl+V: Paste', (await text()) === 'alpha beta gamma');
    },
    'Paste as plain text': async (name, [key]) => {
      await writeClipboard(app, { text: 'plain words', html: '<p>plain <b>words</b></p>' });
      await setDoc('<p></p>', 1, 1);
      await press('Ctrl+V');
      assert.match(await html(), /<strong>words<\/strong>/);
      await setDoc('<p></p>', 1, 1);
      await press(key);
      check(`${key}: Paste as plain text`, (await html()) === '<p>plain words</p>', await html());
    },
    'Select All': async (name, [key]) => {
      await setDoc('<p>one</p><p>two</p>', 2, 2);
      await press(key);
      check(`${key}: Select All`, await page.evaluate(() => window.__firstDraft.editor.state.selection.toJSON().type) === 'all');
    },
    'Find and Replace': async (name, [key]) => {
      await setDoc();
      await press(key);
      check(`${key}: Find and Replace`, await page.locator('#toolbar .stilo-find-bar').isVisible()
        && await page.evaluate(() => document.activeElement.classList.contains('stilo-find-bar__input--find')));
      await page.keyboard.press('Escape');
      await wait(150);
      check('Esc closes it and returns to the text', !(await page.locator('#toolbar .stilo-find-bar').isVisible()) && await inText());
    },
    'Next match, previous match': async (name, keys) => {
      assert.equal(keys.join(), 'Enter,Shift+Enter');
      await setDoc('<p>one two one two one</p>', 1, 1);
      await press('Ctrl+F');
      await page.keyboard.type('one', { delay: 40 });
      const count = page.locator('#toolbar .stilo-find-bar__count');
      await count.getByText('Results: 3').waitFor();
      await press('Enter');
      await press('Enter');
      check('Enter: next match', await count.textContent() === '2 of 3');
      await press('Shift+Enter');
      check('Shift+Enter: previous match', await count.textContent() === '1 of 3');
      await page.keyboard.press('Escape');
      await wait(150);
    },
    'Move the paragraph up, down': async (name, keys) => {
      assert.equal(keys.join(), 'Alt+Up,Alt+Down');
      await setDoc('<p>one</p><p>two</p><p>three</p>', 7, 7);
      await press('Alt+Up');
      check('Alt+Up: the paragraph moves up', (await html()) === '<p>two</p><p>one</p><p>three</p>', await html());
      await press('Alt+Down');
      await press('Alt+Down');
      check('Alt+Down: and down', (await html()) === '<p>one</p><p>three</p><p>two</p>', await html());
    },
    'Line break inside a paragraph': async (name, [key]) => {
      await setDoc('<p>alpha</p>', 3, 3);
      await press(key);
      check(`${key}: a line break, not a new paragraph`, (await html()) === '<p>al<br>pha</p>', await html());
    },
    'Tab character, or indent a list item': async (name, [key]) => {
      await setDoc('<p>alpha</p>', 3, 3);
      await press(key);
      check('Tab: a tab character in a paragraph', (await text()) === 'al\tpha');
      await setDoc('<ul><li><p>one</p></li><li><p>two</p></li></ul>', 10, 10);
      await press(key);
      check('Tab: a list item moves in a level', /<li>(?:<p>)?one(?:<\/p>)?<ul><li>(?:<p>)?two/.test(await html()), await html());
    },
    'Remove a tab, or outdent a list item': async (name, [key]) => {
      await setDoc('<p>alpha</p>', 3, 3);
      await press('Tab');
      await press(key);
      check('Shift+Tab: the tab before the cursor is removed', (await text()) === 'alpha');
      await setDoc('<ul><li><p>one</p></li><li><p>two</p></li></ul>', 10, 10);
      await press('Tab');
      await press(key);
      check('Shift+Tab: a list item moves out a level', !/<ul>.*<ul>/.test(await html()) && (await html()).match(/<li>/g).length === 2, await html());
    },
    // Text
    'Bold': mark(strong),
    'Italic': mark(/<em>beta<\/em>/),
    'Underline': mark(/<u>beta<\/u>/),
    'Superscript': mark(/<sup>beta<\/sup>/),
    'Subscript': mark(/<sub>beta<\/sub>/),
    'Highlight': mark(/<mark[^>]*>beta<\/mark>/),
    'Inline code': mark(/<code[^>]*>beta<\/code>/),
    'Link': async (name, [key]) => {
      await setDoc();
      await press(key);
      const form = page.locator('.stilo-link-popover:visible');
      check(`${key}: the link box opens with the cursor in the address`, await form.count() === 1
        && await page.evaluate(() => document.activeElement.classList.contains('stilo-link-popover__url')));
      await page.keyboard.type('https://example.org/', { delay: 5 });
      await page.keyboard.press('Enter');
      await wait(200);
      check('and Enter makes the link', /<a [^>]*href="https:\/\/example\.org\/"[^>]*>beta<\/a>/.test(await html()), await html());
    },
    'Clear formatting': async (name, [key]) => {
      await setDoc('<p>alpha <strong><em>beta</em></strong> gamma</p>');
      await press(key);
      check(`${key}: Clear formatting`, (await html()) === '<p>alpha beta gamma</p>', await html());
    },
    // Paragraphs
    'Heading 1 to Heading 6': async (name, keys) => {
      assert.equal(keys.join(), 'Ctrl+Alt+1,Ctrl+Alt+6');
      for (let level = 1; level <= 6; level++) {
        await setDoc();
        await press('Ctrl+Alt+' + level);
        check(`Ctrl+Alt+${level}: Heading ${level}`, (await html()) === `<h${level}>alpha beta gamma</h${level}>`, await html());
      }
    },
    'Body Text': async (name, [key]) => {
      await setDoc('<h2>alpha beta gamma</h2>');
      await press(key);
      check(`${key}: Body Text`, (await html()) === '<p>alpha beta gamma</p>', await html());
    },
    'Block quotation': block(/^<blockquote><p[^>]*>alpha beta gamma<\/p><\/blockquote>$/),
    'Code block': block(/^<pre[^>]*><code[^>]*>alpha beta gamma<\/code><\/pre>$/),
    'Bulleted list': block(/^<ul[^>]*><li>(<p[^>]*>)?alpha beta gamma/),
    'Numbered list': block(/^<ol[^>]*><li>(<p[^>]*>)?alpha beta gamma/),
    'Checklist': block(/^<ul[^>]*data-type="taskList"/),
    'Check or clear a checklist item': async (name, [key]) => {
      await setDoc('<ul data-type="taskList"><li data-type="taskItem" data-checked="false"><p>alpha beta</p></li></ul>', 4, 4);
      await press(key);
      check(`${key}: the item is checked`, /data-checked="true"/.test(await raw()), await raw());
      await press(key);
      check(`${key} again: and cleared`, /data-checked="false"/.test(await raw()));
    },
    'Align left, center, right, justify': async (name, keys) => {
      assert.equal(keys.join(), 'Ctrl+Shift+L,Ctrl+Shift+E,Ctrl+Shift+R,Ctrl+Shift+J');
      const align = () => page.evaluate(() => getComputedStyle(document.querySelector('#editor .ProseMirror p')).textAlign);
      await setDoc();
      for (const [key, want] of [['Ctrl+Shift+E', 'center'], ['Ctrl+Shift+R', 'right'], ['Ctrl+Shift+J', 'justify'], ['Ctrl+Shift+L', 'left']]) {
        await press(key);
        const now = await align();
        check(`${key}: ${want}`, now === want || (want === 'left' && now === 'start'), now);
      }
    },
    'Paragraph Styles': async (name, [key]) => {
      await setDoc();
      await press(key);
      const dialog = page.locator('#fd-styles-overlay');
      check(`${key}: the Paragraph Styles dialog`, await dialog.isVisible());
      await dialog.locator('#fd-styles-cancel').click();
      await dialog.waitFor({ state: 'hidden' });
    },
    // Notes and comments
    'Insert Footnote': async (name, [key]) => {
      await setDoc('<p>alpha beta gamma</p>', 6, 6);
      await press(key);
      await wait(250);
      const now = await noteState();
      check(`${key}: a footnote, with its editor open`, now.open && now.title === 'Footnote 1' && now.kinds === 'footnote', JSON.stringify(now));
      await page.keyboard.press('Escape');
      await wait(250);
    },
    'Insert Endnote': async (name, [key]) => {
      await setDoc('<p>alpha beta gamma</p>', 6, 6);
      await press(key);
      await wait(250);
      const now = await noteState();
      check(`${key}: an endnote, with its editor open`, now.open && now.title === 'Endnote 1' && now.kinds === 'endnote', JSON.stringify(now));
      await page.keyboard.press('Escape');
      await wait(250);
    },
    'Add Comment': async (name, [key]) => {
      await setDoc('<p>alpha beta gamma</p>', 2, 6);
      await press(key);
      await wait(250);
      check(`${key}: a comment box, with the cursor in it`, await page.evaluate(() =>
        !!document.querySelector('#fd-comment-bubble')?.matches(':popover-open') && document.activeElement.tagName === 'TEXTAREA'));
      await page.keyboard.press('Escape');
      await wait(250);
    },
    'Finish a note or comment': async (name, [key]) => {
      await setDoc('<p>alpha beta gamma</p>', 6, 6);
      await press('Ctrl+Alt+F');
      await wait(250);
      await page.keyboard.type('Note words', { delay: 30 });
      await press(key);
      await wait(200);
      const note = await page.evaluate(() => {
        let found = '';
        window.__firstDraft.editor.state.doc.descendants(node => { if (node.type.name === 'endnote') found = node.attrs.html; });
        return found;
      });
      check(`${key}: the note is kept and the caret is back in the text`, !(await noteState()).open && /Note words/.test(note) && await inText(), note);
      await setDoc('<p>alpha beta gamma</p>', 2, 6);
      await press('Ctrl+Shift+M');
      await wait(250);
      await page.keyboard.type('Comment words', { delay: 30 });
      await press(key);
      await wait(200);
      check(`${key}: the comment is kept and the caret is back in the text`, await page.evaluate(() => {
        const rows = window.__firstDraft.editor.state.doc.attrs.comments || [];
        return rows.length === 1 && rows[0].text === 'Comment words' && !document.querySelector('#fd-comment-bubble')?.matches(':popover-open');
      }) && await inText());
    },
    // Window and menus
    'Zoom in, zoom out': async (name, keys) => {
      assert.equal(keys.join(), 'Ctrl+=,Ctrl+-');
      await setDoc();
      assert.equal(await zoom(), '100%');
      await press('Ctrl+=');
      check('Ctrl+=: zoom in', await zoom() === '110%', await zoom());
      await press('Ctrl+-');
      await press('Ctrl+-');
      check('Ctrl+-: zoom out', await zoom() === '90%', await zoom());
    },
    'Zoom 100%': async (name, [key]) => {
      await setDoc();
      await press('Ctrl+=');
      await press(key);
      check(`${key}: Zoom 100%`, await zoom() === '100%', await zoom());
    },
    'Menu bar': async (name, keys) => {
      assert.equal(keys.join(), 'Alt,F10');
      for (const key of keys) {
        await setDoc();
        await press(key);
        check(`${key}: the menu bar takes the keyboard, on File`, await page.evaluate(() =>
          document.activeElement.closest('#fd-menubar') && document.activeElement.textContent === 'File'));
        await page.keyboard.press('Escape');
        await wait(150);
        check('Esc gives it back to the text', await inText());
      }
    },
    'Open a menu: File, Edit, Format, Styles, Notes, Help': async (name, keys) => {
      const menus = name.split(': ')[1].split(', ');
      assert.equal(menus.length, keys.length);
      for (const [at, key] of keys.entries()) {
        await setDoc();
        await press(key);
        const open = await page.locator('#fd-menubar [aria-expanded=true]').allTextContents();
        check(`${key}: the ${menus[at]} menu`, open.join() === menus[at] && await page.locator('.fd-menu-popup:popover-open').count() === 1, open.join());
        await page.keyboard.press('Escape');
        await wait(120);
        await page.keyboard.press('Escape');
        await wait(120);
      }
      check('The text has the keyboard again', await inText());
    },
    'Right-click menu at the cursor': async (name, [key]) => {
      await setDoc();
      await press(key);
      await page.locator('.fd-menu-popup:popover-open').waitFor();
      check(`${key}: the right-click menu, with the keyboard in it`, await page.evaluate(() =>
        !!document.activeElement.closest('.fd-menu-popup') && !document.querySelector('#fd-menubar [aria-expanded=true]')));
      await page.keyboard.press('Escape');
      await wait(150);
    },
    'User Guide': async (name, [key]) => {
      await setDoc();
      await press(key);
      await help.waitFor();
      check(`${key}: Help, on the User Guide`, await selected() === 'User Guide');
      await page.keyboard.press('Escape');
      await help.waitFor({ state: 'hidden' });
    },
    // While typing, at the start of a paragraph
    'Heading 1 (## for Heading 2, up to ###### for Heading 6)': async (name, [key]) => {
      for (const [marks, level] of [[key, 1], [key.repeat(2), 2], [key.repeat(6), 6]]) {
        await typed(marks + ' Title');
        check(`${marks} and a space: Heading ${level}`, (await html()) === `<h${level}>Title</h${level}>`, await html());
      }
      await typed(key + ' ');
      await page.keyboard.press('Backspace');
      await wait(120);
      check('Backspace straight afterward gives the characters back', (await html()) === '<p># </p>', await html());
    },
    'Block quotation ': async (name, [key]) => {
      await typed(key + ' words');
      check(`${key} and a space: a block quotation`, /^<blockquote><p[^>]*>words<\/p><\/blockquote>$/.test(await html()), await html());
    },
    'Bulleted list ': async (name, keys) => {
      assert.equal(keys.join(), '-,*,+');
      for (const key of keys) {
        await typed(key + ' item');
        check(`${key} and a space: a bulleted list`, /^<ul[^>]*><li>(<p[^>]*>)?item/.test(await html()), await html());
      }
    },
    'Numbered list; another number, as in 27., starts there': async (name, [key]) => {
      await typed(key + ' first');
      check(`${key} and a space: a numbered list`, /^<ol[^>]*><li>(<p[^>]*>)?first/.test(await html()), await html());
      await typed('27. later');
      check('27. and a space: a list that starts at 27', /^<ol[^>]*start="27"[^>]*><li>(<p[^>]*>)?later/.test(await html()), await html());
    },
    'Checklist item; [x] for one already checked': async (name, [key]) => {
      await typed(key + ' task');
      check(`${key} and a space: a checklist item`, /data-type="taskList"/.test(await raw()) && /data-checked="false"/.test(await raw()), await raw());
      await typed('[x] done');
      check('[x] and a space: one already checked', /data-checked="true"/.test(await raw()), await raw());
    },
    'Code block ': async (name, [key]) => {
      await typed(key + ' code');
      check(`${key} and a space: a code block`, /^<pre[^>]*><code[^>]*>code<\/code><\/pre>$/.test(await html()), await html());
    },
    // While typing, at the start of a paragraph with nothing after (1.0.0 lists it)
    'Horizontal line, while Format → Smart Typography is off': async (name, [key]) => {
      await typed(key);
      check(`${key} with Smart Typography on stays three hyphens`, (await html()) === '<p>---</p>', await html());
      await menu('fmt-smart-typography');
      await wait(200);
      check('Format → Smart Typography turns it off', await page.evaluate(() => window.__firstDraft.smartTypographyOn()) === false);
      await typed(key);
      check(`${key} with Smart Typography off: a horizontal line, at the third hyphen`, /^<hr[^>]*><p><\/p>$/.test(await html()), await html());
      await page.keyboard.press('Backspace');
      await wait(120);
      check('Backspace straight afterward gives the hyphens back', (await html()) === '<p>---</p>', await html());
      await menu('fmt-smart-typography');
      await wait(200);
      check('and Smart Typography is on again', await page.evaluate(() => window.__firstDraft.smartTypographyOn()) === true);
    },
    // While typing, around words
    'Bold ': async (name, [sample]) => {
      await typed(sample + ' x');
      check(`${sample}: bold`, (await html()) === '<p><strong>bold</strong> x</p>', await html());
      await typed(sample);
      await page.keyboard.press('Backspace');
      await wait(120);
      check('Backspace straight afterward gives the asterisks back', (await html()) === '<p>' + sample + '</p>', await html());
    },
    'Italic ': async (name, samples) => {
      assert.equal(samples.join(), '*italic*,_italic_');
      for (const sample of samples) {
        await typed(sample + ' x');
        check(`${sample}: italic`, (await html()) === '<p><em>italic</em> x</p>', await html());
      }
    },
    'Inline code ': async (name, [sample]) => {
      await typed(sample + ' x');
      check(`${sample}: inline code`, /^<p><code[^>]*>code<\/code> x<\/p>$/.test(await html()), await html());
    },
    'Strikethrough ': async (name, [sample]) => {
      await typed(sample + ' x');
      check(`${sample}: strikethrough`, (await html()) === '<p><s>struck</s> x</p>', await html());
    },
    'Highlight ': async (name, [sample]) => {
      await typed(sample + ' x');
      check(`${sample}: highlight`, /^<p><mark[^>]*>marked<\/mark> x<\/p>$/.test(await html()), await html());
    },
  };
  // A typing row may share its name with a key row (Bold, Code block): the
  // typing rows are looked up with a space after the name.
  const used = new Set();
  let listed = 0;
  for (const [at, table] of tables.entries()) {
    const typing = at >= 6;
    for (const [name, ...keys] of table.rows) {
      const id = typing && probes[name + ' '] ? name + ' ' : name;
      assert.ok(probes[id], `Help lists “${name}” (${keys.join(', ')}) under ${table.title}, and this file has no check for it`);
      assert.ok(!used.has(id), `“${name}” is listed twice`);
      assert.ok(keys.length > 0 && keys.every(Boolean), `“${name}” has no key`);
      used.add(id);
      listed += keys.length;
      await probes[id](name, keys);
    }
  }
  const unused = Object.keys(probes).filter(id => !used.has(id));
  check('Every row of the shortcuts page was pressed, and nothing is checked that Help does not list', unused.length === 0, unused.join());
  check('That is every one of the ' + listed + ' keys and typed shortcuts on the page', listed >= 70, String(listed));

  // The keys that Help left out on purpose do nothing surprising: the old
  // tooltip promised Ctrl+Shift+S for Strikethrough, which is Save As.
  await setDoc();
  check('Ctrl+Shift+S is Save As, never Strikethrough', await ran('file-save-as', () => page.keyboard.press('Control+Shift+s')) === 1
    && !/<s>/.test(await html()));

  check('No page errors', errors.length === 0, errors.join(' | '));
  console.log(checks + ' Help checks passed.');
} finally {
  await app.evaluate(({ app }) => app.exit(0)).catch(() => {});
}

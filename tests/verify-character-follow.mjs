// 1.0.0: a character style can follow the paragraph it is in. With "Use the
// paragraph's font and size" ticked (a new style starts that way) the style
// adds what it turns on, and the font, the size and whatever it leaves alone
// are the paragraph's. Unticked, it looks the same in every paragraph, as
// every character style did before.
//   1. the Character Styles dialog
//   2. on screen
//   3. ODT, Word, HTML, the clipboard and style files
//   4. the sample style sets, older documents and Inline Code
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { _electron } from 'playwright-core';
import { unzipSync, strFromU8 } from 'fflate';

const dir = mkdtempSync(join(tmpdir(), 'fd-follow-'));
const launch = (...files) => _electron.launch({
  args: [process.env.FD_TEST_ENTRY || '.', '--no-sandbox', '--disable-gpu', ...files],
  env: { ...process.env, FD_PORTABLE_DIR: mkdtempSync(join(tmpdir(), 'fd-follow-profile-')) },
});
const setFile = name => fileURLToPath(new URL('../Styles/' + name + '.1stS', import.meta.url));
let checks = 0;
function check(label, ok, detail = '') {
  assert.ok(ok, label + (detail ? ' — ' + detail : ''));
  console.log('PASS ' + label);
  checks++;
}
const errors = [];
async function ready(page) {
  page.setDefaultTimeout(10000);
  await page.emulateMedia({ colorScheme: null });
  page.on('pageerror', error => errors.push(error.message));
  await page.locator('#toolbar [data-item=heading]').waitFor({ state: 'attached' });
  await page.waitForFunction(() => window.__firstDraft?.sidePanel);
  await page.waitForTimeout(300);
  return page;
}
const TICKED = 'Text in this style takes its font and size from its paragraph, and keeps the paragraph’s bold, italic, underline and color unless the style sets its own.';
const UNTICKED = 'Text in this style looks the same in every paragraph.';
// The three styles of parts 2 and 3. Emphasis follows, and holds a font and
// size (serif, 30 pt) that are ignored while it does. Marker follows and sets a color, a
// background and underline. Keyword is the other kind.
const STYLES = {
  emph: { name: 'Emphasis', kind: 'character', role: 'paragraph', props: { italic: true, fontFamily: 'serif', fontSizePt: 30 }, follow: true },
  marker: { name: 'Marker', kind: 'character', role: 'paragraph', props: { underline: true, color: '#0000aa', background: '#ffee88' }, follow: true },
  keyword: { name: 'Keyword', kind: 'character', role: 'paragraph', props: { bold: true, fontFamily: 'monospace', fontSizePt: 10 } },
};
const span = (id, text) => '<span data-type="fd-c-' + id + '">' + text + '</span>';
const direct = props => 'fd-f-' + encodeURIComponent(JSON.stringify(props));
const SAMPLE = '<h1>Heading ' + span('emph', 'emphasis') + ', ' + span('marker', 'marker') + ', ' + span('keyword', 'keyword') + '</h1>'
  + '<p>Body ' + span('emph', 'emphasis') + ', ' + span('marker', 'marker') + ', ' + span('keyword', 'keyword') + ' and <strong>' + span('emph', 'bold emphasis') + '</strong></p>'
  + '<p data-type="' + direct({ fontFamily: 'Times New Roman', fontSizePt: 18, color: '#aa0000', underline: true }) + '">Serif ' + span('emph', 'emphasis') + ', ' + span('marker', 'marker') + ', ' + span('keyword', 'keyword') + '</p>'
  + '<blockquote><p>Quoted ' + span('emph', 'emphasis') + '</p></blockquote><ul><li><p>Item ' + span('emph', 'emphasis') + '</p></li></ul>';
// How every run in a character style is drawn, in document order.
const looks = page => page.evaluate(() => [...document.querySelectorAll('#editor .ProseMirror [data-type^="fd-c-"]')].map(node => {
  const style = getComputedStyle(node);
  return [node.textContent, style.fontFamily.split(',')[0].replace(/"/g, ''), style.fontSize, style.fontWeight, style.fontStyle, style.color, style.backgroundColor, style.textDecorationLine].join(' ');
}));
const characterStyles = page => page.evaluate(() => Object.fromEntries(Object.entries(window.__firstDraft.styles.getManifest().styles).filter(([, style]) => style.kind === 'character')));

let app = await launch();
const stop = () => app.evaluate(({ app }) => app.exit(0)).catch(() => {});
try {
  const page = await ready(await app.firstWindow());
  const wait = ms => page.waitForTimeout(ms);
  const menuOf = async (target, id) => {
    const handle = await app.browserWindow(target), wid = await handle.evaluate(w => w.id);
    await handle.dispose();
    await app.evaluate(({ BrowserWindow, Menu }, [wid, id]) => { const win = BrowserWindow.fromId(wid); win.focus(); Menu.getApplicationMenu().getMenuItemById(id).click({}, win); }, [wid, id]);
  };
  const menu = id => menuOf(page, id);
  const raw = () => page.evaluate(() => window.__firstDraft.editor.getHTML());
  async function setDoc(content, from = 1, to = from) {
    await page.evaluate(([content, from, to]) => {
      const ed = window.__firstDraft.editor;
      ed.setHTML(content, { resetHistory: true });
      ed.commands.select(from, to);
      ed.focus();
    }, [content, from, to]);
    await wait(80);
  }
  const manifest = () => page.evaluate(() => window.__firstDraft.styles.getManifest());
  const useStyles = styles => page.evaluate(styles => {
    const fd = window.__firstDraft; fd.styles.resetManifest();
    const next = structuredClone(fd.styles.getManifest());
    Object.assign(next.styles, styles);
    fd.styles.importStyles(JSON.stringify(next));
  }, styles).then(() => wait(150));
  const native = async (target, action) => {
    const handle = await app.browserWindow(target);
    await handle.evaluate((win, action) => { win.focus(); win.webContents[action](); }, action);
    await handle.dispose();
    await target.waitForTimeout(250);
  };
  const saveAs = async (id, name) => {
    const file = join(dir, name);
    await app.evaluate(({ dialog }, file) => { dialog.showSaveDialog = async () => ({ filePath: file, canceled: false }); }, file);
    await menu(id);
    for (let i = 0; i < 100 && !existsSync(file); i++) await wait(90);
    await wait(300);
    return file;
  };
  const dialog = page.locator('#fd-styles-overlay');
  const box = dialog.locator('[data-field=follow]');
  const fieldsOf = on => on.locator('#fd-styles-overlay').evaluate(d => {
    const q = selector => d.querySelector(selector);
    const font = q('[data-field=fontFamily]'), size = q('[data-field=fontSizePt]');
    return {
      box: q('[data-field=follow]') ? q('[data-field=follow]').checked : null, hint: q('.fd-style-hint')?.textContent ?? null,
      font: [font.value, font.selectedOptions[0]?.text, font.disabled, font.options.length].join('|'), size: [size.value, size.placeholder, size.disabled].join('|'),
      toggles: ['bold', 'italic', 'underline'].map(key => q('[data-field=' + key + ']').checked).join(),
      colors: [...d.querySelectorAll('.fd-color-trigger')].map(button => button.getAttribute('aria-label')).join(' / '),
    };
  });
  const fields = () => fieldsOf(page);
  const clearButtons = () => dialog.locator('.stilo-color-picker__actions button').evaluateAll(buttons => buttons.filter(button => !button.hidden).map(button => button.textContent).join());

  // ====================================================== 1. the dialog ==
  await menu('styles-character');
  await dialog.waitFor();
  check('A new document has no character style', /Choose New to create your first character style/.test(await dialog.locator('#fd-style-form').innerText()) && await box.count() === 0);
  await dialog.locator('#fd-style-new').click();
  await wait(150);
  let now = await fields();
  check('A new character style has “Use the paragraph’s font and size” ticked', now.box === true && await dialog.getByLabel('Use the paragraph’s font and size').isChecked(), JSON.stringify(now));
  check('and says what that means', now.hint === TICKED, now.hint);
  check('Font and Size read “Paragraph’s” and cannot be changed', now.font === '|Paragraph’s|true|1' && now.size === '|Paragraph’s|true', JSON.stringify(now));
  check('Nothing is turned on yet, the text color is the paragraph’s and there is no background',
    now.toggles === 'false,false,false' && now.colors === 'Text color, Paragraph’s / Background, None', JSON.stringify(now));
  check('The box sits in Typography, above Font', await dialog.evaluate(d => {
    const group = d.querySelector('[data-field=follow]').closest('fieldset'), font = d.querySelector('[data-field=fontFamily]');
    return group.querySelector('legend').textContent === 'Typography' && group.contains(font)
      && d.querySelector('[data-field=follow]').getBoundingClientRect().bottom <= font.getBoundingClientRect().top
      && d.querySelector('.fd-style-hint').getBoundingClientRect().bottom <= font.getBoundingClientRect().top;
  }));
  await dialog.locator('.fd-color-trigger[data-field=color]').click();
  check('The text color can be cleared one way, back to the paragraph’s', await clearButtons() === 'Paragraph’s', await clearButtons());
  await dialog.locator('.stilo-color-picker__swatch').nth(8).click();
  check('A color chosen there is the style’s own', !/Paragraph’s/.test(await dialog.locator('.fd-color-trigger[data-field=color]').getAttribute('aria-label')));
  await dialog.locator('.fd-color-trigger[data-field=color]').click();
  await dialog.locator('.stilo-color-picker__default').click();
  check('“Paragraph’s” gives it up again', await dialog.locator('.fd-color-trigger[data-field=color]').getAttribute('aria-label') === 'Text color, Paragraph’s');
  await dialog.locator('.fd-color-trigger[data-field=background]').click();
  check('and a background one way, to None', await clearButtons() === 'None', await clearButtons());
  await page.keyboard.press('Escape');
  await dialog.locator('#fd-style-name').fill('Emphasis');
  await dialog.locator('[data-field=italic]').check();
  await dialog.locator('#fd-styles-ok').click();
  await dialog.waitFor({ state: 'hidden' });
  let saved = Object.values(await characterStyles(page));
  check('The style is saved as what it turns on, marked as following its paragraph',
    JSON.stringify(saved) === JSON.stringify([{ name: 'Emphasis', kind: 'character', role: 'paragraph', props: { italic: true }, follow: true }]), JSON.stringify(saved));

  await menu('styles-character');
  await dialog.waitFor();
  check('It opens ticked', (await fields()).box === true);
  await box.uncheck();
  await wait(150);
  now = await fields();
  check('Unticked, Font and Size can be set, and an empty one is the built-in Default',
    now.box === false && now.font.startsWith('|Default|false|') && Number(now.font.split('|')[3]) > 1 && now.size === '|Default (12)|false', JSON.stringify(now));
  check('The hint says the style looks the same everywhere, and the text color is Default', now.hint === UNTICKED && now.colors === 'Text color, Default / Background, None', JSON.stringify(now));
  check('What the style turned on stays on, and the keyboard stays on the box',
    now.toggles === 'false,true,false' && await page.evaluate(() => document.activeElement?.dataset.field) === 'follow', JSON.stringify(now));
  await dialog.locator('.fd-color-trigger[data-field=color]').click();
  check('Unticked, a color can be None or Default as before', await clearButtons() === 'None,Default', await clearButtons());
  await page.keyboard.press('Escape');
  await dialog.locator('[data-field=fontFamily]').selectOption('serif');
  await dialog.locator('[data-field=fontSizePt]').fill('30');
  await box.check();
  await wait(150);
  now = await fields();
  check('Ticked again, Font and Size read “Paragraph’s” once more', now.font === '|Paragraph’s|true|1' && now.size === '|Paragraph’s|true' && now.hint === TICKED, JSON.stringify(now));
  await box.uncheck();
  await wait(150);
  now = await fields();
  check('and the font and size the style had come back when the box is unticked', now.font.startsWith('serif|serif|false|') && now.size.startsWith('30|'), JSON.stringify(now));
  await box.check();
  await dialog.locator('#fd-styles-ok').click();
  await dialog.waitFor({ state: 'hidden' });
  saved = Object.values(await characterStyles(page));
  check('They are kept with the style while it follows',
    JSON.stringify(saved) === JSON.stringify([{ name: 'Emphasis', kind: 'character', role: 'paragraph', props: { italic: true, fontFamily: 'serif', fontSizePt: 30 }, follow: true }]), JSON.stringify(saved));

  await useStyles({ keyword: STYLES.keyword });
  await menu('styles-character');
  await dialog.waitFor();
  now = await fields();
  check('A character style made before 1.0.0 opens unticked, with its own font and size',
    now.box === false && now.font.startsWith('monospace|monospace|false|') && now.size.startsWith('10|') && now.hint === UNTICKED, JSON.stringify(now));
  await dialog.locator('#fd-styles-cancel').click();
  await menu('styles-manage');
  await dialog.waitFor();
  check('Paragraph Styles has no such box', await box.count() === 0 && await dialog.locator('.fd-style-hint').count() === 0
    && await dialog.locator('[data-field=fontFamily]').isEnabled());
  await dialog.locator('#fd-styles-cancel').click();
  await page.evaluate(() => window.__firstDraft.sidePanel.open('control', { focus: false }));
  await wait(350);
  await page.locator('#fd-control [data-new=character]').click();
  await dialog.waitFor();
  check('New… in the Control Panel starts a character style the same way', (await fields()).box === true && await dialog.locator('#fd-style-name').inputValue() === 'New character style');
  await dialog.locator('#fd-styles-cancel').click();
  await page.evaluate(() => window.__firstDraft.sidePanel.close());
  await wait(250);

  // ======================================================= 2. on screen ==
  await useStyles(STYLES);
  await setDoc(SAMPLE, 2);
  await wait(300);
  const ink = await page.evaluate(() => getComputedStyle(document.querySelector('#editor .ProseMirror > p')).color);
  const drawn = await looks(page);
  const [h1Emph, h1Marker, h1Keyword, pEmph, pMarker, pKeyword, strongEmph, serifEmph, serifMarker, serifKeyword, quoteEmph, itemEmph] = drawn;
  const transparent = 'rgba(0, 0, 0, 0)';
  check('An italic style that follows is bold italic at the heading’s size in a heading', h1Emph === `emphasis system-ui 32px 700 italic ${ink} ${transparent} none`, h1Emph);
  check('and plain italic at the body’s size in Body Text', pEmph === `emphasis system-ui 16px 400 italic ${ink} ${transparent} none`, pEmph);
  check('In a Times New Roman, red, underlined paragraph it is Times New Roman, red and underlined as well', serifEmph === `emphasis Times New Roman 24px 400 italic rgb(170, 0, 0) ${transparent} underline`, serifEmph);
  check('The font and size it holds are not used while it follows', drawn.filter(look => look.includes('emphasis')).every(look => !/ 40px /.test(look)) && !/emphasis serif/.test(pEmph));
  check('In a quotation and a list item it follows those paragraphs', quoteEmph === pEmph && itemEmph === pEmph, [quoteEmph, itemEmph].join(' | '));
  check('Bold from the toolbar on top of it makes bold italic', strongEmph === `bold emphasis system-ui 16px 700 italic ${ink} ${transparent} none`, strongEmph);
  check('A style that follows and sets a color, a background and underline keeps those everywhere',
    h1Marker === 'marker system-ui 32px 700 normal rgb(0, 0, 170) rgb(255, 238, 136) underline' && pMarker === 'marker system-ui 16px 400 normal rgb(0, 0, 170) rgb(255, 238, 136) underline'
      && serifMarker === 'marker Times New Roman 24px 400 normal rgb(0, 0, 170) rgb(255, 238, 136) underline', [h1Marker, pMarker, serifMarker].join(' | '));
  const constant = `keyword Consolas 13.3333px 700 normal ${ink} ${transparent} none`;
  check('A style with the box unticked looks the same in a heading, in Body Text and in the Times New Roman paragraph',
    h1Keyword === constant && pKeyword === constant && serifKeyword === constant, [h1Keyword, pKeyword, serifKeyword].join(' | '));
  const underlines = await page.evaluate(() => {
    const serif = [...document.querySelectorAll('#editor .ProseMirror > p')][1];
    return { paragraph: getComputedStyle(serif).textDecorationLine, words: getComputedStyle(serif.querySelector('.fd-paragraph-run')).textDecorationLine };
  });
  check('The underlined paragraph’s own words are still underlined around them', underlines.words === 'underline', JSON.stringify(underlines));

  // The Style menus draw a name in the style's font only when it has one of its own.
  const nameFonts = async () => {
    await page.locator('#toolbar [data-item=heading]').click();
    const fonts = await page.locator('.stilo-dropdown__menu:not([hidden])').evaluate(menu => Object.fromEntries(['paragraph', 'emph', 'keyword']
      .map(id => { const option = menu.querySelector('[data-option=' + id + ']'); return [id, getComputedStyle(option.querySelector('.stilo-dropdown__label') || option).fontFamily]; })));
    await page.keyboard.press('Escape');
    return fonts;
  };
  let names = await nameFonts();
  check('The Style menu draws Keyword in its own font, and Emphasis, which has none of its own, like Body Text',
    /Consolas|monospace/.test(names.keyword) && names.emph === names.paragraph, JSON.stringify(names));

  // Untick the box and the same words take the style's own font and size.
  await useStyles({ ...STYLES, emph: { ...STYLES.emph, follow: undefined } });
  await wait(200);
  const fixed = await looks(page);
  const own = `serif 40px 400 italic ${ink} ${transparent} none`;
  check('With the box unticked the style is serif at 30 pt, regular weight, in the default color, without underline, in every paragraph',
    [fixed[0], fixed[3], fixed[7], fixed[10], fixed[11]].every(look => look === 'emphasis ' + own), fixed.join(' | '));
  names = await nameFonts();
  check('and the Style menu draws its name in that font', /serif/.test(names.emph) && names.emph !== names.paragraph, JSON.stringify(names));
  await useStyles(STYLES);
  await wait(200);
  check('Ticked again, it follows again', JSON.stringify(await looks(page)) === JSON.stringify(drawn));
  // Chosen from the menu and typed.
  await setDoc('<h2>Title</h2><p>Words</p>', 6);
  await page.locator('#toolbar [data-item=heading]').click();
  await page.locator('.stilo-dropdown__menu:not([hidden]) [data-option=emph]').click();
  await wait(250);
  await page.keyboard.type(' more', { delay: 40 });
  await wait(150);
  check('Chosen from the Style menu, the style is typed at the heading’s size and weight',
    await raw() === '<h2>Title' + span('emph', ' more') + '</h2><p>Words</p>' && (await looks(page))[0] === ` more system-ui 25.6px 700 italic ${ink} ${transparent} none`, await raw());

  // ============================= 3. ODT, Word, HTML, clipboard, files ==
  await setDoc(SAMPLE, 2);
  await wait(300);
  const odt = await saveAs('file-save-as', 'follow.odt');
  const zip = unzipSync(new Uint8Array(readFileSync(odt)));
  const odfStyles = strFromU8(zip['styles.xml']), odfContent = strFromU8(zip['content.xml']);
  const odfStyle = id => odfStyles.match(new RegExp('<style:style style:name="FD_' + id + '"[^>]*>.*?</style:style>'))?.[0] || '';
  check('In the ODT, Emphasis is a character style that sets italic and nothing else',
    odfStyle('emph') === '<style:style style:name="FD_emph" style:family="text" style:display-name="Emphasis"><style:text-properties fo:font-style="italic" style:font-style-asian="italic" style:font-style-complex="italic"/></style:style>',
    odfStyle('emph'));
  check('Marker sets its underline, color and background and nothing else',
    odfStyle('marker') === '<style:style style:name="FD_marker" style:family="text" style:display-name="Marker"><style:text-properties style:text-underline-style="solid" fo:color="#0000aa" fo:background-color="#ffee88"/></style:style>',
    odfStyle('marker'));
  check('Keyword, with the box unticked, is written in full',
    /style:font-name="Consolas"/.test(odfStyle('keyword')) && /fo:font-size="10pt"/.test(odfStyle('keyword')) && /fo:font-weight="bold"/.test(odfStyle('keyword'))
      && /fo:font-style="normal"/.test(odfStyle('keyword')) && /style:text-underline-style="none"/.test(odfStyle('keyword')), odfStyle('keyword'));
  check('The heading’s run names the style and repeats none of the heading’s formatting',
    odfContent.includes('<text:h text:style-name="FD_h1" text:outline-level="1">Heading<text:s/><text:span text:style-name="FD_emph">emphasis</text:span>'), odfContent.slice(0, 1500));
  const docx = await saveAs('file-export-docx', 'follow.docx');
  const wordStyles = strFromU8(unzipSync(new Uint8Array(readFileSync(docx)))['word/styles.xml']);
  const wordStyle = name => wordStyles.match(new RegExp('<w:style w:type="character"[^>]*>(?:(?!</w:style>).)*<w:name w:val="' + name + '"/>.*?</w:style>'))?.[0] || '';
  check('In the Word file, Emphasis sets italic only', /<w:rPr><w:i\/><w:iCs\/><\/w:rPr>/.test(wordStyle('Emphasis')), wordStyle('Emphasis'));
  check('Marker sets its color, underline and shading only', /<w:rPr><w:color w:val="0000AA"\/><w:u w:val="single"\/><w:shd [^>]*w:fill="FFEE88"[^>]*\/><\/w:rPr>/.test(wordStyle('Marker')), wordStyle('Marker'));
  check('and Keyword carries its font and size', /w:ascii="Consolas"/.test(wordStyle('Keyword')) && /<w:sz w:val="20"\/>/.test(wordStyle('Keyword')), wordStyle('Keyword'));
  const htmlFile = await saveAs('file-export-html', 'follow.html');
  const html = readFileSync(htmlFile, 'utf8');
  check('The HTML export gives Emphasis italic and the paragraph’s underline, and no font or size',
    html.includes('.stilo-content [data-type~="fd-c-emph"] { font-style: italic; text-decoration-line: var(--fd-run-decoration, none) }'));
  check('and records that the style follows', /"emph":\{"name":"Emphasis","kind":"character","role":"paragraph","props":\{[^}]*\},"follow":true\}/.test(html));

  // Copy the heading into a new document: the style arrives following.
  await page.evaluate(() => { const ed = window.__firstDraft.editor; ed.commands.select(1, 40); ed.focus(); });
  await native(page, 'copy');
  const opening = app.waitForEvent('window');
  await menu('file-new');
  const second = await ready(await opening);
  await second.evaluate(() => window.__firstDraft.editor.focus());
  await native(second, 'paste');
  await second.waitForTimeout(300);
  const carried = await characterStyles(second);
  check('Copied into another document, the styles arrive as they were, following or not',
    JSON.stringify(carried.emph) === JSON.stringify(STYLES.emph) && JSON.stringify(carried.marker) === JSON.stringify(STYLES.marker)
      && JSON.stringify(carried.keyword) === JSON.stringify(STYLES.keyword), JSON.stringify(carried));
  check('and the pasted words are drawn the same', JSON.stringify((await looks(second)).slice(0, 3)) === JSON.stringify(drawn.slice(0, 3)), (await looks(second)).join(' | '));
  // A style file: Save As… writes the flag, Load… reads it.
  await menuOf(second, 'styles-character');
  const secondDialog = second.locator('#fd-styles-overlay');
  await secondDialog.waitFor();
  const sheet = join(dir, 'mine.1stS');
  await app.evaluate(({ dialog }, file) => { dialog.showSaveDialog = async () => ({ filePath: file, canceled: false }); }, sheet);
  await secondDialog.locator('#fd-styles-save').click();
  await secondDialog.locator('#fd-styles-io-status').filter({ hasText: 'Saved' }).waitFor();
  const written = JSON.parse(readFileSync(sheet, 'utf8'));
  check('Save As… writes a style file that says which styles follow',
    written.styles.emph.follow === true && written.styles.marker.follow === true && !('follow' in written.styles.keyword) && written.version === 3, JSON.stringify(written.styles.emph));
  await app.evaluate(({ dialog }, file) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] }); }, setFile('Academic'));
  await secondDialog.locator('#fd-styles-load').click();
  await secondDialog.locator('#fd-styles-io-status').filter({ hasText: 'Loaded' }).waitFor();
  const loaded = await fieldsOf(second);
  check('Load… of the Academic set shows Inline Heading ticked',
    await secondDialog.locator('#fd-style-name').inputValue() === 'Inline Heading' && loaded.box === true && loaded.font === '|Paragraph’s|true|1' && loaded.toggles === 'true,false,false', JSON.stringify(loaded));
  await secondDialog.locator('#fd-styles-cancel').click();

  // Word toggles bold and italic: set by a paragraph's style and again by a
  // character style, they cancel, and a character style cannot turn off what
  // the paragraph's style turns on. The export says outright on the run what
  // the screen shows, wherever Word would differ.
  const character = (name, props, follow) => ({ name, kind: 'character', role: 'paragraph', props, ...(follow ? { follow: true } : {}) });
  await useStyles({
    fb: character('FollowBold', { bold: true }, true), fi: character('FollowItalic', { italic: true }, true),
    cb: character('ConstBold', { bold: true }), ci: character('ConstItalic', { italic: true }),
    slanted: { name: 'Slanted', kind: 'paragraph', role: 'paragraph', props: { fontSizePt: 12, italic: true, spaceAfterEm: 0.6 } },
  });
  const four = span('fb', 'FollowBold') + ' ' + span('fi', 'FollowItalic') + ' ' + span('cb', 'ConstBold') + ' ' + span('ci', 'ConstItalic');
  await setDoc('<h2>Heading: ' + four + '</h2><p>Body: ' + four + '</p><p data-type="fd-p-slanted">Slanted: ' + four + '</p>', 2);
  await wait(300);
  const onScreen = await page.evaluate(() => [...document.querySelectorAll('#editor .ProseMirror [data-type^="fd-c-"]')].map(node => {
    const style = getComputedStyle(node);
    return (style.fontWeight === '700' ? 'B' : '-') + (style.fontStyle === 'italic' ? 'I' : '-');
  }).join());
  check('On screen: in a bold heading, in Body Text and in an italic paragraph, each style is bold or italic as it should be',
    onScreen === 'B-,BI,B-,-I,' + 'B-,-I,B-,-I,' + 'BI,-I,B-,-I', onScreen);
  const toggles = strFromU8(unzipSync(new Uint8Array(readFileSync(await saveAs('file-export-docx', 'toggles.docx'))))['word/document.xml']);
  const onRuns = [...toggles.matchAll(/<w:r>(?:(?!<\/w:r>).)*<w:rStyle w:val="FDChar\d+"\/>((?:(?!<\/w:rPr>).)*)<\/w:rPr><w:t[^>]*>([^<]*)<\/w:t><\/w:r>/g)]
    .map(([, own]) => (/<w:b\/>/.test(own) ? 'b' : /<w:b w:val="false"\/>/.test(own) ? 'b0' : '') + (/<w:i\/>/.test(own) ? 'i' : /<w:i w:val="false"\/>/.test(own) ? 'i0' : '')).join();
  // What Word shows: the paragraph style's bold (or italic) toggled by the
  // character style's, unless the run itself says.
  const inWord = (styled, runs) => runs.split(',').map((own, at) => {
    const style = [{ b: true }, { i: true }, { b: true }, { i: true }][at % 4];
    const value = key => own.includes(key + '0') ? false : own.includes(key) ? true : !!styled[key] !== !!style[key];
    return (value('b') ? 'B' : '-') + (value('i') ? 'I' : '-');
  });
  const perParagraph = onRuns.split(',');
  const shownInWord = [...inWord({ b: true }, perParagraph.slice(0, 4).join()), ...inWord({}, perParagraph.slice(4, 8).join()), ...inWord({ i: true }, perParagraph.slice(8).join())].join();
  check('The Word file comes out the same: bold stays bold in the bold heading, italic stays italic in the italic paragraph',
    perParagraph.length === 12 && shownInWord === onScreen, onRuns + ' → ' + shownInWord);
  check('It says so on a run only where Word would differ: nothing is added in Body Text',
    onRuns === 'b,,b,b0,' + ',,,,' + ',i,i0,i', onRuns);
  await stop();

  // The ODT comes back with the styles as they were and nothing added to the runs.
  app = await launch(odt);
  const again = await ready(await app.firstWindow());
  await again.waitForFunction(file => window.__firstDraft?.state?.path === file, odt);
  await again.waitForTimeout(400);
  const reopened = await characterStyles(again);
  check('Reopened, the ODT has the three styles exactly as saved, the kept font and size included', JSON.stringify(reopened) === JSON.stringify(STYLES), JSON.stringify(reopened));
  const body = await again.evaluate(() => window.__firstDraft.editor.getHTML());
  check('Its runs name their style and carry no formatting of their own',
    body.startsWith('<h1 data-type="fd-p-h1">Heading ' + span('emph', 'emphasis') + ', ' + span('marker', 'marker') + ', ' + span('keyword', 'keyword') + '</h1><p>Body ' + span('emph', 'emphasis') + ', ')
      && (body.match(/fd-f-/g) || []).length === 2, body);
  check('and everything is drawn as before', JSON.stringify(await looks(again)) === JSON.stringify(drawn), (await looks(again)).join(' | '));
  await stop();
  app = await launch(htmlFile);
  const fromHtml = await ready(await app.firstWindow());
  await fromHtml.waitForFunction(file => window.__firstDraft?.state?.importedFrom === file || window.__firstDraft?.state?.path === file, htmlFile);
  await fromHtml.waitForTimeout(400);
  check('The HTML export opens with the styles as saved, drawn as before',
    JSON.stringify(await characterStyles(fromHtml)) === JSON.stringify(STYLES) && JSON.stringify(await looks(fromHtml)) === JSON.stringify(drawn), (await looks(fromHtml)).join(' | '));
  await stop();

  // ================ 4. the sample sets, older documents, Inline Code ==
  const sets = Object.fromEntries(['Academic', 'Blog', 'Typewriter'].map(name => [name, readFileSync(setFile(name), 'utf8')]));
  const parsed = Object.fromEntries(Object.entries(sets).map(([name, text]) => [name, JSON.parse(text)]));
  const characters = set => Object.entries(set.styles).filter(([, style]) => style.kind === 'character').map(([id, style]) => id + (style.follow === true ? ' follows' : '')).join();
  check('In the sample sets, Academic’s Inline Heading and Typewriter’s Underlined Emphasis follow their paragraph; Blog has no character style',
    characters(parsed.Academic) === 'inlineHeading follows' && characters(parsed.Typewriter) === 'underlinedEmphasis follows' && characters(parsed.Blog) === '');
  check('Each sample file is exactly what Save As… would write', Object.entries(sets).every(([name, text]) => JSON.stringify(parsed[name], null, 2) === text));
  app = await launch();
  const sample = await ready(await app.firstWindow());
  const show = async (json, content) => {
    await sample.evaluate(json => window.__firstDraft.styles.importStyles(json), json);
    await sample.evaluate(content => { const ed = window.__firstDraft.editor; ed.setHTML(content, { resetHistory: true }); ed.focus(); }, content);
    await sample.waitForTimeout(250);
    return looks(sample);
  };
  const paragraphLook = (target, selector) => target.evaluate(selector => { const style = getComputedStyle(document.querySelector('#editor .ProseMirror ' + selector)); return [style.fontFamily.split(',')[0], style.fontSize].join(' '); }, selector);
  let shownAs = await show(sets.Academic, '<h1>Heading ' + span('inlineHeading', 'label') + '</h1><p>Body ' + span('inlineHeading', 'label') + '</p>');
  check('Inline Heading is the heading’s font and size in a heading and the body’s in Body Text, bold on gray in both',
    shownAs[0].startsWith('label ' + await paragraphLook(sample, 'h1') + ' 700 ') && shownAs[1].startsWith('label ' + await paragraphLook(sample, 'p') + ' 700 ')
      && shownAs.every(look => look.includes('rgb(226, 226, 226)')) && await paragraphLook(sample, 'h1') !== await paragraphLook(sample, 'p'), shownAs.join(' | '));
  shownAs = await show(sets.Typewriter, '<h1>Heading ' + span('underlinedEmphasis', 'stress') + '</h1><p>Body ' + span('underlinedEmphasis', 'stress') + '</p>');
  check('Underlined Emphasis is underlined at the size of the paragraph it is in',
    shownAs[0].startsWith('stress ' + await paragraphLook(sample, 'h1') + ' ') && shownAs[1].startsWith('stress ' + await paragraphLook(sample, 'p') + ' ')
      && shownAs.every(look => look.endsWith(' underline')) && await paragraphLook(sample, 'h1') !== await paragraphLook(sample, 'p'), shownAs.join(' | '));
  // A document saved before 1.0.0: its character style says nothing about following.
  const before = await sample.evaluate(() => { const fd = window.__firstDraft; fd.styles.resetManifest(); return structuredClone(fd.styles.getManifest()); });
  before.styles.term = { name: 'Term', kind: 'character', role: 'paragraph', props: { italic: true } };
  await sample.evaluate(([json, content]) => window.__firstDraft.loadFileText('<!DOCTYPE html><html><head><script type="application/json" id="firstdraft-style-manifest">'
    + json + '</script></head><body><main class="stilo-content">' + content + '</main></body></html>', null), [JSON.stringify(before), '<h1>Heading ' + span('term', 'term') + '</h1><p>Body</p>']);
  await sample.waitForTimeout(400);
  const olderStyle = (await characterStyles(sample)).term;
  check('A character style in a document saved before 1.0.0 is not made to follow', olderStyle && !('follow' in olderStyle), JSON.stringify(olderStyle));
  check('and is drawn as it was: 12 pt, regular weight, in a 24 pt bold heading', (await looks(sample))[0].startsWith('term system-ui 16px 400 italic '), (await looks(sample)).join(' | '));
  // Inline Code keeps to itself.
  await sample.evaluate(() => {
    const fd = window.__firstDraft; fd.styles.resetManifest();
    const next = structuredClone(fd.styles.getManifest());
    next.styles.inlineCode = { name: 'Inline Code', kind: 'character', role: 'inlineCode', props: { fontFamily: 'Consolas, monospace', fontSizePt: 11, background: '#f1f3f5' }, follow: true };
    next.defaults.inlineCode = 'inlineCode';
    fd.styles.importStyles(JSON.stringify(next));
  });
  check('Inline Code cannot be made to follow, even by a file that says so', !('follow' in (await characterStyles(sample)).inlineCode));
  await stop();
  const markdown = join(dir, 'code.md');
  writeFileSync(markdown, '# Title with `code`\n\nBody with `code` too.\n');
  app = await launch(markdown);
  const coded = await ready(await app.firstWindow());
  await coded.waitForFunction(file => window.__firstDraft?.state?.importedFrom === file, markdown);
  await coded.waitForTimeout(400);
  const codes = await coded.evaluate(() => [...document.querySelectorAll('#editor .ProseMirror :not(pre) > code')].map(node => { const style = getComputedStyle(node); return [style.fontFamily.split(',')[0], style.fontSize, style.fontWeight].join(' '); }));
  check('Inline code from a Markdown file looks the same in a heading and in Body Text', codes.length === 2 && codes[0] === codes[1] && codes[0] === 'Consolas 14.6667px 400', codes.join(' | '));
  await menuOf(coded, 'styles-character');
  const codedDialog = coded.locator('#fd-styles-overlay');
  await codedDialog.waitFor();
  const inline = await fieldsOf(coded);
  check('Its Inline Code style has no box, and its Font and Size are its own',
    await codedDialog.locator('#fd-style-name').inputValue() === 'Inline Code' && inline.box === null && inline.hint === null && inline.font.startsWith('Consolas, monospace|') && inline.size.startsWith('11|'), JSON.stringify(inline));
  await codedDialog.locator('#fd-style-new').click();
  await coded.waitForTimeout(150);
  check('A new style beside it has the box, ticked', (await fieldsOf(coded)).box === true);
  await codedDialog.locator('#fd-styles-cancel').click();

  check('No page errors', errors.length === 0, errors.join(' | '));
} finally { await stop(); }
console.log(checks + ' character style checks passed.');

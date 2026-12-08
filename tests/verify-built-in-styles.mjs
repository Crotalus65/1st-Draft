// 1.0.0: the styles a new document starts with. Heading 1 to 3 joined Body
// Text in 3.11.0; Heading 4, Block Quote and Code Block join them here.
//   1. what a new document has, and where it is offered
//   2. the three look as a heading, a quotation and a code block with no
//      style have always looked, in the theme's colors
//   3. Block Quote in use, and the ways out of a quotation
//   4. Code Block and Heading 4 in use
//   5. Markdown, ODT, Word and HTML
//   6. quotation styles of other style sets, and documents without the styles
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { _electron } from 'playwright-core';
import { unzipSync, strFromU8 } from 'fflate';

const dir = mkdtempSync(join(tmpdir(), 'fd-built-in-'));
const launch = (...files) => _electron.launch({
  args: [process.env.FD_TEST_ENTRY || '.', '--no-sandbox', '--disable-gpu', ...files],
  env: { ...process.env, FD_PORTABLE_DIR: mkdtempSync(join(tmpdir(), 'fd-built-in-profile-')) },
});
const sampleSet = name => readFileSync(fileURLToPath(new URL('../Styles/' + name + '.1stS', import.meta.url)), 'utf8');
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
const SEVEN = 'Body Text|Heading 1|Heading 2|Heading 3|Heading 4|Block Quote|Code Block';
const styleNames = page => page.evaluate(() => Object.values(window.__firstDraft.styles.getManifest().styles)
  .map(style => style.name + (style.kind === 'character' ? ' (character)' : '')).join('|'));

let app = await launch();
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
  const press = async key => { await page.keyboard.press(key); await wait(150); };
  const styleBox = () => page.locator('#toolbar [data-item=heading] .stilo-dropdown__value').textContent();
  async function chooseStyle(option) {
    await page.locator('#toolbar [data-item=heading]').click();
    await page.locator('.stilo-dropdown__menu:not([hidden]) [data-option=' + option + ']').click();
    await wait(150);
  }
  const panel = view => page.evaluate(view => window.__firstDraft.sidePanel.open(view, { focus: false }), view).then(() => wait(350));
  const builtIns = () => page.evaluate(() => { const fd = window.__firstDraft; fd.styles.resetManifest(); fd.styles.applyStyles(); fd.rebuildToolbar(); });
  const useStyles = json => page.evaluate(json => window.__firstDraft.styles.importStyles(json), json).then(() => wait(150));
  // Change properties of one style of the document, as the Styles dialog would.
  const restyle = (id, props) => page.evaluate(([id, props]) => {
    const fd = window.__firstDraft, manifest = structuredClone(fd.styles.getManifest());
    Object.assign(manifest.styles[id].props, props);
    fd.styles.importStyles(JSON.stringify(manifest));
  }, [id, props]).then(() => wait(150));
  // A color from the theme, as the browser computes it.
  const themeColor = name => page.evaluate(name => {
    const probe = document.createElement('span');
    probe.style.color = 'var(' + name + ')';
    document.body.append(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  }, name);
  const saveAs = async (id, name) => {
    const file = join(dir, name);
    await app.evaluate(({ dialog }, file) => { dialog.showSaveDialog = async () => ({ filePath: file, canceled: false }); }, file);
    await menu(id);
    for (let i = 0; i < 100 && !existsSync(file); i++) await wait(90);
    await wait(300);
    return file;
  };

  // ============================================ 1. a new document ==
  const manifest = await page.evaluate(() => window.__firstDraft.styles.getManifest());
  check('A new document has seven styles: Body Text, Heading 1 to 4, Block Quote and Code Block',
    Object.keys(manifest.styles).join() === 'body,h1,h2,h3,h4,quote,codeBlock'
      && Object.values(manifest.styles).map(style => style.name).join('|') === SEVEN, JSON.stringify(manifest.styles));
  check('Each has its role, and is the default for it',
    Object.values(manifest.styles).map(style => style.role).join() === 'paragraph,h1,h2,h3,h4,quote,codeBlock'
      && JSON.stringify(manifest.defaults) === JSON.stringify({ h1: 'h1', h2: 'h2', h3: 'h3', h4: 'h4', quote: 'quote', codeBlock: 'codeBlock' }),
    JSON.stringify(manifest.defaults));
  check('They are paragraph styles, and there is no character style', Object.values(manifest.styles).every(style => style.kind === 'paragraph'));
  await page.locator('#toolbar [data-item=heading]').click();
  const offered = await page.locator('.stilo-dropdown__menu:not([hidden]) [data-option]').evaluateAll(nodes => nodes.map(node => node.textContent.trim()));
  await page.keyboard.press('Escape');
  check('The toolbar’s Style menu offers the seven, in that order', offered.join('|') === SEVEN + '|Character Styles', offered.join('|'));
  await panel('control');
  await page.locator('#fd-control [data-item=paragraphStyle]').click();
  const inPanel = await page.locator('.stilo-dropdown__menu:not([hidden]) [data-option]').evaluateAll(nodes => nodes.map(node => node.textContent.trim()));
  await page.keyboard.press('Escape');
  check('So does the Control Panel’s paragraph style menu', inPanel.join('|') === SEVEN, inPanel.join('|'));
  await page.evaluate(() => window.__firstDraft.sidePanel.close());
  await wait(250);

  const dialog = page.locator('#fd-styles-overlay');
  const listed = () => dialog.locator('#fd-style-select option').allTextContents();
  await menu('styles-manage');
  await dialog.waitFor();
  check('Paragraph Styles lists them', (await listed()).join('|') === SEVEN);
  const roleOf = async id => {
    await dialog.locator('#fd-style-select').selectOption(id);
    return [await dialog.locator('[data-field="Paragraph role"]').inputValue(), await dialog.locator('[data-field=roleDefault]').isChecked()].join();
  };
  check('Block Quote has the block quotation role, Code Block the code block role and Heading 4 the fourth heading level',
    await roleOf('quote') === 'quote,true' && await roleOf('codeBlock') === 'codeBlock,true' && await roleOf('h4') === 'h4,true');
  await dialog.locator('#fd-style-select').selectOption('codeBlock');
  const shown = await dialog.evaluate(d => Object.fromEntries(['fontFamily', 'fontSizePt', 'lineHeight', 'spaceBeforeEm', 'spaceAfterEm']
    .map(key => [key, d.querySelector('[data-field=' + key + ']').value])));
  check('Code Block is monospace at 11 pt, with a line and a half of spacing',
    shown.fontFamily === 'monospace' && shown.fontSizePt === '11' && shown.lineHeight === '1.5' && shown.spaceBeforeEm === '0.5' && shown.spaceAfterEm === '0.5',
    JSON.stringify(shown));
  check('and its background is a color to change like any other', /#eef1f4/i.test(await dialog.locator('.fd-color-trigger[data-field=background]').innerText()));
  await dialog.locator('#fd-style-select').selectOption('quote');
  check('Block Quote is Body Text with a border color and half an em above',
    /#d1d9e0/i.test(await dialog.locator('.fd-color-trigger[data-field=borderColor]').innerText())
      && await dialog.locator('[data-field=spaceBeforeEm]').inputValue() === '0.5' && await dialog.locator('[data-field=spaceAfterEm]').inputValue() === '0.6'
      && await dialog.locator('[data-field=fontSizePt]').inputValue() === '12' && await dialog.locator('[data-field=fontFamily]').inputValue() === '');
  await dialog.locator('#fd-style-select').selectOption('h4');
  await dialog.locator('#fd-style-delete').click();
  await dialog.locator('#fd-style-select').selectOption('quote');
  await dialog.locator('#fd-style-delete').click();
  check('A built-in style can be deleted like any other', (await listed()).join('|') === 'Body Text|Heading 1|Heading 2|Heading 3|Code Block');
  await dialog.locator('#fd-styles-reset').click();
  check('Reset to defaults restores the seven', (await listed()).join('|') === SEVEN);
  await dialog.locator('#fd-styles-cancel').click();
  await dialog.waitFor({ state: 'hidden' });

  // ================================= 2. they look as they always have ==
  // The same document with no styles for a heading, a quotation or code
  // (the editor's own look, which is what 3.11.0 showed) and with the
  // built-in styles.
  const SAMPLE = '<h4>A fourth-level heading</h4><p>Body text before the quotation.</p>'
    + '<blockquote><p>The first paragraph of a quotation, long enough to wrap onto a second line in the window so that the text can be seen set in from the rule.</p><p>Its second paragraph.</p></blockquote>'
    + '<p>Body text between.</p><p>More body text.</p><pre><code>first line of code\n  second line</code></pre><p>Body text after.</p>';
  const look = () => page.evaluate(() => {
    const root = document.querySelector('#editor .ProseMirror');
    const css = (node, ...keys) => { const style = getComputedStyle(node); return Object.fromEntries(keys.map(key => [key, style[key]])); };
    const box = node => { const r = node.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }; };
    const textLeft = node => { const range = document.createRange(); range.selectNodeContents(node); return range.getClientRects()[0].left; };
    const h4 = root.querySelector('h4'), quote = root.querySelector('blockquote'), [first, second] = quote.querySelectorAll('p'), pre = root.querySelector('pre');
    const before = quote.previousElementSibling, between = quote.nextElementSibling, more = between.nextElementSibling;
    return {
      h4: css(h4, 'fontSize', 'fontWeight', 'marginTop', 'marginBottom', 'fontFamily', 'fontStyle'),
      quote: {
        ...css(quote, 'borderLeftWidth', 'borderLeftColor', 'borderLeftStyle'), ruleLeft: box(quote).left, ruleTop: box(quote).top, ruleBottom: box(quote).bottom,
        paragraphRules: [first, second].map(p => getComputedStyle(p).borderLeftWidth).join(), textLeft: textLeft(first), secondLeft: textLeft(second),
        firstTop: box(first).top, secondBottom: box(second).bottom, above: box(quote).top - box(before).bottom, inside: box(second).top - box(first).bottom,
        below: box(between).top - box(quote).bottom, bodyGap: box(more).top - box(between).bottom, color: getComputedStyle(first).color,
        fontSize: getComputedStyle(first).fontSize,
      },
      pre: { ...css(pre, 'backgroundColor', 'fontSize', 'lineHeight', 'fontFamily', 'borderTopLeftRadius', 'paddingLeft', 'paddingRight', 'paddingTop', 'marginTop', 'marginBottom', 'borderLeftWidth'),
        textInset: textLeft(pre.querySelector('code')) - box(pre).left, left: box(pre).left, right: box(pre).right },
      body: css(before, 'fontSize', 'color'),
    };
  });
  const px = value => parseFloat(value);
  const near = (a, b, by = 0.6) => Math.abs(a - b) <= by;
  await useStyles(JSON.stringify({ version: 3, styles: { body: manifest.styles.body } }));
  await setDoc(SAMPLE, 2);
  await wait(250);
  const stock = await look();
  await builtIns();
  await setDoc(SAMPLE, 2);
  await wait(250);
  const mine = await look();
  check('Heading 4 is drawn exactly as a fourth-level heading with no style: bold, 14.16 pt',
    JSON.stringify(mine.h4) === JSON.stringify(stock.h4) && mine.h4.fontWeight === '700' && near(px(mine.h4.fontSize), 14.16 * 96 / 72, 0.01), JSON.stringify([mine.h4, stock.h4]));
  check('Block Quote has the same rule: as wide, the same gray and at the same place',
    mine.quote.borderLeftWidth === '3px' && mine.quote.borderLeftStyle === 'solid' && mine.quote.borderLeftWidth === stock.quote.borderLeftWidth
      && mine.quote.borderLeftColor === stock.quote.borderLeftColor && mine.quote.ruleLeft === stock.quote.ruleLeft, JSON.stringify([mine.quote, stock.quote]));
  check('Its text is set in the same distance from the rule, in the same size and color',
    mine.quote.textLeft === stock.quote.textLeft && mine.quote.secondLeft === mine.quote.textLeft && mine.quote.fontSize === stock.quote.fontSize
      && mine.quote.color === stock.quote.color && mine.quote.color === mine.body.color, JSON.stringify([mine.quote, stock.quote]));
  check('One rule runs beside both paragraphs: the blockquote draws it, and the paragraphs draw none',
    mine.quote.paragraphRules === '0px,0px' && mine.quote.ruleTop <= mine.quote.firstTop && mine.quote.ruleBottom >= mine.quote.secondBottom, JSON.stringify(mine.quote));
  check('The space above the quotation and between its paragraphs is as it was',
    near(mine.quote.above, stock.quote.above, 0.05) && near(mine.quote.inside, stock.quote.inside, 0.05), JSON.stringify([mine.quote, stock.quote]));
  check('Below it is the space after a paragraph, which Block Quote takes from Body Text',
    near(mine.quote.below, mine.quote.bodyGap, 0.05) && mine.quote.below > 0, JSON.stringify(mine.quote));
  // What is really drawn: every row of pixels beside the two paragraphs has the rule in it.
  const ruleBox = await page.locator('#editor .ProseMirror blockquote').boundingBox();
  // (Whole rows only: the box starts and ends on a fraction of a pixel.)
  const stripTop = Math.ceil(ruleBox.y), stripBottom = Math.floor(ruleBox.y + ruleBox.height);
  const strip = await page.screenshot({ clip: { x: Math.floor(ruleBox.x), y: stripTop, width: 3, height: stripBottom - stripTop } });
  const rows = await page.evaluate(async ([data, color]) => {
    const image = new Image();
    image.src = 'data:image/png;base64,' + data;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width; canvas.height = image.height;
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    const want = color.match(/\d+/g).slice(0, 3).map(Number);
    const column = Math.floor(image.width / 2);
    let ruled = 0;
    for (let y = 0; y < image.height; y++) {
      const pixel = context.getImageData(column, y, 1, 1).data;
      if (want.every((value, at) => Math.abs(value - pixel[at]) <= 12)) ruled++;
    }
    return { ruled, height: image.height };
  }, [strip.toString('base64'), mine.quote.borderLeftColor]);
  check('On the screen the rule is unbroken from the top of the quotation to its foot', rows.height > 40 && rows.ruled === rows.height, JSON.stringify(rows));
  check('Code Block is the same gray box with the same rounded corners, as wide as the text',
    mine.pre.backgroundColor === stock.pre.backgroundColor && mine.pre.backgroundColor !== 'rgba(0, 0, 0, 0)' && near(px(mine.pre.borderTopLeftRadius), px(stock.pre.borderTopLeftRadius), 0.2)
      && px(mine.pre.borderTopLeftRadius) > 0 && mine.pre.left === stock.pre.left && mine.pre.right === stock.pre.right, JSON.stringify([mine.pre, stock.pre]));
  check('Its text is set in from the edges of the box as before', near(mine.pre.textInset, stock.pre.textInset) && mine.pre.textInset > 10
    && near(px(mine.pre.paddingTop), px(stock.pre.paddingTop)) && near(px(mine.pre.paddingRight), px(stock.pre.paddingRight)) && mine.pre.borderLeftWidth === '0px',
    JSON.stringify([mine.pre, stock.pre]));
  check('in monospace type of nearly the same size (11 pt for 10.8), a line and a half apart, with the same space around the box',
    /monospace/.test(mine.pre.fontFamily) && /Consolas/.test(mine.pre.fontFamily) && near(px(mine.pre.fontSize), 11 * 96 / 72, 0.01) && near(px(mine.pre.fontSize), px(stock.pre.fontSize), 0.3)
      && near(px(mine.pre.lineHeight) / px(mine.pre.fontSize), 1.5, 0.01) && near(px(stock.pre.lineHeight) / px(stock.pre.fontSize), 1.5, 0.01)
      && near(px(mine.pre.marginTop), px(stock.pre.marginTop), 0.2) && near(px(mine.pre.marginBottom), px(stock.pre.marginBottom), 0.2), JSON.stringify([mine.pre, stock.pre]));

  // The rule and the box are the theme's Quotation bar and Code background,
  // for a quotation or code typed or chosen from the menu.
  const BOTH = '<p>Body</p><blockquote><p>typed quotation</p></blockquote><blockquote><p data-type="fd-p-quote">chosen quotation</p></blockquote>'
    + '<pre><code>typed code</code></pre><pre data-type="fd-p-codeBlock"><code>chosen code</code></pre>';
  const colors = () => page.evaluate(() => ({
    rules: [...document.querySelectorAll('#editor .ProseMirror > blockquote')].map(node => getComputedStyle(node).borderLeftWidth + ' ' + getComputedStyle(node).borderLeftColor),
    boxes: [...document.querySelectorAll('#editor .ProseMirror > pre')].map(node => getComputedStyle(node).backgroundColor),
  }));
  await setDoc(BOTH, 2);
  for (const scheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme: scheme });
    await wait(250);
    const now = await colors(), bar = await themeColor('--fd-c-quote'), fill = await themeColor('--fd-c-code');
    check(`In the ${scheme} theme the rule is the theme’s Quotation bar and the box its Code background`,
      now.rules.every(rule => rule === '3px ' + bar) && now.boxes.every(box => box === fill) && now.rules.length === 2 && now.boxes.length === 2,
      JSON.stringify([now, bar, fill]));
  }
  await page.emulateMedia({ colorScheme: null });
  // A theme of its own colors, painted the way Customize Theme paints one.
  await page.evaluate(() => {
    const sheet = new CSSStyleSheet({ media: 'screen' });
    sheet.replaceSync(':root{--fd-c-quote:rgb(180, 86, 48);--fd-c-code:rgb(250, 240, 220)}');
    document.adoptedStyleSheets.push(sheet);
    window.__testTheme = sheet;
  });
  await wait(200);
  let now = await colors();
  check('Another theme’s colors reach both kinds of quotation and both kinds of code block',
    now.rules.join() === '3px rgb(180, 86, 48),3px rgb(180, 86, 48)' && now.boxes.join() === 'rgb(250, 240, 220),rgb(250, 240, 220)', JSON.stringify(now));
  await page.emulateMedia({ media: 'print' });
  await wait(200);
  now = await colors();
  check('Print uses the styles’ own colors, not the theme’s',
    now.rules.join() === '3px rgb(209, 217, 224),3px rgb(209, 217, 224)' && now.boxes.join() === 'rgb(238, 241, 244),rgb(238, 241, 244)', JSON.stringify(now));
  await page.emulateMedia({ media: 'screen' });
  await restyle('quote', { borderColor: '#0000ff' });
  await restyle('codeBlock', { background: '#ffff00' });
  now = await colors();
  check('A color chosen in the style is shown as chosen, whatever the theme',
    now.rules.join() === '3px rgb(0, 0, 255),3px rgb(0, 0, 255)' && now.boxes.join() === 'rgb(255, 255, 0),rgb(255, 255, 0)', JSON.stringify(now));
  await restyle('quote', { borderColor: null });
  await restyle('codeBlock', { background: null });
  now = await colors();
  check('With no border color there is no rule, and with no background no box',
    now.rules.every(rule => rule.startsWith('0px')) && now.boxes.join() === 'rgba(0, 0, 0, 0),rgba(0, 0, 0, 0)', JSON.stringify(now));
  await page.evaluate(() => { document.adoptedStyleSheets = document.adoptedStyleSheets.filter(sheet => sheet !== window.__testTheme); });
  await builtIns();

  // A list and a quotation inside a quotation keep the rule beside them.
  await setDoc('<p>Body</p><blockquote><p>Outer</p><ul><li><p>An item</p></li></ul><blockquote><p>Inner</p><p>Inner two</p></blockquote><p>Outer again</p></blockquote><p>After</p>', 2);
  await wait(200);
  const nested = await page.evaluate(() => {
    const [outer, inner] = document.querySelectorAll('#editor .ProseMirror blockquote');
    const box = node => node.getBoundingClientRect();
    const list = outer.querySelector('ul');
    return { outerRule: getComputedStyle(outer).borderLeftWidth, innerRule: getComputedStyle(inner).borderLeftWidth, listInside: box(list).top >= box(outer).top && box(list).bottom <= box(outer).bottom,
      listSetIn: box(list).left > box(outer).left, innerSetIn: box(inner).left - box(outer).left, innerInside: box(inner).top > box(outer).top && box(inner).bottom < box(outer).bottom };
  });
  check('The rule runs beside a list in the quotation, and a quotation inside it has a rule of its own, set in',
    nested.outerRule === '3px' && nested.innerRule === '3px' && nested.listInside && nested.listSetIn && nested.innerSetIn > 10 && nested.innerInside, JSON.stringify(nested));

  // ============================================= 3. Block Quote in use ==
  await setDoc('<p>First</p><p>Second</p>', 9);
  await chooseStyle('quote');
  check('Block Quote from the Style menu makes a quotation of the paragraph',
    await raw() === '<p>First</p><blockquote><p data-type="fd-p-quote">Second</p></blockquote>' && await styleBox() === 'Block Quote', await raw());
  await press('End');
  await press('Enter');
  await type('More');
  check('Enter starts another paragraph of the same quotation',
    await raw() === '<p>First</p><blockquote><p data-type="fd-p-quote">Second</p><p data-type="fd-p-quote">More</p></blockquote>', await raw());
  await wait(700);
  await press('Enter');
  check('Enter again makes an empty line, still in the quotation',
    await raw() === '<p>First</p><blockquote><p data-type="fd-p-quote">Second</p><p data-type="fd-p-quote">More</p><p data-type="fd-p-quote"></p></blockquote>', await raw());
  await wait(700);
  await press('Enter');
  const QUOTED = '<p>First</p><blockquote><p data-type="fd-p-quote">Second</p><p data-type="fd-p-quote">More</p></blockquote>';
  check('Enter on that empty line leaves the quotation: the line is Body Text', await raw() === QUOTED + '<p></p>' && await styleBox() === 'Body Text', await raw());
  await type('After');
  await press('Enter');
  await type('Next');
  check('and so is what is typed from there on', await raw() === QUOTED + '<p>After</p><p>Next</p>', await raw());
  // One step back for the one key.
  await setDoc(QUOTED.replace('</blockquote>', '<p data-type="fd-p-quote"></p></blockquote>'), 23);
  await wait(300);
  await press('Enter');
  check('(the empty line leaves it again)', await raw() === QUOTED + '<p></p>', await raw());
  await wait(700);
  await press('Control+z');
  check('Ctrl+Z puts the line back in the quotation, with its style, in one step',
    await raw() === QUOTED.replace('</blockquote>', '<p data-type="fd-p-quote"></p></blockquote>') && await styleBox() === 'Block Quote', await raw());

  await setDoc('<p>First</p><p>Second</p>', 9);
  await chooseStyle('quote');
  await press('Control+Shift+B');
  check('Ctrl+Shift+B takes the paragraph out again, as Body Text', await raw() === '<p>First</p><p>Second</p>' && await styleBox() === 'Body Text', await raw());
  await press('Control+Shift+B');
  check('and once more makes it a quotation, which the Style box names',
    await raw() === '<p>First</p><blockquote><p>Second</p></blockquote>' && await styleBox() === 'Block Quote', await raw());
  await setDoc('<p>First</p><p>Second</p>', 9);
  await chooseStyle('quote');
  await press('Home');
  await press('Backspace');
  check('Backspace at the start of the quotation’s first line does the same', await raw() === '<p>First</p><p>Second</p>' && await styleBox() === 'Body Text', await raw());
  await setDoc('<p>First</p><p>Second</p>', 9);
  await chooseStyle('quote');
  await chooseStyle('paragraph');
  check('So does Body Text from the Style menu', await raw() === '<p>First</p><p>Second</p>', await raw());
  await setDoc('<p>First</p><p>Second</p>', 9);
  await chooseStyle('quote');
  await chooseStyle('h2');
  check('A heading chosen in a quotation leaves it too', await raw() === '<p>First</p><h2 data-type="fd-p-h2">Second</h2>', await raw());

  await setDoc('<p>One</p><p>Two</p><p>Three</p>', 2, 14);
  await chooseStyle('quote');
  check('Several paragraphs become one quotation',
    await raw() === '<blockquote><p data-type="fd-p-quote">One</p><p data-type="fd-p-quote">Two</p><p data-type="fd-p-quote">Three</p></blockquote>', await raw());
  await press('Control+Shift+B');
  check('and Ctrl+Shift+B takes them all out, none keeping the style', await raw() === '<p>One</p><p>Two</p><p>Three</p>', await raw());
  // In the middle of a quotation the empty line first divides it, then leaves.
  await setDoc('<blockquote><p data-type="fd-p-quote">One</p><p data-type="fd-p-quote"></p><p data-type="fd-p-quote">Three</p></blockquote>', 7);
  await wait(300);
  await press('Enter');
  await wait(700);
  await press('Enter');
  check('An empty line in the middle of a quotation becomes Body Text between two quotations',
    await raw() === '<blockquote><p data-type="fd-p-quote">One</p></blockquote><p></p><blockquote><p data-type="fd-p-quote">Three</p></blockquote>', await raw());

  await setDoc('<p>First</p><p></p>', 8);
  await type('> Quoted');
  check('> and a space makes a quotation that the Style box calls Block Quote',
    await raw() === '<p>First</p><blockquote><p>Quoted</p></blockquote>' && await styleBox() === 'Block Quote', await raw());
  await press('Enter');
  await type('More');
  await press('Enter');
  await press('Enter');
  await type('After');
  check('It is left the same way', await raw() === '<p>First</p><blockquote><p>Quoted</p><p>More</p></blockquote><p>After</p>' && await styleBox() === 'Body Text', await raw());
  // A typed quotation and a chosen one are drawn alike.
  await setDoc('<p>Body</p><blockquote><p>typed</p></blockquote><p>Body</p><blockquote><p data-type="fd-p-quote">chosen</p></blockquote><p>Body</p>', 2);
  await wait(200);
  const pair = await page.evaluate(() => [...document.querySelectorAll('#editor .ProseMirror > blockquote')].map(node => {
    const style = getComputedStyle(node), text = getComputedStyle(node.firstElementChild), box = node.getBoundingClientRect();
    return [style.borderLeftWidth, style.borderLeftColor, style.paddingLeft, style.marginTop, style.marginBottom, box.height, text.fontSize, text.color, text.borderLeftWidth, text.marginLeft].join();
  }));
  check('A typed quotation and one from the menu look the same', pair[0] === pair[1] && pair.length === 2, pair.join(' | '));
  // Text that arrives with the style outside a quotation is left as it comes.
  await setDoc('<p data-type="fd-p-quote">Loose</p>', 6);
  await type('!');
  check('A paragraph that arrives in the style without a quotation around it is not changed', await raw() === '<p data-type="fd-p-quote">Loose!</p>', await raw());
  // Clone Formatting gives a paragraph the style where it stands, as it always has.
  await setDoc('<blockquote><p data-type="fd-p-quote">Source</p></blockquote><p>Target</p>', 3);
  await wait(200);
  await page.locator('#toolbar [data-item=formatPainter]').click();
  await wait(150);
  const spot = await page.evaluate(() => { const c = window.__firstDraft.editor.view.coordsAtPos(13); return { x: (c.left + c.right) / 2 + 1, y: (c.top + c.bottom) / 2 }; });
  await page.mouse.click(spot.x, spot.y);
  await wait(250);
  check('Clone Formatting from a quotation still gives another paragraph the style',
    await raw() === '<blockquote><p data-type="fd-p-quote">Source</p></blockquote><p data-type="fd-p-quote">Target</p>', await raw());

  // ================================ 4. Code Block and Heading 4 in use ==
  await setDoc('<p>First</p><p>let x = 1</p>', 9);
  await chooseStyle('codeBlock');
  check('Code Block from the Style menu makes a code block of the paragraph',
    await raw() === '<p>First</p><pre data-type="fd-p-codeBlock"><code>let x = 1</code></pre>' && await styleBox() === 'Code Block', await raw());
  await press('End');
  await press('Enter');
  await type('  y = 2');
  check('Enter starts a new line of code, and spaces are kept',
    await raw() === '<p>First</p><pre data-type="fd-p-codeBlock"><code>let x = 1\n  y = 2</code></pre>', await raw());
  await press('Enter');
  await press('Enter');
  await type('After');
  check('Enter on an empty last line leaves the block for Body Text',
    await raw() === '<p>First</p><pre data-type="fd-p-codeBlock"><code>let x = 1\n  y = 2</code></pre><p>After</p>' && await styleBox() === 'Body Text', await raw());
  await select(9);
  await press('Control+Alt+C');
  check('Ctrl+Alt+C turns the lines of code back into Body Text paragraphs, with no style left on them',
    await raw() === '<p>First</p><p>let x = 1</p><p>  y = 2</p><p>After</p>' && await styleBox() === 'Body Text', await raw());
  await press('Control+Alt+C');
  check('and once more makes a code block, which the Style box names', /^<p>First<\/p><pre><code>let x = 1<\/code><\/pre>/.test(await raw()) && await styleBox() === 'Code Block', await raw());
  await setDoc('<p>First</p><p></p>', 8);
  await type('``` ');
  await type('typed');
  check('Three backticks and a space make one too', await raw() === '<p>First</p><pre><code>typed</code></pre>' && await styleBox() === 'Code Block', await raw());
  await setDoc('<p>x</p><pre><code>typed</code></pre><p>x</p><pre data-type="fd-p-codeBlock"><code>chosen</code></pre>', 2);
  await wait(200);
  const boxes = () => page.evaluate(() => [...document.querySelectorAll('#editor .ProseMirror > pre')].map(node => {
    const style = getComputedStyle(node);
    return [style.fontFamily, style.fontSize, style.lineHeight, style.backgroundColor, style.paddingLeft, style.marginTop, style.color].join();
  }));
  let blocks = await boxes();
  check('A typed code block and one from the menu look the same', blocks[0] === blocks[1] && blocks.length === 2, blocks.join(' | '));
  await restyle('codeBlock', { fontSizePt: 14, fontFamily: 'serif' });
  blocks = await boxes();
  check('A change to Code Block reaches both', blocks[0] === blocks[1] && /serif/.test(blocks[0]) && !/monospace/.test(blocks[0]) && blocks[0].includes(',' + (14 * 96 / 72).toFixed(4).replace(/0+$/, '')), blocks.join(' | '));
  await builtIns();
  await setDoc('<pre data-type="fd-p-codeBlock"><code>plain</code></pre>', 3, 6);
  await press('Control+b');
  check('Bold is not applied inside a code block', await raw() === '<pre data-type="fd-p-codeBlock"><code>plain</code></pre>', await raw());

  await setDoc('<p>First</p><p>Second</p>', 9);
  await chooseStyle('h4');
  check('Heading 4 from the Style menu makes a real fourth-level heading',
    await raw() === '<p>First</p><h4 data-type="fd-p-h4">Second</h4>' && await styleBox() === 'Heading 4', await raw());
  await panel('navigation');
  check('Navigation lists it at its level', (await page.locator('#fd-navigation .fd-nav-heading .fd-nav-go').allTextContents()).join() === 'Second'
    && await page.locator('#fd-navigation .fd-nav-heading').getAttribute('data-level') === '4');
  await page.evaluate(() => window.__firstDraft.sidePanel.close());
  await wait(250);
  await select(14);
  await press('Enter');
  await type('Body');
  check('Enter at its end starts Body Text', await raw() === '<p>First</p><h4 data-type="fd-p-h4">Second</h4><p>Body</p>' && await styleBox() === 'Body Text', await raw());
  await setDoc('<h4 data-type="fd-p-h4">Chosen</h4><p>x</p><h4>Keyed</h4>', 2);
  await wait(200);
  const fourths = await page.evaluate(() => [...document.querySelectorAll('#editor .ProseMirror > h4')].map(node => {
    const style = getComputedStyle(node);
    return [style.fontSize, style.fontWeight, style.marginBottom, style.fontFamily, style.lineHeight, style.color].join();
  }));
  check('A Heading 4 from the menu and one from Ctrl+Alt+4 or #### look the same', fourths[0] === fourths[1] && fourths.length === 2, fourths.join(' | '));
  await setDoc('<p>First</p><p>Second</p>', 9);
  await press('Control+Alt+4');
  check('Ctrl+Alt+4 makes one, named by the Style box', await raw() === '<p>First</p><h4>Second</h4>' && await styleBox() === 'Heading 4', await raw());
  await setDoc('<p>First</p><p>Second</p>', 9);
  await press('Control+Alt+5');
  check('Heading 5 has no style in a new document, and the Style box still says what it is', await raw() === '<p>First</p><h5>Second</h5>' && await styleBox() === 'Heading 5', await raw());

  // ========================================= 5. ODT, Word and HTML ==
  await setDoc('<h4>Fourth</h4><p>Body</p><blockquote><p>Typed quotation</p><p data-type="fd-p-quote">Chosen paragraph</p></blockquote>'
    + '<pre><code>typed code\n  line two</code></pre><pre data-type="fd-p-codeBlock"><code>chosen code</code></pre><p>End</p>', 2);
  await wait(200);
  const screen = await page.evaluate(() => [...document.querySelectorAll('#editor .ProseMirror > *')].map(node => {
    const style = getComputedStyle(node), inner = getComputedStyle(node.firstElementChild || node);
    return [node.localName, style.fontSize, style.fontWeight, style.borderLeftWidth, style.backgroundColor, inner.fontSize, inner.fontFamily].join();
  }));
  const odt = await saveAs('file-save-as', 'built-in.odt');
  const zip = unzipSync(new Uint8Array(readFileSync(odt)));
  const odfStyles = strFromU8(zip['styles.xml']), odfContent = strFromU8(zip['content.xml']);
  const odfStyle = id => odfStyles.match(new RegExp('<style:style style:name="FD_' + id + '"[^>]*>.*?</style:style>'))?.[0] || '';
  check('The ODT has a Block Quote style with the rule and a Code Block style with the box',
    /style:display-name="Block Quote"/.test(odfStyle('quote')) && /fo:border-left="2\.25pt solid #d1d9e0"/.test(odfStyle('quote'))
      && /style:display-name="Code Block"/.test(odfStyle('codeBlock')) && /fo:background-color="#eef1f4"/.test(odfStyle('codeBlock'))
      && /style:font-name="Consolas"/.test(odfStyle('codeBlock')) && /fo:font-size="11pt"/.test(odfStyle('codeBlock')) && /fo:line-height="150%"/.test(odfStyle('codeBlock')),
    odfStyle('quote') + odfStyle('codeBlock'));
  check('and Heading 4 at outline level 4', /style:default-outline-level="4"/.test(odfStyle('h4')) && /fo:font-size="14\.16pt"/.test(odfStyle('h4')), odfStyle('h4'));
  check('Its quotations, code and heading use them',
    /<text:h text:style-name="FD_h4" text:outline-level="4">Fourth<\/text:h>/.test(odfContent)
      && (odfContent.match(/text:style-name="FD_quote"/g) || []).length === 2 && (odfContent.match(/text:style-name="FD_codeBlock"/g) || []).length === 2, odfContent.slice(-1200));
  const docx = await saveAs('file-export-docx', 'built-in.docx');
  const wordStyles = strFromU8(unzipSync(new Uint8Array(readFileSync(docx)))['word/styles.xml']);
  const wordStyle = name => wordStyles.match(new RegExp('<w:style w:type="paragraph"[^>]*>(?:(?!</w:style>).)*<w:name w:val="' + name + '"/>.*?</w:style>'))?.[0] || '';
  check('The Word file has Block Quote with a left border and Code Block in Consolas on gray',
    /<w:left [^>]*w:color="D1D9E0"/.test(wordStyle('Block Quote')) && /w:ascii="Consolas"/.test(wordStyle('Code Block')) && /w:fill="EEF1F4"/.test(wordStyle('Code Block'))
      && /<w:sz w:val="22"\/>/.test(wordStyle('Code Block')), wordStyle('Block Quote') + wordStyle('Code Block'));
  const html = readFileSync(await saveAs('file-export-html', 'built-in.html'), 'utf8');
  check('The HTML export draws them in their own colors and never mentions the theme',
    /blockquote[^{}]*\{ border-left: 3px solid #d1d9e0;/.test(html) && /background-color: #eef1f4/.test(html) && !/--fd-c-/.test(html));
  await stop();

  // The ODT opens with the same styles and the same look.
  app = await launch(odt);
  const again = await ready(await app.firstWindow());
  await again.waitForFunction(file => window.__firstDraft?.state?.path === file, odt);
  await again.waitForTimeout(400);
  check('Reopened, the ODT has the seven styles and no others', await styleNames(again) === SEVEN, await styleNames(again));
  const reopened = await again.evaluate(() => window.__firstDraft.editor.getHTML());
  check('Its heading, quotation and code blocks are what they were',
    reopened === '<h4 data-type="fd-p-h4">Fourth</h4><p>Body</p><blockquote><p data-type="fd-p-quote">Typed quotation</p><p data-type="fd-p-quote">Chosen paragraph</p></blockquote>'
      + '<pre data-type="fd-p-codeBlock"><code>typed code\n  line two</code></pre><pre data-type="fd-p-codeBlock"><code>chosen code</code></pre><p>End</p>', reopened);
  const screenAgain = await again.evaluate(() => [...document.querySelectorAll('#editor .ProseMirror > *')].map(node => {
    const style = getComputedStyle(node), inner = getComputedStyle(node.firstElementChild || node);
    return [node.localName, style.fontSize, style.fontWeight, style.borderLeftWidth, style.backgroundColor, inner.fontSize, inner.fontFamily].join();
  }));
  check('and they look the same', JSON.stringify(screenAgain) === JSON.stringify(screen), JSON.stringify([screenAgain, screen]));
  await stop();

  // A Markdown file's headings, quotations and code take the built-in styles.
  const markdown = join(dir, 'notes.md');
  writeFileSync(markdown, '#### Fourth\n\nBody.\n\n> A quotation\n>\n> of two paragraphs\n\n```\ncode\n  here\n```\n');
  app = await launch(markdown);
  const md = await ready(await app.firstWindow());
  await md.waitForFunction(file => window.__firstDraft?.state?.importedFrom === file, markdown);
  await md.waitForTimeout(400);
  check('A Markdown file gets the seven styles and no more', await styleNames(md) === SEVEN, await styleNames(md));
  const mdHTML = await md.evaluate(() => window.__firstDraft.editor.getHTML());
  check('Its heading, quotation and code block carry them',
    mdHTML === '<h4 data-type="fd-p-h4">Fourth</h4><p>Body.</p><blockquote><p data-type="fd-p-quote">A quotation</p><p data-type="fd-p-quote">of two paragraphs</p></blockquote>'
      + '<pre data-type="fd-p-codeBlock"><code>code\n  here</code></pre>', mdHTML);
  const mdLook = await md.evaluate(() => {
    const quote = document.querySelector('#editor .ProseMirror blockquote'), pre = document.querySelector('#editor .ProseMirror pre');
    return [getComputedStyle(quote).borderLeftWidth, getComputedStyle(quote.firstElementChild).borderLeftWidth, getComputedStyle(pre).paddingLeft !== '0px'].join();
  });
  check('with one rule for the quotation and the code set in from its box', mdLook === '3px,0px,true', mdLook);
  await stop();
  const withCode = join(dir, 'code.md');
  writeFileSync(withCode, '##### Fifth\n\nSome `inline code` here.\n');
  app = await launch(withCode);
  const coded = await ready(await app.firstWindow());
  await coded.waitForFunction(file => window.__firstDraft?.state?.importedFrom === file, withCode);
  await coded.waitForTimeout(400);
  check('Heading 5 and inline code still bring styles of their own when a Markdown file has them',
    await styleNames(coded) === SEVEN + '|Heading 5|Inline Code (character)', await styleNames(coded));
  const inline = await coded.evaluate(() => window.__firstDraft.styles.getManifest().styles.inlineCode);
  check('Inline Code is as it was: Consolas at 11 pt on gray, the same in every paragraph',
    JSON.stringify(inline) === JSON.stringify({ name: 'Inline Code', kind: 'character', role: 'inlineCode', props: { fontFamily: 'Consolas, monospace', fontSizePt: 11, background: '#f1f3f5' } }),
    JSON.stringify(inline));
  await stop();

  // ====================== 6. other style sets, and documents without ==
  app = await launch();
  const other = await ready(await app.firstWindow());
  const set = async (json, content) => {
    await other.evaluate(json => window.__firstDraft.styles.importStyles(json), json);
    await other.evaluate(content => { const ed = window.__firstDraft.editor; ed.setHTML(content, { resetHistory: true }); ed.focus(); }, content);
    await other.waitForTimeout(250);
  };
  const quotation = () => other.evaluate(() => {
    const quote = document.querySelector('#editor .ProseMirror blockquote'), style = getComputedStyle(quote);
    return { rule: style.borderLeftWidth + ' ' + style.borderLeftColor, top: style.marginTop, bottom: style.marginBottom, left: style.marginLeft, padding: style.paddingLeft,
      paragraphs: [...quote.querySelectorAll(':scope > p')].map(p => getComputedStyle(p).borderLeftWidth + ' ' + getComputedStyle(p).marginLeft).join(), list: !!quote.querySelector('ul') };
  });
  const QUOTE = '<p>Body</p><blockquote><p>One</p><p>Two</p><ul><li><p>Item</p></li></ul><p>Three</p></blockquote><p>Body</p>';
  await set(sampleSet('Blog'), QUOTE);
  let q = await quotation();
  // Pull Quote: 18 pt, 0.75 em before and after, 0.25 em left indent, a teal rule.
  check('Blog’s Pull Quote has one teal rule beside the whole quotation, list and all',
    q.rule === '3px rgb(57, 131, 134)' && q.paragraphs === '0px 0px,0px 0px,0px 0px' && q.list && q.padding === '24px' && q.left === '6px', JSON.stringify(q));
  check('and its own space before and after, which a quotation’s style did not get before', q.top === '18px' && q.bottom === '18px', JSON.stringify(q));
  await set(sampleSet('Typewriter'), QUOTE);
  q = await quotation();
  // Block Quote there: no rule, 3 em indents, 0.75 em before and after at 12 pt.
  check('Typewriter’s Block Quote has no rule, keeps its indents on its paragraphs and gets its space before and after',
    q.rule.startsWith('0px') && q.paragraphs === '0px 48px,0px 48px,0px 48px' && q.top === '12px' && q.bottom === '12px' && q.left === '0px', JSON.stringify(q));
  // Two quotation styles in one quotation: each paragraph draws its own rule, as before.
  const two = JSON.parse(JSON.stringify(manifest));
  two.styles.epigraph = { name: 'Epigraph', kind: 'paragraph', role: 'quote', props: { fontSizePt: 12, italic: true, borderColor: '#cc0000', spaceBeforeEm: 1, spaceAfterEm: 1 } };
  await set(JSON.stringify(two), '<p>Body</p><blockquote><p data-type="fd-p-quote">One</p><p data-type="fd-p-epigraph">Two</p></blockquote><p>Body</p>');
  q = await quotation();
  check('A quotation that mixes two quotation styles leaves the rules to its paragraphs',
    q.rule.startsWith('0px') && q.paragraphs === '3px 0px,3px 0px' && q.top === '8px' && q.bottom === '16px', JSON.stringify(q));
  // A document saved before 1.0.0 has the styles it was saved with.
  const older = { version: 3, styles: Object.fromEntries(Object.entries(manifest.styles).filter(([id]) => ['body', 'h1', 'h2', 'h3'].includes(id))), defaults: { h1: 'h1', h2: 'h2', h3: 'h3' } };
  await other.evaluate(([json, content]) => window.__firstDraft.loadFileText('<!DOCTYPE html><html><head><script type="application/json" id="firstdraft-style-manifest">'
    + json + '</script></head><body><main class="stilo-content">' + content + '</main></body></html>', null), [JSON.stringify(older), '<p>Body</p><blockquote><p>An older quotation</p></blockquote><pre><code>older code</code></pre>']);
  await other.waitForTimeout(400);
  check('A document saved with only Body Text and Heading 1 to 3 opens with only those', await styleNames(other) === 'Body Text|Heading 1|Heading 2|Heading 3', await styleNames(other));
  const olderLook = await other.evaluate(() => {
    const quote = document.querySelector('#editor .ProseMirror blockquote'), pre = document.querySelector('#editor .ProseMirror pre');
    return [getComputedStyle(quote).borderLeftWidth, getComputedStyle(quote).paddingLeft, getComputedStyle(pre).backgroundColor !== 'rgba(0, 0, 0, 0)', getComputedStyle(pre).paddingLeft].join();
  });
  check('and its quotation and code look as they did', olderLook === '3px,16px,true,14.4px', olderLook);
  await other.evaluate(() => { const ed = window.__firstDraft.editor; ed.commands.select(9, 9); ed.focus(); });
  await other.waitForTimeout(200);
  check('where the Style box says what the paragraph is', await other.locator('#toolbar [data-item=heading] .stilo-dropdown__value').textContent() === 'Block quotation');

  check('No page errors', errors.length === 0, errors.join(' | '));
} finally { await stop(); }
console.log(checks + ' built-in style checks passed.');

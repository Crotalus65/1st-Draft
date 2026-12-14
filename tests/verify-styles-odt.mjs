// Run after npm run bundle. Only the native file chooser is simulated.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, mkdirSync, existsSync, copyFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { _electron } from 'playwright-core';
import { unzipSync, strFromU8 } from 'fflate';
const dir = process.env.FD_TEST_OUTPUT || mkdtempSync(join(tmpdir(), 'fd191-'));
mkdirSync(dir, { recursive: true });
const portable = mkdtempSync(join(tmpdir(), 'fd-style-docs-'));
mkdirSync(join(portable, 'Fonts'));
const face = '/usr/share/fonts/truetype/dejavu/DejaVuSerif.ttf';
if (existsSync(face)) {
  copyFileSync(face, join(portable, 'Fonts', 'DejaVuSerif.ttf'));
  const bold = face.replace('.ttf', '-Bold.ttf');
  if (existsSync(bold)) copyFileSync(bold, join(portable, 'Fonts', 'DejaVuSerif-Bold.ttf'));
}
const app = await _electron.launch({
  args: [process.env.FD_TEST_ENTRY || '.', '--no-sandbox', '--disable-gpu'],
  env: { ...process.env, FD_PORTABLE_DIR: portable },
});
let count = 0;
const errors = [];
function check(label, test, detail = '') {
  assert.ok(test, detail ? label + ' — ' + detail : label);
  console.log('PASS ' + label);
  count++;
}
async function ready(p) {
  p.setDefaultTimeout(7000);
  p.on('pageerror', (e) => errors.push(String(e)));
  await p.locator('#toolbar [data-item=heading]').waitFor();
  return p;
}
async function menu(p, id) {
  const bw = await app.browserWindow(p);
  const win = await bw.evaluate((w) => w.id);
  await bw.dispose();
  await app.evaluate(
    ({ Menu, BrowserWindow }, [window, id]) => {
      const w = BrowserWindow.fromId(window);
      w.focus();
      Menu.getApplicationMenu().getMenuItemById(id).click({}, w);
    },
    [win, id],
  );
}
const text = (p) => p.evaluate(() => window.__firstDraft.editor.getHTML());
async function choose(p, id) {
  await p.locator('#toolbar [data-item=heading]').click();
  await p.locator('#toolbar [data-option="' + id + '"]').click();
}
async function range(p, from, to) {
  await p.evaluate(
    ([a, b]) => {
      const e = window.__firstDraft.editor;
      e.focus();
      e.view.dispatch(e.state.tr.setSelection(e.state.selection.constructor.create(e.state.doc, a, b)));
    },
    [from, to],
  );
}
async function native(p, method) {
  const w = await app.browserWindow(p);
  await w.evaluate((win, action) => {
    win.focus();
    win.webContents[action]();
  }, method);
  await w.dispose();
  await p.waitForTimeout(130);
}
async function setClip(data) {
  await app.evaluate(({ clipboard }, value) => {
    clipboard.clear();
    clipboard.write(value);
  }, data);
}
try {
  const p = await ready(await app.firstWindow());
  check(
    'Body Text, Heading 1 to 4, Block Quote and Code Block are the built-in named styles (1.0.0)',
    await p.evaluate(
      () => {
        const { styles } = window.__firstDraft.styles.getManifest();
        return Object.keys(styles).join() === 'body,h1,h2,h3,h4,quote,codeBlock'
          && Object.values(styles).map(style => style.name + '=' + style.role).join()
            === 'Body Text=paragraph,Heading 1=h1,Heading 2=h2,Heading 3=h3,Heading 4=h4,Block Quote=quote,Code Block=codeBlock';
      },
    ),
  );
  const labels = await app.evaluate(({ Menu }) =>
    Menu.getApplicationMenu()
      .getMenuItemById('file-export')
      .submenu.items.map((i) => i.label),
  );
  check('Export lists PDF, HTML, Word, then the clean ODT copy', labels.join('|') === 'PDF…|HTML…|Word (.docx)…|Save a Copy Without Comments…', labels.join('|'));
  await menu(p, 'styles-manage');
  const dlg = p.locator('#fd-styles-overlay');
  await dlg.locator('#fd-style-new').click();
  await dlg.locator('#fd-style-name').fill('Section Heading');
  await dlg.getByLabel('Paragraph role').selectOption('h1');
  await dlg.locator('[data-field=fontSizePt]').fill('18');
  const head = await dlg.locator('#fd-style-select').inputValue();
  await dlg.locator('#fd-styles-ok').click();
  await menu(p, 'styles-character');
  await dlg.locator('#fd-style-new').click();
  await dlg.locator('#fd-style-name').fill('Book Title');
  await dlg.getByRole('combobox', { name: 'Italic' }).selectOption('on');
  const char = await dlg.locator('#fd-style-select').inputValue();
  await dlg.locator('#fd-styles-ok').click();
  await p.locator('#editor .ProseMirror').click();
  await p.keyboard.insertText('Methods');
  await choose(p, head);
  check(
    'named heading has a genuine level and stable ID',
    (await text(p)).includes('<h1 data-type="fd-p-' + head + '">Methods</h1>'),
  );
  await p.keyboard.press('End');
  await p.keyboard.press('Enter');
  await p.keyboard.insertText('Research');
  // 3.11.0: body text follows a heading, however the heading was made.
  check('Enter after a named heading gives Body Text', (await text(p)).includes('<h1 data-type="fd-p-' + head + '">Methods</h1><p>Research</p>'), await text(p));
  await range(p, 10, 18);
  await choose(p, char);
  check('character style applies to a text range', (await text(p)).includes('fd-c-' + char));
  await range(p, 1, 8);
  await native(p, 'copy');
  const pending = app.waitForEvent('window');
  await menu(p, 'file-new');
  const b = await ready(await pending);
  await b.locator('#editor .ProseMirror').click();
  await native(b, 'paste');
  check(
    'cross-document copy imports the used paragraph style',
    await b.evaluate((id) => !!window.__firstDraft.styles.getManifest().styles[id], head),
  );
  check('copied paragraph keeps its style', (await text(b)).includes('fd-p-' + head));
  await range(p, 10, 18);
  await native(p, 'copy');
  await b.locator('#editor .ProseMirror').click();
  await native(b, 'paste');
  check('cross-document inline style survives', (await text(b)).includes('fd-c-' + char));
  const reset = (page, html = '<p></p>') =>
    page.evaluate((h) => {
      const e = window.__firstDraft.editor;
      e.setHTML(h, { resetHistory: true });
      e.focus('end');
    }, html);
  await reset(b);
  await setClip({ text: '# Evidence\n\nA **bold** word.' });
  await native(b, 'paste');
  check(
    'ordinary plain paste retains Markdown punctuation',
    (await text(b)).includes('# Evidence') && (await text(b)).includes('**bold**'),
  );
  await reset(b);
  await menu(b, 'paste-markdown');
  await b.waitForFunction(() => window.__firstDraft.editor.getHTML().includes('<strong>'));
  check(
    'Paste as Markdown creates headings and emphasis',
    (await text(b)).includes('<h1>Evidence</h1>'),
  );
  await reset(b);
  await setClip({
    text: 'Excerpt',
    html: '<html><head><style>p.Excerpt{margin-left:36pt;color:#123456}</style></head><body><p class="Excerpt"><i>Excerpt</i></p></body></html>',
  });
  await menu(b, 'paste-source');
  await b.waitForFunction(() => window.__firstDraft.editor.getText().includes('Excerpt'));
  check('Keep Source Formatting preserves indentation', (await text(b)).includes('fd-f-'));
  await reset(b);
  await native(b, 'paste');
  check(
    'normal foreign paste keeps emphasis and adopts destination formatting',
    !(await text(b)).includes('fd-f-') && (await text(b)).includes('<em>'),
  );
  await reset(b);
  await setClip({
    text: 'Word paragraph',
    html: '<html xmlns:w="urn:schemas-microsoft-com:office:word"><head><style>p.SectionHeading{mso-style-name:"Section Heading"}</style></head><body><p class="SectionHeading"><i>Word paragraph</i></p></body></html>',
  });
  await native(b, 'paste');
  check(
    'Word style identity maps to the existing destination style',
    (await text(b)).includes('fd-p-' + head) && (await text(b)).includes('<em>'),
  );
  await reset(b);
  await setClip({
    text: 'Source font',
    html: '<html xmlns:w="urn:schemas-microsoft-com:office:word"><body><p><span style="font-family:Georgia;font-size:18pt;color:#884433">Source font</span></p></body></html>',
  });
  await menu(b, 'paste-source');
  await b.waitForFunction(() => window.__firstDraft.editor.getText().includes('Source font'));
  check(
    'source-formatted Word spans retain their font, size and color',
    /Georgia/.test(await text(b)) && /18pt/.test(await text(b)) && /#884433/.test(await text(b)),
  );
  await menu(b, 'styles-manage');
  const bd = b.locator('#fd-styles-overlay');
  await bd.locator('#fd-style-new').click();
  await bd.locator('#fd-style-name').fill('Extract');
  const excerpt = await bd.locator('#fd-style-select').inputValue();
  await bd.locator('[data-field=firstLineEm]').fill('-0.5');
  await bd.locator('#fd-styles-ok').click();
  await reset(b, '<p>Extracted words</p>');
  await choose(b, excerpt);
  await menu(b, 'styles-manage');
  await bd.locator('#fd-style-select').selectOption(excerpt);
  await bd.getByLabel('Paragraph role').selectOption('quote');
  await bd.locator('#fd-style-name').fill('Quotation');
  await bd.locator('#fd-styles-ok').click();
  check(
    'changing a paragraph style to a quotation updates existing passages',
    (await text(b)).includes('<blockquote>') && (await text(b)).includes('fd-p-' + excerpt),
  );
  await menu(b, 'styles-manage');
  await bd.locator('#fd-style-select').selectOption(excerpt);
  await bd.getByLabel('Paragraph role').selectOption('paragraph');
  await bd.locator('#fd-styles-ok').click();
  check(
    'changing the role back releases the quotation wrapper',
    !(await text(b)).includes('<blockquote>') && (await text(b)).includes('fd-p-' + excerpt),
  );
  await menu(b, 'styles-manage');
  await bd.locator('#fd-style-select').selectOption(excerpt);
  await bd.locator('#fd-style-delete').click();
  await bd.locator('#fd-styles-ok').click();
  check(
    'deleting an assigned style keeps its text and clears the reference',
    (await text(b)) === '<p>Extracted words</p>',
  );
  const legacy = {
    version: 1,
    styles: {
      h1: { name: 'Title', props: { fontSizePt: 32 } },
      h4: { name: 'Subsection', props: { italic: true } },
    },
  };
  await b.evaluate((m) => {
    const p = window.__firstDraft;
    p.loadFileText(
      '<html><head><script type="application/json" id="firstdraft-style-manifest">' +
        JSON.stringify(m) +
        '</script></head><body><h1>Old title</h1><h4>Old subsection</h4><p><code>Lead</code></p></body></html>',
      null,
    );
    p.rebuildToolbar();
  }, legacy);
  check(
    'legacy assignments and inline heading migrate',
    (await text(b)).includes('fd-p-h1') &&
      (await text(b)).includes('fd-p-h4') &&
      (await text(b)).includes('fd-c-inlineCode'),
  );
  const result = await p.evaluate(
    ([head, char]) => {
      const w = window.__firstDraft,
        m = w.styles.getManifest();
      // A 1.9.2 sheet with a parent relationship becomes independent on import.
      m.version = 2;
      m.styles.body.props.fontFamily = 'DejaVu Serif';
      m.styles.excerpt = {
        name: 'Interview Excerpt',
        kind: 'paragraph',
        role: 'quote',
        basedOn: 'body',
        next: 'body',
        props: {
          indentEm: 2,
          firstLineEm: -0.5,
          rightIndentEm: 1,
          lineHeight: 1.5,
          background: '#fef0d0',
          borderColor: '#458864',
        },
      };
      m.styles.note = {
        name: 'Citation Note',
        kind: 'paragraph',
        role: 'note',
        basedOn: 'body',
        props: { fontSizePt: 10 },
      };
      w.styles.importStyles(JSON.stringify(m));
      const png =
        'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAQCAIAAAD4YuoOAAAAIElEQVR4nGOULfBloCVgoqnpoxaMWjBqwagFoxZQCQAAjxcA+sLHHNwAAAAASUVORK5CYII=';
      const key = crypto.randomUUID();
      const html =
        '<h1 data-type="fd-p-' +
        head +
        '">Evidence</h1><p style="text-align:center;line-height:1.5">A  <span data-type="fd-c-' +
        char +
        '">Book Title</span> <strong>bold</strong> <em>italic</em> <u>underline</u> <s>strike</s> H<sub>2</sub> x<sup>2</sup> <mark style="background-color:#ffee00">highlight</mark> <span style="font-family:serif;font-size:20pt;color:#123456">color</span> <a href="https://example.org">source</a><br>new line.</p><blockquote><p data-type="fd-p-excerpt">Quoted evidence</p></blockquote><ol start="3"><li>Third<ul><li>Nested</li></ul></li></ol><ul data-type="taskList"><li data-checked="true">Completed</li><li data-checked="false">Pending</li></ul><pre><code>abc\nxyz</code></pre><hr><table><tr><th colspan="2" data-colwidth="90,120">Header</th></tr><tr><td rowspan="2">Merged</td><td>Value</td></tr><tr><td>Last</td></tr></table><figure><img alt="Diagram" title="Example" width="120" height="60" src="' +
        png +
        '"><figcaption>Figure caption</figcaption></figure><p>Note reference</p>';
      const extra =
        '<h2>Sources</h2><h3>Subsection</h3><h4>Examples</h4><h5>Details</h5><h6>Appendix</h6><p>Inline <code>code</code>, café, שלום and an inline picture <img width="24" height="12" alt="Inline diagram" src="' +
        png +
        '">.</p>';
      w.editor.setHTML(html.replace('<p>Note reference</p>', extra + '<p>Note reference</p>'));
      const e = w.editor;
      e.focus('end');
      const a = e.schema.nodes.endnote.create({
        key,
        html: '<p>Rich <em>note</em> with <a href="https://example.org/notes">link</a>.</p><p>Second note paragraph.</p>',
      });
      e.view.dispatch(e.state.tr.insert(e.state.selection.from, a));
      const second = e.schema.nodes.endnote.create({
        key: crypto.randomUUID(),
        html: '<p>First source in reading order.</p>',
      });
      e.view.dispatch(e.state.tr.insert(2, second));
      const middle = e.schema.nodes.endnote.create({
        key: crypto.randomUUID(),
        html: '<p>Inserted between the other sources.</p>',
      });
      e.view.dispatch(e.state.tr.insert(e.state.doc.firstChild.nodeSize + 3, middle));
      return w.wrapDocument(e.getHTML(), 'Evidence');
    },
    [head, char],
  );
  writeFileSync(join(dir, 'manuscript.html'), result);
  await p.evaluate((h) => {
    const w = window.__firstDraft;
    w.loadFileText(h, null);
    w.rebuildToolbar();
  }, result);
  check(
    'HTML reload retains named assignments and true notes',
    (await text(p)).includes('fd-c-' + char) && (await text(p)).includes('data-fd-note'),
  );
  const file = resolve(dir, 'manuscript.odt');
  await app.evaluate(({ dialog }, f) => {
    dialog.showSaveDialog = async () => ({ filePath: f, canceled: false });
  }, file);
  await menu(p, 'file-save-as');
  for (let i = 0; i < 100 && !existsSync(file); i++) {
    if (await p.locator('#fd-notice').isVisible())
      throw Error(await p.locator('#fd-notice').innerText());
    await p.waitForTimeout(90);
  }
  const bytes = readFileSync(file),
    zip = unzipSync(new Uint8Array(bytes)),
    xml = strFromU8(zip['content.xml']),
    styles = strFromU8(zip['styles.xml']);
  check(
    'ODT package starts with uncompressed type',
    bytes.readUInt16LE(8) === 0 &&
      bytes.subarray(30, 38).toString() === 'mimetype' &&
      strFromU8(zip.mimetype) === 'application/vnd.oasis.opendocument.text',
  );
  for (const name of ['Section Heading', 'Book Title', 'Interview Excerpt', 'Citation Note'])
    check('ODT named style ' + name, styles.includes('style:display-name="' + name + '"'));
  for (const name of [
    'text:h',
    'text:note',
    'text:note-body',
    'text:a',
    'text:list',
    'form:checkbox',
    'draw:control',
    'table:table',
    'table:covered-table-cell',
    'draw:image',
    'svg:desc',
    'text:line-break',
  ])
    check('ODT element ' + name, xml.includes('<' + name));
  check(
    'renumbered ODT notes follow manuscript order',
    xml.indexOf('First source') < xml.indexOf('Inserted between') &&
      xml.indexOf('Inserted between') < xml.indexOf('Rich<text:s/>') &&
      [1, 2, 3].every((i) => xml.includes('<text:note-citation>' + i + '</text:note-citation>')),
  );
  check(
    'image embedded',
    Object.keys(zip).some((p) => p.startsWith('Pictures/')),
  );
  if (existsSync(face))
    check(
      'portable font embedded',
      Object.keys(zip).some((p) => p.startsWith('Fonts/')),
    );
  check(
    'Native save updates the filename and retains editing content',
    await p.evaluate(
      () =>
        window.__firstDraft.state.path?.endsWith('manuscript.odt') &&
        window.__firstDraft.editor.getText().includes('Evidence'),
    ),
  );
  const pdf = resolve(dir, 'manuscript.pdf');
  await app.evaluate(({ dialog }, f) => {
    dialog.showSaveDialog = async () => ({ filePath: f, canceled: false });
  }, pdf);
  await menu(p, 'file-export-pdf');
  for (let i = 0; i < 100 && !existsSync(pdf); i++) await p.waitForTimeout(90);
  check('File → Export → PDF writes a PDF', readFileSync(pdf).subarray(0, 5).toString() === '%PDF-');
  await app.evaluate(({ dialog }) => {
    dialog.showSaveDialog = async () => ({ canceled: true });
  });
  await menu(p, 'file-export-html');
  check(
    'canceling export leaves the document open',
    await p.locator('#editor .ProseMirror').isVisible(),
  );
  check('no renderer errors', errors.length === 0);
  console.log(count + ' checks passed. Output: ' + file);
} finally {
  await app.evaluate(({ app }) => app.exit(0)).catch(() => {});
}

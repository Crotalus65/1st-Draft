// 3.5.6/3.5.7 Clone Formatting: the toolbar brush and right-click → Clone
// Formatting copy the formatting of the paragraph at the cursor to the
// paragraph clicked, or every paragraph dragged across; a double-click keeps
// it on and Esc puts it down. The target keeps its own character formatting
// (bold, italic, color, highlight, links); only a font or size over all of its
// text, which acts as its paragraph font, gives way to the source's.
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { _electron } from 'playwright-core';

const app = await _electron.launch({
  args: [process.env.FD_TEST_ENTRY || '.', '--no-sandbox', '--disable-gpu'],
  env: { ...process.env, FD_PORTABLE_DIR: mkdtempSync(join(tmpdir(), 'fd-painter-profile-')) },
});
setTimeout(() => { console.error('Timed out'); process.exit(2); }, 120000).unref();
const errors = [];
let checks = 0;
const check = (label, ok, detail = '') => { assert.ok(ok, label + (detail ? ' ' + detail : '')); console.log('PASS ' + label); checks++; };

try {
  const p = await app.firstWindow();
  p.setDefaultTimeout(8000);
  p.on('pageerror', e => errors.push(e.message));
  await p.locator('#toolbar [data-item=bold]').waitFor();
  const load = () => p.evaluate(() => {
    const t = (text, marks) => marks ? { type: 'text', text, marks } : { type: 'text', text };
    window.__firstDraft.editor.setJSON({ type: 'doc', content: [
      { type: 'heading', attrs: { level: 2, textAlign: 'center' }, content: [t('Centered heading')] },
      // The source: a user-defined style, an indent, and a font over all of its text.
      { type: 'paragraph', attrs: { fdStyle: 'my-block-quote', fdDirect: { indentEm: 2 } }, content: [
        t('Source words in a quote.', [{ type: 'textStyle', attrs: { color: null, fontFamily: 'Georgia', fontSize: null } }])] },
      // The target, as imported: a font over all of its text, and its own words.
      { type: 'paragraph', attrs: { fdDirect: { firstLineEm: 1.5 } }, content: [
        t('Target ', [{ type: 'fdInlineDirect', attrs: { props: { fontFamily: 'Courier New' } } }]),
        t('bold', [{ type: 'bold' }, { type: 'fdInlineDirect', attrs: { props: { fontFamily: 'Courier New' } } }]),
        t(' and ', [{ type: 'fdInlineDirect', attrs: { props: { fontFamily: 'Courier New' } } }]),
        t('italic', [{ type: 'italic' }, { type: 'fdInlineDirect', attrs: { props: { fontFamily: 'Courier New' } } }]),
        t(' with ', [{ type: 'fdInlineDirect', attrs: { props: { fontFamily: 'Courier New' } } }]),
        t('crimson', [{ type: 'textStyle', attrs: { color: '#aa0000', fontFamily: null, fontSize: null } }, { type: 'fdInlineDirect', attrs: { props: { fontFamily: 'Courier New' } } }]),
        t(' and ', [{ type: 'fdInlineDirect', attrs: { props: { fontFamily: 'Courier New' } } }]),
        t('marked', [{ type: 'highlight', attrs: { color: '#ffee00' } }, { type: 'fdInlineDirect', attrs: { props: { fontFamily: 'Courier New' } } }]),
        t(' and a ', [{ type: 'fdInlineDirect', attrs: { props: { fontFamily: 'Courier New' } } }]),
        t('link', [{ type: 'link', attrs: { href: 'https://example.com/', target: null } }, { type: 'fdInlineDirect', attrs: { props: { fontFamily: 'Courier New' } } }]),
        t('.', [{ type: 'fdInlineDirect', attrs: { props: { fontFamily: 'Courier New' } } }])] },
      { type: 'paragraph', content: [t('Second plain paragraph.')] },
      { type: 'paragraph', content: [t('Third plain paragraph.')] },
    ] }, { resetHistory: true });
  });
  await load();
  const ed = f => p.evaluate(f);
  const find = text => p.evaluate(t => { let at = null; window.__firstDraft.editor.state.doc.descendants((n, pos) => { if (at == null && n.isText && n.text.includes(t)) at = pos + n.text.indexOf(t); }); return at; }, text);
  const marksOf = text => p.evaluate(t => { let marks = null; window.__firstDraft.editor.state.doc.descendants(n => { if (marks == null && n.isText && n.text.includes(t)) marks = n.marks.map(m => m.type.name + (m.attrs.color ? ':' + m.attrs.color : '') + (m.attrs.fontFamily ? ':' + m.attrs.fontFamily : '') + (m.attrs.props ? ':' + JSON.stringify(m.attrs.props) : '')).sort(); }); return marks; }, text);
  const block = i => p.evaluate(i => { const n = window.__firstDraft.editor.state.doc.child(i); return { type: n.type.name, ...n.attrs }; }, i);
  const coords = pos => p.evaluate(pos => { const c = window.__firstDraft.editor.view.coordsAtPos(pos); return { x: (c.left + c.right) / 2, y: (c.top + c.bottom) / 2 }; }, pos);
  const clickAt = async pos => {
    const c = await coords(pos);
    await p.mouse.click(c.x + 1, c.y);
    await p.waitForTimeout(80);
  };
  const caret = pos => p.evaluate(pos => { const e = window.__firstDraft.editor; e.commands.select(pos, pos); e.focus(); }, pos);
  const brush = p.locator('#toolbar [data-item="formatPainter"]');
  const painting = () => ed(() => document.querySelector('#editor .ProseMirror').classList.contains('fd-painting'));

  check('The brush sits between Font Size and Clear Formatting', await p.evaluate(() => {
    const items = [...document.querySelectorAll('#toolbar [data-item]')].map(e => e.dataset.item);
    const at = items.indexOf('formatPainter');
    return items[at - 1] === 'fontSize' && items[at + 1] === 'clearFormatting';
  }));
  check('The brush uses the Fluent paint brush icon', await brush.locator('use').getAttribute('href') === '#fd-icon-paint_brush');

  // Cursor in the source, brush, one click anywhere in the target paragraph.
  await caret((await find('Source')) + 2);
  await brush.click();
  check('Choosing the brush turns the pointer into a brush and marks the button', await painting() && await brush.getAttribute('aria-pressed') === 'true');
  await clickAt((await find('Target')) + 2);
  const painted = await block(2);
  check('One click gives the whole target the source paragraph style', painted.fdStyle === 'my-block-quote', JSON.stringify(painted));
  check('…and its indent and font, as paragraph formatting', painted.fdDirect?.indentEm === 2 && painted.fdDirect?.fontFamily === 'Georgia', JSON.stringify(painted.fdDirect));
  check('…replacing the target paragraph\'s own indent', painted.fdDirect?.firstLineEm === undefined, JSON.stringify(painted.fdDirect));
  check('The imported font over all of the target\'s text gives way', JSON.stringify(await marksOf('Target ')) === '[]', JSON.stringify(await marksOf('Target ')));
  check('Bold survives', JSON.stringify(await marksOf('bold')) === JSON.stringify(['bold']), JSON.stringify(await marksOf('bold')));
  check('Italic survives', JSON.stringify(await marksOf('italic')) === JSON.stringify(['italic']), JSON.stringify(await marksOf('italic')));
  check('Font color survives', JSON.stringify(await marksOf('crimson')) === JSON.stringify(['textStyle:#aa0000']), JSON.stringify(await marksOf('crimson')));
  check('Highlight survives', JSON.stringify(await marksOf('marked')) === JSON.stringify(['highlight:#ffee00']), JSON.stringify(await marksOf('marked')));
  check('Links survive', (await marksOf('link'))?.includes('link'));
  check('The source text is untouched', (await marksOf('Source'))?.includes('textStyle:Georgia') && (await block(1)).fdDirect?.fontFamily === undefined);
  check('Other paragraphs are untouched', (await block(3)).fdStyle == null && (await block(3)).fdDirect == null);
  check('After one use the brush is put down', !(await painting()) && await brush.getAttribute('aria-pressed') === 'false');
  await p.keyboard.press('Control+z');
  check('Undo reverses a painting in one step', (await block(2)).fdDirect?.firstLineEm === 1.5 && (await block(2)).fdStyle == null &&
    (await marksOf('Target '))?.some(m => m.includes('Courier New')));

  // Dragging across paragraphs paints each of them whole.
  await caret((await find('Source')) + 2);
  await brush.click();
  const a = await coords((await find('Second')) + 3), b = await coords((await find('Third')) + 3);
  await p.mouse.move(a.x, a.y); await p.mouse.down(); await p.mouse.move(b.x, b.y, { steps: 5 }); await p.mouse.up();
  await p.waitForTimeout(80);
  check('Dragging paints every paragraph dragged across', (await block(3)).fdStyle === 'my-block-quote' && (await block(4)).fdStyle === 'my-block-quote');
  check('…and not the ones before', (await block(2)).fdStyle == null);

  // Double-click keeps it on; Esc puts it down.
  await load();
  await caret((await find('Source')) + 2);
  await brush.dblclick();
  check('Double-clicking the brush keeps it on', await brush.getAttribute('aria-pressed') === 'true');
  await clickAt((await find('Second')) + 2);
  await clickAt((await find('Third')) + 2);
  check('…for several paragraphs in a row', (await block(3)).fdStyle === 'my-block-quote' && (await block(4)).fdStyle === 'my-block-quote' &&
    await brush.getAttribute('aria-pressed') === 'true');
  await p.keyboard.press('Escape');
  check('Esc puts the brush down', await brush.getAttribute('aria-pressed') === 'false');
  await clickAt((await find('Target')) + 2);
  check('…and clicking afterwards paints nothing', (await block(2)).fdStyle == null);

  // A heading source makes the target a heading of the same level and alignment.
  await caret((await find('Centered')) + 2);
  await brush.click();
  await clickAt((await find('Target')) + 2);
  const h = await block(2);
  check('Cloning a heading makes the target that heading', h.type === 'heading' && h.level === 2 && h.textAlign === 'center', JSON.stringify(h));
  check('…still keeping its bold, italic, color and highlight', (await marksOf('italic'))?.includes('italic') && (await marksOf('crimson'))?.includes('textStyle:#aa0000') &&
    (await marksOf('marked'))?.includes('highlight:#ffee00') && (await marksOf('bold'))?.includes('bold'));

  // Right-click → Clone Formatting picks up the paragraph where you clicked.
  await load();
  const src = await coords((await find('Source')) + 2);
  await p.mouse.click(src.x, src.y, { button: 'right' });
  const row = p.locator('.fd-menu-popup').getByText('Clone Formatting', { exact: true });
  await row.waitFor();
  await row.click();
  check('Right-click → Clone Formatting turns the brush on', await brush.getAttribute('aria-pressed') === 'true');
  await clickAt((await find('Second')) + 2);
  check('…and the next paragraph clicked takes the formatting', (await block(3)).fdStyle === 'my-block-quote' && (await block(3)).fdDirect?.indentEm === 2);

  check('No renderer errors', errors.length === 0, JSON.stringify(errors));
  console.log(`\n${checks} Clone Formatting checks passed.`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  app.process().kill('SIGKILL');
  process.exit(process.exitCode ?? 0);
}

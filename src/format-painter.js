// Clone Formatting (3.5.6, reworked in 3.5.7), the LibreOffice way, for
// paragraphs. Put the cursor in a paragraph and choose the brush on the
// toolbar, or right-click → Clone Formatting; the pointer turns into a
// brush, and the next paragraph you click (or every paragraph you drag
// across) takes that paragraph's formatting. Double-click the brush to keep
// it on for several paragraphs; Esc or another click on the brush puts it
// down.
//
// What is copied is the paragraph's look: its paragraph style (built-in,
// user-defined or imported), heading level, alignment, line spacing, indents
// and spacing, and the paragraph's own one-off formatting, including a font,
// size, color, bold, italic or underline that covers the whole source
// paragraph. That last part is written as paragraph formatting, not as marks
// on the text.
//
// What survives on the target is its character formatting: bold, italic,
// underline, strikethrough, color, highlight, superscript and subscript,
// character styles, links, comments and notes on some or all of its words.
// Only a font or size that covers the target's whole text is taken off,
// because that acts as the paragraph's font (imported documents often carry
// one) and would hide the source's.
import { cleanProps } from './style-catalog.js';
import { runFormat, stripRuns } from './paragraph-format.js';

const PARAGRAPH_TYPES = ['paragraph', 'heading'];
// What a run covering a whole paragraph contributes to the paragraph's look.
const RUN_KEYS = ['fontFamily', 'fontSizePt', 'bold', 'italic', 'underline', 'color'];
// What is taken off the target's whole text before it is painted.
const FONT_KEYS = ['fontFamily', 'fontSizePt'];

const textRuns = node => {
  const out = [];
  node.forEach(child => { if (child.isText && child.text.trim()) out.push(child); });
  return out;
};

// Imported one-off character formatting (fdInlineDirect) that every
// character of the paragraph shares, key by key.
function wholeInline(node, keys) {
  const runs = textRuns(node);
  if (!runs.length) return {};
  const props = runs.map(t => t.marks.find(m => m.type.name === 'fdInlineDirect')?.attrs.props || null);
  if (props.some(p => !p)) return {};
  const out = {};
  for (const key of keys) {
    const value = props[0][key];
    if (value != null && props.every(p => JSON.stringify(p[key]) === JSON.stringify(value))) out[key] = value;
  }
  return out;
}

// The textblock at a position, with its position, or null.
function blockAt(doc, pos) {
  const $pos = doc.resolve(Math.max(0, Math.min(pos, doc.content.size)));
  for (let d = $pos.depth; d > 0; d--)
    if ($pos.node(d).isTextblock) return { node: $pos.node(d), pos: $pos.before(d) };
  return null;
}

function sourceAt(state, pos) {
  const block = blockAt(state.doc, pos);
  if (!block || !PARAGRAPH_TYPES.includes(block.node.type.name)) return null;
  const { node } = block;
  const own = cleanProps(node.attrs.fdDirect || {});
  const runs = { ...wholeInline(node, RUN_KEYS), ...runFormat(node, own.fontSizePt || 12) };
  for (const key of RUN_KEYS) if (runs[key] !== undefined && own[key] === undefined) own[key] = runs[key];
  const direct = cleanProps(own);
  return {
    type: node.type,
    attrs: {
      fdStyle: node.attrs.fdStyle ?? null,
      fdDirect: Object.keys(direct).length ? direct : null,
      textAlign: node.attrs.textAlign ?? null,
      lineHeight: node.attrs.lineHeight ?? null,
      ...(node.type.name === 'heading' ? { level: node.attrs.level } : {}),
    },
  };
}

// Every paragraph or heading the range touches.
function blocksIn(doc, from, to) {
  const out = [];
  doc.nodesBetween(from, Math.max(from, to), (node, pos) => {
    if (!node.isTextblock) return true;
    if (PARAGRAPH_TYPES.includes(node.type.name)) out.push(pos);
    return false;
  });
  if (!out.length) { const b = blockAt(doc, from); if (b && PARAGRAPH_TYPES.includes(b.node.type.name)) out.push(b.pos); }
  return out;
}

// Take a font or size that covers the whole paragraph off its imported
// one-off character formatting, keeping the rest of each mark.
function stripInline(tr, pos, keys) {
  const node = tr.doc.nodeAt(pos), type = tr.doc.type.schema.marks.fdInlineDirect;
  if (!node || !type || !keys.length) return;
  const from = pos + 1, to = pos + node.nodeSize - 1;
  tr.doc.nodesBetween(from, to, (child, at) => {
    const mark = child.isText && child.marks.find(m => m.type === type);
    if (!mark) return;
    const props = { ...mark.attrs.props };
    for (const key of keys) delete props[key];
    const end = at + child.nodeSize;
    tr.removeMark(at, end, type);
    if (Object.keys(props).length) tr.addMark(at, end, type.create({ props }));
  });
}

function paintBlock(tr, source, pos) {
  let node = tr.doc.nodeAt(pos);
  // A font or size over all of the target's text is its paragraph font.
  const fontRuns = Object.keys(runFormat(node)).filter(key => FONT_KEYS.includes(key));
  if (fontRuns.length) stripRuns(tr, pos, fontRuns);
  stripInline(tr, pos, Object.keys(wholeInline(tr.doc.nodeAt(pos), FONT_KEYS)));
  node = tr.doc.nodeAt(pos);
  const $pos = tr.doc.resolve(pos), index = $pos.index();
  // A heading cannot open a list item; there the target stays a paragraph.
  const type = $pos.parent.canReplaceWith(index, index + 1, source.type) ? source.type : node.type;
  const attrs = { ...node.attrs, ...source.attrs };
  if (type.name !== 'heading') delete attrs.level;
  const allowed = Object.fromEntries(Object.entries(attrs).filter(([key]) => type.spec.attrs?.[key] !== undefined));
  tr.setNodeMarkup(pos, type, allowed);
}

export function attachFormatPainter(editor, { onChange = () => {}, status = () => {} } = {}) {
  const view = editor.view;
  let source = null, sticky = false;
  // The brush on the toolbar and the one in the Control Panel.
  const buttons = () => document.querySelectorAll('[data-item="formatPainter"]');

  function show() {
    view.dom.classList.toggle('fd-painting', !!source);
    for (const b of buttons()) {
      b.classList.toggle('fd-painter-on', !!source);
      b.setAttribute('aria-pressed', String(!!source));
    }
  }
  function pickUp(pos = editor.state.selection.from, keep = false) {
    if (!editor.isEditable) return;
    const found = sourceAt(editor.state, pos);
    if (!found) { status('Clone Formatting copies a paragraph or heading. Put the cursor in one first.'); return; }
    source = found;
    sticky = keep;
    show();
    status(keep ? 'Clone Formatting is on until you press Esc or click the brush.' : 'Click a paragraph, or drag across several, to give it this formatting.');
  }
  function putDown() {
    if (!source) return;
    source = null;
    sticky = false;
    show();
  }

  // The brush paints when the mouse button is released over the text.
  let pressed = false;
  view.dom.addEventListener('mousedown', event => {
    // Not on a section break, which has buttons of its own.
    if (source && event.button === 0 && !event.target.closest('.fd-section-break')) pressed = true;
  }, true);
  document.addEventListener('mouseup', () => {
    if (!pressed) return;
    pressed = false;
    if (!source) return;
    // Let the editor settle the selection the click or drag made first.
    setTimeout(() => {
      if (!source) return;
      const { selection, doc } = editor.state;
      const tr = editor.state.tr;
      for (const pos of blocksIn(doc, selection.from, selection.to)) paintBlock(tr, source, pos);
      if (tr.docChanged) { view.dispatch(tr.scrollIntoView()); onChange(); }
      if (!sticky) putDown();
      view.focus();
    });
  });
  document.addEventListener('keydown', event => {
    if (source && event.key === 'Escape') { putDown(); event.preventDefault(); }
  }, true);

  return {
    // The toolbar brush: one click picks up the formatting for one use, a
    // second click puts it down, and a double-click keeps it on.
    toggle() { if (source) putDown(); else pickUp(); },
    keepOn() { pickUp(editor.state.selection.from, true); },
    pickUp,
    putDown,
    get active() { return !!source; },
    get sticky() { return sticky; },
    // The toolbar or panel was rebuilt: show the brush's state on the new buttons.
    refresh: show,
  };
}

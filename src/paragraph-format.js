// Right-click paragraph formatting (3.3.0): Paragraph…, Update Style to Match
// and New Style from Paragraph…. Edit Style… (3.5.3) lives in renderer.js.
//
// Ad hoc paragraph formatting lives in the same places that formatting from
// imported Writer documents already did, so screen, ODT, HTML and the
// clipboard need nothing new:
//   - fdDirect on the block (font, size, bold/italic/underline, colors,
//     spacing, indents, and "left" when it differs from the style);
//   - Stilo's own textAlign and lineHeight attributes for the rest of
//     alignment and line spacing, so the toolbar buttons stay in step.
// Formatting that covers a whole paragraph's text from the toolbar (bold,
// italic, underline, font, size, color) counts as the paragraph's own
// formatting too, the way Word reads it.
import { getManifest, resolved, cleanProps, mapped, builtInProps, headingScales } from './style-catalog.js';
import { formatFields } from './styles.js';
import { pt } from './units.js';

const blockTypes = ['paragraph', 'heading', 'codeBlock'];
const markKeys = ['bold', 'italic', 'underline'];
const textStyleKeys = { color: 'color', fontFamily: 'fontFamily', fontSizePt: 'fontSize' };
const runKeys = [...markKeys, ...Object.keys(textStyleKeys)];

// The paragraphs the selection touches, first to last.
export function paragraphBlocks(state) {
  const blocks = [];
  const { from, to, $from } = state.selection;
  const add = (node, pos) => {
    if (node.isTextblock && blockTypes.includes(node.type.name)) blocks.push({ node, pos });
  };
  // Ctrl+A selects the document node's full content. Its endpoints share
  // the document as their parent, so it still needs a block traversal.
  if ($from.parent.isTextblock && $from.sameParent(state.selection.$to)) {
    add($from.parent, $from.before());
    return blocks;
  }
  state.doc.nodesBetween(from, to, (node, pos) => {
    if (node.isTextblock) { add(node, pos); return false; }
    return true;
  });
  return blocks;
}

function roleAt(state, node, pos) {
  if (node.type.name === 'codeBlock') return 'codeBlock';
  if (node.type.name === 'heading') return 'h' + node.attrs.level;
  const $p = state.doc.resolve(pos);
  for (let d = $p.depth; d > 0; d--) if ($p.node(d).type.name === 'blockquote') return 'quote';
  return 'paragraph';
}

// The named style a block shows, or null for a role the style set lacks.
export function blockStyle(state, node, pos) {
  const m = getManifest();
  if (m.styles[node.attrs.fdStyle]?.kind === 'paragraph') return node.attrs.fdStyle;
  const role = roleAt(state, node, pos);
  return role === 'paragraph' ? 'body' : mapped(role) || null;
}

// What an empty field in the Paragraph dialog falls back to.
export function styleValues(state, node, pos) {
  const id = blockStyle(state, node, pos);
  if (id) return resolved(id);
  const body = { ...builtInProps('paragraph'), ...resolved('body') };
  if (node.type.name === 'heading')
    return { ...body, bold: true, fontSizePt: Math.round(body.fontSizePt * headingScales[node.attrs.level - 1] * 100) / 100 };
  return body;
}

function unquote(family) {
  const m = /^\s*(["'])(.*)\1\s*$/.exec(family);
  return m && !m[2].includes(m[1]) ? m[2] : family.trim();
}

// Toolbar formatting that covers every character of the paragraph.
export function runFormat(node, size = 12) {
  const texts = [];
  node.forEach((child) => { if (child.isText && child.text.trim()) texts.push(child); });
  const props = {};
  if (!texts.length) return props;
  for (const key of markKeys) {
    const values = texts.map(t => {
      const mark = type => t.marks.find(m => m.type.name === type);
      return mark(key) ? true : mark('fdCharacter')?.attrs.local?.[key] ?? mark('fdInlineDirect')?.attrs.props[key];
    });
    if (values[0] !== undefined && values.every(v => v === values[0])) props[key] = values[0];
  }
  const ts = (t) => t.marks.find((m) => m.type.name === 'textStyle')?.attrs || {};
  for (const [key, attr] of Object.entries(textStyleKeys)) {
    const value = ts(texts[0])[attr];
    if (!value || !texts.every((t) => ts(t)[attr] === value)) continue;
    if (key === 'fontSizePt') {
      const n = pt(value, size);
      if (n) props.fontSizePt = Math.round(n * 100) / 100;
    } else props[key] = key === 'fontFamily' ? unquote(value) : value;
  }
  return cleanProps(props);
}

// The paragraph's own formatting, block-level and from the toolbar.
function blockDirect(node) {
  const direct = cleanProps(node.attrs.fdDirect || {});
  if (node.attrs.textAlign) direct.align = node.attrs.textAlign;
  if (node.attrs.lineHeight && Number(node.attrs.lineHeight) > 0) direct.lineHeight = Number(node.attrs.lineHeight);
  return direct;
}
export function ownFormat(state, node, pos) {
  const base = styleValues(state, node, pos);
  const direct = blockDirect(node);
  return { ...direct, ...runFormat(node, direct.fontSizePt || base.fontSizePt) };
}

// Remove toolbar formatting for the given keys from a paragraph's text.
export function stripRuns(tr, pos, keys) {
  const node = tr.doc.nodeAt(pos);
  if (!node) return;
  const from = pos + 1, to = pos + node.nodeSize - 1, schema = tr.doc.type.schema;
  for (const key of markKeys)
    if (keys.includes(key) && schema.marks[key]) tr.removeMark(from, to, schema.marks[key]);
  const effects = markKeys.filter(key => keys.includes(key));
  if (effects.length) tr.doc.nodesBetween(from, to, (child, at) => {
    if (!child.isText) return;
    for (const mark of child.marks) {
      const named = mark.type === schema.marks.fdCharacter;
      if (!named && mark.type !== schema.marks.fdInlineDirect) continue;
      const props = { ...(named ? mark.attrs.local : mark.attrs.props) };
      if (!effects.some(key => key in props)) continue;
      for (const key of effects) delete props[key];
      const end = at + child.nodeSize, any = Object.keys(props).length;
      tr.removeMark(at, end, mark);
      if (named || any) tr.addMark(at, end, mark.type.create(named
        ? { id: mark.attrs.id, local: any ? props : null } : { props }));
    }
  });
  const attrs = Object.entries(textStyleKeys).filter(([key]) => keys.includes(key)).map(([, a]) => a);
  const textStyle = schema.marks.textStyle;
  if (!attrs.length || !textStyle) return;
  tr.doc.nodesBetween(from, to, (child, at) => {
    const mark = child.isText && child.marks.find((m) => m.type === textStyle);
    if (!mark) return;
    const next = { ...mark.attrs };
    for (const a of attrs) next[a] = null;
    const end = at + child.nodeSize;
    if (Object.values(next).every((v) => v == null)) tr.removeMark(at, end, textStyle);
    else tr.addMark(at, end, textStyle.create(next));
  });
}

// Write the block-level part of `props` (only the keys in `keys`) onto a block.
function setBlockFormat(tr, pos, keys, props, styleProps) {
  const node = tr.doc.nodeAt(pos);
  const direct = cleanProps(node.attrs.fdDirect || {});
  let { textAlign, lineHeight } = node.attrs;
  for (const key of keys) {
    const value = props[key];
    const same = value === undefined || value === (styleProps[key] ?? builtInProps('paragraph')[key]);
    if (key === 'align') {
      delete direct.align;
      textAlign = null;
      if (!same) {
        // Stilo stores "left" as no alignment, so a left override that
        // differs from the style is kept with the paragraph's own formatting.
        if (value === 'left') direct.align = 'left';
        else textAlign = value;
      }
    } else if (key === 'lineHeight') {
      delete direct.lineHeight;
      lineHeight = same ? null : String(value);
    } else if (same) delete direct[key];
    else direct[key] = value;
  }
  const clean = cleanProps(direct);
  tr.setNodeMarkup(pos, null, {
    ...node.attrs,
    fdDirect: Object.keys(clean).length ? clean : null,
    textAlign: textAlign || null,
    lineHeight: lineHeight || null,
  });
}

// Remove all of a paragraph's own formatting (what the dialog shows).
function clearBlock(tr, pos, keys) {
  stripRuns(tr, pos, keys);
  const node = tr.doc.nodeAt(pos);
  tr.setNodeMarkup(pos, null, { ...node.attrs, fdDirect: null, textAlign: null, lineHeight: null });
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function element(tag, attrs = {}) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'text') el.textContent = v;
    else el.setAttribute(k, v);
  }
  return el;
}
function button(label, id, fn) {
  const b = element('button', { type: 'button', id, text: label });
  b.onclick = fn;
  return b;
}

// Right-click → Paragraph…: the style manager's Typography, Paragraph layout
// and Colors sections, applied to the selected paragraphs only.
export function openParagraphDialog({ editor, getFonts, spacing, onChange }) {
  if (document.getElementById('fd-paragraph-overlay')) return false;
  const { state } = editor, blocks = paragraphBlocks(state);
  if (!blocks.length) return false;
  const m = getManifest(), first = blocks[0];
  const styleId = blockStyle(state, first.node, first.pos);
  const defaults = styleValues(state, first.node, first.pos);
  // Show a value only when every selected paragraph shares it.
  const formats = blocks.map(({ node, pos }) => ownFormat(state, node, pos));
  const initial = {};
  for (const key of new Set(formats.flatMap(Object.keys)))
    if (formats.every((f) => same(f[key], formats[0][key]))) initial[key] = formats[0][key];
  const props = structuredClone(initial);

  const modal = element('dialog', {
    id: 'fd-paragraph-overlay',
    class: 'fd-dialog fd-styles fd-paragraph',
    'aria-labelledby': 'fd-paragraph-title',
  });
  const head = element('header', { class: 'fd-styles-head' });
  head.append(element('h2', { id: 'fd-paragraph-title', text: 'Paragraph' }),
    element('p', { class: 'fd-paragraph-style', id: 'fd-paragraph-style',
      text: (blocks.length > 1 ? blocks.length + ' paragraphs · ' : '') +
        'Style: ' + (m.styles[styleId]?.name || 'None') + '. Empty fields follow the style.' }));
  const form = element('div', { id: 'fd-style-form' });
  const colors = formatFields(form, props, defaults, { para: true, getFonts, spacing, inherit: 'Style' });
  const close = () => { modal.close(); modal.remove(); editor.view.focus(); };
  modal.addEventListener('cancel', (e) => {
    e.preventDefault();
    if (!colors.closePalette()) close();
  });
  function dispatch(build) {
    const tr = editor.state.tr;
    for (const { node, pos } of blocks) build(tr, pos, node);
    if (tr.docChanged) { editor.view.dispatch(tr.scrollIntoView()); onChange?.(); }
  }
  const clear = button('Clear paragraph formatting', 'fd-paragraph-clear', () => {
    dispatch((tr, pos, node) => clearBlock(tr, pos, Object.keys(runFormat(node))));
    close();
  });
  clear.className = 'fd-reset';
  clear.disabled = blocks.every(({ node }) =>
    !node.attrs.fdDirect && !node.attrs.textAlign && !node.attrs.lineHeight && !Object.keys(runFormat(node)).length);
  const ok = button('OK', 'fd-paragraph-ok', () => {
    for (const input of form.querySelectorAll('input')) if (!input.reportValidity()) return;
    const changed = [...new Set([...Object.keys(initial), ...Object.keys(props)])]
      .filter((key) => !same(initial[key], props[key]));
    const value = cleanProps(props);
    // An explicit "no color" survives cleanProps as null; an emptied field is undefined.
    for (const key of changed) if (!(key in props)) delete value[key];
    dispatch((tr, pos, node) => {
      const own = styleValues(editor.state, node, pos);
      stripRuns(tr, pos, changed.filter((key) => runKeys.includes(key)));
      setBlockFormat(tr, pos, changed, value, own);
    });
    close();
  });
  ok.className = 'fd-primary';
  const foot = element('div', { class: 'fd-actions fd-style-actions' });
  const left = element('div', { class: 'fd-style-buttons' }), right = element('div', { class: 'fd-style-buttons' });
  left.append(clear);
  right.append(button('Cancel', 'fd-paragraph-cancel', close), ok);
  foot.append(left, right);
  modal.append(head, form, foot);
  document.body.append(modal);
  modal.showModal();
  form.querySelector('[data-field="fontFamily"]').focus();
  return true;
}

// Right-click → Update Style to Match: what would change, for the prompt.
export function matchTarget(editor) {
  const { state } = editor, block = paragraphBlocks(state)[0];
  if (!block) return null;
  const id = blockStyle(state, block.node, block.pos);
  return { ...block, id, props: ownFormat(state, block.node, block.pos) };
}
// Copy the paragraph's own formatting into its style, then let the paragraph
// follow the style again. Style sheets are outside Ctrl+Z, hence the prompt.
export function updateStyleToMatch(editor, target, setStyleProps) {
  setStyleProps(target.id, target.props);
  const tr = editor.state.tr;
  clearBlock(tr, target.pos, Object.keys(runFormat(target.node)));
  if (tr.docChanged) editor.view.dispatch(tr);
}

// Right-click → New Style from Paragraph…: the starting point for the new
// style, and how to give it to the paragraph once the dialog is confirmed.
export function newStyleSeed(editor) {
  const target = matchTarget(editor);
  if (!target) return null;
  const m = getManifest(), base = target.id ? m.styles[target.id] : null;
  const role = base && base.role !== 'note' ? base.role
    : roleAt(editor.state, target.node, target.pos);
  const props = cleanProps({ ...(base ? base.props : {}), ...target.props });
  return { props, role, target };
}
export function stripOwnRuns(editor, target) {
  const tr = editor.state.tr;
  const node = tr.doc.nodeAt(target.pos);
  if (!node || node.type !== target.node.type) return;
  stripRuns(tr, target.pos, Object.keys(runFormat(node)));
  if (tr.docChanged) editor.view.dispatch(tr);
}

// The Control Panel's spacing buttons (3.6.0): one step up or down in line
// spacing, space above, space below or left indent, for every paragraph the
// selection touches. Like the Paragraph dialog, a value equal to the style's
// own is not kept, so the paragraph follows its style again.
export const PARAGRAPH_STEPS = {
  lineHeight: { step: 0.1, min: 1, max: 3 },
  spaceBeforeEm: { step: 0.25, min: 0, max: 10 },
  spaceAfterEm: { step: 0.25, min: 0, max: 10 },
  indentEm: { step: 2, min: 0, max: 40 },
};
// Text with no line spacing of its own is drawn at "normal", about 1.15.
const NORMAL_LEADING = 1.15;
const round = (n) => Math.round(n * 100) / 100;

function shownValue(state, node, pos, key) {
  const direct = blockDirect(node);
  const value = direct[key] ?? styleValues(state, node, pos)[key];
  if (key === 'lineHeight') return Number(value) > 0 ? Number(value) : null;
  return Number(value) || 0;
}
// The value at the cursor: a number, or null for "normal" line spacing.
export function paragraphValue(state, key) {
  const block = paragraphBlocks(state)[0];
  return block ? shownValue(state, block.node, block.pos, key) : undefined;
}
// Where one step from `value` lands, or null at the end of the range.
export function nextStep(key, value, direction) {
  const { step, min, max } = PARAGRAPH_STEPS[key];
  const from = value ?? NORMAL_LEADING;
  const units = from / step;
  const next = round((direction > 0 ? Math.floor(units + 1e-6) + 1 : Math.ceil(units - 1e-6) - 1) * step);
  if (direction > 0 ? from >= max - 1e-6 : from <= min + 1e-6) return null;
  return Math.min(max, Math.max(min, next));
}
export function stepParagraph(editor, key, direction) {
  if (!editor.isEditable || !PARAGRAPH_STEPS[key]) return false;
  const { state } = editor, tr = state.tr;
  for (const { node, pos } of paragraphBlocks(state)) {
    const next = nextStep(key, shownValue(state, node, pos, key), direction);
    if (next === null) continue;
    setBlockFormat(tr, pos, [key], { [key]: next }, styleValues(state, node, pos));
  }
  if (!tr.docChanged) return false;
  editor.view.dispatch(tr.scrollIntoView());
  return true;
}

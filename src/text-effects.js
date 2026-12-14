// Resolve the same text attributes for buttons, shortcuts and the Format menu.
// A missing direct attribute follows the character style, then the paragraph.
import { characterProps, effectKeys, getManifest, mapped, resolved } from './style-catalog.js';
import { styleValues } from './paragraph-format.js';

const words = new Intl.Segmenter(undefined, { granularity: 'word' });
export function wordAtCursor({ selection }) {
  const cursor = selection.$cursor;
  if (!cursor || !cursor.parentOffset || cursor.parentOffset === cursor.parent.content.size) return null;
  // Preserve model offsets across inline objects, links and changes of style.
  const text = cursor.parent.textBetween(0, cursor.parent.content.size, '', '\ufffc');
  const part = words.segment(text).containing(cursor.parentOffset);
  if (!part?.isWordLike || part.index === cursor.parentOffset) return null;
  const from = cursor.start() + part.index;
  return { from, to: from + part.segment.length };
}

function paragraph(state, pos, note) {
  const $pos = state.doc.resolve(pos), node = $pos.parent;
  const id = note && !node.attrs.fdStyle && node.type.name === 'paragraph' && mapped('note');
  const base = id ? resolved(id) : styleValues(state, node, $pos.before());
  return { ...base, ...node.attrs.fdDirect };
}

function read(marks, base, key) {
  const named = marks.find(m => m.type.name === 'fdCharacter');
  const id = named?.attrs.id || (marks.some(m => m.type.name === 'code') && mapped('inlineCode'));
  const style = id && getManifest().styles[id];
  const inherited = (style ? characterProps(style, base)[key] : undefined) ?? base[key] ?? false;
  const inline = marks.find(m => m.type.name === 'fdInlineDirect');
  const actual = marks.some(m => m.type.name === key) ||
    (named?.attrs.local?.[key] ?? inline?.attrs.props?.[key] ?? inherited);
  return { inherited, actual };
}

// Keep each change a single undo step. Skip non-text nodes and inline code
// that excludes formatting. A mixed selection is uniformly turned on first.
function visit(state, key, note, range, fn) {
  let found = false, done = false, parent, base;
  const type = state.schema.marks[key];
  const allowed = (node, marks) => node.type.allowsMarkType(type) &&
    !marks.some(m => m.type !== type && m.type.excludes(type));
  if (!range && state.selection.empty) {
    const { $from } = state.selection;
    const marks = state.storedMarks ?? $from.marks();
    if (!$from.parent.isTextblock || !allowed($from.parent, marks)) return false;
    fn(marks, read(marks, paragraph(state, $from.pos, note), key));
    return true;
  }
  const ranges = range ? [range] : state.selection.ranges.map(r => ({ from: r.$from.pos, to: r.$to.pos }));
  for (const { from, to } of ranges) {
    if (done) break;
    state.doc.nodesBetween(from, to, (node, pos, block) => {
      if (done) return false;
      if (!node.isText || !allowed(block, node.marks)) return;
      if (block !== parent) { parent = block; base = paragraph(state, pos, note); }
      found = true;
      done = fn(node.marks, read(node.marks, base, key), Math.max(pos, from), Math.min(to, pos + node.nodeSize)) === false;
    });
  }
  return found;
}
export function effectActive(state, key, note = false, range = null) {
  let active = true;
  return visit(state, key, note, range, (_, look) => (active = look.actual)) && active;
}
function changeEffect(state, dispatch, key, note, value) {
  if (!dispatch) return visit(state, key, note, null, () => false);
  const word = value === undefined ? wordAtCursor(state) : null;
  const wanted = value ?? !effectActive(state, key, note, word);
  const tr = state.tr, { fdInlineDirect, fdCharacter } = state.schema.marks;
  const type = state.schema.marks[key];
  const found = visit(state, key, note, word, (marks, { inherited, actual }, from, to) => {
    if (actual === wanted) return;
    const named = fdCharacter.isInSet(marks);
    let next = type.removeFromSet(marks);
    // Remove only this attribute. Both imported character-local properties
    // and standalone direct properties can carry explicit off values.
    for (const kind of [fdInlineDirect, fdCharacter]) {
      const old = kind.isInSet(marks);
      if (!old && (kind === fdCharacter || named)) continue;
      const props = { ...(kind === fdCharacter ? old.attrs.local : old?.attrs.props) };
      delete props[key];
      if (!wanted && inherited && (kind === fdCharacter || !named)) props[key] = false;
      const any = Object.keys(props).length;
      next = kind.removeFromSet(next);
      if (kind === fdCharacter) next = kind.create({ id: old.attrs.id, local: any ? props : null }).addToSet(next);
      else if (any) next = kind.create({ props }).addToSet(next);
    }
    if (wanted && !inherited) next = type.create().addToSet(next);
    if (from === undefined) tr.setStoredMarks(next);
    else {
      for (const mark of marks) if (!mark.isInSet(next)) tr.removeMark(from, to, mark);
      for (const mark of next) if (!mark.isInSet(marks)) tr.addMark(from, to, mark);
    }
  });
  if (tr.docChanged || tr.storedMarksSet) dispatch(tr.scrollIntoView());
  return found;
}

export function effectExtension(ext, note) {
  const key = ext.name;
  if (!effectKeys.includes(key)) return ext;
  const name = key[0].toUpperCase() + key.slice(1);
  const command = value => () => (state, dispatch) => changeEffect(state, dispatch, key, note, value);
  return { ...ext, spec: { ...ext.spec, commands: context => ({
    ...ext.spec.commands(context),
    ['toggle' + name]: command(),
    ['set' + name]: command(true),
    ['unset' + name]: command(false),
  }) } };
}

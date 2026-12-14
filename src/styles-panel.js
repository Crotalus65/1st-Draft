// The style catalog belongs to the document. The name applies a style,
// while the two commands below it act on that specific definition.
import { builtInProps, cleanProps, stylePreviewCSS, follows, getManifest, mapped, characterProps, effectKeys, setEffect, setStyleProps } from './style-catalog.js';
import { currentCharacter, currentParagraph, setCharacter, setParagraph } from './named-styles.js';
import { matchTarget, paragraphBlocks, updateStyleToMatch, styleValues } from './paragraph-format.js';
import { pt } from './units.js';

const button = (text, label) => {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = text;
  b.setAttribute('aria-label', label);
  return b;
};

// Read author formatting, never the screen's dark-mode colors or zoom.
// Following styles inherit the enclosing paragraph's font and size.
function characterSample(state, target) {
  const { from, to, empty, $from, $to } = state.selection;
  if (empty || !$from.sameParent($to) || !$from.parent.isTextblock) return null;
  const block = $from.parent;
  const base = { ...styleValues(state, block, $from.before()), ...block.attrs.fdDirect };
  const keys = Object.keys(builtInProps('character'));
  let sample, mixed = false;
  state.doc.nodesBetween(from, to, node => {
    if (!node.isText) { if (node.isLeaf) mixed = true; return; }
    const mark = name => node.marks.find(m => m.type.name === name);
    const named = mark('fdCharacter')?.attrs.id || (mark('code') && mapped('inlineCode'));
    const style = getManifest().styles[named];
    const inline = { ...(style ? characterProps(style, base) : {}), ...mark('fdInlineDirect')?.attrs.props,
      ...mark('fdCharacter')?.attrs.local };
    const text = mark('textStyle')?.attrs;
    if (text?.fontFamily) inline.fontFamily = text.fontFamily.replace(/^(['"])(.*)\1$/, '$2');
    if (text?.fontSize) inline.fontSizePt = pt(text.fontSize, inline.fontSizePt || base.fontSizePt);
    if (text?.color) inline.color = text.color;
    if (mark('highlight')) inline.background = mark('highlight').attrs.color || '#ffff00';
    for (const k of ['bold', 'italic', 'underline']) if (mark(k)) inline[k] = true;
    const actual = { ...builtInProps('character'), ...base, ...inline };
    const signature = JSON.stringify(keys.map(k => actual[k]));
    if (sample && sample.signature !== signature) mixed = true;
    const values = follows(target) ? { ...builtInProps('character'), ...inline } : actual;
    const props = cleanProps(Object.fromEntries(keys.map(k => [k, values[k]])));
    if (follows(target)) {
      delete props.fontFamily;
      delete props.fontSizePt;
    }
    const modes = {};
    for (const key of effectKeys) {
      const reversed = style?.effects?.[key] === 'reverse' && actual[key] !== base[key];
      modes[key] = reversed ? 'reverse' : follows(target) && inline[key] === undefined ? 'inherit' : actual[key] ? 'on' : 'off';
    }
    sample = { signature, props, modes };
  });
  return mixed ? null : sample;
}

export function attachStylesPanel(editor, { edit, confirm, changed, status, onClosed }) {
  const section = document.getElementById('fd-style-panel');
  const groups = new Map(), rows = new Map();
  let closed = new Set(), stale = true;
  function update(id) {
    const style = getManifest().styles[id];
    if (!style || !editor.isEditable) return;
    let commit;
    if (style.kind === 'paragraph') {
      const source = matchTarget(editor);
      if (!source || paragraphBlocks(editor.state).length !== 1)
        return status('Place the cursor in a single paragraph to match its formatting.');
      if (source.id === id) {
        if (!Object.keys(source.props).length) return status('This paragraph already matches ' + style.name + '.');
        commit = () => updateStyleToMatch(editor, source, setStyleProps);
      } else {
        // Updating a different style must leave the source paragraph and the
        // destination's name and role (for example Heading 2) intact.
        const props = cleanProps({ ...styleValues(editor.state, source.node, source.pos), ...source.props });
        commit = () => { style.props = props; };
      }
    } else {
      const sample = characterSample(editor.state, style);
      if (!sample) return status('Select text with uniform formatting in one paragraph.');
      commit = () => {
        setStyleProps(id, sample.props);
        if (style.role !== 'inlineCode')
          for (const key of effectKeys) setEffect(style, key, sample.modes[key]);
      };
    }
    confirm(style.name, () => { commit(); changed(); }, style.kind);
  }
  function expand() {
    for (const [kind, { head, list }] of groups) {
      list.hidden = closed.has(kind);
      head.setAttribute('aria-expanded', String(!list.hidden));
    }
  }
  for (const kind of ['paragraph', 'character']) {
    const singular = kind === 'paragraph' ? 'Paragraph Style' : 'Character Style';
    const name = singular + 's';
    const group = document.createElement('div'), bar = document.createElement('div');
    group.className = 'fd-control-group';
    group.dataset.kind = kind;
    bar.className = 'fd-control-bar';
    const title = document.createElement('h3'), head = button(name, name);
    head.className = 'fd-control-heading';
    head.insertAdjacentHTML('afterbegin', '<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2 4l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>');
    const list = document.createElement('div');
    list.id = 'fd-catalog-' + kind;
    head.setAttribute('aria-controls', list.id);
    head.onclick = () => {
      if (closed.has(kind)) closed.delete(kind); else closed.add(kind);
      expand();
      onClosed([...closed]);
    };
    const add = button('New ' + singular + '…', 'New ' + singular);
    add.className = 'fd-control-text';
    add.onclick = () => edit(kind, null);
    const entries = document.createElement('div');
    list.append(add, entries);
    title.append(head); bar.append(title); group.append(bar, list);
    section.querySelector('.fd-style-groups').append(group);
    groups.set(kind, { head, list, entries });
  }
  function markActive() {
    if (section.hidden) return;
    const paragraph = currentParagraph(editor), character = currentCharacter(editor);
    for (const [id, b] of rows) {
      const active = String(id === paragraph || id === character);
      if (b.getAttribute('aria-pressed') !== active) b.setAttribute('aria-pressed', active);
    }
  }
  function render() {
    if (section.hidden) return;
    if (stale) {
      const top = section.scrollTop;
      rows.clear();
      for (const { entries } of groups.values()) entries.replaceChildren();
      for (const [id, style] of Object.entries(getManifest().styles)) {
        const row = document.createElement('div');
        row.className = 'fd-catalog-row';
        row.dataset.styleId = id;
        const apply = button(style.name, 'Apply ' + style.name);
        apply.className = 'fd-catalog-name';
        apply.style.cssText = stylePreviewCSS(id);
        apply.onclick = () => {
          if (editor.isEditable) (style.kind === 'character' ? setCharacter : setParagraph)(editor, id);
          editor.focus();
        };
        rows.set(id, apply);
        const actions = document.createElement('div');
        const modify = button('Edit Style', 'Edit Style – ' + style.name);
        const match = button('Update Style to Match', 'Update Style to Match – ' + style.name);
        modify.onclick = () => edit(style.kind, id);
        match.onclick = () => update(id);
        actions.append(modify, match);
        row.append(apply, actions);
        groups.get(style.kind).entries.append(row);
      }
      expand();
      section.scrollTop = top;
      stale = false;
    }
    markActive();
  }
  section.addEventListener('mousedown', e => { if (e.target.closest('button')) e.preventDefault(); });
  editor.on('transaction', markActive);
  return {
    shown: render,
    refresh() { stale = true; render(); },
    setClosed(list) { closed = new Set(list); expand(); },
  };
}

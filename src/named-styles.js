import { defaultExtensions, defineExtension } from 'stilo-editor';
import { extendList, linkedListPlugin } from './list-styles.js';
import { effectExtension, wordAtCursor } from './text-effects.js';
import { textRunPlugin } from './style-runs.js';
import { Plugin, TextSelection } from 'prosemirror-state';
import { findWrapping, liftTarget } from 'prosemirror-transform';
import { splitBlockAs, lift, wrapIn } from 'prosemirror-commands';
import { getManifest, validId, mapped, cleanProps, declarations, inverseCSS } from './style-catalog.js';

export function styleId(el, kind) {
  const prefix = 'fd-' + kind + '-';
  const value = (el.getAttribute('data-type') || '')
    .split(/\s+/)
    .find((x) => x.startsWith(prefix))
    ?.slice(prefix.length);
  return validId(value) ? value : null;
}
function directProps(el) {
  const token = (el.getAttribute('data-type') || '').split(/\s+/).find((x) => x.startsWith('fd-f-'));
  if (token) {
    try {
      return cleanProps(JSON.parse(decodeURIComponent(token.slice(5))));
    } catch {}
  }
  return null;
}
export function directToken(props) {
  return 'fd-f-' + encodeURIComponent(JSON.stringify(cleanProps(props)));
}
export function restoreDirect(root) {
  for (const el of root.querySelectorAll('[data-type*="fd-f-"]')) {
    const props = directProps(el);
    if (props) el.style.cssText = declarations(props) + ';' +
      (el.matches('p,h1,h2,h3,h4,h5,h6,pre') ? inverseCSS(props) + ';' : '') + el.style.cssText;
  }
}
function extendBlock(ext) {
  const original = ext.spec;
  return {
    ...ext,
    spec: {
      ...original,
      nodes(options) {
        const nodes = original.nodes(options),
          block = nodes[ext.name];
        return {
          ...nodes,
          [ext.name]: {
            ...block,
            attrs: { ...block.attrs, fdStyle: { default: null }, fdDirect: { default: null } },
            parseDOM: block.parseDOM.map((rule) => ({
              ...rule,
              getAttrs(el) {
                const attrs = rule.getAttrs?.(el);
                if (attrs === false) return false;
                return { ...attrs, fdStyle: styleId(el, 'p'), fdDirect: directProps(el) };
              },
            })),
            toDOM(node) {
              const dom = block.toDOM(node),
                tokens = [];
              if (validId(node.attrs.fdStyle)) tokens.push('fd-p-' + node.attrs.fdStyle);
              if (node.attrs.fdDirect) tokens.push(directToken(node.attrs.fdDirect));
              if (!tokens.length) return dom;
              if (typeof dom[1] !== 'object' || Array.isArray(dom[1])) dom.splice(1, 0, {});
              dom[1]['data-type'] = tokens.join(' ');
              if (node.attrs.fdDirect)
                dom[1].style = declarations(node.attrs.fdDirect) + ';' + inverseCSS(node.attrs.fdDirect) + ';' + (dom[1].style || '');
              return dom;
            },
          },
        };
      },
    },
  };
}
export function blockRole(state) {
  const $p = state.selection.$from;
  if ($p.parent.type.name === 'codeBlock') return 'codeBlock';
  if ($p.parent.type.name === 'heading') return 'h' + $p.parent.attrs.level;
  for (let d = $p.depth; d > 0; d--) if ($p.node(d).type.name === 'blockquote') return 'quote';
  return 'paragraph';
}
export function currentParagraph(ed) {
  const id = ed.state.selection.$from.parent.attrs.fdStyle;
  if (getManifest().styles[id]) return id;
  const role = blockRole(ed.state);
  return role === 'paragraph' ? 'body' : mapped(role) || null;
}
export function currentCharacter(ed) {
  const { selection, storedMarks } = ed.state;
  // At the beginning of a selection, marks() can describe the unselected
  // character immediately before it. Read the first selected run instead.
  const marks = storedMarks || (!selection.empty && selection.$from.nodeAfter?.marks) || selection.$from.marks();
  return marks.find(m => m.type.name === 'fdCharacter')?.attrs.id ||
    (marks.some(m => m.type.name === 'code') ? mapped('inlineCode') : null);
}
export function setCharacter(ed, id) {
  const { state, view } = ed;
  const { fdCharacter, fdInlineDirect, code } = state.schema.marks;
  const type = id && id === mapped('inlineCode') ? code : fdCharacter;
  const mark = id ? type.create(type === fdCharacter ? { id } : null) : null;
  const tr = state.tr;
  const word = wordAtCursor(state);
  // Retain only the run's direct overrides when the named style changes.
  function replace(marks, replacement) {
    const local = { ...fdInlineDirect.isInSet(marks)?.attrs.props, ...fdCharacter.isInSet(marks)?.attrs.local };
    let next = code.removeFromSet(fdInlineDirect.removeFromSet(fdCharacter.removeFromSet(marks)));
    if (Object.keys(local).length) {
      if (replacement?.type === fdCharacter) replacement = fdCharacter.create({ id, local });
      else if (!replacement) next = fdInlineDirect.create({ props: local }).addToSet(next);
    }
    return replacement ? replacement.addToSet(next) : next;
  }
  if (state.selection.empty && !word) {
    if (!state.selection.$from.parent.type.allowsMarkType(type)) return false;
    tr.setStoredMarks(replace(state.storedMarks ?? state.selection.$from.marks(), currentCharacter(ed) === id ? null : mark));
  } else {
    const ranges = word ? [word] : state.selection.ranges.map(r => ({ from: r.$from.pos, to: r.$to.pos }));
    for (const { from, to } of ranges) {
      state.doc.nodesBetween(from, to, (node, pos, parent) => {
        if (!node.isText || !parent.type.allowsMarkType(type)) return;
        const start = Math.max(from, pos), end = Math.min(to, pos + node.nodeSize);
        const next = replace(node.marks, mark);
        for (const old of node.marks) if (!old.isInSet(next)) tr.removeMark(start, end, old);
        for (const item of next) if (!item.isInSet(node.marks)) tr.addMark(start, end, item);
      });
    }
  }
  view.dispatch(tr.scrollIntoView());
  return true;
}
export function setParagraph(ed, id) {
  const item = getManifest().styles[id];
  if (!item || item.kind !== 'paragraph') return false;
  const { view } = ed,
    dispatch = (tr) => view.dispatch(tr);
  const oldRole = blockRole(ed.state);
  if (oldRole === 'quote' && item.role !== 'quote') lift(ed.state, dispatch);
  if (oldRole !== 'quote' && item.role === 'quote')
    wrapIn(ed.schema.nodes.blockquote)(ed.state, dispatch);
  const { state } = ed,
    tr = state.tr;
  const type = item.role === 'codeBlock' ? ed.schema.nodes.codeBlock : /^h[1-6]$/.test(item.role) ? ed.schema.nodes.heading : ed.schema.nodes.paragraph;
  for (const range of state.selection.ranges) {
    state.doc.nodesBetween(range.$from.pos, range.$to.pos, (node, pos, parent, index) => {
      if (!node.isTextblock || node.type.name === 'figcaption') return;
      const target = parent.canReplaceWith(index, index + 1, type) ? type : node.type;
      const attrs = {
        ...node.attrs,
        fdStyle: id === 'body' ? null : id,
        fdDirect: null,
        textAlign: null,
        lineHeight: null,
      };
      if (target.name === 'heading') attrs.level = Number(item.role.slice(1)) || node.attrs.level || 1;
      if (node.type !== target && (node.type.name === 'codeBlock' || target.name === 'codeBlock')) {
        tr.setBlockType(tr.mapping.map(pos), tr.mapping.map(pos + node.nodeSize), target, attrs);
      } else tr.setNodeMarkup(tr.mapping.map(pos), target, attrs);
      return false;
    });
  }
  if (tr.steps.length) view.dispatch(tr.scrollIntoView());
  return true;
}
const splitNamedBlock = splitBlockAs(node => ({ type: node.type, attrs: node.attrs }));
function continueStyle(ed) {
  const { state, view } = ed, { $from, $to } = state.selection;
  const block = $from.parent;
  // A named style continues to the next paragraph; so does a plain
  // paragraph's own formatting from Paragraph… or the toolbar (3.3.0).
  // A heading does not (3.11.0): Enter at the end of any heading, with a
  // style of its own or typed with #, starts a Body Text paragraph, as the
  // editor does by itself. Enter inside a heading still splits it in two.
  const own = block.type.name === 'paragraph' &&
    (block.attrs.fdDirect || block.attrs.textAlign || block.attrs.lineHeight);
  if (!$from.sameParent($to) || block.type.name !== 'paragraph' ||
      (!getManifest().styles[block.attrs.fdStyle] && !own)) return false;
  // Keep the editor's list splitting and empty-block exit behavior.
  if (!block.content.size || ['listItem', 'taskItem'].includes($from.node(-1).type.name)) return false;
  return splitNamedBlock(state, tr => view.dispatch(tr));
}
// A paragraph that leaves its quotation leaves the quotation's style behind
// (1.0.0). Enter on an empty line, Backspace at the start of the first line
// and Ctrl+Shift+B all lift a paragraph out of its blockquote. One that had
// been given Block Quote from a Style menu kept the style, so it still looked
// like a quotation and Enter, Enter did not get back to Body Text. A
// quotation typed with > never had this: its look comes from the blockquote.
// Only a paragraph at the selection that was inside a quotation before the
// change is touched. One given the style some other way (Clone Formatting,
// or text that arrives with it) is left as it is, and so is anything pasted
// or dropped.
function leftQuotationPlugin() {
  const quoted = $pos => {
    for (let d = $pos.depth; d > 0; d--) if ($pos.node(d).type.name === 'blockquote') return true;
    return false;
  };
  return new Plugin({
    appendTransaction(transactions, before, state) {
      if (!transactions.some(tr => tr.docChanged) ||
          transactions.some(tr => tr.getMeta('paste') || tr.getMeta('uiEvent') === 'drop')) return null;
      const styles = getManifest().styles;
      // Where a place in the document was before these changes.
      const earlier = pos => transactions.reduceRight((at, tr) => tr.mapping.invert().map(at), pos);
      let tr;
      for (const { $from, $to } of state.selection.ranges)
        state.doc.nodesBetween($from.pos, $to.pos, (node, pos) => {
          if (node.type.name === 'blockquote') return false;
          if (node.type.name === 'paragraph' && styles[node.attrs.fdStyle]?.role === 'quote') {
            const was = Math.min(earlier(pos + 1), before.doc.content.size);
            if (quoted(before.doc.resolve(was))) (tr ||= state.tr).setNodeAttribute(pos, 'fdStyle', null);
          }
          return !node.isTextblock;
        });
      return tr || null;
    },
  });
}
export function styledExtensions(manuscript = false) {
  const exts = defaultExtensions().map((e) => {
    if (['orderedList', 'bulletList', 'listItem'].includes(e.name)) return extendList(e);
    if (e.name === 'taskItem') {
      const original = e.spec.nodes;
      return {...e, spec:{...e.spec,nodes(options) {
        const nodes=original(options);
        return {...nodes,[e.name]:{...nodes[e.name],content:'(paragraph | heading | codeBlock | blockquote) block*'}};
      }}};
    }
    if (manuscript && e.name === 'doc') {
      const original = e.spec.nodes;
      return { ...e, spec: { ...e.spec, nodes(options) {
        const nodes = original(options);
        // A section break (section-break.js) stands between two blocks.
        return { ...nodes, doc: { ...nodes.doc, content: 'block+ (sectionBreak block+)*',
          attrs: { ...nodes.doc.attrs, comments: { default: [] }, noteSettings: { default: null } } } };
      } } };
    }
    return ['paragraph', 'heading', 'codeBlock'].includes(e.name) ? extendBlock(e) : effectExtension(e, !manuscript);
  });
  exts.push(
    defineExtension({
      name: 'fdCharacter',
      priority: 1050,
      marks: () => ({
        fdInlineDirect: {
          group: 'formatting',
          attrs: {props:{}},
          parseDOM:[{tag:'span[data-type~="fd-inline-direct"]',getAttrs:el=>({props:directProps(el)||{}})}],
          toDOM(mark) {
            return ['span',{'data-type':'fd-inline-direct '+directToken(mark.attrs.props),style:declarations(mark.attrs.props)},0];
          },
        },
        fdCharacter: {
          group: 'formatting',
          attrs: { id: {}, local: { default: null } },
          parseDOM: [
            {
              tag: 'span[data-type]',
              getAttrs: (el) => {
                const id = styleId(el, 'c');
                return id ? { id, local: directProps(el) } : false;
              },
            },
          ],
          toDOM(mark) {
            const { id, local } = mark.attrs;
            const attrs = { 'data-type': 'fd-c-' + id };
            if (local) {
              attrs['data-type'] += ' ' + directToken(local);
              attrs.style = declarations(local);
            }
            return ['span', attrs, 0];
          },
        },
      }),
      plugins: () => [textRunPlugin(), linkedListPlugin(), leftQuotationPlugin()],
      keymap: ({ editor }) => ({ Enter: () => continueStyle(editor) }),
    })(),
  );
  return exts;
}
// Remove references to deleted styles and reassign explicit paragraphs whose role changed.
export function reconcileStyles(ed, before, after) {
  const tr = ed.state.tr,
    quoteChanges = [];
  ed.state.doc.descendants((node, pos, parent, index) => {
    const id = node.attrs.fdStyle,
      style = after.styles[id];
    if (id && !style) tr.setNodeAttribute(tr.mapping.map(pos), 'fdStyle', null);
    else if (
      id &&
      before.styles[id] &&
      before.styles[id].role !== style.role &&
      ['heading', 'paragraph', 'codeBlock'].includes(node.type.name)
    ) {
      if (style.role === 'quote' || before.styles[id].role === 'quote')
        quoteChanges.push({ pos, quote: style.role === 'quote' });
      const target = style.role === 'codeBlock' ? ed.schema.nodes.codeBlock :
        /^h[1-6]$/.test(style.role) ? ed.schema.nodes.heading : ed.schema.nodes.paragraph;
      if (parent.canReplaceWith(index, index + 1, target)) {
        const attrs = { ...node.attrs, level: Number(style.role.slice(1)) || 1 };
        tr.setBlockType(tr.mapping.map(pos), tr.mapping.map(pos + node.nodeSize), target, attrs);
      }
    }
    if (node.isInline)
      for (const mark of node.marks)
        if (mark.type.name === 'fdCharacter' && !after.styles[mark.attrs.id])
          tr.removeMark(tr.mapping.map(pos), tr.mapping.map(pos + node.nodeSize), mark);
  });
  for (const change of quoteChanges.reverse()) {
    const $p = tr.doc.resolve(tr.mapping.map(change.pos, 1) + 1),
      range = $p.blockRange();
    if (!range) continue;
    if (change.quote) {
      if (
        Array.from({ length: $p.depth }, (_, d) => $p.node(d)).some(
          (n) => n.type === ed.schema.nodes.blockquote,
        )
      )
        continue;
      const wrapping = findWrapping(range, ed.schema.nodes.blockquote);
      if (wrapping) tr.wrap(range, wrapping);
    } else if (range.parent.type === ed.schema.nodes.blockquote) {
      const target = liftTarget(range);
      if (target != null) tr.lift(range, target);
    }
  }
  if (tr.steps.length) ed.view.dispatch(tr);
}
export function selectWholeBlockOnEmpty(view, slice) {
  if (!slice.content.firstChild?.isTextblock || !view.state.selection.empty) return false;
  const { $from } = view.state.selection,
    first = slice.content.firstChild;
  if (
    $from.parent.type.name !== 'paragraph' ||
    $from.parent.content.size ||
    (!first.attrs.fdStyle && !first.attrs.fdDirect)
  )
    return false;
  const parent = $from.node(-1),
    index = $from.index(-1);
  if (!parent.canReplace(index, index + 1, slice.content)) return false;
  const start = $from.before(),
    tr = view.state.tr.replaceWith(start, $from.after(), slice.content);
  tr.setSelection(TextSelection.near(tr.doc.resolve(start + slice.content.size), -1));
  view.dispatch(tr.setMeta('paste', true).setMeta('uiEvent', 'paste').scrollIntoView());
  return true;
}

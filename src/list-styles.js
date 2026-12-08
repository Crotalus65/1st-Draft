import { Plugin } from 'prosemirror-state';
import { DOMSerializer, Fragment, Slice } from 'prosemirror-model';
import { splitListItem } from 'prosemirror-schema-list';
import { numeral } from './note-labels.js';
import choices from '../shared/list-choices.js';

const formats = { '1': 'decimal', a: 'lower-alpha', A: 'upper-alpha', i: 'lower-roman', I: 'upper-roman' };
const bulletTypes = { disc: '•', circle: '◦', square: '▪' };
export const supportedNumberFormat = format => Object.hasOwn(formats, format);
export const newListId = () => 'fdlist-' + crypto.randomUUID();
const simpleId = id => typeof id === 'string' && /^fdlist-[a-f0-9-]{36}$/.test(id) ? id : null;
const defaults = {
  orderedList: { format: '1', letterSync: false, prefix: '', suffix: '.', listId: null, continueFrom: null },
  bulletList: { bullet: null },
  listItem: { restart: null },
};
const cssString = text => '"' + text.replace(/["\\\u0000-\u001f\u007f]/g,
  c => '\\' + c.codePointAt(0).toString(16) + ' ') + '"';
const integer = value => value != null && value !== '' && Number.isSafeInteger(Number(value)) ? Number(value) : null;
const token = 'fd-list-';

// Stilo's HTML sanitizer carries data-type. Also emit standard HTML attributes
// so other editors can use the list without knowing about the additional data.
function markerData(kind, attrs) {
  const data = {};
  for (const [key, fallback] of Object.entries(defaults[kind])) {
    if (attrs[key] != null && attrs[key] !== fallback) data[key] = attrs[key];
  }
  return Object.keys(data).length ? token + encodeURIComponent(JSON.stringify(data)) : null;
}

function readMarker(el, kind) {
  const text = (el.getAttribute('data-type') || '').split(/\s+/).find(t => t.startsWith(token));
  let data = {};
  if (text) {
    try { data = JSON.parse(decodeURIComponent(text.slice(token.length))) || {}; } catch { /* Ordinary HTML. */ }
  }
  if (kind === 'listItem') return { restart: integer(data.restart ?? el.getAttribute('value')) };
  const cssType = el.style?.listStyleType;
  if (kind === 'bulletList') {
    const bullet = data.bullet || bulletTypes[cssType] || bulletTypes[el.getAttribute('type')];
    return { bullet: typeof bullet === 'string' && Array.from(bullet).length === 1 ? bullet : null };
  }
  const format = data.format || Object.keys(formats).find(key => formats[key] === cssType) || el.getAttribute('type');
  return {
    format: supportedNumberFormat(format) ? format : '1',
    letterSync: data.letterSync === true,
    prefix: typeof data.prefix === 'string' ? data.prefix : '',
    suffix: typeof data.suffix === 'string' ? data.suffix : '.',
    listId: simpleId(data.listId), continueFrom: simpleId(data.continueFrom),
  };
}

export function carryListStyles(root) {
  for (const el of root.querySelectorAll('ol,ul,li')) {
    const kind = { OL: 'orderedList', UL: 'bulletList', LI: 'listItem' }[el.tagName];
    const marker = markerData(kind, readMarker(el, kind));
    if (marker) {
      const other = (el.getAttribute('data-type') || '').split(/\s+/).filter(t => t && !t.startsWith(token));
      el.setAttribute('data-type', [...other, marker].join(' '));
    }
  }
}

// Chromium paints the marker outside the item. Reserve room for the longest
// label so it remains visible at the left edge of the editor and on a PDF.
function markerPadding(node) {
  const { format, letterSync, prefix, suffix } = node.attrs;
  let n = integer(node.attrs.start) ?? 1, widest = 0;
  node.forEach(item => {
    n = integer(item.attrs.restart) ?? n;
    let width = String(n).length * 0.7;
    if (n > 0 && (format === 'a' || format === 'A')) {
      if (letterSync) width = Math.ceil(n / 26);
      else {
        width = 0;
        for (let i = n; i > 0; i = Math.floor((i - 1) / 26)) width++;
      }
    } else if (n > 0 && n < 4000 && (format === 'I' || format === 'i')) {
      width = numeral(n, format, false).length * 0.85;
    }
    widest = Math.max(widest, width);
    n++;
  });
  return Math.max(1.75, widest + Array.from(prefix + suffix).length * 0.75 + 0.5) + 'em';
}

function listDOM(node) {
  const kind = node.type.name, a = node.attrs;
  const data = markerData(kind, a);
  const attrs = data ? { 'data-type': data } : {};
  if (kind === 'listItem') {
    if (a.restart != null) {
      attrs.value = a.restart;
      // Custom ::marker content reads the CSS counter. Mirror HTML's explicit
      // ordinal into that counter so subsequent siblings also see the restart.
      attrs.style = 'counter-set:list-item ' + a.restart;
    }
    return ['li', attrs, 0];
  }
  if (kind === 'bulletList') {
    if (a.bullet) attrs.style = 'list-style-type:' + cssString(a.bullet + ' ');
    return ['ul', attrs, 0];
  }
  attrs.style = 'padding-inline-start:' + markerPadding(node);
  if (a.start !== 1) attrs.start = a.start;
  if (a.format !== '1') attrs.type = a.format;
  const repeating = a.letterSync && (a.format === 'a' || a.format === 'A');
  if (repeating || a.prefix || a.suffix !== '.') {
    const counter = repeating ? (a.format === 'a' ? 'fd-repeat-lower' : 'fd-repeat-upper') : formats[a.format];
    attrs['data-fd-affixes'] = '';
    attrs.style += ';--fd-counter:' + counter + ';--fd-prefix:' + cssString(a.prefix) +
      ';--fd-suffix:' + cssString(a.suffix + ' ');
  }
  return ['ol', attrs, 0];
}

export function extendList(ext) {
  const kind = ext.name;
  return { ...ext, spec: {
    ...ext.spec,
    nodes(options) {
      const nodes = ext.spec.nodes(options), base = nodes[kind];
      const extra = Object.fromEntries(Object.entries(defaults[kind]).map(([key, value]) => [key, { default: value }]));
      return { ...nodes, [kind]: { ...base,
        ...(kind === 'listItem' ? { content: '(paragraph | heading | codeBlock | blockquote) block*' } : {}),
        attrs: { ...base.attrs, ...extra },
        parseDOM: base.parseDOM.map(rule => ({ ...rule, getAttrs(el) {
          const attrs = rule.getAttrs?.(el);
          if (attrs === false) return false;
          const result = { ...attrs, ...readMarker(el, kind) };
          if (kind === 'orderedList') result.start = integer(result.start) ?? 1;
          return result;
        } })),
        toDOM: listDOM,
      } };
    },
    ...(kind === 'listItem' ? { commands(ctx) {
      return { ...ext.spec.commands(ctx),
        // A newly created item continues the sequence after an explicit restart.
        splitListItem: () => splitListItem(ctx.schema.nodes.listItem, { restart: null }),
      };
    } } : {}),
  } };
}

// Clipboard fragments get independent list identities. When the beginning of
// a continued list is outside the copied passage, retain its visible start.
function remapPastedLists(slice) {
  const ids = new Map();
  let linked = false;
  slice.content.descendants(node => {
    if (node.type.name === 'orderedList') {
      if (node.attrs.listId) ids.set(node.attrs.listId, newListId());
      if (node.attrs.listId || node.attrs.continueFrom) linked = true;
    }
    return !node.isTextblock;
  });
  if (!linked) return slice;
  function remap(node) {
    if (node.isLeaf || node.isTextblock) return node;
    const children = [];
    node.forEach(child => children.push(remap(child)));
    const attrs = node.type.name !== 'orderedList' ? node.attrs : {
      ...node.attrs, listId: ids.get(node.attrs.listId) || null,
      continueFrom: ids.get(node.attrs.continueFrom) || null,
    };
    return node.type.create(attrs, Fragment.fromArray(children), node.marks);
  }
  const children = [];
  slice.content.forEach(node => children.push(remap(node)));
  return new Slice(Fragment.fromArray(children), slice.openStart, slice.openEnd);
}

export function linkedListPlugin() {
  return new Plugin({
    props: {
      transformPasted: remapPastedLists,
      nodeViews: {
        orderedList(node, view) {
          const { dom } = DOMSerializer.renderSpec(view.dom.ownerDocument, listDOM(node));
          return { dom, contentDOM: dom, update(next) {
            if (!node.sameMarkup(next)) return false;
            const padding = markerPadding(next);
            if (dom.style.paddingInlineStart !== padding) dom.style.paddingInlineStart = padding;
            node = next;
            return true;
          } };
        },
      },
    },
    appendTransaction(transactions, _before, state) {
      if (!transactions.some(tr => tr.docChanged)) return null;
      const ends = new Map(), lastPart = new Map();
      let tr;
      state.doc.descendants((node, pos) => {
        if (node.type.name !== 'orderedList') return !node.isTextblock;
        let { start, listId, continueFrom } = node.attrs;
        if (!listId && !continueFrom) return;
        const previous = lastPart.get(continueFrom) || continueFrom;
        continueFrom = ends.has(previous) ? previous : null;
        if (listId && ends.has(listId)) {
          // Splitting a linked list duplicates its node attributes. Preserve
          // the relationship to later segments through its new second half.
          const original = listId;
          continueFrom = lastPart.get(original) || original;
          listId = newListId();
          lastPart.set(original, listId);
        }
        if (continueFrom) start = ends.get(continueFrom);
        if (listId) {
          let next = start;
          node.forEach(item => { next = (item.attrs.restart ?? next) + 1; });
          ends.set(listId, next);
        }
        for (const [key, value] of Object.entries({ start, listId, continueFrom })) {
          if (node.attrs[key] !== value) (tr ||= state.tr).setNodeAttribute(pos, key, value);
        }
      });
      return tr || null;
    },
  });
}

export function contextList(editor, event) {
  if (!editor.isEditable || !editor.view.dom.contains(event.target)) return null;
  const dom = event.target.closest('ol,ul');
  let point;
  if (dom && editor.view.dom.contains(dom)) point = editor.view.posAtDOM(dom, 0);
  else if (event.button !== 2 || (!event.clientX && !event.clientY)) point = editor.state.selection.from;
  else return null;
  const where = editor.state.doc.resolve(point);
  for (let depth = where.depth; depth > 0; depth--) {
    const node = where.node(depth), kind = node.type.name;
    if (kind === 'taskList') return null;
    if (Object.hasOwn(choices, kind)) return { pos: where.before(depth), node, kind,
      value: kind === 'orderedList' ? node.attrs.format : node.attrs.bullet };
  }
  return null;
}

export function changeListStyle(editor, target, kind, value) {
  if (!target || kind !== target.kind || editor.state.doc.nodeAt(target.pos) !== target.node ||
      !choices[kind].some(([choice]) => choice === value)) return;
  if (target.value === value) { editor.view.focus(); return; }
  const tr = editor.state.tr;
  if (kind === 'orderedList') {
    tr.setNodeAttribute(target.pos, 'format', value);
    tr.setNodeAttribute(target.pos, 'letterSync', false);
  } else tr.setNodeAttribute(target.pos, 'bullet', value);
  editor.view.dispatch(tr);
  editor.view.focus();
}

const alphabet = 'abcdefghijklmnopqrstuvwxyz';
function symbols(letters) { return Array.from(letters).join(' '); }
export const listMarkerCSS = `
@counter-style fd-repeat-lower { system: symbolic; symbols: ${symbols(alphabet)}; }
@counter-style fd-repeat-upper { system: symbolic; symbols: ${symbols(alphabet.toUpperCase())}; }
ol[data-fd-affixes] > li::marker { content: var(--fd-prefix) counter(list-item, var(--fd-counter)) var(--fd-suffix); }
`;

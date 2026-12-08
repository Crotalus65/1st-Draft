// Comment records live on the document. DocAttrStep makes their changes part
// of the same undo history as the text to which they belong.
import { defineExtension } from 'stilo-editor';
import { Plugin, PluginKey, TextSelection } from 'prosemirror-state';
import { Decoration, DecorationSet } from 'prosemirror-view';
import { closeHistory } from 'prosemirror-history';
import { reveal } from './folding.js';

const uuid = /^[a-z\d][a-z\d_-]{0,95}$/i;
const indexes = new WeakMap();
export const commentsOf = (doc) => doc.attrs.comments || [];
export function textIndex(doc) {
  if (indexes.has(doc.content)) return indexes.get(doc.content);
  const blocks = [],
    parts = [];
  let length = 0;
  doc.descendants((block, pos) => {
    if (!block.isTextblock) return true;
    if (blocks.length) {
      parts.push('\n');
      length++;
    }
    blocks.push({ pos: pos + 1, offset: length, size: block.content.size });
    block.forEach((child) => {
      const text = child.isText ? child.text : child.type.name === 'hardBreak' ? '\n' : '\ufffc';
      parts.push(text);
      length += text.length;
    });
    return false;
  });
  function locate(value, key) {
    let lo = 0,
      hi = blocks.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (blocks[mid][key] <= value) lo = mid + 1;
      else hi = mid;
    }
    return blocks[Math.max(0, lo - 1)];
  }
  const index = {
    text: parts.join(''),
    offset(pos) {
      const b = locate(pos, 'pos');
      return b ? b.offset + Math.max(0, Math.min(b.size, pos - b.pos)) : 0;
    },
    position(offset) {
      const b = locate(offset, 'offset');
      return b ? b.pos + Math.max(0, Math.min(b.size, offset - b.offset)) : 0;
    },
  };
  indexes.set(doc.content, index);
  return index;
}
export function storeComments(doc) {
  if (!commentsOf(doc).length) return [];
  const idx = textIndex(doc);
  return commentsOf(doc).map((c) => ({ ...c, start: idx.offset(c.from), finish: idx.offset(c.to) }));
}
export function restoreComments(doc, rows) {
  if (!Array.isArray(rows) || !rows.length) return [];
  const idx = textIndex(doc),
    seen = new Set();
  return rows.flatMap((c) => {
    if (!c || !uuid.test(c.id) || seen.has(c.id) || typeof c.text !== 'string') return [];
    seen.add(c.id);
    function pos(p, offset) {
      return Number.isInteger(p) && p >= 0 && p <= doc.content.size && idx.offset(p) === offset
        ? p
        : idx.position(Number.isFinite(offset) ? offset : 0);
    }
    const from = pos(c.from, c.start),
      to = Math.max(from, pos(c.to, c.finish));
    return [
      {
        id: c.id,
        text: c.text,
        quote: String(c.quote || ''),
        from,
        to,
        orphan: !!c.orphan,
        author: String(c.author || ''),
        date: String(c.date || ''),
      },
    ];
  });
}
// The comment linked to the side panel (its card is pointed at, being edited,
// or holds the cursor) is shown highlighted in the text.
const litKey = new PluginKey('fdCommentLit');
export const litComment = (state) => litKey.getState(state)?.lit ?? null;
export function setLitComment(view, id) {
  if (litComment(view.state) !== id) view.dispatch(view.state.tr.setMeta(litKey, id).setMeta('addToHistory', false));
  // A marker keeps its element while it stays in place (so a click on it is
  // never lost to a redraw); its highlight is switched on the element itself.
  for (const b of view.dom.querySelectorAll('.fd-comment-point'))
    b.classList.toggle('fd-comment-lit', b.dataset.commentId === id);
}
function decorations(doc, lit = null) {
  const dec = [];
  for (const c of commentsOf(doc)) {
    if (c.orphan) continue;
    const on = c.id === lit;
    if (c.from < c.to)
      dec.push(Decoration.inline(c.from, c.to, { class: on ? 'fd-comment-range fd-comment-lit' : 'fd-comment-range', 'data-comment-id': c.id }));
    else
      dec.push(
        Decoration.widget(
          c.from,
          () => {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = on ? 'fd-comment-point fd-comment-lit' : 'fd-comment-point';
            b.dataset.commentId = c.id;
            b.title = 'Open comment';
            b.setAttribute('aria-label', 'Open comment');
            b.innerHTML =
              '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h16v12H10l-5 4v-4H4z" fill="none" stroke="currentColor" stroke-width="2"/></svg>';
            return b;
          },
          { side: 1, key: 'comment-' + c.id },
        ),
      );
  }
  return DecorationSet.create(doc, dec);
}
export function changeComments(ed, fn, startGroup = true) {
  const rows = fn(commentsOf(ed.state.doc));
  const tr = ed.state.tr.setDocAttribute('comments', rows);
  ed.view.dispatch(startGroup ? closeHistory(tr) : tr);
}
// Puts the cursor at a comment, unfolding its section if needed, and scrolls
// the text so the commented place sits in the middle of the window unless it
// is already comfortably in view.
export function goToComment(ed, c) {
  const { view } = ed;
  const at = Math.min(c.from, view.state.doc.content.size);
  reveal(view, at);
  const tr = view.state.tr;
  view.dispatch(tr.setSelection(TextSelection.near(tr.doc.resolve(at))));
  const scroller = document.getElementById('editor-scroll');
  if (!scroller) return;
  // Blocks far off screen are laid out only roughly, so look again once the
  // first scroll has brought the real layout in.
  const center = () => {
    let box;
    try { box = view.coordsAtPos(Math.min(at, view.state.doc.content.size)); } catch { return false; }
    const area = scroller.getBoundingClientRect();
    if (box.top >= area.top + 24 && box.bottom <= area.bottom - 24) return false;
    scroller.scrollTop += (box.top + box.bottom) / 2 - (area.top + area.bottom) / 2;
    return true;
  };
  if (center()) requestAnimationFrame(center);
}
// Comments live in the document's own attributes, so that their changes
// share the text's undo history. ProseMirror's view, though, redraws the
// whole document whenever the document node's attributes change: every
// paragraph is thrown away and built again. With comments in a document
// that happened on every key typed in the text or in a comment, which was
// slow in long documents and made the text and the comment box jump (Stilo
// lets paragraphs off screen skip layout, and a rebuilt paragraph off screen
// takes a stand-in height until it is laid out again). Here the document's
// view is told that only its attributes changed, so it updates just the
// paragraphs whose content changed. Nothing on screen is drawn from the
// document's attributes, so there is nothing else to redraw.
function keepParagraphsOnAttributeChange(view) {
  const proto = Object.getPrototypeOf(view.docView);
  if (!proto || proto.fdAttributeChangesKeepDOM || typeof proto.update !== 'function') return;
  const update = proto.update;
  proto.update = function (node, outerDeco, innerDeco, editorView, pos) {
    if (pos === -1 && this.node && node.type === this.node.type && node !== this.node &&
        !node.sameMarkup(this.node) && node.type.name === 'doc')
      this.node = node.type.create(node.attrs, this.node.content, this.node.marks);
    return update.call(this, node, outerDeco, innerDeco, editorView, pos);
  };
  proto.fdAttributeChangesKeepDOM = true;
}
export function createComments() {
  const session = crypto.randomUUID();
  let cutting = false,
    incoming = null;
  const extension = defineExtension({
    name: 'fdComments',
    plugins: () => [
      new Plugin({
        key: litKey,
        state: {
          init: (_, s) => ({ lit: null, dec: decorations(s.doc) }),
          apply(tr, value, before) {
            const meta = tr.getMeta(litKey), lit = meta === undefined ? value.lit : meta;
            if (lit !== value.lit || tr.doc.attrs.comments !== before.doc.attrs.comments)
              return { lit, dec: decorations(tr.doc, lit) };
            return tr.docChanged ? { lit, dec: value.dec.map(tr.mapping, tr.doc) } : value;
          },
        },
        props: {
          decorations(state) {
            return this.getState(state).dec;
          },
        },
        view(editorView) {
          keepParagraphsOnAttributeChange(editorView);
          return {};
        },
        appendTransaction(trans, old, state) {
          if (
            !trans.some((tr) => tr.docChanged) ||
            trans.some((tr) => tr.steps.some((step) => step.attr === 'comments'))
          )
            return null;
          const rows = commentsOf(old.doc);
          const pasted =
            incoming && trans.some((tr) => tr.getMeta('paste') || tr.getMeta('uiEvent') === 'paste')
              ? incoming
              : null;
          if (!rows.length && !pasted) return null;
          const sel = old.selection;
          const updated = [];
          for (const c of rows) {
            if (cutting && !sel.empty && !c.orphan && c.from >= sel.from && c.to <= sel.to) continue;
            let { from, to, orphan } = c;
            for (const tr of trans)
              for (const map of tr.mapping.maps) {
                if (from === to) {
                  const moved = map.mapResult(from, 1);
                  from = to = moved.pos;
                  if (moved.deletedAcross) orphan = true;
                } else {
                  const a = map.map(from, 1),
                    b = map.map(to, -1);
                  if (a >= b) {
                    orphan = true;
                    from = to = Math.min(a, b);
                  } else {
                    from = a;
                    to = b;
                  }
                }
              }
            updated.push(
              from === c.from && to === c.to && orphan === c.orphan ? c : { ...c, from, to, orphan },
            );
          }
          if (pasted) {
            incoming = null;
            const index = textIndex(state.doc);
            let first = sel.from;
            for (const tr of trans) {
              if (!tr.steps.length) continue;
              tr.mapping.maps[0]?.forEach((_a, _b, start) => {
                first = start;
              });
              break;
            }
            const expected = index.offset(first);
            const match = index.text.indexOf(pasted.text, Math.max(0, expected - 1));
            const base = match >= 0 && Math.abs(expected - match) <= 2 ? match : expected;
            const ids = new Set(updated.map((c) => c.id));
            for (const c of pasted.rows) {
              const id =
                pasted.cut && pasted.session === session && !ids.has(c.id) ? c.id : crypto.randomUUID();
              ids.add(id);
              const start = base + c.start,
                finish = base + c.finish;
              updated.push(
                ...restoreComments(state.doc, [
                  { ...c, id, from: undefined, to: undefined, start, finish, orphan: false },
                ]),
              );
            }
          }
          if (updated.length === rows.length && updated.every((c, i) => c === rows[i])) return null;
          return state.tr.setDocAttribute('comments', updated);
        },
      }),
    ],
  })();
  function connect(ed) {
    const view = ed.view,
      previous = view.props.clipboardSerializer,
      clean = view.props.transformPastedHTML;
    const serializer = Object.create(previous);
    for (const type of ['copy', 'cut', 'dragstart'])
      view.dom.addEventListener(
        type,
        () => {
          cutting = type === 'cut';
          setTimeout(() => {
            cutting = false;
          }, 0);
        },
        true,
      );
    serializer.serializeFragment = (frag, opts, target) => {
      const root = previous.serializeFragment(frag, opts, target);
      if (target) return root;
      const { doc, selection: s } = ed.state;
      const selected = commentsOf(doc).filter((c) => !c.orphan && c.from >= s.from && c.to <= s.to);
      if (!selected.length || s.empty) return root;
      const idx = textIndex(doc),
        start = idx.offset(s.from);
      let carrier = root.firstElementChild;
      if (!carrier) {
        carrier = document.createElement('span');
        carrier.append(...root.childNodes);
        root.append(carrier);
      }
      carrier.dataset.fdComments = JSON.stringify({
        session,
        cut: cutting,
        text: idx.text.slice(start, idx.offset(s.to)),
        rows: selected.map((c) => ({
          ...c,
          start: idx.offset(c.from) - start,
          finish: idx.offset(c.to) - start,
        })),
      });
      return root;
    };
    view.setProps({
      clipboardSerializer: serializer,
      transformPastedHTML(html, v) {
        incoming = null;
        if (html.includes('data-fd-comments')) {
          const t = document.createElement('template');
          t.innerHTML = html;
          const carrier = t.content.querySelector('[data-fd-comments]');
          if (carrier) {
            try {
              const obj = JSON.parse(carrier.dataset.fdComments);
              if (Array.isArray(obj.rows) && typeof obj.text === 'string') incoming = obj;
            } catch {}
            carrier.removeAttribute('data-fd-comments');
            html = t.innerHTML;
            const pending = incoming;
            setTimeout(() => {
              if (incoming === pending) incoming = null;
            }, 0);
          }
        }
        return clean(html, v);
      },
    });
  }
  return { extension, connect };
}

// Inject ODF annotation events in a temporary JSON tree. Styling marks and
// paragraph boundaries may divide a range into several runs in this tree.
export function annotatedJSON(doc) {
  const rows = commentsOf(doc);
  if (!rows.length) return doc.toJSON();
  const at = new Map();
  function event(pos, c, type) {
    if (!at.has(pos)) at.set(pos, []);
    at.get(pos).push({ type: 'fdAnnotation', attrs: { comment: c, event: type } });
  }
  const index = textIndex(doc);
  const anchor = (p) => index.position(index.offset(p));
  for (const c of rows) {
    event(anchor(c.from), c, c.from === c.to ? 'point' : 'start');
    if (c.to > c.from) event(anchor(c.to), c, 'end');
  }
  const ordered = [...at.keys()].sort((a, b) => a - b);
  // Positions increase during the depth-first walk, including across nested tables.
  let nextBoundary = 0;
  function visit(node, pos) {
    const obj = { type: node.type.name };
    if (Object.keys(node.attrs).length) obj.attrs = { ...node.attrs };
    if (node.marks.length) obj.marks = node.marks.map((m) => m.toJSON());
    if (node.isText) return { ...obj, text: node.text };
    if (!node.content.size && !node.isTextblock) return obj;
    const items = [],
      start = pos + 1;
    function emit(p) {
      if (at.has(p)) {
        items.push(...at.get(p));
        at.delete(p);
      }
    }
    node.forEach((child, offset) => {
      const p = start + offset;
      if (node.isTextblock) emit(p);
      if (child.isText) {
        let previous = 0;
        while (nextBoundary < ordered.length && ordered[nextBoundary] <= p) nextBoundary++;
        while (nextBoundary < ordered.length && ordered[nextBoundary] < p + child.nodeSize) {
          const q = ordered[nextBoundary++];
          items.push({ ...child.toJSON(), text: child.text.slice(previous, q - p) });
          emit(q);
          previous = q - p;
        }
        items.push({ ...child.toJSON(), text: child.text.slice(previous) });
      } else items.push(visit(child, p));
    });
    if (node.isTextblock) emit(start + node.content.size);
    if (items.length) obj.content = items;
    return obj;
  }
  return visit(doc, -1);
}

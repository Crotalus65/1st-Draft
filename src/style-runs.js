// Browsers draw a paragraph underline through descendant spans, even when an
// individual character style turns it off. In mixed paragraphs only, draw the
// paragraph underline on its ordinary text runs so lines can still wrap normally.
import { Decoration, DecorationSet } from 'prosemirror-view';
import { Plugin } from 'prosemirror-state';

const run = { class: 'fd-paragraph-run' };
const styled = '[data-type^="fd-c-"],[data-type~="fd-inline-direct"]';
export const mixedParagraph = ':is(p,h1,h2,h3,h4,h5,h6,pre):has(' + styled + ')';
const cache = new WeakMap();
function ranges(node) {
  if (cache.has(node)) return cache.get(node);
  const parts = [];
  if (node.isTextblock) {
    const isNamed = child => child.marks.some(mark => mark.type.name === 'fdCharacter' || mark.type.name === 'fdInlineDirect');
    if (node.children.some(isNamed))
      node.forEach((child, offset) => {
        if (child.isText && !isNamed(child)) parts.push([offset, offset + child.nodeSize]);
      });
  } else {
    node.forEach((child, offset) => {
      if (!child.isLeaf)
        for (const [from, to] of ranges(child)) parts.push([offset + 1 + from, offset + 1 + to]);
    });
  }
  cache.set(node, parts);
  return parts;
}
export function textRunPlugin() {
  let doc, decorations;
  return new Plugin({props: {
    decorations(state) {
      if (doc !== state.doc) {
        doc = state.doc;
        const items = ranges(doc).map(([from,to]) => Decoration.inline(from,to,run));
        decorations = DecorationSet.create(doc, items);
      }
      return decorations;
    },
  }});
}
export function markTextRuns(root) {
  for (const block of root.querySelectorAll(mixedParagraph)) {
    const doc = block.ownerDocument;
    const walker = doc.createTreeWalker(block, NodeFilter.SHOW_TEXT);
    const plain = [];
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (!node.parentElement.closest(styled + ',sup[data-fd-note],.fd-paragraph-run'))
        plain.push(node);
    }
    for (const node of plain) {
      const span = doc.createElement('span');
      span.className = run.class;
      node.replaceWith(span);
      span.append(node);
    }
  }
}

// Format → Change Case → Title Case (3.11.0). The editor's own title case
// capitalizes every word: "The Lord Of The Rings". A title keeps its small
// words small. Those are the articles and the short conjunctions and
// prepositions listed here, unless one is the first or the last word, or
// follows a colon, a dash or the end of a sentence.
// The n of rock ’n’ roll is one of them.
const SMALL = new Set(['a', 'an', 'the', 'and', 'but', 'or', 'nor', 'for', 'as', 'at', 'by', 'in', 'of', 'on', 'to', 'per', 'via', 'vs', 'v', 'n']);
// A word: letters and digits, with apostrophes only between them (don't,
// o'clock). A hyphen separates words, so of and the stay small in
// state-of-the-art.
const WORD = /[\p{L}\p{N}\p{M}]+(?:['’][\p{L}\p{N}\p{M}]+)*/gu;
// What comes between two words when the second starts a new part of the
// title: a colon, an em or en dash, a spaced hyphen, or the end of a sentence.
const BREAK = /[:?!.—–]|\s-\s/;

// Upper or lower case one character at a time, keeping the text's length
// (a few letters, such as the German sharp s, grow when capitalized).
const upper = ch => { const big = ch.toUpperCase(); return big.length === ch.length ? big : ch; };
const lower = ch => { const small = ch.toLowerCase(); return small.length === ch.length ? small : ch; };

// `text` is a paragraph; the part from `from` to `to` is put in title case.
// The words are found in the whole paragraph, so a selection that starts or
// ends inside a word does not capitalize the middle of it.
export function titleCaseText(text, from = 0, to = text.length) {
  const words = [];
  WORD.lastIndex = 0;
  for (let match = WORD.exec(text); match; match = WORD.exec(text))
    if (match.index < to && match.index + match[0].length > from) words.push({ at: match.index, end: match.index + match[0].length, text: match[0] });
  const out = [...text.slice(from, to)].map(lower);
  // `out` holds one entry for each code point; `index` finds a position in it.
  const index = position => [...text.slice(from, Math.max(from, position))].length;
  words.forEach((word, k) => {
    if (word.at < from) return;
    const between = k ? text.slice(words[k - 1].end, word.at) : '';
    const small = SMALL.has(word.text.toLowerCase().replace(/’/g, "'"));
    if (k === 0 || k === words.length - 1 || BREAK.test(between) || !small) {
      const at = index(word.at);
      if (at < out.length) out[at] = upper(String.fromCodePoint(text.codePointAt(word.at)));
    }
  });
  return text.slice(0, from) + out.join('') + text.slice(to);
}

// Puts the selected text in title case, as one step that Ctrl+Z undoes.
// Each paragraph of the selection is a title of its own.
export function titleCase(editor) {
  const { state, view } = editor;
  const { selection, doc, schema } = state;
  if (selection.empty) return false;
  const tr = state.tr;
  for (const range of selection.ranges) {
    doc.nodesBetween(range.$from.pos, range.$to.pos, (node, pos) => {
      if (!node.isTextblock) return true;
      if (node.type.spec.code) return false;
      const start = pos + 1;
      // One character for each position, so offsets in the text are offsets
      // in the paragraph (a note reference or picture counts as one).
      const text = node.textBetween(0, node.content.size, undefined, '\ufffc');
      const from = Math.max(range.$from.pos, start) - start, to = Math.min(range.$to.pos, start + node.content.size) - start;
      if (from >= to) return false;
      const converted = titleCaseText(text, from, to);
      node.forEach((child, offset) => {
        if (!child.isText) return;
        const a = Math.max(offset, from), b = Math.min(offset + child.nodeSize, to);
        if (a >= b || converted.slice(a, b) === text.slice(a, b)) return;
        tr.replaceWith(start + a, start + b, schema.text(converted.slice(a, b), child.marks));
      });
      return false;
    });
  }
  if (tr.docChanged) view.dispatch(tr.scrollIntoView());
  return true;
}

// Note contents are stored as HTML, separate from ProseMirror's text.
// Index visible text only, preserving the nodes on either side of a mark.
// A block boundary, image or hard break cannot be crossed by a match.
import { kindOf, kindName } from './note-labels.js';
import { getNotes } from './endnote-model.js';
import { groupByBreak } from './section-break.js';

function textRuns(root) {
  const runs = [];
  let run;
  function visit(node) {
    if (node.nodeType === Node.TEXT_NODE) {
      if (!node.length) return;
      if (!run) { run = { text: '', spans: [] }; runs.push(run); }
      run.spans.push({ node, start: run.text.length });
      run.text += node.data;
      return;
    }
    const boundary = node.matches?.('p,div,li,h1,h2,h3,h4,h5,h6,blockquote,pre,td,th,br,img,hr');
    if (boundary) run = null;
    for (const child of node.childNodes) visit(child);
    if (boundary) run = null;
  }
  visit(root);
  return runs;
}

function portions(run, from, to) {
  const parts = [];
  for (const { node, start } of run.spans) {
    if (start >= to) break;
    if (start + node.length <= from) continue;
    parts.push({ node, from: Math.max(0, from - start), to: Math.min(to - start, node.length) });
  }
  return parts;
}

// When a match straddles e.g. italics and a hyperlink, keep each run's
// formatting in proportion. Split only at grapheme boundaries.
const splitter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
export function splitReplacement(text, parts) {
  if (parts.length === 1) return [text];
  const chars = Array.from(splitter.segment(text), s => s.segment);
  const lengths = parts.map(p => Array.from(splitter.segment(p.node.textContent.slice(p.from, p.to))).length);
  const size = lengths.reduce((a, b) => a + b, 0);
  let count = 0, prev = 0;
  return lengths.map(n => {
    count += n;
    const end = Math.round(chars.length * count / size);
    const piece = chars.slice(prev, end).join('');
    prev = end;
    return piece;
  });
}

const cache = new WeakMap();
function noteRuns(node) {
  if (!cache.has(node)) {
    const template = document.createElement('template');
    template.innerHTML = node.attrs.html || '';
    cache.set(node, textRuns(template.content).map(run => run.text));
  }
  return cache.get(node);
}

export function noteMatches(state, pattern, scope) {
  if (scope === 'text') return [];
  // The displayed order: footnotes and then endnotes, at each section break
  // and below the manuscript.
  return groupByBreak(state.doc, getNotes(state)).flatMap(({ notes }) => {
    const results = { footnote: [], endnote: [] };
    for (const entry of notes) {
      const kind = kindOf(entry.node.attrs);
      if (scope !== 'all' && kind !== scope) continue;
      const note = { ...entry, label: kindName(kind) + ' ' + entry.number };
      noteRuns(entry.node).forEach((text, run) => {
        for (const match of text.matchAll(pattern)) {
          results[kind].push({ note, run, from: match.index, to: match.index + match[0].length });
        }
      });
    }
    return results.footnote.concat(results.endnote);
  });
}

// CSS highlights do not enter the saved document, clipboard or undo history.
export function paintNotes(matches) {
  const highlights = new Highlight();
  let last, runs;
  for (const hit of matches) {
    if (last !== hit.note) {
      last = hit.note;
      const row = document.getElementById('fd-en-' + last.node.attrs.key);
      runs = row ? textRuns(row.querySelector('.fd-endnote-text')) : [];
    }
    const run = runs[hit.run];
    if (!run || run.text !== noteRuns(last.node)[hit.run]) continue;
    const parts = portions(run, hit.from, hit.to);
    const range = document.createRange();
    range.setStart(parts[0].node, parts[0].from);
    range.setEnd(parts.at(-1).node, parts.at(-1).to);
    hit.range = range;
    highlights.add(range);
  }
  CSS.highlights.set('fd-notes', highlights);
}

export function markNote(hit, scroll) {
  CSS.highlights.delete('fd-current-note');
  if (!hit?.range) return;
  const current = new Highlight(hit.range);
  current.priority = 1;
  CSS.highlights.set('fd-current-note', current);
  if (!scroll) return;
  const area = document.getElementById('editor-scroll');
  const box = area.getBoundingClientRect(), word = hit.range.getBoundingClientRect();
  if (word.top < box.top + 5 || word.bottom > box.bottom - 5)
    area.scrollTop += word.top - box.top - Math.max(5, (box.height - word.height) / 2);
}

// Change the stored copy once per note, never the displayed copy. The
// attribute step retains the original reference and mappings of comments.
export function replaceNotes(tr, hits, replacement) {
  for (const [note, matches] of Map.groupBy(hits, hit => hit.note)) {
    const holder = document.createElement('template');
    holder.innerHTML = note.node.attrs.html;
    const runs = textRuns(holder.content);
    for (const hit of matches.reverse()) {
      const parts = portions(runs[hit.run], hit.from, hit.to);
      const text = splitReplacement(replacement, parts);
      parts.forEach(({ node, from, to }, i) => node.replaceData(from, to - from, text[i]));
    }
    if (holder.innerHTML !== note.node.attrs.html) tr.setNodeAttribute(note.pos, 'html', holder.innerHTML);
  }
}

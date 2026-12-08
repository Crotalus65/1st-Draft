// Quote-tolerant Find and Replace for the editor.
import { SearchQuery } from 'prosemirror-search';
import { convertTypography, smartTypographyOn } from './smarttypography.js';
import { getNotes } from './endnote-model.js';
import { commentsOf } from './comments.js';

// §4.13.3: smart typography must not break Find and Replace — searching for
// "don't" typed straight must match the curly form. stilo's Search extension
// takes only literal terms, so the setSearch runner on the editor's (plain,
// unfrozen) commands object is replaced at startup — runtime composition,
// not a stilo patch. A term containing a quote character becomes a
// prosemirror-search regexp query with quote character classes; any other
// term produces the exact literal query stilo would have built. Every other
// find command (next/previous, replace, count, highlight) is stilo's own
// and operates on the stored query, so replace works on curly matches too.

const QUOTE_CHARS = /['’‘ʼ"“”„]/;

function quoteTolerantPattern(text) {
  let out = '';
  for (const ch of text) {
    if ("'’‘ʼ".includes(ch)) out += "['’‘ʼ]";
    else if ('"“”„'.includes(ch)) out += '["“”„]';
    else out += ch.replace(/[.*+?^${}()|[\]\\]/, '\\$&');
  }
  return out;
}

// Find looks through the manuscript only. Matches in footnotes, endnotes and
// comments used to go unmentioned; the find bar now says how many there are
// (3.11.0), as "3 more in notes" beside its own count. The same letters,
// case and whole-word rules are used as in the text.
const noteTexts = new WeakMap();
function noteText(node) {
  if (!noteTexts.has(node)) {
    const holder = document.createElement('template');
    holder.innerHTML = node.attrs.html || '';
    // A note's paragraphs are separate runs of text.
    noteTexts.set(node, [...holder.content.children].map(block => block.textContent).join('\n') || holder.content.textContent);
  }
  return noteTexts.get(node);
}
function countIn(text, pattern) {
  if (!text) return 0;
  pattern.lastIndex = 0;
  let count = 0;
  for (let match = pattern.exec(text); match; match = pattern.exec(text)) {
    count++;
    if (!match[0]) pattern.lastIndex++;
  }
  return count;
}
// What the notice says. `inText` is whether the manuscript has a match, so
// that "more" is said only when there is something to add to.
export function elsewhereNotice(notes, comments, inText) {
  const more = inText ? ' more' : '';
  const parts = [];
  if (notes) parts.push(notes + more + ' in notes');
  if (comments) parts.push(comments + (parts.length ? '' : more) + ' in comments');
  return parts.join(', ');
}
function attachElsewhere(editor) {
  let query = null, timer = 0;
  // The find bar is rebuilt with the toolbar, so the notice is looked up,
  // or made, each time.
  function label() {
    const count = document.querySelector('#toolbar .stilo-find-bar__count');
    if (!count) return null;
    let notice = count.parentElement.querySelector('.fd-find-elsewhere');
    if (!notice) {
      notice = document.createElement('span');
      notice.className = 'fd-find-elsewhere';
      notice.setAttribute('role', 'status');
      notice.title = 'Find looks through the text. To see these matches, open Footnotes, Endnotes or Comments in the side panel.';
      count.after(notice);
    }
    return notice;
  }
  function paint() {
    clearTimeout(timer);
    const notice = label();
    if (!notice) return;
    let text = '';
    if (query?.text) {
      let pattern;
      const edge = query.wholeWord ? ['(?<![\\p{L}\\p{N}_])', '(?![\\p{L}\\p{N}_])'] : ['', ''];
      try { pattern = new RegExp(edge[0] + '(?:' + quoteTolerantPattern(query.text) + ')' + edge[1], query.caseSensitive ? 'gu' : 'giu'); } catch { pattern = null; }
      if (pattern) {
        let notes = 0, comments = 0;
        for (const { node } of getNotes(editor.state)) notes += countIn(noteText(node), pattern);
        for (const comment of commentsOf(editor.state.doc)) comments += countIn(comment.text, pattern);
        if (notes || comments) text = elsewhereNotice(notes, comments, !!query.stored.findNext(editor.state, 0));
      }
    }
    if (notice.textContent !== text) notice.textContent = text;
    notice.hidden = !text;
  }
  // A note or comment edited while Find is open is counted again shortly.
  editor.on('transaction', ({ transaction }) => {
    if (!query || !transaction.docChanged) return;
    clearTimeout(timer);
    timer = setTimeout(paint, 250);
  });
  return { set(next) { query = next; paint(); } };
}

// Find and Replace has a strip of its own under the toolbar while it is
// open (chrome.css, 3.11.0), so it no longer covers a match in the first
// lines of a document. Opening it moves the top of the text area down;
// the text is scrolled by the same amount, so the lines being read stay
// where they are on the screen. At the very top of a document there is
// nothing to scroll, and the first lines simply move down into view.
function keepTextSteady() {
  const host = document.getElementById('toolbar'), scroller = document.getElementById('editor-scroll');
  if (!host || !scroller) return;
  let room = 0;
  new MutationObserver(() => {
    const bar = host.querySelector(':scope > .stilo-find-bar');
    const above = bar && !bar.hidden && document.body.dataset.toolbarPlace !== 'bottom';
    let now = 0;
    if (above) {
      const style = getComputedStyle(bar);
      now = bar.getBoundingClientRect().height + parseFloat(style.marginTop) + parseFloat(style.marginBottom);
    }
    const change = Math.round(now - room);
    room = now;
    if (change && (change < 0 || scroller.scrollTop > 0)) scroller.scrollTop += change;
  }).observe(host, { subtree: true, childList: true, attributes: true, attributeFilter: ['hidden'] });
}

// Returns the Search extension's plugin key (for the tests).
export function installFind(editor) {
  const elsewhere = attachElsewhere(editor);
  keepTextSteady();
  // The Search extension's plugin key, discovered at runtime (fail loudly in
  // verification if a future stilo renames it — stilo is pinned at 0.5.0).
  const stiloSearchKey = editor.state.plugins.map((p) => p.key).find((k) => k && k.startsWith('stiloSearch'));
  if (stiloSearchKey) {
    const setSearch = ({ text, caseSensitive, wholeWord }) => {
      let query;
      if (QUOTE_CHARS.test(text)) {
        // A real regexp SearchQuery does the matching, but stilo's plugin
        // pre-filters blocks with textContent.includes(query.search) — a
        // regexp pattern never appears verbatim, so every block would be
        // skipped. The stored object is therefore a duck: search is '' (the
        // pre-filter passes everywhere) and matching delegates to the inner
        // query. Verified against stilo 0.5.0: the plugin reads only .search,
        // .caseSensitive, .valid, .findNext and .findPrev off the stored
        // query, compares by identity, and takes replacements as arguments.
        const inner = new SearchQuery({ search: quoteTolerantPattern(text), regexp: true, caseSensitive: !!caseSensitive, wholeWord: !!wholeWord });
        query = {
          search: '',
          caseSensitive: !!caseSensitive,
          wholeWord: !!wholeWord,
          regexp: true,
          literal: false,
          valid: inner.valid,
          findNext: (s, from, to) => inner.findNext(s, from, to),
          findPrev: (s, from, to) => inner.findPrev(s, from, to),
        };
      } else {
        query = new SearchQuery({ search: text, caseSensitive, wholeWord, literal: true });
      }
      editor.view.dispatch(editor.state.tr.setMeta(stiloSearchKey, query));
      elsewhere.set({ text, caseSensitive: !!caseSensitive, wholeWord: !!wholeWord, stored: query });
      return true;
    };
    setSearch.can = () => true;
    editor.commands.setSearch = setSearch;
    const clearSearch = editor.commands.clearSearch;
    if (typeof clearSearch === 'function') {
      const cleared = (...args) => { elsewhere.set(null); return clearSearch(...args); };
      cleared.can = clearSearch.can;
      editor.commands.clearSearch = cleared;
    }
  }

  // §4.13.3: text typed into Replace is smartified when Smart Typography is on
  // (as the earlier editor did). The conversion has no look-behind context, so a
  // replacement *starting* with a double quote always opens (documented edge).
  const smartifyReplacement = (text) => (smartTypographyOn() ? convertTypography(text).text : text);
  for (const name of ['replaceNext', 'replaceAll']) {
    const original = editor.commands[name];
    if (typeof original !== 'function') continue;
    const wrapped = (text) => original(smartifyReplacement(text));
    wrapped.can = original.can;
    editor.commands[name] = wrapped;
  }
  return stiloSearchKey;
}

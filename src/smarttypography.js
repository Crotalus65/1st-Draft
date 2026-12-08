// 1st Draft — smart typography (spec §4.13.1–§4.13.3).
// Ported from an earlier editor (SmartTypography.ts + lib/smart-typography.ts),
// adapted from TipTap to stilo's raw ProseMirror hooks. Ruleset: curly
// quotes (context-aware open/close), -- → em dash, ... → ellipsis. Rules
// consult the module flag on every keystroke, so the Format-menu toggle
// takes effect immediately without recreating the editor.

import { InputRule } from 'prosemirror-inputrules';
import { defineExtension } from 'stilo-editor';
import { closeHistory } from 'prosemirror-history';
import { recheckSpellingQuietly } from './spelling.js';

let smartOn = true; // set from the saved setting when the window starts (3.11.0; it was per window and always started on, §4.13.1)
export function setSmartTypography(on) { smartOn = !!on; }
export function smartTypographyOn() { return smartOn; }

// ---------------------------------------------------------------------------
// convertTypography: the pure converter shared by Apply Smart Typography and
// the smartified Replace text. Verbatim port from the earlier editor.
// ---------------------------------------------------------------------------

/** Characters after which a quote opens rather than closes. */
const OPENING_CONTEXT = /[\s([{<‘“'"—– ]/;

export function isOpeningContext(previousCharacter) {
  return previousCharacter === '' || OPENING_CONTEXT.test(previousCharacter);
}

// A mark at the start of a word is not always an opening quote (3.11.0).
// In ’90s it stands for the missing 19, and in ’tis and ’twas for a missing
// letter, so it is an apostrophe: it curls the same way as a closing quote.
// Only forms that are never the start of a quotation are listed: a decade
// (two digits and an s) and the old contractions of "it".
const ELISION = /^(?:\d\ds|[Tt](?:is|was|were|will|would)(?:n['’]t)?)(?![\p{L}\p{N}])/u;
/** True when `following`, the text after a mark, shows the mark is an apostrophe. */
export function startsElision(following) {
  return ELISION.test(following);
}

/**
 * Convert a run of prose. `previousCharacter` is the character just before
 * `text` in the same paragraph (or "" at the start), which decides whether a
 * leading quote opens or closes. Exactly two hyphens become an em dash; runs
 * of three or more are left alone. Returns { text, count }.
 */
export function convertTypography(text, previousCharacter = '') {
  let out = '';
  let prev = previousCharacter;
  let count = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '-') {
      if (text[i + 1] === '-' && text[i + 2] !== '-' && prev !== '-') {
        out += '—';
        prev = '—';
        count++;
        i++;
        continue;
      }
    } else if (ch === '.') {
      if (text[i + 1] === '.' && text[i + 2] === '.') {
        out += '…';
        prev = '…';
        count++;
        i += 2;
        continue;
      }
    } else if (ch === '"') {
      const quote = isOpeningContext(prev) ? '“' : '”';
      out += quote;
      prev = quote;
      count++;
      continue;
    } else if (ch === "'") {
      const quote = isOpeningContext(prev) && !startsElision(text.slice(i + 1)) ? '‘' : '’';
      out += quote;
      prev = quote;
      count++;
      continue;
    } else if (ch === '‘' && startsElision(text.slice(i + 1))) {
      // An opening quote typed before this was known to be an apostrophe.
      out += '’';
      prev = '’';
      count++;
      continue;
    }
    out += ch;
    prev = ch;
  }
  return { text: out, count };
}

// ---------------------------------------------------------------------------
// As-you-type input rules (§4.13.1). Raw ProseMirror InputRules; the handler
// returns a transaction (or null to pass on the rule). The replacement logic
// is TipTap's textInputRule algorithm, as the earlier editor carried it: with a capture
// group, only that group is replaced and the trailing match text (including
// the typed character) is re-appended.
// ---------------------------------------------------------------------------

function replacementRule(find, replace) {
  return new InputRule(find, (state, match, start, end) => {
    if (!smartOn) return null;
    // TipTap's textInputRule algorithm (as the earlier editor carried it): with a
    // capture group, only that group is replaced and the trailing match text
    // (including the typed character) is re-appended.
    let insert = replace;
    let from = start;
    if (match[1]) {
      const offset = match[0].lastIndexOf(match[1]);
      insert += match[0].slice(offset + match[1].length);
      from += offset;
      const cutOff = from - end;
      if (cutOff > 0) {
        insert = match[0].slice(offset - cutOff, offset) + insert;
        from = end;
      }
    }
    return state.tr.insertText(insert, from, end);
  }, { inCode: false, inCodeMark: false }); // never in Code Block or Inline Code (§4.13.1)
}

const OPENING = '[\\s([{<\\u2018\\u201C\'"\\u2014\\u2013\\u00A0]';

// The mark that opened ’90s or ’tis was typed before the rest of the word,
// so it went in as an opening quote. Once what follows shows it to be an
// apostrophe, it is turned round. `find` starts at that opening quote and
// ends with the character being typed.
function elisionRule(find) {
  return new InputRule(find, (state, match, start, end) => {
    if (!smartOn || !state.selection.empty) return null;
    const typed = match[0].slice(end - start);
    return state.tr.insertText('’', start, start + 1).insertText(typed, end);
  }, { inCode: false, inCodeMark: false });
}

const RULES = [
  // ’90s: the s after two digits.
  elisionRule(/‘\d\ds$/),
  // ’tis, ’twas, ’twould and ’twasn’t: the space or punctuation after the word.
  elisionRule(/‘[Tt](?:is|was|were|will|would)(?:n[’']t)?[^\p{L}\p{N}'"‘’“”]$/u),
  replacementRule(new RegExp(`(?:^|${OPENING})(")$`), '“'),
  replacementRule(/"$/, '”'),
  replacementRule(new RegExp(`(?:^|${OPENING})(')$`), '‘'),
  replacementRule(/'$/, '’'),
  // A third hyphen gives the two hyphens back (the earlier editor's recovery rule):
  // "---" stays literal text rather than becoming "—-". Consequence (noted
  // in the spec): stilo's type----for-a-horizontal-line shortcut no longer
  // fires while Smart Typography is on; the toolbar button remains.
  replacementRule(/—-$/, '---'),
  replacementRule(/(?:^|[^-])(--)$/, '—'),
  replacementRule(/\.\.\.$/, '…'),
];

export const SmartTypographyExtension = defineExtension({
  name: 'smartTypography',
  inputRules: () => RULES,
});

// ---------------------------------------------------------------------------
// Apply Smart Typography (§4.13.2): convert the whole document in one undo
// step, skipping Code Block and Inline Code, preserving marks. Ported from
// The earlier editor's applySmartTypography (formatted-view branch).
// ---------------------------------------------------------------------------

export function applySmartTypography(editor) {
  const { doc, schema } = editor.view.state;
  const changes = [];
  let count = 0;
  // The previous character as already converted, when the text right before
  // this run is another run that was converted too (a quote that closes
  // across a bold/italic boundary).
  const convertedEnd = new Map();
  doc.descendants((node, pos) => {
    if (node.type.spec.code) return false;
    if (!node.isText || !node.text) return true;
    if (node.marks.some((mark) => mark.type.spec.code)) return true;
    const $pos = doc.resolve(pos);
    const previous = convertedEnd.get(pos) ??
      $pos.parent.textBetween(0, $pos.parentOffset, undefined, ' ').slice(-1);
    const converted = convertTypography(node.text, previous);
    convertedEnd.set(pos + node.nodeSize, converted.text.slice(-1));
    if (converted.count > 0) {
      changes.push({ from: pos, to: pos + node.nodeSize, text: converted.text, marks: node.marks });
      count += converted.count;
    }
    return true;
  });
  if (count > 0) {
    // Its own undo step, even right after another edit.
    const tr = closeHistory(editor.view.state.tr);
    for (let i = changes.length - 1; i >= 0; i--) {
      const change = changes[i];
      tr.replaceWith(change.from, change.to, schema.text(change.text, change.marks));
    }
    editor.view.dispatch(tr);
    // Text that changed in several places has lost the red lines in between.
    recheckSpellingQuietly(editor.view);
  }
  return count;
}

// 1st Draft — which words the spelling checker leaves alone (spec §4.14.3).
// Pure functions ported from an earlier editor (lib/ignored-spelling.ts), minus
// the per-document map: 1st Draft has one document per window, so the plugin
// (spellcheck-plugins.js) holds a single set for the window. From 3.11.0 the
// main process keeps the list in Data/settings.json and gives it to every
// window (it was for one window and one session); nothing here saves it.

const APOSTROPHES = /[’ʼ]/g;
const POSSESSIVE = /.'s$/i;
// A word: letters and digits, with apostrophes only between them.
const WORD = /[\p{L}\p{M}\p{N}]+(?:['’ʼ][\p{L}\p{M}\p{N}]+)*/gu;
const WHOLE_WORD = /^[\p{L}\p{M}\p{N}]+(?:'[\p{L}\p{M}\p{N}]+)*$/u;
const WORD_CHARACTER = /[\p{L}\p{M}\p{N}]/u;

/**
 * The form under which a word is kept: curly apostrophes become straight
 * ones, and a possessive is kept as its base word ("Qarth's" as "Qarth"),
 * so that ignoring either form covers both.
 */
export function normalizeIgnoredWord(word) {
  const plain = word.trim().replace(APOSTROPHES, "'");
  return POSSESSIVE.test(plain) ? plain.slice(0, -2) : plain;
}

/**
 * The spellings that a list of ignored words covers, prepared for searching:
 * the word as given, in capitals, and (for a lower-case word) with a capital
 * first letter, as at the start of a sentence. `words` holds plain words
 * (looked up word by word); `other` holds spellings with other characters.
 */
export const NO_IGNORED_FORMS = { words: new Set(), other: [] };

export function ignoredForms(ignored) {
  if (ignored.size === 0) return NO_IGNORED_FORMS;
  const words = new Set();
  const other = new Set();
  for (const word of ignored) {
    const spellings = [word, word.toUpperCase()];
    if (word === word.toLowerCase()) spellings.push(word.charAt(0).toUpperCase() + word.slice(1));
    for (const spelling of spellings) (WHOLE_WORD.test(spelling) ? words : other).add(spelling);
  }
  return { words, other: [...other] };
}

/**
 * Where ignored words occur in a run of text, as [start, end) offsets of
 * whole words, in order. A possessive of an ignored word counts as that word.
 */
export function findIgnoredRanges(text, forms) {
  const ranges = [];
  if (!text) return ranges;
  if (forms.words.size) {
    WORD.lastIndex = 0;
    for (let match = WORD.exec(text); match; match = WORD.exec(text)) {
      const word = match[0].replace(APOSTROPHES, "'");
      if (forms.words.has(word) || (POSSESSIVE.test(word) && forms.words.has(word.slice(0, -2)))) ranges.push([match.index, match.index + match[0].length]);
    }
  }
  if (forms.other.length) {
    const plain = text.replace(APOSTROPHES, "'");
    for (const spelling of forms.other) {
      for (let at = plain.indexOf(spelling); at >= 0; at = plain.indexOf(spelling, at + 1)) {
        const end = at + spelling.length;
        const inside = (index) => index >= 0 && index < plain.length && WORD_CHARACTER.test(plain.charAt(index));
        // Not part of a longer word, unless the spelling itself starts or ends with punctuation.
        if (WORD_CHARACTER.test(spelling.charAt(0)) && inside(at - 1)) continue;
        if (WORD_CHARACTER.test(spelling.charAt(spelling.length - 1)) && inside(end)) continue;
        ranges.push([at, end]);
      }
    }
    ranges.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    // Overlapping finds become one range.
    const merged = [];
    for (const range of ranges) {
      const last = merged[merged.length - 1];
      if (last && range[0] <= last[1]) last[1] = Math.max(last[1], range[1]);
      else merged.push(range);
    }
    return merged;
  }
  return ranges;
}

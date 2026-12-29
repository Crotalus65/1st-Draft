// Custom citations do not consume a number. Writer can restart a sequence at
// each page or chapter; the continuous drafting view counts through the text.
export function kindOf(attrs) {
  return attrs.kind === 'footnote' ? 'footnote' : 'endnote';
}
export function kindName(kind) {
  return kind === 'footnote' ? 'Footnote' : 'Endnote';
}
export function numeral(n, format, repeat) {
  if (format === 'i' || format === 'I') {
    if (n > 0 && n <= 3999) {
      let out = '';
      for (const [v, letters] of [[1000,'M'],[900,'CM'],[500,'D'],[400,'CD'],[100,'C'],[90,'XC'],[50,'L'],[40,'XL'],[10,'X'],[9,'IX'],[5,'V'],[4,'IV'],[1,'I']]) {
        while (n >= v) { out += letters; n -= v; }
      }
      return format === 'i' ? out.toLowerCase() : out;
    }
  } else if ((format === 'a' || format === 'A') && n > 0 && n < 18279) {
    let out = '';
    if (repeat) out = String.fromCharCode(65 + (n - 1) % 26).repeat(Math.ceil(n / 26));
    else while (n) { n--; out = String.fromCharCode(65 + n % 26) + out; n = Math.floor(n / 26); }
    return format === 'a' ? out.toLowerCase() : out;
  }
  return String(n);
}
export function numberNotes(settings = {}) {
  const counters = {};
  // The number that the next note of a kind will take.
  const next = kind => (counters[kind] ?? (Number(settings?.[kind]?.['text:start-value']) || 0)) + 1;
  const number = (attrs) => {
    if (attrs.label != null && attrs.label !== '') return String(attrs.label);
    const kind = kindOf(attrs), opts = settings?.[kind] || {};
    const n = counters[kind] = next(kind);
    return (opts['style:num-prefix'] || '') + numeral(n, opts['style:num-format'], opts['style:num-letter-sync'] === 'true') + (opts['style:num-suffix'] || '');
  };
  // A section break can start the numbers again at 1 (section-break.js).
  const restart = () => { counters.footnote = counters.endnote = 0; };
  return Object.assign(number, { next, restart });
}

// Rich Text files (3.11.0). An .rtf file used to open as its own source code.
//
// This reads what a first draft needs from one: the text and its paragraphs,
// headings, bold, italic, underline, strikethrough, superscript and
// subscript, links, bulleted and numbered lists, footnotes and endnotes.
// Fonts, sizes, colors, pictures, comments and page layout stay behind, and
// a table arrives as one paragraph for each row, with a tab between cells.
// The result is a document for the editor, built directly (not as HTML) so
// that tabs and runs of spaces arrive as they were typed.
//
// RTF is a stream of groups in braces, control words that start with a
// backslash, and text. A group saves the formatting in force and restores
// it when it closes. A group that starts with a destination word holds
// something other than text (the font table, a picture, a footnote); one
// that starts with \* names a destination a reader may skip when it does
// not know it.

// Windows code pages by the font table's \fcharset number.
const CHARSET_PAGE = {
  0: 1252, 77: 10000, 128: 932, 129: 949, 134: 936, 136: 950, 161: 1253, 162: 1254, 163: 1258,
  177: 1255, 178: 1256, 186: 1257, 204: 1251, 222: 874, 238: 1250,
};
// Their names for TextDecoder.
const PAGE_LABEL = {
  874: 'windows-874', 932: 'shift_jis', 936: 'gbk', 949: 'euc-kr', 950: 'big5', 1250: 'windows-1250',
  1251: 'windows-1251', 1252: 'windows-1252', 1253: 'windows-1253', 1254: 'windows-1254', 1255: 'windows-1255',
  1256: 'windows-1256', 1257: 'windows-1257', 1258: 'windows-1258', 10000: 'macintosh', 866: 'ibm866',
};
// Destinations with nothing to bring into the text.
const SKIPPED = new Set([
  'colortbl', 'info', 'pict', 'header', 'headerl', 'headerr', 'headerf', 'footer', 'footerl', 'footerr', 'footerf',
  'ftnsep', 'ftnsepc', 'ftncn', 'aftnsep', 'aftnsepc', 'aftncn', 'pn', 'pntxta', 'pntxtb', 'xe', 'tc', 'tcn',
  'nonshppict', 'shpinst', 'objdata', 'objclass', 'objname', 'do', 'sp', 'template', 'operator', 'listtable',
  'listoverridetable', 'revtbl', 'rsidtbl', 'generator', 'annotation', 'atnid', 'atnauthor', 'bkmkstart', 'bkmkend',
  'falt', 'panose', 'fname', 'themedata', 'datastore', 'latentstyles', 'filetbl', 'private', 'userprops',
]);
// Words that stand for one character.
const CHARACTERS = {
  emdash: '\u2014', endash: '\u2013', lquote: '\u2018', rquote: '\u2019', ldblquote: '\u201C', rdblquote: '\u201D',
  bullet: '\u2022', tab: '\t', line: '\n', emspace: '\u2003', enspace: '\u2002', qmspace: '\u2005',
  zwj: '\u200D', zwnj: '\u200C',
};
// \~ is a no-break space and \_ a no-break hyphen.
const SYMBOLS = { '~': '\u00A0', '_': '\u2011', '{': '{', '}': '}', '\\': '\\' };

// Characters with no place in a paragraph. A tab stays.
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
const escapeHtml = text => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escapeAttribute = text => escapeHtml(text).replace(/"/g, '&quot;');

function decodeBytes(bytes, page) {
  try { return new TextDecoder(PAGE_LABEL[page] || 'windows-1252').decode(new Uint8Array(bytes)); }
  catch { return new TextDecoder('windows-1252').decode(new Uint8Array(bytes)); }
}

// The marker Word writes in front of a list paragraph for older readers.
// A number, letter or Roman numeral means a numbered list, any other mark
// a bulleted one, and a longer label (2.1, Article 3) no list at all.
const ROMAN = { i: 1, v: 5, x: 10, l: 50, c: 100, d: 500, m: 1000 };
function roman(text) {
  let total = 0;
  const digits = [...text.toLowerCase()].map(letter => ROMAN[letter]);
  digits.forEach((value, at) => { total += value < (digits[at + 1] || 0) ? -value : value; });
  return total;
}
// `running` is the numbering of the list this paragraph would continue: after
// iv., a lone v. is the Roman five and not the letter v.
function listKind(label, running) {
  if (!label) return null;
  const parts = /^(\(?)([\p{L}\p{N}]{1,6})([.)]?)$/u.exec(label);
  if (!parts) return /[\p{L}\p{N}]/u.test(label) ? null : { type: 'bulletList', key: 'bullet', attrs: { bullet: null } };
  const [, prefix, value, suffix] = parts;
  const ordered = (format, start) => ({ type: 'orderedList', format, key: format + prefix + suffix, attrs: { start, format, prefix, suffix } });
  if (/^\d{1,4}$/.test(value)) return ordered('1', Number(value));
  if (!suffix && !prefix) return null;
  if (/^[ivxlcdm]+$/i.test(value) && (value.length > 1 || /^i$/i.test(value) || /^i$/i.test(running || '')) && roman(value) < 4000)
    return ordered(value === value.toLowerCase() ? 'i' : 'I', roman(value));
  if (/^[a-z]$/i.test(value)) return ordered(value === value.toLowerCase() ? 'a' : 'A', value.toLowerCase().charCodeAt(0) - 96);
  return null;
}

// A paragraph's text with its formatting, as the editor's inline nodes. In a
// heading, bold is the heading's own.
function inlineNodes(runs, heading = false) {
  const nodes = [];
  for (const run of runs) {
    if (run.note) {
      nodes.push({ type: 'endnote', attrs: { key: crypto.randomUUID(), kind: run.note.kind, html: run.note.html, label: null } });
      continue;
    }
    const marks = [];
    if (run.link) marks.push({ type: 'link', attrs: { href: run.link } });
    if (run.bold && !heading) marks.push({ type: 'bold' });
    if (run.italic) marks.push({ type: 'italic' });
    // Word and Writer underline every link; a link is drawn underlined
    // already, and the extra mark would stay behind if the link were removed.
    if (run.underline && !run.link) marks.push({ type: 'underline' });
    if (run.strike) marks.push({ type: 'strike' });
    if (run.vertical) marks.push({ type: run.vertical > 0 ? 'superscript' : 'subscript' });
    const mark = node => marks.length ? { ...node, marks } : node;
    run.text.replace(CONTROL, '').split('\n').forEach((piece, at) => {
      if (at) nodes.push({ type: 'hardBreak' });
      if (piece) nodes.push(mark({ type: 'text', text: piece }));
    });
  }
  return nodes;
}
// The same for a note, which keeps its text as HTML.
function inlineHtml(runs) {
  let html = '';
  for (const run of runs) {
    if (run.note) continue;
    let part = escapeHtml(run.text.replace(CONTROL, '')).replace(/\n/g, '<br>');
    if (run.vertical > 0) part = '<sup>' + part + '</sup>';
    if (run.vertical < 0) part = '<sub>' + part + '</sub>';
    if (run.strike) part = '<s>' + part + '</s>';
    if (run.underline && !run.link) part = '<u>' + part + '</u>';
    if (run.italic) part = '<em>' + part + '</em>';
    if (run.bold) part = '<strong>' + part + '</strong>';
    if (run.link) part = '<a href="' + escapeAttribute(run.link) + '">' + part + '</a>';
    html += part;
  }
  return html;
}
const hasText = runs => runs.some(run => run.note || run.text.trim());
const block = (type, content, attrs) => ({ type, ...(attrs ? { attrs } : {}), ...(content.length ? { content } : {}) });

// Paragraphs as the editor's blocks. Neighboring list paragraphs become one
// list, nested by their level.
function blockNodes(paragraphs) {
  const out = [];
  let open = [];
  for (const paragraph of paragraphs) {
    const label = (paragraph.marker || '').trim();
    const depth = Math.min(Math.max(0, paragraph.listLevel || 0), open.length);
    const kind = paragraph.level ? null : listKind(label, open[depth]?.format);
    if (!kind) {
      open = [];
      // A numbered heading, or a paragraph numbered 2.1 or Article 3, keeps
      // its number as text.
      const number = /[\p{L}\p{N}]/u.test(label) ? [{ type: 'text', text: label + ' ' }] : [];
      const content = [...number, ...inlineNodes(paragraph.runs, !!paragraph.level)];
      out.push(paragraph.level ? block('heading', content, { level: paragraph.level }) : block('paragraph', content));
      continue;
    }
    open.length = Math.min(open.length, depth + 1);
    let list = open[depth];
    if (list && list.key !== kind.key) { open.length = depth; list = null; }
    if (!list) {
      list = { key: kind.key, format: kind.format, node: { type: kind.type, attrs: kind.attrs, content: [] } };
      if (depth === 0) out.push(list.node); else open[depth - 1].node.content.at(-1).content.push(list.node);
      open[depth] = list;
    }
    list.node.content.push({ type: 'listItem', content: [block('paragraph', inlineNodes(paragraph.runs))] });
  }
  return out;
}

// Reads an RTF file. Returns { doc }: the document, as the editor's JSON.
export function importRTF(source) {
  const text = String(source ?? '');
  const length = text.length;
  const fonts = new Map(), styles = new Map(), fields = [];
  let defaultPage = 1252, defaultFont = null, endnotesOnly = false;

  // Where text goes: the document, or the note being read.
  const newSink = kind => ({ kind, paragraphs: [], runs: [] });
  const body = newSink(null), outer = [];
  let out = body;
  let marker = '';      // the list marker of the paragraph being read
  let bytes = [], bytesPage = 0;
  let fallback = 0;     // characters still to skip after a \u

  const stack = [];
  let state = {
    target: 'text', root: false, star: false, bold: false, italic: false, underline: false, strike: false,
    vertical: 0, hidden: false, deleted: false, link: null, uc: 1, page: null, level: 0, listLevel: 0,
    entry: null, fontId: null, field: false,
  };
  const page = () => state.page ?? fonts.get(defaultFont) ?? defaultPage;
  const writing = () => state.target === 'text' && !state.hidden && !state.deleted;

  function flushBytes() {
    if (!bytes.length) return;
    const decoded = decodeBytes(bytes, bytesPage);
    bytes = [];
    put(decoded);
  }
  function put(chars) {
    if (!chars) return;
    if (state.target === 'instruction') { fields.at(-1).instruction += chars; return; }
    if (state.target === 'marker') { marker += chars; return; }
    if (state.target === 'styles') { if (state.entry) state.entry.name += chars; return; }
    if (!writing()) return;
    const last = out.runs.at(-1);
    const same = last && !last.note && last.bold === state.bold && last.italic === state.italic && last.underline === state.underline &&
      last.strike === state.strike && last.vertical === state.vertical && last.link === state.link;
    if (same) last.text += chars;
    else out.runs.push({ text: chars, bold: state.bold, italic: state.italic, underline: state.underline,
      strike: state.strike, vertical: state.vertical, link: state.link });
  }
  function endParagraph() {
    out.paragraphs.push({ runs: out.runs, level: state.level, marker, listLevel: state.listLevel });
    out.runs = [];
    marker = '';
  }
  function resetCharacter() {
    Object.assign(state, { bold: false, italic: false, underline: false, strike: false, vertical: 0, hidden: false, deleted: false, page: null });
  }
  // A note's paragraphs become the HTML the note keeps.
  function closeNote() {
    if (hasText(out.runs) || !out.paragraphs.length) endParagraph();
    const note = out;
    out = outer.pop();
    const first = note.paragraphs[0]?.runs[0];
    if (first && !first.note) first.text = first.text.replace(/^\s+/, '');
    const html = note.paragraphs.map(p => '<p>' + inlineHtml(p.runs) + '</p>').join('');
    marker = note.marker;
    out.runs.push({ note: { kind: endnotesOnly ? 'endnote' : note.kind, html } });
  }

  // One control word. `on` is false for a zero parameter (\b0).
  function word(name, parameter) {
    const on = parameter !== 0;
    const star = state.star;
    state.star = false;
    if (state.target === 'fonts') {
      if (name === 'f') state.fontId = parameter;
      else if (name === 'fcharset' && state.fontId !== null && CHARSET_PAGE[parameter]) fonts.set(state.fontId, CHARSET_PAGE[parameter]);
      else if (name === 'cpg' && state.fontId !== null && parameter) fonts.set(state.fontId, parameter);
      return;
    }
    if (state.target === 'styles') {
      const entry = state.entry;
      if (!entry) return;
      if (name === 's') entry.number = parameter ?? 0;
      else if (name === 'cs' || name === 'ds' || name === 'ts') entry.paragraph = false;
      else if (name === 'outlinelevel' && parameter >= 0 && parameter <= 5) entry.level = parameter + 1;
      return;
    }
    if (state.target === 'skip') return;
    switch (name) {
      case 'fonttbl': state.target = 'fonts'; return;
      case 'stylesheet': state.target = 'styles'; state.root = true; return;
      case 'footnote':
        if (state.target !== 'text') { state.target = 'skip'; return; }
        outer.push(out);
        out = newSink('footnote');
        out.marker = marker;
        marker = '';
        state.root = 'note';
        resetCharacter();
        Object.assign(state, { level: 0, listLevel: 0, link: null });
        return;
      case 'ftnalt': if (outer.length) out.kind = 'endnote'; return;
      case 'field': fields.push({ instruction: '', href: null }); state.field = true; return;
      case 'fldinst': if (fields.length) { state.target = 'instruction'; state.root = 'instruction'; } else state.target = 'skip'; return;
      case 'fldrslt': if (fields.at(-1)?.href) state.link = fields.at(-1).href; return;
      case 'listtext': case 'pntext':
        if (state.target === 'text') { state.target = 'marker'; marker = ''; }
        return;
    }
    if (SKIPPED.has(name) || star) { state.target = 'skip'; return; }
    if (state.target !== 'text') return;
    if (Object.hasOwn(CHARACTERS, name)) { put(CHARACTERS[name]); return; }
    switch (name) {
      case 'par': case 'sect': endParagraph(); break;
      case 'cell': case 'nestcell': put('\t'); break;
      case 'row': case 'nestrow': {
        const last = out.runs.at(-1);
        if (last && !last.note) last.text = last.text.replace(/\t$/, '');
        if (hasText(out.runs)) endParagraph(); else out.runs = [];
        break;
      }
      case 'pard': state.level = 0; state.listLevel = 0; break;
      case 'plain': resetCharacter(); break;
      case 's': state.level = styles.get(parameter)?.level || 0; break;
      case 'outlinelevel': state.level = parameter >= 0 && parameter <= 5 ? parameter + 1 : 0; break;
      case 'ilvl': state.listLevel = parameter || 0; break;
      case 'b': state.bold = on; break;
      case 'i': state.italic = on; break;
      case 'strike': case 'striked': state.strike = on; break;
      case 'ulnone': state.underline = false; break;
      case 'super': state.vertical = on ? 1 : 0; break;
      case 'sub': state.vertical = on ? -1 : 0; break;
      case 'nosupersub': state.vertical = 0; break;
      case 'v': state.hidden = on; break;
      case 'deleted': state.deleted = on; break;
      case 'f': state.page = fonts.get(parameter) ?? null; break;
      default:
        // \ul and its kinds (\uld, \uldb, \ulw, \ulwave and the rest).
        if (/^ul(?:d|db|w|th|dash|dashd|dashdd|wave|hwave|ldash|thd|thdash|thdashd|thdashdd|thldash|ululdbwave)?$/.test(name)) state.underline = on;
    }
  }

  let at = 0;
  while (at < length) {
    const ch = text[at];
    if (ch === '{') {
      flushBytes();
      fallback = 0;
      stack.push(state);
      // A style sheet entry is each group directly inside the style sheet.
      const entry = state.target === 'styles' && state.root === true ? { number: 0, level: 0, name: '', paragraph: true } : state.entry;
      state = { ...state, root: entry !== state.entry ? 'entry' : false, star: false, entry, field: false, fontId: state.target === 'fonts' ? state.fontId : null };
      at++;
    } else if (ch === '}') {
      flushBytes();
      fallback = 0;
      if (state.root === 'note' && outer.length) closeNote();
      else if (state.root === 'instruction') {
        const link = /HYPERLINK\s+(?:\\[a-z]\s+)*"([^"]+)"/i.exec(fields.at(-1).instruction);
        if (link && /^(?:https?:|mailto:|ftp:|tel:)/i.test(link[1].trim())) fields.at(-1).href = link[1].trim();
      } else if (state.root === 'entry' && state.entry?.paragraph) {
        const name = state.entry.name.replace(/;.*$/s, '').trim();
        const heading = /^heading\s+([1-6])$/i.exec(name);
        styles.set(state.entry.number, { name, level: state.entry.level || (heading ? Number(heading[1]) : 0) });
      }
      if (state.field) fields.pop();
      if (stack.length) state = stack.pop();
      at++;
      // The file's one outer group has closed: anything after it is not text.
      if (!stack.length) break;
    } else if (ch === '\\') {
      const next = text[at + 1];
      if (next === undefined) break;
      if (/[a-zA-Z]/.test(next)) {
        let end = at + 1;
        while (end < length && /[a-zA-Z]/.test(text[end])) end++;
        const name = text.slice(at + 1, end);
        let parameter = null;
        if (text[end] === '-' ? /\d/.test(text[end + 1] || '') : /\d/.test(text[end] || '')) {
          let digits = end + (text[end] === '-' ? 1 : 0);
          while (digits < length && /\d/.test(text[digits])) digits++;
          parameter = Number(text.slice(end, digits));
          end = digits;
        }
        if (text[end] === ' ') end++;
        at = end;
        flushBytes();
        if (name === 'bin') { at += Math.max(0, parameter || 0); continue; }
        if (name === 'u' && parameter !== null) {
          put(String.fromCharCode(parameter < 0 ? parameter + 65536 : parameter));
          fallback = state.uc;
          continue;
        }
        if (name === 'uc') { state.uc = Math.max(0, parameter ?? 1); continue; }
        if (name === 'ansicpg' && parameter) { defaultPage = parameter; continue; }
        if (name === 'mac') { defaultPage = 10000; continue; }
        if (name === 'deff') { defaultFont = parameter; continue; }
        if (name === 'fet') { endnotesOnly = parameter === 1; continue; }
        word(name, parameter);
      } else if (next === "'") {
        const hex = text.slice(at + 2, at + 4);
        at += 4;
        if (!/^[0-9a-fA-F]{2}$/.test(hex)) continue;
        if (fallback > 0) { fallback--; continue; }
        if (bytes.length && bytesPage !== page()) flushBytes();
        bytesPage = page();
        state.star = false;
        bytes.push(parseInt(hex, 16));
      } else {
        at += 2;
        flushBytes();
        if (next === '*') { state.star = true; continue; }
        state.star = false;
        if (next === '\n' || next === '\r') { if (state.target === 'text') endParagraph(); }
        else if (Object.hasOwn(SYMBOLS, next)) {
          if (fallback > 0) fallback--; else put(SYMBOLS[next]);
        }
      }
    } else {
      at++;
      if (ch === '\n' || ch === '\r' || !stack.length) continue;
      if (fallback > 0) { fallback--; continue; }
      flushBytes();
      state.star = false;
      put(ch);
    }
  }
  flushBytes();
  while (outer.length) closeNote();
  if (hasText(out.runs)) endParagraph();
  // The last \par of a file ends its last paragraph; nothing follows it.
  if (!body.paragraphs.length) body.paragraphs.push({ runs: [], level: 0, marker: '', listLevel: 0 });
  return { doc: { type: 'doc', content: blockNodes(body.paragraphs) } };
}

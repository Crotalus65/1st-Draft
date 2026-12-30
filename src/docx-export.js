// Word (.docx) export. Like the ODT writer it reads the editing model (notes,
// comments and styles included), never a print snapshot. The docx library
// writes WordprocessingML; this file only decides what goes where.
import {
  AlignmentType, BorderStyle, CommentRangeEnd, CommentRangeStart, CommentReference, Document,
  EndnoteReferenceRun, ExternalHyperlink, FootnoteReferenceRun, ImageRun, LevelFormat, NoteNumberRestart, NumberFormat,
  Packer, PageOrientation, Paragraph, SectionType, ShadingType, Tab, Table, TableCell, TableRow, TextRun, WidthType,
} from 'docx';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { DOMParser as ModelParser } from 'prosemirror-model';
import { characterProps, effectKeys, getManifest, headingScales, mapped, resolved } from './style-catalog.js';
import { annotatedJSON, commentsOf } from './comments.js';
import { kindOf } from './note-labels.js';
import { restarts } from './section-break.js';
import { fontFamily, ofColor } from './odt.js';
import { pt } from './units.js';
import { fromBase64 } from './base64.js';
import { stripDocumentExtension } from '../shared/file-types.js';

const twips = (points) => Math.round(points * 20);
const hex = (value, bg = false) => {
  const c = ofColor(value, bg);
  return c && c !== 'transparent' ? c.slice(1).toUpperCase() : undefined;
};
// Word's highlight palette; any other color becomes shading behind the text.
const highlights = {
  FFFF00: 'yellow', '00FF00': 'green', '00FFFF': 'cyan', FF00FF: 'magenta', '0000FF': 'blue',
  FF0000: 'red', '000080': 'darkBlue', '008080': 'darkCyan', '008000': 'darkGreen',
  '800080': 'darkMagenta', '800000': 'darkRed', '808000': 'darkYellow', '808080': 'darkGray',
  C0C0C0: 'lightGray', '000000': 'black', FFFFFF: 'white',
};
const noteFormats = {
  1: NumberFormat.DECIMAL, a: NumberFormat.LOWER_LETTER, A: NumberFormat.UPPER_LETTER,
  i: NumberFormat.LOWER_ROMAN, I: NumberFormat.UPPER_ROMAN,
};
const alignments = {
  left: AlignmentType.LEFT, center: AlignmentType.CENTER, right: AlignmentType.RIGHT,
  justify: AlignmentType.JUSTIFIED,
};

function runProps(p) {
  const r = {};
  if (p.bold !== undefined) r.bold = !!p.bold;
  if (p.italic !== undefined) r.italics = !!p.italic;
  if (p.underline !== undefined) r.underline = p.underline ? {} : { type: 'none' };
  if (p.strike) r.strike = true;
  if (p.position === 'super') r.superScript = true;
  if (p.position === 'sub') r.subScript = true;
  const font = p.fontFamily && fontFamily(p.fontFamily);
  if (font) r.font = font;
  if (p.fontSizePt) r.size = Math.max(2, Math.round(p.fontSizePt * 2));
  const color = p.color && hex(p.color);
  if (color) r.color = color;
  const fill = p.background && hex(p.background, true);
  if (fill) {
    if (highlights[fill]) r.highlight = highlights[fill];
    else r.shading = { type: ShadingType.CLEAR, color: 'auto', fill };
  }
  return r;
}
// Spacing and indents are in em of the paragraph's own size, as on screen.
function paragraphProps(p, size) {
  const o = {};
  if (alignments[p.align]) o.alignment = alignments[p.align];
  const spacing = {};
  if (p.spaceBeforeEm !== undefined) spacing.before = twips(p.spaceBeforeEm * size);
  if (p.spaceAfterEm !== undefined) spacing.after = twips(p.spaceAfterEm * size);
  if (p.lineHeight) { spacing.line = Math.round(p.lineHeight * 240); spacing.lineRule = 'auto'; }
  if (Object.keys(spacing).length) o.spacing = spacing;
  const indent = {};
  if (p.indentEm !== undefined) indent.left = twips(p.indentEm * size);
  if (p.rightIndentEm !== undefined) indent.right = twips(p.rightIndentEm * size);
  if (p.firstLineEm > 0) indent.firstLine = twips(p.firstLineEm * size);
  else if (p.firstLineEm < 0) indent.hanging = twips(-p.firstLineEm * size);
  if (Object.keys(indent).length) o.indent = indent;
  const fill = p.background && hex(p.background, true);
  if (fill) o.shading = { type: ShadingType.CLEAR, color: 'auto', fill };
  if (p.borderColor) o.border = { left: { style: BorderStyle.SINGLE, size: 18, color: hex(p.borderColor), space: Math.round(size) } };
  return o;
}

// Writer's page settings, when the document came from Writer, else US Letter.
function pageFrom(fidelity) {
  const page = { size: { width: twips(612), height: twips(792), orientation: PageOrientation.PORTRAIT },
    margin: { top: 1440, right: 1440, bottom: 1440, left: 1440 } };
  const layout = fidelity?.page?.layouts?.[0];
  if (!layout) return page;
  try {
    const el = new DOMParser().parseFromString(layout, 'application/xml').querySelector('*|page-layout-properties');
    const get = (name) => { const v = pt(el?.getAttributeNS('urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0', name)); return v > 0 ? twips(v) : null; };
    const width = get('page-width'), height = get('page-height');
    if (width && height) page.size = { width, height, orientation: width > height ? PageOrientation.LANDSCAPE : PageOrientation.PORTRAIT };
    for (const side of ['top', 'right', 'bottom', 'left']) {
      const v = el && el.getAttributeNS('urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0', 'margin-' + side);
      if (v != null) page.margin[side] = twips(pt(v) || 0);
    }
  } catch { /* keep US Letter */ }
  return page;
}

async function pictureBytes(src) {
  let bytes, type;
  const embedded = /^data:(image\/(?:png|jpeg|gif|webp|bmp|svg\+xml));base64,([\s\S]+)$/i.exec(src);
  if (embedded) { type = embedded[1].toLowerCase(); bytes = fromBase64(embedded[2]); }
  else if (!/^[a-z][a-z0-9+.-]*:/i.test(src)) {
    const result = await window.firstDraft?.exportImage?.(src);
    if (result?.bytes) { bytes = new Uint8Array(result.bytes); type = result.type; }
  }
  if (!bytes) return null;
  const blob = new Blob([bytes], { type });
  let width = 0, height = 0;
  if (type === 'image/svg+xml' || type === 'image/webp') {
    // Word reads PNG, JPEG, GIF and BMP everywhere; draw the rest as PNG.
    const url = URL.createObjectURL(blob);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      width = img.naturalWidth || 300; height = img.naturalHeight || 150;
      const canvas = new OffscreenCanvas(width, height);
      canvas.getContext('2d').drawImage(img, 0, 0, width, height);
      bytes = new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer());
      type = 'image/png';
    } catch { return null; } finally { URL.revokeObjectURL(url); }
  } else {
    try { const bm = await createImageBitmap(blob); width = bm.width; height = bm.height; bm.close(); } catch {}
  }
  return { bytes, type: { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/bmp': 'bmp' }[type], width, height };
}

export async function exportDOCX(ed, title, { fidelity = {} } = {}) {
  const m = getManifest(),
    doc = annotatedJSON(ed.state.doc),
    review = commentsOf(ed.state.doc),
    noteSettings = ed.state.doc.attrs.noteSettings || {},
    parser = ModelParser.fromSchema(ed.schema);
  const body = resolved('body', m), defaultSize = body.fontSizePt || 12;
  const page = pageFrom(fidelity);
  const textWidth = (page.size.width - page.margin.left - page.margin.right) / 15; // twips → CSS px

  // ---- styles: every 1st Draft style becomes a Word style of the same name
  const styleIds = new Map(), paragraphStyles = [], characterStyles = [];
  let counter = 0;
  for (const [id, s] of Object.entries(m.styles)) {
    const p = resolved(id, m), size = p.fontSizePt || defaultSize;
    const heading = /^h([1-6])$/.exec(s.role);
    if (s.kind === 'character') {
      const wid = 'FDChar' + ++counter;
      // In a Word character style these two attributes are native toggles.
      for (const key of ['bold', 'italic']) if (s.effects?.[key] === 'reverse') p[key] = true;
      styleIds.set(id, wid);
      characterStyles.push({ id: wid, name: s.name, basedOn: 'DefaultParagraphFont', quickFormat: true, run: runProps(p) });
      continue;
    }
    let wid;
    if (id === 'body') wid = 'Normal';
    else if (heading && mapped(s.role, m) === id) wid = 'Heading' + heading[1];
    else if (s.role === 'quote' && mapped('quote', m) === id) wid = 'Quote';
    else wid = 'FDStyle' + ++counter;
    styleIds.set(id, wid);
    const paragraph = paragraphProps(p, size);
    if (heading) paragraph.outlineLevel = Number(heading[1]) - 1;
    paragraphStyles.push({
      id: wid, name: wid === 'Normal' ? 'Normal' : /^Heading\d$/.test(wid) ? 'heading ' + heading[1] : s.name,
      basedOn: wid === 'Normal' ? undefined : 'Normal', next: 'Normal', quickFormat: true,
      run: runProps(p), paragraph,
    });
  }
  const fallback = (id, name, p) => {
    paragraphStyles.push({ id, name, basedOn: 'Normal', next: 'Normal', quickFormat: true,
      run: runProps(p), paragraph: paragraphProps(p, p.fontSizePt || defaultSize) });
  };
  headingScales.forEach((scale, i) => {
    if (![...styleIds.values()].includes('Heading' + (i + 1)))
      fallback('Heading' + (i + 1), 'heading ' + (i + 1), { fontSizePt: defaultSize * scale, bold: true, spaceBeforeEm: 0.6, spaceAfterEm: 0.25 });
  });
  if (![...styleIds.values()].includes('Quote'))
    fallback('Quote', 'Quote', { color: '#59636e', borderColor: '#d1d9e0', spaceBeforeEm: 0.5, spaceAfterEm: 0.5 });
  if (!mapped('codeBlock', m))
    fallback('FDCode', 'Code', { fontFamily: 'Consolas', background: '#f6f8fa', fontSizePt: defaultSize * 0.9, spaceBeforeEm: 0, spaceAfterEm: 0 });
  fallback('Caption', 'caption', { color: '#59636e', fontSizePt: defaultSize * 0.9, spaceBeforeEm: 0.4 });
  const inlineCode = mapped('inlineCode', m);
  if (!inlineCode)
    characterStyles.push({ id: 'FDInlineCode', name: 'Inline Code', basedOn: 'DefaultParagraphFont', run: runProps({ fontFamily: 'Consolas', background: '#eff1f3' }) });

  // ---- notes, comments and pictures
  const footnotes = {}, endnotes = {}, customMarks = [];
  let noteId = 0;
  const commentIds = new Map();
  review.forEach((c, i) => commentIds.set(c.id, i + 1));
  const pictures = new Map();
  (function collect(n) {
    if ((n.type === 'image' || n.type === 'figure') && n.attrs?.src) pictures.set(n.attrs.src, null);
    if (n.type === 'endnote') {
      const root = document.createElement('template');
      root.innerHTML = n.attrs.html || '<p></p>';
      n.note = parser.parse(root.content).toJSON();
      collect(n.note);
    }
    for (const c of n.content || []) collect(c);
  })(doc);
  for (const src of pictures.keys()) pictures.set(src, await pictureBytes(src));

  const numbering = [], listRefs = new Map();
  let listInstance = 0;
  function listReference(kind, attrs, start) {
    const { format = '1', prefix = '', suffix = '.', bullet = null } = attrs;
    const key = JSON.stringify([kind, format, prefix, suffix, bullet, start]);
    if (listRefs.has(key)) return listRefs.get(key);
    const reference = 'fd-list-' + (listRefs.size + 1);
    const levels = Array.from({ length: 9 }, (_, level) => ({
      level,
      format: kind === 'bulletList' ? LevelFormat.BULLET : noteFormats[format] || LevelFormat.DECIMAL,
      text: kind === 'bulletList' ? bullet || ['•', '◦', '▪'][level % 3] : prefix + '%' + (level + 1) + suffix,
      start: kind === 'bulletList' ? undefined : start,
      alignment: AlignmentType.LEFT,
      style: { paragraph: { indent: { left: 360 * (level + 1) + 360, hanging: 360 } } },
    }));
    numbering.push({ reference, levels });
    listRefs.set(key, reference);
    return reference;
  }

  function image(a, width = textWidth) {
    const pic = pictures.get(a.src);
    if (!pic?.type) return [new TextRun(a.alt ? '[' + a.alt + ']' : '[Picture]')];
    let w = Number(a.width) || pic.width || 144,
      h = Number(a.height) || (pic.width && pic.height ? (w * pic.height) / pic.width : 96);
    if (a.height && !a.width && pic.width && pic.height) w = (h * pic.width) / pic.height;
    if (w > width) { h *= width / w; w = width; }
    return [new ImageRun({ type: pic.type, data: pic.bytes, transformation: { width: Math.round(w), height: Math.round(h) },
      altText: a.alt || a.title ? { name: a.title || 'Picture', description: a.alt || '', title: a.title || '' } : undefined })];
  }

  function textRuns(text, props) {
    const out = [];
    const parts = String(text).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, '').split(/(\t|\r\n|\n|\r)/);
    for (const part of parts) {
      if (!part) continue;
      if (part === '\t') out.push(new TextRun({ ...props, children: [new Tab()] }));
      else if (/^[\r\n]/.test(part)) out.push(new TextRun({ ...props, break: 1 }));
      else out.push(new TextRun({ ...props, text: part }));
    }
    return out;
  }

  function inline(n, ctx) {
    if (n.type === 'fdAnnotation') {
      const id = commentIds.get(n.attrs.comment.id);
      if (!id) return [];
      const close = [new CommentRangeEnd(id), new TextRun({ children: [new CommentReference(id)] })];
      if (n.attrs.event === 'end') return close;
      return n.attrs.event === 'point' ? [new CommentRangeStart(id), ...close] : [new CommentRangeStart(id)];
    }
    // Formatting precedence: paragraph's own, then character style, then marks.
    const p = { ...ctx.text };
    let style, link, character = null;
    // Bold and italic put on this run itself, by a mark or the run's own override.
    const own = {};
    const note = props => { for (const key of effectKeys) if (props?.[key] !== undefined) own[key] = !!props[key]; };
    for (const mark of n.marks || []) {
      const a = mark.attrs || {};
      switch (mark.type) {
        case 'fdCharacter':
          if (styleIds.has(a.id)) { style = styleIds.get(a.id); character = a.id; }
          Object.assign(p, a.local);
          note(a.local);
          break;
        case 'fdInlineDirect': Object.assign(p, a.props); note(a.props); break;
        case 'link': link = a; break;
        case 'bold': case 'italic': case 'underline': case 'strike': p[mark.type] = true; note({ [mark.type]: true }); break;
        case 'superscript': p.position = 'super'; break;
        case 'subscript': p.position = 'sub'; break;
        case 'code': style = inlineCode ? styleIds.get(inlineCode) : 'FDInlineCode'; break;
        case 'highlight': p.background = a.color || '#ffff00'; break;
        case 'textStyle':
          if (a.color) p.color = a.color;
          if (a.fontFamily) p.fontFamily = a.fontFamily;
          if (a.fontSize) p.fontSizePt = pt(a.fontSize, ctx.size);
          break;
      }
    }
    // Word toggles bold and italic: set by the paragraph's style and again by
    // a character style, they cancel, and a character style cannot turn off
    // what the paragraph's style turns on. Where Word would come out unlike
    // the screen, the run says outright what it is (1.0.0): bold from a
    // character style stays bold in a bold heading, and a style that looks
    // the same everywhere is not made bold by the heading.
    if (character) {
      const definition = m.styles[character];
      const base = { ...ctx.styled, ...ctx.text };
      const look = characterProps(definition, base);
      const written = resolved(character, m);
      for (const key of effectKeys) {
        const want = own[key] ?? look[key] ?? !!base[key];
        const word = p[key] ?? (key === 'underline'
          ? written[key] ?? !!ctx.styled?.[key]
          : !!ctx.styled?.[key] !== (written[key] === true || definition.effects?.[key] === 'reverse'));
        if (want !== word) p[key] = want;
      }
    }
    const props = { ...runProps(p), style };
    let runs;
    if (n.type === 'text') runs = textRuns(n.text, props);
    else if (n.type === 'hardBreak') runs = [new TextRun({ ...props, break: 1 })];
    else if (n.type === 'image') runs = image(n.attrs, ctx.width);
    else if (n.type === 'endnote') {
      const footnote = kindOf(n.attrs) === 'footnote', id = ++noteId;
      const noteSize = resolved(mapped('note', m) || 'body', m).fontSizePt || defaultSize;
      const children = blocks(n.note.content, { role: 'note', size: noteSize, width: textWidth, inNote: true });
      (footnote ? footnotes : endnotes)[id] = { children: children.length ? children : [new Paragraph('')] };
      runs = [footnote ? new FootnoteReferenceRun(id) : new EndnoteReferenceRun(id)];
      if (n.attrs.label) {
        customMarks.push({ footnote, id, label: n.attrs.label });
        runs.push(new TextRun({ text: n.attrs.label, superScript: true }));
      }
    } else runs = [];
    if (link && /^(?:https?|mailto|tel):/i.test(link.href || '') && n.type === 'text')
      return [new ExternalHyperlink({ link: link.href, children: textRuns(n.text, { ...props, style: style || 'Hyperlink' }) })];
    return runs;
  }

  function paragraph(n, ctx) {
    const a = n.attrs || {};
    const role = n.type === 'heading' ? 'h' + a.level : n.type === 'codeBlock' ? 'codeBlock' : ctx.role || 'paragraph';
    const id = m.styles[a.fdStyle]?.kind === 'paragraph' ? a.fdStyle : role === 'paragraph' ? 'body' : mapped(role, m);
    let style = id ? styleIds.get(id) : undefined;
    if (!style) style = role === 'codeBlock' ? 'FDCode' : role === 'quote' ? 'Quote' : /^h\d$/.test(role) ? 'Heading' + a.level : 'Normal';
    const scale = n.type === 'heading' ? headingScales[a.level - 1] : n.type === 'codeBlock' ? 0.9 : 1;
    const size = (id && resolved(id, m).fontSizePt) || (ctx.size || defaultSize) * scale;
    const direct = { ...a.fdDirect };
    if (a.textAlign) direct.align = a.textAlign;
    if (a.lineHeight) direct.lineHeight = Number(a.lineHeight);
    if (ctx.checked) { direct.color = direct.color || '#59636e'; direct.strike = true; }
    const text = {};
    for (const key of ['fontFamily', 'fontSizePt', 'bold', 'italic', 'underline', 'strike', 'color'])
      if (direct[key] !== undefined) text[key] = direct[key];
    if (ctx.header) text.bold = true;
    const runSize = direct.fontSizePt || size;
    const children = [];
    if (ctx.taskBox != null) children.push(new TextRun({ ...runProps(text), text: (ctx.taskBox ? '☑' : '☐') + ' ' }));
    // What the paragraph's style makes of bold and italic, for inline().
    const named = id ? resolved(id, m) : null;
    const styled = { bold: named ? !!named.bold : /^h\d$/.test(role), italic: !!named?.italic, underline: !!named?.underline };
    for (const c of n.content || []) children.push(...inline(c, { text, size: runSize, width: ctx.width, styled }));
    const paraProps = paragraphProps(direct, runSize);
    return new Paragraph({ style, children, ...paraProps, numbering: ctx.numbering, ...(ctx.listIndent != null && !ctx.numbering ? { indent: { left: ctx.listIndent } } : {}) });
  }

  function list(n, ctx) {
    const level = ctx.level == null ? 0 : ctx.level + 1;
    const attrs = n.attrs || {};
    let reference = n.type === 'taskList' ? null : listReference(n.type, attrs, attrs.start ?? 1);
    let instance = ++listInstance;
    const out = [];
    for (const li of n.content || []) {
      if (n.type === 'orderedList' && li.attrs?.restart != null) {
        reference = listReference(n.type, attrs, li.attrs.restart);
        instance = ++listInstance;
      }
      const task = li.type === 'taskItem';
      (li.content || []).forEach((b, j) => {
        const first = j === 0 && ['paragraph', 'heading', 'codeBlock'].includes(b.type);
        out.push(...block(b, {
          ...ctx, level,
          numbering: first && reference ? { reference, level: Math.min(level, 8), instance } : undefined,
          listIndent: 360 * (level + 1) + 360,
          taskBox: task && j === 0 ? !!li.attrs?.checked : null,
          checked: task && j === 0 && li.attrs?.checked,
        }));
      });
    }
    return out;
  }

  function table(n, ctx) {
    const rows = n.content || [];
    let count = 0;
    const widths = [];
    rows.forEach((row) => {
      let col = 0;
      for (const cell of row.content || []) {
        const { colspan = 1, colwidth } = cell.attrs || {};
        for (let x = 0; x < colspan; x++) if (colwidth?.[x] > 0) widths[col + x] = colwidth[x];
        col += colspan;
      }
      count = Math.max(count, col);
    });
    if (!count) return [];
    const available = ctx.width || textWidth;
    const specified = widths.reduce((s, w) => s + (w || 0), 0), flexible = count - widths.filter(Boolean).length;
    const fill = flexible ? Math.max(25, (available - specified) / flexible) : 0;
    const scale = Math.min(1, available / (specified + flexible * fill || available));
    const columns = Array.from({ length: count }, (_, i) => (widths[i] || fill) * scale);
    const border = { style: BorderStyle.SINGLE, size: 6, color: 'D1D9E0' };
    const borders = { top: border, bottom: border, left: border, right: border };
    let col;
    return [new Table({
      columnWidths: columns.map((w) => Math.round(w * 15)),
      width: { size: Math.round(columns.reduce((s, w) => s + w, 0) * 15), type: WidthType.DXA },
      rows: rows.map((row) => {
        col = 0;
        const header = row.content?.length && row.content.every((c) => c.type === 'tableHeader');
        return new TableRow({ tableHeader: header || undefined, children: (row.content || []).map((cell) => {
          const { colspan = 1, rowspan = 1 } = cell.attrs || {};
          const w = columns.slice(col, col + colspan).reduce((s, v) => s + v, 0);
          col += colspan;
          const h = cell.type === 'tableHeader';
          const content = blocks(cell.content, { ...ctx, header: h, width: Math.max(1, w - 16), level: null, numbering: undefined, listIndent: null });
          return new TableCell({
            columnSpan: colspan > 1 ? colspan : undefined, rowSpan: rowspan > 1 ? rowspan : undefined,
            width: { size: Math.round(w * 15), type: WidthType.DXA }, borders,
            shading: h ? { type: ShadingType.CLEAR, color: 'auto', fill: 'F6F8FA' } : undefined,
            margins: { top: 90, bottom: 90, left: 90, right: 90 },
            children: content.length ? content : [new Paragraph('')],
          });
        }) });
      }),
    })];
  }

  function block(n, ctx = {}) {
    switch (n.type) {
      case 'paragraph': case 'heading': case 'codeBlock': return [paragraph(n, ctx)];
      case 'blockquote': return blocks(n.content, { ...ctx, role: 'quote' });
      case 'orderedList': case 'bulletList': case 'taskList': return list(n, ctx);
      case 'table': return table(n, ctx);
      case 'horizontalRule':
        return [new Paragraph({ border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: 'D1D9E0', space: 1 } }, spacing: { before: 160, after: 160 } })];
      case 'figure':
        return [new Paragraph({ children: image(n.attrs, ctx.width), keepNext: true }), ...blocks(n.content, ctx)];
      case 'figcaption':
        return n.content?.length
          ? [new Paragraph({ style: 'Caption', children: n.content.flatMap((c) => inline(c, { text: {}, size: defaultSize * 0.9, width: ctx.width })) })]
          : [];
      default: return [];
    }
  }
  function blocks(arr, ctx) { return (arr || []).flatMap((n) => block(n, ctx)); }

  // Word numbers endnotes i, ii, iii unless it is told otherwise.
  const props = (kind, before) => ({
    numberFormat: { type: noteFormats[noteSettings[kind]?.['style:num-format']] || NumberFormat.DECIMAL },
    restart: restarts(before, kind) ? NoteNumberRestart.EACH_SECTION : undefined,
  });
  // A section break ends a Word section. The one after it goes on in place.
  const parts = [{ content: [], before: null }];
  for (const n of doc.content || []) {
    if (n.type === 'sectionBreak') parts.push({ content: [], before: n });
    else parts.at(-1).content.push(n);
  }
  const sections = parts.map(({ content, before }, at) => {
    const children = blocks(content, { size: defaultSize, width: textWidth });
    return { children: children.length ? children : [new Paragraph('')], properties: { page, type: at ? SectionType.CONTINUOUS : undefined,
      footnoteProperties: props('footnote', before), endnoteProperties: props('endnote', before) } };
  });
  const name = stripDocumentExtension(title);
  const document_ = new Document({
    creator: '1st Draft',
    title: /^Untitled$/i.test(name) ? undefined : name,
    styles: { paragraphStyles, characterStyles },
    numbering: { config: numbering.length ? numbering : [] },
    footnotes, endnotes,
    comments: { children: review.map((c, i) => ({
      id: i + 1, author: c.author || '1st Draft', initials: (c.author || '1D').split(/\s+/).map((w) => w[0]).join('').slice(0, 4),
      date: Number.isFinite(Date.parse(c.date)) ? new Date(c.date) : new Date(),
      children: String(c.text || '').split(/\r?\n/).map((line) => new Paragraph(line)),
    })) },
    sections,
  });
  let bytes = new Uint8Array(await (await Packer.toBlob(document_)).arrayBuffer());
  if (customMarks.length) bytes = applyCustomMarks(bytes, customMarks);
  if (sections.length > 1) bytes = endnotesBySection(bytes);
  return bytes;
}

// Word lists endnotes at the end of the document, or at the end of each
// section. It keeps that choice once, in the settings of the document.
function endnotesBySection(bytes) {
  const files = unzipSync(bytes);
  files['word/settings.xml'] = strToU8(strFromU8(files['word/settings.xml'])
    .replace(/(?=<w:compat\b|<\/w:settings>)/, '<w:endnotePr><w:pos w:val="sectEnd"/></w:endnotePr>'));
  return zipSync(files, { level: 6 });
}

// A note with its own label (such as *) shows that label in place of a number,
// at the reference and at the note itself.
function applyCustomMarks(bytes, marks) {
  const files = unzipSync(bytes);
  let documentXml = strFromU8(files['word/document.xml']);
  for (const kind of ['footnote', 'endnote']) {
    const part = 'word/' + kind + 's.xml';
    let notesXml = files[part] ? strFromU8(files[part]) : null;
    for (const { footnote, id, label } of marks) {
      if (footnote !== (kind === 'footnote')) continue;
      documentXml = documentXml.replace(`<w:${kind}Reference w:id="${id}"/>`, `<w:${kind}Reference w:customMarkFollows="1" w:id="${id}"/>`);
      if (notesXml) {
        const start = notesXml.indexOf(`<w:${kind} w:id="${id}"`);
        const ref = start < 0 ? -1 : notesXml.indexOf(`<w:${kind}Ref/>`, start);
        if (ref > 0) notesXml = notesXml.slice(0, ref) + '<w:t xml:space="preserve">' + label.replace(/&/g, '&amp;').replace(/</g, '&lt;') + '</w:t>' + notesXml.slice(ref + `<w:${kind}Ref/>`.length);
      }
    }
    if (notesXml) files[part] = strToU8(notesXml);
  }
  files['word/document.xml'] = strToU8(documentXml);
  return zipSync(files, { level: 6 });
}

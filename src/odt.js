// Native OpenDocument writer. Use the editing model (including notes), never a print snapshot.
import { zipSync, strToU8 } from 'fflate';
import { DOMParser as ModelParser } from 'prosemirror-model';
import { getManifest, headingScales, mapped, resolved, effectKeys } from './style-catalog.js';
import { annotatedJSON, commentsOf } from './comments.js';
import { kindOf, numberNotes } from './note-labels.js';
import { AT_BREAKS, restartNumbers, restarts } from './section-break.js';
import { headerCell } from './odf-styles.js';
import { allowedNoteKeys, noteContinuation, styleDigest } from './odf-fidelity.js';
import { version } from '../package.json';
import { pt } from './units.js';
import { fromBase64 } from './base64.js';
import { stripDocumentExtension } from '../shared/file-types.js';

const MIME = 'application/vnd.oasis.opendocument.text';
const namespaces = {
  office: 'office',
  style: 'style',
  text: 'text',
  table: 'table',
  draw: 'drawing',
  fo: 'xsl-fo-compatible',
  svg: 'svg-compatible',
  form: 'form',
  manifest: 'manifest',
};
const ns = Object.fromEntries(
  Object.entries(namespaces).map(([k, v]) => [
    'xmlns:' + k,
    'urn:oasis:names:tc:opendocument:xmlns:' + v + ':1.0',
  ]),
);
Object.assign(ns, {
  'xmlns:xlink': 'http://www.w3.org/1999/xlink',
  'xmlns:dc': 'http://purl.org/dc/elements/1.1/',
  'xmlns:meta': 'urn:oasis:names:tc:opendocument:xmlns:meta:1.0',
});
const declaration = '<?xml version="1.0" encoding="UTF-8"?>\n';
const esc = (value) =>
  String(value ?? '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
function tag(name, attrs = {}, children = '') {
  let s = '<' + name;
  for (const [k, v] of Object.entries(attrs))
    if (v !== undefined && v !== null) s += ' ' + k + '="' + esc(v) + '"';
  return children ? s + '>' + children + '</' + name + '>' : s + '/>';
}
const root = (name, body) => declaration + tag(name, { ...ns, 'office:version': '1.3' }, body);
const points = (n) => Number(Number(n).toFixed(4)) + 'pt';
// A single space between two words inside one run stays a literal space;
// ODF readers collapse only leading, trailing and repeated whitespace, so
// every other space (run edges, runs of spaces) is written as text:s.
function textContent(s) {
  const parts = String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').split(/( +|\t|\r\n|\r|\n)/);
  return parts
    .map((t, i) => {
      if (t === '') return '';
      if (t === ' ' && parts[i - 1] && parts[i + 1]) return ' ';
      if (t[0] === ' ') return tag('text:s', { 'text:c': t.length > 1 ? t.length : undefined });
      if (t === '\t') return '<text:tab/>';
      if (/^[\r\n]/.test(t)) return '<text:line-break/>';
      return esc(t);
    })
    .join('');
}
export function ofColor(v, bg = false) {
  if (!v || v === 'transparent') return bg ? 'transparent' : undefined;
  const can = (ofColor.canvas ||= document.createElement('canvas').getContext('2d'));
  can.fillStyle = '#000000';
  can.fillStyle = v;
  const c = can.fillStyle;
  if (c.startsWith('#')) return c;
  const n = c.match(/[\d.]+/g);
  if (!n || n.length < 3) return undefined;
  const a = n.length === 4 ? Number(n[3]) : 1;
  if (!a && bg) return 'transparent';
  return (
    '#' +
    n
      .slice(0, 3)
      .map((x) =>
        Math.round(Number(x) * a + 255 * (1 - a))
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  );
}
export function fontFamily(value) {
  const name = String(value || '')
    .split(',')[0]
    .replace(/^['"]|['"]$/g, '')
    .trim();
  return (
    {
      'sans-serif': 'Arial',
      'system-ui': 'Segoe UI',
      serif: 'Times New Roman',
      monospace: 'Consolas',
      'ui-monospace': 'Consolas',
    }[name] || name
  );
}
const cssPt = (value, base) => pt(value, base);
const idFor = (id) => 'FD_' + id;
const listNames = { orderedList: 'FDNumbers', bulletList: 'FDBullets', taskList: 'FDTasks' };
function listStyles() {
  const definitions = new Map();
  const variants = new Map();
  function define(kind, name, { format = '1', prefix = '', suffix = '.', letterSync, bullet } = {}) {
    let levels = '';
    for (let level = 1; level <= 10; level++) {
      const props = tag('style:list-level-properties', {
        'text:space-before': points(level * 18 - 9),
        'text:min-label-width': points(kind === 'taskList' ? 0 : 13),
        'text:min-label-distance': kind === 'orderedList' ? '3pt' : undefined,
      });
      levels += kind === 'bulletList'
        ? tag('text:list-level-style-bullet', {
            'text:level': level, 'text:bullet-char': bullet || ['•', '◦', '▪'][(level - 1) % 3],
          }, props)
        : tag('text:list-level-style-number', {
            'text:level': level, 'style:num-format': kind === 'taskList' ? '' : format,
            'style:num-prefix': prefix || undefined, 'style:num-suffix': kind === 'taskList' ? '' : suffix,
            'style:num-letter-sync': letterSync && ['A', 'a'].includes(format) ? 'true' : undefined,
          }, props);
    }
    definitions.set(name, tag('text:list-style', { 'style:name': name }, levels));
  }
  for (const [kind, name] of Object.entries(listNames)) define(kind, name);
  return {
    forList({ type, attrs = {} }) {
      const { format = '1', prefix = '', suffix = '.', letterSync = false, bullet = null } = attrs;
      if (format === '1' && !prefix && suffix === '.' && !letterSync && !bullet) return listNames[type];
      const key = JSON.stringify([type, format, prefix, suffix, letterSync, bullet]);
      if (!variants.has(key)) {
        const name = 'FDList' + (variants.size + 1);
        variants.set(key, name);
        define(type, name, attrs);
      }
      return variants.get(key);
    },
    xml: () => [...definitions.values()].join(''),
  };
}
export async function exportODT(ed, title, exportFonts, sourcePath, {fidelity = {}, includeComments = true} = {}) {
  const m = structuredClone(getManifest()),
    doc = includeComments ? annotatedJSON(ed.state.doc) : ed.state.doc.toJSON(),
    review = includeComments ? commentsOf(ed.state.doc) : [],
    noteSettings = ed.state.doc.attrs.noteSettings || {},
    citation = numberNotes(noteSettings),
    parser = ModelParser.fromSchema(ed.schema);
  const auto = [],
    styleCache = new Map(),
    fontNames = new Set(),
    fonts = new Map(),
    images = new Map(),
    files = {},
    media = new Map(),
    forms = [];
  const lists = listStyles();
  let tableCount = 0,
    imageCount = 0;
  const inlineCodeStyle = mapped('inlineCode', m);
  const body = resolved('body', m),
    defaultSize = body.fontSizePt || 12;
  function style(name, family, pp = {}, tp = {}, extra = {}, parent, display) {
    const attrs = {
      'style:name': name,
      'style:family': family,
      'style:display-name': display,
      'style:parent-style-name': parent,
      ...extra,
    };
    return tag(
      'style:style',
      attrs,
      (Object.keys(pp).length ? tag('style:paragraph-properties', pp) : '') +
        (Object.keys(tp).length ? tag('style:text-properties', tp) : ''),
    );
  }
  function fontName(family) {
    const name = fontFamily(family);
    if (!name) return undefined;
    fontNames.add(name);
    return name;
  }
  function props(p, basis = defaultSize, family = 'paragraph') {
    const tp = {},
      pp = {},
      size = p.fontSizePt || basis;
    if (p.fontFamily) {
      const name = fontName(p.fontFamily);
      for (const key of ['style:font-name', 'style:font-name-asian', 'style:font-name-complex'])
        tp[key] = name;
    }
    if (p.fontSizePt)
      for (const k of ['fo:font-size', 'style:font-size-asian', 'style:font-size-complex'])
        tp[k] = points(p.fontSizePt);
    for (const [key, odf, on, off] of [
      ['bold', 'font-weight', 'bold', 'normal'],
      ['italic', 'font-style', 'italic', 'normal'],
    ])
      if (p[key] !== undefined) {
        for (const k of ['fo:' + odf, 'style:' + odf + '-asian', 'style:' + odf + '-complex'])
          tp[k] = p[key] ? on : off;
      }
    if (p.underline !== undefined) tp['style:text-underline-style'] = p.underline ? 'solid' : 'none';
    if (p.strike !== undefined) tp['style:text-line-through-style'] = p.strike ? 'solid' : 'none';
    if (p.position) tp['style:text-position'] = p.position + ' 58%';
    if (p.color) tp['fo:color'] = ofColor(p.color);
    else if (p.color === null) tp['style:use-window-font-color'] = 'true';
    if (p.background !== undefined)
      (family === 'paragraph' ? pp : tp)['fo:background-color'] = ofColor(p.background, true);
    if (p.align)
      pp['fo:text-align'] = p.align === 'left' ? 'start' : p.align === 'right' ? 'end' : p.align;
    if (p.lineHeight) pp['fo:line-height'] = Math.round(p.lineHeight * 100) + '%';
    for (const [k, attr] of Object.entries({
      spaceBeforeEm: 'margin-top',
      spaceAfterEm: 'margin-bottom',
      indentEm: 'margin-left',
      rightIndentEm: 'margin-right',
      firstLineEm: 'text-indent',
    }))
      if (p[k] !== undefined) pp['fo:' + attr] = points(p[k] * size);
    if (p.borderColor !== undefined) {
      pp['fo:border-left'] = p.borderColor ? '2.25pt solid ' + ofColor(p.borderColor) : 'none';
      if (p.borderColor) pp['fo:padding-left'] = points(size);
    }
    return [pp, tp];
  }
  const reverseRuns = {};
  function automatic(family, parent, pp = {}, tp = {}, reversed = []) {
    if (!Object.keys(pp).length && !Object.keys(tp).length) return parent;
    const key = JSON.stringify([family, parent, pp, tp, reversed]);
    if (styleCache.has(key)) return styleCache.get(key);
    const name = 'A' + (auto.length + 1);
    if (reversed.length) reverseRuns[name] = reversed;
    auto.push(style(name, family, pp, tp, {}, parent));
    styleCache.set(key, name);
    return name;
  }
  function otherStyle(family, properties, attrs) {
    const key = JSON.stringify([family, attrs]);
    if (styleCache.has(key)) return styleCache.get(key);
    const name = 'A' + (auto.length + 1);
    auto.push(
      tag('style:style', { 'style:name': name, 'style:family': family }, tag(properties, attrs)),
    );
    styleCache.set(key, name);
    return name;
  }
  function noteJSON(html) {
    const root = document.createElement('template');
    root.innerHTML = html || '<p></p>';
    return parser.parse(root.content).toJSON();
  }
  function collect(n) {
    if (n.type === 'image' || n.type === 'figure') {
      const src = n.attrs.src;
      if (!images.has(src)) images.set(src, null);
    }
    if (n.type === 'endnote') {
      n.note = noteJSON(n.attrs.html);
      collect(n.note);
    }
    for (const child of n.content || []) collect(child);
  }
  collect(doc);
  async function imageInfo(src, index) {
    let href = src,
      bytes,
      type;
    const embedded = /^data:(image\/(?:png|jpeg|gif|webp|bmp|svg\+xml));base64,([\s\S]+)$/i.exec(src);
    if (embedded) {
      type = embedded[1].toLowerCase();
      bytes = fromBase64(embedded[2]);
    } else if (!/^https?:\/\//i.test(src) && sourcePath) {
      const result = await window.firstDraft?.exportImage?.(src);
      if (result?.bytes) {
        bytes = new Uint8Array(result.bytes);
        type = result.type;
      } else if (result?.url) href = result.url;
    }
    let w = 0,
      h = 0;
    if (bytes) {
      const blob = new Blob([bytes], { type });
      try {
        const bm = await createImageBitmap(blob);
        w = bm.width;
        h = bm.height;
        bm.close();
      } catch {}
      if (type === 'image/webp' && w && h) {
        const bm = await createImageBitmap(blob),
          canvas = new OffscreenCanvas(w, h);
        canvas.getContext('2d').drawImage(bm, 0, 0);
        bm.close();
        const png = await canvas.convertToBlob({ type: 'image/png' });
        bytes = new Uint8Array(await png.arrayBuffer());
        type = 'image/png';
      }
      href =
        'Pictures/image' + index + '.' + (({'image/jpeg':'jpg','image/svg+xml':'svg'})[type] || type.split('/')[1]);
      files[href] = [bytes, { level: 0 }];
      media.set(href, type);
    } else {
      const live = Array.from(ed.view.dom.querySelectorAll('img')).find(
        (el) => el.getAttribute('src') === src,
      );
      if (live) {
        w = live.naturalWidth;
        h = live.naturalHeight;
      }
    }
    return { href, w, h };
  }
  let sequence = 0;
  for (const src of images.keys()) images.set(src, await imageInfo(src, ++sequence));
  function picture(a, availableWidth = 624) {
    const im = images.get(a.src);
    if (!im) throw Error('An image could not be prepared.');
    let w = Number(a.width) || im.w || 144,
      h = Number(a.height) || (im.w && im.h ? (w * im.h) / im.w : 96);
    if (a.height && !a.width && im.h && im.w) w = (h * im.w) / im.h;
    if (w > availableWidth) {
      h *= availableWidth / w;
      w = availableWidth;
    }
    const content =
      tag('draw:image', {
        'xlink:type': 'simple',
        'xlink:href': im.href,
        'xlink:show': 'embed',
        'xlink:actuate': 'onLoad',
      }) +
      (a.title ? tag('svg:title', {}, esc(a.title)) : '') +
      (a.alt ? tag('svg:desc', {}, esc(a.alt)) : '');
    return tag(
      'draw:frame',
      {
        'draw:name': 'Picture ' + ++imageCount,
        'text:anchor-type': 'as-char',
        'svg:width': points(w * 0.75),
        'svg:height': points(h * 0.75),
      },
      content,
    );
  }
  function inline(n, ctx) {
    if (n.type === 'fdAnnotation') {
      const {comment:c,event} = n.attrs, a = {'office:name':c.id};
      if (event === 'end') return tag('office:annotation-end',a);
      const stamp = Date.parse(c.date);
      return tag('office:annotation',a,(c.author ? tag('dc:creator',{},esc(c.author)) : '') +
        (Number.isFinite(stamp) ? tag('dc:date',{},new Date(stamp).toISOString()) : '') +
        c.text.split(/\r?\n/).map(line=>tag('text:p',{},textContent(line))).join(''));
    }
    let value;
    if (n.type === 'text') value = textContent(n.text);
    else if (n.type === 'hardBreak') value = '<text:line-break/>';
    else if (n.type === 'image') value = picture(n.attrs, ctx.width);
    else if (n.type === 'endnote') {
      const kind = kindOf(n.attrs), id = mapped('note', m) || 'body';
      value = tag(
        'text:note',
        { 'text:id': 'note-' + n.attrs.key, 'text:note-class': kind },
        tag('text:note-citation', { 'text:label': n.attrs.label || undefined }, esc(citation(n.attrs))) +
          tag(
            'text:note-body',
            {},
            blocks(n.note.content, {
              role: 'note',
              size: resolved(id, m).fontSizePt || defaultSize,
            }),
          ),
      );
    } else throw Error('Unsupported inline content: ' + n.type);
    const namedMark = n.marks?.find((x) => x.type === 'fdCharacter');
    const named = namedMark?.attrs.id;
    let name = m.styles[named] ? idFor(named) : undefined;
    const p = { ...namedMark?.attrs.local };
    let link;
    for (const mark of n.marks || []) {
      const a = mark.attrs || {};
      switch (mark.type) {
        case 'fdCharacter':
          break;
        case 'fdInlineDirect':
          Object.assign(p,a.props);
          break;
        case 'link':
          link = a;
          break;
        case 'bold':
        case 'italic':
        case 'underline':
        case 'strike':
          p[mark.type] = true;
          break;
        case 'superscript':
          p.position = 'super';
          break;
        case 'subscript':
          p.position = 'sub';
          break;
        case 'code':
          name = inlineCodeStyle ? idFor(inlineCodeStyle) : 'FDInlineCode';
          if (!inlineCodeStyle) Object.assign(p, { fontFamily: 'Consolas', background: '#eff1f3' });
          break;
        case 'highlight':
          p.background = a.color || '#ffff00';
          break;
        case 'textStyle':
          if (a.color) p.color = a.color;
          if (a.fontFamily) p.fontFamily = a.fontFamily;
          if (a.fontSize)
            p.fontSizePt = cssPt(a.fontSize, (named && resolved(named, m).fontSizePt) || ctx.size);
          break;
        default:
          throw Error('Unsupported text formatting: ' + mark.type);
      }
    }
    // ODT styles have absolute values. Write each reversal as an automatic
    // style on the run so other readers display it exactly as composed.
    // The native style manifest preserves the rule for subsequent edits.
    const effects = m.styles[named]?.effects;
    const reversed = effects ? effectKeys.filter(key => effects[key] === 'reverse' && p[key] === undefined) : [];
    for (const key of reversed) p[key] = !(ctx.paragraph ?? body)[key];
    const [, tp] = props(p, ctx.size, 'text'),
      styleName = automatic('text', name, {}, tp, reversed);
    if (styleName) value = tag('text:span', { 'text:style-name': styleName }, value);
    if (link)
      value = tag(
        'text:a',
        {
          'xlink:type': 'simple',
          'xlink:href': link.href,
          'office:target-frame-name': link.target || undefined,
        },
        value,
      );
    return value;
  }
  function paragraph(n, ctx) {
    const a = n.attrs || {},
      role = n.type === 'heading' ? 'h' + a.level : n.type === 'codeBlock' ? 'codeBlock' : ctx.role || 'paragraph';
    const id =
      m.styles[a.fdStyle]?.kind === 'paragraph'
        ? a.fdStyle
        : role === 'paragraph'
          ? 'body'
          : mapped(role, m);
    const parent = id
      ? idFor(id)
      : role === 'codeBlock' ? 'FDCode' : role === 'quote'
        ? 'FDQuote'
        : role.startsWith('h')
          ? 'FDH' + a.level
          : idFor('body');
    const scale = n.type === 'heading' ? headingScales[a.level - 1] : n.type === 'codeBlock' ? 0.9 : 1;
    const size = (id && resolved(id, m).fontSizePt) || (ctx.size || defaultSize) * scale;
    const direct = { ...a.fdDirect };
    if (a.textAlign) direct.align = a.textAlign;
    if (a.lineHeight) direct.lineHeight = Number(a.lineHeight);
    // Spacing and indents are in em of the paragraph's own size, on screen
    // and here. Writer keeps a parent's values in points and treats space
    // before and after as one setting, so give it the full set it needs.
    if (id) {
      const style = resolved(id, m);
      const fill = keys => { for (const key of keys) if (!(key in direct) && style[key] !== undefined) direct[key] = style[key]; };
      if (direct.fontSizePt && direct.fontSizePt !== style.fontSizePt)
        fill(['spaceBeforeEm', 'spaceAfterEm', 'indentEm', 'rightIndentEm', 'firstLineEm']);
      else if (('spaceBeforeEm' in direct) !== ('spaceAfterEm' in direct)) fill(['spaceBeforeEm', 'spaceAfterEm']);
    }
    if (ctx.checked) {
      direct.color = direct.color || '#59636e';
      direct.strike = true;
    }
    const [pp, tp] = props(direct, size);
    if (ctx.header) tp['fo:font-weight'] = 'bold';
    const name = automatic('paragraph', parent, pp, tp);
    const paragraphProps = { ...(id ? resolved(id, m) : { ...body, bold: n.type === 'heading' || body.bold }), ...direct };
    const children =
      (ctx.taskBox != null ? checkbox(ctx.taskBox,direct.fontSizePt || size) : '') +
      (n.content || [])
        .map((c) => inline(c, { width: ctx.width, size: direct.fontSizePt || size, paragraph: paragraphProps }))
        .join('');
    return tag(
      n.type === 'heading' ? 'text:h' : 'text:p',
      { 'text:style-name': name, 'text:outline-level': n.type === 'heading' ? a.level : undefined },
      children,
    );
  }
  function checkbox(checked, size) {
    const id = 'task' + (forms.length + 1);
    forms.push(
      tag('form:checkbox', {
        'xml:id': id,
        'form:id': id,
        'form:name': id,
        'form:label': '',
        'form:current-state': checked ? 'checked' : 'unchecked',
        'form:state': checked ? 'checked' : 'unchecked',
        'form:visual-effect': 'flat',
      }),
    );
    return (
      tag('draw:control', {
        'draw:control': id,
        'draw:name': id,
        'text:anchor-type': 'as-char',
        'svg:width': points(size),
        'svg:height': points(size),
      }) + '<text:s/>'
    );
  }
  function list(n, ctx) {
    return tag(
      'text:list',
      { 'text:style-name': lists.forList(n), 'xml:id': n.attrs?.listId || undefined,
        'text:continue-list': n.attrs?.continueFrom || undefined },
      (n.content || [])
        .map((li, i) => {
          const task = li.type === 'taskItem';
          const content = (li.content || [])
            .map((b, j) =>
              block(b, {
                ...ctx,
                taskBox: task && j === 0 ? !!li.attrs.checked : null,
                checked: task && j === 0 && li.attrs.checked,
              }),
            )
            .join('');
          return tag(
            'text:list-item',
            {
              'text:start-value':
                n.type === 'orderedList' ? li.attrs?.restart ??
                  (i === 0 && !n.attrs?.continueFrom && n.attrs?.start != null && n.attrs.start !== 1
                    ? n.attrs.start : undefined) : undefined,
            },
            content,
          );
        })
        .join(''),
    );
  }
  function table(n, ctx) {
    const number = ++tableCount,
      rows = n.content || [],
      grid = rows.map(() => []),
      widths = [];
    let count = 0;
    rows.forEach((row, r) => {
      let col = 0;
      for (const cell of row.content || []) {
        while (grid[r][col] !== undefined) col++;
        const { colspan = 1, rowspan = 1, colwidth } = cell.attrs || {};
        grid[r][col] = cell;
        for (let y = r; y < Math.min(rows.length, r + rowspan); y++)
          for (let x = 0; x < colspan; x++) {
            if (x || y !== r) grid[y][col + x] = null;
            if (colwidth?.[x] > 0) widths[col + x] = colwidth[x];
          }
        col += colspan;
        count = Math.max(count, col);
      }
    });
    // A fully resized table has an intrinsic width in the editor. Flexible columns share the rest.
    const available = ctx.width || 624;
    const specified = widths.reduce((sum, width) => sum + (width || 0), 0);
    const flexible = count - widths.filter(Boolean).length;
    const fill = flexible ? Math.max(25, (available - specified) / flexible) : 0;
    const natural = specified + flexible * fill;
    const scale = Math.min(1, available / (natural || available));
    const columnWidths = Array.from({ length: count }, (_, i) => (widths[i] || fill) * scale);
    const tableStyle = otherStyle('table', 'style:table-properties', {
      'style:width': points(natural * scale * 0.75),
      'table:align': 'left',
    });
    const cols = Array.from({ length: count }, (_, i) =>
      tag('table:table-column', {
        'table:style-name': otherStyle('table-column', 'style:table-column-properties', {
          'style:column-width': points(columnWidths[i] * 0.75),
        }),
      }),
    ).join('');
    const cellStyle = (header) =>
      otherStyle('table-cell', 'style:table-cell-properties', {
        'fo:border': headerCell.border,
        'fo:padding': '4.5pt',
        'fo:background-color': header ? headerCell.background : undefined,
        'style:vertical-align': 'top',
      });
    let header = true,
      top = '',
      rest = '';
    grid.forEach((row, r) => {
      const isHeader =
        header && rows[r].content?.length && rows[r].content.every((c) => c.type === 'tableHeader');
      if (!isHeader) header = false;
      const cells = Array.from({ length: count }, (_, c) => {
        const v = row[c];
        if (v === null) return '<table:covered-table-cell/>';
        if (!v) return '<table:table-cell><text:p/></table:table-cell>';
        const h = v.type === 'tableHeader';
        return tag(
          'table:table-cell',
          {
            'table:style-name': cellStyle(h),
            'table:number-columns-spanned': v.attrs?.colspan > 1 ? v.attrs.colspan : undefined,
            'table:number-rows-spanned': v.attrs?.rowspan > 1 ? v.attrs.rowspan : undefined,
          },
          blocks(v.content, {
            ...ctx,
            header: h,
            width: Math.max(
              1,
              columnWidths.slice(c, c + (v.attrs?.colspan || 1)).reduce((a, b) => a + b, 0) - 16,
            ),
          }),
        );
      }).join('');
      const line = tag('table:table-row', {}, cells);
      if (isHeader) top += line;
      else rest += line;
    });
    return tag(
      'table:table',
      { 'table:name': 'Table' + number, 'table:style-name': tableStyle },
      cols + (top ? tag('table:table-header-rows', {}, top) : '') + rest,
    );
  }
  function block(n, ctx = {}) {
    switch (n.type) {
      case 'paragraph':
      case 'heading':
      case 'codeBlock':
        return paragraph(n, ctx);
      case 'blockquote':
        return blocks(n.content, { ...ctx, role: 'quote' });
      case 'orderedList':
      case 'bulletList':
      case 'taskList':
        return list(n, ctx);
      case 'table':
        return table(n, ctx);
      case 'horizontalRule':
        return tag('text:p', { 'text:style-name': 'FDRule' });
      case 'figure':
        return (
          tag('text:p', { 'text:style-name': 'FDFigure' }, picture(n.attrs, ctx.width)) +
          blocks(n.content, ctx)
        );
      case 'figcaption':
        return n.content?.length
          ? tag(
              'text:p',
              { 'text:style-name': 'FDCaption' },
              n.content.map((c) => inline(c, { size: defaultSize * 0.9 })).join(''),
            )
          : '';
      default:
        throw Error('Unsupported document content: ' + n.type);
    }
  }
  function blocks(arr, ctx) {
    return (arr || []).map((n) => block(n, ctx)).join('');
  }
  // A section break ends a Writer section that collects its endnotes at its
  // end. It has one column, so the page looks the same. Writer counts notes
  // through the document. Once a break starts a kind of note again, each
  // section from there on needs the first number of its own, the last one
  // included. Writer can do that only for notes it keeps in the section. Its
  // footnotes then stay at the foot of the page, but on the section's last
  // page they follow the text. For one look throughout, every section does so.
  const breaks = (doc.content || []).filter((n) => n.type === 'sectionBreak');
  const atBreaks = ['footnote', 'endnote'].filter((kind) => noteSettings[kind]?.[AT_BREAKS] === 'restart');
  const footnotesInside = breaks.some((n) => restarts(n, 'footnote'));
  let sectionCount = 0;
  function section(content, footnotes, first) {
    const collect = kind => tag('text:notes-configuration', { 'text:note-class': kind, 'text:start-value': first[kind] });
    const layout = tag('style:section-properties', { 'style:editable': 'false' },
      tag('style:columns', { 'fo:column-count': 1, 'fo:column-gap': '0in' }) + (footnotes ? collect('footnote') : '') + collect('endnote'));
    if (!styleCache.has(layout)) {
      styleCache.set(layout, 'A' + (auto.length + 1));
      auto.push(tag('style:style', { 'style:name': styleCache.get(layout), 'style:family': 'section' }, layout));
    }
    return tag('text:section', { 'text:style-name': styleCache.get(layout), 'text:name': 'Section ' + ++sectionCount }, content);
  }
  let documentBody = '', open = [];
  const first = {};
  for (const n of doc.content || []) {
    if (n.type !== 'sectionBreak') { open.push(n); continue; }
    documentBody += section(blocks(open, { size: defaultSize }), footnotesInside || n.attrs?.footnotes, first);
    open = [];
    restartNumbers(citation, n);
    for (const kind of ['footnote', 'endnote']) if (restarts(n, kind) || kind in first) first[kind] = citation.next(kind);
  }
  const ending = blocks(open, { size: defaultSize });
  documentBody += Object.keys(first).length ? section(ending, footnotesInside, first) : ending;
  const common = [];
  for (const [id, s] of Object.entries(m.styles)) {
    const family = s.kind === 'character' ? 'text' : 'paragraph';
    const p = resolved(id, m);
    const [pp, tp] = props(p, p.fontSizePt, family);
    common.push(
      style(
        idFor(id),
        family,
        family === 'paragraph' ? { ...fidelity.paragraphLayout?.[id], ...pp } : {},
        tp,
        {
          'style:default-outline-level': /^h[1-6]$/.test(s.role) ? s.role.slice(1) : undefined,
        },
        undefined,
        s.name,
      ),
    );
  }
  function fallback(name, p = {}, extra = {}) {
    const [pp, tp] = props(p, p.fontSizePt || defaultSize);
    common.push(style(name, 'paragraph', { ...pp, ...extra }, tp, {}, idFor('body')));
  }
  headingScales.forEach((scale, i) =>
    fallback('FDH' + (i + 1), {
      fontSizePt: defaultSize * scale,
      bold: true,
      spaceBeforeEm: 0.6,
      spaceAfterEm: 0.25,
    }),
  );
  fallback('FDQuote', {
    color: '#59636e',
    borderColor: '#d1d9e0',
    spaceBeforeEm: 0.5,
    spaceAfterEm: 0.5,
  });
  fallback('FDCode', {
    fontFamily: 'Consolas',
    background: '#f6f8fa',
    lineHeight: 1.5,
    fontSizePt: defaultSize * 0.9,
  });
  fallback('FDCaption', { color: '#59636e', fontSizePt: defaultSize * 0.9, spaceBeforeEm: 0.4 });
  fallback(
    'FDRule',
    {},
    { 'fo:border-bottom': '0.75pt solid #d1d9e0', 'fo:margin-top': '8pt', 'fo:margin-bottom': '8pt' },
  );
  common.push(style('FDFigure','paragraph',{}, {},{},idFor('body')));
  common.push(style('FDInlineCode','text',{}, {'fo:font-family':'Consolas','fo:background-color':'#eff1f3'}));
  common.push(style('FDNoteAnchor', 'text', {}, { 'style:text-position': 'super 58%' }));
  const noteStyle = mapped('note', m) || 'body';
  for (const kind of ['footnote','endnote']) {
    const opts = noteSettings[kind] || {};
    const attrs = {
      'text:note-class': kind,
      'style:num-format': '1',
      'text:start-value': '0',
      // Without this, LibreOffice starts footnotes again on every page.
      'text:start-numbering-at': kind === 'footnote' ? 'document' : undefined,
      'text:default-style-name': idFor(noteStyle),
      'text:citation-style-name': 'FDNoteAnchor',
    };
    for (const k of allowedNoteKeys()) {
      const value = opts[k];
      if (typeof value !== 'string') continue;
      if (k.endsWith('style-name') && !(value.startsWith('FD_') && m.styles[value.slice(3)])) continue;
      attrs[k] = value;
    }
    const notices = noteContinuation().map(k => typeof opts[k] === 'string' ? tag('text:'+k,{},esc(opts[k])) : '').join('');
    common.push(tag('text:notes-configuration',attrs,notices));
  }
  if (exportFonts) {
    const embedded = await exportFonts([...fontNames]);
    for (const f of embedded || []) {
      const href = 'Fonts/font' + (media.size + 1) + '.' + f.ext;
      files[href] = [new Uint8Array(f.bytes), { level: 1 }];
      media.set(href, f.ext === 'otf' ? 'font/otf' : 'font/ttf');
      const a = fonts.get(f.family) || [];
      a.push({ href, ...f });
      fonts.set(f.family, a);
    }
  }
  let variant = 0;
  const faces = tag(
    'office:font-face-decls',
    {},
    [...fontNames]
      .map((f) => {
        const embedded = fonts.get(f) || [];
        if (!embedded.length) return tag('style:font-face', { 'style:name': f, 'svg:font-family': f });
        embedded.sort(
          (a, b) =>
            (a.weight !== '400') - (b.weight !== '400') ||
            (a.style !== 'normal') - (b.style !== 'normal'),
        );
        return embedded
          .map((x, i) =>
            tag(
              'style:font-face',
              {
                'style:name': i ? 'FDEmbeddedFace' + ++variant : f,
                'svg:font-family': f,
                'svg:font-style': x.style,
                'svg:font-weight': x.weight === '700' ? 'bold' : 'normal',
              },
              tag(
                'svg:font-face-src',
                {},
                tag(
                  'svg:font-face-uri',
                  { 'xlink:type': 'simple', 'xlink:href': x.href },
                  tag('svg:font-face-format', {
                    'svg:string': x.ext === 'otf' ? 'opentype' : 'truetype',
                  }),
                ),
              ),
            ),
          )
          .join('');
      })
      .join(''),
  );
  const officeForms = forms.length
    ? tag(
        'office:forms',
        { 'form:automatic-focus': 'false', 'form:apply-design-mode': 'false' },
        tag('form:form', { 'form:name': 'Tasks' }, forms.join('')),
      )
    : '';
  const content = root(
    'office:document-content',
    faces +
      tag('office:automatic-styles', {}, auto.join('')) +
      tag('office:body', {}, tag('office:text', {}, officeForms + documentBody)),
  );
  const styles = root(
    'office:document-styles',
    faces +
      tag('office:styles', {}, common.join('') + lists.xml()) +
      tag(
        'office:automatic-styles',
        {},
        fidelity.page?.layouts?.length && fidelity.page.masters.length ? fidelity.page.layouts.join('') : tag(
          'style:page-layout',
          { 'style:name': 'Page' },
          tag('style:page-layout-properties', {
            'fo:page-width': '8.5in',
            'fo:page-height': '11in',
            'fo:margin': '1in',
            'style:print-orientation': 'portrait',
          }),
        ),
      ) +
      tag(
        'office:master-styles',
        {},
        fidelity.page?.masters?.length && fidelity.page.layouts.length ? fidelity.page.masters.map(a => tag('style:master-page',a)).join('') : tag('style:master-page', { 'style:name': 'Standard', 'style:page-layout-name': 'Page' }),
      ),
  );
  const meta = root(
    'office:document-meta',
    tag(
      'office:meta',
      {},
      tag('meta:generator', {}, '1st Draft ' + version) +
        tag('meta:user-defined',{'meta:name':'1st Draft styles'},esc(JSON.stringify({
          manifest:m,digest:await styleDigest(strToU8(styles)),
          reverseRuns: Object.keys(reverseRuns).length ? reverseRuns : undefined,
          // What Writer's sections cannot say exactly, and the choice made
          // for section breaks before there is one.
          breaks: breaks.length ? breaks.map((n) => n.attrs || {}) : undefined,
          atBreaks: atBreaks.length ? atBreaks : undefined,
          roles:Object.fromEntries(Object.entries(m.styles).map(([id,s])=>[id,s.role])),defaults:m.defaults
        }))) +
        (review.length ? tag('meta:user-defined',{'meta:name':'1st Draft review'},
          esc(JSON.stringify(review.map(({id,orphan,quote})=>({id,orphan,quote}))))) : '') +
        (fidelity.metadata || []).join('') +
        ((fidelity.hasTitle || /^Untitled(?:\.odt)?$/i.test(title)) ? '' : tag('dc:title', {}, esc(stripDocumentExtension(title)))),
    ),
  );
  for (const f of ['content.xml', 'styles.xml', 'meta.xml']) media.set(f, 'text/xml');
  const manifest =
    declaration +
    tag(
      'manifest:manifest',
      { 'xmlns:manifest': ns['xmlns:manifest'], 'manifest:version': '1.3' },
      tag('manifest:file-entry', {
        'manifest:full-path': '/',
        'manifest:version': '1.3',
        'manifest:media-type': MIME,
      }) +
        [...media]
          .map(([file, type]) =>
            tag('manifest:file-entry', { 'manifest:full-path': file, 'manifest:media-type': type }),
          )
          .join(''),
    );
  return zipSync(
    {
      mimetype: [strToU8(MIME), { level: 0 }],
      'content.xml': strToU8(content),
      'styles.xml': strToU8(styles),
      'meta.xml': strToU8(meta),
      'META-INF/manifest.xml': strToU8(manifest),
      ...files,
    },
    { level: 6 },
  );
}

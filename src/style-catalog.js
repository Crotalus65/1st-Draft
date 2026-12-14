// Document-local named styles. IDs survive renaming and are separate from HTML roles.
import { listMarkerCSS } from './list-styles.js';
import { mixedParagraph } from './style-runs.js';
import { darkDraftColor } from './screen-colors.js';
const bodyProps = { fontSizePt: 12, spaceBeforeEm: 0, spaceAfterEm: 0.6 };
const textDefaults = {
  fontFamily: 'system-ui, sans-serif', fontSizePt: 12,
  bold: false, italic: false, underline: false, color: null, background: null,
};
const paragraphDefaults = {
  ...textDefaults, ...bodyProps, align: 'left', indentEm: 0, rightIndentEm: 0, firstLineEm: 0,
  borderColor: null,
};
export const headingScales = [2, 1.6, 1.35, 1.18, 1.08, 1];
export const styleFormat = 3;
export function builtInProps(kind) {
  return { ...(kind === 'character' ? textDefaults : paragraphDefaults) };
}
export const roles = {
  paragraph: 'Ordinary paragraph',
  h1: 'Heading 1',
  h2: 'Heading 2',
  h3: 'Heading 3',
  h4: 'Heading 4',
  h5: 'Heading 5',
  h6: 'Heading 6',
  quote: 'Block quotation',
  codeBlock: 'Code block',
  note: 'Endnote text',
};
// The styles of a new document. Body Text; from 3.11.0, Heading 1 to
// Heading 3, so the Style menus offer headings without the reader having to
// know about # or Ctrl+Alt+1; from 1.0.0, Heading 4, Block Quote and Code
// Block as well. Each heading is defined exactly as a heading with no style
// of its own has always looked (the same size, weight and spacing), so
// documents written before look the same.
export const defaultHeadingProps = (level, body = bodyProps) => ({
  ...body, bold: true, fontSizePt: Math.round(body.fontSizePt * headingScales[level - 1] * 100) / 100,
  spaceBeforeEm: 0.6, spaceAfterEm: 0.25,
});
// Block Quote and Code Block are defined as a quotation and a code block
// with no style of their own have always looked: a gray rule down the left
// with the text set in from it, and a gray box of monospace text. A Markdown
// file's quotations and code take the same two styles (markdown.js).
export const builtInBlocks = {
  quote: ['Block Quote', { borderColor: '#d1d9e0', spaceBeforeEm: 0.5 }],
  codeBlock: ['Code Block', {
    fontFamily: 'monospace', fontSizePt: 11, background: '#eef1f4', lineHeight: 1.5,
    spaceBeforeEm: 0.5, spaceAfterEm: 0.5,
  }],
};
const base = {
  version: styleFormat,
  styles: {
    body: { name: 'Body Text', kind: 'paragraph', role: 'paragraph', props: bodyProps },
    ...Object.fromEntries([1, 2, 3, 4].map(level =>
      ['h' + level, { name: 'Heading ' + level, kind: 'paragraph', role: 'h' + level, props: defaultHeadingProps(level) }])),
    ...Object.fromEntries(Object.entries(builtInBlocks).map(([role, [name, props]]) =>
      [role, { name, kind: 'paragraph', role, props: { ...bodyProps, ...props } }])),
  },
  defaults: { h1: 'h1', h2: 'h2', h3: 'h3', h4: 'h4', quote: 'quote', codeBlock: 'codeBlock' },
};
const old = {
  body: ['Body Text', bodyProps],
  h1: ['Title', { fontSizePt: 36, bold: true, spaceBeforeEm: 1, spaceAfterEm: 0.8 }],
  h2: ['Subtitle', { fontSizePt: 28, bold: true, spaceBeforeEm: 0.8, spaceAfterEm: 0.6 }],
  h3: ['Heading 1', { fontSizePt: 24, bold: true, spaceBeforeEm: 0.6 }],
  h4: ['Heading 2', { fontSizePt: 20, bold: true, spaceBeforeEm: 0.5, spaceAfterEm: 0.2 }],
  h5: ['Heading 3', { fontSizePt: 18, bold: true, spaceBeforeEm: 0.2, spaceAfterEm: 0 }],
  h6: ['Body Text 2', { ...bodyProps, bold: false, italic: false }],
  quote: [
    'Quote',
    { color: '#59636e', borderColor: '#d1d9e0', spaceBeforeEm: 0.5, spaceAfterEm: 0.5, fontSizePt: 12 },
  ],
  codeBlock: [
    'Endnote',
    { background: '#eef1f4', spaceBeforeEm: 0.5, spaceAfterEm: 0.5, fontSizePt: 10 },
  ],
  inlineCode: ['Inline Heading', { background: '#eef1f4', fontSizePt: 12, bold: true }],
  endnoteText: ['Endnote Text', {}],
};
export function validId(id) {
  return typeof id === 'string' && /^[a-zA-Z][a-zA-Z0-9_-]{0,79}$/.test(id) && !(id in Object.prototype);
}
export function newId() {
  return 's' + crypto.randomUUID();
}
export function cleanProps(source = {}) {
  const out = {};
  if (!source || typeof source !== 'object') return out;
  for (const key of ['bold', 'italic', 'underline'])
    if (typeof source[key] === 'boolean') out[key] = source[key];
  if (
    typeof source.fontFamily === 'string' &&
    source.fontFamily.length <= 160 &&
    /^[\p{L}\p{N}\p{M} ,.'"_-]+$/u.test(source.fontFamily)
  )
    out.fontFamily = source.fontFamily;
  for (const key of [
    'fontSizePt',
    'spaceBeforeEm',
    'spaceAfterEm',
    'indentEm',
    'rightIndentEm',
    'firstLineEm',
    'lineHeight',
  ]) {
    if (source[key] == null || source[key] === '') continue;
    const n = Number(source[key]);
    const min = key === 'firstLineEm' ? -1000 : ['fontSizePt', 'lineHeight'].includes(key) ? 0.01 : 0;
    if (Number.isFinite(n) && n >= min && n <= 2000) out[key] = n;
  }
  for (const key of ['color', 'background', 'borderColor']) {
    const v = source[key];
    if (
      v === null ||
      (typeof v === 'string' && /^(#[a-f\d]{3}|#[a-f\d]{6}|[a-z]{1,24}|rgba?\([\d., %]+\))$/i.test(v))
    )
      out[key] = v;
  }
  if (['left', 'right', 'center', 'justify'].includes(source.align)) out.align = source.align;
  return out;
}
function legacyStyles(raw) {
  const result = {};
  for (const [id, [label, props]] of Object.entries(old)) {
    const item = raw[id] || {};
    const role =
      { h3: 'h1', h4: 'h2', h5: 'h3', quote: 'quote', endnoteText: 'note' }[id] || 'paragraph';
    result[id] = {
      name: item.name || label,
      kind: id === 'inlineCode' ? 'character' : 'paragraph',
      role,
      basedOn: id === 'body' || id === 'inlineCode' ? null : 'body',
      props: { ...props, ...item.props },
    };
  }
  return result;
}
// Older sheets stored only the differences from a parent. Read every original
// definition before replacing any of them, including parents listed later.
function flattenOlderStyles(styles, entries) {
  const original = Object.fromEntries(Object.entries(styles).map(([id, s]) => [id, s.props]));
  const body = original.body;
  for (const [id, s] of Object.entries(styles)) {
    if (id === 'body') continue;
    const seen = new Set(), chain = [];
    let cursor = id;
    while (validId(cursor) && styles[cursor]?.kind === s.kind && !seen.has(cursor)) {
      seen.add(cursor);
      chain.unshift(original[cursor]);
      cursor = cursor === 'body' ? null : entries[cursor]?.basedOn;
    }
    const overrides = Object.assign({}, ...chain);
    if (s.kind === 'character') {
      s.props = {};
      for (const key of Object.keys(textDefaults)) {
        if (key in body && key !== 'background') s.props[key] = body[key];
      }
      Object.assign(s.props, overrides);
    } else {
      s.props = { ...body, ...overrides };
      if (/^h[1-6]$/.test(s.role)) {
        if (overrides.bold === undefined) s.props.bold = true;
        if (overrides.fontSizePt === undefined)
          s.props.fontSizePt = (body.fontSizePt || 12) * headingScales[Number(s.role[1]) - 1];
      }
    }
  }
}
export function normalize(raw) {
  const src = raw?.styles;
  if (!src || typeof src !== 'object' || Array.isArray(src)) return normalize(base);
  const styles = Object.create(null);
  const entries = raw.version >= 2 ? src : legacyStyles(src);
  styles.body = { ...base.styles.body, props: { ...bodyProps } };
  for (const [id, item] of Object.entries({ body: base.styles.body, ...entries })) {
    if (!validId(id) || !item || typeof item !== 'object') continue;
    const kind = id !== 'body' && item.kind === 'character' ? 'character' : 'paragraph';
    styles[id] = {
      name:
        String(item.name || (id === 'body' ? 'Body Text' : 'Untitled style'))
          .trim()
          .slice(0, 100) || 'Untitled style',
      kind,
      role:
        kind === 'paragraph' && id !== 'body' && Object.hasOwn(roles, item.role)
          ? item.role
          : kind === 'character' && item.role === 'inlineCode' ? 'inlineCode' : 'paragraph',
      props: cleanProps(id === 'body' ? { ...bodyProps, ...item.props } : item.props),
    };
    // A character style may follow its paragraph (1.0.0; see followedProps).
    // Inline Code may not: code is code wherever it stands.
    if (kind === 'character' && styles[id].role !== 'inlineCode') {
      if (item.follow === true) styles[id].follow = true;
      for (const key of effectKeys) {
        const mode = item.effects?.[key];
        if (['inherit', 'off', 'on', 'reverse'].includes(mode)) setEffect(styles[id], key, mode);
      }
    }
  }
  if (!(raw.version >= styleFormat)) flattenOlderStyles(styles, entries);
  // Two styles of one kind never share a name (3.7.2): the Styles dialog
  // refuses duplicates, so a file that has them could not be edited at all.
  // The later one gets a number.
  const taken = new Set();
  for (const s of Object.values(styles)) {
    const key = name => s.kind + ' ' + name.toLowerCase();
    let name = s.name, n = 2;
    while (taken.has(key(name))) name = `${s.name} ${n++}`;
    s.name = name;
    taken.add(key(name));
  }
  const defaults = {};
  for (const [role, id] of Object.entries(raw.defaults || {}))
    if (styles[id]?.role === role && role !== 'paragraph') defaults[role] = id;
  return { version: styleFormat, styles, defaults };
}
export const effectKeys = ['bold', 'italic', 'underline'];
const baseSet = normalize(base);
// Body Text alone: what a document brought in from Word starts with, so its
// own heading styles are not listed beside the built-in ones (3.11.0).
const bodyOnlySet = normalize({ version: styleFormat, styles: { body: base.styles.body } });
let manifest = structuredClone(baseSet);
export const getManifest = () => manifest;
export const getBase = () => baseSet;
export const getBodyOnly = () => bodyOnlySet;
export function resetManifest() {
  manifest = structuredClone(baseSet);
}
export function setManifest(input) {
  manifest = normalize(input);
}
export function setStyleProps(id, props) {
  if (manifest.styles[id])
    manifest.styles[id].props = cleanProps({ ...manifest.styles[id].props, ...props });
}
export function setStyleName(id, name) {
  if (manifest.styles[id])
    manifest.styles[id].name = String(name).trim().slice(0, 100) || manifest.styles[id].name;
}
export function mapped(role, m = manifest) {
  return (
    m.defaults?.[role] ||
    Object.keys(m.styles).find((id) => m.styles[id].role === role && m.styles[id].kind === (role === 'inlineCode' ? 'character' : 'paragraph'))
  );
}
// Create an editable note style only in a document that actually has a note.
export function ensureEndnoteStyle() {
  if (mapped('note')) return false;
  const id = manifest.styles.endnoteText ? newId() : 'endnoteText';
  const names = new Set(Object.values(manifest.styles)
    .filter((s) => s.kind === 'paragraph').map((s) => s.name.toLowerCase()));
  let name = 'Endnote Text';
  for (let i = 2; names.has(name.toLowerCase()); i++) name = 'Endnote Text ' + i;
  manifest.styles[id] = { name, kind: 'paragraph', role: 'note', props: { ...manifest.styles.body.props } };
  manifest.defaults.note = id;
  return true;
}
// Legacy sheets use true for On. An unchecked box meant Inherit in a
// following style, Off in a fixed style. Only explicit exceptions need
// additional data, and old files remain valid without a format migration.
export function effectMode(style, key) {
  return style.effects?.[key] ?? (style.props[key] ? 'on' : style.follow ? 'inherit' : 'off');
}
export function setEffect(style, key, mode) {
  if (mode === 'on') style.props[key] = true;
  else delete style.props[key];
  if (mode !== 'on') (style.effects ??= {})[key] = mode;
  else if (style.effects) {
    delete style.effects[key];
    if (!Object.keys(style.effects).length) delete style.effects;
  }
}
// Resolve a named character style in its actual paragraph. With no paragraph
// return just its static properties for the CSS, ODT and DOCX definitions.
export function characterProps(style, paragraph) {
  const props = follows(style) ? followedProps(style.props) : { ...textDefaults, ...style.props };
  for (const key of effectKeys) {
    const mode = effectMode(style, key);
    if (mode === 'inherit' || (mode === 'reverse' && !paragraph)) delete props[key];
    else props[key] = mode === 'reverse' ? !paragraph[key] : mode === 'on';
  }
  return props;
}
// A legacy character style that follows its paragraph (1.0.0, `follow: true`) is
// only what it turns on: bold, italic, underline, a text color, a background.
// The font, the size and whatever it leaves alone are the paragraph's, so an
// italic style in a bold heading is bold italic at the heading's size. On
// screen, in print and in every file it is written as just those things, and
// the rest is inherited. Without the flag a character style is a complete
// description that looks the same in every paragraph, as all of them were
// before; a font and size it holds are kept while it follows, and ignored.
export const follows = style => style?.kind === 'character' && style.follow === true;
export function followedProps(props = {}) {
  const out = {};
  for (const key of ['bold', 'italic', 'underline']) if (props[key] === true) out[key] = true;
  for (const key of ['color', 'background']) if (props[key]) out[key] = props[key];
  return out;
}
export function resolved(id, m = manifest) {
  const style = m.styles[id];
  if (!style) return {};
  return style.kind === 'character' ? characterProps(style) : { ...paragraphDefaults, ...style.props };
}
const SCREEN_MONOSPACE = 'Consolas, "Courier New", monospace';
// Font menus store family names as users see them. Some names (Source Serif 4,
// for example) need quotes in CSS. Existing CSS fallback lists stay intact.
export function cssFontFamily(value) {
  return CSS.supports('font-family', value) ? value : JSON.stringify(value);
}
// Custom properties carry the inverse of the enclosing paragraph's
// formatting. They also work in standalone HTML and update on style edits.
export function inverseCSS(p) {
  const css = [];
  if (p.bold !== undefined) css.push('--fd-inverse-bold: ' + (p.bold ? 'normal' : 'bold'));
  if (p.italic !== undefined) css.push('--fd-inverse-italic: ' + (p.italic ? 'normal' : 'italic'));
  if (p.underline !== undefined) css.push('--fd-inverse-underline: ' + (p.underline ? 'none' : 'underline'));
  return css.join('; ');
}
export function declarations(p, screenColors = false) {
  const d = [];
  const add = (name, value) => d.push(name + ': ' + value);
  const color = (value, fill) => screenColors ? `light-dark(${value}, ${darkDraftColor(value, fill)})` : value;
  // On screen, Monospace names real faces (see chrome.css, 3.5.8).
  if (p.fontFamily) add('font-family', screenColors && /^\s*monospace\s*$/i.test(p.fontFamily) ? SCREEN_MONOSPACE : cssFontFamily(p.fontFamily));
  if (p.fontSizePt) add('font-size', p.fontSizePt + 'pt');
  if (p.bold !== undefined) add('font-weight', p.bold ? 'bold' : 'normal');
  if (p.italic !== undefined) add('font-style', p.italic ? 'italic' : 'normal');
  if (p.underline !== undefined) {
    add('text-decoration', p.underline ? 'underline' : 'none');
    add('--fd-run-decoration', p.underline ? 'underline' : 'none');
  }
  if (p.color !== undefined) add('color', p.color ? color(p.color) : screenColors ? 'var(--fd-c-ink, CanvasText)' : 'CanvasText');
  if (p.background !== undefined) add('background-color', p.background ? color(p.background, true) : 'transparent');
  if (p.borderColor !== undefined) {
    add('border-left', p.borderColor ? '3px solid ' + p.borderColor : 'none');
    add('padding-left', p.borderColor ? '1em' : '0');
  }
  if (p.align) add('text-align', p.align);
  if (p.lineHeight) add('line-height', p.lineHeight);
  for (const [k, css] of Object.entries({
    spaceBeforeEm: 'margin-top',
    spaceAfterEm: 'margin-bottom',
    indentEm: 'margin-left',
    rightIndentEm: 'margin-right',
    firstLineEm: 'text-indent',
  }))
    if (p[k] !== undefined) add(css, p[k] + 'em');
  // A hanging first line paints into the left margin. Chromium's automatic
  // paint containment would clip the start of Writer footnotes and citations.
  if (p.firstLineEm < 0) add('content-visibility', 'visible');
  return d.join('; ');
}
// On screen, the rule of a quotation and the box of a code block are the
// theme's Quotation bar and Code background for as long as their style keeps
// the built-in color (1.0.0), as they were when a new document gave them no
// style. Another color in the style is shown as chosen. The theme's colors
// exist only on screen: print falls back to the built-in color, and exported
// files never mention the theme.
const THEMED = {
  quote: ['borderColor', '--fd-c-quote'],
  codeBlock: ['background', '--fd-c-code'],
};
function themeColor(style, p) {
  const [key, variable] = (style.kind === 'paragraph' && THEMED[style.role]) || [];
  const builtIn = key && builtInBlocks[style.role][1][key];
  return builtIn && String(p[key]).toLowerCase() === builtIn ? `var(${variable}, ${builtIn})` : null;
}
// A style name is a one-line sample, not a document block. Use the same
// type and screen colors as the manuscript, leaving margins and indents out
// of controls. A following character style is sampled on Body Text.
export function stylePreviewCSS(id, m = manifest) {
  const style = m.styles[id];
  if (!style) return '';
  const body = resolved('body', m);
  const p = style.kind === 'character' ? { ...body, ...characterProps(style, body) } : resolved(id, m);
  const { fontFamily, fontSizePt, bold, italic, underline, color, background } = p;
  const css = [declarations({ fontFamily, bold, italic, underline, color, background }, true),
    'font-size: clamp(9pt, ' + fontSizePt + 'pt, var(--fd-preview-max, 24pt))'];
  if (style.kind === 'paragraph') {
    const themed = themeColor(style, p);
    css.push('text-align: ' + p.align);
    if (p.borderColor) {
      const rule = style.role === 'quote' && themed || p.borderColor;
      css.push('border-left: 3px solid ' + rule, 'padding-left: 6px');
    }
    if (style.role === 'codeBlock' && themed) css.push('background-color: ' + themed);
  }
  return css.join('; ');
}

export function cssFromManifest(m = manifest, screenColors = false) {
  const root = '.stilo-content ';
  const css = (id) => {
    const s = m.styles[id], p = resolved(id, m);
    const normalLeading = s.kind === 'paragraph' && !p.lineHeight ? '; line-height: normal' : '';
    // A code block is a box with its text set in from the edges. A style
    // with no rule down the left must not take that space away (1.0.0).
    const boxed = s.kind === 'paragraph' && s.role === 'codeBlock' ? '; padding-left: 1em' : '';
    // A paragraph that holds a character style draws its underline run by
    // run (style-runs.js). A style that follows its paragraph takes that
    // underline too, unless it underlines by itself.
    const effects = [];
    if (s.kind === 'paragraph') effects.push(inverseCSS(p));
    else {
      if (s.effects?.bold === 'reverse') effects.push('font-weight: var(--fd-inverse-bold, bold)');
      if (s.effects?.italic === 'reverse') effects.push('font-style: var(--fd-inverse-italic, italic)');
      if (s.effects?.underline === 'reverse') effects.push('text-decoration-line: var(--fd-inverse-underline, underline)');
      else if (p.underline === undefined) effects.push('text-decoration-line: var(--fd-run-decoration, none)');
    }
    const theme = screenColors && themeColor(s, p);
    const themed = theme ? '; ' + (s.role === 'quote' ? 'border-left-color' : 'background-color') + ': ' + theme : '';
    return [declarations(p, screenColors), ...effects].filter(Boolean).join('; ') + normalLeading + boxed + themed;
  };
  const lines = [listMarkerCSS, root + 'p { ' + css('body') + ' }'];
  const textBase = { ...resolved('body', m) };
  for (const k of [
    'align',
    'indentEm',
    'rightIndentEm',
    'firstLineEm',
    'borderColor',
    'background',
    'underline',
    'spaceBeforeEm',
    'spaceAfterEm',
  ])
    delete textBase[k];
  lines.push('.stilo-content { ' + declarations(textBase, screenColors) + '; ' + inverseCSS(textBase) + ' }');
  headingScales.forEach((n, i) =>
    lines.push(
      root + 'h' + (i + 1) + ' { font-size:' + n + 'em; font-weight:bold; --fd-inverse-bold:normal; margin:.6em 0 .25em }',
    ),
  );
  // A list marker and a checkbox are siblings of the paragraph. Style them
  // from the first block of their own item, keeping nested lists independent.
  function listMarkers(block, props) {
    const paths = ['> ', '> blockquote:first-child > ', '> .stilo-task-item__content > ',
      '> .stilo-task-item__content > blockquote:first-child > '];
    const item = root + 'li:has(' + paths.map(path => path + block).join(', ') + ')';
    const {fontFamily,fontSizePt,bold,italic,lineHeight} = props;
    lines.push(item+'::marker, '+item+'::before, '+item+' > .stilo-task-item__checkbox { ' +
      declarations({fontFamily,fontSizePt,bold,italic,lineHeight})+' }');
  }
  listMarkers('p:first-child',resolved('body',m));
  headingScales.forEach((scale,i) => {
    const role='h'+(i+1), id=mapped(role,m);
    listMarkers(role+':first-child',id ? resolved(id,m) : {...textBase,fontSizePt:textBase.fontSizePt*scale,bold:true});
  });
  const codeBlock = mapped('codeBlock',m);
  if (codeBlock) listMarkers('pre:first-child',resolved(codeBlock,m));
  const inlineCode = mapped('inlineCode',m);
  if (inlineCode) lines.push(root + ':not(pre) > code { ' + css(inlineCode) + ' }');
  for (const role of Object.keys(roles)) {
    if (role === 'paragraph') continue;
    const id = mapped(role, m);
    if (!id) continue;
    const selector =
      (role === 'note'
        ? '.fd-endnote-text p'
        : role === 'codeBlock' ? root + 'pre' : role === 'quote'
          ? root + 'blockquote > p'
          : root + role) + ':where(:not([data-type*="fd-p-"]))';
    lines.push(selector + ' { ' + css(id) + ' }');
    if (role === 'quote') lines.push(root + 'blockquote { border:0; padding:0; margin:0 }');
  }
  for (const [id, s] of Object.entries(m.styles)) {
    const prefix = s.kind === 'character' ? 'c' : 'p';
    if (s.kind === 'paragraph') listMarkers('[data-type~="fd-p-'+id+'"]:first-child',resolved(id,m));
    lines.push(
      root + '[data-type~="fd-' + prefix + '-' + id + '"] { ' + css(id) + ' }',
    );
  }
  // A quotation (1.0.0). Its paragraphs carry its style and the blockquote
  // around them is bare, so two things are put right here.
  // The editor trims the outer margins of a quotation's first and last
  // paragraph, which would not collapse through a top-level block. The
  // style's space before and after goes on the blockquote instead; until now
  // a quotation with a style had none of its own. (A quotation at the top or
  // bottom of another one still has none, as the editor draws it.)
  // And when the style for quotations has a rule down the left and no fill,
  // the blockquote draws the rule and takes the indent, as a quotation with
  // no style has always been drawn: one unbroken rule beside every paragraph,
  // and beside a list or a quotation inside the quotation. A blockquote that
  // holds a paragraph of another style, or one with a rule of its own, is
  // left to its paragraphs as before.
  const quoteDefault = mapped('quote', m);
  if (quoteDefault) {
    const points = n => Math.round(n * 100) / 100 + 'pt';
    const own = id => '[data-type~="fd-p-' + id + '"]';
    const unstyled = 'p:not([data-type*="fd-p-"])';
    const outer = edge => ':not(blockquote > :' + edge + '-child)';
    for (const [id, s] of Object.entries(m.styles)) {
      if (s.kind !== 'paragraph' || s.role !== 'quote') continue;
      const p = resolved(id, m);
      const q = id === quoteDefault ? ':is(' + own(id) + ', ' + unstyled + ')' : own(id);
      lines.push(
        root + 'blockquote' + outer('first') + ':has(> ' + q + ':first-child) { margin-top: ' +
          points(p.spaceBeforeEm * p.fontSizePt) + ' }',
        root + 'blockquote' + outer('last') + ':has(> ' + q + ':last-child) { margin-bottom: ' +
          points(p.spaceAfterEm * p.fontSizePt) + ' }');
    }
    const p = resolved(quoteDefault, m);
    if (p.borderColor && !p.background) {
      const whole = root + 'blockquote:not(:has(> :is(p[data-type*="fd-p-"]:not(' + own(quoteDefault) +
        '), p[style*="border-left"])))';
      lines.push(
        whole + ' { border-left: 3px solid ' + ((screenColors && themeColor(m.styles[quoteDefault], p)) || p.borderColor) +
          '; padding-left: ' + points(p.fontSizePt) + '; margin-left: ' + points(p.indentEm * p.fontSizePt) + ' }',
        whole + outer('first') + ' { margin-top: ' + points(p.spaceBeforeEm * p.fontSizePt) + ' }',
        whole + outer('last') + ' { margin-bottom: ' + points(p.spaceAfterEm * p.fontSizePt) + ' }',
        whole + ' > :is(' + own(quoteDefault) + ', ' + unstyled + ') { border-left: none; padding-left: 0; margin-left: 0 }');
    }
  }
  if (mapped('codeBlock',m)) lines.push(root+'pre > code { font:inherit; color:inherit; background:transparent }');
  // The theme colors every code block's box on screen. Once the style for
  // code blocks has a fill of its own, or none, a code block with no style
  // named on it must show that, as one with the style named already does.
  if (screenColors && codeBlock) {
    const p = resolved(codeBlock, m);
    if (!themeColor(m.styles[codeBlock], p))
      lines.push(root + 'pre:not([data-type*="fd-p-"]) { ' + declarations({ background: p.background ?? null }, true) + ' }');
  }
  lines.push(root + mixedParagraph + ' { text-decoration-line: none !important }',
    root + '.fd-paragraph-run, ' + root + '[data-type~="fd-inline-direct"] { text-decoration-line: var(--fd-run-decoration, none) }');
  // Direct toolbar marks are serialized outside the named character span by Stilo.
  for (const [outer, property] of [
    ['strong', 'font-weight'],
    ['em', 'font-style'],
    ['span[style*="font-family"]', 'font-family'],
    ['span[style*="font-size"]', 'font-size'],
    ['span[style*="color:"]', 'color'],
  ])
    lines.push(root + outer + ' [data-type^="fd-c-"] { ' + property + ': inherit }');
  return lines.join('\n');
}
export function applyStyles() {
  let s = document.getElementById('firstdraft-user-styles');
  if (!s) {
    s = document.createElement('style');
    s.id = 'firstdraft-user-styles';
    document.head.append(s);
  }
  s.textContent = cssFromManifest(manifest, true);
}
export function stylesHeadMarkup() {
  return (
    '<style id="firstdraft-styles">\n' +
    cssFromManifest() +
    '\n</style>\n<script type="application/json" id="firstdraft-style-manifest">' +
    JSON.stringify(manifest).replace(/</g, '\\u003c') +
    '</script>'
  );
}
export function extractStylesFromDoc(doc) {
  let previous = null;
  try {
    const saved = doc.getElementById('firstdraft-style-manifest');
    if (saved) {
      const raw = JSON.parse(saved.textContent);
      setManifest(raw);
      if (raw?.styles && !(raw.version >= styleFormat)) previous = raw;
    } else resetManifest();
  } catch {
    resetManifest();
  }
  applyStyles();
  return previous;
}
// A sparse character style in an older document could appear at several sizes
// depending on its surrounding paragraph. Preserve those differences on the
// affected runs when converting to a single independent character definition.
export function preserveOlderRuns(root, raw, m = getManifest()) {
  const entries = raw.version >= 2 ? raw.styles : legacyStyles(raw.styles);
  const overrides = new Map();
  for (const span of root.querySelectorAll('span[data-type^="fd-c-"]')) {
    const id = span.dataset.type.split(/\s+/)[0].slice(5);
    if (m.styles[id]?.kind !== 'character' || !entries[id]) continue;
    if (!overrides.has(id)) {
      const chain = [], seen = new Set();
      let parent = id;
      while (validId(parent) && entries[parent]?.kind === 'character' && !seen.has(parent)) {
        seen.add(parent);
        chain.unshift(cleanProps(entries[parent].props));
        parent = entries[parent].basedOn;
      }
      overrides.set(id, Object.assign({}, ...chain));
    }
    const block = span.closest('p,h1,h2,h3,h4,h5,h6,pre');
    if (!block) continue;
    const explicit = block.dataset.type?.split(/\s+/).find(t => t.startsWith('fd-p-'))?.slice(5);
    const role = /^H[1-6]$/.test(block.tagName) ? block.localName :
      block.closest('.fd-endnote-text') ? 'note' : block.closest('blockquote') ? 'quote' : 'paragraph';
    const named = m.styles[explicit] ? explicit : mapped(role, m);
    const surrounding = resolved(named || 'body', m);
    if (!named && /^h[1-6]$/.test(role)) {
      surrounding.fontSizePt *= headingScales[Number(role[1])-1];
      surrounding.bold = true;
    }
    const direct = block.dataset.type?.split(/\s+/).find(t => t.startsWith('fd-f-'));
    if (direct) {
      try { Object.assign(surrounding, cleanProps(JSON.parse(decodeURIComponent(direct.slice(5))))); } catch {}
    }
    const before = { ...surrounding, ...overrides.get(id) };
    const after = resolved(id, m), local = {};
    for (const k of ['fontFamily','fontSizePt','bold','italic','underline','color'])
      if (before[k] !== after[k]) local[k] = before[k];
    if (Object.keys(local).length) span.dataset.type += ' fd-f-' + encodeURIComponent(JSON.stringify(local));
  }
}
export function migrateLegacy(root) {
  for (const e of root.querySelectorAll('h1,h2,h3,h4,h5,h6,pre,blockquote > p')) {
    if (e.closest('.fd-endnotes > h2')) continue;
    const id = e.tagName === 'PRE' ? 'codeBlock' : e.tagName === 'P' ? 'quote' : e.localName;
    e.setAttribute('data-type', 'fd-p-' + id);
  }
  for (const e of root.querySelectorAll('code')) {
    if (e.closest('pre')) continue;
    const s = root.ownerDocument.createElement('span');
    s.setAttribute('data-type', 'fd-c-inlineCode');
    s.append(...e.childNodes);
    e.replaceWith(s);
  }
}

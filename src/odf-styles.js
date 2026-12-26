// Read common and automatic styles by namespace URI. Writers choose their own XML prefixes.
import { supportedNumberFormat } from './list-styles.js';
import { cleanProps, validId, newId } from './style-catalog.js';
const base = 'urn:oasis:names:tc:opendocument:xmlns:';
export const ns = Object.fromEntries(
  ['office', 'text', 'style', 'table', 'form', 'meta', 'manifest'].map((n) => [n, base + n + ':1.0']),
);
Object.assign(ns, {
  fo: base + 'xsl-fo-compatible:1.0',
  draw: base + 'drawing:1.0',
  svg: base + 'svg-compatible:1.0',
  dc: 'http://purl.org/dc/elements/1.1/',
  xlink: 'http://www.w3.org/1999/xlink',
  xml: 'http://www.w3.org/XML/1998/namespace',
  loext: 'urn:org:documentfoundation:names:experimental:office:xmlns:loext:1.0',
});
export const attr = (el, k, n) => el?.getAttributeNS(ns[k], n) ?? null;
export const is = (el, k, n) => el?.namespaceURI === ns[k] && el.localName === n;
export const all = (el, k, n) => Array.from(el?.getElementsByTagNameNS(ns[k], n) || []);
export const child = (el, k, n) => Array.from(el?.children || []).find((c) => is(c, k, n));
import { pt } from './units.js';
export { pt };
// How 1st Draft writes a table's header cells (odt.js), and knows them again
// (odt-import.js).
export const headerCell = { border: '0.75pt solid #d1d9e0', background: '#f6f8fa' };
export function odfStyles(docs, metadata = {}) {
  const definitions = new Map(),
    defaults = new Map(),
    faces = new Map(),
    listDefs = new Map(),
    notes = new Set();
  const manifest = {
    version: 3,
    styles: { body: { name: 'Body Text', kind: 'paragraph', role: 'paragraph', props: {} } },
    defaults: {},
  };
  for (const doc of docs) {
    for (const f of all(doc, 'style', 'font-face'))
      faces.set(attr(f, 'style', 'name'), attr(f, 'svg', 'font-family') || attr(f, 'style', 'name'));
    for (const n of all(doc, 'text', 'notes-configuration'))
      notes.add(attr(n, 'text', 'default-style-name'));
    for (const l of all(doc, 'text', 'list-style')) listDefs.set(attr(l, 'style', 'name'), l);
    for (const container of [
      ...all(doc, 'office', 'styles'),
      ...all(doc, 'office', 'automatic-styles'),
    ]) {
      for (const el of container.children) {
        const family = attr(el, 'style', 'family'),
          name = attr(el, 'style', 'name');
        if (is(el, 'style', 'default-style')) defaults.set(family, el);
        if (is(el, 'style', 'style'))
          definitions.set(family + '/' + name, {
            el,
            name,
            family,
            common: is(container, 'office', 'styles'),
            parent: attr(el, 'style', 'parent-style-name'),
            label:
              attr(el, 'style', 'display-name') ||
              name?.replace(/_([\da-f]{2,4})_/gi, (_, x) => String.fromCharCode(parseInt(x, 16))),
          });
      }
    }
  }
  function properties(el, parent = {}) {
    const p = child(el, 'style', 'paragraph-properties'),
      t = child(el, 'style', 'text-properties'),
      out = {};
    const family = attr(t, 'style', 'font-name'),
      font = faces.get(family) || attr(t, 'fo', 'font-family') || family;
    if (font) out.fontFamily = font.replace(/^['"]|['"]$/g, '');
    const size = pt(attr(t, 'fo', 'font-size'), parent.fontSizePt || 12);
    if (size > 0) out.fontSizePt = size;
    const em = size || parent.fontSizePt || 12;
    for (const [name, key] of [
      ['font-weight', 'bold'],
      ['font-style', 'italic'],
    ]) {
      const v = attr(t, 'fo', name);
      if (v)
        out[key] = key === 'bold' ? v === 'bold' || Number(v) >= 600 : ['italic', 'oblique'].includes(v);
    }
    for (const [name, key] of [
      ['text-underline-style', 'underline'],
      ['text-line-through-style', 'strike'],
    ]) {
      const v = attr(t, 'style', name);
      if (v) out[key] = v !== 'none';
    }
    const position = attr(t, 'style', 'text-position');
    if (position)
      out.position =
        position.startsWith('super') || parseFloat(position) > 0
          ? 'super'
          : position.startsWith('sub') || parseFloat(position) < 0
            ? 'sub'
            : 'normal';
    const color = attr(t, 'fo', 'color'),
      bg = attr(p, 'fo', 'background-color') || attr(t, 'fo', 'background-color');
    if (color) out.color = color;
    else if (attr(t, 'style', 'use-window-font-color') === 'true') out.color = null;
    if (bg) out.background = bg === 'transparent' ? null : bg;
    const align = attr(p, 'fo', 'text-align');
    if (align) out.align = { start: 'left', end: 'right' }[align] || align;
    const line = attr(p, 'fo', 'line-height');
    // Writer's and TextMaker's 100% is single spacing, the font's own
    // leading, not a CSS line-height of 1 (3.7.2). 1st Draft's own files
    // keep their exact values.
    if (line === '100%' && !metadata.manifest) out.lineHeight = null;
    else if (line && line !== 'normal') out.lineHeight = pt(line, em) / em;
    for (const [name, key] of [
      ['margin-top', 'spaceBeforeEm'],
      ['margin-bottom', 'spaceAfterEm'],
      ['margin-left', 'indentEm'],
      ['margin-right', 'rightIndentEm'],
      ['text-indent', 'firstLineEm'],
    ]) {
      const v = pt(
        attr(p, 'fo', name) ?? (name.startsWith('margin-') ? attr(p, 'fo', 'margin') : null),
        em,
      );
      if (v !== undefined) out[key] = Math.round((v / em) * 1e5) / 1e5;
    }
    const border = attr(p, 'fo', 'border-left');
    if (border) out.borderColor = border.match(/#[\da-f]{3,6}/i)?.[0] || null;
    return out;
  }
  const cache = new Map(),
    ids = new Map();
  function resolve(family, name, path = new Set()) {
    const key = family + '/' + name;
    if (cache.has(key)) return cache.get(key);
    const def = definitions.get(key),
      // A character style carries only what it sets: the text family's
      // default style (TextMaker writes Times New Roman 10 pt there) would
      // otherwise override the paragraph's font in every link and italic
      // span (3.7.3).
      root = family === 'text' ? {} : properties(defaults.get(family));
    if (!def || path.has(key) || path.size > 100) return { props: root, direct: {}, named: null };
    path.add(key);
    const parent = def.parent
      ? resolve(family, def.parent, path)
      : { props: root, direct: {}, named: null };
    const own = properties(def.el, parent.props),
      props = { ...parent.props, ...own };
    const value = {
      props,
      named: def.common ? def : parent.named,
      direct: def.common ? {} : { ...parent.direct, ...own },
    };
    cache.set(key, value);
    return value;
  }
  const special = /^FD(?:H[1-6]|Quote|Rule|Code|InlineCode|Figure|Caption|NoteAnchor)$/;
  function idOf(def, hint) {
    if (!def || special.test(def.name)) return null;
    if (ids.has(def)) {
      const id = ids.get(def);
      if (hint && id !== 'body' && manifest.styles[id].role === 'paragraph')
        manifest.styles[id].role = hint;
      return id;
    }
    const isBody =
      def.family === 'paragraph' &&
      ['FD_body', 'Standard', 'Default_20_Paragraph_20_Style'].includes(def.name);
    let id = isBody
      ? 'body'
      : def.name.startsWith('FD_') && validId(def.name.slice(3))
        ? def.name.slice(3)
        : newId();
    if (id !== 'body' && manifest.styles[id]) id = newId();
    const kind = def.family === 'text' ? 'character' : 'paragraph';
    const level = Number(attr(def.el, 'style', 'default-outline-level'));
    const role =
      metadata.roles?.[id] ||
      hint ||
      (notes.has(def.name)
        ? 'note'
        : level >= 1 && level <= 6
          ? 'h' + level
          : /^(?:quotations?|block quote)$/i.test(def.label)
            ? 'quote'
            : 'paragraph');
    manifest.styles[id] = {
      name: isBody ? 'Body Text' : def.label,
      kind,
      role: isBody ? 'paragraph' : role,
      props: cleanProps(resolve(def.family, def.name).props),
    };
    // A character style of 1st Draft's own that follows its paragraph (1.0.0)
    // is written as only what it turns on. Its file says which ones they are.
    if (kind === 'character') {
      const saved = metadata.manifest?.styles?.[id];
      if (saved?.follow === true) manifest.styles[id].follow = true;
      if (saved?.effects) manifest.styles[id].effects = saved.effects;
    }
    ids.set(def, id);
    // Writer's and TextMaker's own "Body Text" (Text body) is a style of its
    // own; the default paragraph style it is based on then keeps its own
    // name rather than a second "Body Text" (3.7.2).
    if (id !== 'body' && kind === 'paragraph' && /^body text$/i.test(String(def.label).trim()) && manifest.styles.body.name === 'Body Text') {
      const base = [...ids].find(([, v]) => v === 'body')?.[0];
      manifest.styles.body.name = !base || ['Standard', 'Default_20_Paragraph_20_Style'].includes(base.name) ? 'Default Paragraph Style' : base.label;
    }
    return id;
  }
  const baseStyle =
    definitions.get('paragraph/FD_body') ||
    definitions.get('paragraph/Standard') ||
    definitions.get('paragraph/Default_20_Paragraph_20_Style');
  if (baseStyle) idOf(baseStyle);
  else manifest.styles.body.props = cleanProps(properties(defaults.get('paragraph')));
  for (const def of definitions.values())
    if (def.common && ['paragraph', 'text'].includes(def.family) &&
        (def.name.startsWith('FD_') || !attr(def.el,'style','class') && !special.test(def.name)))
      idOf(def);
  for (const [role, id] of Object.entries(metadata.defaults || {}))
    if (manifest.styles[id]?.role === role) manifest.defaults[role] = id;
  function style(family, name, hint) {
    const r = resolve(family, name);
    const id = idOf(r.named, hint);
    return { ...r, id, name: r.named?.name, role: id ? manifest.styles[id].role : null };
  }
  function paragraphListStyle(paragraph) {
    let name = attr(paragraph, 'text', 'style-name');
    const seen = new Set();
    while (name && !seen.has(name)) {
      seen.add(name);
      const def = definitions.get('paragraph/' + name);
      const listName = attr(def?.el, 'style', 'list-style-name');
      if (listName) return listName;
      name = def?.parent;
    }
    return null;
  }
  function listType(names, level) {
    for (const name of names) {
      const def = listDefs.get(name);
      const entry = Array.from(def?.children || []).find(c => Number(attr(c, 'text', 'level')) === level);
      if (!entry) continue;
      if (is(entry, 'text', 'list-level-style-number')) {
        const format = attr(entry, 'style', 'num-format');
        const rawStart = attr(entry, 'text', 'start-value');
        const start = rawStart == null ? 1 : Number(rawStart);
        const slot = '%' + level + '%';
        const pattern = attr(entry, 'style', 'num-list-format') || attr(entry, 'loext', 'num-list-format');
        const parts = pattern?.split(slot);
        const simple = parts?.length === 2 && !parts.some(s => /%\d+%/.test(s));
        return { type: 'orderedList', start: Number.isSafeInteger(start) ? start : 1, marker: {
          format: supportedNumberFormat(format) ? format : '1',
          letterSync: ['a','A'].includes(format) && ['true','1'].includes(attr(entry, 'style', 'num-letter-sync')),
          prefix: simple ? parts[0] : attr(entry, 'style', 'num-prefix') || '',
          suffix: simple ? parts[1] : attr(entry, 'style', 'num-suffix') || '',
        } };
      }
      return { type: 'bulletList', marker: { bullet: attr(entry, 'text', 'bullet-char') || null } };
    }
    return { type: 'bulletList', marker: { bullet: null } };
  }
  // Resolve relative character properties against this passage's paragraph and outer spans.
  const textChains = new Map();
  function textProperties(name, surrounding) {
    if (!textChains.has(name)) {
      const chain = [],
        seen = new Set();
      let def = definitions.get('text/' + name);
      while (def && !seen.has(def) && chain.length < 100) {
        seen.add(def);
        chain.unshift(def.el);
        def = definitions.get('text/' + def.parent);
      }
      // The text family's default style is not applied: see resolve().
      textChains.set(name, chain);
    }
    let result = surrounding;
    for (const el of textChains.get(name)) result = { ...result, ...properties(el, result) };
    return result;
  }
  // Carry non-visual Writer paragraph settings on named styles, including
  // properties inherited from a Writer parent outside 1st Draft's style list.
  function layoutExtras() {
    const result = {};
    for (const [def, id] of ids) {
      if (def.family !== 'paragraph') continue;
      const chain = [], seen = new Set();
      let d = def;
      while (d && !seen.has(d)) {
        seen.add(d); chain.unshift(d.el);
        d = definitions.get('paragraph/' + d.parent);
      }
      if (defaults.get('paragraph')) chain.unshift(defaults.get('paragraph'));
      const attrs = {};
      for (const el of chain) {
        const pp = child(el,'style','paragraph-properties');
        for (const key of ['break-before','break-after','keep-with-next','keep-together','widows','orphans']) {
          const value = attr(pp,'fo',key);
          if (value != null) attrs['fo:'+key] = value;
        }
      }
      if (Object.keys(attrs).length) result[id] = attrs;
    }
    return result;
  }
  return {
    manifest,
    style,
    listType, paragraphListStyle, layoutExtras,
    listDefinition: name => listDefs.get(name),
    textProperties,
    definition: (family, name) => definitions.get(family + '/' + name)?.el,
  };
}

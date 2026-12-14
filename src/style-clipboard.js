import { DOMSerializer, Fragment, Slice } from 'prosemirror-model';
import { carryListStyles } from './list-styles.js';
import { markdownToHtml } from './markdown.js';
import { pt } from './units.js';
import {
  getManifest,
  setManifest,
  normalize,
  preserveOlderRuns,
  styleFormat,
  mapped,
  resolved,
  characterProps,
  declarations,
  newId,
  cleanProps,
} from './style-catalog.js';
import { styleValues } from './paragraph-format.js';
import { styleId, directToken, restoreDirect, selectWholeBlockOnEmpty } from './named-styles.js';

const blockSelector = 'p,h1,h2,h3,h4,h5,h6,pre';
function carried(root) {
  const m = getManifest(),
    defs = Object.create(null);
  for (const el of root.querySelectorAll('[data-type]')) {
    const id = styleId(el, 'p') || styleId(el, 'c');
    if (id && m.styles[id]) defs[id] = m.styles[id];
  }
  return defs;
}
function mergeDefinitions(src, root, version) {
  const current = getManifest(),
    input = normalize({ version, styles: src }),
    merged = structuredClone(current),
    lookup = new Map();
  if (version < styleFormat) preserveOlderRuns(root, { version, styles: src }, input);
  const used = new Set(Array.from(root.querySelectorAll('[data-type]'),
    el => styleId(el, 'p') || styleId(el, 'c')));
  const known = Object.entries(current.styles);
  for (const [id, s] of Object.entries(input.styles)) {
    if (!used.has(id) || !Object.hasOwn(src, id)) continue;
    const same = known.find(
      ([, v]) => v.kind === s.kind && v.name.toLowerCase() === s.name.toLowerCase(),
    );
    const out =
      merged.styles[id]?.kind === s.kind ? id : same?.[0] || (merged.styles[id] ? newId() : id);
    lookup.set(id, out);
  }
  let changed = false;
  for (const [id, out] of lookup) {
    if (merged.styles[out]) continue;
    merged.styles[out] = input.styles[id];
    changed = true;
  }
  for (const el of root.querySelectorAll('[data-type]'))
    for (const kind of ['p', 'c']) {
      const id = styleId(el, kind);
      if (id && lookup.has(id))
        el.setAttribute(
          'data-type',
          el
            .getAttribute('data-type')
            .split(/\s+/)
            .map((t) => (t === 'fd-' + kind + '-' + id ? 'fd-' + kind + '-' + lookup.get(id) : t))
            .join(' '),
        );
    }
  if (changed) setManifest(merged);
  return changed;
}
function direct(style) {
  const p = {},
    size = pt(style.fontSize) || 12;
  if (style.fontSize) p.fontSizePt = size;
  if (style.fontFamily) p.fontFamily = style.fontFamily;
  if (style.color) p.color = style.color;
  if (style.backgroundColor) p.background = style.backgroundColor;
  if (style.fontWeight) p.bold = style.fontWeight === 'bold' || Number(style.fontWeight) >= 600;
  if (style.fontStyle) p.italic = style.fontStyle === 'italic';
  if (style.textDecorationLine.includes('underline')) p.underline = true;
  if (style.textAlign) p.align = style.textAlign;
  if (style.lineHeight) {
    const v = Number(style.lineHeight);
    p.lineHeight = v || pt(style.lineHeight, size) / size;
  }
  for (const [key, css] of Object.entries({
    indentEm: 'marginLeft',
    rightIndentEm: 'marginRight',
    firstLineEm: 'textIndent',
    spaceBeforeEm: 'marginTop',
    spaceAfterEm: 'marginBottom',
  }))
    if (style[css]) p[key] = pt(style[css], size) / size;
  return cleanProps(p);
}
function prepareForeign(doc, keep) {
  // Only read simple class rules from the clipboard. Never attach foreign style sheets.
  const rules = new Map();
  for (const sheet of doc.querySelectorAll('style')) {
    for (const match of sheet.textContent.matchAll(/([^{}]+)\{([^{}]*)\}/g))
      for (const selector of match[1].split(',')) {
        const c = /(?:^|\s)(?:p|span|h[1-6])?\.([\w-]+)\s*$/i.exec(selector.trim());
        if (c) rules.set(c[1], match[2]);
      }
  }
  const entries = Object.entries(getManifest().styles);
  for (let el of [...doc.body.querySelectorAll(blockSelector + ',span,font,div')]) {
    if (
      el.hasAttribute('data-type') &&
      (styleId(el, 'p') || styleId(el, 'c') || el.dataset.type.includes('fd-f-'))
    )
      continue;
    const isBlock = el.matches(blockSelector + ',div'),
      kind = isBlock ? 'paragraph' : 'character';
    const classes = [...el.classList],
      css = classes.map((n) => rules.get(n) || '').join(';') + ';' + (el.getAttribute('style') || '');
    const name = /mso-style-name\s*:\s*["']?([^;"'}]+)/i.exec(css)?.[1]?.trim();
    const candidates = [
      name,
      ...classes,
      ...classes.map((c) => c.replace(/^Mso/, '').replace(/([a-z])([A-Z])/g, '$1 $2')),
    ].filter(Boolean);
    const match = entries.find(
      ([, s]) => s.kind === kind && candidates.some((c) => c.toLowerCase() === s.name.toLowerCase()),
    );
    const level =
      /mso-outline-level\s*:\s*([1-6])\b/i.exec(css)?.[1] ||
      /^MsoHeading([1-6])$/i.exec(classes[0] || '')?.[1] ||
      (/^h[1-6]$/.test(match?.[1].role || '') ? match[1].role.slice(1) : null);
    if (level && el.tagName === 'P') {
      const h = doc.createElement('h' + level);
      for (const a of el.attributes) h.setAttribute(a.name, a.value);
      h.append(...el.childNodes);
      el.replaceWith(h);
      el = h;
    }
    if (match) {
      el.setAttribute('data-type', 'fd-' + (isBlock ? 'p' : 'c') + '-' + match[0]);
      if (isBlock && match[1].role === 'quote' && !el.closest('blockquote')) {
        const q = doc.createElement('blockquote');
        el.replaceWith(q);
        q.append(el);
      }
    }
    const carrier = doc.createElement('span');
    carrier.style.cssText = css;
    const st = carrier.style;
    if (keep && isBlock && el.matches(blockSelector)) {
      const props = direct(st);
      if (Object.keys(props).length)
        el.setAttribute('data-type', ((el.dataset.type || '') + ' ' + directToken(props)).trim());
    }
    if (!isBlock || keep) el.setAttribute('style', st.cssText);
    // Office list markers have mso-list metadata consumed by Stilo's list importer.

    if (!keep) {
      for (const key of [
        'font-family',
        'font-size',
        'color',
        'background-color',
        'text-align',
        'line-height',
      ])
        el.style.removeProperty(key);
      if (el.tagName === 'FONT') for (const a of ['face', 'size', 'color']) el.removeAttribute(a);
    } else if (!isBlock && st.backgroundColor && el.tagName === 'SPAN') {
      const marker = doc.createElement('mark');
      marker.style.backgroundColor = st.backgroundColor;
      marker.append(...el.childNodes);
      el.append(marker);
    }
    if (keep && el.tagName === 'SPAN' && (st.fontFamily || st.fontSize || st.color)) {
      const inner = doc.createElement('span');
      const preserved = direct(st),
        parts = [];
      if (preserved.fontFamily) parts.push('font-family:' + preserved.fontFamily);
      if (preserved.fontSizePt) parts.push('font-size:' + preserved.fontSizePt + 'pt');
      if (preserved.color) parts.push('color:' + preserved.color);
      if (parts.length) {
        inner.setAttribute('data-type', 'fd-source-text');
        inner.setAttribute('title', parts.join(';'));
        inner.append(...el.childNodes);
        el.append(inner);
      }
    }
    const listRule = /mso-list\s*:[^;]+/i.exec(css);
    if (listRule) el.setAttribute('style', (el.getAttribute('style') || '') + ';' + listRule[0]);
  }
  // Marked's task-list representation is converted to the editor's existing task node.
  for (const check of doc.body.querySelectorAll('li input[type="checkbox"]')) {
    const li = check.closest('li');
    li.dataset.checked = String(check.hasAttribute('checked'));
    if (li.parentElement.tagName === 'UL') li.parentElement.dataset.type = 'taskList';
    check.remove();
  }
}
export function connectClipboard(ed, onStylesChanged) {
  const view = ed.view,
    old = view.props.clipboardSerializer,
    clean = view.props.transformPastedHTML;
  const serializer = Object.create(old);
  serializer.serializeFragment = (fragment, options, target) => {
    const root = old.serializeFragment(fragment, options, target);
    if (!target && fragment.firstChild?.isInline) {
      const { $from, $to } = ed.state.selection;
      if (
        $from.sameParent($to) &&
        $from.parentOffset === 0 &&
        $to.parentOffset === $to.parent.content.size &&
        ($from.parent.attrs.fdStyle || $from.parent.type.name === 'heading')
      ) {
        const block = DOMSerializer.fromSchema(ed.schema).serializeNode(
          $from.parent.copy(fragment),
          options,
        );
        root.replaceChildren(block);
      }
    }
    if (!target && root.firstElementChild) {
      for (const el of root.querySelectorAll('h1,h2,h3,h4,h5,h6,blockquote > p,.fd-endnote-text p')) {
        if (styleId(el, 'p')) continue;
        const role = el.closest('.fd-endnote-text')
          ? 'note'
          : el.tagName === 'P'
            ? 'quote'
            : el.localName;
        const id = mapped(role);
        if (id) el.setAttribute('data-type', ('fd-p-' + id + ' ' + (el.dataset.type || '')).trim());
      }
      const defs = carried(root);
      root.firstElementChild.setAttribute('data-fd-clipboard', JSON.stringify(defs));
      root.firstElementChild.setAttribute('data-fd-style-version', String(styleFormat));
      const { $from } = ed.state.selection;
      const base = $from.parent.isTextblock
        ? { ...styleValues(ed.state, $from.parent, $from.before()), ...$from.parent.attrs.fdDirect }
        : resolved('body');
      for (const el of root.querySelectorAll('[data-type]')) {
        const id = styleId(el, 'p') || styleId(el, 'c');
        if (id) {
          el.setAttribute('data-fd-local-css', el.getAttribute('style') || '');
          // Other applications only see the CSS. Copy the result of
          // Reverse as well as the rule for a paste back into 1st Draft.
          const style = defs[id];
          let props = resolved(id);
          if (style?.kind === 'character' && style.effects) {
            const block = el.closest(blockSelector);
            const paragraph = block ? { ...resolved(styleId(block, 'p') || 'body'), ...direct(block.style) } : base;
            props = characterProps(style, paragraph);
          }
          el.style.cssText = declarations(props) + ';' + el.style.cssText;
        }
      }
      restoreDirect(root);
    }
    return root;
  };
  let mode = 'normal';
  view.setProps({
    clipboardSerializer: serializer,
    clipboardTextParser(text, context) {
      const { schema } = view.state;
      const marks = context.marks();
      const blocks = text.split(/\r\n|\r|\n/).map(line =>
        schema.nodes.paragraph.create(null, line ? schema.text(line, marks) : null));
      return Slice.maxOpen(Fragment.fromArray(blocks));
    },
    handlePaste: (v, e, s) => selectWholeBlockOnEmpty(v, s),
    transformPastedHTML(html) {
      const doc = new DOMParser().parseFromString(html, 'text/html');
      carryListStyles(doc.body);
      const carrier = doc.body.querySelector('[data-fd-clipboard]');
      if (carrier) {
        try {
          const defs = JSON.parse(carrier.getAttribute('data-fd-clipboard'));
          const version = Number(carrier.getAttribute('data-fd-style-version')) || 2;
          if (mergeDefinitions(defs, doc.body, version)) onStylesChanged();
        } catch {}
        carrier.removeAttribute('data-fd-clipboard');
        carrier.removeAttribute('data-fd-style-version');
        // Source presentation was supplied for other applications. 1st Draft uses its own named definitions.
        for (const el of doc.body.querySelectorAll('[data-type]'))
          if (styleId(el, 'p') || styleId(el, 'c')) {
            const original = el.getAttribute('data-fd-local-css');
            if (original) el.setAttribute('style', original);
            else el.removeAttribute('style');
            el.removeAttribute('data-fd-local-css');
          }
      } else prepareForeign(doc, mode === 'source');
      const office = /urn:schemas-microsoft-com:office:word|<meta[^>]+Word\.Document/i.test(html)
        ? '<meta name="generator" content="Word.Document">'
        : '';
      const cleaned = clean(office + doc.body.innerHTML, view);
      if (mode !== 'source' || !cleaned.includes('fd-source-text')) return cleaned;
      const safe = document.createElement('template');
      safe.innerHTML = cleaned;
      for (const span of safe.content.querySelectorAll('span[data-type="fd-source-text"]')) {
        const css = document.createElement('span');
        css.style.cssText = span.title;
        const limited = direct(css.style);
        span.removeAttribute('data-type');
        span.removeAttribute('title');
        span.style.cssText = declarations({
          fontFamily: limited.fontFamily,
          fontSizePt: limited.fontSizePt,
          color: limited.color,
        });
      }
      return safe.innerHTML;
    },
  });
  return function pasteSpecial(kind, data) {
    mode = kind;
    ed.focus();
    try {
      if (kind === 'markdown') return view.pasteHTML(markdownToHtml(data.text || ''));
      if (data.html) return view.pasteHTML(data.html);
      if (data.text) return view.pasteText(data.text);
      return false;
    } finally {
      mode = 'normal';
    }
  };
}

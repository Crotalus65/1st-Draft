// OpenDocument Text reader. Build and validate the entire editing model before
// replacing the open manuscript. Images and fonts only come from the archive.
import { unzipSync, strFromU8 } from 'fflate';
import { DOMSerializer } from 'prosemirror-model';
import { all, attr, child, headerCell, is, ns, odfStyles, pt } from './odf-styles.js';
import { toBase64 } from './base64.js';
import { cleanProps, builtInProps, characterProps, effectKeys } from './style-catalog.js';
import { collectedNotes, readFidelity, styleDigest } from './odf-fidelity.js';
import { newListId } from './list-styles.js';
import { numberNotes } from './note-labels.js';
import { AT_BREAKS, restarts, withRestart } from './section-break.js';
import { textIndex } from './comments.js';

const mime = 'application/vnd.oasis.opendocument.text';
const empty = () => ({ type: 'paragraph' });
function xml(data, file) {
  if (!data) throw Error('Missing ' + file + '.');
  const raw = strFromU8(data);
  if (/<!DOCTYPE/i.test(raw)) throw Error('This document uses an unsupported XML document type.');
  const doc = new DOMParser().parseFromString(raw, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw Error('Could not read ' + file + '.');
  return doc;
}
function repeat(el, key) {
  const n = Number(attr(el, 'table', key) || 1);
  if (!Number.isInteger(n) || n < 1 || n > 5000) throw Error('This table is too large to import.');
  return n;
}
function safeLink(value) {
  if (!value || /[\u0000-\u001f]/.test(value)) return null;
  const scheme = /^\s*([\w+.-]+):/.exec(value);
  return !scheme || /^(https?|mailto|tel)$/i.test(scheme[1]) ? value : null;
}
function visibleText(el) {
  let out = '';
  for (const n of el?.childNodes || []) {
    if (n.nodeType === 3) out += n.data.replace(/[\t\n\r ]+/g, ' ');
    else if (is(n, 'text', 's'))
      out += ' '.repeat(Math.max(1, Math.min(Number(attr(n, 'text', 'c')) || 1, 65536)));
    else if (is(n, 'text', 'tab')) out += '\t';
    else if (is(n, 'text', 'line-break')) out += '\n';
    else if (n.nodeType === 1) out += visibleText(n);
  }
  return out;
}
const runKeys = ['fontFamily', 'fontSizePt', 'bold', 'italic', 'underline', 'color', 'background'];
function marksFor(c) {
  const marks = [];
  if (c.named) marks.push({ type: 'fdCharacter', attrs: { id: c.named, local: c.local || null } });
  else if (c.local) marks.push({ type: 'fdInlineDirect', attrs: { props: c.local } });
  for (const m of ['bold', 'italic', 'underline', 'strike']) if (c.direct[m]) marks.push({ type: m });
  if (c.direct.position === 'super' || c.direct.position === 'sub')
    marks.push({ type: c.direct.position === 'super' ? 'superscript' : 'subscript' });
  const d = cleanProps(c.direct),
    ts = {};
  if (d.color) ts.color = d.color;
  if (d.fontFamily) ts.fontFamily = d.fontFamily;
  if (d.fontSizePt) ts.fontSize = d.fontSizePt + 'pt';
  if (Object.keys(ts).length) marks.push({ type: 'textStyle', attrs: ts });
  if (d.background) marks.push({ type: 'highlight', attrs: { color: d.background } });
  if (c.link) marks.push({ type: 'link', attrs: { href: c.link, target: c.target || null } });
  if (c.code) return [...marks.filter((x) => x.type === 'link'), { type: 'code' }];
  return marks;
}
export async function importODT(input, schema) {
  const bytes = new Uint8Array(input);
  let files,
    total = 0;
  try {
    files = unzipSync(bytes, {
      filter: (f) => {
        if (
          f.name.endsWith('/') ||
          f.name.startsWith('Thumbnails/') ||
          f.name.startsWith('Configurations2/')
        )
          return false;
        total += f.originalSize;
        if (total > 256 * 1024 * 1024) throw Error('This document is too large to import.');
        return true;
      },
    });
  } catch (e) {
    throw Error(
      e.message.includes('too large')
        ? e.message
        : 'This file is not a readable OpenDocument Text package.',
    );
  }
  const catalog = xml(files['META-INF/manifest.xml'], 'META-INF/manifest.xml');
  if (all(catalog, 'manifest', 'encryption-data').length)
    throw Error('This document is password-protected. Save an unencrypted ODT copy and open that copy.');
  const media = new Map(
    all(catalog, 'manifest', 'file-entry').map((e) => [
      attr(e, 'manifest', 'full-path'),
      attr(e, 'manifest', 'media-type'),
    ]),
  );
  if ((files.mimetype ? strFromU8(files.mimetype).trim() : media.get('/')) !== mime)
    throw Error('The file is not an OpenDocument Text (.odt) document.');
  const content = xml(files['content.xml'], 'content.xml'),
    styles = files['styles.xml'] ? xml(files['styles.xml'], 'styles.xml') : null,
    meta = files['meta.xml'] ? xml(files['meta.xml'], 'meta.xml') : null;
  const body = child(child(content.documentElement, 'office', 'body'), 'office', 'text');
  if (!body) throw Error('The document has no OpenDocument text body.');
  function metadata(key) {
    const value = all(meta, 'meta', 'user-defined').find((e) => attr(e, 'meta', 'name') === key);
    try {
      return JSON.parse(value?.textContent || 'null');
    } catch {
      return null;
    }
  }
  const savedStyles = metadata('1st Draft styles') || {};
  const nativeStyles = savedStyles.manifest && files['styles.xml'] &&
    savedStyles.digest === await styleDigest(files['styles.xml']);
  const model = odfStyles([styles, content], nativeStyles || !savedStyles.digest ? savedStyles : {}),
    controls = new Map(),
    listById = new Map(), previousLists = new Map();
  const fidelity = readFidelity({styles,content,meta,body,files,model});
  for (const kind of ['footnote', 'endnote']) if (savedStyles.atBreaks?.includes?.(kind))
    fidelity.noteSettings[kind] = { ...fidelity.noteSettings[kind], [AT_BREAKS]: 'restart' };
  const review = metadata('1st Draft review');
  const extra = new Map(
    (Array.isArray(review) ? review : [])
      .filter((x) => x && typeof x.id === 'string')
      .map((x) => [x.id, x]),
  );
  for (const box of all(body, 'form', 'checkbox'))
    controls.set(
      attr(box, 'xml', 'id') || attr(box, 'form', 'id'),
      (attr(box, 'form', 'current-state') || attr(box, 'form', 'state')) === 'checked',
    );
  function packagePath(href) {
    if (!href) return '';
    let name = href.replace(/^\.\//, '');
    try {
      name = decodeURIComponent(name);
    } catch {}
    return Object.hasOwn(files, name) ? name : '';
  }
  const fonts = [],
    seenFonts = new Set();
  for (const doc of [styles, content])
    for (const face of all(doc, 'style', 'font-face')) {
      for (const uri of all(face, 'svg', 'font-face-uri')) {
        const name = packagePath(attr(uri, 'xlink', 'href')),
          data = files[name];
        if (!data || seenFonts.has(name)) continue;
        const family = (attr(face, 'svg', 'font-family') || attr(face, 'style', 'name') || '').replace(
          /^['"]|['"]$/g,
          '',
        );
        if (!cleanProps({ fontFamily: family }).fontFamily) continue;
        const magic = strFromU8(data.subarray(0, 4)),
          ext =
            magic === 'OTTO'
              ? 'otf'
              : magic === 'true' || (data[0] === 0 && data[1] === 1)
                ? 'ttf'
                : null;
        if (!ext) continue;
        seenFonts.add(name);
        fonts.push({
          family,
          ext,
          weight: ['bold', '700'].includes(attr(face, 'svg', 'font-weight')) ? '700' : '400',
          style: attr(face, 'svg', 'font-style') === 'italic' ? 'italic' : 'normal',
          data: toBase64(data),
        });
      }
    }
  const images = new Map(),
    keys = new Set();
  function image(frame) {
    const im = child(frame, 'draw', 'image');
    if (!im) return null;
    const href = attr(im, 'xlink', 'href'),
      name = packagePath(href);
    const alt = child(frame, 'svg', 'desc')?.textContent || '',
      title = child(frame, 'svg', 'title')?.textContent || '';
    let src = images.get(name);
    if (!src) {
      const file = files[name],
        ext = (name || '').split('.').pop()?.toLowerCase();
      const type =
        media.get(name) ||
        {
          png: 'image/png',
          jpg: 'image/jpeg',
          jpeg: 'image/jpeg',
          gif: 'image/gif',
          webp: 'image/webp',
          bmp: 'image/bmp',
          svg: 'image/svg+xml',
        }[ext];
      if (file && /^image\/(png|jpeg|gif|webp|bmp|svg\+xml)$/i.test(type)) {
        src = 'data:' + type + ';base64,' + toBase64(file);
        images.set(name, src);
      } else if (/^https?:\/\//i.test(href || '')) src = href;
      else if (child(im, 'office', 'binary-data')) {
        const bin = child(im, 'office', 'binary-data').textContent.replace(/\s/g, '');
        const kind = bin.startsWith('iVBOR')
          ? 'png'
          : bin.startsWith('/9j/')
            ? 'jpeg'
            : bin.startsWith('R0lG')
              ? 'gif'
              : null;
        if (kind) src = 'data:image/' + kind + ';base64,' + bin;
      }
    }
    if (!src) return alt ? { type: 'text', text: alt } : null;
    const px = (v) => {
      const n = pt(v);
      return n > 0 ? Math.round(n / 0.75) : null;
    };
    return {
      type: 'image',
      attrs: {
        src,
        alt,
        title,
        width: px(attr(frame, 'svg', 'width')),
        height: px(attr(frame, 'svg', 'height')),
      },
    };
  }
  // A formula or chart cannot be edited here; leave a visible marker in the
  // text instead of a silent gap. A formula's own text is shown when it has one.
  function objectMarker(frame) {
    const obj = child(frame, 'draw', 'object') || child(frame, 'draw', 'object-ole');
    let name = (attr(obj, 'xlink', 'href') || '').replace(/^\.\//, '').replace(/\/$/, '');
    try { name = decodeURIComponent(name); } catch {}
    let root = Array.from(obj?.children || []).find((e) => e.localName === 'math' || is(e, 'office', 'document'));
    const data = files[name + '/content.xml'];
    if (!root && data) {
      try { root = new DOMParser().parseFromString(strFromU8(data), 'application/xml').documentElement; } catch {}
    }
    const math = root?.localName === 'math' ? root : root?.getElementsByTagNameNS('http://www.w3.org/1998/Math/MathML', 'math')[0];
    if (math) {
      const source = Array.from(math.getElementsByTagNameNS('http://www.w3.org/1998/Math/MathML', 'annotation'))
        .find((a) => /StarMath/i.test(a.getAttribute('encoding') || ''))?.textContent;
      const text = (source || math.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 200);
      return text ? '[Formula: ' + text + ']' : '[Formula]';
    }
    if (root && root.getElementsByTagNameNS(ns.office, 'chart').length) return '[Chart]';
    return '[Embedded object]';
  }
  function annotation(el) {
    const label = attr(el, 'office', 'name') || crypto.randomUUID(),
      saved = extra.get(label);
    if (is(el, 'office', 'annotation-end')) return { event: 'end', label };
    const paras = all(el, 'text', 'p');
    return {
      event: 'start',
      label,
      text: paras.map(visibleText).join('\n'),
      author: child(el, 'dc', 'creator')?.textContent || '',
      date: child(el, 'dc', 'date')?.textContent || '',
      orphan: !!saved?.orphan,
      quote: saved?.quote || '',
    };
  }
  const serializer = DOMSerializer.fromSchema(schema);
  function note(el) {
    let key = (attr(el, 'text', 'id') || '').replace(/^note-/, '');
    if (!/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(key) || keys.has(key))
      key = crypto.randomUUID();
    keys.add(key);
    const parts = blocks(child(el, 'text', 'note-body'), { inNote: true }),
      node = schema.nodeFromJSON({ type: 'doc', content: parts.length ? parts : [empty()] });
    const div = document.createElement('div');
    div.append(serializer.serializeFragment(node.content));
    return { type: 'endnote', attrs: { key, html: div.innerHTML,
      kind: attr(el, 'text', 'note-class') === 'footnote' ? 'footnote' : 'endnote',
      label: attr(child(el, 'text', 'note-citation'), 'text', 'label') } };
  }
  function inline(parent, ctx) {
    const out = [];
    function addText(text, format, raw = false) {
      if (!text) return;
      const marks = marksFor(format);
      out.push({ type: 'text', text, ...(marks.length ? { marks } : {}), raw });
    }
    function visit(el, c) {
      if (el.nodeType === 3) {
        addText(el.data.replace(/[\t\n\r ]+/g, ' '), c, true);
        return;
      }
      if (el.nodeType !== 1) return;
      if (is(el, 'text', 's')) {
        const count = Number(attr(el, 'text', 'c')) || 1;
        addText(' '.repeat(Math.max(1, Math.min(count, 65536))), c);
        return;
      }
      if (is(el, 'text', 'tab')) {
        addText('\t', c);
        return;
      }
      if (is(el, 'text', 'line-break')) {
        out.push(c.pre ? { type: 'text', text: '\n' } : { type: 'hardBreak' });
        return;
      }
      if (is(el, 'office', 'annotation') || is(el, 'office', 'annotation-end')) {
        if (!c.inNote) out.push(annotation(el));
        return;
      }
      if (is(el, 'text', 'note')) {
        if (!c.inNote) out.push(note(el));
        return;
      }
      if (is(el, 'draw', 'frame')) {
        const item = image(el);
        if (item) out.push(item);
        else if (child(el, 'draw', 'object') || child(el, 'draw', 'object-ole')) {
          // An object in the line stays in the line; an anchored one gets its own paragraph.
          if ((attr(el, 'text', 'anchor-type') || 'paragraph') === 'as-char' || !c.extra) addText(objectMarker(el), c);
          else c.extra.push({ type: 'paragraph', content: [{ type: 'text', text: objectMarker(el) }] });
        }
        // A text box's text follows its paragraph instead of joining its sentence.
        else if (c.extra) c.extra.push(...blocks(el, { inNote: c.inNote }));
        else for (const p of all(el, 'draw', 'text-box')) addText(visibleText(p), c);
        return;
      }
      if (el.namespaceURI === ns.draw && !is(el, 'draw', 'control') && !is(el, 'draw', 'a')) {
        if (c.extra) c.extra.push(...blocks(el, { inNote: c.inNote }));
        return;
      }
      if (
        is(el, 'draw', 'control') ||
        is(el, 'text', 'soft-page-break') ||
        is(el, 'office', 'binary-data') ||
        is(el, 'text', 'tracked-changes')
      )
        return;
      if (is(el, 'text', 'span')) {
        const name = attr(el, 'text', 'style-name'),
          r = model.style('text', name);
        const effective = model.textProperties(name, c.effective);
        const named = r.id || c.named;
        const direct = { ...c.direct, ...(r.id ? r.direct : r.props) };
        const local = { ...c.local };
        if (named) {
          // Resolve character effects in the current paragraph before
          // comparing the run's own formatting with its style.
          const style = model.manifest.styles[named];
          const normal = { ...c.paragraph, ...characterProps(style, c.paragraph) };
          // A synthetic ODT reversal must not become a permanent toolbar
          // mark when the heading later becomes ordinary body text.
          const reversed = nativeStyles && savedStyles.reverseRuns?.[name];
          if (Array.isArray(reversed)) for (const key of effectKeys)
            if (reversed.includes(key) && style.effects?.[key] === 'reverse' && direct[key] === normal[key])
              delete direct[key];
          for (const key of runKeys) {
            // Keep an explicit Off even if a subsequent style change
            // happened to give it the same appearance at save time.
            if (nativeStyles && direct[key] === false && effectKeys.includes(key)) local[key] = false;
            else if (key in effective && effective[key] !== normal[key]) local[key] = effective[key];
            else delete local[key];
          }
        } else {
          for (const key of ['bold', 'italic', 'underline', 'color', 'background'])
            if (key in direct && !direct[key] && (c.paragraph[key] || (nativeStyles && effectKeys.includes(key)))) local[key] = direct[key];
            else delete local[key];
        }
        c = {
          ...c,
          code: c.code || r.name === 'FDInlineCode' || r.role === 'inlineCode',
          named,
          effective,
          direct,
          local: Object.keys(local).length ? cleanProps(local) : null,
        };
      } else if (is(el, 'text', 'a'))
        c = {
          ...c,
          link: safeLink(attr(el, 'xlink', 'href')),
          target: attr(el, 'office', 'target-frame-name'),
        };
      for (const kid of el.childNodes) visit(kid, c);
    }
    for (const n of parent.childNodes) visit(n, ctx);
    // ODF collapses ordinary XML whitespace across spans; text:s carries literal spaces.
    let start = true,
      space = false;
    for (const n of out) {
      if (n.event) continue;
      if (n.raw && (start || space)) n.text = n.text.replace(/^ /, '');
      if (n.type === 'text' && !n.text) continue;
      start = n.type === 'hardBreak';
      space = n.raw && n.text.endsWith(' ');
    }
    let end = true;
    for (let i = out.length - 1; i >= 0; i--) {
      const n = out[i];
      if (n.event) continue;
      if (n.raw && end) n.text = n.text.replace(/ $/, '');
      if (n.type === 'text' && !n.text) continue;
      delete n.raw;
      end = n.type === 'hardBreak';
    }
    return out.filter((n) => n.type !== 'text' || n.text);
  }
  const paragraph = (el, ctx) => {
    const level = is(el, 'text', 'h')
      ? Math.min(6, Math.max(1, Number(attr(el, 'text', 'outline-level')) || 1))
      : null;
    const name = attr(el, 'text', 'style-name'),
      s = model.style('paragraph', name, level ? 'h' + level : null);
    if (s.name === 'FDRule' || name === 'Horizontal_20_Line') return { type: 'horizontalRule' };
    const code = s.role === 'codeBlock' || s.name === 'FDCode' || /^(Preformatted_20_Text|Source_20_Text)$/.test(s.name);
    const direct = cleanProps(s.direct);
    // A value that only repeats the style (Writer stores space before and
    // after together) would stop the paragraph following later style changes.
    const named = s.id && model.manifest.styles[s.id];
    if (named) {
      const base = { ...builtInProps('paragraph'), ...named.props };
      for (const key of ['spaceBeforeEm', 'spaceAfterEm', 'indentEm', 'rightIndentEm', 'firstLineEm'])
        if (key in direct && Math.abs(direct[key] - base[key]) < 1e-4) delete direct[key];
    }
    // Alignment and line spacing go where the toolbar keeps them, so its
    // buttons show and change them (left stays here: Stilo stores it as none).
    const blockStyle = {};
    if (!code) {
      if (direct.align && direct.align !== 'left') { blockStyle.textAlign = direct.align; delete direct.align; }
      if (direct.lineHeight) { blockStyle.lineHeight = String(direct.lineHeight); delete direct.lineHeight; }
    }
    const attrs = {
        fdStyle: s.id === 'body' ? null : s.id,
        fdDirect: Object.keys(direct).length ? direct : null,
      };
    if (ctx.checked && direct.color === '#59636e') delete direct.color;
    const effective = { ...builtInProps('paragraph'), ...model.manifest.styles.body.props, ...s.props };
    const inlines = inline(el, {
      ...ctx,
      pre: code,
      effective,
      paragraph: effective,
      direct: s.props.strike && !ctx.checked ? { strike: true } : {},
    });
    if (ctx.task && inlines[0]?.type === 'text' && inlines[0].text === ' ') inlines.shift();
    if (code) {
      const content = inlines
        .filter((n) => n.type === 'text' || n.event)
        .map((n) => (n.event ? n : { type: 'text', text: n.text }));
      return { type: 'codeBlock', attrs, content };
    }
    const heading = level;
    if (s.name === 'FDFigure' && inlines.length === 1 && inlines[0].type === 'image')
      return { type: 'figure', attrs: inlines[0].attrs, content: [{ type: 'figcaption' }] };
    const p = {
      type: heading ? 'heading' : 'paragraph',
      attrs: { ...attrs, ...blockStyle, ...(heading ? { level: heading } : {}) },
      content: inlines,
    };
    if (s.name === 'FDQuote' || s.role === 'quote') return { type: 'blockquote', content: [p] };
    if (s.name === 'FDCaption' || /^(?:Caption|Illustration)$/.test(s.name)) p.caption = true;
    return p;
  };
  function list(el, ctx) {
    const depth = (ctx.depth || 0) + 1;
    const children = Array.from(el.children);
    const elems = children.filter(e => is(e, 'text', 'list-item'));
    const headers = children.filter(e => is(e, 'text', 'list-header')).flatMap(e => blocks(e, ctx));
    if (!elems.length) return headers;
    const inherited = ctx.listStyles || [];
    const name = attr(el, 'text', 'style-name') || inherited[0] || model.paragraphListStyle(elems[0].firstElementChild);
    const names = name ? [name, ...inherited.filter(s => s !== name)] : inherited;
    const def = model.listType(names, depth);
    const check = li => {
      const control = all(li.firstElementChild, 'draw', 'control')[0];
      return control && controls.get(attr(control, 'draw', 'control'));
    };
    const task = elems.some(li => check(li) !== undefined);
    const type = task ? 'taskList' : def.type;
    const previousId = attr(el, 'text', 'continue-list');
    const prior = previousLists.get(depth);
    const previous = previousId ? listById.get(previousId)
      : ['true', '1'].includes(attr(el, 'text', 'continue-numbering')) && prior?.name === name ? prior : null;
    const attrs = task ? {} : { ...def.marker };
    function restart(li) {
      const v = attr(li, 'text', 'start-value');
      return v != null && Number.isSafeInteger(Number(v)) ? Number(v) : null;
    }
    if (type === 'orderedList') {
      const first = restart(elems[0]);
      attrs.start = first ?? previous?.next ?? def.start;
      if (previous?.type === type && first == null)
        attrs.continueFrom = previous.attrs.listId ||= newListId();
    } else if (nativeStyles && name === 'FDBullets') attrs.bullet = null;
    let next = attrs.start;
    const items = elems.map((li, index) => {
      const value = type === 'orderedList' && index > 0 ? restart(li) : null;
      if (type === 'orderedList') next = (value ?? next) + 1;
      const contents = blocks(li, { ...ctx, depth, listStyles: names, task, checked: !!check(li) });
      if (!contents.length || !['paragraph','heading','codeBlock','blockquote'].includes(contents[0].type)) contents.unshift(empty());
      return {
        type: task ? 'taskItem' : 'listItem',
        attrs: task ? { checked: !!check(li) } : { restart: value },
        content: contents,
      };
    });
    const record = { type, name, attrs, next };
    const id = attr(el, 'xml', 'id');
    if (id) listById.set(id, record);
    previousLists.set(depth, record);
    return [...headers, { type, attrs, content: items }];
  }
  // ODF has a place for header rows only. Header cells anywhere else in a
  // table are known by the shading and border that odt.js gives them.
  function isHeaderCell(cell) {
    const style = model.definition('table-cell', attr(cell, 'table', 'style-name')),
      props = child(style, 'style', 'table-cell-properties');
    return !!props && attr(props, 'fo', 'background-color') === headerCell.background &&
      attr(props, 'fo', 'border') === headerCell.border;
  }
  let cellBudget = 100000;
  function table(el, ctx) {
    const widths = [],
      rows = [];
    function walk(root, header = false) {
      for (const e of root.children) {
        if (is(e, 'table', 'table-column')) {
          const style = model.definition('table-column', attr(e, 'table', 'style-name')),
            w = pt(attr(child(style, 'style', 'table-column-properties'), 'style', 'column-width'));
          for (let i = 0; i < repeat(e, 'number-columns-repeated'); i++)
            widths.push(w ? Math.max(1, Math.round(w / 0.75)) : 0);
        } else if (is(e, 'table', 'table-row')) {
          const cells = [];
          let col = 0;
          const copies = repeat(e, 'number-rows-repeated');
          for (const c of e.children) {
            const count = repeat(c, 'number-columns-repeated');
            if (is(c, 'table', 'covered-table-cell')) {
              col += count;
              continue;
            }
            if (!is(c, 'table', 'table-cell')) continue;
            cellBudget -= count * copies;
            if (cellBudget < 0) throw Error('This table is too large to import.');
            const colspan = repeat(c, 'number-columns-spanned'),
              rowspan = repeat(c, 'number-rows-spanned');
            const content = blocks(c, ctx);
            if (!content.length) content.push(empty());
            for (let j = 0; j < count; j++, col++) {
              const cw = widths.slice(col, col + colspan);
              cells.push({
                type: header || isHeaderCell(c) ? 'tableHeader' : 'tableCell',
                attrs: {
                  colspan,
                  rowspan,
                  colwidth: cw.length === colspan && cw.every(Boolean) ? cw : null,
                },
                content,
              });
            }
          }
          for (let r = 0; r < copies; r++) rows.push({ type: 'tableRow', content: cells });
        } else if (is(e, 'table', 'table-header-rows')) walk(e, true);
        else if (
          [
            'table-rows',
            'table-row-group',
            'table-columns',
            'table-column-group',
            'table-header-columns',
          ].includes(e.localName)
        )
          walk(e, header);
      }
    }
    walk(el);
    return rows.some((r) => r.content.length) ? [{ type: 'table', content: rows }] : [];
  }
  function blocks(parent, ctx = {}) {
    const result = [];
    for (const el of parent?.children || []) {
      if (is(el, 'text', 'p') || is(el, 'text', 'h')) {
        const extra = [];
        placeParagraph(paragraph(el, { ...ctx, extra }));
        result.push(...extra);
      } else if (is(el, 'text', 'list')) result.push(...list(el, ctx));
      else if (is(el, 'table', 'table')) result.push(...table(el, ctx));
      else if (parent === body && is(el, 'text', 'section') && collectedNotes(el, model)) {
        const first = collectedNotes(el, model);
        result.push({ sectionStart: first }, ...blocks(el, ctx), { type: 'sectionBreak', attrs: { footnotes: 'footnote' in first } });
      }
      else if (is(el, 'text', 'section') || is(el, 'text', 'index-body') || is(el, 'text', 'index-title'))
        result.push(...blocks(el, ctx));
      // Writer rebuilds tables of contents and indexes; their stale page
      // numbers are not draft text. A bibliography's entries are.
      else if (is(el, 'text', 'bibliography'))
        result.push(...blocks(child(el, 'text', 'index-body'), ctx));
      else if (is(el, 'draw', 'frame')) {
        const n = image(el);
        if (n) result.push({ type: 'paragraph', content: [n] });
        else if (child(el, 'draw', 'object') || child(el, 'draw', 'object-ole'))
          result.push({ type: 'paragraph', content: [{ type: 'text', text: objectMarker(el) }] });
        else result.push(...blocks(el, ctx));
      } else if (is(el, 'draw', 'text-box') || (el.namespaceURI === ns.draw && !is(el, 'draw', 'control')))
        result.push(...blocks(el, ctx));
    }
    return result;
    function placeParagraph(p) {
        const last = result.at(-1);
        if (p.caption) {
          delete p.caption;
          if (
            last?.type === 'figure' &&
            !last.content[0].content?.length &&
            p.content.every((n) => n.event || n.type === 'text' || n.type === 'hardBreak')
          ) {
            last.content[0].content = p.content;
            return;
          }
          if (
            last?.type === 'paragraph' &&
            last.content?.length === 1 &&
            last.content[0].type === 'image' &&
            p.content.every((n) => n.event || n.type === 'text' || n.type === 'hardBreak')
          ) {
            result[result.length - 1] = {
              type: 'figure',
              attrs: last.content[0].attrs,
              content: [{ type: 'figcaption', content: p.content }],
            };
            return;
          }
        }
        if (p.type === 'blockquote' && last?.type === 'blockquote') last.content.push(...p.content);
        else result.push(p);
    }
  }
  // Section breaks stand between two blocks. A section at the very end of a
  // document needs none: its notes come last there anyway. A section that has
  // a first number of its own starts that kind of note again, unless it is
  // the one that would come next anyway.
  function sections(content) {
    const out = [], number = numberNotes(fidelity.noteSettings);
    let before = null;
    const count = n => { if (n.type === 'endnote') number(n.attrs); n.content?.forEach(count); };
    for (const n of content) {
      if (n.sectionStart) {
        for (const [kind, value] of Object.entries(before ? n.sectionStart : {})) {
          if (value == null || (value !== 1 && value === number.next(kind))) continue;
          before.attrs.restart = withRestart(before, { [kind]: true });
          number.restart(kind);
        }
      } else if (n.type !== 'sectionBreak') { out.push(n); count(n); }
      else if (out.length && out.at(-1).type !== 'sectionBreak') out.push(before = n);
    }
    if (out.at(-1)?.type === 'sectionBreak') out.pop();
    // A file as 1st Draft wrote it lists its breaks. In one from 1.3.0, which
    // did not, footnotes and endnotes always started again together.
    if (nativeStyles) {
      const breaks = out.filter(n => n.type === 'sectionBreak'), saved = savedStyles.breaks;
      if (!saved) for (const n of breaks) n.attrs.restart = !!n.attrs.restart;
      else if (saved.length === breaks.length) breaks.forEach((n, i) => {
        n.attrs = { restart: withRestart(null, { footnote: restarts({ attrs: saved[i] }, 'footnote'), endnote: restarts({ attrs: saved[i] }, 'endnote') }),
          footnotes: saved[i]?.footnotes === true };
      });
    }
    return out;
  }
  const tree = sections(blocks(body)),
    records = [],
    open = new Map(),
    usedIds = new Set();
  // Traverse in the final model's coordinate system, after joining figures and wrapping lists.
  function build(n, start) {
    let pos = start + 1;
    const children = [];
    for (const c of n.content || []) {
      if (c.event) {
        if (c.event === 'end') {
          const anchor = open.get(c.label);
          if (anchor) {
            anchor.to = pos;
            open.delete(c.label);
          }
        } else {
          const id =
            /^[a-z\d][a-z\d_-]{0,95}$/i.test(c.label) && !usedIds.has(c.label)
              ? c.label
              : crypto.randomUUID();
          const rec = {
            id,
            from: pos,
            to: pos,
            text: c.text,
            quote: c.quote,
            orphan: c.orphan,
            author: c.author,
            date: c.date,
          };
          open.set(c.label, rec);
          records.push(rec);
          usedIds.add(id);
        }
      } else {
        const childNode = build(c, pos);
        children.push(childNode);
        pos += childNode.nodeSize;
      }
    }
    if (n.type === 'text') {
      // Schema sorts marks and enforces code's exclusions once on import.
      let marks = [];
      for (const m of n.marks || []) marks = schema.markFromJSON(m).addToSet(marks);
      return schema.text(n.text, marks);
    }
    return schema.node(n.type, n.attrs || null, children);
  }
  const raw = build({ type: 'doc', content: tree.length ? tree : [empty()] }, -1);
  if (records.length) {
    const idx = textIndex(raw);
    for (const r of records)
      if (!r.quote)
        r.quote = idx.text.slice(
          idx.offset(r.from),
          Math.min(idx.offset(r.from) + 180, idx.offset(r.to)),
        );
  }
  if (extra.size) {
    const order = new Map(Array.from(extra.keys(),(key,i) => [key,i]));
    records.sort((a,b) => (order.get(a.id) ?? Infinity) - (order.get(b.id) ?? Infinity));
  }
  const doc = schema.topNodeType.create({ comments: records, noteSettings: fidelity.noteSettings }, raw.content);
  doc.check();
  // The ODF style sheet contains fully resolved formatting for other editors.
  // Retain explicit versus inherited properties when that sheet still matches.
  fidelity.paragraphLayout = model.layoutExtras();
  // Only a file 1st Draft wrote itself (its style sheet still matching) is
  // edited in place; Writer's tracked changes arrive accepted.
  fidelity.native = !!nativeStyles;
  fidelity.trackedChanges = all(child(body, 'text', 'tracked-changes'), 'text', 'changed-region').length;
  return { doc, manifest: nativeStyles ? savedStyles.manifest : model.manifest, fonts, fidelity };
}

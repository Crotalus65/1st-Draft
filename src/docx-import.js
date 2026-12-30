// Word (.docx) reader. Opening a Word file is for its text: Mammoth reads the
// document as HTML. The Word style definitions supply the fonts and paragraph
// properties for the editable draft. Word documents always open as copies.
import mammoth from 'mammoth';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { getBodyOnly, headingScales, newId, normalize } from './style-catalog.js';
import { textIndex } from './comments.js';
import { restartToken, withRestart } from './section-break.js';

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const TOKEN = /([sep])(\d+)/g;
const token = (kind, id) => '' + kind + id + '';

// Tabs and repeated spaces are text in Word, and HTML folds them into one.
// Two private characters carry them through the editor's HTML reader;
// releaseSpaces turns them back in the document it made. A note's own HTML is
// kept as it is.
const SPACE = '\uE002', TAB = '\uE003';
function holdSpaces(body) {
  const texts = body.ownerDocument.createTreeWalker(body, NodeFilter.SHOW_TEXT);
  while (texts.nextNode()) {
    const text = texts.currentNode;
    if (!text.parentElement.closest('[data-type="fd-endnote"]')) text.data = text.data.replaceAll(' ', SPACE).replaceAll('\t', TAB);
  }
}
export function releaseSpaces(editor, options) {
  const json = JSON.stringify(editor.getJSON());
  editor.setJSON(JSON.parse(json.replaceAll(SPACE, ' ').replaceAll(TAB, '\\t')), options);
}
const xml = (bytes) => (bytes ? new DOMParser().parseFromString(strFromU8(bytes), 'application/xml') : null);
const wAttr = (el, name) => el?.getAttributeNS(W, name) ?? el?.getAttribute('w:' + name) ?? null;
const wChild = (el, name) => Array.from(el?.children || []).find((c) => c.namespaceURI === W && c.localName === name);
const contentsStyle = /^(?:toc \d|toc heading|contents \d|contents heading|index \d|index heading|table of figures)$/i;

// A producer can give the styles and theme parts different filenames.
function wordPart(files, relationships, type, fallback) {
  const rel = Array.from(relationships?.documentElement.children || [])
    .find(el => el.getAttribute('Type')?.endsWith('/' + type));
  if (!rel) return xml(files[fallback]);
  if (rel.getAttribute('TargetMode') === 'External') return null;
  try {
    const path = new URL(rel.getAttribute('Target'), 'file:///word/document.xml').pathname.slice(1);
    return xml(files[path] || files[decodeURIComponent(path)]);
  } catch { return null; }
}

function readThemeFonts(theme) {
  const fonts = new Map();
  const scheme = theme?.getElementsByTagNameNS(A, 'fontScheme')[0];
  for (const group of ['major', 'minor']) {
    const set = scheme?.getElementsByTagNameNS(A, group + 'Font')[0];
    for (const [suffix, name] of [['Ascii', 'latin'], ['HAnsi', 'latin'], ['EastAsia', 'ea'], ['Bidi', 'cs']]) {
      const face = set?.getElementsByTagNameNS(A, name)[0]?.getAttribute('typeface')?.trim();
      if (face) fonts.set(group + suffix, face);
    }
  }
  return fonts;
}

function readStyles(doc, themeFonts) {
  const styles = new Map();
  let defaultId;
  for (const el of doc?.getElementsByTagNameNS(W, 'style') || []) {
    const id = wAttr(el, 'styleId'), type = wAttr(el, 'type');
    if (!id) continue;
    if (type === 'paragraph' && /^(?:1|true|on)$/i.test(wAttr(el, 'default'))) defaultId = id;
    styles.set(id, { id, type, name: wAttr(wChild(el, 'name'), 'val') || id,
      basedOn: wAttr(wChild(el, 'basedOn'), 'val'), pPr: wChild(el, 'pPr'), rPr: wChild(el, 'rPr') });
  }
  if (!defaultId) defaultId = [...styles.values()].find(s => s.type === 'paragraph' && (s.id === 'Normal' || /^normal$/i.test(s.name)))?.id;
  const docDefaults = wChild(doc?.documentElement, 'docDefaults');
  const defaults = { pPr: wChild(wChild(docDefaults, 'pPrDefault'), 'pPr'),
    rPr: wChild(wChild(docDefaults, 'rPrDefault'), 'rPr') };

  function props(id) {
    const chain = [], seen = new Set();
    let s = styles.get(id);
    while (s?.type === 'paragraph' && !seen.has(s.id)) {
      seen.add(s.id);
      chain.push(s);
      s = styles.get(s.basedOn);
    }
    chain.push(defaults);
    const p = {}, fonts = {}, lengths = {};
    for (const { rPr, pPr } of chain.reverse()) {
      const family = wChild(rPr, 'rFonts');
      for (const slot of ['ascii', 'hAnsi', 'eastAsia', 'cs']) {
        const theme = wAttr(family, slot + 'Theme') || (slot === 'cs' && wAttr(family, 'cstheme'));
        const face = themeFonts.get(theme) || wAttr(family, slot)?.trim();
        if (face) fonts[slot] = face;
      }
      for (const [tag, key] of [['b', 'bold'], ['i', 'italic']]) {
        const el = wChild(rPr, tag);
        if (el) p[key] = !/^(?:0|false|off)$/i.test(wAttr(el, 'val') || '');
      }
      const underline = wChild(rPr, 'u');
      if (underline) p.underline = wAttr(underline, 'val') !== 'none';
      const size = Number(wAttr(wChild(rPr, 'sz'), 'val'));
      if (size > 0) p.fontSizePt = size / 2;
      const color = wAttr(wChild(rPr, 'color'), 'val');
      if (/^[\da-f]{6}$/i.test(color || '')) p.color = '#' + color.toLowerCase();
      const jc = wAttr(wChild(pPr, 'jc'), 'val');
      if (jc) p.align = { both: 'justify', distribute: 'justify', center: 'center', right: 'right', end: 'right' }[jc] || 'left';
      const spacing = wChild(pPr, 'spacing'), indent = wChild(pPr, 'ind');
      const line = Number(wAttr(spacing, 'line'));
      if (line > 0 && (wAttr(spacing, 'lineRule') || 'auto') === 'auto') p.lineHeight = Math.round(line / 240 * 100) / 100;
      for (const [prop, value] of [
        ['spaceBeforeEm', wAttr(spacing, 'before')], ['spaceAfterEm', wAttr(spacing, 'after')],
        ['indentEm', wAttr(indent, 'left') ?? wAttr(indent, 'start')],
        ['rightIndentEm', wAttr(indent, 'right') ?? wAttr(indent, 'end')], ['firstLineEm', wAttr(indent, 'firstLine')],
      ]) if (value != null) lengths[prop] = Number(value);
      const hanging = wAttr(indent, 'hanging');
      if (hanging != null) lengths.firstLineEm = -Number(hanging);
    }
    // A draft style has one family. Use the Latin face when Word specifies
    // more than one script. Each slot inherits independently in Word.
    const face = fonts.ascii || fonts.hAnsi || fonts.eastAsia || fonts.cs;
    if (face) p.fontFamily = face;
    // Word lengths are absolute. Convert them using the final, inherited size.
    for (const [key, twips] of Object.entries(lengths))
      p[key] = Math.round(twips / 20 / (p.fontSizePt || 12) * 100) / 100;
    return p;
  }
  return { styles, defaultId, props };
}

// Word can list endnotes at the end of each section. Its settings say so for
// the whole document, and then the end of a section is a section break here
// (section-break.js). A paragraph of its own with a private character marks
// the place while Mammoth reads the text.
const BREAK = '\uE004';
function markSections(files, documentXml) {
  const settings = wordPart(files, xml(files['word/_rels/document.xml.rels']), 'settings', 'word/settings.xml');
  const notes = kind => wChild(settings?.documentElement, kind + 'Pr');
  if (wAttr(wChild(notes('endnote'), 'pos'), 'val') !== 'sectEnd') return documentXml;
  const doc = xml(strToU8(documentXml)), ends = [];
  for (const el of wChild(doc.documentElement, 'body')?.children || []) {
    const layout = el.localName === 'sectPr' ? el : wChild(wChild(el, 'pPr'), 'sectPr');
    if (layout) ends.push({ el, layout });
  }
  ends.slice(0, -1).forEach(({ el }, i) => {
    const again = kind => (wAttr(wChild(wChild(ends[i + 1].layout, kind + 'Pr'), 'numRestart'), 'val') ??
      wAttr(wChild(notes(kind), 'numRestart'), 'val')) === 'eachSect';
    const [p, r, t] = ['p', 'r', 't'].map(name => doc.createElementNS(W, 'w:' + name));
    t.textContent = BREAK + restartToken(withRestart(null, { footnote: again('footnote'), endnote: again('endnote') }));
    p.append(r); r.append(t);
    el.after(p);
    // An empty paragraph that only held the end of the section goes.
    if (!el.getElementsByTagNameNS(W, 'r').length) el.remove();
  });
  return new XMLSerializer().serializeToString(doc);
}

async function readStyledBody(files) {
  const relationships = xml(files['word/_rels/document.xml.rels']);
  const theme = wordPart(files, relationships, 'theme', 'word/theme/theme1.xml');
  const { styles, defaultId, props } = readStyles(wordPart(files, relationships, 'styles', 'word/styles.xml'), readThemeFonts(theme));
  const styleMap = ['u => u', "p[style-name='Quote'] => blockquote > p:fresh", "p[style-name='Intense Quote'] => blockquote > p:fresh"];
  for (const s of styles.values()) {
    if (s.type === 'paragraph' && contentsStyle.test(s.name)) styleMap.push(`p[style-name='${s.name}'] => !`);
  }

  // Mammoth chooses the HTML structure (in particular lists and headings).
  // A temporary bookmark carries the source style through that conversion.
  const prefix = 'fd-word-' + crypto.randomUUID() + '-', sources = [];
  const transformDocument = mammoth.transforms.paragraph(p => {
    // Blank paragraphs are the writer's own. One that only holds a page
    // break is not: the break stays behind, and its paragraph goes with it.
    const content = p.children.flatMap(c => c.type === 'run' ? c.children : [c]);
    if (content.length && content.every(c => c.type === 'break' && c.breakType === 'page'))
      return { ...p, children: [{ type: 'bookmarkStart', name: prefix + 'break' }] };
    const source = styles.get(p.styleId);
    if (source?.type !== 'paragraph' || source.id === defaultId) return p;
    const marker = { type: 'bookmarkStart', name: prefix + sources.length };
    sources.push(source);
    return { ...p, children: [marker, ...p.children] };
  });
  const result = await mammoth.convertToHtml({ arrayBuffer: zipSync(files).buffer }, { styleMap, transformDocument, ignoreEmptyParagraphs: false });
  const body = new DOMParser().parseFromString(result.value, 'text/html').body;
  for (const marker of body.querySelectorAll(`a[id="${prefix}break"]`)) marker.closest('p,h1,h2,h3,h4,h5,h6,li').remove();
  // A link is underlined already.
  for (const u of body.querySelectorAll('a[href] u')) u.replaceWith(...u.childNodes);
  const blocks = new Map();
  for (const marker of body.querySelectorAll(`a[id^="${prefix}"]`)) {
    let block = marker.closest('p,h1,h2,h3,h4,h5,h6,li');
    if (block?.localName === 'li') {
      // Mammoth puts the first paragraph directly in the list item. Its
      // style belongs on the text, leaving any nested list as a sibling.
      const item = block;
      block = body.ownerDocument.createElement('p');
      while (item.firstChild && !item.firstChild.matches?.('ol,ul')) block.append(item.firstChild);
      item.prepend(block);
    }
    if (block) blocks.set(block, sources[Number(marker.id.slice(prefix.length))]);
    marker.remove();
  }
  // The document's styles are Word's: it starts from Body Text alone, not
  // from the headings, Block Quote and Code Block of a new document (3.11.0).
  const manifest = structuredClone(getBodyOnly());
  const bodyStyle = manifest.styles.body, baseProps = bodyStyle.props;
  bodyStyle.props = { ...baseProps, ...props(defaultId) };
  const imported = new Map();
  for (const block of body.querySelectorAll('p,h1,h2,h3,h4,h5,h6')) {
    const source = blocks.get(block);
    const role = block.localName !== 'p' ? block.localName : block.parentElement.localName === 'blockquote' ? 'quote' : 'paragraph';
    if (!source && role === 'paragraph') continue;
    const key = source || role;
    let id = imported.get(key);
    if (!id) {
      id = role === 'paragraph' || manifest.styles[role] ? newId() : role;
      const heading = /^h([1-6])$/.exec(role);
      let name = source?.name || 'Quote';
      if (heading && (!source || /^heading [1-6]$/i.test(name))) name = 'Heading ' + heading[1];
      const fallback = source ? baseProps : bodyStyle.props;
      const properties = { ...fallback };
      if (heading) Object.assign(properties, { bold: true, fontSizePt: Math.round(bodyStyle.props.fontSizePt * headingScales[heading[1] - 1] * 100) / 100,
        spaceBeforeEm: 0.6, spaceAfterEm: 0.25 });
      if (role === 'quote') Object.assign(properties, { indentEm: 1, borderColor: '#b7bdc4', spaceBeforeEm: 0.5, spaceAfterEm: 0.5 });
      if (source) Object.assign(properties, props(source.id));
      if (/^body text$/i.test(name) && bodyStyle.name === 'Body Text') bodyStyle.name = styles.get(defaultId)?.name || 'Normal';
      manifest.styles[id] = { name, kind: 'paragraph', role, props: properties };
      if (role !== 'paragraph' && (!manifest.defaults[role] || /^quote$/i.test(name))) manifest.defaults[role] = id;
      imported.set(key, id);
    }
    block.dataset.type = 'fd-p-' + id;
  }
  return { body, manifest };
}

function readComments(files) {
  const comments = new Map();
  for (const c of xml(files['word/comments.xml'])?.getElementsByTagNameNS(W, 'comment') || []) {
    const paras = Array.from(c.getElementsByTagNameNS(W, 'p'));
    const text = paras.map((p) => Array.from(p.getElementsByTagNameNS(W, 't'), (t) => t.textContent).join('')).join('\n').trim();
    comments.set(wAttr(c, 'id'), { text, author: wAttr(c, 'author') || '', date: wAttr(c, 'date') || '' });
  }
  return comments;
}

export async function importDOCX(input) {
  let files;
  try { files = unzipSync(new Uint8Array(input)); }
  catch { throw Error('This file is not a readable Word document.'); }
  if (!files['word/document.xml']) throw Error('This file is not a Word (.docx) document.');
  if (files['word/vbaProject.bin']) throw Error('This Word document contains macros. Save it as an ordinary .docx without macros and open that copy.');
  let documentXml = strFromU8(files['word/document.xml']);
  // Tracked insertions are read as text and deletions are left out, which
  // is the same as accepting every change.
  const changes = new Set(Array.from(documentXml.matchAll(/<w:(?:ins|del|moveFrom|moveTo)\b[^>]*\bw:id="(\d+)"/g), (m) => m[1]));
  // Comments become markers in the text that the editor turns into anchors.
  const comments = readComments(files);
  const anchored = new Set();
  documentXml = documentXml.replace(/<w:comment(RangeStart|RangeEnd)\b[^>]*?\bw:id="(\d+)"[^>]*\/>/g, (all, kind, id) => {
    if (!comments.has(id)) return '';
    anchored.add(id);
    return '<w:r><w:t>' + token(kind === 'RangeStart' ? 's' : 'e', id) + '</w:t></w:r>';
  });
  documentXml = documentXml.replace(/<w:commentReference\b[^>]*?\bw:id="(\d+)"[^>]*\/>/g, (all, id) =>
    comments.has(id) && !anchored.has(id) ? '<w:t>' + token('p', id) + '</w:t>' : '');
  // Equations, charts and embedded objects cannot be edited here; leave a
  // visible marker instead of a silent gap.
  const escape = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const unescape = (t) => t.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
  documentXml = documentXml
    .replace(/<m:oMathParaPr\b[\s\S]*?<\/m:oMathParaPr>|<\/?m:oMathPara\b[^>]*>/g, '')
    .replace(/<m:oMath\b[^>]*>([\s\S]*?)<\/m:oMath>/g, (all, inner) => {
      const text = unescape(Array.from(inner.matchAll(/<m:t\b[^>]*>([^<]*)<\/m:t>/g), (m) => m[1]).join('')).trim().slice(0, 200);
      return '<w:r><w:t xml:space="preserve">' + escape(text ? '[Formula: ' + text + ']' : '[Formula]') + '</w:t></w:r>';
    })
    .replace(/<w:drawing\b[\s\S]*?<\/w:drawing>/g, (all) =>
      /drawingml\/2006\/chart/.test(all) ? '<w:t>[Chart]</w:t>' : /drawingml\/2006\/diagram/.test(all) ? '<w:t>[Diagram]</w:t>' : all)
    .replace(/<w:object\b[\s\S]*?<\/w:object>/g, (all) =>
      /ProgID="(?:Equation|[^"]*Math)/i.test(all) ? '<w:t>[Formula]</w:t>' : '<w:t>[Embedded object]</w:t>');
  // Mammoth takes any header-row setting as a yes. Drop those that say no.
  documentXml = documentXml.replace(/<w:tblHeader\b[^>]*\bw:val="(?:0|false|off)"[^>]*>(?:\s*<\/w:tblHeader>)?/g, '');
  const markedXml = markSections(files, documentXml);
  files['word/document.xml'] = strToU8(markedXml);

  const { body, manifest } = await readStyledBody(files);

  // Footnotes and endnotes become 1st Draft notes in place.
  const strip = (html) => html.replace(TOKEN, '');
  for (const sup of body.querySelectorAll('sup')) {
    const link = sup.querySelector(':scope > a[href^="#footnote-"], :scope > a[href^="#endnote-"]');
    if (!link) continue;
    // A note with its own mark (such as *) carries that mark after the link,
    // and again at the start of the note.
    const rest = [...sup.childNodes].filter((n) => n !== link);
    if (rest.some((n) => n.nodeType !== 3)) continue;
    const after = rest.map((n) => n.data).join(''), mark = after.trim();
    const label = mark && mark.length <= 3 && !/\s/.test(mark) ? mark : null;
    const item = body.querySelector('li[id="' + CSS.escape(link.getAttribute('href').slice(1)) + '"]');
    if (!item) continue;
    for (const back of item.querySelectorAll('a[href^="#footnote-ref-"], a[href^="#endnote-ref-"]')) back.remove();
    const first = item.querySelector('p');
    if (first?.firstChild?.nodeType === 3) first.firstChild.data = first.firstChild.data.replace(/^[\s\t]+/, '');
    if (label && first?.firstChild?.nodeType === 3 && first.firstChild.data.startsWith(label)) first.firstChild.data = first.firstChild.data.slice(label.length).replace(/^\s+/, '');
    if (first?.lastChild?.nodeType === 3) first.lastChild.data = first.lastChild.data.replace(/\s+$/, '');
    const carrier = document.createElement('span');
    carrier.setAttribute('data-type', 'fd-endnote');
    carrier.title = crypto.randomUUID();
    carrier.textContent = JSON.stringify([link.getAttribute('href').startsWith('#footnote-') ? 'footnote' : 'endnote', label, strip(item.innerHTML.trim()) || '<p></p>']);
    // Other superscript text beside the reference stays in the text.
    if (label || !mark) sup.replaceWith(carrier);
    else { const tail = document.createElement('sup'); tail.textContent = after; sup.replaceWith(carrier, tail); }
    const list = item.parentElement;
    item.remove();
    if (list && !list.children.length) list.remove();
  }

  // Mammoth's leftover bookmark anchors carry nothing for a draft.
  for (const a of body.querySelectorAll('a[id]:not([href])')) a.replaceWith(...a.childNodes);

  function placeComments(state) {
    const found = [];
    state.doc.descendants((node, pos) => {
      if (!node.isText) return;
      for (const m of node.text.matchAll(TOKEN)) found.push({ kind: m[1], id: m[2], from: pos + m.index, to: pos + m.index + m[0].length });
    });
    if (!found.length) return null;
    const tr = state.tr;
    for (const f of [...found].reverse()) tr.delete(f.from, f.to);
    const at = new Map();
    for (const f of found) {
      const pos = tr.mapping.map(f.from, f.kind === 'e' ? -1 : 1);
      const entry = at.get(f.id) || {};
      if (f.kind === 'e') entry.to = pos; else entry.from = pos;
      if (f.kind === 'p') entry.to = pos;
      at.set(f.id, entry);
    }
    const idx = textIndex(tr.doc), records = [];
    for (const [id, range] of at) {
      const c = comments.get(id);
      const from = range.from ?? range.to, to = Math.max(from, range.to ?? from);
      records.push({ id: crypto.randomUUID(), text: c.text, from, to, author: c.author, date: c.date, orphan: false,
        quote: idx.text.slice(idx.offset(from), Math.min(idx.offset(from) + 180, idx.offset(to))) });
    }
    return tr.setDocAttribute('comments', [...(tr.doc.attrs.comments || []), ...records]);
  }

  if (markedXml !== documentXml) for (const p of [...body.querySelectorAll('p')]) {
    if (![false, true, 'footnote', 'endnote'].some(restart => p.textContent === BREAK + restartToken(restart))) continue;
    const before = p.previousElementSibling;
    if (p.parentElement === body && before && p.nextElementSibling && !before.matches('hr[data-type]')) {
      const hr = body.ownerDocument.createElement('hr');
      hr.dataset.type = ('fd-section ' + p.textContent.slice(1)).trim();
      p.before(hr);
    }
    p.remove();
  }
  holdSpaces(body);
  return { html: body.innerHTML, styles: normalize(manifest), trackedChanges: changes.size, comments: placeComments };
}

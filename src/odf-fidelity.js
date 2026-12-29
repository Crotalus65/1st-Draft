// Keep Writer's page and note settings as document data in the continuous editor.
// Only copy passive XML with known names. A feature outside the editing model
// puts the document into "save a copy" mode before it can be overwritten.
import { supportedNumberFormat } from './list-styles.js';
import { all, attr, child, headerCell, is, ns } from './odf-styles.js';

const prefixes = new Map(Object.entries(ns).map(([k,v]) => [v,k]));
const noteKeys = ['style:num-format','style:num-prefix','style:num-suffix','style:num-letter-sync',
  'text:start-value','text:start-numbering-at','text:footnotes-position','text:master-page-name'];
const citeStyles = {'text:default-style-name':'paragraph','text:citation-style-name':'text','text:citation-body-style-name':'text'};
const continuation = ['note-continuation-notice-forward','note-continuation-notice-backward'];
export function allowedNoteKeys() { return [...noteKeys, ...Object.keys(citeStyles)]; }
export function noteContinuation() { return continuation; }
const attrsOf = (el, keys) => Object.fromEntries(keys.flatMap(key => {
  const value = attr(el, ...key.split(':'));
  return value == null ? [] : [[key,value]];
}));
const qname = el => (prefixes.get(el.namespaceURI) || '?') + ':' + el.localName;

function noteOptions(styles, content, model) {
  const result = {};
  for (const doc of [styles, content]) for (const el of all(doc, 'text', 'notes-configuration')) {
    const kind = attr(el,'text','note-class');
    // The settings of one section are not the document's.
    if (!['footnote','endnote'].includes(kind) || is(el.parentElement,'style','section-properties')) continue;
    const opts = attrsOf(el, noteKeys);
    for (const [key,family] of Object.entries(citeStyles)) {
      const name = attr(el,...key.split(':'));
      if (name && name !== 'FDNoteAnchor') {
        const id = model.style(family,name).id;
        if (id) opts[key] = 'FD_' + id;
      }
    }
    for (const key of continuation) {
      const value = child(el, 'text', key);
      if (value) opts[key] = value.textContent;
    }
    result[kind] = opts;
  }
  return result;
}

const passivePage = new Set(['style:page-layout','style:page-layout-properties','style:footnote-sep',
  'style:header-style','style:footer-style','style:header-footer-properties','style:columns',
  'style:column','style:column-sep']);
function copyPage(el, issues) {
  const name = qname(el);
  if (!passivePage.has(name)) { issues.add('page decorations'); return ''; }
  const out = el.cloneNode(false);
  for (const a of [...out.attributes]) {
    if (!['style','fo','text','svg'].includes(prefixes.get(a.namespaceURI))) {
      // Writer includes a zero gutter in ordinary unmodified page styles.
      if (a.localName === 'margin-gutter' && parseFloat(a.value)) issues.add('page gutters');
      out.removeAttributeNode(a);
    }
  }
  for (const sub of el.children) {
    const copied = copyPage(sub, issues);
    if (copied) out.append(copied);
  }
  return out;
}

const ordinary = new Set(`office:text text:p text:h text:span text:a text:s text:line-break text:tab
text:list text:list-item text:note text:note-body text:note-citation text:soft-page-break
text:sequence-decls text:sequence-decl table:table table:table-column table:table-header-rows
table:table-rows table:table-columns table:table-row table:table-cell table:covered-table-cell
draw:frame draw:image svg:title svg:desc office:binary-data office:annotation office:annotation-end
dc:creator dc:date meta:creator-initials office:forms form:form form:checkbox draw:control`.split(/\s+/));
function reason(name) {
  if (/change/.test(name)) return 'tracked changes';
  if (/index|table-of-content|bibliography/.test(name)) return 'indexes or generated references';
  if (/bookmark|reference|note-ref/.test(name)) return 'bookmarks or cross-references';
  if (/section/.test(name)) return 'document sections';
  if (/^draw:|^chart:/.test(name)) return 'drawing or embedded objects';
  if (/^form:/.test(name)) return 'interactive form controls';
  if (/^text:/.test(name)) return 'fields or additional text features';
  if (/annotation/.test(name)) return 'advanced comments';
  return 'additional document content';
}

// A Writer section that collects its endnotes at its end becomes a section
// break (section-break.js). Returns its first note numbers by kind, where it
// has any of its own, or null for any other section.
const sectionLayout = (el, model) => child(model.definition('section', attr(el,'text','style-name')),'style','section-properties');
export function collectedNotes(el, model) {
  const kinds = {};
  for (const config of all(sectionLayout(el, model),'text','notes-configuration'))
    kinds[attr(config,'text','note-class')] = Number(attr(config,'text','start-value')) || null;
  return 'endnote' in kinds ? kinds : null;
}
// Nothing about such a section is lost here if this is all it does.
function onlyCollects(el, model, body) {
  return el.parentElement === body && !!collectedNotes(el, model) && !child(el,'text','section-source') &&
    attr(el,'text','protected') !== 'true' && (attr(el,'text','display') || 'true') === 'true' &&
    !(Number(attr(child(sectionLayout(el, model),'style','columns'),'fo','column-count')) > 1);
}

export function readFidelity({styles,content,meta,body,files,model}) {
  const issues = new Set(), serializer = new XMLSerializer();
  const tableStyles = new Set();
  const reviewTableStyle = (el,family) => {
    const style = attr(el,'table','style-name');
    if (!style || tableStyles.has(family+'/'+style)) return;
    tableStyles.add(family+'/'+style);
    const props = child(model.definition(family,style),'style',family+'-properties');
    if (!props) return;
    if (family === 'table-cell') {
      const expected = {'fo:border':headerCell.border,'fo:padding':'4.5pt','fo:background-color':headerCell.background,'style:vertical-align':'top'};
      if (props.childElementCount || [...props.attributes].some(a => expected[qname(a)] !== a.value && a.value !== 'transparent'))
        issues.add('custom table cell formatting');
    } else if (family === 'table-row' && props.attributes.length) issues.add('custom table row formatting');
    else if (family === 'table' && [...props.attributes].some(a => !['style:width','style:rel-width'].includes(qname(a)) && !(qname(a) === 'table:align' && ['margins','left'].includes(a.value))))
      issues.add('custom table formatting');
  };
  const noteSettings = noteOptions(styles,content,model);
  const docStyleNames = new Set();
  for (const el of all(body,'text','list')) {
    const name = attr(el,'text','style-name');
    if (!name || docStyleNames.has(name)) continue;
    docStyleNames.add(name);
    const def = model.listDefinition(name);
    if (all(def,'text','list-level-style-image').length) issues.add('picture bullets');
    for (const level of all(def,'text','list-level-style-number')) {
      const fmt = attr(level, 'style', 'num-format');
      const pattern = attr(level, 'style', 'num-list-format') || attr(level, 'loext', 'num-list-format');
      const fields = pattern?.match(/%\d+%/g) || [];
      if ((fmt && !supportedNumberFormat(fmt)) || Number(attr(level,'text','display-levels')) > 1 ||
          (pattern && (fields.length !== 1 || fields[0] !== '%' + attr(level,'text','level') + '%')))
        issues.add('custom list numbering');
    }
  }
  const layouts = all(styles,'style','page-layout').map(el => serializer.serializeToString(copyPage(el,issues)));
  const masters = all(styles,'style','master-page').map(el => {
    for (const sub of el.children) {
      if (/^header|^footer/.test(sub.localName)) issues.add('headers or footers');
      else issues.add('page decorations');
    }
    const pageDraw = attr(el,'draw','style-name');
    if (pageDraw) {
      const props = child(model.definition('drawing-page',pageDraw),'style','drawing-page-properties');
      if (props && [...props.attributes].some(a => a.localName !== 'background-size' && a.value !== 'none'))
        issues.add('page decorations');
    }
    return attrsOf(el, ['style:name','style:display-name','style:page-layout-name','style:next-style-name']);
  });
  const firstMaster = masters[0]?.['style:name'];
  const metadata = [];
  for (const el of child(meta?.documentElement,'office','meta')?.children || []) {
    const name = qname(el);
    if (name === 'meta:generator' || name === 'meta:document-statistic' ||
        (name === 'meta:user-defined' && /^1st Draft (?:styles|review)$/.test(attr(el,'meta','name') || ''))) continue;
    if (/^(?:dc:(?:title|subject|description|creator|date|language)|meta:(?:initial-creator|creation-date|keyword|printed-by|print-date|editing-duration|editing-cycles|user-defined))$/.test(name) && !el.childElementCount)
      metadata.push(serializer.serializeToString(el));
    else issues.add('additional document metadata');
  }
  const hasTitle = !!child(child(meta?.documentElement,'office','meta'),'dc','title');
  const examined = new Set();
  const controls = new Set(all(body,'draw','control').map(el => attr(el,'draw','control')));
  for (const el of body.getElementsByTagName('*')) {
    const name = qname(el);
    if (!ordinary.has(name) && !(name === 'text:section' && onlyCollects(el, model, body))) issues.add(reason(name));
    if (['table:table','table:table-row','table:table-cell'].includes(name)) reviewTableStyle(el,el.localName);
    if (is(el,'draw','control') && (!is(el.parentElement,'text','p') || !is(el.parentElement.parentElement,'text','list-item')))
      issues.add('interactive form controls');
    if (is(el,'text','h') && Number(attr(el,'text','outline-level')) > 6) issues.add('outline levels beyond six');
    if (attr(el,'table','formula') || attr(el,'office','value-type') && attr(el,'office','value-type') !== 'string')
      issues.add('formulas or typed table values');
    if (is(el,'table','table') && attr(el,'table','protected') === 'true') issues.add('protected tables');
    if (is(el,'draw','frame') && (!child(el,'draw','image') || (attr(el,'text','anchor-type') || 'paragraph') !== 'as-char'))
      issues.add('floating images or drawing objects');
    if (is(el,'draw','image')) {
      const href = (attr(el,'xlink','href') || '').replace(/^\.\//,'');
      if (Object.hasOwn(files,href) && !/\.(png|jpe?g|gif|webp|bmp|svg)$/i.test(href) && !/^image\/(?:png|jpeg|gif|webp|bmp|svg\+xml)$/i.test(attr(el,'draw','mime-type') || ''))
        issues.add('unsupported picture formats');
      if (href && !/^https?:\/\//i.test(href) && !Object.hasOwn(files,href)) issues.add('linked or unavailable pictures');
    }
    if (is(el,'office','annotation')) {
      if (Array.from(el.attributes).some(a => /parent/.test(a.localName)) ||
          all(el,'text','span').length || all(el,'text','a').length) issues.add('rich comments or replies');
    }
    if (is(el,'text','note') && (all(el,'office','annotation').length || all(el,'text','note').length)) issues.add('comments or nested notes in note text');
    if (is(el,'form','checkbox') && !controls.has(attr(el,'xml','id') || attr(el,'form','id'))) issues.add('interactive form controls');
    const family = is(el,'text','p') || is(el,'text','h') ? 'paragraph' : is(el,'text','span') ? 'text' : null;
    let styleName = family && attr(el,'text','style-name');
    while (styleName && !examined.has(family+'/'+styleName)) {
      examined.add(family+'/'+styleName);
      const def = model.definition(family,styleName);
      const master = attr(def,'style','master-page-name'), pp = child(def,'style','paragraph-properties'), tp = child(def,'style','text-properties');
      if (master && master !== firstMaster) issues.add('page-style changes');
      if (all(pp,'style','tab-stop').length || !is(def?.parentElement,'office','styles') && ['break-before','break-after','keep-with-next','keep-together'].some(k => {
        const v = attr(pp,'fo',k); return v && v !== 'auto';
      })) issues.add('paragraph breaks, keeps or tab stops');
      if (pp && styleName !== 'FDRule' && [...pp.attributes].some(a => /^(?:border(?:-bottom|-right|-top)?|padding(?:-.*)?|text-shadow)$/.test(a.localName) && !(a.localName === 'padding-left' && attr(pp,'fo','border-left')?.startsWith('2.25pt solid ')) && !['none','0','0in','0pt'].includes(a.value))) issues.add('paragraph borders or padding');
      if (tp && ['text-transform','letter-spacing','text-shadow'].some(k => {const v=attr(tp,'fo',k); return v && !['none','normal'].includes(v);})) issues.add('advanced character formatting');
      styleName = attr(def,'style','parent-style-name');
    }
  }
  for (const doc of [content,styles]) if (all(doc,'office','scripts').some(e => e.childElementCount)) issues.add('macros or scripts');
  for (const f of Object.keys(files)) {
    if (/^(?:Basic\/|Scripts\/)/i.test(f)) issues.add('macros or scripts');
    else if (/^META-INF\/.*signatures/i.test(f)) issues.add('digital signatures');
    else if (/^(?:Object |ObjectReplacements\/|Objects\/)/i.test(f)) issues.add('embedded objects');
    else if (!/^(?:mimetype|(?:content|styles|settings|meta)\.xml|META-INF\/manifest\.xml|manifest\.rdf|(?:Pictures|Fonts)\/.+)$/i.test(f)) issues.add('additional package contents');
  }
  return { noteSettings, page: {layouts,masters}, metadata, hasTitle, issues: [...issues] };
}
export async function styleDigest(bytes) {
  const hash = await crypto.subtle.digest('SHA-256',bytes);
  return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2,'0')).join('');
}

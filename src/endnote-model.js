// A reference and its rich text form one inline item in ProseMirror's
// document and history. The number is a presentation of reading order.
import { kindOf, kindName, numberNotes } from './note-labels.js';
import { markTextRuns } from './style-runs.js';
import { BREAK, breakAttrs, breaksOf, hideBreaks, restartNumbers, restoreBreaks, titledByHeading } from './section-break.js';
import { defineExtension } from 'stilo-editor';
import { DOMParser as ModelParser, DOMSerializer } from 'prosemirror-model';
import { Plugin, PluginKey } from 'prosemirror-state';
import { Decoration, DecorationSet } from 'prosemirror-view';

const validId = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
const indexKey = new PluginKey('fdEndnotes');
const cached = new WeakMap();

function notesIn(parent) {
  if (cached.has(parent)) return cached.get(parent);
  const notes = [];
  parent.forEach((node, pos) => {
    if (node.type.name === 'endnote') notes.push({ pos, node });
    else if (!node.isLeaf) {
      for (const entry of notesIn(node)) notes.push({ pos: pos + 1 + entry.pos, node: entry.node });
    }
  });
  cached.set(parent, notes);
  return notes;
}

export function getNotes(state) { return indexKey.getState(state).notes; }

function buildIndex(doc, previous, mapping) {
  const number = numberNotes(doc.attrs.noteSettings);
  const breaks = breaksOf(doc).filter(({ node }) => node.attrs.restart);
  const notes = notesIn(doc).map(entry => {
    while (breaks.length && breaks[0].pos < entry.pos) restartNumbers(number, breaks.shift().node);
    return { ...entry, number: number(entry.node.attrs) };
  });
  if (previous && previous.notes.length === notes.length && notes.every((entry, i) => {
    const old = previous.notes[i];
    if (entry.node !== old.node || entry.number !== old.number) return false;
    const mapped = mapping.mapResult(old.pos, 1);
    return !mapped.deleted && mapped.pos === entry.pos;
  })) return { notes, decorations: previous.decorations.map(mapping, doc) };
  const decorations = DecorationSet.create(doc, notes.map(({ pos, number }) =>
    Decoration.node(pos, pos + 1, {}, { number })));
  return { notes, decorations };
}

function marker(doc, attrs, number) {
  const {key, label} = attrs;
  const kind = kindOf(attrs);
  const sup = doc.createElement('sup');
  sup.setAttribute('data-fd-note', key);
  if (kind === 'footnote') sup.dataset.fdKind = kind;
  if (label != null) sup.dataset.fdLabel = label;
  const link = doc.createElement('a');
  link.id = 'fd-ref-' + key;
  link.setAttribute('href', '#fd-en-' + key);
  link.setAttribute('role', 'doc-noteref');
  link.setAttribute('aria-label', 'Go to ' + kind + ' ' + number);
  link.textContent = String(number);
  sup.append(link);
  return sup;
}

export function makeEntry(doc, attrs, number, editable) {
  const li = doc.createElement('li');
  li.id = 'fd-en-' + attrs.key;
  li.tabIndex = -1;
  li.dataset.citation = String(number) + '.';
  const body = doc.createElement('div');
  body.className = 'fd-endnote-text';
  body.innerHTML = attrs.html || '<p></p>';
  if (editable && /fd-c-|fd-inline-direct/.test(attrs.html)) markTextRuns(body);
  li.append(body);
  const controls = doc.createElement('div');
  controls.className = 'fd-note-actions';
  if (editable) {
    const edit = doc.createElement('button');
    edit.type = 'button';
    edit.dataset.editNote = attrs.key;
    edit.setAttribute('aria-label', 'Edit ' + kindOf(attrs) + ' ' + number);
    edit.textContent = 'Edit';
    controls.append(edit);
  }
  const back = doc.createElement('a');
  back.setAttribute('href', '#fd-ref-' + attrs.key);
  back.setAttribute('role', 'doc-backlink');
  back.setAttribute('aria-label', 'Back to reference ' + number);
  back.textContent = '↩︎ Back to text';
  controls.append(back);
  li.append(controls);
  return li;
}

// The list of a section's footnotes or endnotes, or the document's.
export function makeSection(doc, kind = 'endnote') {
  const title = kindName(kind) + 's';
  const section = doc.createElement('section');
  section.className = 'fd-endnotes';
  section.setAttribute('data-fd-endnotes', '1');
  section.setAttribute('role', 'doc-endnotes');
  section.dataset.kind = kind;
  section.setAttribute('aria-label', title);
  const heading = doc.createElement('h2');
  heading.textContent = title;
  section.append(heading, doc.createElement('ol'));
  return section;
}

// Save and rich clipboard output both use normal bidirectional HTML links.
// The notes section is the only stored copy of each note body in the file.
// Each section break has the notes before it in front of it. The rest go last.
function appendLinkedNotes(root, notes, cut = false) {
  const doc = root.ownerDocument;
  const byKey = new Map(notes.map(entry => [entry.node.attrs.key, entry]));
  const next = numberNotes();
  let sections = new Map();
  function place(insert, before) {
    if (titledByHeading(before, sections.size)) for (const section of sections.values()) {
      section.classList.add('fd-titled');
      section.querySelector('h2').remove();
    }
    for (const kind of ['footnote', 'endnote']) if (sections.has(kind)) insert(sections.get(kind));
    sections = new Map();
  }
  for (const el of root.querySelectorAll('sup[data-fd-note], ' + BREAK)) {
    if (el.matches(BREAK)) {
      place(section => el.before(section), el.previousElementSibling);
      restartNumbers(next, { attrs: breakAttrs(el) });
      continue;
    }
    const entry = byKey.get(el.getAttribute('data-fd-note'));
    if (!entry) continue;
    byKey.delete(entry.node.attrs.key);
    const attrs = entry.node.attrs;
    const kind = kindOf(attrs), number = entry.number ?? next(attrs);
    let section = sections.get(kind);
    if (!section) {
      section = makeSection(doc, kind);
      if (cut) section.setAttribute('data-fd-cut', '1');
      sections.set(kind, section);
    }
    el.replaceWith(marker(doc, attrs, number));
    section.lastElementChild.append(makeEntry(doc, attrs, number, false));
  }
  place(section => root.append(section));
  hideBreaks(root);
}

export function exportEndnotes(body, state) {
  if (!body.includes('data-fd-note') && !breaksOf(state.doc).length) return body;
  const template = document.createElement('template');
  template.innerHTML = body;
  if (!template.content.querySelector('section[data-fd-endnotes]')) appendLinkedNotes(template.content, getNotes(state));
  return template.innerHTML;
}

// Replace complete pairs with inert carriers BEFORE Stilo's importer strips
// IDs. Unmatched visible entries and ordinary superscripts remain readable.
export function prepareNoteHTML(root, paste = false) {
  const entries = new Map();
  const sections = root.querySelectorAll('section[data-fd-endnotes="1"]');
  if (!sections.length) { restoreBreaks(root, !paste); return root.innerHTML; }
  for (const section of sections) {
    for (const li of section.querySelectorAll(':scope > ol > li[id^="fd-en-"]')) {
      const key = li.id.slice(6);
      const body = li.querySelector(':scope > .fd-endnote-text');
      if (validId.test(key) && body && !entries.has(key)) {
        entries.set(key, { li, body, cut: section.hasAttribute('data-fd-cut') });
      }
    }
  }
  const used = new Set();
  const consumedSections = new Set();
  for (const sup of root.querySelectorAll('sup[data-fd-note]')) {
    if (sup.closest('section[data-fd-endnotes]')) continue;
    const key = sup.getAttribute('data-fd-note');
    const entry = entries.get(key);
    if (!entry || sup.querySelector(':scope > a')?.getAttribute('href') !== '#fd-en-' + key) continue;
    const carrier = root.ownerDocument.createElement('span');
    carrier.setAttribute('data-type', 'fd-endnote');
    carrier.title = ((paste && !entry.cut) || used.has(key)) ? crypto.randomUUID() : key;
    carrier.textContent = JSON.stringify([kindOf({ kind: sup.dataset.fdKind }), sup.dataset.fdLabel ?? null, entry.body.innerHTML]);
    sup.replaceWith(carrier);
    used.add(key);
  }
  for (const key of used) {
    const li = entries.get(key).li;
    consumedSections.add(li.closest('section[data-fd-endnotes]'));
    li.remove();
  }
  for (const section of consumedSections) {
    if (!section.querySelector(':scope > ol > li, :scope > :not(ol,h2)')) section.remove();
  }
  restoreBreaks(root, !paste);
  return root.innerHTML;
}

export function createNoteModel() {
  let cleanBody;
  const extension = defineExtension({
    name: 'endnote',
    nodes: () => ({
      endnote: {
        inline: true, group: 'inline', atom: true, draggable: true,
        attrs: { key: {}, html: { default: '' }, kind: { default: 'endnote' }, label: { default: null } },
        parseDOM: [{ tag: 'span[data-type="fd-endnote"]', getAttrs: el => {
          if (!validId.test(el.title) || !cleanBody) return false;
          let kind = 'endnote', label = null, html = el.textContent;
          if (html.startsWith('[')) {
            try {
              const parts = JSON.parse(html);
              if (Array.isArray(parts) && typeof parts[2] === 'string') {
                kind = kindOf({kind: parts[0]});
                label = typeof parts[1] === 'string' ? parts[1] : null;
                html = parts[2];
              }
            } catch {}
          }
          return { key: el.title, kind, label, html: cleanBody(html) };
        } }],
        toDOM: node => marker(document, node.attrs, 1),
      },
    }),
    plugins: () => [new Plugin({
      key: indexKey,
      state: {
        init: (_, state) => buildIndex(state.doc),
        apply: (tr, index) => tr.docChanged ? buildIndex(tr.doc, index, tr.mapping) : index,
      },
      props: {
        decorations: state => indexKey.getState(state).decorations,
        nodeViews: { endnote: (node, _view, _pos, decorations) => {
          const key = node.attrs.key;
          const dom = marker(document, node.attrs, decorations.find(d => d.spec.number)?.spec.number || 1);
          return { dom, update(next, decos) {
            if (next.type !== node.type || next.attrs.key !== key || next.attrs.kind !== node.attrs.kind || next.attrs.label !== node.attrs.label) return false;
            const number = String(decos.find(d => d.spec.number)?.spec.number || 1);
            const link = dom.firstElementChild;
            if (link.textContent !== number) {
              link.textContent = number;
              link.setAttribute('aria-label', 'Go to ' + kindOf(next.attrs) + ' ' + number);
            }
            return true;
          }, ignoreMutation: () => true };
        } },
      },
      // A copied drag, repeated cut/paste or selection from another window
      // can bring an existing key back. Preserve the original occurrence.
      appendTransaction(transactions, old, state) {
        if (!transactions.some(tr => tr.docChanged)) return null;
        const entries = getNotes(state);
        const seen = new Set();
        const duplicates = new Set();
        for (const { node } of entries) {
          if (seen.has(node.attrs.key)) duplicates.add(node.attrs.key);
          seen.add(node.attrs.key);
        }
        // HTML does not allow a link inside another link. A link applied
        // across a citation belongs to the surrounding words.
        const linked = entries.filter(({node}) => state.schema.marks.link.isInSet(node.marks));
        if (!duplicates.size && !linked.length) return null;
        const keep = new Map();
        for (const { node, pos } of getNotes(old)) {
          if (!duplicates.has(node.attrs.key)) continue;
          const mapped = transactions.reduce((p, tr) => tr.mapping.map(p, 1), pos);
          if (state.doc.nodeAt(mapped)?.attrs.key === node.attrs.key) keep.set(node.attrs.key, mapped);
        }
        const tr = state.tr;
        for (const { node, pos } of entries) {
          const key = node.attrs.key;
          if (!duplicates.has(key)) continue;
          if (!keep.has(key)) keep.set(key, pos);
          else if (keep.get(key) !== pos) tr.setNodeMarkup(pos, null, { ...node.attrs, key: crypto.randomUUID() });
        }
        for (const {pos} of linked) tr.removeMark(pos, pos + 1, state.schema.marks.link);
        return tr.steps.length ? tr : null;
      },
    })],
  })();
  function connect(editor) {
    const view = editor.view;
    const originalClean = view.props.transformPastedHTML;
    const originalSerializer = view.props.clipboardSerializer;
    const parser = ModelParser.fromSchema(editor.schema);
    const serializer = DOMSerializer.fromSchema(editor.schema);
    cleanBody = raw => {
      const template = document.createElement('template');
      template.innerHTML = originalClean(raw, view);
      for (const nested of template.content.querySelectorAll('[data-type="fd-endnote"]')) nested.remove();
      const doc = parser.parse(template.content);
      const output = document.createElement('div');
      output.append(serializer.serializeFragment(doc.content));
      return output.innerHTML;
    };
    let cutting = false;
    // Native clipboard events may run a microtask checkpoint between capture
    // and ProseMirror's serializer. Hold the intent through event dispatch.
    for (const type of ['cut', 'copy', 'dragstart']) {
      view.dom.addEventListener(type, () => { cutting = type === 'cut'; }, true);
    }
    const clipboard = Object.create(originalSerializer);
    clipboard.serializeFragment = (fragment, options, target) => {
      const result = originalSerializer.serializeFragment(fragment, options, target);
      appendLinkedNotes(result, notesIn(fragment), cutting);
      return result;
    };
    view.setProps({
      clipboardSerializer: clipboard,
      transformPastedHTML(html) {
        if (!/data-fd-(?:endnotes|section-break)/.test(html)) return originalClean(html, view);
        const detached = new DOMParser().parseFromString(html, 'text/html');
        return originalClean(prepareNoteHTML(detached.body, true), view);
      },
    });
  }
  return { extension, connect };
}


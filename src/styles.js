import { styleColors } from './style-colors.js';
import {
  getManifest,
  getBase,
  builtInProps,
  normalize,
  setManifest,
  applyStyles,
  newId,
  roles,
  stylePreviewCSS, effectMode, setEffect,
} from './style-catalog.js';
export * from './style-catalog.js';

function element(tag, attrs = {}) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'text') el.textContent = v;
    else el.setAttribute(k, v);
  }
  return el;
}
function option(value, text) {
  return new Option(text, value);
}
function button(label, id, fn) {
  const b = element('button', { type: 'button', id, text: label });
  b.onclick = fn;
  return b;
}
function row(parent, layout) {
  const group = element('div', { class: 'fd-style-row ' + layout });
  parent.append(group);
  return group;
}
function group(form, title) {
  const section = element('fieldset', { class: 'fd-style-group' });
  section.append(element('legend', { text: title }));
  form.append(section);
  return section;
}
function field(parent, name, input) {
  const label = element('label', { class: 'fd-field' });
  const caption = element('span', { text: name, id: 'fd-caption-' + (input.id || input.dataset.field.replace(/ /g,'-')) });
  input.setAttribute('aria-labelledby', caption.id);
  label.append(caption, input);
  parent.append(label);
  return input;
}
function checkbox(parent, label, checked, change, key) {
  const wrap = element('label', { class: 'fd-style-toggle' });
  const input = element('input', { type: 'checkbox', 'data-field': key });
  input.checked = checked;
  input.onchange = () => change(input);
  wrap.append(input, document.createTextNode(label));
  parent.append(wrap);
}
function choice(parent, label, entries, value, change, key = label) {
  const input = element('select', { 'data-field': key });
  for (const [v, n] of entries) input.add(option(v, n));
  input.value = value ?? '';
  input.onchange = () => change(input.value);
  return field(parent, label, input);
}
// The Typography, Paragraph layout and Colors sections, shared by the style
// manager and the Paragraph dialog. Edits go straight into props. `defaults`
// supplies what an empty field means; `inherit` names it ('Default', or
// 'Style' in the Paragraph dialog, where an empty field follows the style).
// `follow` is given for a character style that may follow its paragraph
// (1.0.0): { on, set }. While it is on, the font and size are the
// paragraph's: their fields say so and are not to be changed, and the values
// the style holds are kept for when the box is unticked.
const FROM_PARAGRAPH = 'Paragraph’s';
export function formatFields(form, props, defaults, { para, getFonts, spacing, inherit = 'Default', follow = null }) {
  const shown = key => (inherit === 'Default' ? '' : ': ') + (defaults[key] ?? '');
  const empty = key => inherit === 'Default' ? inherit : inherit + shown(key);
  const select = choice;
  const following = !!follow?.on;
  function number(parent, label, key, min = 0) {
    const input = element('input', {
      type: 'number', step: 'any', min, max: 2000, 'data-field': key,
      placeholder: inherit === 'Default' ? 'Default (' + defaults[key] + ')' : inherit + ' (' + (defaults[key] ?? 0) + ')',
    });
    input.value = props[key] ?? '';
    input.oninput = () => {
      if (input.value === '') delete props[key];
      else props[key] = Number(input.value);
    };
    return field(parent, label, input);
  }
  const type = group(form, 'Typography');
  if (follow) {
    const line = row(type, 'fd-follow-row');
    checkbox(line, 'Use the paragraph’s font and size', following, tick => follow.set(tick.checked), 'follow');
    line.querySelector('input').setAttribute('aria-describedby', 'fd-follow-hint');
    line.append(element('p', { class: 'fd-style-hint', id: 'fd-follow-hint', text: following
      ? 'Font and size follow the paragraph. Choose how each effect behaves below.'
      : 'Choose a font and size for this character style.' }));
  }
  const fontRow = row(type, 'fd-font-row');
  const font = select(fontRow, 'Font', [], '', (value) => {
    if (value) props.fontFamily = value;
    else delete props.fontFamily;
  }, 'fontFamily');
  font.className = 'fd-font-select';
  let listed;
  function refreshFonts() {
    const available = getFonts();
    if (available === listed) return;
    listed = available;
    const known = new Set(available);
    if (props.fontFamily) known.add(props.fontFamily);
    font.replaceChildren(option('', inherit === 'Default' ? 'Default' : empty('fontFamily')),
      ...Array.from(known, family => option(family, family)));
    font.value = props.fontFamily || '';
  }
  if (following) {
    font.replaceChildren(option('', FROM_PARAGRAPH));
    font.disabled = true;
  } else {
    refreshFonts();
    // A large portable folder may finish loading while this dialog is open.
    font.addEventListener('focus', refreshFonts);
    font.addEventListener('pointerdown', refreshFonts);
    font.addEventListener('keydown', refreshFonts);
  }
  const size = number(fontRow, 'Size (pt)', 'fontSizePt', 0.01);
  if (following) {
    size.value = '';
    size.placeholder = FROM_PARAGRAPH;
    size.disabled = true;
  }
  const toggles = row(type, follow ? 'fd-triple fd-effects' : 'fd-style-toggles');
  for (const [key, label] of [['bold', 'Bold'], ['italic', 'Italic'], ['underline', 'Underline']]) {
    if (follow) {
      select(toggles, label, [['inherit', 'Inherit'], ['on', 'Always on'], ['off', 'Always off'], ['reverse', 'Reverse']],
        effectMode(follow.style, key), value => setEffect(follow.style, key, value), key);
    } else checkbox(toggles, label, props[key] ?? defaults[key], (tick) => { props[key] = tick.checked; }, key);
  }
  if (follow) type.append(element('p', { class: 'fd-style-hint fd-effect-hint',
    text: 'Inherit keeps the paragraph setting. Reverse switches it on or off for the styled text.' }));
  if (para) {
    const layout = group(form, 'Paragraph layout');
    const alignment = row(layout, 'fd-pair');
    const named = a => a[0].toUpperCase() + a.slice(1);
    select(alignment, 'Alignment',
      [['', inherit === 'Default' ? 'Default' : inherit + ': ' + named(defaults.align || 'left')],
        ...['left', 'center', 'right', 'justify'].map(a => [a, named(a)])],
      props.align, (value) => {
        if (value) props.align = value;
        else delete props.align;
      }, 'align');
    const values = new Set([...spacing, ...(props.lineHeight ? [props.lineHeight] : [])]);
    select(alignment, 'Line spacing', [['', inherit === 'Default' || !defaults.lineHeight ? inherit : empty('lineHeight')],
      ...Array.from(values).sort((a,b) => a-b).map(v => [v,v])],
      props.lineHeight, (value) => {
        if (value) props.lineHeight = Number(value);
        else delete props.lineHeight;
      }, 'lineHeight');
    const space = row(layout, 'fd-pair');
    number(space, 'Space before (em)', 'spaceBeforeEm');
    number(space, 'Space after (em)', 'spaceAfterEm');
    const indents = row(layout, 'fd-triple');
    number(indents, 'Left indent (em)', 'indentEm');
    number(indents, 'Right indent (em)', 'rightIndentEm');
    number(indents, 'First line (em)', 'firstLineEm', -1000);
  }
  const colorGroup = group(form, 'Colors');
  const colors = styleColors(props, inherit === 'Default' ? defaults : {}, para, inherit === 'Default' ? null : inherit,
    following ? FROM_PARAGRAPH : null);
  colorGroup.append(colors);
  return colors;
}
export function openStylesDialog({
  kind = 'paragraph',
  getFonts,
  spacing,
  onCommit,
  loadStylesFile,
  saveStylesFile,
  create,
  select,
}) {
  if (document.getElementById('fd-styles-overlay')) return;
  let working = structuredClone(getManifest()),
    current,
    colors;
  const para = kind === 'paragraph',
    title = para ? 'Paragraph Styles' : 'Character Styles';
  const modal = element('dialog', {
    id: 'fd-styles-overlay',
    class: 'fd-dialog fd-styles',
    'aria-labelledby': 'fd-styles-title',
  });
  const head = element('header', { class: 'fd-styles-head' }),
    heading = element('h2', { id: 'fd-styles-title', text: title });
  const chooser = element('select', { id: 'fd-style-select', 'aria-label': 'Style', autofocus: '' });
  const bar = element('div', { class: 'fd-style-list-actions' }),
    form = element('div', { id: 'fd-style-form' }),
    foot = element('div', { class: 'fd-actions fd-style-actions' });
  const status = element('span', { id: 'fd-styles-io-status', role: 'status' });
  const styles = () => Object.entries(working.styles).filter(([, s]) => s.kind === kind);
  // Keep the native selection and keyboard behavior. The closed control
  // gets a compact copy of the selected option's sample.
  const selected = element('selectedcontent');
  const trigger = element('button', { type: 'button' });
  trigger.append(selected);
  function sample(id) {
    const item = option(id, '');
    const label = element('span', { text: working.styles[id].name });
    label.style.cssText = stylePreviewCSS(id, working);
    item.append(label);
    return item;
  }
  function previewEdit() {
    if (!current) return;
    const css = stylePreviewCSS(current, working);
    for (const label of [chooser.selectedOptions[0]?.firstElementChild, selected.firstElementChild]) {
      if (!label) continue;
      label.style.cssText = css;
      label.textContent = working.styles[current].name;
    }
  }
  form.addEventListener('input', previewEdit);
  form.addEventListener('change', previewEdit);
  function newStyle(props = {}, role = 'paragraph') {
    const id = newId();
    let i = 1;
    const names = new Set(styles().map(([, s]) => s.name));
    const baseName = para ? 'New paragraph style' : 'New character style';
    let name = baseName;
    while (names.has(name)) name = baseName + ' ' + ++i;
    working.styles[id] = { name, kind, role, props };
    // A new character style follows its paragraph until the box is unticked (1.0.0).
    if (!para) working.styles[id].follow = true;
    current = id;
    return id;
  }
  function focusName() {
    const input = form.querySelector('#fd-style-name');
    input.focus();
    input.select();
  }
  const add = button('New', 'fd-style-new', () => {
    newStyle();
    refresh();
    focusName();
  });
  const del = button('Delete', 'fd-style-delete', () => {
    if (!current || current === 'body') return;
    delete working.styles[current];
    for (const role of Object.keys(working.defaults))
      if (working.defaults[role] === current) delete working.defaults[role];
    current = null;
    refresh();
  });
  bar.append(chooser, add, del);
  head.append(heading, bar);
  function fields() {
    form.replaceChildren();
    colors = null;
    if (!current) {
      form.append(element('p', { class: 'fd-style-empty', text: 'Choose New to create your first character style.' }));
      return;
    }
    const s = working.styles[current];
    const defaults = builtInProps(kind);
    const select = choice;
    const identity = row(form, para && current !== 'body' ? 'fd-pair' : '');
    const name = element('input', { id: 'fd-style-name', maxlength: 100, required: '' });
    name.value = s.name;
    name.oninput = () => {
      s.name = name.value;
    };
    field(identity, 'Name', name);
    if (para && current !== 'body') {
      select(identity, 'Paragraph role', Object.entries(roles), s.role, (role) => {
        s.role = role;
        for (const r of Object.keys(working.defaults))
          if (working.defaults[r] === current) delete working.defaults[r];
        fields();
        form.querySelector('[data-field="Paragraph role"]').focus();
      });
      if (s.role !== 'paragraph') {
        const first = styles().find(([, x]) => x.role === s.role)?.[0];
        checkbox(form, 'Default for this role', (working.defaults[s.role] || first) === current, (tick) => {
          const alternate = styles().find(([id, x]) => id !== current && x.role === s.role);
          if (tick.checked || !alternate) {
            working.defaults[s.role] = current;
            tick.checked = true;
          } else working.defaults[s.role] = alternate[0];
        }, 'roleDefault');
      }
    }
    // Inline Code is left as it is: code looks like code in any paragraph.
    const follow = para || s.role === 'inlineCode' ? null : {
      style: s, on: s.follow === true,
      set(on) {
        if (on) s.follow = true;
        else delete s.follow;
        fields();
        form.querySelector('[data-field="follow"]').focus();
      },
    };
    colors = formatFields(form, s.props, defaults, { para, getFonts, spacing, follow });
  }
  function refresh() {
    if (!working.styles[current] || working.styles[current].kind !== kind)
      current = styles()[0]?.[0] || null;
    chooser.replaceChildren(trigger, ...styles().map(([id]) => sample(id)));
    chooser.value = current || '';
    chooser.disabled = !current;
    del.disabled = !current || current === 'body';
    fields();
  }
  function valid() {
    const seen = new Set();
    for (const s of Object.values(working.styles)) {
      const name = s.name.trim(),
        key = s.kind + ' ' + name.toLowerCase();
      if (!name || seen.has(key)) {
        status.textContent = 'Give each style in a group a distinct name.';
        return false;
      }
      seen.add(key);
      s.name = name;
    }
    for (const input of form.querySelectorAll('input')) if (!input.reportValidity()) return false;
    return true;
  }
  chooser.onchange = () => {
    current = chooser.value;
    refresh();
  };
  const close = () => {
    modal.close();
    modal.remove();
  };
  modal.addEventListener('cancel', (e) => {
    e.preventDefault();
    if (!colors?.closePalette()) close();
  });
  const load = button('Load…', 'fd-styles-load', async () => {
    const r = await loadStylesFile?.();
    if (!r || r.canceled) return;
    try {
      const m = JSON.parse(r.content);
      if (!m.styles || typeof m.styles !== 'object' || Array.isArray(m.styles)) throw Error();
      working = normalize(m);
      refresh();
      status.textContent = 'Loaded ' + r.path.split(/[\\/]/).pop();
    } catch {
      status.textContent = 'Invalid style set';
    }
  });
  const save = button('Save As…', 'fd-styles-save', async () => {
    if (!valid()) return;
    const r = await saveStylesFile?.(JSON.stringify(normalize(working), null, 2));
    if (r?.path) status.textContent = 'Saved ' + r.path.split(/[\\/]/).pop();
  });
  const reset = button('Reset to defaults', 'fd-styles-reset', () => {
    working = structuredClone(getBase());
    refresh();
  });
  reset.className = 'fd-reset';
  const ok = button('OK', 'fd-styles-ok', () => {
    if (!valid()) return;
    const before = getManifest();
    setManifest(working);
    applyStyles();
    onCommit?.(before, getManifest());
    close();
    // New Style from Paragraph: the paragraph takes the style it was copied
    // into, unless the style was deleted again before OK.
    if (created && getManifest().styles[created]?.kind === kind) create.apply(created);
  });
  ok.className = 'fd-primary';
  const files = element('div', { class: 'fd-style-buttons' });
  files.append(load, save, reset);
  const confirm = element('div', { class: 'fd-style-buttons' });
  confirm.append(button('Cancel', 'fd-styles-cancel', close), ok);
  foot.append(status, files, confirm);
  const created = create ? newStyle(create.props, create.role) : null;
  // The side panel's Modify… opens on the style it has marked.
  if (!created && select && working.styles[select]?.kind === kind) current = select;
  refresh();
  modal.append(head, form, foot);
  document.body.append(modal);
  modal.showModal();
  if (created) focusName();
}

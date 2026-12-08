// The Control Panel view of the side panel (3.6.0, formerly Styles): every
// common command as a button, so the document can be written with the
// toolbar turned off. The buttons sit in groups under shaded headings that
// open and close: File, Edit, Text, Insert and Paragraph. Text starts with
// wide menus for the font and the size and, under them, the character
// style (3.11.0: it formats words, so it sits with the font; it was in
// Paragraph). Paragraph starts with the paragraph style. Each style menu
// has Modify… and New… beside it (3.10.0; from 3.6.2 these menus had a
// Format group of their own). Dark Mode and Settings are not about the
// file, so they left the File group for the panel's own heading (3.11.0).
// The two chevrons at the right end of a heading move its group up or down
// (3.10.0). Which groups are closed, and their order, are remembered in
// Data/toolbar.json. The buttons wrap to the panel's width. In the panel's
// own words and the README a group is a section and the chevrons are
// carets; in this file the caret is always the cursor in the text.
//
// The buttons are Stilo toolbars, so they show their state (Bold on, the
// alignment in use) and open the same pop-ups as the toolbar (colors, table
// size, special characters) right under the button. A click leaves the
// caret in the text. Each panel toolbar sees the editor through a stand-in
// that hides the link, find, table-handle and image features: those belong
// to the main toolbar alone (one link bubble, one find bar, one set of table
// handles, one Ctrl+K), and the panel's Link and Image buttons ask the main
// toolbar to open them.
import { createToolbar as createStiloToolbar } from 'stilo-editor/ui';
import { MESSAGES } from './toolbar.js';
import { PARAGRAPH_STEPS, paragraphValue, nextStep, stepParagraph } from './paragraph-format.js';

// The panel's toolbars name their commands as the rest of the program does.
const createToolbar = (editor, options) => createStiloToolbar(editor, { ...options, messages: MESSAGES });

export const CONTROL_GROUPS = [
  { id: 'file', label: 'File' },
  { id: 'edit', label: 'Edit' },
  { id: 'text', label: 'Text' },
  { id: 'insert', label: 'Insert' },
  { id: 'paragraph', label: 'Paragraph' },
];
// The groups in a saved order (3.10.0): the known ones, each once, as the
// list has them; any it leaves out follow in the standard order.
export function groupOrder(list) {
  const known = CONTROL_GROUPS.map(group => group.id);
  const given = Array.isArray(list) ? list.filter((id, at) => known.includes(id) && list.indexOf(id) === at) : [];
  return [...given, ...known.filter(id => !given.includes(id))];
}

// Spacing that steps up and down, with the value at the cursor between.
const STEPPERS = [
  { key: 'lineHeight', label: 'Line spacing', icon: 'text_line_spacing' },
  { key: 'spaceBeforeEm', label: 'Space above', icon: 'text_add_space_before' },
  { key: 'spaceAfterEm', label: 'Space below', icon: 'text_add_space_after' },
];

const HIDDEN_COMMANDS = new Set(['setLink', 'setSearch', 'selectRow', 'insertFigure']);
// The editor as a panel toolbar sees it (see the note at the top).
export function panelEditor(editor) {
  const quiet = document.createElement('div');
  const commands = () => new Proxy(editor.commands, {
    has: (target, key) => !HIDDEN_COMMANDS.has(key) && key in target,
    get: (target, key) => HIDDEN_COMMANDS.has(key) ? undefined : target[key],
  });
  const view = new Proxy(editor.view, {
    get(target, key) {
      if (key === 'dom') return quiet;
      const value = Reflect.get(target, key, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
  return new Proxy(editor, {
    get(target, key) {
      if (key === 'commands') return commands();
      if (key === 'view') return view;
      const value = Reflect.get(target, key, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}

const svg = (name, size = 16) => {
  const el = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  el.setAttribute('width', size); el.setAttribute('height', size);
  el.setAttribute('aria-hidden', 'true'); el.setAttribute('focusable', 'false');
  el.innerHTML = `<use href="#fd-icon-${name}" fill="currentColor"/>`;
  return el;
};
function element(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (key === 'text') el.textContent = value;
    else if (key === 'class') el.className = value;
    else el.setAttribute(key, value);
  }
  el.append(...children);
  return el;
}
const number = (value) => String(Math.round(value * 100) / 100);
function shown(key, value) {
  if (value === undefined) return '–';
  if (key === 'lineHeight') return value === null ? 'Normal' : number(value);
  return number(value) + ' em';
}

// options: menus() → { paragraph, character, font: [items] } (Stilo items),
// groups() → { groupId: [items] } (with `program` for the heading's own
// buttons), openDialog(kind, { select, create }),
// openParagraph(), marked(kind), onChange(), onClosed(list), onOrder(list).
export function attachControlPanel(editor, options) {
  const section = document.getElementById('fd-control');
  const panelHeader = section.querySelector(':scope > header');
  const programHost = panelHeader.querySelector('.fd-control-program');
  const body = section.querySelector('.fd-control-groups');
  const proxy = panelEditor(editor);
  let toolbars = [], built = false, stale = true, closed = new Set();
  const steppers = [];

  // Groups and their headings are built once; their menus and buttons on
  // each rebuild. Text and Paragraph each start with a place for wide menus.
  const hosts = new Map(), menus = new Map(), groups = new Map();
  for (const { id, label } of CONTROL_GROUPS) {
    const heading = element('button', { type: 'button', class: 'fd-control-heading', 'aria-expanded': 'true', 'aria-controls': 'fd-control-' + id },
      svg('chevron_down', 12), element('span', { text: label }));
    const host = element('div', { class: 'fd-control-buttons' });
    const content = element('div', { class: 'fd-control-body', id: 'fd-control-' + id });
    if (id === 'text' || id === 'paragraph') {
      menus.set(id, element('div', { class: 'fd-control-menus' }));
      content.append(menus.get(id));
    }
    content.append(host);
    if (id === 'paragraph') content.append(spacing());
    // The shaded bar: the heading, then the chevrons that move the group.
    const bar = element('div', { class: 'fd-control-bar' }, element('h3', {}, heading), movers(label));
    const group = element('section', { class: 'fd-control-group', 'data-group': id }, bar, content);
    body.append(group);
    hosts.set(id, host);
    groups.set(id, group);
    heading.addEventListener('click', () => {
      if (closed.has(id)) closed.delete(id); else closed.add(id);
      paintGroups();
      options.onClosed?.([...closed]);
      if (!closed.has(id)) update();
    });
  }
  function paintGroups() {
    for (const group of body.querySelectorAll('.fd-control-group')) {
      const open = !closed.has(group.dataset.group);
      group.querySelector('.fd-control-heading').setAttribute('aria-expanded', String(open));
      group.querySelector('.fd-control-body').hidden = !open;
    }
  }

  // Move up and Move down (3.10.0): two chevrons, the first turned to point
  // up. One with nowhere to go is grayed out with aria-disabled rather than
  // disabled, because a click on a disabled button takes the caret out of
  // the text.
  function movers(label) {
    const mover = (step, way) => {
      const name = `Move the ${label} section ${way}`;
      return element('button', { type: 'button', 'data-move': String(step), title: name, 'aria-label': name }, svg('chevron_down', 14));
    };
    return element('div', { class: 'fd-control-move' }, mover(-1, 'up'), mover(1, 'down'));
  }
  const order = () => [...body.children].map(group => group.dataset.group);
  function paintMovers() {
    const last = body.children.length - 1;
    [...body.children].forEach((group, at) => {
      group.querySelector('[data-move="-1"]').setAttribute('aria-disabled', String(at === 0));
      group.querySelector('[data-move="1"]').setAttribute('aria-disabled', String(at === last));
    });
  }
  // Up (-1) or down (1) one place. The neighbor is the one lifted out and
  // put back, so the keyboard focus stays on the chevron that was used.
  function move(group, step) {
    const neighbor = step < 0 ? group.previousElementSibling : group.nextElementSibling;
    if (!neighbor) return;
    if (step < 0) group.after(neighbor); else group.before(neighbor);
    paintMovers();
    reveal(group);
    placeOpenPopups();
    options.onOrder?.(order());
  }
  // A moved group stays in view: its heading first, below the panel's own
  // sticky heading, then as much of the rest as fits.
  function reveal(group) {
    const box = group.getBoundingClientRect();
    const upper = panelHeader.getBoundingClientRect().bottom, lower = section.getBoundingClientRect().bottom;
    if (box.top < upper) section.scrollTop -= upper - box.top;
    else if (box.bottom > lower) section.scrollTop += Math.min(box.bottom - lower, box.top - upper);
  }
  // A saved order, or a move made in another window. Only a group that is
  // out of place is lifted, so one move elsewhere moves one group here.
  function setOrder(list) {
    const next = groupOrder(list);
    if (next.join() === order().join()) return;
    next.forEach((id, at) => { if (body.children[at] !== groups.get(id)) body.insertBefore(groups.get(id), body.children[at]); });
    paintMovers();
    placeOpenPopups();
  }
  paintMovers();

  // Line spacing, Space above and Space below, and Paragraph… for exact values.
  function spacing() {
    const box = element('div', { class: 'fd-control-spacing' });
    for (const { key, label, icon } of STEPPERS) {
      const less = element('button', { type: 'button', 'data-step': '-1', title: 'Less ' + label.toLowerCase(), 'aria-label': 'Less ' + label.toLowerCase() }, svg('subtract', 14));
      const more = element('button', { type: 'button', 'data-step': '1', title: 'More ' + label.toLowerCase(), 'aria-label': 'More ' + label.toLowerCase() }, svg('add', 14));
      const value = element('output', { 'aria-live': 'off' });
      const row = element('div', { class: 'fd-stepper', 'data-key': key, role: 'group', 'aria-label': label },
        svg(icon, 16), element('span', { class: 'fd-stepper-label', text: label }), less, value, more);
      steppers.push({ key, row, less, more, value });
      box.append(row);
    }
    const exact = element('button', { type: 'button', class: 'fd-control-text', 'data-paragraph': '' , title: 'Exact spacing, indents and the rest of the paragraph’s formatting' }, 'Paragraph…');
    box.append(element('div', { class: 'fd-control-actions' }, exact));
    box.addEventListener('mousedown', event => { if (event.target.closest('button')) event.preventDefault(); });
    box.addEventListener('click', event => {
      const button = event.target.closest('button');
      if (!button || button.getAttribute('aria-disabled') === 'true') return;
      if (button.hasAttribute('data-paragraph')) { options.openParagraph(); return; }
      const key = button.closest('[data-key]').dataset.key;
      editor.view.focus();
      if (stepParagraph(editor, key, Number(button.dataset.step))) options.onChange?.();
      update();
    });
    return box;
  }
  function paintSteppers() {
    const { state } = editor;
    for (const { key, less, more, value } of steppers) {
      const current = paragraphValue(state, key);
      value.textContent = shown(key, current);
      // Grayed out with aria-disabled, like the chevrons: a click on a
      // disabled button takes the caret out of the text (3.11.0).
      const off = !editor.isEditable || current === undefined;
      less.setAttribute('aria-disabled', String(off || nextStep(key, current, -1) === null));
      more.setAttribute('aria-disabled', String(off || nextStep(key, current, 1) === null));
    }
  }

  // The style rows: a menu, then Modify… and New….
  function styleRow(kind, item) {
    const host = element('div', { class: 'fd-control-menu' });
    // Modify… and New… are small icon buttons on the menu's own row (3.6.1),
    // named in full in their tooltips.
    const name = kind === 'paragraph' ? 'paragraph' : 'character';
    const modifyLabel = `Modify… the ${name} style at the cursor`, newLabel = `New… ${name} style`;
    const modify = element('button', { type: 'button', class: 'fd-control-icon', 'data-modify': kind, title: modifyLabel, 'aria-label': modifyLabel }, svg('edit', 16));
    const create = element('button', { type: 'button', class: 'fd-control-icon', 'data-new': kind, title: newLabel, 'aria-label': newLabel }, svg('add', 16));
    const row = element('div', { class: 'fd-control-row fd-control-style', 'data-kind': kind }, host,
      element('div', { class: 'fd-control-pair' }, modify, create));
    toolbars.push(createToolbar(proxy, { container: host, items: [[item]], sticky: false }));
    return row;
  }

  function build() {
    for (const toolbar of toolbars) toolbar.destroy();
    toolbars = [];
    const parts = options.menus();
    // Text: the font menu and the size box share a row; the character
    // style is under them.
    const fontHost = element('div', { class: 'fd-control-menu' });
    menus.get('text').replaceChildren(element('div', { class: 'fd-control-row fd-control-font' }, fontHost), styleRow('character', parts.character));
    toolbars.push(createToolbar(proxy, { container: fontHost, items: [parts.font], sticky: false }));
    // As on the toolbar: the size field and its list, without the − and + buttons.
    options.setupFontControls?.(fontHost);
    // Paragraph: the paragraph style.
    menus.get('paragraph').replaceChildren(styleRow('paragraph', parts.paragraph));
    const items = options.groups();
    // The panel's heading: Dark Mode and Settings.
    programHost.replaceChildren();
    toolbars.push(createToolbar(proxy, { container: programHost, items: [items.program || []], sticky: false }));
    for (const [id, host] of hosts) {
      host.replaceChildren();
      toolbars.push(createToolbar(proxy, { container: host, items: [items[id] || []], sticky: false }));
    }
    for (const brush of section.querySelectorAll('[data-item="formatPainter"]'))
      brush.addEventListener('dblclick', () => options.keepPainting?.());
    built = true;
    stale = false;
    options.afterBuild?.();
  }

  // A click on a heading, on a chevron or beside one, or on Modify… or New…
  // leaves the caret in the text. So does a click anywhere else in the side
  // panel that is not a field (side-panel.js, 3.11.0).
  body.addEventListener('mousedown', event => {
    if (event.target.closest('.fd-control-bar, .fd-control-pair button')) event.preventDefault();
  });
  body.addEventListener('click', event => {
    const mover = event.target.closest('.fd-control-move button');
    if (mover) {
      if (mover.getAttribute('aria-disabled') !== 'true') move(mover.closest('.fd-control-group'), Number(mover.dataset.move));
      return;
    }
    const button = event.target.closest('[data-modify], [data-new]');
    if (!button) return;
    const kind = button.dataset.modify || button.dataset.new;
    if (button.hasAttribute('data-modify')) options.openDialog(kind, { select: options.marked(kind) });
    else options.openDialog(kind, { create: true });
  });

  // Fixed pop-ups use window coordinates. The lists of the wide menus can
  // scroll, so fit them between the sticky panel heading and the bottom of
  // its view.
  function place(pop) {
    const host = pop.parentElement;
    const anchor = host?.querySelector('[aria-expanded="true"]') || host?.querySelector('.stilo-font-size__input') || host;
    if (!anchor || pop.hidden || !anchor.getClientRects().length) return;
    const a = anchor.getBoundingClientRect();
    const panel = section.getBoundingClientRect();
    // A menu is at least as wide as its button.
    if (pop.matches('.stilo-dropdown__menu') && pop.style.minWidth !== Math.round(a.width) + 'px') pop.style.minWidth = Math.round(a.width) + 'px';
    let top = Math.ceil(a.bottom + 4);
    if (pop.closest('.fd-control-menu')) {
      const upper = Math.ceil(Math.max(0, panel.top, panelHeader.getBoundingClientRect().bottom)) + 4;
      const lower = Math.floor(Math.min(window.innerHeight, panel.bottom)) - 4;
      const above = Math.floor(a.top - 4) - upper;
      const below = lower - top;
      const space = Math.max(0, above, below);
      const visibility = a.bottom <= upper || a.top >= lower || space <= 8 ? 'hidden' : '';
      if (pop.style.visibility !== visibility) pop.style.visibility = visibility;
      if (visibility) return;
      // Measure at the roomier side's limit each time, so a list can grow
      // again after a resize. Prefer below whenever that height fits there.
      if (pop.style.getPropertyValue('--fd-picker-space') !== space + 'px')
        pop.style.setProperty('--fd-picker-space', space + 'px');
      if (pop.offsetHeight > below) top = Math.floor(a.top - 4) - pop.offsetHeight;
    } else if (top + pop.offsetHeight > window.innerHeight - 6) {
      top = Math.max(6, Math.floor(a.top - 4) - pop.offsetHeight);
    }
    const edge = Math.min(window.innerWidth, panel.right) - 6;
    const left = Math.round(Math.max(6, Math.min(a.left, edge - pop.offsetWidth)));
    if (pop.style.left !== left + 'px') pop.style.left = left + 'px';
    if (pop.style.top !== top + 'px') pop.style.top = top + 'px';
  }
  new MutationObserver(records => {
    const pops = new Set();
    for (const record of records) {
      const target = record.target;
      if (target.classList?.contains('stilo-popover')) pops.add(target);
      for (const node of record.addedNodes) if (node.classList?.contains('stilo-popover')) pops.add(node);
    }
    for (const pop of pops) place(pop);
  }).observe(section, { subtree: true, childList: true, attributes: true, attributeFilter: ['style', 'hidden'] });
  function placeOpenPickers() {
    for (const pop of body.querySelectorAll('.fd-control-menu .stilo-popover:not([hidden])')) place(pop);
  }
  // A pop-up left open (a chevron can be used from the keyboard) follows
  // its button when the groups change places.
  function placeOpenPopups() {
    for (const pop of body.querySelectorAll('.stilo-popover:not([hidden])')) place(pop);
  }
  const pickerBounds = new ResizeObserver(placeOpenPickers);
  pickerBounds.observe(section);
  pickerBounds.observe(panelHeader);
  section.addEventListener('scroll', placeOpenPickers, { passive: true });

  let frame = 0;
  function update() {
    if (section.hidden || !built) return;
    for (const toolbar of toolbars) toolbar.update();
    if (!closed.has('paragraph')) paintSteppers();
  }
  editor.on('transaction', () => {
    if (section.hidden || frame) return;
    frame = requestAnimationFrame(() => { frame = 0; paintSteppers(); });
  });
  // Light or Dark Mode changed: the button shows it.
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', update);

  return {
    isEmpty: () => false,
    shown() { if (stale) build(); paintGroups(); update(); },
    hidden() {},
    // Styles or fonts changed: the menus are rebuilt now, or when next shown.
    refresh() { stale = true; if (!section.hidden) { build(); update(); } },
    update,
    setClosed(list) { closed = new Set((Array.isArray(list) ? list : []).filter(id => groups.has(id))); paintGroups(); },
    get closed() { return [...closed]; },
    // The groups from top to bottom.
    setOrder,
    get order() { return order(); },
  };
}

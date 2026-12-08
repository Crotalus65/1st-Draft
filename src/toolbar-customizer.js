// Styles → Customize Toolbar… (3.7.0). The commands that are not on the
// toolbar sit on the left in the Control Panel's groups; the toolbar, in
// order and with its separators, on the right. Every change shows on the
// toolbar at once; Cancel puts the old toolbar back.
import { COMMAND_GROUPS, DEFAULT_TOOLBAR, SEPARATOR, describe, normalizeLayout, toolbarFile, readToolbarFile } from './commands.js';

function element(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (key === 'text') el.textContent = value;
    else el.setAttribute(key, value);
  }
  el.append(...children);
  return el;
}
const SVG = 'http://www.w3.org/2000/svg';
function glyph(name) {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('width', '20'); svg.setAttribute('height', '20');
  svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('focusable', 'false');
  const use = document.createElementNS(SVG, 'use');
  use.setAttribute('href', '#fd-icon-' + name); use.setAttribute('fill', 'currentColor');
  svg.append(use);
  return svg;
}
// What a command looks like on the toolbar: its icon, its icon with a ▾,
// or a small menu box for Style, Font and Font size.
function picture(command) {
  const box = element('span', { class: 'fd-cz-picture', 'aria-hidden': 'true' });
  if (command.kind === 'menu') box.append(element('span', { class: 'fd-cz-menu' }, element('span', { class: 'fd-chevron' })));
  else {
    box.append(glyph(command.glyph));
    if (command.kind === 'iconMenu') box.append(element('span', { class: 'fd-cz-drop', text: '▾' }));
  }
  return box;
}
const fileName = name => String(name || '').split(/[\\/]/).pop();

export function openToolbarCustomizer({ layout, preview, commit, loadFile, saveFile, reveal }) {
  if (document.getElementById('fd-toolbar-customizer')) return;
  const original = normalizeLayout(layout);
  let working = [...original];
  // The row chosen in each list: a command id on the left, a position on
  // the right (separators have no id of their own).
  let pick = null, place = -1;
  const unreveal = reveal?.();

  const modal = element('dialog', { id: 'fd-toolbar-customizer', class: 'fd-dialog fd-customizer', 'aria-labelledby': 'fd-cz-title' });
  const head = element('header', { class: 'fd-styles-head' },
    element('h2', { id: 'fd-cz-title', text: 'Customize Toolbar' }),
    element('p', { class: 'fd-cz-hint', text: 'Choose a command and move it across with the arrows, or double-click it. Changes show on the toolbar as you make them.' }));
  const available = element('div', { class: 'fd-cz-list', id: 'fd-cz-available', role: 'listbox', tabindex: '0', 'aria-labelledby': 'fd-cz-available-label' });
  const chosen = element('div', { class: 'fd-cz-list', id: 'fd-cz-toolbar', role: 'listbox', tabindex: '0', 'aria-labelledby': 'fd-cz-toolbar-label' });
  const count = element('div', { class: 'fd-cz-count', id: 'fd-cz-count' });
  const mover = (text, label, id, run) => {
    const b = element('button', { type: 'button', id, title: label, 'aria-label': label, text });
    b.addEventListener('click', run);
    return b;
  };
  const addButton = mover('→', 'Add to the toolbar', 'fd-cz-add', () => add());
  const removeButton = mover('←', 'Remove from the toolbar', 'fd-cz-remove', () => remove());
  const upButton = mover('↑', 'Move up', 'fd-cz-up', () => move(-1));
  const downButton = mover('↓', 'Move down', 'fd-cz-down', () => move(1));
  const separatorButton = element('button', { type: 'button', id: 'fd-cz-separator', text: 'Add separator' });
  separatorButton.addEventListener('click', () => addSeparator());
  const middle = element('div', { class: 'fd-cz-arrows' }, addButton, removeButton, upButton, downButton);
  const body = element('div', { class: 'fd-cz-body' },
    element('div', { class: 'fd-cz-column' }, element('div', { class: 'fd-cz-label', id: 'fd-cz-available-label', text: 'Available commands' }), available, count),
    middle,
    element('div', { class: 'fd-cz-column' }, element('div', { class: 'fd-cz-label', id: 'fd-cz-toolbar-label', text: 'Toolbar' }), chosen, separatorButton));
  const status = element('span', { id: 'fd-cz-status', role: 'status' });

  const onToolbar = () => new Set(working.filter(id => id !== SEPARATOR));
  // A separator at either end or beside another is not drawn.
  function idle(index) {
    if (working[index] !== SEPARATOR) return false;
    const prior = working.slice(0, index), command = id => id !== SEPARATOR;
    return !prior.some(command) || !working.slice(index + 1).some(command) || prior[prior.length - 1] === SEPARATOR;
  }
  function row(command, key, extra = {}) {
    const option = element('div', { class: 'fd-cz-row', role: 'option', id: key, 'aria-selected': 'false', ...extra });
    if (command) option.append(picture(command), element('span', { class: 'fd-cz-name', text: command.label }));
    return option;
  }
  function render() {
    const used = onToolbar();
    available.replaceChildren();
    const free = [];
    for (const group of COMMAND_GROUPS) {
      const commands = group.commands.filter(command => !used.has(command.id));
      if (!commands.length) continue;
      const box = element('div', { role: 'group', 'aria-labelledby': 'fd-cz-group-' + group.id },
        element('div', { class: 'fd-cz-group', id: 'fd-cz-group-' + group.id, 'aria-hidden': 'true', text: group.label }));
      for (const command of commands) {
        const option = row(command, 'fd-cz-a-' + command.id, { 'data-id': command.id });
        box.append(option);
        free.push(command.id);
      }
      available.append(box);
    }
    if (!free.length) available.append(element('p', { class: 'fd-cz-empty', text: 'Every command is on the toolbar.' }));
    count.textContent = free.length === 1 ? '1 command not on the toolbar' : free.length + ' commands not on the toolbar';
    if (!free.includes(pick)) pick = null;

    chosen.replaceChildren();
    working.forEach((id, index) => {
      const option = id === SEPARATOR
        ? row(null, 'fd-cz-t-' + index, { 'data-index': index, class: 'fd-cz-row fd-cz-separator', 'aria-label': 'Separator' })
        : row(describe(id), 'fd-cz-t-' + index, { 'data-index': index, 'data-id': id });
      if (id === SEPARATOR) {
        option.append(element('span', { class: 'fd-cz-line', 'aria-hidden': 'true' }));
        if (idle(index)) { option.classList.add('fd-cz-idle'); option.title = 'Not shown: a separator needs commands on both sides.'; }
      }
      chosen.append(option);
    });
    if (!working.length) chosen.append(element('p', { class: 'fd-cz-empty', text: 'The toolbar is empty. Find, Link and Image still work from the Control Panel.' }));
    if (place >= working.length) place = working.length - 1;
    mark();
  }
  // Show the chosen rows without rebuilding the lists, so a double-click
  // lands on the row it started on.
  function mark() {
    for (const option of available.querySelectorAll('[data-id]')) option.setAttribute('aria-selected', String(option.dataset.id === pick));
    for (const option of chosen.querySelectorAll('[data-index]')) option.setAttribute('aria-selected', String(Number(option.dataset.index) === place));
    available.setAttribute('aria-activedescendant', pick ? 'fd-cz-a-' + pick : '');
    chosen.setAttribute('aria-activedescendant', place >= 0 ? 'fd-cz-t-' + place : '');
    chosen.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
    available.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });

    addButton.disabled = !pick;
    removeButton.disabled = place < 0;
    upButton.disabled = place <= 0;
    downButton.disabled = place < 0 || place >= working.length - 1;
    reset.disabled = JSON.stringify(normalizeLayout(working)) === JSON.stringify(DEFAULT_TOOLBAR);
  }
  function changed() {
    status.textContent = '';
    render();
    preview(working);
    fit();
  }
  // Beside the toolbar rather than over it, so the preview can be seen.
  function fit() {
    const bar = document.getElementById('toolbar')?.getBoundingClientRect();
    if (!bar?.height) { modal.style.margin = ''; modal.style.maxHeight = ''; return; }
    const below = innerHeight - bar.bottom, above = bar.top;
    if (below >= above) {
      modal.style.margin = `${Math.round(bar.bottom + 8)}px auto auto`;
      modal.style.maxHeight = `${Math.round(below - 16)}px`;
    } else {
      modal.style.margin = `auto auto ${Math.round(innerHeight - bar.top + 8)}px`;
      modal.style.maxHeight = `${Math.round(above - 16)}px`;
    }
  }
  addEventListener('resize', fit);
  function add() {
    if (!pick) return;
    const free = [...available.querySelectorAll('[data-id]')].map(option => option.dataset.id);
    const next = free[free.indexOf(pick) + 1] || free[free.indexOf(pick) - 1] || null;
    place = place < 0 ? working.length : place + 1;
    working.splice(place, 0, pick);
    pick = next;
    changed();
  }
  function remove() {
    if (place < 0) return;
    const [id] = working.splice(place, 1);
    if (id !== SEPARATOR) pick = id;
    if (place >= working.length) place = working.length - 1;
    changed();
  }
  function move(step) {
    const to = place + step;
    if (place < 0 || to < 0 || to >= working.length) return;
    [working[place], working[to]] = [working[to], working[place]];
    place = to;
    changed();
  }
  function addSeparator() {
    place = place < 0 ? working.length : place + 1;
    working.splice(place, 0, SEPARATOR);
    changed();
  }

  available.addEventListener('mousedown', event => {
    const option = event.target.closest('[data-id]');
    if (!option) return;
    pick = option.dataset.id;
    mark();
  });
  available.addEventListener('dblclick', event => { if (event.target.closest('[data-id]')) add(); });
  chosen.addEventListener('mousedown', event => {
    const option = event.target.closest('[data-index]');
    if (!option) return;
    place = Number(option.dataset.index);
    mark();
  });
  chosen.addEventListener('dblclick', event => { if (event.target.closest('[data-index]')) remove(); });
  available.addEventListener('keydown', event => {
    const free = [...available.querySelectorAll('[data-id]')].map(option => option.dataset.id);
    const at = free.indexOf(pick);
    const go = index => { if (free.length) { pick = free[Math.max(0, Math.min(free.length - 1, index))]; mark(); } };
    if (event.key === 'ArrowDown') go(at + 1);
    else if (event.key === 'ArrowUp') go(at < 0 ? free.length - 1 : at - 1);
    else if (event.key === 'Home') go(0);
    else if (event.key === 'End') go(free.length - 1);
    else if (event.key === 'Enter' || event.key === 'ArrowRight') add();
    else return;
    event.preventDefault();
  });
  chosen.addEventListener('keydown', event => {
    const go = index => { if (working.length) { place = Math.max(0, Math.min(working.length - 1, index)); mark(); } };
    if (event.key === 'ArrowDown' && (event.ctrlKey || event.altKey)) move(1);
    else if (event.key === 'ArrowUp' && (event.ctrlKey || event.altKey)) move(-1);
    else if (event.key === 'ArrowDown') go(place + 1);
    else if (event.key === 'ArrowUp') go(place < 0 ? working.length - 1 : place - 1);
    else if (event.key === 'Home') go(0);
    else if (event.key === 'End') go(working.length - 1);
    else if (event.key === 'Delete' || event.key === 'Enter' || event.key === 'ArrowLeft') remove();
    else return;
    event.preventDefault();
  });
  // A list takes the first row when it gets focus with nothing chosen.
  available.addEventListener('focus', () => { if (!pick) { pick = available.querySelector('[data-id]')?.dataset.id || null; mark(); } });
  chosen.addEventListener('focus', () => { if (place < 0 && working.length) { place = 0; mark(); } });

  const button = (text, id, run, className) => {
    const b = element('button', { type: 'button', id, text });
    if (className) b.className = className;
    b.addEventListener('click', run);
    return b;
  };
  const load = button('Load…', 'fd-cz-load', async () => {
    const reply = await loadFile?.();
    if (!reply || reply.canceled || !modal.isConnected) return;
    if (reply.error) { status.textContent = reply.error; return; }
    try {
      const { items, skipped } = readToolbarFile(reply.content);
      working = items; place = -1; pick = null;
      changed();
      status.textContent = 'Loaded ' + fileName(reply.name) + '.'
        + (skipped ? ` ${skipped} ${skipped === 1 ? 'command this version does not know was' : 'commands this version does not know were'} left out.` : '');
    } catch (error) { status.textContent = error.message; }
  });
  const save = button('Save As…', 'fd-cz-save', async () => {
    const reply = await saveFile?.(toolbarFile(working));
    if (!modal.isConnected || !reply || reply.canceled) return;
    status.textContent = reply.error || 'Saved ' + fileName(reply.name) + '.';
  });
  const reset = button('Reset to defaults', 'fd-cz-reset', () => {
    working = [...DEFAULT_TOOLBAR]; place = -1; pick = null;
    changed();
    status.textContent = 'The standard toolbar is back. Choose OK to keep it.';
  }, 'fd-reset');

  let closed = false;
  function close(keep) {
    if (closed) return;
    closed = true;
    if (keep) commit(normalizeLayout(working));
    else preview(original);
    removeEventListener('resize', fit);
    modal.close();
    modal.remove();
    unreveal?.();
  }
  modal.addEventListener('cancel', event => { event.preventDefault(); close(false); });
  const ok = button('OK', 'fd-cz-ok', () => close(true), 'fd-primary');
  const files = element('div', { class: 'fd-style-buttons' }, load, save, reset);
  const confirm = element('div', { class: 'fd-style-buttons' }, button('Cancel', 'fd-cz-cancel', () => close(false)), ok);
  const foot = element('div', { class: 'fd-actions fd-style-actions' }, status, files, confirm);
  modal.append(head, body, foot);
  document.body.append(modal);
  render();
  modal.showModal();
  fit();
  available.focus();
  return modal;
}

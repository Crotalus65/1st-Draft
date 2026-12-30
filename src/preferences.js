import catalog from '../shared/theme.js';
import { showToolbar, setToolbarSize } from './toolbar.js';
import { wireTabs } from './tabs.js';
import { normalizeIgnoredWord } from './ignored-spelling.js';
import { restartsEverywhere } from './section-break.js';

const { groups, cleanColor, defaultTheme } = catalog;

function message(dialog, text = '', error = false) {
  const status = dialog.querySelector('.fd-pref-status');
  status.textContent = text;
  status.toggleAttribute('data-error', error);
}

// Preview toolbar changes locally. A second window may change the saved
// layout meanwhile, so keep only explicitly edited options in the draft.
function toolbarOptions(settings, bridge) {
  const options = settings.querySelector('.fd-toolbar-options');
  const saved = { visible: true, place: 'top', alignment: 'left', iconSize: 'default' };
  let draft = {};
  function values() {
    return {
      toolbarLocation: saved.visible ? saved.place : 'off',
      toolbarAlignment: saved.alignment,
      iconSize: saved.iconSize,
    };
  }
  function sync() {
    const current = { ...values(), ...draft };
    for (const input of options.querySelectorAll('input')) input.checked = current[input.name] === input.value;
  }
  function patch() {
    const next = {};
    if (draft.toolbarLocation) {
      next.visible = draft.toolbarLocation !== 'off';
      if (next.visible) next.place = draft.toolbarLocation;
    }
    if (draft.toolbarAlignment) next.alignment = draft.toolbarAlignment;
    if (draft.iconSize) next.iconSize = draft.iconSize;
    return next;
  }
  function render() {
    const { visible, place, alignment, iconSize } = { ...saved, ...patch() };
    showToolbar(visible, place, alignment);
    setToolbarSize(iconSize);
  }
  function receive(layout) {
    Object.assign(saved, layout);
    if (settings.open) sync();
    render();
  }
  bridge.onToolbarLayout?.(receive);
  options.addEventListener('change', ({ target }) => {
    const { name, value } = target;
    if (value === values()[name]) delete draft[name];
    else draft[name] = value;
    render();
  });
  settings.addEventListener('close', () => {
    draft = {};
    render();
  });
  async function commit() {
    if (Object.keys(draft).length) receive(await bridge.setToolbarLayout(patch()));
  }
  return { sync, commit, receive };
}

// Only the active document window previews a draft palette. OK broadcasts
// the committed theme to every window. Cancel and Escape undo the preview.
// `onSettings` hears the settings at startup and whenever they change, in
// this window or another.
export function preferencesUI(bridge, refreshFonts, editor, changeNumbering, onSettings = () => {}) {
  const settings = document.getElementById('fd-settings');
  const themeDialog = document.getElementById('fd-theme-editor');
  const list = themeDialog.querySelector('.fd-theme-rows');
  const group = themeDialog.querySelector('select');
  const search = themeDialog.querySelector('input[type=search]');
  const paletteSheet = new CSSStyleSheet({media: 'screen'});
  document.adoptedStyleSheets.push(paletteSheet);
  const root = document.documentElement;
  let saved = { theme: defaultTheme(), settings: {fontSource: 'portable', startup: 'restore'} };
  let draft, baseline, settingsAtOpen, mode;
  let pending = false;
  let lastCaption = '';
  const menuPreview = themeDialog.querySelector('.fd-menu-preview');

  function paint(theme) {
    const { light, dark } = theme.palettes;
    const vars = Object.keys(light).map(key => '--fd-c-' + key + ':light-dark(' + light[key] + ',' + dark[key] + ')');
    paletteSheet.replaceSync(':root{' + vars.join(';') + '}');
    const palette = theme.palettes[root.dataset.previewMode];
    const caption = palette && Object.fromEntries(['surround','title-bar','title-symbol','title-inactive','title-inactive-symbol']
      .map(key => [key,palette[key]]));
    const signature = JSON.stringify(caption || null);
    if (signature !== lastCaption) { lastCaption = signature; void bridge.previewCaption?.(caption || null); }
  }
  // Settings → Side panel text: size and typeface, in every window.
  function panelText(values) {
    root.dataset.panelText = values?.panelText === 'larger' ? 'larger' : 'small';
    root.dataset.panelFont = values?.panelFont === 'serif' ? 'serif' : 'sans';
  }
  function receive(state, updateFonts = true) {
    const changed = state.settings.fontSource !== saved.settings.fontSource;
    saved = state;
    panelText(saved.settings);
    onSettings(saved.settings);
    if (!themeDialog.open) paint(saved.theme);
    if (changed && updateFonts) void refreshFonts();
  }
  paint(saved.theme);
  panelText(saved.settings);
  bridge.onPreferences?.(receive);

  // Settings has four pages (3.11.0; it was one list about two and a half
  // screens long): General, Appearance, Files and Spelling. It opens on the
  // page it was last left on.
  const pages = wireTabs(settings);
  const toolbar = toolbarOptions(settings, bridge);
  const preferenceRadios = settings.querySelectorAll('input[type=radio]:not([name=styleSource],.fd-toolbar-options input)');
  const pathLabel = settings.querySelector('[data-style-file]');
  const defaultStyle = settings.querySelector('[name=styleSource][value=default]');
  const fileStyle = settings.querySelector('[name=styleSource][value=file]');
  const ignoredBox = settings.querySelector('[name=ignoredWords]');
  let chosenPath;
  function displayPath() {
    pathLabel.textContent = chosenPath || 'No file selected';
    pathLabel.title = chosenPath || '';
  }
  async function chooseFile() {
    const reply = await bridge.chooseStartupStyles();
    if (!settings.open) return;
    if (reply?.error) message(settings,reply.error,true);
    if (reply?.file) { chosenPath=reply.file; fileStyle.checked=true; message(settings); }
    if (!chosenPath) defaultStyle.checked=true;
    displayPath();
  }
  settings.querySelector('[data-choose-style]').onclick = chooseFile;
  const snapshotOn = settings.querySelector('[name=snapshots]');
  const importNotice = settings.querySelector('[name=importNotice]');
  const removePrintPageNumbers = settings.querySelector('[name=removePrintPageNumbers]');
  const snapshotNumbers = [...settings.querySelectorAll('.fd-snapshots input[type=number]')];
  function showSnapshotState() { for (const input of snapshotNumbers) input.disabled = !snapshotOn.checked; }
  snapshotOn.onchange = showSnapshotState;
  fileStyle.onchange = () => { if (!chosenPath) void chooseFile(); };
  // The ignored words, one on a line, in alphabetical order.
  const alphabetical = words => [...words].sort((x, y) => x.localeCompare(y, undefined, { sensitivity: 'base' }) || x.localeCompare(y));
  const typedWords = () => [...new Set(ignoredBox.value.split(/\r?\n/).map(normalizeIgnoredWord).filter(word => word && !/\s/.test(word)))];
  function showSettings() {
    settingsAtOpen = {...saved.settings};
    chosenPath = settingsAtOpen.startupStyles || '';
    for (const input of preferenceRadios) input.checked = saved.settings[input.name] === input.value;
    toolbar.sync();
    snapshotOn.checked = saved.settings.snapshots !== false;
    importNotice.checked = saved.settings.importNotice !== false;
    removePrintPageNumbers.checked = saved.settings.removePrintPageNumbers === true;
    for (const input of snapshotNumbers) input.value = saved.settings[input.name] ?? input.defaultValue;
    showSnapshotState();
    (chosenPath ? fileStyle : defaultStyle).checked=true;
    displayPath();
    ignoredBox.value = alphabetical(saved.settings.ignoredWords || []).join('\n');
    settingsAtOpen.ignoredText = ignoredBox.value;
    message(settings);
    settings.showModal();
  }
  // A mistake is shown on its own page, with the field ready to correct.
  function refuse(field, text) {
    pages.reveal(field);
    field.focus();
    return message(settings, text, true);
  }
  settings.querySelector('[data-cancel]').onclick = () => settings.close();
  settings.querySelector('[data-apply]').onclick = async () => {
    const patch = {};
    for (const input of preferenceRadios)
      if (input.checked && input.value !== settingsAtOpen[input.name]) patch[input.name] = input.value;
    if (snapshotOn.checked !== (settingsAtOpen.snapshots !== false)) patch.snapshots = snapshotOn.checked;
    if (importNotice.checked !== (settingsAtOpen.importNotice !== false)) patch.importNotice = importNotice.checked;
    if (removePrintPageNumbers.checked !== (settingsAtOpen.removePrintPageNumbers === true))
      patch.removePrintPageNumbers = removePrintPageNumbers.checked;
    for (const input of snapshotNumbers) {
      const value = Number(input.value);
      if (!Number.isInteger(value) || value < 1 || value > 99)
        return refuse(input, 'Enter a whole number of snapshot hours and days from 1 to 99.');
      if (value !== settingsAtOpen[input.name]) patch[input.name] = value;
    }
    const styleFile = fileStyle.checked ? chosenPath : null;
    if (fileStyle.checked && !chosenPath) return refuse(fileStyle, 'Choose a style file or select Default.');
    if (styleFile !== (settingsAtOpen.startupStyles || null)) patch.startupStyles=styleFile;
    if (ignoredBox.value !== settingsAtOpen.ignoredText) {
      // Two words on one line would be dropped without a word of warning.
      if (ignoredBox.value.split(/\r?\n/).some(line => /\S\s+\S/.test(line)))
        return refuse(ignoredBox, 'Put each ignored word on a line of its own.');
      patch.ignoredWords = typedWords();
    }
    const reply = await bridge.saveSettings(patch);
    if (reply.error) return message(settings, reply.error, true);
    receive(reply);
    await toolbar.commit();
    settings.close();
  };

  // Notes → Note Numbering… (3.11.0). The numbering belongs to the document
  // in the window, so it left Settings, where everything else is for the
  // whole program. As before, a change also becomes the numbering of new
  // documents.
  const numbering = document.getElementById('fd-note-numbering');
  const numberSelects = [...numbering.querySelectorAll('select[name]')];
  const restartBoxes = [...numbering.querySelectorAll('input[name]')];
  let initialFormats = {}, initialRestarts = {};
  function showNumbering() {
    initialFormats = {};
    initialRestarts = {};
    for (const box of restartBoxes) {
      const on = initialRestarts[box.name] = restartsEverywhere(editor.state.doc, box.name.replace('Restart',''));
      box.checked = on === true;
      box.indeterminate = on === null;
    }
    numbering.querySelector('[data-some]').hidden = !restartBoxes.some(box => box.indeterminate);
    for (const select of numberSelects) {
      select.querySelector('[data-imported]')?.remove();
      const kind=select.name.replace('Format','');
      const fmt=editor.state.doc.attrs.noteSettings?.[kind]?.['style:num-format'] || '1';
      if (!['1','a','i'].includes(fmt)) {
        const option=new Option('Current document ('+fmt+')',fmt);
        option.dataset.imported=''; select.add(option);
      }
      select.value=initialFormats[select.name]=fmt;
    }
    message(numbering);
    numbering.showModal();
    numberSelects[0].focus();
  }
  numbering.querySelector('[data-cancel]').onclick = () => numbering.close();
  numbering.querySelector('[data-apply]').onclick = async () => {
    const patch = {}, formats = {}, again = {};
    for (const select of numberSelects) if (select.value !== initialFormats[select.name]) {
      patch[select.name]=select.value;
      formats[select.name.replace('Format','')]=select.value;
    }
    for (const box of restartBoxes) if (!box.indeterminate && box.checked !== initialRestarts[box.name])
      patch[box.name] = again[box.name.replace('Restart','')] = box.checked;
    if (Object.keys(patch).length) {
      const reply = await bridge.saveSettings(patch);
      if (reply.error) return message(numbering, reply.error, true);
      receive(reply);
      changeNumbering(formats, again);
    }
    numbering.close();
  };
  numbering.addEventListener('close', () => { if (!document.querySelector('dialog:modal')) editor.focus(); });

  for (const name of Object.keys(groups)) group.add(new Option(name));
  function rowFor([key,label]) {
    const row = document.createElement('div');
    row.className = 'fd-theme-row';
    const name = document.createElement('label');
    name.textContent = label;
    const picker = document.createElement('input');
    picker.type = 'color';
    picker.id = 'fd-pick-' + key;
    name.htmlFor = picker.id;
    const field = document.createElement('input');
    field.type = 'text'; field.spellcheck = false; field.maxLength = 9;
    field.setAttribute('aria-label', label + ' hex color');
    field.title = 'Hex color, optionally followed by two opacity digits';
    field.dataset.key = key;
    const opacityLabel = document.createElement('label');
    opacityLabel.className = 'fd-opacity';
    const opacity = document.createElement('input');
    opacity.type = 'number'; opacity.min = '0'; opacity.max = '100'; opacity.step = '1';
    opacity.setAttribute('aria-label', label + ' opacity percent');
    opacity.title = 'Opacity, from 0% to 100%';
    opacityLabel.append(opacity, '%');
    const percent = value => Math.round(parseInt(value.slice(7) || 'ff', 16) * 100 / 255);
    function set(value) {
      draft.palettes[mode][key] = value;
      picker.value = value.slice(0, 7);
      opacity.value = percent(value);
      opacity.removeAttribute('aria-invalid');
      field.removeAttribute('aria-invalid');
      message(themeDialog);
      paint(draft);
    }
    field.value = draft.palettes[mode][key];
    picker.value = field.value.slice(0, 7);
    opacity.value = percent(field.value);
    opacity.oninput = () => {
      if (opacity.value === '' || !opacity.validity.valid) {
        opacity.setAttribute('aria-invalid', 'true');
        return message(themeDialog, 'Enter an opacity from 0% to 100%.', true);
      }
      const alpha = Math.round(opacity.valueAsNumber * 255 / 100);
      field.value = picker.value + (alpha === 255 ? '' : alpha.toString(16).padStart(2, '0'));
      set(field.value);
    };
    picker.oninput = () => {
      field.value = picker.value + draft.palettes[mode][key].slice(7);
      set(field.value);
    };
    field.oninput = () => {
      const color = cleanColor(field.value.trim());
      if (color) set(color);
      else {
        field.setAttribute('aria-invalid','true');
        message(themeDialog, 'Enter a hex color such as #246348 or #24634880.', true);
      }
    };
    field.onblur = () => { if (!field.hasAttribute('aria-invalid')) field.value = draft.palettes[mode][key]; };
    row.append(name, picker, field, opacityLabel);
    return row;
  }
  function drawRows() {
    const term = search.value.trim().toLocaleLowerCase();
    group.disabled = !!term;
    const previewGroups = ['Title bar','Menu bar','Dropdowns and pickers'];
    menuPreview.hidden = !previewGroups.some(name => term ?
      groups[name].some(row => (name + ' ' + row[1]).toLowerCase().includes(term)) : name === group.value);
    const frag = document.createDocumentFragment();
    for (const [name, rows] of Object.entries(groups)) {
      if (!term && group.value !== name) continue;
      const matches = rows.filter(row => !term || (name + ' ' + row[1]).toLocaleLowerCase().includes(term));
      if (!matches.length) continue;
      if (term) {
        const heading = document.createElement('p');
        heading.className = 'fd-theme-group'; heading.textContent = name; frag.append(heading);
      }
      frag.append(...matches.map(rowFor));
    }
    if (!frag.childNodes.length) {
      const empty = document.createElement('p'); empty.textContent = 'No colors found.'; frag.append(empty);
    }
    list.replaceChildren(frag);
    list.scrollTop = 0;
  }
  function preview(which) {
    mode = which;
    root.dataset.previewMode = which;
    window.dispatchEvent(new Event('fd-preview-mode'));
    for (const tab of themeDialog.querySelectorAll('[data-mode]')) tab.setAttribute('aria-pressed', String(tab.dataset.mode === mode));
    paint(draft);
    drawRows();
  }
  function showTheme() {
    baseline = structuredClone(saved.theme);
    draft = structuredClone(baseline);
    search.value = ''; group.selectedIndex = 0;
    message(themeDialog);
    themeDialog.showModal();
    preview(matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  }
  function valid() {
    const invalid = list.querySelector('[aria-invalid=true]');
    if (invalid) invalid.focus();
    return !invalid;
  }
  function changes() {
    const patch = { light: {}, dark: {} };
    for (const which of ['light','dark']) {
      for (const [key, value] of Object.entries(draft.palettes[which])) {
        if (baseline.palettes[which][key] !== value) patch[which][key] = value;
      }
    }
    return patch;
  }
  function endPreview() {
    delete root.dataset.previewMode;
    paint(saved.theme);
    window.dispatchEvent(new Event('fd-preview-mode'));
  }
  function dismissTheme() {
    endPreview();
    themeDialog.close();
    // Closing a modal can return focus to the manuscript with no DOM caret,
    // or leave focus on the hidden Apply button if the opener was the page.
    const active = document.activeElement;
    if (!document.querySelector('dialog:modal') &&
        (active === editor.view.dom || active === document.body || themeDialog.contains(active))) {
      editor.focus();
    }
  }
  themeDialog.addEventListener('cancel', event => {
    event.preventDefault();
    dismissTheme();
  });
  group.onchange = drawRows;
  search.oninput = drawRows;
  themeDialog.addEventListener('click', async event => {
    const b = event.target.closest('button');
    if (!b || pending) return;
    if (b.hasAttribute('data-cancel')) return dismissTheme();
    if (b.dataset.mode && valid()) return preview(b.dataset.mode);
    if (b.hasAttribute('data-reset')) {
      draft.palettes[mode] = {...catalog.defaults[mode]};
      preview(mode);
      return message(themeDialog, 'Default ' + mode + ' colors restored in preview.');
    }
    if (!valid()) return;
    pending = true;
    try {
      if (b.hasAttribute('data-load')) {
        const reply = await bridge.loadTheme();
        if (reply.error) message(themeDialog, reply.error, true);
        else if (reply.theme) {
          draft = reply.theme; preview(mode);
          message(themeDialog, 'Loaded ' + reply.name + '. Choose OK to use it.');
        }
      } else if (b.hasAttribute('data-save')) {
        const reply = await bridge.saveThemeFile(draft);
        if (reply.error) message(themeDialog, reply.error, true);
        else if (reply.name) message(themeDialog, 'Saved both palettes to ' + reply.name + '.');
      } else if (b.hasAttribute('data-apply')) {
        const reply = await bridge.applyTheme(changes());
        if (reply.error) message(themeDialog, reply.error, true);
        else { receive(reply); dismissTheme(); }
      }
    } finally { pending = false; }
  });
  return { showTheme, showSettings, showNumbering, receiveToolbar: toolbar.receive, get settings() { return saved.settings; }, initialize: async () => {
    if (bridge.getPreferences) receive(await bridge.getPreferences(), false);
  } };
}

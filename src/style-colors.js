import { DEFAULT_PALETTE, en } from 'stilo-editor/ui';

const hexColor = value => {
  const match = /^#?([a-f0-9]{3}|[a-f0-9]{6})$/i.exec(value.trim());
  if (!match) return null;
  const digits = match[1];
  return '#' + (digits.length === 3 ? Array.from(digits, c => c + c).join('') : digits).toLowerCase();
};

// Same preset values and names as the document toolbar. All changes here
// belong to the manager's working copy until the user confirms the dialog.
// `following` names where the text color of a character style that follows
// its paragraph comes from when it has none of its own (1.0.0): there is no
// default color then, and no background means none.
export function styleColors(props, defaults, paragraph, inherit = null, following = null) {
  const LABELS = { color: 'Text color', background: paragraph ? 'Paragraph shading' : 'Text highlighting', borderColor: 'Border color' };
  const section = document.createElement('section');
  section.className = 'fd-style-colors';
  section.setAttribute('aria-label', 'Style colors');
  section.innerHTML = `<div class="fd-color-fields"></div>
    <div id="fd-style-palette" class="fd-palette stilo-color-picker" role="group" hidden>
      <div class="stilo-color-picker__actions">
        <button type="button" class="stilo-color-picker__none">None</button>
        <button type="button" class="stilo-color-picker__default">${inherit || 'Default'}</button>
      </div>
      <div class="stilo-color-picker__grid"></div>
      <div class="stilo-color-picker__custom">
        <input type="color" class="stilo-color-picker__native" aria-label="Choose custom color">
        <input class="stilo-color-picker__value" aria-label="Hex color" placeholder="#rrggbb" spellcheck="false">
        <button type="button" class="stilo-color-picker__apply">Apply</button>
      </div>
    </div>`;
  const fields = section.querySelector('.fd-color-fields');
  const panel = section.querySelector('.fd-palette');
  const grid = panel.querySelector('.stilo-color-picker__grid');
  const native = panel.querySelector('input[type="color"]');
  const hex = panel.querySelector('.stilo-color-picker__value');
  let trigger = null;
  const swatches = DEFAULT_PALETTE.map(({ color, labelKey }) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'stilo-color-picker__swatch';
    button.style.backgroundColor = color;
    button.dataset.color = color;
    button.title = en[labelKey];
    button.setAttribute('aria-label', en[labelKey]);
    button.onclick = () => choose(color);
    grid.append(button);
    return button;
  });

  function paint(button) {
    const key = button.dataset.field;
    const color = props[key];
    const sample = button.querySelector('i');
    sample.style.backgroundColor = color || '';
    sample.classList.toggle('fd-no-color', !color);
    const name = DEFAULT_PALETTE.find(p => p.color === String(color).toLowerCase());
    const value = color ? (name ? en[name.labelKey] : color)
      : following ? (key === 'color' ? following : 'None')
      : props[key] === undefined && inherit ? inherit
      : key === 'color' && props[key] === undefined ? 'Default' : 'None';
    button.querySelector('.fd-color-value').textContent = value;
    button.setAttribute('aria-label', LABELS[key] + ', ' + value);
  }
  function closePalette(restoreFocus = true) {
    if (!trigger) return;
    trigger.setAttribute('aria-expanded', 'false');
    panel.hidden = true;
    if (restoreFocus) trigger.focus();
    trigger = null;
  }
  function choose(value) {
    if (!trigger) return;
    if (value === undefined) delete props[trigger.dataset.field];
    else props[trigger.dataset.field] = value;
    paint(trigger);
    closePalette();
    section.dispatchEvent(new Event('change', { bubbles: true }));
  }
  for (const key of paragraph ? ['color', 'background', 'borderColor'] : ['color', 'background']) {
    const field = document.createElement('div');
    field.className = 'fd-field';
    const label = document.createElement('span');
    label.textContent = LABELS[key];
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'fd-color-trigger';
    button.dataset.field = key;
    button.setAttribute('aria-expanded', 'false');
    button.setAttribute('aria-controls', panel.id);
    button.innerHTML = '<i aria-hidden="true"></i><span class="fd-color-value"></span><span class="fd-chevron" aria-hidden="true"></span>';
    paint(button);
    button.onclick = () => {
      const same = trigger === button;
      closePalette(false);
      if (same) return;
      trigger = button;
      button.setAttribute('aria-expanded', 'true');
      panel.setAttribute('aria-label', LABELS[key] + ' palette');
      if (following) {
        // One way to clear each: the paragraph's text color, or no background.
        panel.querySelector('.stilo-color-picker__none').hidden = key === 'color';
        const usual = panel.querySelector('.stilo-color-picker__default');
        usual.hidden = key !== 'color';
        usual.textContent = following;
      }
      const current = String(props[key] || '').toLowerCase();
      native.value = hexColor(current) || '#000000';
      hex.value = hexColor(current) || '';
      hex.removeAttribute('aria-invalid');
      const selected = swatches.find(b => b.dataset.color === current) || swatches[0];
      for (const swatch of swatches) {
        swatch.tabIndex = swatch === selected ? 0 : -1;
        swatch.setAttribute('aria-pressed', String(swatch.dataset.color === current));
      }
      panel.hidden = false;
      selected.focus({ preventScroll: true });
      panel.scrollIntoView({ block: 'nearest' });
    };
    field.append(label, button);
    fields.append(field);
  }
  grid.addEventListener('keydown', event => {
    const index = swatches.indexOf(event.target);
    const jumps = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 8, ArrowUp: -8, Home: -index, End: swatches.length - 1 - index };
    if (index < 0 || !Object.hasOwn(jumps, event.key)) return;
    event.preventDefault();
    const next = swatches[(index + jumps[event.key] + swatches.length) % swatches.length];
    event.target.tabIndex = -1;
    next.tabIndex = 0;
    next.focus();
  });
  // Listen at the dialog so Escape closes an open palette even after Tab
  // has moved to another field.
  section.closePalette = () => {
    if (!trigger) return false;
    closePalette();
    return true;
  };
  native.oninput = () => { hex.value = native.value; hex.removeAttribute('aria-invalid'); };
  hex.oninput = () => {
    hex.removeAttribute('aria-invalid');
    const value = hexColor(hex.value);
    if (value) native.value = value;
  };
  const apply = () => {
    const value = hexColor(hex.value);
    if (value) choose(value);
    else { hex.setAttribute('aria-invalid', 'true'); hex.focus(); }
  };
  hex.onkeydown = event => { if (event.key === 'Enter') { event.preventDefault(); apply(); } };
  panel.querySelector('.stilo-color-picker__apply').onclick = apply;
  panel.querySelector('.stilo-color-picker__none').onclick = () => choose(null);
  panel.querySelector('.stilo-color-picker__default').onclick = () => choose(defaults[trigger.dataset.field] ?? undefined);
  return section;
}

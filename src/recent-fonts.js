import { fontFamilyDropdown } from 'stilo-editor/ui';

export function fontChoiceMenu(fonts, names, remember) {
  const menu = fontFamilyDropdown(fonts);
  const ids = new Set(['default']);
  // The editor normalizes CSS quoting when it applies a font. Compare the
  // current family name once per selection, as the trigger itself does.
  let lastState, activeName;
  function activeFont(ed) {
    if (ed.state !== lastState) {
      lastState = ed.state;
      activeName = menu.getValueLabel(ed)?.replace(/^["']|["']$/g, '').toLowerCase();
    }
    return activeName;
  }
  // Stilo puts Default first, followed by one option per supplied family.
  for (const [index, option] of menu.options.slice(1).entries()) {
    // Punctuation and non-Latin names can produce identical Stilo IDs.
    if (ids.has(option.id)) option.id = 'fd-font:' + index;
    ids.add(option.id);
    const key = names[index].trim().toLowerCase();
    option.isActive = ed => activeFont(ed) === key;
    option.run = ed => {
      if (ed.commands.setFontFamily(option.fontFamily)) remember(names[index]);
    };
  }
  return menu;
}

export function attachRecentFonts(host, names, getRecent) {
  const trigger = host.querySelector('[data-item="fontFamily"]');
  if (!trigger) return;
  const menu = host.querySelector('.stilo-dropdown__menu[aria-label="Font"]');
  const rows = [...menu.querySelectorAll('[role="menuitemradio"]')];
  // The decorative check mark is already announced through aria-checked.
  for (const row of rows) row.setAttribute('aria-label', row.textContent.trim());
  const byName = new Map(names.map((name, i) => [name.trim().toLowerCase(), rows[i + 1]]));
  const group = document.createElement('div');
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', 'Recent fonts');
  const divider = document.createElement('hr');
  divider.className = 'fd-font-divider';
  let shown = [];

  const enabledRows = () => [...menu.querySelectorAll('[role="menuitemradio"]:not([aria-disabled="true"])')];
  function opened(event) {
    if (menu.hidden || (event.type === 'keydown' && !['ArrowUp', 'ArrowDown'].includes(event.key))) return;
    const recent = getRecent().map(name => byName.get(name)).filter(Boolean);
    if (recent.length !== shown.length || recent.some((row, i) => row !== shown[i])) {
      const focused = document.activeElement;
      group.replaceChildren(...recent);
      const rest = rows.filter(row => !recent.includes(row));
      menu.replaceChildren(...(recent.length ? [group, divider] : []), ...rest);
      shown = recent;
      if (!recent.length && menu.contains(focused)) focused.focus();
    }
    if (!shown.length) return;
    const enabled = enabledRows();
    if (event.key === 'ArrowUp') enabled.at(-1)?.focus();
    else {
      menu.scrollTop = 0;
      enabled[0]?.focus({ preventScroll: true });
    }
  }
  // Reorder on opening so another window cannot move an option under the pointer.
  trigger.addEventListener('click', opened);
  trigger.addEventListener('keydown', opened);

  // Stilo caches the original arrow-key order. Follow the visible order here,
  // leaving selection, Escape, focus restoration and check marks to Stilo.
  menu.addEventListener('keydown', event => {
    if (!shown.length || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    const enabled = enabledRows();
    const index = enabled.indexOf(document.activeElement);
    if (index < 0) return;
    event.preventDefault();
    event.stopPropagation();
    const last = enabled.length - 1;
    const positions = { Home: 0, End: last, ArrowDown: (index + 1) % enabled.length,
      ArrowUp: (index + last) % enabled.length };
    enabled[positions[event.key]].focus();
  }, true);
}

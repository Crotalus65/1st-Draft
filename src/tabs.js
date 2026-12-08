// Tabs in a dialog (3.11.0): a row of buttons under the title, each showing
// one page. Settings and Help use them. The markup is ordinary ARIA tabs: a
// [role=tablist] of [role=tab] buttons, each naming its [role=tabpanel] in
// aria-controls. Left, Right, Home and End move between the tabs.
export function wireTabs(root, onShow = () => {}) {
  const list = root.querySelector('[role="tablist"]');
  const tabs = [...list.querySelectorAll('[role="tab"]')];
  const page = tab => root.querySelector('#' + tab.getAttribute('aria-controls'));
  let current = null;

  function show(name, focus = false) {
    const chosen = tabs.find(tab => tab.dataset.tab === name) || tabs[0];
    for (const tab of tabs) {
      const on = tab === chosen;
      tab.setAttribute('aria-selected', String(on));
      tab.tabIndex = on ? 0 : -1;
      page(tab).hidden = !on;
    }
    if (focus) chosen.focus();
    const changed = current !== chosen.dataset.tab;
    current = chosen.dataset.tab;
    if (changed) onShow(current, page(chosen));
    return current;
  }
  list.addEventListener('click', event => {
    const tab = event.target.closest('[role="tab"]');
    if (tab) show(tab.dataset.tab);
  });
  list.addEventListener('keydown', event => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key) || event.altKey || event.ctrlKey || event.metaKey) return;
    const at = tabs.indexOf(document.activeElement);
    if (at < 0) return;
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1
      : (at + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
    event.preventDefault();
    show(tabs[next].dataset.tab, true);
  });
  // The page that holds an element, shown before the element is focused.
  function reveal(element) {
    const tab = tabs.find(candidate => page(candidate).contains(element));
    if (tab) show(tab.dataset.tab);
  }
  show(tabs[0].dataset.tab);
  return { show, reveal, get current() { return current; }, page: name => page(tabs.find(tab => tab.dataset.tab === name) || tabs[0]) };
}

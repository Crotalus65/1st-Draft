// Shared by the active picker and the main process that orders choices across windows.
function withRecentFont(current, family) {
  const key = typeof family === 'string' ? family.trim().toLowerCase() : '';
  if (!key || current[0] === key) return current;
  return [key, ...current.filter(name => name !== key)].slice(0, 4);
}

module.exports = { withRecentFont };

// Recent files: Data/recent-files.json next to the exe, most recent first,
// at most four, case-insensitive on Windows. On read-only media the list
// still works for the session.
const fs = require('node:fs');
const path = require('node:path');
const { dataDir } = require('./paths.js');

const LIMIT = 4;
let recents = [];

const recentsPath = () => path.join(dataDir(), 'recent-files.json');
const key = f => (process.platform === 'win32' ? f.toLowerCase() : f);

function load() {
  try {
    const parsed = JSON.parse(fs.readFileSync(recentsPath(), 'utf8'));
    recents = Array.isArray(parsed) ? parsed.filter(f => typeof f === 'string').slice(0, LIMIT) : [];
  } catch {
    recents = [];
  }
}

function save() {
  try {
    const target = recentsPath();
    const tmp = `${target}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(recents, null, 2) + '\n', 'utf8');
    fs.renameSync(tmp, target);
  } catch { /* read-only media: recents live only for this session */ }
}

// Returns true when the list changed.
function push(file) {
  if (!file || !path.isAbsolute(file)) return false;
  if (recents[0] === file) return false;
  recents = [file, ...recents.filter(f => key(f) !== key(file))].slice(0, LIMIT);
  save();
  return true;
}

function clear() {
  recents = [];
  save();
}

// A file that is no longer there leaves the list. Returns true when it was
// in it.
function remove(file) {
  const next = recents.filter(f => key(f) !== key(file));
  if (next.length === recents.length) return false;
  recents = next;
  save();
  return true;
}

module.exports = { load, push, clear, remove, list: () => recents };

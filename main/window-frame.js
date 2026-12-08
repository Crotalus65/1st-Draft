// Where a restored window goes (1.0.0). With "Restore the previous session"
// every window comes back at the place and size it had when 1st Draft was
// last exited, and maximized if it was. Until 1.0.0 a restored session
// brought the documents back and opened each window at the opening size.
//
// What is recorded for a window is its frame: its bounds while it is neither
// maximized nor minimized, and whether it was maximized. The session file
// keeps one with each document (main/session-flow.js) and one for the window
// last worked in, used when a session comes back with no document in it.
//
// A frame is used exactly as recorded for as long as the window can still be
// taken hold of: enough of its title strip is on a screen. When it is not (a
// monitor is gone, the resolution dropped, the record is damaged), the window
// is moved, and shrunk if it has to be, to fit the nearest screen. Nothing
// here needs Electron, so the rules can be checked on their own.
const STRIP = 32;   // the height of the title strip, where a window is held to move it
const HOLD = 100;   // this much of the strip's width must be on a screen

// A frame from the session file, or null when it is not one. The file may have
// been written by a build without frames or edited by hand.
function clean(value) {
  if (!value || typeof value !== 'object') return null;
  const numbers = ['x', 'y', 'width', 'height'].map(key => value[key]);
  if (!numbers.every(Number.isFinite)) return null;
  const [x, y, width, height] = numbers.map(Math.round);
  if (width < 1 || height < 1) return null;
  return { x, y, width, height, maximized: value.maximized === true };
}

const shared = (a, b) => ({
  width: Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x),
  height: Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y),
});
const overlap = (a, b) => { const s = shared(a, b); return s.width > 0 && s.height > 0 ? s.width * s.height : 0; };
const within = (value, low, high) => Math.min(Math.max(value, low), Math.max(low, high));

// How far a rectangle's center is from an area (0 inside it).
function distance(rect, area) {
  const x = rect.x + rect.width / 2, y = rect.y + rect.height / 2;
  const dx = Math.max(area.x - x, 0, x - (area.x + area.width));
  const dy = Math.max(area.y - y, 0, y - (area.y + area.height));
  return Math.hypot(dx, dy);
}

// Where to put a window recorded as `value`. `areas` are the work areas of
// the screens connected now, and `minimum` is the smallest size a window may
// have ([width, height]). Returns { bounds, maximized }, or null when there
// is nothing usable and the window should open the ordinary way.
function placement(value, areas, minimum = [0, 0]) {
  const frame = clean(value);
  const screens = (Array.isArray(areas) ? areas : []).map(clean).filter(Boolean);
  if (!frame || !screens.length) return null;
  const [minWidth, minHeight] = minimum;
  const { maximized } = frame;
  let { x, y, width, height } = frame;
  width = Math.max(width, minWidth);
  height = Math.max(height, minHeight);
  const strip = { x, y, width, height: Math.min(STRIP, height) };
  const reachable = screens.some(area => {
    const on = shared(strip, area);
    return on.width >= Math.min(HOLD, strip.width) && on.height >= strip.height / 2;
  });
  if (!reachable) {
    const rect = { x, y, width, height };
    const area = screens.reduce((best, next) => {
      const a = overlap(rect, next), b = overlap(rect, best);
      return a > b || (a === b && distance(rect, next) < distance(rect, best)) ? next : best;
    });
    width = Math.min(width, area.width);
    height = Math.min(height, area.height);
    x = within(x, area.x, area.x + area.width - width);
    y = within(y, area.y, area.y + area.height - height);
  }
  return { bounds: { x, y, width, height }, maximized };
}

module.exports = { clean, placement };

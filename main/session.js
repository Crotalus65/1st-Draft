// The index is small. Each dirty document has its own immutable snapshot.
// Publish the new index before removing a superseded snapshot. A crash can
// leave an unused snapshot, but never an index pointing to a partial write.
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const idPattern = /^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i;

function createSession(directory, writeAtomic) {
  const index = path.join(directory, 'session.json');
  const drafts = path.join(directory, 'Drafts');
  let entries = new Map();
  let active = null;
  let publishedActive = null;
  // Where the window last worked in was (main/window-frame.js). Written with
  // the index, like the active document.
  let frame = null;
  let publishedFrame = null;
  let tail = Promise.resolve();

  async function load() {
    let data;
    try { data = JSON.parse(await fs.readFile(index, 'utf8')); }
    catch (error) { if (error.code === 'ENOENT') return; throw error; }
    if (data.version !== 1 || !Array.isArray(data.documents)) throw Error('Unsupported session file.');
    for (const item of data.documents) {
      if (!item || !idPattern.test(item.id) || (item.snapshot && !idPattern.test(item.snapshot)))
        throw Error('Invalid document in the session file.');
    }
    entries = new Map(data.documents.map(item => [item.id, item]));
    active = publishedActive = data.active ?? null;
    frame = publishedFrame = data.frame && typeof data.frame === 'object' ? data.frame : null;
  }
  function transact(edit) {
    const task = tail.catch(() => {}).then(async () => {
      const next = new Map(entries), created = [];
      async function putDraft(draft) {
        await fs.mkdir(drafts, {recursive:true});
        const id = randomUUID();
        await writeAtomic(path.join(drafts, id + '.json'), draft);
        created.push(id);
        return id;
      }
      try {
        await edit(next, putDraft);
        const selected = next.has(active) ? active : [...next.keys()].at(-1) || null;
        const place = frame;
        if (selected === publishedActive && JSON.stringify(place) === JSON.stringify(publishedFrame) &&
            next.size === entries.size && [...next].every(([id, item]) => entries.get(id) === item)) return;
        const content = {version:1, active:selected, frame:place, documents:[...next.values()]};
        await writeAtomic(index, JSON.stringify(content) + '\n');
        publishedActive = selected;
        publishedFrame = place;
      } catch (error) {
        for (const id of created) await fs.unlink(path.join(drafts,id + '.json')).catch(() => {});
        throw error;
      }
      const old = entries;
      entries = next;
      for (const [id, record] of old) {
        if (record.snapshot && next.get(id)?.snapshot !== record.snapshot)
          await fs.unlink(path.join(drafts, record.snapshot + '.json')).catch(() => {});
      }
    });
    tail = task;
    return task;
  }
  return {
    load,
    list: () => [...entries.values()],
    get active() { return active; },
    focus(id) { active = id; },
    get frame() { return frame; },
    place(value) { frame = value || null; },
    readDraft: id => fs.readFile(path.join(drafts,id + '.json'),'utf8').then(JSON.parse),
    // Returns the size of the draft as written.
    async save(record, draft) {
      const data = draft && Buffer.from(JSON.stringify(draft));
      await transact(async (next, putDraft) => {
        const snapshot = data ? await putDraft(data) : null;
        if (record.path || record.importedFrom || snapshot) next.set(record.id, {...record,snapshot});
        else next.delete(record.id);
      });
      return data ? data.length : 0;
    },
    change(update) { return transact(next => update(next)); },
    // Remove snapshots that no index entry points to (left by a crash or a
    // forced quit). Runs in the write queue, so a snapshot being written
    // now is already listed when it runs.
    sweep() {
      const task = tail.catch(() => {}).then(async () => {
        const names = await fs.readdir(drafts).catch(() => []);
        const used = new Set([...entries.values()].map(item => item.snapshot).filter(Boolean));
        for (const name of names) {
          const match = /^(.+)\.json$/.exec(name);
          if (match && idPattern.test(match[1]) && !used.has(match[1]))
            await fs.unlink(path.join(drafts, name)).catch(() => {});
        }
      });
      tail = task;
      return task;
    },
  };
}
module.exports = { createSession };

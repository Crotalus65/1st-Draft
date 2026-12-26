// Recovery snapshots of unsaved work, written by the main process to Data/Drafts.
import { getManifest } from './styles.js';
import { embeddedFonts } from './document-fonts.js';

// Coalesce typing into document-local recovery snapshots. The upper bound
// also checkpoints during continuous typing. The file on disk changes only
// in the normal Save flow.
// Every recovery copy holds the whole document, pictures included. One of
// more than a megabyte is written less often in proportion, down to once per
// 3 s pause or 10 s of continuous typing.
const PAUSE = 450, LONGEST = 2000, MAX_PAUSE = 3000, MAX_LONGEST = 10000;
// Embedded fonts are large and rarely change, so they are sent only when the
// set changes; the main process reuses the last set it received.
export function createRecovery(editor, bridge, state) {
  let draftTimer, firstChange = 0, draftRevision = 0, writtenRevision = -1, writingDraft, sentFonts = null, megabytes = 1;
  async function flushDraft() {
    clearTimeout(draftTimer);
    firstChange = 0;
    while (writingDraft) await writingDraft;
    if (!state.dirty || !bridge.saveDraft || writtenRevision === draftRevision) return true;
    const revision = draftRevision;
    const {doc, selection} = editor.state;
    const fonts = embeddedFonts();
    const draft = {
      content:doc.toJSON(), styles:getManifest(), fidelity:state.fidelity,
      selection:{from:selection.from,to:selection.to}, scroll:document.getElementById('editor-scroll').scrollTop,
    };
    if (fonts !== sentFonts) draft.fonts = fonts;
    writingDraft = bridge.saveDraft(draft);
    try {
      const reply = await writingDraft;
      if (!reply.error) { writtenRevision = revision; sentFonts = fonts; }
      if (reply.size) megabytes = Math.max(1, reply.size / 1e6);
      return !reply.error;
    } finally { writingDraft = null; }
  }
  function scheduleDraft() {
    if (!bridge.saveDraft) return;
    draftRevision++;
    const now = Date.now();
    if (!firstChange) firstChange = now;
    clearTimeout(draftTimer);
    const pause = Math.min(PAUSE * megabytes, MAX_PAUSE), longest = Math.min(LONGEST * megabytes, MAX_LONGEST);
    draftTimer = setTimeout(() => { void flushDraft(); }, Math.max(0, Math.min(pause, longest - (now - firstChange))));
  }
  return {
    flush: flushDraft,
    schedule: scheduleDraft,
    cancel() { clearTimeout(draftTimer); firstChange = 0; },
    // Changes since startup; a revert is abandoned if this moves.
    revision: () => draftRevision,
  };
}

// Recovery snapshots of unsaved work, written by the main process to Data/Drafts.
import { getManifest } from './styles.js';
import { embeddedFonts } from './document-fonts.js';

// Coalesce typing into document-local recovery snapshots. The upper bound
// also checkpoints during continuous typing. The file on disk changes only
// in the normal Save flow.
// Embedded fonts are large and rarely change, so they are sent only when the
// set changes; the main process reuses the last set it received.
export function createRecovery(editor, bridge, state) {
  let draftTimer, firstChange = 0, draftRevision = 0, writtenRevision = -1, writingDraft, sentFonts = null;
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
      return !reply.error;
    } finally { writingDraft = null; }
  }
  function scheduleDraft() {
    if (!bridge.saveDraft) return;
    draftRevision++;
    const now = Date.now();
    if (!firstChange) firstChange = now;
    clearTimeout(draftTimer);
    draftTimer = setTimeout(() => { void flushDraft(); }, Math.max(0, Math.min(450, 2000 - (now - firstChange))));
  }
  return {
    flush: flushDraft,
    schedule: scheduleDraft,
    cancel() { clearTimeout(draftTimer); firstChange = 0; },
    // Changes since startup; a revert is abandoned if this moves.
    revision: () => draftRevision,
  };
}

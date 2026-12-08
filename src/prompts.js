// Each document has its own HTML dialogs and its own close handshake.
export function wirePrompts(bridge, save, keepDraft) {
  const prompt = document.getElementById('fd-close-dialog');
  const saveButton = prompt.querySelector('[data-choice="save"]');
  let responding = false;

  bridge.onConfirmClose((name, canKeep) => {
    if (prompt.open) return;
    prompt.querySelector('h2').textContent = `Save changes to ${name}?`;
    prompt.querySelector('[data-choice="keep"]').hidden = !canKeep;
    prompt.querySelector('#fd-close-detail').textContent = canKeep
      ? 'Save to a document, or keep this draft for your next session.'
      : 'Closing without saving will discard your latest edits.';
    prompt.showModal();
    saveButton.focus();
  });

  async function choose(choice) {
    if (!prompt.open || responding) return;
    responding = true;
    let result = choice;
    try {
      if (choice === 'keep') result = await keepDraft() ? 'keep' : 'cancel';
      if (choice === 'save') result = await save() ? 'saved' : 'cancel';
    } finally {
      // An interrupted write or canceled Save As leaves the original open.
      if (result === 'save') result = 'cancel';
      prompt.close();
      responding = false;
      await bridge.closeChoice(result);
    }
  }
  prompt.addEventListener('click', event => {
    const button = event.target.closest('[data-choice]');
    if (button) void choose(button.dataset.choice);
  });
  prompt.addEventListener('cancel', event => {
    event.preventDefault();
    void choose('cancel');
  });

  const notice = document.getElementById('fd-notice');
  const optOut = notice.querySelector('.fd-notice-optout'), optOutBox = optOut.querySelector('input');
  const pending = [];
  let shown = null;
  function showNext() {
    if (notice.open || !pending.length) return;
    shown = pending.shift();
    notice.querySelector('h2').textContent = shown.title;
    notice.querySelector('p').textContent = shown.detail;
    // A notice that can be turned off offers "Don't show this again".
    optOut.hidden = !shown.optOut;
    optOutBox.checked = false;
    notice.showModal();
    notice.querySelector('button').focus();
  }
  bridge.onNotice(message => { pending.push(message); showNext(); });
  notice.querySelector('button').addEventListener('click', () => notice.close());
  notice.addEventListener('close', () => {
    if (shown?.optOut && optOutBox.checked) void bridge.saveSettings?.({ [shown.optOut]: false });
    shown = null;
    showNext();
  });
}

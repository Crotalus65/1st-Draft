// A document dragged from a folder and dropped anywhere on the window opens
// as File → Open would open it (3.11.0). Pictures are left to the editor,
// which places a dropped picture in the text; text dragged inside the
// manuscript is the editor's too.
import { isDocument, baseName } from '../shared/file-types.js';

const holdsFiles = transfer => !!transfer && Array.from(transfer.types || []).includes('Files');
// While the pointer is still moving the names are not known, only the kinds.
// A drag made up of pictures alone is the editor's.
const onlyPictures = transfer => {
  const items = Array.from(transfer.items || []).filter(item => item.kind === 'file');
  return items.length > 0 && items.every(item => item.type.startsWith('image/'));
};

export function attachFileDrop(bridge, { status = () => {} } = {}) {
  window.addEventListener('dragover', event => {
    if (!holdsFiles(event.dataTransfer) || onlyPictures(event.dataTransfer)) return;
    // Without this the window refuses the drop and no drop event follows.
    event.preventDefault();
    event.dataTransfer.dropEffect = document.querySelector('dialog:modal') ? 'none' : 'copy';
  }, true);
  window.addEventListener('drop', event => {
    if (!holdsFiles(event.dataTransfer)) return;
    const files = Array.from(event.dataTransfer.files || []);
    const documents = files.filter(file => isDocument(file.name));
    if (!documents.length) {
      if (files.length && files.every(file => file.type.startsWith('image/'))) return;
      event.preventDefault();
      event.stopPropagation();
      const name = files.length === 1 ? '“' + baseName(files[0].name) + '”' : 'these files';
      status('1st Draft cannot open ' + name + '. Drop an ODT, Word, Markdown, HTML, text or RTF file.');
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    // A dialog is waiting for an answer: nothing opens behind it.
    if (document.querySelector('dialog:modal')) return;
    void bridge.openDropped?.(documents);
  }, true);
}

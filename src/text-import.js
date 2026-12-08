// Plain text files (3.11.0). A text file used to be read as HTML: every line
// break was lost and anything between angle brackets disappeared.
//
// Each line of the file is a paragraph and an empty line is an empty
// paragraph, exactly as when plain text is pasted. The text goes into the
// document as it stands (tabs, runs of spaces and angle brackets included),
// so it is built as a document rather than as HTML.

// Line ends as Windows, Unix, old Mac files and Unicode write them. A form
// feed (a page break in a typescript) also ends a line.
const LINE_END = /\r\n|[\n\r\f\u2028\u2029]/;
// Characters with no place in a paragraph. A tab stays.
const CONTROL = /[\u0000-\u0008\u000B\u000E-\u001F\u007F]/g;

// The lines of a text file, without the empty lines after its last text.
export function textLines(text) {
  const lines = String(text ?? '').replace(/^\uFEFF/, '').split(LINE_END).map(line => line.replace(CONTROL, ''));
  while (lines.length > 1 && !lines[lines.length - 1].trim()) lines.pop();
  return lines;
}

// The file as an editor document (JSON).
export function importText(text) {
  const content = textLines(text).map(line =>
    line ? { type: 'paragraph', content: [{ type: 'text', text: line }] } : { type: 'paragraph' });
  return { type: 'doc', content };
}

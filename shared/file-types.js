// Document file types, shared by the main process and the editor window.

// The types 1st Draft opens: its own ODT, Word, Markdown, HTML and, from
// 3.11.0, plain text and Rich Text. Dropping one of these on a window, or
// passing it on the command line, opens it.
const DOCUMENT_EXTENSION = /\.(?:odt|docx|md|markdown|html?|txt|rtf)$/i;
const ODT_EXTENSION = /\.odt$/i;
const DOCX_EXTENSION = /\.docx$/i;
const MARKDOWN_EXTENSION = /\.(?:md|markdown)$/i;
const HTML_EXTENSION = /\.html?$/i;
const RTF_EXTENSION = /\.rtf$/i;

const isOdt = file => ODT_EXTENSION.test(file || '');
const isDocx = file => DOCX_EXTENSION.test(file || '');
const isMarkdown = file => MARKDOWN_EXTENSION.test(file || '');
const isHtml = file => HTML_EXTENSION.test(file || '');
const isRtf = file => RTF_EXTENSION.test(file || '');
const isDocument = file => DOCUMENT_EXTENSION.test(file || '');

// What a file that is neither ODT nor Word holds, from its name and its
// first characters: 'markdown', 'html', 'rtf' or 'text'. Rich Text always
// starts with {\rtf, whatever the file is called. A file of any other name
// (chosen under All files) is HTML only when it starts like an HTML page;
// otherwise it is plain text, so its line breaks and angle brackets are kept.
function textKind(file, content) {
  const start = String(content || '').slice(0, 2048).replace(/^\uFEFF/, '').trimStart();
  if (/^\{\\rtf/.test(start)) return 'rtf';
  if (isMarkdown(file)) return 'markdown';
  if (isHtml(file)) return 'html';
  if (!isDocument(file) && /^(?:<!doctype html|<html[\s>])/i.test(start)) return 'html';
  return 'text';
}

// "C:\Drafts\Chapter 1.md" → "Chapter 1"
function stripDocumentExtension(name) {
  return String(name || '').replace(DOCUMENT_EXTENSION, '');
}

// The last path segment, with either separator.
function baseName(file) {
  return String(file || '').split(/[\\/]/).pop();
}

module.exports = { DOCUMENT_EXTENSION, isOdt, isDocx, isMarkdown, isHtml, isRtf, isDocument, textKind, stripDocumentExtension, baseName };

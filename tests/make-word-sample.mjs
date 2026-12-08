// Writes tests/word-sample.docx, a Word document with a table of contents, a custom
// style, a ranged comment, a footnote, an equation and tracked changes.
// Run from the project folder: node tests/make-word-sample.mjs
import fs from 'node:fs';
import * as d from 'docx';
const { Document, Paragraph, TextRun, HeadingLevel, FootnoteReferenceRun, CommentRangeStart, CommentRangeEnd, CommentReference, Math: M, MathRun, TableOfContents, Packer, InsertedTextRun, DeletedTextRun } = d;
const doc = new Document({
  features: { updateFields: false },
  styles: { paragraphStyles: [{ id: 'Abstract', name: 'Abstract', basedOn: 'Normal', run: { italics: true, size: 20 }, paragraph: { indent: { left: 720, right: 720 }, alignment: 'both' } }] },
  footnotes: { 1: { children: [new Paragraph('Smith, On Drafting, 2020.')] } },
  comments: { children: [{ id: 1, author: 'Dana Reviewer', date: new Date('2026-11-01'), children: [new Paragraph('Is this claim supported?')] }] },
  sections: [{ children: [
    new TableOfContents('Contents', { hyperlink: true, headingStyleRange: '1-3' }),
    new Paragraph({ text: 'Introduction', heading: HeadingLevel.HEADING_1 }),
    new Paragraph({ style: 'Abstract', text: 'This abstract uses a custom Word style.' }),
    new Paragraph({ children: [new TextRun('Drafting is '), new CommentRangeStart(1), new TextRun({ text: 'essential to scholarship', bold: true }), new CommentRangeEnd(1), new TextRun({ children: [new CommentReference(1)] }), new TextRun('.'), new FootnoteReferenceRun(1)] }),
    new Paragraph({ children: [new TextRun('Energy: '), new M({ children: [new MathRun('E = mc2')] }), new TextRun(' as shown.')] }),
    new Paragraph({ children: [new TextRun('Kept '), new InsertedTextRun({ text: 'inserted ', id: 5, author: 'A', date: '2026-11-01T00:00:00Z' }), new DeletedTextRun({ text: 'deleted ', id: 6, author: 'A', date: '2026-11-01T00:00:00Z' }), new TextRun('end.')] }),
    new Paragraph({ text: 'Method', heading: HeadingLevel.HEADING_2 }),
    new Paragraph('More text.'),
  ] }],
});
fs.writeFileSync(new URL('word-sample.docx', import.meta.url), Buffer.from(await (await Packer.toBlob(doc)).arrayBuffer()));
console.log('ok');

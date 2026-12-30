# Changes in 1.3.1

- **Restart notes in each section, or keep them running.** **Notes → Note Numbering…** has a checkbox for footnotes and one for endnotes, so one kind can restart while the other keeps running. Each covers every section break in the document and any you add later. As with the other choices in that window, a change also becomes the setting for new documents.
- **One break can differ.** Right-click its dashed line to restart only the footnotes or only the endnotes after it. These two commands replace the one that restarted both. The line says which numbers restart.
- **Footnotes restart in Writer too.** Version 1.3.0 left Writer counting them through the whole document. They stay at the foot of the page, except on the last page of a section, where they come right after its text.

# Changes in 1.3.0

- **Section breaks.** **Notes → Insert Section Break** lists the notes before it right there instead of at the end of the document. An article can have its notes before its references, and a book its notes after each chapter. HTML and PDF come out in that order, with nothing to move by hand.
- **Easy to take out.** Click **Remove** on the break’s dashed line, right-click the line, press Backspace or Delete twice beside it, or choose **Notes → Remove Section Break**. The line is only on screen. It never prints.
- **Your own title for the notes.** A heading typed just above a break, such as **Notes**, takes the place of the automatic title.
- **Numbers can restart.** Note numbers go on from one section to the next. Right-click a break to start them again at 1 after it.
- **Writer and Word get real sections**, with the endnotes at the end of each one. Documents from either program that are set up that way open with section breaks in place.
- **Endnotes in Word files are numbered 1, 2, 3.** They came out as i, ii, iii, which is Word’s own default.
- **Footnotes count straight through in Writer.** LibreOffice started them again at 1 on every page of a document made in 1st Draft. An older document is corrected the next time you change and save it.
- **Endnotes from Writer keep their numerals.** A document that collects its endnotes at the end of a section opened with i, ii turned into 1, 2.
- **The notes at the end of a document line up with the text.** They started a little to the left of it.

Version 1.2.2 was not released on its own. These changes were prepared for it:

- **Saving waits for a busy file.** When a virus scanner, a sync program or a preview holds the file for a moment, 1st Draft tries again for about two seconds before it reports a problem. Recovery copies do the same.
- **Word documents keep their spacing.** Blank paragraphs, tabs, repeated spaces and underlining come in from a Word file. A table row that Word marks as “not a header” stays an ordinary row.
- **Each document has its own snapshot folder.** Two documents with the same name, such as Chapter 1 in two novels, no longer share one. The second gets **Backup\Chapter 1 (2)**. Snapshots you already have stay where they are.
- **A snapshot on closing.** A saved document that changed since its last snapshot gets one more when you close it or exit.
- **A document opens once.** **File → Open** and **Open Recent** bring an open document’s window forward instead of opening it a second time.
- **Tables keep a header column** when you save and reopen an ODT, including one saved by an earlier version.
- **Recovery copies of large documents**, such as those with many pictures, are written less often. After a crash, a document over a megabyte can lose up to ten seconds of typing. Smaller documents are copied as often as before.
- **Electron 45** replaces Electron 41, which no longer gets security updates. **File → Open** starts in the folder of the last document you opened or saved.

# Changes in 1.2.1

- **Align the toolbar** on the left, in the center or on the right under **File → Settings → Appearance**. Each row follows your choice when the toolbar wraps. Existing toolbars start on the left.
- **Preview position, alignment and icon size** in the current window. Choose **OK** to apply the settings to every window and keep them for next time. **Cancel** or **Esc** restores the previous layout. **Styles → Toolbar Icon Size** stays in sync.
- **Check the dot beside the file name** on the status bar. Red means unsaved changes, green means all changes are saved, and a hollow gray circle marks an untouched new draft or imported copy. Hover over the dot to read the status.

# Changes in 1.2.0

- **Override formatting one word at a time.** Click inside a word and press Ctrl+I, Ctrl+B or Ctrl+U to switch italics, bold or underline on or off, even when a style supplies that formatting. Select text to change only the selection. At a word boundary the command applies to your next typing.
- **Character styles gain four choices for each effect.** Choose Inherit, Always on, Always off or Reverse. For example, a Latin style with Italic set to Reverse makes a word italic in ordinary prose and upright in an italic heading. Existing styles keep their appearance.
- **Paragraph shading and Text highlighting** have distinct labels. Shading fills the paragraph and appears in its style preview. Highlighting follows the words.
- **Update Style to Match** recognizes formatting you explicitly switch off. ODT files retain the character style rules and manual exceptions, and Word export carries the resulting formatting.

# Changes in 1.1.1

- **Style names preview their formatting.** After you update a paragraph style, its name shows the same text color, italics, weight, underline, font, background, alignment and left rule in the toolbar menu, Control Panel and Styles tab. The style editor also previews changes before you save them. Preview sizes are limited to keep the controls readable. The manuscript keeps its full formatting.
- **New Paragraph Style…** and **New Character Style…** are always available at the top of their respective sections in the Styles tab, even after you have created styles.

# Changes in 1.1.0

- **Find and Replace includes footnotes and endnotes.** Search the manuscript and notes together, or limit a change to the manuscript, footnotes or endnotes. The count identifies the current note. A single Undo reverses Replace All across the document. Note numbers and link destinations stay intact. Comments are counted separately.
- **Open a panel on either side, or both.** For example, keep Comments on the left and the Control Panel on the right. Drag either edge to resize its panel. Choosing a view already open on the other side swaps the two views. Each window remembers its layout when you restore the session.
- **Styles is the sixth tab on both sides.** Expand or collapse Paragraph Styles and Character Styles independently. Click a style to apply it, edit its definition or update it to match a sample. You can check the style name before confirming a change that affects the whole manuscript.
- **Close Window keeps your workspace.** With Restore the previous session selected, closing the last document with Ctrl+W or File → Close Window opens a blank draft with the same position, size, maximized state, zoom and side panels.

# Changes in 1.0.0

This is the first version to be posted. The entries under it, 3.11.0 and earlier, are the development builds that led up to it.

New:

- **Heading 4, Block Quote and Code Block are in the default styles**, beside Body Text and Heading 1 to 3. The Style menus of a new document offer all seven, and each can be changed in **Styles → Paragraph Styles…**. They are defined as a fourth-level heading, a quotation and a code block with no style have always looked: Heading 4 in bold at 14.16 pt, Block Quote with a gray rule down its left side and the text set in from it, Code Block as a gray box of monospace text. A quotation made with **>** or **Ctrl+Shift+B** and a code block made with three backticks or **Ctrl+Alt+C** take the same styles, and the Style box names them. On screen the rule and the box keep the theme’s **Quotation bar** and **Code background** colors until the style is given a color of its own. Documents saved before, and documents from Writer and Word, keep the styles they have.
- **A character style can follow its paragraph.** **Character Styles** has a box, **Use the paragraph’s font and size**, ticked for every new style. A style like that adds what it turns on (bold, italic, underline, a text color, a background) and takes the font, the size and everything it leaves alone from the paragraph: an italic style is bold italic at the heading’s size in a heading. Untick the box for a style that looks the same in every paragraph, which is what every character style was until now. Existing character styles are not changed and open unticked. The setting is kept in the ODT, in HTML, on the clipboard and in .1stS files. Writer and Word receive such a style as a character style that sets only those things. In the **Academic** and **Typewriter** style sets, **Inline Heading** and **Underlined Emphasis** have the box ticked. **Inline Code** is as it was, and has no box.

Changed:

- **A restored session returns each window to where it was.** With **Restore the previous session**, the documents came back and every window opened at the opening size, in the middle of the screen, however it had been arranged. Each window now returns to the place and size it had when you exited, and comes back maximized if it was maximized. A window that was minimized comes back on the screen. A session that ended with nothing to bring back still returns its one window to where the last window was. A window is put back exactly as it was for as long as its title bar can still be reached; when it cannot, because its monitor is gone or the screen is smaller now, it is moved onto a screen that is there, and shrunk only if it does not fit. Windows opened afterward, and every window under **Start a new session**, open at the opening size as before.
- **Leaving a quotation gives Body Text.** Enter on an empty line of a quotation, Backspace at the start of its first line and **Ctrl+Shift+B** take a paragraph out of the quotation. A paragraph that had been given a quotation style from a Style menu kept the style when it left, so it still looked like a quotation. It is now Body Text, as a paragraph leaving a quotation typed with **>** always was. Ctrl+Z puts it back.
- **A quotation’s style is drawn for the quotation as a whole.** The style’s space before and after now appears above and below the quotation; until now a quotation with a style had none of its own. When the default quotation style has a border color and no background, one rule runs unbroken beside all of the quotation’s paragraphs, and beside a list or a second quotation inside it; until now each paragraph drew its own piece, with gaps between the pieces and nothing beside a list. Quotations look different for this in documents that already had such a style: Markdown files, documents from Word, and the **Blog** and **Typewriter** style sets (Pull Quote gets its space and its one rule, Typewriter’s Block Quote its space).
- **A code block with a style keeps its text set in from the edge of its box.** A Markdown file’s code ran flush against the left edge of the gray. A code block whose style has a background of its own, or none, now shows it whether the block was typed or chosen from a menu; a typed one kept the theme’s color.
- **Markdown files use the built-in Block Quote and Code Block**, so their quotations and code look like those of any other document. They had definitions of their own, with a darker rule set in by 1 em and a slightly different gray.
- **Settings** names the default styles in full: **Default (Body Text, Heading 1 to 4, Block Quote and Code Block)**.

Fixed:

- **Word export of a character style inside a bold or italic paragraph.** Word toggles bold and italic: turned on by a paragraph’s style and again by a character style, they cancel, and a character style cannot turn off what the paragraph’s style turns on. So a bold character style in a heading came out not bold, and one that was not bold came out bold. The export now writes on those words what the screen shows. (Checked by having LibreOffice read the .docx, not in Word itself.)

Help:

- The user guide describes the seven styles, how to make and leave a quotation and a code block, the box in Character Styles, and inline code.
- **Keyboard Shortcuts** lists two things that could be typed and were not written down: **+** and a space for a bulleted list, and **---** for a horizontal line, which works while **Format → Smart Typography** is off.

Also:

- **The version is 1.0.0** in the Help menu, in the properties of 1st-Draft.exe and in the files it saves. Nothing in 1st Draft compares version numbers, so settings, sessions, style sets and documents from the 3.x builds carry over as they are.
- **Under the hood.** `src/style-catalog.js` holds the three new built-in styles, the drawing of a quotation and of a code block’s box, their theme colors, and what a character style that follows its paragraph resolves to (`follows`, `followedProps`). `src/named-styles.js` has the rule for a paragraph leaving a quotation. `src/styles.js` and `src/style-colors.js` have the new box. `src/odf-styles.js` and `src/odt-import.js` read the setting back from an ODT, and `src/docx-export.js` has the Word fix. Two new checks: `tests/verify-built-in-styles.mjs` (85 checks) and `tests/verify-character-follow.mjs` (67). `tests/verify-help.mjs` has 6 more (131), `tests/verify-style-dialogs.mjs` 2 more (27) and `tests/verify-fix-list.mjs` 1 more (111). Nine older checks were brought up to date with the seven default styles. `main/window-frame.js` holds the rules for where a restored window goes. `main/windows.js` records a window’s place, size and maximized state and applies them when it is first shown, and `main/session-flow.js` and `main/session.js` keep them in **Data/session.json**: a `frame` with each document, and one for the window last worked in. The file’s version number is unchanged, and a session written by an earlier build simply has no frames, so its windows open at the opening size once. `tests/verify-window-restore.mjs` (52 checks) covers it. `tests/verify-review-import.mjs` makes a read from the program again when the test tool loses the reply, which it sometimes does straight after a save, with this build and with earlier ones; the value read still has to be right. All 35 pass on the source and on the packaged program. Four scratch scripts that no check used, `tests/_probe3.mjs` to `tests/_probe6.mjs`, are gone from the source.

# Changes in 3.11.0

New:

- **Drop a file on the window to open it.** A document dragged from a folder and dropped anywhere on a 1st Draft window opens as **File → Open** would open it: in place on a blank, untouched window, otherwise in a window of its own. A document that is already open comes to the front, and several files can be dropped together. A dropped picture still goes into the text. A file 1st Draft cannot read is named in the status bar. (Checked with simulated drops, not with Windows Explorer itself.)
- **Find says what it left out.** Find looks through the manuscript, not through footnotes, endnotes or comments. When those contain the words, the Find strip now says so beside its count: **3 more in notes**, or **3 more in notes, 1 in comments**. Match case and Whole word apply to that count as well, and a straight apostrophe finds a curly one there as it does in the text.
- **Help replaces About.** **Help → User Guide** (**F1**) shows the README inside the program, with a list of its sections. **Help → Keyboard Shortcuts** lists every key, including the ones that were written down nowhere (Alt+Up and Alt+Down to move a paragraph, Ctrl+Alt+1 to 6 for headings, the list keys and more), and what can be typed as a shortcut. **Help → License Notices** shows the notices of the bundled libraries, which were in the program but could not be read. The version is the last line of the menu and the foot of the dialog.

Organization:

- **Heading 1, Heading 2 and Heading 3 are in the default styles**, so the Style menus of a new document offer them, Navigation has an outline and there is something to fold. They are defined exactly as a heading with no style has always looked, so existing documents do not change. Documents from Writer and Word keep their own styles, as before. Typing **#** and **Ctrl+Alt+1** to **6** still work.
- **Enter after a heading gives Body Text**, whether the heading came from the Style menu, from **#** or from a key. Enter in the middle of a heading still splits it in two. Other paragraph styles continue after Enter as before.
- **Settings has four pages:** General, Appearance, Files and Spelling. It was one list about two and a half screens long. Every page fits the default window without scrolling, the dialog opens on the page it was left on, and one **OK** saves the changes made on all of them. The button said **Apply**; it says **OK**, as in other dialogs, and so does the one in Customize Theme.
- **Note numbering is on the Notes menu.** **Notes → Note Numbering…** replaces the group in Settings, because the numbering is a choice for the document in the window. As before, a change also becomes the numbering of new documents.
- **Less resets each session.** The zoom is kept: new windows and the next session open at the zoom used last. **Format → Smart Typography** is kept, and is now one setting for every window. Words chosen with **Ignore** are kept, and are ignored in every document. **Settings → Spelling** lists them, so that a word can be taken off the list or typed in.
- **Control Panel.** The character style menu is in **Text**, under the font and size, since a character style applies to words. **Dark Mode** and **Settings** are two buttons in the panel’s heading, no longer in **File**; in Customize Toolbar they have a group of their own, **Program**.
- **Wording.** **Open Recent** beside **Open Snapshot…**. **Find and Replace** on the toolbar, as in the panel and the Edit menu, and **Special character** in both places. The Notes menu starts with **Insert Footnote**, which now has a key, **Ctrl+Alt+F**, and the note buttons show their keys. The Export commands that ask for a filename end in an ellipsis, and **Edit Note at Cursor**, which asks nothing, has none. **Save As…** in the Styles dialog and **Reset to defaults** in Customize Toolbar match the other dialogs. The toolbar’s Style box is named **Style**.

Fixed:

- **Text files open line for line.** A .txt file was read as HTML: one paragraph, with anything in angle brackets gone. Each line is now a paragraph and an empty line an empty paragraph, as when plain text is pasted; tabs and runs of spaces are kept. UTF-16 and Windows-1252 text is decoded. **.txt** is in the Open dialog’s main filter.
- **Rich Text files are read.** An .rtf file opened as raw code. 1st Draft now reads its text, headings, bold, italic, underline, strikethrough, superscript and subscript, links, bulleted and numbered lists, and footnotes and endnotes. A table arrives as tab-separated rows. Pictures, comments, fonts, sizes and colors are left out. It opens as a copy, with the same kind of notice as a Word document. **.rtf** is in the Open dialog’s main filter.
- **Clicks that dropped the cursor.** A click on these now leaves the cursor in the text, as other blank areas did: the side panel’s title and the blank parts of the panel, a spacing label, a grayed-out − or +, the word count, the file path and the blank part of the status bar, a grayed-out zoom arrow, and the blank part of the menu bar.
- **Find no longer covers its own match.** Find and Replace has a strip of its own under the toolbar (above the toolbar when that is at the bottom, and alone when the toolbar is off) instead of floating over the first two lines of the text. Opening it in the middle of a document leaves the lines being read where they are on the screen.
- **The toolbar’s Style box names the heading the cursor is in.** In a new document it said “Text style” where the Control Panel said “Heading 1”.
- **Shortcut hints.** Strikethrough’s tooltip showed Ctrl+Shift+S, which is Save As; it shows no key now. Redo’s shows Ctrl+Y, as the Edit menu does (Ctrl+Shift+Z still works).
- **A recent file that has moved.** Choosing it gave “ENOENT: no such file or directory” and it stayed on the list. 1st Draft now says it could not find the document, that it may have been moved, renamed or deleted, and takes it off **Open Recent**.
- **Title Case** capitalized every word (“The Lord Of The Rings”). It now leaves the small words of a title in lower case unless one comes first, last, or after a colon or a dash.
- **Apostrophes.** Smart Typography turned the apostrophe of **’90s**, **’tis** and **’twas** into an opening quotation mark. A decade and the ’tis family now get an apostrophe, both as you type and from **Apply Smart Typography**. A quoted word still opens with a quotation mark.

Side panel:

- **The note editor’s buttons are on one line.** In **Footnotes** and **Endnotes**, the note’s number, the Bold, Italic, Underline and Link buttons and **Done** share one line, with the buttons beside Done, so the box is a line shorter. In a very narrow panel the buttons move to a line of their own. Link’s address line opens inside the box; it used to be cut off by the edge of the panel. The note box that opens in the text is unchanged.
- **A comment being edited has one border.** In **Comments**, the box of the comment being edited has a thin border all the way round, in the theme’s color for a linked or edited box, like the note boxes. The outline of the comment field is no longer cut off along its top edge. A comment the cursor is in, but which is not being edited, keeps its heavier outline.
- A comment’s card no longer shows a small empty box where a footnote or endnote reference stands inside the commented passage.

Also:

- **Settings from 3.10 carry over.** The new values start at their old behavior: 100% zoom, Smart Typography on, no ignored words.
- **Under the hood.** New in `src`: `text-import.js`, `rtf-import.js`, `file-drop.js`, `help.js`, `tabs.js` and `title-case.js`. `shared/file-types.js` tells Markdown, HTML, Rich Text and plain text apart, and `main/file-io.js` decodes text. `main/preferences.js` keeps the zoom in Data/toolbar.json, and Smart Typography and the ignored words in Data/settings.json. `src/style-catalog.js` holds the built-in headings, and `src/named-styles.js` the Enter rule. The README is bundled as the user guide. Four new checks: `tests/verify-help.mjs` (125 checks; it presses every key the Keyboard Shortcuts page lists and fails if the page lists one it does not press), `tests/verify-open-files.mjs` (75), `tests/verify-kept-settings.mjs` (71) and `tests/verify-fix-list.mjs` (110, the rest of the list item by item), with five Rich Text fixtures in `tests`. 8 more checks in `tests/verify-control-panel.mjs` (165). Fourteen older checks were brought up to date with the new menus, labels and default styles. All 32 pass on the source and on the packaged program.

# Changes in 3.10.0

- **The Control Panel has five sections: File, Edit, Text, Insert and Paragraph.** The Format section is gone. The font menu and the size box are now at the top of **Text**, above Bold and Italic. The paragraph style and character style menus, each with its **Modify…** and **New…** buttons, are at the top of **Paragraph**, above the alignment buttons.
- **Move a section up or down.** Each shaded heading has two carets at its right end. The up caret moves the section above the one before it, and the down caret moves it below the one after it. The up caret is grayed out on the first section, and the down caret on the last. A section stays open or closed when it moves. The order is kept in Data/toolbar.json with the closed sections, and a move in one window shows in every open window at once. To have the style menus at the top of the panel again, move **Paragraph** up.
- A click on a caret, even a grayed-out one, leaves the cursor in the text. With the keyboard focus on a caret, Enter or Space moves the section and the focus stays on that caret, so the key can be pressed again.
- **Customize Toolbar follows the same sections.** When Font, Font size or Style is off the toolbar, the list of available commands shows Font and Font size at the head of Text and Style at the head of Paragraph.
- **Settings from 3.9 carry over.** Closed sections stay closed and the sections start in the order above. A Format section that was closed in 3.9 hides nothing now: its menus are in Text and Paragraph.
- **Under the hood.** `src/control-panel.js` builds the menu rows inside Text and Paragraph and moves the sections; `src/commands.js` has no Format group; `main/preferences.js` checks the saved order and sends a move to the other windows on a new `panel:order` channel. 53 more checks in `tests/verify-control-panel.mjs` (157) and 2 in `tests/verify-toolbar-customizer.mjs` (79). `tests/verify-control-pickers.mjs` places the style, font and size lists with the sections in the standard order and again with Paragraph and Text moved to the top. `tests/verify-snapshots.mjs` now waits for a snapshot's source.txt before reading it; the check could fail when it looked between the app's two writes.

# Changes in 3.9.0

- The side panel opens to **Control Panel** on first use and when starting a fresh session. **Restore the previous session** remembers the tab and whether the panel was open.
- **Ctrl+A** now works with the right-click paragraph and style commands across the whole draft, just like **Edit → Select All**.
- Plain-text paste keeps every paragraph break, including blank lines between questions, answer choices and prose.
- Right-click a list to choose **Numbering Style** or **Bullet Style**. Numbering can use digits, uppercase letters or lowercase letters. A list starting at 27 converts to **aa., ab., ac.** Bullet choices include solid circle, open circle and square. ODT saves preserve the markers, starting values, restarts and linked continuations, including the letter sequence used by an imported Writer document.
- **File → Settings → Note numbering** adds lowercase Roman numerals for footnotes and endnotes. Each has its own setting and counter.

# Changes in 3.8.0

- The side-panel tabs now read **Control Panel**, **Navigation**, **Comments**, **Footnotes**, and **Endnotes** from left to right. The arrow keys follow the same order.
- **File → Settings → Printing** adds **Remove page numbers when printing**. The box starts unticked. Tick it and choose **Apply** to omit the **Page X of Y** footer on the printer and in Print Preview. **File → Export → PDF** continues to include page numbers.

# Changes in 3.7.6

- Both font pickers show the four most recently chosen fonts first, separated from the rest by a horizontal line. Choosing a font again moves it to the top. A fifth choice displaces the oldest from the recent group.
- Recent fonts are shared across open document windows and clear when the application exits. Each picker includes only the fonts available in that document. The list updates when you choose a font in the toolbar or Control Panel.

# Changes in 3.7.5

- The default toolbar now follows the supplied preset, including its button order and separators. Style, Font and Font Size come first, and Find sits at the far right. An existing custom toolbar keeps its layout. Choose **Styles → Customize Toolbar… → Reset to default → OK** to adopt the new default.
- The Control Panel’s paragraph style, character style, font and font size lists stay between the panel heading and the bottom of the panel. Long lists scroll on the side with room, including when the toolbar wraps or sits at the bottom of the window.

# Changes in 3.7.4

- **Word paragraph fonts.** Opening a .docx now reads fonts and sizes from the document defaults, the default paragraph style, and each style’s parents. Heading and body theme fonts resolve to their typeface names. Word’s Body Text, quotations, and list paragraphs can each keep a different editable font.

# Changes in 3.7.3

- **Links and italics in TextMaker documents kept their paragraph's font.** TextMaker saves a default style for characters (Times New Roman, 10 pt) alongside the paragraph styles. 1st Draft applied it to every link, italic word and other character formatting, so they turned into small Times New Roman inside Noto Sans paragraphs. Character formatting now carries only what it sets, as in TextMaker and Writer: a link keeps the paragraph's font and size and is still blue and underlined. This was in the ODT import from the start (3.0.0).
- **Separate weights in the font menu.** With **Settings → Fonts → installed Windows fonts**, the menu now also lists Windows' own names for each installed weight, such as **Crimson Pro Black** or **Noto Sans Medium**, so a document that uses one shows it and you can choose it. (Untested on Windows: the list comes from Windows itself.)
- **Fonts in folders.** The portable **Fonts** folder is now searched with every folder inside it, so fonts kept as **Fonts\Noto Sans** or **Fonts\EB Garamond\static** are found. Before, only files directly in **Fonts** were read.
- **Font families grouped the way Word groups them.** Regular, Italic, Bold and Bold Italic make one entry; every other weight or width is an entry of its own, such as **Crimson Pro Light** or **Crimson Pro Black**, and draws in that weight. A variable font (one file for every weight, such as `CrimsonPro[wght].ttf`) now gives its real bold and lists each of its named weights; before, it showed one entry and bold was faked. When a folder holds both the variable file and the separate static files, the static file is used for that face. A document whose style names one of these weights (such as a Title in Crimson Pro Black) shows it, and the font box names it.
- **Faster start with a large Fonts folder.** A font file is read only when text first uses it, and the list of faces is kept in **Data\font-check.json**, so an unchanged folder is not read again at the next launch.
- **Under the hood.** `tests/textmaker-defaults.odt` and 3 more checks in `tests/verify-imported-styles.mjs` (12). New `tests/verify-font-folders.mjs` (15) with Crimson Pro fixtures in `tests/fonts` (SIL Open Font License). `main/fontparse.js` reads variable fonts' weights and named instances and WOFF2 files.

# Changes in 3.7.2

- **Styles could not be changed in some imported documents.** A document from TextMaker or a recent Writer has its own **Body Text** style, based on the default paragraph style. 1st Draft named both of them "Body Text", so the Styles dialog refused every change with "Give each style in a group a distinct name." The default paragraph style now keeps its own name (**Default Paragraph Style**), and two styles of one kind can no longer share a name: any repeat, in a document or a style file, is numbered. This bug was in the ODT import from the start (3.0.0); it is not new in 3.7.
- **Single spacing in imported documents.** Writer and TextMaker store single spacing as 100%, which 1st Draft drew as a CSS line height of 1, much tighter than single spacing. 100% now uses the font's own leading, as those programs do. 1st Draft's own files keep their exact values. Also in the ODT import from the start.
- **The font box names the font in use.** When the font comes from the paragraph style, the box showed "Font". It now shows the font the text is drawn in, the way TextMaker does, on the toolbar and in the Control Panel.
- **The toolbar's style menu draws each name in its own font,** as the Control Panel's menus already did.
- **Under the hood.** New `tests/verify-imported-styles.mjs` and `tests/writer-body-text.odt`; 3 more checks in `tests/verify-toolbar-customizer.mjs` (77).

# Changes in 3.7.1

- **Print shows a preview first.** **File → Print…** (Ctrl+P), and the Print button on the toolbar or in the Control Panel, now open the Print Preview window instead of the Windows print dialog, which can never show a preview for this kind of app (it says so). The preview has a bar of its own: **Print**, **Printer** (your default printer is chosen; a different choice is remembered until 1st Draft closes), **Copies**, **More settings…** and **Close**. Print sends the pages straight to the printer. **More settings…** opens the Windows dialog for two-sided printing, trays and the like.
- **The preview fits the screen.** It opens one whole Letter page high at 67%, centered in the screen's work area and never taller than it. The thumbnails on the left are narrower (168 pixels instead of 300).
- **Menus on a bottom toolbar always open upward.** With the toolbar at the bottom, any toolbar pop-up that would open downward or run past the top of the window is moved above the toolbar and shortened to fit, including on a wrapped, customized toolbar. The window itself can no longer be scrolled by a menu, which is what pushed the text out of place.
- **Under the hood.** New `main/preview/` (the preview page and its preload). 9 more checks in `tests/verify-toolbar-and-preview.mjs` (51), 3 in `tests/verify-toolbar-customizer.mjs` (74), and `tests/verify-print.mjs` now prints through the preview (9).

# Changes in 3.7.0

- **Customize the toolbar.** Choose **Styles → Customize Toolbar…** (or the button under **File → Settings → Toolbar location**). The commands that are not on the toolbar are listed on the left, in the Control Panel's groups. The toolbar is on the right, in order, with its separators. Use the arrows to add a command, remove it, or move it up and down. You can also double-click a command, or use the keyboard: Enter adds, Delete removes, and Ctrl+Up or Ctrl+Down moves. **Add separator** starts a new group after the chosen row, and separators move and delete like commands. Each command can be on the toolbar once. Style, Font and Font size show a small menu box in the lists. Menus with an icon (Alignment, Line spacing, Text color, Highlight, Table) show the icon with a ▾.
- Every change shows on the toolbar at once, and the dialog sits beside the toolbar so you can see it. **Cancel** or **Esc** puts the old toolbar back. **OK** keeps the new one in every open window and in new ones (Data/toolbar.json). **Reset to default** brings back the standard toolbar, which is the toolbar of 3.6. With the toolbar Off, it shows while the dialog is open, then hides again. It works at the top or the bottom.
- **New commands for the toolbar:** the four alignment buttons (Left, Center, Right, Justify) beside the Alignment menu, and Less and More line spacing buttons beside the Line spacing menu. All of the Control Panel's commands can go on the toolbar too: New, Open, Save, Save As, Revert, Print, Settings, Dark Mode, Undo, Redo, Cut, Copy, Paste, Underline, Strikethrough, Superscript, Subscript, Decrease and Increase indent. Change Case and Smart Typography stay in the Format menu.
- **Toolbar files (.1stM).** **Save As…** writes the toolbar to a .1stM file in the portable **Toolbars** folder, and **Load…** reads one back. Commands a later version adds are left out when an older version loads the file, and the dialog says how many.
- A toolbar wider than the window wraps onto more rows. A window still opens at the toolbar's width, between 1,024 and 1,440 pixels.
- Find, Link and Image keep working from the menus and shortcuts (Ctrl+F, Ctrl+K) when their buttons are off the toolbar.
- **Under the hood.** New `src/commands.js` is the one list of commands behind the toolbar, the Control Panel and the customizer; `src/toolbar-customizer.js` is the dialog. New `tests/verify-toolbar-customizer.mjs`.

# Changes in 3.6.2

- **Edit → Undo now undoes style changes.** The Edit menu's Undo and Redo used Chromium's built-in undo, which only knew about typing, so a paragraph style change (or bold, alignment, a list and other changes made by a button or menu) was skipped. They now use the editor's own history, the same as Ctrl+Z and the Control Panel's Undo button always did. In a text box such as a comment or the Find field, Undo still works on that box. Ctrl+Y and Ctrl+Shift+Z both redo.
- **Format group.** The Control Panel's style, font and size menus are now in a **Format** group at the top that opens and closes like the others, and is remembered with them.
- **Under the hood.** 8 more checks in `tests/verify-control-panel.mjs` (104).

# Changes in 3.6.1

- **A compact top for the Control Panel.** Modify and New are now small icon buttons (a pencil and a plus) on the same row as each style menu, with their full names in the tooltips. The font menu and size box share one row, and the menus are a little shorter. The top now takes three short rows instead of about seven, at either panel text size and at the narrowest panel width.
- **Under the hood.** Two more checks in `tests/verify-control-panel.mjs` (96), and the Fluent edit icon in `src/fluent-icons.json`.

# Changes in 3.6.0

- **Control Panel.** The side panel's Styles view is now the Control Panel, so 1st Draft can be used with the toolbar off. At the top: wide menus for paragraph style and character style (each name drawn in its own font), each with its **Modify…** and **New…** buttons, then the font menu and size. Below, buttons in five groups that open and close: **File** (New, Open, Save, Save As, Revert to Saved, Print, Settings, Dark Mode), **Edit** (Find and Replace, Undo, Redo, Cut, Copy, Paste), **Text** (Bold, Italic, Underline, Strikethrough, Superscript, Subscript, Text color, Highlight, Special character, Clear formatting, Clone Formatting), **Insert** (Table, Image, Horizontal line, Footnote, Endnote, Comment, Link) and **Paragraph** (Left, Center, Right, Justify, Bulleted, Numbered and Checklist, Decrease indent, Increase indent), plus **Line spacing**, **Space above** and **Space below** with − and + buttons and the value at the cursor, and **Paragraph…** for exact values.
- Buttons light up to show the state at the cursor (Bold on, the alignment in use, Dark Mode), and wrap to the panel's width. Text color, Highlight, Table and Special character open the same pop-ups as the toolbar, placed beside the panel so they are never cut off. Link and Image open the usual link and picture boxes even with the toolbar off. A click leaves the cursor in the text.
- Closed groups are remembered for new windows (Data/toolbar.json). Panel icons use the theme's Side panel colors (panel text, and the current and tab colors for lit buttons); the six bundled themes are unchanged.
- Dark Mode from the panel also updates the check mark on **Styles → Dark Mode**.
- **Under the hood.** New `src/control-panel.js` (replaces `styles-panel.js`); spacing steps in `src/paragraph-format.js`; the menu commands are one function (`runAction`) shared by the menus and the panel; a `panel:command` channel for New, Cut, Copy, Paste and Dark Mode. 24 Fluent icons added to `src/fluent-icons.json`. New `tests/verify-control-panel.mjs` (94 checks, run with the toolbar off); the panel test uses the new menus.

# Changes in 3.5.10

- **No gray bar under the status bar.** The strip under the status bar was a horizontal scroll bar for the whole window. The side panel's arrow was 2 pixels wider than its strip, which made the window 2 pixels too wide to fit. The arrow now fits, and the window itself can no longer scroll sideways (the text still scrolls as before).
- **Separate Footnote and Endnote buttons.** The toolbar now has a footnote button and an endnote button side by side, with the Fluent footnote and endnote icons the side panel already uses. Each inserts its note at once; the dialog that asked which kind is gone.
- **A clearer side panel button.** The thin chevron is now a solid triangle, a little larger and darker, and still fits its strip. It points left to open the panel and right to close it.
- **Settings → Toolbar location:** Top (the default), Bottom (just above the status bar) or Off. Off is the same as hiding the toolbar with the button at the right end of the status bar; that button now puts the toolbar back wherever Settings last placed it. On a bottom toolbar the menus open upward and Find and Replace opens above it. The choice is kept in Data/toolbar.json for every window.
- **File → Print Preview** shows the pages exactly as Print and Export → PDF lay them out, in a separate window with page thumbnails, zoom and a print button. The preview is a temporary PDF that is deleted when its window closes.
- **Under the hood.** New `tests/verify-toolbar-and-preview.mjs` (42 checks). The note tests use the new buttons. Two Fluent icons (panel_bottom_contract, panel_bottom_expand) were added to `src/fluent-icons.json` for the status bar button when the toolbar is at the bottom.

# Changes in 3.5.9

- **New bundled themes.** The Themes folder now holds Rick's six themes: Desert, Navy Blue, Neon, Ocean, Reading Room and Rich Crimson, each with light and dark colors. Desert, Neon, Ocean and Reading Room have a new surround color (the area around the page), which now sits close to the paper color instead of a deeper shade. Navy Blue and Rich Crimson are unchanged.

# Changes in 3.5.8

- **Monospace on screen names real fonts.** On some Windows computers the generic monospace family still came out as a serif face. Monospace text, paragraph styles set to Monospace, and the Monospace entry in the font list are now drawn in Consolas, then Courier New. Documents still save the font as monospace, so Writer and Word see what they saw before.
- **Under the hood.** Two new checks in `tests/verify-snapshots.mjs` (18 in all).

# Changes in 3.5.7

- **Clone Formatting now works on paragraphs.** Put the cursor in a paragraph, choose the brush, and click anywhere in another paragraph: the whole paragraph takes the first one's style, alignment, spacing and indents, including user-defined styles and styles from imported documents. Drag across several paragraphs to paint them all. The painted paragraph keeps its own bold, italic, underline, font color, highlight, character styles and links. A font or size covering all of its text, as imported documents often have, gives way to the source's font, so a painted paragraph no longer keeps an old indent or font. Ctrl is no longer needed.
- **Right-click → Clone Formatting** now sits below **Edit Style…**.
- **Built-in fonts: Monospace showed a serif face on Windows.** The window now names the Windows faces for the generic families (Times New Roman, Arial and Consolas), so Monospace text and the Monospace entry in the font list use Consolas.
- **Settings → Side panel text** shows Size and Typeface as two separate columns.
- **American spelling** throughout the app's text and documentation (color, gray, behavior). The last mention of the old .pwr format is gone from the change log.
- **Under the hood.** `tests/verify-format-painter.mjs` rewritten for paragraph cloning (27 checks), and the right-click menu check follows the new order.

# Changes in 3.5.6

- **Clone Formatting**, the LibreOffice way. A brush button between the font size and Bold, and **Clone Formatting** on the right-click menu, pick up the formatting at the cursor (or where you right-clicked). The pointer becomes a brush; click a word or drag across text to give it that formatting. Double-click the brush to keep it on; Esc or another click on the brush puts it down. Character formatting is copied, never links, comments, notes or text. Paragraph formatting is copied too when you paint whole paragraphs or hold Ctrl. Ctrl+Z undoes it.
- **Under the hood.** New `src/format-painter.js` and `tests/verify-format-painter.mjs` (19 checks), and the toolbar keyboard check steps through the brush. The Fluent paint brush icon was added to `src/fluent-icons.json`.

# Changes in 3.5.5

- **Tab indents in the text.** Tab types a tab character (kept as a real tab in ODT and Word), indents a list item, or moves to the next table cell. Shift+Tab undoes it. It no longer moves the focus to note markers, comment markers or other buttons.
- **Side panel colors in Customize Theme.** A new **Side panel** group sets the panel background, the boxes, box text and borders, the outline of a linked or edited box, the current heading or style, and the selected view tab. Theme files without these colors take them from the colors that painted those parts before, so every theme looks as it did. The Done buttons stay under Comments, Footnotes and Endnotes.
- **Settings → Side panel text:** Small (as before) or Larger, and Sans serif or Serif.
- **Under the hood.** New `src/tab-key.js`. The bundled themes list the five new colors. Six new checks in `tests/verify-panel-and-folding.mjs` (75 in all); the settings check includes the two new settings.

# Changes in 3.5.4

- **One box per comment in the side panel.** While a comment is being edited in its card, the description (heading and lead-in words) and the comment with Delete and Done sit together in a single box.
- **The comment popup shows only the words that lead into the comment**, without the heading, and has no scroll bars. A long quoted passage is cut to three lines, and the comment box grows with its text (it grows away from the comment's place, so it never covers it).
- **Under the hood.** Two new checks in `tests/verify-panel-and-folding.mjs` (71 in all).

# Changes in 3.5.3

- **Comments linked between the panel and the text.** While the side panel shows Comments, pointing at a card highlights its passage or marker in the text, and putting the cursor in a commented passage highlights its card and scrolls the list to it. The comment being edited stays highlighted.
- **One place to edit.** While the panel shows Comments, a new comment, or a marker clicked in the text, opens in its card in the panel instead of the popup. A new comment left empty disappears with its card. With the panel closed or on another view, the popup works as before.
- **"At the cursor" is gone.** A card now names the heading it falls under, in small type, and a comment at a single point shows the few words just before it, with ▸ where it sits (or the words after it, at the start of a paragraph). The popup shows the same.
- **Right-click → Edit Style…** opens Paragraph Styles on the style of the paragraph you clicked.
- **License notices** credit Scratch directly for the installed-font code (`build/scratch-LICENSE.txt`).
- **Under the hood.** Eight new checks in `tests/verify-panel-and-folding.mjs` (69 in all), one in `tests/verify-paragraph-format.mjs`, and the right-click menu check includes Edit Style….

# Changes in 3.5.2

- **The comment box no longer jumps** when you add a comment or paste into one. It opens just below or just above the commented place and stays on that side while you type; a long comment scrolls inside the box. The box now stays within the text area, so it never covers the toolbar, menus or title bar.
- **Resolve is gone.** A comment is either there or deleted. The comment box has only **Delete** and **Done**, and the Comments view lists every comment, with no Open / Resolved / All filter. Saving, ODT and Word export no longer write a resolved state. A file that marks comments resolved (from an earlier 1st Draft, Writer or Word) opens with those comments as ordinary comments, shown in the text and the panel.
- **Faster typing in documents with comments.** Every key typed in the text or in a comment used to make the editor rebuild the whole document on screen. Now only the paragraph that changed is redrawn. This rebuild was also what made the text, and the comment box with it, shift on screen.
- **Clicking a comment in the side panel scrolls the text to it** when it is out of view, and opens a folded section if the comment is inside one.
- **Older names removed** from code comments. The "Resolved label" color is no longer part of a theme; theme files that still contain it open as before.
- **Under the hood.** Comment and Word checks updated for the removal of Resolve, plus checks that resolved comments in older files open as ordinary comments, that the comment box stays put while typing and pasting, that choosing a comment scrolls to it, and that typing redraws only one paragraph (62 checks in `tests/verify-panel-and-folding.mjs`).

# Changes in 3.5.1

- **Notes edited in the side panel.** The note's number now sits inside the editing box, level with **Done**, instead of in a separate box above it.
- **Clicking a footnote or endnote in the side panel scrolls the text to its superscript** when the superscript is out of view (and opens a folded section if the superscript is inside one).
- **Under the hood.** Three new checks in `tests/verify-panel-and-folding.mjs` (59 in all).

# Changes in 3.5.0

- **Collapsible headings.** Point at a heading and click the triangle in the margin to fold away everything under it, down to the next heading of the same or a higher level, as in Word. Folding changes only the screen: saving, exports, Print, PDF and the word count include folded text, and every document opens unfolded. An edit that would change folded text unfolds the section instead and changes nothing. The arrow keys step over folded text; Find, Undo, comment and note links and Navigation open it.
- **Side panel.** The Comments panel is now a side panel with five views: **Comments**, **Footnotes**, **Endnotes**, **Navigation** and **Styles**. A thin strip at the right edge opens and closes it and, while it is open, drags to resize it. Empty views are grayed out. New windows start with the panel as it was last left.
- **Edit in the panel.** Comments, footnotes and endnotes are edited right in their cards, one at a time, with the same editors as before.
- **Navigation.** Headings indented by level, with a box per body paragraph showing its first three lines. Click to go there. Folding a heading here folds it in the text too, and the other way round.
- **Styles view.** Paragraph and character styles in their own fonts, with the style at the cursor marked. Click to apply. **Modify…** and **New…** open the existing Styles dialogs.
- **Show or hide the toolbar.** A button at the right end of the status bar. The choice applies to every window and is remembered. Find and Replace still opens on its own when the toolbar is hidden.
- **Opening window size.** Windows still open at 16:9 from the toolbar width, now never narrower than 1,024 × 576 or wider than 1,440 × 810.
- **Notes → Show Comments** now always opens the panel on Comments (use the strip or the × button to close it).
- **Under the hood.** New code: `src/folding.js`, `src/side-panel.js`, `src/notes-panel.js`, `src/navigation-ui.js`, `src/styles-panel.js`. Eight more Fluent icons in `src/fluent-icons.json`. `Data/toolbar.json` also keeps the toolbar's visibility and the side panel last used. A new test suite, `tests/verify-panel-and-folding.mjs` (56 checks). Two existing checks were updated for the new window size and the extra preference keys.

# Changes in 3.4.0

- **Word export.** **File → Export → Word (.docx)** writes a Word document. Headings use Word's own Heading 1–6 styles, so Word's navigation pane and table of contents work. Other paragraph and character styles keep their names. Footnotes, endnotes (including a custom label such as *), comments with their resolved state, lists, tables with merged cells, links and pictures come through as real Word features. The page is the document's Writer page size, or US Letter with one-inch margins.
- **Word import.** **File → Open** now accepts .docx. The text, headings, named paragraph styles, footnotes, endnotes and comments come in. Tracked changes are accepted. Word documents with macros are refused.
- **One rule for documents from other programs.** Any ODT that 1st Draft did not save, and any Word document, opens as a working copy, and Save asks for a new filename. One short notice explains what is kept, with a **Don't show this again** box. **File → Settings → Documents from other programs** turns it back on. Files 1st Draft saved open in place, as before, with no notice.
- **Cleaner text from Writer and Word.** Text in a text box becomes its own paragraph instead of joining the surrounding sentence. A formula leaves a marker such as [Formula: E = mc2], and a chart leaves [Chart]. Tables of contents and indexes are left out. A bibliography keeps its title and entries.
- **Style picker width.** The toolbar's paragraph style picker is wide enough for "New paragraph style" from the start, so choosing a long style name no longer makes the toolbar wrap.
- **Theme guide.** The illustrated theme guide PDF is no longer in the release zip.
- **Under the hood.** Two new libraries, both pinned to exact versions: **docx** 9.16.2 (writing Word files) and **mammoth** 1.13.0 (reading them). New code is in `src/docx-export.js` and `src/docx-import.js`. A new test suite, `tests/verify-word.mjs`, exports and re-imports a Word document through the real menus and covers the copy rule, the notice and its setting, the clean-ups and the style picker. New fixtures: `tests/word-sample.docx` (built by `tests/make-word-sample.mjs`), `tests/writer-objects.odt`, `tests/writer-frames.odt` and `tests/writer-contents.odt`.

# Changes in 3.3.0

- **Right-click paragraph commands.** Right-clicking in the manuscript now offers three commands below Bold and Italic:
  - **Paragraph…** formats just this paragraph, or every paragraph in the selection. It uses the same Typography, Paragraph layout and Colors sections as the style editor. Empty fields follow the style and show its value in gray. **Clear paragraph formatting** returns the paragraph to its style. Ctrl+Z undoes it.
  - **Update Style to Match** copies the paragraph’s own formatting into its style, after you confirm. That includes bold, italic, underline, font, size or color applied from the toolbar to the paragraph’s entire text.
  - **New Style from Paragraph…** opens Paragraph Styles with a new style made from the paragraph, ready to name. On OK, the paragraph takes it.
- **Formatting carries on.** Pressing Enter at the end of a paragraph with its own formatting now gives the next paragraph the same formatting, as named styles already did. Alignment and line spacing set from the toolbar carry on the same way.
- **Select All** is no longer on the right-click menu. Ctrl+A and Edit → Select All still work.
- **Writer fidelity for paragraph formatting.** When a paragraph overrides only space before or space after, or changes its size, the ODT now also carries the style's other spacing and indents for that paragraph. Writer stores space before and after as one setting and would otherwise have dropped the other. On reopening, values that only repeat the style are not treated as overrides, so the paragraph keeps following the style. Alignment and line spacing from an ODT now land where the toolbar buttons can see and change them.
- **Under the hood.** The style editor and the Paragraph dialog share one set of fields (`src/styles.js` `formatFields`). The new commands live in `src/paragraph-format.js`. A paragraph’s own formatting uses the storage that already held direct formatting from Writer documents, so the ODT format is unchanged. A new test suite, `tests/verify-paragraph-format.mjs`, covers the three commands through the real right-click menu, plus undo, Enter, ODT round trip and HTML export.

# Changes in 3.2.1

- **Taskbar icon.**
  - The taskbar now takes 1st Draft's icon from `Data\1st Draft.ico`, a copy the app keeps beside its settings. That file stays put when the .exe is replaced.
  - Before, Windows read the icon from the .exe itself. When that file was renamed or replaced, Windows could keep a cached icon for a file that no longer existed and show a blank page instead.
- **Fixed .exe name.** The program file is now always `1st-Draft.exe`, and only the zip carries the version number. Updating means replacing one file with another of the same name, so pins and shortcuts keep working.

# Changes in 3.2.0

- **Dated snapshots.** 1st Draft now keeps dated copies of your drafts in a **Backup** folder beside the executable.
  - It is on by default, and you can change it in **File → Settings… → Snapshots**: on or off, a snapshot every 1 to 99 hours (default 1), and keep them for 1 to 99 days (default 30).
  - A document is copied only if it changed since it was opened or last copied.
  - Copies are ordinary ODT files in `Backup/<document name>/`, named with the date and time. Untitled drafts go in `Backup/Untitled/`.
  - **File → Open Snapshot…** opens a copy in its own window, beside your draft, so you can compare them. The copy is protected: Save asks for a name and suggests the original document, so restoring is one Save and one confirmation.
- **Built-in fonts only.** **Settings → Fonts in the font menu** has a third choice: only serif, sans serif and monospace.

# Changes in 3.1.2

- **Pinning to the taskbar.** Pinning a running 1st Draft window now pins the portable .exe itself, so the pin keeps working after you quit.
  - The portable .exe unpacks the program into a temporary folder each time it starts, and deletes that folder on exit. Until now, Windows pinned the temporary copy, which then disappeared.
  - The window now tells Windows which program to relaunch: the .exe in your own folder. All 1st Draft windows also share one app identity, so they group under the pinned icon.
  - A pin made with an earlier version still points at the old temporary copy. Unpin it, then pin again from a running 3.1.2 window.

# Changes in 3.1.1

- **New file extensions.**
  - Themes are now `.1stT` files and style sets are `.1stS` files. The open and save dialogs, Settings and the bundled files all use them.
  - Files with the old extensions are no longer offered. To keep one, rename it to the new extension.
- **Style sets included.** The **Styles** folder now ships with **Academic**, **Blog** and **Typewriter**. These are your three style sets, rewritten in the app's own saved form: the same styles and the same values, renamed to `.1stS`.
- **Old name removed everywhere.**
  - The internal `pw-`, `PW_` and `pw…` names in the code, page and stylesheets are now `fd-`, `FD_` and `fd…`. That includes the style names 1st Draft writes into ODT files, for example `FDQuote` and `FD_` + style ID.
  - The test variables are now `FD_PORTABLE_DIR`, `FD_TEST_OUTPUT` and similar.
- **New theme guide.** `1st-Draft-Theme-Guide.pdf` was rebuilt from new screenshots of 1st Draft. It shows all six bundled themes in light and dark.
- **Data folder unchanged.** Settings, recent files, the active theme and recovery copies are still written to the **Data** folder beside the .exe. 1st Draft creates that folder, and **Fonts**, **Styles** and **Themes**, when they are missing.

# Changes in 3.1.0

This release keeps every feature and changes no behavior you should notice, apart from the fixes listed below. It is the 3.0.0 code reorganized, made faster and renamed to 1st Draft throughout.

## Faster

- **Word count.** The status bar now counts the words once per edit. Before, it counted them again on every caret move.
- **Smaller ODT files.** A single space between words is now written as an ordinary space instead of a `<text:s/>` tag. Readers interpret the file exactly as before.
- **Lighter crash-recovery snapshots.** Embedded fonts are sent to the snapshot writer only when they change, not every half second while you type.
- **Faster saving.** Each exported font face is built once per session instead of on every save.
- **Faster start with a Fonts folder.** The font check result is remembered between launches until the folder changes.
- **Smoother typing with the comments panel open.** The panel is no longer rebuilt on every keystroke when nothing in its list changed.
- **Window start-up.** The window's start-up requests are sent together instead of one after another.
- **Quicker launch.** The executable now carries only the English locale, so there is less to unpack on each launch.

## Fixed

- **B1.** Save As accepts a name containing a dot, such as `Chapter 1.2`.
- **B2.** Leftover recovery snapshots in `Data/Drafts` are cleaned up at start-up.
- **B3.** The check that keeps HTML pictures inside the document's folder now also works when the picture is on a different drive.
- **B4.** Paste as Markdown reads Markdown the same way File → Open does: raw HTML stays literal text, and checkbox items become task lists.
- **B5.** Export can no longer overwrite the file a document was imported from.
- **B6.** The "Remove annotated text?" question no longer freezes the other windows while it is open.
- **B7.** Apply Smart Typography handles a quotation mark that follows another converted mark across a bold or italic boundary.
- The lockfile listed three package versions that do not exist. They are corrected, so `npm ci` works again.

## Renamed

The app's earlier name was replaced by 1st Draft everywhere:

- the Windows app ID and the `%APPDATA%\1st Draft` profile folder;
- the theme file format name ("1st Draft Theme") and the six sample themes;
- the ODT metadata names ("1st Draft styles", "1st Draft review");
- the script bridge (`window.firstDraft`) and the font scheme (`firstdraft-font:`);
- all comments.

In 3.1.0 the theme and style file extensions and some internal prefixes still used the old name; 3.1.1 replaces them. As agreed, there is no compatibility with files that use the old names. A theme saved by 3.0.0 is refused. In ODT and HTML files saved by 3.0.0, the 1st Draft style and review details are not recognized, and those files open like files from any other program. Style sets were not affected.

## Reorganized

- `main.js` is now a short entry point. The main process is split into modules in `main/`.
- `renderer.js` lost Find, the status bar, recovery snapshots and HTML export to their own files.
- Duplicate helpers were merged into single modules:
  - unit conversion (`src/units.js`);
  - base64 (`src/base64.js`);
  - the list of document extensions (`shared/file-types.js`);
  - Markdown parsing.
- The tests moved into `tests/`. `npm test` builds the bundle and runs every GUI check.
- The build reads stilo's content stylesheet straight from the package instead of copying it into `src`.

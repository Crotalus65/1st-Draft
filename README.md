# 1st Draft 1.3.1

1st Draft is a portable Windows x64 word processor for first drafts. Each manuscript opens in its own continuous editing window. OpenDocument Text (.odt) is the native file format.

## Run or update

Extract the release ZIP and run **1st-Draft.exe**. The file keeps the same name in every version, so replacing it with a newer copy keeps your taskbar pin working. To keep using your fonts, saved style sets and recent files, close any running copy of 1st Draft and place the new executable beside your existing **Fonts**, **Styles**, **Themes**, **Toolbars** and **Data** folders. The ZIP includes the full buildable project under **source**. The **Styles** folder comes with three style sets: **Academic**, **Blog** and **Typewriter**.

To pin 1st Draft to the taskbar, start the executable, right-click its taskbar button and choose **Pin to taskbar**. The pin starts the executable from its own folder, so the portable folders beside it stay in use.

The last line of the **Help** menu is the version of the running copy of 1st Draft. This guide is **Help → User Guide** (**F1**), and every key is listed in **Help → Keyboard Shortcuts** (see **Help** below).

## Saving documents

**File → Save** suggests **Untitled.odt** for a new draft. Open an ODT that 1st Draft saved in **File → Open** and press **Ctrl+S** after editing to update the same file. Documents from Writer or Word, and Rich Text files, open as copies (see **Working with LibreOffice Writer** and **Open text and Rich Text files**). **File → Save As…** gives a draft another name. 1st Draft writes a temporary package and replaces the destination only after the package has been written successfully. If another program, such as a virus scanner or a sync program, holds the file for a moment, 1st Draft tries again for about two seconds before it reports a problem. If an open file has been edited on disk, Save prompts you to use a separate name or reopen the updated file.

HTML, Markdown, plain-text and Rich Text files appear in the main Open filter. The first Save suggests an ODT with the same base name. Your previous manuscript stays available. **File → Export** offers **PDF…**, **HTML…**, **Word (.docx)…** and **Save a Copy Without Comments…**, in that order. Export keeps the current editing window and its saved or unsaved state. Windows Explorer’s **Open with** can open an ODT, or any other file 1st Draft reads, with the portable executable. You can also drag a document from a folder and drop it on a 1st Draft window (see **Other editor features**).

**File → Revert to Saved…** reloads the file on disk after you confirm. It is available once a file-backed document has unsaved edits. For a Markdown, HTML, text or Rich Text import, it reloads the source until you save the draft as ODT. The status bar shows the file path to the right of the zoom controls. Hover over a shortened path to read it in full.

The dot beside the path shows whether you need to save. **Red** means unsaved changes, **green** means all changes are saved, and a **hollow gray circle** marks a new draft or imported copy you haven’t edited yet. Hover over the dot to read its status. The title bar still shows an asterisk for unsaved changes. A snapshot or an export leaves the dot unchanged.

## Open Markdown

Choose a **.md** or **.markdown** file in **File → Open**. Its headings, block quotations and fenced or indented code blocks take the styles of any new document: **Heading 1** to **Heading 4**, **Block Quote** and **Code Block**. Heading 5, Heading 6 and inline code receive editable styles of their own when they occur in the document. Use **Styles → Paragraph Styles…** or **Character Styles…** to change them. The first **Save** proposes a sibling ODT with the same base name and preserves the Markdown original.

## Open text and Rich Text files

Choose a **.txt** file in **File → Open**. Each line of the file becomes a paragraph, and an empty line becomes an empty paragraph, the same as pasting plain text. Tabs, runs of spaces and anything in angle brackets are kept as typed. 1st Draft reads UTF-8, UTF-16 and Windows-1252 text. A file with a name it does not recognize, chosen through **All files**, opens the same way, unless the file itself begins as an HTML page. The document gets the styles of a new document, and the first **Save** proposes a sibling ODT and leaves the text file as it is.

Choose an **.rtf** file to bring in a Rich Text document from Word, WordPad, TextEdit, Writer or another program. 1st Draft keeps its text, headings, bold, italic, underline, strikethrough, superscript and subscript, links, bulleted and numbered lists, and footnotes and endnotes. A table arrives as one paragraph for each row, with a tab between the cells. Pictures, comments, fonts, sizes, colors and page layout are not imported. Like a Writer or Word document, a Rich Text file opens as a copy with a short notice saying so, and Save asks for a new filename.

## Numbered and bulleted lists

To start a list at 27, type **27.** and press **Space** at the beginning of a paragraph. Right-click an item and choose **Numbering Style** to switch the whole list to numbers, uppercase letters or lowercase letters. The starting value stays in place. At 27, lowercase gives **aa., ab., ac.** and uppercase gives **AA., AB., AC.** At 52, lowercase gives **az., ba., bb.** In a nested list the command applies to the level you clicked.

The native ODT and PDF retain the alphabetic sequence shown in 1st Draft. Word export uses DOCX alphabetic numbering. LibreOffice Writer displays that DOCX sequence after z as **aa., bb., cc.**

Right-click a bulleted item and choose **Bullet Style** for **Automatic**, **Solid circle**, **Open circle** or **Square**. Automatic uses the usual marker for the nesting level.

Numbered and bulleted lists and checkboxes follow the font and size of each item's first paragraph. A heading can start a list or be applied to an existing item.

## Print a draft

Choose **File → Print Preview**, **File → Print…** or **Ctrl+P** to open a separate window showing the pages as they will print. The window opens at 67%, one whole page high, beside the page thumbnails. Choose a **Printer** and the number of **Copies** in the bar at the top, then **Print**: the pages go straight to that printer. 1st Draft remembers the printer you chose until it closes. **More settings…** opens the Windows print dialog for two-sided printing, paper trays and other printer settings; that dialog always says the app doesn't support print preview, because Windows can only show previews for some kinds of apps, which is why the preview window comes first. Choose Print Preview again after editing to redraw it. **Close** or **Esc** closes it; nothing is saved.

Print and **File → Export → PDF…** use portrait US Letter (8½ × 11 inches) with one-inch text margins. By default, a centered **Page X of Y** appears halfway down the bottom margin. To omit it on the printer and in Print Preview, tick **File → Settings → Files → Printing → Remove page numbers when printing** and choose **OK**. The app remembers this choice. **File → Export → PDF…** includes the numbered footer. For matching paper output, use Letter at actual size (100%), one page per sheet.

Long paragraphs can continue on the next page. 1st Draft normally leaves at least two lines of a split paragraph on each side of the break. Footnotes and endnotes appear in separate lists after the manuscript, or at each section break, and count toward the page total. Review comments, Find matches and the typing cursor stay off the printed pages. Highlighting applied to the manuscript prints in its original color. The on-screen draft stays continuous at your chosen zoom. An imported ODT keeps its own supported page settings when saved for use in Writer.

## Screen appearance

Choose **Styles → Dark Mode** to use a dark writing surface, toolbar and dialogs. Choose it again to return to light mode. 1st Draft starts in light mode on the first run and remembers your choice for all windows. Dark mode adjusts the on-screen contrast of text and highlights. ODT, HTML, PDF and print use the document’s original colors.

Open **Styles → Customize Theme…** to edit the light or dark palette. The group menu and **Find a color** field cover 132 colors. The **Side panel** group sets the panel's background, boxes, box text and borders, the outline of a linked or edited box, the current heading, the Control Panel's icons and lit buttons, and the selected view tab. The **Done** buttons are under **Comments**, **Footnotes** and **Endnotes**. Choose a swatch or type a hex value. The percentage sets opacity. Two extra hex digits also set opacity, as in `#facc1566` for translucent yellow. Switch palette buttons to preview each mode in the current window. **OK** uses both palettes throughout 1st Draft. **Cancel** or **Escape** restores the previous appearance. **Reset palette** restores the built-in colors for the palette being edited.

The **Title bar** group controls the title, background and window-button symbols for active and inactive windows. **Menu bar** controls the strip from File through Help. **Dropdowns and pickers** supplies the colors for open menus and right-click menus, including highlighted commands, disabled commands, shortcut hints, checkmarks and separators. These three groups display a live File menu preview. Windows supplies the caption buttons and the Open, Save and Print dialogs. Windows contrast themes take priority for the title bar and menus.

Press **Alt** with a menu’s letter (**Alt+F** for File, **Alt+E** Edit, **Alt+O** Format, **Alt+S** Styles, **Alt+N** Notes, **Alt+H** Help), or **Alt** or **F10** alone to focus the menu bar. Use the arrow keys for menus and submenus, **Enter** to choose, and **Esc** to return. **Shift+F10** opens the right-click menu at the editing position. **Select All** is on the Edit menu and **Ctrl+A**. A spelling suggestion changes the clicked occurrence. **Ignore** leaves that word alone from then on, in every document and every session. **File → Settings → Spelling** lists the ignored words: delete a line to have that word checked again, or type a word on a line of its own.

**Save As…** writes both palettes to a **.1stT** file. **Load…** previews a saved pair. Both dialogs begin in **Themes** beside the executable. Choose the **Legacy 1st Draft theme (JSON)** file type to open an earlier theme, then use **Save As…** to make a .1stT copy.

Older version 1 theme files take their window and menu colors from their own swatches. The theme editor writes format version 2.

The supplied themes are **desert.1stT** (sand, terracotta and ember), **ocean.1stT** (sea glass, teal and deep blue), **neon.1stT** (magenta, cyan and lime), **Reading Room.1stT** (cream and warm charcoal), **navy-blue.1stT**, and **rich-crimson.1stT**. Navy Blue and Rich Crimson use the default white and charcoal writing surfaces. Use **Styles → Dark Mode** to switch the active palette while writing.

The arrows beside the zoom percentage change document zoom in 10-percentage-point steps, from 50% to 400%. Click the percentage or press **Ctrl+0** to restore **100%**. **Ctrl+mouse wheel**, **Ctrl+=** and **Ctrl+-** still change the zoom. 1st Draft remembers the zoom you used last: new windows and the next session open at it.

## Fonts and startup

**File → Settings…**, immediately below Print, has four pages: **General** (startup, the styles of new documents and the font menu), **Appearance** (the toolbar and the side panel’s text), **Files** (snapshots, the notice for documents from other programs, and printing) and **Spelling** (the ignored words). The gear in the Control Panel’s heading opens Settings too.

In **Appearance → Toolbar**, set **Position** to Top, Bottom or Off. Choose **Left**, **Center** or **Right** for **Alignment**. Left is the default. If the toolbar wraps, each row uses the same alignment. Set **Icon size** to Small, Default or Large. **Styles → Toolbar Icon Size** changes the same setting.

You can preview these three choices in the current window. **OK** applies them to every window and remembers them the next time you start 1st Draft. **Cancel** or **Esc** discards the preview.

On **General**, under **Fonts in the font menu**, choose the portable **Fonts** folder (the default), fonts installed in Windows, or only the built-in serif, sans serif and monospace fonts, then choose **OK**. The toolbar and the font lists in the style editors use that source. An open document also keeps access to the fonts embedded in it.

The toolbar and Control Panel font pickers show up to four recently chosen fonts above a divider. Choose a font in either picker to move it to the top. The other fonts stay in their usual order below. Document windows share the list and show the fonts available in that document. Quitting 1st Draft clears the list.

**Restore the previous session** is the initial startup setting. It brings back the documents that were open when you exited, each in its own window at the place and size that window had, and maximized if it was maximized. A window that was minimized comes back on the screen, and a window whose monitor is no longer connected comes back on one that is. **File → Exit** exits all document windows together. When an open draft has edits, choose **Save** to write the manuscript, **Keep draft** to resume those edits next time, or **Don’t save** to discard them. Canceling an exit keeps the windows open. **File → Close Window** (**Ctrl+W**) closes that document and removes it from the session. With **Restore the previous session** selected, closing the last document this way opens a blank draft in the same place, at the same size and zoom, with both side panels as you left them. A maximized window stays maximized. Closing the last window with its title-bar X exits 1st Draft.

**Start a new session** opens a blank document at an ordinary launch. If an interrupted session left unsaved drafts, 1st Draft gives you a recovery choice first. Double-clicking a document opens that document. Restoring a clean saved manuscript reads its current contents from disk.

## Snapshots

1st Draft keeps dated copies of your drafts in a **Backup** folder beside the executable. It creates the folder the first time it needs it. Every hour, by default, each open document that changed since it was opened or last copied is saved as an ordinary ODT file. A saved document that changed since its last copy is copied once more when you close it or exit. Each document's copies go in a folder named after it, for example **Backup\Chapter 1\Chapter 1 2026-11-30 14-05.odt**. Another document with the same name gets a folder of its own, such as **Backup\Chapter 1 (2)**, and so does a document you move to another folder. The file **source.txt** in each folder names the document. Untitled drafts go in **Backup\Untitled**. Copies older than 30 days are deleted.

In **File → Settings → Files**, under **Snapshots**, you can turn snapshots off, or choose how often to save one (every 1 to 99 hours) and how long to keep them (1 to 99 days).

To compare or restore, choose **File → Open Snapshot…**. The dialog starts in the current document's snapshot folder. The snapshot opens in its own window beside your draft, marked **(snapshot)** in the title, so the copy itself never changes. To restore it, choose **File → Save**. Save As suggests the original document, and you confirm the replacement. You can also save it under a new name.

## Paragraph and character styles

The style menus on the toolbar and in the Control Panel, the **Styles** tab and the style editor show each name in its style. For example, if you make an entire paragraph red and italic and choose **Update Style to Match**, its name appears in red italics too. The previews show the font, emphasis, color, background, alignment and left rule. They keep large and small type within readable limits and leave paragraph spacing and indents in the manuscript. A character style that follows its paragraph is previewed on Body Text.

With the **Default** style setting, a new document starts with seven styles. **Body Text** is 12 pt with 0.6 em of space after a paragraph. **Heading 1** to **Heading 4** look as headings always have in 1st Draft (bold, at 24, 19.2, 16.2 and 14.16 pt). **Block Quote** has a gray rule down its left side with the text set in from it, and **Code Block** is a gray box of monospace text: a quotation and a code block look as they always have, and now have styles you can change. Choose any of the seven from the toolbar’s **Style** menu or the Control Panel’s paragraph style menu. Headings give **Navigation** its outline and can be folded (see **Collapsible headings**). Typing **#** and a space at the start of a paragraph, or pressing **Ctrl+Alt+1** to **Ctrl+Alt+6**, makes a heading as well. Heading 5 and Heading 6 have no style in a new document. They are drawn in bold near the size of the body text until you give a style one of those roles.

**Block Quote** sets a quotation off from the text around it. Choose it from a Style menu, press **Ctrl+Shift+B**, or type **>** and a space at the start of a paragraph. Enter starts another paragraph of the same quotation, and one rule runs beside all of them. To leave the quotation, press Enter on an empty line: the line moves out of the quotation and is Body Text again. **Ctrl+Shift+B** a second time, Backspace at the start of the quotation’s first line, or **Body Text** from a Style menu does the same to a paragraph that has words in it.

**Code Block** keeps text exactly as you type it, in a monospace font, with every space and line break. Choose it from a Style menu, press **Ctrl+Alt+C**, or type three backticks and a space at the start of a paragraph. Enter starts a new line of code. To leave the block, press Enter on an empty last line (Enter twice at the end of the code), and typing continues in Body Text below it. **Ctrl+Alt+C** a second time turns the lines of code back into ordinary paragraphs. Bold, italic and the other character formatting are not used inside a code block.

To start each new document with your own styles, choose **File → Settings → General → Styles for new documents → Choose .1stS file…** and then **OK**. Keep the file in the portable **Styles** folder if you move the application between computers. Choose **Default (Body Text, Heading 1 to 4, Block Quote and Code Block)** to switch back. Opening a saved manuscript restores its own styles. Open **Styles → Paragraph Styles…** or **Styles → Character Styles…** to create, rename, change or delete a style. Each dialog stages edits until you choose **OK**. The toolbar has one style dropdown with a **Character Styles** divider. Apply a paragraph style anywhere in a paragraph or across a selection. Apply a character style to the selection or the word under the cursor. Between words, choose a character style before typing. Clear Formatting removes character formatting.

**New** in **Paragraph Styles** starts with 1st Draft’s built-in 12 pt system font, regular weight and plain text, left aligned with 0.6 em of space after each paragraph. **Default** refers to these built-in settings. Changes to Body Text or any other named style affect only text assigned to that style. Use the Bold, Italic and Underline checkboxes to change emphasis. The Font menu shows up to eleven rows and scrolls through the remaining fonts from your chosen source.

### Formatting a word inside a paragraph

Click inside a word and press **Ctrl+I** to switch italics on or off for that word. **Ctrl+B** and **Ctrl+U** do the same for bold and underline. The Format menu, toolbar and Control Panel use the same rules. The buttons show the formatting in effect, including attributes supplied by a style. If you select text, only that selection changes. A mixed selection becomes uniformly formatted on the first press. At a word boundary or in a blank paragraph, the command sets the formatting for what you type next.

For example, in an italic Heading 3, click inside *lex* and press **Ctrl+I**. The heading now reads *On* lex *and law*. The word keeps the heading’s font, size, weight and color. Press **Ctrl+I** again to let the word follow the heading. Each attribute is independent. A manual change takes priority over a character style, which in turn takes priority over the paragraph.

### Character styles

Choose **New Character Style…** in the Styles tab or **Styles → Character Styles… → New**. A new style starts with **Use the paragraph’s font and size** ticked. Untick it to choose a separate font and size. The style remembers those choices when you tick the box again. Each of **Bold**, **Italic** and **Underline** has four settings.

- **Inherit** keeps the paragraph’s setting.
- **Always on** applies the effect in every paragraph.
- **Always off** removes the effect in every paragraph.
- **Reverse** turns the effect on where the paragraph has it off, and off where the paragraph has it on.

For Latin words, name the style **Latin**, leave the font and size box ticked and set **Italic** to **Reverse**. Leave **Bold** and **Underline** at **Inherit**. Apply Latin to a word in ordinary text and it appears italic. If you change the paragraph to an italic heading, that same word becomes upright. Saving and reopening the ODT keeps the rule. Existing character styles retain their previous behavior.

### Shading and highlighting

For a colored paragraph, choose **Styles → Paragraph Styles…**, select the style and set **Colors → Paragraph shading**. The fill extends across the paragraph, and the style picker previews it behind the name. For color behind selected words, use **Text highlighting** in a character style or the toolbar highlighter. Highlighting every word and choosing **Update Style to Match** for a paragraph style leaves the paragraph shading unchanged.

**Inline code** is for a few words of code inside a sentence. Select them and press **Ctrl+E**, or type a backtick before and after them. They are shown in small monospace type on gray, in any paragraph. Code that arrives in a Markdown file brings an **Inline Code** character style with it, which you can change in **Character Styles…** and choose from the Style menus. It is the one character style without the box: code looks like code wherever it stands.

At the end of a nonempty paragraph with an assigned style, Enter continues the same style, including a quotation’s. A paragraph’s own formatting (see below) continues too. Select **Body Text** from the toolbar when you want to return to ordinary prose. Headings and quotations return there by themselves. Enter at the end of a heading starts **Body Text**, whether the heading came from the Style menu, from **#** or from **Ctrl+Alt+1**, and Enter in the middle of a heading splits it into two headings. Enter on an empty line of a quotation takes the line out of the quotation and makes it Body Text. Lists keep their usual editing keys.

The **Paragraph role** can identify an ordinary paragraph, a heading at level 1 through 6, a block quotation, a code block, or endnote text. Several styles can share a role. **Default for this role** selects which one an unstyled incoming heading, quotation, code block or endnote uses. A structural heading or quotation can also stand on its own. A quotation gets its style’s space before and after as a whole. When the default quotation style has a border color and no background, as Block Quote does, one rule runs unbroken beside the whole quotation, including a list or a second quotation inside it. A document title can be an ordinary paragraph style, leaving Heading 1 available for section headings. Use a negative **First line (em)** together with a positive left indent for a hanging bibliography entry. Text color, paragraph shading and border color use the same palette as the toolbar.

### Clone Formatting

The **Clone Formatting** brush on the toolbar copies a paragraph's formatting to other paragraphs, the way LibreOffice's Clone Formatting does. Put the cursor anywhere in the paragraph whose formatting you want and click the brush, or right-click in that paragraph and choose **Clone Formatting**. The pointer turns into a brush: click anywhere in another paragraph, or drag across several, and each whole paragraph takes the formatting. The brush then goes away. Double-click the brush to keep it on for several paragraphs; press **Esc** or click the brush again to put it down.

What is copied is the paragraph's look: its paragraph style (built-in, your own, or one from an imported document), heading level, alignment, line spacing, indents and spacing, and the paragraph's own one-off formatting. A font, size, color, bold, italic or underline that covers the whole source paragraph is copied as part of its paragraph formatting.

The paragraph you paint keeps its character formatting: bold, italic, underline, strikethrough, font color, highlight, superscript, subscript and character styles on some or all of its words, as well as links, comments and notes. The one exception is a font or size covering all of its text (common in imported documents), which acts as the paragraph's font and gives way to the source's. Ctrl+Z undoes a painting.

### Right-click: format one paragraph, or turn it into a style

Press **Ctrl+A** or choose **Edit → Select All** to select the whole draft. Right-click in the manuscript for these paragraph commands, below Bold and Italic (**Clone Formatting**, described above, sits below **Edit Style…**):

- **Paragraph…** opens the Typography, Paragraph layout and Colors sections of the style editor for the paragraph you clicked, or for every paragraph in the selection. The dialog names the paragraph’s style, and an empty field follows that style: its value shows in gray, as in **Style (12)**. Fill in only what you want to change, then choose **OK**. **Ctrl+Z** undoes it. A later change to the style still reaches everything you did not override. **Clear paragraph formatting** returns the paragraph to its style, and so does choosing the style again from the toolbar. Formatting that covers the whole text of the paragraph from the toolbar, such as an all-italic caption, appears in the dialog too. Changing one of those settings there replaces the toolbar formatting.
- **Edit Style…** opens **Paragraph Styles** on the style of the paragraph you clicked, ready to change. Changes apply to every paragraph in that style.
- **Update Style to Match** copies the paragraph’s own formatting into its style, then asks you to confirm, because every paragraph in that style changes and a style change can’t be undone with Ctrl+Z. It includes bold, italic, underline, font, size and color applied from the toolbar to the paragraph’s entire text, the way Word does. Formatting on only part of the paragraph, such as one bold word, stays where it is. The change applies to this document’s styles. Use **Save As…** in Paragraph Styles to keep it in a .1stS file.
- **New Style from Paragraph…** opens **Paragraph Styles** with a new style already set up from the paragraph, with its name selected so you can type over it. A heading’s style keeps its heading role. Choose **OK**, and the paragraph takes the new style. **Cancel** creates nothing.

The paragraph’s own formatting is saved in the ODT as Writer’s direct paragraph formatting on top of the named style, so Writer shows it and 1st Draft reads it back. HTML and PDF export and printing include it.

**Load…** and **Save As…** in either dialog start in **Styles** beside the executable. They exchange a **.1stS** file containing both paragraph and character styles. To open an older .json file, choose the **Legacy 1st Draft styles (JSON)** file type in the Load dialog. Choose **Load…** and **OK** to apply a sheet to the current document. Saving the document embeds those definitions in its ODT. HTML export also includes them. The document can move to another computer, and its styles are still available if the original style file is moved. **Reset to defaults** restores the seven built-in styles in the style dialog. A file named **Styles/default.1stS** can be loaded manually like any other sheet. An older JSON set or document carries its existing names and formatting forward. Previously saved heading tags keep their original outline levels. A legacy Inline Heading becomes a character style. Earlier style sheets and documents that used parent styles open with those settings copied into independent styles.

## Paste

- **Ctrl+V** uses the destination document's typography for ordinary foreign text and keeps recognizable headings, quotations, lists, links and inline emphasis. When the clipboard supplies a matching Word style name, 1st Draft uses the destination definition. Pasting part of a sentence follows the paragraph where you insert it.
- **Edit → Paste Special → Paste as Markdown** interprets literal Markdown, including headings, lists, task lists, emphasis, links, tables and code. Ordinary paste keeps plain-text Markdown punctuation. Copying a rendered Markdown preview supplies rich text when the source application puts it on the clipboard.
- **Edit → Paste Special → Keep Source Formatting** retains supported font, size, color, indentation and spacing supplied by the source. **Ctrl+Shift+V** pastes plain text using the destination formatting.
- Pasting plain text preserves each line ending as a paragraph break, including consecutive breaks for empty paragraphs. Typed question numbers and answer letters stay part of the text.
- Between 1st Draft windows, a rich copy carries the styles used in the selection. A matching style uses the destination definition. A missing style is added to the receiving document. A copied footnote or endnote becomes an independent note of the same kind.

## Working with LibreOffice Writer

Writer and 1st Draft share editable text, named paragraph and character styles, headings, direct formatting, links, many lists and tables, inline pictures, notes and comments. 1st Draft carries basic page geometry and note-numbering settings with the ODT. These settings take effect when Writer lays out the document. New manuscripts use US Letter with one-inch margins for Writer. The 1st Draft drafting window remains continuous.

A section break becomes a Writer section that collects its endnotes at its end, and a Writer section set up that way opens as a section break (see **Section breaks**).

A saved ODT records a list’s marker, starting value, item restarts and links between continued lists. An imported alphabetic list keeps its original sequence after Z, including Writer lists that use **AA, BB, CC**. Simple prefixes and suffixes such as **(aa)** and levels with their own markers also carry through.

When you open a Word document, blank paragraphs, tabs and repeated spaces stay as they are, and paragraph styles keep their font family and size, including fonts inherited from a parent style or supplied by the Word theme. You can change them under **Styles → Paragraph Styles…**. To display a particular face, install it in Windows or place the font file in the portable **Fonts** folder.

Opening a Writer or Word document is a convenient way to bring its text into 1st Draft. The intended direction is the other way: draft in 1st Draft, then lay out in Writer, Word, Scribus or InDesign.

An ODT that 1st Draft did not save, and any Word (.docx) file, opens as a copy. A short notice explains it: 1st Draft keeps the text, styles, notes and comments, and other formatting and layout are not imported and won't be saved. If the document had tracked changes, the notice adds that they were accepted. Tick **Don't show this again** to stop the notice, and turn it back on in **File → Settings → Files → Documents from other programs**. The title bar says **working copy**, and Save asks for a new filename, suggesting a sibling such as **Chapter - 1st Draft.odt**, so the original is never replaced. Text in a text box becomes its own paragraph. A formula becomes a marker such as **[Formula: E = mc2]**, and a chart becomes **[Chart]**. Tables of contents and indexes are left out, since Writer or Word rebuild them. Use the original for the complete layout and revision history. Open an unencrypted copy of a password-protected ODT. Word documents with macros are not opened.

The **tests** folder includes two small manuscripts saved by Writer. **writer-notes.odt** has footnotes, a custom asterisk citation and a Roman-numbered endnote. **writer-protected.odt** also contains a header and tracked changes. Use copies of these files when testing edits.

## Review comments

Select a passage, or place the caret, and click **Add Comment** on the toolbar. **Notes → Add Comment** and **Ctrl+Shift+M** do the same thing. The comment popup has a green heading and **Done** button. Type your comment and choose **Done**. Click an underlined passage or the small comment marker to reopen it. **Notes → Show Comments** opens the side panel on **Comments**, which lists every comment. Each card names the heading it falls under, then the commented passage, or for a comment at a single point the words just before it (▸ marks the spot). Click a card to scroll the text to it and edit it right in the panel, or delete it. While you edit, the card has a thin border in the theme’s color for a linked or edited box. While the panel shows Comments, the panel and the text are linked: point at a card to highlight its passage or marker, put the cursor in a commented passage to highlight its card, and new comments and clicked markers open in their cards rather than in the popup. Imported comments can display their original author.

A comment follows its text as you edit. An edit that removes a note reference or an entire comment anchor asks for confirmation. Cancel keeps the passage and its annotations intact. After a confirmed deletion of a commented passage, the app keeps the original quotation in the panel with **Passage removed**. Undo restores the anchor. Copy the whole annotated passage to another 1st Draft window to create an independent copy of the comment. Cut and paste moves it. Copying only part of the passage leaves its range comment behind.

ODT saves point and range comments as editable annotations. Comments have no resolved state: a comment is either there or deleted, and comments that another program marked resolved open as ordinary comments. 1st Draft also records the quotation for a removed passage. HTML export keeps comment data available to 1st Draft when reopened. **File → Export → Save a Copy Without Comments…** creates a separate ODT and keeps the reviewed document active. Open the clean copy to export an HTML file without review data. Print and PDF omit comments.

## Export and print

**File → Export → HTML…** creates a browser-readable document with style definitions and linked notes. **File → Export → Word (.docx)…** writes a Word document: headings use Word's Heading 1–6 styles, other paragraph and character styles keep their names, and footnotes, endnotes, comments, lists, tables, links and pictures are real Word features. A note with its own label, such as an asterisk, keeps it. The page is the document's Writer page size, or US Letter with one-inch margins. **File → Export → PDF…** uses 1st Draft’s print layout and groups the notes after the manuscript, or at each section break. To produce a PDF with footnotes at the bottom of their pages, open the saved ODT in Writer and export the PDF there.

OpenDocument stores named styles, direct formatting, outline levels, lists, checkboxes, tables and merged cells, embedded pictures, captions and notes. Used portable fonts are embedded when their font data permits editable embedding. Other typefaces are recorded by family name. Web-linked images remain external. A supplied image from the original HTML document’s folder can be embedded during migration.

## Collapsible headings

Point at a heading and a small triangle appears in the margin to its left. Click it to fold away everything under the heading, down to the next heading of the same or a higher level (a Heading 1 folds everything up to the next Heading 1; a Heading 2 stops at the next Heading 2 or Heading 1). The triangle stays visible, pointing right, while the heading is folded. Click it again to unfold.

Folding only changes the screen. The folded text is still in the document: Save, snapshots, the word count, every export, Print and PDF include it. Folds are not saved, and every document opens fully unfolded. Headings inside a list or table do not fold.

Folded text is never changed unseen. If Delete, Backspace, typing or pasting would change folded text (for example, Delete at the end of a folded heading, or typing over a selection that crosses a folded section), the section unfolds instead and nothing is changed; press the key again to make the change. The arrow keys step over folded text. Find, Undo, a comment or note link, or the Navigation panel opens a folded section when they take you into it.

## Side panel

Click the triangle on either edge of the window to open or close that side panel. Drag its strip to change the width. You can have both panels open at once, with **Comments** on the left and the **Control Panel** on the right, for instance. Each panel has the same six tabs. When you choose a tab already in use on the other side, the two views trade places. This keeps a single copy of the note or comment you are editing. Empty lists are grayed out.

The right panel starts on **Control Panel**. The left starts closed and opens on **Styles**. **Restore the previous session** remembers each window’s panels, their widths and their tabs. **Start a new session** returns to the initial tabs at launch. If a narrow window has room for only one panel, the one you used most recently stays visible. Widen the window to see both again.

- **Control Panel** puts the everyday commands in the panel, so you can write with the toolbar turned off (Settings → Appearance → Toolbar → Off). The two small buttons in the panel’s heading, beside its name, are **Dark Mode** and **Settings**: they belong to the program, not to the document. Below them are five sections, each under a shaded heading: **File** (New, Open, Save, Save As, Revert to Saved, Print), **Edit** (Find and Replace, Undo, Redo, Cut, Copy, Paste), **Text** (Bold, Italic, Underline, Strikethrough, Superscript, Subscript, Text color, Highlight, Special character, Clear formatting, Clone Formatting), **Insert** (Table, Image, Horizontal line, Footnote, Endnote, Section Break, Comment, Link) and **Paragraph** (Left, Center, Right, Justify, the three kinds of list, Decrease indent, Increase indent). **Text** starts with the **font** menu and the **size** box, which share a row, and under them the **character style** menu, because a character style applies to words as a font does. **Paragraph** starts with a wide menu for the **paragraph style**. Each style menu has two small buttons on its row: the pencil is **Modify…** (the Styles dialog on the style at the cursor) and the plus is **New…** (a new style to name). In a list, the indent buttons move the item a level out or in. Under the Paragraph buttons, **Line spacing**, **Space above** and **Space below** each show the value at the cursor with − and + buttons (steps of 0.1 line, 0.25 em and 0.25 em; Increase indent steps 2 em), and **Paragraph…** opens the Paragraph dialog for exact values. Buttons light up to show what is on at the cursor, and wrap into more or fewer rows as you drag the panel narrower or wider. Click a section's heading to close or open it. The two carets at the right end of a heading move that section up or down one place. The up caret is grayed out on the first section, and the down caret on the last. 1st Draft remembers which sections are closed and the order they are in, and a section moved in one window moves in every open window. A click on the panel leaves the cursor in the text, unless the click is in a box to type in or opens one. So does a click on the status bar or on an empty part of the menu bar. Print Preview, Export and Open Snapshot stay in the File menu. The style and font lists open below their controls when there is room. In a short panel they use the side with more space and scroll within the visible panel.
- **Navigation** lists the headings, indented by level, with a box under each heading for every body paragraph showing its first three lines. Click a heading or box to go there. The triangle beside a heading folds it here and in the text at the same time. Clear **Show paragraphs** to list headings only.
- **Comments** lists the document's comments; click one to edit it in the panel.
- **Footnotes** and **Endnotes** list the notes with their numbers; click one to edit it in the panel. The text scrolls to that note's superscript if it is out of view. The note's number, the **Bold**, **Italic**, **Underline** and **Link** buttons and **Done** share one line above the note's text; in a very narrow panel the buttons move to a line of their own. **Link** opens its address line inside the box, under the note.
- **Styles** lists **Paragraph Styles** above **Character Styles**. Click a heading to collapse or expand that group. Choose **New Paragraph Style…** or **New Character Style…** at the top of the group to create a style. The current styles are highlighted. Click a name to apply it, or choose **Edit Style** below it to change its definition.
- **Update Style to Match** changes the style named above the button throughout this document. For a paragraph style, place the cursor in the paragraph whose formatting you want. For a character style, select words with uniform formatting in a single paragraph. Check the style name in the confirmation before updating. A heading keeps its level and a character style that follows its paragraph keeps doing so.
- **Settings → Appearance → Side panel text** chooses **Small** (the standard size) or **Larger** text for the panel, and a **Sans serif** or **Serif** typeface.

## Footnotes and endnotes

Choose **Notes → Insert Footnote** or press **Ctrl+Alt+F** to add a footnote. Use **Notes → Insert Endnote** or **Ctrl+Alt+N** to add an endnote. Both buttons are also available in the Control Panel’s **Insert** section and can be added to a custom toolbar. Footnotes have a red heading and **Done** button. Endnotes use purple. Both support multiple paragraphs, emphasis and links. **Done** or **Escape** returns to the text. A superscript points to the corresponding entry in the **Footnotes** or **Endnotes** list. Use **Edit**, right-click the reference, or choose **Notes → Edit Note at Cursor** to revise it. **Back to text** returns to the citation. The side panel's **Footnotes** and **Endnotes** views list every note; click one to edit it in the panel. One note is edited at a time.

The two note types count independently. In **Notes → Note Numbering…**, choose numbers, lowercase letters, or lowercase Roman numerals (**i, ii, iii, iv**) for each. In a document with section breaks, the same window says whether each kind starts again in every section or keeps running (see **Section breaks**). These choices belong to the document in the window, which is why they are on the Notes menu and not in Settings. A change also becomes the default for new drafts. A custom Writer label such as an asterisk retains its symbol. A copied passage gets independent notes and follows the receiving document’s numbering. A cut and paste moves the notes. When Writer is set to restart numbering on each page or chapter, 1st Draft uses a continuous sequence while drafting. Saving carries the restart setting back to Writer.

The first note in a new draft creates **Endnote Text**, the existing paragraph style shared by the note editor and lists. It starts with the current Body Text settings. Subsequent changes to the two styles are independent. Imported note paragraphs can also carry their own named styles. Older code-block notes remain ordinary text.

## Section breaks

A section break lists the footnotes and endnotes that come before it right there, instead of at the end of the document. Put one before the references of an article and the notes come first, in HTML and PDF too. Put one after each chapter and every chapter has its own notes. A document without section breaks keeps all its notes at the end.

To add one, put the cursor where the section should end and choose **Notes → Insert Section Break**, or click **Insert Section Break** in the Control Panel’s **Insert** section. The button can also be added to a custom toolbar. At the end of a paragraph the break goes below it. At the start of a paragraph, or inside a heading, it goes above. In the middle of a paragraph it divides the paragraph in two. A list, a table, a quotation or a code block is never divided, so there the break goes below. On screen you see a dashed line with the section’s notes just above it. The line itself never prints and is not in any exported file.

There are four ways to remove one:

- Click **Remove** at the right end of the dashed line.
- Right-click the dashed line and choose **Remove Section Break**.
- Press **Backspace** at the start of the text after it, or **Delete** at the end of the text before it. The first press only selects the break. The second removes it.
- Choose **Notes → Remove Section Break**. This removes the break that ends the section the cursor is in. In the last section, it removes the one above.

The notes then move to the next section break, or to the end of the document. Undo puts the break back.

Each list has the title **Footnotes** or **Endnotes**. To use a title of your own, type it as a heading just above the break, for example **Notes**. It replaces the automatic title as long as the section has only one of the two kinds of note.

Footnote and endnote numbers keep running from one section to the next. To start them again at 1 in every section, choose **Notes → Note Numbering…** and check **Restart footnotes**, **Restart endnotes** or both under **At each section break**. One kind can restart while the other keeps running. The choice covers every section break in the document and any you add later.

A single break can differ from the rest. Right-click its dashed line and choose **Restart Footnotes After This Break** or **Restart Endnotes After This Break**. The dashed line says which numbers restart there.

What other programs get:

- **HTML and PDF** have both kinds of note at the break.
- **Writer** gets a real section that collects its endnotes at its end. Footnotes stay at the foot of the page. Where they restart, those on the last page of a section come right after its text instead, because that is how Writer restarts them. A Writer document that already collects endnotes by section opens with section breaks in the same places.
- **Word** gets a continuous section break, with endnotes set to **End of section** for the document. Footnotes stay at the foot of the page, and Word restarts them there if you chose that. A Word document with that setting opens with section breaks too.

## Other editor features

- **Tab** types a tab character in the text (Word and Writer keep it as a real tab). In a list it indents the item, and in a table it moves to the next cell. **Shift+Tab** removes a tab just before the cursor, outdents a list item, or moves to the previous cell. Tab never moves the focus out of the text.
- **File → New** and **File → Open** reuse the running application. Open replaces a pristine blank window or opens another window. A document that is already open comes to the front instead, unless another program has changed the file since. The Open dialog starts in the folder of the last document you opened or saved. Each document has its own undo history and unsaved-changes prompt. **Open Recent** lists the four most recent documents. If one of them has been moved, renamed or deleted, 1st Draft says so and takes it off the list.
- Drag a document from a folder and drop it anywhere on a 1st Draft window to open it, as **File → Open** would. Dropped on a blank, untouched window it opens there. Otherwise it gets a window of its own, and a document that is already open comes to the front. Several files can be dropped together. A dropped picture goes into the text. A file 1st Draft cannot read is named in the status bar and nothing else happens.
- Portable font files in **Fonts**, and in any folder inside it (such as **Fonts\Noto Sans**), are listed once per session. Restart after adding or removing fonts. TTF, OTF, TTC, WOFF and WOFF2 are supported, including variable fonts. Fonts are grouped the way Word groups them: Regular, Italic, Bold and Bold Italic make one entry, and every other weight or width (such as **Crimson Pro Black**) is an entry of its own.
- A new window without a saved position opens at the width of one toolbar row, but never narrower than 1,024 pixels or wider than 1,440 pixels, with a 16:9 height (1,024 × 576 to 1,440 × 810), within the monitor’s work area above or beside the taskbar. You can resize it freely afterward. A window that **Restore the previous session** brings back returns to the place and size it had instead.
- The button at the right end of the status bar hides or shows the toolbar in every window. Showing it again restores its position and alignment. While it’s hidden, **File → Settings → Appearance → Toolbar** shows **Off**. With the toolbar hidden, **Ctrl+F** and **Edit → Find and Replace…** still show the Find and Replace bar on its own.
- Choose **Styles → Customize Toolbar…** to add, remove and move commands with the arrows. You can add separators between groups and see each change on the toolbar as you make it. **Cancel** puts the old toolbar back, and **Reset to defaults** restores the built-in layout, which starts with Style, Font and Font Size and ends with Find. Click **OK** to use it in every window and after a restart. **Save As…** and **Load…** keep toolbars as .1stM files in the portable **Toolbars** folder. A toolbar wider than the window wraps onto more rows. **Delete** deletes the selection or the next character.
- Choose **Edit → Find and Replace…**, click the Find icon at the right end of the default toolbar, or press **Ctrl+F** to open Find and Replace. It has a strip of its own under the toolbar (above the toolbar when that is at the bottom), so it never covers the match it has found. The default, **Manuscript and notes**, searches the manuscript, then footnotes, then endnotes. With section breaks, it goes through the notes section by section. Choose **Manuscript only**, **Footnotes only** or **Endnotes only** to limit both Find and Replace. Straight and curly quotes match each other. The case and whole-word buttons work in every search.
- Press **Enter** for the next match or **Shift+Enter** for the previous one. The count shows the note number when a match is in a note. **Replace** changes the current match. **Replace all** changes every match in the selected scope and can be undone in one step. A search includes visible link text and leaves the link address and note numbering alone. Comments have their own count. Open **Comments** in either panel to edit them.
- **Format → Change Case** groups the case conversions. **Title Case** capitalizes a title’s words and leaves its small words (a, an, the, and, but, or, nor, for, as, at, by, in, of, on, to, per, via) in lower case, unless one comes first, last, or after a colon or a dash: **The Lord of the Rings**. Each selected paragraph is treated as a title of its own.
- **Format → Smart Typography** turns straight quotation marks into curly ones, two hyphens into a dash and three periods into an ellipsis as you type. **Format → Apply Smart Typography** does the same to the whole document at once. An apostrophe that opens a decade or an old contraction stays an apostrophe: **’90s**, **’tis**, **’twas**. 1st Draft remembers whether Smart Typography is on, for every window and for the next session.
- **Backup** holds the dated snapshots.
- **Data** holds recent files, preferences (among them the zoom you used last, whether Smart Typography is on, and the ignored words), the active theme and session recovery data. **Styles** is the suggested folder for loading or saving .1stS style sets.

## Help

**Help → User Guide**, or **F1**, shows this guide inside 1st Draft, with a list of its sections at the top. **Help → Keyboard Shortcuts** lists every key, in groups: files, editing, text, paragraphs, notes and comments, and the window and menus. It also lists what can be typed as text, such as **#** and a space for a heading, **-** and a space for a bulleted list, **>** and a space for a block quotation, or two asterisks around words for bold. **Help → License Notices** shows the licenses of the libraries 1st Draft is built with. **Esc** or **Close** returns to the text.

Some keys worth knowing: **Alt+Up** and **Alt+Down** move the paragraph up or down. **Ctrl+Alt+1** to **Ctrl+Alt+6** make a heading, and **Ctrl+Alt+0** returns to Body Text. **Ctrl+Shift+B** makes a block quotation and **Ctrl+Alt+C** a code block. **Ctrl+Shift+8**, **Ctrl+Shift+7** and **Ctrl+Shift+9** start a bulleted list, a numbered list and a checklist. **Ctrl+Shift+V** pastes as plain text. Backspace straight after a typed shortcut gives back the characters as you typed them.

## Rebuild and verify

Install a current Node.js LTS release and run these commands inside **source**.

~~~sh
npm ci
npm start
npm run dist
~~~

The release build writes **release/1st-Draft.exe**. Copy the project’s **Themes** and **Styles** folders beside the rebuilt executable to include the sample themes and style sets. The development machine downloads build dependencies. End users only need the Windows executable.

~~~sh
npm test
npm test -- verify-print verify-endnotes
~~~

**npm test** bundles the editor once and then runs each GUI check in **tests** in turn, reporting which passed. Name one or more checks to run only those. Each check can also be run on its own from the project folder, for example **node tests/verify-print.mjs** after **npm run bundle**.

The list revision check exercises the real right-click menus and clipboard, and imports **tests/writer-list-numbering.odt**. To compare all 85 list labels as rendered by the editor and LibreOffice, set **FD_TEST_OUTPUT** when running **tests/verify-list-revision.mjs**, then pass that folder to **python tests/verify-list-labels.py**.

The review/import check generates a Writer document from **tests/writer-sample.fodt** with LibreOffice and uses **pdftotext** to inspect PDF output. Set **FD_WRITER_ODT** to a preconverted copy of that fixture to skip conversion. Set **FD_RICH_ODT** to the manuscript produced by **tests/verify-styles-odt.mjs** to exercise the rich import round-trip.

The GUI checks launch Electron. Use a desktop session or Xvfb on Linux. The optional **tests/verify-odt-writer.py** check opens the generated test document with LibreOffice, saves another ODT and verifies the result. Set **FD_TEST_OUTPUT** to an empty directory when running **tests/verify-native-odt.mjs**. Run **python tests/verify-writer-notes.py** with that directory to have Writer reopen the mixed notes and check their actual placement in PDF. The Python checks accept **--schema-dir** when local ODF 1.3 Relax NG schemas are available.

The window and menu check exercises the visible menus, focus, selections, spelling, keyboard commands, and the bundled light and dark palettes. On Linux, set **FD_SPELL_DICTIONARY** to a local English Chromium .bdic file if **/usr/share/hunspell-bdic/en_US.bdic** is unavailable. The check uses Poppler’s **pdftotext**.

The theme preset check uses the supplied **Themes** folder and Poppler’s **pdftoppm** to compare the same manuscript in all six new palettes. The appearance check also requires **pdftoppm**. It compares the complete rendered sheet in both themes, including its margins and authored colors.

The print check writes four PDFs to its own output folder and reports its path. Run **python tests/verify-print-layout.py** with that folder to measure the paper, margins, footer positions and page breaks. It uses Poppler’s **pdftotext**. To compare a draft exported to PDF with the same draft sent through a PDF printer at 100% on Letter, pass **--compare-native** followed by both filenames.

**tests/verify-1-1-style-previews.mjs** compares the menus and Styles panel with the manuscript, including changes to a style and both buttons for creating styles.

**tests/verify-1-3-section-breaks.mjs** checks section breaks: adding and removing them, the keys beside them, their notes, numbers that restart or keep running, and what the clipboard, HTML, PDF, ODT and Word files hold. It opens **tests/writer-sections.odt**, a document from Writer with two sections that collect their notes. It reads the words of the PDF with **pdftotext** where that is installed.

**tests/verify-1-2-2.mjs** checks saves and recovery copies while a file is locked, documents that are already open or share a name, the snapshot on closing, spacing and tables from Word, header columns in ODT, and how often large documents are copied for recovery.

**tests/verify-1-2-1.mjs** checks toolbar alignment, wrapping, preview, saved preferences and synchronization between windows. It also checks the save indicator through imports, failed and canceled saves, clean copies and edits made while saving.

**tests/verify-1-2.mjs** checks word and selection formatting, manual overrides, character effects, paragraph shading, text highlighting, style updates, ODT reopening and Word export.

**tests/verify-1-1.mjs** checks the side panels, paragraph and character style actions, searches and replacements across the manuscript and both note types, Undo and Redo, reopening the saved ODT and the layout of the blank window after **Ctrl+W**.

Three checks cover the 1.0.0 changes. **tests/verify-window-restore.mjs** covers the windows of a restored session: one window and several, a kept draft, a draft recovered after a crash, an empty window, maximized and minimized windows, and records that are damaged or point off the screen. The display these checks run on has no window manager, so nothing there is ever really maximized; the check starts 1st Draft through a small stand-in that reports a maximized window the way a desktop does. **tests/verify-built-in-styles.mjs** covers the seven styles of a new document: what the Style menus offer, how Block Quote, Code Block and Heading 4 look and behave, and how a paragraph leaves a quotation. **tests/verify-character-follow.mjs** covers character styles that follow their paragraph, in the dialog, on screen and in ODT, Word and HTML files.

Four checks cover the 3.11.0 changes. **tests/verify-help.mjs** presses every key that **Help → Keyboard Shortcuts** lists, and fails if the page lists one it has no check for. **tests/verify-open-files.mjs** opens plain text in several encodings and the five Rich Text fixtures in **tests** (**rich-text-word.rtf** and the others, in the dialects of Word, WordPad, TextEdit and Writer), drops files on a window, and asks for a recent file that has been deleted. **tests/verify-kept-settings.mjs** checks the Settings pages and that the zoom, Smart Typography and the ignored words come back in the next session. **tests/verify-fix-list.mjs** covers the rest of that release’s list, item by item.

The editor uses Stilo Editor 0.5.0 and ProseMirror. The code is organized as follows.

- **main.js** starts the app. The main process lives in **main**: **windows.js** (document windows, closing and quitting), **documents.js** (open, save, export, print), **menu.js**, **preferences.js**, **presets.js** (theme and style files), **session-flow.js** and **session.js** (session restore and crash recovery), **fonts.js** (the Fonts folder), **paths.js** (the portable folders beside the executable), **recents.js**, **snapshots.js** (dated snapshots in Backup) and **file-io.js** (safe writes).
- **preload.js** is the only bridge between the editor window and the main process.
- **shared** holds code used by both sides: **theme.js** (the theme format) and **file-types.js** (document extensions, and telling Markdown, HTML, Rich Text and plain text apart).
- **src** is the editor window. **renderer.js** wires it together. **src/style-catalog.js** defines the style file format, **src/named-styles.js** applies named styles, **src/styles.js** implements their dialogs, **src/style-clipboard.js** handles paste and **src/odt.js** writes the OpenDocument package. **src/endnote-model.js** and **src/endnotes-ui.js** manage notes, and **src/section-break.js** the section breaks that list them. **find.js**, **statusbar.js**, **recovery.js** and **html-file.js** hold Find and Replace, the word count and zoom, recovery snapshots and HTML export. **docx-export.js** writes Word documents with the **docx** library, and **docx-import.js** reads them with **mammoth**. **text-import.js** and **rtf-import.js** read plain text and Rich Text, and **file-drop.js** opens documents dropped on the window. **help.js** builds the Help dialog, **tabs.js** the pages of Help and Settings, and **title-case.js** is Title Case.
- **tests** holds the checks and their fixtures.

The build generates third-party notices in **dist/THIRD-PARTY-NOTICES.txt**, which **Help → License Notices** shows. The Microsoft Fluent UI System Icons license is also in **build/fluent-icons-LICENSE.txt**. The build also bundles this file as the user guide, as far as **Rebuild and verify**, so rebuild after editing it.

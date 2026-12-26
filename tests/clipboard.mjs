// The system clipboard as text and HTML, through the app's main process.
export const writeClipboard = (app, { text, html }) => app.evaluate(({ clipboard, ClipboardItem }, [text, html]) => {
  const data = {};
  if (text !== null) data['text/plain'] = text;
  if (html !== null) data['text/html'] = html;
  return clipboard.write([new ClipboardItem(data)]);
}, [text ?? null, html ?? null]);

// Waits a moment for a copy that is still on its way. '' when there is none.
export const readClipboard = (app, type = 'text/plain', wait = 2000) => app.evaluate(async ({ clipboard }, [type, wait]) => {
  for (const end = Date.now() + wait; ; await new Promise(r => setTimeout(r, 15))) {
    for (const item of await clipboard.read())
      if (item.types.includes(type)) return (await item.getType(type)).text();
    if (Date.now() >= end) return '';
  }
}, [type, wait]);

/**
 * Saves text as a file through the browser's normal download. `doc` is the document the button was
 * clicked in (the main window or the second-screen window), so the download belongs to the window the
 * operator is actually using.
 */
export function downloadText(doc: Document, filename: string, mime: string, text: string): void {
  const blob = new Blob([text], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = doc.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  doc.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

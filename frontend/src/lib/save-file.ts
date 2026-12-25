/** True on a phone or tablet whose share sheet accepts this file. */
export function canShareFile(file: File) {
  return window.matchMedia("(pointer: coarse)").matches && !!navigator.canShare?.({ files: [file] });
}

export function downloadToDevice(file: File) {
  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url;
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/**
 * Phones: the share sheet (Save to Files / Photos, Telegram, print...). Elsewhere, or if sharing is refused:
 * a download. False when the person closed the share sheet. Call it straight from a tap: phones only open the
 * share sheet right after one, so the file must be ready before.
 */
export async function shareOrDownload(file: File): Promise<boolean> {
  if (canShareFile(file)) {
    try {
      await navigator.share({ files: [file], title: file.name });
      return true;
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return false;
    }
  }
  downloadToDevice(file);
  return true;
}

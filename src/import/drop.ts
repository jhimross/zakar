// Files dragged in from the desktop. A DataTransfer is emptied once the drop event ends, so capture
// its entries synchronously here; the importer (lazy-loaded, it pulls in JSZip) reads them afterwards.

export interface DroppedItems { entries: FileSystemEntry[]; files: File[] }

/** True while the drag carries files from outside the app (not a page or notebook being moved). */
export const hasFiles = (dt: DataTransfer | null) => !!dt && Array.from(dt.types).includes('Files');

export function captureDrop(dt: DataTransfer): DroppedItems {
  const entries = Array.from(dt.items).map((i) => i.webkitGetAsEntry?.()).filter(Boolean) as FileSystemEntry[];
  return { entries, files: Array.from(dt.files) };
}

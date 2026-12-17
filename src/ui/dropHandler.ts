import { importImageFile, type ImportContext, type ImportResult } from '../tools/imageImport';
import type { Vec2 } from '../scene/types';
import { readDroppedFile } from '../platform/io';

export interface DropHandlerOptions {
  target: HTMLElement;
  /** Converts a screen point (client coordinates) to Workspace coordinates. */
  toWorkspace: (clientX: number, clientY: number) => Vec2;
  getContext: () => Omit<ImportContext, 'decodeSize'>;
  /** Called per file with its result, e.g. to show an error toast. */
  onResult?: (result: ImportResult, file: File) => void;
}

/** Decodes pixel size with the browser. */
export async function decodeSizeInBrowser(bytes: Uint8Array, mime: string): Promise<{ width: number; height: number }> {
  const bmp = await createImageBitmap(new Blob([bytes as BlobPart], { type: mime }));
  const size = { width: bmp.width, height: bmp.height };
  bmp.close();
  return size;
}

/** Wires dragover/drop on `target`. Returns a function that removes the listeners. */
export function attachDropHandler(o: DropHandlerOptions): () => void {
  const onDragOver = (e: DragEvent) => {
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    const files = Array.from(e.dataTransfer?.files ?? []);
    const at = o.toWorkspace(e.clientX, e.clientY);
    void (async () => {
      for (const file of files) {
        const result = await importImageFile(await readDroppedFile(file), at, {
          ...o.getContext(),
          decodeSize: decodeSizeInBrowser,
        });
        o.onResult?.(result, file);
      }
    })();
  };
  o.target.addEventListener('dragover', onDragOver);
  o.target.addEventListener('drop', onDrop);
  return () => {
    o.target.removeEventListener('dragover', onDragOver);
    o.target.removeEventListener('drop', onDrop);
  };
}

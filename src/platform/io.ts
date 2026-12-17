/**
 * Thin platform I/O adapter.
 *
 * Inside the Tauri v2 shell it uses the native dialog + fs plugins; in a plain browser it falls
 * back to <input type="file"> and Blob downloads. Tauri plugin modules are imported lazily and only
 * after `isTauri()` returns true, so browser builds never call Tauri APIs.
 */
import { isTauri } from '@tauri-apps/api/core';

export interface FileFilter {
  name: string;
  extensions: string[];
}

export interface OpenedFile {
  name: string;
  bytes: Uint8Array;
  /** Absolute path in Tauri; undefined in the browser. */
  path?: string;
}

export interface SavedFile {
  /** Absolute path in Tauri; undefined in the browser (download). */
  path?: string;
}

export const LAMLITE_FILTER: FileFilter = { name: 'Lamina Lite document', extensions: ['lamlite'] };

/** Save-dialog filters for every export format. */
export const EXPORT_FILTERS = {
  png: { name: 'PNG image', extensions: ['png'] },
  jpg: { name: 'JPEG image', extensions: ['jpg', 'jpeg'] },
  webp: { name: 'WebP image', extensions: ['webp'] },
  svg: { name: 'SVG vector image', extensions: ['svg'] },
  pdf: { name: 'PDF document', extensions: ['pdf'] },
} satisfies Record<string, FileFilter>;

const MIME_BY_EXT: Record<string, string> = {
  lamlite: 'application/octet-stream',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  pdf: 'application/pdf',
};

/** True when running inside the Tauri v2 desktop shell. Safe to call in any browser. */
export function inDesktopShell(): boolean {
  try {
    return isTauri();
  } catch {
    return false;
  }
}

function extOf(name: string): string {
  const i = name.lastIndexOf('.');
  return i < 0 ? '' : name.slice(i + 1).toLowerCase();
}

function baseName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

function toBytes(data: Uint8Array | string): Uint8Array {
  return typeof data === 'string' ? new TextEncoder().encode(data) : data;
}

function browserDownload(bytes: Uint8Array, name: string): void {
  const type = MIME_BY_EXT[extOf(name)] ?? 'application/octet-stream';
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Revoke after the click has been handled so the download is not cancelled.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Minimal typing for the File System Access API (Chrome, Edge); not in TypeScript's DOM lib. */
interface SaveFilePickerWindow {
  showSaveFilePicker?: (options: {
    suggestedName?: string;
    types?: { description: string; accept: Record<string, string[]> }[];
  }) => Promise<{ createWritable(): Promise<{ write(data: BlobPart): Promise<void>; close(): Promise<void> }> }>;
}

/**
 * Browser save: a real Save dialog with a file-type list where supported (Chrome, Edge),
 * otherwise a plain download. Returns false if the user cancelled the dialog.
 */
async function browserSave(bytes: Uint8Array, name: string, filters: FileFilter[]): Promise<boolean> {
  const picker = (window as unknown as SaveFilePickerWindow).showSaveFilePicker;
  if (picker) {
    try {
      const handle = await picker({
        suggestedName: name,
        types: filters.map((f) => ({
          description: f.name,
          accept: { [MIME_BY_EXT[f.extensions[0] ?? ''] ?? 'application/octet-stream']: f.extensions.map((e) => `.${e}`) },
        })),
      });
      const writable = await handle.createWritable();
      await writable.write(bytes as BlobPart);
      await writable.close();
      return true;
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return false; // user cancelled
      // Any other failure (e.g. lost user activation): fall back to a download.
    }
  }
  browserDownload(bytes, name);
  return true;
}

function browserPick(accept: string): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.onchange = () => resolve(input.files?.[0] ?? null);
    // Some browsers fire 'cancel'; others never resolve, which is harmless.
    input.addEventListener('cancel', () => resolve(null));
    input.click();
  });
}

async function nativeSave(bytes: Uint8Array, suggestedName: string, filters: FileFilter[], existingPath?: string): Promise<SavedFile | null> {
  const [{ save }, { writeFile }] = await Promise.all([
    import('@tauri-apps/plugin-dialog'),
    import('@tauri-apps/plugin-fs'),
  ]);
  const path = existingPath ?? (await save({ defaultPath: suggestedName, filters }));
  if (!path) return null;
  await writeFile(path, bytes);
  return { path };
}

/** Lets the user choose a `.lamlite` file and returns its bytes, or null if cancelled. */
export async function openProjectFile(): Promise<OpenedFile | null> {
  if (inDesktopShell()) {
    const [{ open }, { readFile }] = await Promise.all([
      import('@tauri-apps/plugin-dialog'),
      import('@tauri-apps/plugin-fs'),
    ]);
    const picked = await open({ multiple: false, directory: false, filters: [LAMLITE_FILTER] });
    const path = Array.isArray(picked) ? picked[0] : picked;
    if (!path) return null;
    return { name: baseName(path), bytes: await readFile(path), path };
  }
  const file = await browserPick('.lamlite,application/json,application/zip');
  if (!file) return null;
  return { name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) };
}

/**
 * Writes a `.lamlite` document. With `existingPath` (Tauri only) it overwrites silently,
 * otherwise it asks for a location. Returns null if the user cancelled.
 */
export async function saveProjectFile(data: Uint8Array | string, suggestedName: string, existingPath?: string): Promise<SavedFile | null> {
  const bytes = toBytes(data);
  const name = suggestedName.toLowerCase().endsWith('.lamlite') ? suggestedName : `${suggestedName}.lamlite`;
  if (inDesktopShell()) return nativeSave(bytes, name, [LAMLITE_FILTER], existingPath);
  return (await browserSave(bytes, name, [LAMLITE_FILTER])) ? {} : null;
}

/** Exports SVG, PNG, JPG, WebP or PDF bytes. Returns null if the user cancelled. */
export async function exportBinaryFile(data: Uint8Array | string | Blob, suggestedName: string, filters: FileFilter[]): Promise<SavedFile | null> {
  const bytes = data instanceof Blob ? new Uint8Array(await data.arrayBuffer()) : toBytes(data);
  if (inDesktopShell()) return nativeSave(bytes, suggestedName, filters);
  return (await browserSave(bytes, suggestedName, filters)) ? {} : null;
}

/** Reads a drag-and-dropped file. Works the same in the browser and in the Tauri WebView. */
export async function readDroppedFile(file: File): Promise<{ name: string; type: string; bytes: Uint8Array }> {
  return { name: file.name, type: file.type, bytes: new Uint8Array(await file.arrayBuffer()) };
}

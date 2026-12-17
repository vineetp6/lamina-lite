import type { Document } from '../scene/types';
import type { AssetStore } from './assets';
import { deserialize, serialize, serializeBundle } from './serializer';
import { openProjectFile, saveProjectFile } from '../platform/io';

export interface SaveOptions {
  /** Write a zip bundle (JSON + asset files) instead of single JSON. */
  bundle?: boolean;
  fileName?: string;
  /** Overwrite this path without asking (desktop shell only). */
  existingPath?: string;
}

export function encodeForSave(doc: Document, assets: AssetStore, opts: SaveOptions = {}): Uint8Array | string {
  return opts.bundle ? serializeBundle(doc, assets) : serialize(doc, assets);
}

/** Saves through the platform adapter. Resolves the saved path (desktop), `''` (browser download) or null if cancelled. */
export async function saveDocument(doc: Document, assets: AssetStore, opts: SaveOptions = {}): Promise<string | null> {
  const saved = await saveProjectFile(encodeForSave(doc, assets, opts), opts.fileName ?? 'untitled.lamlite', opts.existingPath);
  if (!saved) return null;
  return saved.path ?? '';
}

/** Parse a File/Blob chosen by the user. Throws LamliteFormatError on bad input; touches no open Document. */
export async function loadFromFile(file: Blob): Promise<{ doc: Document; assets: AssetStore }> {
  return deserialize(new Uint8Array(await file.arrayBuffer()));
}

/** Opens through the platform adapter. Resolves null if cancelled; throws LamliteFormatError on bad input. */
export async function openDocument(): Promise<{ doc: Document; assets: AssetStore; name: string; path?: string } | null> {
  const file = await openProjectFile();
  if (!file) return null;
  return { ...deserialize(file.bytes), name: file.name, path: file.path };
}

/** An open document plus its in-memory store, history (max 50 steps) and assets. */
import { History } from '../history/history';
import { AssetStore } from '../io/assets';
import { createDocument } from '../scene/document';
import { newId } from '../scene/ids';
import { addPage } from '../scene/pages';
import { SceneStore } from '../scene/store';
import type { Document, Layer } from '../scene/types';
import { ObservableHistory } from './observableHistory';

export interface Session {
  store: SceneStore;
  history: ObservableHistory;
  assets: AssetStore;
  fileName: string;
  /** Path on disk when opened or saved in the desktop shell. */
  path?: string;
}

export function newLayer(name = 'Layer 1'): Layer {
  return { id: newId('lyr'), name, visible: true, locked: false, opacity: 1, blend: 'normal', children: [] };
}

/** A fresh document with one A4-landscape-ish Page and one Layer; history starts empty. */
export function newSession(): Session {
  const store = new SceneStore(createDocument());
  addPage(new History(store), store, { name: 'Page 1', w: 1123, h: 794 });
  store.add(newLayer(), null);
  return { store, history: new ObservableHistory(store), assets: new AssetStore(store.document.assets), fileName: 'untitled.lamlite' };
}

/** Wraps a loaded document. Guarantees at least one Page and one Layer. */
export function loadedSession(doc: Document, assets: AssetStore, fileName: string, path?: string): Session {
  const store = new SceneStore(doc);
  if (doc.pages.length === 0) addPage(new History(store), store, { name: 'Page 1' });
  if (doc.layers.length === 0) store.add(newLayer(), null);
  // Keep asset refs and the document in sync (AssetStore writes into the refs record it is given).
  const synced = new AssetStore(doc.assets);
  for (const hash of Object.keys(doc.assets)) {
    const bytes = assets.getBytes(hash);
    if (bytes) synced.setBytes(hash, bytes);
  }
  return { store, history: new ObservableHistory(store), assets: synced, fileName, path };
}

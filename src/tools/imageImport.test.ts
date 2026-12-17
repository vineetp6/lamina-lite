import { describe, expect, it } from 'vitest';
import { History } from '../history/history';
import { AssetStore } from '../io/assets';
import { Renderer, type RenderContext } from '../render/renderer';
import { createViewport } from '../render/viewport';
import { SceneStore } from '../scene/store';
import type { Document, ImageObj, Layer } from '../scene/types';
import { DEFAULT_IMAGE_ADJUST } from '../scene/types';
import { importImageFile, sniffImageMime, type ImportContext } from './imageImport';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2]);
const WEBP = new Uint8Array([...'RIFF'].map((c) => c.charCodeAt(0)).concat([0, 0, 0, 0], [...'WEBP'].map((c) => c.charCodeAt(0)), [9]));

function setup(locked = false) {
  const layer: Layer = { id: 'L1', name: 'L1', visible: true, locked, opacity: 1, blend: 'normal', children: [] };
  const doc: Document = { version: 1, id: 'd', pages: [], layers: [layer], swatches: [], textStyles: [], assets: {} };
  const store = new SceneStore(doc);
  const history = new History(store);
  const assets = new AssetStore(doc.assets);
  const ctx: ImportContext = { store, history, assets, layerId: 'L1', pageId: 'p1', decodeSize: async () => ({ width: 100, height: 40 }) };
  return { doc, store, history, assets, ctx, layer };
}

describe('sniffImageMime', () => {
  it('recognizes PNG, JPEG and WebP and rejects others', () => {
    expect(sniffImageMime(PNG)).toBe('image/png');
    expect(sniffImageMime(JPG)).toBe('image/jpeg');
    expect(sniffImageMime(WEBP)).toBe('image/webp');
    expect(sniffImageMime(new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0, 0, 0, 0, 0, 0]))).toBeNull();
  });
});

describe('importImageFile', () => {
  it.each([
    ['a.png', 'image/png', PNG],
    ['a.jpg', 'image/jpeg', JPG],
    ['a.webp', 'image/webp', WEBP],
  ])('imports %s centered on the drop point as one Command', async (name, type, bytes) => {
    const { ctx, layer, doc, history } = setup();
    const r = await importImageFile({ name, type, bytes }, { x: 200, y: 100 }, ctx);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const n = layer.children[0] as ImageObj;
    expect(layer.children).toHaveLength(1);
    expect(n.type).toBe('image');
    expect(n.transform).toEqual([1, 0, 0, 1, 150, 80]);
    expect(n.crop).toBeNull();
    expect(n.clipFrameId).toBeNull();
    expect(n.adjust).toEqual(DEFAULT_IMAGE_ADJUST);
    expect(doc.assets[n.assetId]?.mime).toBe(type);
    history.undo();
    expect(layer.children).toHaveLength(0);
  });

  it('rejects unsupported types without changing the scene', async () => {
    const { ctx, layer, assets } = setup();
    const gif = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0, 0, 0, 0, 0, 0]);
    const r = await importImageFile({ name: 'a.gif', type: 'image/gif', bytes: gif }, { x: 0, y: 0 }, ctx);
    expect(r.ok).toBe(false);
    expect(layer.children).toHaveLength(0);
    expect(assets.size).toBe(0);
  });

  it('rejects a file whose MIME does not match its bytes', async () => {
    const { ctx, layer } = setup();
    const r = await importImageFile({ name: 'x.png', type: 'image/png', bytes: new Uint8Array([1, 2, 3, 4]) }, { x: 0, y: 0 }, ctx);
    expect(r.ok).toBe(false);
    expect(layer.children).toHaveLength(0);
  });

  it('rejects undecodable images', async () => {
    const { ctx, layer } = setup();
    ctx.decodeSize = async () => { throw new Error('bad'); };
    const r = await importImageFile({ name: 'a.png', type: 'image/png', bytes: PNG }, { x: 0, y: 0 }, ctx);
    expect(r.ok).toBe(false);
    expect(layer.children).toHaveLength(0);
  });

  it('stores identical bytes once', async () => {
    const { ctx, assets, layer } = setup();
    await importImageFile({ name: 'a.png', type: 'image/png', bytes: PNG }, { x: 0, y: 0 }, ctx);
    const r = await importImageFile({ name: 'b.png', type: 'image/png', bytes: PNG }, { x: 5, y: 5 }, ctx);
    expect(assets.size).toBe(1);
    expect(layer.children).toHaveLength(2);
    expect(r.ok && r.deduped).toBe(true);
  });
});

describe('Renderer image drawing', () => {
  function render(opacity: number, cached: boolean) {
    const calls: string[] = [];
    let alpha = 1;
    const ctx = {
      fillStyle: '', strokeStyle: '', lineWidth: 1, lineCap: '', lineJoin: '',
      get globalAlpha() { return alpha; }, set globalAlpha(v: number) { alpha = v; },
      save() {}, restore() {}, setTransform() {}, fillRect() {}, clearRect() {},
      transform: (...a: number[]) => calls.push(`transform(${a.join(',')})`),
      drawImage: (_s: unknown, ...a: number[]) => calls.push(`drawImage(${a.join(',')}) alpha=${alpha}`),
    } as unknown as RenderContext;
    const img: ImageObj = {
      id: 'i', pageId: 'p1', transform: [1, 0, 0, 1, 10, 20], opacity, blend: 'normal', type: 'image', assetId: 'h',
      crop: null, imageTransform: [1, 0, 0, 1, 0, 0], clipFrameId: null, adjust: { ...DEFAULT_IMAGE_ADJUST },
    };
    const layer: Layer = { id: 'L', name: 'L', visible: true, locked: false, opacity: 0.5, blend: 'normal', children: [img] };
    const doc: Document = { version: 1, id: 'd', pages: [], layers: [layer], swatches: [], textStyles: [], assets: {} };
    new Renderer({
      ctx, getDocument: () => doc, getViewport: () => createViewport(),
      imageCache: { get: (h) => (cached && h === 'h' ? { source: {}, width: 30, height: 15 } : undefined) },
    }).render();
    return calls;
  }

  it('draws a cached image with its transform and combined opacity', () => {
    const calls = render(0.5, true);
    expect(calls).toContain('transform(1,0,0,1,10,20)');
    expect(calls).toContain('drawImage(0,0,30,15) alpha=0.25');
  });

  it('skips images that are not in the cache', () => {
    expect(render(1, false).some((c) => c.startsWith('drawImage'))).toBe(false);
  });
});

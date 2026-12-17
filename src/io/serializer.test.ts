import { describe, it, expect } from 'vitest';
import { AssetStore } from './assets';
import { deserialize, LamliteFormatError, serialize, serializeBundle } from './serializer';
import { createDocument } from '../scene/document';
import type { Document, ImageObj, PathObj } from '../scene/types';

const I = [1, 0, 0, 1, 0, 0] as [number, number, number, number, number, number];

async function build(): Promise<{ doc: Document; assets: AssetStore }> {
  const doc = createDocument();
  const assets = new AssetStore(doc.assets);
  const { hash } = await assets.addAsset(new Uint8Array([1, 2, 3, 250, 251]), 'image/png', 'a.png');
  doc.pages.push({ id: 'p1', name: 'P', x: 0, y: 0, w: 100, h: 100, grid: { margins: { t: 0, r: 0, b: 0, l: 0 }, columns: 1, gutter: 0 } });
  const path: PathObj = {
    id: 'n1', pageId: 'p1', transform: I, opacity: 1, blend: 'normal', type: 'path', closed: true,
    anchors: [{ p: { x: 1.2346, y: 2 }, in: { x: 0, y: 0 }, out: { x: 3, y: 4.5 }, type: 'smooth', independent: false }],
    style: { fill: { kind: 'solid', color: '#fff' }, stroke: null },
  };
  const img: ImageObj = {
    id: 'n2', pageId: 'p1', transform: I, opacity: 1, blend: 'normal', type: 'image', assetId: hash,
    crop: null, imageTransform: I, clipFrameId: 'n1', adjust: { brightness: 1, contrast: 1, saturation: 1, blur: 0 },
  };
  doc.layers.push({ id: 'l1', name: 'L', visible: true, locked: false, opacity: 1, blend: 'normal', children: [path, img] });
  return { doc, assets };
}

describe('serializer', () => {
  it('is byte-identical when serialized twice, regardless of key order', async () => {
    const { doc, assets } = await build();
    const a = serialize(doc, assets);
    expect(serialize(doc, assets)).toBe(a);
    const reordered = JSON.parse(JSON.stringify(doc, (_k, v) => v)) as Document;
    reordered.pages = [{ ...reordered.pages[0]!, h: 100 }];
    expect(serialize(reordered, assets)).toBe(a);
    expect(serializeBundle(doc, assets)).toEqual(serializeBundle(doc, assets));
  });

  it('round-trips JSON, including assets and 4-decimal rounding', async () => {
    const { doc, assets } = await build();
    const out = deserialize(serialize(doc, assets));
    const expected = JSON.parse(JSON.stringify(doc)) as Document;
    ((expected.layers[0]!.children[0] as PathObj).anchors[0]!.p.x) = 1.2346;
    expect(out.doc).toEqual(expected);
    expect(out.doc.version).toBe(1);
    const hash = Object.keys(doc.assets)[0]!;
    expect(Array.from(out.assets.getBytes(hash)!)).toEqual([1, 2, 3, 250, 251]);
  });

  it('rounds numbers to 4 decimals', async () => {
    const { doc, assets } = await build();
    (doc.layers[0]!.children[0] as PathObj).anchors[0]!.p.x = 1.234567;
    const out = deserialize(serialize(doc, assets));
    expect((out.doc.layers[0]!.children[0] as PathObj).anchors[0]!.p.x).toBe(1.2346);
  });

  it('round-trips a zip bundle and stores each asset once', async () => {
    const { doc, assets } = await build();
    const zip = serializeBundle(doc, assets);
    const out = deserialize(zip);
    const hash = Object.keys(doc.assets)[0]!;
    expect(Array.from(out.assets.getBytes(hash)!)).toEqual([1, 2, 3, 250, 251]);
    expect(out.doc).toEqual(deserialize(serialize(doc, assets)).doc);
    const text = new TextDecoder('latin1').decode(zip);
    expect(text.split('assets/' + hash).length - 1).toBe(2); // local header + central directory
  });

  it('rejects malformed input with LamliteFormatError', async () => {
    const { doc, assets } = await build();
    expect(() => deserialize('not json')).toThrow(LamliteFormatError);
    expect(() => deserialize('[]')).toThrow(/expected an object/);
    expect(() => deserialize(new Uint8Array([0x50, 0x4b, 1, 2]))).toThrow(LamliteFormatError);
    const env = JSON.parse(serialize(doc, assets));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const mut = (f: (e: any) => void) => { const e = structuredClone(env); f(e); return JSON.stringify(e); };
    expect(() => deserialize(mut((e) => { e.version = 2; }))).toThrow(/Unsupported .*version 2/);
    expect(() => deserialize(mut((e) => { delete e.version; }))).toThrow(/version/);
    expect(() => deserialize(mut((e) => { delete e.document.pages; }))).toThrow(/document\.pages/);
    expect(() => deserialize(mut((e) => { e.document.layers[0].children[0].type = 'blob'; }))).toThrow(/type/);
    expect(() => deserialize(mut((e) => { e.document.layers[0].children[0].pageId = 'zz'; }))).toThrow(/unknown page/);
    expect(() => deserialize(mut((e) => { e.document.layers[0].children[1].assetId = 'zz'; }))).toThrow(/unknown asset/);
    expect(() => deserialize(mut((e) => { e.document.layers[0].children[1].clipFrameId = 'zz'; }))).toThrow(/unknown node/);
    expect(() => deserialize(mut((e) => { e.assetData[Object.keys(e.assetData)[0]!] = '***'; }))).toThrow(/base64/);
  });

  it('does not mutate the open document on failure', async () => {
    const { doc, assets } = await build();
    const before = JSON.stringify(doc);
    expect(() => deserialize('{"version":9}')).toThrow(LamliteFormatError);
    expect(JSON.stringify(doc)).toBe(before);
    expect(assets.size).toBe(1);
  });
});

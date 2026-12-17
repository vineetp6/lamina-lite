import { describe, expect, it } from 'vitest';
import { PDFArray, PDFDocument, PDFRawStream, PDFRef, decodePDFRawStream } from 'pdf-lib';
import { AssetStore } from '../io/assets';
import type { Anchor, Document, GroupObj, ImageObj, Layer, Page, PathObj } from '../scene/types';
import { exportPdf, parseColor } from './pdf';

const corner = (x: number, y: number): Anchor => ({
  p: { x, y }, in: { x, y }, out: { x, y }, type: 'corner', independent: false,
});
const grid = { margins: { t: 0, r: 0, b: 0, l: 0 }, columns: 1, gutter: 0 };
const pages: Page[] = [
  { id: 'p1', name: 'A', x: 0, y: 0, w: 200, h: 100, grid },
  { id: 'p2', name: 'B', x: 300, y: 0, w: 120, h: 340, grid },
];
const path = (id: string, pageId: string, over: Partial<PathObj> = {}): PathObj => ({
  id, pageId, transform: [1, 0, 0, 1, 0, 0], opacity: 1, blend: 'normal', type: 'path',
  anchors: [corner(10, 10), corner(50, 10), corner(50, 50)], closed: true,
  style: { fill: { kind: 'swatch', swatchId: 's1' }, stroke: null }, ...over,
});
const layer = (children: Layer['children']): Layer => ({
  id: 'L', name: 'L', visible: true, locked: false, opacity: 1, blend: 'normal', children,
});
const docOf = (layers: Layer[]): Document => ({
  version: 1, id: 'd', pages, layers, textStyles: [], assets: {},
  swatches: [{ id: 's1', name: 'red', paint: { kind: 'solid', color: '#ff0000' } }],
});

// 1x1 red PNG
const PNG = Uint8Array.from(atob(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
), (c) => c.charCodeAt(0));

async function contentOf(bytes: Uint8Array, index: number): Promise<string> {
  const pdf = await PDFDocument.load(bytes);
  const contents = pdf.getPage(index).node.Contents();
  if (!contents) return '';
  const refs = contents instanceof PDFArray ? contents.asArray() : [contents];
  const parts = refs.map((r) => {
    const stream = pdf.context.lookup(r as PDFRef) as PDFRawStream;
    return new TextDecoder('latin1').decode(decodePDFRawStream(stream).decode());
  });
  return parts.join('\n');
}
describe('exportPdf', () => {
  it('writes one page per Page, in order, sized to the Page', async () => {
    const bytes = await exportPdf(docOf([layer([path('a', 'p1')])]), new AssetStore());
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(2);
    expect(pdf.getPage(0).getSize()).toEqual({ width: 200, height: 100 });
    expect(pdf.getPage(1).getSize()).toEqual({ width: 120, height: 340 });
  });

  it('draws Béziers with a y-flip and resolved swatch color', async () => {
    const bytes = await exportPdf(docOf([layer([path('a', 'p1')])]), new AssetStore());
    const c = await contentOf(bytes, 0);
    expect(c).toContain('1 0 0 -1 0 100 cm'); // flip: page.y + h
    expect(c).toMatch(/1 0 0 rg/);
    expect(c).toMatch(/ c\b/);
    expect((await contentOf(bytes, 1)).includes(' rg')).toBe(false);
  });

  it('includes Master Elements on other Pages at the same page-relative position', async () => {
    const master: GroupObj = {
      id: 'g', pageId: 'p1', transform: [1, 0, 0, 1, 0, 0], opacity: 1, blend: 'normal',
      type: 'group', master: true, children: [path('m', 'p1')],
    };
    const bytes = await exportPdf(docOf([layer([master])]), new AssetStore());
    expect(await contentOf(bytes, 1)).toContain('1 0 0 -1 0 340 cm'); // flip -300 plus master offset +300
    expect(await contentOf(bytes, 1)).toContain('10 10 m');
    expect(await contentOf(bytes, 1)).toContain(' rg');
  });

  it('honors opacity with an ExtGState', async () => {
    const bytes = await exportPdf(docOf([layer([path('a', 'p1', { opacity: 0.5 })])]), new AssetStore());
    const pdf = await PDFDocument.load(bytes);
    expect(await contentOf(bytes, 0)).toContain('/GS');
    expect(pdf.context.enumerateIndirectObjects().some(([, o]) => String(o).includes('/ca 0.5'))).toBe(true);
  });

  it('embeds PNG images and skips WebP without a converter', async () => {
    const store = new AssetStore();
    const png = await store.addAsset(PNG, 'image/png');
    const webp = await store.addAsset(Uint8Array.of(1, 2, 3), 'image/webp');
    const img = (assetId: string): ImageObj => ({
      id: assetId, pageId: 'p1', transform: [10, 0, 0, 10, 0, 0], opacity: 1, blend: 'normal',
      type: 'image' as const, assetId, crop: null, imageTransform: [1, 0, 0, 1, 0, 0], clipFrameId: null,
      adjust: { brightness: 1, contrast: 1, saturation: 1, blur: 0 },
    });
    const doc = docOf([layer([img(png.hash), img(webp.hash)])]);
    const bytes = await exportPdf(doc, store);
    const c = await contentOf(bytes, 0);
    expect(c.match(/\/Img\S* Do/g)).toHaveLength(1);
  });
});

describe('parseColor', () => {
  it('parses short, long and alpha hex', () => {
    expect(parseColor('#f00')).toEqual({ r: 1, g: 0, b: 0, a: 1 });
    expect(parseColor('#00ff0080').g).toBe(1);
    expect(parseColor('#00ff0080').a).toBeCloseTo(0.5, 1);
  });
});

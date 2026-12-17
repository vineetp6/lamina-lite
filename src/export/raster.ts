import type { Document, Id, Layer, Node, Page } from '../scene/types';
import { Renderer, type RenderContext } from '../render/renderer';
import type { ImageCache } from '../render/renderer';

/** Raster export (Req 28). Uses the same Renderer code path as the editor so blend modes match. */

export type RasterFormat = 'png' | 'jpg' | 'webp';
export type RasterScale = 1 | 2;

export const MAX_CANVAS_DIMENSION = 16384;
export const MAX_CANVAS_AREA = 268_435_456; // 16384 * 16384

export class ExportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ExportError';
  }
}

export interface ExportCanvas {
  width: number;
  height: number;
  getContext(type: '2d'): RenderContext | null;
}

export type CanvasFactory = (width: number, height: number) => ExportCanvas;
export type CanvasEncoder = (canvas: ExportCanvas, mimeType: string, quality?: number) => Promise<Blob | Uint8Array>;

export interface CanvasLimits {
  maxDimension: number;
  maxArea: number;
}

export interface RasterExportOptions {
  format: RasterFormat;
  scale: RasterScale;
  /** Page to export. Its rect is mapped to the canvas. */
  page: Page;
  /** Export only these nodes (a selection). Everything else is left out. */
  nodeIds?: readonly Id[];
  /** Region to export in workspace units. Defaults to the page rect. Use for a selection's bounds. */
  rect?: { x: number; y: number; w: number; h: number };
  /** Encoder quality for JPG and WebP, 0..1. */
  quality?: number;
  createCanvas?: CanvasFactory;
  encode?: CanvasEncoder;
  limits?: Partial<CanvasLimits>;
  imageCache?: ImageCache;
}

export const MIME_TYPES: Record<RasterFormat, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  webp: 'image/webp',
};

/** Pixel size of an export: round(size * scale), at least 1. */
export function rasterSize(w: number, h: number, scale: RasterScale): { width: number; height: number } {
  return {
    width: Math.max(1, Math.round(w * scale)),
    height: Math.max(1, Math.round(h * scale)),
  };
}

/** Throws ExportError when the size cannot be allocated. Runs before any canvas is created. */
export function checkCanvasLimits(width: number, height: number, limits: Partial<CanvasLimits> = {}): void {
  const maxDimension = limits.maxDimension ?? MAX_CANVAS_DIMENSION;
  const maxArea = limits.maxArea ?? MAX_CANVAS_AREA;
  if (!Number.isFinite(width) || !Number.isFinite(height) || width < 1 || height < 1) {
    throw new ExportError(`Invalid export size ${width}x${height}.`);
  }
  if (width > maxDimension || height > maxDimension) {
    throw new ExportError(`Export size ${width}x${height} exceeds the maximum canvas dimension of ${maxDimension}px. Try a smaller scale.`);
  }
  if (width * height > maxArea) {
    throw new ExportError(`Export size ${width}x${height} exceeds the maximum canvas area. Try a smaller scale.`);
  }
}

const defaultCreateCanvas: CanvasFactory = (width, height) => {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(width, height) as unknown as ExportCanvas;
  if (typeof document !== 'undefined') {
    const c = document.createElement('canvas');
    c.width = width;
    c.height = height;
    return c as unknown as ExportCanvas;
  }
  throw new ExportError('No canvas implementation is available.');
};

const defaultEncode: CanvasEncoder = (canvas, mimeType, quality) => {
  const c = canvas as unknown as {
    convertToBlob?: (o: { type: string; quality?: number }) => Promise<Blob>;
    toBlob?: (cb: (b: Blob | null) => void, type: string, quality?: number) => void;
  };
  if (typeof c.convertToBlob === 'function') return c.convertToBlob({ type: mimeType, quality });
  if (typeof c.toBlob === 'function') {
    return new Promise((resolve, reject) => {
      c.toBlob!((b) => (b ? resolve(b) : reject(new ExportError('The browser could not encode the image.'))), mimeType, quality);
    });
  }
  return Promise.reject(new ExportError('The canvas cannot be encoded.'));
};

/** Keeps only the selected nodes (and the groups and layers that hold them). */
function filterNodes(children: Node[], ids: ReadonlySet<Id>, keepAll: boolean): Node[] {
  const out: Node[] = [];
  for (const n of children) {
    if (!('type' in n)) continue; // nested layers are not drawn by the renderer
    const selected = keepAll || ids.has(n.id);
    if (n.type === 'group') {
      const kids = filterNodes(n.children, ids, selected);
      if (selected || kids.length > 0) out.push({ ...n, children: kids });
    } else if (selected) {
      out.push(n);
    }
  }
  return out;
}

/** Builds the document the renderer draws: one page, no grid guides, optional selection filter. */
function exportDocument(doc: Document, page: Page, nodeIds?: readonly Id[]): Document {
  const ids = nodeIds ? new Set(nodeIds) : null;
  const layers: Layer[] = ids
    ? doc.layers.map((l) => ({ ...l, children: filterNodes(l.children, ids, false) }))
    : doc.layers;
  const cleanPage: Page = { ...page, grid: { margins: { t: 0, r: 0, b: 0, l: 0 }, columns: 1, gutter: 0 } };
  return { ...doc, pages: [cleanPage], layers };
}

/** Renders to a canvas and encodes it. Throws ExportError (and produces nothing) when limits are exceeded. */
export async function exportRaster(doc: Document, opts: RasterExportOptions): Promise<Blob | Uint8Array> {
  const rect = opts.rect ?? opts.page;
  const { width, height } = rasterSize(rect.w, rect.h, opts.scale);
  checkCanvasLimits(width, height, opts.limits);

  const canvas = (opts.createCanvas ?? defaultCreateCanvas)(width, height);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new ExportError('Could not create a drawing context.');

  if (opts.format === 'jpg') {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
  }

  // Map the rect to the canvas: screen = world * scale + pan.
  const viewport = { zoom: opts.scale, panX: -rect.x * opts.scale, panY: -rect.y * opts.scale };
  const exportDoc = exportDocument(doc, opts.page, opts.nodeIds);
  const renderer = new Renderer({
    ctx,
    getDocument: () => exportDoc,
    getViewport: () => viewport,
    // JPG keeps its white fill (no clear); PNG and WebP start transparent.
    getSize: opts.format === 'jpg' ? undefined : () => ({ width, height }),
    pageColor: opts.format === 'jpg' ? '#ffffff' : 'rgba(0,0,0,0)',
    imageCache: opts.imageCache,
  });
  renderer.render();

  const quality = opts.format === 'png' ? undefined : opts.quality ?? 0.92;
  return (opts.encode ?? defaultEncode)(canvas, MIME_TYPES[opts.format], quality);
}

export function rasterFileName(pageName: string, format: RasterFormat, scale: RasterScale): string {
  const safe = pageName.replace(/[^\w.-]+/g, '_') || 'page';
  return `${safe}${scale === 2 ? '@2x' : ''}.${format}`;
}

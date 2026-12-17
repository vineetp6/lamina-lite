import {
  PDFDocument, PDFName, PDFNumber, LineCapStyle, LineJoinStyle,
  pushGraphicsState, popGraphicsState, concatTransformationMatrix, moveTo, appendBezierCurve,
  closePath, fill, stroke, setFillingRgbColor, setStrokingRgbColor, setLineWidth,
  setLineCap, setLineJoin, setDashPattern, clip, endPath, drawObject, setGraphicsState, rectangle,
  type PDFImage, type PDFPage, type PDFOperator,
} from 'pdf-lib';
import type { AssetStore } from '../io/assets';
import { resolveMasters } from '../scene/masters';
import { multiply } from '../scene/matrix';
import type {
  Anchor, Document, ImageObj, Layer, Matrix, Node, Paint, Page, PathObj, StrokeStyle,
} from '../scene/types';
import { convertToPath } from '../tools/primitives';

/**
 * Multi-page PDF export (Req 29). One PDF page per Page, in order, sized to the Page's w x h.
 *
 * Coordinates: workspace y grows down, PDF y grows up. Each page starts with a flip matrix that
 * maps workspace (x, y) to ((x - page.x), page.h - (y - page.y)), then node transforms apply on top.
 *
 * Supported: paths and primitives (as cubic Béziers), groups, layer/group/node opacity, solid
 * fills and strokes, swatch references, dash/cap/join, center and inside stroke alignment,
 * Master Elements, PNG and JPEG images (with crop).
 *
 * Documented fallbacks:
 * - Linear gradients use their first stop color (flat fill).
 * - Outside stroke alignment is drawn as a center stroke.
 * - Blend modes, image adjustments, clipping frames and text frames are not exported.
 * - WebP images are embedded only when `options.convertWebp` converts them to PNG/JPEG;
 *   otherwise they are skipped. Images with missing bytes are skipped.
 */

export interface PdfExportOptions {
  /** Converts unsupported image bytes (WebP) to PNG or JPEG. Returns null to skip the image. */
  convertWebp?: (bytes: Uint8Array) => Promise<{ bytes: Uint8Array; mime: 'image/png' | 'image/jpeg' } | null>;
}

const MAX_DEPTH = 8;
const clamp01 = (n: number): number => (Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 1);

interface Rgba { r: number; g: number; b: number; a: number }

/** Parses #rgb, #rgba, #rrggbb, #rrggbbaa and a few names. Unknown input becomes black. */
export function parseColor(input: string): Rgba {
  const s = input.trim().toLowerCase();
  if (s === 'transparent') return { r: 0, g: 0, b: 0, a: 0 };
  if (s === 'white') return { r: 1, g: 1, b: 1, a: 1 };
  let hex = s.startsWith('#') ? s.slice(1) : '';
  if ((hex.length === 3 || hex.length === 4) && /^[0-9a-f]+$/.test(hex)) {
    hex = [...hex].map((c) => c + c).join('');
  }
  if ((hex.length === 6 || hex.length === 8) && /^[0-9a-f]+$/.test(hex)) {
    const v = (i: number): number => parseInt(hex.slice(i, i + 2), 16) / 255;
    return { r: v(0), g: v(2), b: v(4), a: hex.length === 8 ? v(6) : 1 };
  }
  return { r: 0, g: 0, b: 0, a: 1 };
}

function resolvePaint(doc: Document, paint: Paint | null | undefined, depth = 0): Rgba | null {
  if (!paint) return null;
  if (paint.kind === 'solid') return parseColor(paint.color);
  if (paint.kind === 'linear') {
    const first = paint.stops[0];
    return first ? parseColor(first.color) : null;
  }
  if (depth >= MAX_DEPTH) return null;
  const sw = doc.swatches.find((s) => s.id === paint.swatchId);
  return sw ? resolvePaint(doc, sw.paint, depth + 1) : null;
}

interface PageCtx {
  doc: Document;
  assets: AssetStore;
  pdf: PDFDocument;
  page: Page;
  pdfPage: PDFPage;
  ops: PDFOperator[];
  gsCache: Map<string, PDFName>;
  images: Map<string, PDFImage | null>;
  options: PdfExportOptions;
}

const fin = (n: number): number => (Number.isFinite(n) ? n : 0);

const cm = (m: Matrix): PDFOperator =>
  concatTransformationMatrix(fin(m[0]), fin(m[1]), fin(m[2]), fin(m[3]), fin(m[4]), fin(m[5]));

function graphicsState(ctx: PageCtx, fillAlpha: number, strokeAlpha: number): PDFOperator {
  const ca = clamp01(fillAlpha);
  const CA = clamp01(strokeAlpha);
  const key = `${ca}|${CA}`;
  let name = ctx.gsCache.get(key);
  if (!name) {
    const dict = ctx.pdf.context.obj({ Type: 'ExtGState', ca: PDFNumber.of(ca), CA: PDFNumber.of(CA) });
    name = ctx.pdfPage.node.newExtGState('GS', dict);
    ctx.gsCache.set(key, name);
  }
  return setGraphicsState(name);
}

function tracePath(ops: PDFOperator[], anchors: readonly Anchor[], closed: boolean): void {
  const first = anchors[0];
  if (!first) return;
  ops.push(moveTo(fin(first.p.x), fin(first.p.y)));
  const count = closed ? anchors.length : anchors.length - 1;
  for (let i = 0; i < count; i++) {
    const a = anchors[i]!;
    const b = anchors[(i + 1) % anchors.length]!;
    ops.push(appendBezierCurve(
      fin(a.out.x), fin(a.out.y), fin(b.in.x), fin(b.in.y), fin(b.p.x), fin(b.p.y),
    ));
  }
  if (closed && anchors.length > 1) ops.push(closePath());
}

const CAPS = { butt: LineCapStyle.Butt, round: LineCapStyle.Round, square: LineCapStyle.Projecting } as const;
const JOINS = { miter: LineJoinStyle.Miter, round: LineJoinStyle.Round, bevel: LineJoinStyle.Bevel } as const;

function drawPath(ctx: PageCtx, path: PathObj, parent: Matrix, opacity: number): void {
  if (path.anchors.length === 0) return;
  const { doc, ops } = ctx;
  const fillColor = resolvePaint(doc, path.style.fill);
  const s: StrokeStyle | null = path.style.stroke;
  const strokeColor = s && s.width > 0 ? resolvePaint(doc, s.paint) : null;
  const alpha = clamp01(opacity * clamp01(path.opacity));
  const fillA = fillColor ? alpha * fillColor.a : 0;
  const strokeA = strokeColor ? alpha * strokeColor.a : 0;
  if (!fillColor && !strokeColor) return;

  ops.push(pushGraphicsState(), cm(multiply(parent, path.transform)));
  const closed = path.closed && path.anchors.length > 1;

  if (fillColor) {
    ops.push(graphicsState(ctx, fillA, 0), setFillingRgbColor(fillColor.r, fillColor.g, fillColor.b));
    tracePath(ops, path.anchors, path.closed);
    ops.push(fill());
  }
  if (s && strokeColor) {
    ops.push(pushGraphicsState());
    const inside = closed && s.align === 'inside';
    if (inside) {
      // Clip to the outline and stroke at double width so only the inner half shows.
      tracePath(ops, path.anchors, true);
      ops.push(clip(), endPath());
    }
    ops.push(
      graphicsState(ctx, 0, strokeA),
      setStrokingRgbColor(strokeColor.r, strokeColor.g, strokeColor.b),
      setLineWidth(fin(inside ? s.width * 2 : s.width)),
      setLineCap(CAPS[s.cap]),
      setLineJoin(JOINS[s.join]),
    );
    if (s.dash.length > 0 && s.dash.some((d) => d > 0)) ops.push(setDashPattern(s.dash.map(fin), 0));
    tracePath(ops, path.anchors, path.closed);
    ops.push(stroke(), popGraphicsState());
  }
  ops.push(popGraphicsState());
}

async function loadImage(ctx: PageCtx, hash: string): Promise<PDFImage | null> {
  if (ctx.images.has(hash)) return ctx.images.get(hash) ?? null;
  let result: PDFImage | null = null;
  try {
    let bytes = ctx.assets.getBytes(hash);
    let mime = (ctx.doc.assets[hash] ?? ctx.assets.refs[hash])?.mime ?? '';
    if (bytes && mime === 'image/webp' && ctx.options.convertWebp) {
      const converted = await ctx.options.convertWebp(bytes);
      if (converted) { bytes = converted.bytes; mime = converted.mime; } else bytes = undefined;
    }
    if (bytes && mime === 'image/png') result = await ctx.pdf.embedPng(bytes);
    else if (bytes && (mime === 'image/jpeg' || mime === 'image/jpg')) result = await ctx.pdf.embedJpg(bytes);
  } catch {
    result = null; // undecodable image: skip it
  }
  ctx.images.set(hash, result);
  return result;
}

async function drawImage(ctx: PageCtx, node: ImageObj, parent: Matrix, opacity: number): Promise<void> {
  const img = await loadImage(ctx, node.assetId);
  if (!img) return;
  const ref = ctx.doc.assets[node.assetId] ?? ctx.assets.refs[node.assetId];
  const W = ref?.width ?? img.width;
  const H = ref?.height ?? img.height;
  let cx = 0, cy = 0, cw = W, ch = H;
  if (node.crop) {
    cx = Math.min(W, Math.max(0, fin(node.crop.x)));
    cy = Math.min(H, Math.max(0, fin(node.crop.y)));
    cw = Math.min(W, Math.max(cx, cx + Math.max(0, fin(node.crop.w)))) - cx;
    ch = Math.min(H, Math.max(cy, cy + Math.max(0, fin(node.crop.h)))) - cy;
    if (cw <= 0 || ch <= 0) return;
  }
  const alpha = clamp01(opacity * clamp01(node.opacity));
  const name = ctx.pdfPage.node.newXObject('Img', img.ref);
  ctx.ops.push(
    pushGraphicsState(), cm(multiply(parent, node.transform)),
    graphicsState(ctx, alpha, alpha),
    rectangle(0, 0, cw, ch), clip(), endPath(),
    // Image space is y-up; the working space is y-down, so flip the unit square.
    cm([W, 0, 0, -H, -cx, cy + H]),
    drawObject(name),
    popGraphicsState(),
  );
}

async function drawNode(ctx: PageCtx, node: Node, parent: Matrix, opacity: number): Promise<void> {
  if ('visible' in node) return; // nested layers are not part of the model
  switch (node.type) {
    case 'path':
      drawPath(ctx, node, parent, opacity);
      break;
    case 'rect':
    case 'ellipse':
    case 'line':
    case 'polygon':
      drawPath(ctx, { ...convertToPath(node), id: node.id }, parent, opacity);
      break;
    case 'group': {
      const m = multiply(parent, node.transform);
      const o = opacity * clamp01(node.opacity);
      for (const c of node.children) await drawNode(ctx, c, m, o);
      break;
    }
    case 'image':
      await drawImage(ctx, node, parent, opacity);
      break;
    default:
      break; // text frames are not exported
  }
}

async function drawLayer(ctx: PageCtx, layer: Layer, flip: Matrix, masters: Map<string, Matrix>): Promise<void> {
  if (!layer.visible) return;
  const lo = clamp01(layer.opacity);
  for (const child of layer.children) {
    if ('visible' in child) continue;
    if (child.pageId === ctx.page.id) {
      await drawNode(ctx, child, flip, lo);
    } else {
      const offset = masters.get(child.id);
      if (offset) await drawNode(ctx, child, multiply(flip, offset), lo);
    }
  }
}

/**
 * Exports every Page of `doc` as one PDF, in order. Async because pdf-lib embeds and saves
 * asynchronously. `assets` supplies image bytes keyed by asset hash.
 */
export async function exportPdf(
  doc: Document, assets: AssetStore, options: PdfExportOptions = {},
): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const images = new Map<string, PDFImage | null>();
  for (const page of doc.pages) {
    const w = Math.max(1, fin(page.w));
    const h = Math.max(1, fin(page.h));
    const pdfPage = pdf.addPage([w, h]);
    const ctx: PageCtx = {
      doc, assets, pdf, page, pdfPage, ops: [], gsCache: new Map(), images, options,
    };
    const flip: Matrix = [1, 0, 0, -1, -page.x, page.y + h];
    const masters = new Map<string, Matrix>(
      resolveMasters(doc, page).map((m) => [m.group.id, m.transform]),
    );
    for (const layer of doc.layers) await drawLayer(ctx, layer, flip, masters);
    if (ctx.ops.length > 0) pdfPage.pushOperators(pushGraphicsState(), ...ctx.ops, popGraphicsState());
  }
  return pdf.save();
}

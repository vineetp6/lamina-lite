import type { Anchor, BlendMode, Document, Layer, Matrix, Node, Paint, PathObj, PrimitiveObj, StrokeStyle, TextFrame } from '../scene/types';
import { primitiveAnchors } from '../tools/primitives';
import { tracePath, type PathContext } from './drawPath';
import { drawClippedImage, findNodeInDoc } from './clip';
import { blendToComposite, buildFilterString, drawImageWithCrop } from './filters';
import { drawGridOverlay } from './gridOverlay';
import type { Viewport } from './viewport';
import { resolveMasters, type ResolvedMaster } from '../scene/masters';
import { fontString, layoutText, resolveFrameStyle, type MeasureText } from '../scene/text';

/** Canvas 2D subset used by the renderer. A fake implementing this is enough for tests. */
export interface RenderContext extends PathContext {
  fillStyle: unknown;
  strokeStyle: unknown;
  lineWidth: number;
  lineCap: string;
  lineJoin: string;
  globalAlpha: number;
  save(): void;
  restore(): void;
  setTransform(a: number, b: number, c: number, d: number, e: number, f: number): void;
  transform(a: number, b: number, c: number, d: number, e: number, f: number): void;
  setLineDash(segments: number[]): void;
  fill(): void;
  clip(rule?: 'nonzero' | 'evenodd'): void;
  rect(x: number, y: number, w: number, h: number): void;
  createLinearGradient(x0: number, y0: number, x1: number, y1: number): { addColorStop(offset: number, color: string): void };
  stroke(): void;
  fillRect(x: number, y: number, w: number, h: number): void;
  clearRect(x: number, y: number, w: number, h: number): void;
  drawImage(image: unknown, dx: number, dy: number, dw: number, dh: number): void;
  drawImage(image: unknown, sx: number, sy: number, sw: number, sh: number, dx: number, dy: number, dw: number, dh: number): void;
  globalCompositeOperation: string;
  /** Canvas filter string (Adjustments). Optional: absent in some environments. */
  filter?: string;
  /** Text drawing (optional so non-text fakes still satisfy the interface). */
  font?: string;
  textBaseline?: string;
  textAlign?: string;
  letterSpacing?: string;
  fillText?(text: string, x: number, y: number): void;
  measureText?(text: string): { width: number };
}

/** A decoded image ready to draw, with its natural pixel size. */
export interface CachedImage { source: unknown; width: number; height: number }
/** Looks up decoded images by asset hash. Returns undefined while not yet loaded. */
export interface ImageCache { get(hash: string): CachedImage | undefined }

export type FrameScheduler = (callback: () => void) => unknown;

export interface RendererOptions {
  ctx: RenderContext;
  getDocument: () => Document;
  getViewport: () => Viewport;
  /** Canvas size in device pixels, used to clear the surface. */
  getSize?: () => { width: number; height: number };
  /** Defaults to requestAnimationFrame. */
  schedule?: FrameScheduler;
  pageColor?: string;
  /** Decoded images keyed by asset hash. Images missing from the cache are skipped. */
  imageCache?: ImageCache;
}

const clamp01 = (n: number) => (Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 1);

function isLayer(n: Node): n is Layer {
  return !('type' in n);
}

/**
 * Draws Pages, then Layers in order. `invalidate()` marks the scene dirty and
 * schedules at most one redraw per frame (Req 3.4).
 */
export class Renderer {
  private readonly o: RendererOptions;
  private dirty = false;
  private pending = false;

  constructor(options: RendererOptions) {
    this.o = options;
  }

  /** Marks the scene dirty and schedules a single redraw for the next frame. */
  invalidate(): void {
    this.dirty = true;
    if (this.pending) return;
    this.pending = true;
    const schedule = this.o.schedule ?? ((cb: () => void) => requestAnimationFrame(cb));
    schedule(() => {
      this.pending = false;
      if (!this.dirty) return;
      this.dirty = false;
      this.render();
    });
  }

  /** Draws the whole scene synchronously. */
  render(): void {
    const { ctx } = this.o;
    const doc = this.o.getDocument();
    const v = this.o.getViewport();
    const size = this.o.getSize?.();

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (size) ctx.clearRect(0, 0, size.width, size.height);
    ctx.setTransform(v.zoom, 0, 0, v.zoom, v.panX, v.panY);

    for (const page of doc.pages) {
      ctx.fillStyle = this.o.pageColor ?? '#ffffff';
      ctx.fillRect(page.x, page.y, page.w, page.h);
    }
    const masters = doc.pages.flatMap((p) => resolveMasters(doc, p));
    for (const layer of doc.layers) this.drawLayer(layer, doc, masters.filter((m) => m.layerId === layer.id));
    for (const page of doc.pages) drawGridOverlay(ctx, page, v.zoom); // Grid guides (Req 23.2)

    ctx.restore();
  }

  private drawLayer(layer: Layer, doc: Document, masters: ResolvedMaster[] = []): void {
    if (!layer.visible) return; // hides descendants too (Req 5.4)
    const alpha = clamp01(layer.opacity);
    for (const child of layer.children) this.drawNode(child, doc, alpha, layer.blend);
    // Master Elements repeat on the other Pages (Req 24).
    for (const m of masters) {
      this.o.ctx.save();
      applyMatrix(this.o.ctx, m.transform);
      this.drawNode(m.group, doc, alpha, layer.blend);
      this.o.ctx.restore();
    }
  }

  /** Applies the effective blend mode (own, else inherited), then draws the node (Req 20). */
  private drawNode(node: Node, doc: Document, parentAlpha: number, parentBlend: BlendMode = 'normal'): void {
    if (isLayer(node)) return;
    const { ctx } = this.o;
    const blend = node.blend && node.blend !== 'normal' ? node.blend : parentBlend;
    ctx.save();
    ctx.globalCompositeOperation = blendToComposite(blend);
    this.drawNodeBody(node, doc, parentAlpha, blend);
    ctx.restore();
  }

  private drawNodeBody(node: Exclude<Node, Layer>, doc: Document, parentAlpha: number, blend: BlendMode): void {
    const { ctx } = this.o;
    const alpha = parentAlpha * clamp01(node.opacity);
    switch (node.type) {
      case 'path':
        ctx.save();
        applyMatrix(ctx, node.transform);
        ctx.globalAlpha = alpha;
        this.drawPathObj(node, doc);
        ctx.restore();
        break;
      case 'group':
        ctx.save();
        applyMatrix(ctx, node.transform);
        for (const c of node.children) this.drawNode(c, doc, alpha, blend);
        ctx.restore();
        break;
      case 'rect':
      case 'ellipse':
      case 'line':
      case 'polygon': {
        ctx.save();
        applyMatrix(ctx, node.transform);
        ctx.globalAlpha = alpha;
        const { anchors, closed } = primitiveAnchors(node as PrimitiveObj);
        this.drawOutline(anchors, closed, (node as PrimitiveObj).style, doc);
        ctx.restore();
        break;
      }
      case 'image': {
        const img = this.o.imageCache?.get(node.assetId);
        if (!img) break;
        ctx.save(); // filter applies to the image only (Req 21.2)
        ctx.filter = buildFilterString(node.adjust);
        if (node.clipFrameId && drawClippedImage(ctx, node, findNodeInDoc(doc, node.clipFrameId), img, alpha)) {
          ctx.restore();
          break;
        }
        applyMatrix(ctx, node.transform);
        ctx.globalAlpha = alpha;
        drawImageWithCrop(ctx, img.source, img.width, img.height, node.crop);
        ctx.restore();
        break;
      }
      case 'text':
        ctx.save();
        applyMatrix(ctx, node.transform);
        ctx.globalAlpha = alpha;
        this.drawTextFrame(node);
        ctx.restore();
        break;
      default:
        break;
    }
  }

  /** Draws a text frame in its local space: one fillText per line, area frames clipped, overflow marked (Req 25). */
  private drawTextFrame(node: TextFrame): void {
    const { ctx } = this.o;
    if (!ctx.fillText) return;
    const measure: MeasureText = (text, font) => {
      if (!ctx.measureText) return text.length * parseFloat(font.split(' ')[1] ?? '16') * 0.6;
      ctx.font = font;
      if (ctx.letterSpacing !== undefined) ctx.letterSpacing = '0px';
      return ctx.measureText(text).width;
    };
    const layout = layoutText(node, measure, resolveFrameStyle(node, this.o.getDocument()));
    const area = node.kind === 'area';
    if (area) {
      ctx.beginPath();
      ctx.rect(0, 0, layout.width, layout.height);
      ctx.clip();
    }
    ctx.fillStyle = '#000000';
    ctx.font = fontString(layout.style);
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    if (ctx.letterSpacing !== undefined) ctx.letterSpacing = `${layout.style.letterSpacing}px`;
    for (const l of layout.lines) ctx.fillText(l.text, l.x, l.baseline);
    if (area && layout.overflow) {
      const s = 8;
      ctx.fillStyle = '#e03131';
      ctx.fillRect(layout.width - s, layout.height - s, s, s);
    }
  }

  private drawPathObj(obj: PathObj, doc: Document): void {
    this.drawOutline(obj.anchors, obj.closed, obj.style, doc);
  }

  /** Fills, then strokes an outline given in the current local coordinate space. */
  private drawOutline(anchors: readonly Anchor[], closed: boolean, style: { fill: Paint | null; stroke: StrokeStyle | null }, doc: Document): void {
    const { ctx } = this.o;
    const fill = resolvePaint(ctx, style.fill, doc);
    const stroke = style.stroke;
    const strokePaint = stroke ? resolvePaint(ctx, stroke.paint, doc) : null;
    const hasStroke = !!stroke && strokePaint !== null && stroke.width > 0;
    if (fill === null && !hasStroke) return;
    tracePath(ctx, anchors, closed);
    if (fill !== null) {
      ctx.fillStyle = fill;
      ctx.fill();
    }
    if (!stroke || strokePaint === null || !hasStroke) return;
    ctx.strokeStyle = strokePaint;
    ctx.lineCap = stroke.cap;
    ctx.lineJoin = stroke.join;
    ctx.setLineDash(stroke.dash);
    // Inside/outside alignment only applies to closed outlines.
    const align = closed ? stroke.align : 'center';
    if (align === 'center') {
      ctx.lineWidth = stroke.width;
      ctx.stroke();
      return;
    }
    // Stroke at double width, keeping only the half inside (or outside) the outline.
    ctx.save();
    if (align === 'inside') {
      ctx.clip();
    } else {
      ctx.beginPath();
      ctx.rect(-CLIP_EXTENT, -CLIP_EXTENT, CLIP_EXTENT * 2, CLIP_EXTENT * 2);
      tracePath(ctx, anchors, closed, false);
      ctx.clip('evenodd');
      tracePath(ctx, anchors, closed);
    }
    ctx.lineWidth = stroke.width * 2;
    ctx.stroke();
    ctx.restore();
  }
}

const CLIP_EXTENT = 1e7;

function applyMatrix(ctx: RenderContext, m: Matrix): void {
  ctx.transform(m[0], m[1], m[2], m[3], m[4], m[5]);
}

/** Resolves a paint (following swatches) to a color string or a canvas gradient; null if unpaintable. */
function resolvePaint(ctx: RenderContext, paint: Paint | null, doc: Document, depth = 0): unknown {
  if (!paint) return null;
  if (paint.kind === 'solid') return paint.color;
  if (paint.kind === 'linear') {
    const g = ctx.createLinearGradient(paint.from.x, paint.from.y, paint.to.x, paint.to.y);
    for (const s of paint.stops) g.addColorStop(Math.min(1, Math.max(0, s.offset)), s.color);
    return g;
  }
  if (paint.kind === 'swatch' && depth < 8) {
    const sw = doc.swatches.find((s) => s.id === paint.swatchId);
    return sw ? resolvePaint(ctx, sw.paint, doc, depth + 1) : null;
  }
  return null;
}

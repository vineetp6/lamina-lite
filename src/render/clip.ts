import { invert } from '../scene/matrix';
import type { Document, ImageObj, Layer, Matrix, Node, PathObj, PrimitiveObj } from '../scene/types';
import { primitiveAnchors } from '../tools/primitives';
import { tracePath } from './drawPath';
import { drawImageWithCrop } from './filters';
import type { CachedImage, RenderContext } from './renderer';

// Vector clipping masks (Req 19.1-19.4). Kept apart from renderer.ts to limit merge surface.

export type ClipFrame = PathObj | PrimitiveObj;

export function isClipFrame(n: Node | undefined): n is ClipFrame {
  if (!n || !('type' in n)) return false;
  return n.type === 'path' || n.type === 'rect' || n.type === 'ellipse' || n.type === 'line' || n.type === 'polygon';
}

/** Finds a node by id anywhere in the document's layer tree. */
export function findNodeInDoc(doc: Document, id: string): Node | undefined {
  const walk = (children: readonly Node[]): Node | undefined => {
    for (const c of children) {
      if (c.id === id) return c;
      const kids = 'children' in c ? (c as Layer).children : undefined;
      if (kids) {
        const f = walk(kids);
        if (f) return f;
      }
    }
    return undefined;
  };
  return walk(doc.layers);
}

const mul = (m: Matrix, n: Matrix): Matrix => {
  const [a1, b1, c1, d1, e1, f1] = m;
  const [a2, b2, c2, d2, e2, f2] = n;
  return [
    a1 * a2 + c1 * b2, b1 * a2 + d1 * b2,
    a1 * c2 + c1 * d2, b1 * c2 + d1 * d2,
    a1 * e2 + c1 * f2 + e1, b1 * e2 + d1 * f2 + f1,
  ];
};

/**
 * Draws `node` clipped to the outline of `frame`. Returns false (drawing nothing)
 * when the frame is missing or not a Path/Primitive, so the caller can fall back to
 * a plain draw. Expects the ctx to be in the same space as the node's parent.
 */
export function drawClippedImage(
  ctx: RenderContext,
  node: ImageObj,
  frame: Node | undefined,
  img: CachedImage,
  alpha: number,
): boolean {
  if (!isClipFrame(frame)) return false;
  const inv = invert(frame.transform);
  if (!inv) return false;
  const { anchors, closed } = frame.type === 'path' ? frame : primitiveAnchors(frame);
  ctx.save();
  ctx.transform(...frame.transform);
  tracePath(ctx, anchors, closed);
  ctx.clip();
  ctx.transform(...inv);
  ctx.transform(...mul(node.transform, node.imageTransform));
  ctx.globalAlpha = alpha;
  drawImageWithCrop(ctx, img.source, img.width, img.height, node.crop);
  ctx.restore();
  return true;
}

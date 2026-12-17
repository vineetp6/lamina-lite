import type {
  Anchor, Document, Id, Layer, Matrix, Node, Paint, Page, PathObj, StrokeStyle, Vec2,
} from '../scene/types';
import { applyToPoint } from '../scene/matrix';
import { convertToPath } from '../tools/primitives';

/**
 * SVG export (Req 27). Pure string generation, no DOM.
 *
 * Supported: paths and primitives (converted to paths), groups, layers (opacity, blend),
 * solid and linear fills/strokes, swatch references, dash/cap/join and transforms.
 * Not exported: images and text frames (skipped).
 *
 * Stroke alignment: `center` maps to a plain stroke. `inside` is a stroke of double width
 * clipped to the outline with a clipPath. `outside` is a double-width stroke masked with the
 * outline subtracted (a mask, since SVG has no inverse clip). Open paths and `line`
 * primitives have no interior, so they fall back to `center`.
 */

export interface SvgExportOptions {
  /** Export one Page: viewBox is the page rect and only nodes on that page (plus masters) are written. */
  page?: Page;
  /** Export only these layers (with their full contents). */
  layerIds?: readonly Id[];
  /** Export only these nodes (and the ancestor groups needed to place them). */
  nodeIds?: readonly Id[];
}

const MAX_DEPTH = 8;
const HUGE = 1e6;

/** Rounds to 2 decimals and strips trailing zeros ("1.50" -> "1.5", "-0" -> "0"). */
export function formatNumber(n: number): string {
  if (!Number.isFinite(n)) return '0';
  const r = Math.round(n * 100) / 100;
  if (r === 0) return '0';
  return String(r);
}

/** Builds minified absolute path data (M, C, Z) for the given anchors. */
export function pathData(anchors: readonly Anchor[], closed: boolean): string {
  const first = anchors[0];
  if (!first) return '';
  const f = formatNumber;
  let d = `M${f(first.p.x)} ${f(first.p.y)}`;
  const count = closed ? anchors.length : anchors.length - 1;
  for (let i = 0; i < count; i++) {
    const a = anchors[i]!;
    const b = anchors[(i + 1) % anchors.length]!;
    d += `C${f(a.out.x)} ${f(a.out.y)} ${f(b.in.x)} ${f(b.in.y)} ${f(b.p.x)} ${f(b.p.y)}`;
  }
  if (closed && anchors.length > 1) d += 'Z';
  return d;
}

/**
 * Parses path data produced by `pathData` (absolute M, C, Z) back into anchors.
 * Anchors whose handles coincide with the point are `corner`, others `smooth`.
 */
export function parsePathData(d: string): { anchors: Anchor[]; closed: boolean } {
  const tokens = d.match(/[MCZ]|-?\d*\.?\d+(?:e[-+]?\d+)?/gi) ?? [];
  const anchors: Anchor[] = [];
  let closed = false;
  let i = 0;
  const num = (): number => Number(tokens[i++]);
  const pt = (x: number, y: number): Vec2 => ({ x, y });
  while (i < tokens.length) {
    const cmd = tokens[i++]!.toUpperCase();
    if (cmd === 'M') {
      const p = pt(num(), num());
      anchors.push({ p, in: { ...p }, out: { ...p }, type: 'corner', independent: false });
    } else if (cmd === 'C') {
      const c1 = pt(num(), num());
      const c2 = pt(num(), num());
      const p = pt(num(), num());
      anchors[anchors.length - 1]!.out = c1;
      anchors.push({ p, in: c2, out: { ...p }, type: 'corner', independent: false });
    } else if (cmd === 'Z') {
      closed = true;
    }
  }
  if (closed && anchors.length > 1) {
    const first = anchors[0]!;
    const last = anchors[anchors.length - 1]!;
    if (last.p.x === first.p.x && last.p.y === first.p.y) {
      first.in = last.in;
      anchors.pop();
    }
  }
  for (const a of anchors) {
    const flat = a.in.x === a.p.x && a.in.y === a.p.y && a.out.x === a.p.x && a.out.y === a.p.y;
    a.type = flat ? 'corner' : 'smooth';
  }
  return { anchors, closed };
}

const esc = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const isIdentity = (m: Matrix): boolean =>
  m[0] === 1 && m[1] === 0 && m[2] === 0 && m[3] === 1 && m[4] === 0 && m[5] === 0;

function matrixAttr(m: Matrix): string {
  // Matrix entries keep more precision than coordinates so rotations stay accurate.
  const g = (n: number): string => {
    if (!Number.isFinite(n)) return '0';
    const r = Math.round(n * 1e4) / 1e4;
    return r === 0 ? '0' : String(r);
  };
  return ` transform="matrix(${m.map(g).join(' ')})"`;
}

interface Ctx {
  doc: Document;
  defs: string[];
  n: number;
  selection: { layers: Set<Id>; nodes: Set<Id> } | null;
  page: Page | null;
}

function resolvePaint(ctx: Ctx, paint: Paint | null | undefined, depth = 0): Paint | null {
  if (!paint) return null;
  if (paint.kind !== 'swatch') return paint;
  if (depth >= MAX_DEPTH) return null;
  const sw = ctx.doc.swatches.find((s) => s.id === paint.swatchId);
  return sw ? resolvePaint(ctx, sw.paint, depth + 1) : null;
}

/** Returns an SVG paint value (color or url(#id)); registers gradients in defs. */
function paintValue(ctx: Ctx, paint: Paint | null | undefined): string {
  const p = resolvePaint(ctx, paint);
  if (!p) return 'none';
  if (p.kind === 'solid') return esc(p.color);
  if (p.kind === 'linear') {
    const id = `g${++ctx.n}`;
    const f = formatNumber;
    const stops = p.stops
      .map((s) => `<stop offset="${f(s.offset)}" stop-color="${esc(s.color)}"/>`)
      .join('');
    ctx.defs.push(
      `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${f(p.from.x)}" y1="${f(p.from.y)}" x2="${f(p.to.x)}" y2="${f(p.to.y)}">${stops}</linearGradient>`,
    );
    return `url(#${id})`;
  }
  return 'none';
}

function strokeAttrs(ctx: Ctx, s: StrokeStyle, width: number): string {
  let a = ` stroke="${paintValue(ctx, s.paint)}" stroke-width="${formatNumber(width)}"`;
  if (s.dash.length > 0) a += ` stroke-dasharray="${s.dash.map(formatNumber).join(' ')}"`;
  if (s.cap !== 'butt') a += ` stroke-linecap="${s.cap}"`;
  if (s.join !== 'miter') a += ` stroke-linejoin="${s.join}"`;
  return a;
}

function nodeAttrs(node: { transform: Matrix; opacity: number; blend: string }): string {
  let a = isIdentity(node.transform) ? '' : matrixAttr(node.transform);
  if (node.opacity !== 1) a += ` opacity="${formatNumber(Math.min(1, Math.max(0, node.opacity)))}"`;
  if (node.blend !== 'normal') a += ` style="mix-blend-mode:${node.blend}"`;
  return a;
}

function pathElement(ctx: Ctx, path: PathObj): string {
  if (path.anchors.length === 0) return '';
  const d = pathData(path.anchors, path.closed);
  const { fill, stroke } = path.style;
  const attrs = nodeAttrs(path);
  const fillAttr = ` fill="${paintValue(ctx, fill)}"`;
  const strokeVisible = stroke && stroke.width > 0 && resolvePaint(ctx, stroke.paint);
  if (!stroke || !strokeVisible) return `<path d="${d}"${fillAttr}${attrs}/>`;

  const align = path.closed && path.anchors.length > 1 ? stroke.align : 'center';
  if (align === 'center') {
    return `<path d="${d}"${fillAttr}${strokeAttrs(ctx, stroke, stroke.width)}${attrs}/>`;
  }
  // Inside/outside: draw the fill, then a double-width stroke restricted to one side.
  const id = `${align === 'inside' ? 'c' : 'm'}${++ctx.n}`;
  if (align === 'inside') {
    ctx.defs.push(`<clipPath id="${id}"><path d="${d}"/></clipPath>`);
  } else {
    ctx.defs.push(
      `<mask id="${id}" maskUnits="userSpaceOnUse" x="-${HUGE}" y="-${HUGE}" width="${HUGE * 2}" height="${HUGE * 2}">` +
        `<rect x="-${HUGE}" y="-${HUGE}" width="${HUGE * 2}" height="${HUGE * 2}" fill="#fff"/>` +
        `<path d="${d}" fill="#000"/></mask>`,
    );
  }
  const ref = align === 'inside' ? `clip-path="url(#${id})"` : `mask="url(#${id})"`;
  const fillPath = `<path d="${d}"${fillAttr}/>`;
  const strokePath = `<path d="${d}" fill="none"${strokeAttrs(ctx, stroke, stroke.width * 2)} ${ref}/>`;
  return `<g${attrs}>${fillPath}${strokePath}</g>`;
}

function hasSelected(node: Node, sel: Set<Id>): boolean {
  if (sel.has(node.id)) return true;
  return 'children' in node && node.children.some((c) => hasSelected(c, sel));
}

function nodeSvg(ctx: Ctx, node: Node, forced: boolean): string {
  if ('visible' in node) return layerSvg(ctx, node, forced);
  const sel = ctx.selection;
  const chosen = forced || (sel !== null && sel.nodes.has(node.id));
  if (sel && !chosen && !hasSelected(node, sel.nodes)) return '';
  switch (node.type) {
    case 'path':
      return pathElement(ctx, node);
    case 'rect':
    case 'ellipse':
    case 'line':
    case 'polygon':
      return pathElement(ctx, convertToPath(node));
    case 'group': {
      const inner = node.children.map((c) => nodeSvg(ctx, c, chosen || ctx.page !== null)).join('');
      return inner ? `<g${nodeAttrs(node)}>${inner}</g>` : '';
    }
    default:
      return ''; // images and text frames are not exported
  }
}

function layerSvg(ctx: Ctx, layer: Layer, forced: boolean): string {
  if (!layer.visible) return '';
  const sel = ctx.selection;
  const chosen = forced || (sel !== null && sel.layers.has(layer.id));
  if (sel && !chosen && !layer.children.some((c) => hasSelected(c, sel.nodes))) return '';
  const page = ctx.page;
  const children = layer.children.filter((c) => {
    if (!page) return true;
    if ('visible' in c) return false;
    return c.pageId === page.id || (c.type === 'group' && c.master);
  });
  const inner = children.map((c) => {
    const svg = nodeSvg(ctx, c, chosen);
    // A Master from another Page is shifted to the same Page-relative position (Req 24.1).
    if (svg && page && 'pageId' in c && c.pageId !== page.id) {
      const origin = ctx.doc.pages.find((p) => p.id === c.pageId);
      if (!origin) return '';
      const dx = page.x - origin.x, dy = page.y - origin.y;
      if (dx !== 0 || dy !== 0) return `<g transform="translate(${formatNumber(dx)} ${formatNumber(dy)})">${svg}</g>`;
    }
    return svg;
  }).join('');
  if (!inner) return '';
  let attrs = '';
  if (layer.opacity !== 1) attrs += ` opacity="${formatNumber(Math.min(1, Math.max(0, layer.opacity)))}"`;
  if (layer.blend !== 'normal') attrs += ` style="mix-blend-mode:${layer.blend}"`;
  return `<g${attrs}>${inner}</g>`;
}



/** Bounds of exported geometry (control points, so slightly conservative), grown by stroke width. */
function contentBounds(ctx: Ctx, layers: readonly Layer[]): { x: number; y: number; w: number; h: number } {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const sel = ctx.selection;
  const mul = (a: Matrix, b: Matrix): Matrix => [
    a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1],
    a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3],
    a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5],
  ];
  const walk = (node: Node, m: Matrix, forced: boolean): void => {
    if ('visible' in node) {
      if (!node.visible) return;
      const chosen = forced || (sel?.layers.has(node.id) ?? false);
      for (const c of node.children) walk(c, m, chosen);
      return;
    }
    const chosen = forced || (sel?.nodes.has(node.id) ?? false);
    if (sel && !chosen && !hasSelected(node, sel.nodes)) return;
    const nm = mul(m, node.transform);
    if (node.type === 'group') {
      for (const c of node.children) walk(c, nm, chosen);
      return;
    }
    let path: PathObj | null = null;
    if (node.type === 'path') path = node;
    else if (node.type === 'rect' || node.type === 'ellipse' || node.type === 'line' || node.type === 'polygon') {
      path = convertToPath(node);
    }
    if (!path) return;
    const grow = path.style.stroke ? path.style.stroke.width : 0;
    for (const a of path.anchors) {
      for (const q of [a.p, a.in, a.out]) {
        const w = applyToPoint(nm, q);
        minX = Math.min(minX, w.x - grow); maxX = Math.max(maxX, w.x + grow);
        minY = Math.min(minY, w.y - grow); maxY = Math.max(maxY, w.y + grow);
      }
    }
  };
  for (const l of layers) walk(l, [1, 0, 0, 1, 0, 0], false);
  if (!Number.isFinite(minX)) return { x: 0, y: 0, w: 1, h: 1 };
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

/** Exports a Page, selected layers or selected nodes of `doc` as an SVG string. */
export function exportSvg(doc: Document, opts: SvgExportOptions = {}): string {
  const selection = opts.layerIds || opts.nodeIds
    ? { layers: new Set(opts.layerIds ?? []), nodes: new Set(opts.nodeIds ?? []) }
    : null;
  const ctx: Ctx = { doc, defs: [], n: 0, selection, page: opts.page ?? null };
  const body = doc.layers.map((l) => layerSvg(ctx, l, false)).join('');
  const box = opts.page
    ? { x: opts.page.x, y: opts.page.y, w: opts.page.w, h: opts.page.h }
    : contentBounds(ctx, doc.layers);
  const f = formatNumber;
  const defs = ctx.defs.length ? `<defs>${ctx.defs.join('')}</defs>` : '';
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${f(box.w)}" height="${f(box.h)}" viewBox="${f(box.x)} ${f(box.y)} ${f(box.w)} ${f(box.h)}">` +
    defs + body + '</svg>'
  );
}

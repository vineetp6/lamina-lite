import type { Anchor, Vec2 } from '../solver/types';

export type { Anchor, Vec2, BezierSeg, NodeType } from '../solver/types';

export type Id = string;
/** 2D affine matrix [a, b, c, d, e, f]: x' = a*x + c*y + e, y' = b*x + d*y + f. */
export type Matrix = [number, number, number, number, number, number];
export type BlendMode = 'normal' | 'multiply' | 'screen' | 'overlay';
export interface Rect { x: number; y: number; w: number; h: number }

export interface Stop { offset: number; color: string }

export type Paint =
  | { kind: 'solid'; color: string }
  | { kind: 'linear'; stops: Stop[]; from: Vec2; to: Vec2 }
  | { kind: 'swatch'; swatchId: Id };

export interface StrokeStyle {
  paint: Paint;
  width: number;
  align: 'inside' | 'center' | 'outside';
  dash: number[];
  cap: 'butt' | 'round' | 'square';
  join: 'miter' | 'round' | 'bevel';
}

export interface Style { fill: Paint | null; stroke: StrokeStyle | null }

export interface Swatch { id: Id; name: string; paint: Paint }

export interface TextStyle {
  id: Id; name: string; family: string; weight: number; size: number;
  lineHeight: number; letterSpacing: number;
  align: 'left' | 'center' | 'right' | 'justify';
}

export interface AssetRef {
  /** SHA-256 hash of the asset bytes (hex); also the key in Document.assets. */
  hash: string;
  mime: string;
  name?: string;
  width?: number;
  height?: number;
}

export interface Base {
  id: Id; pageId: Id; transform: Matrix; opacity: number; blend: BlendMode;
}

export interface PathObj extends Base {
  type: 'path'; anchors: Anchor[]; closed: boolean; style: Style;
}

export interface PrimitiveObj extends Base {
  type: 'rect' | 'ellipse' | 'line' | 'polygon';
  w: number; h: number; cornerRadius?: number; sides?: number; style: Style;
}

export interface ImageAdjust { brightness: number; contrast: number; saturation: number; blur: number }

export interface ImageObj extends Base {
  type: 'image'; assetId: string; crop: Rect | null; imageTransform: Matrix;
  clipFrameId: Id | null; adjust: ImageAdjust;
}

export interface TextFrame extends Base {
  type: 'text'; kind: 'point' | 'area'; w?: number; h?: number; text: string;
  styleId: Id | null; overrides: Partial<TextStyle>;
}

export interface GroupObj extends Base {
  type: 'group'; children: Node[]; master: boolean;
}

export interface Layer {
  id: Id; name: string; visible: boolean; locked: boolean; opacity: number;
  blend: BlendMode; children: Node[];
}

export type Node = Layer | PathObj | PrimitiveObj | ImageObj | TextFrame | GroupObj;

export interface PageGrid {
  margins: { t: number; r: number; b: number; l: number };
  columns: number;
  gutter: number;
}

export interface Page {
  id: Id; name: string; x: number; y: number; w: number; h: number; grid: PageGrid;
}

export interface Document {
  version: 1; id: Id; pages: Page[]; layers: Layer[];
  swatches: Swatch[]; textStyles: TextStyle[]; assets: Record<string, AssetRef>;
}

export const DEFAULT_IMAGE_ADJUST: ImageAdjust = { brightness: 1, contrast: 1, saturation: 1, blur: 0 };

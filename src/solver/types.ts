// Pure geometry types. This module must not import DOM, React or Canvas.
export interface Vec2 { x: number; y: number }
export type NodeType = 'smooth' | 'corner';
export interface Anchor {
  p: Vec2; in: Vec2; out: Vec2; // handles stored as absolute points
  type: NodeType; independent: boolean;
}
export interface BezierSeg { p0: Vec2; c1: Vec2; c2: Vec2; p3: Vec2 }

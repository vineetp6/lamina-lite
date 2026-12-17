# Design Document

## Overview

Lamina Lite is a TypeScript single-page application. A typed Scene Graph is the single source of truth. All edits go through Commands that apply and reverse JSON deltas. A Canvas 2D Renderer draws the Scene Graph, and pure modules handle geometry, serialization and export. The Quick Pen Solver is a dependency-free math module built first, before any UI.

Key decisions:

- **Vanilla TS core with a thin React UI.** The core (`scene`, `solver`, `history`, `render`, `io`, `export`) has no React import. React only hosts panels and the canvas element. This keeps the bundle small and the core testable in Node.
- **Vite + Vitest + fast-check.** Vite produces the small bundle. Vitest runs unit and property tests. fast-check provides property-based testing at 100+ iterations per property.
- **Tauri v2 is optional packaging.** The web build is the primary target. The Tauri shell only adds native file dialogs.
- **Boolean operations via `clipper2-js`**, with curves flattened to polylines at a fixed tolerance before the operation and refit with the Schneider fitter afterward. It is pure JS and small.
- **Documents save as deterministic JSON** (sorted keys, fixed number precision, assets as base64 in `.lamlite`, or a zip via `fflate` when the user chooses a bundle). Assets are deduplicated by SHA-256 content hash.
- **PDF export uses `pdf-lib`**, embedding vector paths directly and rasterized images as embedded PNG/JPG.
- **Immutable-style deltas for history.** Each Command stores `{ do, undo }` as JSON patches, capped at 50.

## Architecture

```mermaid
flowchart TD
  UI[React UI: panels, toolbar] --> Tools[Tools: QuickPen, DirectSelect, Primitives, Text]
  Tools --> Cmd[Command dispatcher]
  Cmd --> Store[Scene Store]
  Cmd --> Hist[History, max 50]
  Tools --> Solver[quickPenSolver.ts]
  Tools --> Snap[Snapping Engine]
  Store --> Render[Canvas 2D Renderer]
  Store --> IO[Serializer .lamlite]
  Store --> Exp[Exporter: SVG, raster, PDF]
  Tools --> Bool[Boolean Engine]
  Render --> Viewport[Viewport transform]
```

Planned layout:

```
src/
  scene/       types.ts, store.ts, ids.ts, matrix.ts, masters.ts, styles.ts
  solver/      quickPenSolver.ts, bezier.ts, simplify.ts
  history/     commands.ts, history.ts
  render/      renderer.ts, viewport.ts, drawPath.ts, filters.ts
  tools/       quickPen.ts, directSelect.ts, primitives.ts, text.ts, snapping.ts
  boolean/     booleanEngine.ts
  io/          serializer.ts, assets.ts
  export/      svg.ts, raster.ts, pdf.ts
  ui/          React components
tests/         unit and property tests
```

## Components and Interfaces

### Quick Pen Solver (`quickPenSolver.ts`)

Pure functions over plain data. No DOM, Canvas or React imports (Req 1.6).

```ts
export interface Vec2 { x: number; y: number }
export type NodeType = 'smooth' | 'corner';
export interface Anchor {
  p: Vec2; in: Vec2; out: Vec2;   // handles stored as absolute points
  type: NodeType; independent: boolean;
}
export interface BezierSeg { p0: Vec2; c1: Vec2; c2: Vec2; p3: Vec2 }

export function solveHandles(anchors: Anchor[], closed: boolean, alpha?: number): Anchor[]; // centripetal, alpha = 0.5
export function evalSegment(s: BezierSeg, t: number): Vec2;
export function splitSegment(s: BezierSeg, t: number): [BezierSeg, BezierSeg]; // de Casteljau
export function insertAnchor(anchors: Anchor[], closed: boolean, segIndex: number, t: number): Anchor[];
export function deleteAnchor(anchors: Anchor[], closed: boolean, index: number): Anchor[] | null; // null if path must be deleted
export function toggleNodeType(anchors: Anchor[], closed: boolean, index: number): Anchor[];
export function nearestOnSegment(s: BezierSeg, pt: Vec2): { t: number; dist: number };
export function sculptSegment(anchors: Anchor[], closed: boolean, segIndex: number, t: number, target: Vec2): Anchor[];
export function moveHandle(anchors: Anchor[], index: number, which: 'in' | 'out', to: Vec2, mirror: boolean): Anchor[];
export function previewSegments(anchors: Anchor[], closed: boolean, cursor: Vec2): BezierSeg[]; // last two segments incl. candidate
export function simplify(anchors: Anchor[], closed: boolean, tolerance: number): Anchor[];
```

Algorithms:

- **Auto-smooth.** For each interior smooth anchor, compute centripetal Catmull-Rom tangents with parameter intervals `d_i = |P_{i+1} - P_i|^alpha`. Convert to cubic Bézier handles. Handle length is scaled by the adjacent chord length so the two handles of an anchor are collinear and opposite. End anchors of open paths use a natural end condition. Zero-length chords fall back to a small epsilon so results stay finite (Req 6.3, 6.4).
- **Corner anchors** keep zero-length handles unless `independent` is true (Req 6.6).
- **Insertion.** `splitSegment` uses de Casteljau at `t`. The new anchor is smooth with collinear handles from the split. Neighbor handles are replaced by the split's outer control points, so the curve is unchanged.
- **Healing deletion.** After removing the anchor, the neighbor anchors keep positions. If both neighbors are smooth, handles are recomputed by `solveHandles` over the affected window. Otherwise the removed anchor's outer handles are kept so the join stays continuous.
- **Sculpting.** With `delta = target - B(t)`, both control points move by `delta / (3t(1-t))`, which moves `B(t)` exactly onto the target because the Bézier weights of `c1` and `c2` at `t` sum to `3t(1-t)`. `t` is clamped to [0.05, 0.95] to avoid unbounded handle motion near the ends. Anchors are untouched. Adjacent handles of smooth neighbors are then rotated to stay collinear with the changed handle, preserving their length.
- **Simplification.** Flatten to points, run Ramer–Douglas–Peucker to find corner candidates, then fit Schneider cubic segments with error tolerance and recursive splitting at the maximum error point.
- **Hit testing.** `nearestOnSegment` uses coarse sampling plus Newton refinement.

### Scene Store and Commands

```ts
export interface Command { id: string; label: string; do: Patch[]; undo: Patch[] }
export interface History { undo: Command[]; redo: Command[]; readonly cap: 50 }
```

`dispatch(command)` applies `do` patches to the store, pushes onto `undo`, clears `redo`, and drops the oldest entry past 50. Interactive drags are coalesced into one Command on pointer release (Req 9.5).

### Renderer and Viewport

The Viewport holds `{ panX, panY, zoom }`. `zoomAt(screenPt, factor)` adjusts pan so the Workspace point under `screenPt` stays fixed. Zoom clamps to [0.02, 64]. The Renderer schedules at most one `requestAnimationFrame` redraw per dirty state. It draws Pages, then Layers in order, applying opacity, `globalCompositeOperation` for blend modes, `ctx.filter` strings for Adjustments, and clip paths for Clipping Frames. Masters are drawn on every Page via `resolveMasters(document, page)`. Inside and outside stroke alignment is done by clipping to the path (inside) or the inverse (outside) and doubling stroke width.

### Tools

- **QuickPenTool** is a state machine: `idle`, `drawing`, `editing`. It handles click, double-click, Alt-click, drag on segment, Delete, Enter and Esc. The live preview calls `previewSegments`.
- **DirectSelectTool** shows anchors and handles and calls `moveHandle`.
- **Primitive tools** create Rectangle (with `cornerRadius` clamped to half the shorter side), Ellipse, Line and Polygon. `convertToPath` emits Anchors with kappa-based handles for ellipses and rounded corners.
- **Snapping Engine** collects candidate lines (Grid, Page edges, other Object edges and centers) and returns the nearest within `6 / zoom` workspace units per axis, plus guide lines for rendering.

### Boolean Engine

Flattens operand Paths to polygons with a fixed tolerance, runs `clipper2-js` for union, difference, intersection or xor, then converts results to Paths via the Schneider fitter. It returns `null` for an empty result.

### Serializer and Exporter

- **Serializer.** `serialize(doc): Uint8Array | string` uses a canonical writer with sorted keys and numbers rounded to 4 decimals. `deserialize` validates a schema (version, required fields, id references) and throws a typed `LamliteFormatError` without touching the open Document.
- **SVG.** Emits `<path d>` using `M`, `C` and `Z`, with numbers rounded to 2 decimals, trailing zeros removed and relative commands avoided for simplicity. Gradients become `<linearGradient>` in `<defs>`.
- **Raster.** Renders to an offscreen canvas at scale 1 or 2, using the same Renderer code path. Checks against a maximum canvas dimension before allocation.
- **PDF.** Creates a `PDFDocument`, adds a page per Page sized to its dimensions, and draws paths via `drawSvgPath` or content stream operators. Master Elements are resolved per Page. Images embed as PNG or JPG.

## Data Models

```ts
type Id = string;
type Matrix = [number, number, number, number, number, number]; // a b c d e f

interface Document {
  version: 1; id: Id; pages: Page[]; layers: Layer[];
  swatches: Swatch[]; textStyles: TextStyle[]; assets: Record<string, AssetRef>;
}
interface Page { id: Id; name: string; x: number; y: number; w: number; h: number;
  grid: { margins: {t:number;r:number;b:number;l:number}; columns: number; gutter: number } }
interface Layer { id: Id; name: string; visible: boolean; locked: boolean; opacity: number;
  blend: 'normal'|'multiply'|'screen'|'overlay'; children: Node[] }
type Node = Layer | PathObj | PrimitiveObj | ImageObj | TextFrame | GroupObj;
interface Base { id: Id; pageId: Id; transform: Matrix; opacity: number; blend: BlendMode }
interface Style { fill: Paint | null; stroke: StrokeStyle | null }
type Paint = { kind: 'solid'; color: string } | { kind: 'linear'; stops: Stop[]; from: Vec2; to: Vec2 } | { kind: 'swatch'; swatchId: Id };
interface StrokeStyle { paint: Paint; width: number; align: 'inside'|'center'|'outside';
  dash: number[]; cap: 'butt'|'round'|'square'; join: 'miter'|'round'|'bevel' }
interface PathObj extends Base { type: 'path'; anchors: Anchor[]; closed: boolean; style: Style }
interface PrimitiveObj extends Base { type: 'rect'|'ellipse'|'line'|'polygon'; w: number; h: number;
  cornerRadius?: number; sides?: number; style: Style }
interface ImageObj extends Base { type: 'image'; assetId: string; crop: Rect | null;
  imageTransform: Matrix; clipFrameId: Id | null; adjust: { brightness: number; contrast: number; saturation: number; blur: number } }
interface TextFrame extends Base { type: 'text'; kind: 'point'|'area'; w?: number; h?: number; text: string; styleId: Id | null; overrides: Partial<TextStyle> }
interface GroupObj extends Base { type: 'group'; children: Node[]; master: boolean }
interface TextStyle { id: Id; name: string; family: string; weight: number; size: number; lineHeight: number; letterSpacing: number; align: 'left'|'center'|'right'|'justify' }
interface Swatch { id: Id; name: string; paint: Paint }
```

Adjustment defaults are brightness 1, contrast 1, saturation 1, blur 0. Assets are keyed by the SHA-256 hash of their bytes.

## Error Handling

| Condition | Behavior |
| --- | --- |
| Unsupported dropped file | Reject, show toast, no Scene Graph change (18.2) |
| Malformed or wrong-version `.lamlite` | `LamliteFormatError`, open Document untouched (26.5) |
| Empty Boolean result | Remove operands, show message (15.3) |
| Boolean with fewer than two shapes | Menu actions disabled (15.4) |
| Raster export exceeds canvas limit | Error toast, no file (28.3) |
| Delete last Page | Rejected (22.3) |
| Deleting anchor leaves fewer than two | Path deleted via one Command (10.5) |
| Solver degenerate input (duplicate points, NaN) | Epsilon fallback, always finite output (6.3) |
| Command applied to a missing node id | Command rejected, History unchanged |

## Testing Strategy

- **Property-based tests** with fast-check, configured for at least 100 runs each, for the Solver, History, Viewport, Serializer, Snapping, Masters, text wrap, Paint resolution and SVG round trip. Each test carries a tag comment: `Feature: lamina-lite, Property N: <title>`.
- **Unit and example tests** with Vitest for tool state machines (using a fake canvas), the Boolean Engine, filter strings and the PDF page structure (using `pdf-lib` to reload the output).
- **Integration tests** for drop-to-image, export flows and Tauri file dialogs, run manually or in Playwright.
- **Smoke checks** in CI: bundle size under 15 MB, an import-lint rule that blocks DOM, React and Canvas imports in `src/solver`, and a check that no file is written to disk during editing.
- UI rendering (panels, handle display, preview dashes) is verified by example and visual checks, not property tests.

## Correctness Properties

*A property is a statement that must hold for all valid inputs. These properties link the requirements to automated property-based tests.*

### Property 1: Node identifiers are unique

*For any* sequence of node additions, all identifiers in the Scene Graph are distinct.

**Validates: Requirements 2.2**

### Property 2: Parent and child references stay consistent

*For any* sequence of add, remove and reorder operations, every node's parent reference equals the node that lists it as a child.

**Validates: Requirements 2.4, 5.5**

### Property 3: Pan translates by the drag delta

*For any* Viewport and drag delta, the Workspace-to-screen mapping of any point shifts by exactly that delta.

**Validates: Requirements 3.1**

### Property 4: Zoom preserves the point under the cursor and respects limits

*For any* Viewport, cursor position and zoom factor, the Workspace point under the cursor maps to the same screen position after zooming, and the resulting zoom lies between 0.02 and 64.

**Validates: Requirements 3.2, 3.3**

### Property 5: Undo reverses and redo reapplies any Command

*For any* Scene Graph and valid Command, applying then undoing returns a Scene Graph equal to the original, and undoing then redoing returns one equal to the post-apply state.

**Validates: Requirements 4.2, 4.3, 4.6, 15.2**

### Property 6: History is capped and redo clears on new edits

*For any* sequence of Commands, the undo stack holds at most 50 entries holding the most recent ones, and recording a Command after an undo leaves the redo stack empty.

**Validates: Requirements 4.4, 4.5**

### Property 7: Locked layers reject edits

*For any* Scene Graph and edit targeting a node inside a locked Layer, the edit is rejected and the Scene Graph is unchanged.

**Validates: Requirements 5.3**

### Property 8: Auto-smooth handles are finite, collinear and tangent-continuous

*For any* list of anchors (including duplicates), `solveHandles` returns only finite values, and at every interior smooth anchor the in and out handles are collinear with the anchor and on opposite sides.

**Validates: Requirements 6.1, 6.2, 6.3, 6.4**

### Property 9: Closed paths are smooth at the seam

*For any* closed path of three or more distinct smooth anchors, the first anchor's handles are collinear and opposite, as at any interior anchor.

**Validates: Requirements 6.5**

### Property 10: Toggling a node type maintains the node type invariants

*For any* path and anchor index, after toggling to corner the anchor's handles have zero length, and after toggling back to smooth the anchor's handles are collinear and opposite.

**Validates: Requirements 7.3, 7.4**

### Property 11: Preview equals the committed result

*For any* open path and cursor position, the segments returned by `previewSegments` equal the last two segments after appending an anchor at the cursor and solving handles.

**Validates: Requirements 8.3, 8.4**

### Property 12: Hit testing reports the true nearest distance

*For any* segment and point, `nearestOnSegment` returns a distance no greater than the distance to any of 200 sampled points on the segment, within a small tolerance.

**Validates: Requirements 9.1**

### Property 13: Sculpting moves the curve to the target and fixes the end anchors

*For any* segment, parameter t and target, after `sculptSegment` the end anchors' positions are unchanged, the curve at t is within 1e-6 of the target, and the handles of adjacent smooth anchors remain collinear and opposite.

**Validates: Requirements 9.2, 9.3, 9.4**

### Property 14: De Casteljau insertion preserves the curve

*For any* segment and t in (0, 1), the two segments from `splitSegment` evaluate to the original curve at every sampled parameter, within 1e-9 relative error, and the new anchor lies at the original curve's value at t.

**Validates: Requirements 10.1, 10.2**

### Property 15: Healing deletion keeps the path continuous

*For any* path with at least three anchors and any anchor index, `deleteAnchor` returns a path with one fewer anchor, whose segment endpoints chain with no gap and whose remaining anchors keep their positions.

**Validates: Requirements 10.4**

### Property 16: Handle drag mirrors for smooth anchors

*For any* smooth anchor and handle target with mirroring on, the opposite handle stays collinear and opposite to the moved handle, and no other anchor changes.

**Validates: Requirements 12.3, 12.4**

### Property 17: Simplification stays within tolerance and never adds anchors

*For any* path and tolerance e greater than zero, the simplified path has no more anchors than the original, keeps open-path endpoints at their positions, and every original anchor lies within e of the simplified curve.

**Validates: Requirements 13.2, 13.3, 13.4**

### Property 18: Corner radius is clamped

*For any* Rectangle size and requested radius, the stored radius is at most half the shorter side and at least zero.

**Validates: Requirements 14.3**

### Property 19: Convert to Path preserves outline

*For any* Primitive, the converted Path's sampled outline lies within 0.01 units of the Primitive's outline.

**Validates: Requirements 14.4**

### Property 20: Boolean operations satisfy area identities

*For any* two simple polygons A and B, area(A union B) equals area(A) + area(B) - area(A intersect B), and area(A subtract B) equals area(A) - area(A intersect B), within tolerance.

**Validates: Requirements 15.1**

### Property 21: Swatch edits propagate and deletion unlinks

*For any* Document, resolving an Object linked to a Swatch yields the Swatch's current paint, and after the Swatch is deleted the resolved paint equals its last value with no reference remaining.

**Validates: Requirements 17.3, 17.4**

### Property 22: Identical assets are stored once

*For any* sequence of added images, the number of stored assets equals the number of distinct byte contents, in the Document and in the serialized file.

**Validates: Requirements 18.3, 26.6**

### Property 23: Clipping and adjusting never alter the frame or asset

*For any* Image Object, pan, zoom and rotate inside the Clipping Frame leave the frame's geometry and the asset bytes unchanged, and releasing the frame restores the image and frame as separate Objects.

**Validates: Requirements 19.2, 19.3, 19.4**

### Property 24: Default adjustments are the identity

*For any* Image Object with default Adjustments, the generated Canvas filter string is `none`, and for any other Adjustment values the filter string contains each non-default function once.

**Validates: Requirements 21.2, 21.3**

### Property 25: Crop rectangles are clamped to the image

*For any* requested crop rectangle and image size, the stored crop lies fully within the image bounds.

**Validates: Requirements 21.5**

### Property 26: Pages never overlap

*For any* sequence of page add, duplicate, reorder and resize operations, no two Pages' rectangles intersect.

**Validates: Requirements 22.2**

### Property 27: Snapping lands on the nearest candidate within the threshold

*For any* moving Object and candidate lines, if a candidate lies within 6 screen pixels the snapped position equals the nearest such candidate, and otherwise the position is unchanged.

**Validates: Requirements 23.3**

### Property 28: Master Elements resolve on every Page

*For any* Document, adding Pages or editing a Master Element, `resolveMasters` for every Page returns every Master Element at the same Page-relative position.

**Validates: Requirements 24.1, 24.2, 24.3**

### Property 29: Text Style edits propagate

*For any* Text Frames linked to a Text Style and any edit to that style, each frame's resolved style reflects the edit except for its own overrides.

**Validates: Requirements 25.4**

### Property 30: Area text wraps within the frame width

*For any* text and frame width, no wrapped line is wider than the frame, except a single word that is itself wider than the frame.

**Validates: Requirements 25.5**

### Property 31: Serialization is deterministic and round-trips

*For any* Document, serializing twice gives identical output, and deserializing the output gives a Document equal to the original.

**Validates: Requirements 26.1, 26.2, 26.3**

### Property 32: Malformed files are rejected without side effects

*For any* malformed or unsupported-version input, `deserialize` throws a `LamliteFormatError` and the open Document is unchanged.

**Validates: Requirements 26.5**

### Property 33: SVG path data round-trips within precision

*For any* Path, parsing the exported SVG path data gives the same anchors and handles within 0.01 units.

**Validates: Requirements 27.2, 27.4**

### Property 34: Raster export scale

*For any* Page size, the 2x export's pixel dimensions are exactly twice those of the 1x export.

**Validates: Requirements 28.2**

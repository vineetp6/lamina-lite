# Implementation Plan: Lamina Lite

## Overview

Implementation is in TypeScript with Vite, Vitest and fast-check. Work starts with the project structure, Scene Graph types and `quickPenSolver.ts`, then builds the UI in four milestones. Property tests run at least 100 iterations and carry a tag comment `Feature: lamina-lite, Property N: <title>`.

## Tasks

- [x] 1. Project foundation and Scene Graph
  - [x] 1.1 Scaffold the project directory structure and tooling
    - Create the `src/` folders from the design, Vite, TypeScript strict mode, Vitest, fast-check and ESLint
    - Add an import-lint rule that blocks DOM, Canvas and React imports in `src/solver`
    - Add a build script that fails when the production bundle exceeds 15 MB
    - _Requirements: 1.1, 1.2, 1.3, 1.6_
  - [x] 1.2 Define Scene Graph TypeScript interfaces
    - Write `types.ts` with Document, Page, Layer, Path, Anchor, Primitive, Image, Text Frame, Group, Swatch, Text Style, Paint and Style types
    - Write `matrix.ts` affine helpers and `ids.ts` unique id generation
    - _Requirements: 2.1, 2.2, 2.3_
  - [x] 1.3 Implement the Scene Store
    - Add, remove, reorder and update nodes while keeping parent and child references consistent
    - _Requirements: 2.2, 2.4, 5.5_
  - [ ]* 1.4 Write property test for unique node identifiers
    - **Property 1: Node identifiers are unique**
    - **Validates: Requirements 2.2**
  - [ ]* 1.5 Write property test for parent and child consistency
    - **Property 2: Parent and child references stay consistent**
    - **Validates: Requirements 2.4, 5.5**

- [x] 2. Quick Pen Solver (`quickPenSolver.ts`)
  - [x] 2.1 Implement Bézier primitives
    - Add `evalSegment`, de Casteljau `splitSegment` and `nearestOnSegment` (sampling plus Newton refinement)
    - _Requirements: 9.1, 10.1, 10.2_
  - [x] 2.2 Implement centripetal Catmull-Rom `solveHandles`
    - Handle open and closed paths, corner anchors with zero-length handles, independent handles, duplicate points and paths with fewer than three anchors
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 6.6_
  - [x] 2.3 Implement `toggleNodeType`, `insertAnchor` and `deleteAnchor`
    - Insertion uses `splitSegment`; deletion heals the curve and returns `null` when fewer than two anchors would remain
    - _Requirements: 7.3, 7.4, 10.1, 10.2, 10.3, 10.4, 10.5_
  - [x] 2.4 Implement `sculptSegment`, `moveHandle` and `previewSegments`
    - Sculpting keeps end anchors fixed and re-aligns adjacent smooth handles
    - _Requirements: 8.3, 8.4, 9.2, 9.3, 9.4, 12.3, 12.4_
  - [x] 2.5 Implement `simplify`
    - Ramer–Douglas–Peucker reduction followed by Schneider cubic fitting, with early return for two-anchor paths
    - _Requirements: 13.1, 13.2, 13.3, 13.4, 13.5_
  - [ ]* 2.6 Write property test for auto-smooth handles
    - **Property 8: Auto-smooth handles are finite, collinear and tangent-continuous**
    - **Validates: Requirements 6.1, 6.2, 6.3, 6.4**
  - [ ]* 2.7 Write property test for closed-path seam smoothness
    - **Property 9: Closed paths are smooth at the seam**
    - **Validates: Requirements 6.5**
  - [ ]* 2.8 Write property test for node type toggling
    - **Property 10: Toggling a node type maintains the node type invariants**
    - **Validates: Requirements 7.3, 7.4**
  - [ ]* 2.9 Write property test for de Casteljau insertion
    - **Property 14: De Casteljau insertion preserves the curve**
    - **Validates: Requirements 10.1, 10.2**
  - [ ]* 2.10 Write property test for healing deletion
    - **Property 15: Healing deletion keeps the path continuous**
    - **Validates: Requirements 10.4**
  - [ ]* 2.11 Write property test for preview equals committed result
    - **Property 11: Preview equals the committed result**
    - **Validates: Requirements 8.3, 8.4**
  - [ ]* 2.12 Write property test for hit testing
    - **Property 12: Hit testing reports the true nearest distance**
    - **Validates: Requirements 9.1**
  - [ ]* 2.13 Write property test for segment sculpting
    - **Property 13: Sculpting moves the curve to the target and fixes the end anchors**
    - **Validates: Requirements 9.2, 9.3, 9.4**
  - [ ]* 2.14 Write property test for handle mirroring
    - **Property 16: Handle drag mirrors for smooth anchors**
    - **Validates: Requirements 12.3, 12.4**
  - [ ]* 2.15 Write property test for simplification
    - **Property 17: Simplification stays within tolerance and never adds anchors**
    - **Validates: Requirements 13.2, 13.3, 13.4**

- [x] 3. Checkpoint: solver and scene graph
  - Ensure all tests pass, ask the user if questions arise.

- [x] 4. History and Viewport
  - [x] 4.1 Implement Commands and History
    - JSON patch deltas, undo, redo, 50-step cap, redo cleared on new Command, drag coalescing
    - _Requirements: 1.4, 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 9.5_
  - [ ]* 4.2 Write property test for undo and redo
    - **Property 5: Undo reverses and redo reapplies any Command**
    - **Validates: Requirements 4.2, 4.3, 4.6, 15.2**
  - [ ]* 4.3 Write property test for history cap
    - **Property 6: History is capped and redo clears on new edits**
    - **Validates: Requirements 4.4, 4.5**
  - [x] 4.4 Implement the Viewport transform
    - Pan, cursor-anchored zoom and zoom clamp to 2%–6400%
    - _Requirements: 3.1, 3.2, 3.3_
  - [ ]* 4.5 Write property test for pan
    - **Property 3: Pan translates by the drag delta**
    - **Validates: Requirements 3.1**
  - [ ]* 4.6 Write property test for zoom
    - **Property 4: Zoom preserves the point under the cursor and respects limits**
    - **Validates: Requirements 3.2, 3.3**

- [x] 5. Milestone 1: Renderer, Layers Panel and primitives
  - [x] 5.1 Implement the Canvas 2D Renderer
    - One redraw per animation frame, layer visibility, opacity, path drawing, fills and strokes
    - _Requirements: 3.4, 5.2, 5.4_
  - [x] 5.2 Build the Layers Panel
    - Nested tree, visibility, lock, opacity, drag reorder, and rejection of edits on locked layers
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5_
  - [x] 5.3 Implement Rectangle, Ellipse, Line and Polygon tools
    - Live corner radius with clamping, and Convert to Path
    - _Requirements: 14.1, 14.2, 14.3, 14.4_
  - [ ]* 5.4 Write property test for locked layers
    - **Property 7: Locked layers reject edits**
    - **Validates: Requirements 5.3**
  - [ ]* 5.5 Write property test for corner radius clamping
    - **Property 18: Corner radius is clamped**
    - **Validates: Requirements 14.3**
  - [ ]* 5.6 Write property test for Convert to Path
    - **Property 19: Convert to Path preserves outline**
    - **Validates: Requirements 14.4**

- [x] 6. Milestone 2: Quick Pen and Direct Select tools
  - [x] 6.1 Implement the Quick Pen Tool state machine
    - Click to add, double-click and Alt-click toggle, segment hover highlight, drag sculpt, click insert, Delete healing, rubber-band dashed preview, close, resume, Enter and Esc commit, one Command per session or drag
    - _Requirements: 7.1, 7.2, 8.1, 8.2, 8.4, 9.1, 9.5, 10.1, 10.3, 11.1, 11.2, 11.3, 11.4, 11.5, 12.1_
  - [x] 6.2 Implement the Direct Select Tool
    - Show anchors and handles, drag handles with mirroring
    - _Requirements: 12.2, 12.3, 12.4_
  - [x] 6.3 Add the Simplify Path action to the UI
    - _Requirements: 13.1_

- [x] 7. Booleans, styling and Swatches
  - [x] 7.1 Implement the Boolean Engine and menu actions
    - `clipper2-js` with flatten and Schneider refit, empty-result message, disabled state under two shapes, one Command
    - _Requirements: 15.1, 15.2, 15.3, 15.4_
  - [x] 7.2 Implement fill and stroke styling
    - Solid and linear gradient fills, width, dash, cap, join and inside, center, outside alignment
    - _Requirements: 16.1, 16.2, 16.3, 16.4_
  - [x] 7.3 Implement Document Swatches and the Swatches panel
    - Linked references, live propagation, unlink on delete
    - _Requirements: 17.1, 17.2, 17.3, 17.4_
  - [ ]* 7.4 Write property test for Boolean area identities
    - **Property 20: Boolean operations satisfy area identities**
    - **Validates: Requirements 15.1**
  - [ ]* 7.5 Write property test for Swatch propagation
    - **Property 21: Swatch edits propagate and deletion unlinks**
    - **Validates: Requirements 17.3, 17.4**

- [x] 8. SVG export
  - [x] 8.1 Implement SVG export
    - Minified `<path>` data with bounded precision, gradients, transforms, selection or Page scope
    - _Requirements: 27.1, 27.2, 27.3, 27.4_
  - [ ]* 8.2 Write property test for SVG path round trip
    - **Property 33: SVG path data round-trips within precision**
    - **Validates: Requirements 27.2, 27.4**

- [x] 9. Checkpoint: Milestones 1 and 2
  - Ensure all tests pass, ask the user if questions arise.

- [x] 10. Milestone 3: Images, clipping masks and blend modes
  - [x] 10.1 Implement the content-hash asset store
    - SHA-256 keyed, one copy per distinct byte content
    - _Requirements: 18.3, 26.6_
  - [x] 10.2 Implement drag-and-drop image import
    - Accept PNG, JPG and WebP; reject others with an error message
    - _Requirements: 18.1, 18.2_
  - [x] 10.3 Implement Vector Clipping Masks
    - Apply and release frames, pan, zoom and rotate image inside the frame, source asset untouched
    - _Requirements: 19.1, 19.2, 19.3, 19.4_
  - [x] 10.4 Implement blend modes, Adjustments and Crop
    - Normal, Multiply, Screen, Overlay mapping; filter string builder; crop rectangle clamped to image bounds; sliders UI
    - _Requirements: 20.1, 20.2, 21.1, 21.2, 21.3, 21.4, 21.5_
  - [ ]* 10.5 Write property test for asset deduplication
    - **Property 22: Identical assets are stored once**
    - **Validates: Requirements 18.3, 26.6**
  - [ ]* 10.6 Write property test for clipping invariants
    - **Property 23: Clipping and adjusting never alter the frame or asset**
    - **Validates: Requirements 19.2, 19.3, 19.4**
  - [ ]* 10.7 Write property test for default adjustments
    - **Property 24: Default adjustments are the identity**
    - **Validates: Requirements 21.2, 21.3**
  - [ ]* 10.8 Write property test for crop clamping
    - **Property 25: Crop rectangles are clamped to the image**
    - **Validates: Requirements 21.5**

- [x] 11. Checkpoint: Milestone 3
  - Ensure all tests pass, ask the user if questions arise.

- [x] 12. Milestone 4: Pages, grids, snapping and masters
  - [x] 12.1 Implement multi-page management
    - Add, duplicate, reorder, resize, delete (rejecting the last Page), non-overlapping placement
    - _Requirements: 22.1, 22.2, 22.3_
  - [x] 12.2 Implement margin, column and gutter guides
    - _Requirements: 23.1, 23.2_
  - [x] 12.3 Implement the Snapping Engine with guide lines
    - _Requirements: 23.3, 23.4_
  - [x] 12.4 Implement Master Elements
    - Mark and clear, resolve on every Page, include on new Pages
    - _Requirements: 24.1, 24.2, 24.3, 24.4_
  - [ ]* 12.5 Write property test for non-overlapping Pages
    - **Property 26: Pages never overlap**
    - **Validates: Requirements 22.2**
  - [ ]* 12.6 Write property test for snapping
    - **Property 27: Snapping lands on the nearest candidate within the threshold**
    - **Validates: Requirements 23.3**
  - [ ]* 12.7 Write property test for Master Elements
    - **Property 28: Master Elements resolve on every Page**
    - **Validates: Requirements 24.1, 24.2, 24.3**

- [x] 13. Typography
  - [x] 13.1 Implement Point and Area Text Frames
    - Typographic properties, word wrap to frame width, overflow clip and indicator
    - _Requirements: 25.1, 25.2, 25.5, 25.6_
  - [x] 13.2 Implement Text Styles
    - Default Heading, Subheading, Body, Caption; edits propagate to linked frames
    - _Requirements: 25.3, 25.4_
  - [ ]* 13.3 Write property test for Text Style propagation
    - **Property 29: Text Style edits propagate**
    - **Validates: Requirements 25.4**
  - [ ]* 13.4 Write property test for area text wrapping
    - **Property 30: Area text wraps within the frame width**
    - **Validates: Requirements 25.5**

- [x] 14. `.lamlite` Serializer
  - [x] 14.1 Implement deterministic serialize and validated deserialize
    - Canonical JSON, version field, optional zip bundle, `LamliteFormatError`, open Document untouched on failure
    - _Requirements: 26.1, 26.2, 26.3, 26.4, 26.5, 26.6_
  - [ ]* 14.2 Write property test for serialization round trip
    - **Property 31: Serialization is deterministic and round-trips**
    - **Validates: Requirements 26.1, 26.2, 26.3**
  - [ ]* 14.3 Write property test for malformed input
    - **Property 32: Malformed files are rejected without side effects**
    - **Validates: Requirements 26.5**

- [x] 15. Raster and PDF export
  - [x] 15.1 Implement PNG, JPG and WebP export at 1x and 2x
    - Same Renderer path (including blend modes), canvas size limit error
    - _Requirements: 20.3, 28.1, 28.2, 28.3_
  - [x] 15.2 Implement multi-page PDF export with `pdf-lib`
    - One PDF page per Page at its size, Master Elements included
    - _Requirements: 29.1, 29.2, 29.3_
  - [ ]* 15.3 Write property test for raster export scale
    - **Property 34: Raster export scale**
    - **Validates: Requirements 28.2**

- [x] 16. Final checkpoint
  - Ensure all tests pass, ask the user if questions arise.

## Notes

- Tasks marked with `*` are optional property tests and can be skipped for a faster MVP.
- Each property test references one design property and runs at least 100 iterations.
- Checkpoints mark the end of each milestone.

## Task Dependency Graph

```json
{
"waves": [
  { "id": 0, "tasks": ["1.1"] },
  { "id": 1, "tasks": ["1.2"] },
  { "id": 2, "tasks": ["1.3", "2.1"] },
  { "id": 3, "tasks": ["1.4", "1.5", "2.2", "2.5", "2.12", "4.1", "4.4"] },
  { "id": 4, "tasks": ["2.3", "2.6", "2.7", "2.15", "4.2", "4.3", "4.5", "4.6"] },
  { "id": 5, "tasks": ["2.4", "2.8", "2.9", "2.10"] },
  { "id": 6, "tasks": ["2.11", "2.13", "2.14"] },
  { "id": 7, "tasks": ["3"] },
  { "id": 8, "tasks": ["5.1", "5.3"] },
  { "id": 9, "tasks": ["5.2", "5.5", "5.6", "6.1", "6.2", "7.1", "7.2"] },
  { "id": 10, "tasks": ["5.4", "6.3", "7.3", "7.4", "8.1"] },
  { "id": 11, "tasks": ["7.5", "8.2"] },
  { "id": 12, "tasks": ["9"] },
  { "id": 13, "tasks": ["10.1"] },
  { "id": 14, "tasks": ["10.2", "10.5"] },
  { "id": 15, "tasks": ["10.3", "10.4"] },
  { "id": 16, "tasks": ["10.6", "10.7", "10.8"] },
  { "id": 17, "tasks": ["11"] },
  { "id": 18, "tasks": ["12.1"] },
  { "id": 19, "tasks": ["12.2", "12.4", "12.5"] },
  { "id": 20, "tasks": ["12.3", "12.7", "13.1"] },
  { "id": 21, "tasks": ["12.6", "13.2", "13.4"] },
  { "id": 22, "tasks": ["13.3", "14.1"] },
  { "id": 23, "tasks": ["14.2", "14.3", "15.1", "15.2"] },
  { "id": 24, "tasks": ["15.3"] },
  { "id": 25, "tasks": ["16"] }
]
}
```

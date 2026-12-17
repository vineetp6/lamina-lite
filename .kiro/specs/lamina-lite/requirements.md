# Requirements Document

## Introduction

Lamina Lite is a fast, local-first 2D design application written in TypeScript. It combines a Curvature-style Quick Pen vector tool, non-destructive raster image framing and adjustment, and multi-page layout with export. The Application renders its interactive viewport with HTML5 Canvas 2D and exports vector output as SVG. It targets a total footprint under 15 MB, keeps undo history in memory only, and stores documents in a compact deterministic `.lamlite` format. It does not bundle heavy WASM rendering engines. If packaged for desktop, it uses Tauri v2 with the operating system WebView.

Work is delivered in four milestones: (1) viewport, scene graph and primitives, (2) Quick Pen engine and SVG export, (3) raster images, clipping masks and blend modes, (4) multi-page layout, text styles, swatches and PDF/raster export. The first deliverable is the project structure, the Scene Graph types and the Quick Pen Solver module, built before any UI.

## Glossary

- **Application**: The Lamina Lite design application as a whole.
- **Scene Graph**: The in-memory typed tree of Documents, Pages, Layers and Objects that is the single source of truth for rendering, saving and export.
- **Document**: The top-level Scene Graph root, containing Pages, Swatches, Text Styles and assets.
- **Page**: A rectangular artboard positioned on the infinite Workspace.
- **Workspace**: The infinite pannable and zoomable canvas area that holds all Pages.
- **Viewport**: The HTML5 Canvas 2D surface that displays the Workspace.
- **Renderer**: The component that draws the Scene Graph onto the Viewport.
- **Object**: Any Scene Graph node that can be drawn: Path, Primitive, Image, Text Frame or Group.
- **Layer**: A node in the nested layer tree with visibility, lock, opacity and blend mode properties.
- **Path**: An Object made of Anchors and cubic Bézier Segments, open or closed.
- **Anchor**: A point on a Path with a position, an incoming Handle, an outgoing Handle and a node type of Smooth or Corner.
- **Handle**: A Bézier control point attached to an Anchor.
- **Segment**: The cubic Bézier curve between two adjacent Anchors.
- **Quick Pen Solver**: The pure mathematical module `quickPenSolver.ts` that computes Handles, Segment edits, subdivision, deletion healing and simplification.
- **Quick Pen Tool**: The interactive tool that uses the Quick Pen Solver to create and edit Paths.
- **Direct Select Tool**: The tool that shows and edits individual Anchors and Handles.
- **Primitive**: A Rectangle, Ellipse, Line or Polygon Object.
- **Boolean Engine**: The component that performs Union, Subtract, Intersect and Exclude on Paths.
- **Swatch**: A named Document-level color or gradient that Objects can link to.
- **Command**: A reversible Scene Graph edit expressed as a small JSON delta.
- **History**: The in-memory undo and redo stacks of Commands.
- **Image Object**: An Object that references a raster asset.
- **Clipping Frame**: A Path or Primitive that clips an Image Object.
- **Adjustment**: A non-destructive Brightness, Contrast, Saturation or Gaussian Blur setting on an Image Object.
- **Master Element**: A top-level Group marked to repeat on every Page.
- **Text Frame**: A Point Text or Area Text Object.
- **Text Style**: A named, reusable set of typographic properties (Heading, Subheading, Body, Caption or user-defined).
- **Grid**: The margins, columns and gutters configured for a Page.
- **Snapping Engine**: The component that aligns dragged Objects to Grid lines, Page edges and other Objects.
- **Serializer**: The component that reads and writes `.lamlite` files.
- **Exporter**: The component that produces SVG, PNG, JPG, WebP and PDF output.
- **Layers Panel**: The UI panel that displays and edits the layer tree.

## Requirements

### Requirement 1: Project Foundation and Footprint

**User Story:** As a user on a low-storage machine, I want a small application that never writes large temporary files, so that it runs on limited disk space.

#### Acceptance Criteria

1. THE Application SHALL be implemented in TypeScript.
2. THE Application SHALL draw the Viewport with HTML5 Canvas 2D without bundling a WASM rendering engine.
3. THE Application SHALL produce a production bundle smaller than 15 MB.
4. THE Application SHALL keep History in memory and write no scratch or tile cache files to disk.
5. WHERE desktop packaging is enabled, THE Application SHALL package with Tauri v2 using the operating system WebView.
6. THE Quick Pen Solver SHALL contain no dependency on the DOM, the Canvas or React.

### Requirement 2: Scene Graph

**User Story:** As a developer, I want one typed scene graph, so that rendering, saving and export all operate on the same data.

#### Acceptance Criteria

1. THE Scene Graph SHALL define typed interfaces for Document, Page, Layer, Path, Anchor, Primitive, Image Object, Text Frame, Group, Swatch and Text Style.
2. THE Scene Graph SHALL assign each node a unique identifier.
3. THE Scene Graph SHALL store each Object's transform as a 2D affine matrix.
4. WHEN a node is added to or removed from the Scene Graph, THE Scene Graph SHALL keep parent and child references consistent.

### Requirement 3: Viewport, Pan and Zoom

**User Story:** As a designer, I want an infinite pannable and zoomable workspace, so that I can navigate large layouts.

#### Acceptance Criteria

1. WHEN the user drags with the pan gesture, THE Viewport SHALL translate the Workspace by the drag delta.
2. WHEN the user zooms, THE Viewport SHALL keep the Workspace point under the cursor fixed on screen.
3. THE Viewport SHALL limit zoom to a range of 2% to 6400%.
4. WHEN the Scene Graph changes, THE Renderer SHALL redraw only the next animation frame and not more than once per frame.

### Requirement 4: Undo and Redo

**User Story:** As a designer, I want undo and redo, so that I can recover from mistakes.

#### Acceptance Criteria

1. WHEN the user performs an edit, THE History SHALL record it as a Command containing a JSON delta.
2. WHEN the user invokes undo, THE History SHALL reverse the most recent Command.
3. WHEN the user invokes redo, THE History SHALL reapply the most recently undone Command.
4. WHILE the undo stack holds 50 Commands, THE History SHALL discard the oldest Command when a new Command is recorded.
5. WHEN a new Command is recorded after an undo, THE History SHALL clear the redo stack.
6. WHEN a Command is undone and then redone, THE Scene Graph SHALL equal the Scene Graph before the undo.

### Requirement 5: Layers Panel

**User Story:** As a designer, I want a nested layer tree, so that I can organize and control objects.

#### Acceptance Criteria

1. THE Layers Panel SHALL display Layers and Objects as a nested tree.
2. WHEN the user toggles visibility on a Layer, THE Renderer SHALL omit that Layer and its descendants from drawing.
3. WHILE a Layer is locked, THE Application SHALL reject selection and editing of that Layer and its descendants.
4. WHEN the user changes Layer opacity, THE Renderer SHALL draw the Layer with the opacity value between 0 and 1.
5. WHEN the user reorders a node in the Layers Panel, THE Scene Graph SHALL update the draw order to match.

### Requirement 6: Auto-Smooth Spline Solver

**User Story:** As a designer, I want smooth curves from simple clicks, so that I do not drag handles manually.

#### Acceptance Criteria

1. WHEN the Quick Pen Solver receives three or more Smooth Anchors, THE Quick Pen Solver SHALL compute cubic Bézier Handles using centripetal Catmull-Rom interpolation.
2. THE Quick Pen Solver SHALL produce Handles at each interior Smooth Anchor that are collinear with the Anchor and point in opposite directions, giving C1 tangent direction continuity.
3. WHEN two consecutive Anchors share the same position, THE Quick Pen Solver SHALL return finite Handle values with no NaN or Infinity.
4. WHEN a Path has fewer than three Anchors, THE Quick Pen Solver SHALL return straight or two-point Segments with finite Handles.
5. WHEN a Path is closed, THE Quick Pen Solver SHALL compute Handles at the first and last Anchors using wrap-around neighbors.
6. WHEN an Anchor is a Corner, THE Quick Pen Solver SHALL set that Anchor's Handles to zero length unless the user has set independent Handles.

### Requirement 7: Corner and Smooth Toggle

**User Story:** As a designer, I want to switch a node between corner and smooth, so that I can make sharp and rounded points.

#### Acceptance Criteria

1. WHEN the user double-clicks an Anchor with the Quick Pen Tool, THE Quick Pen Tool SHALL toggle that Anchor between Corner and Smooth.
2. WHEN the user Alt/Option-clicks an Anchor while placing or editing, THE Quick Pen Tool SHALL toggle that Anchor between Corner and Smooth.
3. WHEN an Anchor changes from Corner to Smooth, THE Quick Pen Solver SHALL recompute its Handles and those of its neighbors.
4. WHEN an Anchor changes from Smooth to Corner, THE Quick Pen Solver SHALL set its Handles to zero length.

### Requirement 8: Anchor Placement and Rubber-Band Preview

**User Story:** As a designer, I want to see the next curve before I click, so that I can place points accurately.

#### Acceptance Criteria

1. WHEN the user clicks on empty Workspace with the Quick Pen Tool, THE Quick Pen Tool SHALL append a Smooth Anchor at the click position.
2. WHILE the Quick Pen Tool has an active open Path and the cursor moves, THE Renderer SHALL draw a dashed preview of the Segment to the cursor position.
3. WHILE the preview is shown, THE Renderer SHALL include the change to the previous Segment caused by the candidate Anchor.
4. WHEN the user clicks, THE Quick Pen Tool SHALL commit the preview Segment as the placed Segment.

### Requirement 9: Segment Sculpting

**User Story:** As a designer, I want to drag a curve to bend it, so that I can shape it directly.

#### Acceptance Criteria

1. WHEN the cursor is within 6 screen pixels of a Segment, THE Renderer SHALL highlight that Segment.
2. WHEN the user drags a highlighted Segment, THE Quick Pen Solver SHALL adjust that Segment's control points so the curve at the grabbed parameter t follows the cursor.
3. WHEN the Quick Pen Solver adjusts a Segment, THE Quick Pen Solver SHALL update the adjacent Handles of Smooth Anchors to preserve tangent continuity.
4. WHEN a Segment is dragged, THE Quick Pen Solver SHALL leave the positions of its two end Anchors unchanged.
5. WHEN the user releases the drag, THE History SHALL record one Command for the whole drag.

### Requirement 10: Anchor Insertion and Healing Deletion

**User Story:** As a designer, I want to add and remove points without distorting the curve, so that editing stays predictable.

#### Acceptance Criteria

1. WHEN the user clicks a Segment without dragging, THE Quick Pen Solver SHALL insert an Anchor at the clicked parameter t using de Casteljau subdivision.
2. WHEN an Anchor is inserted, THE Quick Pen Solver SHALL produce two Segments whose combined curve equals the original Segment at every sampled t.
3. WHEN the user presses Delete or Backspace with an Anchor selected, THE Quick Pen Tool SHALL remove the Anchor.
4. WHEN an Anchor is removed, THE Quick Pen Solver SHALL recompute the Segment between its former neighbors so the curve is continuous with no gap.
5. IF removing an Anchor would leave a Path with fewer than two Anchors, THEN THE Quick Pen Tool SHALL delete the Path.

### Requirement 11: Open, Close and Resume Paths

**User Story:** As a designer, I want to close, finish and continue paths, so that I can control path topology.

#### Acceptance Criteria

1. WHEN the user clicks the first Anchor of an open Path being drawn, THE Quick Pen Tool SHALL close the Path with a smooth join.
2. WHEN the user double-clicks the first Anchor of an open Path being drawn, THE Quick Pen Tool SHALL close the Path with a corner join.
3. WHEN the user clicks an endpoint Anchor of an open Path, THE Quick Pen Tool SHALL resume drawing from that endpoint.
4. WHEN the user presses Enter or Esc while drawing, THE Quick Pen Tool SHALL commit the Path as open and end the drawing session.
5. WHEN a drawing session ends, THE History SHALL record one Command for the new Path.

### Requirement 12: Handle Override and Direct Select

**User Story:** As a designer, I want manual handle control when needed, so that I can fine-tune curves.

#### Acceptance Criteria

1. WHILE the user holds Ctrl or Cmd, THE Quick Pen Tool SHALL display the Handles of the selected Path.
2. WHILE the Direct Select Tool is active, THE Renderer SHALL display Anchors and Handles of the selected Path.
3. WHEN the user drags a Handle, THE Direct Select Tool SHALL move only that Handle and mark the Anchor as having independent Handles.
4. WHEN the user drags a Handle of a Smooth Anchor while holding no modifier key, THE Direct Select Tool SHALL mirror the opposite Handle direction to keep tangents collinear.

### Requirement 13: Path Simplification

**User Story:** As a designer, I want to reduce redundant points, so that paths stay clean and small.

#### Acceptance Criteria

1. WHEN the user invokes Simplify Path, THE Quick Pen Solver SHALL reduce the Anchor count using Ramer–Douglas–Peucker point reduction followed by Schneider cubic fitting.
2. WHEN a Path is simplified with tolerance e, THE Quick Pen Solver SHALL keep every original point within distance e of the simplified curve.
3. WHEN a Path is simplified, THE Quick Pen Solver SHALL keep the first and last Anchors of an open Path at their original positions.
4. WHEN a Path is simplified, THE Quick Pen Solver SHALL produce no more Anchors than the original Path.
5. WHEN a Path with two Anchors is simplified, THE Quick Pen Solver SHALL return the Path unchanged.

### Requirement 14: Shape Primitives

**User Story:** As a designer, I want basic shapes, so that I can build layouts quickly.

#### Acceptance Criteria

1. THE Application SHALL provide Rectangle, Ellipse, Line and Polygon tools.
2. WHEN the user edits the corner radius of a Rectangle, THE Renderer SHALL redraw the Rectangle with the new radius live.
3. IF the corner radius exceeds half the shorter side, THEN THE Application SHALL clamp the radius to half the shorter side.
4. WHEN the user invokes Convert to Path on a Primitive, THE Application SHALL replace it with a Path that has the same outline.

### Requirement 15: Boolean Operations

**User Story:** As a designer, I want to combine shapes, so that I can build complex forms.

#### Acceptance Criteria

1. WHEN the user applies Union, Subtract, Intersect or Exclude to two or more selected shapes, THE Boolean Engine SHALL produce a Path with the corresponding result.
2. WHEN the operation completes, THE History SHALL record one Command that restores the original shapes on undo.
3. IF the result of a Boolean operation is empty, THEN THE Application SHALL remove the operands and show a message that the result is empty.
4. IF fewer than two shapes are selected, THEN THE Application SHALL disable the Boolean operations.

### Requirement 16: Fill and Stroke Styling

**User Story:** As a designer, I want full fill and stroke control, so that I can style objects precisely.

#### Acceptance Criteria

1. THE Application SHALL support solid and linear gradient fills.
2. THE Application SHALL support stroke width, dash array, line cap and line join settings.
3. THE Application SHALL support stroke alignment of inside, center and outside.
4. WHEN stroke alignment is inside or outside, THE Renderer SHALL clip the stroke to the interior or exterior of the closed shape respectively.

### Requirement 17: Document Swatches

**User Story:** As a designer, I want linked swatches, so that changing a color updates every object using it.

#### Acceptance Criteria

1. THE Application SHALL provide a Swatches panel listing the Document's Swatches.
2. WHEN the user applies a Swatch to an Object fill or stroke, THE Scene Graph SHALL store a reference to the Swatch identifier.
3. WHEN the user edits a Swatch, THE Renderer SHALL redraw all linked Objects with the new value.
4. WHEN the user deletes a Swatch, THE Application SHALL replace references to it with the Swatch's last value as an unlinked color.

### Requirement 18: Image Placement

**User Story:** As a designer, I want to drop photos onto the canvas, so that I can compose with them.

#### Acceptance Criteria

1. WHEN the user drops a PNG, JPG or WebP file onto the Viewport, THE Application SHALL create an Image Object at the drop position.
2. IF the user drops an unsupported file type, THEN THE Application SHALL reject the file and show an error message.
3. WHEN the same image bytes are added more than once, THE Document SHALL store the asset once and reference it from each Image Object.

### Requirement 19: Vector Clipping Masks

**User Story:** As a designer, I want to frame photos inside vector shapes, so that I can crop creatively without losing pixels.

#### Acceptance Criteria

1. WHEN the user applies a Path or Primitive as a Clipping Frame to an Image Object, THE Renderer SHALL draw only the part of the image inside the frame.
2. WHILE an Image Object has a Clipping Frame, THE Application SHALL allow the user to pan, zoom and rotate the image inside the frame without changing the frame.
3. WHEN the user releases the Clipping Frame, THE Application SHALL restore the full Image Object and the frame as separate Objects.
4. THE Application SHALL leave the source asset bytes unchanged by clipping.

### Requirement 20: Blend Modes

**User Story:** As a designer, I want blend modes, so that layers can interact visually.

#### Acceptance Criteria

1. THE Application SHALL support Normal, Multiply, Screen and Overlay blend modes on Layers and Objects.
2. WHEN a blend mode is set, THE Renderer SHALL draw the node using the matching Canvas `globalCompositeOperation`.
3. WHEN the Exporter renders to raster, THE Exporter SHALL apply the same blend modes as the Viewport.

### Requirement 21: Image Adjustments and Crop

**User Story:** As a designer, I want non-destructive adjustments, so that I can tune photos and revert any time.

#### Acceptance Criteria

1. THE Application SHALL provide Brightness, Contrast, Saturation and Gaussian Blur sliders for an Image Object.
2. WHEN the user moves an Adjustment slider, THE Renderer SHALL redraw the Image Object using Canvas filter strings.
3. WHEN the user sets Adjustments to default values, THE Renderer SHALL draw the Image Object identically to an unadjusted image.
4. WHEN the user applies Crop, THE Application SHALL store a crop rectangle on the Image Object and keep the full source asset.
5. IF a crop rectangle extends outside the source image, THEN THE Application SHALL clamp it to the image bounds.

### Requirement 22: Multi-Page Workspace

**User Story:** As a designer, I want several pages on one workspace, so that I can design multi-page documents.

#### Acceptance Criteria

1. THE Application SHALL allow the user to add, duplicate, reorder, resize and delete Pages.
2. THE Application SHALL position Pages on the Workspace without overlap.
3. IF the user deletes the only remaining Page, THEN THE Application SHALL reject the deletion.

### Requirement 23: Grids and Smart Snapping

**User Story:** As a designer, I want grids and snapping, so that content aligns neatly.

#### Acceptance Criteria

1. THE Application SHALL let the user configure margins, column count and gutter width per Page.
2. WHEN margins, columns or gutters change, THE Renderer SHALL redraw the Grid guides.
3. WHILE the user drags an Object, THE Snapping Engine SHALL snap its edges and center to Grid lines, Page edges and other Object edges within 6 screen pixels.
4. WHEN a snap occurs, THE Renderer SHALL display a guide line at the snap position.

### Requirement 24: Master Elements

**User Story:** As a designer, I want headers and footers that repeat, so that I do not copy them on every page.

#### Acceptance Criteria

1. WHEN the user marks a top-level Group as a Master Element, THE Renderer SHALL draw it on every Page at the same position relative to the Page.
2. WHEN a Master Element is edited, THE Renderer SHALL show the change on every Page.
3. WHEN a Page is added, THE Application SHALL display existing Master Elements on it.
4. WHEN the user clears the Master Element mark, THE Application SHALL keep the Group on its original Page only.

### Requirement 25: Typography and Text Styles

**User Story:** As a designer, I want text frames and reusable styles, so that typography stays consistent.

#### Acceptance Criteria

1. THE Application SHALL provide Point Text and bounded Area Text Frames.
2. THE Application SHALL support font family, weight, size, line height, letter spacing and alignment on Text Frames.
3. THE Document SHALL include default Text Styles named Heading, Subheading, Body and Caption.
4. WHEN the user edits a Text Style, THE Renderer SHALL redraw all linked Text Frames on every Page.
5. WHILE a Text Frame is an Area Text Frame, THE Renderer SHALL wrap text to the frame width.
6. IF text overflows an Area Text Frame, THEN THE Renderer SHALL clip the overflow and display an overflow indicator.

### Requirement 26: `.lamlite` File Format

**User Story:** As a user, I want compact, reliable save and load, so that my work is portable and safe.

#### Acceptance Criteria

1. WHEN the user saves, THE Serializer SHALL write the Document as deterministic JSON, optionally bundled with assets in a zip archive.
2. WHEN the same Document is serialized twice, THE Serializer SHALL produce identical output.
3. WHEN a saved `.lamlite` file is loaded, THE Serializer SHALL produce a Document equal to the one saved.
4. THE Serializer SHALL include a format version number in every file.
5. IF a file is malformed or has an unsupported version, THEN THE Serializer SHALL reject it with a descriptive error and leave the open Document unchanged.
6. THE Serializer SHALL store each distinct asset once.

### Requirement 27: SVG Export

**User Story:** As a designer, I want clean SVG, so that I can use my artwork elsewhere.

#### Acceptance Criteria

1. WHEN the user exports to SVG, THE Exporter SHALL write the selected Layers or Page as SVG using `<path>` elements.
2. THE Exporter SHALL emit SVG path data with minimized whitespace and bounded numeric precision.
3. WHEN an SVG is exported, THE Exporter SHALL preserve fills, strokes, gradients and transforms.
4. WHEN the exported SVG is rendered, THE Exporter SHALL produce geometry within 0.01 units of the Scene Graph geometry.

### Requirement 28: Raster Export

**User Story:** As a designer, I want PNG, JPG and WebP, so that I can share images.

#### Acceptance Criteria

1. WHEN the user exports a Page or selection as PNG, JPG or WebP, THE Exporter SHALL render it at 1x or 2x scale as chosen.
2. WHEN a scale of 2x is chosen, THE Exporter SHALL produce an image whose pixel dimensions are twice those at 1x.
3. IF the requested pixel dimensions exceed the browser's maximum canvas size, THEN THE Exporter SHALL show an error and produce no file.

### Requirement 29: Multi-Page PDF Export

**User Story:** As a designer, I want one PDF of all pages, so that I can print or share the document.

#### Acceptance Criteria

1. WHEN the user exports to PDF, THE Exporter SHALL use `pdf-lib` to write one PDF containing every Page in order.
2. THE Exporter SHALL size each PDF page to match its Page dimensions.
3. WHEN a PDF is exported, THE Exporter SHALL include Master Elements on each Page.

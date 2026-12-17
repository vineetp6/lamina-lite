import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { applyBooleanAction, BOOLEAN_OPS, isBooleanEnabled } from '../boolean/booleanActions';
import { openDocument, saveDocument } from '../io/fileio';
import { LamliteFormatError } from '../io/serializer';
import { EXPORT_FILTERS, exportBinaryFile, inDesktopShell } from '../platform/io';
import { exportRaster } from '../export/raster';
import { exportSvg } from '../export/svg';
import { SaveAsDialog } from './SaveAsDialog';
import type { SaveAsChoice } from './saveAsModel';
import { drawHandlesOverlay } from '../render/handlesOverlay';
import { drawPenOverlay } from '../render/penOverlay';
import { Renderer, type RenderContext } from '../render/renderer';
import { drawSnapGuides } from '../render/snapOverlay';
import { createViewport, panBy, screenToWorld, zoomAt, type Viewport } from '../render/viewport';
import { isLocked } from '../scene/lock';
import { clearMaster, markMaster } from '../scene/masters';
import type { MeasureText } from '../scene/text';
import type { Id, Node, Rect, Vec2 } from '../scene/types';
import { adjustImageInFrame, applyClippingFrame, releaseClippingFrame } from '../tools/clipping';
import { DirectSelectTool } from '../tools/directSelect';
import { convertPrimitiveToPath, PrimitiveTool, type PrimitiveKind } from '../tools/primitives';
import { QuickPenTool } from '../tools/quickPen';
import { collectCandidates, snapBox, type SnapCandidates, type SnapGuide } from '../tools/snapping';
import { addTextFrame, createAreaText, createPointText, setText } from '../tools/text';
import { AdjustPanel } from './AdjustPanel';
import { BitmapCache } from './bitmapCache';
import { attachDropHandler } from './dropHandler';
import { ExportPanel } from './ExportPanel';
import { GridPanel } from './GridPanel';
import { groupSelection, ungroup } from './groupActions';
import { LayersPanel } from './LayersPanel';
import { PagesPanel } from './PagesPanel';
import { PathActions } from './PathActionsPanel';
import {
  deletePatches, hitMarquee, hitTopmost, movePatches, nodeBounds, pageAt, snapshotForMove, unionRects,
  type MoveSnapshot,
} from './sceneQueries';
import { loadedSession, newSession, type Session } from './session';
import { StylePanel } from './StylePanel';
import { SwatchesPanel } from './SwatchesPanel';
import { TextStylesPanel } from './TextStylesPanel';

type ToolId = 'select' | 'direct' | 'pen' | 'rect' | 'ellipse' | 'line' | 'polygon' | 'text' | 'hand';

const TOOLS: { id: ToolId; label: string; key: string; title: string }[] = [
  { id: 'select', label: '↖', key: 'v', title: 'Select / Move (V)' },
  { id: 'direct', label: '⌖', key: 'a', title: 'Direct Select – anchors & handles (A)' },
  { id: 'pen', label: '✎', key: 'p', title: 'Quick Pen (P)' },
  { id: 'rect', label: '▭', key: 'r', title: 'Rectangle (R)' },
  { id: 'ellipse', label: '◯', key: 'e', title: 'Ellipse (E)' },
  { id: 'line', label: '╱', key: 'l', title: 'Line (L)' },
  { id: 'polygon', label: '⬠', key: 'y', title: 'Polygon (Y)' },
  { id: 'text', label: 'T', key: 't', title: 'Text – click for point text, drag for area text (T)' },
  { id: 'hand', label: '✋', key: 'h', title: 'Hand / Pan (H, or hold Space)' },
];

const PRIMITIVE_TOOLS: readonly ToolId[] = ['rect', 'ellipse', 'line', 'polygon'];

type Drag =
  | { kind: 'pan'; last: Vec2 }
  | { kind: 'move'; start: Vec2; snap: MoveSnapshot; box: Rect | null; candidates: SnapCandidates; moved: boolean }
  | { kind: 'marquee'; start: Vec2; current: Vec2; additive: boolean }
  | { kind: 'text'; start: Vec2; current: Vec2 }
  | { kind: 'tool' };

const isEditableTarget = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName));

function typeOf(n: Node | undefined): string | null {
  return n && 'type' in n ? n.type : null;
}

/** WebP → PNG for the PDF exporter (pdf-lib embeds only PNG/JPEG). */
async function webpToPng(bytes: Uint8Array): Promise<{ bytes: Uint8Array; mime: 'image/png' } | null> {
  try {
    const bmp = await createImageBitmap(new Blob([bytes as BlobPart], { type: 'image/webp' }));
    const canvas = document.createElement('canvas');
    canvas.width = bmp.width;
    canvas.height = bmp.height;
    canvas.getContext('2d')!.drawImage(bmp, 0, 0);
    bmp.close();
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'));
    return blob ? { bytes: new Uint8Array(await blob.arrayBuffer()), mime: 'image/png' } : null;
  } catch {
    return null;
  }
}

export function App() {
  const [session, setSession] = useState<Session>(() => newSession());
  const sessionRef = useRef(session);
  sessionRef.current = session;
  const { store, history } = session;

  const [rev, setRev] = useState(0);
  const bump = useCallback(() => setRev((r) => r + 1), []);
  const [tool, setTool] = useState<ToolId>('select');
  const toolRef = useRef(tool);
  toolRef.current = tool;
  const [selection, setSelectionState] = useState<Id[]>([]);
  const selectionRef = useRef(selection);
  selectionRef.current = selection;
  const [activeLayerId, setActiveLayerId] = useState<Id>(() => session.store.document.layers[0]!.id);
  const [activePageId, setActivePageId] = useState<Id>(() => session.store.document.pages[0]!.id);
  const [toast, setToast] = useState<string | null>(null);
  const [saveAsOpen, setSaveAsOpen] = useState(false);
  const [dirty, setDirty] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef<Viewport>(createViewport());
  const dprRef = useRef(1);
  const rendererRef = useRef<Renderer | null>(null);
  const measureRef = useRef<MeasureText | undefined>(undefined);
  const bitmaps = useMemo(() => new BitmapCache(), []);
  const dragRef = useRef<Drag | null>(null);
  const guidesRef = useRef<SnapGuide[]>([]);
  const spaceRef = useRef(false);
  const frameRef = useRef<number | null>(null);

  const doc = store.document;
  const activeLayer = doc.layers.find((l) => l.id === activeLayerId) ?? doc.layers[0]!;
  const activePage = doc.pages.find((p) => p.id === activePageId) ?? doc.pages[0]!;

  const notify = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((t) => (t === msg ? null : t)), 4000);
  }, []);

  // ---- tools (recreated per session; the pen also per layer/page) ----
  const direct = useMemo(() => new DirectSelectTool(store, history), [store, history]);
  const penRef = useRef<QuickPenTool | null>(null);
  const penKeyRef = useRef('');
  const getPen = useCallback((pageId: Id): QuickPenTool => {
    const key = `${activeLayer.id}|${pageId}`;
    const current = penRef.current;
    if (!current || (penKeyRef.current !== key && current.state.mode !== 'drawing')) {
      penRef.current = new QuickPenTool(store, history, {
        layerId: activeLayer.id, pageId, getZoom: () => viewportRef.current.zoom,
      });
      penKeyRef.current = key;
    }
    return penRef.current!;
  }, [store, history, activeLayer.id]);
  useEffect(() => { penRef.current = null; }, [store]);
  const primRef = useRef<PrimitiveTool | null>(null);

  const setSelection = useCallback((ids: Id[]) => {
    const s = sessionRef.current.store;
    const clean = ids.filter((id) => s.has(id));
    setSelectionState(clean);
    if (clean.length === 1) {
      const node = s.get(clean[0]!);
      if (toolRef.current === 'direct' && typeOf(node) === 'path') direct.select(clean[0]!);
      if (toolRef.current === 'pen' && typeOf(node) === 'path' && penRef.current && penRef.current.state.mode !== 'drawing') {
        penRef.current.setTarget(clean[0]!);
      }
      // Follow the selection's layer so new objects land next to it.
      let p: Id | null = clean[0]!;
      while (p !== null && s.parentOf(p) !== null) p = s.parentOf(p);
      if (p) setActiveLayerId(p);
    }
  }, [direct]);

  // ---- drawing ----
  const drawOverlays = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d')!;
    const v = viewportRef.current;
    const dpr = dprRef.current;
    const s = sessionRef.current.store;
    ctx.save();
    ctx.setTransform(v.zoom * dpr, 0, 0, v.zoom * dpr, v.panX * dpr, v.panY * dpr);
    const px = 1 / v.zoom;

    // Selection boxes.
    ctx.strokeStyle = '#0a84ff';
    ctx.lineWidth = px;
    ctx.setLineDash([4 * px, 3 * px]);
    for (const id of selectionRef.current) {
      const r = nodeBounds(s, id, measureRef.current);
      if (r) ctx.strokeRect(r.x, r.y, r.w, r.h);
    }
    ctx.setLineDash([]);

    const t = toolRef.current;
    if (t === 'pen' && penRef.current) drawPenOverlay(ctx, penRef.current.state, v.zoom);
    if (t === 'direct' && direct.selectedPath) {
      drawHandlesOverlay(ctx, direct.selectedPath.anchors, direct.selectedPath.transform, { zoom: v.zoom });
    }
    drawSnapGuides(ctx, guidesRef.current, v.zoom);

    const d = dragRef.current;
    if (d && (d.kind === 'marquee' || d.kind === 'text')) {
      const x = Math.min(d.start.x, d.current.x), y = Math.min(d.start.y, d.current.y);
      ctx.strokeStyle = '#0a84ff';
      ctx.setLineDash([3 * px, 3 * px]);
      ctx.strokeRect(x, y, Math.abs(d.current.x - d.start.x), Math.abs(d.current.y - d.start.y));
    }
    ctx.restore();
  }, [direct]);

  /** At most one full redraw per animation frame (Req 3.4). */
  const requestDraw = useCallback(() => {
    if (frameRef.current !== null) return;
    frameRef.current = requestAnimationFrame(() => {
      frameRef.current = null;
      rendererRef.current?.render();
      drawOverlays();
    });
  }, [drawOverlays]);

  // Renderer + resize.
  useEffect(() => {
    const canvas = canvasRef.current!;
    const wrap = wrapRef.current!;
    const ctx = canvas.getContext('2d')!;
    measureRef.current = (text, font) => { ctx.font = font; return ctx.measureText(text).width; };
    rendererRef.current = new Renderer({
      ctx: ctx as unknown as RenderContext,
      getDocument: () => sessionRef.current.store.document,
      getViewport: () => {
        const v = viewportRef.current, dpr = dprRef.current;
        return { zoom: v.zoom * dpr, panX: v.panX * dpr, panY: v.panY * dpr };
      },
      getSize: () => ({ width: canvas.width, height: canvas.height }),
      imageCache: bitmaps,
      pageColor: '#ffffff',
    });
    const resize = () => {
      const dpr = window.devicePixelRatio || 1;
      dprRef.current = dpr;
      canvas.width = Math.max(1, Math.round(wrap.clientWidth * dpr));
      canvas.height = Math.max(1, Math.round(wrap.clientHeight * dpr));
      canvas.style.width = `${wrap.clientWidth}px`;
      canvas.style.height = `${wrap.clientHeight}px`;
      requestDraw();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);
    resize();
    return () => ro.disconnect();
  }, [bitmaps, requestDraw]);

  const fitPage = useCallback((pageId?: Id) => {
    const wrap = wrapRef.current;
    const d = sessionRef.current.store.document;
    const page = d.pages.find((p) => p.id === pageId) ?? d.pages[0];
    if (!wrap || !page) return;
    const pad = 48;
    const zoom = Math.min((wrap.clientWidth - pad * 2) / page.w, (wrap.clientHeight - pad * 2) / page.h);
    const z = Math.max(0.02, Math.min(64, zoom));
    viewportRef.current = {
      zoom: z,
      panX: (wrap.clientWidth - page.w * z) / 2 - page.x * z,
      panY: (wrap.clientHeight - page.h * z) / 2 - page.y * z,
    };
    requestDraw();
  }, [requestDraw]);

  // Subscribe to history: redraw on every change, refresh panels on commits.
  useEffect(() => {
    bitmaps.sync(store.document.assets, session.assets, requestDraw);
    return history.subscribe((kind) => {
      requestDraw();
      if (kind === 'commit') {
        setDirty(true);
        bitmaps.sync(store.document.assets, session.assets, requestDraw);
        setSelectionState((sel) => sel.filter((id) => store.has(id)));
        bump();
      }
    });
  }, [history, store, session.assets, bitmaps, requestDraw, bump]);

  useEffect(() => { fitPage(); }, [session, fitPage]);
  useEffect(() => { requestDraw(); }, [selection, tool, rev, requestDraw]);

  // Image drag-and-drop (PNG/JPG/WebP) through the platform adapter.
  useEffect(() => {
    const target = wrapRef.current!;
    return attachDropHandler({
      target,
      toWorkspace: (cx, cy) => {
        const r = target.getBoundingClientRect();
        return screenToWorld(viewportRef.current, { x: cx - r.left, y: cy - r.top });
      },
      getContext: () => {
        const s = sessionRef.current;
        const d = s.store.document;
        const layer = d.layers.find((l) => l.id === activeLayerId && !l.locked) ?? d.layers.find((l) => !l.locked) ?? d.layers[0]!;
        return { store: s.store, history: s.history, assets: s.assets, layerId: layer.id, pageId: activePageId };
      },
      onResult: (result, file) => {
        if (!result.ok) notify(`${file.name}: ${result.error}`);
        else setSelection([result.node.id]);
      },
    });
  }, [activeLayerId, activePageId, notify, setSelection]);

  // ---- pointer input ----
  const toWorld = (e: { clientX: number; clientY: number }): Vec2 => {
    const r = canvasRef.current!.getBoundingClientRect();
    return screenToWorld(viewportRef.current, { x: e.clientX - r.left, y: e.clientY - r.top });
  };
  const mods = (e: React.PointerEvent | React.MouseEvent) => ({ alt: e.altKey, ctrl: e.ctrlKey, meta: e.metaKey, shift: e.shiftKey });

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    canvasRef.current!.setPointerCapture(e.pointerId);
    const pt = toWorld(e);
    const t = toolRef.current;
    if (e.button === 1 || t === 'hand' || spaceRef.current) {
      dragRef.current = { kind: 'pan', last: { x: e.clientX, y: e.clientY } };
      return;
    }
    if (e.button !== 0) return;
    const page = pageAt(store.document, pt);
    if (page && page.id !== activePageId) setActivePageId(page.id);
    const pageId = page?.id ?? activePage.id;
    if (activeLayer.locked && t !== 'select' && t !== 'direct') {
      notify(`Layer "${activeLayer.name}" is locked. Unlock it or pick another layer.`);
      return;
    }

    try {
      if (t === 'select') {
        const hit = hitTopmost(store, pt, 3 / viewportRef.current.zoom, measureRef.current);
        if (hit) {
          let sel = selectionRef.current;
          if (e.shiftKey) sel = sel.includes(hit) ? sel.filter((i) => i !== hit) : [...sel, hit];
          else if (!sel.includes(hit)) sel = [hit];
          setSelection(sel);
          const ids = sel.filter((id) => !isLocked(store, id));
          const others = store.document.layers.flatMap((l) => (l.visible ? l.children : []))
            .filter((n) => !ids.includes(n.id))
            .map((n) => nodeBounds(store, n.id, measureRef.current))
            .filter((r): r is Rect => r !== null);
          dragRef.current = {
            kind: 'move', start: pt, snap: snapshotForMove(store, ids), moved: false,
            box: unionRects(ids.map((id) => nodeBounds(store, id, measureRef.current)).filter((r): r is Rect => r !== null)),
            candidates: collectCandidates(store.document.pages, others),
          };
        } else {
          dragRef.current = { kind: 'marquee', start: pt, current: pt, additive: e.shiftKey };
          if (!e.shiftKey) setSelection([]);
        }
      } else if (t === 'direct') {
        direct.pointerDown(pt, mods(e), viewportRef.current.zoom);
        dragRef.current = { kind: 'tool' };
        setSelectionState(direct.selectedPathId ? [direct.selectedPathId] : []);
      } else if (t === 'pen') {
        getPen(pageId).pointerDown(pt, mods(e));
        dragRef.current = { kind: 'tool' };
      } else if (PRIMITIVE_TOOLS.includes(t)) {
        primRef.current = new PrimitiveTool(history, store, { kind: t as PrimitiveKind, parentId: activeLayer.id, pageId });
        primRef.current.down(pt);
        dragRef.current = { kind: 'tool' };
      } else if (t === 'text') {
        dragRef.current = { kind: 'text', start: pt, current: pt };
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err));
    }
    requestDraw();
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = toWorld(e);
    const d = dragRef.current;
    const t = toolRef.current;
    try {
      if (d?.kind === 'pan') {
        viewportRef.current = panBy(viewportRef.current, e.clientX - d.last.x, e.clientY - d.last.y);
        d.last = { x: e.clientX, y: e.clientY };
      } else if (d?.kind === 'move') {
        let dx = pt.x - d.start.x, dy = pt.y - d.start.y;
        if (!d.moved && Math.hypot(dx, dy) * viewportRef.current.zoom < 2) return;
        if (!d.moved) { history.begin('Move'); d.moved = true; }
        guidesRef.current = [];
        if (d.box && !e.altKey) { // Alt disables magnetic snapping
          const snapped = snapBox({ ...d.box, x: d.box.x + dx, y: d.box.y + dy }, d.candidates, viewportRef.current.zoom);
          dx += snapped.dx;
          dy += snapped.dy;
          guidesRef.current = snapped.guides;
        }
        history.apply(movePatches(d.snap, dx, dy));
      } else if (d?.kind === 'marquee' || d?.kind === 'text') {
        d.current = pt;
      } else if (t === 'direct' && d?.kind === 'tool') {
        direct.pointerMove(pt, mods(e));
      } else if (t === 'pen') {
        penRef.current?.pointerMove(pt, mods(e));
      } else if (PRIMITIVE_TOOLS.includes(t) && primRef.current) {
        primRef.current.move(pt, { shift: e.shiftKey });
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err));
    }
    requestDraw();
  };

  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = toWorld(e);
    const d = dragRef.current;
    dragRef.current = null;
    guidesRef.current = [];
    const t = toolRef.current;
    try {
      if (d?.kind === 'move' && d.moved) history.commit();
      else if (d?.kind === 'marquee') {
        const r = { x: Math.min(d.start.x, pt.x), y: Math.min(d.start.y, pt.y), w: Math.abs(pt.x - d.start.x), h: Math.abs(pt.y - d.start.y) };
        if (r.w > 1 || r.h > 1) {
          const hits = hitMarquee(store, r, measureRef.current);
          setSelection(d.additive ? [...new Set([...selectionRef.current, ...hits])] : hits);
        }
      } else if (d?.kind === 'text') {
        const pageId = pageAt(store.document, d.start)?.id ?? activePage.id;
        const styleId = store.document.textStyles.find((s) => s.name === 'Body')?.id ?? null;
        const w = Math.abs(pt.x - d.start.x), h = Math.abs(pt.y - d.start.y);
        const node = w * viewportRef.current.zoom > 8 && h * viewportRef.current.zoom > 8
          ? createAreaText(Math.min(d.start.x, pt.x), Math.min(d.start.y, pt.y), w, h, { pageId, styleId, text: 'Area text. Edit it in the Text panel.' })
          : createPointText(d.start.x, d.start.y, { pageId, styleId, text: 'Text' });
        addTextFrame(history, node, activeLayer.id, undefined, store);
        setSelection([node.id]);
      } else if (t === 'direct' && d?.kind === 'tool') {
        direct.pointerUp(pt, mods(e));
      } else if (t === 'pen' && penRef.current) {
        penRef.current.pointerUp(pt, mods(e));
        const id = penRef.current.state.pathId;
        if (id && store.has(id)) setSelectionState([id]);
      } else if (PRIMITIVE_TOOLS.includes(t) && primRef.current) {
        const node = primRef.current.up(pt, { shift: e.shiftKey });
        primRef.current = null;
        if (node) setSelection([node.id]);
      }
    } catch (err) {
      if (history.inTransaction) history.cancel();
      notify(err instanceof Error ? err.message : String(err));
    }
    requestDraw();
  };

  const onDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (toolRef.current !== 'pen' || !penRef.current) return;
    try {
      penRef.current.doubleClick(toWorld(e), mods(e));
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err));
    }
    requestDraw();
  };

  const onWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    const r = canvasRef.current!.getBoundingClientRect();
    if (e.ctrlKey || e.metaKey) {
      viewportRef.current = zoomAt(viewportRef.current, { x: e.clientX - r.left, y: e.clientY - r.top }, Math.exp(-e.deltaY * 0.0015));
    } else {
      viewportRef.current = panBy(viewportRef.current, -(e.shiftKey ? e.deltaY : e.deltaX), -(e.shiftKey ? 0 : e.deltaY));
    }
    requestDraw();
  };

  // Ctrl+wheel must not zoom the whole WebView page.
  useEffect(() => {
    const c = canvasRef.current!;
    const block = (e: WheelEvent) => { if (e.ctrlKey || e.metaKey) e.preventDefault(); };
    c.addEventListener('wheel', block, { passive: false });
    return () => c.removeEventListener('wheel', block);
  }, []);

  // ---- commands ----
  const confirmDiscard = useCallback(() => !dirty || window.confirm('Discard unsaved changes?'), [dirty]);

  const switchSession = useCallback((s: Session) => {
    bitmaps.clear();
    penRef.current = null;
    setSession(s);
    setSelectionState([]);
    setActiveLayerId(s.store.document.layers[0]!.id);
    setActivePageId(s.store.document.pages[0]!.id);
    setDirty(false);
  }, [bitmaps]);

  const cmdNew = useCallback(() => { if (confirmDiscard()) switchSession(newSession()); }, [confirmDiscard, switchSession]);

  const cmdOpen = useCallback(async () => {
    if (!confirmDiscard()) return;
    try {
      const opened = await openDocument();
      if (opened) switchSession(loadedSession(opened.doc, opened.assets, opened.name, opened.path));
    } catch (err) {
      notify(err instanceof LamliteFormatError ? `Could not open file: ${err.message}` : 'Could not open file.');
    }
  }, [confirmDiscard, switchSession, notify]);

  /** Writes the editable .lamlite document. `fileName` set = Save As (always asks for a location). */
  const saveLamlite = useCallback(async (fileName?: string) => {
    const s = sessionRef.current;
    try {
      const hasAssets = Object.keys(s.store.document.assets).length > 0;
      const path = await saveDocument(s.store.document, s.assets, {
        bundle: hasAssets, fileName: fileName ?? s.fileName, existingPath: fileName ? undefined : s.path,
      });
      if (path === null) return;
      if (fileName) s.fileName = fileName;
      if (path) {
        s.path = path;
        s.fileName = path.split(/[\\/]/).pop() ?? s.fileName;
      }
      setDirty(false);
      notify(`Saved ${s.fileName}`);
    } catch (err) {
      notify(`Save failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }, [notify]);

  /** Ctrl+S saves .lamlite in place; Save As opens the format dialog. */
  const cmdSave = useCallback(async (saveAs = false) => {
    if (saveAs) setSaveAsOpen(true);
    else await saveLamlite();
  }, [saveLamlite]);

  const cmdExportPdf = useCallback(async (fileName?: string) => {
    const s = sessionRef.current;
    try {
      const { exportPdf } = await import('../export/pdf'); // pdf-lib loads only when needed
      const bytes = await exportPdf(s.store.document, s.assets, { convertWebp: webpToPng });
      const name = fileName ?? `${s.fileName.replace(/\.lamlite$/i, '') || 'document'}.pdf`;
      const saved = await exportBinaryFile(bytes, name, [EXPORT_FILTERS.pdf]);
      if (saved) notify(`Exported ${name}`);
    } catch (err) {
      notify(`PDF export failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }, [notify]);

  /** Handles the Save As dialog. Image/SVG/PDF exports leave the open document's name and saved state alone. */
  const onSaveAs = useCallback(async (c: SaveAsChoice) => {
    setSaveAsOpen(false);
    if (c.format === 'lamlite') return saveLamlite(c.fileName);
    if (c.format === 'pdf') return cmdExportPdf(c.fileName);
    const d = sessionRef.current.store.document;
    const page = d.pages.find((p) => p.id === c.pageId) ?? d.pages[0]!;
    try {
      const data = c.format === 'svg'
        ? exportSvg(d, { page })
        : await exportRaster(d, { format: c.format, scale: c.scale, page, imageCache: bitmaps });
      const saved = await exportBinaryFile(data, c.fileName, [EXPORT_FILTERS[c.format]]);
      if (saved) notify(`Exported ${c.fileName}`);
    } catch (err) {
      notify(`Export failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }, [saveLamlite, cmdExportPdf, bitmaps, notify]);

  const undo = useCallback(() => {
    if (history.inTransaction) return;
    if (penRef.current?.state.mode === 'drawing') penRef.current.keyDown('Escape');
    history.undo();
    penRef.current?.setTarget(null);
    direct.select(null);
  }, [history, direct]);
  const redo = useCallback(() => {
    if (history.inTransaction) return;
    history.redo();
    penRef.current?.setTarget(null);
    direct.select(null);
  }, [history, direct]);

  const run = useCallback((fn: () => void) => {
    try { fn(); } catch (err) { notify(err instanceof Error ? err.message : String(err)); }
  }, [notify]);

  const deleteSelection = useCallback(() => {
    const patches = deletePatches(store, selectionRef.current);
    if (patches.length) run(() => history.run('Delete', patches));
    setSelectionState([]);
  }, [store, history, run]);

  // ---- keyboard ----
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isEditableTarget(e.target) || document.querySelector('dialog[open]')) return;
      const k = e.key.toLowerCase();
      const ctrl = e.ctrlKey || e.metaKey;
      if (ctrl && k === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
      if (ctrl && k === 'y') { e.preventDefault(); redo(); return; }
      if (ctrl && k === 's') { e.preventDefault(); void cmdSave(e.shiftKey); return; }
      if (ctrl && k === 'o') { e.preventDefault(); void cmdOpen(); return; }
      if (ctrl && k === 'n') { e.preventDefault(); cmdNew(); return; }
      if (ctrl && k === 'g') {
        e.preventDefault();
        run(() => {
          if (e.shiftKey) {
            const id = selectionRef.current[0];
            if (id) setSelection(ungroup(history, store, id));
          } else {
            const g = groupSelection(history, store, selectionRef.current);
            if (g) setSelection([g]);
          }
        });
        return;
      }
      if (ctrl && k === '0') { e.preventDefault(); fitPage(activePageId); return; }
      if (e.key === ' ') { spaceRef.current = true; return; }

      const pen = penRef.current;
      if (toolRef.current === 'pen' && pen) {
        const editingAnchor = pen.state.mode === 'editing' && pen.state.selectedAnchor !== null;
        if (pen.state.mode === 'drawing' || editingAnchor || e.key === 'Control' || e.key === 'Meta' || e.key === 'Escape') {
          run(() => pen.keyDown(e.key));
          if (e.key === 'Delete' || e.key === 'Backspace') e.preventDefault();
          requestDraw();
          return;
        }
      }
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); deleteSelection(); return; }
      if (e.key === 'Escape') { setSelection([]); return; }
      if (!ctrl && !e.altKey) {
        const t = TOOLS.find((x) => x.key === k);
        if (t) setTool(t.id);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === ' ') spaceRef.current = false;
      if (penRef.current) { penRef.current.keyUp(e.key); requestDraw(); }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => { window.removeEventListener('keydown', onKeyDown); window.removeEventListener('keyup', onKeyUp); };
  }, [undo, redo, cmdSave, cmdOpen, cmdNew, fitPage, activePageId, deleteSelection, history, store, run, setSelection, requestDraw]);

  // Switching tools: hand the selected path to the pen / direct-select tools.
  useEffect(() => {
    const id = selectionRef.current.length === 1 ? selectionRef.current[0]! : null;
    const isPath = id !== null && typeOf(store.get(id)) === 'path';
    if (tool === 'direct') direct.select(isPath ? id : null);
    if (tool === 'pen') {
      const pen = getPen(activePage.id);
      if (pen.state.mode !== 'drawing') pen.setTarget(isPath ? id : null);
    } else if (penRef.current?.state.mode === 'drawing') {
      penRef.current.keyDown('Enter'); // commit an open path when leaving the pen
    }
  }, [tool]); // Intentionally runs only when the tool changes.

  // Warn before closing with unsaved changes.
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => { if (dirty) e.preventDefault(); };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [dirty]);

  useEffect(() => {
    document.title = `${dirty ? '• ' : ''}${session.fileName} – Lamina Lite`;
  }, [dirty, session.fileName]);

  // ---- selection-dependent actions ----
  const selNodes = selection.map((id) => store.get(id)).filter((n): n is Node => !!n);
  const single = selNodes.length === 1 ? selNodes[0]! : null;
  const singleType = typeOf(single ?? undefined);
  const image = selNodes.find((n) => typeOf(n) === 'image');
  const frame = selNodes.find((n) => ['path', 'rect', 'ellipse', 'polygon'].includes(typeOf(n) ?? ''));
  const clippedImage = single && singleType === 'image' && (single as { clipFrameId: Id | null }).clipFrameId ? single : null;
  const isTopGroup = single && singleType === 'group' && store.parentOf(single.id) !== null && !('type' in store.get(store.parentOf(single.id)!)!);
  const textNode = single && singleType === 'text' ? (single as { id: Id; text: string }) : null;
  const clipCtx = { store, history };

  const nudgeImage = (adj: Parameters<typeof adjustImageInFrame>[2]) => {
    if (!clippedImage) return;
    const res = adjustImageInFrame(clipCtx, clippedImage.id, adj);
    if (!res.ok) notify(res.error);
  };

  return (
    <div className="app" data-rev={rev}>
      <header className="topbar">
        <strong className="brand">Lamina Lite</strong>
        <button type="button" onClick={cmdNew} title="New (Ctrl+N)">New</button>
        <button type="button" onClick={() => { void cmdOpen(); }} title="Open (Ctrl+O)">Open</button>
        <button type="button" onClick={() => { void cmdSave(false); }} title="Save (Ctrl+S)">Save</button>
        <button type="button" onClick={() => { void cmdSave(true); }} title="Save As or export PNG, JPG, WebP, SVG, PDF (Ctrl+Shift+S)">Save As…</button>
        <span className="sep" />
        <button type="button" onClick={undo} disabled={!history.canUndo} title="Undo (Ctrl+Z)">Undo</button>
        <button type="button" onClick={redo} disabled={!history.canRedo} title="Redo (Ctrl+Shift+Z)">Redo</button>
        <span className="sep" />
        <label>
          Page
          <select value={activePage.id} onChange={(e) => { setActivePageId(e.target.value); fitPage(e.target.value); }}>
            {doc.pages.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <label>
          Layer
          <select value={activeLayer.id} onChange={(e) => setActiveLayerId(e.target.value)}>
            {doc.layers.map((l) => <option key={l.id} value={l.id}>{l.name}{l.locked ? ' (locked)' : ''}</option>)}
          </select>
        </label>
        <button type="button" onClick={() => fitPage(activePage.id)} title="Fit page (Ctrl+0)">Fit</button>
        <span className="zoom">{Math.round(viewportRef.current.zoom * 100)}%</span>
        <span className="grow" />
        <span className="mode">{inDesktopShell() ? 'Desktop' : 'Browser'}</span>
        <span className="file">{dirty ? '• ' : ''}{session.fileName}</span>
      </header>

      <nav className="toolbar" aria-label="Tools">
        {TOOLS.map((t) => (
          <button key={t.id} type="button" className={tool === t.id ? 'active' : ''} title={t.title} aria-pressed={tool === t.id} onClick={() => setTool(t.id)}>
            {t.label}
          </button>
        ))}
      </nav>

      <main className="stage" ref={wrapRef}>
        <canvas
          ref={canvasRef}
          className={`tool-${tool}`}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onDoubleClick={onDoubleClick}
          onWheel={onWheel}
          onContextMenu={(e) => e.preventDefault()}
        />
        <div className="hint">
          {tool === 'pen' && 'Click to place smooth points · Alt+click or double-click toggles corner · click first point to close · Enter/Esc finishes · drag a segment to bend · click a segment to add a point · Ctrl shows handles'}
          {tool === 'select' && 'Click or drag to select · drag to move (Alt = no snapping) · Shift adds · drop PNG/JPG/WebP images here'}
          {tool === 'direct' && 'Drag anchors or handles · hold Alt/Shift to break handle symmetry'}
          {PRIMITIVE_TOOLS.includes(tool) && 'Drag to draw · Shift constrains'}
          {tool === 'text' && 'Click for point text · drag for an area text frame'}
          {tool === 'hand' && 'Drag to pan · Ctrl+wheel zooms'}
        </div>
        {toast && <div className="toast" role="status">{toast}</div>}
        {saveAsOpen && (
          <SaveAsDialog
            defaultName={session.fileName}
            pages={doc.pages}
            defaultPageId={activePage.id}
            onCancel={() => setSaveAsOpen(false)}
            onConfirm={(c) => { void onSaveAs(c); }}
          />
        )}
      </main>

      <aside className="sidebar">
        <details open>
          <summary>Layers</summary>
          <LayersPanel store={store} history={history} selectedIds={selection} onSelect={setSelection} revision={rev} onChange={bump} />
        </details>

        <details open>
          <summary>Object</summary>
          <div className="actions">
            <button type="button" disabled={selection.length < 2} onClick={() => run(() => { const g = groupSelection(history, store, selection); if (g) setSelection([g]); else notify('Select two or more objects on the same layer.'); })}>Group</button>
            <button type="button" disabled={singleType !== 'group'} onClick={() => run(() => setSelection(ungroup(history, store, single!.id)))}>Ungroup</button>
            <button type="button" disabled={!isTopGroup} onClick={() => run(() => {
              const g = single as { id: Id; master: boolean };
              if (g.master) clearMaster(history, store, g.id); else markMaster(history, store, g.id);
            })}>{single && (single as { master?: boolean }).master ? 'Clear Master' : 'Mark as Master'}</button>
            <button type="button" disabled={!single || !['rect', 'ellipse', 'line', 'polygon'].includes(singleType ?? '')} onClick={() => run(() => { const p = convertPrimitiveToPath(history, store, single!.id); setSelection([p.id]); })}>Convert to Path</button>
            <button type="button" disabled={selection.length === 0} onClick={deleteSelection}>Delete</button>
          </div>
          <div className="actions">
            {BOOLEAN_OPS.map((op) => (
              <button key={op} type="button" disabled={!isBooleanEnabled(store, selection)} onClick={() => run(() => {
                const res = applyBooleanAction(history, store, selection, op);
                if (res.status === 'applied') setSelection(res.resultIds);
                else { notify(res.message); if (res.status === 'empty') setSelection([]); }
              })}>{op[0]!.toUpperCase() + op.slice(1)}</button>
            ))}
          </div>
          <div className="actions">
            <button type="button" disabled={!(selection.length === 2 && image && frame)} onClick={() => {
              const res = applyClippingFrame(clipCtx, image!.id, frame!.id);
              if (res.ok) setSelection([image!.id]); else notify(res.error);
            }}>Clip image to shape</button>
            <button type="button" disabled={!clippedImage} onClick={() => {
              const res = releaseClippingFrame(clipCtx, clippedImage!.id);
              if (!res.ok) notify(res.error);
            }}>Release clip</button>
          </div>
          {clippedImage && (
            <div className="actions" aria-label="Image inside frame">
              <span>Image in frame:</span>
              <button type="button" onClick={() => nudgeImage({ dx: -10 })}>←</button>
              <button type="button" onClick={() => nudgeImage({ dx: 10 })}>→</button>
              <button type="button" onClick={() => nudgeImage({ dy: -10 })}>↑</button>
              <button type="button" onClick={() => nudgeImage({ dy: 10 })}>↓</button>
              <button type="button" onClick={() => nudgeImage({ scale: 1.1 })}>+</button>
              <button type="button" onClick={() => nudgeImage({ scale: 1 / 1.1 })}>−</button>
              <button type="button" onClick={() => nudgeImage({ rotate: Math.PI / 12 })}>⟳</button>
              <button type="button" onClick={() => nudgeImage({ rotate: -Math.PI / 12 })}>⟲</button>
            </div>
          )}
        </details>

        <details open>
          <summary>Fill &amp; Stroke</summary>
          <StylePanel history={history} store={store} selection={selection} key={`style-${rev}`} />
        </details>

        <details>
          <summary>Swatches</summary>
          <SwatchesPanel history={history} store={store} selection={selection} onChange={bump} />
        </details>

        {singleType === 'path' && (
          <details open>
            <summary>Path</summary>
            <PathActions history={history} store={store} selection={selection} />
          </details>
        )}

        {textNode && (
          <details open>
            <summary>Text</summary>
            <textarea
              key={textNode.id}
              className="text-edit"
              defaultValue={textNode.text}
              rows={4}
              onBlur={(e) => { if (e.target.value !== textNode.text) run(() => setText(history, store, textNode.id, e.target.value)); }}
            />
          </details>
        )}

        <details>
          <summary>Text Styles</summary>
          <TextStylesPanel history={history} store={store} selection={selection} onChange={bump} />
        </details>

        {image && (
          <details open>
            <summary>Image</summary>
            <AdjustPanel history={history} store={store} selection={selection} imageSize={(hash) => bitmaps.size(hash) ?? (() => {
              const ref = store.document.assets[hash];
              return ref?.width && ref.height ? { width: ref.width, height: ref.height } : undefined;
            })()} />
          </details>
        )}

        <details>
          <summary>Pages</summary>
          <PagesPanel history={history} store={store} onChange={bump} />
        </details>

        <details>
          <summary>Grid &amp; Guides</summary>
          <GridPanel history={history} store={store} pageId={activePage.id} onChange={bump} key={activePage.id} />
        </details>

        <details>
          <summary>Export</summary>
          <ExportPanel
            getDocument={() => sessionRef.current.store.document}
            pageId={activePage.id}
            selectionIds={selection}
            imageCache={bitmaps}
            onExportPdf={() => { void cmdExportPdf(); }}
            onError={notify}
          />
        </details>
      </aside>
    </div>
  );
}

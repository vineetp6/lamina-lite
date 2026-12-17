import { describe, expect, it } from 'vitest';
import { History } from '../history/history';
import { Renderer, type RenderContext } from '../render/renderer';
import { createViewport } from '../render/viewport';
import { SceneStore } from '../scene/store';
import type { Document, ImageObj, Layer, PathObj, PrimitiveObj } from '../scene/types';
import { DEFAULT_IMAGE_ADJUST } from '../scene/types';
import { adjustImageInFrame, applyClippingFrame, releaseClippingFrame } from './clipping';

const img = (id = 'img'): ImageObj => ({
  id, pageId: 'p1', transform: [1, 0, 0, 1, 10, 20], opacity: 1, blend: 'normal', type: 'image',
  assetId: 'h', crop: null, imageTransform: [1, 0, 0, 1, 0, 0], clipFrameId: null, adjust: { ...DEFAULT_IMAGE_ADJUST },
});
const rect = (id = 'frame'): PrimitiveObj => ({
  id, pageId: 'p1', transform: [1, 0, 0, 1, 5, 5], opacity: 1, blend: 'normal', type: 'rect', w: 50, h: 30,
  style: { fill: null, stroke: null },
});
const textLike = { id: 'g', pageId: 'p1', transform: [1, 0, 0, 1, 0, 0], opacity: 1, blend: 'normal', type: 'group', children: [], master: false } as const;

function setup() {
  const layer: Layer = { id: 'L', name: 'L', visible: true, locked: false, opacity: 1, blend: 'normal', children: [img(), rect(), { ...textLike } as never] };
  const doc: Document = {
    version: 1, id: 'd', layers: [layer], swatches: [], textStyles: [], assets: {},
    pages: [{ id: 'p1', name: 'P', x: 0, y: 0, w: 100, h: 50, grid: { margins: { t: 0, r: 0, b: 0, l: 0 }, columns: 1, gutter: 0 } }],
  };
  const store = new SceneStore(doc);
  const history = new History(store);
  return { doc, store, history, ctx: { store, history }, layer };
}

describe('clipping frames', () => {
  it('applies a frame as one undoable Command and leaves the frame untouched', () => {
    const { ctx, store, history } = setup();
    const frameBefore = structuredClone(store.get('frame'));
    expect(applyClippingFrame(ctx, 'img', 'frame')).toEqual({ ok: true });
    expect((store.get('img') as ImageObj).clipFrameId).toBe('frame');
    expect(store.get('frame')).toEqual(frameBefore);
    expect(history.undoCommands).toHaveLength(1);
    history.undo();
    expect((store.get('img') as ImageObj).clipFrameId).toBeNull();
  });

  it('rejects non-image targets, non-shape frames and self-clipping', () => {
    const { ctx, history } = setup();
    expect(applyClippingFrame(ctx, 'frame', 'frame').ok).toBe(false);
    expect(applyClippingFrame(ctx, 'img', 'g').ok).toBe(false);
    expect(applyClippingFrame(ctx, 'img', 'missing').ok).toBe(false);
    expect(applyClippingFrame(ctx, 'img', 'img').ok).toBe(false);
    expect(history.undoCommands).toHaveLength(0);
  });

  it('pans, zooms and rotates via imageTransform without changing the frame', () => {
    const { ctx, store } = setup();
    applyClippingFrame(ctx, 'img', 'frame');
    const frameBefore = structuredClone(store.get('frame'));
    adjustImageInFrame(ctx, 'img', { dx: 4, dy: -2 });
    expect((store.get('img') as ImageObj).imageTransform).toEqual([1, 0, 0, 1, 4, -2]);
    adjustImageInFrame(ctx, 'img', { scale: 2 });
    expect((store.get('img') as ImageObj).imageTransform).toEqual([2, 0, 0, 2, 8, -4]);
    adjustImageInFrame(ctx, 'img', { rotate: Math.PI / 2 });
    const m = (store.get('img') as ImageObj).imageTransform;
    expect(m[0]).toBeCloseTo(0);
    expect(m[1]).toBeCloseTo(2);
    expect(store.get('frame')).toEqual(frameBefore);
    expect((store.get('img') as ImageObj).assetId).toBe('h');
  });

  it('rejects adjusting an unclipped image or invalid values', () => {
    const { ctx } = setup();
    expect(adjustImageInFrame(ctx, 'img', { dx: 1 }).ok).toBe(false);
    applyClippingFrame(ctx, 'img', 'frame');
    expect(adjustImageInFrame(ctx, 'img', { scale: 0 }).ok).toBe(false);
    expect(adjustImageInFrame(ctx, 'img', { dx: NaN }).ok).toBe(false);
  });

  it('releases in one Command, keeping the image position and the frame as separate Objects', () => {
    const { ctx, store, history } = setup();
    applyClippingFrame(ctx, 'img', 'frame');
    adjustImageInFrame(ctx, 'img', { dx: 3, dy: 4 });
    const n = history.undoCommands.length;
    expect(releaseClippingFrame(ctx, 'img')).toEqual({ ok: true });
    expect(history.undoCommands).toHaveLength(n + 1);
    const i = store.get('img') as ImageObj;
    expect(i.clipFrameId).toBeNull();
    expect(i.transform).toEqual([1, 0, 0, 1, 13, 24]);
    expect(i.imageTransform).toEqual([1, 0, 0, 1, 0, 0]);
    expect(store.get('frame')?.id).toBe('frame');
    history.undo();
    expect((store.get('img') as ImageObj).clipFrameId).toBe('frame');
    expect(releaseClippingFrame(ctx, 'frame').ok).toBe(false);
  });
});

describe('renderer clipping', () => {
  function render(clipFrameId: string | null, frame: PathObj | PrimitiveObj | null = rect()) {
    const calls: string[] = [];
    const rec = (name: string) => (...a: unknown[]) => { calls.push(`${name}(${a.join(',')})`); };
    const ctx = {
      fillStyle: '', strokeStyle: '', lineWidth: 1, lineCap: '', lineJoin: '', globalAlpha: 1,
      save: rec('save'), restore: rec('restore'), setTransform: rec('setTransform'), transform: rec('transform'),
      setLineDash: rec('dash'), fill: rec('fill'), stroke: rec('stroke'), fillRect: rec('fillRect'), clearRect: rec('clearRect'),
      beginPath: rec('beginPath'), moveTo: rec('moveTo'), bezierCurveTo: rec('bezier'), closePath: rec('closePath'),
      clip: rec('clip'), rect: rec('rect'), drawImage: rec('drawImage'), createLinearGradient: () => ({ addColorStop() {} }),
    } as unknown as RenderContext;
    const i = { ...img(), clipFrameId, imageTransform: [2, 0, 0, 2, 1, 1] as ImageObj['imageTransform'] };
    const layer: Layer = { id: 'L', name: 'L', visible: true, locked: false, opacity: 1, blend: 'normal', children: [i, ...(frame ? [frame] : [])] };
    const doc: Document = { version: 1, id: 'd', layers: [layer], swatches: [], textStyles: [], assets: {}, pages: [] };
    new Renderer({
      ctx, getDocument: () => doc, getViewport: () => createViewport(),
      imageCache: { get: () => ({ source: 'src', width: 20, height: 10 }) },
    }).render();
    return calls;
  }

  it('clips to the frame outline, then draws with imageTransform applied', () => {
    const calls = render('frame');
    const clip = calls.indexOf('clip()');
    const draw = calls.indexOf('drawImage(src,0,0,20,10)');
    expect(clip).toBeGreaterThan(-1);
    expect(draw).toBeGreaterThan(clip);
    expect(calls).toContain('transform(1,0,0,1,5,5)'); // frame transform
    expect(calls).toContain('transform(2,0,0,2,11,21)'); // node.transform * imageTransform
  });

  it('draws unclipped when there is no frame or the frame is missing', () => {
    expect(render(null).includes('clip()')).toBe(false);
    const calls = render('gone', null);
    expect(calls).not.toContain('clip()');
    expect(calls).toContain('drawImage(src,0,0,20,10)');
  });
});

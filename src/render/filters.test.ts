import { describe, expect, it } from 'vitest';
import { History } from '../history/history';
import { SceneStore } from '../scene/store';
import { DEFAULT_IMAGE_ADJUST, type Document, type ImageObj } from '../scene/types';
import { setAdjustments, setBlendMode, setCrop } from '../tools/imageAdjust';
import { applyCropInputs, parseCropInputs } from '../ui/adjustModel';
import { blendToComposite, buildFilterString, clampCrop } from './filters';
import { Renderer, type RenderContext } from './renderer';
import { createViewport } from './viewport';

const img = (over: Partial<ImageObj> = {}): ImageObj => ({
  id: 'i', pageId: 'p', transform: [1, 0, 0, 1, 0, 0], opacity: 1, blend: 'normal', type: 'image',
  assetId: 'h', crop: null, imageTransform: [1, 0, 0, 1, 0, 0], clipFrameId: null, adjust: { ...DEFAULT_IMAGE_ADJUST }, ...over,
});

function setup(node: ImageObj = img(), layerBlend: 'normal' | 'multiply' = 'normal') {
  const doc: Document = {
    version: 1, id: 'd', pages: [], swatches: [], textStyles: [], assets: {},
    layers: [{ id: 'L', name: 'L', visible: true, locked: false, opacity: 1, blend: layerBlend, children: [node] }],
  };
  const store = new SceneStore(doc);
  return { doc, store, history: new History(store) };
}

describe('filters', () => {
  it('maps blend modes to composite operations', () => {
    expect(blendToComposite('normal')).toBe('source-over');
    expect(blendToComposite('multiply')).toBe('multiply');
    expect(blendToComposite('screen')).toBe('screen');
    expect(blendToComposite('overlay')).toBe('overlay');
  });

  it('returns none for defaults and only non-default functions otherwise', () => {
    expect(buildFilterString(DEFAULT_IMAGE_ADJUST)).toBe('none');
    expect(buildFilterString({ brightness: 1.2, contrast: 1, saturation: 0.5, blur: 0 })).toBe('brightness(1.2) saturate(0.5)');
    expect(buildFilterString({ brightness: 1, contrast: 2, saturation: 1, blur: 3 })).toBe('contrast(2) blur(3px)');
  });

  it('clamps crop inside the image', () => {
    expect(clampCrop({ x: -10, y: -5, w: 50, h: 20 }, 100, 80)).toEqual({ x: 0, y: 0, w: 40, h: 15 });
    expect(clampCrop({ x: 90, y: 70, w: 50, h: 50 }, 100, 80)).toEqual({ x: 90, y: 70, w: 10, h: 10 });
    expect(clampCrop({ x: 500, y: 0, w: 5, h: 5 }, 100, 80)).toEqual({ x: 100, y: 0, w: 0, h: 5 });
  });
});

describe('imageAdjust', () => {
  it('sets adjustments as undoable commands, clamping values', () => {
    const { store, history } = setup();
    setAdjustments(history, store, 'i', { brightness: 99, blur: -3 });
    expect((store.get('i') as ImageObj).adjust).toEqual({ brightness: 3, contrast: 1, saturation: 1, blur: 0 });
    history.undo();
    expect((store.get('i') as ImageObj).adjust).toEqual(DEFAULT_IMAGE_ADJUST);
  });

  it('sets blend mode on objects and layers', () => {
    const { store, history } = setup();
    setBlendMode(history, store, 'i', 'screen');
    setBlendMode(history, store, 'L', 'multiply');
    expect((store.get('i') as ImageObj).blend).toBe('screen');
    expect((store.get('L') as { blend: string }).blend).toBe('multiply');
  });

  it('stores a clamped crop and keeps it undoable', () => {
    const { store, history } = setup();
    const c = setCrop(history, store, 'i', { x: -5, y: 10, w: 500, h: 20 }, { width: 100, height: 50 });
    expect(c).toEqual({ x: 0, y: 10, w: 100, h: 20 });
    expect((store.get('i') as ImageObj).crop).toEqual(c);
    history.undo();
    expect((store.get('i') as ImageObj).crop).toBeNull();
  });

  it('parses crop inputs and rejects invalid text', () => {
    expect(parseCropInputs('1', '2', '3', '4')).toEqual({ x: 1, y: 2, w: 3, h: 4 });
    expect(parseCropInputs('1', '', '3', '4')).toBeNull();
    const { store, history } = setup();
    expect(applyCropInputs(history, store, 'i', ['a', '0', '1', '1'], { width: 10, height: 10 })).toBeUndefined();
    expect(applyCropInputs(history, store, 'i', ['0', '0', '5', '5'], { width: 10, height: 10 })).toEqual({ x: 0, y: 0, w: 5, h: 5 });
  });
});

describe('renderer blend, filter and crop', () => {
  function run(node: ImageObj, layerBlend: 'normal' | 'multiply' = 'normal') {
    const { doc } = setup(node, layerBlend);
    const log: string[] = [];
    const ctx = {
      globalAlpha: 1, globalCompositeOperation: 'source-over', filter: 'none', fillStyle: '',
      save: () => log.push('save'), restore: () => log.push('restore'),
      setTransform() {}, transform() {}, clearRect() {}, fillRect() {},
      drawImage: (...a: unknown[]) => log.push(`draw:${a.slice(1).join(',')}|${ctx.globalCompositeOperation}|${ctx.filter}`),
    } as unknown as RenderContext;
    new Renderer({
      ctx, getDocument: () => doc, getViewport: () => createViewport(),
      imageCache: { get: () => ({ source: 'S', width: 100, height: 50 }) },
    }).render();
    return log;
  }

  it('applies filter and layer blend to a plain image', () => {
    const log = run(img({ adjust: { ...DEFAULT_IMAGE_ADJUST, blur: 2 } }), 'multiply');
    expect(log).toContain('draw:0,0,100,50|multiply|blur(2px)');
  });

  it('object blend overrides layer blend and crop uses the source rect', () => {
    const log = run(img({ blend: 'screen', crop: { x: 10, y: 5, w: 20, h: 10 } }), 'multiply');
    expect(log).toContain('draw:10,5,20,10,0,0,20,10|screen|none');
  });
});

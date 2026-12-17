import { describe, expect, it } from 'vitest';
import { History } from '../history/history';
import { SceneStore } from './store';
import { createAreaText, createPointText, resizeTextFrame, setText, setTextOverrides } from '../tools/text';
import { layoutText, lineWidth, resolveFrameStyle, wrapText, type MeasureText } from './text';
import type { Document, Layer, TextFrame } from './types';
import { Renderer, type RenderContext } from '../render/renderer';

// 10 units per character, regardless of font.
const measure: MeasureText = (t) => t.length * 10;
const style = resolveFrameStyle({ overrides: { size: 10, lineHeight: 1 } });

describe('wrapText', () => {
  it('wraps at the frame width', () => {
    expect(wrapText('aa bb cc', 50, style, measure)).toEqual(['aa bb', 'cc']);
  });
  it('lets a single long word overflow its line', () => {
    expect(wrapText('x abcdefghij y', 40, style, measure)).toEqual(['x', 'abcdefghij', 'y']);
  });
  it('honors hard line breaks', () => {
    expect(wrapText('a\nb', 100, style, measure)).toEqual(['a', 'b']);
  });
  it('counts letter spacing', () => {
    const s = { ...style, letterSpacing: 5 };
    expect(lineWidth('abc', s, measure)).toBe(45);
  });
});

describe('layoutText', () => {
  const area = (over: Partial<TextFrame> = {}): TextFrame => ({
    ...createAreaText(0, 0, 50, 20, { pageId: 'p', text: 'aa bb cc dd', overrides: { size: 10, lineHeight: 1 } }), ...over,
  });

  it('clips lines beyond the frame height and flags overflow', () => {
    const l = layoutText(area(), measure);
    expect(l.totalLines).toBe(2);
    expect(l.lines.map((x) => x.text)).toEqual(['aa bb', 'cc dd']);
    expect(l.overflow).toBe(false);
    const o = layoutText(area({ text: 'aa bb cc dd ee ff' }), measure);
    expect(o.lines).toHaveLength(2);
    expect(o.overflow).toBe(true);
  });

  it('aligns lines inside the area width', () => {
    const f = area({ text: 'ab', overrides: { size: 10, lineHeight: 1, align: 'right' } });
    expect(layoutText(f, measure).lines[0]!.x).toBe(30);
    const c = area({ text: 'ab', overrides: { size: 10, lineHeight: 1, align: 'center' } });
    expect(layoutText(c, measure).lines[0]!.x).toBe(15);
  });

  it('lays out point text without wrapping or overflow', () => {
    const f = createPointText(0, 0, { pageId: 'p', text: 'hello world\nhi', overrides: { size: 10, lineHeight: 2 } });
    const l = layoutText(f, measure);
    expect(l.lines.map((x) => x.text)).toEqual(['hello world', 'hi']);
    expect(l.width).toBe(110);
    expect(l.height).toBe(40);
    expect(l.overflow).toBe(false);
  });

  it('uses overrides over defaults', () => {
    const s = resolveFrameStyle({ overrides: { family: 'Foo', weight: 700, size: 30 } });
    expect(s).toMatchObject({ family: 'Foo', weight: 700, size: 30, lineHeight: 1.2 });
  });
});

describe('text tools', () => {
  const setup = () => {
    const layer: Layer = { id: 'L', name: 'L', visible: true, locked: false, opacity: 1, blend: 'normal', children: [] };
    const doc: Document = { version: 1, id: 'd', pages: [], layers: [layer], swatches: [], textStyles: [], assets: {} };
    const store = new SceneStore(doc);
    return { store, history: new History(store) };
  };

  it('creates, edits, resizes and undoes', () => {
    const { store, history } = setup();
    const f = createAreaText(5, 6, 100, 50, { pageId: 'p', id: 't1', text: 'hi' });
    history.run('Create Area Text', [{ op: 'add', node: f, parentId: 'L', index: 0 }]);
    setText(history, store, 't1', 'bye');
    setTextOverrides(history, store, 't1', { size: 30 });
    setTextOverrides(history, store, 't1', { weight: 700 });
    resizeTextFrame(history, store, 't1', 80, 40);
    const n = store.get('t1') as TextFrame;
    expect(n).toMatchObject({ text: 'bye', w: 80, h: 40, overrides: { size: 30, weight: 700 } });
    history.undo();
    expect((store.get('t1') as TextFrame).w).toBe(100);
  });

  it('rejects non-text nodes and resizing point text', () => {
    const { store, history } = setup();
    history.run('add', [{ op: 'add', node: createPointText(0, 0, { pageId: 'p', id: 'pt' }), parentId: 'L', index: 0 }]);
    expect(() => resizeTextFrame(history, store, 'pt', 1, 1)).toThrow();
    expect(() => setText(history, store, 'missing', 'x')).toThrow();
  });
});

describe('renderer text', () => {
  it('draws one fillText per visible line, clips area frames and draws an overflow indicator', () => {
    const calls: string[] = [];
    const ctx = new Proxy({ measureText: (t: string) => ({ width: t.length * 10 }), fillText: (t: string) => calls.push(`text:${t}`) } as Record<string, unknown>, {
      get: (o, k: string) => (k in o ? o[k] : (...a: unknown[]) => { calls.push(k); return a; }),
      set: (o, k: string, v) => { o[k] = v; return true; },
    }) as unknown as RenderContext;
    const frame = createAreaText(0, 0, 50, 20, { pageId: 'p', text: 'aa bb cc dd ee', overrides: { size: 10, lineHeight: 1 } });
    const layer: Layer = { id: 'L', name: 'L', visible: true, locked: false, opacity: 1, blend: 'normal', children: [frame] };
    const doc: Document = { version: 1, id: 'd', pages: [], layers: [layer], swatches: [], textStyles: [], assets: {} };
    new Renderer({ ctx, getDocument: () => doc, getViewport: () => ({ panX: 0, panY: 0, zoom: 1 }) }).render();
    expect(calls.filter((c) => c.startsWith('text:'))).toEqual(['text:aa bb', 'text:cc dd']);
    expect(calls).toContain('clip');
    expect(calls.filter((c) => c === 'fillRect')).toHaveLength(1); // overflow indicator
  });
});

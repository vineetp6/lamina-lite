import { describe, expect, it } from 'vitest';
import {
  clampZoom,
  createViewport,
  MAX_ZOOM,
  MIN_ZOOM,
  panBy,
  screenToWorld,
  worldToScreen,
  zoomAt,
} from './viewport';

describe('viewport', () => {
  it('starts at identity', () => {
    expect(createViewport()).toEqual({ panX: 0, panY: 0, zoom: 1 });
  });

  it('panBy shifts the screen position of a world point by the delta', () => {
    const v = { panX: 10, panY: 20, zoom: 2 };
    const before = worldToScreen(v, { x: 5, y: 7 });
    const after = worldToScreen(panBy(v, 30, -4), { x: 5, y: 7 });
    expect(after).toEqual({ x: before.x + 30, y: before.y - 4 });
  });

  it('screenToWorld inverts worldToScreen', () => {
    const v = { panX: -40, panY: 15, zoom: 4 };
    const p = screenToWorld(v, worldToScreen(v, { x: 12, y: -3 }));
    expect(p.x).toBeCloseTo(12);
    expect(p.y).toBeCloseTo(-3);
  });

  it('zoomAt keeps the world point under the cursor fixed', () => {
    const v = { panX: 50, panY: -20, zoom: 1.5 };
    const cursor = { x: 300, y: 200 };
    const worldBefore = screenToWorld(v, cursor);
    const z = zoomAt(v, cursor, 2);
    expect(z.zoom).toBeCloseTo(3);
    const back = worldToScreen(z, worldBefore);
    expect(back.x).toBeCloseTo(cursor.x);
    expect(back.y).toBeCloseTo(cursor.y);
  });

  it('clamps zoom to [0.02, 64]', () => {
    const v = createViewport();
    expect(zoomAt(v, { x: 0, y: 0 }, 1e9).zoom).toBe(MAX_ZOOM);
    expect(zoomAt(v, { x: 0, y: 0 }, 1e-9).zoom).toBe(MIN_ZOOM);
    expect(clampZoom(1)).toBe(1);
  });

  it('keeps the cursor point fixed when the clamp limits the factor', () => {
    const v = { panX: 10, panY: 10, zoom: 32 };
    const cursor = { x: 100, y: 80 };
    const worldBefore = screenToWorld(v, cursor);
    const z = zoomAt(v, cursor, 10);
    expect(z.zoom).toBe(MAX_ZOOM);
    const back = worldToScreen(z, worldBefore);
    expect(back.x).toBeCloseTo(cursor.x);
    expect(back.y).toBeCloseTo(cursor.y);
  });
});

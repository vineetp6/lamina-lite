import type { History } from '../history/history';
import { PageError } from './pages';
import type { SceneStore } from './store';
import type { Id, Page } from './types';

// Margin, column and gutter guides per Page (Req 23.1, 23.2). React-free.

export type PageGrid = Page['grid'];
export interface GuideRect { x: number; y: number; w: number; h: number }
export interface GridGuides {
  /** Content area inside the margins, in Workspace coordinates. */
  margin: GuideRect;
  /** One rect per column. */
  columns: GuideRect[];
  /** x positions of column edges (left and right of every column). */
  columnLines: number[];
  /** One rect per gutter between adjacent columns. */
  gutters: GuideRect[];
  /** x positions of gutter edges (empty when the gutter is 0 or there is one column). */
  gutterLines: number[];
}

const num = (n: unknown, fallback: number) => (typeof n === 'number' && Number.isFinite(n) ? n : fallback);

/**
 * Returns a valid grid for a Page size: margins >= 0 and leaving at least 1 unit of content,
 * columns an integer in [1, content width], gutter >= 0 so each column stays at least 1 unit wide.
 */
export function clampGrid(grid: PageGrid, pageW: number, pageH: number): PageGrid {
  const clampMargins = (a: number, b: number, size: number): [number, number] => {
    let x = Math.max(0, num(a, 0));
    let y = Math.max(0, num(b, 0));
    const room = Math.max(0, size - 1);
    if (x + y > room) {
      const k = x + y > 0 ? room / (x + y) : 0;
      x *= k;
      y *= k;
    }
    return [x, y];
  };
  const [l, r] = clampMargins(grid.margins.l, grid.margins.r, pageW);
  const [t, b] = clampMargins(grid.margins.t, grid.margins.b, pageH);
  const content = Math.max(1, pageW - l - r);
  const columns = Math.min(Math.max(1, Math.floor(num(grid.columns, 1))), Math.max(1, Math.floor(content)));
  const maxGutter = columns > 1 ? (content - columns) / (columns - 1) : 0;
  const gutter = Math.min(Math.max(0, num(grid.gutter, 0)), Math.max(0, maxGutter));
  return { margins: { t, r, b, l }, columns, gutter };
}

/** Computes guide geometry for a Page from its (clamped) grid. */
export function computeGuides(page: Page): GridGuides {
  const g = clampGrid(page.grid, page.w, page.h);
  const { t, r, b, l } = g.margins;
  const margin: GuideRect = { x: page.x + l, y: page.y + t, w: page.w - l - r, h: page.h - t - b };
  const colW = (margin.w - g.gutter * (g.columns - 1)) / g.columns;
  const columns: GuideRect[] = [];
  const gutters: GuideRect[] = [];
  const columnLines: number[] = [];
  const gutterLines: number[] = [];
  for (let i = 0; i < g.columns; i++) {
    const x = margin.x + i * (colW + g.gutter);
    columns.push({ x, y: margin.y, w: colW, h: margin.h });
    columnLines.push(x, x + colW);
    if (i < g.columns - 1 && g.gutter > 0) {
      gutters.push({ x: x + colW, y: margin.y, w: g.gutter, h: margin.h });
      gutterLines.push(x + colW, x + colW + g.gutter);
    }
  }
  return { margin, columns, columnLines, gutters, gutterLines };
}

/** True when the grid has anything to draw (non-zero margin, multiple columns or a gutter). */
export function hasGuides(grid: PageGrid): boolean {
  const m = grid.margins;
  return m.t > 0 || m.r > 0 || m.b > 0 || m.l > 0 || grid.columns > 1 || grid.gutter > 0;
}

/** Sets margins, columns and/or gutter for a Page as one Command. Invalid values are clamped. */
export function setPageGrid(
  history: History,
  store: SceneStore,
  pageId: Id,
  change: { margins?: Partial<PageGrid['margins']>; columns?: number; gutter?: number },
): void {
  const pages = structuredClone(store.document.pages);
  const page = pages.find((p) => p.id === pageId);
  if (!page) throw new PageError(`Page ${pageId} not found`);
  const merged: PageGrid = {
    margins: { ...page.grid.margins, ...change.margins },
    columns: change.columns ?? page.grid.columns,
    gutter: change.gutter ?? page.grid.gutter,
  };
  page.grid = clampGrid(merged, page.w, page.h);
  history.run('Change page grid', [{ op: 'doc', field: 'pages', value: pages }]);
}

export const setPageMargins = (history: History, store: SceneStore, pageId: Id, margins: Partial<PageGrid['margins']>) =>
  setPageGrid(history, store, pageId, { margins });
export const setPageColumns = (history: History, store: SceneStore, pageId: Id, columns: number) =>
  setPageGrid(history, store, pageId, { columns });
export const setPageGutter = (history: History, store: SceneStore, pageId: Id, gutter: number) =>
  setPageGrid(history, store, pageId, { gutter });

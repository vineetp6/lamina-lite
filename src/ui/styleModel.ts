import type { History } from '../history/history';
import type { Patch } from '../history/commands';
import type { SceneStore } from '../scene/store';
import type { Id, Paint, StrokeStyle, Style, Vec2 } from '../scene/types';

// Pure style-editing logic for the Style panel (Req 16). Every edit is one History Command.

export const DEFAULT_STROKE: StrokeStyle = {
  paint: { kind: 'solid', color: '#000000' }, width: 1, align: 'center', dash: [], cap: 'butt', join: 'miter',
};

export function defaultGradient(from: Vec2 = { x: 0, y: 0 }, to: Vec2 = { x: 100, y: 0 }): Paint {
  return { kind: 'linear', from, to, stops: [{ offset: 0, color: '#000000' }, { offset: 1, color: '#ffffff' }] };
}

/** Returns the style of a path or primitive node, or null for other nodes. */
export function styleOf(store: SceneStore, id: Id): Style | null {
  const n = store.get(id) as { style?: Style } | undefined;
  return n?.style ?? null;
}

const clampNonNeg = (n: number) => (Number.isFinite(n) ? Math.max(0, n) : 0);

/** Normalizes a dash pattern: finite, non-negative, and not all zero (otherwise solid). */
export function normalizeDash(dash: readonly number[]): number[] {
  const d = dash.map(clampNonNeg);
  return d.some((x) => x > 0) ? d : [];
}

/** Sorts stops by offset and clamps offsets into [0,1]. */
export function normalizeStops(stops: readonly { offset: number; color: string }[]) {
  return stops
    .map((s) => ({ offset: Math.min(1, Math.max(0, Number.isFinite(s.offset) ? s.offset : 0)), color: s.color }))
    .sort((a, b) => a.offset - b.offset);
}

function normalizePaint(p: Paint | null): Paint | null {
  if (p && p.kind === 'linear') return { ...p, stops: normalizeStops(p.stops) };
  return p;
}

/** Applies a style transformation to every given node as a single Command. Returns false if nothing changed. */
export function editStyle(history: History, store: SceneStore, ids: readonly Id[], label: string, fn: (s: Style) => Style): boolean {
  const patches: Patch[] = [];
  for (const id of ids) {
    const cur = styleOf(store, id);
    if (!cur) continue;
    patches.push({ op: 'update', id, set: { style: fn(structuredClone(cur)) } });
  }
  if (!patches.length) return false;
  history.run(label, patches);
  return true;
}

export const setFill = (h: History, s: SceneStore, ids: readonly Id[], paint: Paint | null) =>
  editStyle(h, s, ids, 'Change fill', (st) => ({ ...st, fill: normalizePaint(paint) }));

export const setStrokePaint = (h: History, s: SceneStore, ids: readonly Id[], paint: Paint | null) =>
  editStyle(h, s, ids, 'Change stroke', (st) => ({
    ...st,
    stroke: paint === null ? null : { ...(st.stroke ?? DEFAULT_STROKE), paint: normalizePaint(paint)! },
  }));

export type StrokeProps = Partial<Pick<StrokeStyle, 'width' | 'align' | 'dash' | 'cap' | 'join'>>;

/** Edits stroke width/alignment/dash/cap/join; creates a default stroke if none exists. */
export const setStrokeProps = (h: History, s: SceneStore, ids: readonly Id[], props: StrokeProps) =>
  editStyle(h, s, ids, 'Change stroke', (st) => {
    const base = st.stroke ?? DEFAULT_STROKE;
    const next: StrokeStyle = { ...structuredClone(base), ...props };
    next.width = clampNonNeg(next.width);
    next.dash = normalizeDash(next.dash);
    return { ...st, stroke: next };
  });

/** Parses a comma/space separated dash string such as "4 2" into a dash array. */
export function parseDash(text: string): number[] {
  return normalizeDash(text.split(/[\s,]+/).filter(Boolean).map(Number).filter(Number.isFinite));
}

export const formatDash = (dash: readonly number[]) => dash.join(' ');

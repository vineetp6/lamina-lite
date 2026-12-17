import { useState } from 'react';
import type { History } from '../history/history';
import type { SceneStore } from '../scene/store';
import type { Id } from '../scene/types';
import { DEFAULT_SIMPLIFY_TOLERANCE, simplifySelectedPaths } from './pathActions';

export interface PathActionsProps {
  history: History;
  store: SceneStore;
  selection: readonly Id[];
}

export function PathActions({ history, store, selection }: PathActionsProps) {
  const [tolerance, setTolerance] = useState(DEFAULT_SIMPLIFY_TOLERANCE);
  return (
    <div className="path-actions">
      <label>Tolerance <input type="number" min={0.1} step={0.5} value={tolerance}
        onChange={(e) => setTolerance(Number(e.target.value))} /></label>
      <button type="button" disabled={selection.length === 0}
        onClick={() => simplifySelectedPaths(history, store, selection, tolerance)}>Simplify Path</button>
    </div>
  );
}

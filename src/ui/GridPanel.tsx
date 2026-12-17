import type { History } from '../history/history';
import type { SceneStore } from '../scene/store';
import { setPageColumns, setPageGutter, setPageMargins } from '../scene/grid';

export interface GridPanelProps {
  history: History;
  store: SceneStore;
  pageId: string;
  /** Called after any change so the host can redraw the Grid guides and re-render the panel. */
  onChange?: () => void;
}

const SIDES = [['t', 'Top'], ['r', 'Right'], ['b', 'Bottom'], ['l', 'Left']] as const;

export function GridPanel({ history, store, pageId, onChange }: GridPanelProps) {
  const page = store.document.pages.find((p) => p.id === pageId);
  if (!page) return null;
  const { margins, columns, gutter } = page.grid;
  const run = (fn: () => void) => {
    try { fn(); } catch { /* rejected: document unchanged */ }
    onChange?.();
  };
  return (
    <div className="grid-panel">
      {SIDES.map(([k, label]) => (
        <label key={k}>
          {label} margin
          <input type="number" min={0} defaultValue={margins[k]} key={`${k}${margins[k]}`}
            onBlur={(e) => run(() => setPageMargins(history, store, pageId, { [k]: Number(e.target.value) }))} />
        </label>
      ))}
      <label>
        Columns
        <input type="number" min={1} step={1} defaultValue={columns} key={`c${columns}`}
          onBlur={(e) => run(() => setPageColumns(history, store, pageId, Number(e.target.value)))} />
      </label>
      <label>
        Gutter
        <input type="number" min={0} defaultValue={gutter} key={`g${gutter}`}
          onBlur={(e) => run(() => setPageGutter(history, store, pageId, Number(e.target.value)))} />
      </label>
    </div>
  );
}

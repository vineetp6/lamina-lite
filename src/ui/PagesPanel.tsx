import type { History } from '../history/history';
import type { SceneStore } from '../scene/store';
import { addPage, deletePage, duplicatePage, reorderPage, resizePage } from '../scene/pages';

export interface PagesPanelProps {
  history: History;
  store: SceneStore;
  /** Called after any change so the host can redraw and re-render the panel. */
  onChange?: () => void;
}

export function PagesPanel({ history, store, onChange }: PagesPanelProps) {
  const pages = store.document.pages;
  const run = (fn: () => void) => {
    try { fn(); } catch { /* rejected (e.g. last Page, locked content): document unchanged */ }
    onChange?.();
  };
  return (
    <div className="pages-panel">
      <button onClick={() => run(() => addPage(history, store))}>Add page</button>
      <ul>
        {pages.map((p, i) => (
          <li key={p.id}>
            <span>{p.name}</span>
            <input type="number" min={1} defaultValue={p.w} key={`w${p.w}`} aria-label="Width"
              onBlur={(e) => run(() => resizePage(history, store, p.id, Number(e.target.value), p.h))} />
            <input type="number" min={1} defaultValue={p.h} key={`h${p.h}`} aria-label="Height"
              onBlur={(e) => run(() => resizePage(history, store, p.id, p.w, Number(e.target.value)))} />
            <button disabled={i === 0} onClick={() => run(() => reorderPage(history, store, p.id, i - 1))}>Up</button>
            <button disabled={i === pages.length - 1} onClick={() => run(() => reorderPage(history, store, p.id, i + 1))}>Down</button>
            <button onClick={() => run(() => duplicatePage(history, store, p.id))}>Duplicate</button>
            <button disabled={pages.length <= 1} onClick={() => run(() => deletePage(history, store, p.id))}>Delete</button>
          </li>
        ))}
      </ul>
    </div>
  );
}

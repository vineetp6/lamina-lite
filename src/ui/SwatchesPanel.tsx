import type { History } from '../history/history';
import type { SceneStore } from '../scene/store';
import type { Id, Paint } from '../scene/types';
import { applySwatch, createSwatch, deleteSwatch, editSwatch, resolvePaint } from '../scene/swatches';

export interface SwatchesPanelProps {
  history: History;
  store: SceneStore;
  /** Selected node ids that swatches are applied to. */
  selection: readonly Id[];
  /** Called after any change so the host can redraw and re-render the panel. */
  onChange?: () => void;
}

function cssOf(store: SceneStore, paint: Paint): string {
  const p = resolvePaint(store.document, paint);
  if (!p) return 'transparent';
  if (p.kind === 'solid') return p.color;
  return `linear-gradient(to right, ${p.stops.map((s) => `${s.color} ${s.offset * 100}%`).join(', ')})`;
}

export function SwatchesPanel({ history, store, selection, onChange }: SwatchesPanelProps) {
  const done = () => onChange?.();
  return (
    <div className="swatches-panel">
      <button onClick={() => {
        createSwatch(history, store, `Swatch ${store.document.swatches.length + 1}`, { kind: 'solid', color: '#808080' });
        done();
      }}>New swatch</button>
      <ul>
        {store.document.swatches.map((sw) => (
          <li key={sw.id}>
            <span title={sw.name} style={{ display: 'inline-block', width: 20, height: 20, background: cssOf(store, sw.paint) }} />
            <input type="text" defaultValue={sw.name} key={sw.name}
              onBlur={(e) => { editSwatch(history, store, sw.id, { name: e.target.value }); done(); }} />
            {sw.paint.kind === 'solid' && (
              <input type="color" value={sw.paint.color}
                onChange={(e) => { editSwatch(history, store, sw.id, { paint: { kind: 'solid', color: e.target.value } }); done(); }} />
            )}
            <button disabled={!selection.length} onClick={() => { applySwatch(history, store, selection, sw.id, 'fill'); done(); }}>Fill</button>
            <button disabled={!selection.length} onClick={() => { applySwatch(history, store, selection, sw.id, 'stroke'); done(); }}>Stroke</button>
            <button onClick={() => { try { deleteSwatch(history, store, sw.id); } catch { /* locked reference: unchanged */ } done(); }}>Delete</button>
          </li>
        ))}
      </ul>
    </div>
  );
}

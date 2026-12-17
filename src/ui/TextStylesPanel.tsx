import type { History } from '../history/history';
import type { SceneStore } from '../scene/store';
import type { Id, TextStyle } from '../scene/types';
import { applyTextStyle, createTextStyle, deleteTextStyle, editTextStyle } from '../scene/textStyles';

export interface TextStylesPanelProps {
  history: History;
  store: SceneStore;
  /** Selected node ids; the style is applied to the text frames among them. */
  selection: readonly Id[];
  /** Called after any change so the host can redraw and re-render the panel. */
  onChange?: () => void;
}

export function TextStylesPanel({ history, store, selection, onChange }: TextStylesPanelProps) {
  const done = () => onChange?.();
  const edit = (id: Id, changes: Partial<Omit<TextStyle, 'id'>>) => { editTextStyle(history, store, id, changes); done(); };
  const num = (v: string, fallback: number) => (Number.isFinite(parseFloat(v)) ? parseFloat(v) : fallback);
  return (
    <div className="text-styles-panel">
      <button onClick={() => { createTextStyle(history, store, `Style ${store.document.textStyles.length + 1}`); done(); }}>New style</button>
      <ul>
        {store.document.textStyles.map((s) => (
          <li key={s.id}>
            <input type="text" defaultValue={s.name} key={s.name} onBlur={(e) => edit(s.id, { name: e.target.value })} />
            <input type="text" defaultValue={s.family} key={s.family} title="Font family"
              onBlur={(e) => edit(s.id, { family: e.target.value || s.family })} />
            <input type="number" title="Weight" value={s.weight} step={100} onChange={(e) => edit(s.id, { weight: num(e.target.value, s.weight) })} />
            <input type="number" title="Size" value={s.size} min={1} onChange={(e) => edit(s.id, { size: Math.max(1, num(e.target.value, s.size)) })} />
            <input type="number" title="Line height (x size)" value={s.lineHeight} step={0.1} min={0.1}
              onChange={(e) => edit(s.id, { lineHeight: Math.max(0.1, num(e.target.value, s.lineHeight)) })} />
            <input type="number" title="Letter spacing" value={s.letterSpacing} step={0.1}
              onChange={(e) => edit(s.id, { letterSpacing: num(e.target.value, s.letterSpacing) })} />
            <select title="Align" value={s.align} onChange={(e) => edit(s.id, { align: e.target.value as TextStyle['align'] })}>
              {(['left', 'center', 'right', 'justify'] as const).map((a) => <option key={a} value={a}>{a}</option>)}
            </select>
            <button disabled={!selection.length} onClick={() => { applyTextStyle(history, store, selection, s.id); done(); }}>Apply</button>
            <button onClick={() => { try { deleteTextStyle(history, store, s.id); } catch { /* locked frame: unchanged */ } done(); }}>Delete</button>
          </li>
        ))}
      </ul>
    </div>
  );
}

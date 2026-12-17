import type { History } from '../history/history';
import type { SceneStore } from '../scene/store';
import type { Id, Paint, StrokeStyle } from '../scene/types';
import {
  DEFAULT_STROKE, defaultGradient, formatDash, parseDash, setFill, setStrokePaint, setStrokeProps, styleOf,
} from './styleModel';

export interface StylePanelProps {
  history: History;
  store: SceneStore;
  /** Selected node ids. The first styled node is shown. */
  selection: readonly Id[];
}

const colorOf = (p: Paint | null): string => (p && p.kind === 'solid' ? p.color : '#000000');

function PaintEditor({ label, paint, onChange }: { label: string; paint: Paint | null; onChange: (p: Paint | null) => void }) {
  const kind = paint === null ? 'none' : paint.kind === 'linear' ? 'linear' : 'solid';
  return (
    <fieldset>
      <legend>{label}</legend>
      <select value={kind} onChange={(e) => {
        const v = e.target.value;
        onChange(v === 'none' ? null : v === 'linear' ? defaultGradient() : { kind: 'solid', color: colorOf(paint) });
      }}>
        <option value="none">None</option>
        <option value="solid">Solid</option>
        <option value="linear">Linear gradient</option>
      </select>
      {paint?.kind === 'solid' && (
        <input type="color" value={paint.color} onChange={(e) => onChange({ kind: 'solid', color: e.target.value })} />
      )}
      {paint?.kind === 'linear' && paint.stops.map((s, i) => (
        <span key={i}>
          <input type="color" value={s.color} onChange={(e) => {
            const stops = paint.stops.map((x, j) => (j === i ? { ...x, color: e.target.value } : x));
            onChange({ ...paint, stops });
          }} />
          <input type="number" min={0} max={1} step={0.05} value={s.offset} onChange={(e) => {
            const stops = paint.stops.map((x, j) => (j === i ? { ...x, offset: Number(e.target.value) } : x));
            onChange({ ...paint, stops });
          }} />
        </span>
      ))}
    </fieldset>
  );
}

export function StylePanel({ history, store, selection }: StylePanelProps) {
  const ids = selection.filter((id) => styleOf(store, id));
  const first = ids[0];
  const style = first ? styleOf(store, first) : null;
  if (!style) return <div className="style-panel">No styleable selection</div>;
  const stroke: StrokeStyle | null = style.stroke;
  const s = stroke ?? DEFAULT_STROKE;
  return (
    <div className="style-panel">
      <PaintEditor label="Fill" paint={style.fill} onChange={(p) => setFill(history, store, ids, p)} />
      <PaintEditor label="Stroke" paint={stroke?.paint ?? null} onChange={(p) => setStrokePaint(history, store, ids, p)} />
      {stroke && (
        <div>
          <label>Width <input type="number" min={0} step={0.5} value={s.width}
            onChange={(e) => setStrokeProps(history, store, ids, { width: Number(e.target.value) })} /></label>
          <label>Align <select value={s.align} onChange={(e) => setStrokeProps(history, store, ids, { align: e.target.value as StrokeStyle['align'] })}>
            <option value="inside">Inside</option><option value="center">Center</option><option value="outside">Outside</option>
          </select></label>
          <label>Dash <input type="text" defaultValue={formatDash(s.dash)} key={formatDash(s.dash)}
            onBlur={(e) => setStrokeProps(history, store, ids, { dash: parseDash(e.target.value) })} /></label>
          <label>Cap <select value={s.cap} onChange={(e) => setStrokeProps(history, store, ids, { cap: e.target.value as StrokeStyle['cap'] })}>
            <option value="butt">Butt</option><option value="round">Round</option><option value="square">Square</option>
          </select></label>
          <label>Join <select value={s.join} onChange={(e) => setStrokeProps(history, store, ids, { join: e.target.value as StrokeStyle['join'] })}>
            <option value="miter">Miter</option><option value="round">Round</option><option value="bevel">Bevel</option>
          </select></label>
        </div>
      )}
    </div>
  );
}

import type { History } from '../history/history';
import type { SceneStore } from '../scene/store';
import type { BlendMode, Id } from '../scene/types';
import { BLEND_MODES, setCrop } from '../tools/imageAdjust';
import { applyBlend, applyCropInputs, applySlider, blendOf, imageNode, sliderRange, SLIDERS } from './adjustModel';

export interface AdjustPanelProps {
  history: History;
  store: SceneStore;
  selection: readonly Id[];
  /** Natural pixel size of an image asset, from the image cache. */
  imageSize: (assetId: string) => { width: number; height: number } | undefined;
}

export function AdjustPanel({ history, store, selection, imageSize }: AdjustPanelProps) {
  const id = selection[0];
  const blend = blendOf(store, id);
  if (!id || !blend) return <div className="adjust-panel">No selection</div>;
  const img = imageNode(store, id);
  const size = img ? imageSize(img.assetId) : undefined;
  const crop = img?.crop ?? (size ? { x: 0, y: 0, w: size.width, h: size.height } : { x: 0, y: 0, w: 0, h: 0 });
  const cropKey = `${crop.x},${crop.y},${crop.w},${crop.h}`;
  return (
    <div className="adjust-panel">
      <label>Blend <select value={blend} onChange={(e) => applyBlend(history, store, id, e.target.value as BlendMode)}>
        {BLEND_MODES.map((m) => <option key={m} value={m}>{m}</option>)}
      </select></label>
      {img && SLIDERS.map(({ key, label, step }) => {
        const { min, max } = sliderRange(key);
        return (
          <label key={key}>{label} <input type="range" min={min} max={max} step={step} value={img.adjust[key]}
            onChange={(e) => applySlider(history, store, id, key, Number(e.target.value))} /></label>
        );
      })}
      {img && size && (
        <form key={cropKey} onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          applyCropInputs(history, store, id, [f.get('x'), f.get('y'), f.get('w'), f.get('h')].map(String) as [string, string, string, string], size);
        }}>
          {(['x', 'y', 'w', 'h'] as const).map((k) => (
            <label key={k}>{k.toUpperCase()} <input name={k} type="number" defaultValue={crop[k]} /></label>
          ))}
          <button type="submit">Crop</button>
          <button type="button" onClick={() => setCrop(history, store, id, null, size)}>Reset</button>
        </form>
      )}
    </div>
  );
}

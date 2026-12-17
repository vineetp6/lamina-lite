import { useEffect, useRef, useState } from 'react';
import type { RasterScale } from '../export/raster';
import type { Page } from '../scene/types';
import { baseName, fileNameFor, formatInfo, SAVE_FORMATS, type SaveAsChoice, type SaveFormat } from './saveAsModel';

export interface SaveAsDialogProps {
  defaultName: string;
  pages: readonly Page[];
  defaultPageId: string;
  onCancel: () => void;
  onConfirm: (choice: SaveAsChoice) => void;
}

export function SaveAsDialog({ defaultName, pages, defaultPageId, onCancel, onConfirm }: SaveAsDialogProps) {
  const [format, setFormat] = useState<SaveFormat>('lamlite');
  const [name, setName] = useState(baseName(defaultName));
  const [pageId, setPageId] = useState(defaultPageId);
  const [scale, setScale] = useState<RasterScale>(1);
  const ref = useRef<HTMLDialogElement>(null);
  const info = formatInfo(format);

  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    onConfirm({ format, fileName: fileNameFor(name, format, scale), pageId, scale });
  };

  return (
    <dialog ref={ref} className="save-as" onCancel={(e) => { e.preventDefault(); onCancel(); }}>
      <form onSubmit={submit}>
        <h2>Save As</h2>
        <label className="field">
          <span>File name</span>
          <input value={name} onChange={(e) => setName(e.target.value)} autoFocus />
        </label>
        <label className="field">
          <span>Save as type</span>
          <select value={format} onChange={(e) => setFormat(e.target.value as SaveFormat)}>
            {SAVE_FORMATS.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
          </select>
        </label>
        <p className="note">{info.note}</p>
        {info.usesPage && (
          <label className="field">
            <span>Page</span>
            <select value={pageId} onChange={(e) => setPageId(e.target.value)}>
              {pages.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
        )}
        {info.usesScale && (
          <label className="field">
            <span>Resolution</span>
            <select value={scale} onChange={(e) => setScale(Number(e.target.value) as RasterScale)}>
              <option value={1}>1x</option>
              <option value={2}>2x (sharper, 4x the pixels)</option>
            </select>
          </label>
        )}
        <p className="note">Will save: <strong>{fileNameFor(name, format, scale)}</strong></p>
        <div className="buttons">
          <button type="button" onClick={onCancel}>Cancel</button>
          <button type="submit" className="primary">Save</button>
        </div>
      </form>
    </dialog>
  );
}

import { useState } from 'react';
import type { Document, Id } from '../scene/types';
import { exportSvg } from '../export/svg';
import {
  ExportError, exportRaster, rasterFileName,
  type RasterFormat, type RasterScale,
} from '../export/raster';
import type { ImageCache } from '../render/renderer';
import { EXPORT_FILTERS as FILTERS, exportBinaryFile } from '../platform/io';

export interface ExportPanelProps {
  getDocument: () => Document;
  pageId: string;
  /** Selected node ids. When non-empty, the Selection checkbox is offered. */
  selectionIds?: readonly Id[];
  imageCache?: ImageCache;
  /** Wired to the PDF exporter later. The button is hidden while absent. */
  onExportPdf?: () => void;
  /** Receives user-facing error text (shown as a toast by the host). Defaults to an inline message. */
  onError?: (message: string) => void;
}


export function ExportPanel({ getDocument, pageId, selectionIds = [], imageCache, onExportPdf, onError }: ExportPanelProps) {
  const [format, setFormat] = useState<RasterFormat>('png');
  const [scale, setScale] = useState<RasterScale>(1);
  const [selectionOnly, setSelectionOnly] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fail = (e: unknown) => {
    const msg = e instanceof ExportError ? e.message : 'Export failed.';
    setError(msg);
    onError?.(msg);
  };

  const exportImage = async () => {
    setError(null);
    try {
      const doc = getDocument();
      const page = doc.pages.find((p) => p.id === pageId);
      if (!page) throw new ExportError('No page to export.');
      const nodeIds = selectionOnly && selectionIds.length > 0 ? selectionIds : undefined;
      const data = await exportRaster(doc, { format, scale, page, nodeIds, imageCache });
      await exportBinaryFile(data, rasterFileName(page.name, format, scale), [FILTERS[format]]);
    } catch (e) {
      fail(e); // no file is produced
    }
  };

  const exportSvgFile = async () => {
    setError(null);
    try {
      const doc = getDocument();
      const page = doc.pages.find((p) => p.id === pageId);
      if (!page) throw new ExportError('No page to export.');
      const svg = exportSvg(doc, { page, nodeIds: selectionOnly && selectionIds.length > 0 ? selectionIds : undefined });
      await exportBinaryFile(svg, `${page.name.replace(/[^\w.-]+/g, '_') || 'page'}.svg`, [FILTERS.svg]);
    } catch (e) {
      fail(e);
    }
  };

  return (
    <div className="export-panel">
      <label>
        Format
        <select value={format} onChange={(e) => setFormat(e.target.value as RasterFormat)}>
          <option value="png">PNG</option>
          <option value="jpg">JPG</option>
          <option value="webp">WebP</option>
        </select>
      </label>
      <label>
        Scale
        <select value={scale} onChange={(e) => setScale(Number(e.target.value) as RasterScale)}>
          <option value={1}>1x</option>
          <option value={2}>2x</option>
        </select>
      </label>
      {selectionIds.length > 0 && (
        <label>
          <input type="checkbox" checked={selectionOnly} onChange={(e) => setSelectionOnly(e.target.checked)} />
          Selection only
        </label>
      )}
      <button type="button" onClick={() => { void exportImage(); }}>Export image</button>
      <button type="button" onClick={() => { void exportSvgFile(); }}>Export SVG</button>
      {onExportPdf && <button type="button" onClick={onExportPdf}>Export PDF</button>}
      {error && <p role="alert" className="export-error">{error}</p>}
    </div>
  );
}

/** React-free logic for the Save As dialog. */
import type { RasterScale } from '../export/raster';

export type SaveFormat = 'lamlite' | 'png' | 'jpg' | 'webp' | 'svg' | 'pdf';

export interface SaveFormatInfo {
  id: SaveFormat;
  label: string;
  ext: string;
  /** Short note shown under the format picker. */
  note: string;
  usesPage: boolean;
  usesScale: boolean;
}

export const SAVE_FORMATS: readonly SaveFormatInfo[] = [
  { id: 'lamlite', label: 'Lamina Lite document (.lamlite)', ext: 'lamlite', note: 'Keeps everything editable. Only Lamina Lite can open it.', usesPage: false, usesScale: false },
  { id: 'png', label: 'PNG image (.png)', ext: 'png', note: 'Flat image with transparency. Opens in Photoshop and any image viewer.', usesPage: true, usesScale: true },
  { id: 'jpg', label: 'JPEG image (.jpg)', ext: 'jpg', note: 'Flat image on a white background. Smallest file for photos.', usesPage: true, usesScale: true },
  { id: 'webp', label: 'WebP image (.webp)', ext: 'webp', note: 'Flat image, smaller than PNG. Good for the web.', usesPage: true, usesScale: true },
  { id: 'svg', label: 'SVG vector (.svg)', ext: 'svg', note: 'Editable vectors in Illustrator, Figma or Inkscape. Images and text are not included.', usesPage: true, usesScale: false },
  { id: 'pdf', label: 'PDF, all pages (.pdf)', ext: 'pdf', note: 'One PDF with every page. Good for printing and sharing.', usesPage: false, usesScale: false },
];

export function formatInfo(id: SaveFormat): SaveFormatInfo {
  return SAVE_FORMATS.find((f) => f.id === id)!;
}

/** Strips any known extension, then trims and replaces characters Windows forbids in file names. */
export function baseName(name: string): string {
  const stripped = name.replace(/\.(lamlite|png|jpe?g|webp|svg|pdf)$/i, '');
  const clean = stripped.replace(/[<>:"/\\|?*]+/g, '_').replace(/[. ]+$/, '').trim();
  return clean || 'untitled';
}

/** File name for the chosen format; raster exports at 2x get an "@2x" suffix. */
export function fileNameFor(name: string, format: SaveFormat, scale: RasterScale = 1): string {
  const info = formatInfo(format);
  const suffix = info.usesScale && scale === 2 ? '@2x' : '';
  return `${baseName(name)}${suffix}.${info.ext}`;
}

export interface SaveAsChoice {
  format: SaveFormat;
  fileName: string;
  pageId: string;
  scale: RasterScale;
}

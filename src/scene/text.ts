import type { Document, TextFrame, TextStyle } from './types';

// Pure text layout (no DOM). Width measurement is injected so tests run in Node.

/** Measures the advance width of `text` (no letter spacing) in a CSS font string. */
export type MeasureText = (text: string, font: string) => number;

export const DEFAULT_TEXT_STYLE: Omit<TextStyle, 'id' | 'name'> = {
  family: 'sans-serif', weight: 400, size: 16, lineHeight: 1.2, letterSpacing: 0, align: 'left',
};

/** Style fields used for layout. `lineHeight` is a multiplier of `size`. */
export type ResolvedTextStyle = Omit<TextStyle, 'id' | 'name'>;

/**
 * Resolves a frame's style: defaults, then the linked TextStyle (looked up in `doc` at call time,
 * so edits propagate live), then the frame's own overrides. A missing link falls back to defaults.
 */
export function resolveFrameStyle(
  frame: Pick<TextFrame, 'overrides'> & { styleId?: TextFrame['styleId'] },
  doc?: Pick<Document, 'textStyles'>,
): ResolvedTextStyle {
  const out: ResolvedTextStyle = { ...DEFAULT_TEXT_STYLE };
  const apply = (src: Partial<TextStyle> | undefined) => {
    for (const [k, v] of Object.entries(src ?? {})) {
      if (v !== undefined && k !== 'id' && k !== 'name') (out as unknown as Record<string, unknown>)[k] = v;
    }
  };
  if (frame.styleId && doc) apply(doc.textStyles.find((s) => s.id === frame.styleId));
  apply(frame.overrides);
  return out;
}

export function fontString(style: Pick<ResolvedTextStyle, 'family' | 'weight' | 'size'>): string {
  return `${style.weight} ${style.size}px ${style.family}`;
}

export interface TextLine {
  text: string;
  /** X offset of the line start inside the frame (alignment applied). */
  x: number;
  /** Baseline Y inside the frame. */
  baseline: number;
  width: number;
}

export interface TextLayout {
  /** Lines to draw. For area frames, lines beyond the frame height are excluded. */
  lines: TextLine[];
  /** Line count before clipping. */
  totalLines: number;
  overflow: boolean;
  /** Frame box used for layout (point frames: the measured text extent). */
  width: number;
  height: number;
  style: ResolvedTextStyle;
}

/** Width of a string including letter spacing after each character. */
export function lineWidth(text: string, style: ResolvedTextStyle, measure: MeasureText): number {
  return measure(text, fontString(style)) + style.letterSpacing * [...text].length;
}

/** Splits text into lines. Words wider than `maxWidth` stay whole and overflow their line. */
export function wrapText(text: string, maxWidth: number, style: ResolvedTextStyle, measure: MeasureText): string[] {
  const out: string[] = [];
  for (const para of text.split(/\r\n|\r|\n/)) {
    const words = para.split(' ');
    let line = '';
    for (const word of words) {
      const candidate = line === '' ? word : `${line} ${word}`;
      if (line === '' || lineWidth(candidate, style, measure) <= maxWidth) {
        line = candidate;
      } else {
        out.push(line);
        line = word;
      }
    }
    out.push(line);
  }
  return out;
}

/** Lays out a point (no wrap, unbounded) or area (wrapped, clipped to height) text frame. */
export function layoutText(frame: TextFrame, measure: MeasureText, style: ResolvedTextStyle = resolveFrameStyle(frame)): TextLayout {
  const area = frame.kind === 'area';
  const size = style.size;
  const lh = size * style.lineHeight;
  const fw = Math.max(0, frame.w ?? 0);
  const fh = Math.max(0, frame.h ?? 0);

  const raw = area ? wrapText(frame.text, fw, style, measure) : frame.text.split(/\r\n|\r|\n/);
  const widths = raw.map((t) => lineWidth(t, style, measure));
  const width = area ? fw : Math.max(0, ...widths);
  const height = area ? fh : raw.length * lh;

  const lines: TextLine[] = [];
  raw.forEach((text, i) => {
    if (area && (i + 1) * lh > fh + 1e-9) return; // clipped
    const w = widths[i]!;
    const x = style.align === 'center' ? (width - w) / 2 : style.align === 'right' ? width - w : 0;
    // Baseline sits within the line box, approximating ascent as 0.8 * size.
    lines.push({ text, x, baseline: i * lh + (lh - size) / 2 + size * 0.8, width: w });
  });
  return { lines, totalLines: raw.length, overflow: area && lines.length < raw.length, width, height, style };
}

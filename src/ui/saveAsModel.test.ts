import { describe, expect, it } from 'vitest';
import { baseName, fileNameFor, SAVE_FORMATS } from './saveAsModel';

describe('save as file names', () => {
  it('swaps the extension for the chosen format', () => {
    expect(fileNameFor('poster.lamlite', 'png')).toBe('poster.png');
    expect(fileNameFor('poster.png', 'svg')).toBe('poster.svg');
    expect(fileNameFor('poster', 'pdf')).toBe('poster.pdf');
    expect(fileNameFor('poster.jpeg', 'lamlite')).toBe('poster.lamlite');
  });

  it('adds @2x only for raster formats at 2x', () => {
    expect(fileNameFor('poster', 'png', 2)).toBe('poster@2x.png');
    expect(fileNameFor('poster', 'jpg', 2)).toBe('poster@2x.jpg');
    expect(fileNameFor('poster', 'svg', 2)).toBe('poster.svg');
    expect(fileNameFor('poster', 'lamlite', 2)).toBe('poster.lamlite');
  });

  it('cleans characters Windows forbids and never returns an empty name', () => {
    expect(baseName('a:b/c*d?.png')).toBe('a_b_c_d_');
    expect(baseName('   ')).toBe('untitled');
    expect(baseName('.lamlite')).toBe('untitled');
  });

  it('offers every export format', () => {
    expect(SAVE_FORMATS.map((f) => f.id)).toEqual(['lamlite', 'png', 'jpg', 'webp', 'svg', 'pdf']);
  });
});

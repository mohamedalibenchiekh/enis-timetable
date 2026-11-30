import { describe, expect, it } from 'vitest';
import { readableTextColor } from '../components/ProgramEditorGrid';

function rgb(hex: string): [number, number, number] {
  const value = hex.replace('#', '');
  return [0, 2, 4].map((offset) => parseInt(value.slice(offset, offset + 2), 16)) as [number, number, number];
}

function luminance(hex: string): number {
  const channels = rgb(hex).map((channel) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrast(a: string, b: string): number {
  const first = luminance(a);
  const second = luminance(b);
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

describe('readableTextColor', () => {
  it('uses dark text on light imported colours and white text on dark ones', () => {
    expect(readableTextColor('B4C6E7')).toBe('var(--cell-ink-light)');
    expect(readableTextColor('2F5597')).toBe('var(--cell-ink-dark)');
    expect(readableTextColor('#FFF2CC')).toBe('var(--cell-ink-light)');
  });

  it('keeps imported colours untouched while choosing a readable text colour', () => {
    for (const color of ['B4C6E7', '2F5597', 'FFE699', 'C6E0B4', 'DEEAF6', 'F8CBAD']) {
      const ink = readableTextColor(color);
      const hexInk = ink === 'var(--cell-ink-light)' ? '#000000' : '#ffffff';
      expect(['var(--cell-ink-light)', 'var(--cell-ink-dark)']).toContain(ink);
      expect(contrast(hexInk, `#${color}`)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('falls back to the themed ink token for missing or invalid colours', () => {
    expect(readableTextColor(null)).toBe('var(--ink)');
    expect(readableTextColor('not-a-colour')).toBe('var(--ink)');
  });
});

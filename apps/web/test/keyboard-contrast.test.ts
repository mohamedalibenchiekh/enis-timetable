import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const css = fs.readFileSync(path.resolve(__dirname, '../app/globals.css'), 'utf8');

function block(source: string, selector: string): Record<string, string> {
  const match = source.match(new RegExp(`${selector.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\$&')}\\s*\\{([\\s\\S]*?)\\}`, 'm'));
  const vars: Record<string, string> = {};
  if (!match) return vars;
  for (const line of match[1].split(/\r?\n/)) {
    const vm = line.match(/^\s*(--[a-z0-9-]+|color|background|border)\s*:\s*([^;]+);/i);
    if (vm) vars[vm[1]] = vm[2].trim();
  }
  return vars;
}

function theme(themeName: 'light' | 'dark') {
  const root = block(css, ':root');
  const darkMedia = css.match(/@media\s*\(prefers-color-scheme:\s*dark\)\s*\{([\s\S]*?)\n\}/m);
  const dark = darkMedia ? block(darkMedia[1], ':root') : {};
  return themeName === 'light' ? root : { ...root, ...dark };
}

function hex(value: string): [number, number, number] {
  const h = value.replace('#', '').trim();
  if (!/^[0-9a-f]{6}$/i.test(h)) throw new Error(`Unsupported colour: ${value}`);
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

function linear(v: number) {
  const c = v / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function ratio(fg: string, bg: string) {
  const l = (colour: string) => {
    const [r, g, b] = hex(colour);
    return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
  };
  const a = l(fg);
  const b = l(bg);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

function colour(vars: Record<string, string>, name: string) {
  const value = vars[name];
  const ref = value?.match(/^var\((--[a-z0-9-]+)\)$/i);
  return ref ? vars[ref[1]] : value;
}

describe('keyboard-navigation surfaces', () => {
  it('tests both themes for the skip link, selected marker and grid focus indicator', () => {
    for (const name of ['light', 'dark'] as const) {
      const vars = theme(name);
      const panel = colour(vars, '--panel') ?? '#ffffff';
      const ink = colour(vars, '--ink') ?? '#000000';
      const accent = colour(vars, '--accent') ?? '#000000';
      const border = colour(vars, '--muted') ?? '#000000';
      const ring = colour(vars, '--color-ring') ?? '#000000';

      // Skip link text and its border, timetable button text, and the
      // non-colour marker all sit on the sidebar/panel surface.
      expect(ratio(accent, panel), `skip link text ${name}`).toBeGreaterThanOrEqual(4.5);
      expect(ratio(border, panel), `skip link border ${name}`).toBeGreaterThanOrEqual(3);
      expect(ratio(ink, panel), `timetable button text ${name}`).toBeGreaterThanOrEqual(4.5);
      expect(ratio(accent, panel), `selected marker ${name}`).toBeGreaterThanOrEqual(4.5);

      // The scrollable region and hidden caption inherit the same tokens; only
      // the focus indicator is measured because its colours are unchanged.
      expect(ratio(ink, panel), `hidden caption text ${name}`).toBeGreaterThanOrEqual(4.5);
      expect(ratio(ring, panel), `grid focus ring ${name}`).toBeGreaterThanOrEqual(3);
    }
  });

  it('defines the skip link and hidden-caption styles', () => {
    expect(css).toMatch(/\.skip-link\s*\{[\s\S]*?position:\s*absolute/);
    expect(css).toMatch(/\.skip-link:focus\s*\{[\s\S]*?left:/);
    expect(css).toMatch(/\.visually-hidden\s*\{[\s\S]*?clip:\s*rect\(0, 0, 0, 0\)/);
    expect(css).toMatch(/\.tlist button\[aria-current="true"\]/);
  });
});

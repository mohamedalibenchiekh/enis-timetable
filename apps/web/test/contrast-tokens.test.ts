import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const cssPath = path.resolve(__dirname, '../app/globals.css');
const css = fs.readFileSync(cssPath, 'utf8');

function parseBlock(source: string, selector: string): Record<string, string> {
  const re = new RegExp(`${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{([\\s\\S]*?)\\}`, 'm');
  const m = source.match(re);
  if (!m) return {};
  const vars: Record<string, string> = {};
  for (const line of m[1].split(/\r?\n/)) {
    const vm = line.match(/^\s*(--[a-z0-9-]+)\s*:\s*([^;]+);/i);
    if (vm) vars[vm[1]] = vm[2].trim();
  }
  return vars;
}

function resolve(value: string, vars: Record<string, string>, depth = 0): string {
  if (depth > 10) return value;
  const m = value.match(/^var\((--[a-z0-9-]+)\)$/i);
  if (m) return resolve(vars[m[1]] ?? value, vars, depth + 1);
  return value;
}

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '').trim();
  if (!/^[0-9a-f]{6}$/i.test(h)) throw new Error(`Unsupported color: ${hex}`);
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

function srgbToLinear(c: number) {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}
function luminance([r, g, b]: [number, number, number]) {
  return 0.2126 * srgbToLinear(r) + 0.7152 * srgbToLinear(g) + 0.0722 * srgbToLinear(b);
}
function contrast(fg: string, bg: string) {
  const l1 = luminance(hexToRgb(fg));
  const l2 = luminance(hexToRgb(bg));
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

function getThemeVars(theme: 'light' | 'dark') {
  const root = parseBlock(css, ':root');
  if (theme === 'light') return root;
  const darkMedia = css.match(/@media\s*\(prefers-color-scheme:\s*dark\)\s*\{([\s\S]*?)\n\}/m);
  const darkBlock = darkMedia ? parseBlock(darkMedia[1], ':root') : {};
  return { ...root, ...darkBlock };
}

function color(vars: Record<string, string>, name: string) {
  return resolve(vars[name], vars);
}

describe('accessible theme tokens', () => {
  it.each(['light', 'dark'] as const)('meets contrast requirements in %s theme', (theme) => {
    const vars = getThemeVars(theme);
    const bg = color(vars, '--color-background');
    const card = color(vars, '--color-card');
    const fg = color(vars, '--color-foreground');
    const muted = color(vars, '--color-muted-foreground');
    const primary = color(vars, '--color-primary');
    const onPrimary = color(vars, '--color-on-primary');
    const ring = color(vars, '--color-ring');

    // Body text on app background and card.
    expect(contrast(fg, bg), `body fg/bg ${theme}`).toBeGreaterThanOrEqual(4.5);
    expect(contrast(fg, card), `body fg/card ${theme}`).toBeGreaterThanOrEqual(4.5);

    // Muted/secondary text.
    expect(contrast(muted, bg), `muted/bg ${theme}`).toBeGreaterThanOrEqual(4.5);
    expect(contrast(muted, card), `muted/card ${theme}`).toBeGreaterThanOrEqual(4.5);

    // Links/primary actions on surfaces.
    expect(contrast(primary, bg), `link/bg ${theme}`).toBeGreaterThanOrEqual(4.5);
    expect(contrast(primary, card), `link/card ${theme}`).toBeGreaterThanOrEqual(4.5);

    // Primary button text.
    expect(contrast(onPrimary, primary), `primary button ${theme}`).toBeGreaterThanOrEqual(4.5);

    // Focus ring as UI component boundary/indicator.
    expect(contrast(ring, bg), `focus ring/bg ${theme}`).toBeGreaterThanOrEqual(3);
    expect(contrast(ring, card), `focus ring/card ${theme}`).toBeGreaterThanOrEqual(3);
  });

  it('keeps legacy aliases wired to semantic tokens', () => {
    const light = getThemeVars('light');
    expect(color(light, '--bg')).toBe(color(light, '--color-background'));
    expect(color(light, '--panel')).toBe(color(light, '--color-card'));
    expect(color(light, '--ink')).toBe(color(light, '--color-foreground'));
    expect(color(light, '--muted')).toBe(color(light, '--color-muted-foreground'));
    expect(color(light, '--accent')).toBe(color(light, '--color-primary'));
    expect(color(light, '--accent-ink')).toBe(color(light, '--color-on-primary'));
  });

  it('defines a global focus-visible ring and control minimum height', () => {
    expect(css).toMatch(/:focus-visible\s*\{[\s\S]*outline:\s*var\(--focus-ring-width\)\s+solid\s+var\(--color-ring\)/);
    expect(css).toMatch(/--control-min-height:\s*44px/);
  });
});

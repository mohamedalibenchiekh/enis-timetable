import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const css = fs.readFileSync(path.resolve(__dirname, '../app/globals.css'), 'utf8');
const component = fs.readFileSync(path.resolve(__dirname, '../components/ImportPanel.tsx'), 'utf8');

function declarations(selector: string): Record<string, string> {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = css.match(new RegExp(`${escaped}\\s*\\{([\\s\\S]*?)\\}`, 'm'));
  const result: Record<string, string> = {};
  if (!match) return result;
  for (const line of match[1].split(/\r?\n/)) {
    const found = line.match(/^\s*([a-z-]+)\s*:\s*([^;]+);/i);
    if (found) result[found[1]] = found[2].trim();
  }
  return result;
}

function tokens(theme: 'light' | 'dark'): Record<string, string> {
  const base = declarationsFrom(css, ':root');
  const darkMedia = css.match(/@media\s*\(prefers-color-scheme:\s*dark\)\s*\{([\s\S]*?)\n\}/m);
  const darkBlock = darkMedia ? declarationsFrom(darkMedia[1], ':root') : {};
  return theme === 'light' ? base : { ...base, ...darkBlock };
}

function declarationsFrom(source: string, selector: string): Record<string, string> {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = source.match(new RegExp(`${escaped}\\s*\\{([\\s\\S]*?)\\}`, 'm'));
  const result: Record<string, string> = {};
  if (!match) return result;
  for (const line of match[1].split(/\r?\n/)) {
    const found = line.match(/^\s*(--[a-z0-9-]+|color|background|border|border-color)\s*:\s*([^;]+);/i);
    if (found) result[found[1]] = found[2].trim();
  }
  return result;
}

function resolve(value: string | undefined, vars: Record<string, string>, depth = 0): string {
  if (!value || depth > 10) throw new Error(`Missing colour declaration: ${value}`);
  const ref = value.match(/^var\((--[a-z0-9-]+)\)$/i);
  return ref ? resolve(vars[ref[1]], vars, depth + 1) : value;
}

function borderColor(value: string | undefined, vars: Record<string, string>): string {
  const ref = value?.match(/var\((--[a-z0-9-]+)\)/i);
  if (!ref) throw new Error(`Border without token: ${value}`);
  return resolve(vars[ref[1]], vars);
}

function hex(value: string): [number, number, number] {
  const h = value.replace('#', '').trim();
  if (!/^[0-9a-f]{6}$/i.test(h)) throw new Error(`Unsupported colour: ${value}`);
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(5, 7), 16)];
}

function linear(v: number) {
  const c = v / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function ratio(fg: string, bg: string) {
  const luminance = (value: string) => {
    const [r, g, b] = hex(value);
    return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
  };
  const a = luminance(fg);
  const b = luminance(bg);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

function check(label: string, fg: string, bg: string, minimum: number) {
  const value = ratio(fg, bg);
  expect(value, `${label} (${fg} on ${bg})`).toBeGreaterThanOrEqual(minimum);
  return value;
}

describe('import feedback surfaces (H2, M7)', () => {
  it.each(['light', 'dark'] as const)('uses token colours with AA contrast in %s theme', (theme) => {
    const vars = tokens(theme);
    const surface = resolve(declarations('.report-panel').background, vars);
    const ink = resolve(declarations('.report-panel').color, vars);
    const warning = resolve(declarations('.text-warning').color, vars);
    const danger = resolve(declarations('.text-danger').color, vars);
    const muted = resolve(vars['--color-muted-foreground'], vars);
    const tileBackground = resolve(declarations('.stat-tile').background, vars);
    const tileBorder = borderColor(declarations('.stat-tile').border, vars);
    const infoBackground = resolve(declarations('.report-panel .info-box').background, vars);
    const infoBorder = borderColor(declarations('.report-panel .info-box').border, vars);
    const infoInk = resolve(declarations('.report-panel .info-box').color, vars);
    const warningBox = declarations('.report-panel .alert-box.warning');
    const dangerBox = declarations('.report-panel .alert-box.error');

    expect(surface).toBe(resolve(vars['--color-card'], vars));
    expect(tileBackground).toBe(surface);
    expect(resolve(warningBox.color, vars)).toBe(warning);
    expect(resolve(dangerBox.color, vars)).toBe(danger);

    check(`${theme} report heading`, ink, surface, 4.5);
    check(`${theme} stat value`, ink, tileBackground, 4.5);
    check(`${theme} stat label`, muted, tileBackground, 4.5);
    check(`${theme} stat border`, tileBorder, tileBackground, 3);
    check(`${theme} warning text`, warning, surface, 4.5);
    check(`${theme} warning border`, borderColor(warningBox.border, vars), surface, 3);
    check(`${theme} danger text`, danger, surface, 4.5);
    check(`${theme} danger border`, borderColor(dangerBox.border, vars), surface, 3);
    check(`${theme} info text`, infoInk, infoBackground, 4.5);
    check(`${theme} info border`, infoBorder, infoBackground, 3);
  });

  it('declares the four semantic classes from tokens', () => {
    expect(declarations('.text-warning').color).toBe('var(--color-warning)');
    expect(declarations('.text-danger').color).toBe('var(--color-destructive)');
    expect(declarations('.stat-tile').background).toBe('var(--color-card)');
    expect(declarations('.report-panel').background).toBe('var(--color-card)');
    expect(declarations('.report-panel').color).toBe('var(--color-card-foreground)');
  });

  it('removes inline colours, ghost classes and unannounced states from the component', () => {
    expect(component).not.toMatch(/color:\s*'#[0-9a-f]{3,8}'/i);
    expect(component).not.toMatch(/background:\s*'#[0-9a-f]{3,8}'/i);
    expect(component).not.toMatch(/border:\s*'[^']*#[0-9a-f]{3,8}'/i);
    expect(component).not.toContain('text-amber-700');
    expect(component).not.toContain('text-red-700');
    expect(component).toMatch(/role="status"/);
    expect(component).toMatch(/aria-live="polite"/);
    expect(component).toMatch(/role="alert"/);
    expect(component).toMatch(/aria-live="assertive"/);
  });
});

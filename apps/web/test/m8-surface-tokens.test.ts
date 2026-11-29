import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const css = fs.readFileSync(path.resolve(__dirname, '../app/globals.css'), 'utf8');
const components = ['GlobalConflictsPanel', 'ProgramEditorGrid', 'ProgramsPanel'].map((name) => ({
  name,
  source: fs.readFileSync(path.resolve(__dirname, `../components/${name}.tsx`), 'utf8'),
}));

function parseDeclarations(body: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const declaration of body.replace(/\/\*[\s\S]*?\*\//g, '').split(';')) {
    const found = declaration.match(/^\s*(--[a-z0-9-]+|background|color|border-color)\s*:\s*([^;]+)/i);
    if (found) result[found[1]] = found[2].trim();
  }
  return result;
}

function declarations(source: string, selector: string): Record<string, string> {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const matches = source.matchAll(new RegExp(`${escaped}\\s*\\{([\\s\\S]*?)\\}`, 'gm'));
  const result: Record<string, string> = {};
  for (const match of matches) Object.assign(result, parseDeclarations(match[1]));
  return result;
}

function rootBlock(source: string): string {
  const index = source.indexOf(':root');
  if (index < 0) return '';
  const open = source.indexOf('{', index);
  if (open < 0) return '';
  let depth = 0;
  for (let cursor = open; cursor < source.length; cursor += 1) {
    if (source[cursor] === '{') depth += 1;
    else if (source[cursor] === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(open + 1, cursor);
    }
  }
  return '';
}

function resolve(value: string | undefined, vars: Record<string, string>, depth = 0): string {
  if (!value) return '';
  const ref = value.match(/^var\((--[a-z0-9-]+)\)$/i);
  if (!ref || depth > 8) return value;
  return resolve(vars[ref[1]], vars, depth + 1);
}

function tokens(theme: 'light' | 'dark'): Record<string, string> {
  const darkAt = css.search(/@media\s*\(prefers-color-scheme:\s*dark\)\s*\{/m);
  const light = parseDeclarations(rootBlock(css.slice(0, darkAt < 0 ? css.length : darkAt)));
  if (theme === 'light') return light;
  const dark = darkAt < 0 ? {} : parseDeclarations(rootBlock(css.slice(darkAt)));
  return { ...light, ...dark };
}

function rgb(value: string): [number, number, number] {
  const hex = resolve(value, tokens('light')).replace('#', '');
  if (!/^[0-9a-f]{6}$/i.test(hex)) throw new Error(`Unsupported colour: ${value}`);
  return [0, 2, 4].map((offset) => parseInt(hex.slice(offset, offset + 2), 16)) as [number, number, number];
}

function luminance(value: string): number {
  const channels = rgb(value).map((channel) => {
    const normalized = channel / 255;
    return normalized <= 0.04045 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrast(fg: string, bg: string): number {
  const first = luminance(fg);
  const second = luminance(bg);
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

const surfaces = ['neutral', 'info', 'success', 'warning', 'danger', 'selected', 'conflict'] as const;

describe('M8 semantic surfaces', () => {
  it.each(['light', 'dark'] as const)('defines accessible tokens for every M8 surface in %s', (theme) => {
    const vars = tokens(theme);
    for (const surface of surfaces) {
      const bg = vars[`--surface-${surface}`];
      const ink = vars[`--surface-${surface}-ink`];
      const border = vars[`--surface-${surface}-border`];
      expect(bg, `${surface} background token (${theme})`).toBeTruthy();
      expect(ink, `${surface} text token (${theme})`).toBeTruthy();
      expect(border, `${surface} border token (${theme})`).toBeTruthy();
      expect(contrast(ink, bg), `${surface} text (${theme})`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(border, bg), `${surface} border (${theme})`).toBeGreaterThanOrEqual(3);
    }
  });

  it.each(surfaces)('wires the %s surface class to semantic tokens', (surface) => {
    const rule = declarations(css, `.surface-${surface}`);
    expect(rule.background, `background (${surface})`).toBe(`var(--surface-${surface})`);
    expect(rule.color, `text (${surface})`).toBe(`var(--surface-${surface}-ink)`);
    expect(rule['border-color'], `border (${surface})`).toBe(`var(--surface-${surface}-border)`);
  });

  it('keeps light tokens independent from the dark media query', () => {
    expect(tokens('light')['--surface-warning']).toBe('#fff7ed');
    expect(tokens('dark')['--surface-warning']).toBe('#2a2415');
  });

  it('removes hard-coded hex backgrounds and text colours from the three panels', () => {
    for (const { name, source } of components) {
      expect(source, `${name} hex literals`).not.toMatch(/['"`]#[0-9a-f]{3,8}['"`]/iu);
      expect(source, `${name} inline hex colours`).not.toMatch(/(?:background|backgroundColor|color|border(?:Color|Bottom)?)\s*:\s*['"`]#/iu);
    }
  });

  it('uses vector icons instead of emoji glyphs in the three panels', () => {
    for (const { name, source } of components) {
      expect(source, `${name} emoji status icons`).not.toMatch(/[⛔⚠ℹ✓✕⏱]/u);
    }
  });
});

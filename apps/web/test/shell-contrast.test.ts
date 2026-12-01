import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const css = fs.readFileSync(path.resolve(__dirname, '../app/globals.css'), 'utf8');

function block(source: string, selector: string): Record<string, string> {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = source.match(new RegExp(`${escaped}\\s*\\{([\\s\\S]*?)\\}`, 'm'));
  const vars: Record<string, string> = {};
  if (!match) return vars;
  for (const line of match[1].split(/\r?\n/)) {
    const found = line.match(/^\s*(--[a-z0-9-]+|color|background|border(?:-color)?|box-shadow)\s*:\s*([^;]+);/i);
    if (found) vars[found[1]] = found[2].trim();
  }
  return vars;
}

function vars(theme: 'light' | 'dark') {
  const light = block(css, ':root');
  if (theme === 'light') return light;
  const darkAt = css.indexOf('@media (prefers-color-scheme: dark)');
  return { ...light, ...block(css.slice(darkAt), ':root') };
}

function color(tokens: Record<string, string>, name: string): string {
  const value = tokens[name] ?? '';
  const ref = value.match(/^var\((--[a-z0-9-]+)\)$/i);
  return ref ? tokens[ref[1]] ?? '' : value;
}

function hex(value: string): [number, number, number] {
  const h = value.replace('#', '').trim();
  if (!/^[0-9a-f]{6}$/i.test(h)) throw new Error(`Unsupported colour: ${value}`);
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

function ratio(fg: string, bg: string) {
  const luminance = (value: string) => {
    const [r, g, b] = hex(value).map((channel) => {
      const v = channel / 255;
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const a = luminance(fg);
  const b = luminance(bg);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

const surfaces = [
  ['selected tab text', '--color-foreground', '--color-selected', 4.5],
  ['selected tab border', '--color-primary', '--color-selected', 3],
  ['selected timetable text', '--color-foreground', '--color-selected', 4.5],
  ['selected timetable marker', '--color-primary', '--color-selected', 3],
  ['selected preset text', '--color-foreground', '--color-selected', 4.5],
  ['selected preset border', '--color-primary', '--color-selected', 3],
  ['secondary button text', '--color-card-foreground', '--color-card', 4.5],
  ['secondary button border', '--color-muted-foreground', '--color-card', 3],
  ['drop zone text', '--color-muted-foreground', '--color-muted', 4.5],
  ['drop zone border', '--color-muted-foreground', '--color-muted', 3],
  ['grid region border', '--color-muted-foreground', '--color-card', 3],
  ['hovered button text', '--color-foreground', '--color-muted', 4.5],
  ['source tag text', '--surface-neutral-ink', '--surface-neutral', 4.5],
  ['source tag border', '--surface-neutral-border', '--surface-neutral', 3],
  ['room tag text', '--surface-success-ink', '--surface-success', 4.5],
  ['teacher tag text', '--surface-info-ink', '--surface-info', 4.5],
  ['group tag text', '--surface-warning-ink', '--surface-warning', 4.5],
  ['error message text', '--surface-danger-ink', '--surface-danger', 4.5],
  ['success message text', '--surface-success-ink', '--surface-success', 4.5],
  ['loading surface text', '--surface-neutral-ink', '--surface-neutral', 4.5],
  ['update banner text', '--surface-info-ink', '--surface-info', 4.5],
  ['danger link hover text', '--color-destructive', '--color-card', 4.5],
] as const;

describe('shell surfaces changed in the refresh', () => {
  it.each(['light', 'dark'] as const)('meets WCAG AA in %s', (theme) => {
    const tokens = vars(theme);
    for (const [name, fg, bg, minimum] of surfaces) {
      expect(ratio(color(tokens, fg), color(tokens, bg)), `${name} (${theme})`).toBeGreaterThanOrEqual(minimum);
    }
  });

  it('wires each changed surface to semantic tokens', () => {
    expect(block(css, '.shell-tabs button.on').background).toBe('var(--color-selected)');
    expect(block(css, '.shell-tabs button.on')['border-color']).toBe('var(--color-primary)');
    expect(css).toMatch(/\.shell-tabs\s*\{[\s\S]*?gap:\s*var\(--space-sm\)/u);
    expect(css).toMatch(/\.shell-tabs\s*\{[\s\S]*?margin-bottom:\s*var\(--space-lg\)/u);
    expect(css).toMatch(/\.tabs\s*\{[\s\S]*?gap:\s*4px/u);
    expect(css).toMatch(/\.tabs\s*\{[\s\S]*?margin-bottom:\s*12px/u);
    expect(block(css, '.tabs button.on').background).toBe('var(--accent)');
    expect(css).not.toMatch(/^\.tabs button \{/mu);
    expect(css).not.toMatch(/^\.tabs button:hover \{/mu);
    expect(block(css, '.tlist li.active')['box-shadow']).toBe('inset 3px 0 0 var(--color-primary)');
    expect(block(css, '.presets .chip.on').background).toBe('var(--color-selected)');
    expect(block(css, '.presets .chip.on')['border-color']).toBe('var(--color-primary)');
    expect(block(css, '.secondary').background).toBe('var(--color-card)');
    expect(block(css, '.secondary')['border-color']).toBe('var(--color-muted-foreground)');
    expect(block(css, '.drop').background).toBe('var(--color-muted)');
    expect(block(css, '.drop').border).toBe('2px dashed var(--color-muted-foreground)');
    expect(block(css, '.link.danger:hover').color).toBe('var(--danger)');
    expect(block(css, '.link.danger:hover').background).toBe('var(--color-card)');
    expect(css.indexOf('.link.danger:hover')).toBeGreaterThan(css.indexOf('.link.danger {'));
    expect(block(css, '.tag.rooms').background).toBe('var(--surface-success)');
    expect(block(css, '.tag.teachers').background).toBe('var(--surface-info)');
    expect(block(css, '.tag.groups').background).toBe('var(--surface-warning)');
    expect(block(css, '.update-banner').background).toBe('var(--surface-info)');
    expect(css).toMatch(/p\.error\s*\{[\s\S]*?background:\s*var\(--surface-danger\)/);
    expect(css).toMatch(/p\.ok\s*\{[\s\S]*?background:\s*var\(--surface-success\)/);
    expect(css).not.toMatch(/\.(?:main|card|gridwrap)\s*>\s*p\.muted/u);
    expect(css).toMatch(/\.status-message,\s*\.muted\[role="status"\],\s*\.muted\[role="alert"\]\s*\{[\s\S]*?background:\s*var\(--surface-neutral\)/u);
  });

  it('keeps day-grid colours out of the shell palette changes', () => {
    expect(vars('light')['--c-day']).toBe('#c2d69b');
    expect(vars('dark')['--c-day']).toBe('#c2d69b');
    expect(block(css, '.grid .dayhead').color).toBe('#f00');
  });
});

import { describe, expect, it } from 'vitest';
import {
  collectReportFailures,
  gridKeyboardPass,
  isShellScreen,
  shellKeyboardPass,
  shellScreenPass,
} from '../../../scripts/ui-screens-checks.mjs';

const firstTab = { tag: 'a', text: 'Aller au contenu', id: null, className: 'skip-link' };
const enter = { hash: '#contenu', targetFocused: true };
const shiftTab = { tag: 'a', text: 'Nouveautés', id: null, className: 'link' };
const space = { target: { tag: 'button', text: 'Changements', id: null, className: '', tabPresses: 4 }, pressed: 'true' };
const keyboard = { firstTab, enter, shiftTab, space };

const grid = {
  tabStops: 36,
  before: 'Lundi, 08:30 - 10:00',
  after: 'Mardi, 08:30 - 10:00',
  arrowMoved: true,
  focusVisible: true,
  escape: { dialogBeforeEscape: true, dialogClosed: true },
};

function report(overrides: Record<string, unknown> = {}) {
  return {
    width: 1280,
    scheme: 'light',
    shell: {
      '1280-light-01-import.png': { pageOverflow: false, filledPrimaries: ['Importer'] },
      '1280-light-08b-masters-conflicts-empty.png': { pageOverflow: false, filledPrimaries: [] },
    },
    shellKeyboard: keyboard,
    keyboard: grid,
    ...overrides,
  };
}

describe('ui-screens report assertions', () => {
  it('recognises only the shell screens that must own one primary action', () => {
    expect(isShellScreen('1280-light-03-day-preview.png')).toBe(true);
    expect(isShellScreen('800-dark-09-backups.png')).toBe(true);
    expect(isShellScreen('1280-light-08-masters-import.png')).toBe(false);
    expect(isShellScreen('1280-light-08b-masters-editor-populated.png')).toBe(false);
    expect(isShellScreen('1280-light-10-update-dialog.png')).toBe(false);
  });

  it('accepts a conforming shell screen', () => {
    expect(shellScreenPass({ pageOverflow: false, filledPrimaries: ['Télécharger le document du jour'] })).toBe(true);
  });

  it('rejects overflow and the wrong number of filled primaries', () => {
    expect(shellScreenPass({ pageOverflow: true, filledPrimaries: ['Importer'] })).toBe(false);
    expect(shellScreenPass({ pageOverflow: false, filledPrimaries: [] })).toBe(false);
    expect(shellScreenPass({ pageOverflow: false, filledPrimaries: ['Importer', 'Télécharger'] })).toBe(false);
  });

  it('requires the exact Shift+Tab destination instead of trusting a stored pass flag', () => {
    expect(shellKeyboardPass({ ...keyboard, pass: true })).toBe(true);
    expect(shellKeyboardPass({ ...keyboard, pass: false })).toBe(true);
    expect(shellKeyboardPass({ ...keyboard, shiftTab: { ...shiftTab, text: 'Sauvegardes' }, pass: true })).toBe(false);
    expect(shellKeyboardPass({ ...keyboard, shiftTab: { ...shiftTab, tag: 'button' }, pass: true })).toBe(false);
    expect(shellKeyboardPass({ ...keyboard, enter: { ...enter, targetFocused: false } })).toBe(false);
    expect(shellKeyboardPass({ ...keyboard, space: { ...space, pressed: null } })).toBe(false);
  });

  it('requires the grid keyboard pass to include movement, focus and Escape', () => {
    expect(gridKeyboardPass(grid)).toBe(true);
    expect(gridKeyboardPass({ ...grid, arrowMoved: false })).toBe(false);
    expect(gridKeyboardPass({ ...grid, focusVisible: false })).toBe(false);
    expect(gridKeyboardPass({ ...grid, escape: { dialogBeforeEscape: true, dialogClosed: false } })).toBe(false);
    expect(gridKeyboardPass({ ...grid, tabStops: 0 })).toBe(false);
  });

  it('collects failures from every capture instead of only reporting them', () => {
    expect(collectReportFailures([report()])).toEqual([]);
    const failures = collectReportFailures([report({
      shell: {
        ...report().shell,
        '1280-light-01-import.png': { pageOverflow: false, filledPrimaries: ['Importer', 'Télécharger'] },
      },
      shellKeyboard: { ...keyboard, shiftTab: { ...shiftTab, text: 'Aide' }, pass: true },
      keyboard: { ...grid, arrowMoved: false },
    })]);
    expect(failures).toHaveLength(3);
    expect(failures[0]).toContain('1280-light-01-import.png');
    expect(failures[1]).toContain('keyboard');
    expect(failures[2]).toContain('grid keyboard');
  });

  it('ignores component-owned screens that are outside the shell scope', () => {
    expect(collectReportFailures([report({
      shell: { '1280-light-08b-masters-conflicts-empty.png': { pageOverflow: false, filledPrimaries: [] } },
    })])).toEqual([]);
  });
});

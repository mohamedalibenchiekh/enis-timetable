import fs from 'node:fs';
import path from 'node:path';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import Home from '../app/page';
import { ThemeToggle } from '../components/ThemeToggle';
import { DayGrid, ExportOptions, ExportProfilesState, Timetable } from '../lib/api';

const css = fs.readFileSync(path.resolve(__dirname, '../app/globals.css'), 'utf8');
const changelogCss = fs.readFileSync(path.resolve(__dirname, '../components/ChangelogDialog.tsx'), 'utf8');

function timetable(): Timetable {
  return {
    id: 't1', name: 'S1 2026-2027', institution: 'ENISo', comment: '', generatedAt: '2026-11-28',
    days: ['Lundi'], slots: [], rooms: [], files: [], createdAt: '2026-11-28T08:00:00.000Z',
  };
}

const options: ExportOptions = {
  optionsVersion: 2,
  blocs: [{ id: 'bloc-a', page: 1, title: 'BLOC « A »', patterns: ['^A\\d\\d'] }],
  abbreviateBen: true, showFrequency: true, pauseLabel: 'Pause', includeEmptyRooms: true,
  cellTemplate: '{teacher}', subjectMode: 'full', subjectMaxLength: 0, groupSeparator: ', ',
  cellFontSize: 10, detailItalic: false, detailSmaller: false,
  orientation: 'portrait', repeatDayHeader: true, showPageTitle: false,
};
const profiles: ExportProfilesState = {
  optionsVersion: 2, defaultId: 'default',
  profiles: [{ id: 'default', name: 'Standard', options }],
};
const grid: DayGrid = {
  day: 0, dayName: 'Lundi', headers: [['08:00-09:30']], sessionCount: 0,
  blocs: [{ title: 'BLOC « A »', rows: [] }],
};
const response = (body: unknown) => ({ ok: true, statusText: 'OK', json: async () => body });

function mockApi(list: Timetable[]) {
  vi.stubGlobal('fetch', vi.fn(async (input: string) => {
    const url = String(input);
    if (url.endsWith('/api/timetables')) return response(list);
    if (url.includes('/api/settings/export-profiles')) return response(profiles);
    if (url.includes('/preview')) return response(grid);
    if (url.includes('/api/names/')) {
      const items = url.includes('/api/names/teachers') ? [{
        key: 'Prof Dupont', sourceName: 'Prof Dupont', autoName: 'Prof Dupont',
        displayName: null, sessions: 1,
      }] : [];
      return response({ items, unused: [] });
    }
    if (url.includes('/api/programs/aliases')) return response({ rooms: [], teachers: [] });
    if (url.includes('/api/programs')) return response([]);
    if (url.includes('/api/settings/masters-form')) return response({ institution: 'ENISo' });
    if (url.includes('/compare/')) return response({
      base: list[0], target: list[0], source: 'rooms', changes: [], days: [],
      summary: { total: 0, byType: {}, teachers: 0, rooms: 0, similarity: 100, warning: null, baseBlocks: 0, targetBlocks: 0, unchanged: 0, changed: 0 },
    });
    return response([]);
  }));
}

/** DOM-only list; visual emphasis is asserted in shell-primary-browser.test.ts. */
function primaryLabels() {
  return Array.from(document.querySelectorAll('.primary'))
    .filter((element) => !element.closest('[hidden]'))
    .map((element) => (element.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 60));
}

describe('shell layout at 800 px', () => {
  it('uses token-driven widths and keeps wide tables inside their panel', () => {
    expect(css).toMatch(/\.app\s*\{[\s\S]*?grid-template-columns:\s*var\(--sidebar-width\)/);
    expect(css).toMatch(/@media \(max-width: 1023px\)\s*\{[\s\S]*?grid-template-columns:\s*var\(--sidebar-width-compact\)/);
    expect(css).toMatch(/\.main\s*\{[\s\S]*?min-width:\s*0/);
    expect(css).toMatch(/\.gridwrap\s*\{[\s\S]*?overflow-x:\s*auto/);
    expect(css).toMatch(/table\.grid\s*\{[\s\S]*?min-width:\s*760px/);
    expect(css).not.toMatch(/\.app\s*\{[\s\S]*?grid-template-columns:\s*260px/);
    expect(css).toMatch(/body:has\(\.names-savebar,\s*\.options\)\s+\.titlebar \.btn\.primary\s*\{[\s\S]*?background:\s*var\(--color-card\)/);
  });

  it('gives the selected timetable a non-colour marker and a token-based ring', () => {
    expect(css).toMatch(/\.tlist li\.active\s*\{[\s\S]*?box-shadow:\s*inset 3px 0 0 var\(--color-primary\)/);
    expect(css).toMatch(/\.shell-tabs button\.on\s*\{[\s\S]*?background:\s*var\(--color-selected\)/);
    expect(css).toMatch(/\.shell-tabs button\.on\s*\{[\s\S]*?border-color:\s*var\(--color-primary\)/);
    expect(css).toMatch(/\.presets \.chip\.on\s*\{[\s\S]*?background:\s*var\(--color-selected\)/);
    expect(css).not.toMatch(/\.presets \.chip\.on\s*\{[\s\S]*?background:\s*var\(--accent\)/);
  });

  it('applies the selected dark theme to guide and changelog surfaces', () => {
    expect(css).toMatch(/\[data-theme='dark'\]\s+\.guide-shell\s*\{/);
    expect(changelogCss).toMatch(/:root\[data-theme='dark'\]\s+\.cl-backdrop/);
    expect(changelogCss).toMatch(/:root\[data-theme='dark'\]\s+\.cl-entry-summary/);
    expect(css).not.toMatch(/@media\s*\(prefers-color-scheme:\s*dark\)\s*\{\s*\.guide-shell/);
    expect(changelogCss).not.toMatch(/@media\s*\(prefers-color-scheme:\s*dark\)/);
  });
});

describe('primary controls per shell screen', () => {
  it('switches themes and remembers the selected preference', async () => {
    mockApi([]);
    localStorage.removeItem('enis-theme');
    document.documentElement.removeAttribute('data-theme');
    const view = render(<Home />);

    const darkButton = await screen.findByRole('button', { name: 'Sombre' });
    await userEvent.click(darkButton);
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(localStorage.getItem('enis-theme')).toBe('dark');
    expect(darkButton.getAttribute('aria-pressed')).toBe('true');

    view.unmount();
    render(<Home />);
    const restoredDarkButton = await screen.findByRole('button', { name: 'Sombre' });
    await waitFor(() => expect(document.documentElement.dataset.theme).toBe('dark'));
    expect(restoredDarkButton.getAttribute('aria-pressed')).toBe('true');

    await userEvent.click(screen.getByRole('button', { name: 'Clair' }));
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(localStorage.getItem('enis-theme')).toBe('light');
  });

  it('follows OS and other-tab theme changes until a theme is explicitly selected', async () => {
    mockApi([]);
    localStorage.removeItem('enis-theme');
    document.documentElement.removeAttribute('data-theme');
    let matches = false;
    const listeners = new Set<(event: MediaQueryListEvent) => void>();
    const mediaQuery = {
      get matches() { return matches; },
      addEventListener: (_type: string, listener: (event: MediaQueryListEvent) => void) => listeners.add(listener),
      removeEventListener: (_type: string, listener: (event: MediaQueryListEvent) => void) => listeners.delete(listener),
    } as unknown as MediaQueryList;
    vi.stubGlobal('matchMedia', () => mediaQuery);
    try {
      render(<Home />);
      await waitFor(() => expect(document.documentElement.dataset.theme).toBe('light'));

      matches = true;
      listeners.forEach((listener) => listener({ matches } as MediaQueryListEvent));
      await waitFor(() => expect(document.documentElement.dataset.theme).toBe('dark'));

      localStorage.setItem('enis-theme', 'light');
      window.dispatchEvent(new StorageEvent('storage', { key: 'enis-theme', newValue: 'light' }));
      expect(document.documentElement.dataset.theme).toBe('light');
      await waitFor(() => expect(screen.getByRole('button', { name: 'Clair' }).getAttribute('aria-pressed')).toBe('true'));

      matches = false;
      listeners.forEach((listener) => listener({ matches } as MediaQueryListEvent));
      expect(document.documentElement.dataset.theme).toBe('light');

      localStorage.setItem('enis-theme', 'dark');
      window.dispatchEvent(new StorageEvent('storage', { key: 'enis-theme', newValue: 'dark' }));
      await waitFor(() => expect(document.documentElement.dataset.theme).toBe('dark'));
      localStorage.clear();
      window.dispatchEvent(new StorageEvent('storage', { key: null, newValue: null }));
      await waitFor(() => expect(document.documentElement.dataset.theme).toBe('light'));
      await waitFor(() => expect(screen.getByRole('button', { name: 'Clair' }).getAttribute('aria-pressed')).toBe('true'));
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('keeps local theme selection working with a preload that lacks setTheme', async () => {
    localStorage.removeItem('enis-theme');
    document.documentElement.removeAttribute('data-theme');
    vi.stubGlobal('enis', {});
    const view = render(<ThemeToggle />);
    try {
      await userEvent.click(await screen.findByRole('button', { name: 'Sombre' }));
      expect(document.documentElement.dataset.theme).toBe('dark');
      expect(localStorage.getItem('enis-theme')).toBe('dark');
    } finally {
      view.unmount();
      localStorage.removeItem('enis-theme');
      document.documentElement.removeAttribute('data-theme');
      vi.unstubAllGlobals();
    }
  });

  it('has one primary on the empty import screen (not the sidebar import)', async () => {
    mockApi([]);
    render(<Home />);
    await screen.findByText('Importer un emploi du temps');
    expect(primaryLabels()).toEqual(['Importer']);
    expect(screen.getByRole('button', { name: '+ Importer' }).className).toContain('secondary');
  });

  it('makes the day download the only primary on the schedule and changes screens', async () => {
    mockApi([timetable()]);
    render(<Home />);
    await waitFor(() => expect(screen.getByRole('link', { name: 'Télécharger le document du jour' }).className).toContain('primary'));
    expect(primaryLabels()).toEqual(['Télécharger le document du jour']);

    const changes = screen.getByRole('button', { name: 'Changements' });
    await userEvent.click(changes);
    await waitFor(() => expect(changes.getAttribute('aria-pressed')).toBe('true'));
    expect(changes.className).toContain('on');
    expect(screen.getByText(/Importez au moins deux versions/)).toBeTruthy();
    expect(primaryLabels()).toEqual(['Télécharger le document du jour']);
  });

  it('lets the form own the primary action on names and options screens', async () => {
    mockApi([timetable()]);
    render(<Home />);
    await waitFor(() => expect(screen.getByRole('link', { name: 'Télécharger le document du jour' }).className).toContain('primary'));

    await userEvent.click(screen.getByRole('button', { name: 'Noms' }));
    await waitFor(() => expect(primaryLabels()).toEqual(['Télécharger le document du jour']));
    await userEvent.type(screen.getByRole('textbox', { name: 'Affiché dans Word pour Prof Dupont' }), 'X');
    await waitFor(() => expect(primaryLabels()).toEqual(['Télécharger le document du jour', 'Enregistrer']));

    await userEvent.click(screen.getByRole('button', { name: 'Emploi du temps' }));
    await userEvent.click(screen.getByRole('button', { name: /Options du document Word/ }));
    await waitFor(() => expect(within(document.querySelector('.options') as HTMLElement).getByRole('button', { name: 'Enregistrer' })).toBeTruthy());
    expect(primaryLabels()).toEqual(['Télécharger le document du jour', 'Enregistrer']);
    expect(screen.getByRole('link', { name: 'Télécharger le document du jour' }).className).toContain('primary');
  });

  it('keeps one primary in the masters import screen', async () => {
    mockApi([timetable()]);
    render(<Home />);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Mastères' })).toBeTruthy());
    await userEvent.click(screen.getByRole('button', { name: 'Mastères' }));
    await waitFor(() => expect(screen.getByRole('button', { name: /Analyser les fichiers/ })).toBeTruthy());
    expect(primaryLabels()).toEqual(['Analyser les fichiers']);
  });

  it('shows a success status after importing a timetable', async () => {
    const imported = { ...timetable(), id: 'imported-id', name: 'Horaire importé' };
    let importedSuccessfully = false;
    const importReport = {
      canImport: true, hasErrors: false, hasWarnings: false,
      files: [{ fileName: 'schedule_rooms.html', origin: 'html', kind: 'rooms', confidence: 1, sessionsCount: 1, ownersCount: 1, warnings: [], errors: [], issues: [] }],
      dateMismatch: { isMismatch: false, dates: [], details: [] },
      summary: { totalSessions: 1, distinctRooms: 1, distinctTeachers: 1, distinctGroups: 1, originKind: 'HTML' },
    };
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/timetables' && init?.method === 'POST') {
        importedSuccessfully = true;
        return { ok: true, statusText: 'OK', json: async () => imported };
      }
      if (url.endsWith('/api/timetables')) return response(importedSuccessfully ? [imported] : []);
      if (url.includes('/api/timetables/analyze')) return response(importReport);
      if (url.includes('/api/settings/export-profiles')) return response(profiles);
      if (url.includes('/preview')) return response(grid);
      return response([]);
    }));

    render(<Home />);
    await screen.findByText('Importer un emploi du temps');
    await userEvent.click(screen.getByRole('button', { name: '+ Importer' }));
    fireEvent.change(document.querySelector('input[accept=".html,.htm,.csv,.pdf"]')!, {
      target: { files: [new File(['timetable'], 'schedule_rooms.html', { type: 'text/html' })] },
    });
    await userEvent.click(screen.getByRole('button', { name: /Analyser les fichiers/ }));
    await screen.findByRole('heading', { name: /Rapport d.analyse avant importation/ });
    await userEvent.click(screen.getByRole('button', { name: 'Importer' }));

    const success = await screen.findByRole('status');
    expect(success.textContent).toContain('Horaire importé');
    expect(success.textContent).toContain('importé avec succès');
    await userEvent.click(screen.getByRole('button', { name: '+ Importer' }));
    await userEvent.click(screen.getByRole('button', { name: 'Annuler' }));
    expect(screen.queryByText(/importé avec succès/)).toBeNull();
  });
});

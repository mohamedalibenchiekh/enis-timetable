import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import Home from '../app/page';
import { DayPreview } from '../components/DayPreview';
import { DayGrid, ExportProfilesState, Timetable } from '../lib/api';

function timetable(id: string, name: string): Timetable {
  return {
    id, name, institution: 'ENISo', comment: '', generatedAt: '2026-11-28',
    days: ['Lundi', 'Mardi'], slots: [], rooms: [], files: [], createdAt: '2026-11-28T08:00:00.000Z',
  };
}

const first = timetable('t1', 'S1 2026-2027');
const second = timetable('t2', 'S2 2026-2027');
const grid: DayGrid = {
  day: 0, dayName: 'Lundi', headers: [['08:00-09:30'], ['09:30-11:00']], sessionCount: 1,
  blocs: [{ title: 'BLOC « A »', rows: [{ room: 'A01', label: 'A 0-1', cells: ['Prof Dupont', ''] }] }],
};
const profiles: ExportProfilesState = { optionsVersion: 2, defaultId: 'default', profiles: [] };
const response = (body: unknown) => ({ ok: true, statusText: 'OK', json: async () => body });

function mockApi(list: Timetable[] = [first, second]) {
  vi.stubGlobal('fetch', vi.fn(async (input: string) => {
    const url = String(input);
    if (url.endsWith('/api/timetables')) return response(list);
    if (url.includes('/api/settings/export-profiles')) return response(profiles);
    if (url.includes('/preview')) return response(grid);
    if (url.includes('/compare/')) return response({
      base: first, target: second, source: 'rooms', changes: [], days: [],
      summary: { total: 0, byType: {}, teachers: 0, rooms: 0, similarity: 100, warning: null, baseBlocks: 0, targetBlocks: 0, unchanged: 0, changed: 0 },
    });
    if (url.includes('/api/programs')) return response([]);
    if (url.includes('/api/settings/masters-form')) return response({ institution: 'ENISo' });
    return response([]);
  }));
}

async function tabUntil(predicate: () => boolean, maxTabs = 12) {
  for (let i = 0; i < maxTabs; i += 1) {
    if (predicate()) return true;
    await userEvent.tab();
  }
  return predicate();
}

describe('H4 — timetable picker is keyboard operable', () => {
  it('uses native buttons and exposes aria-current only on the selected timetable', async () => {
    mockApi();
    render(<Home />);
    await screen.findAllByText('S1 2026-2027');

    const entries = await screen.findAllByRole('button', { name: /S[12] 2026-2027/ });
    expect(entries).toHaveLength(2);
    expect(entries.every((entry) => entry.tagName === 'BUTTON')).toBe(true);
    expect(entries[0].getAttribute('aria-current')).toBe('true');
    expect(entries[1].hasAttribute('aria-current')).toBe(false);
    // The current entry has a visible marker, so the state is not colour-only.
    expect(entries[0].querySelector('strong .tlist-current')?.textContent).toContain('▸');
    expect(entries[1].querySelector('.tlist-current')).toBeNull();
  });

  it('reaches the picker with Tab and activates it with Enter then Space', async () => {
    const user = userEvent.setup();
    mockApi();
    render(<Home />);
    await screen.findAllByText('S1 2026-2027');

    const secondEntry = screen.getByRole('button', { name: /S2 2026-2027/ });
    expect(await tabUntil(() => document.activeElement === secondEntry)).toBe(true);
    await user.keyboard('{Enter}');
    await waitFor(() => expect(screen.getByRole('heading', { level: 2, name: 'S2 2026-2027' })).not.toBeNull());
    expect(screen.getByRole('button', { name: /S2 2026-2027/ }).getAttribute('aria-current')).toBe('true');

    // Shift+Tab goes back to the previous timetable; Space also activates.
    await user.tab({ shift: true });
    const firstEntry = screen.getByRole('button', { name: /S1 2026-2027/ });
    expect(document.activeElement).toBe(firstEntry);
    await user.keyboard(' ');
    await waitFor(() => expect(screen.getByRole('heading', { level: 2, name: 'S1 2026-2027' })).not.toBeNull());
    expect(screen.getByRole('button', { name: /S1 2026-2027/ }).getAttribute('aria-current')).toBe('true');

    // Escape has no modal to close here; it must not move focus away.
    await user.keyboard('{Escape}');
    expect(document.activeElement).toBe(firstEntry);
  });
});

describe('M6 — skip link', () => {
  it('is the first tab stop and points to the main content', async () => {
    const user = userEvent.setup();
    mockApi();
    render(<Home />);
    await screen.findAllByText('S1 2026-2027');

    const skip = screen.getByRole('link', { name: 'Aller au contenu' });
    expect(skip.getAttribute('href')).toBe('#contenu');
    expect(document.querySelector('main#contenu')?.getAttribute('tabindex')).toBe('-1');
    await user.tab();
    expect(document.activeElement).toBe(skip);
    await user.keyboard('{Enter}');
    expect(window.location.hash).toBe('#contenu');
  });
});

describe('M4 — scrollable day grid', () => {
  it('is a focusable labelled region with a captioned, scoped table', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('fetch', vi.fn(async () => response(grid)));
    render(<DayPreview id="t1" day={0} refreshKey={0} timetableName="S1 2026-2027" />);
    await screen.findByText('Prof Dupont');

    const wrapper = screen.getByRole('region', { name: /Aperçu du jour/i });
    expect(wrapper.getAttribute('tabindex')).toBe('0');
    await user.tab();
    expect(document.activeElement).toBe(wrapper);
    // Keyboard scrolling must not move focus out of the wrapper.
    await user.keyboard('{ArrowRight}{ArrowRight}');
    expect(document.activeElement).toBe(wrapper);

    const caption = wrapper.querySelector('caption');
    expect(caption?.className).toContain('visually-hidden');
    expect(caption?.textContent).toContain('Lundi');
    expect(caption?.textContent).toContain('S1 2026-2027');
    const headers = Array.from(wrapper.querySelectorAll('th'));
    expect(headers.length).toBeGreaterThan(0);
    expect(headers.every((header) => ['col', 'row'].includes(header.getAttribute('scope') ?? ''))).toBe(true);
  });
});

describe('Tabs and sidebar keep their native semantics', () => {
  it('uses pressed buttons for views and links for navigation', async () => {
    const user = userEvent.setup();
    mockApi();
    render(<Home />);
    await screen.findAllByText('S1 2026-2027');

    const views = screen.getByRole('group', { name: 'Vue de l’emploi du temps' });
    const viewButtons = within(views).getAllByRole('button');
    expect(viewButtons.map((button) => button.tagName)).toEqual(['BUTTON', 'BUTTON', 'BUTTON']);
    expect(await tabUntil(() => document.activeElement === viewButtons[1], 16)).toBe(true);
    await user.keyboard('{Enter}');
    expect(viewButtons[1].getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('link', { name: 'Sauvegardes' }).getAttribute('href')).toBe('/sauvegardes/');
  });
});

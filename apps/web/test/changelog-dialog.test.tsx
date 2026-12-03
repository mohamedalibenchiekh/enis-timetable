import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ChangelogDialog } from '../components/ChangelogDialog';
import { ChangelogPanel } from '../components/ChangelogPanel';
import NouveautesPage from '../app/nouveautes/page';
import type { ChangelogEntry } from '../components/ChangelogDialog';

const SAMPLE_ENTRIES: ChangelogEntry[] = [
  {
    version: '1.4.0',
    date: '2026-11-26',
    sections: [
      { title: 'Ajout├⌐', items: ['Nouvelle fonctionnalit├⌐ **A**'] },
      { title: 'Corrig├⌐', items: ['Correction du bogue B'] },
    ],
  },
  {
    version: '1.3.0',
    date: '2026-11-01',
    sections: [
      { title: 'Modifi├⌐', items: ['Comportement C modifi├⌐'] },
    ],
  },
];

describe('ChangelogDialog', () => {
  it('renders the title with the current version', () => {
    render(
      <ChangelogDialog
        entries={[SAMPLE_ENTRIES[0]]}
        currentVersion="1.4.0"
        onDismiss={vi.fn()}
      />
    );
    expect(screen.getByText('Nouveautés de la version 1.4.0')).toBeTruthy();
  });

  it('renders section titles and items', () => {
    render(<ChangelogDialog entries={SAMPLE_ENTRIES} />);
    expect(screen.getByText('Ajout├⌐')).toBeTruthy();
    expect(screen.getByText('Corrig├⌐')).toBeTruthy();
    expect(screen.getByText('Modifi├⌐')).toBeTruthy();
    expect(screen.getByText('Correction du bogue B')).toBeTruthy();
    const strong = document.querySelector('strong');
    expect(Array.from(document.querySelectorAll('.cl-item strong')).some((el) => el.textContent === 'A')).toBe(true);
    expect(strong).toBeTruthy();
  });

  it('escapes raw HTML in items and does not render injected tags', () => {
    const malicious: ChangelogEntry[] = [
      {
        version: '1.5.0',
        date: '2026-11-27',
        sections: [
          {
            title: 'Corrig├⌐',
            items: ['Test <img src=x onerror=alert(1)> avec **gras**'],
          },
        ],
      },
    ];
    render(<ChangelogDialog entries={malicious} />);
    expect(document.querySelector('img')).toBeNull();
    expect(screen.getByText(/<img src=x onerror=alert\(1\)>/)).toBeTruthy();
    expect(Array.from(document.querySelectorAll('.cl-item strong')).some((el) => el.textContent === 'gras')).toBe(true);
  });

  it('renders "Compris" button when onDismiss is provided', () => {
    const onDismiss = vi.fn();
    render(<ChangelogDialog entries={SAMPLE_ENTRIES} onDismiss={onDismiss} />);
    const btn = screen.getByRole('button', { name: 'Compris' });
    expect(btn).toBeTruthy();
    fireEvent.click(btn);
    expect(onDismiss).toHaveBeenCalledOnce();
  });

  it('does not render "Compris" button when onDismiss is absent', () => {
    render(<ChangelogDialog entries={SAMPLE_ENTRIES} />);
    expect(screen.queryByRole('button', { name: 'Compris' })).toBeNull();
  });

  it('renders in normal flow (not a fixed modal) when onDismiss is absent', () => {
    render(<ChangelogDialog entries={SAMPLE_ENTRIES} />);
    expect(document.querySelector('.cl-backdrop')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Fermer' })).toBeNull();
    const region = screen.getByRole('region', { name: 'Journal des modifications' });
    expect(region.getAttribute('aria-modal')).toBeNull();
    expect(region.className).toContain('cl-dialog--inline');
  });

  it('calls onDismiss when backdrop is clicked', () => {
    const onDismiss = vi.fn();
    render(<ChangelogDialog entries={SAMPLE_ENTRIES} onDismiss={onDismiss} />);
    const backdrop = document.querySelector('.cl-backdrop') as HTMLElement;
    expect(backdrop).toBeTruthy();
    fireEvent.click(backdrop);
    expect(onDismiss).toHaveBeenCalledOnce();
  });

  it('calls onDismiss when close button is clicked', () => {
    const onDismiss = vi.fn();
    render(<ChangelogDialog entries={SAMPLE_ENTRIES} onDismiss={onDismiss} />);
    const closeBtn = screen.getByRole('button', { name: 'Fermer' });
    fireEvent.click(closeBtn);
    expect(onDismiss).toHaveBeenCalledOnce();
  });

  it('calls onDismiss when Escape is pressed in dialog mode', () => {
    const onDismiss = vi.fn();
    render(<ChangelogDialog entries={SAMPLE_ENTRIES} onDismiss={onDismiss} />);
    const dialog = screen.getByRole('dialog');
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(onDismiss).toHaveBeenCalledOnce();
  });

  it('does not trap focus or change focus on Escape in normal flow mode', () => {
    const outside = document.createElement('button');
    document.body.appendChild(outside);
    outside.focus();
    render(<ChangelogDialog entries={SAMPLE_ENTRIES} />);
    const region = screen.getByRole('region', { name: 'Journal des modifications' });
    expect(region.contains(document.activeElement)).toBe(false);
    fireEvent.keyDown(region, { key: 'Escape' });
    expect(document.activeElement).toBe(outside);
    expect(region.contains(document.activeElement)).toBe(false);
    outside.remove();
  });

  it('renders "Aucune note de version disponible." for empty entries', () => {
    render(<ChangelogDialog entries={[]} onDismiss={vi.fn()} />);
    expect(screen.getByText('Aucune note de version disponible.')).toBeTruthy();
  });

  it('shows the latest entry open by default (details[open])', () => {
    render(<ChangelogDialog entries={SAMPLE_ENTRIES} />);
    const details = document.querySelectorAll('details');
    // First entry should be open
    expect(details[0].hasAttribute('open')).toBe(true);
    // Second entry should be closed
    expect(details[1].hasAttribute('open')).toBe(false);
  });

  it('renders section icon text labels (not colour-only)', () => {
    render(<ChangelogDialog entries={SAMPLE_ENTRIES} />);
    // Icon spans are aria-hidden; the title text is still visible
    const sections = document.querySelectorAll('.cl-section-title');
    const texts = Array.from(sections).map((el) => el.textContent ?? '');
    expect(texts.some((t) => t.includes('Ajout├⌐'))).toBe(true);
  });

  it('has role=dialog and aria-modal', () => {
    render(<ChangelogDialog entries={SAMPLE_ENTRIES} onDismiss={vi.fn()} />);
    const dialog = screen.getByRole('dialog');
    expect(dialog.getAttribute('aria-modal')).toBe('true');
  });

  it('has aria-labelledby pointing to title', () => {
    render(<ChangelogDialog entries={SAMPLE_ENTRIES} onDismiss={vi.fn()} />);
    const dialog = screen.getByRole('dialog');
    const labelId = dialog.getAttribute('aria-labelledby');
    expect(document.getElementById(labelId!)).toBeTruthy();
  });
});

describe('ChangelogPanel ΓÇô post-update modal flow', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('filters entries in (since, upTo] and navigates to / when "Compris" is clicked', async () => {
    const entries: ChangelogEntry[] = [
      { version: '1.5.0', date: '2026-12-01', sections: [{ title: 'Ajout├⌐', items: ['Feature 1.5'] }] },
      { version: '1.4.0', date: '2026-11-26', sections: [{ title: 'Ajout├⌐', items: ['Feature 1.4'] }] },
      { version: '1.3.0', date: '2026-11-01', sections: [{ title: 'Corrig├⌐', items: ['Fix 1.3'] }] },
    ];

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => entries,
    }));

    const originalLocation = window.location;
    const mockLocation = { ...originalLocation, search: '?since=1.3.0&upTo=1.5.0', href: 'http://localhost/nouveautes/?since=1.3.0&upTo=1.5.0' };
    Object.defineProperty(window, 'location', { value: mockLocation, configurable: true, writable: true });

    try {
      render(<ChangelogPanel />);
      await waitFor(() => {
        expect(screen.getByText('Version 1.5.0')).toBeTruthy();
      });

      expect(screen.getByText('Version 1.4.0')).toBeTruthy();
      expect(screen.queryByText('Version 1.3.0')).toBeNull();

      fireEvent.click(screen.getByRole('button', { name: 'Compris' }));
      expect(mockLocation.href).toBe('/');
    } finally {
      Object.defineProperty(window, 'location', { value: originalLocation, configurable: true, writable: true });
    }
  });

  it('renders in normal flow (not a modal) when opened without upTo', async () => {
    const entries: ChangelogEntry[] = [
      { version: '1.5.0', date: '2026-12-01', sections: [{ title: 'Ajout├⌐', items: ['Feature 1.5'] }] },
      { version: '1.4.0', date: '2026-11-26', sections: [{ title: 'Ajout├⌐', items: ['Feature 1.4'] }] },
    ];

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => entries,
    }));

    const originalLocation = window.location;
    const mockLocation = { ...originalLocation, search: '', href: 'http://localhost/nouveautes/' };
    Object.defineProperty(window, 'location', { value: mockLocation, configurable: true, writable: true });

    try {
      render(<ChangelogPanel />);
      await waitFor(() => {
        expect(screen.getByText('Version 1.5.0')).toBeTruthy();
      });

      expect(screen.queryByRole('button', { name: 'Compris' })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Fermer' })).toBeNull();
      expect(document.querySelector('.cl-backdrop')).toBeNull();
      const region = screen.getByRole('region', { name: 'Journal des modifications' });
      expect(region.getAttribute('aria-modal')).toBeNull();
      expect(region.className).toContain('cl-dialog--inline');
    } finally {
      Object.defineProperty(window, 'location', { value: originalLocation, configurable: true, writable: true });
    }
  });
});


describe('NouveautesPage', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('renders return link and page heading in normal flow', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => SAMPLE_ENTRIES,
    }));

    const originalLocation = window.location;
    const mockLocation = { ...originalLocation, search: '', href: 'http://localhost/nouveautes/' };
    Object.defineProperty(window, 'location', { value: mockLocation, configurable: true, writable: true });

    try {
      render(<NouveautesPage />);
      await waitFor(() => {
        expect(screen.getByText('Version 1.4.0')).toBeTruthy();
      });

      expect(screen.getByRole('heading', { level: 1, name: 'Nouveautés' })).toBeTruthy();
      expect(screen.getByRole('link', { name: '← Retour aux emplois du temps' }).getAttribute('href')).toBe('/');
      expect(screen.getByRole('region', { name: 'Journal des modifications' }).className).toContain('cl-dialog--inline');
    } finally {
      Object.defineProperty(window, 'location', { value: originalLocation, configurable: true, writable: true });
    }
  });
});

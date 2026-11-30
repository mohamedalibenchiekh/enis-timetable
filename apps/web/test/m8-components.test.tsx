import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GlobalConflictsPanel } from '../components/GlobalConflictsPanel';
import { ProgramEditorGrid } from '../components/ProgramEditorGrid';
import { ProgramsPanel } from '../components/ProgramsPanel';
import { Conflict, ProgramAnalysis, SavedProgram } from '../lib/api';

const response = (body: unknown, status = 200) => ({ ok: status < 400, statusText: status === 200 ? 'OK' : 'Erreur', json: async () => body });

const conflicts: Conflict[] = [
  {
    id: 'c1', type: 'room_double_booked', severity: 'error', day: 0, slot: 0, resource: 'A01',
    message: 'Salle occupée simultanément', sessions: [{ id: 's1', source: 'M1-IA', title: 'Chiffre et codage', room: 'A01', canonicalRoom: 'A01', teachers: [], day: 0, slot: 0 }],
  },
  {
    id: 'c2', type: 'room_missing', severity: 'warning', day: 1, slot: 1, resource: '',
    message: 'Aucune salle affectée', sessions: [],
  },
  {
    id: 'c3', type: 'room_to_find', severity: 'info', day: 2, slot: 2, resource: 'Salle XX',
    message: 'Salle à rechercher pour Base de données', sessions: [],
  },
];

const slotFixtures = Array.from({ length: 6 }, (_, index) => ({
  index, label: `Créneau ${index + 1}`, rawLabel: `Créneau ${index + 1}`, base: `Créneau ${index + 1}`, dayOverrides: {}, note: '',
}));

const program: SavedProgram = {
  id: 'program-1', code: 'M1-IA', title: 'Intelligence artificielle', kind: 'Master', academicYear: '2026-2027',
  semester: 'S1', coordinator: '', formRef: '', effectiveFrom: '', footerText: '', version: 'v1.2', revision: 1,
  isCurrent: true, createdAt: '', updatedAt: '', slots: slotFixtures, confidence: 1, warnings: [], rawSnapshot: {}, source: 'docx',
  sessions: [
    {
      id: 's1', day: 0, slot: 0, slotSpan: 1, daySpan: 1, title: 'Chiffre et codage', code: 'COD', teachers: ['M. Benali'],
      teacherKeys: ['m benali'], room: 'A01', roomUnassigned: false, locationNote: '', frequency: '', tags: [], customTime: null,
      color: 'B4C6E7', note: '', rawText: 'Texte source', confidence: 1, reasons: [], source: 'docx',
    },
    {
      id: 's2', day: 1, slot: 1, slotSpan: 1, daySpan: 1, title: 'Sans salle', code: '', teachers: [], teacherKeys: [],
      room: null, roomUnassigned: true, locationNote: '', frequency: '', tags: [], customTime: null, color: null,
      note: '', rawText: 'Texte source', confidence: 1, reasons: [], source: 'docx',
    },
  ],
};

describe('M8 states in the three program panels', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn(async () => response([])));
  });

  it('labels conflict severity with text and semantic surfaces instead of colour alone', () => {
    const { container } = render(
      <GlobalConflictsPanel conflicts={conflicts} programs={[program]} onRefresh={() => undefined} />,
    );

    const errorBadge = screen.getByText('Erreur', { exact: true });
    const warningBadge = screen.getByText('Attention', { exact: true });
    const infoBadge = screen.getByText('Info', { exact: true });
    expect(errorBadge.closest('.tag')?.className).toContain('surface-danger');
    expect(errorBadge.querySelector('.status-icon--error')).not.toBeNull();
    expect(warningBadge.closest('.tag')?.className).toContain('surface-warning');
    expect(warningBadge.querySelector('.status-icon--warning')).not.toBeNull();
    expect(infoBadge.closest('.tag')?.className).toContain('surface-info');
    expect(infoBadge.querySelector('.status-icon--info')).not.toBeNull();
    expect(container.querySelectorAll('.conflict-summary.surface-danger')).toHaveLength(1);
    expect(container.querySelectorAll('.conflict-summary.surface-warning')).toHaveLength(1);
    expect(container.querySelectorAll('.conflict-summary.surface-info')).toHaveLength(1);
    expect(container.querySelectorAll('.conflict-item.surface-danger')).toHaveLength(1);
    expect(container.querySelectorAll('.conflict-item.surface-warning')).toHaveLength(1);
    expect(container.querySelectorAll('.conflict-item.surface-info')).toHaveLength(1);
    expect(container.querySelector('.conflict-empty')).toBeNull();
  });

  it('shows a text-labelled success surface when no conflict matches', () => {
    const { container } = render(<GlobalConflictsPanel conflicts={[]} programs={[program]} />);
    const empty = container.querySelector('.conflict-empty');
    expect(empty?.className).toContain('surface-success');
    expect(empty?.textContent).toContain('Aucun conflit correspondant');
    expect(empty?.querySelector('.status-icon--success')).not.toBeNull();
  });

  it('keeps imported cell colours and gives their text an automatic readable token', async () => {
    const { container } = render(
      <ProgramEditorGrid program={program} conflicts={conflicts} timetables={[]} onProgramUpdated={() => undefined} />,
    );

    const imported = screen.getByRole('button', { name: /Chiffre et codage/u });
    expect(imported.className).toContain('grid-session');
    expect((imported as HTMLElement).style.background).toBe('rgb(180, 198, 231)');
    expect((imported as HTMLElement).style.color).toBe('var(--cell-ink-light)');
    expect(imported.className).toContain('grid-session--conflict');
    expect(imported.querySelector('.status-icon--error')).not.toBeNull();

    const unassigned = container.querySelector('.grid-session-room--warning');
    expect(unassigned?.textContent).toContain('Salle à rechercher');
    expect(unassigned?.querySelector('.status-icon--warning')).not.toBeNull();

    await waitFor(() => expect(container.querySelectorAll('td[tabindex]')).toHaveLength(36));
  });

  it('moves keyboard focus to the next cell without relying on colour', async () => {
    const { container } = render(
      <ProgramEditorGrid program={program} conflicts={[]} timetables={[]} onProgramUpdated={() => undefined} />,
    );
    const cells = container.querySelectorAll<HTMLTableCellElement>('td[tabindex]');
    cells[0].focus();
    fireEvent.keyDown(cells[0], { key: 'ArrowRight' });
    expect(document.activeElement).toBe(cells[1]);
    expect(cells[1].getAttribute('aria-label')).toContain('Mardi');
  });

  it('renders analysis warnings with an icon and the warning surface class', async () => {
    const analysis: ProgramAnalysis = {
      ...program,
      warnings: ['Dates différentes détectées entre les fichiers'],
    };
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/programs/analyze') return response([analysis]);
      return response([]);
    }));
    const { container } = render(<ProgramsPanel />);
    const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
    fireEvent.change(input, { target: { files: [new File(['docx'], 'master.docx')] } });
    fireEvent.click(screen.getByRole('button', { name: 'Analyser les fichiers' }));
    const warningText = await screen.findByText('Dates différentes détectées entre les fichiers');
    expect(warningText.closest('li')?.querySelector('.status-icon--warning')).not.toBeNull();
    expect(container.querySelector('ul.warning-list')).not.toBeNull();
  });

  it('marks unassigned review rooms with a warning icon and keeps review actions readable', async () => {
    const analysis: ProgramAnalysis = {
      ...program,
      warnings: [],
      sessions: [
        { ...program.sessions[0], teachers: ['M. Benali'], room: 'A01', color: '2F5597' },
        { ...program.sessions[1], roomUnassigned: true, color: 'FFE699' },
        { ...program.sessions[0], day: 2, slot: 2, title: 'Algorithmique', teachers: ['Mme Slim'], room: 'B02', color: 'FFE699' },
      ],
    };
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/programs/analyze') return response([analysis]);
      return response([]);
    }));
    const { container } = render(<ProgramsPanel />);
    const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
    fireEvent.change(input, { target: { files: [new File(['docx'], 'master.docx')] } });
    fireEvent.click(screen.getByRole('button', { name: 'Analyser les fichiers' }));

    const roomBadge = await screen.findByText('Salle à rechercher', { exact: true });
    expect(roomBadge.closest('.tag')?.className).toContain('surface-warning');
    expect(roomBadge.querySelector('.status-icon--warning')).not.toBeNull();

    const confirmName = screen.getAllByRole('button', { name: 'Confirmer ce nom' });
    const confirmRoom = screen.getAllByRole('button', { name: 'Confirmer cette salle' });
    const actions = [...confirmName, ...confirmRoom];
    expect(actions.length).toBeGreaterThanOrEqual(4);
    for (const action of actions) expect(action.className).toContain('review-action');
    const colors = actions.map((action) => (action as HTMLElement).style.color);
    expect(colors).toContain('var(--cell-ink-dark)');
    expect(colors).toContain('var(--cell-ink-light)');
  });
});

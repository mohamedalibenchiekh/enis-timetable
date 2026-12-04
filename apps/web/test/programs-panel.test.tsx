import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ProgramsPanel } from '../components/ProgramsPanel';
import { ProgramAnalysis, Timetable } from '../lib/api';

const slots = Array.from({ length: 6 }, (_, index) => ({ raw: `Slot ${index}`, base: `${8 + index}:00-${9 + index}:00`, overrides: {}, note: '' }));
const timetable = (id: string, name: string, count: number): Timetable => ({
  id, name, institution: 'ENISo', comment: '', generatedAt: '', days: ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'],
  slots: slots.slice(0, count), rooms: [], files: [], createdAt: '2026-01-01',
});
const session = (id: string, slot: number) => ({
  id, day: 0, slot, slotSpan: 1, daySpan: 1, title: `Matière ${slot}`, code: 'MAT', teachers: ['Enseignant test'], teacherKeys: ['enseignant test'],
  room: 'A01', roomUnassigned: false, locationNote: '', frequency: '', tags: ['TD'], customTime: null, color: null,
  note: '', rawText: 'Texte source', confidence: 1, reasons: [], source: 'docx' as const,
});
const analysis: ProgramAnalysis = {
  code: 'M1-IA', title: 'Intelligence artificielle', kind: 'Master', academicYear: '2026-2027', semester: 'S1',
  coordinator: '', formRef: '', effectiveFrom: '', footerText: '', version: 'v1.2',
  slots: slots.map((slot, index) => ({ index, label: slot.base, rawLabel: slot.raw, base: slot.base, dayOverrides: {}, note: '' })),
  sessions: [session('one', 0), session('two', 1)], warnings: ['Conflit de salle : A01 · Matière 0 · 1/1'], confidence: 1,
  rawSnapshot: { conflicts: [{ day: 0, slot: 0, type: 'room', resource: 'A01', title: 'Matière 0' }] }, source: 'docx',
};
const response = (body: unknown, status = 200) => ({ ok: status < 400, statusText: status === 200 ? 'OK' : 'Internal Server Error', json: async () => body });

function installApi() {
  let savedPayload: { program: ProgramAnalysis; mode: string } | undefined;
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url === '/api/settings/masters-form' && init?.method === 'PUT') return response(JSON.parse(String(init.body)));
    if (url === '/api/settings/masters-form') return response({ institution: 'ENISo', academicYear: '2026-2027', formDate: '', headerTitle: 'Emploi du Temps', emptyMarker: '---', roomColor: 'FF0000', footerFormat: 'legacy' });
    if (url === '/api/timetables') return response([timetable('five', 'Emploi cinq créneaux', 5), timetable('six', 'Emploi six créneaux', 6)]);
    if (url === '/api/programs' && init?.method === 'POST') {
      savedPayload = JSON.parse(String(init.body)) as { program: ProgramAnalysis; mode: string };
      return response({ ...savedPayload.program, id: 'saved-id', revision: 1, isCurrent: true, createdAt: '', updatedAt: '' });
    }
    if (url === '/api/programs/aliases' && init?.method === 'POST') return response({ ok: true });
    if (url === '/api/programs/analyze') return response([analysis]);
    if (url === '/api/programs') return response([]);
    throw new Error(`Unexpected request: ${init?.method ?? 'GET'} ${url}`);
  });
  vi.stubGlobal('fetch', fetchMock);
  return { fetchMock, getSavedPayload: () => savedPayload };
}

describe('ProgramsPanel', () => {
  beforeEach(() => installApi());

  it('limits reference timetables to six slots and accepts file drops and Space activation', async () => {
    const { container } = render(<ProgramsPanel />);
    const select = await screen.findByLabelText('Référence des créneaux');
    expect(screen.queryByRole('option', { name: 'Emploi cinq créneaux' })).toBeNull();
    expect(screen.getByRole('option', { name: 'Emploi six créneaux' })).not.toBeNull();

    const zone = screen.getByRole('button', { name: /Glissez les emplois du temps ici/ });
    const file = new File(['docx'], 'master.docx');
    fireEvent.drop(zone, { dataTransfer: { files: [file] } });
    fireEvent.drop(zone, { dataTransfer: { files: [new File(['docx'], 'master.docx')] } });
    expect((await screen.findAllByText('master.docx'))).toHaveLength(2);
    fireEvent.click(screen.getAllByRole('button', { name: 'retirer' })[0]);
    expect(screen.getAllByText('master.docx')).toHaveLength(1);

    const fileInput = container.querySelector<HTMLInputElement>('input[type="file"]');
    expect(fileInput).not.toBeNull();
    const click = vi.spyOn(fileInput!, 'click');
    fireEvent.keyDown(zone, { key: ' ' });
    expect(click).toHaveBeenCalledOnce();
    expect(select).not.toBeNull();
  });

  it('lists rejected mastère files with the supported formats', async () => {
    const { container } = render(<ProgramsPanel />);
    await screen.findByLabelText('Référence des créneaux');
    const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
    fireEvent.drop(screen.getByRole('button', { name: /Glissez les emplois du temps ici/ }), {
      dataTransfer: { files: [new File(['bad'], 'notes.txt'), new File(['ok'], 'master.pdf')] },
    });
    expect(screen.getByText(/Fichiers refusés — formats acceptés : DOCX/)).toBeTruthy();
    expect(screen.getByText('notes.txt')).toBeTruthy();
    expect(screen.getByText('master.pdf')).toBeTruthy();
    expect(input.accept).toBe('.docx,.pdf');
  });

  it('clears rejected filenames when starting another programme import', async () => {
    render(<ProgramsPanel />);
    const drop = await screen.findByRole('button', { name: /Glissez les emplois du temps ici/ });
    fireEvent.drop(drop, {
      dataTransfer: {
        files: [
          new File(['docx'], 'master.docx'),
          new File(['bad'], 'rejected.txt'),
        ],
      },
    });
    expect(screen.getByText('rejected.txt')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Analyser les fichiers' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Enregistrer le programme' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Importer d’autres programmes' }));
    expect(screen.queryByText('rejected.txt')).toBeNull();
    expect(screen.queryByText(/Fichiers refusés/)).toBeNull();
  });

  it('keeps comma input editable, renders shared datalists once, and invalidates conflicts after room edits', async () => {
    const { getSavedPayload } = installApi();
    render(<ProgramsPanel />);
    const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
    fireEvent.change(input, { target: { files: [new File(['docx'], 'master.docx')] } });
    fireEvent.click(screen.getByRole('button', { name: 'Analyser les fichiers' }));
    const teachers = await screen.findAllByLabelText('Enseignants');
    expect(document.querySelectorAll('datalist#teachers-0')).toHaveLength(1);
    expect(document.querySelectorAll('datalist#rooms-0')).toHaveLength(1);

    fireEvent.change(teachers[0], { target: { value: 'Jean-Pierre O’Neil, ' } });
    expect((teachers[0] as HTMLInputElement).value).toBe('Jean-Pierre O’Neil, ');
    fireEvent.blur(teachers[0]);
    fireEvent.change(screen.getAllByLabelText('Salle')[0], { target: { value: 'A02' } });
    expect(screen.getByText('Les conflits doivent être vérifiés à nouveau après modification des enseignants ou salles.')).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer le programme' }));

    await waitFor(() => expect(getSavedPayload()).toBeDefined());
    const payload = getSavedPayload()!;
    expect(payload.program.sessions[0].teachers).toEqual(['Jean-Pierre O’Neil']);
    expect(payload.program.sessions[0].teacherKeys).toEqual(['jean neil o pierre']);
    expect(payload.program.sessions[0].room).toBe('A02');
    expect(payload.program.warnings).toContain('Les conflits doivent être vérifiés à nouveau après modification des enseignants ou salles.');
    expect(payload.program.warnings).not.toContain('Conflit de salle : A01 · Matière 0 · 1/1');
    expect(payload.program.rawSnapshot).not.toHaveProperty('conflicts');
  });

  it('shows saved-program loading failures instead of treating them as an empty list', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => String(input) === '/api/programs'
      ? response({ message: 'Programmes temporarily unavailable' }, 500)
      : response([])));
    render(<ProgramsPanel />);
    expect((await screen.findByRole('alert')).textContent).toContain('Programmes temporarily unavailable');
  });

  it('confirms teacher and room aliases through the dialog and does not save on cancel', async () => {
    const { fetchMock } = installApi();
    const originalFetch = fetchMock.getMockImplementation()!;
    let failFirstAliasSave = true;
    fetchMock.mockImplementation(async (input, init) => {
      if (String(input).endsWith('/programs/aliases') && init?.method === 'POST' && failFirstAliasSave) {
        failFirstAliasSave = false;
        return response({ message: 'Alias save failed' }, 500);
      }
      return originalFetch(input, init);
    });
    render(<ProgramsPanel />);
    const fileInput = document.querySelector<HTMLInputElement>('input[type="file"]')!;
    fireEvent.change(fileInput, { target: { files: [new File(['docx'], 'master.docx')] } });
    fireEvent.click(screen.getByRole('button', { name: 'Analyser les fichiers' }));

    const teacherButton = await screen.findAllByRole('button', { name: 'Confirmer ce nom' });
    fireEvent.click(teacherButton[0]);
    const teacherName = await screen.findByRole('textbox', { name: 'Nom canonique de l’enseignant' });
    expect((teacherName as HTMLInputElement).value).toBe('Enseignant test');
    fireEvent.click(screen.getByRole('button', { name: 'Annuler' }));
    expect(fetchMock.mock.calls.some(([url, init]) => String(url).endsWith('/programs/aliases') && init?.method === 'POST')).toBe(false);

    fireEvent.click(screen.getAllByRole('button', { name: 'Confirmer ce nom' })[0]);
    const teacherEdit = await screen.findByRole('textbox', { name: 'Nom canonique de l’enseignant' });
    fireEvent.change(teacherEdit, { target: { value: 'Enseignant confirmé' } });
    fireEvent.submit(teacherEdit.closest('form')!);
    expect((await screen.findByRole('alert')).textContent).toBe('Alias save failed');
    expect((teacherEdit as HTMLInputElement).value).toBe('Enseignant confirmé');
    expect(screen.getByRole('dialog')).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(fetchMock.mock.calls.some(([url, init]) =>
      String(url).endsWith('/programs/aliases') &&
      init?.method === 'POST' &&
      String(init.body) === JSON.stringify({ kind: 'teacher', aliasName: 'Enseignant test', canonicalName: 'Enseignant confirmé' }),
    )).toBe(true));

    const roomButton = screen.getAllByRole('button', { name: 'Confirmer cette salle' })[0];
    fireEvent.click(roomButton);
    const roomName = await screen.findByRole('textbox', { name: 'Nom canonique de la salle' });
    expect((roomName as HTMLInputElement).value).toBe('A01');
    fireEvent.click(screen.getByRole('button', { name: 'Annuler' }));
    const aliasesBeforeRoomSave = fetchMock.mock.calls.filter(([url, init]) =>
      String(url).endsWith('/programs/aliases') && init?.method === 'POST',
    ).length;
    expect(aliasesBeforeRoomSave).toBe(2);

    fireEvent.click(screen.getAllByRole('button', { name: 'Confirmer cette salle' })[0]);
    const roomEdit = await screen.findByRole('textbox', { name: 'Nom canonique de la salle' });
    fireEvent.change(roomEdit, { target: { value: 'A 0-1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(fetchMock.mock.calls.filter(([url, init]) =>
      String(url).endsWith('/programs/aliases') && init?.method === 'POST',
    )).toHaveLength(3));
    expect(fetchMock.mock.calls.some(([url, init]) =>
      String(url).endsWith('/programs/aliases') &&
      init?.method === 'POST' &&
      String(init.body) === JSON.stringify({ kind: 'room', aliasName: 'A01', canonicalName: 'A 0-1' }),
    )).toBe(true);
  });

  it('retries a failed form-settings load and disables edits while saving', async () => {
    const settings = { institution: 'ENISo', academicYear: '2026-2027', formDate: '', headerTitle: 'Emploi du Temps', emptyMarker: '---', roomColor: 'FF0000', footerFormat: 'legacy' };
    const savedProgram = { ...analysis, id: 'program-1', revision: 1, isCurrent: true, createdAt: '', updatedAt: '' };
    let settingsGets = 0;
    let releaseSave: (() => void) | undefined;
    let saveStarted = false;
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/settings/masters-form' && init?.method === 'PUT') {
        saveStarted = true;
        return await new Promise<ReturnType<typeof response>>((resolve) => { releaseSave = () => resolve(response(settings)); });
      }
      if (url === '/api/settings/masters-form') {
        settingsGets++;
        return settingsGets === 1 ? response({ message: 'temporary settings failure' }, 500) : response(settings);
      }
      if (url === '/api/programs') return response([savedProgram]);
      if (url === '/api/timetables' || url === '/api/conflicts') return response([]);
      throw new Error(`Unexpected request: ${init?.method ?? 'GET'} ${url}`);
    }));

    render(<ProgramsPanel />);
    fireEvent.click(await screen.findByRole('button', { name: /Éditeur de programme/ }));
    expect(await screen.findByText(/Impossible de charger le modèle du formulaire/)).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
    const saveButton = screen.getByRole('button', { name: 'Enregistrer le modèle' });
    await waitFor(() => expect((saveButton as HTMLButtonElement).disabled).toBe(false));

    fireEvent.click(saveButton);
    await waitFor(() => expect(saveStarted).toBe(true));
    expect((screen.getByLabelText('Établissement') as HTMLInputElement).disabled).toBe(true);
    releaseSave?.();
    await waitFor(() => expect(screen.getByText(/Modèle enregistré/)).not.toBeNull());
  });
});

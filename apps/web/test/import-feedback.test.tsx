import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ImportPanel } from '../components/ImportPanel';
import { ImportReport, Timetable } from '../lib/api';

const response = (body: unknown, ok = true) => ({ ok, statusText: ok ? 'OK' : 'Erreur', json: async () => body });

const okReport: ImportReport = {
  canImport: true,
  hasErrors: false,
  hasWarnings: true,
  files: [{
    fileName: 'FET_rooms_test.html',
    origin: 'html',
    kind: 'rooms',
    detectedKind: 'rooms',
    confidence: 1,
    sessionsCount: 12,
    ownersCount: 4,
    warnings: ['Salle sans enseignant'],
    errors: [],
    issues: [],
  }],
  dateMismatch: { isMismatch: false, dates: [], details: [] },
  crossCheck: { hasRooms: true, hasTeachers: true, hasGroups: false, roomsSessions: 12, teachersSessions: 12, groupsSessions: 0, discrepancies: ['Une salle manquante'] },
  summary: { totalSessions: 12, distinctRooms: 4, distinctTeachers: 3, distinctGroups: 2, originKind: 'html' },
};

const blockedReport: ImportReport = {
  ...okReport,
  canImport: false,
  hasErrors: true,
  blockingMessage: 'Deux fichiers sont incompatibles.',
};

function mockFetch(options: {
  report?: ImportReport;
  versions?: unknown[] | null;
  upload?: () => Promise<unknown>;
  analyze?: () => Promise<unknown>;
} = {}) {
  const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    if (url.includes('/api/timetables/analyze')) return response(options.analyze ? await options.analyze() : options.report ?? okReport);
    if (url === '/api/timetables' && init?.method === 'POST') return response(options.upload ? await options.upload() : { id: 't1' });
    if (url === '/api/timetables') {
      if (options.versions === null) return response({ message: 'Indisponible' }, false);
      return response(options.versions ?? []);
    }
    return response([]);
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function addFile(file: File = new File(['<html/>'], 'FET_rooms_test.html', { type: 'text/html' })) {
  fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [file] } });
}

async function showReport(report: ImportReport = okReport) {
  mockFetch({ report });
  render(<ImportPanel onDone={vi.fn()} />);
  addFile();
  fireEvent.click(screen.getByRole('button', { name: /Analyser les fichiers/ }));
  await screen.findByRole('heading', { name: /Rapport d.analyse avant importation/ });
}

function axeStyleChecks(container: HTMLElement) {
  const ids = Array.from(container.querySelectorAll('[id]')).map((el) => el.id);
  expect(new Set(ids).size, 'duplicate ids').toBe(ids.length);
  for (const input of container.querySelectorAll('input:not([type="hidden"]):not([type="file"])')) {
    const label = document.querySelector(`label[for="${input.id}"]`) ?? input.closest('label');
    expect(label, `input without label: ${input.outerHTML}`).not.toBeNull();
  }
  for (const button of container.querySelectorAll('button')) {
    expect(button.textContent?.trim() || button.getAttribute('aria-label'), 'button without accessible name').toBeTruthy();
  }
  for (const el of container.querySelectorAll('[aria-describedby]')) {
    for (const id of (el.getAttribute('aria-describedby') ?? '').split(/\s+/)) {
      expect(document.getElementById(id), `missing describedby target ${id}`).not.toBeNull();
    }
  }
}

async function tabUntil(predicate: () => boolean, max = 20) {
  for (let i = 0; i < max; i += 1) {
    if (predicate()) return true;
    await userEvent.tab();
  }
  return predicate();
}

describe('H5 — accessible name field', () => {
  it('has a visible label and links the example as help text', async () => {
    mockFetch();
    const view = render(<ImportPanel onDone={vi.fn()} />);
    const input = await screen.findByLabelText('Nom (facultatif)');
    expect(input.id).toBe('import-name');
    expect(input.getAttribute('placeholder')).not.toContain('Nom');
    const help = document.getElementById(input.getAttribute('aria-describedby') ?? '');
    expect(help?.textContent).toContain('S1 2026-2027');
    expect(input.getAttribute('name')).toBe('name');
    axeStyleChecks(view.container);
  });

  it('keeps the example visible while the user types', async () => {
    mockFetch();
    render(<ImportPanel onDone={vi.fn()} />);
    const input = await screen.findByLabelText('Nom (facultatif)');
    fireEvent.change(input, { target: { value: 'S1 2026-2027' } });
    expect((screen.getByText(/S1 2026-2027/) as HTMLElement).hidden).toBe(false);
  });
});

describe('M3 — asynchronous feedback', () => {
  it('announces progress and analysis success in a polite status region', async () => {
    let finish!: (value: unknown) => void;
    const pending = new Promise((resolve) => { finish = resolve; });
    const fetchMock = mockFetch({ analyze: () => pending });
    render(<ImportPanel onDone={vi.fn()} />);
    addFile();

    const status = screen.getByRole('status');
    expect(status.getAttribute('aria-live')).toBe('polite');
    expect(status.getAttribute('aria-atomic')).toBe('true');
    expect(status.textContent?.trim()).not.toBe('');

    fireEvent.click(screen.getByRole('button', { name: /Analyser les fichiers/ }));
    expect(status.textContent).toContain('Analyse en cours…');
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());

    finish(okReport);
    await waitFor(() => expect(status.textContent).toContain('Analyse terminée'));
    expect(status.isConnected).toBe(true);
  });

  it('uses an alert region for blocking errors and keeps its space reserved', async () => {
    mockFetch({ versions: null });
    render(<ImportPanel onDone={vi.fn()} />);
    const alertSlot = screen.getByRole('alert');
    expect(alertSlot.getAttribute('aria-live')).toBe('assertive');
    expect(alertSlot.getAttribute('style')).toContain('min-height');
    await waitFor(() => expect(alertSlot.textContent).toContain('Impossible de charger les versions'));
  });

  it('announces an import failure without losing the entered values', async () => {
    mockFetch({ upload: async () => { throw new Error('Import refusé'); } });
    render(<ImportPanel onDone={vi.fn()} />);
    const input = await screen.findByLabelText('Nom (facultatif)');
    fireEvent.change(input, { target: { value: 'S1 2026-2027' } });
    addFile();
    fireEvent.click(screen.getByRole('button', { name: 'Importer' }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Import refusé'));
    expect((input as HTMLInputElement).value).toBe('S1 2026-2027');
  });

  it('lists rejected formats and lets the user remove a failed file from the report', async () => {
    const failedReport: ImportReport = {
      ...okReport,
      canImport: false,
      hasErrors: true,
      blockingMessage: 'Erreur fichier invalide',
      files: [
        { fileName: 'broken.html', origin: 'html', sessionsCount: 0, ownersCount: 0, warnings: [], errors: ['Fichier non FET'], issues: [] },
        { fileName: 'good_rooms.html', origin: 'html', kind: 'rooms', sessionsCount: 1, ownersCount: 1, warnings: [], errors: [], issues: [] },
      ],
    };
    const fetchMock = mockFetch({ report: failedReport });
    render(<ImportPanel onDone={vi.fn()} />);
    fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [new File(['bad'], 'broken.html'), new File(['good'], 'good_rooms.html')] } });
    fireEvent.click(screen.getByRole('button', { name: /Analyser les fichiers/ }));
    await screen.findByRole('heading', { name: /Rapport d.analyse avant importation/ });
    fireEvent.click(screen.getAllByRole('button', { name: 'retirer' })[0]);
    expect(screen.queryByRole('heading', { name: /Rapport d.analyse/ })).toBeNull();
    const analyze = screen.getByRole('button', { name: /Analyser les fichiers/ });
    expect((analyze as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(analyze);
    await screen.findByRole('heading', { name: /Rapport d.analyse avant importation/ });
    const analysisRequests = fetchMock.mock.calls.filter(([url, init]) =>
      String(url).includes('/api/timetables/analyze') && init?.method === 'POST',
    );
    const remainingFiles = (analysisRequests[1][1]?.body as FormData).getAll('files') as File[];
    expect(remainingFiles.map((file) => file.name)).toEqual(['good_rooms.html']);

    const { unmount } = render(<ImportPanel onDone={vi.fn()} />);
    fireEvent.drop(document.querySelector('.drop')!, {
      dataTransfer: {
        files: [
          new File(['<html/>'], 'accepted_rooms.html', { type: 'text/html' }),
          new File(['not allowed'], 'notes.txt'),
        ],
      },
    });
    expect(screen.getByText(/Fichiers refusés/)).toBeTruthy();
    expect(screen.getByText('notes.txt')).toBeTruthy();
    expect(screen.getByText(/HTML FET \(\.html, \.htm\), CSV FET \(\.csv\), PDF FET \(\.pdf\)/)).toBeTruthy();
    expect(screen.getByText('accepted_rooms.html')).toBeTruthy();
    expect((screen.getByRole('button', { name: /Analyser les fichiers/ }) as HTMLButtonElement).disabled).toBe(false);
    unmount();
  });

  it('announces a blocking report as an alert', async () => {
    mockFetch({ report: blockedReport });
    render(<ImportPanel onDone={vi.fn()} />);
    addFile();
    fireEvent.click(screen.getByRole('button', { name: /Analyser les fichiers/ }));
    await screen.findByRole('heading', { name: /Rapport d.analyse avant importation/ });
    const blocking = screen.getByText('Import impossible').closest('[role="alert"]');
    expect(blocking?.textContent).toContain('Deux fichiers sont incompatibles.');
  });
});

describe('H2 and M7 — report semantics', () => {
  it('uses token classes with icons and text instead of ghost colour classes', async () => {
    await showReport({
      ...okReport,
      files: [{ ...okReport.files[0], errors: ['Salle introuvable'] }],
    });
    expect(document.querySelector('.text-amber-700, .text-red-700')).toBeNull();
    const warnings = document.querySelectorAll('.text-warning');
    const dangers = document.querySelectorAll('.text-danger');
    expect(warnings.length).toBeGreaterThan(0);
    expect(dangers.length).toBeGreaterThan(0);
    for (const el of [...warnings, ...dangers]) {
      expect(el.textContent?.trim()).not.toBe('');
      expect(el.querySelector('svg[aria-hidden="true"]'), `icon for ${el.textContent}`).not.toBeNull();
    }
    expect(document.querySelectorAll('.stat-tile')).toHaveLength(4);
    axeStyleChecks(document.body);
  });

  it('shows backend kind badges and never renders an unknown confidence as NaN', async () => {
    await showReport({
      ...okReport,
      files: [
        { ...okReport.files[0], origin: 'html', kind: 'rooms', confidence: undefined },
        { ...okReport.files[0], fileName: 'schedule.csv', origin: 'csv', kind: undefined, detectedKind: undefined, confidence: undefined },
        { ...okReport.files[0], fileName: 'schedule.pdf', origin: 'pdf', kind: 'teachers', detectedKind: undefined, confidence: Number.NaN },
      ],
    });
    expect(document.querySelector('.tag.rooms')).toBeTruthy();
    expect(document.querySelector('.tag.teachers')).toBeTruthy();
    expect(screen.getByText('Toutes vues')).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/NaN|confiance undefined/);
  });

  it('requires explicit confirmation before creating a duplicate copy', async () => {
    const duplicateReport = { ...okReport, duplicate: { timetableId: 'existing-id', name: 'Horaire existant' } };
    const fetchMock = mockFetch({ report: duplicateReport });
    render(<ImportPanel onDone={vi.fn()} />);
    addFile();
    fireEvent.click(screen.getByRole('button', { name: /Analyser les fichiers/ }));
    await screen.findByRole('button', { name: 'Importer une copie' });
    expect(screen.getByText(/Les noms de fichiers ne sont pas comparés/)).toBeTruthy();
    expect((screen.getByRole('button', { name: /Importer avec avertissements/ }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Importer une copie' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/timetables', expect.objectContaining({ method: 'POST' })));
    const request = fetchMock.mock.calls.find(([url, init]) => String(url) === '/api/timetables' && init?.method === 'POST');
    expect(request?.[1]?.body).toBeInstanceOf(FormData);
    expect((request?.[1]?.body as FormData).get('confirmDuplicate')).toBe('true');
  });

  it('creates a new timetable instead of updating the selected timetable when copying a duplicate', async () => {
    const duplicateReport = { ...okReport, duplicate: { timetableId: 'existing-id', name: 'Horaire existant' } };
    const fetchMock = mockFetch({ report: duplicateReport });
    render(<ImportPanel
      timetable={{ id: 'existing-id', name: 'Horaire existant', institution: '', comment: '', generatedAt: '', days: [], slots: [], rooms: [], files: [], createdAt: '' }}
      onDone={vi.fn()}
    />);
    addFile();
    fireEvent.click(screen.getByRole('button', { name: /Analyser les fichiers/ }));
    await screen.findByRole('button', { name: 'Importer une copie' });
    fireEvent.click(screen.getByRole('button', { name: 'Importer une copie' }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/timetables', expect.objectContaining({ method: 'POST' })));
    const request = fetchMock.mock.calls.find(([url, init]) => String(url) === '/api/timetables' && init?.method === 'POST');
    const form = request?.[1]?.body as FormData;
    expect(form.get('timetableId')).toBeNull();
    expect(form.get('name')).toBe('Horaire existant (copie)');
    expect(form.get('confirmDuplicate')).toBe('true');
  });

  it('cancels a duplicate import without uploading it', async () => {
    const duplicateReport = { ...okReport, duplicate: { timetableId: 'existing-id', name: 'Horaire existant' } };
    const fetchMock = mockFetch({ report: duplicateReport });
    render(<ImportPanel onDone={vi.fn()} />);
    addFile();
    fireEvent.click(screen.getByRole('button', { name: /Analyser les fichiers/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Annuler' }));

    expect(fetchMock.mock.calls.some(([url, init]) => String(url) === '/api/timetables' && init?.method === 'POST')).toBe(false);
    expect(screen.queryByRole('heading', { name: /Rapport d.analyse/ })).toBeNull();
    expect((screen.getByRole('button', { name: /Analyser les fichiers/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('passes a successful import result to the parent for confirmation feedback', async () => {
    const onDone = vi.fn();
    mockFetch({ upload: async () => ({ id: 't-success', name: 'Horaire test', files: [] }) });
    render(<ImportPanel timetable={{ id: 'existing', name: 'Horaire', institution: '', comment: '', generatedAt: '', days: [], slots: [], rooms: [], files: [], createdAt: '' }} onDone={onDone} />);
    addFile();
    fireEvent.click(screen.getByRole('button', { name: /Analyser les fichiers/ }));
    await screen.findByRole('heading', { name: /Rapport d.analyse avant importation/ });
    fireEvent.click(screen.getByRole('button', { name: /Importer avec avertissements/ }));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith(expect.objectContaining({ id: 't-success' })));
  });

  it('offers a cancel action when a timetable already exists', async () => {
    mockFetch();
    const onCancel = vi.fn();
    render(<ImportPanel timetable={{ id: 'existing', name: 'Horaire', institution: '', comment: '', generatedAt: '', days: [], slots: [], rooms: [], files: [], createdAt: '' }} onDone={vi.fn()} onCancel={onCancel} />);
    fireEvent.click(screen.getByRole('button', { name: 'Annuler' }));
    expect(onCancel).toHaveBeenCalledOnce();
  });

  it('offers a cancel action for the first import before any versions are listed', () => {
    mockFetch({ versions: [] });
    const onCancel = vi.fn();
    render(<ImportPanel onDone={vi.fn()} onCancel={onCancel} />);
    fireEvent.click(screen.getByRole('button', { name: 'Annuler' }));
    expect(onCancel).toHaveBeenCalledOnce();
  });

  it('confirms date mismatches by re-analyzing and sends the confirmation on import', async () => {
    const mismatchReport: ImportReport = {
      ...okReport,
      canImport: false,
      hasErrors: true,
      dateMismatch: { isMismatch: true, dates: ['2026-11-01', '2026-11-02'], details: ['Dates distinctes'] },
    };
    const confirmedReport: ImportReport = { ...mismatchReport, canImport: true, hasErrors: false };
    let uploadBody: FormData | undefined;
    const analyses: FormData[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/api/timetables/analyze')) {
        const body = init?.body as FormData;
        analyses.push(body);
        return response(body.get('confirmDateMismatch') === 'true' ? confirmedReport : mismatchReport);
      }
      if (url === '/api/timetables' && init?.method === 'POST') {
        uploadBody = init.body as FormData;
        return response({ id: 't1', name: 'Importé' });
      }
      if (url === '/api/timetables') return response([]);
      return response([]);
    }));

    render(<ImportPanel onDone={vi.fn()} />);
    addFile();
    const importButton = screen.getByRole('button', { name: 'Importer' }) as HTMLButtonElement;
    await waitFor(() => expect(importButton.disabled).toBe(false));
    fireEvent.click(importButton);
    const checkbox = await screen.findByRole('checkbox', { name: /Ils correspondent à la même version/ });
    fireEvent.click(checkbox);
    await waitFor(() => expect(analyses).toHaveLength(2));
    await waitFor(() => expect((screen.getByRole('button', { name: /Importer avec avertissements/ }) as HTMLButtonElement).disabled).toBe(false));
    expect(analyses[1].get('confirmDateMismatch')).toBe('true');

    fireEvent.click(screen.getByRole('button', { name: /Importer avec avertissements/ }));
    await waitFor(() => expect(uploadBody?.get('confirmDateMismatch')).toBe('true'));
  });

  it('keeps new-import metadata controls disabled while preflight analysis is pending', async () => {
    let finishAnalysis!: (report: ImportReport) => void;
    let uploadBody: FormData | undefined;
    const pending = new Promise<ImportReport>((resolve) => { finishAnalysis = resolve; });
    const version: Timetable = {
      id: 'previous-version', name: 'Version précédente', institution: '', comment: '', generatedAt: '',
      days: [], slots: [], rooms: [], files: [], createdAt: '',
    };
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/api/timetables/analyze')) return response(await pending);
      if (url === '/api/timetables' && init?.method === 'POST') {
        uploadBody = init.body as FormData;
        return response({ id: 't1', name: 'S1' });
      }
      if (url === '/api/timetables') return response([version]);
      return response([]);
    }));

    render(<ImportPanel onDone={vi.fn()} />);
    const nameInput = await screen.findByLabelText('Nom (facultatif)');
    fireEvent.change(nameInput, { target: { value: 'S1' } });
    await screen.findByRole('option', { name: /Version précédente/ });
    fireEvent.change(screen.getByRole('combobox'), { target: { value: version.id } });
    addFile();
    fireEvent.click(screen.getByRole('button', { name: 'Importer' }));

    await waitFor(() => expect((nameInput as HTMLInputElement).disabled).toBe(true));
    const versionSelect = screen.getByRole('combobox') as HTMLSelectElement;
    expect(versionSelect.disabled).toBe(true);
    finishAnalysis(okReport);
    await waitFor(() => expect(uploadBody).toBeDefined());
    expect(uploadBody?.get('name')).toBe('S1');
    expect(uploadBody?.get('previousTimetableId')).toBe(version.id);
  });

  it('keeps the date mismatch warning readable with an icon and a text label', async () => {
    await showReport({
      ...okReport,
      dateMismatch: { isMismatch: true, dates: ['2026-11-01', '2026-11-02'], details: ['Deux dates'] },
    });
    const heading = screen.getByRole('heading', { name: /Dates différentes détectées/ });
    expect(heading.className).toContain('text-warning');
    expect(heading.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    const checkbox = screen.getByRole('checkbox', { name: /Ils correspondent à la même version/ });
    expect(checkbox).not.toBeNull();
  });
});

describe('keyboard-only pass', () => {
  it('reaches the name field, analyzes with Enter, toggles with Space and keeps focus on Escape', async () => {
    const user = userEvent.setup();
    mockFetch({
      report: {
        ...okReport,
        dateMismatch: { isMismatch: true, dates: ['2026-11-01', '2026-11-02'], details: [] },
      },
    });
    render(<ImportPanel onDone={vi.fn()} />);
    const input = await screen.findByLabelText('Nom (facultatif)');
    expect(await tabUntil(() => document.activeElement === input)).toBe(true);
    await user.keyboard('S1 2026-2027');
    expect((input as HTMLInputElement).value).toBe('S1 2026-2027');

    await user.tab({ shift: true });
    const drop = document.querySelector('.drop');
    expect(drop?.getAttribute('role')).toBe('button');
    const click = vi.spyOn(document.querySelector('input[type="file"]') as HTMLInputElement, 'click');
    await user.keyboard('{Enter}');
    expect(click).toHaveBeenCalled();
    await user.keyboard(' ');
    expect(click).toHaveBeenCalledTimes(2);

    const analyze = screen.getByRole('button', { name: /Analyser les fichiers/ });
    expect((analyze as HTMLButtonElement).disabled).toBe(true);
    addFile();
    expect((analyze as HTMLButtonElement).disabled).toBe(false);
    expect(await tabUntil(() => document.activeElement === analyze)).toBe(true);
    await user.keyboard('{Enter}');
    await screen.findByRole('heading', { name: /Rapport d.analyse avant importation/ });

    const checkbox = await screen.findByRole('checkbox', { name: /Ils correspondent à la même version/ });
    expect(await tabUntil(() => document.activeElement === checkbox)).toBe(true);
    await user.keyboard(' ');
    expect((checkbox as HTMLInputElement).checked).toBe(true);
    await user.keyboard('{Escape}');
    expect(document.activeElement).toBe(checkbox);
  });
});

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NamesPanel } from '../components/NamesPanel';
import { NameEntry, NameList } from '../lib/api';

const teacherRows: NameEntry[] = [
  { key: 'prof benali', sourceName: 'Prof Benali', autoName: 'Prof Benali', displayName: 'B. Benali', sessions: 2 },
  { key: 'prof dupont', sourceName: 'Prof Dupont', autoName: 'Prof Dupont', displayName: null, sessions: 3 },
];
const roomRows: NameEntry[] = [
  { key: 'a01', sourceName: 'A01', autoName: 'A 0-1', displayName: null, sessions: 4, bloc: 'BLOC A' },
];
const list = (items: NameEntry[]): NameList => ({ items, unused: [] });

function installNamesApi() {
  const state = { teachers: list(teacherRows), rooms: list(roomRows) };
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    if (method === 'GET' && url.includes('/names/teachers?')) return response(state.teachers);
    if (method === 'GET' && url.includes('/names/rooms?')) return response(state.rooms);
    if (method === 'GET' && url.endsWith('/programs/aliases')) return response({
      teachers: [{ id: 1, aliasKey: 'alias source test', aliasName: 'Alias source test', canonicalName: 'Enseignant canonique test', seeded: false }],
      rooms: [],
    });
    if (method === 'PUT') {
      const kind = url.endsWith('/teachers') ? 'teachers' : 'rooms';
      const body = JSON.parse(String(init?.body)) as { items: { sourceName: string; displayName: string }[] };
      state[kind] = list(state[kind].items.map((entry) => {
        const change = body.items.find((item) => item.sourceName === entry.sourceName);
        return change ? { ...entry, displayName: change.displayName || null } : entry;
      }));
      return response({ ok: true, saved: body.items.length });
    }
    if (method === 'POST' && url.includes('/names/import')) return response({ added: 1, updated: 2, ignored: 0 });
    if (method === 'POST' && url.endsWith('/programs/aliases')) return response({ ok: true });
    if (method === 'GET' && url.endsWith('/names/export')) return response({ version: 1, teachers: [], rooms: [] });
    throw new Error(`Unexpected request: ${method} ${url}`);
  });
  vi.stubGlobal('fetch', fetchMock);
  return { state, fetchMock };
}

const response = (body: unknown) => ({
  ok: true,
  statusText: 'OK',
  json: async () => body,
});

describe('NamesPanel', () => {
  beforeEach(() => installNamesApi());

  it('edits a name, shows the dirty bar, supports Escape and cancel', async () => {
    render(<NamesPanel id="fixture-id" onSaved={vi.fn()} />);
    const input = await screen.findByRole('textbox', { name: 'Affiché dans Word pour Prof Dupont' });
    fireEvent.change(input, { target: { value: 'Dupont Jean' } });
    expect(screen.getByText('1 modification')).not.toBeNull();
    fireEvent.keyDown(input, { key: 'Escape' });
    expect((input as HTMLInputElement).value).toBe('');
    fireEvent.change(input, { target: { value: 'Dupont Jean' } });
    fireEvent.click(screen.getByRole('button', { name: 'Annuler' }));
    expect((input as HTMLInputElement).value).toBe('');
    expect(screen.queryByText('1 modification')).toBeNull();
  });

  it('warns about duplicate teacher display names', async () => {
    render(<NamesPanel id="fixture-id" onSaved={vi.fn()} />);
    const input = await screen.findByRole('textbox', { name: 'Affiché dans Word pour Prof Dupont' });
    fireEvent.change(input, { target: { value: 'B. Benali' } });
    expect(screen.getByText(/deux enseignants auront le même nom affiché/)).not.toBeNull();
  });

  it('asks before leaving with unsaved name changes and cancels navigation when declined', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    try {
      render(<NamesPanel id="fixture-id" onSaved={vi.fn()} />);
      const input = await screen.findByRole('textbox', { name: 'Affiché dans Word pour Prof Dupont' });
      fireEvent.change(input, { target: { value: 'Dupont corrigé' } });
      const helpLink = screen.getByRole('link', { name: 'Aide sur les noms' });
      expect(fireEvent.click(helpLink)).toBe(false);
      expect(confirm).toHaveBeenCalledWith('Des modifications ne sont pas enregistrées. Quitter cette page sans les enregistrer ?');
      expect(helpLink.getAttribute('href')).toBe('/aide/#noms-et-libelles');
    } finally {
      confirm.mockRestore();
    }
  });

  it('searches names and moves focus to the next visible row with Enter', async () => {
    render(<NamesPanel id="fixture-id" onSaved={vi.fn()} />);
    const first = await screen.findByRole('textbox', { name: 'Affiché dans Word pour Prof Benali' });
    const next = screen.getByRole('textbox', { name: 'Affiché dans Word pour Prof Dupont' });
    fireEvent.keyDown(first, { key: 'Enter' });
    expect(document.activeElement).toBe(next);
    fireEvent.change(screen.getAllByRole('searchbox')[0], { target: { value: 'Dupont' } });
    expect(screen.queryByRole('textbox', { name: 'Affiché dans Word pour Prof Benali' })).toBeNull();
    expect(screen.getByRole('textbox', { name: 'Affiché dans Word pour Prof Dupont' })).not.toBeNull();
  });

  it('resets an override, saves changes, and filters to modified names', async () => {
    const { fetchMock } = installNamesApi();
    render(<NamesPanel id="fixture-id" onSaved={vi.fn()} />);
    await screen.findByRole('textbox', { name: 'Affiché dans Word pour Prof Benali' });
    fireEvent.click(screen.getAllByRole('checkbox', { name: 'Modifiés seulement' })[0]);
    expect(screen.queryByRole('textbox', { name: 'Affiché dans Word pour Prof Dupont' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Réinitialiser Prof Benali' }));
    expect(screen.getByText('1 modification')).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(screen.getByText('Noms enregistrés')).not.toBeNull());
    fireEvent.click(screen.getAllByRole('checkbox', { name: 'Modifiés seulement' })[0]);
    const updated = screen.getByRole('textbox', { name: 'Affiché dans Word pour Prof Benali' });
    expect((updated as HTMLInputElement).value).toBe('');
    expect(fetchMock).toHaveBeenCalledWith('/api/names/teachers', expect.objectContaining({
      method: 'PUT',
      body: JSON.stringify({ items: [{ sourceName: 'Prof Benali', displayName: '' }] }),
    }));
  });

  it('shows the import result summary', async () => {
    render(<NamesPanel id="fixture-id" onSaved={vi.fn()} />);
    await screen.findByRole('button', { name: 'Importer des noms…' });
    const file = new File(['{"version":1,"teachers":[],"rooms":[]}'], 'noms.json', { type: 'application/json' });
    fireEvent.change(screen.getByLabelText('Choisir un fichier de noms'), { target: { files: [file] } });
    await waitFor(() => expect(screen.getByText('Import terminé : 1 ajout, 2 actualisations, 0 ignorés')).not.toBeNull());
  });

  it('adds and edits aliases in the accessible dialog and leaves canceled entries unchanged', async () => {
    const { fetchMock: baseFetch } = installNamesApi();
    const aliasSaves: unknown[] = [];
    let failFirstSave = true;
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).endsWith('/programs/aliases') && init?.method === 'POST') {
        aliasSaves.push(JSON.parse(String(init.body)));
        if (failFirstSave) {
          failFirstSave = false;
          throw new Error('Alias save failed');
        }
        return response({ ok: true });
      }
      return baseFetch(input, init);
    }));
    render(<NamesPanel id="fixture-id" onSaved={vi.fn()} />);
    const add = (await screen.findAllByRole('button', { name: 'Ajouter un alias' }))[0];
    fireEvent.click(add);
    const aliasName = await screen.findByRole('textbox', { name: 'Nom tel qu’il apparaît dans le fichier' });
    fireEvent.change(aliasName, { target: { value: 'Enseignant de test' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    const canonicalName = await screen.findByRole('textbox', { name: 'Nom canonique à utiliser' });
    expect((canonicalName as HTMLInputElement).value).toBe('Enseignant de test');
    fireEvent.click(screen.getByRole('button', { name: 'Annuler' }));
    expect(aliasSaves).toHaveLength(0);

    fireEvent.click(add);
    fireEvent.change(await screen.findByRole('textbox', { name: 'Nom tel qu’il apparaît dans le fichier' }), { target: { value: 'Enseignant de test' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    fireEvent.change(await screen.findByRole('textbox', { name: 'Nom canonique à utiliser' }), { target: { value: 'Enseignant validé' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Alias save failed'));
    expect(aliasSaves).toHaveLength(1);
    expect(screen.getByRole('dialog')).not.toBeNull();
    expect((screen.getByRole('textbox', { name: 'Nom canonique à utiliser' }) as HTMLInputElement).value).toBe('Enseignant validé');
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(aliasSaves).toEqual([
      { kind: 'teacher', aliasName: 'Enseignant de test', canonicalName: 'Enseignant validé' },
      { kind: 'teacher', aliasName: 'Enseignant de test', canonicalName: 'Enseignant validé' },
    ]));
    await waitFor(() => expect(screen.getByText('Alias enregistré')).not.toBeNull());
    expect(screen.queryByRole('alert')).toBeNull();

    const modify = await screen.findByRole('button', { name: 'Modifier l’alias Alias source test' });
    fireEvent.click(modify);
    const edit = await screen.findByRole('textbox', { name: 'Nom canonique à utiliser' });
    expect((edit as HTMLInputElement).value).toBe('Enseignant canonique test');
    fireEvent.click(screen.getByRole('button', { name: 'Annuler' }));
    expect(aliasSaves).toHaveLength(2);

    fireEvent.click(modify);
    const edited = await screen.findByRole('textbox', { name: 'Nom canonique à utiliser' });
    fireEvent.change(edited, { target: { value: 'Alias corrigé' } });
    fireEvent.submit(edited.closest('form')!);
    await waitFor(() => expect(aliasSaves).toEqual([
      { kind: 'teacher', aliasName: 'Enseignant de test', canonicalName: 'Enseignant validé' },
      { kind: 'teacher', aliasName: 'Enseignant de test', canonicalName: 'Enseignant validé' },
      { kind: 'teacher', aliasName: 'Alias source test', canonicalName: 'Alias corrigé' },
    ]));
  });

  it('validates alias length and control characters before saving', async () => {
    const { fetchMock } = installNamesApi();
    render(<NamesPanel id="fixture-id" onSaved={vi.fn()} />);
    const add = (await screen.findAllByRole('button', { name: 'Ajouter un alias' }))[0];
    fireEvent.click(add);
    const aliasName = await screen.findByRole('textbox', { name: 'Nom tel qu’il apparaît dans le fichier' });
    fireEvent.change(aliasName, { target: { value: 'a'.repeat(256) } });
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    expect(screen.getByRole('alert').textContent).toBe('Le nom ne peut pas dépasser 255 caractères.');

    fireEvent.change(aliasName, { target: { value: 'Alias test' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    const canonicalName = await screen.findByRole('textbox', { name: 'Nom canonique à utiliser' });
    fireEvent.change(canonicalName, { target: { value: 'Nom\u0001invalide' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    expect(screen.getByRole('alert').textContent).toBe('Le nom ne peut pas contenir de caractères de contrôle.');
    expect(fetchMock.mock.calls.some(([url, init]) =>
      String(url).endsWith('/programs/aliases') && init?.method === 'POST',
    )).toBe(false);
  });

  it('filters by pending display names and preserves drafts when rows are hidden', async () => {
    render(<NamesPanel id="fixture-id" onSaved={vi.fn()} />);
    const input = await screen.findByRole('textbox', { name: 'Affiché dans Word pour Prof Dupont' });
    fireEvent.change(input, { target: { value: 'Dupont corrigé' } });
    fireEvent.change(screen.getAllByRole('searchbox')[0], { target: { value: 'corrigé' } });
    const filtered = screen.getByRole('textbox', { name: 'Affiché dans Word pour Prof Dupont' });
    expect((filtered as HTMLInputElement).value).toBe('Dupont corrigé');
    fireEvent.change(screen.getAllByRole('searchbox')[0], { target: { value: 'aucun résultat' } });
    expect(screen.queryByRole('textbox', { name: 'Affiché dans Word pour Prof Dupont' })).toBeNull();
    fireEvent.change(screen.getAllByRole('searchbox')[0], { target: { value: '' } });
    const restored = screen.getByRole('textbox', { name: 'Affiché dans Word pour Prof Dupont' });
    expect((restored as HTMLInputElement).value).toBe('Dupont corrigé');
  });
});

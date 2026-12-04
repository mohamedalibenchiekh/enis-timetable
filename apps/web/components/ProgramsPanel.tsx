'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, Conflict, MastersFormSettings, ProgramAnalysis, ProgramSession, SavedProgram, Timetable } from '@/lib/api';
import { ProgramEditorGrid, readableTextColor } from './ProgramEditorGrid';
import { GlobalConflictsPanel } from './GlobalConflictsPanel';
import { StatusIcon } from './StatusIcon';
import { validateProgramAliasName } from '@/lib/program-alias-validation';
import { TextPromptDialog } from './TextPromptDialog';

const DAYS = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'];
const CONFLICTS_STALE_WARNING = 'Les conflits doivent être vérifiés à nouveau après modification des enseignants ou salles.';
const listDraftKey = (program: number, session: number, field: 'teachers' | 'tags') => `${program}:${session}:${field}`;
const parseList = (value: string) => value.split(',').map((part) => part.trim()).filter(Boolean);
type AliasPrompt = { kind: 'teacher' | 'room'; aliasName: string; defaultValue: string };
const teacherKey = (name: string) =>
  [
    ...new Set(
      name
        .normalize('NFD')
        .replace(/\p{M}/gu, '')
        .toLocaleLowerCase('fr')
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .trim()
        .split(/\s+/u)
        .filter(Boolean),
    ),
  ]
    .sort()
    .join(' ');

function invalidateConflicts(program: ProgramAnalysis): ProgramAnalysis {
  if (!Object.hasOwn(program.rawSnapshot, 'conflicts')) return program;
  const rawSnapshot = { ...program.rawSnapshot };
  delete rawSnapshot.conflicts;
  return {
    ...program,
    warnings: [
      ...new Set([
        ...program.warnings.filter((warning) => !/^Conflit de (?:salle|enseignant) :/u.test(warning)),
        CONFLICTS_STALE_WARNING,
      ]),
    ],
    rawSnapshot,
  };
}

function updateSession(program: ProgramAnalysis, index: number, patch: Partial<ProgramSession>): ProgramAnalysis {
  const updated = {
    ...program,
    sessions: program.sessions.map((session, current) => (current === index ? { ...session, ...patch } : session)),
  };
  if (
    !('room' in patch || 'roomUnassigned' in patch || 'teachers' in patch || 'teacherKeys' in patch) ||
    !Object.hasOwn(program.rawSnapshot, 'conflicts')
  ) {
    return updated;
  }
  return invalidateConflicts(updated);
}

export function ProgramsPanel() {
  const input = useRef<HTMLInputElement>(null);
  const [mainTab, setMainTab] = useState<'editor' | 'conflicts' | 'import'>('import');
  const [files, setFiles] = useState<File[]>([]);
  const [rejectedFiles, setRejectedFiles] = useState<string[]>([]);
  const [analyses, setAnalyses] = useState<ProgramAnalysis[]>([]);
  const [selected, setSelected] = useState(0);
  const [programs, setPrograms] = useState<SavedProgram[] | null>(null);
  const [activeProgramId, setActiveProgramId] = useState<string | null>(null);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [timetables, setTimetables] = useState<Timetable[]>([]);
  const [referenceId, setReferenceId] = useState('');
  const [mode, setMode] = useState<'replace' | 'new-version'>('new-version');
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState<'analyse' | 'review' | 'saved'>('analyse');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [listDrafts, setListDrafts] = useState<Record<string, string>>({});
  const [conflicts, setConflicts] = useState<Conflict[]>([]);
  const [formSettings, setFormSettings] = useState<MastersFormSettings>({ institution: 'École Nationale d’Ingénieurs de Sousse', academicYear: '2026-2027', formDate: '', headerTitle: 'Emploi du Temps', emptyMarker: '---', roomColor: 'FF0000', footerFormat: 'legacy' });
  const [formSettingsLoaded, setFormSettingsLoaded] = useState(false);
  const [formSettingsLoading, setFormSettingsLoading] = useState(false);
  const [formSettingsLoadError, setFormSettingsLoadError] = useState('');
  const [formSettingsSaving, setFormSettingsSaving] = useState(false);
  const [settingsMessage, setSettingsMessage] = useState('');
  const [aliasPrompt, setAliasPrompt] = useState<AliasPrompt | null>(null);

  const current = analyses[selected];
  const existing = useMemo(
    () => programs?.some((item) => item.code === current?.code && item.isCurrent) ?? false,
    [programs, current],
  );
  const teacherNames = useMemo(
    () => [...new Set(current?.sessions.flatMap((session) => session.teachers) ?? [])],
    [current],
  );
  const roomNames = useMemo(
    () => [
      ...new Set(
        current?.sessions.map((session) => session.room).filter((room): room is string => Boolean(room)) ?? [],
      ),
    ],
    [current],
  );

  // Active program for the editor
  const activeProgram = useMemo(() => {
    if (!programs || !programs.length) return null;
    return programs.find((p) => p.id === activeProgramId) ?? programs[0];
  }, [programs, activeProgramId]);

  // Load initial data
  const loadInitial = useCallback(async () => {
    try {
      const [ttList, progList] = await Promise.all([
        api.list().catch(() => [] as Timetable[]),
        api.listPrograms(),
      ]);
      setTimetables(ttList);
      setPrograms(progList);
      if (progList.length > 0) {
        setActiveProgramId((cur) => cur ?? progList[0].id);
      }
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    loadInitial();
  }, [loadInitial]);

  const loadFormSettings = useCallback(async () => {
    setFormSettingsLoading(true);
    setFormSettingsLoadError('');
    try {
      const loaded = await api.getMastersFormSettings();
      setFormSettings((current) => ({ ...current, ...loaded }));
      setFormSettingsLoaded(true);
    } catch (e) {
      setFormSettingsLoaded(false);
      setFormSettingsLoadError(`Impossible de charger le modèle du formulaire : ${(e as Error).message}`);
    } finally {
      setFormSettingsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadFormSettings();
  }, [loadFormSettings]);

  const updateFormSetting = <K extends keyof MastersFormSettings,>(key: K, value: MastersFormSettings[K]) => {
    setFormSettings((current) => ({ ...current, [key]: value }));
    setSettingsMessage('');
  };

  const saveFormSettings = async () => {
    setSettingsMessage('');
    setError('');
    setFormSettingsSaving(true);
    try {
      const saved = await api.saveMastersFormSettings(formSettings);
      setFormSettings((current) => ({ ...current, ...saved }));
      setSettingsMessage('Modèle enregistré');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setFormSettingsSaving(false);
    }
  };

  // Load conflicts whenever referenceId or programs change
  const reloadConflicts = useCallback(async () => {
    try {
      const result = await api.getConflicts(referenceId || undefined);
      setConflicts(result);
    } catch {
      setConflicts([]);
    }
  }, [referenceId]);

  useEffect(() => {
    reloadConflicts();
  }, [reloadConflicts, programs]);

  const analyze = async () => {
    if (!files.length) return;
    setBusy(true);
    setError('');
    try {
      const selectedReference = timetables.find((item) => item.id === referenceId);
      const reference = selectedReference?.slots.length === 6 ? selectedReference.slots.map((slot) => slot.base) : undefined;
      const referenceOverrides =
        selectedReference?.slots.length === 6
          ? Object.fromEntries(selectedReference.slots.map((slot, index) => [index, slot.overrides]))
          : undefined;
      const [result, saved] = await Promise.all([
        api.analyzePrograms(files, reference, referenceId || undefined, referenceOverrides),
        api.listPrograms(),
      ]);
      setAnalyses(result);
      setListDrafts({});
      setPrograms(saved);
      setSelected(0);
      setMode('new-version');
      setStep('review');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    if (!current) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const programToSave: ProgramAnalysis = {
        ...current,
        sessions: current.sessions.map((session, index) => {
          const teachers = listDrafts[listDraftKey(selected, index, 'teachers')];
          const tags = listDrafts[listDraftKey(selected, index, 'tags')];
          return {
            ...session,
            ...(teachers === undefined
              ? {}
              : { teachers: parseList(teachers), teacherKeys: parseList(teachers).map(teacherKey) }),
            ...(tags === undefined ? {} : { tags: parseList(tags) }),
          };
        }),
      };
      const hasTeacherDraft = current.sessions.some(
        (_, index) => listDrafts[listDraftKey(selected, index, 'teachers')] !== undefined,
      );
      const saved = await api.saveProgram(hasTeacherDraft ? invalidateConflicts(programToSave) : programToSave, mode);
      setPrograms((old) => [...(old ?? []).filter((item) => item.code !== saved.code), saved]);
      setActiveProgramId(saved.id);
      setMessage(`Programme ${saved.code} enregistré (révision ${saved.revision}).`);
      setStep('saved');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const confirmAlias = async (kind: 'teacher' | 'room', aliasName: string, canonicalName: string) => {
    await api.saveProgramAlias({ kind, aliasName, canonicalName });
    setMessage('Alias enregistré pour les prochains imports.');
  };

  const commitListDraft = (field: 'teachers' | 'tags', sessionIndex: number) => {
    const key = listDraftKey(selected, sessionIndex, field);
    const draft = listDrafts[key];
    if (draft === undefined) return;
    const values = parseList(draft);
    setAnalyses((old) =>
      old.map((item, index) => {
        if (index !== selected) return item;
        return updateSession(
          item,
          sessionIndex,
          field === 'teachers'
            ? { teachers: values, teacherKeys: values.map(teacherKey) }
            : { tags: values },
        );
      }),
    );
    setListDrafts((old) => {
      const next = { ...old };
      delete next[key];
      return next;
    });
  };

  const editSaved = async (id: string) => {
    try {
      const program = await api.getProgram(id);
      setAnalyses([
        {
          ...program,
          warnings: program.warnings ?? [],
          confidence: program.confidence ?? 1,
          rawSnapshot: program.rawSnapshot ?? {},
        },
      ]);
      setListDrafts({});
      setSelected(0);
      setMode('new-version');
      setMessage('');
      setError('');
      setStep('review');
      setMainTab('import');
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const deleteSaved = async (program: SavedProgram) => {
    if (!window.confirm(`Supprimer la révision ${program.revision} du programme ${program.code} ?`)) return;
    try {
      await api.deleteProgram(program.id);
      const updated = await api.listPrograms();
      setPrograms(updated);
      if (activeProgramId === program.id) {
        setActiveProgramId(updated[0]?.id ?? null);
      }
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const handleProgramUpdated = (updated: SavedProgram) => {
    setPrograms((old) => (old ?? []).map((p) => (p.id === updated.id ? updated : p)));
    setAnalyses((old) =>
      old.map((item) => {
        if (item.code !== updated.code) return item;
        return {
          ...item,
          ...updated,
          warnings: updated.warnings ?? item.warnings ?? [],
          confidence: updated.confidence ?? item.confidence ?? 1,
          rawSnapshot: updated.rawSnapshot ?? item.rawSnapshot ?? {},
        };
      }),
    );
    reloadConflicts();
  };

  const handleSelectProgramSession = (progId: string, sessId: string) => {
    setActiveProgramId(progId);
    setActiveSessionId(sessId);
    setMainTab('editor');
  };

  const referenceTimetable = timetables.find((t) => t.id === referenceId);

  return (
    <section className="card" aria-labelledby="masters-title">
      <h2 id="masters-title">Importer un emploi du temps de mastère</h2>
      {error && <p className="status-message surface-danger" role="alert"><StatusIcon name="error" /> {error}</p>}
      {message && <p className="status-message surface-success"><StatusIcon name="success" /> {message}</p>}

      {/* Main Subtabs Navigation */}
      <div className="tabs view-tabs" role="group" aria-label="Navigation mastères">
        <button
          className={mainTab === 'import' ? 'on' : ''}
          onClick={() => setMainTab('import')}
        >
          Importer / Vérifier
        </button>
        <button
          className={mainTab === 'editor' ? 'on' : ''}
          onClick={() => {
            setMainTab('editor');
            setActiveSessionId(null);
          }}
          disabled={!programs || programs.length === 0}
        >
          Éditeur de programme {programs && programs.length > 0 ? `(${programs.length})` : ''}
        </button>
        <button
          className={mainTab === 'conflicts' ? 'on' : ''}
          onClick={() => setMainTab('conflicts')}
        >
          Conflits globaux {conflicts.length > 0 ? `(${conflicts.length})` : ''}
        </button>
      </div>

      {/* TAB 1: IMPORT & REVIEW (Preserves exact DOM elements expected by existing test suite) */}
      {mainTab === 'import' && (
        <div>
          {programs && programs.length > 0 && (
            <section className="names-section" aria-label="Programmes enregistrés">
              <h3>Programmes enregistrés</h3>
              <ul className="files">
                {programs.map((program) => (
                  <li key={program.id}>
                    <span>
                      <strong>{program.code}</strong> · {program.title} · révision {program.revision}
                    </span>
                    <button className="link" onClick={() => void editSaved(program.id)}>
                      Corriger
                    </button>
                    <button
                      className="link"
                      onClick={() => {
                        setActiveProgramId(program.id);
                        setMainTab('editor');
                      }}
                    >
                      Éditeur interactif
                    </button>
                    <button className="link danger" onClick={() => void deleteSaved(program)}>
                      Supprimer
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <div className="tabs" role="group" aria-label="Étapes d’importation">
            <button className={step === 'analyse' ? 'on' : ''} onClick={() => setStep('analyse')}>
              1. Analyse
            </button>
            <button className={step === 'review' ? 'on' : ''} disabled={!analyses.length} onClick={() => setStep('review')}>
              2. Vérification
            </button>
            <button className={step === 'saved' ? 'on' : ''} disabled={step !== 'saved'}>
              3. Enregistrer
            </button>
          </div>

          {step === 'analyse' && (
            <>
              <p className="muted">
                Sélectionnez des fichiers DOCX ou PDF. Les PDF numérisés et les fichiers de plus de 20 Mo sont refusés.
              </p>
              <div
                className="drop"
                role="button"
                tabIndex={0}
                onClick={(event) => {
                  if (event.target === event.currentTarget) input.current?.click();
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    input.current?.click();
                  }
                }}
                onDragOver={(event) => event.preventDefault()}
                onDrop={(event) => {
                  event.preventDefault();
                  const selectedFiles = Array.from(event.dataTransfer.files);
                  const dropped = selectedFiles.filter((file) => /\.(?:docx|pdf)$/iu.test(file.name));
                  const rejected = selectedFiles.filter((file) => !/\.(?:docx|pdf)$/iu.test(file.name)).map((file) => file.name);
                  if (dropped.length) setFiles((old) => [...old, ...dropped]);
                  if (rejected.length) setRejectedFiles((old) => [...old, ...rejected]);
                }}
              >
                Glissez les emplois du temps ici ou cliquez pour les choisir
                <input
                  ref={input}
                  type="file"
                  accept=".docx,.pdf"
                  multiple
                  hidden
                  onChange={(event) => {
                    const selectedFiles = Array.from(event.target.files ?? []);
                    setFiles(selectedFiles.filter((file) => /\.(?:docx|pdf)$/iu.test(file.name)));
                    setRejectedFiles(selectedFiles.filter((file) => !/\.(?:docx|pdf)$/iu.test(file.name)).map((file) => file.name));
                    event.target.value = '';
                  }}
                />
              </div>
              {rejectedFiles.length > 0 && (
                <div className="alert-box warning" role="alert">
                  <strong>Fichiers refusés — formats acceptés : DOCX (.docx) et PDF (.pdf).</strong>
                  <ul>{rejectedFiles.map((file, index) => <li key={`${file}-${index}`}>{file}</li>)}</ul>
                </div>
              )}

              <label className="field">
                <span>Référence des créneaux</span>
                <select className="text" value={referenceId} onChange={(event) => setReferenceId(event.target.value)}>
                  <option value="">Valeurs intégrées (Vendredi 14:00-15:30)</option>
                  {timetables
                    .filter((item) => item.slots.length === 6)
                    .map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                </select>
              </label>

              {files.length > 0 && (
                <ul className="files">
                  {files.map((file, index) => (
                    <li key={`${index}:${file.name}:${file.size}`}>
                      <span>{file.name}</span>
                      <button className="link" onClick={() => setFiles((old) => old.filter((_, current) => current !== index))}>
                        retirer
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <button className="primary" disabled={!files.length || busy} onClick={analyze}>
                {busy ? 'Analyse en cours…' : 'Analyser les fichiers'}
              </button>
            </>
          )}

          {step === 'review' && current && (
            <>
              {analyses.length > 1 && (
                <label className="field">
                  <span>Programme analysé</span>
                  <select className="text" value={selected} onChange={(event) => setSelected(Number(event.target.value))}>
                    {analyses.map((item, index) => (
                      <option key={`${item.code}-${index}`} value={index}>
                        {item.code} — {item.title}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <div className="info-box">
                <strong>Confiance moyenne : {Math.round(current.confidence * 100)}%</strong> · {current.sessions.length} séances ·{' '}
                {current.source.toUpperCase()}
                <br />
                Année retenue : 2026-2027
              </div>
              {current.warnings.length > 0 && (
                <ul className="warning-list surface-warning">
                  {current.warnings.map((warning, index) => (
                    <li key={index}>
                      <StatusIcon name="warning" /> <span>{warning}</span>
                    </li>
                  ))}
                </ul>
              )}
              <div className="grid2">
                {(
                  [
                    ['code', 'Code'],
                    ['title', 'Intitulé'],
                    ['kind', 'Type'],
                    ['semester', 'Semestre'],
                    ['coordinator', 'Coordinateur du mastère'],
                    ['formRef', 'Référence du formulaire'],
                    ['effectiveFrom', 'À partir de'],
                    ['footerText', 'Pied de page'],
                  ] as const
                ).map(([key, label]) => (
                  <label key={key}>
                    {label}
                    <input
                      className="text"
                      value={current[key]}
                      onChange={(event) =>
                        setAnalyses((old) =>
                          old.map((item, index) => (index === selected ? { ...item, [key]: event.target.value } : item)),
                        )
                      }
                    />
                  </label>
                ))}
              </div>
              <datalist id={`teachers-${selected}`}>{teacherNames.map((name) => <option key={name} value={name} />)}</datalist>
              <datalist id={`rooms-${selected}`}>{roomNames.map((name) => <option key={name} value={name} />)}</datalist>
              <div style={{ overflowX: 'auto', marginTop: '1rem' }}>
                <table className="grid">
                  <thead>
                    <tr>
                      <th>Créneau</th>
                      {DAYS.map((day) => (
                        <th key={day} className="dayhead">{day}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {current.slots.map((slot) => (
                      <tr key={slot.index}>
                        <th className="slothead">{slot.label}</th>
                        {DAYS.map((day, dayIndex) => {
                          const indexed = current.sessions
                            .map((session, index) => ({ session, index }))
                            .filter(({ session }) => session.day === dayIndex && session.slot === slot.index);
                          return (
                            <td key={day} className={indexed.some(({ session }) => session.confidence < 0.75) ? 'hl' : ''}>
                              {indexed.map(({ session, index }) => {
                                const actionColor = session.color ? readableTextColor(session.color) : 'var(--surface-neutral-ink)';
                                return (
                                <div
                                  key={index}
                                  className="review-session"
                                  style={{
                                    background: session.color ? `#${session.color.replace(/^#/u, '')}` : 'var(--surface-neutral)',
                                    color: actionColor,
                                  }}
                                >
                                  <div className="small muted">
                                    Texte source · {session.slotSpan} créneau(x) · {session.daySpan} jour(s)
                                  </div>
                                  <div style={{ whiteSpace: 'pre-wrap' }}>{session.rawText}</div>
                                  <label className="field">
                                    Matière
                                    <input
                                      className="text"
                                      value={session.title}
                                      onChange={(event) =>
                                        setAnalyses((old) =>
                                          old.map((item, currentIndex) =>
                                            currentIndex === selected ? updateSession(item, index, { title: event.target.value }) : item,
                                          ),
                                        )
                                      }
                                    />
                                  </label>
                                  <label className="field">
                                    Code
                                    <input
                                      className="text"
                                      value={session.code}
                                      onChange={(event) =>
                                        setAnalyses((old) =>
                                          old.map((item, currentIndex) =>
                                            currentIndex === selected ? updateSession(item, index, { code: event.target.value }) : item,
                                          ),
                                        )
                                      }
                                    />
                                  </label>
                                  <label className="field">
                                    Enseignants
                                    <input
                                      className="text"
                                      list={`teachers-${selected}`}
                                      value={listDrafts[listDraftKey(selected, index, 'teachers')] ?? session.teachers.join(', ')}
                                      onChange={(event) =>
                                        setListDrafts((old) => ({
                                          ...old,
                                          [listDraftKey(selected, index, 'teachers')]: event.target.value,
                                        }))
                                      }
                                      onBlur={() => commitListDraft('teachers', index)}
                                    />
                                  </label>
                                  <label className="field">
                                    Salle
                                    <input
                                      className="text"
                                      list={`rooms-${selected}`}
                                      value={session.room ?? ''}
                                      disabled={session.roomUnassigned}
                                      onChange={(event) =>
                                        setAnalyses((old) =>
                                          old.map((item, currentIndex) =>
                                            currentIndex === selected
                                              ? updateSession(item, index, { room: event.target.value || null, roomUnassigned: false })
                                              : item,
                                          ),
                                        )
                                      }
                                    />
                                  </label>
                                  <button
                                    className="link review-action"
                                    style={{ color: actionColor }}
                                    onClick={() =>
                                      setAnalyses((old) =>
                                        old.map((item, currentIndex) =>
                                          currentIndex === selected
                                            ? updateSession(item, index, {
                                                room: null,
                                                roomUnassigned: true,
                                                locationNote: 'salle à rechercher',
                                              })
                                            : item,
                                        ),
                                      )
                                    }
                                  >
                                    Marquer salle à rechercher
                                  </button>
                                  {session.roomUnassigned && (
                                    <>
                                      <span className="tag surface-warning"><StatusIcon name="warning" /> Salle à rechercher</span>
                                      <button
                                        className="link review-action"
                                        style={{ color: actionColor }}
                                        onClick={() =>
                                          setAnalyses((old) =>
                                            old.map((item, currentIndex) =>
                                              currentIndex === selected
                                                ? updateSession(item, index, { roomUnassigned: false, locationNote: '' })
                                                : item,
                                            ),
                                          )
                                        }
                                      >
                                        Réaffecter une salle
                                      </button>
                                    </>
                                  )}
                                  <label className="field">
                                    Fréquence
                                    <input
                                      className="text"
                                      value={session.frequency}
                                      onChange={(event) =>
                                        setAnalyses((old) =>
                                          old.map((item, currentIndex) =>
                                            currentIndex === selected ? updateSession(item, index, { frequency: event.target.value }) : item,
                                          ),
                                        )
                                      }
                                    />
                                  </label>
                                  <label className="field">
                                    Étiquettes
                                    <input
                                      className="text"
                                      value={listDrafts[listDraftKey(selected, index, 'tags')] ?? session.tags.join(', ')}
                                      onChange={(event) =>
                                        setListDrafts((old) => ({
                                          ...old,
                                          [listDraftKey(selected, index, 'tags')]: event.target.value,
                                        }))
                                      }
                                      onBlur={() => commitListDraft('tags', index)}
                                    />
                                  </label>
                                  <label className="field">
                                    Horaire personnalisé
                                    <input
                                      className="text"
                                      value={session.customTime ?? ''}
                                      onChange={(event) =>
                                        setAnalyses((old) =>
                                          old.map((item, currentIndex) =>
                                            currentIndex === selected ? updateSession(item, index, { customTime: event.target.value || null }) : item,
                                          ),
                                        )
                                      }
                                    />
                                  </label>
                                  <label className="field">
                                    Note de lieu
                                    <input
                                      className="text"
                                      value={session.locationNote}
                                      onChange={(event) =>
                                        setAnalyses((old) =>
                                          old.map((item, currentIndex) =>
                                            currentIndex === selected ? updateSession(item, index, { locationNote: event.target.value }) : item,
                                          ),
                                        )
                                      }
                                    />
                                  </label>
                                  <label className="field">
                                    Note
                                    <textarea
                                      className="text"
                                      value={session.note}
                                      onChange={(event) =>
                                        setAnalyses((old) =>
                                          old.map((item, currentIndex) =>
                                            currentIndex === selected ? updateSession(item, index, { note: event.target.value }) : item,
                                          ),
                                        )
                                      }
                                    />
                                  </label>
                                  <label className="field">
                                    Couleur de cellule
                                    <input
                                      className="text"
                                      placeholder="RVB hexadécimal"
                                      value={session.color ?? ''}
                                      onChange={(event) =>
                                        setAnalyses((old) =>
                                          old.map((item, currentIndex) =>
                                            currentIndex === selected ? updateSession(item, index, { color: event.target.value || null }) : item,
                                          ),
                                        )
                                      }
                                    />
                                  </label>
                                  {session.teachers.map((name) => (
                                    <button
                                      key={name}
                                      className="link review-action"
                                      style={{ color: actionColor }}
                                      onClick={() => setAliasPrompt({ kind: 'teacher', aliasName: name, defaultValue: name })}
                                    >
                                      Confirmer ce nom
                                    </button>
                                  ))}
                                  {session.room && (
                                    <button
                                      className="link review-action"
                                      style={{ color: actionColor }}
                                      onClick={() => setAliasPrompt({
                                        kind: 'room',
                                        aliasName: session.room ?? '',
                                        defaultValue: session.room ?? '',
                                      })}
                                    >
                                      Confirmer cette salle
                                    </button>
                                  )}
                                  {session.reasons.length > 0 && <span className="tag surface-warning"><StatusIcon name="warning" /> À vérifier : {session.reasons.join(', ')}</span>}
                                </div>
                                );
                              })}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {existing && (
                <label className="field">
                  <span>Ce code de programme existe déjà</span>
                  <select className="text" value={mode} onChange={(event) => setMode(event.target.value as 'replace' | 'new-version')}>
                    <option value="replace">Remplacer (l’ancienne version est conservée dans l’historique)</option>
                    <option value="new-version">Enregistrer comme nouvelle version</option>
                  </select>
                </label>
              )}
              <div style={{ display: 'flex', gap: '.75rem', marginTop: '1rem' }}>
                <button className="secondary" onClick={() => setStep('analyse')}>
                  Modifier les fichiers
                </button>
                <button className="primary" disabled={busy} onClick={save}>
                  {busy ? 'Enregistrement…' : 'Enregistrer le programme'}
                </button>
              </div>
            </>
          )}

          {step === 'saved' && (
            <>
              <div style={{ display: 'flex', gap: '0.75rem' }}>
                <button
                  className="primary"
                  onClick={() => {
                    setMainTab('editor');
                    setStep('analyse');
                  }}
                >
                  Ouvrir dans l’éditeur
                </button>
                <button
                  className="secondary"
                  onClick={() => {
                    setFiles([]);
                    setRejectedFiles([]);
                    setAnalyses([]);
                    setStep('analyse');
                  }}
                >
                  Importer d’autres programmes
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {/* TAB 2: PROGRAM EDITOR */}
      {mainTab === 'editor' && (
        <div>
          <details style={{ marginBottom: '1rem' }}>
            <summary style={{ cursor: 'pointer', fontWeight: 600 }}>Modèle du formulaire</summary>
            {formSettingsLoadError && <div className="status-message surface-danger" role="alert"><StatusIcon name="error" /> {formSettingsLoadError} <button type="button" className="link small" disabled={formSettingsLoading} onClick={() => { void loadFormSettings(); }}>{formSettingsLoading ? 'Chargement…' : 'Réessayer'}</button></div>}
            <div className="grid2" style={{ marginTop: '0.75rem' }}>
              <label>Établissement<input className="text" disabled={!formSettingsLoaded || formSettingsSaving} value={formSettings.institution} onChange={(event) => updateFormSetting('institution', event.target.value)} /></label>
              <label>Année universitaire par défaut<input className="text" disabled={!formSettingsLoaded || formSettingsSaving} value={formSettings.academicYear} onChange={(event) => updateFormSetting('academicYear', event.target.value)} /></label>
              <label>Date du formulaire<input className="text" disabled={!formSettingsLoaded || formSettingsSaving} value={formSettings.formDate} onChange={(event) => updateFormSetting('formDate', event.target.value)} /></label>
              <label>Titre de l’en-tête<select disabled={!formSettingsLoaded || formSettingsSaving} value={formSettings.headerTitle} onChange={(event) => updateFormSetting('headerTitle', event.target.value)}><option>Emploi du Temps</option><option>Formulaire / Emploi du temps</option></select></label>
              <label>Marqueur de cellule vide<select disabled={!formSettingsLoaded || formSettingsSaving} value={formSettings.emptyMarker} onChange={(event) => updateFormSetting('emptyMarker', event.target.value as MastersFormSettings['emptyMarker'])}><option value="---">---</option><option value="-X-">-X-</option><option value="">Vide</option></select></label>
              <label>Couleur des salles<input className="text" disabled={!formSettingsLoaded || formSettingsSaving} value={formSettings.roomColor} onChange={(event) => updateFormSetting('roomColor', event.target.value)} /></label>
              <label>Format du pied de page<select disabled={!formSettingsLoaded || formSettingsSaving} value={formSettings.footerFormat} onChange={(event) => updateFormSetting('footerFormat', event.target.value as MastersFormSettings['footerFormat'])}><option value="legacy">ENISo, le…</option><option value="compact">Emploi du temps, ENISo…</option></select></label>
            </div>
            <button className="primary" disabled={!formSettingsLoaded || formSettingsSaving} onClick={() => { void saveFormSettings(); }}>{formSettingsSaving ? 'Enregistrement…' : 'Enregistrer le modèle'}</button>
            {settingsMessage && <span className="ok"> {settingsMessage}</span>}
          </details>
          {programs && programs.length > 1 && (
            <div className="active-program-bar surface-neutral">
              <span style={{ fontWeight: 600, fontSize: '13px' }}>Programme actif :</span>
              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                {programs.map((p) => (
                  <button
                    key={p.id}
                    className={`btn ${activeProgram?.id === p.id ? 'primary' : 'secondary'}`}
                    style={{ padding: '4px 10px', fontSize: '12px' }}
                    onClick={() => {
                      setActiveProgramId(p.id);
                      setActiveSessionId(null);
                    }}
                  >
                    {p.code} (r{p.revision})
                  </button>
                ))}
              </div>
            </div>
          )}

          {activeProgram ? (
            <>
              {(() => {
                const unresolved = conflicts.filter((conflict) => conflict.sessions.some((session) => session.programId === activeProgram.id || session.programCode === activeProgram.code));
                const unassigned = activeProgram.sessions.filter((session) => session.roomUnassigned).length;
                return (unresolved.length || unassigned) ? (
                  <p role="alert" className="status-message surface-warning">
                    <StatusIcon name="warning" /> {unresolved.length ? `${unresolved.length} conflit${unresolved.length > 1 ? 's' : ''} non résolu${unresolved.length > 1 ? 's' : ''}. ` : ''}
                    {unassigned ? `${unassigned} salle${unassigned > 1 ? 's' : ''} à rechercher. ` : ''}
                    Vous pouvez exporter quand même.
                  </p>
                ) : null;
              })()}
              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '0.75rem' }}>
                <a className="btn primary" href={`/api/programs/${encodeURIComponent(activeProgram.id)}/export.docx`} download>Exporter en Word</a>
                {typeof window !== 'undefined' && window.enis ? (
                  <button className="btn secondary" onClick={() => {
                    setError('');
                    void window.enis?.exportProgramPdf(activeProgram.id).then((file) => {
                      if (file) setMessage(`PDF enregistré : ${file}`);
                    }).catch((e: unknown) => setError((e as Error).message));
                  }}>Exporter en PDF</button>
                ) : (
                  <a className="btn secondary" href={`/api/programs/${encodeURIComponent(activeProgram.id)}/print.html`} target="_blank" rel="noreferrer">Imprimer / Enregistrer en PDF</a>
                )}
                <a className="btn secondary" href="/api/programs/export.zip" download>Tout exporter (.zip)</a>
              </div>
              <ProgramEditorGrid
                program={activeProgram}
                conflicts={conflicts}
                timetables={timetables}
                referenceId={referenceId}
                onProgramUpdated={handleProgramUpdated}
                onOpenSessionId={activeSessionId}
              />
            </>
          ) : (
            <p className="muted">Aucun programme enregistré. Cliquez sur « + Importer » pour en ajouter un.</p>
          )}
        </div>
      )}

      {/* TAB 3: GLOBAL CONFLICTS */}
      {mainTab === 'conflicts' && (
        <GlobalConflictsPanel
          conflicts={conflicts}
          programs={programs ?? []}
          referenceName={referenceTimetable?.name ?? timetables[0]?.name}
          referenceSlots={referenceTimetable?.slots ?? timetables[0]?.slots}
          onSelectProgramSession={handleSelectProgramSession}
          onRefresh={reloadConflicts}
        />
      )}
      <TextPromptDialog
        open={aliasPrompt !== null}
        title={aliasPrompt?.kind === 'room' ? 'Confirmer le nom de la salle' : 'Confirmer le nom de l’enseignant'}
        label={aliasPrompt?.kind === 'room' ? 'Nom canonique de la salle' : 'Nom canonique de l’enseignant'}
        defaultValue={aliasPrompt?.defaultValue ?? ''}
        resetKey={aliasPrompt?.kind}
        validate={validateProgramAliasName}
        onSubmit={async (canonicalName) => {
          if (!aliasPrompt) return;
          const { kind, aliasName } = aliasPrompt;
          await confirmAlias(kind, aliasName, canonicalName);
          setAliasPrompt(null);
        }}
        onCancel={() => setAliasPrompt(null)}
      />
    </section>
  );
}

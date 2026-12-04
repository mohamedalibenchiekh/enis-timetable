'use client';
import { useEffect, useRef, useState } from 'react';
import {
  api,
  guessKind,
  guessOrigin,
  ImportReport,
  KIND_LABEL,
  ORIGIN_LABEL,
  Timetable,
  UploadResult,
} from '@/lib/api';

/** Decorative severity icon: the adjacent French text always carries the meaning. */
function SeverityIcon({ kind }: { kind: 'warning' | 'danger' }) {
  return (
    <svg aria-hidden="true" focusable="false" width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
      {kind === 'warning' ? (
        <path d="M8 1 15 14H1L8 1Zm0 4a.7.7 0 0 0-.7.7v3.1a.7.7 0 0 0 1.4 0V5.7A.7.7 0 0 0 8 5Zm0 7.3a.85.85 0 1 0 0 1.7.85.85 0 0 0 0-1.7Z" />
      ) : (
        <path d="M8 1a7 7 0 1 0 0 14A7 7 0 0 0 8 1Zm2.5 9.1-.9.9L8 9.4l-1.6 1.6-.9-.9L7.1 8.5 5.5 6.9l.9-.9L8 7.6l1.6-1.6.9.9-1.6 1.6 1.6 1.6Z" />
      )}
    </svg>
  );
}

export function ImportPanel({
  timetable,
  onDone,
  onCancel,
}: {
  timetable?: Timetable;
  onDone: (t: UploadResult) => void;
  onCancel?: () => void;
}) {
  const [files, setFiles] = useState<File[]>([]);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [report, setReport] = useState<ImportReport | null>(null);
  const [confirmDateMismatch, setConfirmDateMismatch] = useState(false);
  const [error, setError] = useState('');
  const [over, setOver] = useState(false);
  const [rejectedFiles, setRejectedFiles] = useState<string[]>([]);
  const [versions, setVersions] = useState<Timetable[] | null>(null);
  const [versionsError, setVersionsError] = useState('');
  const [previousId, setPreviousId] = useState('');
  const input = useRef<HTMLInputElement>(null);

  const loadVersions = () => {
    setVersions(null);
    setVersionsError('');
    api.list()
      .then(setVersions)
      .catch((e) => {
        setVersions([]);
        setVersionsError((e as Error).message);
      });
  };

  useEffect(() => {
    if (!timetable) loadVersions();
  }, [timetable]);

  const add = (list: FileList | File[]) => {
    if (busy || analyzing) return;
    const selected = Array.from(list);
    const valid = selected.filter((f) => /\.(html?|csv|pdf)$/i.test(f.name));
    const rejected = selected.filter((f) => !/\.(html?|csv|pdf)$/i.test(f.name)).map((f) => f.name);
    setRejectedFiles((prev) => [...prev, ...rejected]);
    setFiles((prev) => [...prev.filter((p) => !valid.some((v) => v.name === p.name)), ...valid]);
    setReport(null);
    setConfirmDateMismatch(false);
    setError('');
  };

  const removeFile = (fileToRemove: File) => {
    if (busy || analyzing) return;
    setFiles((prev) => prev.filter((x) => x !== fileToRemove));
    setReport(null);
    setConfirmDateMismatch(false);
  };

  const removeFileByName = (fileName: string) => {
    if (busy || analyzing) return;
    setFiles((prev) => prev.filter((file) => file.name !== fileName));
    setReport(null);
    setConfirmDateMismatch(false);
  };

  const runAnalysis = async (dateMismatchConfirmed = confirmDateMismatch) => {
    if (files.length === 0) return;
    setAnalyzing(true);
    setError('');
    try {
      const rep = await api.analyze(files, {
        timetableId: timetable?.id,
        previousTimetableId: !timetable && previousId ? previousId : undefined,
        confirmDateMismatch: dateMismatchConfirmed,
      });
      setReport(rep);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setAnalyzing(false);
    }
  };

  const submit = async (confirmDuplicate = false) => {
    if (!report && !confirmDuplicate) {
      setAnalyzing(true);
      try {
        const preflight = await api.analyze(files, {
          timetableId: timetable?.id,
          previousTimetableId: !timetable && previousId ? previousId : undefined,
          confirmDateMismatch,
        });
        setReport(preflight);
        if (!preflight.canImport || preflight.duplicate) return;
      } catch (e) {
        setError((e as Error).message);
        return;
      } finally {
        setAnalyzing(false);
      }
    }
    if (report?.dateMismatch?.isMismatch && !confirmDateMismatch) {
      setError('Veuillez confirmer que les fichiers correspondent à la même version avant d’importer.');
      return;
    }

    setBusy(true);
    setError('');
    try {
      const t = await api.upload(files, {
        name: name || (confirmDuplicate && report?.duplicate ? `${report.duplicate.name} (copie)` : undefined),
        timetableId: confirmDuplicate ? undefined : timetable?.id,
        previousTimetableId: !timetable && previousId ? previousId : undefined,
        confirmDateMismatch,
        confirmDuplicate,
      });
      setFiles([]);
      setRejectedFiles([]);
      setName('');
      setPreviousId('');
      setReport(null);
      setConfirmDateMismatch(false);
      onDone(t);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const canSubmit =
    files.length > 0 &&
    !busy &&
    !analyzing &&
    (timetable !== undefined || versions !== null) &&
    (!report || (report.canImport && (!report.dateMismatch?.isMismatch || confirmDateMismatch)));

  // M3: one persistent, polite status region and one reserved assertive alert region.
  const statusText = analyzing
    ? 'Analyse en cours…'
    : busy
      ? 'Import en cours…'
      : report
        ? 'Analyse terminée — rapport disponible.'
        : 'Prêt à importer.';
  return (
    <div className="card">
      {!timetable && (
        <>
          <h2>Bienvenue — 3 étapes pour commencer</h2>
          <ol>
            <li>Importez les fichiers exportés depuis FET (HTML, CSV ou PDF).</li>
            <li>Vérifiez l’aperçu de l’emploi du temps.</li>
            <li>Téléchargez les documents Word.</li>
          </ol>
          <p>
            <a href="/aide/">Ouvrir le guide d’utilisation</a>
          </p>
        </>
      )}
      <h2>{timetable ? 'Ajouter ou remplacer des fichiers' : 'Importer un emploi du temps'}</h2>
      <p className="muted">
        Formats acceptés : export HTML FET (<code>…_rooms_…</code>, <code>…_teachers_…</code>, <code>…_groups_…</code>),
        export CSV FET (<code>timetable.csv</code>), ou export PDF FET (A4 paysage).
      </p>

      {rejectedFiles.length > 0 && (
        <div className="alert-box warning" role="alert">
          <strong>Fichiers refusés — formats acceptés : HTML FET (.html, .htm), CSV FET (.csv), PDF FET (.pdf).</strong>
          <ul>{rejectedFiles.map((file, index) => <li key={`${file}-${index}`}>{file}</li>)}</ul>
        </div>
      )}

      {!report && (
        <>
          <div
            className={`drop ${over ? 'over' : ''} ${busy || analyzing ? 'disabled' : ''}`}
            role="button"
            tabIndex={0}
            onClick={() => {
              if (!busy && !analyzing) input.current?.click();
            }}
            onKeyDown={(e) => {
              if (!busy && !analyzing && (e.key === 'Enter' || e.key === ' ')) {
                e.preventDefault();
                input.current?.click();
              }
            }}
            onDragOver={(e) => {
              e.preventDefault();
              if (!busy && !analyzing) setOver(true);
            }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setOver(false);
              if (!busy && !analyzing) add(e.dataTransfer.files);
            }}
          >
            Glissez les fichiers ici (HTML, CSV ou PDF) ou cliquez pour les choisir
            <input
              ref={input}
              type="file"
              accept=".html,.htm,.csv,.pdf"
              multiple
              hidden
              disabled={busy || analyzing}
              onClick={(e) => e.stopPropagation()}
              onChange={(e) => {
                if (e.target.files) add(e.target.files);
                e.target.value = '';
              }}
            />
          </div>

          {files.length > 0 && (
            <ul className="files">
              {files.map((f) => {
                const kOrig = guessOrigin(f.name);
                const kKind = guessKind(f.name);
                return (
                  <li key={f.name}>
                    <span className="tag origin">{kOrig ? ORIGIN_LABEL[kOrig] : 'Format ?'}</span>
                    <span className={`tag ${kKind ?? (kOrig === 'csv' ? 'all' : 'unknown')}`}>
                      {kOrig === 'csv' ? 'Toutes vues' : kKind ? KIND_LABEL[kKind] : 'Type ?'}
                    </span>
                    <span className="fname">{f.name}</span>
                    <button className="link" disabled={busy || analyzing} onClick={() => removeFile(f)}>
                      retirer
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          {!timetable && (
            <>
              <label htmlFor="import-name" style={{ display: 'block' }}>
                Nom (facultatif)
              </label>
              <input
                id="import-name"
                name="name"
                className="text"
                placeholder="ex. S1 2026-2027"
                value={name}
                disabled={busy || analyzing}
                onChange={(e) => setName(e.target.value)}
                aria-describedby="import-name-help"
              />
              <small id="import-name-help" className="muted">
                Exemple : S1 2026-2027. Ce nom apparaîtra dans la liste des emplois du temps.
              </small>
              {versions === null && <p className="muted small">Chargement des versions…</p>}
              {versions !== null && versions.length > 0 && (
                <label className="field">
                  <span>Nouvelle version de…</span>
                  <select
                    className="text"
                    value={previousId}
                    disabled={busy || analyzing}
                    onChange={(e) => setPreviousId(e.target.value)}
                  >
                    <option value="">— Aucun (première version) —</option>
                    {versions.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name}
                        {v.generatedAt ? ` (${v.generatedAt})` : ''}
                      </option>
                    ))}
                  </select>
                  <small className="muted">
                    Si cet import remplace une version existante, choisissez-la ici : l’onglet
                    « Changements » comparera les deux versions.
                  </small>
                </label>
              )}
            </>
          )}

          <div style={{ display: 'flex', gap: '0.75rem', marginTop: '1rem', alignItems: 'center' }}>
            <button
              className="secondary"
              type="button"
              disabled={!files.length || busy || analyzing}
              onClick={() => runAnalysis()}
            >
              {analyzing ? 'Analyse en cours…' : 'Analyser les fichiers'}
            </button>
            <button
              className="primary"
              disabled={!canSubmit}
              onClick={() => submit()}
            >
              {busy ? 'Import en cours…' : 'Importer'}
            </button>
            {onCancel && (
              <button className="secondary" type="button" disabled={busy || analyzing} onClick={onCancel}>Annuler</button>
            )}
          </div>
        </>
      )}

      {report && (
        <div className="report-panel" style={{ marginTop: '1rem' }}>
          <h3>Rapport d&apos;analyse avant importation</h3>

          {report.duplicate && (
            <div className="alert-box warning" role="alert">
              <h4>Import déjà présent</h4>
              <p>
                Les séances correspondent exactement à « {report.duplicate.name} » (créneaux, salles,
                groupes, enseignants, matières et fréquences). Les noms de fichiers ne sont pas comparés.
                Aucune donnée existante ne sera remplacée.
              </p>
              <button className="primary" type="button" disabled={busy || analyzing} onClick={() => submit(true)}>Importer une copie</button>{' '}
              <button className="secondary" type="button" disabled={busy || analyzing} onClick={() => { setReport(null); setFiles([]); setRejectedFiles([]); }}>Annuler</button>
            </div>
          )}

          {/* Date mismatch alert */}
          {report.dateMismatch.isMismatch && (
            <div className="alert-box warning">
              <h4
                className="text-warning"
                style={{ margin: '0 0 0.5rem 0', display: 'flex', alignItems: 'center', gap: '0.5rem' }}
              >
                <SeverityIcon kind="warning" />
                Dates différentes détectées
              </h4>
              <p style={{ margin: '0 0 0.5rem 0' }}>
                Les fichiers fournis contiennent des dates de génération distinctes :
                <strong> {report.dateMismatch.dates.join(' vs ')}</strong>.
              </p>
              {report.dateMismatch.details.map((d, i) => (
                <p key={i} className="small muted" style={{ margin: '0.25rem 0' }}>
                  {d}
                </p>
              ))}
              <div style={{ marginTop: '0.75rem' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={confirmDateMismatch}
                    disabled={busy || analyzing}
                    onChange={(e) => {
                      setConfirmDateMismatch(e.target.checked);
                      void runAnalysis(e.target.checked);
                    }}
                  />
                  <span>Ils correspondent à la même version (confirmer l’import groupé)</span>
                </label>
              </div>
            </div>
          )}

          {/* Blocking message */}
          {(!report.canImport || report.hasErrors) && (
            <div className="alert-box error" role="alert" aria-live="assertive">
              <h4
                className="text-danger"
                style={{ margin: '0 0 0.5rem 0', display: 'flex', alignItems: 'center', gap: '0.5rem' }}
              >
                <SeverityIcon kind="danger" />
                Import impossible
              </h4>
              <p style={{ margin: 0 }}>
                {report.blockingMessage ?? 'Des erreurs bloquantes empêchent l’importation de ces fichiers.'}
              </p>
            </div>
          )}

          {/* Cross check info */}
          {report.crossCheck && (
            <div className="info-box">
              <strong>Vérification croisée :</strong>{' '}
              Séances issues du CSV (source autoritaire) ; catalogues des salles, enseignants et groupes complétés à partir des PDF.
              {report.crossCheck.discrepancies.length > 0 && (
                <ul style={{ margin: '0.5rem 0 0 1.25rem' }}>
                  {report.crossCheck.discrepancies.map((disc, idx) => (
                    <li key={idx} className="small text-warning">
                      <SeverityIcon kind="warning" /> {disc}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {/* Summary stats */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))',
              gap: '0.75rem',
              marginBottom: '1rem',
            }}
          >
            <div className="stat-tile">
              <div className="small muted">Séances</div>
              <strong style={{ fontSize: '1.25rem' }}>{report.summary.totalSessions}</strong>
            </div>
            <div className="stat-tile">
              <div className="small muted">Salles</div>
              <strong style={{ fontSize: '1.25rem' }}>{report.summary.distinctRooms}</strong>
            </div>
            <div className="stat-tile">
              <div className="small muted">Enseignants</div>
              <strong style={{ fontSize: '1.25rem' }}>{report.summary.distinctTeachers}</strong>
            </div>
            <div className="stat-tile">
              <div className="small muted">Groupes</div>
              <strong style={{ fontSize: '1.25rem' }}>{report.summary.distinctGroups}</strong>
            </div>
          </div>

          {/* File details */}
          <ul className="files" style={{ marginBottom: '1rem' }}>
            {report.files.map((f) => (
              <li key={f.fileName} style={{ flexDirection: 'column', alignItems: 'flex-start' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', width: '100%' }}>
                  <span className="tag origin">{ORIGIN_LABEL[f.origin]}</span>
                  {(f.kind ?? f.detectedKind) ? (
                    <span className={`tag ${f.kind ?? f.detectedKind}`}>{KIND_LABEL[(f.kind ?? f.detectedKind)!]}</span>
                  ) : f.origin === 'csv' ? <span className="tag all">Toutes vues</span> : null}
                  <span className="fname" style={{ flex: 1 }}>{f.fileName}</span>
                  <span className="small muted">
                    {f.sessionsCount} séances{typeof f.confidence === 'number' && Number.isFinite(f.confidence) ? ` · confiance ${Math.round(f.confidence * 100)}%` : ''}
                  </span>
                  <button className="link" type="button" disabled={busy || analyzing} onClick={() => removeFileByName(f.fileName)}>retirer</button>
                </div>
                {f.warnings.length > 0 && (
                  <ul className="small text-warning" style={{ margin: '0.25rem 0 0 1.5rem' }}>
                    {f.warnings.map((w, wi) => (
                      <li key={wi}>
                        <SeverityIcon kind="warning" /> {w}
                      </li>
                    ))}
                  </ul>
                )}
                {f.errors.length > 0 && (
                  <ul className="small text-danger" style={{ margin: '0.25rem 0 0 1.5rem' }}>
                    {f.errors.map((e, ei) => (
                      <li key={ei}>
                        <SeverityIcon kind="danger" /> {e}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>

          <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center' }}>
            <button
              className="secondary"
              type="button"
              disabled={busy}
              onClick={() => setReport(null)}
            >
              Modifier les fichiers
            </button>
            {onCancel && (
              <button className="secondary" type="button" disabled={busy || analyzing} onClick={onCancel}>Annuler</button>
            )}
            <button
              className="primary"
              disabled={!canSubmit || !!report.duplicate}
              onClick={() => submit()}
            >
              {busy
                ? 'Import en cours…'
                : report.hasWarnings
                ? 'Importer avec avertissements'
                : 'Importer'}
            </button>
          </div>
        </div>
      )}

      <div
        role="alert"
        aria-live="assertive"
        className="small"
        style={{ minHeight: '1.5rem', marginTop: '0.75rem' }}
      >
        {versionsError && (
          <span className="error">
            <SeverityIcon kind="danger" /> Impossible de charger les versions : {versionsError}{' '}
            <button className="link" onClick={loadVersions}>
              Réessayer
            </button>
          </span>
        )}
        {error && (
          <span className="error">
            <SeverityIcon kind="danger" /> {error}
          </span>
        )}
      </div>
      <p
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className="muted small"
        style={{ minHeight: '1.5rem' }}
      >
        {statusText}
      </p>
    </div>
  );
}

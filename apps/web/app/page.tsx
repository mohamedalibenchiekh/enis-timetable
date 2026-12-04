'use client';
import { useCallback, useEffect, useState } from 'react';
import { api, ExportProfilesState, KIND_LABEL, SourceKind, Timetable } from '@/lib/api';
import { ImportPanel } from '@/components/ImportPanel';
import { DayPreview } from '@/components/DayPreview';
import { OptionsPanel } from '@/components/OptionsPanel';
import { UpdateBanner } from '@/components/UpdateBanner';
import { NamesPanel } from '@/components/NamesPanel';
import { ComparePanel } from '@/components/ComparePanel';
import type { UpdateStatus } from '@/lib/api';
import { ProgramsPanel } from '@/components/ProgramsPanel';

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export default function Home() {
  const [items, setItems] = useState<Timetable[] | null>(null);
  const [selId, setSelId] = useState<string | null>(null);
  const [day, setDay] = useState(0);
  const [activeTab, setActiveTab] = useState<'schedule' | 'names' | 'changes' | 'masters'>('schedule');
  const [highlightCells, setHighlightCells] = useState<Set<string> | null>(null);
  const [highlightSource, setHighlightSource] = useState<SourceKind | null>(null);
  const [showHighlight, setShowHighlight] = useState(false);
  const [importMode, setImportMode] = useState<null | 'new' | 'add'>(null);
  const [showOptions, setShowOptions] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [isDesktop, setIsDesktop] = useState(false);
  const [desktopVersion, setDesktopVersion] = useState<string | null>(null);
  const [desktopVersionError, setDesktopVersionError] = useState(false);
  const [updateStatus, setUpdateStatus] = useState<UpdateStatus | null>(null);
  const [profiles, setProfiles] = useState<ExportProfilesState | null>(null);
  const [activeProfileId, setActiveProfileId] = useState<string | null>(null);

  const reload = useCallback(async (select?: string) => {
    try {
      const list = await api.list();
      setItems(list);
      setSelId((cur) => select ?? (cur && list.some((t) => t.id === cur) ? cur : list[0]?.id ?? null));
    } catch (e) {
      setError(`Impossible de joindre le serveur : ${(e as Error).message}`);
    }
  }, []);
  useEffect(() => { reload(); }, [reload]);
  useEffect(() => {
    api.listProfiles()
      .then((s) => { setProfiles(s); setActiveProfileId((cur) => cur ?? s.defaultId); })
      .catch(() => { /* profiles unavailable — exports fall back to the default profile */ });
  }, []);
  useEffect(() => {
    const bridge = window.enis;
    if (!bridge) return;
    setIsDesktop(true);
    void bridge.getVersion()
      .then(setDesktopVersion)
      .catch(() => setDesktopVersionError(true));
    let receivedUpdateEvent = false;
    const unsubscribe = bridge.onUpdateStatus((next) => {
      receivedUpdateEvent = true;
      setUpdateStatus(next);
    });
    void bridge.getUpdateStatus()
      .then((current) => {
        if (!receivedUpdateEvent) setUpdateStatus(current);
      })
      .catch((e: unknown) => console.warn(`État des mises à jour indisponible : ${errorMessage(e)}`));
    return unsubscribe;
  }, []);

  const sel = items?.find((t) => t.id === selId) ?? null;
  useEffect(() => { if (sel && day >= sel.days.length) setDay(0); }, [sel, day]);
  useEffect(() => { setHighlightCells(null); setHighlightSource(null); setShowHighlight(false); }, [selId]);
  // Stable identity: ComparePanel's highlight effect depends on this callback.
  const onHighlight = useCallback((cells: Set<string> | null, source?: SourceKind) => {
    setHighlightCells(cells);
    setHighlightSource(source ?? null);
  }, []);

  const exportToFolder = async () => {
    if (!sel || !window.enis) return;
    setStatus(''); setError('');
    const dir = await window.enis.chooseFolder();
    if (!dir) return;
    try {
      const r = await api.exportToFolder(sel.id, dir, activeProfileId ?? undefined);
      setStatus(`${r.files.length} fichiers Word enregistrés dans ${r.dir}`);
      window.enis.showInFolder(r.files[0]);
    } catch (e) { setError((e as Error).message); }
  };

  const remove = async () => {
    if (!sel || !confirm(`Supprimer « ${sel.name} » ?`)) return;
    await api.remove(sel.id);
    setSelId(null);
    setActiveTab('schedule');
    reload();
  };

  const checkForUpdates = () => {
    if (window.enis) void window.enis.checkForUpdates().catch((e: unknown) => setError(errorMessage(e)));
  };
  const installUpdate = () => {
    if (window.enis) void window.enis.installUpdate().catch((e: unknown) => setError(errorMessage(e)));
  };

  return (
    <div className="app">
      <a className="skip-link" href="#contenu">Aller au contenu</a>
      <aside className="side">
        <h1>Emplois du temps</h1>
        <button className="secondary wide" onClick={() => { setImportMode('new'); setActiveTab('schedule'); }}>+ Importer</button>
        <button className="secondary wide" onClick={() => { setImportMode(null); setActiveTab('masters'); }}>Mastères</button>
        <ul className="tlist">
          {items?.map((t) => (
            <li key={t.id} className={t.id === selId ? 'active' : ''}>
              <button
                type="button"
                aria-current={t.id === selId ? 'true' : undefined}
                onClick={() => { setSelId(t.id); setImportMode(null); setStatus(''); setActiveTab('schedule'); }}
              >
                <strong>{t.id === selId && <span className="tlist-current" aria-hidden="true">▸ </span>}{t.name}</strong>
                <span className="muted small">{new Date(t.createdAt).toLocaleDateString('fr-FR')}</span>
              </button>
            </li>
          ))}
        </ul>
        {isDesktop && (
          <div className="sidebar-footer">
            {desktopVersion && <span className="muted small">v{desktopVersion}</span>}
            {desktopVersionError && <span className="muted small">Version indisponible</span>}
            <a className="link" href="/sauvegardes/">Sauvegardes</a>
            <a className="link" href="/aide/">Aide</a>
            <a className="link" href="/nouveautes/">Nouveautés</a>
            <button className="link" onClick={checkForUpdates}>Rechercher les mises à jour</button>
          </div>
        )}
        {!isDesktop && (
          <div className="sidebar-footer">
            <a className="link" href="/sauvegardes/">Sauvegardes</a>
            <a className="link" href="/aide/">Aide</a>
            <a className="link" href="/nouveautes/">Nouveautés</a>
          </div>
        )}
      </aside>

      <main className="main" id="contenu" tabIndex={-1}>
        {isDesktop && <UpdateBanner status={updateStatus} onInstall={installUpdate} />}
        {error && <p className="error">{error}</p>}
        <div hidden={activeTab !== 'masters'}>
          <ProgramsPanel />
        </div>
        {activeTab !== 'masters' && items && (importMode || !sel) && (
          <ImportPanel
            timetable={importMode === 'add' ? sel ?? undefined : undefined}
            onCancel={() => {
              setImportMode(null);
              setStatus('');
            }}
            onDone={(t) => {
              const isNewVersion = importMode !== 'add' && !!t.previousTimetableId;
              setStatus(`Emploi du temps « ${t.name} » importé avec succès.`);
              setImportMode(null);
              setActiveTab(isNewVersion ? 'changes' : 'schedule');
              setRefreshKey((k) => k + 1);
              reload(t.id);
            }}
          />
        )}

        {sel && !importMode && activeTab !== 'masters' && (
          <>
            <div className="titlebar">
              <div>
                <h2>{sel.name}</h2>
                <p className="muted small">{sel.institution} · généré avec {sel.generatedAt}</p>
                <p>
                  {(['rooms', 'teachers', 'groups'] as SourceKind[]).map((k) => {
                    const f = sel.files.find((x) => x.kind === k);
                    return <span key={k} className={`tag ${f ? k : 'off'}`} title={f?.fileName}>{KIND_LABEL[k]}{f ? ` · ${f.sessions} séances` : ' · manquant'}</span>;
                  })}
                </p>
              </div>
              <div className="actions">
                <a className="btn primary" href={api.docxUrl(sel.id, day, activeProfileId ?? undefined)}>Télécharger le document du jour</a>
                <a className="btn secondary" href={api.zipUrl(sel.id, activeProfileId ?? undefined)}>Tous les jours (.zip)</a>
                {typeof window !== 'undefined' && window.enis && <button className="secondary" onClick={exportToFolder}>Enregistrer dans un dossier…</button>}
              </div>
            </div>
            {status && <p className="ok" role="status" aria-live="polite">{status}</p>}

            <div className="tabs view-tabs shell-tabs" role="group" aria-label="Vue de l’emploi du temps">
              <button aria-pressed={activeTab === 'schedule'} className={activeTab === 'schedule' ? 'on' : ''} onClick={() => setActiveTab('schedule')}>Emploi du temps</button>
              <button aria-pressed={activeTab === 'changes'} className={activeTab === 'changes' ? 'on' : ''} onClick={() => setActiveTab('changes')}>Changements</button>
              <button aria-pressed={activeTab === 'names'} className={activeTab === 'names' ? 'on' : ''} onClick={() => setActiveTab('names')}>Noms</button>
            </div>
            {/* ComparePanel stays mounted (hidden) so its highlight set survives tab switches. */}
            <div hidden={activeTab !== 'changes'}>
              <ComparePanel timetable={sel} versions={items ?? []} onHighlight={onHighlight} />
            </div>
            {activeTab === 'schedule' ? (
              <>
                <div className="tabs day-tabs shell-tabs" role="group" aria-label="Jours">
                  {sel.days.map((d, i) => <button key={d} aria-pressed={i === day} className={i === day ? 'on' : ''} onClick={() => setDay(i)}>{d}</button>)}
                </div>
                {highlightCells && highlightCells.size > 0 && (
                  <label className="highlight-toggle">
                    <input type="checkbox" checked={showHighlight} onChange={(e) => setShowHighlight(e.target.checked)} />
                    Surligner les changements
                  </label>
                )}
                <DayPreview id={sel.id} day={day} refreshKey={refreshKey} timetableName={sel.name} highlightCells={highlightCells} showHighlight={showHighlight} source={highlightSource} profile={activeProfileId} options={profiles?.profiles.find((p) => p.id === activeProfileId)?.options ?? null} />

                <div className="foot">
                  <button className="link" onClick={() => setShowOptions(!showOptions)}>{showOptions ? '▾' : '▸'} Options du document Word</button>
                  <button className="link" onClick={() => setImportMode('add')}>Ajouter / remplacer des fichiers</button>
                  <button className="link danger" onClick={remove}>Supprimer cet emploi du temps</button>
                </div>
                {showOptions && (
                  <OptionsPanel
                    profiles={profiles}
                    activeProfileId={activeProfileId}
                    onProfilesChange={setProfiles}
                    onActiveProfileChange={setActiveProfileId}
                    onSaved={() => setRefreshKey((k) => k + 1)}
                  />
                )}
              </>
            ) : activeTab === 'names' ? (
              <NamesPanel id={sel.id} onSaved={() => setRefreshKey((key) => key + 1)} />
            ) : null}
          </>
        )}
      </main>
    </div>
  );
}

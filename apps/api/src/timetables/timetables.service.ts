import { BadRequestException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, Repository } from 'typeorm';
import * as path from 'path';
import JSZip from 'jszip';
import { KnownRoom, SessionEntity, SourceFileInfo, Timetable } from '../entities/timetable.entity.js';
import { detectKind, parseHtml } from '../parser/html-parser.js';
import { ParsedFile, SourceKind } from '../parser/types.js';
import { buildDayGrid, DayGrid, MasterGridSession } from '../export/grid-builder.js';
import { buildDayDocx } from '../export/docx-builder.js';
import { dayFileName, ExportOptions } from '../export/options.js';
import { assertSafeExportDirectory, publishExportsSafely } from './safe-export-path.js';
import { SettingsService } from '../settings/settings.service.js';
import { NamesService } from '../names/names.service.js';
import { NameResolver } from '../export/name-resolver.js';
import { BackupsService } from '../backups/backups.service.js';
import { CompareService } from '../compare/compare.service.js';
import type { CompareSummary } from '../compare/types.js';
import { ImporterRegistry } from '../importers/registry.js';
import { ImportReport } from '../importers/types.js';
import { ProgramsService } from '../masters/programs.service.js';
import { Conflict, detectConflicts } from '../occupancy/index.js';

const PRIORITY: SourceKind[] = ['rooms', 'teachers', 'groups'];

export interface UploadedHtml {
  originalname: string;
  buffer: Buffer;
}

@Injectable()
export class TimetablesService {
  private registry = new ImporterRegistry();

  constructor(
    @InjectRepository(Timetable) private repo: Repository<Timetable>,
    @InjectRepository(SessionEntity) private sessions: Repository<SessionEntity>,
    @InjectRepository(KnownRoom) private knownRooms: Repository<KnownRoom>,
    private ds: DataSource,
    private settings: SettingsService,
    private names: NamesService,
    private compare: CompareService,
    @Optional() private backups?: BackupsService,
    @Optional() private programsService?: ProgramsService,
  ) {}

  list() {
    return this.repo.find({ order: { createdAt: 'DESC' } });
  }

  async get(id: string) {
    const t = await this.repo.findOneBy({ id });
    if (!t) throw new NotFoundException('Emploi du temps introuvable');
    return t;
  }

  async remove(id: string) {
    await this.get(id);
    await this.repo.delete(id);
    this.backups?.scheduler?.notifyDataChanged();
  }

  /**
   * Pre-import analysis: inspects files, runs quality checks, verifies date alignment,
   * detects cross-view differences, and computes catalog statistics.
   */
  async analyzeFiles(
    files: UploadedHtml[],
    opts: { timetableId?: string; previousTimetableId?: string; confirmDateMismatch?: boolean } = {},
  ): Promise<ImportReport> {
    const report = await this.registry.analyzeBatch(files, opts);
    if (report.canImport) {
      const parsed = (report as ImportReport & { _fileResults?: { report: { origin: string }; parsed: ParsedFile[] }[] })._fileResults;
      if (parsed?.length) {
        const authoritative = parsed.some((entry) => entry.report.origin === 'csv')
          ? parsed.filter((entry) => entry.report.origin === 'csv')
          : parsed;
        report.duplicate = await this.findDuplicate(authoritative.flatMap((entry) => entry.parsed), undefined, opts.timetableId);
      }
    }
    return report;
  }

  /** Detect an exact duplicate by comparing normalized session data per imported view, never filenames. */
  private async findDuplicate(
    views: ParsedFile[],
    manager?: EntityManager,
    excludedTimetableId?: string,
  ): Promise<{ timetableId: string; name: string } | undefined> {
    const timetables = await (manager ? manager.getRepository(Timetable) : this.repo).find({ order: { createdAt: 'DESC' } });
    const imported = new Map(views.map((view) => [view.kind, this.sessionSignature(view.sessions)]));
    const candidates = timetables.filter((timetable) => {
      if (timetable.id === excludedTimetableId) return false;
      const matchingFiles = (timetable.files ?? []).filter((file) => imported.has(file.kind));
      return matchingFiles.length === imported.size && (timetable.files ?? []).length === imported.size;
    });
    if (!candidates.length) return undefined;

    const timetableIds = candidates.map((timetable) => timetable.id);
    const rows = await (manager ? manager.getRepository(SessionEntity) : this.sessions)
      .find({ where: { timetableId: In(timetableIds) } });
    const sessionsByTimetable = new Map<string, SessionEntity[]>();
    for (const row of rows) {
      const existing = sessionsByTimetable.get(row.timetableId) ?? [];
      existing.push(row);
      sessionsByTimetable.set(row.timetableId, existing);
    }
    const match = candidates.find((timetable) => {
      const timetableRows = sessionsByTimetable.get(timetable.id) ?? [];
      return [...imported].every(([kind, signature]) => {
        const existing = timetableRows.filter((row) => row.source === kind);
        return existing.length > 0 && this.sessionSignature(existing) === signature;
      });
    });
    return match ? { timetableId: match.id, name: match.name } : undefined;
  }

  private sessionSignature(sessions: Array<Pick<SessionEntity, 'owner' | 'day' | 'slot' | 'groups' | 'teachers' | 'subjectCode' | 'subject' | 'room' | 'frequency'>>) {
    const fields = ['owner', 'day', 'slot', 'groups', 'teachers', 'subjectCode', 'subject', 'room', 'frequency'] as const;
    return JSON.stringify(sessions.map((session) => fields.map((field) => session[field])).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))));
  }

  /**
   * Parse uploaded files (HTML, CSV, or PDF) and store them (new timetable, or add/replace views of an existing one).
   */
  async importFiles(
    files: UploadedHtml[],
    opts: { name?: string; timetableId?: string; previousTimetableId?: string; confirmDateMismatch?: boolean; confirmDuplicate?: boolean },
  ) {
    if (!files?.length) throw new BadRequestException('Aucun fichier reçu');
    if (opts.confirmDuplicate && opts.timetableId)
      throw new BadRequestException('« Importer une copie » ne peut pas modifier un emploi du temps existant');
    if (opts.previousTimetableId && opts.timetableId)
      throw new BadRequestException('« Nouvelle version de… » ne peut être utilisé qu’à la création d’un emploi du temps');
    let previous: Timetable | undefined;
    if (opts.previousTimetableId) {
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(opts.previousTimetableId))
        throw new BadRequestException('Version précédente invalide');
      previous = await this.get(opts.previousTimetableId).catch((e) => {
        if (e instanceof NotFoundException) throw new NotFoundException('Version précédente introuvable');
        throw e;
      });
    }

    const { views, report, allRooms } = await this.registry.resolveBatch(files, opts).catch((err) => {
      throw new BadRequestException(err.message);
    });

    const kinds = views.map((p) => p.kind);
    if (new Set(kinds).size !== kinds.length) {
      throw new BadRequestException('Deux fichiers du même type (teachers/rooms/groups) ont été envoyés');
    }

    // Fail before saving when the two versions share no comparable view.
    if (
      previous &&
      !['teachers', 'rooms', 'groups'].some(
        (k) => kinds.includes(k as SourceKind) && previous!.files?.some((f) => f.kind === k),
      )
    ) {
      throw new BadRequestException('Les deux emplois du temps ne partagent aucune vue commune (teachers/rooms/groups)');
    }

    const result = await this.ds.transaction(async (em) => {
      if (!opts.timetableId && !opts.previousTimetableId && !opts.confirmDuplicate) {
        const lockKey = JSON.stringify(views
          .map((view) => [view.kind, this.sessionSignature(view.sessions)] as const)
          .sort(([a], [b]) => a.localeCompare(b)));
        await em.query('SELECT pg_advisory_xact_lock(hashtext($1))', [lockKey]);
        const duplicate = await this.findDuplicate(views, em);
        if (duplicate) throw new BadRequestException(`Cet import correspond déjà à « ${duplicate.name} ». Confirmez « Importer une copie » pour créer un nouvel emploi du temps sans modifier l’existant.`);
      }
      let t: Timetable;
      if (opts.timetableId) {
        t = await em.findOneByOrFail(Timetable, { id: opts.timetableId }).catch(() => {
          throw new NotFoundException('Emploi du temps introuvable');
        });
      } else {
        const ref = views.find((p) => p.kind === 'rooms') ?? views[0];
        const csvFile = report.files.find((f) => f.origin === 'csv');
        const roomsFile = report.files.find((f) => f.kind === 'rooms');
        const defaultFile = csvFile ?? roomsFile ?? report.files[0];
        const defaultName = defaultFile
          ? path.parse(defaultFile.fileName).name
          : path.parse(files[0].originalname).name;

        t = em.create(Timetable, {
          name: opts.name?.trim() || ref.comment || defaultName,
          files: [],
          previousTimetableId: opts.previousTimetableId ?? null,
        });
      }
      t = await em.save(Timetable, t);

      const csvReport = report.files.find((f) => f.origin === 'csv');
      const isFromCsv = !!csvReport && report.summary.originKind.includes('CSV');

      for (const data of views) {
        await em.delete(SessionEntity, { timetableId: t.id, source: data.kind });
        const rows = data.sessions.map((s) => em.create(SessionEntity, { ...s, timetableId: t.id, source: data.kind }));
        for (let i = 0; i < rows.length; i += 500) await em.insert(SessionEntity, rows.slice(i, i + 500));

        const fileReport = isFromCsv
          ? csvReport
          : (report.files.find((f) => f.kind === data.kind) ?? report.files[0]);

        const info: SourceFileInfo = {
          kind: data.kind,
          fileName: fileReport ? fileReport.fileName : files[0].originalname,
          owners: data.owners.length,
          sessions: data.sessions.length,
          origin: isFromCsv ? 'csv' : (fileReport ? fileReport.origin : 'html'),
        };
        t.files = [...(t.files ?? []).filter((x) => x.kind !== data.kind), info];
        t.institution = data.institution || t.institution;
        t.comment = data.comment || t.comment;
        t.generatedAt = data.generatedAt || t.generatedAt;
        if (data.days.length) t.days = data.days;
        if (data.slots.length) t.slots = data.slots;
        if (data.kind === 'rooms') t.rooms = data.owners;
      }
      const saved = await em.save(Timetable, t);

      // Persist learned rooms into known_rooms catalog
      for (const roomName of allRooms) {
        if (!roomName || !roomName.trim()) continue;
        await em
          .createQueryBuilder()
          .insert()
          .into(KnownRoom)
          .values({ name: roomName.trim(), lastSeenAt: new Date() })
          .orUpdate(['lastSeenAt'], ['name'])
          .execute()
          .catch(() => {});
      }

      return saved;
    }).then(async (saved) => {
      if (!opts.previousTimetableId) return saved;
      // Best-effort: the version is already committed, so a comparison failure
      // must not surface as an import error (a retry would create a duplicate).
      // The Changements tab can always recompute the comparison on demand.
      try {
        const comparison = await this.compare.compareSummary(opts.previousTimetableId!, saved.id);
        return { ...saved, comparison } as Timetable & { comparison: CompareSummary };
      } catch {
        return saved;
      }
    });
    this.backups?.scheduler?.notifyDataChanged();
    return result;
  }

  async resolveRoomsUniverse(t: Timetable): Promise<string[]> {
    const roomsSet = new Set<string>(t.rooms ?? []);
    if (t.previousTimetableId) {
      try {
        const prev = await this.repo.findOneBy({ id: t.previousTimetableId });
        if (prev?.rooms) {
          prev.rooms.forEach((r) => roomsSet.add(r));
        }
      } catch {}
    }
    const known = await this.knownRooms.find();
    for (const kr of known) {
      roomsSet.add(kr.name);
    }
    return Array.from(roomsSet);
  }

  /** Which view feeds the room grids: rooms (best) → teachers → groups. */
  private pickSource(t: Timetable): SourceKind {
    const kind = PRIORITY.find((k) => t.files.some((f) => f.kind === k));
    if (!kind) throw new BadRequestException('Cet emploi du temps ne contient aucune donnée');
    return kind;
  }

  /** Resolve the export profile once (options + identity for file naming). */
  private async resolveProfile(profileId?: string) {
    const { profile, isDefault } = await this.settings.resolveProfile(profileId);
    return { options: profile.options as ExportOptions, profile, isDefault };
  }

  private async occupancyExtras(
    t: Timetable,
    options: ExportOptions,
  ): Promise<{ masterSessions: MasterGridSession[]; conflicts: Conflict[] }> {
    let masterSessions: MasterGridSession[] = [];
    let conflicts: Conflict[] = [];

    if ((options.includeMasters || options.highlightConflicts) && this.programsService) {
      if (options.includeMasters && options.highlightConflicts && typeof this.programsService.buildOccupancyAndPrograms === 'function') {
        const { state, programs } = await this.programsService.buildOccupancyAndPrograms(t.id);
        conflicts = detectConflicts(state);
        masterSessions = programs.flatMap((p) =>
          (p.sessions ?? []).map((s) => ({
            ...s,
            programCode: p.code,
          })),
        );
      } else {
        if (options.highlightConflicts) {
          const state = await this.programsService.buildFullOccupancyState(t.id);
          conflicts = detectConflicts(state);
        }
        if (options.includeMasters) {
          const programs = await this.programsService.list();
          masterSessions = programs.flatMap((p) =>
            (p.sessions ?? []).map((s) => ({
              ...s,
              programCode: p.code,
            })),
          );
        }
      }
    }
    return { masterSessions, conflicts };
  }

  private async gridFor(
    t: Timetable,
    day: number,
    options: ExportOptions,
    nameResolver?: NameResolver,
    source?: SourceKind,
    precomputed?: { masterSessions?: MasterGridSession[]; conflicts?: Conflict[] },
  ): Promise<DayGrid> {
    if (!Number.isInteger(day) || day < 0 || day >= t.days.length) throw new BadRequestException('Jour invalide');
    const requested = source && PRIORITY.includes(source) && t.files.some((f) => f.kind === source) ? source : undefined;
    const kind = requested ?? this.pickSource(t);
    const rows = await this.sessions.find({ where: { timetableId: t.id, source: kind, day } });
    const resolver = nameResolver ?? await this.names.getResolver();
    const roomsUniverse = await this.resolveRoomsUniverse(t);

    let masterSessions: MasterGridSession[] = precomputed?.masterSessions ?? [];
    let conflicts: Conflict[] = precomputed?.conflicts ?? [];

    if (!precomputed && (options.includeMasters || options.highlightConflicts)) {
      const extras = await this.occupancyExtras(t, options);
      masterSessions = extras.masterSessions;
      conflicts = extras.conflicts;
    }

    return buildDayGrid(rows, { days: t.days, slots: t.slots, rooms: roomsUniverse }, day, options, resolver, masterSessions, conflicts);
  }

  async dayGrid(id: string, day: number, nameResolver?: NameResolver, source?: SourceKind, profileId?: string): Promise<DayGrid & { options: ExportOptions }> {
    const t = await this.get(id);
    const { options } = await this.resolveProfile(profileId);
    const grid = await this.gridFor(t, day, options, nameResolver, source);
    // Echo the resolved options so the client preview mirrors the exact layout
    // the server used, even when the profiles list could not be loaded.
    return { ...grid, options };
  }

  async dayDocx(id: string, day: number, nameResolver?: NameResolver, profileId?: string) {
    const t = await this.get(id);
    const { options, profile, isDefault } = await this.resolveProfile(profileId);
    const grid = await this.gridFor(t, day, options, nameResolver);
    return { fileName: dayFileName(grid.dayName, profile, isDefault), buffer: await buildDayDocx(grid, options) };
  }

  async allDocx(id: string, profileId?: string) {
    const t = await this.get(id);
    const { options, profile, isDefault } = await this.resolveProfile(profileId);
    const nameResolver = await this.names.getResolver();

    // Precompute occupancy & conflicts once for all days
    const precomputed = await this.occupancyExtras(t, options);
    const out: { fileName: string; buffer: Buffer }[] = [];
    for (let d = 0; d < t.days.length; d++) {
      const grid = await this.gridFor(t, d, options, nameResolver, undefined, precomputed);
      out.push({ fileName: dayFileName(grid.dayName, profile, isDefault), buffer: await buildDayDocx(grid, options) });
    }
    return out;
  }

  async zip(id: string, profileId?: string) {
    const zip = new JSZip();
    for (const f of await this.allDocx(id, profileId)) zip.file(f.fileName, f.buffer);
    return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  }

  async exportToFolder(id: string, dir: string, profileId?: string) {
    const safeDir = assertSafeExportDirectory(dir);
    const written = publishExportsSafely(safeDir, await this.allDocx(id, profileId));
    return { dir: safeDir, files: written };
  }
}

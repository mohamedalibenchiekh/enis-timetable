# AGENTS.md — Agent Guidelines for ENISo Timetable → Word

## Git Workflow (mandatory)

- Never commit or push to `main`. First: `git switch main && git pull`, then create a branch named
  `feat/<short-kebab-name>` (or `fix/…`, `chore/…`, `docs/…`).
- Small commits using Conventional Commits (feat:, fix:, chore:, ci:, docs:, test:, refactor:).
- Before pushing, run the checks listed below (typecheck, build, tests) and fix failures.
- Push the branch, then open a Pull Request to `main` with `gh pr create` (title in Conventional Commits
  format; body = what changed, how you tested it, risks). If `gh` is not authenticated, print the exact
  PR title and body instead.
- Do not merge the PR. Do not force-push. Do not touch unrelated files.

## Overview

Desktop application converting FET HTML timetables (`*_rooms_*`, `*_teachers_*`, `*_groups_*`) into daily Word (`.docx`) documents (Lundi–Samedi). Replicates the reference layout of `Jeudi.docx`: rooms grouped by bloc (A, B, R + Amphi) × time slots with teacher names in cells. Stack: Electron + Next.js 15 (static export) + NestJS 11 / TypeORM + PostgreSQL (bundled v17 via `embedded-postgres`, or v16 via Docker in dev) + `docx`.

## Architecture

```
apps/
  api/       NestJS 11 backend: src/parser, src/export, src/timetables, src/settings, test/verify.ts
  web/       Next.js 15 frontend: static export to out/, served statically by API in production
  desktop/   Electron shell: manages embedded PostgreSQL, spawns API child process, native dialogs
```

Data flow: FET HTML → `html-parser.ts` → PostgreSQL `sessions` table → `grid-builder.ts` → `docx-builder.ts` → `.docx`.
Global name overrides are stored separately in `teacher_names` and `room_labels`; imported session rows are never edited.

## Commands

Run all commands from repository root unless scoped with `-w`.

- `npm install`: Install monorepo dependencies across all workspaces.
- `npm run build`: Build API (`nest build`) and web (`next build` export).
- `npm run build -w apps/api`: Build NestJS API into `apps/api/dist`.
- `npm run build -w apps/web`: Export static Next.js web app into `apps/web/out`.
- `npm run build -w apps/desktop`: Compile Electron main/preload TypeScript into `apps/desktop/dist`.
- `npm run dev:api`: Start API in watch mode on `http://127.0.0.1:4000` (requires PostgreSQL: `docker compose up -d` using `postgres:16` bound to `127.0.0.1:5432`).
- `npm run dev:web`: Start Next.js dev server on `http://localhost:3000` (proxies `/api` to `:4000`).
- `npm run test:verify -w apps/api -- <html-dir> [out-dir]`: E2E test verifying rooms vs teachers consistency (fails with exit code 1 on mismatch) and generating test DOCX files.
- `npm run stage -w apps/desktop`: Stage compiled API, production node_modules, and web export for packaging.
- `npm run pack` / `npm run dist`: Package desktop application with electron-builder into `apps/desktop/release/`.

## Conventions

- **TypeScript**: Strict mode enabled across all apps. Do not use unchecked `any`.
- **Language**: French for all UI strings and generated Word headers; English for code, identifiers, and comments.
- **Modularity**: Keep `apps/api/src/parser` and `apps/api/src/export` as small, pure functions with no side effects.
- **Name formatting**: Formatting happens in `apps/api/src/export` only; name overrides are applied to grids via the pure `NameResolver`. Keep parser output and the `sessions` table independent of display corrections.
- **Controllers**: Keep controllers lean (HTTP/IPC routing, validation pipes, multipart handling only); place business logic in services.
- **Security**: Bind API and database servers strictly to `127.0.0.1` (including `docker-compose.yml` and `embedded-postgres`). Connecting to an externally managed remote database via `DATABASE_URL` is the only permitted exception and requires explicit user configuration.
- **UI work**: UI work must follow `docs/design/MASTER.md` once adopted; skills live in `.agents/skills/<name>/` with a `SOURCE.md` recording provenance and safety review. Do not add skills without a safety review.

## Domain Rules & Gotchas

- **Rowspan handling**: FET cells use `rowspan` for multi-slot sessions. Parser must track carried slots per day column and duplicate the session across all covered time slots.
- **Detailed split cells**: Multi-activity cells list parallel sessions. For `rooms` view, keep only activities where room matches the table owner. For `teachers` view, keep only activities where the teacher matches the table owner.
- **Detailed cell row order**: Differs by export type:
  - `rooms`: `['room', 'group', 'teacher', 'subject']`
  - `teachers`: `['teacher', 'group', 'subject', 'room']`
  - `groups`: `['group', 'subject', 'teacher', 'room']`
- **Rooms vs Teachers parity**: The rooms view and teachers view must describe identical session sets (`test/verify.ts` cross-checks this and exits with code 1 on mismatch).
- **Time slot overrides**: Header labels support per-day overrides (e.g., `(V: 14:00-15:30)` for Vendredi, `(M/S: 12:00-13:30)` for Mercredi/Samedi). Empty lunch slots display configurable `pauseLabel` (default: `Pause`).
- **Room formatting**: Standardize room labels: `A02` → `A 0-2`, `B12 (Labo Anglais)` → `B 1-2`, `Amphi` → `Amphi` (strip notes in parentheses, insert space and hyphen between block letter and digits).
- **Settings table**: User preferences persist in PostgreSQL `settings` table under `key = 'export'`. The value is now an `ExportProfilesState` (`{ optionsVersion, defaultId, profiles[] }`); a legacy single options object migrates to one "Standard" profile. `normalizeProfilesState`/`normalizeOptions` sanitize stored data (never throw in non-strict mode); strict mode is used on API writes.
- **Export options v2**: `ExportOptions` (`apps/api/src/export/options.ts`) adds `optionsVersion`, per-bloc `id`/`page`, `cellTemplate`, `subjectMode`/`subjectMaxLength`, `groupSeparator`, `cellFontSize`, `detailItalic`/`detailSmaller`, `orientation`, `repeatDayHeader`, `showPageTitle`. `DEFAULT_OPTIONS` + the legacy `{teacher}` template reproduce the historical `Jeudi.docx` layout byte-for-byte via `legacyDocument` in `docx-builder.ts`; any deviation (including `repeatDayHeader: false`, page groups, landscape, page titles or rich cells) switches to `richDocument` (multi-section, rich cells). Section page numbers follow the configured bloc `page` values (`w:pgNumType w:start`), which may be non-contiguous.
- **Cell template engine**: `template.ts` renders `{teacher}` `{group}` `{subjectCode}` `{subject}` `{frequency}` tokens; `\n` = new line. Token values are sentinel-protected and empty tokens leave marks, so separator cleanup only touches punctuation adjacent to an empty token — literal separators elsewhere are preserved. `truncateSubject` counts grapheme clusters (`Intl.Segmenter`), never splitting surrogate pairs. `isLegacyTemplate('{teacher}')` selects the historical per-teacher cell path.
- **Export profiles**: Named option sets managed by `SettingsService` (`listProfiles`/`createProfile`/`updateProfile`/`deleteProfile`/`resolveProfile`) and `SettingsController` (`/api/settings/export-profiles`). Exports accept `?profile=<id>`; `TimetablesService.resolveProfile` resolves the profile once per request and falls back to the default profile, 404ing on unknown ids. DOCX file names come from `dayFileName` (`<Jour>.docx` for the default profile, `<Jour> - <Profil>.docx` otherwise). The legacy `GET/PUT /api/settings/export` reads/writes the default profile only; an empty `blocs` list there resets to the default blocs.
- **Name override tables**: `teacher_names` and `room_labels` store globally scoped normalized keys, the source name associated with each override, and display names. Formatting happens in `apps/api/src/export` only; overrides are applied through `NameResolver`. They persist across timetables and app updates; never write overrides into `sessions`.
- **Backup schema safety**: The TypeORM schema fingerprint test detects entity table and column definition modifications. When entity tables or columns change, developers must bump `BACKUP_SCHEMA_VERSION`, register a migration upgrader in `SCHEMA_UPGRADERS`, and update the committed fingerprint.
- **Version comparison**: the engine (`compare.ts`, `blocks.ts`, `diff.ts`, `keys.ts`, `day-impact` inside `compare.ts`) is pure and deterministic; `CompareService`/`CompareController` handle DB and HTTP. `Timetable.previousTimetableId` links a new import to the version it replaces; it is only accepted on creation, never together with `timetableId`, and the import fails before saving when the two versions share no common view. Compare endpoints live in `CompareController`; the UI tab is `apps/web/components/ComparePanel.tsx` (kept mounted so highlight state survives tab switches). Golden fixture: `apps/api/test/fixtures/v2-compare.golden.json` (regenerate with `test/gen-golden.mts`).

## Packaging Gotchas

- **ASAR disabled (`asar: false`)**: PostgreSQL binaries (`embedded-postgres`) must remain raw executable files on disk; bundling into ASAR breaks execution.
- **`npmRebuild: false`**: Disabled in `apps/desktop/package.json` to prevent electron-builder from breaking prebuilt embedded binaries.
- **Staging workflow (`stage.js`)**: Production dependencies for the API are installed in an external OS temp folder (`os.tmpdir()`) before copying to `stage/api/node_modules`. Running `npm install` inside the workspace prunes root hoisted dependencies.
- **Release directory**: Packaging output artifacts (`.exe`, `.dmg`, `.AppImage`) are written to `apps/desktop/release/`.

## Testing Policy

Every bug fix starts with a failing test.

Before considering any task complete:

1. **Typecheck & Build**: Verify `npm run build` and `npm run build -w apps/desktop` complete with 0 errors.
2. **Data Consistency**: Run `npm run test:verify -w apps/api -- <html-dir>` when parser or grid logic changes; ensure zero discrepancy between rooms and teachers views (fails with non-zero exit code on mismatch).
3. **DOCX Visual Inspection**: When modifying `docx-builder.ts` or layout settings, generate and visually inspect the output `.docx` against `Jeudi.docx` (margins, column widths in twips, background colors, fonts).
4. If a change touches `apps/api/src/export` or the DOCX layout, run `npm run test:visual`, confirm all seven cases ran and passed (not skipped), and review any diff images before committing.

Test commands:

- `npm test`: API unit/integration and web component suites.
- `npm run test:coverage -w apps/api`: API parser/export coverage.
- `npx playwright install chromium`: install the browser required by the Chromium end-to-end suite.
- `npm run test:e2e`: Chromium end-to-end browser suite.
- `npm run test:verify -w apps/api -- <html-dir> [out-dir]`: fixture parity check and sample DOCX generation.

## Do / Don't

- When a UI label or user-visible behaviour changes, update `docs/guide-utilisateur.fr.md` and run `npm run guide:screenshots` (requires Playwright Chromium, LibreOffice Writer, and Poppler `pdftoppm`; see the README's “Documentation utilisateur” section).
- **DO** keep HTTP and DB listeners strictly bound to `127.0.0.1`.
- **DO** write pure, deterministic functions in parser and export modules.
- **DO** ensure database bootstrap is idempotent; never delete the data folder automatically; only one desktop app instance may run against a given data folder.
- **DO** ask before introducing new dependencies or changing package versions.
- **DO** preserve French terminology in timetable entities, exports, and UI strings.
- **DON'T** modify generated directories (`dist/`, `out/`, `.next/`, `stage/`, `release/`, `test-output/`).
- **DON'T** commit secrets, `.env` files, config overrides, or user database directories (`pgdata/`).
- **DON'T** put business logic, file I/O, or database queries directly in NestJS or Electron controllers.
- **DON'T** run raw `npm install` inside workspace subdirectories without understanding monorepo hoisting effects.

## Workflow

### Skill-first workflow (every task: feature, fix, refactor, docs, CI, infra, review)

Before starting any task, do a skill check:

1. List the project skills in `.agents/skills/` (read each `SKILL.md` description), plus any skills or commands your tool provides.
2. If one or more fit, say which and why in one line, read their `SKILL.md` and, when present, their `SOURCE.md` safety record before following it, even if your tool does not load it automatically.
3. If none fit, say "Skill check: none relevant" and continue. Don't search for skills on trivial edits (typo, rename).
4. If the task is non-trivial and no installed skill covers it:
   - Vet each candidate: installs (prefer 1K+), source reputation, repo stars, security audits on skills.sh. Read its `SKILL.md` and every bundled script. Never invent these numbers; write "unknown" if you cannot check.
   - Reject skills that run shell or network commands, ask for API keys, use `@latest`, or conflict with this repo's pinning rules.
   - Show a short list: name, source, installs, stars, audits, what it does, risks, install command. Propose installing or following it, and wait for my approval. If declined, continue the task without the new skill rather than blocking. Don't install, run or follow a new skill before approval.
5. After approval, install it in the project only (never `-g`), on its own branch: `npx skills@1.12.2 add <owner/repo> -a codex -s <skill> --copy -y`. Check that it landed in `.agents/skills/`. Commit it with `skills-lock.json` in its own PR.
6. Scripts bundled with already-installed, safety-reviewed skills (a `SOURCE.md` is present) may run without separate approval. Never run a script bundled with a skill that has not been safety-reviewed unless I approve it separately.

Start every task reply with the skill-check line.

## Release rules

- Never edit generated `latest*.yml` update metadata by hand.
- Never reuse a release tag.
- `apps/desktop/package.json` version must exactly match the pushed `vX.Y.Z` tag (without the leading `v`).
- Every PR with a user-visible change adds a line under `[Unreleased]` in `CHANGELOG.md` (French, plain language).

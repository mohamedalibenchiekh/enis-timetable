# ENISo design system — PROPOSAL

> **Status: PROPOSAL ONLY.** This document and `tokens.css` are not adopted yet and are not imported by the application. `AGENTS.md` says UI work must follow this file **once adopted**. No production CSS, component, or export code is changed by this PR.

## Context

ENISo is a desktop tool for school administrators who repeat a precise, high-stakes workflow: import FET HTML, inspect dense day grids, correct names, generate Word/PDF files, compare versions and restore backups. The interface must feel calm and trustworthy rather than promotional. It must stay readable at 1280 px and usable at 800 px, support long lists and dense timetable tables, and keep French wording consistent.

The Word/PDF output is the deliverable. UI styling must never alter the legacy `Jeudi.docx` layout; this proposal only concerns the Electron/Next.js shell.

## Source of the direction (ui-ux-pro-max)

Searches were run with the vendored skill on 2026-11-28 using Python 3.14.3. Results are recommendations, not instructions.

| Query | Mode | Verified result used |
| --- | --- | --- |
| `internal operations dashboard administration` | `--design-system --density 8 --variance 2 --motion 2` | Style **Minimalism & Swiss Style**: “Enterprise apps, dashboards, documentation sites, SaaS platforms, professional tools”, light + dark supported, low accessibility risk when contrast/keyboard/focus/reduced-motion are respected. Typography **Fira Code + Fira Sans**, mood “dashboard, data, analytics, code, technical, precise”, best for “Dashboards, analytics, data visualization, admin panels”. Dials: variance 2 (centred/minimal), motion 2 (subtle), density 8 (dense/dashboard). |
| `school administration timetable desktop dense tables` | `--design-system` (first attempt) | Same style and blue palette, but the returned pattern was **Hero + Features + CTA** (a landing-page pattern). Rejected as off-topic for a desktop administration tool. |
| `dense data table scanability` | `--domain ux` | Top match **Table Handling**: use an overflow wrapper or card layout; never let wide tables break the layout. Secondary match **Bulk Actions**: prefer multi-select and a bulk action bar over repeated per-row actions. |
| `calm trustworthy administration palette` | `--domain color` | Top match **Healthcare App** (“Calm cyan + health green”) and #4 **Senior Care/Elderly** (“Calm blue + reassuring green”). Used as support for a restrained blue/green palette, not copied verbatim. |
| `readable compact interface typography` | `--domain typography` | #2 **Corporate Trust** (“corporate, trustworthy, accessible, readable, professional, clean”) and #5 **Academic/Research** (Atkinson Hyperlegible for accessibility). Used to justify readable sans-serif with an accessibility-first fallback. |
| `accessible inline validation errors` | `--stack nextjs` | Generic Next.js error-boundary/security guidance; not used for visual styling. Form feedback rules below come from the bundled UX priorities and `references/quick-reference.md`. |

Adaptations made deliberately:

- Use **Fira Sans** for both headings and body. The skill’s Fira Code heading suggestion is too “code editor” for school staff; `ui-monospace` is reserved for room codes, time slots and IDs.
- Keep the generated blue/orange functional palette, but make orange an **accent only** (never a primary action). The generated “Hero + Features + CTA” pattern is discarded.
- Use density 8 spacing (8–32 px) for tables and lists, with 44 px minimum hit targets for controls.

## Principles

1. **Calm, not marketing.** No hero sections, gradients, large illustrations or decorative motion. One primary action per screen.
2. **Trust through precision.** Stable row heights, predictable labels, explicit save confirmations, visible source/filename context, and reversible destructive actions.
3. **Dense but legible.** Tables may be compact; text must not be. Minimum body size 14 px, preferred 15–16 px, line-height 1.45–1.6. Room codes and time slots use tabular/monospace figures.
4. **French-first and consistent.** Keep the existing French labels (“Importer”, “Noms”, “Sauvegardes”, “Télécharger…”, “Jours à rééditer”). Do not introduce English microcopy.
5. **Keyboard and screen-reader parité.** Every action reachable by keyboard, visible focus ring, no colour-only status, dialogs with accessible names and focus return.
6. **Preview is a window into the document.** The day preview and generated Word/PDF must agree visually in content, not in chrome; UI tokens do not leak into `.docx`.

## Tokens

See `docs/design/tokens.css` for the full CSS-variable proposal. Semantic names, never raw hex in components:

| Token | Light value | Purpose |
| --- | --- | --- |
| `--color-primary` / `--color-on-primary` | `#2563EB` / `#FFFFFF` (5.17:1) | Main actions, selected tab underline, links |
| `--color-background` / `--color-foreground` | `#F8FAFC` / `#1E293B` (13.98:1) | App canvas / body text |
| `--color-card` / `--color-card-foreground` | `#FFFFFF` / `#1E293B` (14.63:1) | Panels, table surface, dialogs |
| `--color-muted` / `--color-muted-foreground` | `#E9EFF8` / `#475569` (6.56:1) | Secondary surfaces, helper text |
| `--color-border` | `#E2E8F0` | Table rules, input borders, dividers |
| `--color-accent` | `#EA580C` | Rare emphasis only (badge, “new version” marker) |
| `--color-destructive` / `--color-on-destructive` | `#DC2626` / `#FFFFFF` (4.83:1) | Delete, replace-all restore |
| `--color-ring` | `#2563EB` | 2 px focus ring with 2 px offset |

Dark mode values are defined under `@media (prefers-color-scheme: dark)` in `tokens.css`; measured pairs there are foreground/background 15.89:1, muted foreground/muted 7.78:1, on-primary/primary 7.25:1, destructive/card 6.18:1. Both modes meet WCAG AA for normal text.

Spacing scale (density 8): `--space-xs` 2 px, `--space-sm` 4 px, `--space-md` 8 px, `--space-lg` 12 px, `--space-xl` 16 px, `--space-2xl` 24 px, `--space-3xl` 32 px. Table rows: 36 px compact / 44 px comfortable; controls never smaller than 44 × 44 px.

## Component and layout patterns

### Shell and navigation

- Left sidebar 240 px at ≥1024 px, 72 px icon rail at 800–1023 px with tooltips and visible labels on focus; never hide labels without an accessible name.
- Current section marked by a 3 px primary left bar **and** bold text (`aria-current="page"`), not colour alone.
- Page header: `H1` in Fira Sans 20–24 px/600, followed by one short French description and the primary action on the right. Avoid sticky headers taller than 72 px.

### Dense tables and long lists

- Wrap every wide table in `overflow-x: auto` with a focusable container and an sr-only hint (“Faites défiler horizontalement pour voir toutes les colonnes”). No page-level horizontal scroll at 1280 px; at 800 px the table scrolls inside its panel.
- Sticky table header with `--color-card` background and 1 px bottom border. zebra rows use `--color-muted` at low emphasis; selection uses a 2 px primary inset ring plus a background tint.
- Column alignment: room codes, times and counts are tabular (`font-variant-numeric: tabular-nums`, monospace for codes). Teacher/group names remain left aligned.
- For lists over ~50 rows, provide search/filter first and virtualisation later if measurement shows jank. Bulk selection + one action bar replaces repeated row buttons.

### Forms and feedback

- Visible `<label>` above each field. Helper text below in `--color-muted-foreground`. Error text immediately below the field, with `aria-describedby` and `aria-invalid`; also show a short summary at the top of a long form.
- Buttons: primary filled, secondary outlined, tertiary text. Destructive actions require confirmation stating exactly what will be replaced. Never rely on placeholder-only labels.
- Async operations (import, DOCX/ZIP generation, restore) show an inline spinner **and** a textual status (“Import en cours…”, “Génération de 6 fichiers…”). Keep the previous content visible; reserve space to avoid layout shift.
- Success is a plain-language toast with the file/day named; errors include the next action (“Réessayer”, “Voir le détail”).

### Dialogs, tabs and previews

- Dialogs have a title, `role="dialog"`, `aria-modal`, focus moved to the first control and returned to the trigger on close. Escape always closes without saving.
- Tabs use `role="tablist"`/`aria-selected`; both 1280 px and 800 px keep all tab labels readable (horizontal scroll inside the tab strip if needed).
- Word/PDF preview panes use a subtle `--color-muted` background so the white document page is obvious. Zoom controls are labelled and keyboard reachable. Do not restyle the document content itself.

### Empty, loading and error states

- Empty import: “Aucun emploi du temps importé. Déposez les fichiers HTML FET ici.” with the drop zone and a direct link to the guide.
- Empty names/backup/compare: one sentence explaining why it is empty and the single action that fills it. No giant illustration.
- Loading: skeleton rows matching the eventual table shape; announce completion in an `aria-live="polite"` region.
- Error: state what failed, what was preserved, and one recovery action. Never a bare “Erreur 500”.

### Motion and focus

- Transitions 150–250 ms on hover/focus only; no entrance animations for data tables. `prefers-reduced-motion: reduce` disables non-essential motion.
- Focus ring: 2 px `--color-ring`, 2 px offset, never removed. On dark surfaces use the dark `--color-ring`.

## Anti-patterns

- Emoji as icons; icon-only buttons without `aria-label`.
- Grey-on-grey helper text, tiny <12 px copy, raw hex literals in components.
- Fixed-width containers that cause page-level horizontal scroll.
- Colour-only status (green/red dots without text).
- Instant state changes with no feedback on long operations.
- Marketing copy, hero sections, decorative parallax, or GSAP scroll reveals in the admin shell.

## Adoption path

Adoption is a separate decision from this PR. The small UI branches proposed at the end of `docs/design/ui-audit.md` are the intended order. Each branch should state which tokens it uses, keep French copy, and include 1280 px and 800 px screenshots plus a keyboard pass before merge.

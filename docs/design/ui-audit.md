# Audit UI — ENISo

**Date :** 28 novembre 2026  
**Statut :** proposition. Aucun code d’application n’est modifié par cette PR.  
**Référentiel :** `web-design-guidelines` (instantané intégré, `references/command.md`) et `docs/design/MASTER.md` (proposition).

## Méthode

1. `npm run build` puis exécution de l’API déjà compilée avec une base PostgreSQL jetable (`enis_screenshots`) et `WEB_DIR=apps/web/out`.
2. Capture Playwright Chromium, pleine page, en `colorScheme: light` **et** `dark`, aux largeurs **1280 px** et **800 px**.
3. 11 écrans par combinaison, soit **44 captures**. Les fichiers sont conservés hors dépôt dans :
   `C:\Users\moham\AppData\Local\Temp\opencode\ui-audit-screens\`
4. Mesure automatique des couleurs calculées, des tailles de police, des rapports de contraste WCAG 2.1, des cibles tactiles, de la sémantique et du débordement horizontal via `getComputedStyle` / `getBoundingClientRect`.
5. Les rapports de contraste sont calculés en sRGB avec la formule WCAG relative luminance ; arrondis à deux décimales. Seuil normal : **4,5:1** ; seuil grand texte : **3:1**.

Les captures ont été produites et mesurées automatiquement. Une revue humaine à l’œil reste nécessaire pour valider l’équilibre visuel, notamment les panneaux denses et les pop-ups natifs Electron non capturables en DOM.

## Écrans capturés

| # | Écran | Sélecteur / route | Fichiers |
| --- | --- | --- | --- |
| 01 | Import (accueil, vide) | `/`, `+ Importer` | `{1280,800}-{light,dark}-01-import.png` |
| 02 | Analyse avant import | bouton `Analyser les fichiers` | `{1280,800}-{light,dark}-02-import-analysis.png` |
| 03 | Aperçu du jour | `table.grid` après import | `{1280,800}-{light,dark}-03-day-preview.png` |
| 04 | Options du document Word | `Options du document Word` | `{1280,800}-{light,dark}-04-options.png` |
| 05 | Changements (vide) | onglet `Changements` | `{1280,800}-{light,dark}-05-compare-empty.png` |
| 06 | Noms | onglet `Noms` | `{1280,800}-{light,dark}-06-names.png` |
| 07 | Changements (peuplé) | import d’une v2 liée à la v1 | `{1280,800}-{light,dark}-07-compare-populated.png` |
| 08 | Mastères (import) | onglet `Mastères` | `{1280,800}-{light,dark}-08-masters-import.png` |
| 09 | Sauvegardes | `/sauvegardes/` | `{1280,800}-{light,dark}-09-backups.png` |
| 10 | Fenêtre de nouveautés | `/nouveautes/?upTo=1.2.0` | `{1280,800}-{light,dark}-10-update-dialog.png` |
| 11 | Guide utilisateur | `/aide/` | `{1280,800}-{light,dark}-11-help.png` |

Mesures détaillées : `metrics.json`, `deep-metrics.json`, `findings.json` dans le même dossier.  
Les pop-ups natifs Electron (sélection de dossier, confirmation système) et les `confirm()` du navigateur ne sont pas des nœuds DOM et n’ont pas pu être capturés ; ils sont exclus de l’audit visuel.

## Constat global

Points positifs à préserver :

- Aucun débordement horizontal de page sur les 44 captures (`scrollWidth === innerWidth` partout), y compris à 800 px.
- Corps de texte à 13,94:1 sur fond clair et 14,87:1 sur fond sombre.
- Bouton primaire à 5,42:1 (clair) et 6,76:1 (sombre).
- En-têtes de créneau (11,51:1) et cellules de bloc (18:1) lisibles.
- Sentence de changement hiérarchisée (`H1>H2>H2>H2>H3…`) et libellés français cohérents sur les écrans audités.
- Aucun bouton icône sans nom accessible détecté.

---

## Constats par gravité

### Gravité élevée

#### H1 — Lien du guide invisible en mode sombre — [accessibilité] [couleur/contraste]

- **Fichier :** `apps/web/components/ImportPanel.tsx:127` ; aucune règle globale pour `a` dans `apps/web/app/globals.css:47-71`.
- **Capture :** `1280-dark-01-import.png`, `800-dark-01-import.png`.
- **Mesure :** couleur calculée `rgb(0,0,238)` sur panneau `rgb(28,34,41)` → **1,71:1** (échec ; seuil 4,5:1). En clair, le même lien est à 9,4:1, ce qui masque le problème.
- **Impact :** l’unique lien d’aide du premier écran devient presque illisible quand le système est en thème sombre.
- **Correctif :** définir globalement `a { color: var(--accent); text-decoration-thickness: 1px; text-underline-offset: 2px; }`. Le `--accent` sombre actuel `#5aa2e8` donne **5,93:1** sur le panneau sombre. Supprimer tout `color: blue` implicite du navigateur.

#### H2 — Rapport d’analyse illisible en mode sombre — [accessibilité] [couleur/contraste] [états]

- **Fichier :** `apps/web/components/ImportPanel.tsx:347-361` (quatre tuiles de statistiques), avec des surfaces fixes aussi en `:257-335`.
- **Capture :** `1280-dark-02-import-analysis.png`, `800-dark-02-import-analysis.png`.
- **Mesure :** texte clair `rgb(230,235,241)` sur fond forcé `#f8fafc` → **1,15:1** ; libellés `--muted` `rgb(147,160,176)` sur le même fond → **2,54:1**. En clair, les libellés sont à 4,41:1, déjà sous le seuil.
- **Impact :** le rapport d’analyse, pourtant bloquant avant import, devient illisible en sombre.
- **Correctif :** remplacer tous les hex inline par des classes sémantiques utilisant `var(--panel)`, `var(--muted)`, `var(--danger)` et `var(--warning)`. Cibles : ≥ 4,5:1 dans les deux thèmes. Ajouter un test de contraste sur ces surfaces.

#### H3 — En-tête de jour rouge sur vert — [accessibilité] [couleur/contraste] [aperçu]

- **Fichier :** `apps/web/app/globals.css:279-282` ; miroir volontaire dans `apps/api/src/export/docx-builder.ts:10` et `apps/api/src/export/compare-docx.ts:9`.
- **Capture :** `1280-light-03-day-preview.png`, `1280-dark-03-day-preview.png`, `800-*-03-day-preview.png`.
- **Mesure :** `#ff0000` sur `#c2d69b` → **2,55:1** ; échec même pour du grand texte (20 px, seuil 3:1).
- **Impact :** le nom du jour, premier repère de la grille, est faible dans les deux thèmes.
- **Correctif :** changer `dayText` de `FF0000` vers `14532D` (**5,81:1**) **dans l’aperçu et les exports Word comparés**, puis régénérer/inspecter les DOCX (`npm run test:visual`). Si la fidélité au document historique prime, prévoir un mode « contraste renforcé » plutôt qu’un changement silencieux du `.docx`.

#### H4 — Liste d’emplois du temps sélectionnable seulement à la souris — [accessibilité] [clavier]

- **Fichier :** `apps/web/app/page.tsx:116` (`<li onClick>`).
- **Capture :** `1280-light-01-import.png`, `1280-light-03-day-preview.png`.
- **Constat :** le `<li>` n’est ni focusable ni actionné par Entrée/Espace ; l’état actif est porté par une classe CSS seule.
- **Impact :** un utilisateur au clavier ne peut pas changer d’emploi du temps, ni percevoir l’élément courant autrement que par la couleur.
- **Correctif :** mettre un `<button>` à l’intérieur du `<li>`, ajouter `aria-current={t.id === selId ? 'true' : undefined}`, conserver le libellé et la date, et déplacer le gestionnaire sur le bouton.

#### H5 — Champ « Nom » sans étiquette — [accessibilité] [formulaires]

- **Fichier :** `apps/web/components/ImportPanel.tsx:190-195`.
- **Capture :** `1280-light-01-import.png`, `1280-dark-01-import.png`.
- **Constat :** aucun `<label>`, `aria-label` ou `aria-labelledby` ; seul le placeholder `Nom (facultatif) — ex. S1 2026-2027` est présent. Le contrôle a été détecté comme non étiqueté par la mesure DOM.
- **Impact :** le nom du fichier lu par les lecteurs d’écran est vide ; le placeholder disparaît à la saisie.
- **Correctif :** `<label htmlFor="import-name">Nom (facultatif)</label>` et déplacer l’exemple dans un texte d’aide associé par `aria-describedby`. Les champs `input[type=file]` masqués sont acceptables car la zone de dépôt `role="button"` avec `tabindex="0"` est le véritable contrôle.

---

### Gravité moyenne

#### M1 — Hiérarchie typographique trop serrée et textes très petits — [typographie] [accessibilité]

- **Fichier :** `apps/web/app/globals.css:47-70` (`h1` 16 px, `h2` 18 px, `.small` 12 px), `apps/web/components/ComparePanel.tsx:122,130` et `apps/web/app/globals.css:751-754` (libellés à `0.85rem` ≈ 11,9 px), `apps/web/components/ImportPanel.tsx:222` (≈ 11,7 px).
- **Capture :** `1280-light-01-import.png`, `*-05-compare-empty.png`, `*-07-compare-populated.png`.
- **Mesure :** corps 14 px / 20,3 px ; `H1` 16 px, `H2` 18 px ; plusieurs textes à 11,7–12 px. Le contraste des petits textes est en plus de 4,26:1 sur fond clair (voir M2).
- **Impact :** les titres ne hiérarchisent pas assez les écrans denses et les aides deviennent pénibles à lire.
- **Correctif :** adopter la proposition `MASTER.md` : `H1` 20–24 px, `H2` 18–20 px, corps 15 px, `.small` 13 px minimum, interlignage 1,5. Appliquer d’abord aux en-têtes et aux libellés de formulaire, avant les cellules de grille qui doivent rester compactes.

#### M2 — Texte secondaire sous le seuil de contraste — [couleur/contraste] [typographie]

- **Fichier :** `apps/web/app/globals.css:5` (`--muted: #6a7686`) et `:65-70`, surfaces d’analyse dans `ImportPanel.tsx:347-361`.
- **Capture :** `1280-light-03-day-preview.png`, `1280-light-02-import-analysis.png`.
- **Mesure :** `--muted` sur fond applicatif `#f4f6f8` → **4,26:1** ; sur les tuiles d’analyse `#f8fafc` → **4,41:1**. Le clair est donc sous 4,5:1, le sombre passe à 6,70:1.
- **Impact :** dates, compteurs et aides sont les premiers éléments à devenir flous.
- **Correctif :** `--muted: #475569` clair → **6,99:1** sur `#f4f6f8` et **7,58:1** sur blanc ; conserver `#93a0b0` en sombre (6,70:1 mesuré). Valeurs déjà reprises dans `docs/design/tokens.css` à l’exception du fond exact.

#### M3 — Statuts asynchrones non annoncés — [formulaires] [états] [accessibilité]

- **Fichier :** `apps/web/components/ImportPanel.tsx:246,414` (`Import en cours…`), `apps/web/app/page.tsx:143,179` (`error` / `status`), `apps/web/app/sauvegardes/page.tsx:73,285,498` (erreurs et chargements).
- **Capture :** `*-01-import.png`, `*-02-import-analysis.png`, `*-09-backups.png`.
- **Constat :** aucun `aria-live` / `role="status"` sur ces zones. Seuls `UpdateBanner.tsx:73,88` et `NamesPanel.tsx:232,234` en possèdent.
- **Impact :** une importation, une génération de ZIP ou une restauration silencieuse n’est pas annoncée aux lecteurs d’écran.
- **Correctif :** enrober chaque message dans `<p role="status" aria-live="polite">` (ou `aria-live="assertive"` pour les erreurs bloquantes), réserver la hauteur pour éviter le décalage, et conserver le contenu précédent pendant l’opération.

#### M4 — Grille large non parcourable au clavier — [clavier] [accessibilité] [layout]

- **Fichier :** `apps/web/components/DayPreview.tsx:42-54`, `apps/web/app/globals.css:257-263,264-292`.
- **Capture :** `800-light-03-day-preview.png`, `800-dark-03-day-preview.png`.
- **Constat :** `.gridwrap` a `overflow-x: auto` mais pas `tabindex` ; `table.grid` n’a ni `<caption>` ni `th[scope]`. Le tableau a `min-width: 760px`.
- **Mesure :** pas de débordement de page à 800 px, mais le défilement horizontal interne n’est pas atteignable au clavier.
- **Impact :** les colonnes droites sont inaccessibles sans souris ; la relation en-tête/cellule est implicite pour les lecteurs d’écran.
- **Correctif :** `<div className="gridwrap" tabIndex={0} role="region" aria-label="Aperçu du jour — défilement horizontal">`, `scope="col"` sur les en-têtes de créneau, `scope="row"` sur les libellés de bloc, et un `<caption>` visuellement masqué.

#### M5 — Anneau de focus non défini dans l’application — [clavier] [accessibilité]

- **Fichier :** `apps/web/app/globals.css:488-493` (guide seulement), `:881-882` (highlight de comparaison seulement).
- **Capture :** `*-04-options.png`, `*-06-names.png`, `*-09-backups.png`.
- **Constat :** aucune règle `:focus-visible` globale ; le focus repose sur le style navigateur, avec un anneau rouge `#ff4d4f` seulement dans le guide.
- **Impact :** le focus est incohérent entre le guide et l’application, et peu visible sur les fonds sombres.
- **Correctif :** règle globale `:focus-visible { outline: 2px solid var(--color-ring); outline-offset: 2px; }` avec `--color-ring` clair `#2563EB` / sombre `#60A5FA` (7,25:1 sur le primaire sombre). Ne jamais retirer l’outline.

#### M6 — Pas de lien d’évitement dans l’application principale — [accessibilité] [clavier]

- **Fichier :** `apps/web/app/page.tsx:108` ; le guide possède déjà son skip link.
- **Capture :** `1280-light-03-day-preview.png`.
- **Constat :** `skipLink: false` dans la mesure DOM de la page principale.
- **Impact :** la navigation répétitive (sidebar + onglets) doit être traversée avant d’atteindre la grille.
- **Correctif :** ajouter `<a className="skip-link" href="#contenu">Aller au contenu</a>` avant `.app`, `id="contenu"` sur `<main>`, avec un style masqué hors focus.

#### M7 — Avertissements et erreurs sans style sémantique — [formulaires] [états] [couleur/contraste]

- **Fichier :** `apps/web/components/ImportPanel.tsx:331,380,387` ; même motif dans `apps/web/components/ProgramsPanel.tsx:504`.
- **Capture :** `1280-light-02-import-analysis.png`.
- **Constat :** les classes `text-amber-700` et `text-red-700` n’existent dans aucune feuille de style. Les avertissements/erreurs reprennent donc la couleur de texte normale, sauf dans les quelques blocs avec couleur inline.
- **Impact :** la gravité n’est pas distinguable d’un simple message ; le contraste des alertes n’est pas garanti.
- **Correctif :** créer `.text-warning` / `.text-danger` à partir des tokens (ex. `#92400e` sur `#fffbeb` → **6,84:1**, `#991b1b` sur `#fef2f2` → **7,60:1**) et remplacer les classes fantômes. Vérifier aussi le thème sombre.

#### M8 — Surfaces codées en dur qui cassent le thème sombre — [layout/spacing] [couleur/contraste]

- **Fichier :** `apps/web/components/GlobalConflictsPanel.tsx:63-67,111-118,156-186` ; `apps/web/components/ProgramEditorGrid.tsx:732,788,804` ; `apps/web/components/ProgramsPanel.tsx:856`.
- **Capture :** `1280-dark-07-compare-populated.png`, `1280-dark-08-masters-import.png`, `1280-light-04-options.png`.
- **Constat :** fonds `#f8fafc`, `#f0fdf4`, `#fff3cd`, `#dcfce7` etc. appliqués en inline, sans équivalent sombre.
- **Impact :** panneaux clairs au milieu d’une interface sombre, avec un contraste imprévisible selon le texte hérité.
- **Correctif :** déplacer ces valeurs dans `globals.css` sous forme de classes sémantiques utilisant les tokens de `docs/design/tokens.css` ; supprimer les styles inline de couleur.

---

### Gravité faible

#### L1 — Aperçu en Times New Roman — [typographie] [aperçu]

- **Fichier :** `apps/web/app/globals.css:268-270` ; `apps/api/src/export/docx-builder.ts` utilise la même police pour le document.
- **Capture :** `1280-light-03-day-preview.png`.
- **Constat :** choix intentionnel pour refléter le `.docx`. La proposition `MASTER.md` recommande Fira Sans pour l’interface, mais **pas** pour le contenu du document.
- **Correctif :** ne pas modifier dans une branch UI. Si une police d’aperçu distincte est souhaitée, la rendre explicite (« aperçu simplifié ») et ne jamais changer le Word historique sans validation visuelle.

#### L2 — Espacement dense mais régulier — [layout/spacing]

- **Fichier :** `apps/web/app/globals.css:118-136` (boutons 7px/13px), `:156-162` (cartes 22px), `:263` (grille 14px).
- **Capture :** `*-04-options.png`, `*-06-names.png`, `*-09-backups.png`.
- **Constat :** les panneaux restent alignés et aucun débordement de page n’est mesuré. Les boutons font environ 34 px de haut, sous la cible de 44 px proposée.
- **Correctif :** porter progressivement les contrôles à 44 px de haut dans les branches UI, sans modifier la hauteur des lignes de grille (36 px compact / 44 px confortable dans la proposition).

#### L3 — Copie française — [French copy]

- **Fichier :** libellés observés dans `apps/web/app/page.tsx:111-206`, `ImportPanel.tsx:120-134`, `OptionsPanel.tsx:102-203`, `NamesPanel.tsx`, `sauvegardes/page.tsx`.
- **Capture :** les 11 écrans.
- **Constat :** aucun anglais utilisateur visible ; les termes « Importer », « Noms », « Sauvegardes », « Changements », « Télécharger », « Jours à rééditer » sont cohérents. Les seules chaînes techniques viennent des fixtures (`Fixture test data`, `FET v6.20.3`) et n’appartiennent pas à l’UI.
- **Correctif :** conserver ces termes dans les branches proposées ; ne pas traduire les noms de profils techniques ni les identifiants.

---

## Index par catégorie

| Catégorie | Constats |
| --- | --- |
| Accessibilité | H1, H2, H3, H4, H5, M1, M3, M4, M5, M6 |
| Layout / spacing | M4, M8, L2 |
| Typographie | M1, M2, L1 |
| Couleur / contraste | H1, H2, H3, M2, M7, M8 |
| Formulaires / feedback | H5, M3, M7 |
| Empty / loading / error states | H2, M3, M7 |
| Clavier | H4, M4, M5, M6 |
| Copie française | L3 (aucun correctif bloquant) |

---

## Branches UI proposées (5 maximum, indépendantes)

Chaque branche doit rester petite, ouvrir une seule PR vers `main`, inclure des captures 1280 px et 800 px en clair et sombre, et faire un passage clavier avant fusion. Aucune de ces branches n’est incluse dans cette PR.

### 1. `fix/ui-accessible-tokens`

- **Fichiers :** `apps/web/app/globals.css` uniquement.
- **Écrans :** import, aperçu du jour, options, noms, sauvegardes.
- **Change :** couleur des liens, `--muted` renforcé, `:focus-visible` global, petite montée de la hiérarchie des titres.
- **Résultat attendu :** lien d’aide lisible en sombre (≥ 5,9:1), textes secondaires ≥ 4,5:1, anneau de focus visible partout.

### 2. `fix/ui-import-feedback`

- **Fichiers :** `apps/web/components/ImportPanel.tsx` uniquement.
- **Écrans :** import et analyse avant import.
- **Change :** label du champ « Nom », surfaces du rapport tokenisées, classes d’avertissement/d’erreur réelles, `role="status"` sur les messages.
- **Résultat attendu :** rapport lisible dans les deux thèmes, champ nommé pour les lecteurs d’écran, progression annoncée.

### 3. `fix/ui-keyboard-navigation`

- **Fichiers :** `apps/web/app/page.tsx`, `apps/web/components/DayPreview.tsx`.
- **Écrans :** accueil, aperçu du jour, changements.
- **Change :** boutons dans la liste des emplois du temps, `aria-current`, skip link, `.gridwrap` focusable, `scope` et `<caption>` sur la grille.
- **Résultat attendu :** parcours complet au clavier jusqu’à la dernière colonne, élément courant explicite.

### 4. `fix/ui-dark-hardcoded-surfaces`

- **Fichiers :** `GlobalConflictsPanel.tsx`, `ProgramEditorGrid.tsx`, `ProgramsPanel.tsx`.
- **Écrans :** mastères, conflits globaux, options.
- **Change :** remplacer les hex inline par les classes de tokens.
- **Résultat attendu :** aucun panneau blanc « fugitif » en thème sombre ; contraste vérifié sur chaque état.

### 5. `fix/ui-day-header-contrast`

- **Fichiers :** `globals.css`, `apps/api/src/export/docx-builder.ts`, `apps/api/src/export/compare-docx.ts` (+ fixtures visuelles si nécessaire).
- **Écrans :** aperçu du jour et DOCX générés.
- **Change :** `FF0000` → `14532D` pour le texte du jour, côté aperçu **et** côté export.
- **Résultat attendu :** 5,81:1 au lieu de 2,55:1. **Risque :** modifie le rendu Word historique ; exige `npm run test:visual`, les sept cas non ignorés, et validation humaine avant fusion.

## Ce que le propriétaire doit vérifier à l’œil

1. Ouvrir les captures `1280-dark-01-import.png` et `800-dark-01-import.png` : le lien « Ouvrir le guide d’utilisation » doit rester lisible après correctif.
2. Comparer `1280-light-02-import-analysis.png` et `1280-dark-02-import-analysis.png` : les quatre compteurs doivent avoir le même fond que le panneau dans les deux thèmes.
3. Regarder `*-03-day-preview.png` à 800 px : la grille doit défiler dans son cadre sans faire défiler la page.
4. Parcourir l’onglet « Noms » et les options au clavier : l’anneau de focus doit être visible sur chaque contrôle.
5. Ouvrir un `.docx` généré après la branche 5 : la couleur du jour doit être validée dans le document réel, pas seulement dans l’aperçu.
6. Vérifier les fenêtres natives Electron (dossier de destination, confirmation de remplacement) qui ne figurent pas dans les captures DOM.

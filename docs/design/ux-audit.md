# Audit UX — Emplois du temps ENISo

**Date :** 2 décembre 2026  
**Branche :** `docs/ux-audit` (créée depuis `main` à jour)  
**Statut :** audit uniquement — aucun code d’application ni modèle Word modifié.  
**Référentiels utilisés :** `.agents/skills/ui-ux-pro-max`, `.agents/skills/web-design-guidelines` et `docs/design/MASTER.md`.

---

## 1. Périmètre, branches UI et hypothèses

### 1.1 État des branches UI par rapport à `main`

- **Fusionnées dans `main` :**
  - `fix/ui-accessible-tokens` (PR #65)
  - `fix/ui-keyboard-navigation` (PR #66)
  - `fix/ui-import-feedback` (PR #67)
  - `fix/ui-dark-hardcoded-surfaces` (PR #72)
  - `feat/ui-shell-refresh` (PR #73)
- **Non fusionnée (non encore créée) :**
  - `fix/ui-day-header-contrast` (proposée en #5 dans `docs/design/ui-audit.md`, modifiant `FF0000` → `14532D` sur l’en-tête du jour dans `globals.css`, `docx-builder.ts` et `compare-docx.ts`).
  - *(Hors périmètre UI : `fix/electron-builder-electron-version` est une branche locale non fusionnée.)*

Conformément à la consigne, les constats visuels et d’accessibilité déjà couverts par `docs/design/ui-audit.md` (contrastes de base, anneau de focus, lien d’évitement, accessibilité clavier de `.tlist` et `.gridwrap`, surfaces sombres codées en dur) ne sont pas répétés ici.

### 1.2 Utilisateur cible et hypothèses

- **Profil utilisateur :** responsable administratif ou enseignant non-développeur chargé de produire rapidement des emplois du temps Word (`.docx`) justes en début de semestre ou lors de mises à jour urgentes en cours de semestre.
- **Environnement supposé :** application de bureau Electron sous Windows (1280×800 ou fenêtre ≥ 900×600), interface en français, exports FET (HTML, CSV, PDF) et fichiers Word/PDF de mastères.
- **Données et confidentialité :** `ENIS_PRIVATE_DATA` n’a pas été lu ; aucun nom réel de personne ne figure dans cet audit. Les observations dynamiques reposent sur les jeux d’essai synthétiques du dépôt (`apps/api/test/fixtures/`) et sur des fichiers synthétiques anonymisés.
- **Cadrage des compétences :** `ui-ux-pro-max` et `web-design-guidelines` guident la prévention de perte de données, la clarté des états, la récupération sur erreur, les transitions respectant `prefers-reduced-motion` et l’usage de composants modaux accessibles réutilisables (au lieu de `window.prompt` / `window.confirm`), dans le respect de `docs/design/MASTER.md` (« Calm, not marketing »).

### 1.3 Méthode d’observation

- **Tests exécutés en direct (`Observé`) :** compilation existante (`apps/api/dist/main.js` + `apps/web/out/index.html` — `next build` bloqué dans le bac à sable Windows par une erreur de jonction NTFS Turbopack sur `jsdom`, donc exécution directe sur les artéfacts compilés de `main` alignés sur le code source lu), base PostgreSQL embarquée jetable et parcours automatisé Playwright Chromium couvrant les 8 parcours et les cas d’échec (mauvais fichier, import en double, annulation/re-sélection de fichier, serveur indisponible).
- **Analyse statique (`Inféré`) :** lecture complète du frontend (`apps/web/app/`, `apps/web/components/`, `apps/web/lib/api.ts`), du shell Electron (`apps/desktop/src/`) et des contrôleurs/services API (`apps/api/src/`). Les comportements spécifiques aux boîtes de dialogue natives Electron (`window.prompt`, `dialog.showOpenDialog`, `autoUpdater`) qui ne peuvent pas être déclenchés dans Chromium seul sont marqués **Inféré**.

---

## 2. Parcours utilisateurs et comptage des clics

> **Convention de comptage :** « clics UI » compte uniquement les clics dans l’interface de l’application (hors sélecteur de fichiers Windows et confirmation système). Les interactions OS sont indiquées entre parenthèses (`+ sélecteur OS`).

### Parcours 1 — Premier lancement sans données

1. Ouverture de l’application : le splash Electron s’affiche puis ouvre `/` (`1280×860`). **(0 clic)**
2. L’écran principal affiche `Bienvenue — 3 étapes pour commencer`, la zone de dépôt et les boutons `Analyser les fichiers` et `Importer` désactivés (`Prêt à importer.`). **(0 clic)**
3. Action suivante attendue : déposer ou choisir les fichiers FET dans la zone dédiée (ou cliquer sur `Ouvrir le guide d’utilisation` / `Mastères` / `Sauvegardes` dans la barre latérale).

| Critère UX | Constat |
| --- | --- |
| Prochaine étape claire | Bonne liste numérotée 1-2-3 sur `/` (`ImportPanel.tsx:141-146`). Mais si l’utilisateur clique sur `Mastères`, l’onglet `Éditeur de programme` est désactivé sans infobulle expliquant pourquoi, et `Conflits globaux` affiche `0` + `Aucun conflit correspondant` (vert rassurant) alors qu’aucun emploi du temps n’est encore importé (`GlobalConflictsPanel.tsx:157-160`). |
| État vide | Correct sur `/`, absent sur `tlist` (rien n’indique « Aucun emploi du temps enregistré » dans la barre latérale) et trompeur dans `Mastères → Conflits globaux`. |
| Serveur non prêt | Au démarrage Electron, `waitForApi` attend 60 s derrière le splash (`main.ts:103-114`) puis ouvre une boîte de dialogue `Démarrage impossible` avec actions (`Réessayer`, journaux, config, sauvegardes). Côté web, si l’API échoue après chargement, `page.tsx:43` affiche `Impossible de joindre le serveur : Failed to fetch` sans bouton `Réessayer`, tandis que `ImportPanel` reste inutilisable et `listProfiles()` échoue silencieusement (`page.tsx:50`). |

### Parcours 2 — Importer des fichiers FET et lire le rapport d’import

- **Chemin rapide (direct) : 2 clics UI** (+ sélecteur OS) :
  1. Cliquer sur la zone de dépôt *(1 clic)* (+ choisir les fichiers dans Windows)
  2. *(Facultatif)* Saisir un nom dans `Nom (facultatif)` *(+1 clic)*
  3. Cliquer sur `Importer` *(1 clic)* → bascule directement vers l’aperçu du jour.
- **Chemin recommandé (avec rapport d’analyse) : 3 clics UI** (+ sélecteur OS) :
  1. Cliquer sur la zone de dépôt *(1 clic)* (+ choisir les fichiers)
  2. Cliquer sur `Analyser les fichiers` *(1 clic)*
  3. Lire le rapport puis cliquer sur `Importer` (ou `Importer avec avertissements`) *(1 clic)*.

| Critère UX | Constat |
| --- | --- |
| Prochaine étape & retour | Après clic sur `Importer`, l’application ouvre l’aperçu du jour mais **n’affiche aucun message de succès** (`[J2_v1] after_import_status: []`, `page.tsx:157-163`). Si l’utilisateur a cliqué par erreur sur `+ Importer` ou `Ajouter / remplacer des fichiers`, aucun bouton `Annuler` n’existe dans `ImportPanel`. |
| Rapport d’analyse | **Bug majeur observé :** pour les fichiers HTML, CSV et PDF, le rapport affiche `confiance NaN%` et omet le badge de type (`Salles`/`Enseignants`/`Groupes`) car le backend renseigne `kind` et non `detectedKind` et n’inclut pas `confidence` sur `FileReport` (`html-importer.ts:49-61`, `ImportPanel.tsx:383-388`). |
| Cas d’échec : mauvais fichier | Si un `.txt` est sélectionné/déposé, `ImportPanel.tsx:64` l’ignore **silencieusement** (`files_list_count_after_txt: 0`, zéro erreur). Si un `.html` non-FET est analysé, la carte affiche `Import impossible` et les compteurs affichent `0` même si d’autres fichiers du lot sont valides ; impossible de retirer le fichier fautif depuis le rapport sans revenir via `Modifier les fichiers` (`ImportPanel.tsx:281-435`). |
| Cas d’échec : import en double | Réimporter exactement les mêmes fichiers FET sans choisir `Nouvelle version de…` crée silencieusement un deuxième emploi du temps de même nom (`Fixture test data` × 2 en barre latérale, `timetables.service.ts:128-134`), sans avertissement ni distinction autre que la date. |
| Cas d’échec : boîte annulée | Annuler le sélecteur OS laisse la liste inchangée (OK). |

### Parcours 3 — Aperçu d’un jour, options et export Word

- **Export immédiat : 1 clic UI** (`Télécharger le document du jour` ou `Tous les jours (.zip)`, ou `Enregistrer dans un dossier…` + choix dossier OS = **1 clic UI** + dialogue OS).
- **Changer de jour puis exporter : 2 clics UI** (clic sur l’onglet du jour + clic sur `Télécharger le document du jour`).
- **Modifier les options puis exporter : 5+ clics UI** (`Options du document Word` → modifier preset/case → scroller tout en bas → `Enregistrer` → `Télécharger…`).

| Critère UX | Constat |
| --- | --- |
| Feedback de progression | Aucun indicateur pendant la génération de `.docx` (`<a class="btn">` direct) ni pendant `Enregistrer dans un dossier…` (`page.tsx:81-91`, pas d’état `busy` → risque de double-clic). |
| Perte de modifications | **Observé :** modifier des options (ex. `Enseignant + groupe`) puis replier `Options du document Word` ou changer de profil dans la liste déroulante **efface silencieusement** les modifications non enregistrées (`OptionsPanel.tsx:33-36`). Le bouton `Enregistrer` est tout en bas d’un formulaire de > 1000 px sans barre collante ni indicateur « non enregistré ». |
| Mémorisation des choix | Le profil actif (`activeProfileId` dans `page.tsx:35`) **n’est pas mémorisé** après rechargement ou aller-retour vers `Sauvegardes` / `Aide`, et lorsque le panneau d’options est replié, rien dans `.titlebar` n’indique quel profil va être exporté. |
| Confirmation destructive | Supprimer un profil ou un emploi du temps utilise `window.confirm()` (qui permet d’annuler avant confirmation, mais reste une boîte système peu intégrée visuellement et pour l’accessibilité, sans possibilité de revenir en arrière/*undo* après suppression). Renommer un profil utilise `window.prompt()` (`OptionsPanel.tsx:85`), qui **échoue dans Electron**. |

### Parcours 4 — Importer une nouvelle version et comparer les changements

- **Import + comparaison automatique : 4 clics UI** (+ sélecteur OS) :
  1. `+ Importer` *(1 clic)*
  2. Zone de dépôt *(1 clic)* (+ choix des fichiers v2)
  3. Liste `Nouvelle version de…` → choisir v1 *(1 clic ; +1 si choix option)*
  4. `Importer` *(1 clic)* → bascule automatiquement sur l’onglet `Changements`.
- **Exporter la fiche de changements : +1 clic UI** (`Exporter la fiche (.docx)` ou `Exporter (.csv)`).
- **Vérifier sur la grille avec surlignage : +2 clics UI** (`Emploi du temps` → cocher `Surligner les changements`).

| Critère UX | Constat |
| --- | --- |
| Prochaine étape | Très bonne bascule automatique vers `Changements` avec la liste `Jours à rééditer` (`ComparePanel.tsx:165-168`). Toutefois, `ComparePanel` n’offre aucun bouton direct « Voir sur l’emploi du temps » permettant de sauter au jour concerné avec le surlignage activé : l’utilisateur doit deviner qu’il faut revenir sur `Emploi du temps` puis cocher `Surligner les changements`. |
| Cohérence des libellés | `Exporter la fiche (.docx)` / `Exporter (.csv)` vs `Télécharger le document du jour` dans le même écran. |
| État vide / erreur | Si deux versions ne partagent aucune vue commune, `timetables.service.ts:104-111` refuse proprement l’import avant enregistrement avec un message explicite. En revanche, la case `Surligner les changements` ne montre aucun compteur de cellules surlignées ni légende expliquant pourquoi certaines vues peuvent diverger. |

### Parcours 5 — Modifier les noms (enseignants, salles et alias mastères)

- **Corriger un ou plusieurs noms : 3+ clics UI** :
  1. Onglet `Noms` *(1 clic)*
  2. Saisir dans un champ `Affiché dans Word` *(1 clic + saisie ; `Entrée` passe au suivant)*
  3. Cliquer sur `Enregistrer` dans la barre collante `.names-savebar` *(1 clic)*.
- **Ajouter / modifier un alias mastère : 2 clics UI + boîtes natives** *(cassé dans Electron)*.

| Critère UX | Constat |
| --- | --- |
| Perte de modifications | **Observé :** modifier un nom fait apparaître `.names-savebar` (`1 modification`), mais cliquer sur l’onglet `Emploi du temps`, `Changements`, `Mastères`, `+ Importer` ou sur `Sauvegardes` / `Nouveautés` dans la barre latérale **détruit silencieusement** toutes les saisies non enregistrées (`[J5] value_after_tab_switch_without_save: ""`). Seul le lien `? Aide sur les noms` vérifie `dirtyCount > 0` (`NamesPanel.tsx:209-213`). |
| Electron (`window.prompt`) | **Inféré bloquant :** `Ajouter un alias` et `Modifier` (`NamesPanel.tsx:58,60,68`) utilisent `window.prompt()`, non pris en charge par `BrowserWindow` Electron (`main.ts:251`). |
| Message d’erreur JSON | **Observé :** importer un fichier JSON invalide via `Importer des noms…` affiche l’erreur technique anglaise brute de V8 (`Expected property name or '}' in JSON at position 1 (line 1 column 2)`) au lieu d’un message français actionnable (`NamesPanel.tsx:178,187`). |
| Confirmation destructive | `Supprimer` un alias personnalisé (`NamesPanel.tsx:258`) et `Supprimer` un nom inutilisé (`line 361`) s’exécutent immédiatement sans confirmation ni annulation. |

### Parcours 6 — Mastères : import, vérification, recherche de salle, conflits, export

- **Importer et enregistrer un mastère : 5 clics UI** (+ sélecteur OS) :
  1. `Mastères` *(1 clic)*
  2. Zone de dépôt *(1 clic)* (+ choix `.docx`/`.pdf`)
  3. `Analyser les fichiers` *(1 clic)*
  4. Revoir les avertissements et `À vérifier` → `Enregistrer le programme` *(1 clic)*
  5. `Ouvrir dans l’éditeur` *(1 clic)*.
- **Trouver une salle libre et résoudre un conflit : 3 clics UI** :
  1. Cliquer sur la séance en conflit ou `Salle à rechercher` *(1 clic)*
  2. Cliquer sur la salle recommandée `Attribuer <salle>` ou une salle libre *(1 clic)*
  3. `Enregistrer les modifications` *(1 clic)* + fermer la modale (`Échap` ou `×`, *+1 action*).
- **Exporter : 1 clic UI** (`Exporter en Word`, `Exporter en PDF` + dialogue OS, ou `Tout exporter (.zip)`).

| Critère UX | Constat |
| --- | --- |
| Ergonomie de vérification (Étape 2) | **Très dense :** chaque cellule de l’étape `2. Vérification` empile 10 champs + boutons inline (`ProgramsPanel.tsx:576-788`). Les boutons `Confirmer ce nom` / `Confirmer cette salle` appellent `window.prompt()` (`lines 768, 780`), **cassés dans Electron**. |
| Créneaux codés en dur dans l’éditeur | `SLOTS` (`ProgramEditorGrid.tsx:15-22`) est codé en dur au lieu de lire `program.slots`, ce qui masque les libellés issus d’un emploi du temps de référence personnalisé *(l’année `2026-2027` affichée à `ProgramsPanel.tsx:502` et `ProgramEditorGrid.tsx:431` reflète en revanche la règle métier actuelle imposée par `programs.service.ts:147`)*. |
| Comportement incohérent du dépôt | Dans `ProgramsPanel.tsx:448`, choisir des fichiers via le bouton **remplace** la sélection, alors que glisser-déposer **ajoute** à la liste (`line 438`) et ignore silencieusement les extensions non `.docx`/`.pdf`. |
| Modale d’édition & perte d’édits | **Observé :** modifier des champs dans la modale `Modifier la séance` puis appuyer sur `Échap` ou cliquer hors de la modale **ferme sans avertissement et perd les modifications** (`ProgramEditorGrid.tsx:643-652`). Après `Enregistrer les modifications`, la modale **reste ouverte** (`after_save_modal_still_open: true`) sans bouton « Enregistrer et fermer », laissant l’utilisateur vérifier s’il doit encore fermer manuellement. |
| Édition de `Modèle du formulaire` | Caché dans `<details>` sous l’onglet `Éditeur de programme` (`ProgramsPanel.tsx:850`), avec risque de perte si l’on change d’onglet sans cliquer `Enregistrer le modèle`. |
| Libellés | Le titre principal reste figé sur `Importer un emploi du temps de mastère` (`ProgramsPanel.tsx:341`) même dans l’éditeur ou les conflits globaux. Incohérence terminologique entre `Mastères` (UI) et `Emplois du temps maîtres` (`CHANGELOG.md`). |

### Parcours 7 — Sauvegardes et restauration

- **Sauvegarde manuelle : 2 clics UI** (`Sauvegardes` → `Créer une sauvegarde maintenant`).
- **Restauration depuis un fichier : 4 à 5 clics UI** (+ sélecteur OS) :
  1. `Sauvegardes` *(1 clic)*
  2. Zone de dépôt `.enisbackup` *(1 clic)* (+ choix fichier)
  3. Choisir le mode (`Remplacer` ou `Fusion`, *0–1 clic*)
  4. *(Si `Remplacer`)* Cocher la case de confirmation *(1 clic)*
  5. Cliquer sur `Restaurer les données` *(1 clic)*.

| Critère UX | Constat |
| --- | --- |
| Re-sélection du même fichier | **Bug observé :** après avoir inspecté un fichier puis cliqué `Annuler` (ou après une erreur), `sauvegardes/page.tsx:359-367` ne réinitialise pas `input.value = ''`. Re-choisir le **même** `.enisbackup` ne déclenche rien (`details_visible_after_reselect_same_file: false`). |
| Accessibilité clavier de la zone | `<label className="drop">` (`sauvegardes/page.tsx:349-369`) encapsule un `<input style={{ display: 'none' }}>` sans `tabIndex={0}` ni `role="button"` / `onKeyDown` (inaccessible au clavier, non signalé dans `ui-audit.md`). |
| Placement des erreurs & style | Les messages d’erreur (`line 231`) sont tout en haut de la page alors que la restauration est tout en bas ; lors d’une erreur de restauration ou d’inspection, l’utilisateur ne la voit pas sans remonter. Le bouton `Restaurer les données` reste rouge danger même en mode `Fusion` (non destructif). |
| Perte des paramètres auto | Modifier `Activer les sauvegardes automatiques` ou `Rétention` puis cliquer `← Retour aux emplois du temps` perd les changements sans prévenir. |
| Vocabulaire technique | Le message de succès affiche un chemin système brut (`C:\...\auto\pre-restore-....enisbackup`). |

### Parcours 8 — Mise à jour, fenêtre « Nouveautés » et guide d’utilisation

- **Consulter les nouveautés : 1 clic UI** (`Nouveautés` dans la barre latérale ou menu `Aide → Nouveautés…`).
- **Consulter le guide : 1 clic UI** (`Aide` dans la barre latérale, menu `Aide → Guide d’utilisation` ou `F1`).
- **Vérifier les mises à jour : 1 clic UI** (`Rechercher les mises à jour` dans la barre latérale ou menu `Fichier`).

| Critère UX | Constat |
| --- | --- |
| Cul-de-sac sur `/nouveautes/` | **Bloquant observé :** ouvrir `/nouveautes/` depuis la barre latérale ou le menu `Aide → Nouveautés…` (sans `?upTo=`) rend `ChangelogDialog` en position fixe centrée **sans bouton Fermer/Compris, sans action sur `Échap`, et sans lien `← Retour à l’application`** (`linksCount: 0, buttonsCount: 0, dialogVisible: true` après `Échap`). L’utilisateur est piégé sur cette page dans Electron. |
| Redirection brutale après mise à jour | `main.ts:606` lance `win.loadURL(.../nouveautes/?...)` `1500 ms` après l’affichage de la fenêtre : si l’utilisateur a déjà commencé à importer ou naviguer, la page est remplacée d’office. |
| Vérification manuelle de mise à jour | `UpdateBanner.tsx:40-41` ignore l’état `'checking'` : après clic sur `Rechercher les mises à jour`, aucun retour visuel n’apparaît pendant la requête réseau avant la popup finale (`updater.ts:119-124`). |
| Recherche vide dans le guide | **Observé :** une recherche sans correspondance dans `/aide/` vide totalement le sommaire et le contenu sans afficher « Aucun résultat pour … » (`[Aide_no_results] tocItems: 0, navText: ""`). |
| Retour depuis l’aide / sauvegardes | `← Retour à l’application` pointe vers `/` et perd l’emploi du temps et l’onglet actifs (aucun état dans l’URL). |

---

## 3. Constats classés par impact

### Critique (bloquant pour un usage quotidien Electron)

#### C1 — Cul-de-sac total sur la page `/nouveautes/` — [Observé]
- **Preuve :** `apps/web/app/nouveautes/page.tsx:4-10`, `apps/web/components/ChangelogPanel.tsx:64`, `apps/web/components/ChangelogDialog.tsx:116,158-222`. Vérifié en direct : `linksCount: 0`, `buttonsCount: 0`, `Échap` ne ferme pas (`dialogVisible: true`), le `<h1>` est recouvert par `.cl-dialog` fixe.
- **Impact :** un utilisateur qui clique sur `Nouveautés` dans la barre latérale ou le menu Aide reste bloqué sans aucun bouton de retour vers les emplois du temps.
- **Correctif proposé :** rendre `/nouveautes/` en flux normal (non `position: fixed`) quand `onDismiss` est absent, et ajouter l’en-tête standard `← Retour aux emplois du temps` comme sur `/sauvegardes/` et `/aide/` (ou utiliser une vraie modale sur `/` au lieu de naviguer hors de l’application).
- **Effort :** `S`

#### C2 — `window.prompt()` utilisé dans 3 parcours (cassé dans Electron) — [Inféré]
- **Preuve :** `apps/web/components/OptionsPanel.tsx:85` (`renommer` un profil), `apps/web/components/NamesPanel.tsx:58,60,68` (`Ajouter un alias` / `Modifier`), `apps/web/components/ProgramsPanel.tsx:768,780` (`Confirmer ce nom` / `Confirmer cette salle`), combiné à `apps/desktop/src/main.ts:251` (`BrowserWindow` `sandbox: true` sans gestionnaire IPC de prompt).
- **Impact :** dans Electron (Chromium), `window.prompt()` n’est pas supporté et lève une erreur à l’exécution — rendant impossible le renommage d’un profil d’export, l’ajout/édition d’alias mastères et la confirmation d’alias à l’import.
- **Correctif proposé :** remplacer les 6 appels à `window.prompt()` (et progressivement les `window.confirm()`) par un composant modal accessible unique (titre, champ `<input>` libellé, validation inline, boutons `Enregistrer` / `Annuler`, fermeture `Échap` avec retour de focus).
- **Effort :** `M`

---

### Élevé (perte de données, erreur trompeuse ou blocage de reprise)

#### E1 — Perte silencieuse des modifications non enregistrées (Noms, Options, Mastères, Sauvegardes) — [Observé]
- **Preuve :**
  - `NamesPanel.tsx:24,195,209-213` + `page.tsx:113-145,188-192` (**observé :** `value_after_tab_switch_without_save: ""` lors du passage vers `Emploi du temps`).
  - `OptionsPanel.tsx:33-36` + `page.tsx:211` (**observé :** `unsaved_edit_after_collapse_reopen: {teacher}` après repli ou changement de profil).
  - `ProgramEditorGrid.tsx:643-652` (**observé :** `modal_closed_on_escape_with_unsaved_edits: true`).
  - `ProgramsPanel.tsx:850-864` (`Modèle du formulaire`) et `sauvegardes/page.tsx:199,256-282` (**inféré**).
- **Impact :** un clic sur un onglet ou `Échap` efface plusieurs minutes de corrections de noms, de réglages de mise en page ou d’édition de séance sans aucun avertissement.
- **Correctif proposé :** exposer un état `isDirty` par panneau et bloquer/confirmer les changements d’onglet, changements de profil, fermetures de modale (`Échap`/clic extérieur) et navigations via une boîte de confirmation (« Enregistrer », « Ignorer les modifications », « Continuer l’édition ») + `beforeunload` quand `isDirty` est vrai.
- **Effort :** `M`

#### E2 — Rapport d’analyse FET : `confiance NaN%` et badges de type absents — [Observé]
- **Preuve :** `apps/web/components/ImportPanel.tsx:383-389` lit `f.detectedKind` et `f.confidence`, alors que `apps/api/src/importers/types.ts:23-40` et `apps/api/src/importers/html/html-importer.ts:49-61` (ainsi que `csv-importer.ts` et `pdf-importer.ts`) émettent `kind` sans `confidence`. **Observé :** `HTMLFET_rooms_test.html7 séances · confiance NaN%` et `CSVsynthetic_timetable.csv7 séances · confiance NaN%`.
- **Impact :** avant même d’importer, le rapport destiné à rassurer l’utilisateur affiche `NaN%` (bug visible qui sape la confiance dans les données produites) et n’affiche pas le type reconnu.
- **Correctif proposé :** renseigner `detectedKind` (ou aligner le front sur `f.kind ?? f.detectedKind`) et propager `confidence` depuis `DetectionResult` / `parse` vers `FileReport` (avec repli défensif côté UI si absent).
- **Effort :** `S`

#### E3 — Impossible de re-sélectionner le même fichier `.enisbackup` après `Annuler` (et zone inaccessible au clavier) — [Observé]
- **Preuve :** `apps/web/app/sauvegardes/page.tsx:349-369`. **Observé :** `details_visible_after_reselect_same_file: false` après `Annuler` + re-sélection du même fichier ; `input.value` n’est jamais remis à `''` et `<label className="drop">` n’a ni `tabIndex={0}` ni gestionnaire clavier.
- **Impact :** si l’utilisateur annule ou se trompe de mode puis re-sélectionne son fichier de sauvegarde, l’interface ne réagit plus du tout.
- **Correctif proposé :** vider `e.target.value = ''` dans `onChange` et convertir la zone de dépôt en `role="button"` `tabIndex={0}` avec gestion `Entrée`/`Espace` (aligné sur `ImportPanel.tsx:160-172`).
- **Effort :** `S`

#### E4 — Dépôt silencieux pour les mauvais fichiers et impossibilité de corriger un lot depuis le rapport — [Observé]
- **Preuve :** `apps/web/components/ImportPanel.tsx:64` (`add()` filtre silencieusement les extensions non reconnues ; **observé :** `files_list_count_after_txt: 0`) et `lines 281-435` (aucun bouton `retirer` sur le rapport en cas d’erreur sur un fichier du lot, compteurs à `0` dans `registry.ts:84-97`). Même filtrage silencieux au drop dans `ProgramsPanel.tsx:437-438`.
- **Impact :** un utilisateur qui sélectionne un mauvais fichier (`.docx` dans l’import FET ou `.txt`) croit que le bouton ne marche pas ; s’il glisse un fichier invalide avec 3 valides, il voit tous les compteurs à `0` et doit reculer d’une étape pour le retirer.
- **Correctif proposé :** afficher un message d’erreur clair listant les fichiers refusés et les formats attendus dès la sélection/dépôt, et permettre de retirer un fichier fautif directement depuis le rapport d’analyse.
- **Effort :** `S`

#### E5 — Profil d’export actif oublié au rechargement/navigation et invisible quand les options sont repliées — [Inféré]
- **Preuve :** `apps/web/app/page.tsx:35,48-51,169-185,208`. `activeProfileId` vit uniquement en mémoire React ; `showOptions` masque seulement le panneau sans réinitialiser `activeProfileId`, mais un rechargement ou un aller-retour vers `/aide/` ou `/sauvegardes/` réinitialise l’état sur `defaultId` ; `titlebar` n’affiche aucun indicateur du profil actif ; `api.listProfiles()` échoue silencieusement (`line 50`).
- **Impact :** deux problèmes distincts : (1) si l’utilisateur sélectionne un profil (ex. « Affichage ») puis replie les options, ce profil reste actif mais rien près des boutons d’export n’indique lequel va être utilisé ; (2) s’il consulte `/aide/`, `/sauvegardes/` ou relance l’application, son choix est réinitialisé au profil par défaut à son insu.
- **Correctif proposé :** mémoriser `activeProfileId` dans `localStorage` (ou paramètre d’URL) avec repli sur `defaultId` pour survivre aux navigations/rechargements, afficher un badge ou sélecteur compact « Profil : … » près des boutons d’export quand il existe > 1 profil (même options repliées), et signaler l’erreur si `listProfiles()` échoue.
- **Effort :** `S`

---

### Moyen (frictions, retours incomplets, messages techniques)

#### M1 — Absence de confirmation après import et de bouton `Annuler` dans `ImportPanel` — [Observé]
- **Preuve :** `apps/web/app/page.tsx:154-165` (`[J2_v1] after_import_status: []`, aucun bouton `Annuler` quand `importMode === 'new' | 'add'`).
- **Impact :** aucun retour positif explicite (« Emploi du temps importé — 7 séances ») après import, et si l’on ouvre `+ Importer` par erreur, on ne sait pas comment revenir en arrière sans recliquer sur un emploi du temps dans la liste.
- **Correctif proposé :** afficher une bannière `role="status"` après import réussi et ajouter un bouton `Annuler` dans `ImportPanel` lorsque `importMode !== null` et qu’un emploi du temps existe déjà.
- **Effort :** `S`

#### M2 — Doublons silencieux à l’import FET — [Observé]
- **Preuve :** `apps/api/src/timetables/timetables.service.ts:128-134`. **Observé :** `[J2_duplicate] sidebar_items_after_dup: ["▸ Fixture test data","Fixture test data"]`.
- **Impact :** réimporter par mégarde le même dossier (ou soumettre deux requêtes concurrentes) crée des entrées indiscernables dans la barre latérale le même jour, exposant à exporter une ancienne version par erreur.
- **Correctif proposé :** rendre la détection de doublon et la création atomiques en base (empreinte stable du lot importé protégée par une contrainte d’unicité ou une clé d’idempotence en transaction) afin d’éviter toute course entre imports concurrents ; en cas de lot identique déjà présent, demander explicitement à l’utilisateur s’il souhaite « Créer une nouvelle version liée », « Remplacer les fichiers existants » ou « Importer en tant que copie » (avec contournement explicite de l’empreinte uniquement sur choix confirmé).
- **Effort :** `M`

#### M3 — Erreurs techniques en anglais ou chemins système exposés aux utilisateurs — [Observé]
- **Preuve :**
  - `NamesPanel.tsx:178,187` (**observé :** `Expected property name or '}' in JSON at position 1 (line 1 column 2)` sur un `.json` malformé).
  - `sauvegardes/page.tsx:173` (**observé :** chemin complet `C:\Users\...\pre-restore-....enisbackup` affiché dans le bandeau de succès) et `line 189` (`alert(...)` en fallback).
  - `page.tsx:43` (`Impossible de joindre le serveur : Failed to fetch`, sans bouton `Réessayer`).
- **Impact :** messages anxiogènes ou incompréhensibles pour un personnel administratif non-technique, sans piste d’action.
- **Correctif proposé :** attraper `SyntaxError` lors de `JSON.parse` (« Ce fichier n’est pas un export de noms valide (.json). »), masquer les chemins internes derrière un bouton « Ouvrir le dossier », et ajouter un bouton `Réessayer` sur l’erreur serveur de `page.tsx:150`.
- **Effort :** `S`

#### M4 — Absence de retour de chargement sur les exports Word/ZIP et suppression sans `try/catch` — [Inféré]
- **Preuve :** `apps/web/app/page.tsx:81-99,181-183` (`exportToFolder` sans état `busy` ; liens `<a>` directs pour `.docx` et `.zip` ; `remove()` sans `try/catch` ni message de confirmation après suppression), `apps/web/app/sauvegardes/page.tsx:248` (`Créer une sauvegarde maintenant`).
- **Impact :** sur de gros emplois du temps, l’utilisateur peut cliquer plusieurs fois pendant la génération des 6 Word ou ne pas voir d’erreur si une suppression échoue.
- **Correctif proposé :** ajouter un état `busy` + libellé `Enregistrement…` sur `exportToFolder` et `Sauvegarde`, et entourer `remove()` d’un `try/catch` avec statut de confirmation.
- **Effort :** `S`

#### M5 — Modale Mastère : reste ouverte après enregistrement + créneaux codés en dur dans l’éditeur — [Observé / Inféré]
- **Preuve :** `apps/web/components/ProgramEditorGrid.tsx:15-22,190-192` (**observé :** `after_save_modal_still_open: true` ; **inféré :** `SLOTS` codé en dur au lieu de `program.slots`).
- **Impact :** après avoir cliqué `Enregistrer les modifications` dans la modale de séance, celle-ci reste ouverte (l’utilisateur pense parfois que l’enregistrement n’a pas abouti et reclique) ; les créneaux personnalisés issus d’une référence FET ne s’affichent pas dans la grille de l’éditeur.
- **Correctif proposé :** proposer `Enregistrer et fermer` (ou fermer automatiquement la modale sur succès en affichant le bandeau vert au-dessus de la grille) et lire `program.slots` au lieu de la constante `SLOTS` (sans toucher à l’année `2026-2027`, qui est imposée par la règle métier).
- **Effort :** `S`

#### M6 — Redirection automatique vers `/nouveautes/` 1,5 s après ouverture & absence d’état « vérification… » des mises à jour — [Inféré]
- **Preuve :** `apps/desktop/src/main.ts:606` (`setTimeout(() => maybeShowChangelogAfterUpdate(...), 1500)`), `apps/web/components/UpdateBanner.tsx:40-41` (`status === 'checking'` ignoré).
- **Impact :** après mise à jour, l’utilisateur qui commence à travailler dans les 1,5 premières secondes se fait interrompre par un changement complet de page ; lors d’une vérification manuelle, rien ne confirme visuellement que la recherche est en cours.
- **Correctif proposé :** afficher les nouveautés via un panneau/modale dans la page principale (sans détruire l’URL ni attendre 1,5 s) et afficher `Recherche de mises à jour…` dans `UpdateBanner` quand `status === 'checking'` sur demande manuelle.
- **Effort :** `M`

#### M7 — Retour de `/aide/` ou `/sauvegardes/` vers `/` réinitialise le contexte et recherche vide dans `/aide/` — [Observé]
- **Preuve :** `apps/web/app/aide/guide.tsx:44-50,107,117-121` (**observé :** `[Aide_no_results] tocItems: 0, navText: ""`), `apps/web/app/sauvegardes/page.tsx:199`, `apps/web/app/page.tsx:19-21` (aucun état dans l’URL).
- **Impact :** aller lire une section d’aide puis revenir fait perdre l’emploi du temps, le jour et l’onglet ouverts ; une faute de frappe dans la recherche du guide donne un panneau vide déroutant.
- **Correctif proposé :** afficher « Aucune section ne correspond à « … » » + bouton `Effacer` dans le guide, et synchroniser `timetableId` / `tab` / `day` dans les paramètres d’URL ou `sessionStorage`.
- **Effort :** `S`

---

### Faible (cohérence de formulation et lisibilité d’interface)

#### F1 — Incohérences terminologiques mineures et actions peu guidées — [Observé / Inféré]
- **Preuve :**
  - `ProgramsPanel.tsx:341` garde le titre `Importer un emploi du temps de mastère` dans les onglets `Éditeur de programme` et `Conflits globaux` ; `CHANGELOG.md` parle d’`Emplois du temps maîtres` tandis que l’UI dit `Mastères`.
  - `page.tsx:136` (`Rechercher les mises à jour`) vs `menu.ts:19` (`Rechercher des mises à jour…`).
  - `ComparePanel.tsx:141-142` (`Exporter la fiche (.docx)`) vs `page.tsx:181` (`Télécharger le document du jour`) vs `ProgramsPanel.tsx:900` (`Exporter en Word`).
  - `sauvegardes/page.tsx:218-220` affiche `Aucune sauvegarde automatique récente trouvée` même juste après une sauvegarde manuelle, et `463-470` garde le bouton `Restaurer les données` en rouge danger pour le mode non destructif `Fusion`.
  - `ComparePanel.tsx` ne propose pas de bouton `Voir sur l’emploi du temps` à côté de `Jours à rééditer`.
  - `ProgramsPanel.tsx:576-788` (étape `2. Vérification`) entasse 10 champs par cellule de tableau au lieu d’un tiroir d’édition à la demande (comme `ProgramEditorGrid`).
- **Correctif proposé :** harmoniser les verbes (`Télécharger` vs `Exporter`) et les titres d’onglets, différencier le style du bouton `Fusion` (primaire bleu) vs `Remplacer` (danger rouge), et ajouter un lien direct `Voir le jour` depuis `Jours à rééditer`.
- **Effort :** `M` (dont `L` si refonte du tableau de vérification des mastères en vue compacte + tiroir).

---

## 4. Plan d’action « Top 5 d’abord » (petites branches indépendantes)

| Priorité | Branche proposée | Constats couverts | Changement principal | Effort |
| --- | --- | --- | --- | --- |
| 1 | `fix/ux-nouveautes-navigation` | C1 | Sortir `/nouveautes/` du cul-de-sac : lien `← Retour aux emplois du temps`, flux normal quand non modal, fermeture `Échap`/bouton `Fermer`. | `S` |
| 2 | `fix/ux-replace-window-prompt` | C2 | Remplacer les `window.prompt()` (profils, alias noms, confirmation mastères) par une petite modale accessible compatible Electron `sandbox: true`. | `M` |
| 3 | `fix/ux-import-report-and-files` | E2, E4, M1, M2 | Corriger `confiance NaN%` + badge de type, signaler les mauvais fichiers au dépôt, permettre le retrait depuis le rapport, ajouter `Annuler` + message de succès et alerte doublon. | `M` |
| 4 | `fix/ux-unsaved-changes-guard` | E1, E5 | Détecter `isDirty` dans `NamesPanel`, `OptionsPanel`, `ProgramEditorGrid`, `ProgramsPanel` et `Sauvegardes` avant changement d’onglet/profil/modale ; mémoriser et afficher le profil actif. | `M` |
| 5 | `fix/ux-backups-and-error-recovery` | E3, M3, M4, M7 | Réinitialiser `input.value` et rendre la zone de dépôt `.enisbackup` accessible au clavier ; traduire l’erreur JSON ; ajouter `Réessayer` sur erreur serveur et un état vide dans le guide. | `S` |

*(En suite de ces 5 branches : `fix/ux-masters-modal-and-verification` pour M5 + F1, et `fix/ux-update-check-feedback` pour M6.)*

---

## 5. Questions ouvertes pour le propriétaire

1. **Modale « Nouveautés » au démarrage après mise à jour :** préférez-vous conserver la navigation automatique vers `/nouveautes/` (corrigée avec un bouton retour) ou l’afficher en modale par-dessus `/` pour ne jamais interrompre une action démarrée dans les 1,5 premières secondes ?
2. **Import en double d’un emploi du temps FET :** lorsqu’un utilisateur réimporte un fichier déjà présent le même jour, souhaitez-vous proposer « Mettre à jour l’existant / Créer une nouvelle version liée » par défaut plutôt que de créer un doublon homonyme ?
3. **Étape « 2. Vérification » des Mastères :** les utilisateurs modifient-ils souvent plusieurs champs directement dans le tableau d’import avant d’enregistrer, ou préfèrent-ils une grille compacte identique à l’éditeur interactif avec ouverture au clic pour corriger les éléments `À vérifier` ?
4. **Profil d’export actif :** l’export doit-il toujours revenir au profil par défaut à la réouverture de l’application (pour éviter les erreurs d’inattention) ou mémoriser le dernier profil utilisé sur ce poste ?
5. **Terminologie « Mastères » vs « Emplois du temps maîtres » :** quel terme exact les secrétariats et chefs de département utilisent-ils au quotidien ?

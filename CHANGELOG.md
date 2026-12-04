# Journal des modifications

Toutes les modifications notables de ce projet sont documentées dans ce fichier.

Le format suit [Keep a Changelog](https://keepachangelog.com/fr/1.1.0/),
et ce projet adhère au [Versionnement sémantique](https://semver.org/lang/fr/).

> **Consigne de contribution** : toute modification visible par l'utilisateur
> doit ajouter une ligne sous `[Unreleased]` avant d'ouvrir une PR — en
> français, en langage courant, sans jargon technique ni identifiant de commit.

---

## [Unreleased]

### Ajouté

- Le thème clair ou sombre peut maintenant être choisi dans la barre latérale, et ce choix est mémorisé.
- Une proposition de charte graphique et un audit de l’interface sont disponibles pour guider les prochaines améliorations visuelles, sans changer l’apparence actuelle de l’application.

### Corrigé

- Le rapport d’import affiche les types de fichiers reconnus, masque les confiances inconnues, permet de retirer un fichier en erreur et signale les doublons avant de créer explicitement une copie.
- Les zones d’import listent les fichiers refusés avec les formats acceptés, et l’import affiche un retour de réussite avec une action d’annulation lorsqu’un emploi du temps existe déjà.
- Le renommage des profils, la gestion des alias et la confirmation des noms importés utilisent une fenêtre de saisie accessible, avec validation et annulation au clavier.
- La page « Nouveautés » ouverte depuis le menu ou la barre latérale affiche maintenant un lien de retour et reste utilisable, sans piéger l’utilisateur.
- L’interface utilise désormais des couleurs et un anneau de focus plus lisibles en modes clair et sombre, avec des textes et contrôles plus faciles à lire.
- La liste des emplois du temps et l’aperçu quotidien s’utilisent au clavier, avec un lien pour aller directement au contenu.
- Les exemples de code et les recommandations des compétences UI/UX intégrées ont été corrigés ; une vérification automatique contrôle désormais la cohérence de ces données.
- L’import signale clairement le nom saisi, annonce l’analyse et affiche un rapport d’analyse plus lisible en mode sombre avec des avertissements et erreurs mieux repérés.
- La gestion des mastères affiche maintenant ses conflits, ses avertissements et ses cellules importées de façon lisible dans les deux thèmes, avec un texte noir ou blanc choisi automatiquement selon la couleur d’origine et des icônes claires pour les actions de vérification.
- L’enregistrement des emplois du temps dans un dossier refuse désormais les chemins suspects, pour éviter d’écrire des fichiers en dehors du dossier choisi.
- L’interface principale est plus aérée et plus facile à parcourir, avec des boutons mieux ordonnés et des panneaux plus lisibles, sans changer l’export Word.

---

## [1.2.0] - 2026-11-28

### Ajouté

- **Journal des nouveautés** : après une mise à jour, une fenêtre présente les changements apportés ; vous pouvez aussi les consulter à tout moment depuis le menu Aide ou la barre latérale.
- **Visualisation des conflits dans les emplois du temps maîtres** : l'éditeur
  signale maintenant les chevauchements de salles ou d'enseignants sur un même
  créneau, et propose d'y remédier.
- **Export des emplois du temps maîtres en Word et PDF** : il est désormais
  possible de télécharger directement les emplois du temps maîtres dans ces
  deux formats.
- **Journalisation structurée au démarrage** : les incidents de démarrage sont
  maintenant consignés avec plus de détails pour faciliter le diagnostic.

### Modifié

- Le message d'erreur affiché en cas d'échec au démarrage est plus clair et
  suggère des actions concrètes (réessayer, ouvrir les journaux, restaurer une
  sauvegarde).
- Lorsque le démarrage échoue pour une raison temporaire, l'application tente
  automatiquement de relancer le serveur jusqu'à trois fois avant d'afficher
  l'erreur.

### Corrigé

- Correction d'un problème rare où la base de données embarquée pouvait rester
  partiellement démarrée après un arrêt Windows.
- Correction d'une erreur silencieuse lors de l'analyse d'un PDF d'emploi du temps maître.

---

## [1.1.0] - 2026-11-16

### Ajouté

- **Import des fichiers CSV et PDF** : en plus des fichiers HTML, l'application accepte l'export CSV global de FET (`timetable.csv`) et les exports PDF FET des vues salles, enseignants ou groupes.

---

## [1.0.0] - 2026-11-09

### Ajouté

- **Import des emplois du temps FET** : importez les fichiers HTML générés par
  FET (vues salles, enseignants et groupes) pour créer votre emploi du temps.
- **Aperçu jour par jour** : visualisez chaque journée de l'emploi du temps
  sous forme de grille avant de générer les documents.
- **Export Word** : génération automatique des fichiers `.docx` journaliers
  avec la mise en page de référence (blocs A, B, R et Amphi, créneaux et
  enseignants).
- **Profils d'export** : créez et gérez plusieurs profils de mise en page pour
  adapter les documents à différents besoins (orientation, taille de police,
  groupement par page, etc.).
- **Modèle de cellule personnalisable** : choisissez quelles informations
  apparaissent dans chaque cellule (enseignant, groupe, matière, fréquence).
- **Correction des noms** : modifiez les noms d'enseignants et les étiquettes
  de salles affichés dans les documents sans toucher aux données source.
- **Comparaison de versions** : comparez deux emplois du temps importés pour
  voir les séances ajoutées, modifiées ou supprimées.
- **Emplois du temps maîtres** : créez et modifiez des emplois du temps
  maîtres à partir des fichiers Word ou PDF, avec détection de conflits.
- **Sauvegardes automatiques** : une sauvegarde de la base de données est
  créée automatiquement avant chaque mise à jour.
- **Guide d'utilisation intégré** : consultez la documentation directement
  depuis le menu Aide, ou exportez-la en PDF.
- **Mises à jour automatiques** : l'application vérifie et installe les mises
  à jour en arrière-plan (Windows et Linux AppImage).

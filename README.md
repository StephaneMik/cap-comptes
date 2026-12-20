# Cap Comptes

Gestion de comptes personnels, pensée pour remplacer Microsoft Money 2005.
Application web installable (PWA) : fonctionne sur PC (Windows) et téléphone (Android), hors ligne.
Aucune bibliothèque externe : uniquement HTML, CSS et JavaScript standard.

## Fonctions
- Comptes (courant, épargne, carte, espèces), solde initial, comptes clos
- Registre façon Money : Date, N°, Bénéficiaire, Catégorie, P, Débit, Crédit, Solde
- Saisie Débit / Crédit / Virement entre comptes (contrepartie automatique)
- Ventilation d'une opération sur plusieurs catégories et sous-catégories
- Reprise automatique de la dernière catégorie / du dernier montant d'un bénéficiaire
- Pointage et rapprochement bancaire (écart, ajustement, reprise plus tard)
- Opérations périodiques (échéancier) avec rappel des échéances à saisir
- Import des fichiers QIF exportés par Money (virements reliés, doublons évités)
- Sauvegarde / restauration (JSON) et export Excel (CSV)

## Données
Les données sont enregistrées uniquement sur l'appareil (IndexedDB du navigateur).
Penser à télécharger régulièrement une sauvegarde.

## Essai local
    python3 -m http.server 8765
puis ouvrir http://localhost:8765/

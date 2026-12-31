# Cabinet (anciennement « Piluliers du cabinet »)

Application web (iPhone, iPad, ordinateur) qui remplace le classeur papier des traitements :
fiches patients, ordonnances photographiées, préparation guidée des piluliers, double contrôle
des changements de traitement et journal de toutes les modifications.

## Fonctionnement

- Page statique (HTML, CSS, JavaScript sans compilation), hébergée sur Vercel.
- Données dans Supabase (projet `piluliers-cabinet`, région Paris).
- Accès : compte personnel + code du cabinet. Sans le code, un compte connecté ne voit rien.
- Double contrôle imposé par la base : une modification de traitement doit être validée par une autre personne.
- Mode démo (patients fictifs, rien n'est enregistré) accessible depuis l'écran de connexion.
- Aide à la préparation, sans suivi des prises : contenu de chaque case (matin, midi, soir, nuit) jour par jour.
- Absences (hospitalisation, vacances, consultation) au passage près : remplace la feuille mensuelle de la secrétaire,
  avec la liste des passages à ne pas facturer et un PDF du mois à lui envoyer. Décès signalés au même endroit
  (motif « Décès », sans retour) : retrait du menu, fiche pilulier arrêtée, pansements terminés, absence en cours close.
- Codes d'accès (boîtes à clés, portails, matériel), tous dans l'onglet Codes et nulle part ailleurs : masqués, affichés 20 secondes au toucher, consultables hors ligne.
  Hors historique et hors fichier ZIP ; jamais d'adresse à côté, et aucun code réel dans ce dépôt.
- Base publique des médicaments (ANSM) importée dans Supabase : recherche, génériques, lien vers la fiche officielle.
- Lecture d'ordonnance (photo ou PDF) dans le navigateur : Tesseract pour les images, pdf.js pour les PDF,
  puis repérage des médicaments dans la base officielle. Aucune donnée n'est envoyée à un service de lecture extérieur.

- Écran d'ouverture animé (un pilulier qui se remplit), transitions entre les pages et vibrations au toucher
  (Android seulement : Apple bloque les vibrations des applis web sur iPhone) : réglables dans Réglages › Confort, coupés si l'appareil demande moins d'animations.
- Le nom a changé, pas l'adresse : piluliers-cabinet.vercel.app reste la même (Face ID, notifications et sauvegarde NAS en dépendent).

## Avant chaque mise en ligne

    node tests/facturation.test.mjs

Vérifie le calcul des passages à ne pas facturer (départ, retour, décès, fins de mois, changement d'heure).
Tant qu'un test échoue, on ne met pas en ligne.

## Fichiers

- `index.html`, `css/app.css` : page et mise en forme
- `js/app.js` : écrans et logique
- `js/facturation.js` : calcul des passages à ne pas facturer (testé par `tests/facturation.test.mjs`)
- `js/vivant.js`, `css/vivant.css` : écran d'ouverture, animations, retour haptique
- `js/api.js` : accès à Supabase
- `js/demo.js` : données fictives du mode démo
- `js/ocr.js` : lecture d'ordonnance et analyse de la posologie
- `js/config.js` : adresse et clé publique du projet Supabase
- `sql/schema.sql` : structure de la base (tables, règles d'accès, journal, stockage des photos)
- `vercel.json` : en-têtes de sécurité
- `supabase/functions/maj-bdpm` : import de la base des médicaments depuis le site de l'ANSM

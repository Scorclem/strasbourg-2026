# Strasbourg, 11-13 décembre 2026

Site du week-end au marché de Noël : programme, trajets en tram, infos trafic et chat du groupe.

- **Site** : GitHub Pages, dossier `docs/`. La page est chiffrée (AES-GCM). Sans le code du groupe, on ne voit ni l'adresse, ni le programme, ni le chat.
- **Chat** : Supabase (offre gratuite), table `messages`, temps réel. Sans réseau, le site interroge à nouveau le serveur toutes les quelques secondes.
- **Infos trafic** : `scripts/trafic.mjs`, lancé toutes les heures par GitHub Actions (`.github/workflows/trafic.yml`) du vendredi 7h au dimanche 15h. Il écrit `docs/trafic.json`.

## Lien à envoyer au groupe

`https://<compte>.github.io/<dépôt>/#k=noel2026` : le code est dans le lien, il n'y a rien à taper. Le téléphone le retient ensuite.
On peut aussi ajouter un onglet : `…/#k=noel2026&samedi` ou `&chat`.

## Mise en place (une seule fois)

1. **Supabase** : créer un projet gratuit sur supabase.com, région Europe. Ouvrir *SQL Editor*, coller `supabase/schema.sql`, puis cliquer sur *Run*. Dans *Project Settings → API*, copier la *Project URL* et la clé *anon public*.
2. **Construire la page** :
   ```bash
   SITE_CODE=noel2026 node scripts/build.mjs --decrypt   # seulement si src/app.html manque
   SITE_CODE=noel2026 SUPABASE_URL=https://xxxx.supabase.co SUPABASE_ANON_KEY=eyJ… node scripts/build.mjs
   ```
3. **GitHub Pages** : dans *Settings → Pages*, choisir *Deploy from a branch*, puis la branche `main` et le dossier `/docs`.
4. **Infos trafic** (facultatif mais conseillé) : ajouter les clés dans *Settings → Secrets and variables → Actions*.
   - `CTS_TOKEN` : API open data de la CTS (tram A)
   - `SNCF_TOKEN` : API SNCF, numerique.sncf.com (trains 7693 et 7692)
   - `PRIM_KEY` : API PRIM d'Île-de-France Mobilités (métro et RER vers la gare de l'Est, vendredi avant 16h30)

   La vigilance météo du Bas-Rhin (MeteoAlarm, source Météo-France) ne demande pas de clé. Sans clé, une ligne affiche « pas vérifié ».
   Pour tester tout de suite : *Actions → Infos trafic → Run workflow*.
5. **Message manuel** (fermeture du marché, par exemple) : modifier `trafic-manuel.json` sur GitHub.
   ```json
   [{"src": "Marché de Noël", "level": "warn", "text": "Place Broglie fermée samedi matin.", "until": "2026-12-12T14:00:00+01:00"}]
   ```
   Le message apparaît à la vérification suivante. `level` vaut `ok`, `warn` ou `bad`.

## Modifier le contenu

`src/app.html` n'est pas dans le dépôt, car il contient l'adresse en clair. Pour le recréer, lancer `--decrypt` (voir l'étape 2). Ensuite, modifier le fichier, reconstruire et pousser.

## Après le week-end

- Désactiver le workflow : *Actions → Infos trafic → … → Disable workflow*. Il s'arrête de lui-même après dimanche 15h, mais mieux vaut le couper.
- Fermer le site : *Settings → Pages → Unpublish*, ou supprimer/archiver le dépôt.
- Supabase : mettre le projet en pause ou le supprimer (cela efface les messages).

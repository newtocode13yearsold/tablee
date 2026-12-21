# Tablée — où manger dans les Hauts-de-France

Prototype : tous les restaurants des Hauts-de-France (Nord, Pas-de-Calais, Somme, Oise, Aisne)
sur une carte, avec une recherche et des filtres simples. Site statique, sans build.

## Lancer en local

    npm start          # http://localhost:6550

## Mettre les données à jour

    npm run restos            # utilise le cache de scripts/.cache/
    npm run restos:refresh    # retélécharge tout depuis OpenStreetMap

Le script interroge l'API Overpass département par département (restaurants + fast-foods),
range chaque lieu dans sa commune (contours de geo.api.gouv.fr) et écrit `data/restos.json`.

## D'où viennent les infos

- **Restaurants** : OpenStreetMap (© contributeurs OSM, licence ODbL). Le crédit est affiché
  sur la carte et en bas de la liste.
- **Fond de carte** : tuiles openstreetmap.org — très bien pour un prototype, mais leur règlement
  interdit un usage intensif : avant d'ouvrir le site au public, passer à un fournisseur de tuiles
  (MapTiler, Stadia, IGN Plan…) avec sa propre clé.
- **Prix** : OpenStreetMap ne les donne presque jamais, donc ils sont **estimés** d'après le type de
  restaurant, et le site le dit.
- **Type de cuisine** : tag `cuisine` d'OSM, sinon deviné à partir du nom (`js/cuisines.js`),
  sinon « Autre ».
- **Horaires** : tag `opening_hours` d'OSM (`js/hours.js`) ; quand on ne sait pas les lire, on
  affiche « Horaires inconnus » plutôt que de deviner.
- **Photos** : quand la fiche OSM en a une (`wikimedia_commons`, `panoramax`, `image`), avec son
  crédit. Sinon le logo de la chaîne (Wikidata P154, via `brand:wikidata`, gardé en cache dans
  `scripts/.cache/brand-logos.json`), sinon une couverture dessinée avec l'emoji de la cuisine.

## Fichiers

- `index.html`, `css/style.css` — la page (ordi + téléphone)
- `js/app.js` — carte, liste, recherche, filtres, fiche, favoris
- `js/cuisines.js` — genres, pays, chaînes, prix estimé
- `js/hours.js` — lecture des horaires OSM
- `scripts/fetch-restos.mjs` — fabrique `data/restos.json`
- `tests/hours.test.js` — `npm test`
- `manifest.webmanifest`, `sw.js`, `img/icon-*.png` — l'appli installable (le service worker garde
  le site et la liste des restos pour le hors-ligne, jamais les fonds de carte). Changer `CACHE` dans
  `sw.js` si on veut forcer tout le monde à tout recharger.

## L’IA « Décrire mon envie »

Le visiteur écrit sa demande en français (« une pizza pas chère ce soir à Amiens, avec terrasse »).
Le petit serveur `ai/` (un Worker Cloudflare, modèle Workers AI Gemma) la traduit en filtres :
cuisine, pays, prix, heure d’ouverture, régime, services, ville, distance… La page applique ensuite
ces filtres sur ses propres données. L’IA n’invente donc jamais de restaurant : chaque résultat coche
toutes les conditions, et chaque condition reste une puce qu’on peut retirer.
Sans résultat, la page propose la ou les conditions à retirer, avec le nombre de restos obtenus.

- En ligne : `https://tablee-ai.ciril8596.workers.dev/parse` (seuls le site GitHub Pages et `localhost:6550` peuvent l’appeler, 25 demandes / 10 min par IP).
- Mettre à jour : `cd ai && npx wrangler deploy`.
- Tester en local : `cd ai && npx wrangler dev --port 8790`, puis ouvrir `http://localhost:6550/?ai=local`.

## Les autres petites fonctions

- **Ce soir près de moi** : un bouton qui prend votre position et l'heure (midi, soir, ou
  maintenant), garde vos envies (cuisine, prix…) et élargit le cercle (1 → 50 km) jusqu'à avoir
  au moins 8 restos ouverts. Sans position, il cherche autour du centre de la carte.
- **Surprenez-moi** : une carte qui se retourne sur un resto au hasard parmi ceux de la zone
  (ouverts maintenant en priorité). « Un autre » en tire un nouveau sans répéter.
- **Y aller** : choix entre Google Maps, Plans (Apple) et Waze ; le dernier choisi passe en premier.
- **Signaler un problème** : envoie une note publique et anonyme à OpenStreetMap (API `notes`),
  que des bénévoles traitent. Le site retient qu'on a signalé cette fiche et donne le lien pour
  suivre la note.
- **Vote entre amis** (« On mange où ? ») : depuis les favoris, on crée une liste (2 à 12 restos)
  et on envoie le lien `#vote=ID`. Chacun met des 👍, le gagnant passe en tête. Pas de compte :
  chaque navigateur tire un numéro au hasard. Le serveur `ai/` garde les listes 60 jours dans une
  base Cloudflare D1 `tablee-votes` (tables dans `ai/migrations/`) :
  `POST /list`, `GET /list/:id?voter=`, `POST /list/:id/vote`.
  Nouvelle table : `npx wrangler d1 migrations apply tablee-votes --remote`.

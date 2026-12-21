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

## Fichiers

- `index.html`, `css/style.css` — la page (ordi + téléphone)
- `js/app.js` — carte, liste, recherche, filtres, fiche, favoris
- `js/cuisines.js` — genres, pays, chaînes, prix estimé
- `js/hours.js` — lecture des horaires OSM
- `scripts/fetch-restos.mjs` — fabrique `data/restos.json`
- `tests/hours.test.js` — `npm test`

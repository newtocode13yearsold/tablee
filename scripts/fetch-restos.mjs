// Récupère TOUS les restaurants des Hauts-de-France depuis OpenStreetMap
// et écrit data/restos.json (+ data/communes.json). Pour rafraîchir :
//   npm run restos
//
// Sources gratuites et ouvertes :
//  - OpenStreetMap (Overpass) : restaurants et restauration rapide (licence ODbL)
//  - geo.api.gouv.fr : les communes, leurs contours et leur population (Licence Ouverte)
//    → chaque restaurant est rangé dans sa commune, même quand OSM ne la donne pas.
import { writeFile, mkdir, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const Cuisines = require(join(ROOT, 'js', 'cuisines.js'));
const CACHE = join(ROOT, 'scripts', '.cache');
const DEPS = { '02': 'Aisne', '59': 'Nord', '60': 'Oise', '62': 'Pas-de-Calais', '80': 'Somme' };
const UA = { 'User-Agent': 'tablee-prototype/1.0 (restaurant finder)' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const REFRESH = process.argv.includes('--refresh');

async function getJson(url, opts, tries = 4) {
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, { ...opts, headers: { ...UA, ...(opts && opts.headers) } });
      if (res.ok) return await res.json();
      if (res.status !== 429 && res.status < 500) throw new Error(url + ' → ' + res.status);
      console.warn('  ', res.status, 'on réessaie…');
    } catch (e) {
      if (i === tries - 1) throw e;
      console.warn('  ', e.message, 'on réessaie…');
    }
    await sleep(4000 * (i + 1));
  }
  throw new Error('échec ' + url);
}

async function cached(name, fn) {
  const file = join(CACHE, name);
  if (!REFRESH && existsSync(file)) return JSON.parse(await readFile(file, 'utf8'));
  const data = await fn();
  await mkdir(CACHE, { recursive: true });
  await writeFile(file, JSON.stringify(data));
  return data;
}

/* ---------- communes (contours) ---------- */
const communes = [];
for (const dep of Object.keys(DEPS)) {
  const gj = await cached(`communes-${dep}.json`, () => getJson(
    `https://geo.api.gouv.fr/departements/${dep}/communes?fields=nom,code,codesPostaux,population,centre,contour&format=geojson&geometry=contour`));
  for (const f of gj.features) {
    const p = f.properties;
    const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
    let minX = 180, minY = 90, maxX = -180, maxY = -90;
    for (const poly of polys) for (const [x, y] of poly[0]) {
      if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
    const c = p.centre ? p.centre.coordinates : [(minX + maxX) / 2, (minY + maxY) / 2];
    communes.push({ name: p.nom, code: p.code, dep, cp: (p.codesPostaux || [])[0] || '', pop: p.population || 0,
      lat: c[1], lon: c[0], polys, box: [minX, minY, maxX, maxY] });
  }
  console.log(DEPS[dep], gj.features.length, 'communes');
}

// Petite grille pour trouver vite les communes candidates d'un point.
const CELL = 0.1, grid = new Map();
communes.forEach((c, i) => {
  for (let x = Math.floor(c.box[0] / CELL); x <= Math.floor(c.box[2] / CELL); x++)
    for (let y = Math.floor(c.box[1] / CELL); y <= Math.floor(c.box[3] / CELL); y++) {
      const k = x + ':' + y; if (!grid.has(k)) grid.set(k, []); grid.get(k).push(i);
    }
});
function inRing(x, y, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function communeOf(lat, lon) {
  const cand = grid.get(Math.floor(lon / CELL) + ':' + Math.floor(lat / CELL)) || [];
  for (const i of cand) {
    const c = communes[i];
    if (lon < c.box[0] || lon > c.box[2] || lat < c.box[1] || lat > c.box[3]) continue;
    for (const poly of c.polys) {
      if (inRing(lon, lat, poly[0]) && !poly.slice(1).some((h) => inRing(lon, lat, h))) return i;
    }
  }
  return -1;
}

/* ---------- restaurants OpenStreetMap ---------- */
// Une requête par département : toute la région d'un coup est trop lourde pour les serveurs.
const query = (dep) => `
[out:json][timeout:240];
area["boundary"="administrative"]["admin_level"="6"]["ref:INSEE"="${dep}"]->.dep;
(
  nwr["amenity"~"^(restaurant|fast_food)$"](area.dep);
);
out center tags;
`;
const SERVERS = ['https://overpass-api.de/api/interpreter', 'https://z.overpass-api.de/api/interpreter',
  'https://lz4.overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter'];
async function overpass(dep) {
  for (let round = 0; round < 3; round++) {
    for (const url of SERVERS) {
      try {
        console.log('  Overpass', DEPS[dep], url);
        const j = await getJson(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: 'data=' + encodeURIComponent(query(dep)),
        }, 1);
        if (j && Array.isArray(j.elements) && j.elements.length) return j;
      } catch (e) { console.warn('   ', e.message.slice(0, 120)); }
    }
    await sleep(20000);
  }
  throw new Error('Aucun serveur Overpass ne répond pour ' + DEPS[dep]);
}
const osm = { elements: [] };
for (const dep of Object.keys(DEPS)) {
  const j = await cached(`osm-${dep}.json`, () => overpass(dep));
  console.log(DEPS[dep], j.elements.length, 'éléments OSM');
  osm.elements.push(...j.elements);
}
console.log('OpenStreetMap :', osm.elements.length, 'éléments');

const yes = (v) => !!v && /^(yes|only|limited|designated|true|wlan|recommended|required)/i.test(v);
const only = (v) => /^only/i.test(v || '');
const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
// Photo du resto quand OSM en donne une : Wikimedia Commons, Panoramax ou une image directe.
// Rangée en texte court : « c:Fichier.jpg », « p:identifiant », « u:https://… ».
function photo(t) {
  const commons = (v) => {
    const m = /^(?:File|Fichier):(.+\.(?:jpe?g|png|webp))$/i.exec((v || '').trim());
    return m ? 'c:' + m[1].trim() : '';
  };
  let p = commons(t.wikimedia_commons) || commons(t.image);
  if (!p && t.panoramax) {
    const id = t.panoramax.split(';')[0].trim();
    if (/^[0-9a-f-]{36}$/i.test(id)) p = 'p:' + id;
  }
  if (!p && /^https:\/\/[^\s;]+\.(jpe?g|png|webp)$/i.test((t.image || '').trim())) p = 'u:' + t.image.trim();
  return p;
}

function website(t) {
  let w = t.website || t['contact:website'] || t.url || '';
  w = w.split(';')[0].trim();
  if (w && !/^https?:\/\//i.test(w)) w = 'https://' + w;
  return /^https?:\/\/[^\s"<>]+$/i.test(w) ? w : '';
}
function phone(t) {
  return clean((t.phone || t['contact:phone'] || '').split(';')[0]);
}
// "€€" ou "10-20" dans quelques fiches OSM ; on ne le lit que s'il est clair.
function priceTag(t) {
  const v = t['price:range'] || t.price || '';
  if (/^€{1,4}$/.test(v)) return Math.min(3, v.length);
  return 0;
}

// Bits des options (même ordre que FLAGS dans js/app.js)
const FLAGS = ['vegetarian', 'vegan', 'halal', 'glutenfree', 'takeaway', 'delivery', 'terrace', 'wheelchair', 'reservation', 'wifi', 'chain', 'kids', 'onlytakeaway', 'aircon'];
const BIT = Object.fromEntries(FLAGS.map((f, i) => [f, 1 << i]));

const rows = [];
const seen = new Set();
let noName = 0, outside = 0, dupes = 0;
for (const el of osm.elements) {
  const t = el.tags || {};
  const name = clean(t.name || t.brand || '');
  if (!name) { noName++; continue; }
  const lat = el.lat ?? el.center?.lat;
  const lon = el.lon ?? el.center?.lon;
  if (lat == null || lon == null) continue;
  const ci = communeOf(lat, lon);
  if (ci < 0) { outside++; continue; }
  // Même nom à moins de ~30 m (un point + un bâtiment pour le même resto) = doublon.
  const key = name.toLowerCase() + '|' + lat.toFixed(3) + '|' + lon.toFixed(3);
  if (seen.has(key)) { dupes++; continue; }
  seen.add(key);

  const r = { name, amenity: t.amenity, cuisine: (t.cuisine || '').toLowerCase(), priceTag: priceTag(t), stars: t.stars };
  const cls = Cuisines.classify(r);
  let genre = cls.genre;
  // Un resto 100 % végé va dans "Végétarien & vegan", quel que soit son tag.
  if (only(t['diet:vegetarian']) || only(t['diet:vegan'])) genre = 'vege';
  let flags = 0;
  if (yes(t['diet:vegetarian']) || yes(t['diet:vegan'])) flags |= BIT.vegetarian;
  if (yes(t['diet:vegan'])) flags |= BIT.vegan;
  if (yes(t['diet:halal'])) flags |= BIT.halal;
  if (yes(t['diet:gluten_free'])) flags |= BIT.glutenfree;
  if (yes(t.takeaway)) flags |= BIT.takeaway;
  if (only(t.takeaway)) flags |= BIT.onlytakeaway;
  if (yes(t.delivery)) flags |= BIT.delivery;
  if (yes(t.outdoor_seating)) flags |= BIT.terrace;
  if (/^(yes|designated)$/.test(t.wheelchair || '')) flags |= BIT.wheelchair;
  if (yes(t.reservation)) flags |= BIT.reservation;
  if (/^(wlan|yes|wifi)/.test(t.internet_access || '')) flags |= BIT.wifi;
  if (Cuisines.isChain(name, t.brand || t['brand:wikidata'])) flags |= BIT.chain;
  if (yes(t.highchair) || yes(t.kids_area) || yes(t['kids_menu']) || yes(t.changing_table)) flags |= BIT.kids;
  if (yes(t.air_conditioning)) flags |= BIT.aircon;

  const street = clean([t['addr:housenumber'], t['addr:street']].filter(Boolean).join(' '));
  rows.push([
    el.type[0] + el.id,                         // 0 id
    name,                                       // 1 nom
    +lat.toFixed(5), +lon.toFixed(5),           // 2,3 position
    t.amenity === 'fast_food' ? 1 : 0,          // 4 0 = restaurant, 1 = restauration rapide
    Cuisines.BY_ID[genre].index,                // 5 genre
    cls.country ? Cuisines.COUNTRY_IDS.indexOf(cls.country) : -1, // 6 pays
    r.cuisine,                                  // 7 tags cuisine bruts
    ci,                                         // 8 commune
    street,                                     // 9 rue
    phone(t),                                   // 10 téléphone
    website(t),                                 // 11 site
    clean(t.opening_hours || ''),               // 12 horaires
    flags,                                      // 13 options
    Cuisines.estimatePrice(r, genre),           // 14 prix (1-3)
    r.priceTag ? 1 : 0,                         // 15 prix donné par OSM (1) ou estimé (0)
    cls.guessed ? 1 : 0,                        // 16 genre deviné d'après le nom
    photo(t),                                   // 17 photo ("" si aucune)
    t['brand:wikidata'] || '',                  // 18 marque (remplacé plus bas par l'index du logo)
  ]);
}
console.log(`gardés ${rows.length} · sans nom ${noName} · hors région ${outside} · doublons ${dupes}`);

// Seules les communes qui ont au moins un resto vont dans la recherche… plus les grandes villes.
const used = new Map();
rows.forEach((r) => used.set(r[8], (used.get(r[8]) || 0) + 1));
const keep = communes.map((c, i) => used.has(i) || c.pop >= 2000);
const newIndex = []; let n = 0;
keep.forEach((k, i) => { newIndex[i] = k ? n++ : -1; });
rows.forEach((r) => { r[8] = newIndex[r[8]]; });
const communeRows = communes.filter((c, i) => keep[i]).map((c) => [c.name, c.code, c.cp, +c.lat.toFixed(4), +c.lon.toFixed(4), c.pop, used.get(communes.indexOf(c)) || 0]);

// Logos des chaînes : Wikidata donne le logo (propriété P154) de chaque marque.
const brandIds = [...new Set(rows.map((r) => r[18]).filter((q) => /^Q\d+$/.test(q)))];
const brandLogo = await cached('brand-logos.json', async () => {
  const out = {};
  for (let i = 0; i < brandIds.length; i += 50) {
    const ids = brandIds.slice(i, i + 50).join('|');
    const j = await getJson('https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&props=claims&ids=' + ids);
    for (const [q, ent] of Object.entries(j.entities || {})) {
      const c = ent.claims && ent.claims.P154 && ent.claims.P154[0];
      const v = c && c.mainsnak && c.mainsnak.datavalue && c.mainsnak.datavalue.value;
      if (v) out[q] = v;
    }
    await sleep(500);
  }
  return out;
});
const logos = [], logoIndex = new Map();
rows.forEach((r) => {
  const file = brandLogo[r[18]];
  if (!file) { r[18] = -1; return; }
  if (!logoIndex.has(file)) { logoIndex.set(file, logos.length); logos.push(file); }
  r[18] = logoIndex.get(file);
});
console.log('photos', rows.filter((r) => r[17]).length, '· logos', rows.filter((r) => r[18] >= 0).length, '(' + logos.length + ' marques)');

rows.sort((a, b) => a[1].localeCompare(b[1], 'fr'));
await mkdir(join(ROOT, 'data'), { recursive: true });
await writeFile(join(ROOT, 'data', 'restos.json'), JSON.stringify({
  updated: new Date().toISOString().slice(0, 10),
  source: 'OpenStreetMap (ODbL) · communes : geo.api.gouv.fr',
  area: 'Hauts-de-France',
  flags: FLAGS,
  communes: communeRows,
  logos,
  rows,
}));

const byGenre = {};
for (const r of rows) { const g = Cuisines.GENRES[r[5]].id; byGenre[g] = (byGenre[g] || 0) + 1; }
console.log('communes gardées', communeRows.length);
console.log('par genre', JSON.stringify(byGenre));
const withHours = rows.filter((r) => r[12]).length;
console.log('avec horaires', withHours, '· chaînes', rows.filter((r) => r[13] & BIT.chain).length);

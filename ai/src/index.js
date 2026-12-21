/* Tablée — serveur de l'IA.
 * POST /parse { text, now: "2026-12-21T19:40", weekday: "lundi" }
 *   → { filters: {...}, summary: "..." }
 * L'IA ne cherche pas les restaurants elle-même : elle traduit la phrase en filtres,
 * et c'est la page qui les applique sur les 7 000 restaurants. Comme ça, chaque
 * restaurant affiché respecte vraiment toutes les conditions. */
import Cuisines from '../../js/cuisines.js';

const MODEL = '@cf/google/gemma-4-26b-a4b-it';
const ALLOWED = ['https://newtocode13yearsold.github.io', 'http://localhost:6550', 'http://127.0.0.1:6550'];
const PER_IP = 25;          // demandes par IP…
const WINDOW_S = 600;       // …toutes les 10 minutes
const MAX_TEXT = 400;
const DAY_WORDS = ['aujourdhui', 'demain', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
const WEEK = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];

const GENRE_IDS = Cuisines.GENRES.map((g) => g.id).filter((id) => id !== 'autre');
const COUNTRY_IDS = Cuisines.COUNTRY_IDS;
const DIETS = ['vegetarian', 'vegan', 'halal', 'glutenfree'];
const SERVICES = ['terrace', 'takeaway', 'delivery', 'reservation', 'wheelchair', 'kids', 'wifi', 'aircon'];

const GENRE_HELP = {
  nord: 'welsh, carbonnade, potjevleesch, maroilles, estaminet, cuisine du Nord/flamande/picarde',
  francais: 'brasserie, bistrot, cuisine française traditionnelle, auberge, plat du jour',
  gastro: 'gastronomique, étoilé, chic, grand restaurant',
  mer: 'poisson, fruits de mer, moules, huîtres',
  grill: 'viande, steak, grillades, côte de bœuf',
  italien: 'pizza, pâtes, italien',
  friterie: 'frites, baraque à frites, fricadelle',
  burger: 'burger, américain',
  grec: 'kebab, grec, tacos-kebab, döner',
  rapide: 'poulet frit, tacos français, snack, fast-food',
  sandwich: 'sandwich, salade, boulangerie, café-snack, bagel, brunch léger',
  japonais: 'sushi, ramen, japonais',
  asiatique: 'chinois, thaï, vietnamien, coréen, wok, pho',
  indien: 'indien, pakistanais, curry, naan',
  oriental: 'couscous, tajine, libanais, falafel, africain',
  creperie: 'crêpes, galettes',
  monde: 'autres cuisines du monde (mexicain, espagnol, portugais, antillais…)',
  vege: 'restaurant 100 % végétarien ou vegan',
};

const SCHEMA = {
  type: 'object',
  properties: {
    genres: { type: 'array', items: { type: 'string', enum: GENRE_IDS } },
    countries: { type: 'array', items: { type: 'string', enum: COUNTRY_IDS } },
    prices: { type: 'array', items: { type: 'integer', enum: [1, 2, 3] } },
    kind: { type: 'string', enum: ['all', 'sit', 'fast'] },
    when: { type: 'string', enum: ['none', 'now', 'at'] },
    day: { type: 'string', enum: DAY_WORDS },
    time: { type: 'string' },
    diets: { type: 'array', items: { type: 'string', enum: DIETS } },
    services: { type: 'array', items: { type: 'string', enum: SERVICES } },
    independent: { type: 'boolean' },
    needPhone: { type: 'boolean' },
    needWebsite: { type: 'boolean' },
    place: { type: 'string' },
    nearMe: { type: 'boolean' },
    maxKm: { type: 'number' },
    name: { type: 'string' },
    sort: { type: 'string', enum: ['near', 'open', 'best', 'name'] },
    summary: { type: 'string' },
  },
  required: ['genres', 'countries', 'prices', 'kind', 'when', 'day', 'time', 'diets', 'services',
    'independent', 'needPhone', 'needWebsite', 'place', 'nearMe', 'maxKm', 'name', 'sort', 'summary'],
};

function systemPrompt(now, weekday) {
  return `Tu aides un site qui liste les restaurants des Hauts-de-France. Le visiteur décrit ce qu'il veut manger.
Traduis sa demande en filtres JSON. Ne mets QUE ce qu'il demande vraiment : un filtre en trop cache de bons restaurants.

Nous sommes ${weekday} ${now} (heure de Paris).

genres (types de cuisine, plusieurs possibles si le visiteur hésite : « pizza ou burger ») :
${GENRE_IDS.map((id) => `- ${id} : ${GENRE_HELP[id] || ''}`).join('\n')}
countries (seulement si le visiteur parle d'un pays ou d'une origine) : ${COUNTRY_IDS.join(', ')}
prices : 1 = petit prix / pas cher / moins de 15 €, 2 = prix moyen, 3 = chic / cher / gastronomique. Vide (liste []) si le visiteur ne parle pas de prix : n'en invente jamais.
kind : "fast" seulement s'il dit restauration rapide / sur le pouce / fast-food, "sit" seulement s'il dit vouloir être servi à table / un vrai restaurant ; sinon "all" (une crêperie ou un resto chic ne suffisent pas à mettre "sit").
when : "now" = ouvert maintenant / tout de suite / là ; "at" = un moment précis (ce soir, demain midi, samedi 13 h) ; sinon "none".
day : "aujourdhui", "demain" ou le nom du jour (« samedi » → "samedi"). time : "HH:MM" (midi = 12:30, ce soir = 20:00, ce matin = 10:00). Mets day "aujourdhui" et time "" si when n'est pas "at".
diets : vegetarian, vegan, halal, glutenfree (seulement si ça vaut pour toute la demande ; « végétarien ou sushis » = genres vege + japonais, sans diets). services : terrace (terrasse, dehors), takeaway (à emporter), delivery (livraison), reservation, wheelchair (fauteuil, PMR), kids (enfants, famille), wifi, aircon (climatisé).
independent : true si le visiteur ne veut pas de chaîne / veut un indépendant / « pas un McDo ».
needPhone / needWebsite : true seulement s'il le demande.
place : la ville ou le village cité (orthographe officielle, sans « à »), sinon "".
nearMe : true seulement s'il parle de SA position (« près de moi », « autour de moi », « à côté de moi », « dans le coin »). « près de Lille » = place "Lille" et nearMe false. maxKm : distance maximale en km s'il en donne une, sinon 0.
name : seulement s'il cherche un restaurant précis par son nom, sinon "".
sort : "open" s'il insiste pour manger tout de suite, "best" s'il veut les mieux renseignés, sinon "near".
summary : une phrase courte en français qui résume ce que tu as compris, en vouvoyant, ex. « Une pizza pas chère, ouverte ce soir à Amiens. »
Si la demande n'a rien à voir avec manger, renvoie tout vide et summary = "Je n'ai pas compris ce que vous voulez manger."`;
}

/** "samedi" → combien de jours après aujourd'hui (0 à 6). */
export function dayOffset(word, todayIndex) {
  if (word === 'demain') return 1;
  const i = WEEK.indexOf(word);
  if (i < 0 || !Number.isInteger(todayIndex)) return 0;
  return (i - todayIndex + 7) % 7;
}

const uniq = (arr, allowed) => [...new Set((Array.isArray(arr) ? arr : []).filter((x) => allowed.includes(x)))];
const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/** Vérifie la réponse de l'IA : tout ce qui n'est pas prévu est jeté. */
export function cleanFilters(raw, todayIndex) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const when = ['now', 'at'].includes(r.when) ? r.when : 'none';
  let time = str(r.time, 5);
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) time = when === 'at' ? '20:00' : '';
  const km = Number(r.maxKm);
  return {
    genres: uniq(r.genres, GENRE_IDS),
    countries: uniq(r.countries, COUNTRY_IDS),
    prices: uniq(r.prices, [1, 2, 3]),
    kind: ['sit', 'fast'].includes(r.kind) ? r.kind : 'all',
    when, day: when === 'at' ? dayOffset(r.day, todayIndex) : 0, time: when === 'at' ? time : '',
    diets: uniq(r.diets, DIETS),
    services: uniq(r.services, SERVICES),
    independent: r.independent === true,
    needPhone: r.needPhone === true,
    needWebsite: r.needWebsite === true,
    place: str(r.place, 60),
    nearMe: r.nearMe === true,
    maxKm: Number.isFinite(km) && km > 0 ? Math.min(km, 100) : 0,
    name: str(r.name, 60),
    sort: ['open', 'best', 'name'].includes(r.sort) ? r.sort : 'near',
  };
}

function answerOf(res) {
  if (!res) return null;
  if (res.response != null) return res.response;
  const c = res.choices && res.choices[0] && res.choices[0].message && res.choices[0].message.content;
  if (Array.isArray(c)) return c.map((x) => (typeof x === 'string' ? x : (x && x.text) || '')).join('');
  return c == null ? null : c;
}
function parseJson(a) {
  if (a && typeof a === 'object') return a;
  if (typeof a !== 'string') return null;
  const m = a.match(/\{[\s\S]*\}/);
  try { return m ? JSON.parse(m[0]) : null; } catch { return null; }
}

/** Compteur approximatif par IP, sans base de données (cache de Cloudflare). */
async function tooMany(request, scope = 'rl', max = PER_IP) {
  if (typeof caches === 'undefined') return false;
  try {
    const ip = request.headers.get('CF-Connecting-IP') || 'x';
    const slot = Math.floor(Date.now() / 1000 / WINDOW_S);
    const key = new Request(`https://tablee-ai.internal/${scope}/${encodeURIComponent(ip)}/${slot}`);
    const hit = await caches.default.match(key);
    const n = hit ? Number(await hit.text()) || 0 : 0;
    if (n >= max) return true;
    await caches.default.put(key, new Response(String(n + 1), { headers: { 'Cache-Control': `max-age=${WINDOW_S}` } }));
    return false;
  } catch { return false; }
}

function cors(request) {
  const o = request.headers.get('Origin') || '';
  return {
    'Access-Control-Allow-Origin': ALLOWED.includes(o) ? o : ALLOWED[0],
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

export default {
  async fetch(request, env) {
    const h = cors(request);
    const json = (body, status = 200) => new Response(JSON.stringify(body), {
      status, headers: { ...h, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    });
    const url = new URL(request.url);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });
    if (url.pathname.startsWith('/list')) return votes(request, env, url, json);
    if (url.pathname.startsWith('/google')) return google(request, env, url, json);
    if (url.pathname !== '/parse' || request.method !== 'POST') return json({ error: 'Introuvable' }, 404);

    let body;
    try { body = await request.json(); } catch { return json({ error: 'Demande illisible' }, 400); }
    const text = str(body && body.text, MAX_TEXT);
    if (text.length < 3) return json({ error: 'Décrivez ce que vous voulez manger.' }, 400);
    const now = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(body.now || '') ? body.now.replace('T', ' à ') : new Date().toISOString().slice(0, 16);
    const weekday = str(body.weekday, 12) || '';
    if (await tooMany(request)) return json({ error: 'Beaucoup de demandes d’un coup : réessayez dans quelques minutes.' }, 429);

    const todayIndex = WEEK.indexOf(weekday.toLowerCase());
    try {
      let res, raw;
      for (let attempt = 0; attempt < 2 && !raw; attempt++) {
      res = await env.AI.run(MODEL, {
        messages: [
          { role: 'system', content: systemPrompt(now, weekday) },
          { role: 'user', content: text },
        ],
        max_tokens: 600,
        temperature: 0.1,
        response_format: { type: 'json_schema', json_schema: SCHEMA },
        chat_template_kwargs: { enable_thinking: false },
      });
      raw = parseJson(answerOf(res));
      }
      if (!raw) { console.log('raw answer', JSON.stringify(res).slice(0, 1500)); return json({ error: 'L’IA n’a pas su répondre. Réessayez autrement.' }, 502); }
      return json({ filters: cleanFilters(raw, todayIndex), summary: str(raw.summary, 200) });
    } catch (e) {
      return json({ error: 'L’IA est indisponible pour le moment.' }, 502);
    }
  },
};

/* ---------- « On mange où ? » : une liste de restos à départager entre amis ----------
 * POST /list            {ids, title}         → {id}
 * GET  /list/:id?voter= → {title, ids, votes:{rid:[noms]}, mine:[rid]}
 * POST /list/:id/vote   {rid, voter, name, on} → même réponse que GET
 * Pas de compte : chaque navigateur tire un numéro au hasard (voter). Les listes s'effacent après 60 jours. */
const RID = /^[nwr]\d{1,12}$/;
const LIST_ID = /^[A-Za-z0-9]{8}$/;
const VOTER = /^[A-Za-z0-9]{12,40}$/;
const KEEP_DAYS = 60;
const ALPHABET = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function newListId() {
  const b = crypto.getRandomValues(new Uint8Array(8));
  return Array.from(b, (x) => ALPHABET[x % ALPHABET.length]).join('');
}
async function listState(env, id, voter) {
  const row = await env.DB.prepare('SELECT title, ids, created FROM lists WHERE id = ?').bind(id).first();
  if (!row || row.created < Date.now() / 1000 - KEEP_DAYS * 86400) return null;
  const { results } = await env.DB.prepare('SELECT rid, voter, name FROM votes WHERE list = ? ORDER BY rowid').bind(id).all();
  const votes = {}, mine = [];
  for (const v of results) {
    (votes[v.rid] = votes[v.rid] || []).push(v.name || '');
    if (voter && v.voter === voter) mine.push(v.rid);
  }
  const voters = new Set(results.map((v) => v.voter)).size;
  return { id, title: row.title, ids: JSON.parse(row.ids), votes, mine, voters };
}

async function votes(request, env, url, json) {
  if (!env.DB) return json({ error: 'Votes indisponibles' }, 503);
  const parts = url.pathname.split('/').filter(Boolean); // ['list', id?, 'vote'?]
  try {
    if (parts.length === 1 && request.method === 'POST') {
      if (await tooMany(request, 'list', 10)) return json({ error: 'Trop de listes d’un coup : réessayez dans quelques minutes.' }, 429);
      let body; try { body = await request.json(); } catch { return json({ error: 'Demande illisible' }, 400); }
      const ids = Array.isArray(body && body.ids) ? [...new Set(body.ids.filter((x) => typeof x === 'string' && RID.test(x)))].slice(0, 12) : [];
      if (ids.length < 2) return json({ error: 'Choisissez au moins 2 restaurants.' }, 400);
      const title = str(body.title, 60) || 'On mange où ?';
      const id = newListId();
      const now = Math.floor(Date.now() / 1000);
      await env.DB.batch([
        env.DB.prepare('INSERT INTO lists (id, title, ids, created) VALUES (?, ?, ?, ?)').bind(id, title, JSON.stringify(ids), now),
        // Ménage : les vieilles listes et leurs votes partent.
        env.DB.prepare('DELETE FROM votes WHERE list IN (SELECT id FROM lists WHERE created < ?)').bind(now - KEEP_DAYS * 86400),
        env.DB.prepare('DELETE FROM lists WHERE created < ?').bind(now - KEEP_DAYS * 86400),
      ]);
      return json({ id });
    }
    const id = parts[1];
    if (!LIST_ID.test(id || '')) return json({ error: 'Liste introuvable' }, 404);
    if (parts.length === 2 && request.method === 'GET') {
      const voter = url.searchParams.get('voter') || '';
      const st = await listState(env, id, VOTER.test(voter) ? voter : '');
      return st ? json(st) : json({ error: 'Cette liste n’existe plus.' }, 404);
    }
    if (parts.length === 3 && parts[2] === 'vote' && request.method === 'POST') {
      if (await tooMany(request, 'vote', 120)) return json({ error: 'Doucement ! Réessayez dans une minute.' }, 429);
      let body; try { body = await request.json(); } catch { return json({ error: 'Demande illisible' }, 400); }
      const voter = str(body && body.voter, 40), rid = str(body && body.rid, 14);
      if (!VOTER.test(voter) || !RID.test(rid)) return json({ error: 'Vote illisible' }, 400);
      const st = await listState(env, id, voter);
      if (!st) return json({ error: 'Cette liste n’existe plus.' }, 404);
      if (!st.ids.includes(rid)) return json({ error: 'Ce resto n’est pas dans la liste.' }, 400);
      const name = str(body.name, 20);
      if (body.on) {
        await env.DB.batch([
          env.DB.prepare('INSERT OR IGNORE INTO votes (list, rid, voter, name) VALUES (?, ?, ?, ?)').bind(id, rid, voter, name),
          env.DB.prepare('UPDATE votes SET name = ? WHERE list = ? AND voter = ?').bind(name, id, voter),
        ]);
      } else {
        await env.DB.prepare('DELETE FROM votes WHERE list = ? AND rid = ? AND voter = ?').bind(id, rid, voter).run();
      }
      return json(await listState(env, id, voter));
    }
    return json({ error: 'Introuvable' }, 404);
  } catch (e) {
    console.log('votes', e && e.message);
    return json({ error: 'Les votes sont indisponibles pour le moment.' }, 502);
  }
}

/* ---------- Note et avis Google ----------
 * GET /google/status            → {on}
 * GET /google/:rid?name=&lat=&lon= → {rating, count, reviews[], url} ou {none:true}
 * La clé Google reste ici (secret GOOGLE_PLACES_KEY), jamais dans la page.
 * Les avis ne sont JAMAIS gardés (règle de Google) : on redemande à chaque fois.
 * On garde seulement l'identifiant Google du resto, ce que Google autorise.
 * GOOGLE_DAILY (défaut 30) plafonne les appels payants par jour : 30 × 31 < 1 000 gratuits/mois. */
const PLACES = 'https://places.googleapis.com/v1/';
function today() { return new Date().toISOString().slice(0, 10); }

async function findPlace(env, name, lat, lon) {
  // Recherche « identifiants seulement » : gratuite chez Google. On cherche le nom
  // dans un petit carré de ~300 m autour du resto, pour ne pas tomber sur un homonyme.
  const d = 0.0015, dl = 0.0022;
  const res = await fetch(PLACES + 'places:searchText', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': env.GOOGLE_PLACES_KEY, 'X-Goog-FieldMask': 'places.id' },
    body: JSON.stringify({
      textQuery: name, languageCode: 'fr', regionCode: 'FR', pageSize: 1,
      locationRestriction: { rectangle: { low: { latitude: lat - d, longitude: lon - dl }, high: { latitude: lat + d, longitude: lon + dl } } },
    }),
  });
  if (!res.ok) throw new Error('search ' + res.status);
  const j = await res.json();
  return (j.places && j.places[0] && j.places[0].id) || '';
}

async function google(request, env, url, json) {
  const on = !!(env.GOOGLE_PLACES_KEY && env.DB);
  if (url.pathname === '/google/status') return json({ on });
  if (!on) return json({ error: 'Les avis Google ne sont pas encore branchés.' }, 503);
  if (request.method !== 'GET') return json({ error: 'Introuvable' }, 404);
  const rid = url.pathname.split('/')[2] || '';
  const name = str(url.searchParams.get('name'), 80);
  const lat = Number(url.searchParams.get('lat')), lon = Number(url.searchParams.get('lon'));
  // Hauts-de-France et un peu autour, rien d'autre.
  if (!RID.test(rid) || name.length < 2 || !(lat > 48.7 && lat < 51.2 && lon > 1.2 && lon < 4.4)) return json({ error: 'Demande illisible' }, 400);
  if (await tooMany(request, 'google', 20)) return json({ error: 'Doucement ! Réessayez dans quelques minutes.' }, 429);
  try {
    let row = await env.DB.prepare('SELECT place, checked FROM gplace WHERE rid = ?').bind(rid).first();
    // Un resto pas trouvé est recherché de nouveau après 30 jours (il a peut-être été ajouté).
    if (!row || (!row.place && row.checked < Date.now() / 1000 - 30 * 86400)) {
      const place = await findPlace(env, name, lat, lon);
      row = { place };
      await env.DB.prepare('INSERT OR REPLACE INTO gplace (rid, place, checked) VALUES (?, ?, ?)').bind(rid, place, Math.floor(Date.now() / 1000)).run();
    }
    if (!row.place) return json({ none: true });

    // La partie payante : on compte, et on s'arrête au plafond du jour.
    const max = Number(env.GOOGLE_DAILY) || 30, day = today();
    const used = await env.DB.prepare('INSERT INTO gusage (day, n) VALUES (?, 1) ON CONFLICT(day) DO UPDATE SET n = n + 1 RETURNING n').bind(day).first();
    if (used && used.n > max) return json({ error: 'Les avis Google ont été très demandés aujourd’hui. Revenez demain !', limit: true }, 429);

    const res = await fetch(PLACES + 'places/' + encodeURIComponent(row.place) + '?languageCode=fr', {
      headers: { 'X-Goog-Api-Key': env.GOOGLE_PLACES_KEY, 'X-Goog-FieldMask': 'rating,userRatingCount,reviews,googleMapsUri' },
    });
    if (res.status === 404) {
      await env.DB.prepare('DELETE FROM gplace WHERE rid = ?').bind(rid).run();
      return json({ none: true });
    }
    if (!res.ok) throw new Error('details ' + res.status);
    const p = await res.json();
    const reviews = (p.reviews || []).slice(0, 5).map((r) => ({
      stars: r.rating || 0,
      text: str((r.text && r.text.text) || (r.originalText && r.originalText.text) || '', 1200),
      when: str(r.relativePublishTimeDescription, 40),
      author: str(r.authorAttribution && r.authorAttribution.displayName, 60) || 'Un visiteur',
      authorUrl: (r.authorAttribution && r.authorAttribution.uri) || '',
      photo: (r.authorAttribution && r.authorAttribution.photoUri) || '',
      url: r.googleMapsUri || '',
    }));
    return json({ rating: p.rating || 0, count: p.userRatingCount || 0, url: p.googleMapsUri || '', reviews });
  } catch (e) {
    console.log('google', e && e.message);
    return json({ error: 'Les avis Google ne répondent pas pour le moment.' }, 502);
  }
}

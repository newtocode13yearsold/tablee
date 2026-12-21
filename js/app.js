/* Tablée — la page : carte, liste, recherche, filtres, fiche.
 * Données : data/restos.json (fabriqué par scripts/fetch-restos.mjs depuis OpenStreetMap). */
(function () {
  'use strict';

  var G = Cuisines.GENRES;
  var EMOJI = {
    nord: '🍺', francais: '🥖', gastro: '🌟', mer: '🐟', grill: '🥩', italien: '🍕', friterie: '🍟',
    burger: '🍔', grec: '🥙', rapide: '🍗', sandwich: '🥪', japonais: '🍣', asiatique: '🍜', indien: '🍛',
    oriental: '🧆', creperie: '🥞', monde: '🌍', vege: '🥗', autre: '🍽️',
  };
  var DIETS = [
    { id: 'vegetarian', label: 'Végétarien', icon: '🥦' },
    { id: 'vegan', label: 'Vegan', icon: '🌱' },
    { id: 'halal', label: 'Halal', icon: '☪️' },
    { id: 'glutenfree', label: 'Sans gluten', icon: '🌾' },
  ];
  var SERVICES = [
    { id: 'terrace', label: 'Terrasse', icon: '☀️' },
    { id: 'takeaway', label: 'À emporter', icon: '🥡' },
    { id: 'delivery', label: 'Livraison', icon: '🛵' },
    { id: 'reservation', label: 'Réservation', icon: '📅' },
    { id: 'wheelchair', label: 'Accessible fauteuil', icon: '♿' },
    { id: 'kids', label: 'Enfants bienvenus', icon: '🧸' },
    { id: 'wifi', label: 'Wi-Fi', icon: '📶' },
    { id: 'aircon', label: 'Climatisé', icon: '❄️' },
  ];
  var DIST_STEPS = [0.5, 1, 2, 3, 5, 10, 20, 50, 0]; // 0 = pas de limite
  var PAGE = 40;
  var FAV_KEY = 'tablee_favs_v1';

  /* ---------- petits outils ---------- */
  var $ = function (id) { return document.getElementById(id); };
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function norm(s) {
    return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/[’'`-]/g, ' ').replace(/\bst\b/g, 'saint').replace(/\bste\b/g, 'sainte').replace(/\s+/g, ' ').trim();
  }
  function nf(n) { return n.toLocaleString('fr-FR').replace(/\s/g, '\u00a0'); }
  function plural(n, one, many) { return nf(n) + ' ' + (n > 1 ? many : one); }
  function meters(aLat, aLon, bLat, bLon) {
    var r = Math.PI / 180, R = 6371000;
    var h = Math.pow(Math.sin((bLat - aLat) * r / 2), 2) +
      Math.cos(aLat * r) * Math.cos(bLat * r) * Math.pow(Math.sin((bLon - aLon) * r / 2), 2);
    return 2 * R * Math.asin(Math.sqrt(h));
  }
  function fmtDist(m) {
    if (m < 950) return Math.round(m / 10) * 10 + ' m';
    if (m < 9950) return (m / 1000).toFixed(1).replace('.', ',') + ' km';
    return Math.round(m / 1000) + ' km';
  }
  function priceHtml(p, known) {
    return '<span class="price" title="' + (known ? 'Prix indiqué sur OpenStreetMap' : 'Prix estimé d’après le type de restaurant') + '">' +
      '€€€'.slice(0, p) + '<i>' + '€€€'.slice(p) + '</i></span>';
  }
  var toastTimer;
  function toast(msg) {
    var t = $('toast');
    t.textContent = msg; t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, 3200);
  }
  var isMobile = function () { return window.matchMedia('(max-width: 860px)').matches; };

  /* ---------- état ---------- */
  var ALL = [];          // tous les restaurants
  var BY_ID = {};
  var COMMUNES = [];
  var FLAGS = [];
  var BIT = {};
  var filtered = [];     // après filtres (toute la région)
  var visible = [];      // filtrés + dans la carte, triés
  var shown = 0;
  var activeId = null;
  var me = null;         // {lat, lon}
  var favs = loadFavs();

  var F = defaultFilters();
  function defaultFilters() {
    return {
      genres: new Set(), countries: new Set(), prices: new Set(), kind: 'all',
      open: '', when: { day: 0, min: 12 * 60 + 30 }, unknownHours: false,
      diets: new Set(), services: new Set(), local: false,
      withHours: false, withPhone: false, withWeb: false, dist: 0, favs: false, text: '',
      commune: -1, origin: null,
    };
  }

  function loadFavs() {
    try { return new Set(JSON.parse(localStorage.getItem(FAV_KEY) || '[]')); } catch (e) { return new Set(); }
  }
  function saveFavs() {
    try { localStorage.setItem(FAV_KEY, JSON.stringify(Array.from(favs))); } catch (e) { /* stockage plein ou bloqué */ }
    var c = $('favCount'); c.textContent = favs.size; c.hidden = !favs.size;
  }
  function toggleFav(id) {
    if (favs.has(id)) { favs.delete(id); toast('Retiré de vos favoris'); }
    else { favs.add(id); toast('Ajouté à vos favoris ♥'); }
    saveFavs();
    document.querySelectorAll('[data-fav="' + id + '"]').forEach(function (b) {
      b.classList.toggle('is-fav', favs.has(id));
      b.setAttribute('aria-pressed', favs.has(id));
    });
    if (F.favs) applyFilters();
  }

  /* ---------- horaires : un cache par minute ---------- */
  var statusCache = {}, statusMinute = -1;
  function statusOf(r) {
    if (!r.hours) return null;
    var now = new Date(), m = Math.floor(now.getTime() / 60000);
    if (m !== statusMinute) { statusCache = {}; statusMinute = m; }
    if (!(r.id in statusCache)) statusCache[r.id] = Hours.status(r.hours, now);
    return statusCache[r.id];
  }
  function statusHtml(r) {
    var s = statusOf(r);
    if (!s) return '<span class="status">Horaires inconnus</span>';
    var cls = s.open ? (s.soon ? 'is-soon' : 'is-open') : (s.soon ? 'is-soon' : 'is-closed');
    return '<span class="status ' + cls + '">' + esc(s.text) + '</span>';
  }
  function momentDate() {
    if (F.open === 'now') return new Date();
    var d = new Date();
    d.setDate(d.getDate() + F.when.day);
    d.setHours(Math.floor(F.when.min / 60), F.when.min % 60, 0, 0);
    return d;
  }
  var openAt = null; // id -> true/false/null pour le moment choisi
  function computeOpenAt() {
    openAt = null;
    if (!F.open) return;
    var d = momentDate();
    openAt = {};
    ALL.forEach(function (r) { openAt[r.id] = r.hours ? Hours.isOpen(r.hours, d) : null; });
  }

  /* ---------- filtres ---------- */
  function has(r, flag) { return (r.flags & BIT[flag]) !== 0; }
  var FACETS = {
    genre: function (r) { return !F.genres.size || F.genres.has(r.g.id); },
    country: function (r) {
      if (!F.countries.size || F.countries.has(r.country)) return true;
      // « couscous » = Oriental + Maghreb : un resto oriental dont on ne connaît pas le pays reste dedans.
      return !r.country && F.genres.size > 0 && F.genres.has(r.g.id);
    },
    place: function (r) { return F.commune < 0 || r.commune === COMMUNES[F.commune]; },
    price: function (r) { return !F.prices.size || F.prices.has(r.price); },
    kind: function (r) { return F.kind === 'all' || (F.kind === 'fast' ? r.fast : !r.fast); },
    open: function (r) {
      if (!F.open) return true;
      var o = openAt ? openAt[r.id] : null;
      return o === true || (o === null && F.unknownHours);
    },
    diets: function (r) {
      var ok = true;
      F.diets.forEach(function (d) {
        if (d === 'vegetarian') { if (!has(r, 'vegetarian') && r.g.id !== 'vege') ok = false; }
        else if (!has(r, d)) ok = false;
      });
      return ok;
    },
    services: function (r) {
      var ok = true;
      F.services.forEach(function (s) { if (!has(r, s)) ok = false; });
      return ok;
    },
    local: function (r) { return !F.local || !has(r, 'chain'); },
    info: function (r) {
      return (!F.withHours || !!r.hours) && (!F.withPhone || !!r.phone) && (!F.withWeb || !!r.web);
    },
    dist: function (r) { var o = F.origin || me; return !F.dist || !o || meters(o.lat, o.lon, r.lat, r.lon) <= F.dist * 1000; },
    favs: function (r) { return !F.favs || favs.has(r.id); },
    text: function (r) { return !F.text || r.search.indexOf(F.text) !== -1; },
  };
  var FACET_KEYS = Object.keys(FACETS);
  function matches(r, except) {
    for (var i = 0; i < FACET_KEYS.length; i++) {
      var k = FACET_KEYS[i];
      if (k !== except && !FACETS[k](r)) return false;
    }
    return true;
  }
  function activeCount() {
    return F.genres.size + F.countries.size + F.prices.size + (F.kind !== 'all') + (F.open ? 1 : 0) +
      F.diets.size + F.services.size + F.local + F.withHours + F.withPhone + F.withWeb + (F.dist ? 1 : 0) + F.favs + (F.text ? 1 : 0) + (F.commune >= 0 ? 1 : 0);
  }

  function applyFilters(opts) {
    computeOpenAt();
    filtered = ALL.filter(function (r) { return matches(r); });
    refreshList(opts && opts.keepScroll);
    syncQuickChips();
    renderActiveFilters();
    var n = activeCount();
    $('filterCount').textContent = n; $('filterCount').hidden = !n;
    renderVoteCta();
    if (!$('drawer').hidden) renderDrawer();
  }

  /* ---------- carte ----------
   * Comme les grandes cartes (Google, Airbnb) : chaque restaurant est un petit point
   * dessiné sur un canevas (rapide, discret), et seuls quelques-uns ont une vraie épingle :
   *  - de loin (zoom ≤ 11) : une étiquette par ville (« Lille · 412 ») ;
   *  - de près : les premiers restaurants de la liste, avec leur nom. */
  var map, markerLayer, markers = {}, meMarker, regionBounds, dots;
  var TOWN_ZOOM = 11;

  function initMap() {
    map = L.map('map', { zoomControl: false, minZoom: 7, maxZoom: 19, worldCopyJump: false });
    L.control.zoom({ position: 'bottomright' }).addTo(map);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19, className: 'soft-tiles',
      attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">contributeurs OpenStreetMap</a>',
    }).addTo(map);
    dots = new DotLayer().addTo(map);
    markerLayer = L.layerGroup().addTo(map);
    var moveTimer;
    map.on('moveend', function () {
      clearTimeout(moveTimer);
      moveTimer = setTimeout(function () { refreshList(); }, 40);
    });
    map.on('click', function (e) {
      var r = dots.hit(e.containerPoint);
      if (r) { openDetail(r.id, { pan: false }); return; }
      if (!$('detail').hidden && !isMobile()) closeDetail();
    });
    map.on('mousemove', function (e) {
      map.getContainer().style.cursor = dots.hit(e.containerPoint) ? 'pointer' : '';
    });
  }

  /** Tous les restaurants filtrés en petits points, sur un seul canevas. */
  var DotLayer = L.Layer.extend({
    onAdd: function (m) {
      this._c = L.DomUtil.create('canvas', 'dot-canvas');
      m.getPanes().overlayPane.appendChild(this._c);
      this._drawn = [];
      m.on('move resize viewreset', this.redraw, this);
      m.on('zoomstart', this._hide, this);
      m.on('zoomend', this._show, this);
      this.redraw();
    },
    onRemove: function (m) {
      L.DomUtil.remove(this._c);
      m.off('move resize viewreset', this.redraw, this);
      m.off('zoomstart', this._hide, this);
      m.off('zoomend', this._show, this);
    },
    _hide: function () { this._c.style.visibility = 'hidden'; },
    _show: function () { this._c.style.visibility = ''; this.redraw(); },
    redraw: function () {
      var m = this._map; if (!m) return;
      var size = m.getSize(), dpr = window.devicePixelRatio || 1, c = this._c;
      L.DomUtil.setPosition(c, m.containerPointToLayerPoint([0, 0]));
      if (c.width !== size.x * dpr || c.height !== size.y * dpr) {
        c.width = size.x * dpr; c.height = size.y * dpr;
        c.style.width = size.x + 'px'; c.style.height = size.y + 'px';
      }
      var ctx = c.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size.x, size.y);
      var z = m.getZoom(), far = z <= TOWN_ZOOM;
      var rad = far ? (z <= 8 ? 1.6 : z <= 10 ? 2.2 : 2.8) : (z <= 13 ? 3.2 : z <= 15 ? 4.2 : 5.5);
      var b = m.getBounds().pad(0.05), drawn = [];
      var list = filtered || [];
      ctx.globalAlpha = far ? 0.55 : 0.9;
      var pinned = this.pinned || {};
      for (var i = 0; i < list.length; i++) {
        var r = list[i];
        if (!b.contains([r.lat, r.lon])) continue;
        var p = m.latLngToContainerPoint([r.lat, r.lon]);
        drawn.push({ r: r, x: p.x, y: p.y });
        if (pinned[r.id]) continue;
        ctx.beginPath();
        ctx.arc(p.x, p.y, rad, 0, 6.2832);
        ctx.fillStyle = far ? '#8a4a3a' : r.g.color;
        ctx.fill();
        if (!far) { ctx.lineWidth = 1.5; ctx.strokeStyle = '#fff'; ctx.stroke(); }
      }
      ctx.globalAlpha = 1;
      this._drawn = drawn; this._rad = rad; this._far = far;
    },
    /** Le restaurant sous le doigt / la souris (null si aucun). */
    hit: function (pt) {
      if (!this._drawn) return null;
      var best = null, bd = Math.pow(Math.max(this._rad + 6, isMobile() ? 14 : 9), 2);
      for (var i = 0; i < this._drawn.length; i++) {
        var d = this._drawn[i], dx = d.x - pt.x, dy = d.y - pt.y, dd = dx * dx + dy * dy;
        if (dd < bd) { bd = dd; best = d.r; }
      }
      return best;
    },
  });

  function buildIndex() { /* plus de regroupement en bulles : rien à préparer */ }

  function townIcon(name, n, w) {
    return L.divIcon({
      className: 'town-wrap',
      html: '<div class="town"><b>' + esc(name) + '</b><span>' + nf(n) + '</span></div>',
      iconSize: [Math.round(w), 30],
    });
  }
  function pinIcon(r, withLabel, rank) {
    var s = statusOf(r);
    var closed = s && !s.open ? ' is-closed' : '';
    return L.divIcon({
      className: 'pin-wrap' + closed + (r.id === activeId ? ' is-active' : ''),
      html: '<div class="pin" style="--gc:' + r.g.color + '"><span>' + EMOJI[r.g.id] + '</span></div>' +
        (withLabel ? '<div class="pin-label">' + esc(r.name) + '</div>' : ''),
      iconSize: [30, 30], iconAnchor: [15, 34],
    });
  }

  /** Place des boîtes sans chevauchement (premier arrivé, premier servi). */
  function makePlacer() {
    var boxes = [];
    return function (x, y, w, h) {
      for (var i = 0; i < boxes.length; i++) {
        var o = boxes[i];
        if (x < o.x + o.w && x + w > o.x && y < o.y + o.h && y + h > o.y) return false;
      }
      boxes.push({ x: x, y: y, w: w, h: h });
      return true;
    };
  }

  function renderMarkers() {
    if (!map) return;
    var z = map.getZoom(), next = {}, place = makePlacer();
    var size = map.getSize();
    if (z <= TOWN_ZOOM) {
      // Une étiquette par ville, les plus grosses d'abord, sans qu'elles se chevauchent.
      var b = map.getBounds(), byTown = new Map();
      filtered.forEach(function (r) {
        if (!r.commune || !b.contains([r.lat, r.lon])) return;
        byTown.set(r.commune, (byTown.get(r.commune) || 0) + 1);
      });
      var towns = Array.from(byTown.entries()).sort(function (a, c) { return c[1] - a[1] || c[0].pop - a[0].pop; });
      var max = isMobile() ? (z <= 9 ? 9 : 14) : (z <= 8 ? 16 : 26), shown = 0;
      var minN = towns.length > 8 ? Math.max(2, Math.round((towns[0] ? towns[0][1] : 0) * 0.04)) : 1;
      for (var i = 0; i < towns.length && shown < max; i++) {
        var t = towns[i][0], n = towns[i][1];
        if (n < minN) break;
        var p = map.latLngToContainerPoint([t.lat, t.lon]);
        var w = 30 + t.name.length * 7.4 + nf(n).length * 7.6, h = 30;
        if (p.x - w / 2 < 4 || p.y - h / 2 < 4 || p.x + w / 2 > size.x - 4 || p.y + h / 2 > size.y - 4) continue;
        if (!place(p.x - w / 2 - 6, p.y - h / 2 - 4, w + 12, h + 8)) continue;
        var key = 't' + t.code + ':' + n, m = markers[key];
        if (!m) {
          m = L.marker([t.lat, t.lon], { icon: townIcon(t.name, n, w), keyboard: false, title: t.name + ' : ' + n + ' restaurants' });
          (function (town) {
            m.on('click', function () {
              var pts = filtered.filter(function (r) { return r.commune === town; }).map(function (r) { return [r.lat, r.lon]; });
              var bz = pts.length > 1 ? map.getBoundsZoom(L.latLngBounds(pts).pad(0.1)) : 14;
              map.flyTo([town.lat, town.lon], Math.min(15, Math.max(TOWN_ZOOM + 2, bz)), { duration: 0.6 });
            });
          })(t);
        }
        next[key] = m; shown++;
      }
    } else {
      // De près : une vraie épingle pour les premiers restos de la liste (et celui qui est ouvert).
      // On parcourt la liste dans l'ordre et on garde ceux qui ont de la place : les épingles
      // se répartissent sur toute la carte au lieu de s'empiler au centre.
      var top = (visible || []).slice(0, 250), maxPins = isMobile() ? 10 : 20, placed = 0;
      if (activeId != null && BY_ID[activeId]) top = [BY_ID[activeId]].concat(top.filter(function (r) { return r.id !== activeId; }));
      top.forEach(function (r) {
        if (placed >= maxPins && r.id !== activeId) return;
        var p = map.latLngToContainerPoint([r.lat, r.lon]);
        if (!place(p.x - 22, p.y - 40, 44, 44)) { if (r.id !== activeId) return; }
        placed++;
        var lw = Math.min(160, r.name.length * 6.6 + 8);
        var withLabel = z >= 13 && place(p.x - lw / 2, p.y + 2, lw, 16);
        var key = 'p' + r.id + (withLabel ? 'L' : '') + (r.id === activeId ? 'A' : ''), m = markers[key];
        if (!m) {
          m = L.marker([r.lat, r.lon], { icon: pinIcon(r, withLabel), title: r.name, riseOnHover: true, zIndexOffset: r.id === activeId ? 5000 : 0 });
          m.on('click', function (e) { L.DomEvent.stopPropagation(e); openDetail(r.id, { pan: false }); });
          m._rid = r.id;
        }
        next[key] = m;
      });
    }
    Object.keys(markers).forEach(function (k) { if (!next[k]) markerLayer.removeLayer(markers[k]); });
    Object.keys(next).forEach(function (k) { if (!markers[k]) markerLayer.addLayer(next[k]); });
    markers = next;
    // Pas de point sous une épingle.
    var pinned = {};
    Object.keys(next).forEach(function (k) { if (next[k]._rid != null) pinned[next[k]._rid] = 1; });
    if (dots) { dots.pinned = pinned; dots.redraw(); }
  }
  function markerEl(id) {
    for (var k in markers) if (markers[k]._rid === id) return markers[k].getElement();
    return null;
  }

  /* ---------- liste ---------- */
  function anchor() {
    if (me) return me;
    var c = map.getCenter();
    return { lat: c.lat, lon: c.lng };
  }
  function richness(r) {
    var n = 0;
    if (r.hours) n += 3; if (r.phone) n += 2; if (r.web) n += 2; if (r.cuisine) n += 2; if (r.street) n += 1;
    var f = r.flags & ~BIT.chain; while (f) { n += f & 1; f >>= 1; }
    return n;
  }
  function openRank(r) {
    var s = statusOf(r);
    if (!s) return 2;
    return s.open ? (s.soon ? 1 : 0) : 3;
  }

  function refreshList(keepScroll) {
    if (!map) return;
    var b = map.getBounds();
    var a = anchor();
    visible = filtered.filter(function (r) { return b.contains([r.lat, r.lon]); });
    visible.forEach(function (r) { r._d = meters(a.lat, a.lon, r.lat, r.lon); });
    var sort = $('sort').value;
    var cmp = {
      near: function (x, y) { return x._d - y._d; },
      open: function (x, y) { return openRank(x) - openRank(y) || x._d - y._d; },
      best: function (x, y) { return richness(y) - richness(x) || x._d - y._d; },
      name: function (x, y) { return x.name.localeCompare(y.name, 'fr'); },
    }[sort];
    visible.sort(cmp);
    shown = 0;
    $('results').innerHTML = '';
    if (!keepScroll) $('panel').scrollTop = 0;
    renderMore();
    renderCount();
    renderMarkers();
  }

  function renderCount() {
    var n = visible.length, total = filtered.length;
    var all = total === ALL.length;
    $('count').textContent = n === total
      ? plural(n, 'restaurant', 'restaurants') + (all ? ' à découvrir' : '')
      : plural(n, 'restaurant', 'restaurants') + ' dans cette zone';
    var sub = [];
    if (n !== total) sub.push(nf(total) + ' dans toute la région');
    else if (all) sub.push('Dans les Hauts-de-France');
    var a = activeCount();
    if (a) sub.push(plural(a, 'filtre actif', 'filtres actifs'));
    $('countSub').textContent = sub.join(' · ');
    $('empty').hidden = n > 0;
    $('more').hidden = shown >= n;
    renderAiSummary();
    renderRelax();
  }

  /* ---------- photos, logos, couvertures ----------
   * Photo quand OpenStreetMap en a une (Wikimedia Commons, Panoramax), logo pour les
   * chaînes (Wikidata), sinon une couverture dessinée avec l'emoji de la cuisine. */
  var COMMONS = 'https://commons.wikimedia.org/wiki/Special:FilePath/';
  function photoUrl(r, w) {
    var p = r.photo, v = p.slice(2);
    if (p[0] === 'c') return COMMONS + encodeURIComponent(v) + '?width=' + w;
    if (p[0] === 'p') return 'https://api.panoramax.xyz/api/pictures/' + v + '/' + (w > 200 ? 'sd' : 'thumb') + '.jpg';
    if (p[0] === 'u') return v;
    return '';
  }
  function photoCredit(r) {
    var p = r.photo, v = p.slice(2);
    if (p[0] === 'c') return { label: 'Wikimedia Commons', url: 'https://commons.wikimedia.org/wiki/File:' + encodeURIComponent(v) };
    if (p[0] === 'p') return { label: 'Panoramax', url: 'https://api.panoramax.xyz/#focus=pic&pic=' + v };
    try { return { label: new URL(v).hostname.replace(/^www\./, ''), url: v }; } catch (e) { return { label: 'site du restaurant', url: v }; }
  }
  function logoUrl(r, w) { return r.logo ? COMMONS + encodeURIComponent(r.logo) + '?width=' + w : ''; }
  var coverCache = {};
  function coverBg(g) {
    if (coverCache[g.id]) return coverCache[g.id];
    var e = EMOJI[g.id];
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="132" height="132"><g font-size="28" opacity=".2" font-family="Apple Color Emoji,Segoe UI Emoji,Noto Color Emoji,sans-serif">' +
      '<text x="8" y="40" transform="rotate(-16 24 30)">' + e + '</text><text x="74" y="104" transform="rotate(14 90 92)">' + e + '</text></g></svg>';
    return (coverCache[g.id] = 'url("data:image/svg+xml,' + encodeURIComponent(svg) + '")');
  }
  function imgTag(src, cls) {
    return '<img class="' + cls + '" src="' + esc(src) + '" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">';
  }
  function badgeHtml(r) {
    var ph = r.photo && photoUrl(r, 120), lg = !ph && logoUrl(r, 96);
    if (ph) return '<div class="card-badge has-photo" aria-hidden="true" data-emoji="' + EMOJI[r.g.id] + '">' + imgTag(ph, 'b-img') + '</div>';
    if (lg) return '<div class="card-badge has-logo" aria-hidden="true" data-emoji="' + EMOJI[r.g.id] + '">' + imgTag(lg, 'b-img') + '</div>';
    return '<div class="card-badge" aria-hidden="true">' + EMOJI[r.g.id] + '</div>';
  }

  function cardHtml(r) {
    var meta = ['<span class="genre">' + esc(r.g.short) + '</span>'];
    if (r.countryLabel && r.countryLabel !== 'France' && r.g.id !== 'monde') meta.push(esc(r.countryLabel));
    meta.push(priceHtml(r.price, r.priceKnown));
    if (r.commune) meta.push(esc(r.commune.name));
    var tags = [];
    if (r.fast) tags.push('<span class="tag">Restauration rapide</span>');
    if (has(r, 'vegetarian') || r.g.id === 'vege') tags.push('<span class="tag t-veg">Végétarien</span>');
    if (has(r, 'terrace')) tags.push('<span class="tag">Terrasse</span>');
    if (has(r, 'chain')) tags.push('<span class="tag t-chain">Chaîne</span>');
    var fav = favs.has(r.id);
    return '<li class="card" data-id="' + r.id + '" style="--gc:' + r.g.color + '" tabindex="0">' +
      '<button class="fav-btn' + (fav ? ' is-fav' : '') + '" type="button" data-fav="' + r.id + '" aria-pressed="' + fav + '" aria-label="Favori : ' + esc(r.name) + '">' +
      '<svg viewBox="0 0 24 24"><path d="M12 20.5s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.5 2.7c0 5.6-7.5 10.2-7.5 10.2Z"/></svg></button>' +
      badgeHtml(r) +
      '<div class="card-main">' +
      '<div class="card-title"><h3>' + esc(r.name) + '</h3>' + (me ? '<span class="card-dist">' + fmtDist(r._d) + '</span>' : '') + '</div>' +
      '<p class="card-meta">' + meta.join('<span class="sep">•</span>') + '</p>' +
      '<div class="card-foot">' + statusHtml(r) + tags.slice(0, 3).join('') + '</div>' +
      '</div></li>';
  }

  function renderMore() {
    var next = visible.slice(shown, shown + PAGE);
    if (!next.length) { $('more').hidden = true; return; }
    $('results').insertAdjacentHTML('beforeend', next.map(cardHtml).join(''));
    shown += next.length;
    $('more').hidden = shown >= visible.length;
    if (activeId) markActiveCard();
  }

  function markActiveCard() {
    document.querySelectorAll('.card.is-active').forEach(function (c) { c.classList.remove('is-active'); });
    if (!activeId) return;
    var c = document.querySelector('.card[data-id="' + activeId + '"]');
    if (c) c.classList.add('is-active');
  }

  /* ---------- fiche ---------- */
  var DAYS_FR = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];
  function hoursTable(r) {
    var week = Hours.parse(r.hours);
    if (!week) {
      return '<p class="d-note">Horaires indiqués sur OpenStreetMap&nbsp;: <code>' + esc(r.hours) + '</code></p>';
    }
    var today = (new Date().getDay() + 6) % 7;
    function fmt(m) { m = m % 1440; return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); }
    return '<table class="hours">' + week.map(function (slots, d) {
      var t = slots.length ? slots.map(function (s) { return fmt(s[0]) + ' – ' + fmt(s[1]); }).join(', ') : 'Fermé';
      return '<tr' + (d === today ? ' class="today"' : '') + '><td>' + DAYS_FR[d] + '</td><td>' + t + '</td></tr>';
    }).join('') + '</table>';
  }
  function nearby(r) {
    var same = [], other = [];
    ALL.forEach(function (o) {
      if (o.id === r.id) return;
      var d = meters(r.lat, r.lon, o.lat, o.lon);
      if (d > 3000) return;
      (o.g.id === r.g.id ? same : other).push({ o: o, d: d });
    });
    var pool = same.length >= 2 ? same : same.concat(other);
    pool.sort(function (a, b) { return a.d - b.d; });
    return { list: pool.slice(0, 4), same: same.length >= 2 };
  }
  function osmUrl(id) {
    var type = { n: 'node', w: 'way', r: 'relation' }[id[0]];
    return 'https://www.openstreetmap.org/' + type + '/' + id.slice(1);
  }

  /* « Y aller » : on laisse choisir l'appli de navigation. */
  var NAV_KEY = 'tablee_nav_v1';
  function navApps(r) {
    var ll = r.lat + ',' + r.lon, q = encodeURIComponent(r.name);
    var apps = [
      { id: 'google', label: 'Google Maps', mark: 'G', url: 'https://www.google.com/maps/dir/?api=1&destination=' + ll },
      { id: 'apple', label: 'Plans (Apple)', mark: '', url: 'https://maps.apple.com/?daddr=' + ll + '&q=' + q },
      { id: 'waze', label: 'Waze', mark: 'W', url: 'https://waze.com/ul?ll=' + ll + '&navigate=yes' },
    ];
    var last = '';
    try { last = localStorage.getItem(NAV_KEY) || ''; } catch (e) {}
    apps.sort(function (a, b) { return (b.id === last) - (a.id === last); });
    return apps;
  }

  /* « Signaler un problème » : envoie une note publique à OpenStreetMap, que des
   * bénévoles traitent. Pas de compte, pas de nom : juste le message. */
  var REPORT_KEY = 'tablee_reports_v1';
  var REASONS = [
    { id: 'closed', label: 'Fermé définitivement' },
    { id: 'hours', label: 'Horaires faux' },
    { id: 'place', label: 'Mauvais emplacement' },
    { id: 'name', label: 'Nom ou cuisine faux' },
    { id: 'other', label: 'Autre chose' },
  ];
  var reportState = { reason: '', sending: false };
  function reportedList() { try { return JSON.parse(localStorage.getItem(REPORT_KEY) || '{}'); } catch (e) { return {}; } }
  function reportHtml(r, open) {
    var done = reportedList()[r.id];
    var head = '<h4>Une erreur sur cette fiche&nbsp;?</h4>';
    if (done) {
      return head + '<p class="d-note d-report-done">✓ Merci, vous l’avez signalée. <a target="_blank" rel="noopener" href="https://www.openstreetmap.org/note/' + esc(String(done)) + '">Suivre le signalement</a></p>';
    }
    if (!open) {
      return head + '<p class="d-note">Les infos viennent d’OpenStreetMap, la carte libre que tout le monde peut corriger.</p>' +
        '<div class="d-report-btns"><button class="btn btn-soft btn-s" type="button" data-report="open">Signaler un problème</button>' +
        '<a class="d-report-self" target="_blank" rel="noopener" href="' + osmUrl(r.id) + '">Corriger moi-même</a></div>';
    }
    return head + '<form class="d-report" id="reportForm">' +
      '<p class="d-note">Qu’est-ce qui ne va pas&nbsp;?</p><div class="pills pills-s" role="group" aria-label="Problème">' +
      REASONS.map(function (o) { return '<button type="button" class="pill" data-reason="' + o.id + '" aria-pressed="' + (reportState.reason === o.id) + '">' + o.label + '</button>'; }).join('') + '</div>' +
      '<textarea id="reportText" rows="2" maxlength="500" placeholder="Un détail qui aide (facultatif) : nouveaux horaires, nouveau nom…" aria-label="Précisions"></textarea>' +
      '<p class="d-note">Votre message sera <b>public</b> sur OpenStreetMap, sans votre nom. Des bénévoles corrigeront la carte.</p>' +
      '<p class="ai-error" id="reportError" role="alert" hidden></p>' +
      '<div class="d-report-btns"><button class="btn btn-primary btn-s" type="submit" id="reportSend"' + (reportState.reason ? '' : ' disabled') + '>Envoyer</button>' +
      '<button class="btn btn-soft btn-s" type="button" data-report="cancel">Annuler</button></div></form>';
  }
  function renderReport(r, open) {
    var sec = $('reportSec'); if (!sec) return;
    var keep = $('reportText') ? $('reportText').value : '';
    sec.innerHTML = reportHtml(r, open);
    if ($('reportText')) $('reportText').value = keep;
  }
  function sendReport(r) {
    if (reportState.sending || !reportState.reason) return;
    var reason = REASONS.filter(function (o) { return o.id === reportState.reason; })[0];
    var extra = ($('reportText').value || '').trim();
    if (reason.id === 'other' && extra.length < 5) { var er = $('reportError'); er.textContent = 'Dites-nous en quelques mots ce qui ne va pas.'; er.hidden = false; return; }
    var text = reason.label + ' : « ' + r.name + ' » ' + osmUrl(r.id) + (extra ? '\n' + extra : '') +
      '\n\n(Signalé par un visiteur de Tablée, carte des restaurants des Hauts-de-France.)';
    reportState.sending = true;
    $('reportSend').disabled = true; $('reportSend').textContent = 'Envoi…';
    var body = 'lat=' + r.lat + '&lon=' + r.lon + '&text=' + encodeURIComponent(text);
    fetch('https://api.openstreetmap.org/api/0.6/notes.json', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: body,
    }).then(function (res) {
      if (!res.ok) throw new Error(res.status);
      return res.json();
    }).then(function (j) {
      var id = j && j.properties && j.properties.id;
      var list = reportedList(); list[r.id] = id || 1;
      try { localStorage.setItem(REPORT_KEY, JSON.stringify(list)); } catch (e) {}
      reportState = { reason: '', sending: false };
      if (activeId === r.id) renderReport(r);
      toast('Merci ! Votre signalement est envoyé.');
    }).catch(function () {
      reportState.sending = false;
      var er = $('reportError');
      if (er) { er.textContent = 'L’envoi n’a pas marché. Vérifiez votre connexion et réessayez.'; er.hidden = false; }
      if ($('reportSend')) { $('reportSend').disabled = false; $('reportSend').textContent = 'Envoyer'; }
    });
  }

  /* ---------- Note et avis Google ----------
   * Rien n'est chargé tant qu'on ne touche pas le bouton : chaque ouverture coûte un
   * appel chez Google (1 000 gratuits par mois). Le serveur (ai/src/index.js) garde la clé. */
  function googleUrl() { return AI_URL.replace(/\/parse$/, '/google'); }
  var googleOn = false;
  function checkGoogle() {
    fetch(googleUrl() + '/status').then(function (r) { return r.json(); }).then(function (j) {
      googleOn = !!j.on;
      var sec = $('googleSec'); if (sec) sec.hidden = !googleOn;
    }).catch(function () {});
  }
  var GOOGLE_G = '<svg class="g-logo" viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M22.5 12.3c0-.8-.1-1.5-.2-2.2H12v4.2h5.9a5 5 0 0 1-2.2 3.3v2.7h3.5c2.1-1.9 3.3-4.7 3.3-8Z"/><path fill="#34A853" d="M12 23c3 0 5.5-1 7.2-2.7l-3.5-2.7c-1 .7-2.2 1.1-3.7 1.1-2.9 0-5.3-1.9-6.2-4.5H2.2v2.8A11 11 0 0 0 12 23Z"/><path fill="#FBBC05" d="M5.8 14.2a6.6 6.6 0 0 1 0-4.3V7.1H2.2a11 11 0 0 0 0 9.9l3.6-2.8Z"/><path fill="#EA4335" d="M12 5.4c1.6 0 3.1.6 4.2 1.7l3.2-3.2A11 11 0 0 0 2.2 7.1l3.6 2.8C6.7 7.3 9.1 5.4 12 5.4Z"/></svg>';
  function googleIdleHtml() {
    return '<h4>Avis Google</h4><button class="btn btn-soft g-load" type="button" data-google="load">' + GOOGLE_G + 'Voir la note et les avis Google</button>';
  }
  function starsHtml(n) {
    var full = Math.round(n * 2) / 2, out = '';
    for (var i = 1; i <= 5; i++) out += '<span class="g-star' + (full >= i ? ' on' : full >= i - 0.5 ? ' half' : '') + '">★</span>';
    return '<span class="g-stars" aria-label="' + String(n).replace('.', ',') + ' sur 5">' + out + '</span>';
  }
  function loadGoogle(r) {
    var sec = $('googleSec'); if (!sec) return;
    sec.innerHTML = '<h4>Avis Google</h4><div class="vote-loading g-wait" aria-hidden="true"></div><p class="sr-only" role="status">Chargement des avis…</p>';
    var q = '?name=' + encodeURIComponent(r.name) + '&lat=' + r.lat + '&lon=' + r.lon;
    fetch(googleUrl() + '/' + r.id + q).then(function (res) {
      return res.json().then(function (j) { if (!res.ok) throw new Error(j.error || 'Les avis Google ne répondent pas.'); return j; });
    }).then(function (j) {
      if (activeId !== r.id || !$('googleSec')) return;
      var gq = encodeURIComponent(r.name + ' ' + (r.commune ? r.commune.name : ''));
      if (j.none || !j.count) {
        $('googleSec').innerHTML = '<h4>Avis Google</h4><p class="d-note">Google n’a pas encore d’avis sur ce restaurant. ' +
          '<a target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=' + gq + '">Chercher sur Google Maps</a></p>';
        return;
      }
      $('googleSec').innerHTML = '<h4>Avis Google</h4>' +
        '<div class="g-head"><span class="g-note">' + j.rating.toFixed(1).replace('.', ',') + '</span><div>' + starsHtml(j.rating) +
        '<span class="g-count">' + plural(j.count, 'avis', 'avis') + ' sur Google</span></div></div>' +
        '<ul class="g-reviews">' + j.reviews.map(function (v) {
          var who = v.authorUrl ? '<a target="_blank" rel="noopener" href="' + esc(v.authorUrl) + '">' + esc(v.author) + '</a>' : esc(v.author);
          return '<li class="g-review"><div class="g-who">' +
            (v.photo ? '<img src="' + esc(v.photo) + '" alt="" loading="lazy" referrerpolicy="no-referrer">' : '<span class="g-ava" aria-hidden="true">' + esc(v.author.charAt(0)) + '</span>') +
            '<div><b>' + who + '</b><span>' + starsHtml(v.stars) + ' ' + esc(v.when) + '</span></div></div>' +
            (v.text ? '<p class="g-text' + (v.text.length > 220 ? ' is-clamped' : '') + '">' + esc(v.text) + '</p>' + (v.text.length > 220 ? '<button class="g-more" type="button" data-gmore>Lire la suite</button>' : '') : '') +
            '</li>';
        }).join('') + '</ul>' +
        '<p class="g-foot">' + GOOGLE_G + '<span>Avis fournis par Google</span>' +
        (j.url ? '<a target="_blank" rel="noopener" href="' + esc(j.url) + '">Tous les avis sur Google Maps</a>' : '') + '</p>';
    }).catch(function (err) {
      if (activeId !== r.id || !$('googleSec')) return;
      $('googleSec').innerHTML = googleIdleHtml() + '<p class="ai-error">' + esc(err.message) + '</p>';
    });
  }

  function openDetail(id, opts) {
    var r = BY_ID[id];
    if (!r) return;
    opts = opts || {};
    var prev = activeId;
    activeId = id;
    if (prev !== id) reportState = { reason: '', sending: false };
    var s = statusOf(r);
    var addr = [r.street, r.commune ? (r.commune.cp + ' ' + r.commune.name).trim() : ''].filter(Boolean).join(', ');
    var gq = encodeURIComponent(r.name + ' ' + (r.commune ? r.commune.name : ''));
    var tags = [];
    DIETS.concat(SERVICES).forEach(function (o) { if (has(r, o.id)) tags.push('<span class="tag' + (o.id === 'vegetarian' || o.id === 'vegan' ? ' t-veg' : '') + '">' + o.icon + ' ' + o.label + '</span>'); });
    if (has(r, 'onlytakeaway')) tags.push('<span class="tag">🥡 Uniquement à emporter</span>');
    tags.push(has(r, 'chain') ? '<span class="tag t-chain">Chaîne</span>' : '<span class="tag t-local">Indépendant</span>');
    var near = nearby(r);
    var fav = favs.has(r.id);
    var cuisineFr = Cuisines.tagsFr(r.cuisine);

    var heroPhoto = r.photo ? photoUrl(r, 800) : '', credit = r.photo ? photoCredit(r) : null;
    var heroLogo = !heroPhoto && r.logo ? logoUrl(r, 160) : '';
    $('detailCard').innerHTML =
      '<div class="d-hero' + (heroPhoto ? ' has-photo' : '') + '" style="--gc:' + r.g.color + ';--cover:' + coverBg(r.g).replace(/"/g, '&quot;') + '">' +
        (heroPhoto ? '<div class="d-photo">' + imgTag(heroPhoto, 'd-photo-img') +
          '<a class="d-credit" target="_blank" rel="noopener" href="' + esc(credit.url) + '">Photo&nbsp;: ' + esc(credit.label) + '</a></div>' : '') +
        '<button class="icon-btn d-fav' + (fav ? ' is-fav' : '') + '" type="button" data-fav="' + r.id + '" aria-pressed="' + fav + '" aria-label="Ajouter aux favoris">' +
          '<svg viewBox="0 0 24 24"><path d="M12 20.5s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.5 2.7c0 5.6-7.5 10.2-7.5 10.2Z"/></svg></button>' +
        '<button class="icon-btn d-close" type="button" id="detailClose" aria-label="Fermer la fiche"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg></button>' +
        (heroPhoto ? '' : '<div class="d-emoji' + (heroLogo ? ' has-logo' : '') + '" aria-hidden="true" data-emoji="' + EMOJI[r.g.id] + '">' + (heroLogo ? imgTag(heroLogo, 'b-img') : EMOJI[r.g.id]) + '</div>') +
        '<h2 id="dName">' + esc(r.name) + '</h2>' +
        '<div class="d-sub"><span class="genre">' + esc(r.g.label) + '</span>' +
          (r.countryLabel ? '<span>· ' + esc(r.countryLabel) + '</span>' : '') +
          '<span>· ' + priceHtml(r.price, r.priceKnown) + (r.priceKnown ? '' : ' <small style="color:var(--muted)">(estimé)</small>') + '</span>' +
          (r.fast ? '<span>· Restauration rapide</span>' : '') + '</div>' +
        '<div class="d-status">' + (s ? statusHtml(r) : '<span class="status">Horaires inconnus</span>') + '</div>' +
      '</div>' +
      '<div class="d-actions">' +
        '<button class="d-act" type="button" id="btnRoute" aria-expanded="false" aria-controls="routeMenu"><span class="ic"><svg viewBox="0 0 24 24"><path d="M3 11 21 3l-8 18-2-8-8-2Z"/></svg></span>Y aller</button>' +
        '<a class="d-act' + (r.phone ? '' : ' is-disabled') + '" href="' + (r.phone ? 'tel:' + esc(r.phone.replace(/[^\d+]/g, '')) : '#') + '"' + (r.phone ? '' : ' aria-disabled="true" tabindex="-1"') + '><span class="ic"><svg viewBox="0 0 24 24"><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/></svg></span>Appeler</a>' +
        '<a class="d-act' + (r.web ? '' : ' is-disabled') + '" target="_blank" rel="noopener" href="' + (r.web ? esc(r.web) : '#') + '"' + (r.web ? '' : ' aria-disabled="true" tabindex="-1"') + '><span class="ic"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.7 3.7 5.7 3.7 9s-1.2 6.3-3.7 9c-2.5-2.7-3.7-5.7-3.7-9S9.5 5.7 12 3"/></svg></span>Site web</a>' +
        '<button class="d-act" type="button" id="btnShare"><span class="ic"><svg viewBox="0 0 24 24"><circle cx="18" cy="5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="19" r="2.5"/><path d="m8.2 10.8 7.6-4.4M8.2 13.2l7.6 4.4"/></svg></span>Partager</button>' +
      '</div>' +
      '<div class="d-route" id="routeMenu" hidden><p>Ouvrir l’itinéraire avec&nbsp;:</p><div class="d-route-apps">' +
        navApps(r).map(function (a) {
          return '<a class="d-route-app" target="_blank" rel="noopener" data-nav="' + a.id + '" href="' + esc(a.url) + '"><span class="nav-logo nav-' + a.id + '" aria-hidden="true">' + a.mark + '</span>' + a.label + '</a>';
        }).join('') + '</div></div>' +
      '<div class="d-sec"><h4>Adresse</h4>' +
        '<div class="d-row"><svg viewBox="0 0 24 24"><path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21Z"/><circle cx="12" cy="9.5" r="2.5"/></svg><div>' + (addr ? esc(addr) : '<span class="d-unknown">Adresse non précisée</span>') +
          (me ? '<br><small style="color:var(--muted)">à ' + fmtDist(meters(me.lat, me.lon, r.lat, r.lon)) + ' de vous</small>' : '') + '</div></div>' +
        (r.phone ? '<div class="d-row"><svg viewBox="0 0 24 24"><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/></svg><a href="tel:' + esc(r.phone.replace(/[^\d+]/g, '')) + '">' + esc(r.phone) + '</a></div>' : '') +
        (r.web ? '<div class="d-row"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M3 12h18"/></svg><a target="_blank" rel="noopener" href="' + esc(r.web) + '">' + esc(r.web.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')) + '</a></div>' : '') +
        '<div class="d-row"><svg viewBox="0 0 24 24"><path d="m12 3 2.6 5.6 6 .7-4.5 4.1 1.2 6-5.3-3-5.3 3 1.2-6L3.4 9.3l6-.7Z"/></svg><a target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=' + gq + '">Voir les avis sur Google</a></div>' +
      '</div>' +
      '<div class="d-sec d-google" id="googleSec"' + (googleOn ? '' : ' hidden') + '>' + googleIdleHtml() + '</div>' +
      '<div class="d-sec"><h4>Horaires</h4>' + (r.hours ? hoursTable(r) : '<p class="d-note">On ne connaît pas encore ses horaires. Pensez à appeler avant de vous déplacer.</p>') + '</div>' +
      (cuisineFr ? '<div class="d-sec"><h4>Cuisine</h4><p class="d-note" style="color:var(--ink-2);font-size:14px">' + esc(cuisineFr.charAt(0).toUpperCase() + cuisineFr.slice(1)) + '</p></div>' :
        (r.guessed ? '<div class="d-sec"><h4>Cuisine</h4><p class="d-note">Type deviné d’après le nom du restaurant.</p></div>' : '')) +
      '<div class="d-sec"><h4>Sur place</h4><div class="d-tags">' + tags.join('') + '</div></div>' +
      (near.list.length ? '<div class="d-sec"><h4>' + (near.same ? 'Même genre, juste à côté' : 'Juste à côté') + '</h4><div class="d-near">' +
        near.list.map(function (n) {
          return '<button type="button" data-goto="' + n.o.id + '" style="--gc:' + n.o.g.color + '"><span class="mini">' + EMOJI[n.o.g.id] + '</span>' +
            '<span><b>' + esc(n.o.name) + '</b><small>' + esc(n.o.g.short) + ' · ' + fmtDist(n.d) + '</small></span></button>';
        }).join('') + '</div></div>' : '') +
      '<div class="d-sec d-report-sec" id="reportSec">' + reportHtml(r) + '</div>';

    $('detail').hidden = false;
    $('detailCard').scrollTop = 0;
    $('detailClose').onclick = closeDetail;
    $('btnShare').onclick = function () { share(r); };
    $('btnRoute').onclick = function () {
      var m = $('routeMenu'), open = m.hidden;
      m.hidden = !open; this.setAttribute('aria-expanded', open);
      if (open) m.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    };

    if (history.replaceState) history.replaceState(null, '', '#r=' + r.id);
    markActiveCard();
    if (prev !== id) renderMarkersHard();
    if (opts.pan !== false) {
      var z = Math.max(map.getZoom(), 16);
      if (isMobile()) {
        // Le resto doit rester visible au-dessus de la fiche (qui couvre le bas de l'écran).
        var target = map.project([r.lat, r.lon], z).add([0, map.getSize().y * 0.28]);
        map.flyTo(map.unproject(target, z), z, { duration: 0.6 });
      } else {
        // Place le resto dans la partie de la carte que la fiche ne cache pas.
        var mr = map.getContainer().getBoundingClientRect(), cr = $('detail').getBoundingClientRect();
        var leftFree = Math.max(0, cr.left - mr.left), rightFree = Math.max(0, mr.right - cr.right);
        var cx = leftFree >= rightFree ? mr.left + leftFree / 2 : cr.right + rightFree / 2;
        var dx = (mr.left + mr.width / 2) - cx;
        var pt = map.project([r.lat, r.lon], z).add([dx, 0]);
        map.flyTo(map.unproject(pt, z), z, { duration: 0.6 });
      }
    }
    var card = document.querySelector('.card[data-id="' + id + '"]');
    if (card && !isMobile()) card.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  function renderMarkersHard() {
    markerLayer.clearLayers(); markers = {}; renderMarkers();
  }
  function closeDetail() {
    if ($('detail').hidden) return;
    $('detail').hidden = true;
    activeId = null;
    markActiveCard();
    renderMarkersHard();
    if (history.replaceState) history.replaceState(null, '', location.pathname + location.search);
  }
  function share(r) {
    var url = location.href.split('#')[0] + '#r=' + r.id;
    var text = r.name + ' — ' + r.g.short + (r.commune ? ', ' + r.commune.name : '');
    if (navigator.share) {
      navigator.share({ title: r.name, text: text, url: url }).catch(function () {});
    } else if (navigator.clipboard) {
      navigator.clipboard.writeText(url).then(function () { toast('Lien copié dans le presse-papiers'); }, function () { toast(url); });
    } else { toast(url); }
  }

  /* ---------- recherche ---------- */
  var sgItems = [], sgIndex = -1;
  function suggest() {
    var raw = $('q').value, q = norm(raw);
    $('qClear').hidden = !raw;
    if (q.length < 2) { closeSuggest(); return; }
    var out = [];
    // Villes
    var towns = COMMUNES.filter(function (c) { return c.norm.indexOf(q) === 0 || c.norm.indexOf(' ' + q) !== -1; })
      .sort(function (a, b) { return (b.norm.indexOf(q) === 0) - (a.norm.indexOf(q) === 0) || b.pop - a.pop; }).slice(0, 5);
    if (towns.length) out.push({ title: 'Villes' });
    towns.forEach(function (c) {
      out.push({ kind: 'town', c: c, ico: '<svg viewBox="0 0 24 24"><path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21Z"/><circle cx="12" cy="9.5" r="2.5"/></svg>',
        label: c.name, sub: c.cp + (c.pop ? ' · ' + nf(c.pop) + ' hab.' : ''), count: c.n ? plural(c.n, 'resto', 'restos') : '' });
    });
    // Genres et pays
    var kinds = [];
    G.forEach(function (g) { if (g.id !== 'autre' && (norm(g.label).indexOf(q) !== -1 || g.tags.some(function (t) { return norm(t).indexOf(q) === 0; }) || g.words.some(function (w) { return norm(w).trim() === q; }))) kinds.push({ kind: 'genre', g: g }); });
    Cuisines.COUNTRY_IDS.forEach(function (id) { var c = Cuisines.COUNTRIES[id]; if (norm(c.label).indexOf(q) !== -1) kinds.push({ kind: 'country', id: id, label: c.label }); });
    if (kinds.length) out.push({ title: 'Types de cuisine' });
    kinds.slice(0, 5).forEach(function (k) {
      if (k.kind === 'genre') out.push({ kind: 'genre', g: k.g, ico: EMOJI[k.g.id], label: k.g.label, sub: 'Filtrer par type de cuisine', count: plural(countGenre[k.g.id] || 0, 'resto', 'restos') });
      else out.push({ kind: 'country', id: k.id, ico: '🌍', label: 'Cuisine : ' + k.label, sub: 'Filtrer par pays', count: plural(countCountry[k.id] || 0, 'resto', 'restos') });
    });
    // Restaurants
    var a = anchor();
    var names = ALL.filter(function (r) { return r.nname.indexOf(q) !== -1; })
      .map(function (r) { return { r: r, s: (r.nname.indexOf(q) === 0 ? 0 : 1), d: meters(a.lat, a.lon, r.lat, r.lon) }; })
      .sort(function (x, y) { return x.s - y.s || x.d - y.d; }).slice(0, 6);
    if (names.length) out.push({ title: 'Restaurants' });
    names.forEach(function (n) {
      out.push({ kind: 'resto', r: n.r, ico: EMOJI[n.r.g.id], label: n.r.name, sub: n.r.g.short + (n.r.commune ? ' · ' + n.r.commune.name : ''), count: '' });
    });
    var nText = ALL.filter(function (r) { return r.search.indexOf(q) !== -1; }).length;
    if (nText) out.push({ kind: 'text', q: q, raw: raw.trim(), ico: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
      label: 'Tous les restos contenant « ' + raw.trim() + ' »', sub: 'Dans le nom, la cuisine ou la ville', count: plural(nText, 'resto', 'restos') });

    if (raw.trim().split(/\s+/).length >= 3) {
      out.unshift({ kind: 'ai', raw: raw.trim(), cls: ' sg-ai', ico: SPARK, label: 'Demander à l’IA', sub: '« ' + raw.trim() + ' »', count: '' });
    }
    sgItems = out.filter(function (o) { return !o.title; });
    sgIndex = sgItems.length ? 0 : -1;
    if (!out.length) {
      $('suggest').innerHTML = '<li class="sg-title">Aucun résultat pour « ' + esc(raw) + ' »</li>';
    } else {
      var i = -1;
      $('suggest').innerHTML = out.map(function (o) {
        if (o.title) return '<li class="sg-title" role="presentation">' + o.title + '</li>';
        i++;
        var label = esc(o.label);
        return '<li class="sg' + (o.cls || '') + '" role="option" data-i="' + i + '" aria-selected="' + (i === sgIndex) + '" id="sg' + i + '">' +
          '<span class="sg-ico">' + o.ico + '</span><span class="sg-main"><b>' + label + '</b><small>' + esc(o.sub) + '</small></span>' +
          (o.count ? '<span class="sg-count">' + o.count + '</span>' : '') + '</li>';
      }).join('');
    }
    $('suggest').hidden = false;
    $('q').setAttribute('aria-expanded', 'true');
  }
  function closeSuggest() {
    $('suggest').hidden = true; sgItems = []; sgIndex = -1;
    $('q').setAttribute('aria-expanded', 'false');
  }
  function moveSel(d) {
    if (!sgItems.length) return;
    sgIndex = (sgIndex + d + sgItems.length) % sgItems.length;
    document.querySelectorAll('.sg').forEach(function (el) { el.setAttribute('aria-selected', +el.dataset.i === sgIndex); });
    var el = $('sg' + sgIndex); if (el) el.scrollIntoView({ block: 'nearest' });
  }
  function pick(o) {
    closeSuggest();
    if (!o) return;
    $('q').blur();
    if (o.kind === 'town') {
      $('q').value = o.c.name; $('qClear').hidden = false;
      var z = o.c.pop > 100000 ? 13 : o.c.pop > 15000 ? 14 : 15;
      map.flyTo([o.c.lat, o.c.lon], z, { duration: 0.8 });
      if (isMobile()) setSheet(false);
    } else if (o.kind === 'genre') {
      $('q').value = ''; $('qClear').hidden = true;
      F.genres.add(o.g.id); applyFilters();
      toast(o.g.label + ' : ' + plural(filtered.length, 'restaurant', 'restaurants'));
    } else if (o.kind === 'country') {
      $('q').value = ''; $('qClear').hidden = true;
      F.countries.add(o.id); applyFilters();
    } else if (o.kind === 'resto') {
      $('q').value = ''; $('qClear').hidden = true;
      openDetail(o.r.id);
    } else if (o.kind === 'ai') {
      $('q').value = ''; $('qClear').hidden = true;
      openAi(o.raw, true);
    } else if (o.kind === 'text') {
      F.text = o.q; applyFilters();
      fitToFiltered();
    }
  }
  function fitToFiltered() {
    if (!filtered.length || filtered.length > 3000) return;
    var b = L.latLngBounds(filtered.map(function (r) { return [r.lat, r.lon]; }));
    map.flyToBounds(b.pad(0.1), { maxZoom: 15, duration: 0.8 });
  }

  /* ---------- filtres rapides + puces actives ---------- */
  var countGenre = {}, countCountry = {};
  function topGenres() {
    return G.filter(function (g) { return g.id !== 'autre'; })
      .sort(function (a, b) { return (countGenre[b.id] || 0) - (countGenre[a.id] || 0); }).slice(0, 9);
  }
  function renderQuickGenres() {
    $('quickGenres').innerHTML = topGenres().map(function (g) {
      return '<button class="chip chip-genre" type="button" data-qgenre="' + g.id + '" style="--gc:' + g.color + '"><span class="g-emoji" aria-hidden="true">' + EMOJI[g.id] + '</span>' + esc(g.short) + '</button>';
    }).join('');
  }
  function syncQuickChips() {
    var st = { open: F.open === 'now', price1: F.prices.size === 1 && F.prices.has(1), vegetarian: F.diets.has('vegetarian'), terrace: F.services.has('terrace'), local: F.local };
    document.querySelectorAll('[data-quick]').forEach(function (b) { b.setAttribute('aria-pressed', !!st[b.dataset.quick]); });
    document.querySelectorAll('[data-qgenre]').forEach(function (b) { b.setAttribute('aria-pressed', F.genres.has(b.dataset.qgenre)); });
    $('btnFavs').setAttribute('aria-pressed', F.favs);
  }
  function quick(k) {
    if (k === 'open') { F.open = F.open === 'now' ? '' : 'now'; F.unknownHours = false; if (F.open) toast('Seuls les restos dont on connaît les horaires sont affichés'); }
    if (k === 'price1') { if (F.prices.size === 1 && F.prices.has(1)) F.prices.clear(); else { F.prices.clear(); F.prices.add(1); } }
    if (k === 'vegetarian') toggleSet(F.diets, 'vegetarian');
    if (k === 'terrace') toggleSet(F.services, 'terrace');
    if (k === 'local') F.local = !F.local;
    applyFilters();
  }
  function toggleSet(set, v) { if (set.has(v)) set.delete(v); else set.add(v); }

  var DAYS_LABEL = ['Aujourd’hui', 'Demain'];
  function whenLabel() {
    if (F.open === 'now') return 'Ouvert maintenant';
    var d = new Date(); d.setDate(d.getDate() + F.when.day);
    var day = F.when.day < 2 ? DAYS_LABEL[F.when.day].toLowerCase() : d.toLocaleDateString('fr-FR', { weekday: 'long' });
    return 'Ouvert ' + day + ' à ' + String(Math.floor(F.when.min / 60)).padStart(2, '0') + 'h' + String(F.when.min % 60).padStart(2, '0');
  }
  function buildChips() {
    var chips = [];
    function chip(label, fn) { chips.push({ label: label, fn: fn }); }
    F.genres.forEach(function (g) { chip(EMOJI[g] + ' ' + Cuisines.BY_ID[g].short, function () { F.genres.delete(g); }); });
    F.countries.forEach(function (c) { chip('Cuisine : ' + Cuisines.COUNTRIES[c].label, function () { F.countries.delete(c); }); });
    F.prices.forEach(function (p) { chip('€€€'.slice(0, p), function () { F.prices.delete(p); }); });
    if (F.kind !== 'all') chip(F.kind === 'fast' ? 'Restauration rapide' : 'Restaurants à table', function () { F.kind = 'all'; });
    if (F.open) chip(whenLabel(), function () { F.open = ''; });
    F.diets.forEach(function (d) { chip(DIETS.filter(function (o) { return o.id === d; })[0].label, function () { F.diets.delete(d); }); });
    F.services.forEach(function (s) { chip(SERVICES.filter(function (o) { return o.id === s; })[0].label, function () { F.services.delete(s); }); });
    if (F.local) chip('Indépendants', function () { F.local = false; });
    if (F.withHours) chip('Horaires connus', function () { F.withHours = false; });
    if (F.withPhone) chip('Avec téléphone', function () { F.withPhone = false; });
    if (F.withWeb) chip('Avec site web', function () { F.withWeb = false; });
    if (F.commune >= 0) chip('📍 ' + COMMUNES[F.commune].name, function () { F.commune = -1; });
    if (F.dist) chip('À moins de ' + String(F.dist).replace('.', ',') + ' km' + (F.origin ? ' de ' + F.origin.label : ''), function () { F.dist = 0; F.origin = null; });
    if (F.favs) chip('♥ Mes favoris', function () { F.favs = false; });
    if (F.text) chip('« ' + F.text + ' »', function () { F.text = ''; });
    return chips;
  }
  function renderActiveFilters() {
    var chips = buildChips();
    var box = $('activeFilters');
    box.innerHTML = chips.map(function (c, i) {
      return '<button class="af" type="button" data-af="' + i + '" aria-label="Retirer le filtre ' + esc(c.label) + '">' + esc(c.label) + '<b aria-hidden="true">×</b></button>';
    }).join('') + (chips.length > 1 ? '<button class="af af-clear" type="button" data-af="all">Tout effacer</button>' : '');
    box.onclick = function (e) {
      var b = e.target.closest('[data-af]'); if (!b) return;
      if (b.dataset.af === 'all') resetFilters();
      else { chips[+b.dataset.af].fn(); if (!F.text) { $('q').value = ''; $('qClear').hidden = true; } applyFilters({ keepScroll: true }); }
    };
  }
  function resetFilters() {
    F = defaultFilters();
    aiState = null; pickOther = false; townQuery = '';
    $('q').value = ''; $('qClear').hidden = true;
    applyFilters();
  }

  /* ---------- tiroir des filtres ---------- */
  function facetCounts(facet, keyFn) {
    var c = {};
    ALL.forEach(function (r) {
      if (!matches(r, facet)) return;
      var k = keyFn(r);
      if (Array.isArray(k)) k.forEach(function (x) { c[x] = (c[x] || 0) + 1; });
      else c[k] = (c[k] || 0) + 1;
    });
    return c;
  }
  function flagCounts(facet, list) {
    var c = {};
    list.forEach(function (o) { c[o.id] = 0; });
    ALL.forEach(function (r) {
      if (!matches(r, facet)) return;
      list.forEach(function (o) {
        if (o.id === 'vegetarian' ? (has(r, 'vegetarian') || r.g.id === 'vege') : has(r, o.id)) c[o.id]++;
      });
    });
    return c;
  }
  /* Le tiroir pose 4 questions simples — Quoi ? Quand ? Combien ? Où ? — et range
   * tout le reste (régimes, services, chaînes…) dans « Plus d'options », replié. */
  var showAllCuisines = false, showMore = false, townQuery = '', genreOrder = null;
  function opt(attrs, inner, pressed, zero, extraCls) {
    return '<button type="button" class="opt' + (extraCls ? ' ' + extraCls : '') + (zero && !pressed ? ' is-zero' : '') + '" aria-pressed="' + !!pressed + '" ' + attrs + '>' + inner + '</button>';
  }
  function sw(id, title, help, checked, disabled) {
    return '<label class="switch-row"><span><b>' + title + '</b>' + (help ? '<small>' + help + '</small>' : '') + '</span>' +
      '<span class="switch"><input type="checkbox" data-sw="' + id + '"' + (checked ? ' checked' : '') + (disabled ? ' disabled' : '') + '><i></i></span></label>';
  }
  function qHead(num, title, sub, clearKey, active) {
    return '<div class="q-head"><span class="q-num" aria-hidden="true">' + num + '</span><div><h3>' + title + '</h3>' +
      (sub ? '<p class="f-help">' + sub + '</p>' : '') + '</div>' +
      (active ? '<button type="button" class="q-clear" data-qclear="' + clearKey + '">Effacer</button>' : '') + '</div>';
  }

  // « Quand ? » : des moments tout prêts.
  var MOMENTS = [
    { id: 'any', label: 'Peu importe' },
    { id: 'now', label: 'Maintenant' },
    { id: 'lunch', label: 'Ce midi', day: 0, min: 12 * 60 + 30 },
    { id: 'dinner', label: 'Ce soir', day: 0, min: 20 * 60 },
    { id: 'tlunch', label: 'Demain midi', day: 1, min: 12 * 60 + 30 },
    { id: 'tdinner', label: 'Demain soir', day: 1, min: 20 * 60 },
    { id: 'other', label: 'Autre…' },
  ];
  var pickOther = false;
  function currentMoment() {
    if (!F.open) return pickOther ? 'other' : 'any';
    if (F.open === 'now') return 'now';
    for (var i = 0; i < MOMENTS.length; i++) {
      var m = MOMENTS[i];
      if (m.min != null && m.day === F.when.day && m.min === F.when.min && !pickOther) return m.id;
    }
    return 'other';
  }
  function setMoment(id) {
    pickOther = id === 'other';
    if (id === 'any') { F.open = ''; return; }
    if (id === 'now') { F.open = 'now'; return; }
    F.open = 'at';
    var m = MOMENTS.filter(function (x) { return x.id === id; })[0];
    if (m && m.min != null) { F.when = { day: m.day, min: m.min }; return; }
    var n = new Date();
    F.when = { day: 0, min: Math.min(23 * 60 + 30, Math.max(7 * 60, Math.ceil((n.getHours() * 60 + n.getMinutes() + 30) / 30) * 30)) };
  }

  var PRICES = [
    { p: 1, label: 'Petit prix', sub: 'moins de 15 €' },
    { p: 2, label: 'Moyen', sub: '15 à 30 €' },
    { p: 3, label: 'Chic', sub: 'plus de 30 €' },
  ];

  function townMatches(q) {
    q = norm(q);
    if (q.length < 2) return [];
    var out = COMMUNES.filter(function (c) { return c.n && c.norm.indexOf(q) === 0; });
    if (out.length < 5) out = out.concat(COMMUNES.filter(function (c) { return c.n && c.norm.indexOf(q) > 0 && out.indexOf(c) < 0; }));
    return out.sort(function (a, b) { return b.n - a.n; }).slice(0, 5);
  }
  function moreCount() {
    return (F.kind !== 'all') + F.local + F.diets.size + F.services.size + F.withHours + F.withPhone + F.withWeb;
  }

  function renderDrawer() {
    var body = $('drawerBody');
    var keep = body.scrollTop;
    var focusTown = document.activeElement && document.activeElement.id === 'townInput';
    var gc = facetCounts('genre', function (r) { return r.g.id; });
    var cc = facetCounts('country', function (r) { return r.country || '_'; });
    var pc = facetCounts('price', function (r) { return r.price; });
    var kc = facetCounts('kind', function (r) { return r.fast ? 'fast' : 'sit'; });
    var dc = flagCounts('diets', DIETS);
    var sc = flagCounts('services', SERVICES);
    var withHours = ALL.filter(function (r) { return r.hours; }).length;
    var h = '';

    /* 1. Quoi ? */
    // Ordre fixe (les plus courantes d'abord), pour que les cases ne bougent pas quand on clique.
    if (!genreOrder) {
      var tot = {};
      ALL.forEach(function (r) { tot[r.g.id] = (tot[r.g.id] || 0) + 1; });
      genreOrder = G.filter(function (g) { return g.id !== 'autre'; }).sort(function (a, b) { return (tot[b.id] || 0) - (tot[a.id] || 0); });
    }
    var genres = genreOrder;
    var main = genres.slice(0, 8);
    F.genres.forEach(function (id) { if (main.every(function (g) { return g.id !== id; })) main.push(Cuisines.BY_ID[id]); });
    var rest = genres.filter(function (g) { return main.indexOf(g) < 0; });
    if (F.countries.size) showAllCuisines = true;
    h += '<section class="f-sec">' + qHead(1, 'Quoi&nbsp;?', 'Ce qui vous fait envie. Plusieurs choix possibles.', 'what', F.genres.size || F.countries.size) +
      '<div class="tiles">' + main.map(function (g) {
        var n = gc[g.id] || 0;
        return '<button type="button" class="tile' + (!n && !F.genres.has(g.id) ? ' is-zero' : '') + '" data-genre="' + g.id + '" aria-pressed="' + F.genres.has(g.id) + '" style="--gc:' + g.color + '">' +
          '<span class="t-e" aria-hidden="true">' + EMOJI[g.id] + '</span><b>' + esc(g.short) + '</b><small>' + nf(n) + '</small></button>';
      }).join('') + '</div>';
    if (showAllCuisines) {
      var countries = Cuisines.COUNTRY_IDS.map(function (id) { return { id: id, n: cc[id] || 0 }; })
        .filter(function (c) { return c.n || F.countries.has(c.id); })
        .sort(function (a, b) { return b.n - a.n; });
      h += '<p class="f-sub">Autres cuisines</p><div class="f-grid">' + rest.map(function (g) {
        var n = gc[g.id] || 0;
        return opt('data-genre="' + g.id + '" style="--gc:' + g.color + '"', '<span class="e" aria-hidden="true">' + EMOJI[g.id] + '</span>' + esc(g.short) + ' <span class="n">' + nf(n) + '</span>', F.genres.has(g.id), !n, 'opt-genre');
      }).join('') + '</div>' +
        '<p class="f-sub">Par pays</p><div class="f-grid">' + countries.map(function (c) {
          return opt('data-country="' + c.id + '"', esc(Cuisines.COUNTRIES[c.id].label) + ' <span class="n">' + nf(c.n) + '</span>', F.countries.has(c.id), !c.n);
        }).join('') + '</div>';
    }
    h += '<button class="f-more" type="button" id="moreCuisines">' + (showAllCuisines ? 'Moins de choix' : 'Toutes les cuisines et les pays') + '</button></section>';

    /* 2. Quand ? */
    var cur = currentMoment();
    h += '<section class="f-sec">' + qHead(2, 'Quand&nbsp;?', 'Seuls les restos ouverts à ce moment-là restent.', 'when', !!F.open) +
      '<div class="pills">' + MOMENTS.map(function (m) {
        return '<button type="button" class="pill" data-moment="' + m.id + '" aria-pressed="' + (cur === m.id) + '">' + m.label + '</button>';
      }).join('') + '</div>';
    if (cur === 'other') {
      var dayOpts = '';
      for (var i = 0; i < 7; i++) {
        var d = new Date(); d.setDate(d.getDate() + i);
        var lab = i < 2 ? DAYS_LABEL[i] : d.toLocaleDateString('fr-FR', { weekday: 'long' });
        dayOpts += '<option value="' + i + '"' + (F.when.day === i ? ' selected' : '') + '>' + lab.charAt(0).toUpperCase() + lab.slice(1) + '</option>';
      }
      var timeOpts = '';
      for (var m = 7 * 60; m <= 23 * 60 + 30; m += 30) {
        timeOpts += '<option value="' + m + '"' + (F.when.min === m ? ' selected' : '') + '>' + String(Math.floor(m / 60)).padStart(2, '0') + ' h ' + String(m % 60).padStart(2, '0') + '</option>';
      }
      h += '<div class="when-row"><select id="whenDay" aria-label="Jour">' + dayOpts + '</select><select id="whenTime" aria-label="Heure">' + timeOpts + '</select></div>';
    }
    if (F.open) h += '<div class="q-note">' + sw('unknownHours', 'Montrer aussi les horaires inconnus', 'On ne connaît les horaires que de ' + nf(withHours) + ' restos sur ' + nf(ALL.length) + '.', F.unknownHours) + '</div>';
    h += '</section>';

    /* 3. Combien ? */
    h += '<section class="f-sec">' + qHead(3, 'Combien&nbsp;?', 'Prix par personne, estimé d’après le type de restaurant.', 'price', F.prices.size) +
      '<div class="price-cards">' + PRICES.map(function (o) {
        return '<button type="button" class="price-card" data-price="' + o.p + '" aria-pressed="' + F.prices.has(o.p) + '">' +
          '<span class="pc-eur">' + '€€€'.slice(0, o.p) + '<i>' + '€€€'.slice(o.p) + '</i></span><b>' + o.label + '</b><small>' + o.sub + '</small><em>' + nf(pc[o.p] || 0) + ' restos</em></button>';
      }).join('') + '</div></section>';

    /* 4. Où ? */
    var where = F.commune >= 0 ? 'town' : F.origin ? 'around' : (F.dist && me) ? 'me' : 'all';
    h += '<section class="f-sec">' + qHead(4, 'Où&nbsp;?', '', 'where', where !== 'all') +
      '<div class="pills">' +
      '<button type="button" class="pill" data-where="all" aria-pressed="' + (where === 'all') + '">Partout</button>' +
      '<button type="button" class="pill" data-where="me" aria-pressed="' + (where === 'me') + '">📍 Près de moi</button>' +
      '</div>';
    if (where === 'town' || where === 'around') {
      var place = where === 'town' ? COMMUNES[F.commune] : F.origin;
      var label = where === 'town' ? place.name : F.origin.label;
      h += '<div class="town-chosen"><span>📍 <b>' + esc(label) + '</b>' + (where === 'around' ? ' et ' + String(F.dist).replace('.', ',') + ' km autour' : '') + '</span>' +
        '<button type="button" class="q-clear" data-qclear="where">Changer</button></div>' +
        '<div class="pills pills-s">' + [0, 5, 10, 20].map(function (km) {
          var on = km === 0 ? where === 'town' : (where === 'around' && F.dist === km);
          return '<button type="button" class="pill" data-around="' + km + '" aria-pressed="' + on + '">' + (km ? '+ ' + km + ' km' : 'La ville seule') + '</button>';
        }).join('') + '</div>';
    } else {
      var tm = townMatches(townQuery);
      h += '<div class="town-search"><input id="townInput" type="search" autocomplete="off" placeholder="Ou tapez une ville : Lille, Amiens…" value="' + esc(townQuery) + '" aria-label="Ville">' +
        (tm.length ? '<ul class="town-list">' + tm.map(function (c) {
          return '<li><button type="button" data-town="' + COMMUNES.indexOf(c) + '"><b>' + esc(c.name) + '</b><small>' + (c.cp || '') + ' · ' + plural(c.n, 'resto', 'restos') + '</small></button></li>';
        }).join('') + '</ul>' : '') + '</div>';
    }
    if (where === 'me') {
      var di = Math.max(0, DIST_STEPS.indexOf(F.dist));
      h += '<div class="range-row"><input type="range" id="distRange" min="0" max="' + (DIST_STEPS.length - 2) + '" step="1" value="' + di + '" aria-label="Distance maximale"><output id="distOut">' + String(F.dist).replace('.', ',') + ' km</output></div>';
    }
    h += '</section>';

    /* Plus d'options */
    var mc = moreCount();
    var open = showMore || mc > 0;
    h += '<section class="f-sec f-more-sec"><button type="button" class="more-toggle" id="moreToggle" aria-expanded="' + open + '">' +
      '<span>Plus d’options' + (mc ? ' <em class="pill-count">' + mc + '</em>' : '') + '<small>Terrasse, végétarien, halal, chaînes, accessibilité…</small></span><i aria-hidden="true">▾</i></button>';
    if (open) {
      h += '<p class="f-sub">Régimes <span>(seulement quand le restaurant l’a indiqué)</span></p><div class="f-grid">' +
        DIETS.map(function (o) { return opt('data-diet="' + o.id + '"', o.icon + ' ' + o.label + ' <span class="n">' + nf(dc[o.id]) + '</span>', F.diets.has(o.id), !dc[o.id]); }).join('') + '</div>' +
        '<p class="f-sub">Sur place</p><div class="f-grid">' +
        SERVICES.map(function (o) { return opt('data-service="' + o.id + '"', o.icon + ' ' + o.label + ' <span class="n">' + nf(sc[o.id]) + '</span>', F.services.has(o.id), !sc[o.id]); }).join('') + '</div>' +
        '<p class="f-sub">Type d’endroit</p><div class="seg" role="group" aria-label="Type d’endroit">' +
        [['all', 'Tous', (kc.sit || 0) + (kc.fast || 0)], ['sit', 'À table', kc.sit || 0], ['fast', 'Rapide', kc.fast || 0]].map(function (o) {
          return '<button type="button" data-kind="' + o[0] + '" aria-pressed="' + (F.kind === o[0]) + '">' + o[1] + '<small>' + nf(o[2]) + '</small></button>';
        }).join('') + '</div><div class="f-switches">' +
        sw('local', 'Pas de grandes chaînes', 'Cache McDonald’s, Buffalo Grill…', F.local) +
        sw('withPhone', 'Avec un numéro de téléphone', 'Pour pouvoir réserver', F.withPhone) +
        sw('withWeb', 'Avec un site web', '', F.withWeb) +
        sw('withHours', 'Horaires connus seulement', '', F.withHours) + '</div>';
    }
    h += '</section>';

    body.innerHTML = h;
    body.scrollTop = keep;
    if (focusTown) { var ti = $('townInput'); if (ti) { ti.focus(); ti.setSelectionRange(ti.value.length, ti.value.length); } }
    $('btnApply').textContent = filtered.length > 1 ? 'Voir les ' + nf(filtered.length) + ' restaurants' : filtered.length ? 'Voir le restaurant' : 'Aucun restaurant';
    $('btnApply').disabled = !filtered.length;
  }

  function flyToTown(c) { map.flyTo([c.lat, c.lon], 13, { duration: 0.6 }); }
  function onDrawerClick(e) {
    var b = e.target.closest('button');
    if (!b) return;
    var ds = b.dataset;
    if (ds.genre) toggleSet(F.genres, ds.genre);
    else if (ds.country) toggleSet(F.countries, ds.country);
    else if (ds.price) toggleSet(F.prices, +ds.price);
    else if (ds.moment) setMoment(ds.moment);
    else if (ds.kind) F.kind = ds.kind;
    else if (ds.diet) toggleSet(F.diets, ds.diet);
    else if (ds.service) toggleSet(F.services, ds.service);
    else if (ds.qclear) {
      var k = ds.qclear;
      if (k === 'what') { F.genres.clear(); F.countries.clear(); }
      if (k === 'when') { F.open = ''; pickOther = false; }
      if (k === 'price') F.prices.clear();
      if (k === 'where') { F.commune = -1; F.origin = null; F.dist = 0; townQuery = ''; }
    }
    else if (ds.where === 'all') { F.commune = -1; F.origin = null; F.dist = 0; }
    else if (ds.where === 'me') {
      F.commune = -1; F.origin = null;
      var go = function () { F.dist = 3; applyFilters(); map.flyToBounds(L.latLng(me.lat, me.lon).toBounds(6000), { duration: 0.6 }); };
      if (me) go(); else locate(function (ok) { if (ok) { $('toast').hidden = true; go(); } });
      return;
    }
    else if (ds.town != null) {
      var c = COMMUNES[+ds.town];
      F.commune = +ds.town; F.origin = null; F.dist = 0; townQuery = '';
      applyFilters(); flyToTown(c); return;
    }
    else if (ds.around != null) {
      var km = +ds.around, t = F.commune >= 0 ? COMMUNES[F.commune] : null;
      var base = t ? { lat: t.lat, lon: t.lon, label: t.name } : F.origin;
      if (!km) {
        var idx = COMMUNES.findIndex(function (x) { return x.name === base.label && Math.abs(x.lat - base.lat) < 1e-6; });
        F.origin = null; F.dist = 0; F.commune = idx;
        applyFilters(); if (idx >= 0) flyToTown(COMMUNES[idx]); return;
      }
      F.commune = -1; F.origin = base; F.dist = km;
      applyFilters(); map.flyToBounds(L.latLng(base.lat, base.lon).toBounds(km * 2000), { duration: 0.6 }); return;
    }
    else if (b.id === 'moreCuisines') { showAllCuisines = !showAllCuisines; if (!showAllCuisines && F.countries.size) showAllCuisines = true; renderDrawer(); return; }
    else if (b.id === 'moreToggle') { showMore = !(showMore || moreCount() > 0); renderDrawer(); return; }
    else return;
    applyFilters();
  }
  function onDrawerChange(e) {
    var t = e.target;
    if (t.dataset.sw) { F[t.dataset.sw] = t.checked; applyFilters(); }
    else if (t.id === 'whenDay') { F.when.day = +t.value; applyFilters(); }
    else if (t.id === 'whenTime') { F.when.min = +t.value; applyFilters(); }
    else if (t.id === 'distRange') {
      var v = DIST_STEPS[+t.value]; F.dist = v; applyFilters();
      if (v && me) map.flyToBounds(L.latLng(me.lat, me.lon).toBounds(v * 2000), { duration: 0.6 });
    }
  }
  var townTimer;
  function onDrawerInput(e) {
    if (e.target.id === 'distRange') {
      $('distOut').textContent = String(DIST_STEPS[+e.target.value]).replace('.', ',') + ' km';
    } else if (e.target.id === 'townInput') {
      townQuery = e.target.value;
      clearTimeout(townTimer);
      townTimer = setTimeout(renderDrawer, 120);
    }
  }

  var lastFocus = null;
  function openDrawer() {
    lastFocus = document.activeElement;
    renderDrawer();
    $('drawer').hidden = false; $('drawerBackdrop').hidden = false;
    $('drawerClose').focus();
  }
  function closeDrawer() {
    $('drawer').hidden = true; $('drawerBackdrop').hidden = true;
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }

  /* ---------- « Surprenez-moi » ----------
   * Une carte qui se retourne sur un resto tiré au hasard parmi les résultats.
   * « Un autre » en tire un nouveau sans remontrer les mêmes. */
  var surprise = { pool: [], seen: {}, current: null, busy: false, back: null };
  function surprisePool() {
    var pool = visible.length ? visible : filtered;
    // Quand on connaît les horaires, on préfère ce qui est ouvert maintenant.
    var open = pool.filter(function (r) { var st = statusOf(r); return st && st.open; });
    return { list: open.length >= 3 ? open : pool, openOnly: open.length >= 3 };
  }
  function openSurprise() {
    var p = surprisePool();
    if (!p.list.length) { toast('Aucun restaurant à tirer au sort avec ces filtres'); return; }
    surprise = { pool: p.list, seen: {}, current: null, busy: false, back: document.activeElement };
    $('surprisePool').textContent = 'Tiré au sort parmi ' + plural(p.list.length, 'restaurant', 'restaurants') +
      (p.openOnly ? (p.list.length > 1 ? ' ouverts' : ' ouvert') + ' maintenant' : '') + (visible.length ? ' de la zone' : '') + '.';
    $('flipInner').className = 'flip-inner';
    $('surpriseBackdrop').hidden = false; $('surpriseBox').hidden = false;
    drawSurprise();
    $('surpriseGo').focus();
  }
  function closeSurprise() {
    if ($('surpriseBox').hidden) return;
    $('surpriseBox').hidden = true; $('surpriseBackdrop').hidden = true;
    if (surprise.back && surprise.back.focus) surprise.back.focus();
  }
  function surpriseFace(r) {
    var ph = r.photo && photoUrl(r, 400), lg = !ph && logoUrl(r, 160);
    var meta = [esc(r.g.short), priceHtml(r.price, r.priceKnown)];
    if (r.commune) meta.push(esc(r.commune.name));
    var d = me ? fmtDist(meters(me.lat, me.lon, r.lat, r.lon)) : '';
    return '<div class="sf-art" style="--gc:' + r.g.color + ';--cover:' + coverBg(r.g).replace(/"/g, '&quot;') + '">' +
      (ph ? imgTag(ph, 'sf-photo') : '<span class="sf-emoji" data-emoji="' + EMOJI[r.g.id] + '">' + (lg ? imgTag(lg, 'b-img') : EMOJI[r.g.id]) + '</span>') + '</div>' +
      '<div class="sf-body"><h3>' + esc(r.name) + '</h3><p class="card-meta">' + meta.join('<span class="sep">•</span>') + '</p>' +
      '<div class="sf-foot">' + statusHtml(r) + (d ? '<span class="sf-dist">à ' + d + '</span>' : '') + '</div></div>';
  }
  function drawSurprise() {
    if (surprise.busy) return;
    var left = surprise.pool.filter(function (r) { return !surprise.seen[r.id]; });
    if (!left.length) {
      // Tout a été vu : on recommence, sans retomber tout de suite sur le même.
      surprise.seen = {};
      left = surprise.pool.filter(function (r) { return r.id !== surprise.current; });
      if (!left.length) left = surprise.pool;
    }
    var r = left[Math.floor(Math.random() * left.length)];
    surprise.seen[r.id] = 1; surprise.current = r.id;
    var inner = $('flipInner');
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      $('flipFront').innerHTML = surpriseFace(r); inner.classList.add('is-front'); return;
    }
    surprise.busy = true;
    $('surpriseAgain').disabled = true;
    var wasFront = inner.classList.contains('is-front');
    inner.classList.remove('is-front');
    setTimeout(function () {
      $('flipFront').innerHTML = surpriseFace(r);
      inner.classList.add('is-shuffle');
      setTimeout(function () {
        inner.classList.remove('is-shuffle');
        inner.classList.add('is-front');
        setTimeout(function () { surprise.busy = false; $('surpriseAgain').disabled = false; }, 450);
      }, 650);
    }, wasFront ? 420 : 40);
  }

  /* ---------- Installer l'appli ----------
   * Android / ordinateur : le navigateur propose l'installation (beforeinstallprompt),
   * on affiche alors le bouton « Installer ». iPhone : pas d'événement, on explique
   * le geste « Partager → Sur l'écran d'accueil ». Déjà installée : rien. */
  var installEvt = null;
  function isStandalone() { return window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true; }
  function isIos() { return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1); }
  function bindInstall() {
    if ('serviceWorker' in navigator && location.protocol === 'https:') {
      navigator.serviceWorker.register('sw.js').catch(function () {});
    }
    if (isStandalone()) return;
    window.addEventListener('beforeinstallprompt', function (e) {
      e.preventDefault(); installEvt = e; $('btnInstall').hidden = false;
    });
    window.addEventListener('appinstalled', function () { $('btnInstall').hidden = true; installEvt = null; toast('Tablée est sur votre écran d’accueil'); });
    if (isIos()) $('btnInstall').hidden = false;
    $('btnInstall').addEventListener('click', function () {
      if (installEvt) {
        installEvt.prompt();
        installEvt.userChoice.then(function (c) { if (c.outcome === 'accepted') $('btnInstall').hidden = true; installEvt = null; });
        return;
      }
      showVoteBox('<div class="vote-done" aria-hidden="true">📲</div><h2 id="voteTitle">Mettre Tablée sur l’iPhone</h2>' +
        '<ol class="ios-steps"><li>Touchez <b>Partager</b> <span class="ios-share" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 3v12M8 7l4-4 4 4M6 11H5v10h14V11h-1"/></svg></span> en bas de Safari.</li>' +
        '<li>Choisissez <b>Sur l’écran d’accueil</b>.</li><li>Touchez <b>Ajouter</b>. C’est tout&nbsp;!</li></ol>' +
        '<p class="vote-lead">Tablée s’ouvrira comme une appli, en plein écran, et marchera même sans réseau.</p>' +
        '<button class="btn btn-primary vote-go" type="button" data-vote="close">Compris</button>');
    });
  }

  /* ---------- « Ce soir près de moi » ----------
   * Un seul bouton pour le cas le plus courant : où manger bientôt, pas loin.
   * Garde les envies déjà choisies (cuisine, prix, régime) et remplace le lieu et l'heure. */
  function tonightPlan() {
    var n = new Date(), m = n.getHours() * 60 + n.getMinutes();
    if (m < 11 * 60) return { label: 'Ce midi près de moi', say: 'ce midi', min: 12 * 60 + 30 };
    if (m < 14 * 60 + 30) return { label: 'Ce midi près de moi', say: 'maintenant', now: true };
    if (m < 18 * 60 + 30) return { label: 'Ce soir près de moi', say: 'ce soir', min: 20 * 60 };
    if (m < 22 * 60) return { label: 'Ce soir près de moi', say: 'maintenant', now: true };
    return { label: 'Ouvert près de moi', say: 'maintenant', now: true };
  }
  function renderTonightLabel() { var el = $('tonightLabel'); if (el) el.textContent = tonightPlan().label; }
  function runTonight() {
    var plan = tonightPlan();
    var apply = function (origin) {
      F.commune = -1; F.text = ''; F.favs = false; F.unknownHours = false; pickOther = false;
      F.origin = origin;
      if (plan.now) F.open = 'now';
      else { F.open = 'at'; F.when = { day: 0, min: plan.min }; }
      computeOpenAt();
      // On élargit le cercle jusqu'à avoir un vrai choix.
      var steps = [1, 2, 3, 5, 10, 20, 50], d = steps[steps.length - 1];
      for (var i = 0; i < steps.length; i++) {
        F.dist = steps[i];
        var n = 0;
        for (var j = 0; j < ALL.length && n < 8; j++) if (matches(ALL[j])) n++;
        if (n >= 8) { d = steps[i]; break; }
      }
      F.dist = d;
      $('q').value = ''; $('qClear').hidden = true;
      $('sort').value = 'near';
      applyFilters();
      var o = origin || me;
      map.flyToBounds(L.latLng(o.lat, o.lon).toBounds(d * 2000), { duration: 0.7 });
      toast(filtered.length ? plural(filtered.length, 'resto ouvert', 'restos ouverts') + ' ' + plan.say + ' à moins de ' + String(d).replace('.', ',') + ' km'
        : 'Rien d’ouvert ' + plan.say + ' tout près avec ces envies. Retirez un filtre ?');
      if (isMobile()) setSheet(true);
    };
    if (me) { apply(null); return; }
    locate(function (ok) {
      if (ok) apply(null);
      else {
        var c = map.getCenter();
        apply({ lat: c.lat, lon: c.lng, label: 'ce coin de la carte' });
        setTimeout(function () { toast('Sans votre position, on cherche autour du centre de la carte'); }, 2600);
      }
    });
  }

  /* ---------- position ---------- */
  function locate(done) {
    if (!navigator.geolocation) { toast('Votre navigateur ne donne pas la position'); if (done) done(false); return; }
    toast('Recherche de votre position…');
    navigator.geolocation.getCurrentPosition(function (p) {
      me = { lat: p.coords.latitude, lon: p.coords.longitude };
      if (meMarker) meMarker.setLatLng([me.lat, me.lon]);
      else meMarker = L.marker([me.lat, me.lon], { icon: L.divIcon({ className: '', html: '<div class="me-dot"></div>', iconSize: [18, 18] }), interactive: false, zIndexOffset: 6000 }).addTo(map);
      if (!regionBounds.pad(0.05).contains([me.lat, me.lon])) toast('Vous semblez hors des Hauts-de-France : on vous montre quand même les restos les plus proches.');
      else $('toast').hidden = true;
      if (done) { done(true); return; }
      $('sort').value = 'near';
      map.flyTo([me.lat, me.lon], 15, { duration: 0.8 });
      if (!$('drawer').hidden) renderDrawer();
      if (isMobile()) setSheet(false);
    }, function (err) {
      toast(err.code === 1 ? 'Position refusée : autorisez-la dans votre navigateur' : 'Position introuvable pour le moment');
      if (done) done(false);
    }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 });
  }

  /* ---------- tiroir du bas (téléphone) ---------- */
  function setSheet(open) {
    $('panel').classList.toggle('is-open', open);
    if (!open) $('panel').scrollTop = 0;
  }
  function initSheet() {
    var panel = $('panel'), startY = 0, startT = 0, dy = 0, dragging = false, base = 0;
    function peekPx() { return parseFloat(getComputedStyle(panel).getPropertyValue('--peek')) || 168; }
    function down(e) {
      if (!isMobile()) return;
      if (e.target.closest('button, select, a, input')) return;
      if (panel.classList.contains('is-open') && panel.scrollTop > 0) return;
      dragging = true; startY = e.clientY; startT = Date.now(); dy = 0;
      base = panel.classList.contains('is-open') ? 0 : panel.offsetHeight - peekPx();
      panel.classList.add('is-dragging');
      e.currentTarget.setPointerCapture && e.currentTarget.setPointerCapture(e.pointerId);
    }
    function move(e) {
      if (!dragging) return;
      dy = e.clientY - startY;
      var y = Math.max(0, Math.min(panel.offsetHeight - peekPx(), base + dy));
      panel.style.transform = 'translateY(' + y + 'px)';
    }
    function up() {
      if (!dragging) return;
      dragging = false;
      panel.classList.remove('is-dragging');
      panel.style.transform = '';
      var fast = Math.abs(dy) / Math.max(1, Date.now() - startT) > 0.5;
      if (Math.abs(dy) < 6) setSheet(!panel.classList.contains('is-open'));
      else if (dy < 0 && (fast || -dy > 60)) setSheet(true);
      else if (dy > 0 && (fast || dy > 60)) setSheet(false);
      else setSheet(panel.classList.contains('is-open'));
    }
    [$('sheetHandle'), panel.querySelector('.panel-head')].forEach(function (el) {
      el.addEventListener('pointerdown', down);
      el.addEventListener('pointermove', move);
      el.addEventListener('pointerup', up);
      el.addEventListener('pointercancel', up);
    });
  }

  /* ---------- événements ---------- */
  function bind() {
    bindVote();
    checkGoogle();
    bindInstall();
    var q = $('q'), sgTimer;
    q.addEventListener('input', function () { clearTimeout(sgTimer); sgTimer = setTimeout(suggest, 90); });
    q.addEventListener('focus', function () { if (q.value.length >= 2) suggest(); });
    q.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown') { e.preventDefault(); moveSel(1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); moveSel(-1); }
      else if (e.key === 'Enter') { e.preventDefault(); if (!$('suggest').hidden) pick(sgItems[sgIndex]); else suggest(); }
      else if (e.key === 'Escape') { closeSuggest(); }
    });
    $('suggest').addEventListener('mousedown', function (e) { e.preventDefault(); });
    $('suggest').addEventListener('click', function (e) {
      var li = e.target.closest('.sg'); if (li) pick(sgItems[+li.dataset.i]);
    });
    document.addEventListener('click', function (e) { if (!e.target.closest('.search')) closeSuggest(); });
    $('qClear').addEventListener('click', function () {
      q.value = ''; $('qClear').hidden = true; closeSuggest();
      if (F.text) { F.text = ''; applyFilters(); }
      q.focus();
    });

    $('quickbar').addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      if (b.id === 'btnFilters') openDrawer();
      else if (b.id === 'btnTonight') runTonight();
      else if (b.dataset.quick) quick(b.dataset.quick);
      else if (b.dataset.qgenre) { toggleSet(F.genres, b.dataset.qgenre); applyFilters(); }
    });
    $('btnFavs').addEventListener('click', function () {
      if (!favs.size && !F.favs) { toast('Pas encore de favoris : touchez ♥ sur un restaurant'); return; }
      F.favs = !F.favs; applyFilters();
      if (F.favs) fitToFiltered();
    });
    $('btnLocate').addEventListener('click', function () { locate(); });
    $('sort').addEventListener('change', function () { refreshList(); });
    $('more').addEventListener('click', renderMore);
    $('btnZoomOut').addEventListener('click', function () { map.zoomOut(2); });
    $('btnResetEmpty').addEventListener('click', resetFilters);
    $('btnSurprise').addEventListener('click', function () {
      var btn = $('btnSurprise'); btn.classList.remove('rolling'); void btn.offsetWidth; btn.classList.add('rolling');
      openSurprise();
    });
    $('surpriseAgain').addEventListener('click', drawSurprise);
    $('surpriseGo').addEventListener('click', function () { var id = surprise.current; closeSurprise(); if (id) openDetail(id); });
    $('surpriseClose').addEventListener('click', closeSurprise);
    $('surpriseBackdrop').addEventListener('click', closeSurprise);

    $('results').addEventListener('click', function (e) {
      var fb = e.target.closest('[data-fav]');
      if (fb) { e.stopPropagation(); toggleFav(fb.dataset.fav); return; }
      var c = e.target.closest('.card'); if (c) openDetail(c.dataset.id);
    });
    $('results').addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && e.target.classList.contains('card')) openDetail(e.target.dataset.id);
    });
    $('results').addEventListener('mouseover', function (e) {
      var c = e.target.closest('.card'); if (!c) return;
      var el = markerEl(c.dataset.id); if (el) el.classList.add('is-hover');
    });
    $('results').addEventListener('mouseout', function (e) {
      var c = e.target.closest('.card'); if (!c) return;
      var el = markerEl(c.dataset.id); if (el) el.classList.remove('is-hover');
    });
    $('detailCard').addEventListener('submit', function (e) {
      if (e.target.id === 'reportForm') { e.preventDefault(); if (BY_ID[activeId]) sendReport(BY_ID[activeId]); }
    });
    // Image qui ne charge pas : on remet l'emoji de la cuisine.
    document.addEventListener('error', function (e) {
      var img = e.target;
      if (!img || img.tagName !== 'IMG') return;
      var box = img.closest('[data-emoji]');
      if (box) { box.classList.remove('has-photo', 'has-logo'); box.textContent = box.dataset.emoji; }
      else if (img.classList.contains('d-photo-img')) { var ph = img.closest('.d-photo'); if (ph) ph.remove(); }
    }, true);
    $('detailCard').addEventListener('click', function (e) {
      var fb = e.target.closest('[data-fav]'); if (fb) { toggleFav(fb.dataset.fav); return; }
      var r = BY_ID[activeId];
      var nav = e.target.closest('[data-nav]');
      if (nav) { try { localStorage.setItem(NAV_KEY, nav.dataset.nav); } catch (err) {} return; }
      if (e.target.closest('[data-google="load"]') && r) { loadGoogle(r); return; }
      var more = e.target.closest('[data-gmore]');
      if (more) { var t = more.previousElementSibling; t.classList.remove('is-clamped'); more.remove(); return; }
      var rp = e.target.closest('[data-report]');
      if (rp && r) { if (rp.dataset.report === 'cancel') reportState.reason = ''; renderReport(r, rp.dataset.report === 'open'); return; }
      var rs = e.target.closest('[data-reason]');
      if (rs && r) { reportState.reason = rs.dataset.reason; renderReport(r, true); if ($('reportText') && rs.dataset.reason === 'other') $('reportText').focus(); return; }
      var g = e.target.closest('[data-goto]'); if (g) openDetail(g.dataset.goto);
    });

    $('drawerBody').addEventListener('click', onDrawerClick);
    $('drawerBody').addEventListener('change', onDrawerChange);
    $('drawerBody').addEventListener('input', onDrawerInput);
    $('drawerClose').addEventListener('click', closeDrawer);
    $('drawerBackdrop').addEventListener('click', closeDrawer);
    $('btnApply').addEventListener('click', function () { closeDrawer(); if (isMobile()) setSheet(true); });
    $('btnReset').addEventListener('click', resetFilters);

    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      if (!$('voteBox').hidden) closeVote();
      else if (!$('surpriseBox').hidden) closeSurprise();
      else if (!$('aiBox').hidden) closeAi();
      else if (!$('drawer').hidden) closeDrawer();
      else if (!$('detail').hidden) closeDetail();
    });
    // Piège à focus simple dans le tiroir
    $('drawer').addEventListener('keydown', function (e) {
      if (e.key !== 'Tab') return;
      var f = $('drawer').querySelectorAll('button:not([disabled]), input:not([disabled]), select');
      if (!f.length) return;
      var first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    });
    // Défilement infini dans la liste
    $('panel').addEventListener('scroll', function () {
      var p = $('panel');
      if (shown < visible.length && p.scrollTop + p.clientHeight > p.scrollHeight - 600) renderMore();
    }, { passive: true });
    window.addEventListener('hashchange', fromHash);
    // Les horaires bougent : on rafraîchit les badges chaque minute.
    renderTonightLabel();
    setInterval(function () {
      renderTonightLabel();
      if (F.open === 'now') applyFilters({ keepScroll: true });
      else document.querySelectorAll('.card').forEach(function (c) {
        var r = BY_ID[c.dataset.id], st = c.querySelector('.status');
        if (r && st) st.outerHTML = statusHtml(r);
      });
    }, 60000);
  }

  function fromHash() {
    var v = /#vote=([A-Za-z0-9]{8})/.exec(location.hash);
    if (v) { openVote(v[1]); return; }
    var m = /#r=([nwr]\d+)/.exec(location.hash);
    if (m && BY_ID[m[1]]) openDetail(m[1]);
  }

  /* ---------- IA : « Décrire mon envie » ----------
   * La phrase part au petit serveur (ai/src/index.js), qui renvoie des filtres.
   * On les applique comme si le visiteur les avait cochés : chaque restaurant
   * affiché respecte donc toutes ses conditions, et il peut en retirer une à une. */
  var AI_URL = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && /[?&]ai=local/.test(location.search)
    ? 'http://localhost:8790/parse' : 'https://tablee-ai.ciril8596.workers.dev/parse';
  var SPARK = '<svg viewBox="0 0 24 24"><path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8Z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8Z"/></svg>';
  var WEEKDAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
  var aiState = null;   // { text, summary, warn }
  var aiBusy = false, aiFocusBack = null;

  /* ---------- « On mange où ? » : un vote entre amis ----------
   * Depuis les favoris, on crée une petite liste sur le serveur (ai/src/index.js, base D1),
   * on envoie le lien #vote=ID, et chacun met des 👍. Pas de compte : chaque navigateur
   * tire un numéro au hasard pour qu'on ne vote pas deux fois. */
  var VOTE_URL = AI_URL.replace(/\/parse$/, '/list');
  var VOTER_KEY = 'tablee_voter_v1', NAME_KEY = 'tablee_name_v1';
  var vote = { id: null, data: null, timer: null, back: null, picks: null, busy: false };
  function voterId() {
    var v = '';
    try { v = localStorage.getItem(VOTER_KEY) || ''; } catch (e) {}
    if (!/^[A-Za-z0-9]{12,40}$/.test(v)) {
      var b = new Uint8Array(16); crypto.getRandomValues(b);
      v = Array.prototype.map.call(b, function (x) { return 'abcdefghijkmnopqrstuvwxyz23456789'[x % 33]; }).join('');
      try { localStorage.setItem(VOTER_KEY, v); } catch (e) {}
    }
    return v;
  }
  function myName() { try { return localStorage.getItem(NAME_KEY) || ''; } catch (e) { return ''; } }
  function saveName(n) { try { localStorage.setItem(NAME_KEY, n); } catch (e) {} }
  function api(path, body) {
    return fetch(VOTE_URL + path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {})
      .then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (j) {
          if (!res.ok) throw new Error(j.error || 'Les votes sont indisponibles pour le moment.');
          return j;
        });
      }, function () { throw new Error('Pas de connexion. Vérifiez internet et réessayez.'); });
  }
  function renderVoteCta() {
    var show = F.favs && favs.size >= 2;
    $('voteCta').hidden = !show;
  }
  function showVoteBox(html) {
    if ($('voteBox').hidden) vote.back = document.activeElement;
    $('voteBody').innerHTML = html;
    $('voteBackdrop').hidden = false; $('voteBox').hidden = false;
  }
  function closeVote() {
    if ($('voteBox').hidden) return;
    $('voteBox').hidden = true; $('voteBackdrop').hidden = true;
    clearInterval(vote.timer); vote.timer = null; vote.id = null;
    if (/#vote=/.test(location.hash) && history.replaceState) history.replaceState(null, '', location.pathname + location.search);
    if (vote.back && vote.back.focus) vote.back.focus();
  }
  function miniRow(r, right) {
    var meta = [esc(r.g.short)];
    if (r.commune) meta.push(esc(r.commune.name));
    if (me) meta.push(fmtDist(meters(me.lat, me.lon, r.lat, r.lon)));
    return badgeHtml(r) + '<div class="v-main"><b>' + esc(r.name) + '</b><span class="card-meta">' + meta.join('<span class="sep">•</span>') + '</span>' + statusHtml(r) + '</div>' + right;
  }

  // 1. Créer : on choisit les restos, un titre, son prénom.
  function openVoteCreate() {
    var list = ALL.filter(function (r) { return favs.has(r.id); });
    if (list.length < 2) { toast('Ajoutez au moins 2 favoris (♥) pour lancer un vote'); return; }
    vote.picks = {};
    list.slice(0, 12).forEach(function (r) { vote.picks[r.id] = 1; });
    showVoteBox(
      '<h2 id="voteTitle">Organiser un vote</h2>' +
      '<p class="vote-lead">Vos amis reçoivent un lien, mettent un 👍 à leurs préférés, et tout le monde voit le gagnant.</p>' +
      '<label class="vote-field">Le titre<input id="voteName" maxlength="60" value="On mange où ?"></label>' +
      '<label class="vote-field">Votre prénom <small>(pour que vos amis sachent qui vote)</small><input id="voterName" maxlength="20" autocomplete="given-name" value="' + esc(myName()) + '" placeholder="ex. Léa"></label>' +
      '<p class="vote-sub">Les restaurants (' + list.length + (list.length > 12 ? ', 12 au plus' : '') + ')</p>' +
      '<ul class="vote-list vote-pick">' + list.map(function (r) {
        return '<li><label class="v-row">' + miniRow(r, '<input type="checkbox" data-pick="' + r.id + '"' + (vote.picks[r.id] ? ' checked' : '') + '>') + '</label></li>';
      }).join('') + '</ul>' +
      '<p class="ai-error" id="voteError" role="alert" hidden></p>' +
      '<button class="btn btn-primary vote-go" type="button" id="voteCreate">Créer le vote et l’envoyer</button>');
    syncPickButton();
    $('voteName').focus();
  }
  function syncPickButton() {
    var n = Object.keys(vote.picks).length, b = $('voteCreate');
    b.disabled = n < 2 || n > 12;
    b.textContent = n < 2 ? 'Gardez au moins 2 restaurants' : n > 12 ? 'Gardez 12 restaurants au plus' : 'Créer le vote et l’envoyer';
  }
  function createVote() {
    if (vote.busy) return;
    var ids = Object.keys(vote.picks), title = $('voteName').value.trim() || 'On mange où ?';
    var name = $('voterName').value.trim(); saveName(name);
    vote.busy = true; $('voteCreate').disabled = true; $('voteCreate').textContent = 'Création…';
    api('', { ids: ids, title: title }).then(function (j) {
      vote.busy = false;
      showVoteShare(j.id, title);
    }).catch(function (err) {
      vote.busy = false; syncPickButton();
      var e = $('voteError'); e.textContent = err.message; e.hidden = false;
    });
  }

  // 2. Partager le lien.
  function voteLink(id) { return location.href.split('#')[0].split('?')[0] + '#vote=' + id; }
  function showVoteShare(id, title) {
    var link = voteLink(id);
    showVoteBox(
      '<div class="vote-done" aria-hidden="true">🎉</div>' +
      '<h2 id="voteTitle">Le vote est prêt&nbsp;!</h2>' +
      '<p class="vote-lead">Envoyez ce lien à vos amis (SMS, WhatsApp…). Il marche 60 jours.</p>' +
      '<div class="vote-link"><input id="voteLinkInput" readonly value="' + esc(link) + '" aria-label="Lien du vote">' +
      '<button class="btn btn-soft btn-s" type="button" data-vote="copy">Copier</button></div>' +
      '<div class="vote-actions">' +
      (navigator.share ? '<button class="btn btn-primary" type="button" data-vote="share">Envoyer le lien</button>' : '') +
      '<button class="btn ' + (navigator.share ? 'btn-soft' : 'btn-primary') + '" type="button" data-vote="open" data-id="' + id + '">Voter moi aussi</button></div>');
    vote.shareTitle = title;
  }
  function copyText(text) {
    var done = function () { toast('Lien copié'); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, function () { fallback(); });
    else fallback();
    function fallback() { var i = $('voteLinkInput'); if (i) { i.select(); try { document.execCommand('copy'); done(); } catch (e) {} } }
  }

  // 3. Voter.
  function openVote(id) {
    vote.id = id;
    if (history.replaceState && location.hash !== '#vote=' + id) history.replaceState(null, '', '#vote=' + id);
    showVoteBox('<h2 id="voteTitle">Chargement du vote…</h2><div class="vote-loading" aria-hidden="true"></div>');
    loadVote(true);
    clearInterval(vote.timer);
    vote.timer = setInterval(function () { if (!document.hidden && vote.id) loadVote(false); }, 15000);
  }
  function loadVote(first) {
    var id = vote.id;
    api('/' + id + '?voter=' + voterId()).then(function (j) {
      if (vote.id !== id) return;
      vote.data = j; renderVote();
    }).catch(function (err) {
      if (!first || vote.id !== id) return;
      clearInterval(vote.timer);
      showVoteBox('<h2 id="voteTitle">Oups</h2><p class="vote-lead">' + esc(err.message) + '</p>' +
        '<button class="btn btn-primary vote-go" type="button" data-vote="close">Retour à la carte</button>');
    });
  }
  function renderVote() {
    var d = vote.data, mine = {};
    d.mine.forEach(function (rid) { mine[rid] = 1; });
    var rows = d.ids.map(function (rid) { return BY_ID[rid]; }).filter(Boolean);
    var count = function (r) { return (d.votes[r.id] || []).length; };
    rows.sort(function (a, b) { return count(b) - count(a); });
    var top = rows.length && count(rows[0]) ? count(rows[0]) : 0;
    var focus = document.activeElement && document.activeElement.id === 'voterName2';
    var nameVal = $('voterName2') ? $('voterName2').value : myName();
    showVoteBox(
      '<p class="vote-kicker">Vote entre amis</p>' +
      '<h2 id="voteTitle">' + esc(d.title) + '</h2>' +
      '<p class="vote-lead">' + (d.voters ? plural(d.voters, 'personne a voté', 'personnes ont voté') + '.' : 'Personne n’a encore voté. À vous&nbsp;!') +
      ' Touchez 👍 sur tous ceux qui vous tentent.</p>' +
      '<label class="vote-field vote-field-row">Votre prénom<input id="voterName2" maxlength="20" autocomplete="given-name" value="' + esc(nameVal) + '" placeholder="ex. Léa"></label>' +
      '<ul class="vote-list">' + rows.map(function (r) {
        var n = count(r), names = (d.votes[r.id] || []).filter(Boolean);
        var win = top && n === top;
        return '<li class="v-item' + (win ? ' is-top' : '') + '">' +
          '<div class="v-row" role="button" tabindex="0" data-goto-vote="' + r.id + '">' + miniRow(r, '') + '</div>' +
          (win ? '<span class="v-crown">🏆 En tête</span>' : '') +
          '<div class="v-votes"><span class="v-names">' + (names.length ? esc(names.join(', ')) + (names.length < n ? ' +' + (n - names.length) : '') : (n ? plural(n, 'vote', 'votes') : '')) + '</span>' +
          '<button class="v-up" type="button" data-up="' + r.id + '" aria-pressed="' + !!mine[r.id] + '" aria-label="' + (mine[r.id] ? 'Retirer mon vote pour ' : 'Voter pour ') + esc(r.name) + '">👍 <b>' + n + '</b></button></div></li>';
      }).join('') + '</ul>' +
      '<p class="ai-error" id="voteError" role="alert" hidden></p>' +
      '<div class="vote-actions"><button class="btn btn-soft" type="button" data-vote="relink">Inviter des amis</button>' +
      '<button class="btn btn-primary" type="button" data-vote="close">Fermer</button></div>');
    if (focus) { var i = $('voterName2'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }
  }
  function toggleUp(rid) {
    if (vote.busy || !vote.data) return;
    var on = vote.data.mine.indexOf(rid) === -1;
    var name = ($('voterName2') && $('voterName2').value.trim()) || '';
    saveName(name);
    // On montre le vote tout de suite, le serveur confirme derrière.
    var d = vote.data;
    d.votes[rid] = d.votes[rid] || [];
    if (on) { d.mine.push(rid); d.votes[rid].push(name); if (d.mine.length === 1) d.voters++; }
    else { d.mine = d.mine.filter(function (x) { return x !== rid; }); var k = d.votes[rid].indexOf(name); d.votes[rid].splice(k >= 0 ? k : 0, 1); if (!d.mine.length) d.voters = Math.max(0, d.voters - 1); }
    renderVote();
    vote.busy = true;
    api('/' + vote.id + '/vote', { rid: rid, voter: voterId(), name: name, on: on }).then(function (j) {
      vote.busy = false; vote.data = j; renderVote();
    }).catch(function (err) {
      vote.busy = false; loadVote(false);
      var e = $('voteError'); if (e) { e.textContent = err.message; e.hidden = false; }
    });
  }
  function bindVote() {
    $('btnVoteNew').addEventListener('click', openVoteCreate);
    $('voteClose').addEventListener('click', closeVote);
    $('voteBackdrop').addEventListener('click', closeVote);
    $('voteBox').addEventListener('change', function (e) {
      var p = e.target.closest('[data-pick]');
      if (p) { if (p.checked) vote.picks[p.dataset.pick] = 1; else delete vote.picks[p.dataset.pick]; syncPickButton(); }
      if (e.target.id === 'voterName2') saveName(e.target.value.trim());
    });
    $('voteBox').addEventListener('click', function (e) {
      if (e.target.closest('#voteCreate')) { createVote(); return; }
      var up = e.target.closest('[data-up]'); if (up) { toggleUp(up.dataset.up); return; }
      var go = e.target.closest('[data-goto-vote]');
      if (go) { var rid = go.dataset.gotoVote; closeVote(); openDetail(rid); return; }
      var b = e.target.closest('[data-vote]'); if (!b) return;
      var act = b.dataset.vote;
      if (act === 'close') closeVote();
      else if (act === 'copy') copyText($('voteLinkInput').value);
      else if (act === 'open') openVote(b.dataset.id);
      else if (act === 'share') navigator.share({ title: vote.shareTitle, text: vote.shareTitle + ' — votez pour votre resto préféré :', url: $('voteLinkInput').value }).catch(function () {});
      else if (act === 'relink' && vote.data) showVoteShare(vote.data.id, vote.data.title);
    });
    $('voteBox').addEventListener('keydown', function (e) {
      var go = e.target.closest && e.target.closest('[data-goto-vote]');
      if (go && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); go.click(); }
    });
  }

  function openAi(prefill, autorun) {
    aiFocusBack = document.activeElement;
    $('aiBox').hidden = false; $('aiBackdrop').hidden = false;
    $('aiError').hidden = true;
    if (prefill != null) $('aiText').value = prefill;
    else if (aiState) $('aiText').value = aiState.text;
    var t = $('aiText');
    if (!isMobile() || !autorun) { t.focus(); t.setSelectionRange(t.value.length, t.value.length); }
    if (autorun && t.value.trim()) runAi(t.value.trim());
  }
  function closeAi() {
    $('aiBox').hidden = true; $('aiBackdrop').hidden = true;
    if (aiFocusBack && aiFocusBack.focus) aiFocusBack.focus();
  }
  function aiFail(msg) {
    $('aiError').textContent = msg; $('aiError').hidden = false;
  }
  function setBusy(b) {
    aiBusy = b;
    var go = $('aiGo');
    go.disabled = b; go.classList.toggle('is-busy', b);
    go.querySelector('span').textContent = b ? 'L’IA réfléchit' : 'Trouver mes restaurants';
  }

  function runAi(text) {
    if (aiBusy) return;
    if (text.length < 3) { aiFail('Décrivez ce que vous voulez manger, par exemple « une pizza ce soir à Lille ».'); return; }
    $('aiError').hidden = true;
    setBusy(true);
    var d = new Date();
    var pad = function (n) { return String(n).padStart(2, '0'); };
    var now = d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes());
    var ctrl = window.AbortController ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, 25000);
    fetch(AI_URL, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: text, now: now, weekday: WEEKDAYS[d.getDay()] }),
      signal: ctrl ? ctrl.signal : undefined,
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error(j.error || 'Erreur ' + r.status); return j; });
    }).then(function (res) {
      clearTimeout(timer); setBusy(false);
      var f = res.filters;
      if (!f || isEmptyAi(f)) { aiFail(res.summary || 'Je n’ai pas compris ce que vous voulez manger. Essayez avec un plat, une ville ou une heure.'); return; }
      applyAi(f, text, res.summary || '');
    }).catch(function (e) {
      clearTimeout(timer); setBusy(false);
      aiFail(e.name === 'AbortError' ? 'L’IA met trop de temps à répondre. Réessayez.' : (e.message && !/fetch|network/i.test(e.message) ? e.message : 'Impossible de joindre l’IA. Vérifiez votre connexion.'));
    });
  }
  function isEmptyAi(f) {
    return !f.genres.length && !f.countries.length && !f.prices.length && f.kind === 'all' && f.when === 'none' &&
      !f.diets.length && !f.services.length && !f.independent && !f.needPhone && !f.needWebsite && !f.place && !f.nearMe && !f.name;
  }

  /** « Lille », « vieux lille », « St Quentin » → la commune la plus probable (index) ou -1. */
  function findCommune(name) {
    var n = norm(name);
    if (!n) return -1;
    var best = -1, bestPop = -1;
    function pick(test) {
      COMMUNES.forEach(function (c, i) { if (test(c) && c.pop > bestPop) { best = i; bestPop = c.pop; } });
      return best;
    }
    if (pick(function (c) { return c.norm === n; }) >= 0) return best;
    if (pick(function (c) { return c.norm.indexOf(n) === 0; }) >= 0) return best;
    return pick(function (c) { return c.norm.length > 3 && (' ' + n + ' ').indexOf(' ' + c.norm + ' ') !== -1; });
  }

  function applyAi(f, text, summary) {
    var warn = [];
    F = defaultFilters();
    f.genres.forEach(function (g) { if (Cuisines.BY_ID[g]) F.genres.add(g); });
    f.countries.forEach(function (c) { if (Cuisines.COUNTRIES[c]) F.countries.add(c); });
    f.prices.forEach(function (p) { F.prices.add(p); });
    F.kind = f.kind;
    if (f.when === 'now') F.open = 'now';
    if (f.when === 'at') {
      var t = /^(\d\d):(\d\d)$/.exec(f.time) || [0, '20', '00'];
      F.open = 'at';
      F.when = { day: f.day, min: Math.min(23 * 60 + 30, Math.round((+t[1] * 60 + +t[2]) / 30) * 30) };
    }
    f.diets.forEach(function (d) { F.diets.add(d); });
    f.services.forEach(function (s) { F.services.add(s); });
    F.local = f.independent; F.withPhone = f.needPhone; F.withWeb = f.needWebsite;
    if (f.name) { F.text = norm(f.name); }
    $('q').value = ''; $('qClear').hidden = true;
    $('sort').value = f.sort;

    var town = -1;
    if (f.place) {
      town = findCommune(f.place);
      if (town < 0) warn.push('Je ne trouve pas « ' + f.place + ' » dans les Hauts-de-France : je cherche partout.');
      else if (f.maxKm) { var c = COMMUNES[town]; F.origin = { lat: c.lat, lon: c.lon, label: c.name }; F.dist = f.maxKm; }
      else F.commune = town;
    }
    aiState = { text: text, summary: summary, warn: warn };
    closeAi();

    function finish() {
      applyFilters();
      if (isMobile()) setSheet(true);
      if (filtered.length && filtered.length <= 3000) fitToFiltered();
      else if (F.origin || me && F.dist) { var o = F.origin || me; map.flyTo([o.lat, o.lon], 13, { duration: 0.8 }); }
      else if (town >= 0) map.flyTo([COMMUNES[town].lat, COMMUNES[town].lon], 13, { duration: 0.8 });
    }
    if (f.nearMe && !F.origin && town < 0) {
      F.dist = f.maxKm || 3;
      if (me) { $('sort').value = 'near'; finish(); return; }
      toast('Recherche de votre position…');
      locate(function (ok) {
        if (!ok) { F.dist = 0; aiState.warn.push('Sans votre position, je cherche dans toute la région.'); }
        else { $('toast').hidden = true; $('sort').value = 'near'; }
        finish();
      });
      return;
    }
    finish();
  }

  /** Combien de restaurants on aurait avec F modifié par fn (sans rien changer à l'écran). */
  function cloneF(f) {
    var c = {};
    Object.keys(f).forEach(function (k) {
      var v = f[k];
      c[k] = v instanceof Set ? new Set(v) : (v && typeof v === 'object' ? JSON.parse(JSON.stringify(v)) : v);
    });
    return c;
  }
  function countIf(fn) {
    var saved = F;
    F = cloneF(saved);
    fn();
    var n = 0;
    for (var i = 0; i < ALL.length; i++) if (matches(ALL[i])) n++;
    F = saved;
    return n;
  }

  function renderAiSummary() {
    var box = $('aiSummary');
    if (!aiState) { box.hidden = true; return; }
    var n = filtered.length;
    var unknown = 0;
    if (F.open && !F.unknownHours) unknown = countIf(function () { F.unknownHours = true; }) - n;
    box.innerHTML =
      '<p class="ai-q">Vous&nbsp;: « ' + esc(aiState.text) + ' »</p>' +
      '<p class="ai-s">' + SPARK + esc(aiState.summary || 'Voici ce que j’ai trouvé.') + '</p>' +
      '<p class="ai-n">' + (n ? '<b>' + plural(n, 'restaurant correspond', 'restaurants correspondent') + '</b> à toutes vos conditions.' : 'Aucun restaurant ne coche toutes vos conditions.') + '</p>' +
      (unknown > 0 ? '<p class="ai-warn">+ ' + plural(unknown, 'autre restaurant', 'autres restaurants') + ' dont on ne connaît pas les horaires. <a href="#" data-ai="unknown">Les inclure</a></p>' : '') +
      aiState.warn.map(function (w) { return '<p class="ai-warn">' + esc(w) + '</p>'; }).join('') +
      '<div class="ai-acts"><button type="button" data-ai="edit">Modifier ma demande</button><button type="button" data-ai="clear">Effacer</button></div>';
    box.hidden = false;
  }

  function renderRelax() {
    var box = $('relax');
    $('empty').querySelector('h3').textContent = 'Aucun restaurant ici avec ces filtres';
    if (filtered.length || !activeCount()) { box.hidden = true; box.innerHTML = ''; return; }
    var opts = buildChips().map(function (c) { return { label: 'Sans « ' + c.label + ' »', fn: c.fn }; });
    if (F.open && !F.unknownHours) opts.push({ label: 'Inclure les horaires inconnus', fn: function () { F.unknownHours = true; } });
    if (F.commune >= 0) {
      var c = COMMUNES[F.commune];
      opts.push({ label: 'Jusqu’à 10 km autour de ' + c.name, fn: function () { F.commune = -1; F.origin = { lat: c.lat, lon: c.lon, label: c.name }; F.dist = 10; } });
    }
    opts.forEach(function (o) { o.n = countIf(o.fn); });
    var title = 'En retirant une seule condition';
    var single = opts.filter(function (o) { return o.n > 0; });
    if (!single.length) {
      // Aucune condition seule ne suffit : on en retire plusieurs, toujours celle qui « libère » le plus.
      var removed = [], left = opts.slice();
      var apply = function () { removed.forEach(function (o) { o.fn(); }); };
      for (var k = 0; k < 4 && left.length; k++) {
        var best = null;
        left.forEach(function (o) {
          var n = countIf(function () { apply(); o.fn(); });
          if (!best || n > best.n) best = { o: o, n: n };
        });
        removed.push(best.o); left.splice(left.indexOf(best.o), 1);
        if (best.n > 0) {
          single = [{ label: removed.map(function (o) { return o.label.replace(/^Sans /, ''); }).join(' + ').replace(/^/, 'Sans '), n: best.n,
            fn: (function (list) { return function () { list.forEach(function (o) { o.fn(); }); }; })(removed.slice()) }];
          title = 'En retirant ' + removed.length + ' conditions';
          break;
        }
      }
    }
    opts = single.sort(function (a, b) { return b.n - a.n; }).slice(0, 4);
    if (!opts.length) { box.hidden = true; return; }
    $('empty').querySelector('h3').textContent = 'Aucun restaurant ne coche toutes ces conditions';
    box.innerHTML = '<h4>' + title + '</h4>' + opts.map(function (o, i) {
      return '<button type="button" data-relax="' + i + '"><span>' + esc(o.label) + '</span><b>' + plural(o.n, 'resto', 'restos') + '</b></button>';
    }).join('');
    box.hidden = false;
    box.onclick = function (e) {
      var b = e.target.closest('[data-relax]'); if (!b) return;
      opts[+b.dataset.relax].fn();
      applyFilters();
      fitToFiltered();
    };
  }

  function bindAi() {
    $('btnAi').addEventListener('click', function () { openAi(null, false); });
    $('aiClose').addEventListener('click', closeAi);
    $('aiBackdrop').addEventListener('click', closeAi);
    $('aiForm').addEventListener('submit', function (e) { e.preventDefault(); runAi($('aiText').value.trim()); });
    $('aiText').addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); runAi($('aiText').value.trim()); }
    });
    $('aiExamples').addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      $('aiText').value = b.textContent; runAi(b.textContent);
    });
    $('aiSummary').addEventListener('click', function (e) {
      var b = e.target.closest('[data-ai]'); if (!b) return;
      e.preventDefault();
      if (b.dataset.ai === 'edit') openAi(null, false);
      else if (b.dataset.ai === 'clear') resetFilters();
      else if (b.dataset.ai === 'unknown') { F.unknownHours = true; applyFilters(); }
    });
    // Piège à focus dans la fenêtre IA
    $('aiBox').addEventListener('keydown', function (e) {
      if (e.key !== 'Tab') return;
      var f = $('aiBox').querySelectorAll('button:not([disabled]), textarea');
      var first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    });
  }

  /* ---------- démarrage ---------- */
  function load(data) {
    FLAGS = data.flags;
    FLAGS.forEach(function (f, i) { BIT[f] = 1 << i; });
    COMMUNES = data.communes.map(function (c) {
      return { name: c[0], code: c[1], cp: c[2], lat: c[3], lon: c[4], pop: c[5], n: c[6], norm: norm(c[0]) };
    });
    ALL = data.rows.map(function (a) {
      var g = G[a[5]];
      var country = a[6] >= 0 ? Cuisines.COUNTRY_IDS[a[6]] : null;
      var commune = a[8] >= 0 ? COMMUNES[a[8]] : null;
      var r = {
        id: a[0], name: a[1], lat: a[2], lon: a[3], fast: a[4] === 1, g: g, country: country,
        countryLabel: country ? Cuisines.COUNTRIES[country].label : '',
        cuisine: a[7], commune: commune, street: a[9], phone: a[10], web: a[11], hours: a[12],
        flags: a[13], price: a[14], priceKnown: a[15] === 1, guessed: a[16] === 1, _d: 0,
        photo: a[17] || '', logo: a[18] >= 0 ? data.logos[a[18]] : '',
      };
      r.nname = norm(r.name);
      r.search = [r.nname, norm(Cuisines.tagsFr(r.cuisine)), norm(g.label), commune ? commune.norm : '', norm(r.countryLabel)].join(' | ');
      return r;
    });
    ALL.forEach(function (r) {
      BY_ID[r.id] = r;
      countGenre[r.g.id] = (countGenre[r.g.id] || 0) + 1;
      if (r.country) countCountry[r.country] = (countCountry[r.country] || 0) + 1;
    });
    $('updated').textContent = new Date(data.updated).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });

    regionBounds = L.latLngBounds(ALL.map(function (r) { return [r.lat, r.lon]; }));
    map.setMaxBounds(regionBounds.pad(0.6));
    map.fitBounds(regionBounds, isMobile() ? { paddingTopLeft: [10, 10], paddingBottomRight: [10, 150] } : { padding: [20, 20] });
    renderQuickGenres();
    saveFavs();
    applyFilters();
    fromHash();
    $('loader').classList.add('is-done');
    setTimeout(function () { $('loader').hidden = true; }, 400);
  }

  initMap();
  initSheet();
  bind();
  bindAi();
  fetch('data/restos.json')
    .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(load)
    .catch(function (e) {
      $('loader').querySelector('p').textContent = 'Impossible de charger les restaurants (' + e.message + '). Rechargez la page.';
    });
})();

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
      '<div class="card-badge" aria-hidden="true">' + EMOJI[r.g.id] + '</div>' +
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

  function openDetail(id, opts) {
    var r = BY_ID[id];
    if (!r) return;
    opts = opts || {};
    var prev = activeId;
    activeId = id;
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

    $('detailCard').innerHTML =
      '<div class="d-hero" style="--gc:' + r.g.color + '">' +
        '<button class="icon-btn d-fav' + (fav ? ' is-fav' : '') + '" type="button" data-fav="' + r.id + '" aria-pressed="' + fav + '" aria-label="Ajouter aux favoris">' +
          '<svg viewBox="0 0 24 24"><path d="M12 20.5s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.5 2.7c0 5.6-7.5 10.2-7.5 10.2Z"/></svg></button>' +
        '<button class="icon-btn d-close" type="button" id="detailClose" aria-label="Fermer la fiche"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg></button>' +
        '<div class="d-emoji" aria-hidden="true">' + EMOJI[r.g.id] + '</div>' +
        '<h2 id="dName">' + esc(r.name) + '</h2>' +
        '<div class="d-sub"><span class="genre">' + esc(r.g.label) + '</span>' +
          (r.countryLabel ? '<span>· ' + esc(r.countryLabel) + '</span>' : '') +
          '<span>· ' + priceHtml(r.price, r.priceKnown) + (r.priceKnown ? '' : ' <small style="color:var(--muted)">(estimé)</small>') + '</span>' +
          (r.fast ? '<span>· Restauration rapide</span>' : '') + '</div>' +
        '<div class="d-status">' + (s ? statusHtml(r) : '<span class="status">Horaires inconnus</span>') + '</div>' +
      '</div>' +
      '<div class="d-actions">' +
        '<a class="d-act" target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&destination=' + r.lat + ',' + r.lon + '"><span class="ic"><svg viewBox="0 0 24 24"><path d="M3 11 21 3l-8 18-2-8-8-2Z"/></svg></span>Itinéraire</a>' +
        '<a class="d-act' + (r.phone ? '' : ' is-disabled') + '" href="' + (r.phone ? 'tel:' + esc(r.phone.replace(/[^\d+]/g, '')) : '#') + '"' + (r.phone ? '' : ' aria-disabled="true" tabindex="-1"') + '><span class="ic"><svg viewBox="0 0 24 24"><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/></svg></span>Appeler</a>' +
        '<a class="d-act' + (r.web ? '' : ' is-disabled') + '" target="_blank" rel="noopener" href="' + (r.web ? esc(r.web) : '#') + '"' + (r.web ? '' : ' aria-disabled="true" tabindex="-1"') + '><span class="ic"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.7 3.7 5.7 3.7 9s-1.2 6.3-3.7 9c-2.5-2.7-3.7-5.7-3.7-9S9.5 5.7 12 3"/></svg></span>Site web</a>' +
        '<button class="d-act" type="button" id="btnShare"><span class="ic"><svg viewBox="0 0 24 24"><circle cx="18" cy="5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="19" r="2.5"/><path d="m8.2 10.8 7.6-4.4M8.2 13.2l7.6 4.4"/></svg></span>Partager</button>' +
      '</div>' +
      '<div class="d-sec"><h4>Adresse</h4>' +
        '<div class="d-row"><svg viewBox="0 0 24 24"><path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21Z"/><circle cx="12" cy="9.5" r="2.5"/></svg><div>' + (addr ? esc(addr) : '<span class="d-unknown">Adresse non précisée</span>') +
          (me ? '<br><small style="color:var(--muted)">à ' + fmtDist(meters(me.lat, me.lon, r.lat, r.lon)) + ' de vous</small>' : '') + '</div></div>' +
        (r.phone ? '<div class="d-row"><svg viewBox="0 0 24 24"><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/></svg><a href="tel:' + esc(r.phone.replace(/[^\d+]/g, '')) + '">' + esc(r.phone) + '</a></div>' : '') +
        (r.web ? '<div class="d-row"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M3 12h18"/></svg><a target="_blank" rel="noopener" href="' + esc(r.web) + '">' + esc(r.web.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')) + '</a></div>' : '') +
        '<div class="d-row"><svg viewBox="0 0 24 24"><path d="m12 3 2.6 5.6 6 .7-4.5 4.1 1.2 6-5.3-3-5.3 3 1.2-6L3.4 9.3l6-.7Z"/></svg><a target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=' + gq + '">Voir les avis sur Google</a></div>' +
      '</div>' +
      '<div class="d-sec"><h4>Horaires</h4>' + (r.hours ? hoursTable(r) : '<p class="d-note">On ne connaît pas encore ses horaires. Pensez à appeler avant de vous déplacer.</p>') + '</div>' +
      (cuisineFr ? '<div class="d-sec"><h4>Cuisine</h4><p class="d-note" style="color:var(--ink-2);font-size:14px">' + esc(cuisineFr.charAt(0).toUpperCase() + cuisineFr.slice(1)) + '</p></div>' :
        (r.guessed ? '<div class="d-sec"><h4>Cuisine</h4><p class="d-note">Type deviné d’après le nom du restaurant.</p></div>' : '')) +
      '<div class="d-sec"><h4>Sur place</h4><div class="d-tags">' + tags.join('') + '</div></div>' +
      (near.list.length ? '<div class="d-sec"><h4>' + (near.same ? 'Même genre, juste à côté' : 'Juste à côté') + '</h4><div class="d-near">' +
        near.list.map(function (n) {
          return '<button type="button" data-goto="' + n.o.id + '" style="--gc:' + n.o.g.color + '"><span class="mini">' + EMOJI[n.o.g.id] + '</span>' +
            '<span><b>' + esc(n.o.name) + '</b><small>' + esc(n.o.g.short) + ' · ' + fmtDist(n.d) + '</small></span></button>';
        }).join('') + '</div></div>' : '') +
      '<div class="d-sec"><p class="d-note">Source&nbsp;: OpenStreetMap. Une info manque ou est fausse&nbsp;? <a target="_blank" rel="noopener" href="' + osmUrl(r.id) + '">Corriger cette fiche</a> — c’est libre et ça profite à tous.</p></div>';

    $('detail').hidden = false;
    $('detailCard').scrollTop = 0;
    $('detailClose').onclick = closeDetail;
    $('btnShare').onclick = function () { share(r); };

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
      var pool = visible.length ? visible : filtered;
      if (!pool.length) { toast('Aucun restaurant à tirer au sort avec ces filtres'); return; }
      var btn = $('btnSurprise'); btn.classList.remove('rolling'); void btn.offsetWidth; btn.classList.add('rolling');
      var r = pool[Math.floor(Math.random() * pool.length)];
      toast('Et pourquoi pas… ' + r.name + ' ?');
      openDetail(r.id);
    });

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
    $('detailCard').addEventListener('click', function (e) {
      var fb = e.target.closest('[data-fav]'); if (fb) { toggleFav(fb.dataset.fav); return; }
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
      if (!$('aiBox').hidden) closeAi();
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
    setInterval(function () {
      if (F.open === 'now') applyFilters({ keepScroll: true });
      else document.querySelectorAll('.card').forEach(function (c) {
        var r = BY_ID[c.dataset.id], st = c.querySelector('.status');
        if (r && st) st.outerHTML = statusHtml(r);
      });
    }, 60000);
  }

  function fromHash() {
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

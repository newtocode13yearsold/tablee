/* Horaires OpenStreetMap ("Mo-Fr 11:30-14:30,18:30-22:00; Su off").
 * On lit les formes courantes ; si une ligne est trop compliquée (jours fériés,
 * mois, semaines…), on répond "on ne sait pas" plutôt que de se tromper. */
(function (root) {
  'use strict';

  var DAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
  var DAYS_FR = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];
  var DAY_RE = /^(Mo|Tu|We|Th|Fr|Sa|Su)(-(Mo|Tu|We|Th|Fr|Sa|Su))?$/;

  function toMin(hhmm) {
    var m = /^(\d{1,2}):(\d{2})$/.exec(hhmm);
    if (!m) return null;
    var h = +m[1], mi = +m[2];
    if (h > 48 || mi > 59) return null;
    return h * 60 + mi;
  }

  // "Mo-Fr,Su" -> [0,1,2,3,4,6]
  function parseDays(spec) {
    var out = [];
    var parts = spec.split(',');
    for (var i = 0; i < parts.length; i++) {
      var m = DAY_RE.exec(parts[i].trim());
      if (!m) return null;
      var a = DAYS.indexOf(m[1]), b = m[3] ? DAYS.indexOf(m[3]) : a;
      for (var d = a; ; d = (d + 1) % 7) { if (out.indexOf(d) === -1) out.push(d); if (d === b) break; }
    }
    return out;
  }

  // "11:30-14:30,18:30-22:00" -> [[690,870],[1110,1320]] ; "off" -> []
  function parseTimes(spec) {
    spec = spec.trim();
    if (/^(off|closed|fermé)$/i.test(spec)) return [];
    var out = [];
    var parts = spec.split(',');
    for (var i = 0; i < parts.length; i++) {
      var m = /^(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})\+?$/.exec(parts[i].trim());
      if (!m) return null;
      var a = toMin(m[1]), b = toMin(m[2]);
      if (a == null || b == null) return null;
      if (b <= a) b += 24 * 60; // finit après minuit
      out.push([a, b]);
    }
    return out;
  }

  // Renvoie un tableau de 7 jours (lundi d'abord), chacun = liste de créneaux en minutes,
  // ou null si on ne sait pas lire la ligne.
  function parse(str) {
    if (!str || typeof str !== 'string') return null;
    str = str.trim();
    if (str === '24/7') {
      var all = []; for (var k = 0; k < 7; k++) all.push([[0, 1440]]); return all;
    }
    // Découpe en règles : ";" remplace (règle OSM), et ", " après une heure ou "off"
    // suivi d'un jour ("Sa 11:30-01:00, Su 12:00-22:00") est une règle de plus.
    var rules = [];
    str.split(';').forEach(function (chunk) {
      chunk.replace(/(\d|off|closed),\s*(?=(?:Mo|Tu|We|Th|Fr|Sa|Su|PH)\b)/g, '$1\u0001').split('\u0001')
        .forEach(function (r, idx) { if (r.trim()) rules.push({ text: r.trim(), comma: idx > 0 }); });
    });
    var week = [null, null, null, null, null, null, null];
    var any = false;
    for (var i = 0; i < rules.length; i++) {
      var rule = rules[i].text;
      if (/^PH\b/.test(rule)) continue; // jours fériés : on ignore
      var m = /^((?:Mo|Tu|We|Th|Fr|Sa|Su)[A-Za-z,\-]*)\s+(.+)$/.exec(rule);
      var days, times;
      if (m) {
        var daySpec = m[1].replace(/,PH$/, '');
        days = parseDays(daySpec);
        times = parseTimes(m[2]);
      } else {
        days = [0, 1, 2, 3, 4, 5, 6];
        times = parseTimes(rule);
      }
      if (!days || !times) return null;
      // Une règle qui revient sur des jours déjà vus remplace les créneaux,
      // sauf dans la même ligne "Tu-Su 11:45-14:30, Tu-Su 18:30-23:00" (on ajoute).
      var addTo = rules[i].comma;
      days.forEach(function (d) {
        if (addTo && week[d] && times.length) week[d] = week[d].concat(times);
        else week[d] = times.slice();
      });
      any = true;
    }
    if (!any) return null;
    // Jours jamais cités = fermés.
    for (var d = 0; d < 7; d++) if (!week[d]) week[d] = [];
    return week;
  }

  // Ouvert à cette date ? true / false / null (on ne sait pas)
  function isOpen(str, date) {
    var week = parse(str);
    if (!week) return null;
    date = date || new Date();
    var day = (date.getDay() + 6) % 7; // lundi = 0
    var min = date.getHours() * 60 + date.getMinutes();
    var today = week[day];
    for (var i = 0; i < today.length; i++) if (min >= today[i][0] && min < today[i][1]) return true;
    // Créneau de la veille qui déborde après minuit
    var yest = week[(day + 6) % 7];
    for (var j = 0; j < yest.length; j++) if (yest[j][1] > 1440 && min + 1440 < yest[j][1]) return true;
    return false;
  }

  function fmt(min) {
    min = min % 1440;
    var h = Math.floor(min / 60), m = min % 60;
    return (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m;
  }

  // Lignes lisibles : [{days:'Lun – Ven', text:'11:30 – 14:30, 18:30 – 22:00'}]
  function describe(str) {
    var week = parse(str);
    if (!week) return null;
    var texts = week.map(function (slots) {
      if (!slots.length) return 'Fermé';
      return slots.map(function (s) { return fmt(s[0]) + ' – ' + fmt(s[1]); }).join(', ');
    });
    var out = [];
    for (var d = 0; d < 7; d++) {
      var e = d;
      while (e + 1 < 7 && texts[e + 1] === texts[d]) e++;
      out.push({ days: d === e ? DAYS_FR[d] : DAYS_FR[d] + ' – ' + DAYS_FR[e], text: texts[d], from: d, to: e });
      d = e;
    }
    return out;
  }

  var DAYS_LONG = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];

  // État détaillé : { open, soon, text } — "Ouvert · ferme à 22:00", "Fermé · ouvre demain à 12:00".
  // null si les horaires sont inconnus ou illisibles.
  function status(str, date) {
    var week = parse(str);
    if (!week) return null;
    date = date || new Date();
    var day = (date.getDay() + 6) % 7;
    var t = day * 1440 + date.getHours() * 60 + date.getMinutes();
    var iv = [];
    for (var d = -1; d < 15; d++) {
      var slots = week[((d % 7) + 7) % 7];
      for (var i = 0; i < slots.length; i++) iv.push([d * 1440 + slots[i][0], d * 1440 + slots[i][1]]);
    }
    if (!iv.length) return { open: false, soon: false, text: 'Fermé', never: true };
    iv.sort(function (a, b) { return a[0] - b[0]; });
    // Fusionne les créneaux qui se touchent (23:00-24:00 + 00:00-02:00)
    var merged = [iv[0].slice()];
    for (var k = 1; k < iv.length; k++) {
      var last = merged[merged.length - 1];
      if (iv[k][0] <= last[1]) last[1] = Math.max(last[1], iv[k][1]); else merged.push(iv[k].slice());
    }
    for (var m = 0; m < merged.length; m++) {
      var s = merged[m];
      if (t >= s[0] && t < s[1]) {
        if (s[1] - s[0] >= 7 * 1440) return { open: true, soon: false, text: 'Ouvert 24 h/24' };
        var left = s[1] - t;
        return { open: true, soon: left <= 45, text: (left <= 45 ? 'Ferme bientôt · ' : 'Ouvert · ') + 'ferme à ' + fmt(s[1]) };
      }
      if (s[0] > t) {
        var dayDiff = Math.floor(s[0] / 1440) - Math.floor(t / 1440);
        var when = dayDiff === 0 ? '' : dayDiff === 1 ? 'demain ' : DAYS_LONG[Math.floor(s[0] / 1440) % 7] + ' ';
        var wait = s[0] - t;
        return { open: false, soon: wait <= 45, text: (wait <= 45 ? 'Ouvre bientôt · ' : 'Fermé · ouvre ') + (wait <= 45 ? '' : when) + 'à ' + fmt(s[0]) };
      }
    }
    return { open: false, soon: false, text: 'Fermé' };
  }

  var api = { parse: parse, isOpen: isOpen, describe: describe, status: status };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Hours = api;
})(this);

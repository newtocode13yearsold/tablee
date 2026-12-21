// node --test tests/
const test = require('node:test');
const assert = require('node:assert');
const H = require('../js/hours.js');
const C = require('../js/cuisines.js');

// 7 déc. 2026 = un lundi
const at = (day, hh, mm) => new Date(2026, 11, 7 + day, hh, mm || 0);

test('créneaux simples et midi/soir', () => {
  const s = 'Tu-Su 11:45-14:30, Tu-Su 18:30-23:00';
  assert.strictEqual(H.isOpen(s, at(0, 12)), false); // lundi : fermé
  assert.strictEqual(H.isOpen(s, at(1, 12)), true);
  assert.strictEqual(H.isOpen(s, at(1, 16)), false);
  assert.strictEqual(H.isOpen(s, at(1, 20)), true);
});

test('jours fermés et règles qui remplacent', () => {
  const s = 'Mo,Tu off; We-Sa 12:00-21:00; Su 12:00-13:30';
  assert.strictEqual(H.isOpen(s, at(0, 13)), false);
  assert.strictEqual(H.isOpen(s, at(2, 13)), true);
  assert.strictEqual(H.isOpen(s, at(6, 14)), false);
});

test('après minuit compte pour la veille', () => {
  const s = 'Mo-Fr 11:30-15:00,18:00-00:00; Sa 11:30-01:00, Su 11:30-00:00';
  assert.strictEqual(H.isOpen(s, at(5, 23, 30)), true);   // samedi 23 h 30
  assert.strictEqual(H.isOpen(s, at(6, 0, 30)), true);    // dimanche 0 h 30 (fin du samedi)
  assert.strictEqual(H.isOpen(s, at(6, 2)), false);
});

test('24/7 et lignes illisibles', () => {
  assert.strictEqual(H.isOpen('24/7', at(3, 4)), true);
  assert.strictEqual(H.isOpen('Jan-Mar Mo 10:00-12:00', at(0, 11)), null);
  assert.strictEqual(H.isOpen('', at(0, 11)), null);
});

test('describe regroupe les jours identiques', () => {
  const rows = H.describe('Mo-Su 11:30-22:00');
  assert.deepStrictEqual(rows.map((r) => r.days), ['Lun – Dim']);
});

test('status : ouvert, ferme bientôt, fermé, inconnu', () => {
  // Mercredi 16 décembre 2026
  const at = (h, m) => new Date(2026, 11, 16, h, m);
  const oh = 'Mo-Sa 12:00-14:00,19:00-22:00';
  assert.match(H.status(oh, at(12, 30)).text, /^Ouvert · ferme à 14:00/);
  assert.strictEqual(H.status(oh, at(13, 45)).soon, true);
  assert.strictEqual(H.status(oh, at(15, 0)).open, false);
  assert.match(H.status(oh, at(15, 0)).text, /19:00/);
  assert.strictEqual(H.status('', at(12, 0)), null);
  assert.strictEqual(H.status('n’importe quoi', at(12, 0)), null);
  assert.match(H.status('24/7', at(3, 0)).text, /24/);
});

test('classement des restaurants : tag OSM, puis nom, sinon Autre', () => {
  const g = (tags) => C.classify(tags).genre;
  assert.strictEqual(g({ name: 'Chez Toto', cuisine: 'pizza' }), 'italien');
  assert.strictEqual(g({ name: 'Il Gusto' }), 'italien');
  assert.strictEqual(g({ name: 'Le Comptoir du Malt' }), 'nord');
  assert.strictEqual(g({ name: 'Les Oiseaux' }), 'autre');
  assert.strictEqual(C.isChain('McDonald\'s'), true);
  assert.strictEqual(C.isChain('Chez Paulette'), false);
});

// Fair-Play: Regeln, wann gezählt wird, Anzeige-Text, Datenbank-Regel für die Meldungen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { fairRules, fairActive, fairAwayText, FAIR_STAGES } from '../../games/quiz/fair.js';
import * as Q from '../../games/quiz/logic.js';

test('Fair-Play: Standard an, einzeln abschaltbar, alte Spiele ohne Eintrag gelten als an', () => {
  assert.deepEqual(fairRules({ rules: {} }), { watch: true, blur: true, copy: true });
  assert.deepEqual(fairRules({}), { watch: true, blur: true, copy: true });
  let st = { rules: { ...Q.DEFAULT_RULES } };
  st = Q.setRule(st, 'fairBlur', false);
  assert.deepEqual(fairRules(st), { watch: true, blur: false, copy: true });
  st = Q.setRule(Q.setRule(st, 'fairWatch', false), 'fairCopy', false);
  assert.deepEqual(fairRules(st), { watch: false, blur: false, copy: false });
  assert.equal(Q.setRule(st, 'fairCopy', 'ja').rules.fairCopy, true, 'Schalter werden zu true/false');
});

test('Fair-Play: gezählt wird nur bei offener Frage und nur für Mitspielende', () => {
  const base = { phase: 'question', order: ['a', 'b'], q: { key: 'k', stage: 'buzz' } };
  for (const stage of FAIR_STAGES) assert.equal(fairActive({ ...base, q: { key: 'k', stage } }, 'a'), true, stage);
  for (const stage of ['joker', 'review', 'closed']) assert.equal(fairActive({ ...base, q: { key: 'k', stage } }, 'a'), false, stage);
  assert.equal(fairActive(base, 'x'), false, 'nicht im Spiel');
  assert.equal(fairActive({ ...base, phase: 'board' }, 'a'), false, 'Board');
  assert.equal(fairActive(null, 'a'), false);
});

test('Fair-Play: Text für die Liste', () => {
  assert.equal(fairAwayText(6800, 1), '7 s weg');
  assert.equal(fairAwayText(200, 1), '1 s weg', 'mindestens 1 s');
  assert.equal(fairAwayText(15200, 3), '15 s weg (3×)');
});

test('Regeln: Fair-Play-Meldung nur von sich selbst, mit fester Form', () => {
  const require = createRequire(import.meta.url);
  const targaryen = require('targaryen');
  const rules = JSON.parse(fs.readFileSync(new URL('../../database.rules.json', import.meta.url), 'utf8'));
  const data = {
    members: { h: { name: 'H', joinedAt: 1 }, a: { name: 'A', joinedAt: 1 }, x: { name: 'X', joinedAt: 1 } },
    rooms: { r1: { game: 'quiz', host: 'h', players: { a: { name: 'A', joinedAt: 1 } } } },
  };
  const w = (uid, path, value) => targaryen.database(rules, data, 5000).as({ uid, provider: 'anonymous' }).write(path, value, { now: 5000 }).allowed;
  const ok = { key: 'k1', away: 6800, n: 2, copy: 0, out: false, at: { '.sv': 'timestamp' } };
  assert.equal(w('a', '/inputs/r1/a/fair', ok), true);
  assert.equal(w('a', '/inputs/r1/a/fair', { ...ok, out: true, since: 4000, multi: true }), true, 'gerade weg, mehrere Bildschirme');
  assert.equal(w('x', '/inputs/r1/x/fair', ok), false, 'nicht im Raum');
  assert.equal(w('a', '/inputs/r1/h/fair', ok), false, 'nicht für andere');
  assert.equal(w('a', '/inputs/r1/a/fair', { ...ok, away: -5 }), false);
  assert.equal(w('a', '/inputs/r1/a/fair', { ...ok, out: 'ja' }), false);
  assert.equal(w('a', '/inputs/r1/a/fair', { key: 'k1', away: 1 }), false, 'Pflichtfelder');
  assert.equal(w('a', '/inputs/r1/a/fair', { ...ok, key: 'x'.repeat(41) }), false);
});

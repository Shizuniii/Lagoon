// Regeln für die Kameras (rtc/<raum>/cams und rtc/<raum>/sig): nur Leute im Raum, jede Person nur
// für sich, Briefe nur in den Briefkasten anderer im Raum, lesen nur den eigenen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const targaryen = require('targaryen');
const rules = JSON.parse(fs.readFileSync(new URL('../../database.rules.json', import.meta.url), 'utf8'));
const NOW = 50000;
const TS = { '.sv': 'timestamp' };

const data = {
  members: { h: { name: 'H', joinedAt: 1 }, a: { name: 'A', joinedAt: 1 }, b: { name: 'B', joinedAt: 1 }, x: { name: 'X', joinedAt: 1 } },
  rooms: { r1: { game: 'quiz', host: 'h', players: { a: { name: 'A', joinedAt: 1 }, b: { name: 'B', joinedAt: 1 } } } },
  rtc: { r1: { cams: { a: { at: 100 } }, sig: { b: { 'k1abcd-1': { from: 'a', sid: 's1', t: 'offer', d: 'v=0', at: 100 } } } } },
};
const db = (d = data) => targaryen.database(rules, d, NOW);
const as = (uid, d) => db(d).as(uid ? { uid, provider: 'anonymous' } : null);
const w = (uid, path, value, d) => as(uid, d).write(path, value, { now: NOW }).allowed;
const r = (uid, path, d) => as(uid, d).read(path, { now: NOW }).allowed;
const msg = (from, extra = {}) => ({ from, sid: 'abc123', t: 'offer', d: 'v=0 sdp', at: TS, ...extra });

test('Kameras: jede Person meldet nur ihre eigene Kamera an und ab – nur im Raum', () => {
  assert.equal(w('b', '/rtc/r1/cams/b', { at: TS }), true, 'Spielerin im Raum');
  assert.equal(w('h', '/rtc/r1/cams/h', { at: TS }), true, 'Host');
  assert.equal(w('a', '/rtc/r1/cams/b', { at: TS }), false, 'nicht für andere');
  assert.equal(w('x', '/rtc/r1/cams/x', { at: TS }), false, 'nicht im Raum');
  assert.equal(w(null, '/rtc/r1/cams/b', { at: TS }), false, 'nicht angemeldet');
  assert.equal(w('b', '/rtc/r1/cams/b', { at: 5 }), false, 'Zeit kommt vom Server');
  assert.equal(w('b', '/rtc/r1/cams/b', { at: TS, extra: 1 }), false, 'nichts anderes');
  assert.equal(w('a', '/rtc/r1/cams/a', null), true, 'abmelden');
  const gone = { ...data, rooms: {} };
  assert.equal(w('a', '/rtc/r1/cams/a', null, gone), true, 'abmelden geht auch, wenn man nicht mehr im Raum ist');
  assert.equal(r('b', '/rtc/r1/cams'), true, 'im Raum: sehen, wer die Kamera an hat');
  assert.equal(r('h', '/rtc/r1/cams'), true);
  assert.equal(r('x', '/rtc/r1/cams'), false, 'außerhalb nicht');
});

test('Kameras: Briefe nur an andere im Raum, lesen und löschen nur im eigenen Briefkasten', () => {
  assert.equal(w('a', '/rtc/r1/sig/h/m1abcdef', msg('a')), true, 'Angebot an den Host');
  assert.equal(w('h', '/rtc/r1/sig/a/m2abcdef', msg('h', { t: 'answer' })), true, 'Antwort vom Host');
  assert.equal(w('a', '/rtc/r1/sig/h/m1abcdef', msg('b')), false, 'Absender muss stimmen');
  assert.equal(w('a', '/rtc/r1/sig/x/m1abcdef', msg('a')), false, 'nicht an Leute außerhalb des Raums');
  assert.equal(w('x', '/rtc/r1/sig/a/m1abcdef', msg('x')), false, 'nicht von außerhalb');
  assert.equal(w('a', '/rtc/r1/sig/b/k1abcd-1', msg('a')), false, 'vorhandene Briefe nicht überschreiben');
  assert.equal(w('a', '/rtc/r1/sig/h/BAD KEY', msg('a')), false, 'Schlüssel geprüft');
  assert.equal(w('a', '/rtc/r1/sig/h/m3abcdef', msg('a', { t: 'hack' })), false, 'nur Angebot oder Antwort');
  assert.equal(w('a', '/rtc/r1/sig/h/m3abcdef', msg('a', { d: 'x'.repeat(30001) })), false, 'nicht zu lang');
  assert.equal(w('a', '/rtc/r1/sig/h/m3abcdef', msg('a', { more: 1 })), false, 'nichts anderes');
  assert.equal(r('b', '/rtc/r1/sig/b'), true, 'eigener Briefkasten');
  assert.equal(r('a', '/rtc/r1/sig/b'), false, 'fremder Briefkasten nicht');
  assert.equal(w('b', '/rtc/r1/sig/b/k1abcd-1', null), true, 'gelesenen Brief löschen');
  assert.equal(w('b', '/rtc/r1/sig/b', null), true, 'eigenen Briefkasten leeren');
  assert.equal(w('a', '/rtc/r1/sig/b/k1abcd-1', null), false, 'fremde Briefe nicht löschen');
  assert.equal(w('a', '/rtc/r1/other', { x: 1 }), false);
});

test('Kameras: Raum schließen räumt alles weg (Host) – sonst niemand', () => {
  assert.equal(w('h', '/rtc/r1', null), true, 'Host');
  assert.equal(w('a', '/rtc/r1', null), false, 'Spielerin nicht, solange der Raum besteht');
  const gone = { ...data, rooms: {} };
  assert.equal(w('a', '/rtc/r1', null, gone), true, 'Reste eines gelöschten Raums darf jedes Mitglied wegräumen');
  assert.equal(w('x', '/rtc/r1', { cams: {} }), false);
});

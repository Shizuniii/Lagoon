// Unit-Tests für Emotes: Liste, Bremse gegen Spam, Empfang, Firebase-Regeln
// (cd tests && node --test unit/test-emotes.mjs)
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import * as E from '../../core/emotes.js';

test('Namen und ids für neue Emotes', () => {
  assert.equal(E.nameFromFile('pepe_hype-dance.gif'), 'pepe hype dance');
  assert.equal(E.nameFromFile('.png'), 'Emote');
  assert.equal(E.emoteId('Müde & Schläfrig!', new Set()), 'muede-schlaefrig');
  assert.equal(E.emoteId('GG', new Set(['gg', 'gg-2'])), 'gg-3');
  assert.equal(E.emoteId('🔥🔥', new Set()), 'emote');
  assert.equal(E.emoteId('x'.repeat(50), new Set()).length, 28);
  for (const n of ['Café', 'a  b', '---', 'Ärger']) assert.match(E.emoteId(n, new Set()), E.ID_RE);
});

test('Bewegte Bilder erkennen', () => {
  const b = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0));
  assert.equal(E.isAnimated(b('GIF89a'), 'image/gif'), true);
  assert.equal(E.isAnimated(b('RIFF....WEBPVP8X....ANIM'), 'image/webp'), true);
  assert.equal(E.isAnimated(b('RIFF....WEBPVP8 '), 'image/webp'), false);
  assert.equal(E.isAnimated(b('\x89PNG....IHDR....acTL'), 'image/png'), true);
  assert.equal(E.isAnimated(b('\x89PNG....IHDR....IDAT'), 'image/png'), false);
  assert.equal(E.isAnimated(b('ÿØÿ'), 'image/jpeg'), false);
});

test('Emote-Paket lesen', () => {
  const pack = { art: 'spieleabend-emotes', emotes: [
    { name: '  GG   ez ', gruppe: 'Spiel', bild: 'data:image/png;base64,AAAA' },
    { name: 'x'.repeat(50), bild: 'data:image/gif;base64,R0lG' },
    { name: 'Link', bild: 'https://example.org/a.png' },
    { name: 'Kein Bild' },
    null,
  ] };
  const list = E.readPack(JSON.stringify(pack));
  assert.equal(list.length, 2);
  assert.deepEqual(list[0], { name: 'GG ez', gruppe: 'Spiel', bild: 'data:image/png;base64,AAAA' });
  assert.equal(list[1].name.length, 40);
  assert.equal(list[1].gruppe, '');
  assert.throws(() => E.readPack('kein json'), /kein Emote-Paket/);
  assert.throws(() => E.readPack(JSON.stringify({ quiz: 1 })), /kein Emote-Paket/);
});

test('Emotes der Gruppe lesen: sortiert, Unsinn fällt weg', () => {
  const list = E.readMeta({ b: { name: 'B', n: 2, v: 1 }, a: { name: 'A', n: 1, v: 1, gruppe: 'Spiel' }, 'Böse!': { name: 'x', n: 0 }, c: { n: 3 }, d: null });
  assert.deepEqual(list.map((e) => e.id), ['a', 'b']);
  assert.equal(list[0].gruppe, 'Spiel');
  assert.deepEqual(E.readMeta(null), []);
});

test('Bremse: 3 s nach jedem Emote, höchstens 5 in 30 s', () => {
  assert.equal(E.waitFor([], 1000), 0);
  assert.equal(E.waitFor([1000], 2000), 2000);
  assert.equal(E.waitFor([1000], 4000), 0);
  const five = [0, 3000, 6000, 9000, 12000];
  assert.equal(E.waitFor(five, 15000), 15000, 'nach 5 Emotes warten, bis das erste 30 s alt ist');
  assert.equal(E.waitFor(five, 30000), 0);
  assert.equal(E.waitFor([0, 3000, 6000, 9000], 12000), 0, 'vier gehen ohne lange Pause');
});

test('Empfang: nur neue, frische, bekannte – und jedes nur einmal', () => {
  const known = new Map([['gg', {}], ['lol', {}]]);
  const seen = {};
  const opts = (now) => ({ since: 10000, now, known });
  // vor dem Betreten geschickt: nicht zeigen, aber merken
  assert.deepEqual(E.incoming({ a: { e: 'gg', at: 9000 } }, seen, opts(10500)), []);
  assert.deepEqual(E.incoming({ a: { e: 'gg', at: 9000 }, b: { e: 'lol', at: 11000 } }, seen, opts(11100)).map((r) => r.uid), ['b']);
  // gleicher Stand nochmal (z. B. weil jemand anderes geschickt hat): b nicht doppelt
  assert.deepEqual(E.incoming({ a: { e: 'lol', at: 12000 }, b: { e: 'lol', at: 11000 } }, seen, opts(12100)).map((r) => r.uid), ['a']);
  // eigenes Emote: erst geschätzte, dann echte Serverzeit – nur einmal zeigen
  assert.equal(E.incoming({ b: { e: 'lol', at: 11300 } }, seen, opts(11400)).length, 0);
  // unbekanntes Emote (neuere App) und zu altes: nicht zeigen
  assert.equal(E.incoming({ a: { e: 'neu', at: 20000 } }, seen, opts(20100)).length, 0);
  assert.equal(E.incoming({ b: { e: 'gg', at: 21000 } }, seen, opts(30000)).length, 0);
  assert.equal(E.incoming(null, seen, opts(1)).length, 0);
  assert.equal(E.incoming({ c: { e: 5, at: 'x' } }, seen, opts(1)).length, 0);
});

test('Regeln: nur im eigenen Raum, höchstens alle 2 s, Host kann ausschalten', () => {
  const require = createRequire(import.meta.url);
  const targaryen = require('targaryen');
  const rules = JSON.parse(readFileSync(new URL('../../database.rules.json', import.meta.url)));
  const data = {
    members: { host: { name: 'H', joinedAt: 1 }, a: { name: 'A', joinedAt: 1 }, x: { name: 'X', joinedAt: 1 } },
    rooms: { r1: { game: 'quiz', host: 'host', players: { a: { name: 'A', joinedAt: 1 } } }, r2: { game: 'quiz', host: 'host', emotesOff: true, players: { a: { name: 'A', joinedAt: 1 } } } },
    reactions: { r1: { a: { e: 'gg', at: 1000 } } },
  };
  const as = (uid, now) => targaryen.database(rules, data, now).as({ uid, provider: 'anonymous' });
  const send = (uid, room, e, now, at = now) => as(uid, now).write(`/reactions/${room}/${uid}`, { e, at }, { now }).allowed;
  assert.equal(send('a', 'r1', 'gg', 2500), false, 'zu schnell');
  assert.equal(send('a', 'r1', 'gg', 3000), true);
  assert.equal(send('host', 'r1', 'lol', 5000), true, 'Host darf auch');
  assert.equal(send('x', 'r1', 'gg', 5000), false, 'nicht im Raum');
  assert.equal(send('a', 'r2', 'gg', 5000), false, 'ausgeschaltet');
  assert.equal(send('a', 'r1', 'Böse!', 5000), false, 'ungültige id');
  assert.equal(send('a', 'r1', 'gg', 5000, 1), false, 'Zeit muss Serverzeit sein');
  assert.equal(as('a', 5000).write('/reactions/r1/a', { e: 'gg', at: 5000, extra: 1 }, { now: 5000 }).allowed, false);
  assert.equal(as('a', 5000).write('/reactions/r1/host', { e: 'gg', at: 5000 }, { now: 5000 }).allowed, false, 'nicht im Namen anderer');
  assert.equal(send('a', 'r1', 'x'.repeat(33), 5000), false, 'zu lang');
  assert.equal(send('a', 'r1', 'a-b-9', 5000), true, 'Bindestrich und Ziffern gehen');
  assert.equal(as('a', 5000).read('/reactions/r1').allowed, true);
  assert.equal(as('x', 5000).read('/reactions/r1').allowed, false);
  assert.equal(as('host', 5000).read('/reactions/r1').allowed, true);
  const w = (uid, p, v) => as(uid, 5000).write(p, v, { now: 5000 }).allowed;
  assert.equal(w('a', '/reactions/r1', null), false, 'nur Host räumt auf');
  assert.equal(w('host', '/reactions/r1', null), true);
  assert.equal(w('host', '/rooms/r1/emotesOff', true), true);
  assert.equal(w('host', '/rooms/r1/emotesOff', 'ja'), false);
  assert.equal(w('a', '/rooms/r1/emotesOff', true), false, 'nur der Host schaltet aus');
  // Emotes der Gruppe: nur der Besitzer legt an, alle Mitglieder lesen
  const own = { ...data, config: { owner: 'host', code: 'x'.repeat(12) } };
  const db2 = (uid) => targaryen.database(rules, own, 5000).as({ uid, provider: 'anonymous' });
  const img = 'data:image/webp;base64,AAAA';
  const put = (uid, id, meta, data2 = img) => db2(uid).update('/emoteSet', { [`img/${id}`]: data2, [`meta/${id}`]: meta }, 5000).allowed;
  assert.equal(put('host', 'gg', { name: 'GG', gruppe: 'Spiel', n: 1, v: 1, s: 20 }), true);
  assert.equal(put('a', 'gg', { name: 'GG', n: 1, v: 1 }), false, 'nur der Besitzer');
  assert.equal(put('host', 'Gross', { name: 'GG', n: 1, v: 1 }), false, 'ungültige id');
  assert.equal(put('host', 'gg', { name: '', n: 1, v: 1 }), false, 'Name fehlt');
  assert.equal(put('host', 'gg', { name: 'GG', n: 1, v: 1, extra: 1 }), false);
  assert.equal(put('host', 'gg', { name: 'GG', n: 1, v: 1 }, 'https://x.org/a.png'), false, 'nur Bilddaten');
  assert.equal(put('host', 'gg', { name: 'GG', n: 1, v: 1 }, 'data:image/png;base64,' + 'A'.repeat(700000)), false, 'zu groß');
  assert.equal(db2('host').write('/emoteSet/meta/gg', { name: 'GG', n: 1, v: 1 }, { now: 5000 }).allowed, false, 'Eintrag ohne Bild geht nicht');
  const withSet = targaryen.database(rules, { ...own, emoteSet: { meta: { gg: { name: 'GG', n: 1, v: 1 } }, img: { gg: img } } }, 5000);
  assert.equal(withSet.as({ uid: 'a', provider: 'anonymous' }).read('/emoteSet/meta').allowed, true, 'Mitglieder lesen');
  assert.equal(withSet.as({ uid: 'a', provider: 'anonymous' }).read('/emoteSet/img/gg').allowed, true);
  assert.equal(withSet.as({ uid: 'fremd', provider: 'anonymous' }).read('/emoteSet/meta').allowed, false, 'Fremde nicht');
  assert.equal(withSet.as({ uid: 'host', provider: 'anonymous' }).update('/emoteSet/meta/gg', { name: 'Gut gespielt' }, 5000).allowed, true, 'umbenennen');
  assert.equal(withSet.as({ uid: 'host', provider: 'anonymous' }).update('/emoteSet', { 'meta/gg': null, 'img/gg': null }, 5000).allowed, true, 'löschen');
  assert.equal(withSet.as({ uid: 'a', provider: 'anonymous' }).update('/emoteSet', { 'meta/gg': null, 'img/gg': null }, 5000).allowed, false);
  // Raum weg: jedes Mitglied darf aufräumen
  const gone = targaryen.database(rules, { ...data, rooms: {} }, 5000).as({ uid: 'x', provider: 'anonymous' });
  assert.equal(gone.write('/reactions/r1', null, { now: 5000 }).allowed, true);
});

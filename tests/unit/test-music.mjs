// Unit-Tests: Musik-Playlist, Weiterspielen, Zuordnung Spielmoment → Musik, Stückliste.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { shuffleOrder, resumable, tracksOf } from '../../core/music.js';
import { SLOTS, SLOT_LEVEL, TRACKS } from '../../music/tracks.js';
import { musicSlot } from '../../games/quiz/logic.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url)); // Wurzel des Repositorys, endet auf /

const seeded = (s) => () => ((s = (s * 16807) % 2147483647) / 2147483647);

test('Playlist: alle Stücke, nie zweimal hintereinander, Künstler wechseln sich ab', () => {
  for (const slot of Object.keys(SLOTS)) {
    const list = tracksOf(slot);
    for (let seed = 1; seed < 400; seed++) {
      const last = list[seed % list.length].id;
      const o = shuffleOrder(list, { last, rnd: seeded(seed) });
      assert.deepEqual([...o].sort(), list.map((t) => t.id).sort(), slot);
      if (list.length > 1) assert.notEqual(o[0], last, `${slot}: fängt nicht mit dem letzten Stück an`);
      const artists = [last, ...o].map((id) => TRACKS.find((t) => t.id === id).artist);
      if (slot === 'lobby') for (let i = 1; i < artists.length; i++) assert.notEqual(artists[i], artists[i - 1], `Lobby ${seed}: ${artists}`);
    }
  }
});

test('Weiterspielen: nur wenn frisch und nicht kurz vor Schluss', () => {
  const now = 1_000_000_000;
  assert.equal(resumable({ id: 'x', t: 30, at: now - 60_000 }, now, 100), true);
  assert.equal(resumable({ id: 'x', t: 97, at: now - 1000 }, now, 100), false);
  assert.equal(resumable({ id: 'x', t: 30, at: now - 21 * 60_000 }, now, 100), false);
  assert.equal(resumable(null, now, 100), false);
});

test('Spielmoment → Musik', () => {
  assert.equal(musicSlot({ phase: 'lobby' }), 'lobby');
  assert.equal(musicSlot({ phase: 'end' }), 'lobby');
  assert.equal(musicSlot({ phase: 'duel', duel: null }), 'duel');
  assert.equal(musicSlot({ phase: 'board' }), 'board');
  assert.equal(musicSlot({ phase: 'board', intro: { cat: 'X' } }), 'category');
  assert.equal(musicSlot({ phase: 'question', q: { stage: 'joker' } }), 'question');
  assert.equal(musicSlot({ phase: 'question', q: { stage: 'buzz' } }), 'question');
  assert.equal(musicSlot({ phase: 'question', q: { stage: 'all', deadline: 5 } }), 'countdown');
  assert.equal(musicSlot({ phase: 'question', q: { stage: 'answer', deadline: 5, timeUp: true } }), 'question');
  assert.equal(musicSlot({ phase: 'question', q: { stage: 'relay', deadline: 5 } }), 'question');
  assert.equal(musicSlot({ phase: 'question', q: { stage: 'review' } }), 'question');
  assert.equal(musicSlot({ phase: 'question', q: { stage: 'closed' } }), 'board');
  assert.equal(musicSlot({}), null);
});

test('Stückliste: Dateien da, jeder Moment hat Musik, Pflichtangaben bei CC BY', () => {
  for (const slot of Object.keys(SLOTS)) {
    assert.ok(tracksOf(slot).length >= 1, slot);
    assert.ok(SLOT_LEVEL[slot] > 0 && SLOT_LEVEL[slot] <= 1, slot);
  }
  assert.ok(SLOT_LEVEL.question < SLOT_LEVEL.board, 'Fragen leiser als das Board');
  const ids = new Set();
  for (const t of TRACKS) {
    assert.ok(!ids.has(t.id), 'doppelt: ' + t.id);
    ids.add(t.id);
    assert.ok(SLOTS[t.slot], t.id);
    const f = `${ROOT}music/${t.id}.mp3`;
    assert.ok(fs.existsSync(f) && fs.statSync(f).size > 100_000, f);
    if (/BY/.test(t.license)) assert.ok(t.credit && t.credit.includes(t.title) && t.credit.includes(t.artist.split(' ')[0]), 'Credit fehlt: ' + t.id);
  }
  assert.equal(fs.readdirSync(ROOT + 'music').filter((f) => f.endsWith('.mp3')).length, TRACKS.length, 'keine verwaisten Dateien');
});

import { locate, seededRandom, slotLen } from '../../core/music.js';
import { musicClock, musicPos, musicHold } from '../../games/quiz/logic.js';
import { levelGain, LEVELS, findHits, SAMPLES, FX } from '../../core/ui.js';

test('Gemeinsame Reihenfolge: auf jedem Gerät gleich, lückenlos, Runden neu gemischt', () => {
  const r1 = seededRandom('abc');
  const r2 = seededRandom('abc');
  for (let i = 0; i < 5; i++) assert.equal(r1(), r2());
  for (const slot of Object.keys(SLOTS)) {
    const list = tracksOf(slot);
    const total = list.reduce((s, t) => s + slotLen(t), 0);
    const seen = new Map();
    let lastKey = null;
    let lastId = null;
    for (let p = 0; p < total * 3; p += 0.5) {
      const a = locate(list, 'raum-1', p);
      assert.deepEqual(a, locate(list, 'raum-1', p), 'deterministisch');
      assert.ok(a.offset >= 0 && a.offset <= TRACKS.find((t) => t.id === a.id).dur + 1e-9);
      assert.ok(Math.abs(a.start + a.offset - p) < 1e-6);
      if (a.key !== lastKey) {
        if (lastId && list.length > 1) assert.notEqual(a.id, lastId, `${slot}: nie zweimal hintereinander`);
        lastKey = a.key;
        lastId = a.id;
      }
      seen.set(a.id, (seen.get(a.id) || 0) + 0.5);
    }
    for (const t of list) assert.ok(Math.abs(seen.get(t.id) - slotLen(t) * 3) < 2 && slotLen(t) > t.dur - 2, `${slot}/${t.id}: jedes Stück (fast) in voller Länge`);
  }
  const lobby = tracksOf('lobby');
  const orders = new Set(['x', 'y', 'z', 'w'].map((seed) => [0, 150, 300, 450, 600].map((p) => locate(lobby, seed, p).id).join()));
  assert.ok(orders.size > 1, 'andere Räume, andere Reihenfolge');
});

test('Musik-Uhr im Spielstand', () => {
  const lobby = musicClock(null, { phase: 'lobby' }, 1000);
  assert.deepEqual(lobby.mus, { s: 'lobby', at: 1000, acc: {} });
  const same = musicClock(lobby, { ...lobby, v: 2 }, 5000);
  assert.equal(same.mus, lobby.mus, 'gleicher Moment: Uhr läuft weiter');
  const board = musicClock(same, { ...same, phase: 'board' }, 31000);
  assert.deepEqual(board.mus, { s: 'board', at: 31000, acc: { lobby: 30 } });
  const q = musicClock(board, { ...board, phase: 'question', q: { stage: 'buzz' } }, 41000);
  const back = musicClock(q, { ...q, phase: 'board', q: null }, 61000);
  assert.deepEqual(back.mus.acc, { lobby: 30, board: 10, question: 20 });
  assert.equal(musicPos(back, 66000), 15, 'Board geht bei 10 s weiter');
  // Rückgängig: alter Stand ohne/mit alter Uhr – die aktuelle Uhr läuft weiter
  const undo = musicClock(back, { phase: 'board', mus: board.mus }, 70000);
  assert.equal(undo.mus, back.mus);
  assert.equal(musicPos({ phase: 'question', q: { stage: 'buzz' }, mus: back.mus }, 70000), null, 'Uhr passt nicht zum Moment');
  assert.equal(musicPos({ phase: 'board' }, 1), null);
});

test('Musik für alle anhalten (Host): Stelle steht, Rückgängig bringt die Pause nicht durcheinander', () => {
  const board = musicClock(null, { phase: 'board' }, 1000);
  assert.equal(musicPos(board, 11000), 10);
  const held = musicHold(board, true, 11000, 'host');
  assert.equal(held.mus.p, 'host');
  assert.equal(held.mus.r, 1);
  assert.equal(musicPos(held, 11000), 10);
  assert.equal(musicPos(held, 99000), 10, 'angehalten: Stelle bleibt stehen');
  assert.equal(musicHold(held, true, 12000, 'host'), held, 'schon angehalten: nichts zu tun');
  // Der Spielstand ändert sich weiter (mutate → musicClock): die Pause bleibt
  const later = musicClock(held, { ...held, v: 9 }, 20000);
  assert.equal(later.mus.p, 'host');
  // Momentwechsel während der Pause: nichts läuft weiter, die Pause bleibt
  const q = musicClock(later, { ...later, phase: 'question', q: { stage: 'buzz' } }, 30000);
  assert.equal(q.mus.p, 'host');
  assert.equal(q.mus.acc.board, 10, 'Board stand bei 10 s');
  const back = musicClock(q, { ...q, phase: 'board', q: null }, 40000);
  assert.equal(musicPos(back, 90000), 10, 'zurück aufs Board: weiter an derselben Stelle, noch angehalten');
  const go = musicHold(back, false, 50000, 'host');
  assert.equal(go.mus.p, undefined);
  assert.equal(go.mus.r, 2);
  assert.equal(musicPos(go, 55000), 15, 'weiter ab 10 s');
  assert.equal(musicHold(go, false, 56000, 'host'), go, 'läuft schon: nichts zu tun');
  // Rückgängig auf einen Stand von vor der Pause: die neuere Uhr (höhere Revision) gilt
  const undo = musicClock(go, { phase: 'board', mus: board.mus }, 60000);
  assert.equal(undo.mus, go.mus);
  // … und ein Stand mit älterer Pause holt die Pause nicht zurück
  const undo2 = musicClock(go, { phase: 'board', mus: held.mus }, 61000);
  assert.equal(undo2.mus.p, undefined);
  assert.equal(musicPos(undo2, 61000), 21);
});

test('Regler: 50 % ist die Grundlautstärke, gleich viel Spielraum nach oben und unten', () => {
  for (const kind of ['music', 'sfx']) {
    assert.equal(levelGain(kind, 0), 0);
    assert.ok(Math.abs(levelGain(kind, 50) - LEVELS[kind].base) < 1e-9);
    const up = 20 * Math.log10(levelGain(kind, 100) / levelGain(kind, 50));
    const down = 20 * Math.log10(levelGain(kind, 50) / levelGain(kind, 5));
    assert.ok(up > 8 && down > 8, `${kind}: ${up.toFixed(1)} dB lauter, ${down.toFixed(1)} dB leiser`);
  }
  assert.ok(levelGain('music', 50) < Math.pow(0.4, 1.6) * 0.8, 'Musik etwas leiser als vorher');
  assert.ok(Math.abs(levelGain('sfx', 50) - Math.pow(0.7, 1.6)) < 0.01, 'Effekte so laut wie vorher');
  assert.ok(levelGain('music', 100) <= 1 && levelGain('sfx', 100) * 0.4 < 0.9, 'oben nicht übersteuert');
});

import { createRequire } from 'node:module';

test('Überspringen kürzt das Stück auf der gemeinsamen Zeitleiste – bei allen gleich', () => {
  const list = tracksOf('lobby');
  const seed = 'raum-skip';
  const a = locate(list, seed, 30);
  assert.equal(a.key, '0:0');
  // bei 30 s übersprungen: ab 30 s läuft das nächste Stück von vorn
  const cuts = { [a.key]: 30 };
  const b = locate(list, seed, 30.5, cuts);
  assert.equal(b.key, '0:1');
  assert.ok(Math.abs(b.offset - 0.5) < 1e-9 && Math.abs(b.start - 30) < 1e-9);
  assert.equal(b.id, locate(list, seed, slotLen(list.find((t) => t.id === a.id)) + 0.5).id, 'dieselbe Reihenfolge, nur früher');
  // vor dem Überspringen ändert sich nichts
  const before = locate(list, seed, 10, cuts);
  const plain10 = locate(list, seed, 10);
  assert.deepEqual([before.id, before.key, before.offset, before.start], [plain10.id, plain10.key, plain10.offset, plain10.start]);
  assert.equal(before.len, 30, 'das laufende Stück weiß, dass es bei 30 s endet');
  // spätere Runden verschieben sich um die gesparte Zeit
  const total = list.reduce((s, t) => s + slotLen(t), 0);
  const saved = slotLen(list.find((t) => t.id === a.id)) - 30;
  const late = locate(list, seed, total * 2.5 - saved, cuts);
  const plain = locate(list, seed, total * 2.5);
  assert.equal(late.key, plain.key);
  assert.ok(Math.abs(late.offset - plain.offset) < 1e-6);
  // sofort übersprungen (0 s) und Überspringen in späteren Runden
  const c2 = { '0:0': 0, '1:2': 5 };
  assert.equal(locate(list, seed, 0, c2).key, '0:1');
  const r1 = locate(list, seed, total + 1, { '0:0': 0 });
  assert.ok(r1.key.startsWith('1:'), 'gesparte Zeit zählt: Runde 1 beginnt früher');
  // Unsinn in den Daten bricht nichts
  assert.equal(locate(list, seed, 40, { quatsch: 'x', '0:0': 'abc' }).key, locate(list, seed, 40).key);
  assert.ok(locate(list, seed, 1e7, { '0:0': 1 }), 'auch sehr lange Räume');
});

test('Regeln: Musik für alle steuert nur, wer den Raum leitet', () => {
  const require = createRequire(import.meta.url);
  const targaryen = require('targaryen');
  const rules = JSON.parse(fs.readFileSync(new URL('../../database.rules.json', import.meta.url), 'utf8'));
  const data = {
    members: { host: { name: 'H', joinedAt: 1 }, a: { name: 'A', joinedAt: 1 }, x: { name: 'X', joinedAt: 1 } },
    rooms: {
      r1: { game: 'quiz', host: 'host', players: { a: { name: 'A', joinedAt: 1 } }, music: { skips: { lobby: { '0:1': { cut: 3, by: 'host' } } } } },
      w1: { game: 'werbinich', host: 'host', admin: 'a', players: { a: { name: 'A', joinedAt: 1 }, host: { name: 'H', joinedAt: 1 } } },
    },
  };
  const db = (d = data) => targaryen.database(rules, d, 5000);
  const w = (uid, path, value, d) => db(d).as({ uid, provider: 'anonymous' }).write(path, value, { now: 5000 }).allowed;
  // Quizwand: nur der Host
  assert.equal(w('host', '/rooms/r1/music/skips/board/2:0', { cut: 1, by: 'host' }), true, 'Host überspringt für alle');
  assert.equal(w('a', '/rooms/r1/music/skips/lobby/0:0', { cut: 12.5, by: 'a' }), false, 'Spielerin im Quiz: nur für sich (nichts in der Datenbank)');
  assert.equal(w('a', '/rooms/r1/music/epoch', 1), false, 'Spielerin holt niemanden zurück');
  assert.equal(w('host', '/rooms/r1/music/epoch', 1), true, 'Host holt alle zurück');
  assert.equal(w('x', '/rooms/r1/music/skips/lobby/0:0', { cut: 5, by: 'x' }), false, 'nicht im Raum');
  // Wer bin ich: der Admin
  assert.equal(w('a', '/rooms/w1/music/skips/lobby/0:0', { cut: 5, by: 'a' }), true, 'Admin bei Wer bin ich');
  assert.equal(w('a', '/rooms/w1/music/pause', { at: 4000, by: 'a' }), true, 'Admin hält an');
  assert.equal(w('a', '/rooms/w1/music/hold', 12.5), true);
  assert.equal(w('a', '/rooms/w1/music/epoch', 3), true);
  // Form der Daten
  assert.equal(w('host', '/rooms/r1/music/skips/pause/0:2', { cut: 5, by: 'host' }), false, 'unbekannter Moment');
  assert.equal(w('host', '/rooms/r1/music/skips/lobby/abc', { cut: 5, by: 'host' }), false, 'ungültiger Platz');
  assert.equal(w('host', '/rooms/r1/music/skips/lobby/0:2', { cut: -1, by: 'host' }), false);
  assert.equal(w('host', '/rooms/r1/music/skips/lobby/0:2', { cut: 2000, by: 'host' }), false);
  assert.equal(w('host', '/rooms/r1/music/skips/lobby/0:2', { cut: 5, by: 'host', extra: 1 }), false);
  assert.equal(w('a', '/rooms/w1/music/pause', { at: 4000 }), false, 'Pause ohne „von wem“');
  assert.equal(w('a', '/rooms/w1/music/pause', { at: 'gestern', by: 'a' }), false);
  assert.equal(w('a', '/rooms/w1/music/pause', { at: 4000, by: 'a', x: 1 }), false);
  assert.equal(w('a', '/rooms/w1/music/hold', -1), false);
  assert.equal(w('a', '/rooms/w1/music/epoch', 'neu'), false);
  assert.equal(w('host', '/rooms/r1/music/other', 1), false);
  assert.equal(w('a', '/rooms/r1/music', null), false, 'Spieler löschen nichts');
  // Wer bin ich schreibt den ganzen Raum auf einmal (Transaktion): Musikdaten der Leitung blockieren das nicht
  const music = { skips: { lobby: { '0:0': { cut: 5, by: 'a' } } }, pause: { at: 4000, by: 'a' }, hold: 3, epoch: 2 };
  const withMusic = { ...data, rooms: { ...data.rooms, w1: { ...data.rooms.w1, music } } };
  const whole = { ...withMusic.rooms.w1, round: null, phase: 'lobby' };
  assert.equal(w('host', '/rooms/w1', whole, withMusic), true, 'ganzer Raum mit Musikdaten');
});

test('Effekte aus Dateien: Töne im Countdown finden, Dateien vorhanden', () => {
  const sr = 8000;
  const d = new Float32Array(sr * 3.5);
  const beep = (at, len, vol) => { for (let i = Math.round(at * sr); i < Math.round((at + len) * sr); i++) d[i] = Math.sin(i / 3) * vol; };
  [0.01, 1.02, 2.0].forEach((t) => beep(t, 0.27, 0.3));
  beep(3.005, 0.27, 0.6); // lauterer Schlusston
  for (let i = 0; i < d.length; i++) d[i] += (Math.sin(i * 7.1) * 0.004); // leises Rauschen dazwischen
  const hits = findHits({ sampleRate: sr, getChannelData: () => d });
  assert.equal(hits.length, 4);
  [0.01, 1.02, 2.0, 3.005].forEach((t, i) => assert.ok(Math.abs(hits[i] - t) < 0.006, `Ton ${i + 1}: ${hits[i]}`));
  assert.deepEqual(findHits({ sampleRate: sr, getChannelData: () => new Float32Array(100) }), [], 'Stille: keine Töne');
  for (const [name, x] of Object.entries(SAMPLES)) {
    assert.ok(fs.existsSync(ROOT + x.url), name + ': Datei fehlt');
    assert.ok(x.vol > 0 && x.vol <= 1 && x.credit, name);
    assert.ok(fs.readFileSync(ROOT + 'sw.js', 'utf8').includes(`'./${x.url}'`), name + ': nicht im Offline-Speicher');
  }
  for (const set of Object.values(FX)) assert.equal(typeof set.now, 'function');
});

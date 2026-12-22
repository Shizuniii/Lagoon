// Regel-Tests für die Plattform (node --test test-rules2.cjs)
const test = require('node:test');
const assert = require('node:assert/strict');
const targaryen = require('targaryen');
const rules = require('../../database.rules.json');

const NOW = Date.now();
const SHY = { uid: 'shy' }, LISA = { uid: 'lisa' }, TOM = { uid: 'tom' }, EVE = { uid: 'eve' }, MIA = { uid: 'mia' };

const base = () => ({
  config: { code: 'Pizza-Drache-42', owner: 'shy' },
  joins: { shy: 'Pizza-Drache-42', lisa: 'Pizza-Drache-42', tom: 'Pizza-Drache-42', mia: 'Pizza-Drache-42' },
  members: { shy: { name: 'Shy', joinedAt: 1 }, lisa: { name: 'Lisa', joinedAt: 2 }, tom: { name: 'Tom', joinedAt: 3 }, mia: { name: 'Mia', joinedAt: 4 } },
  status: { shy: { conns: { c1: true }, lastSeen: NOW }, lisa: { conns: { c2: true }, lastSeen: NOW } },
  rooms: {
    w1: { game: 'werbinich', host: 'lisa', admin: 'lisa', phase: 'playing', players: { lisa: { name: 'Lisa', joinedAt: 1, color: 0 }, tom: { name: 'Tom', joinedAt: 2, color: 1 } },
          round: { rid: 'r1', assign: { lisa: 'tom', tom: 'lisa' }, status: { lisa: { state: 'playing' }, tom: { state: 'playing' } } } },
    q1: { game: 'quiz', host: 'shy', title: 'LoL', players: { lisa: { name: 'Lisa', joinedAt: 1 }, tom: { name: 'Tom', joinedAt: 2 } }, st: { phase: 'board', v: 3 } },
  },
  inputs: { q1: { lisa: { buzz: { key: '0_0_0', id: 1, reaction: 230 } }, tom: { answer: { key: '0_0_0', attempt: 2, text: 'Ahri' } } } },
  secrets: { w1: { r1: { lisa: { name: 'Mario', by: 'tom' }, tom: { name: 'Zelda', by: 'lisa' } } } },
});

const db = (data, auth) => targaryen.database(rules, data, NOW).as(auth);
const can = (r) => assert.ok(r.allowed, r.info);
const cannot = (r) => assert.ok(!r.allowed, 'hätte verboten sein müssen: ' + (r.path || ''));

test('Fremde kommen an nichts', () => {
  const d = db(base(), EVE);
  cannot(d.read('/rooms'));
  cannot(d.read('/inputs/q1'));
  cannot(d.write('/rooms/x', { game: 'quiz', host: 'eve' }));
  cannot(d.write('/rooms/q1/players/eve', { name: 'Eve' }));
  cannot(db(base(), null).read('/rooms'));
});

test('Raum öffnen: nur mit sich selbst als Host', () => {
  can(db(base(), TOM).write('/rooms/new', { game: 'quiz', host: 'tom', st: { phase: 'lobby' } }));
  cannot(db(base(), TOM).write('/rooms/new', { game: 'quiz', host: 'shy' }));
  cannot(db(base(), TOM).write('/rooms/new', { host: 'tom' }));
});

test('Quiz: nur der Host schreibt den Spielstand', () => {
  can(db(base(), SHY).write('/rooms/q1/st', { phase: 'question', v: 4 }));
  cannot(db(base(), LISA).write('/rooms/q1/st', { phase: 'end' }));
  cannot(db(base(), LISA).write('/rooms/q1/st/scores/lisa', 9999));
  cannot(db(base(), LISA).write('/rooms/q1', null));
  can(db(base(), SHY).write('/rooms/q1', null));
});

test('Quiz: beitreten und gehen nur für sich selbst, Host darf entfernen', () => {
  can(db(base(), MIA).write('/rooms/q1/players/mia', { name: 'Mia', joinedAt: 5, color: 2 }));
  cannot(db(base(), MIA).write('/rooms/q1/players/tom', null));
  can(db(base(), TOM).write('/rooms/q1/players/tom', null));
  can(db(base(), SHY).write('/rooms/q1/players/tom', null));
  cannot(db(base(), MIA).write('/rooms/gibtsnicht/players/mia', { name: 'Mia' }));
});

test('Quiz-Eingaben: schreiben nur wer im Raum ist, lesen nur Host und man selbst', () => {
  can(db(base(), LISA).write('/inputs/q1/lisa/buzz', { key: '0_0_0', id: 2, reaction: 200, at: NOW }));
  cannot(db(base(), MIA).write('/inputs/q1/mia/buzz', { id: 2 }));
  cannot(db(base(), LISA).write('/inputs/q1/tom/answer', { text: 'falsch' }));
  can(db(base(), LISA).read('/inputs/q1/lisa'));
  cannot(db(base(), LISA).read('/inputs/q1/tom'));
  cannot(db(base(), LISA).read('/inputs/q1'));
  can(db(base(), SHY).read('/inputs/q1'));
  can(db(base(), SHY).write('/inputs/q1', null));
});

test('Verwaister Quiz-Raum: andere dürfen ihn erst nach einer Stunde Host-Abwesenheit löschen', () => {
  cannot(db(base(), TOM).write('/rooms/q1', null));
  const away = base();
  away.status.shy = { lastSeen: NOW - 2 * 3600000 };
  can(db(away, TOM).write('/rooms/q1', null));
  const recent = base();
  recent.status.shy = { lastSeen: NOW - 600000 };
  cannot(db(recent, TOM).write('/rooms/q1', null));
});

test('Wer bin ich: alle im Spiel dürfen den Raum ändern, Zettel bleiben geschützt', () => {
  can(db(base(), TOM).write('/rooms/w1/phase', 'results'));
  can(db(base(), MIA).write('/rooms/w1/players/mia', { name: 'Mia', joinedAt: 5, color: 2 }));
  cannot(db(base(), LISA).read('/secrets/w1/r1/lisa'));
  can(db(base(), LISA).read('/secrets/w1/r1/tom'));
  const done = base();
  done.rooms.w1.round.status.lisa = { state: 'guessed', place: 1 };
  can(db(done, LISA).read('/secrets/w1/r1/lisa'));
});

test('Wer bin ich: Zettel schreibt nur, wer für die Person aussucht – und nur während der Auswahl', () => {
  const pick = base();
  pick.rooms.w1.phase = 'picking';
  pick.secrets = {};
  can(db(pick, LISA).write('/secrets/w1/r1/tom', { name: 'Mario', by: 'lisa', at: NOW }));
  cannot(db(pick, LISA).write('/secrets/w1/r1/lisa', { name: 'Ich', by: 'lisa' }), 'eigenen Zettel schreiben');
  cannot(db(pick, MIA).write('/secrets/w1/r1/tom', { name: 'Peach', by: 'mia' }), 'nicht zugeteilt');
  cannot(db(pick, LISA).write('/secrets/w1/r1/tom', { name: 'Mario', by: 'tom' }), 'falscher Absender');
  cannot(db(pick, LISA).write('/secrets/w1/r1/tom', { name: 'Mario', by: 'lisa', extra: 1 }));
  cannot(db(pick, LISA).write('/secrets/w1/r0/tom', { name: 'Mario', by: 'lisa' }), 'alte Runde');
  cannot(db(base(), LISA).write('/secrets/w1/r1/tom', { name: 'Luigi', by: 'lisa' }), 'während des Ratens nicht mehr ändern');
});

test('Wer bin ich: Zettel löschen nur der Admin, verwaiste Räume oder alte Runden', () => {
  cannot(db(base(), TOM).write('/secrets/w1', null));
  cannot(db(base(), TOM).write('/secrets/w1/r1', null));
  can(db(base(), LISA).write('/secrets/w1', null));
  const old = base();
  old.secrets.w1.r0 = { tom: { name: 'Alt', by: 'lisa' } };
  can(db(old, TOM).write('/secrets/w1/r0', null));
  const gone = base();
  delete gone.rooms.w1;
  can(db(gone, TOM).write('/secrets/w1', null));
});

test('Wer bin ich: Erraten lässt sich nicht heimlich zurückdrehen', () => {
  const g = base();
  g.rooms.w1.round.status.tom = { state: 'guessed', place: 1, at: 5 };
  cannot(db(g, TOM).write('/rooms/w1/round/status/tom/state', 'playing'));
  can(db(g, LISA).write('/rooms/w1/round/status/tom/state', 'playing'), 'Admin darf korrigieren');
  // Eintrag löschen und neu anlegen geht auch nicht
  const del = base();
  delete del.rooms.w1.round.status.tom;
  cannot(db(del, TOM).write('/rooms/w1/round/status/tom', { state: 'playing' }));
  // neue Runde (vom Admin) setzt alles zurück
  can(db(g, LISA).write('/rooms/w1/round', { rid: 'r2', assign: { lisa: 'tom', tom: 'lisa' }, status: { lisa: { state: 'playing' }, tom: { state: 'playing' } } }));
  cannot(db(g, TOM).write('/rooms/w1/round/rid', 'r2'), 'Runde austauschen nur der Admin');
  // normale Fortschritte: Admin markiert „erraten“, man selbst kann nur aufgeben
  can(db(base(), LISA).write('/rooms/w1/round/status/tom', { state: 'guessed', place: 1, at: 5 }));
  can(db(base(), TOM).write('/rooms/w1/round/status/tom', { state: 'gaveup', at: 5 }));
  cannot(db(base(), TOM).write('/rooms/w1/round/status/tom', { state: 'guessed', place: 1, at: 5 }));
  cannot(db(base(), TOM).write('/rooms/w1/round/status/lisa', { state: 'gaveup', at: 5 }));
});

test('Wer bin ich: Admin übernehmen nur, wenn der Admin weg oder offline ist', () => {
  cannot(db(base(), TOM).write('/rooms/w1/admin', 'tom'), 'Lisa ist online');
  const off = base();
  delete off.status.lisa.conns;
  can(db(off, TOM).write('/rooms/w1/admin', 'tom'));
  can(db(base(), LISA).write('/rooms/w1/admin', 'tom'), 'Admin gibt ab');
});

test('Räume: Spieltyp und Host bleiben fest, Wer-bin-ich-Räume löscht nur der Admin (oder wenn er offline ist)', () => {
  cannot(db(base(), TOM).write('/rooms/w1/game', 'quiz'));
  cannot(db(base(), TOM).write('/rooms/w1/host', 'tom'));
  cannot(db(base(), TOM).write('/rooms/w1', null));
  can(db(base(), LISA).write('/rooms/w1', null));
  const off = base();
  delete off.status.lisa.conns;
  can(db(off, TOM).write('/rooms/w1', null));
  can(db(base(), TOM).write('/rooms/w1/category', 'Tiere'));
});

test('Eingaben und Profile haben feste Formen und Größen', () => {
  const big = 'x'.repeat(301);
  can(db(base(), LISA).write('/inputs/q1/lisa/draft', { key: '0_1_1', attempt: 1, text: 'Ahr', at: NOW }));
  cannot(db(base(), LISA).write('/inputs/q1/lisa/answer', { key: '0_0_0', attempt: 1, text: big }));
  cannot(db(base(), LISA).write('/inputs/q1/lisa/quatsch', { a: 1 }));
  cannot(db(base(), LISA).write('/inputs/q1/lisa/joker', { id: 'x', type: 'y'.repeat(21) }));
  can(db(base(), LISA).write('/inputs/q1/lisa/joker', { id: 'abc', type: 'skip', target: 'tom', at: NOW }));
  can(db(base(), LISA).write('/inputs/q1/lisa/joker', { id: 'abc', cancel: true, at: NOW }));
  cannot(db(base(), LISA).write('/inputs/q1/lisa/pick', { b: 'x', c: 0, r: 0 }));
  cannot(db(base(), MIA).write('/rooms/q1/players/mia', { name: 'M'.repeat(21), joinedAt: 5 }));
  cannot(db(base(), MIA).write('/rooms/q1/players/mia', { name: 'Mia', joinedAt: 5, admin: true }));
  cannot(db(base(), TOM).write('/status/tom/riesig', 'x'));
  cannot(db(base(), TOM).write('/status/tom/rtt', -5));
});

test('Status mit mehreren Verbindungen und Ping', () => {
  can(db(base(), TOM).write('/status/tom/conns/abc', true));
  can(db(base(), TOM).write('/status/tom/rtt', 48));
  cannot(db(base(), TOM).write('/status/lisa/rtt', 1));
  can(db(base(), TOM).read('/status'));
});

test('Gruppencode-Schutz: neue Codes brauchen mindestens 10 Zeichen', () => {
  cannot(db(base(), SHY).write('/config/code', 'kurz123'));
  can(db(base(), SHY).write('/config/code', 'Mond-Tiger-Wolke-512'));
  cannot(db(base(), EVE).write('/joins/eve', 'falsch'));
  can(db(base(), EVE).write('/joins/eve', 'Pizza-Drache-42'));
  cannot(db(base(), LISA).read('/config/code'));
  can(db(base(), SHY).read('/config/code'));
});

test('Medien: nur der Host lädt hoch, Mitglieder laden herunter, Fremde nicht', () => {
  const data = base();
  data.media = { q1: { files: { m1: { n: 1, size: 10, done: true } }, chunks: { m1: { 0: 'QUJD' } } } };
  can(db(data, SHY).write('/media/q1/files/m2', { n: 2, size: 20, done: false }));
  can(db(data, SHY).write('/media/q1/chunks/m2/0', 'QUJD'));
  cannot(db(data, LISA).write('/media/q1/chunks/m1/0', 'Rk9P'));
  cannot(db(data, LISA).write('/media/q1/files/m9', { n: 1, size: 1 }));
  can(db(data, LISA).read('/media/q1/chunks/m1'));
  cannot(db(data, EVE).read('/media/q1'));
  cannot(db(data, SHY).write('/media/q1/files/m3', { size: 1 }));
  cannot(db(data, SHY).write('/media/q1/chunks/m3/0', 12));
});

test('Private Hinweise vom Host (50:50, Spicken): nur die Person selbst liest sie', () => {
  const data = base();
  can(db(data, SHY).write('/inputs/q1/lisa/host', { key: '0_0_1', hide: [0, 3] }));
  data.inputs.q1.lisa.host = { key: '0_0_1', hide: [0, 3] };
  can(db(data, LISA).read('/inputs/q1/lisa/host'));
  cannot(db(data, TOM).read('/inputs/q1/lisa/host'));
  cannot(db(data, TOM).write('/inputs/q1/lisa/host', { key: 'x' }));
});

test('Wer bin ich: Zuteilung in der Lobby dürfen alle Mitglieder neu auslosen', () => {
  const data = base();
  can(db(data, TOM).write('/rooms/w1/assign', { lisa: 'tom', tom: 'lisa' }));
});

test('Rechte: nur die Admin-Person vergibt sie, abgeben/entziehen geht immer', () => {
  cannot(db(base(), TOM).write('/rooms/w1/rights/tom/round', true), 'sich selbst Rechte geben');
  can(db(base(), LISA).write('/rooms/w1/rights/tom/round', true));
  cannot(db(base(), LISA).write('/rooms/w1/rights/tom/fly', true), 'unbekanntes Recht');
  cannot(db(base(), LISA).write('/rooms/w1/rights/mia/round', true), 'nur für Leute im Raum');
  const r = base();
  r.rooms.w1.rights = { tom: { round: true } };
  cannot(db(r, TOM).write('/rooms/w1/rights/tom/kick', true), 'weitere Rechte nur von der Admin-Person');
  can(db(r, TOM).write('/rooms/w1/rights/tom', null), 'eigene Rechte abgeben');
  // ganzer Raum per Transaktion: Rechte bleiben unverändert -> erlaubt
  const room = JSON.parse(JSON.stringify(r.rooms.w1));
  room.phase = 'results';
  can(db(r, TOM).write('/rooms/w1', room));
  room.rights.tom.kick = true;
  cannot(db(r, TOM).write('/rooms/w1', room), 'Rechte im ganzen Raum heimlich erweitern');
});

test('Rechte: „Runden steuern“ darf in der Datenbank, was sonst nur die Admin-Person darf', () => {
  const r = base();
  r.rooms.w1.players.mia = { name: 'Mia', joinedAt: 3, color: 2 };
  r.rooms.w1.round.status.mia = { state: 'playing' };
  cannot(db(r, TOM).write('/rooms/w1/round/status/mia', { state: 'guessed', place: 1, at: 5 }));
  cannot(db(r, TOM).write('/rooms/w1/round/rid', 'r2'));
  cannot(db(r, TOM).write('/secrets/w1', null));
  r.rooms.w1.rights = { tom: { round: true } };
  can(db(r, TOM).write('/rooms/w1/round/status/mia', { state: 'guessed', place: 1, at: 5 }));
  can(db(r, TOM).write('/rooms/w1/round/rid', 'r2'));
  can(db(r, TOM).write('/secrets/w1', null));
  cannot(db(r, TOM).write('/rooms/w1', null), 'Raum schließen bleibt bei der Admin-Person');
  // Recht ohne Platz im Raum zählt nicht
  const gone = JSON.parse(JSON.stringify(r));
  delete gone.rooms.w1.players.tom;
  cannot(db(gone, TOM).write('/rooms/w1/round/rid', 'r3'));
  // Thema-Recht allein reicht nicht für Runden
  const t = base();
  t.rooms.w1.rights = { tom: { topic: true } };
  cannot(db(t, TOM).write('/rooms/w1/round/rid', 'r2'));
});

test('Themen: Felder haben feste Formen', () => {
  can(db(base(), TOM).write('/rooms/w1/catMode', 'each'));
  cannot(db(base(), TOM).write('/rooms/w1/catMode', 'bunt'));
  can(db(base(), TOM).write('/rooms/w1/cats/lisa', 'Disney-Figuren'));
  cannot(db(base(), TOM).write('/rooms/w1/cats/lisa', 'x'.repeat(81)));
  cannot(db(base(), TOM).write('/rooms/w1/cats/lisa', 5));
  can(db(base(), LISA).write('/rooms/w1/round/cats/tom', ''));
  cannot(db(base(), LISA).write('/rooms/w1/round/cats/tom', { a: 1 }));
});

test('Themenliste: alle in der Gruppe lesen, nur der Gruppen-Besitzer ändert', () => {
  const t = base();
  t.topics = { data: '{"v":1,"groups":[]}', updatedAt: 1 };
  can(db(t, TOM).read('/topics'));
  cannot(db(t, EVE).read('/topics'));
  cannot(db(t, TOM).write('/topics', { data: '{}', updatedAt: 2 }));
  cannot(db(t, TOM).write('/topics', null));
  can(db(t, SHY).write('/topics', { data: '{"v":1}', updatedAt: 2 }));
  can(db(t, SHY).write('/topics', null));
  cannot(db(t, SHY).write('/topics', { data: 'x'.repeat(200001), updatedAt: 2 }));
  cannot(db(t, SHY).write('/topics', { data: '{}', updatedAt: 2, extra: 1 }));
});

test('Wer bin ich: Bild am Zettel nur als JPEG-Daten oder https-Link, nicht zu groß', () => {
  const p = base();
  p.rooms.w1.phase = 'picking';
  const pick = (img) => db(p, LISA).write('/secrets/w1/r1/tom', { name: 'Zelda', by: 'lisa', img });
  can(pick('data:image/jpeg;base64,' + 'A'.repeat(1000)));
  can(pick('https://example.org/zelda.png'));
  cannot(pick('data:image/svg+xml;base64,AAAA'));
  cannot(pick('http://example.org/zelda.png'));
  cannot(pick('javascript:alert(1)'));
  cannot(pick('data:image/jpeg;base64,' + 'A'.repeat(200000)));
  cannot(pick('https://example.org/' + 'a'.repeat(2000)));
});

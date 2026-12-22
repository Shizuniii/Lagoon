// Unit- und Zufallstests für game.js  (cd tests && node --test unit/test-game.mjs)
import test from 'node:test';
import assert from 'node:assert/strict';
import * as G from '../../games/werbinich/logic.js';

function rngFrom(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function lobbyWith(n, now = 1000) {
  let s = null;
  for (let i = 0; i < n; i++) s = G.joinLobby(s, { uid: 'u' + i, name: 'P' + i, now: now + i });
  return s;
}

function hasUndefined(x) {
  if (x === undefined) return true;
  if (x && typeof x === 'object') return Object.values(x).some(hasUndefined);
  return false;
}

function checkInvariants(s, label) {
  if (s === null) return;
  assert.ok(!hasUndefined(s), label + ': enthält undefined');
  assert.ok(['lobby', 'picking', 'playing', 'results'].includes(s.phase), label + ': Phase');
  assert.ok(s.players && s.players[s.admin], label + ': Admin ist in der Lobby');
  if (s.phase === 'lobby') { assert.equal(s.round, undefined, label + ': keine Runde in Lobby'); return; }
  const ids = G.roundIds(s);
  assert.equal(new Set(ids).size, ids.length, label + ': Reihenfolge ohne Duplikate');
  assert.deepEqual(new Set(Object.keys(s.round.status)), new Set(ids), label + ': Status = Teilnehmende');
  if (s.phase !== 'results') ids.forEach((u) => assert.ok(s.players[u], label + ': Teilnehmer in Lobby'));
  if (s.phase === 'picking') {
    const a = s.round.assign;
    assert.deepEqual(new Set(Object.keys(a)), new Set(ids), label + ': jeder sucht aus');
    assert.deepEqual(new Set(Object.values(a)), new Set(ids), label + ': jeder bekommt einen');
    ids.forEach((u) => assert.notEqual(a[u], u, label + ': niemand für sich selbst'));
    // ein einziger Kreis
    let cur = ids[0], steps = 0;
    do { cur = a[cur]; steps++; } while (cur !== ids[0] && steps <= ids.length);
    assert.equal(steps, ids.length, label + ': ein einziger Kreis');
    Object.keys(s.round.picked || {}).forEach((u) => assert.ok(ids.includes(u), label + ': picked gültig'));
  }
  if (s.phase === 'playing') {
    const t = s.round.turn;
    assert.ok(t && ids.includes(t.uid), label + ': aktiver Spieler gültig');
    assert.equal(G.statusOf(s, t.uid), 'playing', label + ': aktiver Spieler rät noch');
    assert.ok(G.stillPlaying(s).length > 0, label + ': jemand rät noch');
  }
  const places = ids.map((u) => s.round.status[u]).filter((x) => x.state === 'guessed').map((x) => x.place).sort((a, b) => a - b);
  places.forEach((p, i) => assert.ok(p >= 1 && p <= ids.length + 10, label + ': Platz plausibel'));
}

test('Zuteilung: ein Kreis ohne Selbstzuteilung, für 2 bis 10 Personen', () => {
  for (let n = 2; n <= 10; n++) {
    for (let seed = 1; seed <= 40; seed++) {
      const s = G.startRound(lobbyWith(n), { category: 'Gaming', now: 5, rid: 'r', rng: rngFrom(seed * n) });
      checkInvariants(s, `n=${n} seed=${seed}`);
      assert.equal(s.phase, 'picking');
      assert.equal(s.round.category, 'Gaming');
      assert.equal(G.list(s.round.order).length, n);
    }
  }
});

test('Weniger als 2 Personen: Runde startet nicht', () => {
  const s = lobbyWith(1);
  assert.equal(G.startRound(s, { category: 'x', now: 1, rid: 'r' }), s);
});

test('Alle haben ausgesucht -> Raterunde beginnt automatisch', () => {
  let s = G.startRound(lobbyWith(4), { category: 'Anime', now: 10, rid: 'r', rng: rngFrom(7) });
  const ids = G.roundIds(s);
  for (const [i, u] of ids.entries()) {
    assert.equal(s.phase, 'picking');
    s = G.markPicked(s, { uid: u, now: 20 + i });
  }
  assert.equal(s.phase, 'playing');
  assert.equal(s.round.turn.uid, ids[0]);
  assert.equal(s.round.turns[ids[0]], 1);
  checkInvariants(s, 'nach Auswahl');
});

function playingState(n, seed = 3) {
  let s = G.startRound(lobbyWith(n), { category: 'C', now: 10, rid: 'r', rng: rngFrom(seed) });
  for (const u of G.roundIds(s)) s = G.markPicked(s, { uid: u, now: 20 });
  return s;
}

test('Nächster geht reihum und überspringt, wer erraten hat', () => {
  let s = playingState(4);
  const [a, b, c, d] = G.roundIds(s);
  s = G.nextTurn(s, { now: 30 });
  assert.equal(G.activeUid(s), b);
  s = G.markGuessed(s, { uid: c, now: 31 }); // c ist nicht dran
  assert.equal(G.activeUid(s), b);
  s = G.nextTurn(s, { now: 32 });
  assert.equal(G.activeUid(s), d, 'c wird übersprungen');
  s = G.nextTurn(s, { now: 33 });
  assert.equal(G.activeUid(s), a);
  assert.equal(s.round.turns[a], 2);
  checkInvariants(s, 'reihum');
});

test('Doppeltes Tippen auf Nächster schaltet nur einmal weiter', () => {
  let s = playingState(3);
  const seen = s.round.turn.count;
  const s1 = G.nextTurn(s, { now: 30, expect: seen });
  const s2 = G.nextTurn(s1, { now: 30, expect: seen });
  assert.equal(s2, s1);
});

test('Erraten während man dran ist -> nächste Person ist dran, Plätze zählen hoch', () => {
  let s = playingState(3);
  const [a, b, c] = G.roundIds(s);
  s = G.markGuessed(s, { uid: a, now: 40 });
  assert.equal(s.round.status[a].place, 1);
  assert.equal(G.activeUid(s), b);
  s = G.markGuessed(s, { uid: b, now: 41 });
  assert.equal(s.round.status[b].place, 2);
  assert.equal(G.activeUid(s), c);
  assert.equal(s.phase, 'playing', 'letzte Person darf weiterraten');
  s = G.markGuessed(s, { uid: c, now: 42 });
  assert.equal(s.phase, 'results');
  assert.deepEqual(G.standings(s).map((r) => r.uid), [a, b, c]);
});

test('Aufgeben überspringt die Person und zählt keinen Platz', () => {
  let s = playingState(3);
  const [a, b, c] = G.roundIds(s);
  s = G.giveUp(s, { uid: a, now: 40 });
  assert.equal(G.statusOf(s, a), 'gaveup');
  assert.equal(G.activeUid(s), b);
  s = G.markGuessed(s, { uid: c, now: 41 });
  assert.equal(s.round.status[c].place, 1);
  assert.ok(G.isRevealedFor(s, a));
  assert.ok(!G.isRevealedFor(s, b));
  const order = G.standings(G.endRound(s, { now: 50 })).map((r) => r.state);
  assert.deepEqual(order, ['guessed', 'playing', 'gaveup']);
});

test('Zurück geht zur vorherigen ratenden Person', () => {
  let s = playingState(3);
  const [a, b] = G.roundIds(s);
  s = G.nextTurn(s, { now: 30 });
  assert.equal(G.activeUid(s), b);
  s = G.prevTurn(s, { now: 31 });
  assert.equal(G.activeUid(s), a);
  assert.equal(s.round.turns[b], 0);
  assert.equal(s.round.turns[a], 1);
});

test('Jemand verlässt die Auswahlphase -> Kreis wird neu geschlossen', () => {
  let s = G.startRound(lobbyWith(4), { category: 'C', now: 10, rid: 'r', rng: rngFrom(11) });
  const ids = G.roundIds(s);
  const leaver = ids[1];
  const chooser = G.chooserOf(s, leaver);
  const target = G.targetOf(s, leaver);
  s = G.markPicked(s, { uid: chooser, now: 11 });
  s = G.leaveLobby(s, { uid: leaver, now: 12 });
  checkInvariants(s, 'nach Verlassen');
  assert.equal(G.targetOf(s, chooser), target);
  assert.ok(G.waitingForPick(s).includes(chooser), 'muss neu aussuchen');
});

test('Bei nur noch einer Person geht es zurück in die Lobby', () => {
  let s = G.startRound(lobbyWith(2), { category: 'C', now: 10, rid: 'r', rng: rngFrom(2) });
  s = G.leaveLobby(s, { uid: G.roundIds(s)[0], now: 11 });
  assert.equal(s.phase, 'lobby');
  checkInvariants(s, 'zurück');
});

test('Aktive Person wird entfernt -> nächste ist dran', () => {
  let s = playingState(4);
  const [a, b] = G.roundIds(s);
  s = G.leaveLobby(s, { uid: a, now: 50 });
  assert.equal(G.activeUid(s), b);
  checkInvariants(s, 'entfernt');
});

test('Admin geht -> Admin wechselt (bevorzugt online), letzte Person schließt die Lobby', () => {
  let s = lobbyWith(3);
  s = G.leaveLobby(s, { uid: 'u0', now: 9, online: { u2: true } });
  assert.equal(s.admin, 'u2');
  s = G.leaveLobby(s, { uid: 'u2', now: 9 });
  assert.equal(s.admin, 'u1');
  assert.equal(G.leaveLobby(s, { uid: 'u1', now: 9 }), null);
});

test('Wer mitten in der Runde kommt, schaut zu und ist nächste Runde dabei', () => {
  let s = playingState(3);
  s = G.joinLobby(s, { uid: 'late', name: 'Spät', now: 99 });
  assert.ok(!G.isInRound(s, 'late'));
  s = G.backToLobby(G.endRound(s, { now: 100 }));
  s = G.startRound(s, { category: 'Neu', now: 101, rid: 'r2', rng: rngFrom(5) });
  assert.ok(G.isInRound(s, 'late'));
  assert.equal(s.roundNo, 2);
});

test('Namen bleiben im Ergebnis, auch wenn jemand nach der Runde geht', () => {
  let s = playingState(3);
  const [a] = G.roundIds(s);
  s = G.endRound(s, { now: 60 });
  s = G.leaveLobby(s, { uid: a, now: 61 });
  assert.equal(G.playerName(s, a), 'P' + a.slice(1));
  assert.equal(G.standings(s).length, 3);
});

test('Zufällige Spielverläufe halten alle Regeln ein', () => {
  const actions = ['pick', 'next', 'prev', 'guess', 'giveup', 'leave', 'join', 'end', 'lobby', 'start', 'admin'];
  for (let seed = 1; seed <= 400; seed++) {
    const rng = rngFrom(seed);
    const pickOne = (arr) => arr[Math.floor(rng() * arr.length)];
    let s = lobbyWith(2 + Math.floor(rng() * 6));
    let extra = 0, now = 2000;
    for (let step = 0; step < 60; step++) {
      now += 1;
      if (s === null) s = G.joinLobby(null, { uid: 'z' + seed, name: 'Neu', now });
      const act = pickOne(actions);
      const ids = G.playerIds(s);
      const rids = G.roundIds(s);
      const label = `seed ${seed} step ${step} ${act}`;
      switch (act) {
        case 'start': s = G.startRound(s, { category: 'K', now, rid: 'r' + step, rng }); break;
        case 'pick': if (rids.length) s = G.markPicked(s, { uid: pickOne(rids), now }); break;
        case 'next': s = G.nextTurn(s, { now, expect: s.round && s.round.turn ? s.round.turn.count : null }); break;
        case 'prev': s = G.prevTurn(s, { now }); break;
        case 'guess': if (rids.length) s = G.markGuessed(s, { uid: pickOne(rids), now }); break;
        case 'giveup': if (rids.length) s = G.giveUp(s, { uid: pickOne(rids), now }); break;
        case 'leave': s = G.leaveLobby(s, { uid: pickOne(ids), now, online: {} }); break;
        case 'join': s = G.joinLobby(s, { uid: 'x' + extra++, name: 'X', now }); break;
        case 'end': s = G.endRound(s, { now }); break;
        case 'lobby': if (s.phase === 'results') s = G.backToLobby(s); break;
        case 'admin': s = G.setAdmin(s, { uid: pickOne(ids) }); break;
      }
      checkInvariants(s, label);
    }
  }
});

// ---------- Zuteilung in der Lobby ----------

const fits = (s) => G.assignFits(s.assign, G.playerIds(s));

test('Zuteilung: steht schon in der Lobby fest und passt zu allen', () => {
  const s = lobbyWith(5);
  assert.ok(fits(s), 'jede Person sucht für genau eine andere aus');
  for (const [a, b] of Object.entries(s.assign)) assert.notEqual(a, b, 'niemand für sich selbst');
});

test('Zuteilung: Runde nutzt genau die gezeigte Zuteilung', () => {
  const s = lobbyWith(4);
  const r = G.startRound(s, { category: 'Tiere', now: 5000, rid: 'r1', rng: rngFrom(3) });
  assert.deepEqual(r.round.assign, s.assign);
});

test('Zuteilung: neu auslosen gibt eine gültige Zuteilung', () => {
  let s = lobbyWith(6);
  const rng = rngFrom(11);
  for (let i = 0; i < 50; i++) {
    s = G.rerollAssign(s, { rng });
    assert.ok(fits(s));
  }
});

function playRound(s, rng) {
  s = G.startRound(s, { category: 'X', now: 5000, rid: 'r' + Math.floor(rng() * 1e6), rng });
  for (const u of G.roundIds(s)) s = G.markPicked(s, { uid: u, now: 6000 });
  return G.endRound(s, { now: 7000 });
}

test('Zuteilung behalten: bleibt über Runden gleich', () => {
  const rng = rngFrom(5);
  let s = G.setReroll(lobbyWith(5), { on: false });
  const first = s.assign;
  for (let i = 0; i < 4; i++) {
    s = G.backToLobby(playRound(s, rng), { rng });
    assert.deepEqual(s.assign, first);
  }
});

test('Jede Runde neu: nach der Runde gibt es eine andere Zuteilung', () => {
  const rng = rngFrom(9);
  let s = lobbyWith(5);
  for (let i = 0; i < 6; i++) {
    const before = s.assign;
    s = G.backToLobby(playRound(s, rng), { rng });
    assert.ok(fits(s));
    assert.notDeepEqual(s.assign, before);
  }
});

test('Abgebrochene Auswahl behält die Zuteilung', () => {
  const s = lobbyWith(4);
  const picking = G.startRound(s, { category: 'X', now: 5000, rid: 'r1', rng: rngFrom(1) });
  const back = G.endRound(picking, { now: 6000 });
  assert.deepEqual(back.assign, s.assign);
});

test('Zuteilung behalten: wer geht oder kommt, verändert nur die nötigen Paare', () => {
  const rng = rngFrom(21);
  let s = G.setReroll(lobbyWith(5), { on: false });
  const before = { ...s.assign };
  const leaver = 'u2';
  const chooser = Object.keys(before).find((c) => before[c] === leaver);
  s = G.leaveLobby(s, { uid: leaver, now: 9000, rng });
  assert.ok(fits(s));
  for (const [a, b] of Object.entries(before)) {
    if (a === leaver || a === chooser) continue;
    assert.equal(s.assign[a], b, `${a} sucht weiter für ${b} aus`);
  }
  assert.equal(s.assign[chooser], before[leaver], 'wer für die gegangene Person ausgesucht hätte, übernimmt deren Ziel');
  const kept = { ...s.assign };
  s = G.joinLobby(s, { uid: 'neu', name: 'Neu', now: 9500, rng });
  assert.ok(fits(s));
  const changed = Object.keys(kept).filter((a) => s.assign[a] !== kept[a]);
  assert.equal(changed.length, 1, 'beim Dazukommen ändert sich nur ein Paar');
});

test('Zuteilung mit zwei Leuten: A sucht für B, B für A', () => {
  const s = lobbyWith(2);
  assert.deepEqual(s.assign, { u0: 'u1', u1: 'u0' });
});

// ---------- Themen pro Person, Rechte ----------

test('Themen pro Person: Text, gewürfelt und freie Wahl landen in der Runde', () => {
  let s = lobbyWith(3);
  s = G.setCatMode(s, { mode: 'each' });
  s = G.setPersonCat(s, { uid: 'u0', value: 'Disney-Figuren' });
  s = G.setPersonCat(s, { uid: 'u1', value: G.CAT_FREE });
  assert.equal(G.personCat(s, 'u2'), G.CAT_ROLL, 'ohne Eintrag: Zufall');
  s = G.startRound(s, { cats: { u0: 'Disney-Figuren', u1: G.CAT_FREE, u2: 'Anime-Figuren' }, now: 5, rid: 'r1', rng: rngFrom(1) });
  assert.equal(G.topicOf(s, 'u0'), 'Disney-Figuren');
  assert.equal(G.topicOf(s, 'u1'), '', 'freie Wahl = leer');
  assert.equal(G.topicOf(s, 'u2'), 'Anime-Figuren');
  assert.ok(G.eachTopics(s));
  checkInvariants(s, 'each');
});

test('Thema für alle bleibt wie bisher; Einstellungen während der Runde gelten erst ab der nächsten', () => {
  let s = lobbyWith(3);
  s = G.setCategory(s, { category: 'Gaming' });
  s = G.startRound(s, { now: 5, rid: 'r1', rng: rngFrom(2) });
  assert.equal(G.topicOf(s, 'u1'), 'Gaming');
  assert.ok(!G.eachTopics(s));
  // mitten in der Runde umstellen
  s = G.setCategory(s, { category: 'Royals' });
  s = G.setCatMode(s, { mode: 'each' });
  s = G.setPersonCat(s, { uid: 'u1', value: 'Pixar-Figuren' });
  assert.equal(G.topicOf(s, 'u1'), 'Gaming', 'laufende Runde unverändert');
  s = G.backToLobby(s);
  s = G.startRound(s, { now: 9, rid: 'r2', rng: rngFrom(3) });
  assert.equal(G.topicOf(s, 'u1'), 'Pixar-Figuren', 'nächste Runde mit neuem Thema');
  assert.equal(G.topicOf(s, 'u0'), '', 'ohne gewürfeltes Thema: freie Wahl statt Platzhalter');
});

test('Leeres Thema pro Person heißt wieder Zufall; Gehen räumt Thema und Rechte weg', () => {
  let s = lobbyWith(3);
  s = G.setPersonCat(s, { uid: 'u1', value: 'X' });
  s = G.setPersonCat(s, { uid: 'u1', value: '   ' });
  assert.equal(G.personCat(s, 'u1'), G.CAT_ROLL);
  s = G.setPersonCat(s, { uid: 'u2', value: 'Y' });
  s = G.setRight(s, { uid: 'u2', right: 'round', on: true });
  s = G.leaveLobby(s, { uid: 'u2', now: 7 });
  assert.equal(s.cats && s.cats.u2, undefined);
  assert.equal(s.rights && s.rights.u2, undefined);
  assert.equal(G.setPersonCat(s, { uid: 'nobody', value: 'Z' }), s, 'nur für Leute im Raum');
});

test('Rechte: Admin darf alles, andere nur Vergebenes; Admin selbst bekommt keine Extra-Einträge', () => {
  let s = lobbyWith(3);
  assert.ok(G.can(s, 'u0', 'kick') && G.can(s, 'u0', 'round'));
  assert.ok(!G.can(s, 'u1', 'round'));
  s = G.setRight(s, { uid: 'u1', right: 'round', on: true });
  s = G.setRight(s, { uid: 'u1', right: 'topic', on: true });
  assert.ok(G.can(s, 'u1', 'round') && G.can(s, 'u1', 'topic') && !G.can(s, 'u1', 'kick'));
  assert.deepEqual(G.rightsOf(s, 'u1'), ['round', 'topic']);
  assert.equal(G.setRight(s, { uid: 'u0', right: 'kick', on: true }), s, 'Admin braucht keine Rechte');
  assert.equal(G.setRight(s, { uid: 'u1', right: 'fly', on: true }), s, 'unbekanntes Recht');
  s = G.setRight(s, { uid: 'u1', right: 'round', on: false });
  s = G.setRight(s, { uid: 'u1', right: 'topic', on: false });
  assert.equal(s.rights.u1, undefined, 'ohne Rechte kein leerer Eintrag');
  s = G.setRight(s, { uid: 'u2', right: 'kick', on: true });
  s = G.setAdmin(s, { uid: 'u2' });
  assert.equal(s.rights.u2, undefined, 'neue Admin-Person: Eintrag weg');
  assert.ok(!G.can(s, 'ghost', 'round'), 'wer nicht im Raum ist, darf nichts');
});

// Unit-Tests für Teams, Schätz-Wertungen, versteckte Joker, Duelle, Endspurt und Könige
// (cd tests && node --test unit/test-quiz2.mjs)
import test from 'node:test';
import assert from 'node:assert/strict';
import * as Q from '../../games/quiz/logic.js';

const quiz = {
  boards: [
    {
      title: 'Eins',
      categories: [
        { name: 'Wissen', questions: [
          { value: 100, question: 'Hauptstadt von Frankreich?', answer: 'Paris' },
          { value: 200, question: 'Farbe des Himmels?', answer: 'Blau' },
          { value: 300, question: 'Wie viele Beine hat eine Spinne?', type: 'estimate', number: 8 },
        ] },
        { name: 'Mehr', questions: [
          { value: 100, question: 'Erstes Pokémon?', answer: 'Bisasam' },
          { value: 200, question: 'Größter Planet?', answer: 'Jupiter' },
          { value: 300, question: 'Höchster Berg?', answer: 'Mount Everest' },
        ] },
      ],
    },
  ],
};
const players = { a: { name: 'A', joinedAt: 1 }, b: { name: 'B', joinedAt: 2 }, c: { name: 'C', joinedAt: 3 }, d: { name: 'D', joinedAt: 4 } };
const q = (c, r, extra = {}) => ({ ...quiz.boards[0].categories[c].questions[r], ...extra });

function started(rules = {}, who = players) {
  let st = Q.newGame(quiz);
  st = Q.syncPlayers(st, who);
  Object.entries(rules).forEach(([k, v]) => (st = Q.setRule(st, k, v)));
  return Q.startGame(st, { now: 0, shuffle: false });
}
const withTeams = (st, groups, extra = {}) => ({ ...st, teams: { list: groups.map((m, i) => ({ id: `t${i + 1}`, members: m })), keep: true, size: 2, fixed: false, ...extra } });
const answerAll = (st, map) => {
  const k = st.q.key;
  const inputs = {};
  Object.entries(map).forEach(([u, a]) => {
    inputs[u] = { answer: { key: k, attempt: st.q.attempt, ...a } };
    st = Q.receiveAnswer(st, u, inputs[u].answer);
  });
  st = Q.toReview(st);
  return Q.fillAnswers(st, inputs);
};
const judgeProposal = (st, question) => {
  const prop = Q.proposal(st, question);
  return Q.judge(st, Object.fromEntries(prop.map((p) => [p.uid, p.ok])), { now: 99, shares: Object.fromEntries(prop.filter((p) => p.share != null).map((p) => [p.uid, p.share])) });
};

// ---------- Schätzfragen ----------

test('Schätzung „Rangliste“: je näher, desto mehr – alle bekommen etwas', () => {
  const question = q(0, 2, { mode: 'all', scoring: 'rank' });
  let st = Q.reveal(started(), { b: 0, c: 0, r: 2, question, now: 10 });
  st = answerAll(st, { a: { num: 8 }, b: { num: 10 }, c: { num: 20 }, d: { num: 4 } });
  const prop = Object.fromEntries(Q.proposal(st, question).map((p) => [p.uid, p]));
  // Abstände: a 0, b 2, d 4, c 12 → Anteile 4/4, 3/4, 2/4, 1/4
  assert.equal(prop.a.delta, 300);
  assert.equal(prop.b.delta, 225);
  assert.equal(prop.d.delta, 150);
  assert.equal(prop.c.delta, 75);
  st = judgeProposal(st, question);
  assert.deepEqual(st.scores, { a: 300, b: 225, c: 75, d: 150 });
});

test('Schätzung „Stufen“: 10/20/30 % daneben gibt gestufte Punkte, darüber nichts', () => {
  const tiers = { mode: 'pct', steps: [{ d: 10, p: 100 }, { d: 20, p: 60 }, { d: 30, p: 30 }] };
  const question = { value: 100, question: 'Zahl?', type: 'estimate', number: 100, mode: 'all', scoring: 'tiers', tiers };
  let st = Q.reveal(started(), { b: 0, c: 0, r: 2, question, now: 10 });
  assert.ok(st.q.est.tiers, 'Stufen sind öffentlich');
  st = answerAll(st, { a: { num: 105 }, b: { num: 85 }, c: { num: 125 }, d: { num: 150 } });
  const prop = Object.fromEntries(Q.proposal(st, question).map((p) => [p.uid, [p.ok, p.delta]]));
  assert.deepEqual(prop, { a: [true, 300], b: [true, 180], c: [true, 90], d: [false, 0] });
  assert.match(Q.tiersText(Q.normalizeTiers(tiers), ''), /10/);
});

// ---------- Teams ----------

test('Teams auslosen: gleich groß, behalten oder neu gelost', () => {
  let st = started();
  st = Q.rollTeams(st, { size: 2, rng: () => 0.3 });
  const t = Q.teamsOf(st);
  assert.equal(t.list.length, 2);
  assert.deepEqual(t.list.map((x) => x.members.length), [2, 2]);
  assert.deepEqual([...t.list.flatMap((x) => x.members)].sort(), ['a', 'b', 'c', 'd']);
  assert.equal(Q.ensureTeams(st), st, 'behalten: gleiche Teams');
  st = Q.setTeamOption(st, 'keep', false);
  let changed = false;
  for (let i = 0; i < 10 && !changed; i++) changed = Q.ensureTeams(st) !== st;
  assert.ok(changed, 'nicht behalten: wird neu gelost');
  // 5 Leute, Größe 2 → 2 Teams (3 + 2)
  const five = { ...players, e: { name: 'E', joinedAt: 5 } };
  const s5 = Q.rollTeams(started({}, five), { size: 2 });
  assert.deepEqual(Q.teamsOf(s5).list.map((x) => x.members.length).sort(), [2, 3]);
});

test('Host schiebt um, tauscht, Neue kommen ins kleinste Team, Gegangene fliegen raus', () => {
  let st = withTeams(started(), [['a', 'b'], ['c', 'd']]);
  st = Q.moveToTeam(st, 'a', 't2');
  assert.deepEqual(Q.teamsOf(st).list.map((x) => x.members), [['b'], ['c', 'd', 'a']]);
  st = Q.swapTeams(st, 'b', 'c');
  assert.deepEqual(Q.teamsOf(st).list.map((x) => x.members), [['c'], ['b', 'd', 'a']]);
  st = Q.syncPlayers(st, { ...players, e: { name: 'E', joinedAt: 5 } });
  assert.deepEqual(Q.teamOf(st, 'e').id, 't1');
  const { d, ...rest } = players;
  st = Q.syncPlayers(st, { ...rest, e: { name: 'E', joinedAt: 5 } });
  assert.ok(!Q.teamsOf(st).list.some((x) => x.members.includes('d')));
  st = Q.moveToTeam(st, 'a', 'new');
  assert.equal(Q.teamsOf(st).list.length, 3);
});

test('Team-Frage „alle richtig“: nur wenn alle im Team stimmen – jedes Mitglied bekommt die vollen Punkte', () => {
  const question = q(0, 0, { team: 'all' });
  let st = Q.reveal(withTeams(started(), [['a', 'b'], ['c', 'd']]), { b: 0, c: 0, r: 0, question, now: 10 });
  assert.equal(st.q.mode, 'all');
  assert.equal(st.q.team, 'all');
  st = answerAll(st, { a: { text: 'Paris' }, b: { text: 'paris' }, c: { text: 'Paris' }, d: { text: 'Rom' } });
  st = judgeProposal(st, question);
  assert.deepEqual(st.scores, { a: 100, b: 100, c: 0, d: 0 });
});

test('Team-Frage: Regel „Punkte im Team teilen“ halbiert bei zwei Leuten', () => {
  const question = q(0, 1, { team: 'all' });
  let st = Q.reveal(withTeams(started({ teamSplit: true }), [['a', 'b'], ['c', 'd']]), { b: 0, c: 0, r: 1, question, now: 10 });
  st = answerAll(st, { a: { text: 'Blau' }, b: { text: 'blau' }, c: { text: 'Rot' }, d: { text: 'Blau' } });
  st = judgeProposal(st, question);
  assert.deepEqual(st.scores, { a: 100, b: 100, c: 0, d: 0 });
});

test('Team-Frage „nach Anzahl“: halbes Team richtig = halbe Punkte für alle im Team', () => {
  const question = q(0, 1, { team: 'count' });
  let st = Q.reveal(withTeams(started(), [['a', 'b'], ['c', 'd']]), { b: 0, c: 0, r: 1, question, now: 10 });
  st = answerAll(st, { a: { text: 'Blau' }, b: { text: 'Grün' }, c: { text: 'Blau' }, d: { text: 'Blau' } });
  st = judgeProposal(st, question);
  assert.deepEqual(st.scores, { a: 100, b: 100, c: 200, d: 200 });
});

test('Team-Frage „gleiche Antwort“: zählt, wenn alle im Team dasselbe schreiben', () => {
  const question = { value: 100, question: 'Lieblings-Pokémon?', team: 'same' };
  let st = Q.reveal(withTeams(started(), [['a', 'b'], ['c', 'd']]), { b: 0, c: 0, r: 0, question, now: 10 });
  st = answerAll(st, { a: { text: 'Glurak' }, b: { text: 'glurak' }, c: { text: 'Pikachu' }, d: { text: 'Evoli' } });
  const prop = Object.fromEntries(Q.proposal(st, question).map((p) => [p.uid, p.ok]));
  assert.deepEqual(prop, { a: true, b: true, c: false, d: false });
  st = judgeProposal(st, question);
  assert.deepEqual(st.scores, { a: 100, b: 100, c: 0, d: 0 });
});

test('Buzzer-Staffel (2er-Team): Wer buzzert, antwortet nicht – das andere Mitglied', () => {
  const question = q(1, 0, { team: 'relay' });
  let st = Q.reveal(withTeams(started(), [['a', 'b'], ['c', 'd']]), { b: 0, c: 1, r: 0, question, now: 10 });
  assert.equal(st.q.mode, 'buzzer');
  st = Q.resolveBuzz(st, [{ uid: 'a', id: st.q.buzz.id, reaction: 200 }], { now: 3000 });
  assert.equal(st.q.stage, 'answer');
  assert.equal(st.q.answering, 'b');
  assert.equal(st.q.relay.presser, 'a');
  // falsch → ganzes Team raus, Buzzer für das andere Team
  st = Q.judge(st, { b: false }, { now: 4000 });
  assert.equal(st.q.stage, 'buzz');
  assert.deepEqual(Q.eligibleForBuzz(st).sort(), ['c', 'd']);
  st = Q.resolveBuzz(st, [{ uid: 'd', id: st.q.buzz.id, reaction: 200 }], { now: 9000 });
  assert.equal(st.q.answering, 'c');
  st = Q.judge(st, { c: true }, { now: 9500 });
  assert.equal(st.q.stage, 'closed');
  assert.deepEqual(st.scores, { a: 0, b: 0, c: 100, d: 100 });
  assert.equal(st.q.winner, 'c');
});

test('Buzzer-Staffel (3er-Team): Die buzzernde Person wählt; sonst nach Ablauf zufällig', () => {
  const question = q(1, 0, { team: 'relay' });
  let st = Q.reveal(withTeams(started(), [['a', 'b', 'c'], ['d']]), { b: 0, c: 1, r: 0, question, now: 10 });
  st = Q.resolveBuzz(st, [{ uid: 'a', id: st.q.buzz.id, reaction: 200 }], { now: 3000 });
  assert.equal(st.q.stage, 'relay');
  assert.deepEqual(st.q.relay.options, ['b', 'c']);
  assert.equal(Q.useJoker(st, 'b', { id: 'x1', type: 'relay', target: 'c', key: st.q.key }, { now: 3100 }).q.stage, 'relay', 'nur wer gebuzzert hat, wählt');
  const picked = Q.useJoker(st, 'a', { id: 'x2', type: 'relay', target: 'c', key: st.q.key }, { now: 3100 });
  assert.equal(picked.q.stage, 'answer');
  assert.equal(picked.q.answering, 'c');
  const auto = Q.timeout(st, { now: 3000 + Q.RELAY_MS + 1, rng: () => 0.9 });
  assert.equal(auto.q.answering, 'c');
  assert.equal(Q.judge(st, { a: true }, { now: 3500 }), st, 'während der Wahl keine Wertung');
});

test('Feste Teams: Einzelpunkte gehören dem Team, Teamstand ist die Summe; Auflösen gleich verteilt', () => {
  let st = started();
  st = { ...st, scores: { a: 100, b: 300, c: 0, d: 0 } };
  st = withTeams(st, [['a', 'b'], ['c', 'd']]);
  st = Q.setFixedTeams(st, true);
  assert.equal(Q.teamsOf(st).fixed, true);
  assert.deepEqual(Q.teamStandings(st).map((t) => [t.id, t.score]), [['t1', 400], ['t2', 0]]);
  // Einzelfrage: c richtig → Team 2 bekommt 200, aufgeteilt
  let s = Q.reveal(st, { b: 0, c: 0, r: 1, question: q(0, 1), now: 10 });
  s = Q.judge(s, { [s.q.answering]: true }, { now: 20 });
  const who = s.q.results[0].uid;
  const team = Q.teamOf(s, who);
  assert.equal(team.members.reduce((a, u) => a + s.scores[u], 0) - team.members.reduce((a, u) => a + st.scores[u], 0), 200);
  // Auflösen: gleich verteilt
  const even = Q.setFixedTeams(st, false, { split: 'even' });
  assert.deepEqual(even.scores, { a: 200, b: 200, c: 0, d: 0 });
  assert.equal(Q.teamsOf(even).fixed, false);
  const kept = Q.setFixedTeams(st, false, { split: 'earned' });
  assert.deepEqual(kept.scores, st.scores);
  assert.deepEqual(Q.splitEven(7, 3), [3, 2, 2]);
  assert.deepEqual(Q.splitEven(-5, 2), [-3, -2]);
});

test('Board als Teamspiel: Teams werden beim ersten Feld fest', () => {
  let st = Q.reveal(started(), { b: 0, c: 0, r: 0, question: { ...q(0, 0), fixTeams: true }, now: 10 });
  assert.equal(Q.teamsOf(st).fixed, true);
  assert.equal(Q.teamsOf(st).list.length, 2);
});

// ---------- Versteckte Joker ----------

test('Versteckter Joker: wer richtig liegt, bekommt ihn – sonst ist er weg', () => {
  let st = Q.reveal(started(), { b: 0, c: 0, r: 0, question: q(0, 0), now: 10 });
  st = Q.judge(st, { a: true }, { now: 20 });
  st = Q.awardPrize(st, 'double');
  assert.deepEqual(st.q.prize, { type: 'double', to: ['a'] });
  assert.equal(Q.jokersLeft(st, 'a').double, 1);
  assert.equal(Q.awardPrize(st, 'double'), st, 'nur einmal');
  let s2 = Q.reveal(started(), { b: 0, c: 0, r: 0, question: q(0, 0), now: 10 });
  s2 = Q.skipQuestion(s2, { now: 20 });
  s2 = Q.awardPrize(s2, 'duel');
  assert.deepEqual(s2.q.prize, { type: 'duel', to: [] });
  let s3 = Q.reveal(started(), { b: 0, c: 0, r: 0, question: q(0, 0), now: 10 });
  s3 = Q.judge(s3, { a: true }, { now: 20 });
  s3 = Q.awardPrize(s3, 'duel');
  assert.equal(Q.duelsLeft(s3, 'a'), 1);
  assert.match(Q.prizeName('duel'), /Duell/);
});

// ---------- Duelle ----------

function duelReady() {
  let st = started();
  st = { ...st, scores: { a: 500, b: 300, c: 100, d: 0 } };
  st = Q.giveDuel(st, 'a', 1);
  return Q.endGame(st, { now: 1000 });
}

test('Spielende mit Duell-Joker: erst die Duelle, Einsatz höchstens die eigenen Punkte', () => {
  let st = duelReady();
  assert.equal(st.phase, 'duel');
  assert.deepEqual(Q.duelHolders(st), ['a']);
  assert.match(Q.challengeBlocked(st, 'a', 'b', 600), /höchstens 500/);
  assert.match(Q.challengeBlocked(st, 'b', 'a', 10), /keinen Duell-Joker/);
  const rej = Q.useJoker(st, 'a', { id: 'd1', type: 'duel', target: 'b', stake: 900 }, { now: 1100 });
  assert.ok(!rej.duel);
  assert.ok(rej.jrej.a.why);
  st = Q.useJoker(st, 'a', { id: 'd2', type: 'duel', target: 'b', stake: 200 }, { now: 1100 });
  assert.deepEqual([st.duel.a, st.duel.b, st.duel.stake, st.duel.stage], ['a', 'b', 200, 'setup']);
  assert.equal(Q.duelsLeft(st, 'a'), 0);
  assert.equal(Q.cancelDuel(st).duelJ.a, 1, 'Abbrechen gibt den Joker zurück');
});

test('Aufzählungsduell: abwechselnd, Host deckt auf, Timer pausieren/verlängern, Zeit um', () => {
  let st = Q.useJoker(duelReady(), 'a', { id: 'd3', type: 'duel', target: 'b', stake: 200 }, { now: 1100 });
  st = Q.startDuelList(st, { item: 0, title: 'Starter-Pokémon', total: 3, seconds: 10, first: 'b', now: 2000 });
  assert.equal(st.duel.list.turn, 'b');
  assert.deepEqual([st.duel.list.waiting, st.duel.list.deadline], [true, null], 'erst lesen, die Zeit läuft noch nicht');
  assert.equal(Q.duelTimeUp(st, { now: 99999 }), st);
  st = Q.duelGo(st, { now: 0, countdown: 2 }); // Countdown 2 s, dann 10 s für b
  assert.deepEqual([st.duel.list.waiting, st.duel.list.startAt, st.duel.list.deadline], [false, 2000, 12000]);
  assert.equal(Q.duelGo(st, { now: 1 }), st, 'nur einmal');
  st = Q.revealDuelItem(st, { i: 1, text: 'Glumanda', now: 5000 });
  assert.equal(st.duel.list.turn, 'a');
  assert.equal(st.duel.list.deadline, 15000);
  assert.equal(Q.revealDuelItem(st, { i: 1, text: 'Glumanda', now: 5100 }), st, 'doppelt geht nicht');
  st = Q.duelControl(st, { op: 'pause', now: 7000 });
  assert.equal(st.duel.list.deadline, null);
  assert.equal(st.duel.list.paused, 8000);
  st = Q.duelControl(st, { op: 'add', seconds: 5, now: 8000 });
  assert.equal(st.duel.list.paused, 13000);
  st = Q.duelControl(st, { op: 'resume', now: 9000 });
  assert.equal(st.duel.list.deadline, 22000);
  st = Q.duelControl(st, { op: 'add', seconds: -5, now: 9000 });
  assert.equal(st.duel.list.deadline, 17000);
  assert.equal(Q.duelTimeUp(st, { now: 16000 }), st);
  st = Q.duelTimeUp(st, { now: 17001 });
  assert.equal(st.duel.stage, 'timeup');
  assert.equal(st.duel.loser, 'a');
  // Host gibt doch noch Zeit
  const more = Q.duelControl(st, { op: 'add', seconds: 5, now: 17500 });
  assert.equal(more.duel.stage, 'list');
  // Neue Liste, wenn eine leer ist
  const next = Q.startDuelList(more, { item: 1, title: 'Hauptstädte', total: 5, seconds: 8, now: 18000 });
  assert.equal(next.duel.list.title, 'Hauptstädte');
  assert.deepEqual(next.duel.list.shown, []);
  st = Q.finishDuel(st, { winner: 'b', now: 18000 });
  assert.deepEqual([st.scores.a, st.scores.b], [300, 500]);
  st = Q.closeDuel(st);
  assert.equal(st.duel, null);
  assert.equal(st.duelLog.length, 1);
  st = Q.finishDuels(st, { now: 20000 });
  assert.equal(st.phase, 'end');
});

test('Duell mit normaler Frage: keine Lösung im Spielstand, Verlierer geht nicht unter 0', () => {
  let st = duelReady();
  st = Q.challenge(st, 'a', { target: 'd', stake: 100, now: 1100, byHost: true });
  st = Q.startDuelQuestion(st, { item: 0, question: { type: 'text', question: 'Hauptstadt von Italien?', answer: 'Rom' }, now: 1200 });
  assert.equal(st.duel.stage, 'question');
  assert.ok(!JSON.stringify(st.duel).includes('Rom'));
  st = Q.duelReveal(st, { answers: {}, solution: 'Rom' });
  assert.equal(st.duel.solution, 'Rom');
  st = Q.finishDuel(st, { winner: 'a', now: 1300 });
  assert.deepEqual([st.scores.a, st.scores.d], [500, 0], 'D hat nichts – A kann nichts abnehmen');
  assert.equal(st.duel.lost, 0);
  // B (300) verliert 200 an A
  let s2 = Q.challenge(duelReady(), 'a', { target: 'b', stake: 200, now: 1100, byHost: true });
  s2 = Q.finishDuel(s2, { winner: 'a', now: 1300 });
  assert.deepEqual([s2.scores.a, s2.scores.b], [700, 100]);
  // Auch mit „Minuspunkte erlaubt“ geht ein Duell nie ins Minus
  let s3 = Q.challenge({ ...duelReady(), rules: { ...duelReady().rules, negative: true } }, 'a', { target: 'd', stake: 100, now: 1100, byHost: true });
  s3 = Q.finishDuel(s3, { winner: 'a', now: 1300 });
  assert.deepEqual([s3.scores.a, s3.scores.d], [500, 0]);
  let s4 = Q.challenge({ ...duelReady(), rules: { ...duelReady().rules, negative: true } }, 'a', { target: 'd', stake: 100, now: 1100, byHost: true });
  s4 = { ...s4, scores: { ...s4.scores, d: -80 } };
  s4 = Q.finishDuel(s4, { winner: 'a', now: 1300 });
  assert.deepEqual([s4.scores.a, s4.scores.d], [500, -80], 'Wer schon im Minus ist, verliert nichts und bekommt nichts geschenkt');
});

test('Duell: Zug wechseln hält die Pause, Aufdecken nach „Zeit um“ geht weiter', () => {
  let st = Q.challenge(duelReady(), 'a', { target: 'b', stake: 100, now: 1100, byHost: true });
  st = Q.startDuelList(st, { item: 0, title: 'Farben', total: 4, seconds: 10, now: 2000 });
  st = Q.duelGo(st, { now: 2000, countdown: 0 });
  st = Q.duelControl(st, { op: 'pause', now: 3000 });
  st = Q.duelControl(st, { op: 'turn', uid: 'b', now: 4000 });
  assert.deepEqual([st.duel.list.turn, st.duel.list.deadline, st.duel.list.paused], ['b', null, 10000]);
  st = Q.duelControl(st, { op: 'resume', now: 5000 });
  st = Q.duelTimeUp(st, { now: 15001 });
  assert.equal(st.duel.stage, 'timeup');
  st = Q.revealDuelItem(st, { i: 2, text: 'Rot', now: 15500 });
  assert.equal(st.duel.stage, 'list');
  assert.equal(st.duel.list.turn, 'a');
  assert.equal(st.duel.loser, null);
});

test('Feste Teams: Joker und König nur für die Person, die selbst richtig lag', () => {
  let st = withTeams(started({ kingBonus: 100 }), [['a', 'b'], ['c', 'd']]);
  st = Q.setFixedTeams(st, true);
  st = Q.reveal(st, { b: 0, c: 0, r: 0, question: q(0, 0, { mode: 'buzzer' }), now: 10 });
  st = Q.resolveBuzz(st, [{ uid: 'a', id: st.q.buzz.id, reaction: 200 }], { now: 3000 });
  st = Q.judge(st, { a: true }, { now: 3500 });
  assert.deepEqual([st.scores.a, st.scores.b], [50, 50]);
  assert.equal(st.q.winner, 'a');
  st = Q.awardPrize(st, 'shield');
  assert.deepEqual(st.q.prize.to, ['a']);
  assert.deepEqual(st.used[st.q.tile].ok, ['a']);
});

test('Schätzung Rangliste zählt beim König nur für Platz 1', () => {
  const question = q(0, 2, { mode: 'all', scoring: 'rank' });
  let st = Q.reveal(started(), { b: 0, c: 0, r: 2, question, now: 10 });
  st = answerAll(st, { a: { num: 8 }, b: { num: 10 }, c: { num: 20 }, d: { num: 4 } });
  st = judgeProposal(st, question);
  assert.deepEqual(st.used[st.q.tile].ok, ['a']);
});

// ---------- Timer ----------

test('Timer nachträglich: auch beim Buzzer; abgelaufen schließt die Frage', () => {
  let st = Q.reveal(started(), { b: 0, c: 1, r: 0, question: q(1, 0, { mode: 'buzzer' }), now: 10 });
  assert.equal(st.q.stage, 'buzz');
  st = Q.changeDeadline(st, { now: 5000, op: 'set', seconds: 20 });
  assert.equal(st.q.deadline, 25000);
  st = Q.changeDeadline(st, { now: 6000, op: 'add', seconds: -10 });
  assert.equal(st.q.deadline, 15000);
  assert.equal(Q.timeout(st, { now: 14000 }), st);
  st = Q.timeout(st, { now: 15001 });
  assert.equal(st.q.stage, 'buzz', 'Zeit um: Host entscheidet');
  assert.equal(st.q.timeUp, true);
  assert.equal(Q.resolveBuzz(st, [{ uid: 'a', id: st.q.buzz.id, reaction: 300 }], { now: 15500 }), st, 'nach Ablauf kein Buzzer mehr');
  st = Q.endAfterTime(st, { now: 16000 });
  assert.equal(st.q.stage, 'closed');
  assert.equal(st.q.timedOut, true);
});

// ---------- Endspurt ----------

test('Endspurt: die letzten N Fragen zählen doppelt oder mit Bonus', () => {
  let st = started({ finalN: 2 });
  const play = (s, c, r) => {
    s = Q.reveal(s, { b: 0, c, r, question: q(c, r), now: 10 });
    const v = s.q.value;
    s = Q.skipQuestion(s, { now: 20 });
    return [Q.backToBoard(s), v, s];
  };
  let v;
  [st, v] = play(st, 0, 0);
  [st, v] = play(st, 0, 1);
  [st, v] = play(st, 1, 0);
  [st, v] = play(st, 1, 1);
  assert.equal(v, 200, 'noch kein Endspurt');
  assert.equal(Q.finalActive(st), true);
  let s;
  [st, v, s] = play(st, 1, 2);
  assert.equal(v, 600);
  assert.equal(s.q.final, true);
  assert.equal(st.used['0_1_2'].v, 600, 'erledigtes Feld merkt sich den gespielten Endspurt-Wert');
  assert.equal(st.used['0_1_1'].v, 200, 'vor dem Endspurt der normale Wert');
  const plus = Q.setRule(Q.setRule(started(), 'finalN', 6), 'finalKind', 'plus');
  assert.equal(plus.rules.finalAmount, 100);
  assert.equal(Q.reveal(plus, { b: 0, c: 0, r: 0, question: q(0, 0), now: 10 }).q.value, 200);
});

// ---------- Königin/König der Kategorie ----------

test('König der Kategorie: eindeutig die meisten richtig, Bonus am Ende, Weiterspielen nimmt ihn zurück', () => {
  let st = started({ kingBonus: 150 });
  const win = (s, c, r, uid) => {
    s = Q.reveal(s, { b: 0, c, r, question: q(c, r, { mode: 'all' }), now: 10 });
    s = Q.judge(s, { [uid]: true }, { now: 20 });
    return Q.backToBoard(s);
  };
  st = win(st, 0, 0, 'a');
  st = win(st, 0, 1, 'a');
  st = win(st, 0, 2, 'b');
  st = win(st, 1, 0, 'c');
  st = win(st, 1, 1, 'd');
  assert.deepEqual(Q.kingsOf(st).map((k) => [k.c, k.uid, k.count]), [[0, 'a', 2]], 'Kategorie 2 noch offen');
  st = win(st, 1, 2, 'c');
  assert.deepEqual(Q.kingsOf(st).map((k) => [k.c, k.uid]), [[0, 'a'], [1, 'c']]);
  const before = { ...st.scores };
  st = Q.endGame(st, { now: 100 });
  assert.equal(st.phase, 'end');
  assert.equal(st.scores.a, before.a + 150);
  assert.equal(st.scores.c, before.c + 150);
  st = Q.resumeGame(st);
  assert.deepEqual(st.scores, before);
  // Gleichstand: kein König
  let t = started({ kingBonus: 100 });
  t = win(t, 1, 0, 'a');
  t = win(t, 1, 1, 'b');
  t = Q.reveal(t, { b: 0, c: 1, r: 2, question: q(1, 2), now: 10 });
  t = Q.skipQuestion(t, { now: 20 });
  assert.deepEqual(Q.kingsOf(t), []);
});

test('Zufallsspiele mit Teams, Staffel und Endspurt: Zustand bleibt gültig', () => {
  let seed = 7;
  const rng = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let g = 0; g < 40; g++) {
    let st = started({ finalN: 2, kingBonus: 50, teamSplit: rng() < 0.5 });
    if (rng() < 0.5) st = Q.setFixedTeams(st, true, { rng });
    for (let step = 0; step < 60 && st.phase !== 'end'; step++) {
      if (st.phase === 'board') {
        const open = [];
        st.boards[0].cats.forEach((c, ci) => c.values.forEach((_, ri) => Q.canPick(st, 0, ci, ri) && open.push([ci, ri])));
        if (!open.length) {
          st = Q.endGame(st, { now: step });
          break;
        }
        const [c, r] = open[Math.floor(rng() * open.length)];
        const kinds = [null, 'all', 'count', 'same', 'relay'];
        const team = kinds[Math.floor(rng() * kinds.length)];
        st = Q.reveal(st, { b: 0, c, r, question: q(c, r, team ? { team } : {}), now: step * 100, rng });
        continue;
      }
      const qq = st.q;
      if (qq.stage === 'buzz') st = Q.resolveBuzz(st, [{ uid: Q.eligibleForBuzz(st)[0], id: qq.buzz.id, reaction: 200 }], { now: step * 100 });
      else if (qq.stage === 'relay') st = Q.timeout({ ...st, q: { ...qq, deadline: 1 } }, { now: step * 100, rng });
      else if (qq.stage === 'answer') st = Q.judge(st, { [qq.answering]: rng() < 0.5 }, { now: step * 100 });
      else if (qq.stage === 'all' || qq.stage === 'review') {
        const v = Object.fromEntries(st.order.map((u) => [u, rng() < 0.5]));
        st = Q.judge(st, v, { now: step * 100 });
      } else if (qq.stage === 'closed') {
        if (rng() < 0.3) st = Q.awardPrize(st, rng() < 0.5 ? 'duel' : 'double');
        st = Q.backToBoard(st);
      }
      if (st.q && st.q.stage === 'buzz' && !Q.eligibleForBuzz(st).length) st = Q.skipQuestion(st, { now: step * 100 });
      assert.ok(!JSON.stringify(st).includes('undefined'));
      Object.values(st.scores).forEach((v) => assert.ok(v >= 0 && Number.isInteger(v)));
      const t = Q.teamsOf(st);
      if (t.list.length) assert.deepEqual(t.list.flatMap((x) => x.members).sort(), [...st.order].sort());
    }
    assert.ok(['board', 'question', 'end', 'duel'].includes(st.phase), st.phase);
  }
});

test('Endspurt-Regel: Faktor 1–10 in halben Schritten, Plus ganzzahlig', () => {
  let st = Q.setRule(started(), 'finalAmount', 2.4);
  assert.equal(st.rules.finalAmount, 2.5);
  st = Q.setRule(st, 'finalAmount', 50);
  assert.equal(st.rules.finalAmount, 10);
  st = Q.setRule(st, 'finalKind', 'plus');
  assert.equal(st.rules.finalAmount, 100);
  st = Q.setRule(st, 'finalAmount', 250.7);
  assert.equal(st.rules.finalAmount, 251);
});

test('Team-Frage mit Hinweisen: es zählt der kleinste Wert im Team', () => {
  const question = { ...q(0, 1), team: 'all', hints: [{ text: 'Hinweis' }] };
  let st = Q.reveal(withTeams(started(), [['a', 'b'], ['c', 'd']]), { b: 0, c: 0, r: 1, question, now: 10 });
  const k = st.q.key;
  st = Q.receiveAnswer(st, 'a', { key: k, attempt: st.q.attempt, text: 'Blau' });
  st = Q.revealHint(st, { hint: { text: 'Hinweis' } });
  ['b', 'c', 'd'].forEach((u) => (st = Q.receiveAnswer(st, u, { key: k, attempt: st.q.attempt, text: 'Blau' })));
  st = Q.toReview(st);
  st = Q.judge(st, { a: true, b: true, c: true, d: true }, { now: 99 });
  assert.equal(st.scores.a, st.scores.b);
  assert.ok(st.scores.a < 200, 'b hat einen Hinweis gesehen');
});

test('Duell-Frage: Antworten erst nach dem Auflösen sichtbar, Vorschlag für den Sieg', () => {
  let st = Q.challenge(duelReady(), 'a', { target: 'b', stake: 100, now: 1100, byHost: true });
  const question = { type: 'estimate', question: 'Wie hoch ist der Eiffelturm (m)?', number: 330 };
  st = Q.startDuelQuestion(st, { item: 0, question, now: 1200 });
  const key = Q.duelKey(st.duel);
  assert.equal(Q.duelAnswered(st, 'c', { key, num: 1 }), st, 'nur die beiden');
  assert.equal(Q.duelAnswered(st, 'a', { key: 'alt', num: 1 }), st, 'alte Kennung zählt nicht');
  st = Q.duelAnswered(st, 'a', { key, num: 287 });
  st = Q.duelAnswered(st, 'b', { key, text: '341' });
  assert.deepEqual(st.duel.given, { a: true, b: true });
  assert.ok(!JSON.stringify(st).includes('287'));
  const answers = { a: { key, num: 287 }, b: { key, text: '341' } };
  assert.equal(Q.duelSuggest(st, question, answers), 'b');
  st = Q.duelReveal(st, { answers, solution: '330 m' });
  assert.deepEqual(st.duel.shown, { a: { num: 287 }, b: { num: 341 } });
  const tq = { type: 'text', question: 'Hauptstadt von Italien?', answer: 'Rom' };
  let t = Q.startDuelQuestion(Q.challenge(duelReady(), 'a', { target: 'b', stake: 100, now: 1100, byHost: true }), { item: 1, question: tq, now: 1300 });
  const k2 = Q.duelKey(t.duel);
  assert.equal(Q.duelSuggest(t, tq, { a: { key: k2, text: 'rom' }, b: { key: k2, text: 'Mailand' } }), 'a');
  assert.equal(Q.duelSuggest(t, tq, { a: { key: k2, text: 'Rom' }, b: { key: k2, text: 'Rom' } }), null, 'beide richtig: Host entscheidet');
});

test('Benutzte Felder: auch ohne Gewinner nie ein leerer Eintrag (die Datenbank würde ihn weglassen)', () => {
  const dropNulls = (v) => {
    if (v === null || v === undefined) return undefined;
    if (Array.isArray(v)) return v.map(dropNulls);
    if (typeof v !== 'object') return v;
    const o = {};
    for (const [k, x] of Object.entries(v)) {
      const y = dropNulls(x);
      if (y !== undefined && !(typeof y === 'object' && !Array.isArray(y) && !Object.keys(y).length)) o[k] = y;
    }
    return o;
  };
  let st = Q.reveal(started(), { b: 0, c: 0, r: 0, question: q(0, 0), now: 10 });
  st = Q.skipQuestion(st, { now: 20 });
  const stored = dropNulls(JSON.parse(JSON.stringify(st)));
  assert.ok(stored.used && stored.used[st.q.tile], 'Feld bleibt nach dem Speichern benutzt');
  assert.ok(!Q.canPick(Q.backToBoard(stored), 0, 0, 0));
});

test('Versteckter Joker: Feld wieder geöffnet und neu gespielt – kein zweites Mal', () => {
  let st = Q.reveal(started(), { b: 0, c: 0, r: 0, question: q(0, 0), now: 10 });
  st = Q.judge(st, { a: true }, { now: 20 });
  st = Q.awardPrize(st, 'double');
  st = Q.backToBoard(st);
  st = Q.reopenTile(st, Q.tileKey(0, 0, 0));
  st = Q.reveal(st, { b: 0, c: 0, r: 0, question: q(0, 0), now: 30 });
  st = Q.judge(st, { [st.q.answering]: true }, { now: 40 });
  st = Q.awardPrize(st, 'double');
  assert.equal(st.q.prize.again, true);
  assert.equal(Q.jokersLeft(st, 'a').double, 1);
});

test('Frage nur mit Bild (ohne Text) ist ein volles Feld', () => {
  const quiz2 = { boards: [{ title: 'B', categories: [{ name: 'K', questions: [
    { value: 100, question: '', answer: 'Mario', media: { kind: 'image', src: 'https://example.org/a.png' } },
    { value: 200, question: '', answer: 'x' },
  ] }] }] };
  const pb = Q.publicBoards(quiz2);
  assert.deepEqual(pb[0].cats[0].filled, [true, false]);
  let st = Q.syncPlayers(Q.newGame(quiz2), players);
  st = Q.startGame(st, { now: 0, shuffle: false });
  assert.ok(Q.canPick(st, 0, 0, 0));
  st = Q.reveal(st, { b: 0, c: 0, r: 0, question: quiz2.boards[0].categories[0].questions[0], now: 10, media: { kind: 'image', src: 'https://example.org/a.png' } });
  assert.equal(st.q.text, '');
  assert.equal(st.q.media.kind, 'image');
});

test('Wiedergabe: springen, vor/zurück, am Ende nochmal – auch für das Medium der Lösung', () => {
  const media = { kind: 'audio', src: 'https://example.org/a.mp3', start: 10, end: 40 };
  let st = Q.reveal(started(), { b: 0, c: 0, r: 0, question: { ...q(0, 0), mode: 'all' }, now: 0, media });
  st = Q.setPlay(st, { state: 'play', now: 1000 });
  assert.deepEqual(st.q.play, { state: 'play', pos: 10, at: 1000 });
  st = Q.setPlay(st, { state: 'skip', delta: 5, now: 3000 }); // 12 s + 5
  assert.equal(st.q.play.state, 'play');
  assert.equal(st.q.play.pos, 17);
  st = Q.setPlay(st, { state: 'skip', delta: -60, now: 3000 });
  assert.equal(st.q.play.pos, 10, 'nicht vor den Start des Ausschnitts');
  st = Q.setPlay(st, { state: 'pause', now: 4000 });
  st = Q.setPlay(st, { state: 'seek', pos: 33.5, now: 5000 });
  assert.deepEqual(st.q.play, { state: 'pause', pos: 33.5, at: 5000 }, 'pausiert bleibt pausiert');
  st = Q.setPlay(st, { state: 'seek', pos: 99, now: 5000 });
  assert.equal(st.q.play.pos, 40, 'nicht übers Ende');
  st = Q.setPlay(st, { state: 'play', now: 6000 });
  assert.equal(st.q.play.pos, 10, 'am Ende: Abspielen beginnt von vorn');
  // ohne Ende im Editor: Länge vom Gerät des Hosts
  const m2 = { kind: 'video', src: 'https://example.org/v.mp4' };
  let s2 = Q.reveal(started(), { b: 0, c: 0, r: 0, question: q(0, 0), now: 0, media: m2 });
  s2 = Q.setPlay(s2, { state: 'seek', pos: 500, dur: 120, now: 100 });
  assert.equal(s2.q.play.pos, 120);
  // Lösung: eigener Wiedergabe-Stand, nur nach dem Zeigen
  let s3 = Q.reveal(started(), { b: 0, c: 0, r: 0, question: q(0, 0), now: 0 });
  assert.equal(Q.setPlay(s3, { state: 'play', which: 'sol', now: 10 }), s3, 'ohne Lösungs-Medium nichts');
  s3 = Q.judge(s3, { a: true }, { now: 20 });
  s3 = Q.showSolution(s3, 'Ahri', { kind: 'audio', src: 'https://example.org/s.mp3', start: 0, end: 0 });
  s3 = Q.setPlay(s3, { state: 'play', which: 'sol', now: 30 });
  assert.deepEqual(s3.q.solPlay, { state: 'play', pos: 0, at: 30 });
  assert.equal(s3.q.play, null, 'Frage-Medium unberührt');
  s3 = Q.setPlay(s3, { state: 'skip', which: 'sol', delta: -5, now: 2030 });
  assert.equal(s3.q.solPlay.pos, 0);
});

test('Ton- und Videotest: nur in Lobby oder am Board, endet mit der nächsten Frage', () => {
  let st = Q.syncPlayers(Q.newGame(quiz), players);
  st = Q.startMediaTest(st, { now: 1000 });
  assert.equal(st.mtest.id, 1);
  assert.deepEqual(st.mtest.play, { state: 'play', pos: 0, at: 1000 });
  assert.equal(Q.mediaTestKey(st), 'mt1');
  st = Q.replayMediaTest(st, { now: 5000 });
  assert.equal(st.mtest.play.at, 5000);
  st = Q.startMediaTest(st, { now: 6000 });
  assert.equal(st.mtest.id, 2, 'neuer Test, neue Rückmeldungen');
  st = Q.startGame(st, { now: 7000, shuffle: false });
  assert.ok(st.mtest, 'läuft am Board weiter');
  st = Q.reveal(st, { b: 0, c: 0, r: 0, question: q(0, 0), now: 8000 });
  assert.equal(st.mtest, null, 'Frage geht auf: Test endet');
  assert.equal(Q.startMediaTest(st, { now: 9000 }), st, 'während einer Frage kein Test');
  assert.equal(Q.stopMediaTest(st), st);
});


test('Erklärung der Kategorie: vor der ersten Frage, danach nicht mehr (einstellbar)', () => {
  let st = started();
  assert.equal(Q.introDue(st, 0, 0, 'So geht es'), true);
  assert.equal(Q.introDue(st, 0, 0, '   '), false, 'ohne Text keine Erklärung');
  st = Q.showIntro(st, { b: 0, c: 0, r: 1, text: 'Hört genau hin!', now: 50 });
  assert.equal(st.intro.cat, 'Wissen');
  assert.equal(st.intro.value, 200);
  assert.ok(!Q.canPick(st, 0, 1, 0), 'während der Erklärung kann niemand ein Feld wählen');
  st = Q.closeIntro(st);
  assert.equal(st.intro, null);
  assert.equal(Q.introDue(st, 0, 0, 'So geht es'), false, 'nur beim ersten Mal');
  assert.equal(Q.introDue(st, 0, 1, 'Andere Kategorie'), true);
  assert.equal(Q.introDue(Q.setRule(st, 'intros', 'always'), 0, 0, 'x'), true);
  assert.equal(Q.introDue(Q.setRule(st, 'intros', 'off'), 0, 1, 'x'), false);
  assert.equal(Q.setRule(st, 'intros', 'quatsch'), st, 'nur erlaubte Werte');
  const back = Q.closeIntro(Q.showIntro(started(), { b: 0, c: 0, r: 0, text: 'x', now: 1 }), { seen: false });
  assert.equal(Q.introDue(back, 0, 0, 'x'), true, 'abgebrochen: kommt nochmal');
});

test('Schätzfragen: standardmäßig nie Minus; mit Regel Minus – und dann darf man passen', () => {
  const question = { value: 100, question: 'Zahl?', type: 'estimate', number: 100, mode: 'all', scoring: 'range', tolerance: { value: 10, mode: 'pct' } };
  let st = Q.reveal(started({ penalty: 'full' }), { b: 0, c: 0, r: 2, question, now: 10 });
  assert.equal(Q.canLose(st, st.q), false);
  st = answerAll(st, { a: { num: 100 }, b: { num: 500 }, c: { num: 95 }, d: { num: 1 } });
  let prop = Object.fromEntries(Q.proposal(st, question).map((p) => [p.uid, p.delta]));
  assert.deepEqual(prop, { a: 300, b: 0, c: 300, d: 0 }, 'falsch geschätzt kostet nichts');
  let s2 = Q.reveal(started({ penalty: 'full', estPenalty: true }), { b: 0, c: 0, r: 2, question, now: 10 });
  assert.equal(Q.canLose(s2, s2.q), true);
  s2 = answerAll(s2, { a: { num: 100 }, b: { num: 500 }, c: { pass: true }, d: { pass: true } });
  prop = Object.fromEntries(Q.proposal(s2, question).map((p) => [p.uid, [p.ok, p.delta]]));
  assert.deepEqual(prop, { a: [true, 300], b: [false, -300], c: [null, 0], d: [null, 0] });
  // Rangliste: wer passt, zählt nicht mit
  const rank = { ...question, scoring: 'rank' };
  let s3 = Q.reveal(started(), { b: 0, c: 0, r: 2, question: rank, now: 10 });
  s3 = answerAll(s3, { a: { num: 100 }, b: { num: 90 }, c: { pass: true }, d: { num: 50 } });
  prop = Object.fromEntries(Q.proposal(s3, rank).map((p) => [p.uid, p.delta]));
  assert.deepEqual(prop, { a: 300, b: 200, c: 0, d: 100 });
});

test('Antwort ändern bei Fragen für alle: mit Hinweisen zählt der neue Zeitpunkt', () => {
  const question = { ...q(0, 1), mode: 'all', hints: [{ text: 'Hinweis' }] };
  let st = Q.reveal(started(), { b: 0, c: 0, r: 1, question, now: 10 });
  st = Q.receiveAnswer(st, 'a', { key: st.q.key, attempt: st.q.attempt, text: 'Rot' });
  assert.equal(st.q.hv.a, 0);
  st = Q.revealHint(st, { hint: { text: 'Hinweis' } });
  st = Q.resubmit(st, 'a');
  assert.equal(st.q.hv.a, 1);
  assert.equal(Q.resubmit(st, 'b'), st, 'wer noch nicht abgegeben hat, ändert nichts');
});

test('Frage ganz zurücklegen (ohne Verlauf): Punkte, Joker und Feld wie vorher', () => {
  let st = started();
  const before = JSON.parse(JSON.stringify(st));
  st = Q.reveal(st, { b: 0, c: 0, r: 0, question: q(0, 0), now: 10 });
  st = Q.judge(st, { a: true }, { now: 20 });
  st = Q.awardPrize(st, 'double');
  st = Q.putBackAll(st);
  assert.equal(st.phase, 'board');
  assert.deepEqual(st.scores, before.scores);
  assert.equal(Q.jokersLeft(st, 'a').double, 0);
  assert.ok(Q.canPick(st, 0, 0, 0));
});

test('Antwort zurücknehmen: zählt wieder als offen, die Auswertung wartet – neue Abgabe zählt', () => {
  const question = { ...q(0, 1), mode: 'all', hints: [{ text: 'Hinweis' }] };
  let st = Q.reveal(started(), { b: 0, c: 0, r: 1, question, now: 10 });
  const ans = (t) => ({ key: st.q.key, attempt: st.q.attempt, text: t });
  st = Q.receiveAnswer(st, 'a', ans('Rot'));
  st = Q.receiveAnswer(st, 'b', ans('Grün'));
  st = Q.receiveAnswer(st, 'c', ans('Gelb'));
  st = Q.retract(st, 'a');
  assert.equal(st.q.given.a, undefined, 'a zählt wieder als „noch nicht abgegeben“');
  assert.equal(st.q.hv.a, undefined);
  st = Q.receiveAnswer(st, 'd', ans('Blau'));
  assert.equal(st.q.stage, 'all', 'die Auswertung wartet auf a');
  st = Q.revealHint(st, { hint: { text: 'Hinweis' } });
  st = Q.receiveAnswer(st, 'a', ans('Blau'));
  assert.equal(st.q.stage, 'review');
  assert.equal(st.q.hv.a, 1, 'mit Hinweisen zählt der Wert der neuen Abgabe');
  assert.equal(Q.retract(st, 'b'), st, 'in der Auswertung geht nichts mehr zurück');
  let tu = Q.reveal(started(), { b: 0, c: 0, r: 1, question, now: 10 });
  tu = Q.receiveAnswer(tu, 'a', { key: tu.q.key, attempt: tu.q.attempt, text: 'x' });
  tu = { ...tu, q: { ...tu.q, timeUp: true } };
  assert.equal(Q.retract(tu, 'a'), tu, 'nach „Zeit um“ nicht mehr');
});

test('Punkte von Hand sind im Rückgängig-Stapel markiert', () => {
  let st = started();
  st = Q.addScore(st, 'a', 50, 'A +50');
  assert.equal(Q.list(st.history).slice(-1)[0].manual, true);
  st = Q.reveal(st, { b: 0, c: 0, r: 0, question: q(0, 0), now: 10 });
  st = Q.judge(st, { a: true }, { now: 20 });
  assert.notEqual(Q.list(st.history).slice(-1)[0].manual, true, 'Wertung ist nicht „von Hand“');
});

test('Stand aus dem Verlauf aufnehmen: Zeiten verschoben, neue Buzzer-Runde, verarbeitete Eingaben bleiben verarbeitet', () => {
  let st = Q.reveal(started(), { b: 0, c: 0, r: 0, question: { ...q(0, 0), mode: 'buzzer' }, now: 1000 });
  st = Q.openBuzzer(st, { now: 1000, delay: 500 });
  st = { ...st, q: { ...st.q, deadline: 11000, play: { state: 'play', pos: 2, at: 1000 } } };
  const old = JSON.parse(JSON.stringify(st));
  const nowSt = { ...started(), jseen: { a: 'j9' }, lastPickAt: 777 };
  const back = Q.resumeAt(old, { shift: 60000, fresh: { buzzId: 4, attempt: 7 }, keep: nowSt });
  assert.equal(back.q.deadline, 71000, 'der Timer hat noch genauso viel Zeit wie damals');
  assert.equal(back.q.buzz.openAt, 61500);
  assert.equal(back.q.play.at, 61000, 'das Video steht an derselben Stelle');
  assert.equal(back.q.buzz.id, 5, 'neue Buzzer-Runde – alte Drücker zählen nicht');
  assert.equal(back.q.attempt, 8);
  assert.equal(back.jseen.a, 'j9');
  assert.equal(back.lastPickAt, 777);
  // Am Board: nichts an der Frage, nur die Merker
  const board = Q.resumeAt(started(), { shift: 5000, fresh: null, keep: nowSt });
  assert.equal(board.q, null);
  assert.equal(board.lastPickAt, 777);
  // Fragen für alle: Runde bleibt (wer schon abgegeben hat, bleibt abgegeben)
  let all = Q.reveal(started(), { b: 0, c: 0, r: 1, question: { ...q(0, 1), mode: 'all' }, now: 10 });
  const at = all.q.attempt;
  all = Q.resumeAt(all, { shift: 100, fresh: { buzzId: 0, attempt: 9 }, keep: null });
  assert.equal(all.q.attempt, at);
});

test('Zeit um bei der Antwort, dann „Falsch“: nächste Runde ist offen (nicht mehr „Zeit um“)', () => {
  let st = Q.reveal(started({ answerTime: 10 }), { b: 0, c: 0, r: 0, question: { ...q(0, 0), mode: 'buzzer' }, now: 0 });
  const open = st.q.buzz.openAt;
  st = Q.resolveBuzz(st, [{ uid: 'a', id: st.q.buzz.id, reaction: 300 }], { now: open + 500 });
  assert.equal(st.q.stage, 'answer');
  st = Q.timeout(st, { now: st.q.deadline + 1 });
  assert.equal(st.q.timeUp, true);
  st = Q.judge(st, { a: false }, { now: st.q.deadline || 99999 });
  assert.equal(st.q.stage, 'buzz', 'Buzzer für die anderen');
  assert.ok(!st.q.timeUp, 'die neue Buzzer-Runde ist nicht schon „Zeit um“');
  const next = Q.resolveBuzz(st, [{ uid: 'b', id: st.q.buzz.id, reaction: 300 }], { now: st.q.buzz.openAt + 500 });
  assert.equal(next.q.answering, 'b', 'jemand anderes kann buzzern');
  // Reihum, nächste Person: auch nicht „Zeit um“
  let t2 = Q.setAfterWrong(started({ answerTime: 10 }), 'next');
  t2 = Q.reveal(t2, { b: 0, c: 0, r: 0, question: { ...q(0, 0), mode: 'turn' }, now: 0 });
  t2 = Q.timeout(t2, { now: t2.q.deadline + 1 });
  assert.equal(t2.q.timeUp, true);
  t2 = Q.judge(t2, { [t2.q.answering]: false }, { now: 50000 });
  assert.equal(t2.q.stage, 'answer');
  assert.ok(!t2.q.timeUp, 'die nächste Person kann antworten');
  assert.ok(t2.q.deadline > 50000, 'und hat wieder volle Zeit');
});

test('Spiel beenden während einer Erklärung: Erklärung ist weg', () => {
  let st = Q.showIntro(started(), { b: 0, c: 0, r: 0, text: 'So geht es', now: 1 });
  st = Q.endGame(st, { now: 2 });
  assert.equal(st.phase, 'end');
  assert.ok(!st.intro);
});

test('Zurückgenommene Antwort zählt bei der Auswertung nicht als leere Antwort', () => {
  let st = Q.reveal(started(), { b: 0, c: 0, r: 1, question: { ...q(0, 1), mode: 'all' }, now: 10 });
  const k = st.q.key;
  const at = st.q.attempt;
  ['a', 'b', 'c', 'd'].forEach((u) => (st = Q.receiveAnswer(st, u, { key: k, attempt: at, text: 'Blau' })));
  assert.equal(st.q.stage, 'review');
  st = Q.fillAnswers(st, { a: { answer: { key: k, attempt: at, retract: true } }, b: { answer: { key: k, attempt: at, text: 'Blau' } } });
  assert.equal(st.q.given.a, undefined, 'keine leere Antwort für a');
  assert.deepEqual(st.q.given.b, { text: 'Blau' });
});

test('Verlauf: Joker-Runde neu aufgenommen bekommt eine neue Runde', () => {
  let st = started();
  st = Q.setJokerSet(st, 'double', 1);
  st = Q.pickTile(st, { b: 0, c: 0, r: 0, question: q(0, 0), now: 1000 });
  assert.equal(st.q.stage, 'joker');
  const back = Q.resumeAt(JSON.parse(JSON.stringify(st)), { shift: 5000, fresh: { buzzId: 0, attempt: 0 }, keep: null });
  assert.equal(back.q.pickedAt, st.q.pickedAt + 5000);
  assert.equal(back.q.jokerUntil, st.q.jokerUntil + 5000);
});

test('Host gibt den Buzzer für eine Person wieder frei oder sperrt ihn', () => {
  let st = Q.reveal(started(), { b: 0, c: 0, r: 0, question: { ...q(0, 0), mode: 'buzzer' }, now: 0 });
  st = Q.resolveBuzz(st, [{ uid: 'a', id: st.q.buzz.id, reaction: 300 }], { now: st.q.buzz.openAt + 500 });
  st = Q.judge(st, { a: false }, { now: 5000 });
  assert.equal(st.q.stage, 'buzz');
  assert.ok(!Q.eligibleForBuzz(st).includes('a'), 'a ist raus');
  st = Q.setBuzzAllowed(st, 'a', true);
  assert.ok(Q.eligibleForBuzz(st).includes('a'), 'a darf wieder');
  assert.equal(st.scores.a, Q.setBuzzAllowed(st, 'a', true).scores.a, 'Punkte bleiben');
  st = Q.setBuzzAllowed(st, 'b', false);
  assert.ok(!Q.eligibleForBuzz(st).includes('b'), 'b gesperrt');
  assert.equal(Q.resolveBuzz(st, [{ uid: 'b', id: st.q.buzz.id, reaction: 250 }], { now: st.q.buzz.openAt + 500 }), st, 'gesperrter Druck zählt nicht');
  const w = Q.resolveBuzz(st, [{ uid: 'a', id: st.q.buzz.id, reaction: 250 }], { now: st.q.buzz.openAt + 500 });
  assert.equal(w.q.answering, 'a', 'freigegebene Person kann gewinnen');
  // Alle anderen gesperrt, a liegt falsch: niemand mehr da – die Frage wartet auf den Host
  let all = Q.setBuzzAllowed(Q.setBuzzAllowed(w, 'c', false), 'd', false);
  all = Q.judge(all, { a: false }, { now: 9000 });
  assert.equal(all.q.stage, 'buzz');
  assert.ok(Q.buzzExhausted(all), 'niemand kann mehr buzzern');
  all = Q.skipQuestion(all, { now: 9500 });
  assert.equal(all.q.stage, 'closed');
  assert.equal(Q.setBuzzAllowed(all, 'a', true), all, 'geschlossene Frage: nichts mehr');
  st = Q.setBuzzAllowed(st, 'b', true);
  assert.ok(Q.eligibleForBuzz(st).includes('b'), 'Sperre wieder weg');
});

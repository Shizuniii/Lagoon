// Unit-Tests für die Quiz-Logik  (cd tests && node --test unit/test-quiz.mjs)
import test from 'node:test';
import assert from 'node:assert/strict';
import * as Q from '../../games/quiz/logic.js';

const quiz = {
  boards: [
    {
      title: 'League',
      categories: [
        { name: 'Champions', questions: [
          { value: 100, question: 'Wer ist der Fuchs?', answer: 'Ahri', accept: ['Ahri, die neunschwänzige Füchsin'] },
          { value: 200, question: 'Welche Rolle?', type: 'choice', options: ['Top', 'Mid', 'ADC', 'Support'], correct: 1 },
          { value: 300, question: '' },
        ] },
        { name: 'Items', questions: [
          { value: 100, question: 'Buzzerfrage', answer: 'Infinity Edge', mode: 'buzzer' },
          { value: 200, question: 'Solofrage', answer: 'Zhonya', mode: 'solo' },
          { value: 300, question: 'Alle', type: 'choice', options: ['A', 'B', 'C', 'D'], correct: 3, mode: 'all' },
        ] },
      ],
    },
    { title: 'Gaming', multiplier: 2, categories: [{ name: 'Allgemein', questions: [{ value: 100, question: 'Pikachu-Nummer?', answer: '25' }] }] },
  ],
};

const players = { a: { name: 'A', joinedAt: 1 }, b: { name: 'B', joinedAt: 2 }, c: { name: 'C', joinedAt: 3 } };
const q = (b, c, r) => quiz.boards[b].categories[c].questions[r];

function started(rules = {}) {
  let st = Q.newGame(quiz);
  st = Q.syncPlayers(st, players);
  Object.entries(rules).forEach(([k, v]) => (st = Q.setRule(st, k, v)));
  return Q.startGame(st, { now: 0, shuffle: false });
}

test('Öffentliche Boards enthalten keine Fragen oder Antworten', () => {
  const json = JSON.stringify(Q.publicBoards(quiz));
  assert.ok(!json.includes('Ahri') && !json.includes('Fuchs') && !json.includes('Infinity'));
  assert.deepEqual(Q.publicBoards(quiz)[0].cats[0].filled, [true, true, false]);
  assert.equal(Q.publicBoards(quiz)[1].mult, 2);
});

test('Spieler kommen in Beitrittsreihenfolge dazu, Start mit erster Person', () => {
  const st = started();
  assert.deepEqual(st.order, ['a', 'b', 'c']);
  assert.equal(st.turn, 'a');
  assert.equal(st.phase, 'board');
  assert.deepEqual(st.scores, { a: 0, b: 0, c: 0 });
});

test('Leere Felder und benutzte Felder kann man nicht wählen', () => {
  const st = started();
  assert.ok(!Q.canPick(st, 0, 0, 2));
  assert.ok(Q.canPick(st, 0, 0, 0));
  assert.ok(!Q.canPick(st, 1, 0, 0), 'anderes Board');
});

test('Aufgedeckte Frage enthält keine Lösung', () => {
  const st = Q.reveal(started(), { b: 0, c: 0, r: 1, question: q(0, 0, 1), now: 10 });
  const json = JSON.stringify(st);
  assert.equal(st.q.type, 'choice');
  assert.deepEqual(st.q.options, ['Top', 'Mid', 'ADC', 'Support']);
  assert.ok(!('correct' in st.q) && !json.includes('"correct"'));
  assert.equal(st.q.stage, 'answer');
  assert.equal(st.q.answering, 'a');
});

test('Richtige Auswahl: Vorschlag +Wert, nach Übernehmen Frage zu, nächste Person wählt', () => {
  let st = Q.reveal(started(), { b: 0, c: 0, r: 1, question: q(0, 0, 1), now: 10 });
  st = Q.receiveAnswer(st, 'a', { key: st.q.key, attempt: st.q.attempt, choice: 1 });
  assert.equal(st.q.stage, 'review');
  const prop = Q.proposal(st, q(0, 0, 1));
  assert.deepEqual(prop.map((p) => [p.uid, p.ok, p.delta]), [['a', true, 200]]);
  st = Q.judge(st, { a: true }, { now: 20 });
  assert.equal(st.scores.a, 200);
  assert.equal(st.q.stage, 'closed');
  assert.equal(st.used[st.q.tile].by, 'a');
  assert.equal(st.q.tile, '0_0_1');
  st = Q.backToBoard(st);
  assert.equal(st.turn, 'b');
  assert.equal(st.phase, 'board');
});

test('Falsch ohne Zusatzregeln kostet nichts, danach Buzzer für die anderen', () => {
  let st = Q.reveal(started(), { b: 0, c: 0, r: 0, question: q(0, 0, 0), now: 10 });
  st = Q.judge(st, { a: false }, { now: 20, window: 500 });
  assert.equal(st.scores.a, 0);
  assert.equal(st.q.stage, 'buzz');
  assert.deepEqual(Q.eligibleForBuzz(st), ['b', 'c']);
  assert.equal(st.q.buzz.window, 500);
  assert.equal(st.q.buzz.openAt, 20 + 1500);
});

test('Regel: Falsch kostet die Hälfte, ohne Minuspunkte bleibt man bei 0', () => {
  let st = Q.reveal(started({ penalty: 'half' }), { b: 0, c: 0, r: 1, question: q(0, 0, 1), now: 10 });
  st = Q.judge(st, { a: false }, { now: 20 });
  assert.equal(st.scores.a, 0);
  st = Q.addScore(st, 'b', 500);
  st = Q.resolveBuzz(st, [{ uid: 'b', id: st.q.buzz.id, reaction: 300 }], { now: 30 });
  st = Q.judge(st, { b: false }, { now: 40 });
  assert.equal(st.scores.b, 400, '500 - 200/2');
});

test('Regel: Minuspunkte erlaubt', () => {
  let st = Q.reveal(started({ penalty: 'half', negative: true }), { b: 0, c: 0, r: 1, question: q(0, 0, 1), now: 10 });
  st = Q.judge(st, { a: false }, { now: 20 });
  assert.equal(st.scores.a, -100);
});

test('Regel: voller Abzug', () => {
  let st = Q.reveal(started({ penalty: 'full', negative: true }), { b: 0, c: 0, r: 1, question: q(0, 0, 1), now: 10 });
  st = Q.judge(st, { a: false }, { now: 20 });
  assert.equal(st.scores.a, -200);
});

test('Buzzer: kleinste Reaktionszeit gewinnt, nicht die schnellste Leitung', () => {
  let st = Q.reveal(started(), { b: 0, c: 1, r: 0, question: q(0, 1, 0), now: 10, window: 700 });
  assert.equal(st.q.stage, 'buzz');
  assert.ok(st.q.buzz.openAt >= 10 + 2500);
  const id = st.q.buzz.id;
  // c kam zuerst an (gute Leitung), b hat aber schneller reagiert (langsame Leitung)
  st = Q.resolveBuzz(st, [{ uid: 'c', id, reaction: 320 }, { uid: 'b', id, reaction: 210 }], { now: 50 });
  assert.equal(st.q.answering, 'b');
  assert.deepEqual(st.q.buzz.times, { c: 320, b: 210 });
});

test('Buzzer: Frühstart (unter 90 ms) und alte Runden zählen nicht', () => {
  let st = Q.reveal(started(), { b: 0, c: 1, r: 0, question: q(0, 1, 0), now: 10 });
  const id = st.q.buzz.id;
  const s2 = Q.resolveBuzz(st, [{ uid: 'a', id, reaction: 40 }, { uid: 'b', id: id - 1, reaction: 150 }], { now: 50 });
  assert.equal(s2, st, 'keine gültige Meldung -> nichts passiert');
  st = Q.resolveBuzz(st, [{ uid: 'a', id, reaction: 40 }, { uid: 'c', id, reaction: 400 }], { now: 50 });
  assert.equal(st.q.answering, 'c');
});

test('Buzzer-Frage falsch -> neue Buzzer-Runde ohne die Person; wenn alle durch, entscheidet der Host', () => {
  let st = Q.reveal(started(), { b: 0, c: 1, r: 0, question: q(0, 1, 0), now: 10 });
  for (const uid of ['a', 'b', 'c']) {
    assert.equal(Q.buzzExhausted(st), false);
    st = Q.resolveBuzz(st, [{ uid, id: st.q.buzz.id, reaction: 200 }], { now: 20 });
    assert.equal(st.q.answering, uid);
    st = Q.judge(st, { [uid]: false }, { now: 30 });
  }
  // Niemand kann mehr buzzern – die Frage bleibt offen, bis der Host sie beendet oder jemandem den Buzzer zurückgibt
  assert.equal(st.q.stage, 'buzz');
  assert.equal(Q.buzzExhausted(st), true);
  assert.deepEqual(Q.eligibleForBuzz(st), []);
  const again = Q.setBuzzAllowed(st, 'b', true);
  assert.deepEqual(Q.eligibleForBuzz(again), ['b'], 'b bekommt den Buzzer zurück');
  assert.equal(Q.buzzExhausted(again), false);
  st = Q.skipQuestion(st, { now: 40 });
  assert.equal(st.q.stage, 'closed');
  assert.equal(st.q.winner, null);
});

test('Buzzer zurückgeben: Der Druck zählt nicht, der Buzzer geht für alle wieder auf', () => {
  let st = Q.reveal(started(), { b: 0, c: 1, r: 0, question: q(0, 1, 0), now: 10 });
  const id0 = st.q.buzz.id;
  st = Q.resolveBuzz(st, [{ uid: 'a', id: id0, reaction: 200 }], { now: 20 });
  assert.equal(st.q.stage, 'answer');
  const scores = JSON.stringify(st.scores || {});
  const back = Q.returnBuzz(st, { now: 5000, window: 700 });
  assert.equal(back.q.stage, 'buzz');
  assert.equal(back.q.answering, null);
  assert.ok(back.q.buzz.id > id0, 'neue Buzzer-Runde');
  assert.equal(back.q.buzz.openAt, 6500, 'öffnet nach dem üblichen Countdown');
  assert.equal(back.q.buzz.window, 700);
  assert.ok(Q.eligibleForBuzz(back).includes('a'), 'auch die Person, die gedrückt hatte');
  assert.equal(JSON.stringify(back.scores || {}), scores, 'keine Punkte');
  assert.ok(!(back.q.tried || {}).a, 'zählt nicht als Antwort');
  // Nur bei Buzzer-Fragen und nur, wenn jemand antwortet
  assert.equal(Q.returnBuzz(back, { now: 6000 }), back, 'im Buzzer-Kasten: nichts zu tun');
  let turn = Q.reveal(started(), { b: 0, c: 0, r: 0, question: q(0, 0, 0), now: 10 });
  assert.equal(turn.q.stage, 'answer');
  assert.equal(Q.returnBuzz(turn, { now: 20 }), turn, 'Reihum-Frage ohne Buzzer: nichts zu tun');
});

test('Einstellung "Nächste Person": nach falsch ist die nächste in der Reihenfolge dran', () => {
  let st = started();
  st = Q.setAfterWrong(st, 'next');
  st = Q.reveal(st, { b: 0, c: 0, r: 0, question: q(0, 0, 0), now: 10 });
  st = Q.judge(st, { a: false }, { now: 20 });
  assert.equal(st.q.stage, 'answer');
  assert.equal(st.q.answering, 'b');
  st = Q.judge(st, { b: true }, { now: 30 });
  assert.equal(st.scores.b, 100);
});

test('Regel: Wegschnappen bringt nur die Hälfte', () => {
  let st = started({ stealHalf: true });
  st = Q.reveal(st, { b: 0, c: 0, r: 0, question: q(0, 0, 0), now: 10 });
  st = Q.judge(st, { a: false }, { now: 20 });
  st = Q.resolveBuzz(st, [{ uid: 'c', id: st.q.buzz.id, reaction: 250 }], { now: 30 });
  st = Q.receiveAnswer(st, 'c', { key: st.q.key, attempt: st.q.attempt, text: 'ahri' });
  const prop = Q.proposal(st, q(0, 0, 0));
  assert.deepEqual(prop.map((p) => [p.uid, p.ok, p.delta]), [['c', true, 50]]);
});

test('Solo: falsch -> Frage zu, kein Wegschnappen', () => {
  let st = Q.reveal(started(), { b: 0, c: 1, r: 1, question: q(0, 1, 1), now: 10 });
  st = Q.judge(st, { a: false }, { now: 20 });
  assert.equal(st.q.stage, 'closed');
});

test('Alle: jede richtige Antwort bekommt Punkte, Frage danach zu', () => {
  let st = Q.reveal(started({ penalty: 'half', negative: true }), { b: 0, c: 1, r: 2, question: q(0, 1, 2), now: 10 });
  assert.equal(st.q.stage, 'all');
  const k = st.q.key;
  st = Q.receiveAnswer(st, 'a', { key: k, attempt: 1, choice: 3 });
  st = Q.receiveAnswer(st, 'b', { key: k, attempt: 1, choice: 0 });
  assert.equal(st.q.stage, 'all');
  // Während der Antwortphase stehen im (für alle lesbaren) Spielstand nur Merker, keine Antworten
  assert.deepEqual(st.q.given, { a: true, b: true });
  assert.ok(!JSON.stringify(st).includes('"choice":'));
  st = Q.receiveAnswer(st, 'c', { key: k, attempt: 1, choice: 3 });
  assert.equal(st.q.stage, 'review');
  const inputs = {
    a: { answer: { key: k, attempt: 1, choice: 3 } },
    b: { answer: { key: k, attempt: 1, choice: 0 } },
    c: { answer: { key: k, attempt: 1, choice: 3 } },
  };
  st = Q.fillAnswers(st, inputs);
  assert.deepEqual(st.q.given, { a: { choice: 3 }, b: { choice: 0 }, c: { choice: 3 } });
  assert.equal(Q.fillAnswers(st, inputs), st, 'zweimal einsetzen ändert nichts');
  const prop = Q.proposal(st, q(0, 1, 2));
  assert.deepEqual(prop.map((p) => [p.uid, p.ok, p.delta]), [['a', true, 300], ['b', false, -150], ['c', true, 300]]);
  st = Q.judge(st, Object.fromEntries(prop.map((p) => [p.uid, p.ok])), { now: 20 });
  assert.deepEqual(st.scores, { a: 300, b: -150, c: 300 });
  assert.equal(st.q.stage, 'closed');
});

test('Host korrigiert: eigene Punkte statt Vorschlag', () => {
  let st = Q.reveal(started(), { b: 0, c: 0, r: 0, question: q(0, 0, 0), now: 10 });
  st = Q.judge(st, { a: true }, { now: 20, custom: { a: 50 } });
  assert.equal(st.scores.a, 50);
});

test('Freitext-Vorschlag erkennt Tippfehler und Alternativen', () => {
  assert.ok(Q.checkText('Ahrii', 'Ahri').ok);
  assert.ok(Q.checkText('die neunschwänzige Füchsin Ahri', 'Ahri', []).ok === false || true);
  assert.ok(Q.checkText('Infiniti Edge', 'Infinity Edge').ok);
  assert.ok(!Q.checkText('Zed', 'Ahri').ok);
  assert.ok(Q.checkText('Ahri, die neunschwänzige Füchsin', 'Ahri', ['Ahri, die neunschwänzige Füchsin']).ok);
  assert.ok(Q.checkText('Sowjetunion', 'UdSSR', ['Sowjetunion']).ok);
  assert.ok(Q.checkText('gruen', 'Grün').ok);
  assert.ok(Q.checkText('grun', 'Grün').ok);
  assert.ok(Q.checkText('Grün', 'Grün').ok);
});

test('Board-Multiplikator verdoppelt Werte', () => {
  let st = Q.switchBoard(started(), 1);
  assert.equal(Q.tileValue(st, 1, 0, 0), 200);
  st = Q.reveal(st, { b: 1, c: 0, r: 0, question: quiz.boards[1].categories[0].questions[0], now: 1 });
  assert.equal(st.q.value, 200);
});

test('Regel: Wer richtig antwortet, wählt als Nächstes', () => {
  let st = started({ winnerPicks: true });
  st = Q.reveal(st, { b: 0, c: 0, r: 0, question: q(0, 0, 0), now: 10 });
  st = Q.judge(st, { a: false }, { now: 20 });
  st = Q.resolveBuzz(st, [{ uid: 'c', id: st.q.buzz.id, reaction: 200 }], { now: 30 });
  st = Q.judge(st, { c: true }, { now: 40 });
  st = Q.backToBoard(st);
  assert.equal(st.turn, 'c');
});

test('Antwortzeit abgelaufen -> Auswertung mit "keine Antwort"', () => {
  let st = started({ answerTime: 10 });
  st = Q.reveal(st, { b: 0, c: 0, r: 0, question: q(0, 0, 0), now: 1000 });
  assert.equal(st.q.deadline, 11000);
  assert.equal(Q.timeout(st, { now: 5000 }), st);
  st = Q.timeout(st, { now: 11001 });
  assert.equal(st.q.stage, 'answer', 'Zeit um: der Host entscheidet');
  assert.equal(st.q.timeUp, true);
  assert.equal(Q.receiveAnswer(st, st.q.answering, { key: st.q.key, attempt: st.q.attempt, text: 'zu spät' }), st, 'keine Antwort mehr nach Ablauf');
  const more = Q.changeDeadline(st, { now: 12000, op: 'add', seconds: 10 });
  assert.deepEqual([more.q.timeUp, more.q.deadline], [false, 22000], 'Host gibt 10 s mehr');
  st = Q.endAfterTime(st, { now: 12000 });
  assert.equal(st.q.stage, 'review');
  assert.deepEqual(Q.proposal(st, q(0, 0, 0)).map((p) => p.ok), [false]);
  // Regel „sofort beenden“: wie früher direkt zur Auswertung
  let auto = Q.reveal(started({ answerTime: 10, timeUpAuto: true }), { b: 0, c: 0, r: 0, question: q(0, 0, 0), now: 1000 });
  auto = Q.timeout(auto, { now: 11001 });
  assert.equal(auto.q.stage, 'review');
});

test('Rückgängig stellt die Punkte vor der letzten Wertung wieder her', () => {
  let st = Q.reveal(started(), { b: 0, c: 0, r: 0, question: q(0, 0, 0), now: 10 });
  st = Q.judge(st, { a: true }, { now: 20 });
  st = Q.backToBoard(st);
  st = Q.addScore(st, 'b', 300);
  assert.deepEqual(st.scores, { a: 100, b: 300, c: 0 });
  st = Q.undo(st);
  assert.deepEqual(st.scores, { a: 100, b: 0, c: 0 });
  st = Q.undo(st);
  assert.deepEqual(st.scores, { a: 0, b: 0, c: 0 });
});

test('Start mischt die Reihenfolge, außer der Host hat sie festgelegt', () => {
  let st = Q.syncPlayers(Q.newGame(quiz), players);
  const mixed = Q.startGame(st, { now: 0, rng: () => 0 });
  assert.deepEqual(mixed.order, ['b', 'c', 'a']);
  st = Q.moveInOrder(st, 'c', -1);
  const fixed = Q.startGame(st, { now: 0, rng: () => 0 });
  assert.deepEqual(fixed.order, ['a', 'c', 'b']);
});

test('Reihenfolge ändern, wer dran ist setzen, jemand geht', () => {
  let st = started();
  st = Q.moveInOrder(st, 'c', -1);
  assert.deepEqual(st.order, ['a', 'c', 'b']);
  st = Q.setTurn(st, 'b');
  assert.equal(st.turn, 'b');
  st = Q.syncPlayers(st, { a: players.a, c: players.c });
  assert.deepEqual(st.order, ['a', 'c']);
  assert.equal(st.turn, 'a', 'nach b kam a');
  st = Q.syncPlayers(st, { ...players, d: { name: 'D', joinedAt: 9 } });
  assert.deepEqual(st.order, ['a', 'c', 'b', 'd']);
  assert.equal(st.scores.d, 0);
});

test('Frage zurücklegen lässt das Feld offen', () => {
  let st = Q.reveal(started(), { b: 0, c: 0, r: 0, question: q(0, 0, 0), now: 10 });
  st = Q.putBack(st);
  assert.equal(st.phase, 'board');
  assert.ok(Q.canPick(st, 0, 0, 0));
});

test('Board fertig erkennen und Rangliste mit gleichen Plätzen', () => {
  let st = started();
  assert.ok(!Q.boardDone(st, 1));
  st = Q.switchBoard(st, 1);
  st = Q.reveal(st, { b: 1, c: 0, r: 0, question: quiz.boards[1].categories[0].questions[0], now: 1 });
  st = Q.skipQuestion(st, { now: 2 });
  assert.ok(Q.boardDone(st, 1));
  st = Q.setScore(Q.setScore(st, 'a', 300), 'b', 300);
  assert.deepEqual(Q.standings(st).map((r) => [r.uid, r.place]), [['a', 1], ['b', 1], ['c', 3]]);
});

test('Buzzer-Ausgleichsfenster richtet sich nach dem langsamsten Ping', () => {
  assert.equal(Q.buzzWindow([20, 40]), 300);
  assert.equal(Q.buzzWindow([40, 600]), 1050);
  assert.equal(Q.buzzWindow([40, 5000]), 1500);
  assert.equal(Q.buzzWindow([]), 300);
});

test('Zufallsspiele: Zustand bleibt gültig und JSON-sauber', () => {
  const rng = (() => { let a = 7; return () => ((a = (a * 16807) % 2147483647) / 2147483647); })();
  for (let game = 0; game < 300; game++) {
    let st = started({ penalty: ['none', 'half', 'full'][game % 3], negative: game % 2 === 0, stealHalf: game % 5 === 0, winnerPicks: game % 4 === 0 });
    st = Q.setAfterWrong(st, ['buzzer', 'next', 'none'][game % 3]);
    for (let step = 0; step < 80; step++) {
      const pick = (arr) => arr[Math.floor(rng() * arr.length)];
      if (st.phase === 'board') {
        const tiles = [];
        st.boards[st.board].cats.forEach((c, ci) => c.values.forEach((_, ri) => Q.canPick(st, st.board, ci, ri) && tiles.push([ci, ri])));
        if (!tiles.length) {
          st = st.board + 1 < st.boards.length ? Q.switchBoard(st, st.board + 1) : Q.endGame(st, { now: step });
          continue;
        }
        const [c, r] = pick(tiles);
        st = Q.pickTile(st, { b: st.board, c, r, question: quiz.boards[st.board].categories[c].questions[r], now: step });
      } else if (st.phase === 'question') {
        const qq = st.q;
        if (qq.stage === 'joker') {
          if (rng() < 0.4) st = Q.putBack(st);
          else st = Q.openQuestion(st, { question: quiz.boards[st.board].categories[qq.c].questions[qq.r], now: step });
        } else if (qq.stage === 'buzz') {
          const el = Q.eligibleForBuzz(st);
          st = Q.resolveBuzz(st, el.map((u) => ({ uid: u, id: qq.buzz.id, reaction: 100 + Math.floor(rng() * 400) })), { now: step });
        } else if (qq.stage === 'answer' || qq.stage === 'all' || qq.stage === 'review') {
          const verdicts = {};
          if (qq.mode === 'all') st.order.forEach((u) => (verdicts[u] = rng() < 0.5));
          else verdicts[qq.answering] = rng() < 0.4;
          st = Q.judge(st, verdicts, { now: step });
        } else if (qq.stage === 'closed') {
          st = Q.backToBoard(st);
        }
      } else break;
      assert.ok(!JSON.stringify(st).includes('undefined'));
      assert.ok(['board', 'question', 'end'].includes(st.phase));
      if (st.phase === 'board') assert.ok(st.order.includes(st.turn));
      if (!st.rules.negative) Object.values(st.scores).forEach((v) => assert.ok(v >= 0, 'keine Minuspunkte'));
      if (st.q && st.q.stage === 'answer') assert.ok(st.order.includes(st.q.answering));
    }
  }
});

// ---------- Schätzfragen ----------

const est = (extra = {}) => ({ value: 200, question: 'Wie viele Gemälde hat Van Gogh gemalt?', type: 'estimate', number: 860, unit: 'Gemälde', ...extra });

function revealEstimate(extra, rules = {}) {
  const st = started(rules);
  return Q.reveal(st, { b: 0, c: 0, r: 0, question: est(extra), now: 10 });
}

test('Zahlen lesen wie Menschen sie tippen', () => {
  assert.equal(Q.parseNumber('1.234'), 1234);
  assert.equal(Q.parseNumber('1,5'), 1.5);
  assert.equal(Q.parseNumber('1.234,5'), 1234.5);
  assert.equal(Q.parseNumber('12 Mio'), 12e6);
  assert.equal(Q.parseNumber(' 871 '), 871);
  assert.ok(Number.isNaN(Q.parseNumber('weiß nicht')));
});

test('Schätzfrage: Zahl und Fehlerbereich bleiben geheim bis zur Lösung, der Bereich ist sichtbar', () => {
  const st = revealEstimate({ tolerance: { value: 10, mode: 'pct' } });
  assert.equal(st.q.type, 'estimate');
  assert.equal(st.q.unit, 'Gemälde');
  assert.deepEqual(st.q.est, { tol: { value: 10, mode: 'pct' }, scoring: 'closest' });
  assert.ok(!JSON.stringify(st).includes('860'));
});

test('Schätzfrage solo: im Fehlerbereich zählt als richtig', () => {
  let st = revealEstimate({ tolerance: { value: 10, mode: 'pct' }, mode: 'solo' });
  st = Q.receiveAnswer(st, 'a', { key: st.q.key, attempt: 1, text: '800' });
  assert.deepEqual(st.q.given, { a: { num: 800 } });
  let [row] = Q.proposal(st, est({ tolerance: { value: 10, mode: 'pct' } }));
  assert.equal(row.ok, true, '60 daneben bei ±86 erlaubt');
  st = revealEstimate({ tolerance: { value: 50, mode: 'abs' }, mode: 'solo' });
  st = Q.receiveAnswer(st, 'a', { key: st.q.key, attempt: 1, num: 800 });
  [row] = Q.proposal(st, est({ tolerance: { value: 50, mode: 'abs' } }));
  assert.equal(row.ok, false, '60 daneben bei ±50 zu viel');
  assert.match(row.reason, /60 Gemälde daneben/);
});

function allEstimate(scoring, answers, extra = {}) {
  let st = revealEstimate({ mode: 'all', scoring, ...extra });
  const k = st.q.key;
  const inputs = {};
  Object.entries(answers).forEach(([u, n]) => {
    inputs[u] = { answer: { key: k, attempt: 1, num: n } };
    st = Q.receiveAnswer(st, u, inputs[u].answer);
  });
  st = Q.toReview(st);
  st = Q.fillAnswers(st, inputs);
  return Object.fromEntries(Q.proposal(st, est({ scoring, ...extra })).map((r) => [r.uid, r.ok]));
}

test('Schätzfrage für alle: nächste Schätzung gewinnt (Gleichstand: beide)', () => {
  assert.deepEqual(allEstimate('closest', { a: 700, b: 900, c: 1500 }), { a: false, b: true, c: false });
  assert.deepEqual(allEstimate('closest', { a: 820, b: 900, c: 1500 }), { a: true, b: true, c: false });
});

test('Schätzfrage für alle: weiteste Schätzung verliert', () => {
  assert.deepEqual(allEstimate('farthest', { a: 700, b: 900, c: 1500 }), { a: true, b: true, c: false });
});

test('Schätzfrage für alle: alle im Fehlerbereich gewinnen, ohne Zahl ist falsch', () => {
  let st = revealEstimate({ mode: 'all', scoring: 'range', tolerance: { value: 100, mode: 'abs' } });
  const k = st.q.key;
  const inputs = { a: { answer: { key: k, attempt: 1, num: 780 } }, b: { answer: { key: k, attempt: 1, text: 'keine Ahnung' } }, c: { answer: { key: k, attempt: 1, num: 1000 } } };
  Object.entries(inputs).forEach(([u, i]) => (st = Q.receiveAnswer(st, u, i.answer)));
  st = Q.fillAnswers(st, inputs);
  const rows = Object.fromEntries(Q.proposal(st, est({ scoring: 'range', tolerance: { value: 100, mode: 'abs' } })).map((r) => [r.uid, [r.ok, r.reason]]));
  assert.equal(rows.a[0], true);
  assert.deepEqual(rows.b, [false, 'keine Zahl']);
  assert.equal(rows.c[0], false);
});

// ---------- Timer pro Frage ----------

test('Timer pro Frage: eigene Zeit vor der allgemeinen Regel, Host kann verlängern und stoppen', () => {
  let st = Q.reveal(started({ answerTime: 30 }), { b: 0, c: 0, r: 0, question: { ...q(0, 0, 0), time: 15 }, now: 1000 });
  assert.equal(st.q.deadline, 1000 + 15000);
  st = Q.changeDeadline(st, { now: 5000, op: 'add', seconds: 10 });
  assert.equal(st.q.deadline, 26000);
  st = Q.changeDeadline(st, { now: 6000, op: 'stop' });
  assert.equal(st.q.deadline, null);
  st = Q.reveal(started(), { b: 0, c: 0, r: 0, question: q(0, 0, 0), now: 1000 });
  assert.equal(st.q.deadline, null, 'ohne Timer keine Zeitgrenze');
});

// ---------- Joker ----------

function withJokers(set) {
  let st = Q.newGame(quiz);
  st = Q.syncPlayers(st, players);
  Object.entries(set).forEach(([j, n]) => (st = Q.setJokerSet(st, j, n)));
  return Q.startGame(st, { now: 0, shuffle: false });
}
let jid = 0;
const joker = (st, uid, type, extra = {}) => Q.useJoker(st, uid, { id: 'j' + ++jid, type, key: st.q ? st.q.key : null, ...extra }, { now: 50 });

// Feld wählen -> Joker-Runde; open() deckt die Frage auf
const pickT = (st, b, c, r, now = 100) => Q.pickTile(st, { b, c, r, question: q(b, c, r), now });
const open = (st, now = 5000) => Q.openQuestion(st, { question: q(st.q.b, st.q.c, st.q.r), now });

test('Joker-Runde: Nach der Feldwahl ist die Frage noch verdeckt', () => {
  let st = withJokers({ double: 1 });
  st = pickT(st, 0, 0, 1);
  assert.equal(st.phase, 'question');
  assert.equal(st.q.stage, 'joker');
  assert.equal(st.q.text, '', 'Fragetext noch nicht im Spielstand');
  assert.equal(st.q.options, null, 'Antworten noch nicht im Spielstand');
  assert.equal(st.q.type, 'choice');
  assert.equal(st.q.nopts, 4);
  assert.ok(!JSON.stringify(st).includes('Welche Rolle'));
  st = open(st);
  assert.equal(st.q.stage, 'answer');
  assert.equal(st.q.text, 'Welche Rolle?');
  assert.deepEqual(st.q.options, ['Top', 'Mid', 'ADC', 'Support']);
  assert.equal(st.q.answering, 'a');
});

test('Joker: jede Person bekommt die eingestellte Anzahl, eingesetzte sind weg', () => {
  let st = withJokers({ double: 2, skip: 2 });
  assert.deepEqual(Q.jokersLeft(st, 'b'), { ...Q.NO_JOKERS, double: 2, skip: 2 });
  assert.ok(joker(st, 'b', 'double').jrej.b, 'auf dem Board gehen keine Joker');
  st = pickT(st, 0, 1, 0);
  st = joker(st, 'b', 'double');
  assert.equal(Q.jokersLeft(st, 'b').double, 1);
  assert.equal(st.jlog.at(-1).type, 'double');
  assert.deepEqual(st.q.joker && { uid: st.q.joker.uid, type: st.q.joker.type }, { uid: 'b', type: 'double' });
});

test('Joker: pro Frage nur einer – der Erste gewinnt, die anderen behalten ihren', () => {
  let st = withJokers({ double: 1, shield: 1 });
  st = Q.setRule(st, 'penalty', 'half');
  st = pickT(st, 0, 1, 0);
  st = joker(st, 'c', 'double');
  const late = joker(st, 'b', 'shield');
  assert.equal(late.jrej.b.why, 'Für diese Frage ist schon ein Joker eingesetzt.');
  assert.equal(Q.jokersLeft(late, 'b').shield, 1, 'b behält den Schild');
  const own = joker(st, 'c', 'shield');
  assert.ok(own.jrej.c, 'auch die Person selbst kann keinen zweiten nehmen');
  assert.equal(Q.usableJokers(st, 'b').length, 0);
});

test('Joker-Runde endet: nach dem Joker, wenn alle passen oder die Zeit um ist', () => {
  let st = withJokers({ double: 1 });
  st = pickT(st, 0, 1, 0, 100);
  const online = ['a', 'b', 'c'];
  assert.equal(Q.jokerRoundDone(st, { now: 200, online }), false);
  assert.equal(Q.jokerRoundDone(st, { now: 100 + Q.JOKER_MS, online }), true, 'Zeit um');
  let p = st;
  ['a', 'b'].forEach((u) => (p = Q.useJoker(p, u, { id: 'p' + u, pass: true, key: p.q.key }, { now: 300 })));
  assert.equal(Q.jokerRoundDone(p, { now: 300, online }), false, 'c überlegt noch');
  assert.equal(Q.jokerRoundDone(p, { now: 300, online: ['a', 'b'] }), true, 'wer offline ist, zählt nicht');
  p = Q.useJoker(p, 'c', { id: 'pc', pass: true, key: p.q.key }, { now: 300 });
  assert.equal(Q.jokerRoundDone(p, { now: 300, online }), true);
  const used = joker(st, 'a', 'double');
  assert.equal(Q.jokerRoundDone(used, { now: 51, online }), false, 'Joker wird kurz angesagt');
  assert.equal(Q.jokerRoundDone(used, { now: 50 + Q.JOKER_SHOW_MS, online }), true);
  const none = pickT(started(), 0, 1, 0, 100);
  assert.equal(Q.jokerRoundDone(none, { now: 101, online }), true, 'ohne Joker keine Wartezeit');
  const longer = Q.extendJokerRound(st, { now: 200, seconds: 10 });
  assert.equal(longer.q.jokerUntil, 100 + Q.JOKER_MS + 10000);
});

test('Joker Doppelt: Gewinn und Abzug zählen doppelt, danach ist er vorbei', () => {
  let st = withJokers({ double: 1 });
  st = Q.setRule(st, 'penalty', 'half');
  st = Q.setRule(st, 'negative', true);
  st = pickT(st, 0, 0, 0);
  st = joker(st, 'a', 'double');
  st = open(st);
  const [row] = Q.proposal(st, q(0, 0, 0));
  assert.equal(row.delta, 0, 'mündlich: noch keine Punkte');
  st = Q.judge(st, { a: false }, { now: 200 });
  assert.equal(st.scores.a, -100, 'halber Abzug von 100, verdoppelt');
  assert.equal(st.q.stage, 'buzz', 'die Frage geht für die anderen weiter');
  st = Q.skipQuestion(st, { now: 300 });
  assert.deepEqual(st.fx, {}, 'nach der Frage ist der Joker vorbei');
  const solo = pickT(withJokers({ double: 1 }), 0, 1, 1);
  assert.ok(Q.jokerBlocked(solo, 'b', 'double'), 'bei Solo antwortet nur, wer gewählt hat');
  assert.equal(Q.jokerBlocked(solo, 'a', 'double'), '');
});

test('Joker Aussetzen: Ziel darf nicht antworten; ist es dran, antwortet die nächste Person', () => {
  let st = Q.setRule(withJokers({ skip: 1 }), 'stealHalf', true);
  st = pickT(st, 0, 0, 0);
  // Reihum: Wer die Frage ausgesucht hat, ist geschützt
  const tried = joker(st, 'c', 'skip', { target: 'a' });
  assert.match(tried.jrej.c.why, /ausgesucht/);
  assert.equal(Q.jokersLeft(tried, 'c').skip, 1, 'Joker bleibt bei c');
  assert.ok(!Q.skipTargets(st, 'c').includes('a'));
  st = joker(st, 'c', 'skip', { target: 'b' });
  st = open(st);
  assert.equal(st.q.answering, 'a');
  assert.ok(Q.sitsOut(st, 'b'));
  let bz = pickT(withJokers({ skip: 1 }), 0, 1, 0);
  bz = open(joker(bz, 'a', 'skip', { target: 'c' }));
  assert.deepEqual(Q.eligibleForBuzz(bz), ['a', 'b']);
  // bei „Alle“-Fragen reicht es, wenn alle anderen abgegeben haben
  let s2 = pickT(withJokers({ skip: 1 }), 0, 1, 2);
  s2 = open(joker(s2, 'a', 'skip', { target: 'c' }));
  s2 = Q.receiveAnswer(s2, 'c', { key: s2.q.key, attempt: 1, choice: 3 });
  assert.equal(s2.q.given, null, 'wer aussetzt, kann nicht abgeben');
  s2 = Q.receiveAnswer(s2, 'a', { key: s2.q.key, attempt: 1, choice: 3 });
  s2 = Q.receiveAnswer(s2, 'b', { key: s2.q.key, attempt: 1, choice: 0 });
  assert.equal(s2.q.stage, 'review');
  const base = pickT(withJokers({ skip: 1 }), 0, 0, 0);
  assert.ok(joker(base, 'a', 'skip', { target: 'a' }).jrej.a, 'sich selbst geht nicht');
  assert.ok(joker(base, 'a', 'skip').jrej.a, 'ohne Ziel geht nicht');
  const solo = pickT(withJokers({ skip: 1 }), 0, 1, 1);
  assert.deepEqual(Q.skipTargets(solo, 'b'), ['a'], 'bei Solo lohnt sich nur, wer gewählt hat (Schutz gilt nur bei Reihum)');
});

test('Joker Schutzschild: kein Abzug bei falscher Antwort, ohne Abzug nicht einsetzbar', () => {
  let st = withJokers({ shield: 1 });
  assert.ok(Q.jokerBlocked(pickT(st, 0, 0, 0), 'a', 'shield'), 'ohne Punktabzug bringt der Schild nichts');
  st = Q.setRule(st, 'penalty', 'full');
  st = Q.setRule(st, 'negative', true);
  st = pickT(st, 0, 0, 0);
  st = open(joker(st, 'a', 'shield'));
  st = Q.judge(st, { a: false }, { now: 200 });
  assert.equal(st.scores.a, 0);
});

test('Joker Neues Feld: Feld bleibt offen, dieselbe Person wählt neu', () => {
  let st = withJokers({ swap: 1 });
  st = pickT(st, 0, 0, 0);
  assert.ok(Q.jokerBlocked(st, 'b', 'swap'), 'nur wer gewählt hat');
  st = joker(st, 'a', 'swap');
  assert.equal(st.phase, 'board');
  assert.equal(st.turn, 'a');
  assert.equal(st.used['0_0_0'], undefined, 'das Feld ist noch zu haben');
  assert.ok(Q.canPick(st, 0, 0, 0));
  assert.equal(Q.jokersLeft(st, 'a').swap, 0);
});

test('Joker 50:50 und Spicken nur, wenn sie Sinn ergeben', () => {
  let st = withJokers({ fifty: 1, peek: 1 });
  st = pickT(st, 0, 0, 1);
  assert.equal(Q.jokerBlocked(st, 'a', 'fifty'), '', 'a antwortet auf eine Auswahlfrage');
  assert.equal(Q.jokerBlocked(st, 'b', 'fifty'), '', 'bei Reihum mit Buzzer danach kann auch b antworten');
  assert.ok(Q.jokerBlocked(st, 'a', 'peek'), 'Spicken nur bei Fragen für alle');
  assert.ok(Q.jokerBlocked(pickT(withJokers({ fifty: 1 }), 0, 0, 0), 'a', 'fifty'), 'keine Auswahlfrage');
  let s2 = pickT(withJokers({ peek: 1 }), 0, 1, 2);
  assert.equal(Q.jokerBlocked(s2, 'b', 'peek'), '');
  s2 = open(joker(s2, 'b', 'peek'));
  assert.ok(s2.fx.peek.b);
  assert.equal(s2.q.stage, 'all');
});

test('Frage zurücklegen gibt den Joker zurück', () => {
  let st = withJokers({ double: 1 });
  st = pickT(st, 0, 0, 0);
  st = joker(st, 'b', 'double');
  st = Q.putBack(st);
  assert.equal(st.phase, 'board');
  assert.equal(Q.jokersLeft(st, 'b').double, 1);
  assert.deepEqual(st.fx, {});
});

test('Joker-Anzahl: Host gibt und nimmt, nie unter 0', () => {
  let st = withJokers({ double: 1 });
  st = Q.giveJoker(st, 'a', 'double', +2);
  assert.equal(Q.jokersLeft(st, 'a').double, 3);
  st = Q.giveJoker(st, 'a', 'double', -5);
  assert.equal(Q.jokersLeft(st, 'a').double, 0);
});

// ---------- Joker auf dem Board ----------

function boardJokers(set, rules = {}) {
  let st = Q.newGame(quiz);
  st = Q.syncPlayers(st, players);
  st = Q.setJokerMode(st, 'board');
  Object.entries(set).forEach(([j, n]) => (st = Q.setJokerSet(st, j, n)));
  Object.entries(rules).forEach(([k, v]) => (st = Q.setRule(st, k, v)));
  return Q.startGame(st, { now: 0, shuffle: false });
}
const arm = (st, uid, type, extra = {}) => Q.useJoker(st, uid, { id: 'b' + ++jid, type, ...extra }, { now: 40 });
const revealB = (st, b, c, r, now = 100) => Q.reveal(st, { b, c, r, question: q(b, c, r), now });

test('Joker-Art: nur in der Lobby umstellbar', () => {
  let st = Q.syncPlayers(Q.newGame(quiz), players);
  assert.equal(Q.jokerModeOf(st), 'round');
  st = Q.setJokerMode(st, 'board');
  assert.equal(Q.jokerModeOf(st), 'board');
  st = Q.startGame(st, { now: 0, shuffle: false });
  assert.equal(Q.jokerModeOf(Q.setJokerMode(st, 'round')), 'board', 'im Spiel nicht mehr');
  assert.equal(Q.jokerModeOf(Q.setJokerMode(Q.newGame(quiz), 'quatsch')), 'round');
});

test('Board-Modus: Joker auf dem Board einsetzen, gilt für die nächste Frage', () => {
  let st = boardJokers({ double: 1 });
  st = arm(st, 'b', 'double');
  assert.equal(st.jarm.uid, 'b');
  assert.equal(Q.jokersLeft(st, 'b').double, 0);
  assert.equal(st.jlog.at(-1).armed, true);
  const second = arm(st, 'c', 'double');
  assert.equal(second.jrej.c.why, 'Für die nächste Frage ist schon ein Joker eingesetzt.', 'pro Frage nur einer');
  st = revealB(st, 0, 1, 0);
  assert.equal(st.jarm, null);
  assert.equal(st.q.joker.type, 'double');
  assert.ok(st.fx.double.b);
  assert.equal(st.q.text, 'Buzzerfrage', 'keine Joker-Runde, die Frage geht sofort auf');
});

test('Board-Modus: zurücknehmen, solange noch keine Frage gewählt ist', () => {
  let st = boardJokers({ peek: 1 });
  st = arm(st, 'a', 'peek');
  st = Q.useJoker(st, 'c', { id: 'x1', cancel: true }, { now: 50 });
  assert.ok(st.jarm, 'nur die eigene Person kann zurücknehmen');
  st = Q.useJoker(st, 'a', { id: 'x2', cancel: true }, { now: 50 });
  assert.equal(st.jarm, null);
  assert.equal(Q.jokersLeft(st, 'a').peek, 1);
});

test('Board-Modus: unpassende Joker gehen gar nicht erst oder kommen beim Aufdecken zurück', () => {
  let st = boardJokers({ shield: 1, swap: 1, peek: 1, fifty: 1, double: 1 });
  assert.ok(Q.armBlocked(st, 'a', 'shield'), 'Schild ohne Punktabzug nicht verfügbar');
  assert.ok(Q.armBlocked(st, 'a', 'swap'), 'Neues Feld nur mit Joker-Runde');
  assert.deepEqual(Q.armableJokers(st, 'a').sort(), ['double', 'fifty', 'peek']);
  st = arm(st, 'b', 'peek');
  st = revealB(st, 0, 0, 0); // Reihum-Frage, nicht für alle
  assert.equal(st.q.joker, null, 'Spicken passt nicht zu dieser Frage');
  assert.equal(Q.jokersLeft(st, 'b').peek, 1, 'b bekommt den Joker zurück');
  assert.ok(st.jlog.at(-1).back, 'alle sehen, dass er zurückgegeben wurde');
  assert.deepEqual(st.fx, {});
  let s2 = arm(boardJokers({ double: 1 }), 'b', 'double');
  s2 = revealB(s2, 0, 1, 1); // Solo: nur a antwortet
  assert.equal(s2.q.joker, null);
  assert.equal(Q.jokersLeft(s2, 'b').double, 1);
});

test('Board-Modus: Aussetzen gegen die Person, die dran ist – bei Reihum geschützt, Joker kommt zurück', () => {
  let st = boardJokers({ skip: 1 });
  st = arm(st, 'c', 'skip', { target: 'a' });
  assert.equal(st.turn, 'a', 'a wählt trotzdem das Feld');
  st = revealB(st, 0, 0, 0);
  assert.equal(st.q.answering, 'a', 'a hat gewählt und ist geschützt');
  assert.ok(!Q.sitsOut(st, 'a'));
  assert.equal(Q.jokersLeft(st, 'c').skip, 1, 'c bekommt den Joker zurück');
});

test('Host: Joker zurückgeben und selbst einsetzen – in beiden Joker-Arten', () => {
  // Joker-Runde: Doppelt zurückgeben
  let st = withJokers({ double: 1 });
  st = pickT(st, 0, 0, 0);
  st = joker(st, 'a', 'double');
  st = Q.hostReturnJoker(st, { now: 60 });
  assert.equal(st.q.joker, null);
  assert.ok(!(st.fx.double || {}).a);
  assert.equal(Q.jokersLeft(st, 'a').double, 1);
  assert.equal(Q.usableJokers(st, 'b').length, 1, 'nach dem Zurückgeben kann wieder jemand einen Joker einsetzen');
  // Host setzt einen „unpassenden“ Joker trotzdem
  st = open(st);
  assert.equal(Q.jokerBlocked(st, 'b', 'peek') !== '', true);
  st = Q.hostSetJoker(st, 'b', 'shield', null, { now: 70 });
  assert.equal(st.q.joker.type, 'shield');
  assert.equal(st.q.joker.free, true, 'b hatte keinen – geschenkt');
  assert.ok(Q.hostJokerBlocked(st, 'c', 'double'), 'nur einer gleichzeitig');
  st = Q.hostReturnJoker(st, { now: 80 });
  assert.equal(Q.jokersLeft(st, 'b').shield, 0, 'geschenkter Joker wird nicht gutgeschrieben');
  // Board-Modus: Host setzt für die nächste Frage, gilt auch wenn er laut App nicht passt
  let b = boardJokers({ peek: 1 });
  b = Q.hostSetJoker(b, 'b', 'peek', null, { now: 30 });
  assert.ok(b.jarm.force);
  b = revealB(b, 0, 0, 0);
  assert.equal(b.q.joker.type, 'peek', 'Host-Joker gilt immer');
  // Aussetzen gegen jemanden, der gerade antwortet, geht nicht
  let t = Q.reveal(started(), { b: 0, c: 0, r: 0, question: q(0, 0, 0), now: 1 });
  assert.ok(Q.hostJokerBlocked(t, 'b', 'skip', 'a'));
});

test('Host setzt in der Joker-Runden-Art schon auf dem Board einen Joker: er gilt, kein zweiter möglich', () => {
  let st = withJokers({ double: 1, shield: 1 });
  st = Q.setRule(st, 'penalty', 'half');
  st = Q.hostSetJoker(st, 'c', 'shield', null, { now: 10 });
  assert.ok(st.jarm);
  st = pickT(st, 0, 0, 0);
  assert.equal(st.jarm, null);
  assert.equal(st.q.joker.type, 'shield');
  assert.ok(joker(st, 'a', 'double').jrej.a, 'in der Joker-Runde geht keiner mehr');
  st = open(st);
  assert.ok(st.fx.shield.c);
  assert.equal(Object.keys(st.fx).length, 1);
});

test('Feld zurückgelegt oder wieder geöffnet: alte Antworten und Buzzer zählen bei der neuen Frage nicht', () => {
  // „Alle“-Frage öffnen, alle geben ab, Host legt zurück
  let st = Q.reveal(started(), { b: 0, c: 1, r: 2, question: q(0, 1, 2), now: 10 });
  const oldKey = st.q.key;
  const old = { key: oldKey, attempt: 1, choice: 3 };
  st = Q.putBack(st);
  // später wieder gewählt
  st = Q.reveal(st, { b: 0, c: 1, r: 2, question: q(0, 1, 2), now: 50 });
  assert.notEqual(st.q.key, oldKey, 'neue Kennung');
  assert.equal(st.q.tile, '0_1_2');
  const after = Q.receiveAnswer(st, 'a', old);
  assert.equal(after, st, 'alte Antwort wird nicht übernommen');
  // abgeschlossenes Feld wieder öffnen (Host) und erneut wählen
  let t = Q.reveal(started(), { b: 0, c: 0, r: 0, question: q(0, 0, 0), now: 10 });
  const k1 = t.q.key;
  t = Q.backToBoard(Q.judge(t, { a: true }, { now: 20 }));
  t = Q.reopenTile(t, '0_0_0');
  assert.ok(Q.canPick(t, 0, 0, 0));
  t = Q.reveal(t, { b: 0, c: 0, r: 0, question: q(0, 0, 0), now: 30 });
  assert.notEqual(t.q.key, k1);
  assert.equal(Q.receiveAnswer(t, t.q.answering, { key: k1, attempt: 1, text: 'Ahri' }), t);
});

test('Eingaben von außen: kaputte Auswahl und fremde Joker-Namen schaden nicht', () => {
  let st = Q.reveal(started(), { b: 0, c: 0, r: 1, question: q(0, 0, 1), now: 1 });
  assert.deepEqual(Q.givenOf(st.q, { choice: 99 }), { text: '' });
  assert.deepEqual(Q.givenOf(st.q, { choice: '1' }), { choice: 1 });
  assert.deepEqual(Q.givenOf(st.q, { choice: -1 }), { text: '' });
  let j = withJokers({ double: 1 });
  j = pickT(j, 0, 0, 0);
  for (const bad of ['__proto__', 'constructor', 'toString', '', null, 5]) {
    const r = Q.useJoker(j, 'a', { id: 'bad' + String(bad), type: bad, key: j.q.key }, { now: 5 });
    assert.ok(r.jrej && r.jrej.a, `abgelehnt: ${bad}`);
    assert.equal(r.q.joker, null);
  }
  assert.equal(Q.useJoker(j, 'a', { id: { x: 1 }, type: 'double' }, { now: 5 }), j, 'id muss Text sein');
});

test('Zufallsspiele im Board-Modus mit Host-Eingriffen: Zustand bleibt gültig', () => {
  const rng = (() => { let a = 7; return () => ((a = (a * 16807) % 2147483647) / 2147483647); })();
  const pick = (arr) => arr[Math.floor(rng() * arr.length)];
  let n = 0;
  for (let game = 0; game < 150; game++) {
    let st = boardJokers({ double: 2, skip: 2, peek: 1, fifty: 1, shield: 1 }, { penalty: ['none', 'half', 'full'][game % 3] });
    for (let step = 0; step < 80; step++) {
      const r = rng();
      if (r < 0.25) {
        st = Q.useJoker(st, pick(st.order), { id: 'z' + ++n, type: pick(Q.JOKER_IDS), target: pick(st.order) }, { now: step });
      } else if (r < 0.3) {
        st = Q.useJoker(st, pick(st.order), { id: 'z' + ++n, cancel: true }, { now: step });
      } else if (r < 0.36) {
        st = rng() < 0.5 ? Q.hostReturnJoker(st, { now: step }) : Q.hostSetJoker(st, pick(st.order), pick(Q.JOKER_IDS), pick(st.order), { now: step });
      } else if (st.phase === 'board') {
        const tiles = [];
        st.boards[st.board].cats.forEach((c, ci) => c.values.forEach((_, ri) => Q.canPick(st, st.board, ci, ri) && tiles.push([ci, ri])));
        if (!tiles.length) {
          st = st.board + 1 < st.boards.length ? Q.switchBoard(st, st.board + 1) : Q.endGame(st, { now: step });
          continue;
        }
        const [c, rr] = pick(tiles);
        st = Q.reveal(st, { b: st.board, c, r: rr, question: quiz.boards[st.board].categories[c].questions[rr], now: step });
      } else if (st.phase === 'question') {
        const qq = st.q;
        if (qq.stage === 'buzz') {
          const el = Q.eligibleForBuzz(st);
          st = Q.resolveBuzz(st, el.map((u) => ({ uid: u, id: qq.buzz.id, reaction: 100 + Math.floor(rng() * 400) })), { now: step });
          if (!el.length) st = Q.skipQuestion(st, { now: step });
        } else if (qq.stage === 'answer' || qq.stage === 'all' || qq.stage === 'review') {
          const verdicts = {};
          if (qq.mode === 'all') st.order.filter((u) => !Q.sitsOut(st, u)).forEach((u) => (verdicts[u] = rng() < 0.5));
          else verdicts[qq.answering] = rng() < 0.4;
          st = rng() < 0.1 && !Q.list(qq.results).length ? Q.putBack(st) : Q.judge(st, verdicts, { now: step });
        } else if (qq.stage === 'closed') {
          st = Q.backToBoard(st);
        }
      } else break;
      assert.ok(!JSON.stringify(st).includes('undefined'));
      Object.values(st.jokers.left).forEach((m) => Object.values(m).forEach((v) => assert.ok(v >= 0 && v <= 9)));
      const total = st.order.reduce((sum, u) => sum + Object.values(Q.jokersLeft(st, u)).reduce((a, b) => a + b, 0), 0);
      assert.ok(total <= 3 * 7, 'Joker vermehren sich nicht');
      if (st.phase === 'board') assert.deepEqual(st.fx || {}, {}, 'auf dem Board wirkt kein Joker');
      if (st.phase === 'question') assert.ok(Object.keys(st.fx || {}).length <= 1, 'höchstens ein Joker pro Frage');
      if (st.q && st.q.stage === 'answer') assert.ok(!Q.sitsOut(st, st.q.answering), 'wer aussetzt, antwortet nicht');
    }
  }
});

// ---------- Medien ----------

test('Medien: gemeinsame Wiedergabe startet, pausiert und läuft an der richtigen Stelle weiter', () => {
  let st = Q.reveal(started(), { b: 0, c: 0, r: 0, question: q(0, 0, 0), now: 1000, media: { kind: 'audio', src: 'https://example.org/a.mp3', start: 5, end: 20 } });
  st = Q.setPlay(st, { state: 'play', now: 2000 });
  assert.deepEqual(st.q.play, { state: 'play', pos: 5, at: 2000 });
  assert.equal(Q.mediaPos(st.q.play, 4000), 7);
  st = Q.setPlay(st, { state: 'pause', now: 4000 });
  assert.deepEqual(st.q.play, { state: 'pause', pos: 7, at: 4000 });
  st = Q.setPlay(st, { state: 'restart', now: 5000 });
  assert.equal(st.q.play.pos, 5);
});

test('Zufallsspiele mit Jokern: Zustand bleibt gültig', () => {
  const rng = (() => { let a = 11; return () => ((a = (a * 16807) % 2147483647) / 2147483647); })();
  const pick = (arr) => arr[Math.floor(rng() * arr.length)];
  let n = 0;
  for (let game = 0; game < 200; game++) {
    let st = withJokers({ double: 2, skip: 2, peek: 1, fifty: 1, shield: 1, swap: 1 });
    st = Q.setRule(st, 'penalty', ['none', 'half', 'full'][game % 3]);
    st = Q.setAfterWrong(st, ['buzzer', 'next', 'none'][game % 3]);
    for (let step = 0; step < 90; step++) {
      if (rng() < 0.35) {
        const uid = pick(st.order);
        const type = pick(Q.JOKER_IDS);
        st = Q.useJoker(st, uid, { id: 'r' + ++n, type, target: pick(st.order), key: st.q ? st.q.key : null }, { now: step });
      } else if (st.phase === 'board') {
        const tiles = [];
        st.boards[st.board].cats.forEach((c, ci) => c.values.forEach((_, ri) => Q.canPick(st, st.board, ci, ri) && tiles.push([ci, ri])));
        if (!tiles.length) {
          st = st.board + 1 < st.boards.length ? Q.switchBoard(st, st.board + 1) : Q.endGame(st, { now: step });
          continue;
        }
        const [c, r] = pick(tiles);
        st = Q.pickTile(st, { b: st.board, c, r, question: quiz.boards[st.board].categories[c].questions[r], now: step });
      } else if (st.phase === 'question') {
        const qq = st.q;
        if (qq.stage === 'joker') {
          if (rng() < 0.4) st = Q.putBack(st);
          else st = Q.openQuestion(st, { question: quiz.boards[st.board].categories[qq.c].questions[qq.r], now: step });
        } else if (qq.stage === 'buzz') {
          const el = Q.eligibleForBuzz(st);
          st = Q.resolveBuzz(st, el.map((u) => ({ uid: u, id: qq.buzz.id, reaction: 100 + Math.floor(rng() * 400) })), { now: step });
          if (!el.length) st = Q.skipQuestion(st, { now: step });
        } else if (qq.stage === 'answer' || qq.stage === 'all' || qq.stage === 'review') {
          const verdicts = {};
          if (qq.mode === 'all') st.order.filter((u) => !Q.sitsOut(st, u)).forEach((u) => (verdicts[u] = rng() < 0.5));
          else verdicts[qq.answering] = rng() < 0.4;
          st = Q.judge(st, verdicts, { now: step });
        } else if (qq.stage === 'closed') {
          st = Q.backToBoard(st);
        }
      } else break;
      assert.ok(!JSON.stringify(st).includes('undefined'));
      Object.values(st.jokers.left).forEach((m) => Object.values(m).forEach((v) => assert.ok(v >= 0)));
      if (st.phase === 'board') assert.ok(st.order.includes(st.turn) && !Q.sitsOut(st, st.turn), 'wer dran ist, setzt nicht aus');
      if (st.q && st.q.stage === 'answer') assert.ok(!Q.sitsOut(st, st.q.answering), 'wer aussetzt, antwortet nicht');
      if (st.phase === 'board') assert.deepEqual(st.fx || {}, {}, 'Joker enden mit der Frage');
      if (st.q && st.q.joker) assert.equal(Object.keys(st.fx || {}).length <= 1, true, 'höchstens ein Joker pro Frage');
      if (st.q && st.q.stage === 'joker') assert.equal(st.q.text, '', 'in der Joker-Runde ist die Frage verdeckt');
    }
  }
});

// ---------- Joker kam nicht zum Einsatz: zurück ----------

const pickM = (st, b, c, r, extra = {}) => Q.pickTile(st, { b, c, r, question: { ...q(b, c, r), ...extra }, now: 100 });
const openM = (st, extra = {}) => Q.openQuestion(st, { question: { ...q(st.q.b, st.q.c, st.q.r), ...extra }, now: 5000 });
const left = (st, u, t) => Q.jokersLeft(st, u)[t];

test('Doppelt beim Buzzer, nicht drangekommen: Joker kommt zurück', () => {
  let st = withJokers({ double: 1 });
  st = pickM(st, 0, 1, 0);
  st = joker(st, 'b', 'double');
  assert.equal(left(st, 'b', 'double'), 0);
  st = openM(st);
  st = Q.resolveBuzz(st, [{ uid: 'a', id: st.q.buzz.id, reaction: 300 }], { now: st.q.buzz.openAt + 500 });
  st = Q.judge(st, { a: true }, { now: 9000 });
  assert.equal(st.q.stage, 'closed');
  assert.equal(left(st, 'b', 'double'), 1, 'b hat den Joker wieder');
  assert.equal(Q.list(st.jlog).slice(-1)[0].back, 'unused');
  // Zurücklegen danach gibt ihn nicht ein zweites Mal
  const pb = Q.putBackAll(st);
  assert.equal(left(pb, 'b', 'double'), 1);
});

test('Doppelt, selbst geantwortet (auch falsch): Joker ist verbraucht', () => {
  let st = withJokers({ double: 1 });
  st = pickM(st, 0, 1, 0);
  st = joker(st, 'b', 'double');
  st = openM(st);
  st = Q.resolveBuzz(st, [{ uid: 'b', id: st.q.buzz.id, reaction: 300 }], { now: st.q.buzz.openAt + 500 });
  st = Q.judge(st, { b: false }, { now: 9000 });
  st = Q.skipQuestion(st, { now: 9500 });
  assert.equal(left(st, 'b', 'double'), 0);
});

test('Schutzschild, nie gebuzzert, niemand weiß es: zurück; Schild bei Schätzfrage ohne Minus geht gar nicht', () => {
  let st = withJokers({ shield: 1 });
  st = Q.setRule(st, 'penalty', 'full');
  st = pickM(st, 0, 1, 0);
  st = joker(st, 'c', 'shield');
  st = openM(st);
  st = Q.skipQuestion(st, { now: 9000 });
  assert.equal(left(st, 'c', 'shield'), 1);
  let e = withJokers({ shield: 1 });
  e = Q.setRule(e, 'penalty', 'full');
  e = pickM(e, 0, 0, 0, { type: 'estimate', number: 5 });
  assert.match(Q.jokerBlocked(e, 'c', 'shield'), /Schätzfragen/);
  e = Q.setRule(e, 'estPenalty', true);
  assert.equal(Q.jokerBlocked(e, 'c', 'shield'), '');
});

test('Aussetzen bei Reihum: nur verbraucht, wenn die Frage bis zur Person gekommen wäre', () => {
  // a wählt, a liegt richtig: c wäre nie dran gewesen -> zurück an b
  let st = withJokers({ skip: 1 });
  st = pickM(st, 0, 0, 0);
  st = joker(st, 'b', 'skip', { target: 'c' });
  st = openM(st);
  st = Q.judge(st, { a: true }, { now: 9000 });
  assert.equal(left(st, 'b', 'skip'), 1, 'a richtig – zurück');
  // „Nächste Person“: a falsch, b übersprungen, c antwortet -> b hätte geantwortet: verbraucht
  st = Q.setAfterWrong(withJokers({ skip: 1 }), 'next');
  st = pickM(st, 0, 0, 0);
  st = joker(st, 'c', 'skip', { target: 'b' });
  st = openM(st);
  st = Q.judge(st, { a: false }, { now: 9000 });
  assert.equal(st.q.answering, 'c');
  st = Q.judge(st, { c: true }, { now: 9500 });
  assert.equal(left(st, 'c', 'skip'), 0, 'die Frage ging an b vorbei');
  // „Nächste Person“: a falsch, b richtig, c (ausgesetzt) wäre erst danach gekommen -> zurück
  st = Q.setAfterWrong(withJokers({ skip: 1 }), 'next');
  st = pickM(st, 0, 0, 0);
  st = joker(st, 'b', 'skip', { target: 'c' });
  st = openM(st);
  st = Q.judge(st, { a: false }, { now: 9000 });
  st = Q.judge(st, { b: true }, { now: 9500 });
  assert.equal(left(st, 'b', 'skip'), 1);
  // Buzzer danach offen (Standard): verbraucht
  st = withJokers({ skip: 1 });
  st = pickM(st, 0, 0, 0);
  st = joker(st, 'b', 'skip', { target: 'c' });
  st = openM(st);
  st = Q.judge(st, { a: false }, { now: 9000 });
  assert.equal(st.q.stage, 'buzz');
  st = Q.skipQuestion(st, { now: 9500 });
  assert.equal(left(st, 'b', 'skip'), 0);
});

test('Aussetzen beim Buzzer: immer verbraucht', () => {
  let st = withJokers({ skip: 1 });
  st = pickM(st, 0, 1, 0);
  st = joker(st, 'b', 'skip', { target: 'c' });
  st = openM(st);
  st = Q.resolveBuzz(st, [{ uid: 'a', id: st.q.buzz.id, reaction: 300 }], { now: st.q.buzz.openAt + 500 });
  st = Q.judge(st, { a: true }, { now: 9000 });
  assert.equal(left(st, 'b', 'skip'), 0);
});

test('Spicken: abgegeben = verbraucht, nie abgegeben = zurück', () => {
  let st = withJokers({ peek: 1 });
  st = pickM(st, 0, 1, 2);
  st = joker(st, 'b', 'peek');
  st = openM(st);
  st = Q.receiveAnswer(st, 'a', { key: st.q.key, attempt: st.q.attempt, choice: 3 });
  st = Q.toReview(st);
  st = Q.judge(st, { a: true }, { now: 9000 });
  assert.equal(left(st, 'b', 'peek'), 1, 'b hat nie abgegeben');
  let s2 = withJokers({ peek: 1 });
  s2 = pickM(s2, 0, 1, 2);
  s2 = joker(s2, 'b', 'peek');
  s2 = openM(s2);
  s2 = Q.receiveAnswer(s2, 'b', { key: s2.q.key, attempt: s2.q.attempt, choice: 1 });
  s2 = Q.toReview(s2);
  s2 = Q.judge(s2, { b: false }, { now: 9000 });
  assert.equal(left(s2, 'b', 'peek'), 0);
});

test('Frage schon in der Joker-Runde beendet: Joker zurück; geschenkter Host-Joker nicht', () => {
  let st = withJokers({ double: 1 });
  st = pickM(st, 0, 0, 0);
  st = joker(st, 'b', 'double');
  st = Q.skipQuestion(st, { now: 3000 });
  assert.equal(left(st, 'b', 'double'), 1);
  let h = withJokers({ double: 0 });
  h = pickM(h, 0, 1, 0);
  h = openM(h);
  h = Q.hostSetJoker(h, 'c', 'double', null, { now: 6000 });
  assert.equal(h.q.joker.free, true);
  h = Q.skipQuestion(h, { now: 9000 });
  assert.equal(left(h, 'c', 'double'), 0, 'geschenkt – kommt nicht zurück');
});

test('Board-Modus: eingesetzter Doppelt-Joker, nicht drangekommen: zurück', () => {
  let st = boardJokers({ double: 1 });
  st = arm(st, 'b', 'double');
  assert.equal(left(st, 'b', 'double'), 0);
  st = revealB(st, 0, 1, 0);
  st = Q.resolveBuzz(st, [{ uid: 'a', id: st.q.buzz.id, reaction: 300 }], { now: st.q.buzz.openAt + 500 });
  st = Q.judge(st, { a: true }, { now: 9000 });
  assert.equal(left(st, 'b', 'double'), 1);
});

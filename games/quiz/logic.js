// games/quiz/logic.js – die reine Spiellogik der Quizwand (Jeopardy-Prinzip).
//
// Der Host (Moderator) ist die einzige Instanz, die den Spielstand schreibt. Seine App
// rechnet mit diesen Funktionen und legt das Ergebnis unter rooms/<id>/st ab.
// Fragen und Antworten liegen NUR auf dem Gerät des Hosts; in den Spielstand kommt eine
// Frage erst, wenn sie aufgedeckt wird – und die Lösung nur, wenn der Host sie zeigt.
//
// st = {
//   v, phase: 'lobby'|'board'|'question'|'end',
//   order: [uid], turn: uid, scores: {uid: n},
//   rules: {...}, afterWrong: 'buzzer'|'next'|'none',
//   board: 0, boards: [{ title, mult, cats: [{ name, values: [..], filled: [..] }] }],
//   used: { 'b_c_r': { done: true, v?: gespielter Wert, by?: uid, ok?: [uid] } },
//   q: null | { key, b, c, r, cat, value, text, media, type, options, unit, est, time, mode, picker, stage,
//               answering, attempt, tried, buzz, deadline, given, results, winner, solution, play,
//               full, nhints, hintStep, hints: [{ text, media }], hv: { uid: Hinweise beim Abgeben } },
//     value ist der aktuelle Wert: full (Feldwert) minus hintStep je aufgedecktem Hinweis.
//   history: [{ label, scores }], lastPickAt,
//   jokers: { set: {typ: anzahl}, left: { uid: {typ: anzahl} } },   // Joker je Person
//   fx: { double|skip|shield|peek|fifty: { uid: true } },           // Joker-Wirkung für die nächste/aktuelle Frage
//   jlog: [{ id, type, uid, target, at }], jseen: { uid: letzteJokerId }
//   teams: { list: [{ id, members: [uid] }], fixed, keep, size },   // Teams (siehe „Teams“)
//   duelJ: { uid: anzahl }, duel: null | {...},                     // Duell-Joker und laufendes Duell
//   kingPaid: [{ uid, b, c, bonus }]                                 // ausgezahlte Königsboni
// }

export const MODES = ['turn', 'buzzer', 'solo', 'all'];
export const MODE_LABEL = { turn: 'Reihum', buzzer: 'Buzzer', solo: 'Solo', all: 'Alle' };
export const MODE_HELP = {
  turn: 'Wer dran ist, antwortet. Bei falscher Antwort geht es weiter wie eingestellt.',
  buzzer: 'Alle dürfen buzzern, die schnellste Reaktion antwortet.',
  solo: 'Nur wer dran ist, darf antworten. Kein Wegschnappen.',
  all: 'Alle antworten gleichzeitig. Jede richtige Antwort bekommt Punkte.',
};

export const DEFAULT_RULES = {
  penalty: 'none', // 'none' | 'half' | 'full'
  negative: false,
  stealHalf: false,
  winnerPicks: false,
  earlyLock: false,
  answerTime: 0, // Sekunden, 0 = aus
  teamSplit: false, // Kurzzeit-Teams: Punkte unter den Mitgliedern teilen statt jedem die vollen
  finalN: 0, // Endspurt: ab so vielen offenen Fragen auf dem Board zählen sie mehr (0 = aus)
  finalKind: 'mult', // 'mult' = mal finalAmount, 'plus' = plus finalAmount Punkte
  finalAmount: 2,
  kingBonus: 0, // Königin/König der Kategorie: Bonus am Spielende (0 = aus)
  pickBy: 'host', // Wer Fragen öffnet: 'host' = nur der Host, 'turn' = wer dran ist
  intros: 'first', // Erklärung einer Kategorie: 'first' = vor der ersten Frage, 'always' = vor jeder, 'off'
  estPenalty: false, // Schätzfragen können Minuspunkte geben (sonst nie)
  timeUpAuto: false, // Zeit um: Frage sofort beenden (sonst entscheidet der Host)
  // Fair-Play (siehe fair.js): standardmäßig an, einzeln abschaltbar
  fairWatch: true, // Host sieht, wer während einer Frage das Fenster verlässt oder kopiert
  fairBlur: true, // Frage verschwimmt, solange das Quiz-Fenster nicht aktiv ist
  fairCopy: true, // Fragen lassen sich nicht markieren, kopieren oder per Rechtsklick suchen
};

/** Erlaubte Werte der Text-Regeln. */
const RULE_VALUES = { penalty: ['none', 'half', 'full'], finalKind: ['mult', 'plus'], pickBy: ['host', 'turn'], intros: ['first', 'always', 'off'] };

export const QTYPES = ['text', 'choice', 'estimate'];
export const QTYPE_LABEL = { text: 'Freitext', choice: 'Auswahl', estimate: 'Schätzfrage' };
export const EST_SCORING = {
  closest: 'Nächste Schätzung gewinnt',
  farthest: 'Weiteste Schätzung verliert',
  range: 'Alle im Fehlerbereich gewinnen',
  rank: 'Rangliste: je näher, desto mehr Punkte',
  tiers: 'Stufen nach Abstand (z. B. 10 %, 20 %, 30 %)',
};
/** Stufen für „Stufen nach Abstand“: bis d daneben gibt es p Prozent der Punkte. */
export const DEFAULT_TIERS = { mode: 'pct', steps: [{ d: 10, p: 100 }, { d: 20, p: 60 }, { d: 30, p: 30 }] };

/** Team-Fragen: wie ein Team Punkte holt. */
export const TEAM_KINDS = {
  all: 'Alle im Team müssen richtig liegen',
  count: 'Punkte anteilig nach richtigen Antworten im Team',
  same: 'Alle im Team müssen dasselbe schreiben',
  relay: 'Buzzer-Staffel: Wer buzzert, antwortet nicht selbst',
};
export const TEAM_SHORT = { all: 'Alle richtig', count: 'Anteilig', same: 'Gleiche Antwort', relay: 'Buzzer-Staffel' };
export const isTeamKind = (k) => typeof k === 'string' && Object.prototype.hasOwnProperty.call(TEAM_KINDS, k);

/**
 * Joker und was sie tun. Eingesetzt werden sie in der Joker-Runde: nach der Feldwahl,
 * bevor die Frage aufgeht. Pro Frage geht nur ein Joker – wer zuerst einsetzt.
 */
export const JOKERS = {
  double: { name: 'Doppelt', short: '×2', help: 'Diese Frage zählt für dich doppelt – Gewinn und Abzug.' },
  skip: { name: 'Aussetzen', short: 'Aus', help: 'Such dir jemanden aus, der bei dieser Frage aussetzt. Trifft es die Person, die dran ist, antwortet die nächste.' },
  peek: { name: 'Spicken', short: 'Spick', help: 'Bei einer Frage für alle siehst du, was die anderen abgeben, bevor du selbst antwortest.' },
  fifty: { name: '50:50', short: '50:50', help: 'Bei einer Auswahlfrage verschwinden alle falschen Antworten bis auf eine – nur bei dir.' },
  shield: { name: 'Schutzschild', short: 'Schild', help: 'Liegst du bei dieser Frage daneben, kostet es dich keine Punkte.' },
  swap: { name: 'Neues Feld', short: 'Tausch', help: 'Gefällt dir dein Feld nicht? Es bleibt offen, und du wählst ein anderes.' },
};
export const JOKER_IDS = Object.keys(JOKERS);
export const NO_JOKERS = Object.fromEntries(JOKER_IDS.map((j) => [j, 0]));

export const MIN_REACTION = 90; // schneller kann kein Mensch reagieren -> Frühstart
const HISTORY_MAX = 15;

const clone = (x) => (x == null ? x : JSON.parse(JSON.stringify(x)));
export const tileKey = (b, c, r) => `${b}_${c}_${r}`;

export function list(x) {
  if (!x) return [];
  if (Array.isArray(x)) return x.filter((v) => v != null);
  return Object.keys(x)
    .sort((a, b) => Number(a) - Number(b))
    .map((k) => x[k])
    .filter((v) => v != null);
}

// ---------- Aufbau ----------

/** Öffentliche Board-Struktur: nur Kategorien und Werte, keine Fragen oder Antworten. */
/** Ist hinter dem Feld eine Frage? Text oder ein Medium (Bild, Video, Ton) reicht. */
export const isFilled = (q) => !!(q && (String(q.question || '').trim() || (q.media && q.media.kind)));

export function publicBoards(quiz) {
  return (quiz.boards || []).map((b) => ({
    title: b.title || '',
    mult: Number(b.multiplier) > 0 ? Number(b.multiplier) : 1,
    cats: (b.categories || []).map((c) => ({
      name: c.name || '',
      values: (c.questions || []).map((q) => Number(q.value) || 0),
      filled: (c.questions || []).map((q) => isFilled(q)),
    })),
  }));
}

export function newGame(quiz) {
  return {
    v: 1,
    phase: 'lobby',
    order: [],
    turn: null,
    scores: {},
    rules: { ...DEFAULT_RULES },
    afterWrong: 'buzzer',
    board: 0,
    boards: publicBoards(quiz),
    used: {},
    q: null,
    history: [],
    lastPickAt: 0,
    jokers: { set: { ...NO_JOKERS }, left: {} },
    jokerMode: 'round',
    jarm: null,
    fx: {},
    jlog: [],
    jseen: {},
  };
}

const bump = (st) => ({ ...st, v: (st.v || 0) + 1 });

/** Spielerliste abgleichen: Neue hinten anhängen, Gegangene aus der Reihenfolge nehmen. */
export function syncPlayers(st, players) {
  const present = Object.keys(players || {}).sort((a, b) => (players[a].joinedAt || 0) - (players[b].joinedAt || 0) || (a < b ? -1 : 1));
  const order = list(st.order).filter((u) => present.includes(u));
  present.forEach((u) => {
    if (!order.includes(u)) order.push(u);
  });
  const scores = { ...(st.scores || {}) };
  const colors = { ...(st.colors || {}) };
  order.forEach((u) => {
    if (typeof scores[u] !== 'number') scores[u] = 0;
    if (typeof colors[u] !== 'number') {
      const taken = new Set(order.map((x) => colors[x]));
      let c = 0;
      while (taken.has(c)) c++;
      colors[u] = c;
    }
  });
  const jk = st.jokers || { set: { ...NO_JOKERS }, left: {} };
  const left = { ...(jk.left || {}) };
  order.forEach((u) => {
    if (!left[u]) left[u] = { ...NO_JOKERS, ...(jk.set || {}) };
  });
  const sameOrder = JSON.stringify(order) === JSON.stringify(list(st.order));
  const sameScores = JSON.stringify(scores) === JSON.stringify(st.scores || {});
  const sameColors = JSON.stringify(colors) === JSON.stringify(st.colors || {});
  const sameLeft = JSON.stringify(left) === JSON.stringify(jk.left || {});
  let turn = st.turn;
  if (st.phase !== 'lobby' && (!turn || !order.includes(turn))) turn = order.length ? nextInOrder(order, turn, list(st.order)) : null;
  const synced = syncTeams({ ...st, order });
  const sameTeams = synced.teams === st.teams;
  if (sameOrder && sameScores && sameColors && sameLeft && sameTeams && turn === st.turn && st.jokers) return st;
  return bump({ ...st, order, scores, colors, turn, jokers: { set: { ...NO_JOKERS, ...(jk.set || {}) }, left }, ...(sameTeams ? {} : { teams: synced.teams }) });
}

function nextInOrder(order, uid, previousOrder = null) {
  if (!order.length) return null;
  const i = order.indexOf(uid);
  if (i >= 0) return order[(i + 1) % order.length];
  // uid ist nicht mehr dabei: nimm die Person, die in der alten Reihenfolge danach kam
  if (previousOrder) {
    const j = previousOrder.indexOf(uid);
    if (j >= 0) {
      for (let k = 1; k <= previousOrder.length; k++) {
        const cand = previousOrder[(j + k) % previousOrder.length];
        if (order.includes(cand)) return cand;
      }
    }
  }
  return order[0];
}

export function shuffle(items, rng = Math.random) {
  const a = items.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function shuffleOrder(st, rng = Math.random) {
  const order = shuffle(list(st.order), rng);
  return bump({ ...st, order, orderFixed: true, turn: st.phase === 'lobby' ? null : order[0] || null });
}

/** Spiel starten. Hat der Host die Reihenfolge nicht selbst festgelegt, wird sie zufällig gemischt. */
export function startGame(st, { now, rng = Math.random, shuffle: mix = true }) {
  if (st.phase !== 'lobby' || !list(st.order).length) return st;
  const order = mix && !st.orderFixed ? shuffle(list(st.order), rng) : list(st.order);
  const set = { ...NO_JOKERS, ...((st.jokers && st.jokers.set) || {}) };
  const left = Object.fromEntries(order.map((u) => [u, { ...set }]));
  return bump({ ...st, phase: 'board', order, turn: order[0], startedAt: now, jokers: { set, left }, jarm: null, fx: {}, jlog: [], jseen: (st.jseen || {}) });
}

// ---------- Moderation ----------

export function moveInOrder(st, uid, dir) {
  const order = list(st.order);
  const i = order.indexOf(uid);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= order.length) return st;
  [order[i], order[j]] = [order[j], order[i]];
  return bump({ ...st, order, orderFixed: true });
}

export function setTurn(st, uid) {
  if (!list(st.order).includes(uid) || st.turn === uid) return st;
  return bump({ ...st, turn: uid });
}

function withHistory(st, label, extra = null) {
  const history = list(st.history).slice(-(HISTORY_MAX - 1));
  history.push({ label, scores: clone(st.scores || {}), ...(extra || {}) });
  return { ...st, history };
}

export function setScore(st, uid, value, label = null) {
  const v = Math.round(Number(value));
  if (!Number.isFinite(v) || (st.scores || {})[uid] === v) return st;
  const s = withHistory(st, label || 'Punkte geändert', { manual: true }); // von Hand – bleibt beim Zurücklegen einer Frage
  return bump({ ...s, scores: { ...s.scores, [uid]: v } });
}

export function addScore(st, uid, delta, label = null) {
  return setScore(st, uid, ((st.scores || {})[uid] || 0) + Math.round(Number(delta) || 0), label);
}

export function undo(st) {
  const history = list(st.history);
  const last = history.pop();
  if (!last) return st;
  return bump({ ...st, history, scores: last.scores || {} });
}

export function setRule(st, key, value) {
  if (!(key in DEFAULT_RULES)) return st;
  let v = value;
  if (typeof DEFAULT_RULES[key] === 'number') {
    v = Number(value);
    if (!Number.isFinite(v)) return st;
    if (key === 'finalAmount' && (st.rules || {}).finalKind !== 'plus') v = Math.max(1, Math.min(10, Math.round(v * 2) / 2)); // mal 1 bis 10, halbe Schritte
    else v = Math.max(0, Math.min(key === 'finalN' ? 100 : 100000, Math.round(v)));
  } else if (typeof DEFAULT_RULES[key] === 'boolean') v = !!value;
  else if (RULE_VALUES[key] && !RULE_VALUES[key].includes(v)) return st;
  if ((st.rules || {})[key] === v) return st;
  const rules = { ...DEFAULT_RULES, ...(st.rules || {}), [key]: v };
  // Beim Wechsel zwischen „mal“ und „plus“ passt der alte Wert nicht mehr: Standard der neuen Art nehmen.
  if (key === 'finalKind') rules.finalAmount = v === 'plus' ? 100 : 2;
  return bump({ ...st, rules });
}

export function setAfterWrong(st, value) {
  if (!['buzzer', 'next', 'none'].includes(value) || st.afterWrong === value) return st;
  return bump({ ...st, afterWrong: value });
}

export function switchBoard(st, index) {
  if (index < 0 || index >= st.boards.length || index === st.board || st.phase === 'question') return st;
  return bump({ ...st, board: index });
}

export function reopenTile(st, key) {
  if (!st.used || !st.used[key]) return st;
  const used = { ...st.used };
  delete used[key];
  return bump({ ...st, used });
}

/** Spiel beenden: Königsboni gutschreiben; hat jemand Duell-Joker, kommen zuerst die Duelle. */
export function endGame(st, { now }) {
  if (st.phase === 'question' || st.phase === 'end' || st.phase === 'duel') return st;
  const s = { ...payKings(st), intro: null };
  if (duelHolders(s).length) return bump({ ...s, phase: 'duel', duel: null, endedAt: now });
  return bump({ ...s, phase: 'end', endedAt: now });
}

export function resumeGame(st) {
  if (st.phase !== 'end' && st.phase !== 'duel') return st;
  if (st.phase === 'duel' && st.duel && st.duel.stage !== 'done') return st;
  const s = st.duel ? closeDuel(st) : st;
  return bump({ ...refundKings(s), phase: 'board', duel: null });
}

export function boardDone(st, b = st.board) {
  const board = st.boards[b];
  if (!board) return true;
  return board.cats.every((c, ci) => c.values.every((_, ri) => !c.filled[ri] || (st.used && st.used[tileKey(b, ci, ri)])));
}

export function tileValue(st, b, c, r) {
  const board = st.boards[b];
  return Math.round(((board && board.cats[c] && board.cats[c].values[r]) || 0) * ((board && board.mult) || 1));
}

export function canPick(st, b, c, r) {
  const board = st.boards[b];
  return (
    st.phase === 'board' &&
    !st.intro &&
    b === st.board &&
    !!board &&
    !!board.cats[c] &&
    !!board.cats[c].filled[r] &&
    !(st.used && st.used[tileKey(b, c, r)])
  );
}

// ---------- Fragen ----------

/** Wie lange alle die Frage lesen dürfen, bevor der Buzzer aufgeht. */
export function readDelay(text) {
  const n = String(text || '').length;
  return Math.max(2500, Math.min(8000, 1500 + n * 40));
}

/**
 * Zeitfenster nach dem ersten Buzzer-Druck, in dem noch gewartet wird.
 * Wer langsameres Internet hat, sieht den Buzzer später und sein Druck kommt später an.
 * Gezählt wird trotzdem die eigene Reaktionszeit – das Fenster sorgt dafür, dass langsame
 * Verbindungen noch rechtzeitig ankommen.
 */
export function buzzWindow(rtts) {
  const max = Math.max(0, ...rtts.filter((x) => typeof x === 'number' && x >= 0));
  return Math.max(300, Math.min(1500, Math.round(max * 1.5 + 150)));
}

export const JOKER_MS = 12000; // Bedenkzeit in der Joker-Runde
export const JOKER_SHOW_MS = 2000; // so lange wird ein eingesetzter Joker angesagt, bevor die Frage aufgeht

/** Was alle schon wissen dürfen, sobald ein Feld gewählt ist: Kategorie, Wert, Art der Frage – nicht die Frage. */
function questionMeta(st, { b, c, r, question, defaultMode = 'turn' }) {
  const team = isTeamKind(question.team) ? question.team : null;
  // Team-Fragen: Staffel läuft über den Buzzer, die anderen beantworten alle gleichzeitig.
  const mode = team ? (team === 'relay' ? 'buzzer' : 'all') : MODES.includes(question.mode) ? question.mode : MODES.includes(defaultMode) ? defaultMode : 'turn';
  const type = QTYPES.includes(question.type) ? question.type : 'text';
  const base = tileValue(st, b, c, r);
  const final = finalActive(st, b);
  // key: Kennung genau dieser Frage-Öffnung. Wird ein Feld zurückgelegt oder wieder geöffnet und
  // später erneut gewählt, bekommt es eine neue Kennung – alte Eingaben passen dann nicht mehr.
  return {
    key: `${tileKey(b, c, r)}~${(st.v || 0).toString(36)}`,
    tile: tileKey(b, c, r),
    b,
    c,
    r,
    cat: st.boards[b].cats[c].name,
    value: final ? finalValue(st, base) : base,
    ...(final ? { final: true, base } : {}),
    type,
    mode,
    team,
    nopts: type === 'choice' ? list(question.options).filter((o) => String(o || '').trim()).length : 0,
    mkind: (question.media && question.media.kind) || null,
    nhints: hintList(question).length,
    // Hinweise als Kacheln: Form und Größe der Plätze sind schon vor dem Aufdecken zu sehen
    ...(question.hintView === 'grid' && hintList(question).length
      ? { hintGrid: { layout: question.hintLayout || null, spans: hintList(question).map((h) => h.span || '') } }
      : {}),
    picker: st.turn || null,
  };
}

// ---------- Hinweise ----------

/** Die Hinweise einer Frage aus dem lokalen Quiz: nur die mit Text oder Medium. */
export function hintList(question) {
  return list(question && question.hints).filter((h) => h && (String(h.text || '').trim() || (h.media && h.media.kind)));
}

/**
 * Um wie viele Punkte jeder aufgedeckte Hinweis den Wert senkt. Die Frage selbst ist die erste Stufe
 * mit vollen Punkten. Automatisch: gleich große Stufen, bei 400 und 3 Hinweisen also 400, 300, 200, 100.
 * cost = eigener Abzug in Feldpunkten (wird wie der Feldwert mit dem Board-Faktor multipliziert).
 */
export function hintStep(value, n, { cost = 0, mult = 1 } = {}) {
  if (!(n > 0) || !(value > 0)) return 0;
  if (Number(cost) > 0) return Math.round(Number(cost) * (mult || 1));
  const raw = value / (n + 1);
  return value >= 50 ? Math.max(10, Math.round(raw / 10) * 10) : Math.max(1, Math.round(raw));
}

/** Wert der Frage, nachdem k Hinweise aufgedeckt sind (nie unter 0). */
export function valueAt(q, k) {
  const full = q && q.full != null ? q.full : (q && q.value) || 0;
  return Math.max(0, full - Math.max(0, k) * ((q && q.hintStep) || 0));
}

/** Wert für eine Person: Bei „Alle“ zählt, wie viele Hinweise offen waren, als sie abgegeben hat. */
export function valueFor(q, uid) {
  if (!q) return 0;
  if (q.hv && uid in q.hv) return valueAt(q, q.hv[uid]);
  return q.value;
}

/**
 * Host deckt den nächsten Hinweis auf. Solange die Frage läuft, sinkt der Wert. Nach dem Schließen
 * lassen sich die übrigen Hinweise noch zeigen, an den Punkten ändert das nichts mehr.
 * hint = öffentlicher Teil ({ text, media }) – er kommt erst jetzt in den Spielstand.
 */
export function revealHint(st, { hint }) {
  const q = st.q;
  if (!q || !hint || !(q.nhints > 0)) return st;
  const shown = list(q.hints);
  if (shown.length >= q.nhints) return st;
  const live = ['buzz', 'answer', 'all'].includes(q.stage);
  if (!live && q.stage !== 'closed') return st;
  const clean = { text: String(hint.text || '').slice(0, 300), media: hint.media || null };
  const hints = [...shown, clean];
  return bump({ ...st, q: { ...q, hints, value: live ? valueAt(q, hints.length) : q.value } });
}

const EMPTY_Q = {
  text: '',
  media: null,
  options: null,
  unit: null,
  est: null,
  time: 0,
  answering: null,
  attempt: 1,
  tried: {},
  buzz: null,
  deadline: null,
  given: null,
  results: [],
  winner: null,
  solution: null,
  play: null,
  joker: null,
  hints: [],
  hv: null,
};

/**
 * Feld gewählt: Zuerst kommt die Joker-Runde. Alle sehen Kategorie, Wert und Art der Frage
 * und können einen Joker einsetzen – pro Frage geht nur einer. Danach deckt openQuestion auf.
 */
export function pickTile(st, { b, c, r, question, now, defaultMode = 'turn', jokerMs = JOKER_MS }) {
  if (!canPick(st, b, c, r)) return st;
  const q = { ...EMPTY_Q, ...questionMeta(st, { b, c, r, question, defaultMode }), stage: 'joker', pickedAt: now, jokerUntil: now + jokerMs, jpass: {}, revealedAt: null };
  let s = bump({ ...st, phase: 'question', q, mtest: null }); // ein laufender Ton-/Videotest endet mit der Frage
  // Hat der Host auf dem Board schon einen Joker gesetzt, gilt er für diese Frage – dann geht keiner mehr.
  if (s.jarm) s = applyArmed(s, now);
  return s;
}

/** Ende der Joker-Runde: Frage aufdecken. `question` ist die vollständige Frage aus dem lokalen Quiz des Hosts. */
export function openQuestion(st, { question, now, window = 600, media = null }) {
  const q = st.q;
  if (st.phase !== 'question' || !q || q.stage !== 'joker') return st;
  const base = { ...q };
  delete base.jokerUntil;
  delete base.jpass;
  delete base.pickedAt;
  return startQuestion(st, base, { question, now, window, media });
}

/**
 * Frage ohne Joker-Runde aufdecken. Übernommen werden nur die öffentlichen Teile
 * (Text, Medium, Antwortmöglichkeiten – keine Lösung).
 */
export function reveal(st, { b, c, r, question, now, defaultMode = 'turn', window = 600, media = null }) {
  if (!canPick(st, b, c, r)) return st;
  return startQuestion(st, { ...EMPTY_Q, ...questionMeta(st, { b, c, r, question, defaultMode }) }, { question, now, window, media });
}

/** Wer bei Reihum und Solo zuerst antwortet: wer gewählt hat – außer, die Person setzt aus. */
function firstAnswerer(st, picker) {
  const order = list(st.order);
  if (!picker || !order.includes(picker)) return null;
  if (!sitsOut(st, picker)) return picker;
  const i = order.indexOf(picker);
  for (let k = 1; k < order.length; k++) {
    const cand = order[(i + k) % order.length];
    if (!sitsOut(st, cand)) return cand;
  }
  return null;
}

function startQuestion(st, base, { question, now, window, media }) {
  const type = base.type;
  const own = Math.max(0, Math.min(600, Math.round(Number(question.time) || 0)));
  const time = own || st.rules.answerTime || 0;
  const board = st.boards[base.b];
  const full = base.full != null ? base.full : base.value;
  const nhints = hintList(question).length;
  const q = {
    ...base,
    full,
    value: full,
    nhints,
    hintStep: hintStep(full, nhints, { cost: question.hintCost, mult: (board && board.mult) || 1 }),
    hints: [],
    hv: null,
    text: String(question.question || ''),
    media: media || null,
    options: type === 'choice' ? list(question.options).map(String) : null,
    unit: type === 'estimate' ? String(question.unit || '') : null,
    est: type === 'estimate' ? publicEstimate(question) : null,
    time,
    stage: 'answer',
    answering: null,
    attempt: 1,
    tried: {},
    buzz: null,
    deadline: null,
    given: null,
    results: [],
    winner: null,
    solution: null,
    play: null,
    revealedAt: now,
  };
  let s = bump({ ...st, phase: 'question', q, mtest: null });
  // Board als Teamspiel: Teams werden fest (Punkte zählen fürs Team), bis der Host sie auflöst.
  if (question.fixTeams && !teamsOf(s).fixed) s = setFixedTeams(s, true);
  if (q.team || question.fixTeams) s = ensureTeams(s);
  if (s.jarm) s = applyArmed(s, now);
  const mode = q.mode;
  const first = mode === 'turn' || mode === 'solo' ? firstAnswerer(s, q.picker) : null;
  if (mode === 'buzzer' || ((mode === 'turn' || mode === 'solo') && !first)) {
    // Bei Video oder Ton öffnet der Buzzer erst, wenn die Wiedergabe startet (siehe setPlay).
    const delay = q.media && PLAYABLE.includes(q.media.kind) ? MEDIA_BUZZ_WAIT : readDelay(q.text);
    s = openBuzzer(s, { now, delay, window });
  } else if (mode === 'all') {
    s = { ...s, q: { ...s.q, stage: 'all', deadline: time ? now + readDelay(q.text) + time * 1000 : null } };
  } else {
    s = { ...s, q: { ...s.q, answering: first, owner: first, deadline: time ? now + time * 1000 : null } };
  }
  return s;
}

/** Was bei einer Schätzfrage alle wissen dürfen: der Fehlerbereich und wie gewertet wird – nicht die Zahl. */
function publicEstimate(question) {
  const tol = question.tolerance && Number(question.tolerance.value) > 0 ? { value: Number(question.tolerance.value), mode: question.tolerance.mode === 'pct' ? 'pct' : 'abs' } : null;
  const scoring = EST_SCORING[question.scoring] ? question.scoring : 'closest';
  return { tol, scoring, ...(scoring === 'tiers' ? { tiers: normalizeTiers(question.tiers) } : {}) };
}

/** Stufen in feste Form bringen: aufsteigend nach Abstand, Anteile 1–100 %, höchstens 6 Stufen. */
export function normalizeTiers(raw) {
  const src = raw && typeof raw === 'object' ? raw : DEFAULT_TIERS;
  const steps = list(src.steps)
    .map((x) => ({ d: Number(x && x.d), p: Math.round(Number(x && x.p)) }))
    .filter((x) => Number.isFinite(x.d) && x.d >= 0 && x.p > 0 && x.p <= 100)
    .sort((a, b) => a.d - b.d)
    .slice(0, 6);
  return { mode: src.mode === 'abs' ? 'abs' : 'pct', steps: steps.length ? steps : DEFAULT_TIERS.steps.map((x) => ({ ...x })) };
}

/** Anteil der Punkte (0–1) nach Stufen: die erste Stufe, in die der Abstand passt. */
export function tierShare(tiers, num, target) {
  const t = normalizeTiers(tiers);
  if (!Number.isFinite(num) || !Number.isFinite(target)) return 0;
  const raw = Math.abs(num - target);
  const d = t.mode === 'pct' ? (target ? (raw / Math.abs(target)) * 100 : raw < 1e-9 ? 0 : Infinity) : raw;
  const hit = t.steps.find((x) => d <= x.d + 1e-9);
  return hit ? hit.p / 100 : 0;
}

/** Text zu den Stufen, z. B. „bis 10 % daneben: 100 %, bis 20 %: 60 %“. */
export function tiersText(tiers, unit = '') {
  const t = normalizeTiers(tiers);
  const u = t.mode === 'pct' ? ' %' : unit ? ' ' + unit : '';
  return t.steps.map((x, i) => `${i ? 'bis' : 'Bis'} ${fmtNumber(x.d)}${u} daneben: ${x.p} % der Punkte`).join(', ');
}

const answerMs = (st) => ((st.q && st.q.time) || st.rules.answerTime || 0) * 1000;
export const PLAYABLE = ['video', 'audio', 'youtube'];
const MEDIA_BUZZ_WAIT = 60000;
const fxOf = (st, type) => (st.fx && st.fx[type]) || {};

/** Darf diese Person bei der aktuellen Frage überhaupt antworten? (Aussetzen-Joker) */
export const sitsOut = (st, uid) => !!fxOf(st, 'skip')[uid];

export function eligibleForBuzz(st) {
  const tried = (st.q && st.q.tried) || {};
  const blocked = (st.q && st.q.blocked) || {};
  return list(st.order).filter((u) => !tried[u] && !blocked[u] && !sitsOut(st, u));
}

/**
 * Host: Buzzer für eine Person wieder freigeben (auch wer bei der Frage schon geantwortet hat)
 * oder sperren. Gilt bis zum Ende der Frage. Bereits vergebene Punkte bleiben.
 */
export function setBuzzAllowed(st, uid, allowed) {
  const q = st.q;
  if (!q || q.stage === 'closed' || q.stage === 'joker' || !list(st.order).includes(uid)) return st;
  const tried = { ...(q.tried || {}) };
  const blocked = { ...(q.blocked || {}) };
  if (allowed) {
    if (!tried[uid] && !blocked[uid]) return st;
    delete tried[uid];
    delete blocked[uid];
  } else {
    if (blocked[uid]) return st;
    blocked[uid] = true;
  }
  return bump({ ...st, q: { ...q, tried, blocked } });
}

export function openBuzzer(st, { now, delay = 1500, window = 600 }) {
  if (!st.q) return st;
  const id = ((st.q.buzz && st.q.buzz.id) || 0) + 1;
  return bump({
    ...st,
    q: {
      ...st.q,
      stage: 'buzz',
      answering: null,
      attempt: (st.q.attempt || 1) + 1,
      deadline: null,
      timeUp: false,
      buzz: { id, openAt: now + delay, window, times: null, winner: null },
    },
  });
}

/**
 * Host: Buzzer zurückgeben. Wer gerade antwortet (oder für die Staffel wählt), hat nicht gewertet
 * geantwortet – der Druck zählt nicht, und der Buzzer geht für alle wieder auf, auch für diese Person.
 */
export function returnBuzz(st, { now, window = 600 }) {
  const q = st.q;
  if (!q || !q.buzz || (q.stage !== 'answer' && q.stage !== 'relay')) return st;
  return openBuzzer({ ...st, q: { ...q, given: null, relay: null } }, { now, delay: 1500, window });
}

/** Kann bei dieser Buzzer-Runde gar niemand mehr buzzern? (Dann entscheidet der Host.) */
export const buzzExhausted = (st) => !!(st.q && st.q.stage === 'buzz' && st.q.buzz && !eligibleForBuzz(st).length);

/** Buzzer jetzt sofort freigeben (Host tippt "Jetzt öffnen"). */
export function openBuzzerNow(st, { now }) {
  if (!st.q || st.q.stage !== 'buzz' || !st.q.buzz || st.q.buzz.openAt <= now) return st;
  return bump({ ...st, q: { ...st.q, buzz: { ...st.q.buzz, openAt: now } } });
}

/**
 * Buzzer auswerten. entries = [{ uid, id, reaction }] in Ankunftsreihenfolge.
 * Gewinnt die kleinste eigene Reaktionszeit – nicht, wessen Signal zuerst ankam.
 */
export function resolveBuzz(st, entries, { now }) {
  if (!st.q || st.q.stage !== 'buzz' || !st.q.buzz || st.q.timeUp) return st;
  const eligible = new Set(eligibleForBuzz(st));
  const valid = entries.filter(
    (e) => e && e.id === st.q.buzz.id && eligible.has(e.uid) && typeof e.reaction === 'number' && e.reaction >= MIN_REACTION
  );
  if (!valid.length) return st;
  let best = valid[0];
  valid.forEach((e) => {
    if (e.reaction < best.reaction) best = e;
  });
  const times = {};
  valid.forEach((e) => {
    if (!(e.uid in times)) times[e.uid] = Math.round(e.reaction);
  });
  if (st.q.team === 'relay') {
    // Wer buzzert, antwortet nicht selbst: das andere Teammitglied – bei größeren Teams wählt die Person aus.
    const options = mates(st, best.uid).filter((u) => list(st.order).includes(u) && !sitsOut(st, u));
    const buzz = { ...st.q.buzz, times, winner: best.uid };
    if (options.length >= 2) {
      return bump({ ...st, q: { ...st.q, stage: 'relay', answering: null, attempt: st.q.attempt + 1, deadline: now + RELAY_MS, relay: { presser: best.uid, options }, buzz } });
    }
    const who = options[0] || best.uid;
    return bump({
      ...st,
      q: { ...st.q, stage: 'answer', answering: who, attempt: st.q.attempt + 1, deadline: answerMs(st) ? now + answerMs(st) : null, relay: { presser: best.uid, options, to: who }, buzz },
    });
  }
  return bump({
    ...st,
    q: {
      ...st.q,
      stage: 'answer',
      answering: best.uid,
      attempt: st.q.attempt + 1,
      deadline: answerMs(st) ? now + answerMs(st) : null,
      buzz: { ...st.q.buzz, times, winner: best.uid },
    },
  });
}

/** Antwort eines Geräts übernehmen (Text oder Auswahl). */
/** Eingabe eines Geräts in die feste Form bringen (Text, Auswahl oder Zahl). */
export function givenOf(q, answer) {
  if (answer && answer.pass === true) return { pass: true };
  if (q.type === 'estimate') {
    const num = answer.num != null && answer.num !== '' ? Number(answer.num) : parseNumber(answer.text);
    if (Number.isFinite(num)) return { num };
  }
  if (answer.choice != null) {
    const i = Number(answer.choice);
    if (Number.isInteger(i) && i >= 0 && i < list(q.options).length) return { choice: i };
    return { text: '' };
  }
  return { text: String(answer.text == null ? '' : answer.text).slice(0, 200) };
}

export function receiveAnswer(st, uid, answer) {
  const q = st.q;
  if (!q || q.timeUp || !answer || answer.key !== q.key || answer.attempt !== q.attempt) return st;
  const given = givenOf(q, answer);
  if (q.stage === 'answer' && q.answering === uid) {
    return bump({ ...st, q: { ...q, stage: 'review', given: { [uid]: given } } });
  }
  if (q.stage === 'all' && list(st.order).includes(uid) && !sitsOut(st, uid) && !(q.given && q.given[uid])) {
    // Nur ein Merker „hat abgegeben“: Der Spielstand ist für alle lesbar, die Antworten selbst
    // kennt bis zum Auswerten nur der Host (fillAnswers setzt sie dann ein).
    const all = { ...(q.given || {}), [uid]: true };
    const done = list(st.order).filter((u) => !sitsOut(st, u)).every((u) => all[u]);
    // Mit Hinweisen: Wer früher abgibt, bekommt den höheren Wert von diesem Moment.
    const hv = q.nhints > 0 ? { ...(q.hv || {}), [uid]: list(q.hints).length } : q.hv || null;
    return bump({ ...st, q: { ...q, given: all, hv, stage: done ? 'review' : 'all' } });
  }
  return st;
}

/**
 * Abgabe zurücknehmen (Fragen für alle), solange noch nicht alle abgegeben haben: Die Person zählt
 * wieder als „noch nicht abgegeben“ – die Auswertung wartet also auf ihre neue Antwort.
 */
export function retract(st, uid) {
  const q = st.q;
  if (!q || q.stage !== 'all' || q.timeUp || !(q.given && q.given[uid])) return st;
  const given = { ...q.given };
  delete given[uid];
  let hv = q.hv || null;
  if (hv && uid in hv) {
    hv = { ...hv };
    delete hv[uid];
  }
  return bump({ ...st, q: { ...q, given, hv } });
}

/**
 * Jemand ändert seine Abgabe, solange noch nicht alle abgegeben haben. Mit Hinweisen zählt dann
 * der Wert von jetzt (sonst könnte man früh abgeben und nach mehr Hinweisen ändern).
 */
export function resubmit(st, uid) {
  const q = st.q;
  if (!q || q.stage !== 'all' || q.timeUp || !(q.given && q.given[uid])) return st;
  if (!(q.nhints > 0)) return st;
  const n = list(q.hints).length;
  if (q.hv && q.hv[uid] === n) return st;
  return bump({ ...st, q: { ...q, hv: { ...(q.hv || {}), [uid]: n } } });
}

/**
 * Setzt beim Auswerten einer „Alle“-Frage die echten Antworten aus den Eingaben ein.
 * inputs = { uid: { answer: { key, attempt, text | choice } } } – nur der Host kann sie lesen.
 */
export function fillAnswers(st, inputs) {
  const q = st && st.q;
  if (!q || q.mode !== 'all' || q.stage !== 'review' || !q.given) return st;
  const marked = Object.keys(q.given).filter((uid) => q.given[uid] === true);
  if (!marked.length) return st;
  const given = { ...q.given };
  marked.forEach((uid) => {
    const ans = inputs && inputs[uid] && inputs[uid].answer;
    if (ans && !ans.retract && ans.key === q.key && ans.attempt === q.attempt) given[uid] = givenOf(q, ans);
    else delete given[uid];
  });
  return bump({ ...st, q: { ...q, given } });
}

/** Zur Auswertung wechseln (Host tippt "Auswerten" oder die Zeit ist um). */
export function toReview(st) {
  const q = st.q;
  if (!q || (q.stage !== 'answer' && q.stage !== 'all')) return st;
  return bump({ ...st, q: { ...q, stage: 'review', given: q.given || {}, timeUp: false } });
}

export function timeout(st, { now, rng = Math.random }) {
  const q = st.q;
  if (!q || !q.deadline || now < q.deadline) return st;
  // Zeit um: Buzzer und Eingaben sind zu, der Host entscheidet (beenden oder mehr Zeit) – außer mit „sofort beenden“.
  if (['buzz', 'answer', 'all'].includes(q.stage) && !(st.rules && st.rules.timeUpAuto)) {
    return bump({ ...st, q: { ...q, deadline: null, timeUp: true } });
  }
  if (q.stage === 'buzz') return closeQuestion({ ...st, q: { ...q, timedOut: true } }, { now, winner: null });
  if (q.stage === 'relay') {
    // Hat die buzzernde Person nicht gewählt, antwortet ein zufälliges Teammitglied.
    const opts = list(q.relay && q.relay.options);
    return opts.length ? relayPick(st, q.relay.presser, opts[Math.floor(rng() * opts.length)], { now, force: true }) : st;
  }
  if (q.stage !== 'answer' && q.stage !== 'all') return st;
  return toReviewAfterTime(st);
}

function toReviewAfterTime(st) {
  const q = st.q;
  const given = q.stage === 'answer' && q.answering && !(q.given && q.given[q.answering]) ? { ...(q.given || {}), [q.answering]: { timeout: true } } : q.given || {};
  return bump({ ...st, q: { ...q, stage: 'review', given, timeUp: false, deadline: null } });
}

/** Host nach „Zeit um“: Frage beenden. Beim Buzzer hat sie niemand, sonst geht es zur Auswertung. */
export function endAfterTime(st, { now }) {
  const q = st.q;
  if (!q || !q.timeUp) return st;
  if (q.stage === 'buzz') return closeQuestion({ ...st, q: { ...q, timedOut: true, timeUp: false } }, { now, winner: null });
  if (q.stage === 'answer' || q.stage === 'all') return toReviewAfterTime(st);
  return st;
}

// ---------- Wertung ----------

export function scoreDelta(value, ok, { stolen = false, rules = DEFAULT_RULES } = {}) {
  if (ok) return stolen && rules.stealHalf ? Math.round(value / 2) : value;
  if (rules.penalty === 'full') return -value;
  if (rules.penalty === 'half') return -Math.round(value / 2);
  return 0;
}

export function applyScore(score, delta, rules = DEFAULT_RULES) {
  const s = (score || 0) + delta;
  return rules.negative ? s : Math.max(0, s);
}

function levenshtein(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

/** Vergleichsform: klein, ohne Akzente/Satzzeichen/Artikel. expand = Umlaute als ae/oe/ue. */
export const norm = (s, expand = false) => {
  let t = String(s || '').toLowerCase();
  if (expand) t = t.replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue');
  return t
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ß/g, 'ss')
    .replace(/^(der|die|das|the|ein|eine|a|an)\s+/, '')
    .replace(/[^a-z0-9]+/g, '');
};

/** Ähnlichkeit 0–1; „Grün“, „grun“ und „gruen“ gelten als gleich. */
export function similarity(a, b) {
  let best = 0;
  [false, true].forEach((expand) => {
    const x = norm(a, expand);
    const y = norm(b, expand);
    if (x && y) best = Math.max(best, 1 - levenshtein(x, y) / Math.max(x.length, y.length));
  });
  return best;
}

/** Vorschlag für Freitext: passt die Antwort zur Lösung oder einer erlaubten Alternative? */
export function checkText(given, answer, accept = []) {
  const candidates = [answer, ...list(accept)].filter((c) => String(c || '').trim());
  let best = { ok: false, sim: 0, match: null };
  const g = norm(given);
  candidates.forEach((c) => {
    const sim = similarity(given, c);
    const n = norm(c);
    const contained = n.length >= 4 && g.includes(n) && g.length <= n.length * 2.5;
    const ok = sim >= 0.82 || contained;
    if (ok && !best.ok) best = { ok, sim: Math.max(sim, contained ? 0.9 : 0), match: c };
    else if (!best.ok && sim > best.sim) best = { ok: false, sim, match: c };
  });
  return best;
}

/** Automatischer Vorschlag für eine gegebene Antwort. ok = true/false, null = unklar. */
// ---------- Schätzfragen ----------

/**
 * Zahl aus einer Eingabe lesen: „1.234“ = 1234, „1,5“ = 1,5, „1.234,5“ = 1234,5, „12 Mio“ = 12000000.
 * Gibt NaN zurück, wenn keine Zahl drinsteht.
 */
export function parseNumber(input) {
  let t = String(input ?? '').trim().toLowerCase().replace(/\s+/g, '');
  if (!t) return NaN;
  let factor = 1;
  const units = [[/(mrd|milliarden?)\.?$/, 1e9], [/(mio|millionen?)\.?$/, 1e6], [/(tsd|tausend)\.?$/, 1e3], [/k$/, 1e3]];
  for (const [re, f] of units) {
    if (re.test(t)) {
      factor = f;
      t = t.replace(re, '');
      break;
    }
  }
  t = t.replace(/[^0-9.,-]/g, '');
  if (!/[0-9]/.test(t)) return NaN;
  const neg = t.startsWith('-');
  t = t.replace(/-/g, '');
  const lastDot = t.lastIndexOf('.');
  const lastComma = t.lastIndexOf(',');
  if (lastDot >= 0 && lastComma >= 0) {
    // beides: das letzte Zeichen ist das Komma (Dezimaltrenner)
    const dec = lastDot > lastComma ? '.' : ',';
    const thou = dec === '.' ? ',' : '.';
    t = t.split(thou).join('').replace(dec, '.');
  } else if (lastComma >= 0) {
    const parts = t.split(',');
    t = parts.length > 2 ? parts.join('') : parts.join('.'); // deutsches Dezimalkomma
  } else if (lastDot >= 0) {
    const parts = t.split('.');
    // „1.234“ oder „1.234.567“ = Tausenderpunkte; „1.5“ = Dezimalpunkt
    t = parts.length > 2 || (parts.length === 2 && parts[1].length === 3) ? parts.join('') : parts.join('.');
  }
  const n = Number(t) * factor;
  return Number.isFinite(n) ? (neg ? -n : n) : NaN;
}

export const fmtNumber = (n) => (Number.isFinite(n) ? Number(n).toLocaleString('de-DE', { maximumFractionDigits: 3 }) : '–');

/** Bereich, der bei einer Schätzfrage noch als richtig zählt: { lo, hi, delta } (null ohne Zahl). */
export function tolRange(target, tol) {
  if (!Number.isFinite(target)) return null;
  const delta = !tol ? 0 : tol.mode === 'pct' ? (Math.abs(target) * tol.value) / 100 : tol.value;
  return { lo: target - delta, hi: target + delta, delta };
}

export function tolText(tol, unit = '') {
  if (!tol) return 'Nur die genaue Zahl zählt.';
  return tol.mode === 'pct' ? `Bis ${fmtNumber(tol.value)} % daneben zählt noch.` : `Bis ${fmtNumber(tol.value)}${unit ? ' ' + unit : ''} daneben zählt noch.`;
}

export function withinTolerance(num, target, tol) {
  if (!Number.isFinite(num) || !Number.isFinite(target)) return false;
  const d = Math.abs(num - target);
  if (!tol || !(tol.value > 0)) return d < 1e-9;
  return tol.mode === 'pct' ? d <= (Math.abs(target) * tol.value) / 100 + 1e-9 : d <= tol.value + 1e-9;
}

function distText(num, target, unit) {
  const d = Math.abs(num - target);
  if (d < 1e-9) return 'genau richtig';
  const pct = target ? ` (${fmtNumber(Math.round((d / Math.abs(target)) * 1000) / 10)} %)` : '';
  return `${fmtNumber(d)}${unit ? ' ' + unit : ''} daneben${pct}`;
}

/**
 * Vorschlag für Schätzfragen. single = eine Person antwortet (Fehlerbereich zählt),
 * sonst entscheidet die Wertung: nächste gewinnt, weiteste verliert oder alle im Bereich.
 */
export function estimateVerdicts(question, rows, { single }) {
  const target = Number(question.number);
  const tol = question.tolerance && Number(question.tolerance.value) > 0 ? question.tolerance : null;
  const unit = question.unit || '';
  const nums = rows.filter((r) => r.given && Number.isFinite(r.given.num));
  const dist = (r) => Math.abs(r.given.num - target);
  const scoring = single ? (question.scoring === 'tiers' ? 'tiers' : 'range') : question.scoring || 'closest';
  const min = nums.length ? Math.min(...nums.map(dist)) : null;
  const max = nums.length ? Math.max(...nums.map(dist)) : null;
  return rows.map((r) => {
    if (!r.given || !Number.isFinite(r.given.num)) return { ...r, ok: r.given ? false : null, reason: r.given ? 'keine Zahl' : 'keine Antwort' };
    const d = dist(r);
    const where = distText(r.given.num, target, unit);
    if (scoring === 'rank') {
      // Alle bekommen Punkte: die nächste Schätzung alle, die weiteste am wenigsten (Gleichstand = gleicher Platz)
      const n = nums.length;
      const closer = nums.filter((o) => dist(o) < d - 1e-9).length;
      const share = (n - closer) / n;
      return { ...r, ok: true, share, reason: `Platz ${closer + 1} von ${n} (${Math.round(share * 100)} % der Punkte), ${where}` };
    }
    if (scoring === 'tiers') {
      const share = tierShare(question.tiers, r.given.num, target);
      return { ...r, ok: share > 0, share, reason: share > 0 ? `${Math.round(share * 100)} % der Punkte, ${where}` : `außerhalb aller Stufen, ${where}` };
    }
    if (scoring === 'closest') return { ...r, ok: d === min, reason: d === min ? `am nächsten dran, ${where}` : where };
    if (scoring === 'farthest' && nums.length >= 2) return { ...r, ok: d !== max, reason: d === max ? `am weitesten weg, ${where}` : where };
    const ok = withinTolerance(r.given.num, target, tol);
    return { ...r, ok, reason: where };
  });
}

/** Punkte nach Jokern: Doppelt verdoppelt, Schutzschild nimmt den Abzug weg. */
export function effectiveDelta(st, uid, delta) {
  let d = delta;
  if (fxOf(st, 'double')[uid]) d *= 2;
  if (fxOf(st, 'shield')[uid] && d < 0) d = 0;
  return d;
}

export function autoVerdict(question, given) {
  if (!given || given.timeout) return { ok: false, reason: 'keine Antwort' };
  if (given.choice != null) {
    const ok = Number(given.choice) === Number(question.correct);
    return { ok, reason: ok ? 'richtige Auswahl' : 'falsche Auswahl' };
  }
  if (given.text != null) {
    if (!String(given.text).trim()) return { ok: false, reason: 'leer' };
    const res = checkText(given.text, question.answer, question.accept);
    return { ok: res.ok, reason: res.ok ? `passt zu „${res.match}“` : 'passt nicht zur Lösung' };
  }
  return { ok: null, reason: '' };
}

/**
 * Punktevorschlag für den Host. Ergebnis: [{ uid, given, ok, reason, delta }].
 * Wer nur im Discord antwortet, hat keine Eingabe – dann ist ok = null und der Host entscheidet.
 */
export function proposal(st, question) {
  const q = st.q;
  if (!q) return [];
  let rows = [];
  if (q.mode === 'all') {
    list(st.order)
      .filter((uid) => !sitsOut(st, uid))
      .forEach((uid) => {
        const raw = q.given && q.given[uid];
        rows.push({ uid, given: raw && raw !== true ? raw : null, loading: raw === true });
      });
  } else if (q.answering) {
    const raw = q.given && q.given[q.answering];
    rows.push({ uid: q.answering, given: raw && raw !== true ? raw : null, oral: !raw });
  }
  // „Ich antworte nicht“: zählt weder richtig noch falsch – und nicht für Ranglisten.
  const passed = rows.filter((r) => r.given && r.given.pass);
  rows = rows.filter((r) => !(r.given && r.given.pass));
  if (q.team === 'same') {
    rows = sameVerdicts(st, rows);
  } else if (q.type === 'estimate') {
    // Team-Fragen: jede Person muss im Fehlerbereich liegen (Wertung wie bei einer einzelnen Antwort)
    rows = estimateVerdicts(question, rows, { single: q.mode !== 'all' || !!q.team }).map((row) =>
      row.oral && !row.given ? { ...row, ok: null, reason: 'mündlich' } : row
    );
  } else {
    rows = rows.map((row) => {
      if (row.given) return { ...row, ...autoVerdict(question, row.given) };
      return { ...row, ok: null, reason: row.loading ? 'Antwort wird geladen' : row.oral ? 'mündlich' : 'keine Antwort' };
    });
  }
  rows = rows.concat(passed.map((r) => ({ ...r, ok: null, reason: 'antwortet nicht' })));
  const verdicts = Object.fromEntries(rows.map((r) => [r.uid, r.ok]));
  const shares = Object.fromEntries(rows.filter((r) => r.share != null).map((r) => [r.uid, r.share]));
  const { deltas } = deltasFor(st, verdicts, { shares });
  return rows.map((row) => ({
    uid: row.uid,
    given: row.given,
    ok: row.ok,
    reason: row.reason,
    ...(row.share != null ? { share: row.share } : {}),
    delta: deltas[row.uid] || 0,
  }));
}

/** „Gleiche Antwort“: Haben alle im Team dasselbe geschrieben? Dann stimmt es für alle im Team. */
function sameVerdicts(st, rows) {
  const by = Object.fromEntries(rows.map((r) => [r.uid, r]));
  const out = {};
  const same = (a, b) => {
    if (!a || !b) return false;
    if (a.choice != null || b.choice != null) return a.choice === b.choice;
    if (a.num != null || b.num != null) return Number.isFinite(a.num) && a.num === b.num;
    return similarity(a.text, b.text) >= 0.82 || (norm(a.text) && norm(a.text) === norm(b.text));
  };
  teamsOf(st).list.forEach((t) => {
    const ms = t.members.filter((u) => by[u]);
    const given = ms.map((u) => by[u].given);
    const all = ms.length > 0 && given.every((g) => g && (g.text == null || String(g.text).trim()));
    const ok = all && given.every((g) => same(g, given[0]));
    ms.forEach((u) => {
      const loading = by[u].loading;
      out[u] = { ...by[u], ok: loading ? null : ok, reason: loading ? 'Antwort wird geladen' : !all ? 'im Team fehlt eine Antwort' : ok ? 'alle im Team gleich' : 'im Team nicht gleich' };
    });
  });
  return rows.map((r) => out[r.uid] || { ...r, ok: r.given ? false : null, reason: r.given ? 'in keinem Team' : 'keine Antwort' });
}

// ---------- Teams ----------

const TEAM_SIZE_MAX = 6;
const clampSize = (n) => Math.max(2, Math.min(TEAM_SIZE_MAX, Math.round(Number(n) || 2)));

/** Teams in fester Form. list ist leer, solange niemand Teams gebildet hat. */
export function teamsOf(st) {
  const t = (st && st.teams) || {};
  return {
    list: list(t.list).map((x) => ({ id: String(x.id), members: list(x.members) })).filter((x) => x.members.length),
    fixed: !!t.fixed,
    keep: t.keep !== false,
    size: clampSize(t.size || 2),
  };
}
export const teamOf = (st, uid) => teamsOf(st).list.find((t) => t.members.includes(uid)) || null;
export const teamIndex = (st, id) => teamsOf(st).list.findIndex((t) => t.id === id);
export const mates = (st, uid) => {
  const t = teamOf(st, uid);
  return t ? t.members.filter((u) => u !== uid) : [];
};

function withTeams(st, patch) {
  return bump({ ...st, teams: { ...teamsOf(st), ...patch } });
}

/** Nächste freie Team-Kennung. */
function nextTeamId(teams) {
  const taken = new Set(teams.map((t) => t.id));
  let i = 1;
  while (taken.has(`t${i}`)) i++;
  return `t${i}`;
}

/** Teams auslosen: möglichst gleich groß, etwa `size` Leute pro Team, mindestens zwei Teams. */
export function rollTeams(st, { rng = Math.random, size = null } = {}) {
  const t = teamsOf(st);
  const sz = clampSize(size || t.size);
  const ids = shuffle(list(st.order), rng);
  const k = ids.length < 2 ? 1 : Math.max(2, Math.floor(ids.length / sz));
  const teams = Array.from({ length: k }, (_, i) => ({ id: `t${i + 1}`, members: [] }));
  ids.forEach((u, i) => teams[i % k].members.push(u));
  return withTeams(st, { size: sz, list: teams.filter((x) => x.members.length) });
}

/** Teams mit der Spielerliste abgleichen: Gegangene raus, Neue ins kleinste Team, leere Teams weg. */
function syncTeams(st) {
  const t = teamsOf(st);
  if (!t.list.length) return st;
  const order = list(st.order);
  let teams = t.list.map((x) => ({ ...x, members: x.members.filter((u) => order.includes(u)) })).filter((x) => x.members.length);
  order.forEach((u) => {
    if (teams.some((x) => x.members.includes(u))) return;
    if (!teams.length) teams.push({ id: 't1', members: [] });
    const smallest = teams.reduce((a, b) => (b.members.length < a.members.length ? b : a));
    smallest.members.push(u);
  });
  if (JSON.stringify(teams) === JSON.stringify(t.list)) return st;
  return { ...st, teams: { ...t, list: teams } };
}

/** Vor einer Team-Frage: vorhandene Teams nehmen (behalten oder fest) – sonst neu auslosen. */
export function ensureTeams(st, { rng = Math.random } = {}) {
  const t = teamsOf(st);
  const order = list(st.order);
  const covers = order.length && order.every((u) => t.list.some((x) => x.members.includes(u)));
  if (t.list.length >= 2 && covers && (t.keep || t.fixed)) return st;
  if (t.fixed && t.list.length) return bump(syncTeams(st));
  return rollTeams(st, { rng });
}

export function setTeamOption(st, key, value) {
  const t = teamsOf(st);
  if (key === 'keep') return t.keep === !!value ? st : withTeams(st, { keep: !!value });
  if (key === 'size') return t.size === clampSize(value) ? st : withTeams(st, { size: clampSize(value) });
  return st;
}

/** Host schiebt eine Person in ein anderes Team (to = Team-Kennung oder 'new'). */
export function moveToTeam(st, uid, to) {
  const t = teamsOf(st);
  if (!list(st.order).includes(uid)) return st;
  let teams = t.list.map((x) => ({ ...x, members: x.members.filter((u) => u !== uid) }));
  if (to === 'new') teams.push({ id: nextTeamId(t.list), members: [uid] });
  else {
    const target = teams.find((x) => x.id === to);
    if (!target) return st;
    target.members.push(uid);
  }
  teams = teams.filter((x) => x.members.length);
  if (JSON.stringify(teams) === JSON.stringify(t.list)) return st;
  return withTeams(st, { list: teams, keep: true }); // von Hand gebaute Teams nicht beim nächsten Mal neu losen
}

/** Zwei Personen tauschen ihre Teams. */
export function swapTeams(st, a, b) {
  const ta = teamOf(st, a);
  const tb = teamOf(st, b);
  if (!ta || !tb || ta.id === tb.id) return st;
  const teams = teamsOf(st).list.map((x) => ({
    ...x,
    members: x.members.map((u) => (u === a ? b : u === b ? a : u)),
  }));
  return withTeams(st, { list: teams, keep: true });
}

/** Teams auflösen (alle wieder einzeln). */
export function clearTeams(st) {
  if (!teamsOf(st).list.length) return st;
  return withTeams(st, { list: [], fixed: false });
}

/** Exakt aufteilen: Die Summe bleibt gleich (Rest geht an die Ersten). */
export function splitEven(total, n) {
  if (!(n > 0)) return [];
  const base = Math.trunc(total / n);
  let rest = total - base * n;
  return Array.from({ length: n }, () => {
    let v = base;
    if (rest > 0) {
      v++;
      rest--;
    } else if (rest < 0) {
      v--;
      rest++;
    }
    return v;
  });
}

/**
 * Feste Teams bilden oder auflösen. Feste Teams spielen als Einheit: Ihre Punkte sind die Summe der
 * Einzelpunkte, und alles, was ein Mitglied holt, wird im Team aufgeteilt.
 * Beim Auflösen: split 'even' verteilt die Teampunkte gleichmäßig, sonst behält jede Person ihren Teil.
 */
export function setFixedTeams(st, on, { split = 'earned', rng = Math.random } = {}) {
  let s = st;
  if (on) {
    if (teamsOf(s).list.length < 2) s = rollTeams(s, { rng });
    return teamsOf(s).fixed ? s : withTeams(s, { fixed: true });
  }
  const t = teamsOf(s);
  if (!t.fixed) return s;
  if (split === 'even') {
    s = withHistory(s, 'Teampunkte gleich verteilt');
    const scores = { ...(s.scores || {}) };
    t.list.forEach((team) => {
      const total = team.members.reduce((a, u) => a + (scores[u] || 0), 0);
      splitEven(total, team.members.length).forEach((v, i) => (scores[team.members[i]] = v));
    });
    s = { ...s, scores };
  }
  return withTeams(s, { fixed: false });
}

/** Feste Teams: Punkte je Team (Summe der Mitglieder), sortiert mit Platz. */
export function teamStandings(st) {
  const scores = st.scores || {};
  const rows = teamsOf(st).list.map((t) => ({ id: t.id, members: t.members, score: t.members.reduce((a, u) => a + (scores[u] || 0), 0) }));
  rows.sort((a, b) => b.score - a.score);
  let place = 0;
  let last = null;
  return rows.map((r, i) => {
    if (r.score !== last) {
      place = i + 1;
      last = r.score;
    }
    return { ...r, place };
  });
}

const stolenOf = (q, uid) => q.mode === 'turn' && (q.owner || q.picker) && uid !== (q.owner || q.picker);

/**
 * Punkte einer Auswertung je Person – für den Vorschlag und für judge.
 * verdicts: { uid: true|false|null }, shares: { uid: 0–1 } (Rangliste/Stufen bei Schätzfragen).
 * Team-Fragen: ein Ergebnis pro Team; jedes Mitglied bekommt es ganz – geteilt, wenn die Regel
 * „Punkte im Team teilen“ an ist oder die Teams fest sind. Feste Teams: Auch Einzelpunkte werden im Team geteilt.
 * Ergebnis: { deltas: { uid: n }, ok: { uid: bool } }.
 */
/** Regeln für die Wertung dieser Frage: Schätzfragen geben ohne die Regel nie Minuspunkte. */
export const rulesFor = (st, q) => (q && q.type === 'estimate' && !(st.rules && st.rules.estPenalty) ? { ...DEFAULT_RULES, ...(st.rules || {}), penalty: 'none' } : st.rules);

/** Können bei dieser Frage Minuspunkte entstehen? (Dann dürfen alle bei Schätzfragen auch passen.) */
export const canLose = (st, q) => {
  const r = rulesFor(st, q) || {};
  return !!r.penalty && r.penalty !== 'none';
};

export function deltasFor(st, verdicts, { shares = {} } = {}) {
  const q = st.q;
  const deltas = {};
  const ok = {};
  const via = {}; // feste Teams: Anteil ohne eigene Antwort
  if (!q) return { deltas, ok, via };
  const t = teamsOf(st);
  const split = t.fixed || !!(st.rules && st.rules.teamSplit);
  if (q.team && t.list.length) {
    const groups =
      q.team === 'relay'
        ? q.answering && (verdicts[q.answering] === true || verdicts[q.answering] === false)
          ? [{ members: (teamOf(st, q.answering) || { members: [q.answering] }).members, share: verdicts[q.answering] ? 1 : 0, answered: [q.answering] }]
          : []
        : t.list.map((team) => {
            const ms = team.members.filter((u) => list(st.order).includes(u) && !sitsOut(st, u));
            const good = ms.filter((u) => verdicts[u] === true).length;
            const share = !ms.length ? 0 : q.team === 'count' ? good / ms.length : good === ms.length ? 1 : 0;
            return { members: ms, share, answered: ms };
          });
    groups.forEach((g) => {
      if (!g.members.length) return;
      const won = g.share > 0;
      // Mit Hinweisen: Es zählt der kleinste Wert im Team (wer am meisten Hinweise gesehen hat).
      const value = Math.min(...g.answered.map((u) => valueFor(q, u)));
      const base = won ? Math.round(value * g.share) : scoreDelta(value, false, { rules: rulesFor(st, q) });
      const parts = split ? splitEven(base, g.members.length) : g.members.map(() => base);
      g.members.forEach((u, i) => {
        deltas[u] = effectiveDelta(st, u, parts[i]);
        ok[u] = won;
      });
    });
    return { deltas, ok, via };
  }
  Object.entries(verdicts || {}).forEach(([uid, v]) => {
    if (v !== true && v !== false) return;
    const value = valueFor(q, uid);
    const sh = shares[uid] != null ? Math.max(0, Math.min(1, Number(shares[uid]) || 0)) : 1;
    deltas[uid] = effectiveDelta(st, uid, scoreDelta(v ? Math.round(value * sh) : value, v, { stolen: stolenOf(q, uid), rules: rulesFor(st, q) }));
    ok[uid] = v;
  });
  if (t.fixed) {
    // Feste Teams: Was ein Mitglied holt oder verliert, gehört dem ganzen Team.
    t.list.forEach((team) => {
      const hit = team.members.filter((u) => u in deltas);
      if (!hit.length) return;
      const total = hit.reduce((a, u) => a + deltas[u], 0);
      const anyOk = hit.some((u) => ok[u]);
      splitEven(total, team.members.length).forEach((v, i) => {
        const u = team.members[i];
        deltas[u] = v;
        if (!(u in ok)) {
          ok[u] = anyOk;
          via[u] = true;
        }
      });
    });
  }
  return { deltas, ok, via };
}

export function judge(st, verdicts, { now, custom = {}, window = 600, shares = {} } = {}) {
  const q = st.q;
  if (!q || q.stage === 'closed' || q.stage === 'buzz' || q.stage === 'relay') return st;
  const calc = deltasFor(st, verdicts || {}, { shares });
  const ids = [...new Set([...Object.keys(calc.deltas), ...Object.keys(custom)])];
  const results = list(q.results).slice();
  const tried = { ...(q.tried || {}) };
  let s = withHistory(st, '');
  const scores = { ...(s.scores || {}) };
  let winner = null;
  ids.forEach((uid) => {
    const isCustom = uid in custom;
    const delta = isCustom ? Math.round(Number(custom[uid]) || 0) : calc.deltas[uid];
    const ok = isCustom ? (verdicts && verdicts[uid] === true) || (!(uid in calc.ok) && delta > 0) || !!calc.ok[uid] : !!calc.ok[uid];
    scores[uid] = isCustom ? (scores[uid] || 0) + delta : applyScore(scores[uid], delta, st.rules);
    const own = verdicts && verdicts[uid];
    const hit = isCustom ? own === true || (own == null && delta > 0) : own === true && !(shares[uid] != null && shares[uid] < 1);
    results.push({ uid, ok, delta, ...(hit ? { hit: true } : {}), ...(calc.via[uid] ? { via: true } : {}) });
    if (ok && !winner && !calc.via[uid] && (q.team !== 'relay' || uid === q.answering)) winner = uid;
    tried[uid] = true;
  });
  // Staffel: Liegt das Team daneben, ist das ganze Team bei dieser Frage raus.
  if (q.team === 'relay' && q.answering) (teamOf(st, q.answering) || { members: [] }).members.forEach((u) => (tried[u] = true));
  const history = list(s.history);
  history[history.length - 1].label = `${q.cat} ${q.full != null ? q.full : q.value}`;
  history[history.length - 1].deltas = Object.fromEntries(results.slice(list(q.results).length).map((r) => [r.uid, r.delta]));
  // Gewertet: Ein „Zeit um“ gehört zur gewerteten Antwort, nicht zur nächsten Runde.
  s = { ...s, history, scores, q: { ...q, results, tried, given: q.given, timeUp: false } };

  if (q.mode === 'all' || winner) return closeQuestion(s, { now, winner });

  // niemand richtig – wie geht es weiter?
  const answered = q.answering;
  if (q.mode === 'solo') return closeQuestion(s, { now, winner: null });
  if (q.mode === 'turn' && st.afterWrong === 'none') return closeQuestion(s, { now, winner: null });
  if (q.mode === 'turn' && st.afterWrong === 'next') {
    const order = list(st.order);
    const start = order.indexOf(answered);
    for (let k = 1; k <= order.length; k++) {
      const cand = order[(start + k) % order.length];
      if (!s.q.tried[cand] && !sitsOut(s, cand)) {
        return bump({
          ...s,
          q: { ...s.q, stage: 'answer', answering: cand, attempt: s.q.attempt + 1, given: null, deadline: answerMs(s) ? now + answerMs(s) : null },
        });
      }
    }
    return closeQuestion(s, { now, winner: null });
  }
  // Buzzer für alle, die noch nicht dran waren. Kann niemand mehr buzzern, bleibt die Frage trotzdem
  // offen: Der Host gibt jemandem den Buzzer zurück oder beendet die Frage selbst.
  return openBuzzer({ ...s, q: { ...s.q, given: null } }, { now, delay: 1500, window });
}

export function closeQuestion(st, { now, winner = null }) {
  const q = st.q;
  if (!q) return st;
  const ok = [...new Set(list(q.results).filter((r) => r.hit).map((r) => r.uid))];
  // done: Ohne Gewinner wäre der Eintrag sonst leer – und leere Einträge lässt die Datenbank weg (Feld wieder offen).
  // v: Wert, mit dem die Frage gespielt wurde (im Endspurt höher als der Feldwert) – fürs erledigte Feld auf dem Board.
  const val = Number.isFinite(q.value) ? { v: q.value } : {};
  const used = { ...(st.used || {}), [q.tile || tileKey(q.b, q.c, q.r)]: { done: true, ...val, ...(winner ? { by: winner } : {}), ...(ok.length ? { ok } : {}) } };
  // Joker gelten genau für eine Frage – danach ist ihre Wirkung vorbei.
  let s = { ...st, used, fx: {}, q: { ...q, stage: 'closed', winner: winner || null, answering: null, deadline: null, timeUp: false, closedAt: now } };
  // Kam der Joker gar nicht zum Einsatz, bekommt die Person ihn zurück (geprüft mit dem Stand vor dem Schließen).
  const j = q.joker;
  if (jokerUnused(st, { winner })) {
    s = returnJoker(s, j.uid, j.type);
    s = { ...s, q: { ...s.q, joker: { ...j, back: true } } };
    s = logJoker(s, { id: `${q.key}-unused`, type: j.type, uid: j.uid, target: j.target || null, at: now, back: 'unused' });
  }
  return bump(s);
}

/**
 * Kam der Joker dieser Frage gar nicht zum Einsatz? Dann gibt es ihn beim Schließen zurück.
 * - Doppelt, Schutzschild, 50:50, Spicken: Die Person ist nie zum Antworten gekommen
 *   (keine Wertung, keine Abgabe, nie dran gewesen).
 * - Aussetzen: Die Person hätte ohnehin nicht antworten können – bei Reihum, wenn die Frage
 *   gar nicht bis zu ihr weitergegangen wäre. Bei Buzzer und „Alle“ war sie wirklich draußen.
 * - Neues Feld wirkt sofort; geschenkte Joker des Hosts kommen nicht „zurück“.
 * Ging die Frage gar nicht erst auf (noch in der Joker-Runde), kommt jeder Joker zurück.
 */
export function jokerUnused(st, { winner = null } = {}) {
  const q = st.q;
  const j = q && q.joker;
  if (!j || j.free || j.back || !isJoker(j.type) || j.type === 'swap' || !j.uid) return false;
  if (q.stage === 'joker') return true;
  if (j.type === 'skip') return !skipMattered(st, j.target, winner);
  const u = j.uid;
  const had = list(q.results).some((r) => r.uid === u) || !!(q.tried && q.tried[u]) || !!(q.given && q.given[u]) || q.answering === u;
  return !had;
}

/** Hätte die ausgesetzte Person bei dieser Frage eine Chance gehabt? */
function skipMattered(st, target, winner) {
  const q = st.q;
  if (q.mode !== 'turn' || q.team) return true; // Buzzer, Alle, Teams: Sie war wirklich draußen.
  if (q.buzz) return true; // Nach einer falschen Antwort war der Buzzer offen – ohne sie.
  const order = list(st.order);
  const start = order.indexOf(q.picker);
  if (start < 0 || !order.includes(target)) return true;
  const off = (u) => (order.indexOf(u) - start + order.length) % order.length;
  const asked = [...Object.keys(q.tried || {}), q.answering].filter((u) => u && order.includes(u));
  const last = Math.max(0, ...asked.map(off));
  if (off(target) < last) return true; // Die Frage ist an ihr vorbei weitergegangen.
  // Reihum weiter, alle anderen lagen daneben – als Nächste wäre sie drangekommen.
  return !winner && st.afterWrong === 'next' && order.every((u) => u === target || (q.tried && q.tried[u]));
}

/** Joker „Neues Feld“: Das Feld bleibt offen, dieselbe Person wählt gleich ein anderes. */
export function swapQuestion(st, uid) {
  const q = st.q;
  if (!q || q.picker !== uid) return st;
  return bump({ ...st, phase: 'board', q: null, turn: uid, fx: {} });
}

/** Timer der Frage ändern: +Sekunden, anhalten oder neu starten. */
export function changeDeadline(st, { now, op, seconds = 10 }) {
  const q = st.q;
  if (!q || !['answer', 'all', 'buzz'].includes(q.stage)) return st;
  // Beim Buzzer läuft die Zeit erst, wenn er offen ist.
  const from = q.stage === 'buzz' && q.buzz ? Math.max(now, q.buzz.openAt || now) : now;
  let deadline = q.deadline;
  const sec = Math.max(-600, Math.min(600, Number(seconds) || 0));
  if (op === 'add') deadline = deadline ? Math.max(now + 1000, deadline + sec * 1000) : sec > 0 ? from + sec * 1000 : null;
  else if (op === 'set') deadline = sec > 0 ? from + sec * 1000 : null;
  else if (op === 'stop') deadline = null;
  else if (op === 'restart') deadline = from + ((q.time || st.rules.answerTime || 30) * 1000);
  // Mehr Zeit oder Timer aus nach „Zeit um“: Es geht weiter.
  if (q.timeUp && op !== 'add' && op !== 'set' && op !== 'stop' && op !== 'restart') return st;
  if (q.timeUp) return bump({ ...st, q: { ...q, deadline: deadline && deadline > now ? deadline : null, timeUp: false } });
  if (deadline === q.deadline) return st;
  return bump({ ...st, q: { ...q, deadline } });
}

/** Wiedergabe von Video oder Ton für alle steuern. pos in Sekunden ab Medienbeginn. */
export function mediaPos(play, now, start = 0) {
  if (!play) return start;
  return play.state === 'play' ? play.pos + Math.max(0, now - play.at) / 1000 : play.pos;
}

/** Welche Wiedergabe: 'media' = Medium der Frage (q.play), 'sol' = Medium der Lösung (q.solPlay). */
const PLAY_KEY = { media: 'play', sol: 'solPlay' };

/**
 * Wiedergabe für alle gleichzeitig steuern – das kann nur der Host.
 * state: 'play' | 'pause' | 'restart' | 'seek' (an pos springen) | 'skip' (delta Sekunden vor oder zurück).
 * dur: Länge des Mediums, wenn bekannt – damit Springen nicht übers Ende geht und „Abspielen“ am Ende von vorn beginnt.
 * Gesprungen wird nur innerhalb des Ausschnitts (Start/Ende aus dem Editor).
 */
export function setPlay(st, { state, now, which = 'media', pos: to = null, delta = 0, dur = null }) {
  const q = st.q;
  const key = PLAY_KEY[which];
  const m = q && (which === 'sol' ? q.solMedia : q.media);
  if (!key || !m) return st;
  const start = Number(m.start) || 0;
  const cut = Number(m.end) || 0;
  const len = Number(dur) > 0 ? Number(dur) : 0;
  const end = cut && len ? Math.min(cut, len) : cut || len || null;
  const clamp = (p) => Math.max(start, end ? Math.min(p, end) : p);
  const cur = q[key];
  const pos = mediaPos(cur, now, start);
  const atEnd = !!(end && pos >= end - 0.05);
  let next;
  if (state === 'restart') next = { state: 'play', pos: start, at: now };
  else if (state === 'play') next = { state: 'play', pos: atEnd ? start : clamp(pos), at: now };
  else if (state === 'pause') next = { state: 'pause', pos: clamp(pos), at: now };
  else if (state === 'seek' || state === 'skip') {
    const target = clamp(state === 'seek' ? Number(to) : pos + (Number(delta) || 0));
    if (!Number.isFinite(target)) return st;
    // Läuft es gerade, läuft es an der neuen Stelle weiter – sonst steht es dort und wartet auf „Weiter“.
    next = { state: cur && cur.state === 'play' && !atEnd ? 'play' : 'pause', pos: target, at: now };
  } else return st;
  let buzz = q.buzz;
  // Buzzer-Frage mit Video/Ton: kurz nach dem Start der Wiedergabe geht der Buzzer auf
  if (which === 'media' && next.state === 'play' && q.stage === 'buzz' && buzz && buzz.openAt > now + 1000) buzz = { ...buzz, openAt: now + 1000 };
  return bump({ ...st, q: { ...q, [key]: next, ...(buzz ? { buzz } : {}) } });
}

/** Niemand weiß es / Frage ohne Wertung schließen. */
export function skipQuestion(st, { now }) {
  if (!st.q || st.q.stage === 'closed') return st;
  return closeQuestion(st, { now, winner: null });
}

/** Frage zurücklegen: das Feld bleibt offen, als wäre nichts passiert (z. B. falsch angetippt). Ein Joker kommt zurück. */
export function putBack(st) {
  if (!st.q || list(st.q.results).length) return st;
  let jokers = st.jokers;
  const j = st.q.joker;
  if (j && j.uid && !j.free && !j.back && isJoker(j.type) && jokers && jokers.left && jokers.left[j.uid]) {
    const mine = jokersLeft(st, j.uid);
    jokers = { ...jokers, left: { ...jokers.left, [j.uid]: { ...mine, [j.type]: mine[j.type] + 1 } } };
  }
  return bump({ ...st, phase: 'board', q: null, fx: {}, jokers });
}

/**
 * Frage ganz zurücklegen – auch nach der Wertung (Ersatz, wenn der Verlauf des Hosts fehlt):
 * Punkte der Frage zurück, versteckter Joker zurück, eingesetzter Joker zurück, Feld wieder offen.
 */
export function putBackAll(st) {
  const q = st.q;
  if (!q) return st;
  const scores = { ...(st.scores || {}) };
  list(q.results).forEach((r) => (scores[r.uid] = (scores[r.uid] || 0) - (r.delta || 0)));
  let s = { ...st, scores, q: { ...q, results: [] } };
  if (q.prize && PRIZE_TYPES.includes(q.prize.type)) {
    list(q.prize.to).forEach((u) => (s = q.prize.type === 'duel' ? giveDuel(s, u, -1) : giveJoker(s, u, q.prize.type, -1)));
  }
  const used = { ...(s.used || {}) };
  delete used[q.tile];
  const prized = { ...(s.prized || {}) };
  delete prized[q.tile];
  return putBack({ ...s, used, prized, q: { ...s.q, results: [] } });
}

export function showSolution(st, text, solMedia = null, extra = null) {
  if (!st.q) return st;
  return bump({ ...st, q: { ...st.q, ...(extra || {}), solution: String(text || ''), solMedia: solMedia || null } });
}

/** Zurück zum Board. Reihum ist die nächste Person nach der, die gewählt hat, dran. */
export function backToBoard(st) {
  if (!st.q || st.q.stage !== 'closed') return st;
  const order = list(st.order);
  let turn = st.turn;
  if (st.rules.winnerPicks && st.q.winner && order.includes(st.q.winner)) turn = st.q.winner;
  else turn = nextInOrder(order, st.q.picker || st.turn, order);
  return bump({ ...st, phase: 'board', q: null, turn });
}

export function standings(st) {
  const order = list(st.order);
  const scores = st.scores || {};
  const ids = [...new Set([...order, ...Object.keys(scores)])];
  const sorted = ids.sort((a, b) => (scores[b] || 0) - (scores[a] || 0));
  let place = 0;
  let last = null;
  return sorted.map((uid, i) => {
    const score = scores[uid] || 0;
    if (score !== last) {
      place = i + 1;
      last = score;
    }
    return { uid, score, place };
  });
}

// ---------- Joker ----------

const clampCount = (n) => Math.max(0, Math.min(9, Math.round(Number(n) || 0)));

/** Wie viele Joker jede Person bekommt (Lobby: gilt sofort für alle, im Spiel für Neue). */
export function setJokerSet(st, type, n) {
  if (!JOKER_IDS.includes(type) || (type === 'swap' && st.jokerMode === 'board' && Number(n) > 0)) return st;
  const jk = st.jokers || { set: { ...NO_JOKERS }, left: {} };
  const v = clampCount(n);
  if ((jk.set || {})[type] === v) return st;
  const set = { ...NO_JOKERS, ...(jk.set || {}), [type]: v };
  let left = jk.left || {};
  if (st.phase === 'lobby') {
    left = Object.fromEntries(list(st.order).map((u) => [u, { ...NO_JOKERS, ...(left[u] || {}), [type]: v }]));
  }
  return bump({ ...st, jokers: { set, left } });
}

/** Host gibt oder nimmt einer Person einen Joker. */
export function giveJoker(st, uid, type, delta) {
  if (!JOKER_IDS.includes(type) || !list(st.order).includes(uid)) return st;
  const jk = st.jokers || { set: { ...NO_JOKERS }, left: {} };
  const mine = { ...NO_JOKERS, ...((jk.left || {})[uid] || {}) };
  const v = clampCount(mine[type] + delta);
  if (v === mine[type]) return st;
  return bump({ ...st, jokers: { ...jk, left: { ...(jk.left || {}), [uid]: { ...mine, [type]: v } } } });
}

export const jokersLeft = (st, uid) => ({ ...NO_JOKERS, ...((st.jokers && st.jokers.left && st.jokers.left[uid]) || {}) });
export const jokersInGame = (st) => JOKER_IDS.some((j) => ((st.jokers && st.jokers.set) || {})[j] > 0) || Object.values((st.jokers && st.jokers.left) || {}).some((m) => JOKER_IDS.some((j) => m[j] > 0));

/** Wie Joker eingesetzt werden: in der Joker-Runde nach der Feldwahl oder vorher auf dem Board. */
export const JOKER_MODES = {
  round: { name: 'Joker-Runde', help: 'Nach der Feldwahl gibt es eine kurze Joker-Runde. Alle sehen Kategorie, Wert und Art der Frage und können einen Joker einsetzen, bevor die Frage aufgeht.' },
  board: { name: 'Auf dem Board', help: 'Joker werden auf dem Board eingesetzt und gelten für die nächste Frage. Passt ein Joker dann nicht zur Frage, bekommt die Person ihn automatisch zurück.' },
};
export const isJoker = (type) => typeof type === 'string' && Object.prototype.hasOwnProperty.call(JOKERS, type);
export const jokerModeOf = (st) => (st && st.jokerMode === 'board' ? 'board' : 'round');

/** Joker-Art festlegen – nur vor dem Spielstart. */
export function setJokerMode(st, mode) {
  if (st.phase !== 'lobby' || !Object.prototype.hasOwnProperty.call(JOKER_MODES, mode) || jokerModeOf(st) === mode) return st;
  let s = { ...st, jokerMode: mode };
  // „Neues Feld“ braucht ein gewähltes Feld – auf dem Board gibt es ihn nicht.
  if (mode === 'board') s = setJokerSet({ ...s, v: s.v }, 'swap', 0);
  return bump(s);
}

/** Welche Joker es in dieser Joker-Art überhaupt gibt („Neues Feld“ braucht ein gewähltes Feld). */
export const jokerTypesFor = (st) => (jokerModeOf(st) === 'board' ? JOKER_IDS.filter((j) => j !== 'swap') : JOKER_IDS);

/**
 * Kann diese Person bei der gewählten Frage überhaupt antworten? Bei Solo (und Reihum ohne
 * Weitergeben) antwortet nur, wer gewählt hat – sonst kann es jede Person werden.
 */
function mayAnswer(st, uid) {
  const q = st.q;
  if (!q || !q.picker) return true;
  if (q.mode === 'solo' || (q.mode === 'turn' && st.afterWrong === 'none')) return uid === q.picker;
  return true;
}

function skipTargetWhy(st, uid, target) {
  if (!target || !list(st.order).includes(target)) return 'Wähl aus, wer aussetzen soll.';
  if (target === uid) return 'Du kannst dich nicht selbst aussetzen lassen.';
  if (st.q && st.q.mode === 'turn' && st.q.picker === target) return 'Wer die Frage ausgesucht hat, kann bei Reihum-Fragen nicht aussetzen.';
  if (st.q && !mayAnswer(st, target)) return 'Diese Person antwortet bei dieser Frage sowieso nicht.';
  return '';
}

/** Wen diese Person gerade aussetzen lassen kann. */
export const skipTargets = (st, uid) => list(st.order).filter((u) => !skipTargetWhy(st, uid, u));

export const inJokerRound = (st) => st.phase === 'question' && !!st.q && st.q.stage === 'joker';

const NO_PENALTY = 'Falsche Antworten kosten gerade keine Punkte – der Schild bringt nichts.';

/**
 * Passt dieser Joker zur gewählten Frage (st.q)? Leer heißt ja.
 * Beim Aussetzen ohne Ziel heißt leer: Es gibt jemanden, den man aussetzen lassen kann.
 */
function fitWhy(st, uid, type, target) {
  const q = st.q;
  const notMine = 'Bei dieser Frage antwortet nur, wer das Feld gewählt hat.';
  switch (type) {
    case 'double':
      return mayAnswer(st, uid) ? '' : notMine;
    case 'shield':
      if (!st.rules || !st.rules.penalty || st.rules.penalty === 'none') return NO_PENALTY;
      if (!canLose(st, q)) return 'Schätzfragen kosten gerade keine Punkte – der Schild bringt nichts.';
      return mayAnswer(st, uid) ? '' : notMine;
    case 'skip':
      if (target == null) return skipTargets(st, uid).length ? '' : 'Bei dieser Frage kann niemand aussetzen.';
      return skipTargetWhy(st, uid, target);
    case 'peek':
      return q.mode === 'all' ? '' : 'Geht nur bei Fragen, die alle gleichzeitig beantworten.';
    case 'fifty':
      if (q.type !== 'choice' || (q.nopts || 0) < 3) return 'Geht nur bei Auswahlfragen mit mindestens drei Antworten.';
      return mayAnswer(st, uid) ? '' : notMine;
    case 'swap':
      return q.picker && q.picker === uid ? '' : 'Nur wer das Feld gewählt hat, kann es tauschen.';
    default:
      return 'Diesen Joker gibt es nicht.';
  }
}

/** Joker-Runde: Warum dieser Joker gerade nicht geht – leer, wenn er geht. */
export function jokerBlocked(st, uid, type, target = null) {
  if (!isJoker(type)) return 'Diesen Joker gibt es nicht.';
  if (!list(st.order).includes(uid)) return 'Du spielst gerade nicht mit.';
  if (!(jokersLeft(st, uid)[type] > 0)) return 'Du hast keinen mehr.';
  if (!inJokerRound(st)) {
    return st.phase === 'question' && st.q && st.q.stage !== 'closed'
      ? 'Zu spät – die Frage ist schon aufgedeckt.'
      : 'Joker setzt du ein, nachdem ein Feld gewählt ist – bevor die Frage aufgeht.';
  }
  if (st.q.joker) return 'Für diese Frage ist schon ein Joker eingesetzt.';
  return fitWhy(st, uid, type, target);
}

/** Welche Joker diese Person bei der gewählten Frage einsetzen könnte. */
export const usableJokers = (st, uid) => JOKER_IDS.filter((j) => !jokerBlocked(st, uid, j));

/**
 * Board-Modus: Warum dieser Joker gerade nicht für die nächste Frage eingesetzt werden kann.
 * Was erst von der Frage abhängt (z. B. Spicken nur bei „Alle“), prüft die App beim Aufdecken.
 */
export function armBlocked(st, uid, type, target = null) {
  if (!isJoker(type)) return 'Diesen Joker gibt es nicht.';
  if (!list(st.order).includes(uid)) return 'Du spielst gerade nicht mit.';
  if (type === 'swap') return '„Neues Feld“ gibt es nur mit Joker-Runde.';
  if (!(jokersLeft(st, uid)[type] > 0)) return 'Du hast keinen mehr.';
  if (st.phase !== 'board') return st.phase === 'question' ? 'Gerade läuft eine Frage. Joker gehen wieder auf dem Board.' : 'Das Spiel läuft gerade nicht.';
  if (st.jarm) return st.jarm.uid === uid ? 'Du hast schon einen Joker für die nächste Frage eingesetzt.' : 'Für die nächste Frage ist schon ein Joker eingesetzt.';
  if (type === 'shield' && (!st.rules || !st.rules.penalty || st.rules.penalty === 'none')) return NO_PENALTY;
  if (type === 'skip') {
    if (target == null) return skipTargets(st, uid).length ? '' : 'Gerade kann niemand aussetzen.';
    return skipTargetWhy(st, uid, target);
  }
  return '';
}

export const armableJokers = (st, uid) => jokerTypesFor(st).filter((j) => !armBlocked(st, uid, j));

function takeJoker(st, uid, type) {
  const mine = jokersLeft(st, uid);
  if (!(mine[type] > 0)) return st;
  return { ...st, jokers: { ...st.jokers, left: { ...(st.jokers.left || {}), [uid]: { ...mine, [type]: mine[type] - 1 } } } };
}

function returnJoker(st, uid, type) {
  if (!uid || !isJoker(type)) return st;
  const jk = st.jokers || { set: { ...NO_JOKERS }, left: {} };
  const mine = jokersLeft(st, uid);
  return { ...st, jokers: { ...jk, left: { ...(jk.left || {}), [uid]: { ...mine, [type]: clampCount(mine[type] + 1) } } } };
}

const logJoker = (st, entry) => ({ ...st, jlog: [...list(st.jlog).slice(-5), entry] });

/** Joker für die aktuelle Frage wirksam machen (Wirkung in fx, Merker in q.joker). */
function applyJoker(st, j) {
  const who = j.type === 'skip' ? j.target : j.uid;
  return { ...st, fx: { ...(st.fx || {}), [j.type]: { [who]: true } }, q: { ...st.q, joker: j } };
}

/**
 * Beim Aufdecken (Board-Modus): Der vorher eingesetzte Joker gilt, wenn er zur Frage passt –
 * sonst bekommt die Person ihn zurück. Vom Host gesetzte Joker (force) gelten immer.
 */
function applyArmed(st, now) {
  const a = st.jarm;
  if (!a) return st;
  let s = { ...st, jarm: null };
  if (!list(s.order).includes(a.uid) || (a.type === 'skip' && !list(s.order).includes(a.target))) {
    return a.free ? s : returnJoker(s, a.uid, a.type);
  }
  const why = a.force ? '' : fitWhy(s, a.uid, a.type, a.target);
  if (why) return logJoker(returnJoker(s, a.uid, a.type), { id: `${a.id}-back`, type: a.type, uid: a.uid, target: a.target || null, at: now, back: why });
  s = applyJoker(s, { uid: a.uid, type: a.type, target: a.target || null, at: a.at, ...(a.force ? { by: 'host' } : {}), ...(a.free ? { free: true } : {}) });
  return logJoker(s, { id: `${a.id}-on`, type: a.type, uid: a.uid, target: a.target || null, at: now });
}

/**
 * Eingabe zu Jokern vom Gerät einer Person. Jede id zählt nur einmal; geht etwas nicht,
 * steht der Grund in jrej[uid] (die Person behält ihren Joker).
 * Joker-Runde: { id, key, type, target } oder { id, key, pass: true }.
 * Board-Modus: { id, type, target } zum Einsetzen für die nächste Frage, { id, cancel: true } zum Zurücknehmen.
 */
export function useJoker(st, uid, input, { now }) {
  const id = input && input.id;
  if (!id || typeof id !== 'string' || (st.jseen && st.jseen[uid] === id)) return st;
  let s = { ...st, jseen: { ...(st.jseen || {}), [uid]: id } };
  const reject = (why) => bump({ ...s, jrej: { ...(st.jrej || {}), [uid]: { id, why } } });
  const type = input.type;
  const target = typeof input.target === 'string' ? input.target : null;
  // Derselbe Kanal trägt auch die Staffel-Wahl und die Duell-Herausforderung.
  if (type === 'relay') {
    if (input.key && (!st.q || input.key !== st.q.key)) return bump(s);
    const n = relayPick(s, uid, target, { now });
    return n === s ? bump(s) : n;
  }
  if (type === 'duel') return challenge(st, uid, { id, target, stake: input.stake, now });

  if (jokerModeOf(st) === 'board') {
    if (input.cancel) {
      if (st.phase !== 'board' || !st.jarm || st.jarm.uid !== uid) return bump(s);
      const back = st.jarm.free ? { ...s, jarm: null } : returnJoker({ ...s, jarm: null }, uid, st.jarm.type);
      return bump(logJoker(back, { id, type: st.jarm.type, uid, target: st.jarm.target || null, at: now, cancel: true }));
    }
    if (input.pass) return bump(s);
    if (type === 'skip' && !target) return reject('Wähl aus, wer aussetzen soll.');
    const why = armBlocked(s, uid, type, target);
    if (why) return reject(why);
    s = takeJoker(s, uid, type);
    s = { ...s, jarm: { id, uid, type, target: type === 'skip' ? target : null, at: now } };
    return bump(logJoker(s, { id, type, uid, target: type === 'skip' ? target : null, at: now, armed: true }));
  }

  const sameQuestion = !input.key || (st.q && input.key === st.q.key);
  if (input.pass) return bump(sameQuestion ? passJoker(s, uid) : s);
  if (input.cancel) return bump(s);
  if (!sameQuestion) return reject('Die Frage ist schon vorbei.');
  if (type === 'skip' && !target) return reject('Wähl aus, wer aussetzen soll.');
  const why = jokerBlocked(s, uid, type, target);
  if (why) return reject(why);
  s = logJoker(takeJoker(s, uid, type), { id, type, uid, target: type === 'skip' ? target : null, at: now });
  if (type === 'swap') return swapQuestion(s, uid);
  return bump(applyJoker(s, { uid, type, target: type === 'skip' ? target : null, at: now }));
}

/** „Ohne Joker weiter“ in der Joker-Runde. */
export function passJoker(st, uid) {
  const q = st.q;
  if (!inJokerRound(st) || q.joker || !list(st.order).includes(uid) || (q.jpass && q.jpass[uid])) return st;
  return bump({ ...st, q: { ...q, jpass: { ...(q.jpass || {}), [uid]: true } } });
}

/** Host: Joker-Runde verlängern. */
export function extendJokerRound(st, { now, seconds = 10 }) {
  if (!inJokerRound(st) || st.q.joker) return st;
  return bump({ ...st, q: { ...st.q, jokerUntil: Math.max(st.q.jokerUntil || now, now) + seconds * 1000 } });
}

/**
 * Ist die Joker-Runde vorbei? Ja, wenn ein Joker eingesetzt und angesagt ist, die Zeit um ist
 * oder alle, die online sind und einen passenden Joker hätten, „Ohne Joker“ gewählt haben.
 * online = Liste der uids, die gerade verbunden sind.
 */
export function jokerRoundDone(st, { now, online = [] }) {
  if (!inJokerRound(st)) return false;
  const q = st.q;
  if (q.joker) return now >= (q.joker.at || 0) + JOKER_SHOW_MS;
  if (now >= (q.jokerUntil || 0)) return true;
  const deciders = list(st.order).filter((u) => online.includes(u) && usableJokers(st, u).length);
  return deciders.every((u) => q.jpass && q.jpass[u]);
}

// ---------- Joker: Eingriffe des Hosts ----------

/** Der Joker, der gerade gilt: für die offene Frage (q.joker) oder im Board-Modus für die nächste (jarm). */
export function activeJoker(st) {
  if (st.phase === 'question' && st.q && st.q.joker && st.q.stage !== 'closed') return { ...st.q.joker, when: 'now' };
  if (st.phase === 'board' && st.jarm) return { ...st.jarm, when: 'next' };
  return null;
}

/** Warum der Host diesen Joker gerade nicht für uid einsetzen kann. Passt er laut App nicht, darf der Host trotzdem. */
export function hostJokerBlocked(st, uid, type, target = null) {
  if (!isJoker(type)) return 'Diesen Joker gibt es nicht.';
  if (!list(st.order).includes(uid)) return 'Diese Person spielt gerade nicht mit.';
  if (activeJoker(st)) return 'Es gilt schon ein Joker. Gib ihn zuerst zurück.';
  if (type === 'swap') return '„Neues Feld“: Leg die Frage stattdessen zurück.';
  if (type === 'skip') {
    if (!target || !list(st.order).includes(target) || target === uid) return 'Wähl aus, wer aussetzen soll.';
    const q = st.q;
    if (q && q.stage === 'answer' && q.answering === target) return 'Diese Person antwortet gerade.';
  }
  if (st.phase === 'board') return '';
  if (st.phase !== 'question' || !st.q || st.q.stage === 'closed') return 'Gerade läuft keine Frage.';
  if (list(st.q.results).some((r) => r.uid === (type === 'skip' ? target : uid))) return 'Diese Person ist bei der Frage schon gewertet.';
  return '';
}

/**
 * Host setzt einen Joker für eine Person ein – auch wenn die App ihn für unpassend hält.
 * Auf dem Board gilt er für die nächste Frage, sonst sofort. Hat die Person noch einen, wird er abgezogen.
 */
export function hostSetJoker(st, uid, type, target = null, { now }) {
  if (hostJokerBlocked(st, uid, type, target)) return st;
  const free = !(jokersLeft(st, uid)[type] > 0); // hat die Person keinen mehr, schenkt der Host ihn
  const j = { uid, type, target: type === 'skip' ? target : null, at: now, ...(free ? { free: true } : {}) };
  let s = takeJoker(st, uid, type);
  const id = `host-${now}`;
  if (st.phase === 'board') {
    s = { ...s, jarm: { id, ...j, force: true } };
    return bump(logJoker(s, { id, ...j, armed: true, by: 'host' }));
  }
  s = applyJoker(s, { ...j, by: 'host' });
  return bump(logJoker(s, { id, ...j, by: 'host' }));
}

/** Host gibt den gerade geltenden Joker zurück: Die Wirkung ist weg, die Person bekommt ihn wieder. */
export function hostReturnJoker(st, { now }) {
  const a = activeJoker(st);
  if (!a) return st;
  let s = a.free ? st : returnJoker(st, a.uid, a.type);
  if (a.when === 'next') s = { ...s, jarm: null };
  else {
    const fx = { ...(s.fx || {}) };
    delete fx[a.type];
    s = { ...s, fx, q: { ...s.q, joker: null } };
  }
  return bump(logJoker(s, { id: `host-back-${now}`, type: a.type, uid: a.uid, target: a.target || null, at: now, back: 'host' }));
}


// ---------- Buzzer-Staffel ----------

export const RELAY_MS = 12000; // so lange hat die buzzernde Person, ein Teammitglied zu wählen

/** Wer gebuzzert hat, wählt, wer aus dem Team antwortet (force: Host oder Zeit um). */
export function relayPick(st, uid, target, { now, force = false }) {
  const q = st.q;
  if (!q || q.stage !== 'relay' || !q.relay) return st;
  if (!force && uid !== q.relay.presser) return st;
  if (!list(q.relay.options).includes(target)) return st;
  return bump({
    ...st,
    q: { ...q, stage: 'answer', answering: target, attempt: q.attempt + 1, deadline: answerMs(st) ? now + answerMs(st) : null, relay: { ...q.relay, to: target } },
  });
}

// ---------- Versteckte Joker hinter Fragen ----------

export const DUEL_NAME = 'Duell-Joker';
export const PRIZE_TYPES = [...JOKER_IDS, 'duel'];
export const prizeName = (type) => (type === 'duel' ? DUEL_NAME : JOKERS[type] ? `Joker „${JOKERS[type].name}“` : 'Joker');

/**
 * Nach dem Schließen: Wer bei dieser Frage am meisten Punkte geholt hat, bekommt den versteckten Joker
 * (bei Gleichstand alle mit diesem Wert). Hat niemand Punkte geholt, ist er weg.
 */
export function awardPrize(st, type) {
  const q = st.q;
  if (!q || q.stage !== 'closed' || q.prize || !PRIZE_TYPES.includes(type)) return st;
  // Wieder geöffnetes Feld: Der Joker wurde hier schon vergeben – nicht noch einmal.
  if (st.prized && st.prized[q.tile]) return bump({ ...st, q: { ...q, prize: { type, to: [], again: true } } });
  // Nur wer selbst (bzw. als Team) richtig lag – nicht, wer bei festen Teams nur mitverdient hat.
  const res = list(q.results).filter((r) => r.ok && !r.via && r.delta > 0);
  const best = Math.max(0, ...res.map((r) => r.delta));
  const to = best > 0 ? [...new Set(res.filter((r) => r.delta === best).map((r) => r.uid))].filter((u) => list(st.order).includes(u)) : [];
  let s = st;
  to.forEach((u) => {
    s = type === 'duel' ? giveDuel(s, u, 1) : giveJoker(s, u, type, 1);
  });
  // Gemerkt wird nur, wenn ihn jemand bekommen hat – sonst liegt er beim Wiederöffnen noch da.
  return bump({ ...s, ...(to.length ? { prized: { ...(s.prized || {}), [q.tile]: true } } : {}), q: { ...s.q, prize: { type, to } } });
}

// ---------- Duell-Joker ----------

export const duelsLeft = (st, uid) => Math.max(0, Number(((st && st.duelJ) || {})[uid]) || 0);
export const duelHolders = (st) => list(st.order).filter((u) => duelsLeft(st, u) > 0);

export function giveDuel(st, uid, delta) {
  if (!list(st.order).includes(uid)) return st;
  const v = clampCount(duelsLeft(st, uid) + delta);
  if (v === duelsLeft(st, uid)) return st;
  return bump({ ...st, duelJ: { ...(st.duelJ || {}), [uid]: v } });
}

/** Warum diese Herausforderung nicht geht – leer, wenn sie geht. */
export function challengeBlocked(st, uid, target, stake) {
  if (st.phase !== 'duel') return 'Duelle gibt es am Spielende.';
  if (!(duelsLeft(st, uid) > 0)) return 'Du hast keinen Duell-Joker.';
  if (st.duel) return 'Gerade läuft schon ein Duell.';
  if (!target || target === uid || !list(st.order).includes(target)) return 'Wähl aus, wen du herausforderst.';
  const max = (st.scores || {})[uid] || 0;
  if (max < 1) return 'Du hast keine Punkte, die du setzen kannst.';
  const n = Math.round(Number(stake));
  if (!(n >= 1)) return 'Setz mindestens 1 Punkt.';
  if (n > max) return `Du kannst höchstens ${max} Punkte setzen.`;
  return '';
}

/**
 * Herausforderung (vom Gerät der Person über den Joker-Kanal: { id, type: 'duel', target, stake }
 * oder vom Host). Der Duell-Joker ist damit verbraucht.
 */
export function challenge(st, uid, { id, target, stake, now, byHost = false }) {
  let s = st;
  if (!byHost) {
    if (!id || (st.jseen && st.jseen[uid] === id)) return st;
    s = { ...st, jseen: { ...(st.jseen || {}), [uid]: id } };
  }
  const why = challengeBlocked(s, uid, target, stake);
  if (why) return byHost ? st : bump({ ...s, jrej: { ...(st.jrej || {}), [uid]: { id, why } } });
  s = { ...s, duelJ: { ...(s.duelJ || {}), [uid]: duelsLeft(s, uid) - 1 } };
  return bump({ ...s, duel: { id: id || `host-${now}`, a: uid, b: target, stake: Math.round(Number(stake)), stage: 'setup', at: now } });
}

/** Host bricht das Duell vor dem Ergebnis ab: Der Joker geht zurück. */
export function cancelDuel(st) {
  const d = st.duel;
  if (!d || d.stage === 'done') return st;
  return bump({ ...st, duel: null, duelJ: { ...(st.duelJ || {}), [d.a]: duelsLeft(st, d.a) + 1 } });
}

const duelOther = (d, uid) => (uid === d.a ? d.b : d.a);

/** Aufzählung starten: item = Nummer im Quiz, total = Anzahl Einträge, seconds = Zeit pro Zug. */
export function startDuelList(st, { item, title, total, seconds = 10, first = null, now }) {
  const d = st.duel;
  if (!d || d.stage === 'done') return st;
  const sec = Math.max(3, Math.min(120, Math.round(Number(seconds) || 10)));
  const turn = first === d.a || first === d.b ? first : (d.list && d.list.turn) || d.a;
  // Erst einmal lesen: Die Zeit läuft, wenn der Host „Los“ tippt.
  return bump({
    ...st,
    duel: { ...d, stage: 'list', question: null, solution: null, given: null, shown: null, revealed: false, list: { item, title: String(title || '').slice(0, 300), total: Math.max(0, Number(total) || 0), seconds: sec, shown: [], turn, deadline: null, paused: null, waiting: true } },
  });
}

/** Host tippt „Los“: nach einem kurzen Countdown läuft die Zeit für die Person, die anfängt. */
export function duelGo(st, { now, countdown = 3 }) {
  const d = st.duel;
  const l = d && d.list;
  if (!l || d.stage !== 'list' || !l.waiting) return st;
  const startAt = now + Math.max(0, countdown) * 1000;
  return bump({ ...st, duel: { ...d, list: { ...l, waiting: false, startAt, deadline: startAt + l.seconds * 1000 } } });
}

/** Host deckt einen genannten Eintrag auf: Er erscheint bei allen, die andere Person ist dran, die Zeit läuft neu. */
export function revealDuelItem(st, { i, text, now }) {
  const d = st.duel;
  const l = d && d.list;
  if (!l || (d.stage !== 'list' && d.stage !== 'timeup') || list(l.shown).some((x) => x.i === i)) return st;
  const shown = [...list(l.shown), { i, text: String(text || '').slice(0, 120), by: l.turn }];
  const done = shown.length >= l.total;
  return bump({
    ...st,
    duel: { ...d, stage: 'list', loser: null, list: { ...l, shown, turn: duelOther(d, l.turn), deadline: done ? null : now + l.seconds * 1000, paused: null, done, waiting: false } },
  });
}

/** Timer im Duell: pause, resume, add (±Sekunden), set (Sekunden pro Zug), turn (wer dran ist). */
export function duelControl(st, { op, seconds = 5, uid = null, now }) {
  const d = st.duel;
  const l = d && d.list;
  if (!l || (d.stage !== 'list' && d.stage !== 'timeup')) return st;
  let next = { ...l };
  let stage = d.stage;
  if (op === 'pause' && l.deadline) next = { ...l, deadline: null, paused: Math.max(0, l.deadline - now) };
  else if (op === 'resume') {
    next = { ...l, deadline: now + (l.paused != null ? l.paused : l.seconds * 1000), paused: null };
    stage = 'list';
  } else if (op === 'add') {
    const ms = (Number(seconds) || 0) * 1000;
    if (l.deadline) next = { ...l, deadline: Math.max(now + 1000, l.deadline + ms) };
    else if (l.paused != null) next = { ...l, paused: Math.max(1000, l.paused + ms) };
    else if (ms > 0) {
      next = { ...l, deadline: now + ms };
      stage = 'list';
    }
  } else if (op === 'set') next = { ...l, seconds: Math.max(3, Math.min(120, Math.round(Number(seconds) || 10))) };
  else if (op === 'turn' && (uid === d.a || uid === d.b)) {
    // Pausiert bleibt pausiert (mit voller Zeit), sonst läuft die Zeit für die gewählte Person neu.
    next = l.paused != null ? { ...l, turn: uid, paused: l.seconds * 1000 } : { ...l, turn: uid, deadline: l.done ? null : now + l.seconds * 1000 };
    stage = 'list';
  }
  else return st;
  if (JSON.stringify(next) === JSON.stringify(l) && stage === d.stage) return st;
  return bump({ ...st, duel: { ...d, stage, list: next, ...(stage === 'list' ? { loser: null } : {}) } });
}

/** Zeit um im Duell: Wer dran war, hätte verloren – der Host bestätigt oder gibt Zeit nach. */
export function duelTimeUp(st, { now }) {
  const d = st.duel;
  const l = d && d.list;
  if (!l || d.stage !== 'list' || !l.deadline || now < l.deadline) return st;
  return bump({ ...st, duel: { ...d, stage: 'timeup', loser: l.turn, list: { ...l, deadline: null, paused: null } } });
}

/** Duell mit einer normalen Frage: nur der öffentliche Teil (ohne Lösung). */
export function startDuelQuestion(st, { item, question, now }) {
  const d = st.duel;
  if (!d || d.stage === 'done' || !question) return st;
  const type = QTYPES.includes(question.type) ? question.type : 'text';
  const pub = {
    item,
    type,
    text: String(question.question || '').slice(0, 600),
    options: type === 'choice' ? list(question.options).map(String).filter((o) => o.trim()) : null,
    unit: type === 'estimate' ? String(question.unit || '') : null,
    at: now,
  };
  return bump({ ...st, duel: { ...d, stage: 'question', list: null, question: pub, solution: null, given: null, shown: null, revealed: false } });
}

/** Kennung der laufenden Duell-Frage – Antworten mit einer anderen Kennung zählen nicht. */
export const duelKey = (d) => (d && d.question ? `d:${Number(d.question.at || 0).toString(36)}:${d.question.item}` : null); // kurz: Eingaben dürfen höchstens 40 Zeichen Kennung haben

/** Eine Person im Duell hat abgegeben (im Spielstand nur der Merker, die Antwort sieht erst der Host). */
export function duelAnswered(st, uid, answer) {
  const d = st.duel;
  if (!d || d.stage !== 'question' || d.revealed || (uid !== d.a && uid !== d.b)) return st;
  if (!answer || answer.key !== duelKey(d) || (d.given && d.given[uid])) return st;
  return bump({ ...st, duel: { ...d, given: { ...(d.given || {}), [uid]: true } } });
}

/** Host löst auf: Beide Antworten und die Lösung sind für alle sichtbar. */
export function duelReveal(st, { answers = {}, solution = '' }) {
  const d = st.duel;
  if (!d || !d.question) return st;
  const shown = {};
  [d.a, d.b].forEach((u) => (shown[u] = answers[u] ? givenOf(d.question, answers[u]) : null));
  // revealed: eigener Merker – ein leeres shown-Objekt würde die Datenbank weglassen
  return bump({ ...st, duel: { ...d, revealed: true, shown, solution: String(solution || '') } });
}

/** Vorschlag, wer das Duell mit dieser Frage gewinnt (null = Host entscheidet, z. B. beide richtig). */
export function duelSuggest(st, question, answers = {}) {
  const d = st.duel;
  if (!d || !d.question || !question) return null;
  const g = (u) => (answers[u] ? givenOf(d.question, answers[u]) : null);
  const ga = g(d.a);
  const gb = g(d.b);
  if (d.question.type === 'estimate') {
    const t = Number(question.number);
    const da = ga && Number.isFinite(ga.num) ? Math.abs(ga.num - t) : Infinity;
    const db = gb && Number.isFinite(gb.num) ? Math.abs(gb.num - t) : Infinity;
    return da === db ? null : da < db ? d.a : d.b;
  }
  const oa = !!(ga && autoVerdict(question, ga).ok);
  const ob = !!(gb && autoVerdict(question, gb).ok);
  return oa === ob ? null : oa ? d.a : d.b;
}

/** Ergebnis: Wer gewinnt, bekommt den Einsatz – die andere Person verliert ihn. */
export function finishDuel(st, { winner, now }) {
  const d = st.duel;
  if (!d || d.stage === 'done' || (winner !== d.a && winner !== d.b)) return st;
  const loser = duelOther(d, winner);
  let s = withHistory(st, `Duell ${d.stake}`);
  const scores = { ...(s.scores || {}) };
  // Wer gewinnt, nimmt den Einsatz der anderen Person ab – höchstens so viel, wie sie hat.
  // Duelle gehen nie ins Minus, auch nicht mit der Regel „Minuspunkte erlaubt“.
  const before = scores[loser] || 0;
  const lost = Math.max(0, Math.min(d.stake, before));
  scores[loser] = before - lost;
  scores[winner] = (scores[winner] || 0) + lost;
  return bump({ ...s, scores, duel: { ...d, stage: 'done', winner, loser, lost, endedAt: now, list: d.list ? { ...d.list, deadline: null, paused: null } : null } });
}

/** Nach dem Ergebnis: zurück zur Duell-Übersicht. */
export function closeDuel(st) {
  if (!st.duel || st.duel.stage !== 'done') return st;
  return bump({ ...st, duel: null, duelLog: [...list(st.duelLog), { a: st.duel.a, b: st.duel.b, stake: st.duel.stake, winner: st.duel.winner }].slice(-20) });
}

/** Duelle beenden (übrige Duell-Joker verfallen) und den Endstand zeigen. */
export function finishDuels(st, { now }) {
  if (st.phase !== 'duel' || (st.duel && st.duel.stage !== 'done')) return st;
  const s = st.duel ? closeDuel(st) : st;
  return bump({ ...s, phase: 'end', endedAt: now });
}

// ---------- Endspurt ----------

/** Wie viele Fragen auf dem Board noch offen sind. */
export function openLeft(st, b = st.board) {
  const board = st.boards && st.boards[b];
  if (!board) return 0;
  let n = 0;
  board.cats.forEach((c, ci) => c.values.forEach((_, ri) => c.filled[ri] && !(st.used && st.used[tileKey(b, ci, ri)]) && n++));
  return n;
}

/** Endspurt aktiv? Ab der eingestellten Zahl offener Fragen zählen die restlichen mehr. */
export function finalActive(st, b = st.board) {
  const n = Number(st.rules && st.rules.finalN) || 0;
  const left = openLeft(st, b);
  return n > 0 && left > 0 && left <= n;
}

export function finalValue(st, base) {
  const r = st.rules || {};
  const amount = Number(r.finalAmount) || 0;
  if (r.finalKind === 'plus') return base + Math.max(0, Math.round(amount));
  return Math.round(base * Math.max(1, amount || 2));
}

export function finalText(st) {
  const r = st.rules || {};
  return r.finalKind === 'plus' ? `+${Math.round(Number(r.finalAmount) || 0)} Punkte` : `×${Number(r.finalAmount) || 2}`;
}

// ---------- Königin/König der Kategorie ----------

/** Für jede fertig gespielte Kategorie: wer dort die meisten Fragen geholt hat (eindeutig, mindestens eine). */
export function kingsOf(st) {
  const out = [];
  (st.boards || []).forEach((board, b) =>
    board.cats.forEach((cat, c) => {
      const tiles = cat.values.map((_, r) => r).filter((r) => cat.filled[r]);
      if (!tiles.length || !tiles.every((r) => st.used && st.used[tileKey(b, c, r)])) return;
      const count = {};
      tiles.forEach((r) => list(st.used[tileKey(b, c, r)].ok).forEach((u) => (count[u] = (count[u] || 0) + 1)));
      const best = Math.max(0, ...Object.values(count));
      const top = Object.keys(count).filter((u) => count[u] === best);
      if (best >= 1 && top.length === 1) out.push({ b, c, cat: cat.name, uid: top[0], count: best });
    })
  );
  return out;
}

/** Am Spielende: Bonus für jede Königin/jeden König (wird beim Weiterspielen wieder abgezogen). */
function payKings(st) {
  const bonus = Math.round(Number(st.rules && st.rules.kingBonus) || 0);
  if (!(bonus > 0) || list(st.kingPaid).length) return st;
  const kings = kingsOf(st).filter((k) => list(st.order).includes(k.uid));
  if (!kings.length) return st;
  let s = withHistory(st, 'Königsbonus');
  const scores = { ...(s.scores || {}) };
  kings.forEach((k) => (scores[k.uid] = (scores[k.uid] || 0) + bonus));
  return { ...s, scores, kingPaid: kings.map((k) => ({ uid: k.uid, b: k.b, c: k.c, cat: k.cat, bonus })) };
}

function refundKings(st) {
  const paid = list(st.kingPaid);
  if (!paid.length) return st;
  const scores = { ...(st.scores || {}) };
  paid.forEach((k) => (scores[k.uid] = (scores[k.uid] || 0) - k.bonus));
  return { ...st, scores, kingPaid: null };
}


// ---------- Ton- und Videotest ----------

/** Host startet für alle ein kurzes Testvideo mit Ton (nichts aus dem Quiz) – in der Lobby oder am Board. */
export function startMediaTest(st, { now }) {
  if (st.phase !== 'lobby' && st.phase !== 'board') return st;
  const id = ((st.mtest && st.mtest.id) || 0) + 1;
  return bump({ ...st, mtest: { id, play: { state: 'play', pos: 0, at: now } } });
}

/** Für alle noch einmal von vorn – die Rückmeldungen bleiben. */
export function replayMediaTest(st, { now }) {
  if (!st.mtest) return st;
  return bump({ ...st, mtest: { ...st.mtest, play: { state: 'play', pos: 0, at: now } } });
}

export function stopMediaTest(st) {
  return st.mtest ? bump({ ...st, mtest: null }) : st;
}

/** Kennung der Rückmeldung zum laufenden Test (kommt über den Kanal „ready“). */
export const mediaTestKey = (st) => (st && st.mtest ? `mt${st.mtest.id}` : null);


// ---------- Verlauf: einen früheren Stand wieder aufnehmen ----------

/**
 * Stand aus dem Verlauf wieder aufnehmen. shift: so viele ms ist der Stand alt – laufende Zeiten
 * (Timer, Joker-Runde, Buzzer-Freigabe, Video, Duell) gehen dort weiter, wo sie damals standen.
 * fresh: { buzzId, attempt } – die größten schon benutzten Nummern dieser Frage. Buzzer und
 * Einzelantwort bekommen eine neue Runde, damit alte Eingaben nicht sofort noch einmal zählen.
 * keep: Merker aus dem jetzigen Stand, welche Eingaben schon verarbeitet sind (Joker, Feldwahl).
 */
export function resumeAt(st, { shift = 0, fresh = null, keep = null } = {}) {
  const mv = (t) => (typeof t === 'number' && t > 0 ? t + Math.max(0, shift) : t);
  let s = { ...st };
  const q = s.q;
  if (q) {
    const nq = { ...q };
    if (q.deadline) nq.deadline = mv(q.deadline);
    if (q.jokerUntil) nq.jokerUntil = mv(q.jokerUntil);
    // Joker-Runde neu aufgenommen: neue Runde auf den Geräten (wer damals schon gewählt hatte, darf neu)
    if (q.stage === 'joker' && q.pickedAt) nq.pickedAt = mv(q.pickedAt);
    ['play', 'solPlay'].forEach((k) => {
      if (q[k] && q[k].state === 'play') nq[k] = { ...q[k], at: mv(q[k].at) };
    });
    if (q.buzz) nq.buzz = { ...q.buzz, openAt: mv(q.buzz.openAt) };
    if (fresh && (q.stage === 'buzz' || q.stage === 'answer')) {
      nq.attempt = Math.max(q.attempt || 1, Number(fresh.attempt) || 0) + 1;
      if (q.stage === 'buzz' && q.buzz) nq.buzz = { ...nq.buzz, id: Math.max(q.buzz.id || 0, Number(fresh.buzzId) || 0) + 1, times: null, winner: null };
    }
    s.q = nq;
  }
  const l = s.duel && s.duel.list;
  if (l && (l.deadline || l.startAt)) s.duel = { ...s.duel, list: { ...l, ...(l.deadline ? { deadline: mv(l.deadline) } : {}), ...(l.startAt ? { startAt: mv(l.startAt) } : {}) } };
  if (s.mtest && s.mtest.play && s.mtest.play.state === 'play') s.mtest = { ...s.mtest, play: { ...s.mtest.play, at: mv(s.mtest.play.at) } };
  if (keep) {
    const jseen = { ...(s.jseen || {}), ...(keep.jseen || {}) };
    if (Object.keys(jseen).length) s.jseen = jseen;
    const lastPickAt = Math.max(Number(s.lastPickAt) || 0, Number(keep.lastPickAt) || 0);
    if (lastPickAt) s.lastPickAt = lastPickAt;
  }
  return s;
}

// ---------- Erklärung einer Kategorie ----------

const introKey = (b, c) => `${b}-${c}`;

/** Soll vor dieser Frage die Erklärung der Kategorie kommen? */
export function introDue(st, b, c, text) {
  const mode = (st.rules && st.rules.intros) || 'first';
  if (mode === 'off' || !String(text || '').trim()) return false;
  return mode === 'always' || !(st.introSeen && st.introSeen[introKey(b, c)]);
}

/** Host hat ein Feld gewählt: Erst die Erklärung zeigen, die Frage (und die Joker-Runde) kommt danach. */
export function showIntro(st, { b, c, r, text, now, pickAt = null }) {
  if (!canPick(st, b, c, r)) return st;
  return bump({
    ...st,
    intro: { b, c, r, cat: st.boards[b].cats[c].name, value: tileValue(st, b, c, r), text: String(text || '').slice(0, 2000), at: now, ...(pickAt ? { pickAt } : {}) },
  });
}

/** Erklärung schließen. seen: als gelesen merken (sonst kommt sie beim nächsten Mal wieder). */
export function closeIntro(st, { seen = true } = {}) {
  const i = st.intro;
  if (!i) return st;
  return bump({ ...st, intro: null, ...(seen ? { introSeen: { ...(st.introSeen || {}), [introKey(i.b, i.c)]: true } } : {}) });
}

// ---------- Musik ----------

/** Moment im Spiel → Playlist. Läuft bei einer Frage ein Timer, kommt die Countdown-Musik. */
export function musicSlot(st) {
  const q = st.q;
  switch (st.phase) {
    case 'lobby':
    case 'end':
      return 'lobby';
    case 'duel':
      return 'duel';
    case 'board':
      return st.intro ? 'category' : 'board';
    case 'question':
      if (!q || q.stage === 'closed') return 'board';
      if (q.deadline && !q.timeUp && ['answer', 'all', 'buzz'].includes(q.stage)) return 'countdown';
      return 'question';
    default:
      return null;
  }
}

const round1 = (x) => Math.round(x * 10) / 10;

/**
 * Musik-Uhr im Spielstand: wie lange jeder Moment schon Musik hatte. Daraus rechnen alle
 * Geräte dasselbe Stück an derselben Stelle aus – ohne dass Musik selbst übertragen wird.
 * mus = { s: Moment seit `at` (Serverzeit), acc: { Moment: Sekunden davor },
 *         p: wer für alle pausiert hat (dann steht die Uhr), r: Zähler bewusster Änderungen }.
 * Die Uhr läuft vom aktuellen Stand weiter – auch beim Rückgängigmachen. Nur eine bewusste
 * Änderung (Pause/Weiter, höherer Zähler r) ersetzt sie.
 */
export function musicClock(prev, next, now) {
  if (!next) return next;
  const to = musicSlot(next);
  const pm = prev && prev.mus;
  const nm = next.mus;
  const m = pm && nm && (nm.r || 0) > (pm.r || 0) ? nm : pm || nm || null;
  if (m && m.s === to && Number.isFinite(m.at)) return next.mus === m ? next : { ...next, mus: m };
  const acc = { ...((m && m.acc) || {}) };
  if (m && m.s && Number.isFinite(m.at) && !m.p) acc[m.s] = round1((acc[m.s] || 0) + Math.max(0, (now - m.at) / 1000));
  const keep = m ? { ...(m.p ? { p: m.p } : {}), ...(m.r ? { r: m.r } : {}) } : {};
  return { ...next, mus: { s: to, at: now, acc, ...keep } };
}


/** Musik für alle anhalten (on) oder weiterlaufen lassen – die Uhr steht so lange still. */
export function musicHold(st, on, now, by) {
  const m = st && st.mus;
  if (!m || !!m.p === !!on) return st;
  const r = (m.r || 0) + 1;
  if (on) {
    const acc = { ...(m.acc || {}) };
    if (m.s && Number.isFinite(m.at)) acc[m.s] = round1((acc[m.s] || 0) + Math.max(0, (now - m.at) / 1000));
    return { ...st, mus: { s: m.s, at: now, acc, p: by || true, r } };
  }
  const rest = { ...m };
  delete rest.p;
  return { ...st, mus: { ...rest, at: now, r } };
}

/** Gemeinsame Stelle (Sekunden) im aktuellen Moment – oder null, wenn die Uhr fehlt. Bei Pause steht sie. */
export function musicPos(st, now) {
  const m = st && st.mus;
  const slot = musicSlot(st || {});
  if (!m || !slot || m.s !== slot || !Number.isFinite(m.at)) return null;
  const base = (m.acc && m.acc[slot]) || 0;
  return m.p ? base : base + Math.max(0, (now - m.at) / 1000);
}

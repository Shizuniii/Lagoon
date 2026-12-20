// games/quiz/game.js – die Quizwand (Jeopardy-Prinzip) als Spiel der Plattform.
//
// Rollen: Der Host moderiert (sieht Lösungen, entscheidet über Punkte), alle anderen spielen.
// Raum unter /rooms/<id>: { game:'quiz', host, title, quizId, players:{uid:{name,joinedAt,color}}, st }
// - st schreibt nur der Host (seine App ist die Spielsteuerung, siehe Abschnitt "Host-Steuerung").
// - Spielende schreiben nur nach /inputs/<raum>/<uid>: pick (Feldwahl), joker, buzz, answer.
//   Diese Eingaben kann nur der Host lesen. Zurück an einzelne Spielende (50:50, Spicken) schreibt
//   der Host nach /inputs/<raum>/<uid>/host – das sieht nur diese Person.
// - Eigene Mediendateien liegen verschlüsselt unter /media/<raum>; den Schlüssel gibt es erst beim Aufdecken.
import * as Q from './logic.js';
import { getQuiz, stats, quizFileIds, teamKindAt } from './library.js';
import { camSlot } from '../../core/cams.js';
import { bindFair, checkFair, fairRules, fairAwayText } from './fair.js';
import { E, screens as studioScreens, actions as studioActions, playableLists, playableQuestions } from './studio.js';
import { mediaHTML, gridHTML, fitGrids, syncMedia, uploadQuizMedia, loadMediaMap, forgetMediaMap, startPrefetch, stopPrefetch, useLocalFiles, getFile, KIND_LABEL, normalizeLayout } from './media.js';
import {
  COLORS, ICON, esc, makeId, slot, setHTML, fmtSeconds, fmtPoints, toast, openSheet, closeSheets, confirmDialog,
  sound, countdownSound, vibrate, announce, floatText, confetti, restartAnim, reducedMotion, keepScreenOn, steadyInterval,
} from '../../core/ui.js';

/** Symbol zu einer Medien-Art. */
const kindIcon = (kind) => ICON[kind === 'youtube' ? 'video' : kind === 'gallery' ? 'image' : kind] || '';

const ID = 'quiz';
const NAME = 'Quizwand';

// ---------- lokaler Zustand ----------

const H = {
  wasInQ: false, // lief beim letzten Zeichnen eine Frage?
  timeline: [], // Verlauf des Hosts: [{ id, at, label, st }] – jeder Stand, zu dem du zurückspringen kannst
  tlSeq: 0,
  tlLabel: null, // feste Beschriftung für den nächsten Eintrag (z. B. beim Zurückspringen)
  tlManual: false, // die nächste Änderung ist eine von Hand (Punkte auf der Spielerkarte)
  tlSkip: false, // die nächste Änderung ist nur ein Zwischenschritt (kein eigener Eintrag im Verlauf)
  man: {}, // Summe der Punkte, die von Hand geändert wurden (je Person)
  roomId: null,
  quiz: null,
  st: null,
  inputs: {},
  inputsOff: null,
  tick: null,
  arrivals: new Map(),
  buzzRound: null,
  buzzDue: null,
  reviewKey: null,
  verdicts: {},
  custom: {},
  media: { map: {}, ready: 0, total: 0, busy: false, error: '' },
  uploadToken: 0,
  needFile: null,
  peekSent: {},
  fiftySent: {},
  hostOut: {},
  locked: {}, // erste Antworten bei Fragen für alle: `${q.key}:${uid}` -> Antwort
  duelFirst: null, // Duell: { id, uid } – wer anfängt (Host-Auswahl)
};

const P = {
  wasInQ: false, // lief beim letzten Zeichnen eine Frage? (zurück aufs Board → nach oben)
  round: null, // q.key:buzz.id
  open: false,
  shownAt: null,
  openTimer: null,
  countdown: null, // Countdown-Ton abbrechen
  pressed: false,
  reaction: null,
  lockUntil: 0,
  tooEarly: false,
  choice: null,
  choiceKey: null,
  sent: {},
  sentText: {}, // was ich abgegeben habe (zum Anzeigen und Ändern)
  sentRaw: {}, // genau so, wie ich es getippt habe (kommt beim Ändern wieder ins Feld)
  editing: {}, // Abgabe wird gerade geändert
  lastResultKey: null,
  lastTurnAlert: null,
  hostData: null,
  hostOff: null,
  hostRoom: null,
  readySent: {},
  jokerSent: null,
  rejSeen: null,
  jlogSeen: null,
  jsel: null, // { round, type, target } – ausgewählter Joker in der Joker-Runde
  jusing: null, // Runde, in der gerade ein Joker unterwegs ist
  jpassed: {}, // Runden, in denen „Ohne Joker“ gewählt wurde
  jroundSeen: null,
  bsel: null, // Board-Modus: { type, target } – ausgewählter Joker auf dem Board
  bpending: false, // Board-Modus: Joker ist unterwegs
  duelTarget: null, // Duell: ausgewählte Person
  duelSent: null, // Duell: Kennung der gesendeten Herausforderung
  duelChoice: null, // Duell-Frage: gewählte Antwort
  duelAnswered: {}, // Duell-Frage: schon abgegeben (Kennung)
  selfTest: false, // Ton- und Videotest nur bei mir
  mtestSent: {}, // Rückmeldung zum Test: { see, hear }
};

/** Kennung der Joker-Runde (dasselbe Feld kann nach dem Zurücklegen noch einmal gewählt werden). */
const roundOf = (q) => (q ? `${q.key}:${q.pickedAt || 0}` : null);


const roomOf = (api) => (api.room && api.room.game === ID ? api.room : null);
const isHost = (api, room) => !!(room && room.host === api.uid);
const pname = (api, room, uid) => (room && room.players && room.players[uid] && room.players[uid].name) || api.memberName(uid);
const hostName = (api, room) => api.memberName(room.host);
function colorOf(api, room, uid) {
  const st = room && (isHost(api, room) && H.st ? H.st : room.st);
  const c = st && st.colors && st.colors[uid];
  return Number.isInteger(c) && c >= 0 ? COLORS[c % COLORS.length] : api.roomColor(room, uid);
}

/** Spielstand: für den Host seine Arbeitskopie (schneller als der Server), sonst der Server-Stand. */
function stOf(api, room) {
  if (isHost(api, room) && H.roomId === api.roomId) return cur(api) || room.st;
  return room && room.st;
}

function freeColor(players) {
  const used = new Set(Object.values(players || {}).map((p) => p.color));
  let c = 0;
  while (used.has(c)) c++;
  return c;
}

const RULE_TEXT = {
  penalty: { none: '', half: 'Falsche Antwort kostet die Hälfte', full: 'Falsche Antwort kostet den vollen Wert' },
  negative: 'Minuspunkte erlaubt',
  stealHalf: 'Wegschnappen bringt nur die Hälfte',
  winnerPicks: 'Wer richtig antwortet, wählt die nächste Frage',
  earlyLock: 'Frühstarter am Buzzer werden kurz gesperrt',
};

function activeRules(st) {
  const r = st.rules || {};
  const out = [];
  if (r.penalty && r.penalty !== 'none') out.push(RULE_TEXT.penalty[r.penalty]);
  if (r.negative) out.push(RULE_TEXT.negative);
  if (r.stealHalf) out.push(RULE_TEXT.stealHalf);
  if (r.winnerPicks) out.push(RULE_TEXT.winnerPicks);
  if (r.earlyLock) out.push(RULE_TEXT.earlyLock);
  if (r.answerTime) out.push(`${r.answerTime} Sekunden Antwortzeit`);
  if (r.teamSplit) out.push('Team-Fragen: Die Punkte werden im Team geteilt');
  out.push(r.pickBy === 'turn' ? 'Wer dran ist, öffnet die Frage selbst' : 'Wer dran ist, sagt das Feld an – geöffnet wird es vom Host');
  if (r.penalty && r.penalty !== 'none') out.push(r.estPenalty ? 'Schätzfragen können Minuspunkte geben – ihr dürft dort auch passen' : 'Schätzfragen geben keine Minuspunkte');
  if (r.finalN > 0) out.push(`Endspurt: Die letzten ${r.finalN} Fragen jedes Boards zählen ${Q.finalText(st)}`);
  if (r.kingBonus > 0) out.push(`Königin/König der Kategorie: ${r.kingBonus} Bonuspunkte am Ende für die meisten richtigen Antworten in einer fertigen Kategorie`);
  const after = { buzzer: 'Nach falscher Antwort: Buzzer für alle', next: 'Nach falscher Antwort: nächste Person', none: 'Nach falscher Antwort: Frage ist weg' };
  out.push(after[st.afterWrong || 'buzzer']);
  const fair = fairRules(st);
  if (fair.watch) out.push('Fair-Play: Wer während einer Frage das Quiz-Fenster verlässt oder den Fragetext kopiert, sieht die Moderation');
  if (fair.blur) out.push('Verlässt du während einer Frage das Fenster, verschwimmt die Frage, bis du zurückkommst');
  if (fair.copy) out.push('Fragen lassen sich nicht markieren, kopieren oder per Rechtsklick suchen');
  return out;
}

// ---------- Host-Steuerung (läuft nur auf dem Gerät des Hosts) ----------

function cur(api) {
  const room = H.roomId && api.ctx.rooms && api.ctx.rooms[H.roomId];
  const remote = room && room.st;
  if (!H.st || (remote && (remote.v || 0) > (H.st.v || 0))) H.st = remote || H.st;
  return H.st;
}

/** Eingaben für die Auswertung – mit den festgehaltenen ersten Antworten bei Fragen für alle. */
function answerInputs(q) {
  if (!q || q.mode !== 'all') return H.inputs;
  const view = { ...H.inputs };
  Object.keys(H.locked).forEach((k) => {
    const [key, uid] = [k.slice(0, k.lastIndexOf(':')), k.slice(k.lastIndexOf(':') + 1)];
    if (key === q.key) view[uid] = { ...(view[uid] || {}), answer: H.locked[k] };
  });
  return view;
}

async function mutate(api, fn) {
  const manual = H.tlManual;
  const skip = H.tlSkip;
  const fixedLabel = H.tlLabel;
  H.tlManual = false;
  H.tlSkip = false;
  H.tlLabel = null;
  const s0 = cur(api);
  if (!s0) return;
  const next = fn(s0);
  const s1 = next && Q.musicClock(s0, Q.fillAnswers(next, answerInputs(next.q)), api.b.now());
  if (!s1 || s1 === s0) return;
  if (manual) noteManual(s0, s1);
  H.st = s1;
  const label = fixedLabel || describeChange(api, s0, s1);
  if (label && !skip) tlPush(label, s1);
  api.render();
  try {
    await writeSt(api, s0, s1);
  } catch (err) {
    console.error(err);
    H.fullWrite = true; // beim nächsten Mal wieder den ganzen Spielstand schreiben
    toast('Spielstand konnte nicht gespeichert werden. Prüf deine Verbindung.');
  }
}

/**
 * Spielstand in die Datenbank: nur die Teile, die sich geändert haben (statt jedes Mal alles –
 * spart bei allen Geräten Daten). Nach einem Fehler wird einmal alles geschrieben.
 */
function writeSt(api, s0, s1) {
  const path = `rooms/${H.roomId}/st`;
  if (H.fullWrite || !s0) {
    H.fullWrite = false;
    return api.b.write(path, s1);
  }
  const patch = {};
  new Set([...Object.keys(s0), ...Object.keys(s1)]).forEach((k) => {
    const a = s0[k];
    const b = s1[k];
    if (a === b) return;
    if (JSON.stringify(a === undefined ? null : a) !== JSON.stringify(b === undefined ? null : b)) patch[k] = b === undefined ? null : b;
  });
  return Object.keys(patch).length ? api.b.patch(path, patch) : Promise.resolve();
}

// ---------- Verlauf (wie das Protokoll in einem Bildbearbeitungsprogramm) ----------

const TL_MAX = 80;
const tlKey = (roomId) => `quiz-verlauf:${roomId}`;

/** Verläufe (und Medien-Zuordnungen) von Räumen, die es nicht mehr gibt, löschen – sonst wird der Gerätespeicher voll. */
function tlSweep(rooms, keep) {
  if (!rooms) return;
  try {
    const old = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i) || '';
      const id = k.startsWith('quiz-verlauf:') ? k.slice(13) : k.startsWith('wbi:quizMedia:') ? k.slice(14) : null;
      if (id && id !== keep && !rooms[id]) old.push(k);
    }
    old.forEach((k) => localStorage.removeItem(k));
  } catch {
    /* Speicher nicht verfügbar – egal */
  }
}

const tlForget = (roomId) => {
  try {
    localStorage.removeItem(tlKey(roomId));
  } catch {
    /* egal */
  }
};

function tlLoad(roomId, st, rooms) {
  tlSweep(rooms, roomId);
  try {
    H.timeline = JSON.parse(localStorage.getItem(tlKey(roomId)) || '[]');
  } catch {
    H.timeline = [];
  }
  if (!Array.isArray(H.timeline)) H.timeline = [];
  H.tlSeq = H.timeline.reduce((m, e) => Math.max(m, e.id || 0), 0);
  const last = H.timeline[H.timeline.length - 1];
  H.man = { ...((last && last.man) || {}) };
  if (st && !H.timeline.length) tlPush('Spielstand beim Öffnen', st);
}

let tlSaveTimer = null;
function tlSave() {
  clearTimeout(tlSaveTimer);
  tlSaveTimer = setTimeout(() => {
    const roomId = H.roomId;
    if (!roomId) return;
    for (let tries = 0; tries < 4; tries++) {
      try {
        localStorage.setItem(tlKey(roomId), JSON.stringify(H.timeline));
        return;
      } catch {
        // Speicher voll: ältere Hälfte weglassen
        H.timeline = H.timeline.slice(Math.floor(H.timeline.length / 2));
      }
    }
  }, 300);
}

/**
 * Von Hand geänderte Punkte (Spielerkarte, Rückgängig davon) laufen in einer eigenen Summe mit.
 * So bleiben sie erhalten, wenn eine Frage zurückgelegt wird, die währenddessen offen war.
 */
function noteManual(s0, s1) {
  const a = s0.scores || {};
  const b = s1.scores || {};
  const man = { ...(H.man || {}) };
  Object.keys({ ...a, ...b }).forEach((u) => {
    const d = (b[u] || 0) - (a[u] || 0);
    if (d) man[u] = (man[u] || 0) + d;
  });
  H.man = man;
}

function tlPush(label, st) {
  // Die Boards ändern sich im Spiel nie – sie werden nicht in jedem Schritt mitgespeichert.
  // eslint-disable-next-line no-unused-vars
  const { boards, ...rest } = st;
  H.timeline.push({ id: ++H.tlSeq, at: Date.now(), label: String(label).slice(0, 140), st: JSON.parse(JSON.stringify(rest)), man: { ...(H.man || {}) } });
  if (H.timeline.length > TL_MAX) H.timeline = H.timeline.slice(-TL_MAX);
  tlSave();
}

const fmtSigned = (n) => (n > 0 ? `+${n}` : String(n));

/** Was hat sich geändert? Kurz beschrieben für den Verlauf – null bei Kleinkram (z. B. jemand hat abgegeben). */
function describeChange(api, a, b) {
  const room = roomOf(api);
  const nm = (u) => (room && u ? pname(api, room, u) : u || '?');
  const tile = (q) => (q ? `${q.cat} ${q.value}` : '');
  const qa = a.q;
  const qb = b.q;
  const same = (x, y) => JSON.stringify(x === undefined ? null : x) === JSON.stringify(y === undefined ? null : y);
  if (b.phase !== a.phase) {
    if (b.phase === 'question' && qb) return qb.stage === 'joker' ? `Frage gewählt: ${tile(qb)}` : `Frage geöffnet: ${tile(qb)}`;
    if (b.phase === 'board' && a.phase === 'lobby') return 'Spiel gestartet';
    if (b.phase === 'board' && a.phase === 'question') return qa && qa.stage === 'closed' ? `Zurück zum Board (nach ${tile(qa)})` : `Frage zurückgelegt: ${tile(qa)}`;
    if (b.phase === 'duel') return 'Spielende – Duelle';
    if (b.phase === 'end') return 'Spiel beendet';
    if (b.phase === 'board') return 'Weitergespielt';
    if (b.phase === 'lobby') return 'Zurück in die Lobby';
  }
  if (b.intro && !a.intro) return `Erklärung gezeigt: ${b.intro.cat}`;
  if (a.intro && !b.intro && !b.q) return `Erklärung geschlossen: ${a.intro.cat}`;
  if (qa && qb && qa.key === qb.key && qa.stage !== qb.stage) {
    if (qa.stage === 'joker') return `Frage aufgedeckt: ${tile(qb)}`;
    const back = qa.stage === 'relay' ? qa.relay && qa.relay.presser : qa.answering;
    if (qb.stage === 'buzz' && (qa.stage === 'answer' || qa.stage === 'relay') && back && !(qb.tried || {})[back]) return `Buzzer zurückgegeben: ${nm(back)} (${tile(qb)})`;
    const text = {
      buzz: 'Buzzer offen',
      relay: `${nm(qb.relay && qb.relay.presser)} hat gebuzzert`,
      answer: `${nm(qb.answering)} antwortet`,
      review: 'Zur Auswertung',
      closed: 'Frage gewertet',
    }[qb.stage];
    if (text) return `${text} (${tile(qb)})`;
  }
  const changed = Q.list(b.order).filter((u) => ((a.scores || {})[u] || 0) !== ((b.scores || {})[u] || 0));
  if (changed.length) return `Punkte: ${changed.map((u) => `${nm(u)} ${fmtSigned(((b.scores || {})[u] || 0) - ((a.scores || {})[u] || 0))}`).join(', ')}`;
  if (qa && qb && !qa.timeUp && qb.timeUp) return `Zeit um (${tile(qb)})`;
  if (qa && qb && !same(qa.hints, qb.hints)) return `Hinweis aufgedeckt (${tile(qb)})`;
  const buzzChanged = qa && qb && qa.key === qb.key && qa.stage === qb.stage && (!same(qa.blocked || {}, qb.blocked || {}) || !same(qa.tried || {}, qb.tried || {}));
  if (buzzChanged) {
    const gone = Object.keys({ ...(qa.blocked || {}), ...(qa.tried || {}) }).find((u) => !(qb.blocked || {})[u] && !(qb.tried || {})[u]);
    const added = Object.keys(qb.blocked || {}).find((u) => !(qa.blocked || {})[u]);
    if (gone) return `Buzzer freigegeben: ${nm(gone)}`;
    if (added) return `Buzzer gesperrt: ${nm(added)}`;
  }
  if (qa && qb && qa.solution == null && qb.solution != null) return `Lösung gezeigt (${tile(qb)})`;
  if (!same(a.rules, b.rules) || a.afterWrong !== b.afterWrong) return 'Regel geändert';
  if (!same(a.teams, b.teams)) return 'Teams geändert';
  if (!same(a.jokers, b.jokers) || !same(a.duelJ, b.duelJ)) return 'Joker geändert';
  if (a.board !== b.board) return 'Board gewechselt';
  if (!same(a.used, b.used)) return 'Feld wieder geöffnet';
  if (!same(a.order, b.order)) return 'Reihenfolge geändert';
  if (a.turn !== b.turn) return `${nm(b.turn)} ist dran`;
  if (!!a.duel !== !!b.duel || (a.duel && b.duel && a.duel.stage !== b.duel.stage)) return b.duel ? `Duell: ${nm(b.duel.a)} gegen ${nm(b.duel.b)}` : 'Duell beendet';
  return null;
}

/**
 * Zu einem früheren Stand zurückspringen. adjust: den Stand vorher noch anpassen
 * (beim Zurücklegen einer Frage: Regeln und Punkte von Hand bleiben).
 */
function tlRestore(api, entry, label, adjust = null) {
  if (!entry) return;
  H.verdicts = {};
  H.custom = {};
  H.reviewKey = null;
  if (!adjust) H.man = { ...(entry.man || {}) };
  H.tlLabel = label || `Zurückgesprungen zu: ${entry.label}`;
  H.arrivals = new Map();
  H.buzzRound = null;
  H.buzzDue = null;
  mutate(api, (s) => {
    const old = { ...JSON.parse(JSON.stringify(entry.st)), boards: s.boards };
    // Zeiten laufen von dort weiter, wo sie damals standen; alte Eingaben zählen nicht noch einmal
    const back = { ...Q.resumeAt(old, { shift: Date.now() - entry.at, fresh: usedRounds(old.q, s.q), keep: s }), v: Math.max(s.v || 0, entry.st.v || 0) + 1 };
    return adjust ? adjust(back, s) : back;
  });
}

/** Größte schon benutzte Buzzer- und Antwortnummer einer Frage (aus den Eingaben und dem jetzigen Stand). */
function usedRounds(q, nowQ) {
  if (!q) return null;
  let buzzId = nowQ && nowQ.key === q.key ? (nowQ.buzz && nowQ.buzz.id) || 0 : 0;
  let attempt = nowQ && nowQ.key === q.key ? nowQ.attempt || 0 : 0;
  Object.values(H.inputs || {}).forEach((inp) => {
    if (!inp) return;
    if (inp.buzz && inp.buzz.key === q.key) buzzId = Math.max(buzzId, Number(inp.buzz.id) || 0);
    ['answer', 'draft'].forEach((ch) => {
      if (inp[ch] && inp[ch].key === q.key) attempt = Math.max(attempt, Number(inp[ch].attempt) || 0);
    });
  });
  return { buzzId, attempt };
}

/** Frage zurücklegen, als wäre sie nie gewählt worden: Stand vor der Wahl (auch vor der Erklärung). */
async function putBackFully(api) {
  const st = cur(api);
  const q = st && st.q;
  if (!q) return;
  const first = H.timeline.findIndex((e) => e.st.q && e.st.q.key === q.key);
  // Stand vor der Wahl – auch vor der Erklärung dieses Felds
  const introHere = (e) => !e.st.q && e.st.intro && e.st.intro.b === q.b && e.st.intro.c === q.c && e.st.intro.r === q.r;
  let i = first - 1;
  while (i >= 0 && introHere(H.timeline[i])) i--;
  const done = Q.list(q.results).length || q.solution != null;
  if (done && !(await confirmDialog({ title: 'Frage zurücklegen?', text: 'Alles von dieser Frage wird zurückgenommen – Punkte, Joker, Ergebnis. Das Feld ist wieder offen.', ok: 'Zurücklegen' }))) return;
  // Während der Rückfrage kann sich etwas getan haben – nur zurücklegen, wenn es noch dieselbe Frage ist.
  const now0 = cur(api);
  if (!now0 || !now0.q || now0.q.key !== q.key) return;
  const pre = first > 0 && i >= 0 ? H.timeline[i] : null;
  if (!pre || pre.st.phase !== 'board') return mutate(api, (s) => Q.putBackAll(s));
  // Was du währenddessen unabhängig von der Frage geändert hast, bleibt: Regeln, Punkte von Hand, gelesene Erklärungen.
  const preMan = pre.man || {};
  const carry = {};
  Object.keys({ ...(H.man || {}), ...preMan }).forEach((u) => {
    const d = ((H.man || {})[u] || 0) - (preMan[u] || 0);
    if (d) carry[u] = d;
  });
  tlRestore(api, pre, `Frage zurückgelegt: ${q.cat} ${q.value}`, (back, now) => {
    const scores = { ...(back.scores || {}) };
    Object.keys(carry).forEach((u) => (scores[u] = (scores[u] || 0) + carry[u]));
    return {
      ...back,
      scores,
      ...(now.rules ? { rules: now.rules } : {}),
      ...(now.afterWrong ? { afterWrong: now.afterWrong } : {}),
      ...(now.introSeen ? { introSeen: now.introSeen } : {}),
    };
  });
}

// Nur ein Fenster pro Gerät darf einen Raum moderieren – zwei Spielleitungen würden sich
// gegenseitig überschreiben (z. B. wenn die App versehentlich zweimal offen ist).
const LOCK = { waiting: null, blocked: null, release: null, retry: null };

function engineStart(api, roomId, room) {
  if (H.roomId === roomId || LOCK.waiting === roomId) return;
  if (!(navigator.locks && navigator.locks.request)) return startEngine(api, roomId, room);
  LOCK.waiting = roomId;
  navigator.locks
    .request(`spieleabend-quiz-${roomId}`, { ifAvailable: true }, (lock) => {
      LOCK.waiting = null;
      const latest = (api.ctx.rooms && api.ctx.rooms[roomId]) || null;
      if (!lock) {
        if (LOCK.blocked !== roomId) {
          LOCK.blocked = roomId;
          api.render();
        }
        clearTimeout(LOCK.retry);
        LOCK.retry = setTimeout(() => {
          const r = api.ctx.rooms && api.ctx.rooms[roomId];
          if (r && isHost(api, r)) engineStart(api, roomId, r);
        }, 3000);
        return null;
      }
      if (!latest || !isHost(api, latest)) return null; // Raum weg oder nicht mehr deiner
      LOCK.blocked = null;
      clearTimeout(LOCK.retry);
      startEngine(api, roomId, latest);
      mutate(api, (s) => Q.syncPlayers(s, latest.players || {}));
      processInputs(api);
      api.render();
      return new Promise((resolve) => {
        LOCK.release = resolve;
      });
    })
    .catch(() => {
      LOCK.waiting = null;
      startEngine(api, roomId, room);
    });
}

function localBlobForMid(mid) {
  const fileId = Object.keys(H.media.map || {}).find((id) => H.media.map[id] && H.media.map[id].mid === mid);
  return fileId ? getFile(fileId).then((rec) => (rec ? rec.blob : null)) : Promise.resolve(null);
}

function startEngine(api, roomId, room) {
  engineStop();
  H.roomId = roomId;
  H.quiz = getQuiz(room.quizId);
  H.st = room.st;
  H.fullWrite = true; // erster Schreibvorgang: der ganze Stand
  if (api.ctx.dev) window.__quizH = H; // nur im Testmodus (?dev): Spielstand des Hosts zum Vergleichen
  tlLoad(roomId, room.st, api.ctx.rooms);
  const fileIds = H.quiz ? quizFileIds(H.quiz) : [];
  H.media = { map: loadMediaMap(roomId), ready: 0, total: fileIds.length, busy: fileIds.length > 0, error: '' };
  useLocalFiles(localBlobForMid);
  if (fileIds.length) {
    const token = ++H.uploadToken;
    uploadQuizMedia(api, roomId, fileIds, {
      cancelled: () => token !== H.uploadToken,
      first: () => H.needFile,
      onProgress: (p) => {
        if (token !== H.uploadToken) return;
        H.media = { ...H.media, ...p, error: p.error || '', map: loadMediaMap(roomId) };
        attachPendingMedia(api);
        api.render();
      },
    }).catch((err) => console.error(err));
  }
  H.inputsOff = api.b.watch(`inputs/${roomId}`, (v) => {
    H.inputs = v || {};
    processInputs(api);
    api.render();
  });
  // Takt der Spielsteuerung – läuft auch, wenn dein Fenster verdeckt oder minimiert ist.
  H.tick = steadyInterval(() => {
    // Buzzer: Ausgleichsfenster abgelaufen?
    if (H.buzzDue && performance.now() >= H.buzzDue.at) {
      const round = H.buzzDue.round;
      H.buzzDue = null;
      resolveRound(api, round);
    }
    const st = cur(api);
    if (!st) return;
    const now = api.b.now();
    const dl = st.phase === 'duel' && st.duel && st.duel.stage === 'list' && st.duel.list;
    if (dl && dl.deadline && now >= dl.deadline) mutate(api, (s) => Q.duelTimeUp(s, { now }));
    if (!st.q) return;
    const q = st.q;
    if (q.stage === 'closed' && !q.prize) {
      // Versteckter Joker: kennt nur das Host-Gerät – nach dem Schließen vergeben
      const question = questionOf(st);
      if (question && question.prize) mutate(api, (s) => (s.q && s.q.key === q.key ? Q.awardPrize(s, question.prize) : s));
    }
    if (q.stage === 'joker') {
      if (Q.jokerRoundDone(st, { now, online: onlineIds(api, st) })) openTile(api);
      return;
    }
    if (q.deadline && now >= q.deadline && ['answer', 'all', 'buzz', 'relay'].includes(q.stage)) {
      // Buzzer: Wer kurz vor Ablauf gedrückt hat, kommt noch dran (Ausgleichsfenster läuft noch)
      if (!(q.stage === 'buzz' && H.buzzDue)) mutate(api, (s) => Q.timeout(s, { now }));
    }
    // „Alle“-Frage: Haben alle, die online sind, abgegeben, wartet die App nicht ewig auf Leute ohne Verbindung.
    if (q.stage === 'all') {
      const given = q.given || {};
      const eligible = Q.list(st.order).filter((u) => !Q.sitsOut(st, u));
      // Alle, die noch mitspielen, haben abgegeben (z. B. weil die letzte Person den Raum verlassen hat)
      if (eligible.length && eligible.every((u) => given[u])) {
        H.allSince = null;
        mutate(api, (s) => (s.q && s.q.key === q.key && s.q.stage === 'all' ? Q.toReview(s) : s));
        return;
      }
      const online = eligible.filter((u) => api.isOnline(u));
      const waiting = online.length && online.every((u) => given[u]) && eligible.some((u) => !given[u]);
      if (!waiting) H.allSince = null;
      else if (!H.allSince || H.allSince.key !== q.key) H.allSince = { key: q.key, at: now };
      else if (now - H.allSince.at > 4000) {
        H.allSince = null;
        mutate(api, (s) => (s.q && s.q.key === q.key ? Q.toReview(s) : s));
      }
    }
    // Video/Ton automatisch starten, sobald alle bereit sind (spätestens nach 8 Sekunden)
    if (q.media && q.media.autoplay && !q.media.pending && !q.play && q.stage !== 'closed' && ['video', 'audio', 'youtube'].includes(q.media.kind)) {
      const r = readyCount(api, st);
      if (r.ready >= r.total || now - (q.revealedAt || now) > 8000) {
        mutate(api, (s) => (s.q && s.q.key === q.key && !s.q.play ? Q.setPlay(s, { state: 'play', now: api.b.now() }) : s));
      }
    }
  }, 100);
}

/** Wie viele Geräte (online, im Spiel) das Medium der aktuellen Frage geladen haben. */
function readyCount(api, st) {
  const q = st.q;
  const online = Q.list(st.order).filter((u) => api.isOnline(u));
  const ready = online.filter((u) => H.inputs[u] && H.inputs[u].ready && H.inputs[u].ready.key === (q && q.key)).length;
  return { ready, total: online.length };
}

/** Öffentliche Beschreibung eines Mediums – eigene Dateien mit Schlüssel, sobald sie hochgeladen sind. */
function publicMedia(m) {
  if (!m || !m.kind) return null;
  if (m.kind === 'gallery') {
    // Mehrere Bilder: erst zeigen, wenn alle hochgeladen sind (fehlende Dateien fallen weg)
    const items = (Array.isArray(m.items) ? m.items : []).map(publicMedia);
    const layout = normalizeLayout(m.layout);
    if (items.some((it) => it && it.pending)) return { kind: 'gallery', pending: true, layout };
    const ok = items.filter(Boolean);
    return ok.length ? { kind: 'gallery', layout, items: ok } : null;
  }
  const base = { kind: m.kind, start: Number(m.start) || 0, end: Number(m.end) || 0, autoplay: m.autoplay !== false };
  if (m.kind === 'image') {
    // Form und Platz im Raster (nur, was die Anzeige braucht)
    if (m.w > 0 && m.h > 0) Object.assign(base, { w: m.w, h: m.h });
    if (m.span) base.span = m.span;
    if (m.caption) base.caption = String(m.caption).slice(0, 80);
  }
  if (m.src) return { ...base, src: m.src };
  if (m.file) {
    const up = H.media.map && H.media.map[m.file];
    if (up && up.mid) return { ...base, file: { mid: up.mid, key: up.key, iv: up.iv, mime: up.mime } };
    if ((H.media.missing || []).includes(m.file)) return null; // fehlt auf diesem Gerät – Frage geht ohne Medium
    H.needFile = m.file;
    return { ...base, pending: true };
  }
  return null;
}

/** Öffentlicher Teil eines Hinweises: Text und Medium (eigene Dateien mit Schlüssel). */
function publicHint(h) {
  return { text: String((h && h.text) || '').trim(), media: h && h.media ? publicMedia(h.media) : null };
}

/** War eine Datei beim Aufdecken noch nicht hochgeladen, kommt sie nach, sobald sie da ist. */
function attachPendingMedia(api) {
  const st = cur(api);
  const q = st && st.q;
  if (!q) return;
  const question = questionOf(st);
  if (!question) return;
  const media = q.media && q.media.pending ? publicMedia(question.media) : null;
  const sol = q.solMedia && q.solMedia.pending ? publicMedia(question.solutionMedia) : null;
  const src = Q.hintList(question);
  const shown = Q.list(q.hints);
  const hints = shown.map((h, i) => (h.media && h.media.pending && src[i] ? { ...h, media: publicMedia(src[i].media) } : h));
  const hintsDone = hints.some((h, i) => shown[i].media && shown[i].media.pending && h.media && !h.media.pending);
  if ((media && !media.pending) || (sol && !sol.pending) || hintsDone) {
    mutate(api, (s) => {
      if (!s.q || s.q.key !== q.key) return s;
      const keep = Q.list(s.q.hints).length === hints.length ? { hints } : {};
      return { ...s, v: (s.v || 0) + 1, q: { ...s.q, ...(media && !media.pending ? { media } : {}), ...(sol && !sol.pending ? { solMedia: sol } : {}), ...(hintsDone ? keep : {}) } };
    });
  }
}

/** Nächsten Hinweis aufdecken – oder nach dem Schließen alle übrigen (ohne Wirkung auf die Punkte). */
function revealHints(api, { rest = false } = {}) {
  mutate(api, (s) => {
    const question = questionOf(s);
    if (!s.q || !question) return s;
    const src = Q.hintList(question);
    // einen Hinweis – oder mit rest alle übrigen
    let n = s;
    for (let i = Q.list(n.q.hints).length; src[i]; i = Q.list(n.q.hints).length) {
      const next = Q.revealHint(n, { hint: publicHint(src[i]) });
      if (next === n || !rest) {
        n = next;
        break;
      }
      n = next;
    }
    return n;
  });
}

/** Nur für einzelne Spielende: welche Antworten bei 50:50 verschwinden, was beim Spicken zu sehen ist. */
function writeHost(api, uid, patch) {
  const prev = H.hostOut[uid] && H.hostOut[uid].key === patch.key ? H.hostOut[uid] : {};
  H.hostOut[uid] = { ...prev, ...patch };
  api.b.write(`inputs/${H.roomId}/${uid}/host`, H.hostOut[uid]).catch(() => {});
}

/** Was eine Person gerade eingibt (Entwurf) – nur für Spickende. */
function draftView(q, d) {
  if (d.choice != null) {
    const g = Q.givenOf(q, d);
    return g.choice != null ? g : { none: true };
  }
  const text = String(d.text == null ? '' : d.text).slice(0, 200);
  return text.trim() ? { text, raw: true } : { none: true };
}

function syncPrivate(api) {
  const st = cur(api);
  const q = st && st.q;
  if (!q || !H.roomId) return;
  const fx = st.fx || {};
  const question = questionOf(st);
  Object.keys(fx.fifty || {}).forEach((uid) => {
    const k = `${q.key}:${uid}`;
    if (H.fiftySent[k] || !question || question.type !== 'choice') return;
    H.fiftySent[k] = true;
    const wrong = (question.options || []).map((_, i) => i).filter((i) => i !== Number(question.correct) && String(question.options[i] || '').trim());
    const keep = wrong[Math.floor(Math.random() * wrong.length)];
    writeHost(api, uid, { key: q.key, hide: wrong.filter((i) => i !== keep) });
  });
  if (q.stage === 'all') {
    Object.keys(fx.peek || {}).forEach((uid) => {
      // Live: was die anderen gerade eintippen oder auswählen, und wer schon abgegeben hat
      const peek = {};
      Q.list(st.order).forEach((u) => {
        if (u === uid || Q.sitsOut(st, u)) return;
        const inp = H.inputs[u] || {};
        const ans = H.locked[`${q.key}:${u}`] || inp.answer;
        const dr = inp.draft;
        if (ans && ans.key === q.key && ans.attempt === q.attempt) peek[u] = { ...Q.givenOf(q, ans), done: true };
        else if (dr && dr.key === q.key && dr.attempt === q.attempt) peek[u] = draftView(q, dr);
        else peek[u] = { none: true };
      });
      const sig = JSON.stringify(peek);
      const k = `${q.key}:${uid}`;
      if (H.peekSent[k] === sig) return;
      H.peekSent[k] = sig;
      writeHost(api, uid, { key: q.key, peek });
    });
  }
  // Gibt der Host einen Joker zurück, verschwindet auch das, was nur diese Person gesehen hat.
  Object.entries(H.hostOut).forEach(([uid, out]) => {
    if (!out || out.key !== q.key) return;
    if (out.peek && !(fx.peek && fx.peek[uid])) {
      delete H.peekSent[`${q.key}:${uid}`];
      writeHost(api, uid, { key: q.key, peek: null });
    }
    if (out.hide && out.hide.length && !(fx.fifty && fx.fifty[uid])) {
      delete H.fiftySent[`${q.key}:${uid}`];
      writeHost(api, uid, { key: q.key, hide: [] });
    }
  });
}

function engineStop() {
  H.uploadToken++;
  useLocalFiles(null);
  if (LOCK.release) LOCK.release();
  LOCK.release = null;
  LOCK.blocked = null;
  clearTimeout(LOCK.retry);
  if (H.inputsOff) H.inputsOff();
  if (H.tick) H.tick();
  Object.assign(H, {
    roomId: null, quiz: null, st: null, inputs: {}, inputsOff: null, tick: null, buzzRound: null, buzzDue: null, reviewKey: null, verdicts: {}, custom: {},
    media: { map: {}, ready: 0, total: 0, busy: false, error: '' }, needFile: null, peekSent: {}, fiftySent: {}, hostOut: {}, allSince: null, locked: {},
  });
  H.arrivals = new Map();
}

/** Frage aus dem lokalen Quiz – mit der Team-Art, die an diesem Feld gilt, und ob das Board ein Teamspiel ist. */
function effQuestion(b, c, r) {
  const board = H.quiz && H.quiz.boards[b];
  const raw = board && board.categories[c] && board.categories[c].questions[r];
  if (!raw) return null;
  return { ...raw, team: teamKindAt(H.quiz, b, c, r) || '', fixTeams: !!board.fixedTeams };
}

function questionOf(st) {
  if (!H.quiz || !st || !st.q) return null;
  return effQuestion(st.q.b, st.q.c, st.q.r);
}

const solutionText = (question) =>
  !question
    ? ''
    : question.type === 'choice'
      ? (question.options || [])[question.correct] || ''
      : question.type === 'estimate'
        ? `${Q.fmtNumber(Number(question.number))}${question.unit ? ' ' + question.unit : ''}`
        : question.answer || '';

function windowFor(api, st) {
  const ids = st.q ? Q.eligibleForBuzz(st) : Q.list(st.order);
  return Q.buzzWindow(ids.map((u) => api.rttOf(u)).filter((x) => x != null));
}

/** Feld gewählt: Erst die Erklärung der Kategorie (falls fällig), dann die Frage. */
function pickFlow(api, b, c, r, pickAt = null) {
  if (!H.quiz) return toast('Dieses Quiz liegt nicht auf diesem Gerät. Öffne den Raum auf dem Gerät, auf dem du es erstellt hast.');
  const st = cur(api);
  const cat = H.quiz.boards[b] && H.quiz.boards[b].categories[c];
  if (st && cat && Q.introDue(st, b, c, cat.intro)) {
    const question = effQuestion(b, c, r);
    if (question) publicMedia(question.media); // Datei schon hochladen, während alle lesen
    return mutate(api, (s) => {
      const n = Q.showIntro(s, { b, c, r, text: cat.intro, now: api.b.now() });
      return pickAt ? (n !== s ? { ...n, lastPickAt: pickAt } : { ...s, lastPickAt: pickAt, v: (s.v || 0) + 1 }) : n;
    });
  }
  revealTile(api, b, c, r, pickAt);
}

function revealTile(api, b, c, r, pickAt = null) {
  if (!H.quiz) return toast('Dieses Quiz liegt nicht auf diesem Gerät. Öffne den Raum auf dem Gerät, auf dem du es erstellt hast.');
  const question = effQuestion(b, c, r);
  if (!question) return;
  const now = api.b.now();
  publicMedia(question.media); // eigene Datei wird jetzt zuerst hochgeladen, falls sie noch fehlt
  mutate(api, (s) => {
    let n;
    if (Q.jokerModeOf(s) === 'board') {
      // Joker wurden schon auf dem Board eingesetzt – die Frage geht sofort auf.
      n = Q.reveal(s, { b, c, r, question, now, defaultMode: H.quiz.defaultMode, window: windowFor(api, s), media: publicMedia(question.media) });
    } else {
      // Erst die Joker-Runde. Hat niemand einen passenden Joker, geht die Frage sofort auf.
      n = Q.pickTile(s, { b, c, r, question, now, defaultMode: H.quiz.defaultMode });
      if (n !== s && Q.jokerRoundDone(n, { now, online: onlineIds(api, n) })) n = openWith(api, n, question, now);
    }
    if (pickAt && n !== s) n = { ...n, lastPickAt: pickAt };
    else if (pickAt) n = { ...s, lastPickAt: pickAt, v: (s.v || 0) + 1 };
    return n;
  });
}

const onlineIds = (api, st) => Q.list(st.order).filter((u) => api.isOnline(u));

function openWith(api, s, question, now) {
  return Q.openQuestion(s, { question, now, window: windowFor(api, s), media: publicMedia(question.media) });
}

/** Joker-Runde beenden und die Frage für alle aufdecken. */
function openTile(api) {
  mutate(api, (s) => {
    if (!Q.inJokerRound(s)) return s;
    const question = questionOf(s);
    return question ? openWith(api, s, question, api.b.now()) : s;
  });
}

function processInputs(api) {
  let st0 = cur(api);
  if (!st0) return;
  // Joker zuerst (Joker-Runde: wer zuerst einsetzt, bekommt ihn)
  let js = st0;
  Q.list(js.order).forEach((uid) => {
    const j = H.inputs[uid] && H.inputs[uid].joker;
    if (j && j.id && (!js.jseen || js.jseen[uid] !== j.id)) js = Q.useJoker(js, uid, j, { now: api.b.now() });
  });
  if (js !== st0) {
    mutate(api, () => js);
    st0 = cur(api);
  }
  let st = st0;
  const order = Q.list(st.order);
  // Duell mit einer Frage: nur die Merker „hat abgegeben“
  if (st.phase === 'duel' && st.duel && st.duel.stage === 'question') {
    [st.duel.a, st.duel.b].forEach((uid) => {
      const ans = H.inputs[uid] && H.inputs[uid].answer;
      if (ans) st = Q.duelAnswered(st, uid, ans);
    });
  }
  // Feldwahl der Person, die dran ist – nur, wenn du das in den Regeln erlaubt hast
  if (st.phase === 'board' && st.turn && st.rules && st.rules.pickBy === 'turn') {
    const pick = H.inputs[st.turn] && H.inputs[st.turn].pick;
    if (pick && (pick.at || 0) > (st.lastPickAt || 0)) {
      if (Q.canPick(st, pick.b, pick.c, pick.r)) return pickFlow(api, pick.b, pick.c, pick.r, pick.at);
      st = { ...st, lastPickAt: pick.at, v: (st.v || 0) + 1 };
    }
  }
  // Antworten – bei Fragen für alle zählt die erste Abgabe (spätere werden ignoriert)
  if (st.q) {
    order.forEach((uid) => {
      const ans = H.inputs[uid] && H.inputs[uid].answer;
      if (!ans || ans.key !== st.q.key || ans.attempt !== st.q.attempt) return;
      if (ans.retract === true) {
        // „Antwort ändern“: Abgabe zurückgenommen, bis die neue kommt
        const before = st;
        st = Q.retract(st, uid);
        if (st !== before) delete H.locked[`${st.q.key}:${uid}`];
        return;
      }
      const before = st;
      st = Q.receiveAnswer(st, uid, ans);
      if (st !== before && st.q.mode === 'all') {
        const k = `${st.q.key}:${uid}`;
        if (!H.locked[k]) H.locked[k] = ans;
      } else if (st === before && st.q.mode === 'all' && st.q.stage === 'all' && !st.q.timeUp && st.q.given && st.q.given[uid]) {
        // Abgabe geändert, solange noch nicht alle abgegeben haben: die neue zählt
        const k = `${st.q.key}:${uid}`;
        if (H.locked[k] && JSON.stringify(H.locked[k]) !== JSON.stringify(ans)) {
          H.locked[k] = ans;
          st = Q.resubmit(st, uid);
        }
      }
    });
  }
  if (st !== st0) mutate(api, () => st);
  syncPrivate(api);
  // Buzzer: Ankunft merken, nach dem Ausgleichsfenster auswerten
  const q = st.q;
  if (q && q.stage === 'buzz' && q.buzz) {
    const round = `${q.key}:${q.buzz.id}`;
    let fresh = false;
    order.forEach((uid) => {
      const bz = H.inputs[uid] && H.inputs[uid].buzz;
      if (!bz || bz.key !== q.key || bz.id !== q.buzz.id) return;
      const k = `${round}:${uid}`;
      if (!H.arrivals.has(k)) {
        H.arrivals.set(k, { uid, id: bz.id, reaction: bz.reaction, arrived: performance.now(), round });
        fresh = true;
      }
    });
    if (fresh && H.buzzRound !== round) {
      H.buzzRound = round;
      H.buzzDue = { round, at: performance.now() + (q.buzz.window || 600) };
    }
  }
}

function resolveRound(api, round) {
  const entries = [...H.arrivals.values()].filter((e) => e.round === round).sort((a, b) => a.arrived - b.arrived);
  const before = cur(api);
  mutate(api, (s) => (s.q && s.q.buzz && `${s.q.key}:${s.q.buzz.id}` === round ? Q.resolveBuzz(s, entries, { now: api.b.now() }) : s));
  if (cur(api) === before) H.buzzRound = null; // nichts Gültiges dabei – nächster Druck startet neu
}

function reviewKeyOf(st) {
  return st.q ? `${st.q.key}:${st.q.attempt}:${st.q.stage}` : null;
}

function reviewRows(api, st) {
  const key = reviewKeyOf(st);
  if (key !== H.reviewKey) {
    H.reviewKey = key;
    H.verdicts = {};
    H.custom = {};
  }
  const question = questionOf(st);
  if (!question) return [];
  const prop = Q.proposal(Q.fillAnswers(st, answerInputs(st.q)), question);
  const verdicts = {};
  const shares = {};
  prop.forEach((row) => {
    const own = row.uid in H.verdicts && H.verdicts[row.uid] != null;
    verdicts[row.uid] = own ? H.verdicts[row.uid] : row.ok;
    // Anteile (Rangliste/Stufen) nur, solange du das Urteil nicht selbst geändert hast
    if (row.share != null && (!own || H.verdicts[row.uid] === row.ok)) shares[row.uid] = row.share;
  });
  const calc = Q.deltasFor(st, verdicts, { shares });
  return prop.map((row) => {
    const ok = verdicts[row.uid];
    const delta = row.uid in H.custom ? H.custom[row.uid] : calc.deltas[row.uid] || 0;
    return { ...row, ok, delta, auto: row.ok, custom: row.uid in H.custom, share: shares[row.uid] };
  });
}

function applyReview(api) {
  const st = cur(api);
  const rows = reviewRows(api, st);
  if (st.q.mode !== 'all' && rows.some((r) => r.ok == null && !r.custom)) return toast('Entscheide zuerst: richtig oder falsch?');
  const verdicts = {};
  const custom = {};
  const shares = {};
  rows.forEach((r) => {
    verdicts[r.uid] = r.ok;
    if (r.custom) custom[r.uid] = r.delta;
    if (r.share != null) shares[r.uid] = r.share;
  });
  const now = api.b.now();
  mutate(api, (s) => Q.judge(s, verdicts, { now, custom, shares, window: windowFor(api, s) }));
}

function quickJudge(api, ok) {
  const st = cur(api);
  if (!st.q || !st.q.answering) return;
  const now = api.b.now();
  mutate(api, (s) => Q.judge(s, { [st.q.answering]: ok }, { now, window: windowFor(api, s) }));
}

// ---------- Kleine Animationen ----------
// Nur bei echten Änderungen (nicht bei jedem Neuzeichnen): Punkte fliegen, das Board wird
// ausgeteilt, die Frage springt auf, Konfetti bei richtigen Antworten. „Bewegung reduzieren“ im
// System schaltet alles ab.

const A = { room: null, scores: null, board: null, qkey: null, res: null, turn: null };

function animateQuiz(api) {
  const room = roomOf(api);
  const root = document.querySelector('.view-quiz-play, .view-quiz-hostGame');
  if (!room || !root || !room.st) return;
  const st = stOf(api, room);
  if (!st) return;
  const order = Q.list(st.order);
  const scores = st.scores || {};
  const q = st.phase === 'question' ? st.q : null;
  const resKey = q ? `${q.key}:${Q.list(q.results).length}` : null;
  if (A.room !== api.roomId) {
    // Neu im Raum: nur merken, nichts nachspielen
    Object.assign(A, { room: api.roomId, scores: { ...scores }, board: null, qkey: q ? q.key : null, res: resKey, turn: st.turn });
  }
  const calm = reducedMotion();
  // Punkte: „+200“ steigt neben der Zahl auf
  if (!calm) {
    order.forEach((uid) => {
      const was = A.scores[uid];
      const now = scores[uid] || 0;
      if (was == null || was === now) return;
      const el = root.querySelector(`.hp[data-uid="${CSS.escape(uid)}"] .hp-score, .score-chip[data-uid="${CSS.escape(uid)}"] .score-val`);
      if (!el) return;
      const d = now - was;
      floatText(el, fmtPoints(d), d > 0 ? 'up' : 'down');
      restartAnim(el, d > 0 ? 'bump-up' : 'bump-down');
    });
  }
  A.scores = Object.fromEntries(order.map((u) => [u, scores[u] || 0]));
  // Board austeilen: beim Start und bei jedem neuen Board
  const qb = root.querySelector('.qboard');
  const bkey = `${api.roomId}:${st.board}`;
  if (qb && A.board !== bkey) {
    A.board = bkey;
    if (!calm) restartAnim(qb, 'deal', 2000);
  }
  // Frage springt auf
  const card = root.querySelector('[data-slot="qcard"]');
  const qkey = q ? q.key : null;
  if (qkey && qkey !== A.qkey && card && !calm) restartAnim(card, 'enter');
  A.qkey = qkey;
  // Neue Wertung: Konfetti für Richtiges, Wackeln bei der eigenen falschen Antwort
  if (q && resKey !== A.res && A.res && A.res.startsWith(`${q.key}:`) && !calm) {
    const before = Number(A.res.split(':').pop()) || 0;
    Q.list(q.results)
      .slice(before)
      .forEach((r) => {
        const row = root.querySelector(`.hp[data-uid="${CSS.escape(r.uid)}"], .score-chip[data-uid="${CSS.escape(r.uid)}"]`);
        if (r.ok && r.hit !== false) confetti(row, 22);
        if (r.uid === api.uid) {
          if (r.ok) confetti(root.querySelector('.stage-box') || null, 70);
          else restartAnim(root.querySelector('.stage-box'), 'shake');
        }
      });
  }
  A.res = resKey;
  // Du bist dran: der Hinweis wackelt einmal
  if (st.turn !== A.turn) {
    A.turn = st.turn;
    if (st.turn === api.uid && !calm) restartAnim(root.querySelector('.board-hint .me'), 'wiggle');
  }
}

// ---------- Spieler: Buzzer ----------

/** Countdown der Buzzer-Runde abbrechen (neue Runde, neue Öffnungszeit, Raum verlassen). */
function stopCountdown() {
  if (P.countdown) P.countdown();
  P.countdown = null;
}

function syncBuzzer(api, room) {
  const st = room && room.st;
  const q = st && st.q;
  const round = q && q.stage === 'buzz' && q.buzz ? `${q.key}:${q.buzz.id}` : null;
  // Gleiche Runde, aber neue Öffnungszeit (Ton/Video läuft jetzt, Host hat „Jetzt öffnen“ getippt):
  // nur den Öffnungs-Zeitpunkt neu planen. Vorher blieb hier die alte Wartezeit (bis zu 60 s) stehen.
  if (round && round === P.round) {
    // Mitten in der Runde vom Host freigegeben: Der Buzzer leuchtet jetzt auf, die Zeit zählt ab jetzt.
    const can = Q.eligibleForBuzz(st).includes(api.uid);
    if (can && !P.canBuzz && P.open && !P.pressed) {
      stopCountdown();
      P.countdown = countdownSound(0); // nur der Schlusston: jetzt geht's los
      requestAnimationFrame(() => {
        if (P.round !== round) return;
        P.shownAt = performance.now();
        vibrate(25);
      });
    }
    P.canBuzz = can;
    if (P.open || P.openAt === q.buzz.openAt) return;
  } else {
    clearTimeout(P.openTimer);
    stopCountdown();
    Object.assign(P, { round, open: false, shownAt: null, pressed: false, reaction: null, tooEarly: false, lockUntil: 0 });
    if (!round) return;
    P.canBuzz = Q.eligibleForBuzz(st).includes(api.uid);
  }
  clearTimeout(P.openTimer);
  stopCountdown();
  P.openAt = q.buzz.openAt;
  const eligible = Q.eligibleForBuzz(st).includes(api.uid);
  const delay = Math.max(0, q.buzz.openAt - api.b.now());
  // Der letzte Ton des Countdowns fällt genau auf das Aufgehen (reicht die Zeit nicht, nur das Ende)
  if (eligible) P.countdown = countdownSound(delay);
  P.openTimer = setTimeout(() => {
    if (P.round !== round) return;
    P.open = true;
    api.renderNow();
    requestAnimationFrame(() => {
      if (P.round !== round) return;
      P.shownAt = performance.now();
      if (eligible) vibrate(25);
    });
  }, delay);
}

function pressBuzzer(api) {
  const room = roomOf(api);
  const st = room && room.st;
  const q = st && st.q;
  if (!q || q.stage !== 'buzz' || !q.buzz || isHost(api, room)) return;
  if (!Q.eligibleForBuzz(st).includes(api.uid) || P.pressed) return;
  const now = performance.now();
  if (now < P.lockUntil) return;
  const early = !P.open || P.shownAt == null || now - P.shownAt < Q.MIN_REACTION;
  if (early) {
    P.tooEarly = true;
    if (st.rules && st.rules.earlyLock) P.lockUntil = now + 500;
    api.renderNow();
    setTimeout(() => {
      P.tooEarly = false;
      api.render();
    }, st.rules && st.rules.earlyLock ? 500 : 350);
    return;
  }
  P.pressed = true;
  P.reaction = Math.round(now - P.shownAt);
  sound('buzz');
  vibrate(35);
  api.renderNow();
  const round = P.round;
  api.b.sendInput(api.roomId, 'buzz', { key: q.key, id: q.buzz.id, reaction: P.reaction }).catch(() => {
    if (P.round === round) P.pressed = false;
    toast('Buzzer konnte nicht gesendet werden. Drück nochmal.');
    api.render();
  });
}

document.addEventListener(
  'pointerdown',
  (e) => {
    const btn = e.target.closest('[data-buzzer]');
    if (!btn || !window.__quizApi) return;
    e.preventDefault();
    pressBuzzer(window.__quizApi);
  },
  { passive: false }
);
document.addEventListener('keydown', (e) => {
  if (!window.__quizApi || e.ctrlKey || e.metaKey || e.altKey) return;
  const tag = (document.activeElement && document.activeElement.tagName) || '';
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || document.querySelector('.overlay')) return;
  if (e.code === 'Space' && document.querySelector('[data-buzzer]')) {
    e.preventDefault();
    if (!e.repeat) pressBuzzer(window.__quizApi);
    return;
  }
  // Am PC: Antworten mit 1–6 oder A–F wählen, Enter gibt ab
  const pick = document.querySelectorAll('.qoptions.pick [data-action="quiz:choose"]');
  if (!pick.length || e.repeat) return;
  const k = e.key.toLowerCase();
  const i = '123456'.indexOf(k) >= 0 ? '123456'.indexOf(k) : 'abcdef'.indexOf(k);
  if (i >= 0 && k.length === 1) {
    const btn = [...pick].find((b) => Number(b.dataset.i) === i);
    if (btn) {
      e.preventDefault();
      btn.click();
    }
  } else if (e.key === 'Enter') {
    const send = document.querySelector('[data-action="quiz:send"]');
    if (send && !send.disabled) {
      e.preventDefault();
      send.click();
    }
  }
});

// Spicken: Was jemand gerade eintippt, geht (nur an den Host) raus, solange jemand anderes spickt.
const DRAFT = { timer: null, last: '', pending: null, sentAt: 0 };
function sendDraft(api, data) {
  const room = roomOf(api);
  const st = room && room.st;
  const q = st && st.q;
  if (!q || q.stage !== 'all' || !Q.list(st.order).includes(api.uid) || Q.sitsOut(st, api.uid)) return;
  if (!Object.keys((st.fx && st.fx.peek) || {}).some((u) => u !== api.uid)) return;
  const payload = { key: q.key, attempt: q.attempt, ...data };
  const sig = JSON.stringify(payload);
  if (sig === DRAFT.last) return;
  DRAFT.last = sig;
  DRAFT.pending = payload;
  const flush = () => {
    DRAFT.timer = null;
    DRAFT.sentAt = Date.now();
    const p = DRAFT.pending;
    DRAFT.pending = null;
    if (p) api.b.sendInput(api.roomId, 'draft', p).catch(() => {});
  };
  if (!DRAFT.timer) DRAFT.timer = setTimeout(flush, Math.max(0, 300 - (Date.now() - DRAFT.sentAt)));
}
document.addEventListener('input', (e) => {
  const t = e.target;
  if (!window.__quizApi || !t || !t.classList || !t.classList.contains('answer-input')) return;
  sendDraft(window.__quizApi, { text: String(t.value || '').slice(0, 200) });
});

// ---------- Darstellung: gemeinsame Teile ----------

/** Kleine Marken für aktive Joker-Wirkungen: ×2, Schild, setzt aus. */
function fxTags(st, uid) {
  const fx = st.fx || {};
  const tags = [];
  if (fx.double && fx.double[uid]) tags.push('<span class="fx-tag">×2</span>');
  if (fx.shield && fx.shield[uid]) tags.push(`<span class="fx-tag" title="Schutzschild">${ICON.shield}</span>`);
  if (fx.skip && fx.skip[uid]) tags.push('<span class="fx-tag out">setzt aus</span>');
  return tags.join('');
}

/** Team-Nummer (1, 2, …) einer Person – oder 0 ohne Team. */
const teamNo = (st, uid) => {
  const t = Q.teamOf(st, uid);
  return t ? Q.teamIndex(st, t.id) + 1 : 0;
};
const teamTag = (st, uid) => {
  const live = Q.teamsOf(st).fixed || (st.phase === 'question' && st.q && st.q.team && st.q.stage !== 'closed');
  if (!live) return '';
  const n = teamNo(st, uid);
  return n ? `<span class="team-tag t${((n - 1) % 6) + 1}" title="Team ${n}">${n}</span>` : '';
};
const teamName = (st, id) => `Team ${Q.teamIndex(st, id) + 1}`;
/** „Lisa“, „Lisa und Tom“, „Lisa, Tom und Mia“ – du kommst als „du“ vor. */
const joinNames = (names) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} und ${names[names.length - 1]}`);
const namesOf = (api, room, ids) => joinNames(ids.map((u) => (u === api.uid ? 'du' : pname(api, room, u))));

/** Was der versteckte Joker gebracht hat – für alle nach dem Schließen der Frage. */
function prizeHTML(api, room, st) {
  const pr = st.q && st.q.prize;
  if (!pr || pr.again) return '';
  const icon = pr.type === 'duel' ? ICON.duel : ICON.gift;
  const what = Q.prizeName(pr.type);
  const to = Q.list(pr.to);
  const me = to.includes(api.uid);
  const others = to.filter((u) => u !== api.uid).map((u) => pname(api, room, u));
  let text;
  if (!to.length) text = `Hier lag ein ${esc(what)} – niemand hat ihn geholt.`;
  else if (me && !others.length) text = `Du bekommst den ${esc(what)}.`;
  else if (me) text = `Du und ${esc(joinNames(others))} bekommt je einen ${esc(what)}.`;
  else if (others.length === 1) text = `${esc(others[0])} bekommt den ${esc(what)}.`;
  else text = `${esc(joinNames(others))} bekommen je einen ${esc(what)}.`;
  return `<div class="prize-box"><span class="prize-ico">${icon}</span><p><strong>Versteckter Joker!</strong> ${text}${pr.type === 'duel' && to.length ? ' Eingesetzt wird er am Spielende.' : ''}</p></div>`;
}

/** Team-Banner bei Team-Fragen: Art und dein Team. */
function teamBannerHTML(api, room, st) {
  const q = st.q;
  if (!q || !q.team) return '';
  const mine = Q.teamOf(st, api.uid);
  const others = mine ? mine.members.filter((u) => u !== api.uid) : [];
  return `<div class="team-banner">${ICON.team}<p><strong>Team-Frage: ${esc(Q.TEAM_SHORT[q.team])}.</strong> ${esc(Q.TEAM_KINDS[q.team])}.${
    mine ? ` Dein Team: ${others.length ? esc(namesOf(api, room, others)) : 'nur du'} ${teamTag(st, api.uid)}` : ''
  }</p></div>`;
}

function scorebar(api, room, st, { host = false } = {}) {
  const order = Q.list(st.order);
  if (!order.length) return '';
  // Wer gerade antwortet, sehen alle direkt in der Liste.
  const q = st.phase === 'question' && st.q;
  const answering = q && (q.stage === 'answer' ? q.answering : q.stage === 'relay' && q.relay ? q.relay.presser : null);
  return `<ol class="scorebar">${host ? '' : hostCamChip(api, room)}${order
    .map((uid) => {
      const cam = camSlot(uid);
      const cls = ['score-chip', uid === st.turn && st.phase !== 'lobby' ? 'turn' : '', uid === api.uid ? 'me' : '', api.isOnline(uid) ? '' : 'offline', cam ? 'has-cam' : '', uid === answering ? 'answering' : '']
        .filter(Boolean)
        .join(' ');
      const tag = uid === answering ? `<span class="bz-tag live">${q.stage === 'relay' ? 'wählt aus' : 'antwortet'}</span>` : '';
      const inner = `${cam || `<span class="swatch ${colorOf(api, room, uid)}"></span>`}<span class="score-name">${esc(uid === api.uid ? 'Du' : pname(api, room, uid))}</span>${teamTag(st, uid)}${fxTags(st, uid)}${tag}<span class="score-val" data-score="${(st.scores || {})[uid] || 0}">${(st.scores || {})[uid] || 0}</span>`;
      return host ? `<li><button class="${cls}" data-action="quiz:player" data-uid="${esc(uid)}">${inner}</button></li>` : `<li class="${cls}" data-uid="${esc(uid)}">${inner}</li>`;
    })
    .join('')}</ol>${teamScoresHTML(api, room, st)}`;
}

/** Hat die Moderation ihre Kamera an, steht sie für die anderen ganz oben in der Liste. */
function hostCamChip(api, room) {
  const cam = room && room.host && room.host !== api.uid ? camSlot(room.host) : '';
  return cam ? `<li class="score-chip host-chip has-cam">${cam}<span class="score-name">${esc(hostName(api, room))}</span><span class="tag">moderiert</span></li>` : '';
}

/** Feste Teams: Stand pro Team (Summe der Mitglieder). */
function teamScoresHTML(api, room, st) {
  const t = Q.teamsOf(st);
  if (!t.fixed || !t.list.length) return '';
  return `<ol class="team-scores">${Q.teamStandings(st)
    .map((r) => {
      const n = Q.teamIndex(st, r.id) + 1;
      return `<li><span class="team-tag t${((n - 1) % 6) + 1}">${n}</span><span class="ts-names">${esc(namesOf(api, room, r.members))}</span><strong>${r.score}</strong></li>`;
    })
    .join('')}</ol>`;
}

/** Endspurt-Hinweis über dem Board. */
function finalBannerHTML(st) {
  if (!Q.finalActive(st)) return '';
  const left = Q.openLeft(st);
  return `<p class="final-banner">Endspurt! ${left === 1 ? 'Die letzte Frage zählt' : `Die letzten ${left} Fragen zählen`} ${esc(Q.finalText(st))}.</p>`;
}

function boardHTML(api, room, st, { mode = 'view' } = {}) {
  const b = st.board;
  const board = st.boards[b];
  if (!board) return '';
  const cols = board.cats.length;
  const rows = Math.max(0, ...board.cats.map((c) => c.values.length));
  const kingOn = Number(st.rules && st.rules.kingBonus) > 0;
  const kings = kingOn ? Q.kingsOf(st).filter((k) => k.b === b) : [];
  const head = board.cats
    .map((c, ci) => {
      const k = kings.find((x) => x.c === ci);
      const crown = k ? `<span class="cat-king" title="${esc(`${k.uid === api.uid ? 'Du bist' : pname(api, room, k.uid) + ' ist'} Königin/König dieser Kategorie (${k.count} richtig)`)}">${ICON.crown}${esc(k.uid === api.uid ? 'du' : pname(api, room, k.uid))}</span>` : '';
      const qc = mode === 'host' && H.quiz && H.quiz.boards[b] && H.quiz.boards[b].categories[ci];
      const info = qc && String(qc.intro || '').trim() ? `<button class="cat-info" data-action="quiz:intro-show" data-b="${b}" data-c="${ci}" aria-label="Erklärung zu ${esc(c.name)} zeigen" title="Erklärung allen zeigen">?</button>` : '';
      return `<div class="qcat-head${k ? ' has-king' : ''}" style="--cat:${catColor(ci)};--i:${ci}"><span data-fitw="css">${esc(c.name)}</span>${crown}${info}</div>`;
    })
    .join('');
  const final = Q.finalActive(st, b);
  const tile = (cat, c, r) => {
    const key = Q.tileKey(b, c, r);
    const filled = r < cat.values.length && cat.filled[r];
    const used = st.used && st.used[key];
    const cc = ` style="--cat:${catColor(c)};--i:${c + r + 1}"`;
    if (!filled) return '<div class="tile empty" aria-hidden="true"></div>';
    if (used) {
      // Erledigt: Wert und wer gepunktet hat (bei Fragen für alle alle mit richtiger Antwort)
      const okList = Q.list(used.ok);
      const winners = okList.length ? okList : used.by ? [used.by] : [];
      const val = Number.isFinite(used.v) ? used.v : Q.tileValue(st, b, c, r);
      const chip = (u) => `<span class="used-who" style="--who:var(--${colorOf(api, room, u)})">${esc(u === api.uid ? 'du' : pname(api, room, u))}</span>`;
      const who = winners.length
        ? winners.slice(0, 3).map(chip).join('') + (winners.length > 3 ? `<span class="used-more">+${winners.length - 3}</span>` : '')
        : '<span class="used-who none">niemand</span>';
      const inner = `<span class="used-val">${val}</span><span class="used-list">${who}</span>`;
      const cls = `tile used ${winners.length ? 'won' : 'nobody'}`;
      const label = `${esc(cat.name)} ${val}, erledigt – ${winners.length ? esc(winners.map((u) => pname(api, room, u)).join(', ')) : 'niemand'}`;
      return mode === 'host'
        ? `<button class="${cls}" data-action="quiz:used-tile" data-key="${key}"${cc} aria-label="${label}">${inner}</button>`
        : `<div class="${cls}"${cc} role="group" aria-label="${label}">${inner}</div>`;
    }
    const v = final ? Q.finalValue(st, Q.tileValue(st, b, c, r)) : Q.tileValue(st, b, c, r);
    return mode === 'host' || mode === 'pick'
      ? `<button class="tile open${final ? ' final' : ''}" data-action="${mode === 'host' ? 'quiz:host-pick' : 'quiz:pick'}" data-b="${b}" data-c="${c}" data-r="${r}"${cc} aria-label="${esc(cat.name)} für ${v}">${v}</button>`
      : `<div class="tile open${final ? ' final' : ''}"${cc}>${v}</div>`;
  };
  let cells = '';
  for (let r = 0; r < rows; r++) cells += board.cats.map((cat, c) => tile(cat, c, r)).join('');
  return `<div class="qboard" style="--cols:${cols};--rows:${Math.max(1, rows)}">${head}${cells}</div>`;
}

/** Farbe einer Kategorie-Spalte auf dem Board (reihum aus den App-Farben) */
const catColor = (c) => `var(--${COLORS[c % COLORS.length]})`;

function boardTabs(st, { host }) {
  if (st.boards.length < 2) return '';
  return `<div class="board-tabs" role="tablist">${st.boards
    .map((bd, i) => {
      const done = Q.boardDone(st, i);
      const label = `${esc(bd.title || `Board ${i + 1}`)}${bd.mult > 1 ? ` <small>×${bd.mult}</small>` : ''}${done ? ' <small>fertig</small>' : ''}`;
      return host
        ? `<button class="board-tab${i === st.board ? ' on' : ''}" role="tab" aria-selected="${i === st.board}" data-action="quiz:board" data-b="${i}">${label}</button>`
        : `<span class="board-tab${i === st.board ? ' on' : ''}">${label}</span>`;
    })
    .join('')}</div>`;
}

function qheadHTML(st, { question = null } = {}) {
  const q = st.q;
  if (q.stage === 'joker') {
    const type = q.type === 'choice' ? `Auswahl, ${q.nopts} Antworten` : Q.QTYPE_LABEL[q.type] || '';
    const media = q.mkind ? `<span class="qmeta-mode">${kindIcon(q.mkind)}mit ${q.mkind === 'gallery' ? 'Bildern' : esc(KIND_LABEL[q.mkind] || 'Medium')}</span>` : '';
    const hints = q.nhints > 0 ? `<span class="qmeta-mode">${ICON.bulb}${q.nhints} ${q.nhints === 1 ? 'Hinweis' : 'Hinweise'}</span>` : '';
    const extra = `${q.team ? `<span class="qmeta-mode team">${ICON.team}${esc(Q.TEAM_SHORT[q.team])}</span>` : ''}${q.final ? `<span class="qmeta-mode final">Endspurt ${esc(Q.finalText(st))}</span>` : ''}`;
    const meta = `<div class="qmeta"><span class="qmeta-cat">${esc(q.cat)}</span><span class="qmeta-val">${q.value}</span><span class="qmeta-mode">${Q.MODE_LABEL[q.mode]}</span><span class="qmeta-mode">${esc(type)}</span>${media}${hints}${extra}</div>`;
    if (question) {
      return `${meta}${question.question ? `<p class="qtext">${esc(question.question)}</p>` : '<p class="qtext muted">Frage nur mit Bild, Video oder Ton</p>'}<p class="muted small">Nur du siehst die Frage schon. Die anderen sehen sie, wenn die Joker-Runde vorbei ist.</p>`;
    }
    return `${meta}<p class="qtext veiled">Die Frage geht gleich auf.</p>`;
  }
  const time = q.time ? `<span class="qmeta-mode">${ICON.timer}${q.time} s</span>` : '';
  const type = `${q.type === 'estimate' ? '<span class="qmeta-mode">Schätzfrage</span>' : ''}${q.team ? `<span class="qmeta-mode team">${ICON.team}${esc(Q.TEAM_SHORT[q.team])}</span>` : ''}${
    q.final ? `<span class="qmeta-mode final">Endspurt ${esc(Q.finalText(st))}</span>` : ''
  }`;
  let estText = '';
  if (q.type === 'estimate' && q.est) {
    if (q.est.scoring === 'tiers') estText = `Je näher, desto mehr Punkte. ${Q.tiersText(q.est.tiers, q.unit)}.`;
    else if (q.team) estText = `Jede Person im Team muss im Bereich liegen. ${Q.tolText(q.est.tol, q.unit)}`;
    else if (q.mode === 'all' && q.est.scoring === 'rank') estText = 'Alle bekommen Punkte: Die nächste Schätzung bekommt alle, die weiteste am wenigsten.';
    else if (q.mode !== 'all' || q.est.scoring === 'range') estText = `${q.mode === 'all' ? 'Alle im Fehlerbereich gewinnen. ' : ''}${Q.tolText(q.est.tol, q.unit)}`;
    else estText = q.est.scoring === 'farthest' ? 'Die weiteste Schätzung verliert, alle anderen gewinnen.' : 'Die nächste Schätzung gewinnt.';
  }
  const est = estText ? `<p class="est-rule">${esc(estText)}</p>` : '';
  const val = q.full != null && q.value !== q.full ? `<s>${q.full}</s> ${q.value}` : `${q.value}`;
  return `<div class="qmeta"><span class="qmeta-cat">${esc(q.cat)}</span><span class="qmeta-val">${val}</span><span class="qmeta-mode">${Q.MODE_LABEL[q.mode]}</span>${type}${time}</div>
    ${q.text ? `<p class="qtext">${esc(q.text)}</p>` : ''}${est}`;
}

/** Antwortmöglichkeiten zum Ansehen (nicht zum Wählen). host: richtige markieren. */
function qoptsHTML(st, { host = false, question = null } = {}) {
  const q = st.q;
  if (q.type !== 'choice' || !q.options) return '';
  return `<ol class="qoptions readonly">${q.options
    .map((o, i) => `<li class="${host && question && Number(question.correct) === i ? 'correct' : ''}"><span class="opt-letter">${'ABCDEF'[i]}</span>${esc(o)}</li>`)
    .join('')}</ol>`;
}

/** Feste Hülle für das Medium der Frage (bleibt während der Frage gleich, damit nichts neu startet). */
function qmediaHTML(st) {
  const q = st.q;
  if (!q.media) return '';
  if (q.media.pending) return `<div class="qmedia pending"><p>${kindIcon(q.media.kind)} ${esc(KIND_LABEL[q.media.kind] || 'Medium')} ${q.media.kind === 'gallery' ? 'werden' : 'wird'} geladen …</p></div>`;
  return mediaHTML(q.media, { key: q.key });
}

const HINT_LIVE = ['buzz', 'answer', 'all'];
const hintWord = (n) => (n === 1 ? 'Hinweis' : 'Hinweise');

/**
 * Aufgedeckte Hinweise. Der Host sieht dazu den nächsten Hinweis vorab und deckt ihn auf;
 * jeder Hinweis senkt den Wert, solange die Frage läuft.
 */
function qhintsHTML(st, { host = false, question = null } = {}) {
  const q = st.q;
  if (!q || !(q.nhints > 0) || q.stage === 'joker') return '';
  const shown = Q.list(q.hints);
  const rest = Math.max(0, q.nhints - shown.length);
  const live = HINT_LIVE.includes(q.stage);
  const hintMedia = (h, i) =>
    h.media
      ? h.media.pending
        ? `<p class="muted small">${esc(KIND_LABEL[h.media.kind] || 'Medium')} wird geladen …</p>`
        : mediaHTML(h.media, { key: `${q.key}-h${i}`, native: true, label: `zu Hinweis ${i + 1}` })
      : '';
  // Kacheln: alle Plätze von Anfang an, verdeckte mit Nummer; aufgedeckt: Bild (Text als Unterschrift) oder Text
  const grid = q.hintGrid
    ? gridHTML(
        Array.from({ length: q.nhints }, (_, i) => {
          const h = shown[i];
          const span = Q.list(q.hintGrid.spans)[i] || '';
          if (!h) return { html: `<div class="gcover"><span>${ICON.bulb}</span><span>Hinweis ${i + 1}</span></div>`, covered: true, span, ar: 0 };
          const m = h.media && !h.media.pending ? h.media : null;
          if (!h.media) return { html: `<div class="gtext"><p>${esc(h.text)}</p></div>`, span };
          return { html: hintMedia(h, i), caption: h.text, span, ar: m && m.w > 0 && m.h > 0 ? m.w / m.h : 0 };
        }),
        q.hintGrid.layout,
        { key: `${q.key}-hg`, cls: ' qhint-grid' }
      )
    : '';
  const items = grid
    ? ''
    : shown.map((h, i) => `<li class="qhint"><span class="qhint-n">${ICON.bulb}Hinweis ${i + 1}</span>${h.text ? `<p class="qhint-text">${esc(h.text)}</p>` : ''}${hintMedia(h, i)}</li>`).join('');
  const list = grid || (items ? `<ol class="qhints">${items}</ol>` : '');
  const nextVal = Q.valueAt(q, shown.length + 1);
  let foot = '';
  if (host) {
    const src = question ? Q.hintList(question) : [];
    const next = src[shown.length];
    if (rest && live) {
      const preview = next ? `${next.text ? esc(next.text) : ''}${next.media ? ` <em>(mit ${esc(KIND_LABEL[next.media.kind] || 'Medium')})</em>` : ''}` : '';
      foot = `<div class="qhint-next"><span class="qhint-n">Nächster Hinweis (nur du)</span>${preview ? `<p>${preview}</p>` : ''}
        <button class="btn secondary" data-action="quiz:hint">${ICON.bulb} Hinweis ${shown.length + 1} aufdecken · danach ${nextVal} Punkte</button>
        <p class="muted small">Noch ${rest} ${hintWord(rest)}. Jeder senkt den Wert um ${q.hintStep}.${q.mode === 'all' ? ' Wer schon abgegeben hat, behält den Wert von dem Moment.' : ''}</p></div>`;
    } else if (rest && q.stage === 'closed') {
      foot = `<div class="row-wrap qhint-rest"><button class="btn ghost" data-action="quiz:hints-rest">${ICON.bulb} Übrige ${rest === 1 ? 'Hinweis' : `${rest} Hinweise`} zeigen</button><span class="muted small">ändert nichts an den Punkten</span></div>`;
    } else if (rest) {
      foot = `<p class="muted small">Noch ${rest} ${hintWord(rest)} übrig. Aufdecken geht, solange jemand antworten kann.</p>`;
    }
    if (!list && !foot) return '';
    return `<div class="qhints-box host">${list}${foot}</div>`;
  }
  if (rest && live) {
    foot = `<p class="qhint-more">${ICON.bulb}${shown.length ? `Noch ${rest} ${hintWord(rest)}` : `${rest} ${hintWord(rest)} möglich`}. Mit dem nächsten ist die Frage nur noch ${nextVal} wert.${
      q.mode === 'all' ? ' Wer früher abgibt, bekommt mehr.' : ''
    }</p>`;
  }
  if (!list && !foot) return '';
  return `<div class="qhints-box">${list}${foot}</div>`;
}

const givenText = (q, g) =>
  !g
    ? ''
    : g.pass
      ? 'antwortet nicht'
      : g.timeout
      ? 'Zeit abgelaufen'
      : g.num != null
        ? `${Q.fmtNumber(g.num)}${q.unit ? ' ' + q.unit : ''}`
        : g.choice != null
          ? `${'ABCDEF'[g.choice]}: ${(q.options || [])[g.choice] || ''}`
          : `„${g.text || ''}“`;

/** Schätzfrage aufgelöst: alle Schätzungen nach Abstand sortiert. */
function estimateListHTML(api, room, st) {
  const q = st.q;
  if (q.type !== 'estimate' || q.target == null || !q.given) return '';
  const rows = Object.entries(q.given)
    .filter(([, g]) => g && g !== true && Number.isFinite(g.num))
    .map(([uid, g]) => ({ uid, num: g.num, d: Math.abs(g.num - q.target) }))
    .sort((a, b) => a.d - b.d);
  if (!rows.length) return '';
  return `<ol class="est-list">${rows
    .map(
      (r) => `<li><span class="swatch ${colorOf(api, room, r.uid)}"></span><span>${esc(r.uid === api.uid ? 'Du' : pname(api, room, r.uid))}</span>
        <strong>${esc(Q.fmtNumber(r.num))}</strong><span class="muted small">${r.d ? `${esc(Q.fmtNumber(r.d))} daneben` : 'genau'}</span></li>`
    )
    .join('')}</ol>`;
}

function solutionHTML(api, room, st) {
  const q = st.q;
  if (q.solution == null) return '';
  // Das Medium zur Lösung steht in einem eigenen Bereich (solMediaHTML), der sich nicht ständig neu aufbaut –
  // sonst startet das Video bei jedem Neuzeichnen neu (das war das Springen beim Host).
  return `<div class="solution-box"><p class="solution">Lösung: <strong>${esc(q.solution)}</strong></p>${estimateListHTML(api, room, st)}</div>`;
}

/** Medium zur Lösung – eigener, gleichbleibender Bereich. */
function solMediaHTML(st) {
  const q = st.q;
  if (!q || q.solution == null || !q.solMedia || q.solMedia.pending) return '';
  return `<div class="sol-media"><p class="sol-media-label">Zur Lösung</p>${mediaHTML(q.solMedia, { key: q.key + '-sol', label: 'zur Lösung' })}</div>`;
}

function resultsHTML(api, room, st) {
  const q = st.q;
  const res = Q.list(q.results);
  if (!res.length) return '';
  return `<ul class="results">${res
    .map(
      (r) =>
        `<li class="${r.ok ? 'ok' : 'no'}"><span class="swatch ${colorOf(api, room, r.uid)}"></span><span>${esc(r.uid === api.uid ? 'Du' : pname(api, room, r.uid))}</span>
        <span class="verdict">${r.via ? 'fürs Team' : r.ok ? 'richtig' : 'falsch'}</span><span class="delta ${r.delta > 0 ? 'plus' : r.delta < 0 ? 'minus' : ''}">${fmtPoints(r.delta)}</span></li>`
    )
    .join('')}</ul>`;
}

function buzzTimesHTML(api, room, st) {
  const times = st.q && st.q.buzz && st.q.buzz.times;
  if (!times) return '';
  const sorted = Object.entries(times).sort((a, b) => a[1] - b[1]);
  return `<p class="buzz-times">Reaktionszeiten: ${sorted
    .map(([uid, ms]) => `<span>${esc(uid === api.uid ? 'du' : pname(api, room, uid))} ${fmtSeconds(ms)}</span>`)
    .join('')}</p>`;
}

/**
 * Ergebnis am Buzzer für alle, die gedrückt haben: grün „Du bist dran“ oder rot „nicht dran“.
 * Wer nicht gedrückt hat, sieht keinen Buzzer mehr.
 */
function buzzResultHTML(api, room, st) {
  const q = st.q;
  const bz = q && q.buzz;
  if (!bz || !bz.winner) return '';
  const me = api.uid;
  const times = bz.times || {};
  const pressedHere = P.pressed && P.round === `${q.key}:${bz.id}`;
  const mine = times[me] != null ? times[me] : pressedHere ? P.reaction : null;
  if (bz.winner === me) {
    return `<div class="buzz-box result"><div class="buzzer result won" role="img" aria-label="Du bist dran">${ICON.check}<span>DRAN!</span></div>
      <p class="buzz-sub">Du warst am schnellsten${mine != null ? ` (${fmtSeconds(mine)})` : ''} – du bist dran!</p></div>`;
  }
  if (mine == null && !pressedHere) return '';
  const w = times[bz.winner];
  return `<div class="buzz-box result"><div class="buzzer result lost" role="img" aria-label="Nicht dran"><span>${mine != null ? fmtSeconds(mine) : '–'}</span><small>nicht dran</small></div>
    <p class="buzz-sub">${esc(pname(api, room, bz.winner))} war schneller${w != null ? ` (${fmtSeconds(w)})` : ''}.</p></div>`;
}

function historyLabel(api, room, entry) {
  const deltas = Object.entries(entry.deltas || {});
  const parts = deltas.map(([uid, d]) => `${pname(api, room, uid)} ${fmtPoints(d)}`);
  return `${entry.label || 'letzte Punkte'}${parts.length ? ` (${parts.join(', ')})` : ''}`;
}

function hostOfflineNotice(api, room) {
  if (api.isOnline(room.host)) return '';
  return `<div class="notice warn"><p><strong>${esc(hostName(api, room))}</strong> ist gerade offline. Das Spiel geht weiter, sobald ${esc(hostName(api, room))} zurück ist.</p></div>`;
}

// ---------- Bildschirme: Bibliothek & Editor ----------

const screens = {};

Object.assign(screens, studioScreens);

// ---------- Joker ----------

const jokerIcon = (j) => ({ double: '×2', skip: ICON.ban, peek: ICON.eye, fifty: '50', shield: ICON.shield, swap: ICON.swap })[j] || '';

/** Deine Joker auf dem Board. Joker-Runde: nur zum Ansehen. Board-Modus: hier einsetzen (gilt für die nächste Frage). */
function duelJokerNote(st, uid) {
  const n = Q.duelsLeft(st, uid);
  return n ? `<p class="duel-note">${ICON.duel}<span>Du hast ${n === 1 ? 'einen Duell-Joker' : `${n} Duell-Joker`}. Einsetzen kannst du ihn am Spielende: Fordere jemanden heraus und setz Punkte.</span></p>` : '';
}

function jokerBarHTML(api, room, st) {
  const me = api.uid;
  if (!Q.list(st.order).includes(me) || st.phase !== 'board') return '';
  return jokerBarInner(api, room, st) + duelJokerNote(st, me);
}

function jokerBarInner(api, room, st) {
  const me = api.uid;
  const left = Q.jokersLeft(st, me);
  const set = (st.jokers && st.jokers.set) || {};
  const types = Q.jokerTypesFor(st).filter((j) => (set[j] || 0) > 0 || left[j] > 0);
  const armed = st.jarm;
  if (Q.jokerModeOf(st) !== 'board') {
    if (!types.length) return '';
    return `<section class="jk-panel passive"><p class="jk-panel-title">Deine Joker <span class="muted small">– einsetzen in der Joker-Runde</span></p><div class="joker-bar" role="group" aria-label="Deine Joker">${types
      .map((j) => {
        const n = left[j];
        return `<button class="joker${n ? '' : ' empty'}" data-action="quiz:joker" data-type="${j}"
          aria-label="${esc(Q.JOKERS[j].name)}: noch ${n}. Was er macht"><span class="jk-ico">${jokerIcon(j)}</span><span class="jk-name">${esc(Q.JOKERS[j].name)}</span><span class="jk-n">${n}</span></button>`;
      })
      .join('')}</div></section>`;
  }
  if (!types.length && !armed) return '';
  // Board-Modus
  let body;
  if (armed) {
    const mine = armed.uid === me;
    body = `<div class="jk-armed"><span class="jk-ico">${jokerIcon(armed.type)}</span><p>${esc(jokerLine(api, room, { ...armed, armed: true }))}</p>
      ${mine ? '<button class="btn ghost" data-action="quiz:bcancel">Zurücknehmen</button>' : ''}</div>
      ${mine ? '' : '<p class="muted small">Für die nächste Frage ist schon ein Joker eingesetzt.</p>'}`;
  } else if (P.bpending) {
    body = '<p class="muted">Dein Joker wird eingesetzt …</p>';
  } else {
    const why = (j) => (left[j] > 0 ? Q.armBlocked(st, me, j) : 'Keiner mehr übrig.');
    const ok = types.filter((j) => !why(j));
    const off = types.filter((j) => why(j));
    const sel = P.bsel && ok.includes(P.bsel.type) ? P.bsel : null;
    const buttons = ok
      .map((j) => `<button class="joker ready${sel && sel.type === j ? ' on' : ''}" data-action="quiz:bsel" data-type="${j}" aria-pressed="${!!(sel && sel.type === j)}"><span class="jk-ico">${jokerIcon(j)}</span><span class="jk-name">${esc(Q.JOKERS[j].name)}</span><span class="jk-n">${left[j]}</span></button>`)
      .join('');
    let detail = '';
    if (sel) {
      const targets =
        sel.type === 'skip'
          ? `<div class="chips">${Q.list(st.order)
              .filter((u) => u !== me)
              .map((u) => `<button class="chip toggle-chip" type="button" data-action="quiz:btarget" data-uid="${esc(u)}" aria-pressed="${sel.target === u}"><span class="swatch ${colorOf(api, room, u)}"></span>${esc(pname(api, room, u))}</button>`)
              .join('')}</div>`
          : '';
      const ready = !Q.armBlocked(st, me, sel.type, sel.type === 'skip' ? sel.target || '' : null);
      detail = `<div class="jk-detail"><p>${esc(Q.JOKERS[sel.type].help)}</p>${sel.type === 'skip' ? '<span class="field-label">Wer soll aussetzen?</span>' : ''}${targets}
        <div class="row-wrap"><button class="btn primary" data-action="quiz:barm" ${ready ? '' : 'disabled'}>Für die nächste Frage einsetzen</button><button class="btn ghost" data-action="quiz:bsel" data-type="${sel.type}">Abbrechen</button></div></div>`;
    }
    body = `${ok.length ? `<div class="joker-bar" role="group" aria-label="Deine Joker">${buttons}</div>` : '<p class="muted small">Gerade kannst du keinen Joker einsetzen.</p>'}${detail}
      ${off.length ? `<p class="muted small jk-off">Gerade nicht verfügbar: ${off.map((j) => `${esc(Q.JOKERS[j].name)} (${esc(why(j))})`).join(', ')}</p>` : ''}`;
  }
  return `<section class="jk-panel" aria-label="Deine Joker"><p class="jk-panel-title">Deine Joker <span class="muted small">– gelten für die nächste Frage, pro Frage einer</span></p>${body}</section>`;
}

function jokerLine(api, room, e) {
  const me = e.uid === api.uid;
  const who = me ? 'Du' : pname(api, room, e.uid);
  const tgt = e.target === api.uid ? 'dich' : e.target ? pname(api, room, e.target) : 'jemanden';
  const name = Q.isJoker(e.type) ? Q.JOKERS[e.type].name : 'Joker';
  if (e.back === 'host') return me ? `Du bekommst deinen Joker ${name} zurück.` : `${who} bekommt den Joker ${name} zurück.`;
  if (e.back === 'unused') return me ? `Dein Joker ${name} kam nicht zum Einsatz – du bekommst ihn zurück.` : `${who} bekommt den Joker ${name} zurück – er kam nicht zum Einsatz.`;
  if (e.back) return me ? `Dein Joker ${name} passt nicht zu dieser Frage – du bekommst ihn zurück.` : `Der Joker ${name} von ${who} passt nicht zu dieser Frage – zurückgegeben.`;
  if (e.cancel) return me ? `Du nimmst deinen Joker ${name} zurück.` : `${who} nimmt den Joker ${name} zurück.`;
  const frage = e.armed ? 'die nächste Frage' : 'diese Frage';
  const bei = e.armed ? 'bei der nächsten Frage' : 'bei dieser Frage';
  if (e.by === 'host') {
    const h = room ? hostName(api, room) : 'Der Host';
    return `${h} setzt ${name} für ${me ? 'dich' : who} ein${e.type === 'skip' ? ` (${tgt} setzt aus)` : ''}${e.armed ? ' – gilt für die nächste Frage' : ''}.`;
  }
  switch (e.type) {
    case 'double':
      return me ? `Du spielst ${frage} doppelt.` : `${who} spielt ${frage} doppelt.`;
    case 'skip':
      return `${who} lässt ${tgt} ${bei} aussetzen.`;
    case 'peek':
      return me ? `Du spickst ${bei}.` : `${who} spickt ${bei}.`;
    case 'fifty':
      return me ? `Du nimmst 50:50${e.armed ? ' für die nächste Frage' : ''}.` : `${who} nimmt 50:50${e.armed ? ' für die nächste Frage' : ''}.`;
    case 'shield':
      return me ? `Du hebst den Schutzschild${e.armed ? ' für die nächste Frage' : ''}.` : `${who} hebt den Schutzschild${e.armed ? ' für die nächste Frage' : ''}.`;
    case 'swap':
      return me ? 'Du tauschst das Feld – wähl ein anderes.' : `${who} tauscht das Feld.`;
    default:
      return '';
  }
}

const JLOG_MS = 6000;
function jlogHTML(api, room, st) {
  const last = Q.list(st.jlog).slice(-1)[0];
  if (!last || api.b.now() - last.at > JLOG_MS) return '';
  return `<div class="joker-news" role="status"><span class="jk-ico">${jokerIcon(last.type)}</span><p>${esc(jokerLine(api, room, last))}</p></div>`;
}

const JOKER_WHEN = 'Einsetzen kannst du Joker in der Joker-Runde: Sobald ein Feld gewählt ist und bevor die Frage aufgeht, siehst du deine Joker zur Auswahl. Pro Frage geht nur einer – wer zuerst einsetzt, bekommt ihn.';

function openJokerSheet(api, type) {
  const room = roomOf(api);
  const st = room && room.st;
  const j = Q.JOKERS[type];
  if (!st || !j) return;
  const n = Q.jokersLeft(st, api.uid)[type];
  openSheet({
    title: j.name,
    body: `<p class="lead">${esc(j.help)}</p><p class="muted">Du hast noch ${n}.</p>
      <div class="notice"><p>${esc(JOKER_WHEN)}</p></div>
      <div class="sheet-actions"><button class="btn primary" data-sa="close">Verstanden</button></div>`,
  });
}

/** Auswahl in der Joker-Runde: Karten antippen, einsetzen oder ohne Joker weiter. */
function jokerRoundHTML(api, room, st) {
  const q = st.q;
  const me = api.uid;
  const round = roundOf(q);
  const head = `<p class="stage-title">Joker-Runde <span class="jr-time">noch <span class="countdown" data-until="${q.jokerUntil}"></span> s</span></p>`;
  const tile = `<strong>${esc(q.cat)} für ${q.value}</strong>`;
  if (q.joker) {
    const j = q.joker;
    return `<div class="stage-box jr-done"><p class="stage-title"><span class="jk-ico">${jokerIcon(j.type)}</span>${esc(jokerLine(api, room, j))}</p>
      <p class="muted small">${j.uid === me ? 'Dein Joker gilt für diese Frage.' : 'Für diese Frage ist schon ein Joker eingesetzt.'} Gleich geht die Frage auf.</p></div>`;
  }
  if (!Q.list(st.order).includes(me)) return `<div class="stage-box">${head}<p class="muted small">Die anderen können jetzt einen Joker einsetzen.</p></div>`;
  if (P.jpassed[round] || (q.jpass && q.jpass[me])) return `<div class="stage-box">${head}<p class="muted">Du spielst diese Frage ohne Joker. Gleich geht sie auf.</p></div>`;
  if (P.jusing === round) return `<div class="stage-box">${head}<p class="muted">Dein Joker wird eingesetzt …</p></div>`;
  const left = Q.jokersLeft(st, me);
  const set = (st.jokers && st.jokers.set) || {};
  const types = Q.JOKER_IDS.filter((j) => left[j] > 0 || (set[j] || 0) > 0);
  if (!Q.usableJokers(st, me).length) {
    const why = Q.JOKER_IDS.some((j) => left[j] > 0) ? 'Deine Joker passen nicht zu dieser Frage.' : 'Du hast keine Joker mehr.';
    return `<div class="stage-box">${head}<p class="muted">${why} Gleich geht die Frage auf.</p></div>`;
  }
  const sel = P.jsel && P.jsel.round === round ? P.jsel : null;
  const why = (j) => (left[j] > 0 ? Q.jokerBlocked(st, me, j) : 'Keiner mehr übrig.');
  const cards = types
    .filter((j) => !why(j))
    .map((j) => {
      const on = sel && sel.type === j;
      return `<li><button class="jr-card${on ? ' on' : ''}" data-action="quiz:jsel" data-type="${j}" aria-pressed="${!!on}">
        <span class="jk-ico">${jokerIcon(j)}</span><span class="jr-name">${esc(Q.JOKERS[j].name)}</span><span class="jr-n">${left[j]}×</span>
        <span class="jr-help">${esc(Q.JOKERS[j].help)}</span></button></li>`;
    })
    .join('');
  const off = types.filter((j) => why(j));
  const offHTML = off.length
    ? `<details class="jr-off"><summary>Passen hier nicht: ${off.map((j) => esc(Q.JOKERS[j].name)).join(', ')}</summary>
        <ul>${off.map((j) => `<li data-off="${j}"><strong>${esc(Q.JOKERS[j].name)}</strong> – ${esc(why(j))}</li>`).join('')}</ul></details>`
    : '';
  let targets = '';
  if (sel && sel.type === 'skip') {
    targets = `<div class="stack-tight"><span class="field-label">Wer soll aussetzen?</span><div class="chips">${Q.list(st.order)
      .filter((u) => u !== me)
      .map((u) => {
        const blocked = Q.jokerBlocked(st, me, 'skip', u);
        const on = sel.target === u;
        return `<button class="chip toggle-chip" type="button" data-action="quiz:jtarget" data-uid="${esc(u)}" aria-pressed="${on}" ${blocked ? `disabled title="${esc(blocked)}"` : ''}><span class="swatch ${colorOf(api, room, u)}"></span>${esc(pname(api, room, u))}</button>`;
      })
      .join('')}</div></div>`;
  }
  const ready = !!sel && !Q.jokerBlocked(st, me, sel.type, sel.type === 'skip' ? sel.target || '' : null);
  return `<div class="stage-box mine jr">${head}
    <p class="jr-lead">${tile}: Willst du einen Joker einsetzen? Pro Frage geht nur einer – wer zuerst einsetzt, bekommt ihn.</p>
    <ul class="jr-grid" aria-label="Deine Joker">${cards}</ul>${targets}${offHTML}
    <div class="row-wrap"><button class="btn primary" data-action="quiz:juse" ${ready ? '' : 'disabled'}>${sel ? `${esc(Q.JOKERS[sel.type].name)} einsetzen` : 'Joker einsetzen'}</button>
      <button class="btn ghost" data-action="quiz:jpass">Ohne Joker weiter</button></div></div>`;
}

function sendJoker(api) {
  const room = roomOf(api);
  const q = room && room.st && room.st.q;
  const sel = P.jsel;
  if (!q || q.stage !== 'joker' || !sel || sel.round !== roundOf(q)) return;
  const id = makeId();
  P.jokerSent = id;
  P.jusing = sel.round;
  api.b.sendInput(api.roomId, 'joker', { id, type: sel.type, target: sel.target || null, key: q.key }).catch(() => {
    P.jusing = null;
    toast('Der Joker konnte nicht gesendet werden.');
    api.render();
  });
  api.renderNow();
}

function passJokerRound(api) {
  const room = roomOf(api);
  const q = room && room.st && room.st.q;
  if (!q || q.stage !== 'joker') return;
  P.jpassed[roundOf(q)] = true;
  api.b.sendInput(api.roomId, 'joker', { id: makeId(), pass: true, key: q.key }).catch(() => {});
  api.renderNow();
}

function jokerSetHTML(st) {
  const set = (st.jokers && st.jokers.set) || {};
  const mode = Q.jokerModeOf(st);
  const seg = (m) =>
    `<button class="seg${mode === m ? ' on' : ''}" data-action="quiz:jmode" data-mode="${m}" aria-pressed="${mode === m}">${esc(Q.JOKER_MODES[m].name)}</button>`;
  return `<div class="stack-tight"><span class="field-label">Wann Joker eingesetzt werden</span>
      <div class="segmented">${seg('round')}${seg('board')}</div><p class="hint">${esc(Q.JOKER_MODES[mode].help)} Pro Frage geht nur ein Joker – wer zuerst kommt.</p></div>
    <ul class="joker-set">${Q.JOKER_IDS.map((j) => {
      const off = !Q.jokerTypesFor(st).includes(j);
      return `<li class="${off ? 'off' : ''}"><span class="jk-ico">${jokerIcon(j)}</span><div class="jk-text"><strong>${esc(Q.JOKERS[j].name)}</strong><span class="muted small">${esc(off ? 'Gibt es nur mit Joker-Runde.' : Q.JOKERS[j].help)}</span></div>
      <div class="stepper"><button class="icon-btn small" data-action="quiz:jset" data-type="${j}" data-d="-1" ${set[j] > 0 ? '' : 'disabled'} aria-label="${esc(Q.JOKERS[j].name)}: einen weniger">${ICON.minus}</button>
        <output>${set[j] || 0}</output>
        <button class="icon-btn small" data-action="quiz:jset" data-type="${j}" data-d="1" ${(set[j] || 0) >= 3 || off ? 'disabled' : ''} aria-label="${esc(Q.JOKERS[j].name)}: einen mehr">${ICON.plus}</button></div></li>`;
    }).join('')}</ul>`;
}

function jokerSummary(st) {
  const set = (st.jokers && st.jokers.set) || {};
  const parts = Q.JOKER_IDS.filter((j) => set[j] > 0).map((j) => `${set[j]}× ${Q.JOKERS[j].name}`);
  return parts.length ? `Joker für jede Person: ${parts.join(', ')}` : '';
}

function mediaProgressHTML() {
  const m = H.media;
  if (!m || !m.total) return '';
  const miss = (m.missing || []).length;
  if (miss && !m.busy) {
    return `<div class="notice warn"><p>${miss === 1 ? 'Eine Mediendatei fehlt' : `${miss} Mediendateien fehlen`} auf diesem Gerät (vielleicht wurde der Browser-Speicher geleert). Diese Fragen gehen ohne Bild, Video oder Ton auf. Importier das Quiz neu aus deiner Sicherung, um sie zurückzuholen.</p></div>`;
  }
  const text = m.busy ? `Bilder, Videos und Töne für die anderen vorbereiten: ${m.ready} von ${m.total} …` : `Alle ${m.total} Mediendateien sind für die anderen bereit.`;
  return `<div class="notice${m.error ? ' warn' : ''}"><p>${esc(text)}${m.error ? ` ${esc(m.error)}` : ''}</p></div>`;
}

// ---------- Bildschirme: Host ----------

/**
 * Was eine Person bei der laufenden Frage gerade tut – steht beim Host direkt in der Liste.
 * → { tag, cls: 'ok' | 'live' | 'done' | 'wait' | 'out', act: 'allow' | 'block' | 'return' | null } oder null
 */
function liveStatus(api, st, uid, pressed) {
  const q = st.phase === 'question' ? st.q : null;
  if (!q) return null;
  const out = Q.sitsOut(st, uid);
  if (q.stage === 'all') {
    if (out) return { tag: 'setzt aus', cls: 'out' };
    if ((q.given || {})[uid]) return { tag: 'abgegeben', cls: 'done' };
    return { tag: api.isOnline(uid) ? 'überlegt …' : 'offline', cls: 'wait' };
  }
  const tried = (q.tried || {})[uid];
  const blocked = (q.blocked || {})[uid];
  if (q.stage === 'buzz' && q.buzz) {
    if (pressed.has(uid)) return { tag: `gedrückt ${fmtSeconds(pressed.get(uid))}`, cls: 'live' };
    if (out) return { tag: 'setzt aus', cls: 'out' };
    if (blocked) return { tag: 'gesperrt', cls: 'out', act: 'allow' };
    if (tried) return { tag: 'hat geantwortet', cls: 'out', act: 'allow' };
    if (!api.isOnline(uid)) return { tag: 'offline', cls: 'wait', act: 'block' };
    return { tag: 'kann buzzern', cls: 'ok', act: 'block' };
  }
  if (q.stage === 'relay' && q.relay) {
    if (uid === q.relay.presser) return { tag: 'hat gebuzzert, wählt aus', cls: 'live', act: 'return' };
  }
  if (q.stage === 'answer' && uid === q.answering) return { tag: 'antwortet', cls: 'live', act: q.buzz ? 'return' : null };
  if ((q.stage === 'answer' || q.stage === 'relay') && q.buzz) {
    if (q.relay && uid === q.relay.presser) return { tag: 'hat gebuzzert', cls: 'live' };
    if (out) return { tag: 'setzt aus', cls: 'out' };
    if (blocked) return { tag: 'gesperrt', cls: 'out', act: 'allow' };
    if (tried) return { tag: 'hat geantwortet', cls: 'out', act: 'allow' };
    return { tag: 'wartet', cls: 'wait' };
  }
  return null;
}

function liveActHTML(act, uid, name) {
  const n = esc(name);
  const u = esc(uid);
  if (act === 'allow') return `<button class="hp-act" data-action="quiz:buzz-allow" data-uid="${u}" data-on="1" aria-label="Buzzer für ${n} wieder freigeben">Freigeben</button>`;
  if (act === 'block') return `<button class="hp-act" data-action="quiz:buzz-allow" data-uid="${u}" data-on="0" aria-label="Buzzer für ${n} sperren">Sperren</button>`;
  if (act === 'return') return `<button class="hp-act strong" data-action="quiz:buzz-return" data-uid="${u}" aria-label="Buzzer an ${n} zurückgeben – zählt nicht als Antwort" title="Zählt nicht als Antwort – der Buzzer geht für alle wieder auf">Buzzer zurückgeben</button>`;
  return '';
}

/** Fair-Play: was das Gerät einer Person gemeldet hat (nur zur laufenden Frage; Bildschirme immer). */
function fairOf(st, uid) {
  if (!fairRules(st).watch) return null;
  const f = H.inputs[uid] && H.inputs[uid].fair;
  if (!f || typeof f !== 'object') return null;
  const q = st.phase === 'question' && st.q;
  return { now: !!(q && f.key === q.key), away: Number(f.away) || 0, n: Number(f.n) || 0, copy: Number(f.copy) || 0, out: !!f.out, multi: !!f.multi };
}

function fairTagsHTML(st, uid) {
  const f = fairOf(st, uid);
  if (!f) return '';
  const tags = [];
  if (f.now && f.out) tags.push('<span class="fair-tag live" title="Gerade in einem anderen Fenster oder Tab">gerade weg</span>');
  if (f.now && f.away > 0) tags.push(`<span class="fair-tag" title="So lange war das Quiz-Fenster bei dieser Frage nicht aktiv">${fairAwayText(f.away, f.n)}</span>`);
  if (f.now && f.copy > 0) tags.push(`<span class="fair-tag" title="Hat versucht, den Fragetext zu kopieren">kopiert${f.copy > 1 ? ` (${f.copy}×)` : ''}</span>`);
  if (f.multi) tags.push('<span class="fair-tag soft" title="Laut Browser sind mehrere Bildschirme angeschlossen (das melden nur Chrome und Edge)">mehrere Bildschirme</span>');
  return tags.length ? `<span class="hp-fair">${tags.join('')}</span>` : '';
}

/** Nach der Frage: wer war weg oder hat kopiert? */
function fairSummaryHTML(api, room, st) {
  const rows = Q.list(st.order)
    .map((uid) => {
      const f = fairOf(st, uid);
      if (!f || !f.now) return '';
      const parts = [];
      if (f.away > 0) parts.push(`war ${Math.max(1, Math.round(f.away / 1000))} s in einem anderen Fenster${f.n > 1 ? ` (${f.n}-mal)` : ''}`);
      if (f.copy > 0) parts.push('hat versucht, den Fragetext zu kopieren');
      return parts.length ? `<li><span class="swatch ${colorOf(api, room, uid)}"></span><span><strong>${esc(pname(api, room, uid))}</strong> ${parts.join(' und ')}</span></li>` : '';
    })
    .filter(Boolean);
  if (!rows.length) return '';
  return `<div class="fair-note"><p class="fair-title">${ICON.eye} Fair-Play bei dieser Frage</p><ul>${rows.join('')}</ul>
    <p class="muted small">Ein anderes Fenster kann auch Discord sein – was dort passiert ist, sieht die App nicht.</p></div>`;
}

/** Gedrückt in der laufenden Buzzer-Runde (nur der Host sieht die Ankünfte) */
function pressedNow(st) {
  const q = st.phase === 'question' && st.q;
  if (!q || q.stage !== 'buzz' || !q.buzz) return new Map();
  const round = `${q.key}:${q.buzz.id}`;
  return new Map([...H.arrivals.values()].filter((a) => a.round === round).map((a) => [a.uid, a.reaction]));
}

function playerRowsHost(api, room, st) {
  const order = Q.list(st.order);
  if (!order.length) return '<li class="empty-note">Noch niemand da. Deine Freunde sehen den Raum auf ihrer Startseite.</li>';
  const pressed = pressedNow(st);
  const started = st.phase !== 'lobby';
  // Eigenes Kamerabild der Moderation (nur wenn an) – damit du siehst, was die anderen sehen
  const me = camSlot(api.uid);
  const self = me ? `<li class="hp self has-cam"><div class="host-player as-self"><span class="hp-ava with-cam">${me}</span><span class="hp-who"><span class="hp-name">Du</span><span class="hp-status">moderierst – alle sehen dein Bild</span></span></div></li>` : '';
  return self + order
    .map((uid, i) => {
      const turn = uid === st.turn && started;
      const name = pname(api, room, uid);
      const score = (st.scores || {})[uid] || 0;
      const rtt = api.rttOf(uid);
      const status = api.isOnline(uid) ? `<span class="dot on"></span>${rtt != null ? `${rtt} ms` : 'online'}` : '<span class="dot"></span>offline';
      const live = liveStatus(api, st, uid, pressed);
      const cam = camSlot(uid);
      const ava = cam ? `<span class="hp-ava with-cam">${cam}<span class="hp-num">${i + 1}</span></span>` : `<span class="hp-ava"><span class="hp-num">${i + 1}</span><span class="swatch ${colorOf(api, room, uid)}"></span></span>`;
      const jl = started ? Object.values(Q.jokersLeft(st, uid)).reduce((a, b) => a + b, 0) : 0;
      const jk = started
        ? `<button class="hp-jk${jl ? '' : ' none'}" data-action="quiz:jokers" data-uid="${esc(uid)}" aria-label="Joker von ${esc(name)}: ${jl} – geben oder abziehen" title="Joker geben oder abziehen">${ICON.card}<b>${jl}</b></button>`
        : '';
      const liveRow = live ? `<div class="hp-live"><span class="bz-tag ${live.cls}">${esc(live.tag)}</span>${live.act ? liveActHTML(live.act, uid, name) : ''}</div>` : '';
      return `<li class="hp${turn ? ' turn' : ''}${live ? ` live-${live.cls}` : ''}${cam ? ' has-cam' : ''}${api.isOnline(uid) ? '' : ' offline'}" data-uid="${esc(uid)}">
        <button class="host-player" data-action="quiz:player" data-uid="${esc(uid)}" title="Punkte, Joker, Reihenfolge und mehr">
          ${ava}<span class="hp-who"><span class="hp-name">${esc(name)}${teamTag(st, uid)}${turn ? ' <span class="tag">dran</span>' : ''}${fxTags(st, uid)}</span>
          <span class="hp-status">${status}</span>${fairTagsHTML(st, uid)}</span><span class="hp-score" data-score="${score}">${score}</span></button>${jk}${liveRow}</li>`;
    })
    .join('');
}

/** Joker einer Person geben oder abziehen – jederzeit nach dem Start, auch während einer Frage. */
function openJokerGiveSheet(api, uid) {
  const room = roomOf(api);
  if (!room || !isHost(api, room)) return;
  const name = pname(api, room, uid);
  const st0 = cur(api);
  if (st0.phase === 'lobby') return toast('Joker verteilst du vor dem Start in den Regeln. Nach dem Start geht es hier pro Person.');
  openSheet({
    title: `Joker von ${name}`,
    body: `<p class="muted small">Plus und Minus ändern, wie viele Joker ${esc(name)} noch hat – das geht jederzeit, auch mitten in einer Frage.</p>
      <ul class="joker-set compact" data-jgive>${jokerGiveRows(api, room, st0, uid)}</ul>`,
    onAction(action, btn, sh) {
      const refresh = (pickSkip = false) => {
        const list = sh.el.querySelector('[data-jgive]');
        if (list) list.innerHTML = jokerGiveRows(api, room, cur(api), uid, pickSkip);
      };
      if (jokerSheetAction(api, uid, action, btn, sh, refresh)) return;
    },
  });
}

/** Gemeinsame Joker-Knöpfe (Personen-Fenster und Joker-Fenster). true = erledigt. */
function jokerSheetAction(api, uid, action, btn, sh, refresh) {
  if (action === 'jgive') {
    mutate(api, (s) => Q.giveJoker(s, uid, btn.dataset.type, Number(btn.dataset.d)));
    refresh();
    return true;
  }
  if (action === 'dgive') {
    mutate(api, (s) => Q.giveDuel(s, uid, Number(btn.dataset.d)));
    refresh();
    return true;
  }
  if (action === 'juse') {
    if (btn.dataset.type === 'skip') {
      refresh(true);
      return true;
    }
    mutate(api, (s) => Q.hostSetJoker(s, uid, btn.dataset.type, null, { now: api.b.now() }));
    sh.close();
    return true;
  }
  if (action === 'jskip') {
    mutate(api, (s) => Q.hostSetJoker(s, uid, 'skip', btn.dataset.target, { now: api.b.now() }));
    sh.close();
    return true;
  }
  return false;
}

function hostNotice(api) {
  if (LOCK.blocked === api.roomId) {
    return '<div class="notice warn"><p>Du moderierst diesen Raum schon in einem anderen Fenster. Mach dort weiter. Schließt du das andere Fenster, übernimmt dieses hier nach ein paar Sekunden.</p></div>';
  }
  if (H.roomId === api.roomId && !H.quiz) {
    return '<div class="notice warn"><p>Das Quiz zu diesem Raum liegt nicht auf diesem Gerät. Öffne den Raum dort, wo du das Quiz gespeichert hast.</p></div>';
  }
  return '';
}

function rulesHTML(st) {
  const r = { ...Q.DEFAULT_RULES, ...(st.rules || {}) };
  const seg = (rule, value, label) =>
    `<button class="seg${r[rule] === value ? ' on' : ''}" data-action="quiz:rule" data-rule="${rule}" data-value="${value}" aria-pressed="${r[rule] === value}">${label}</button>`;
  const sw = (rule, label) =>
    `<div class="toggle"><span>${label}</span><button class="switch" role="switch" aria-checked="${!!r[rule]}" data-action="quiz:rule" data-rule="${rule}" data-value="${!r[rule]}" aria-label="${label}"></button></div>`;
  const aw = (value, label) =>
    `<button class="seg${(st.afterWrong || 'buzzer') === value ? ' on' : ''}" data-action="quiz:after-wrong" data-value="${value}" aria-pressed="${(st.afterWrong || 'buzzer') === value}">${label}</button>`;
  return `<div class="stack-tight"><span class="field-label">Nach falscher Antwort (Reihum-Fragen)</span>
      <div class="segmented">${aw('buzzer', 'Buzzer für alle')}${aw('next', 'Nächste Person')}${aw('none', 'Frage ist weg')}</div></div>
    <div class="stack-tight"><span class="field-label">Falsche Antwort kostet Punkte</span>
      <div class="segmented">${seg('penalty', 'none', 'Nein')}${seg('penalty', 'half', 'Hälfte')}${seg('penalty', 'full', 'Voller Wert')}</div></div>
    ${sw('negative', 'Minuspunkte erlaubt')}
    ${sw('stealHalf', 'Wegschnappen bringt nur die Hälfte')}
    ${sw('winnerPicks', 'Wer richtig antwortet, wählt die nächste Frage')}
    ${sw('earlyLock', 'Frühstarter am Buzzer kurz sperren')}
    <div class="stack-tight"><span class="field-label">Antwortzeit</span>
      <div class="segmented">${[0, 10, 20, 30].map((s) => seg('answerTime', s, s ? `${s} s` : 'Aus')).join('')}</div></div>
    <div class="stack-tight"><span class="field-label">Wer öffnet die Fragen?</span>
      <div class="segmented">${seg('pickBy', 'host', 'Nur ich')}${seg('pickBy', 'turn', 'Wer dran ist')}</div></div>
    <div class="stack-tight"><span class="field-label">Erklärung einer Kategorie (falls im Editor geschrieben)</span>
      <div class="segmented">${seg('intros', 'first', 'Vor der ersten Frage')}${seg('intros', 'always', 'Vor jeder Frage')}${seg('intros', 'off', 'Nie')}</div></div>
    ${sw('estPenalty', 'Schätzfragen können Minuspunkte geben (dann dürfen alle auch passen)')}
    ${sw('timeUpAuto', 'Zeit um: Frage sofort beenden (sonst entscheidest du)')}
    ${quizUsesTeams(H.quiz) || Q.teamsOf(st).fixed ? sw('teamSplit', 'Team-Fragen: Punkte im Team teilen (sonst bekommt jedes Mitglied die vollen Punkte)') : ''}
    <div class="stack-tight"><span class="field-label">Endspurt – die letzten Fragen jedes Boards zählen mehr</span>
      <div class="segmented">${[0, 2, 3, 5, 10].map((n) => seg('finalN', n, n ? `letzte ${n}` : 'Aus')).join('')}</div>
      ${
        r.finalN > 0
          ? `<div class="segmented">${seg('finalKind', 'mult', 'mal')}${seg('finalKind', 'plus', 'plus Punkte')}</div>
        <div class="segmented">${(r.finalKind === 'plus' ? [50, 100, 200, 300] : [1.5, 2, 3])
          .map((v) => seg('finalAmount', v, r.finalKind === 'plus' ? `+${v}` : `×${String(v).replace('.', ',')}`))
          .join('')}</div>`
          : ''
      }</div>
    <div class="stack-tight"><span class="field-label">Fair-Play während einer Frage</span>
      ${sw('fairWatch', 'Anzeigen, wer das Quiz-Fenster verlässt oder den Fragetext kopiert')}
      ${sw('fairBlur', 'Frage verschwimmt, solange jemand in einem anderen Fenster ist')}
      ${sw('fairCopy', 'Fragen nicht markier- und kopierbar, kein Rechtsklick (z. B. Google Lens)')}
      <p class="hint">Die App sieht nur, dass jemand das Fenster verlassen hat – nicht, was dort passiert. Ein Klick in Discord zählt auch.</p></div>
    <div class="stack-tight"><span class="field-label">Königin/König der Kategorie – Bonus am Spielende</span>
      <div class="segmented">${[0, 100, 200, 300, 500].map((v) => seg('kingBonus', v, v ? `+${v}` : 'Aus')).join('')}</div>
      <p class="hint">Wer in einer fertig gespielten Kategorie allein die meisten Fragen richtig hat.</p></div>`;
}

/** Host: Teams bilden, umbauen, fest machen. */
function teamsPanelHTML(api, room, st) {
  const t = Q.teamsOf(st);
  const tsw = (action, on, label) => `<div class="toggle"><span>${label}</span><button class="switch" role="switch" aria-checked="${on}" data-action="${action}" data-value="${!on}" aria-label="${esc(label)}"></button></div>`;
  const list = t.list.length
    ? `<ol class="team-list">${t.list
        .map((team, i) => {
          const sum = team.members.reduce((a, u) => a + ((st.scores || {})[u] || 0), 0);
          return `<li class="team-box"><div class="team-head"><span class="team-tag t${(i % 6) + 1}">${i + 1}</span><strong>Team ${i + 1}</strong>${t.fixed ? `<span class="team-sum">${sum}</span>` : ''}</div>
          <div class="chips">${team.members
            .map((u) => `<button class="chip" data-action="quiz:team-member" data-uid="${esc(u)}"><span class="swatch ${colorOf(api, room, u)}"></span>${esc(pname(api, room, u))}</button>`)
            .join('')}</div></li>`;
        })
        .join('')}</ol>`
    : '<p class="muted small">Noch keine Teams. Kommt eine Team-Frage, lost die App sie aus – oder du losst jetzt.</p>';
  return `${list}
    <div class="row-wrap"><button class="btn secondary" data-action="quiz:team-roll">${ICON.dice} ${t.list.length ? 'Neu auslosen' : 'Teams auslosen'}</button>
      <div class="stepper" aria-label="Personen pro Team"><button class="icon-btn small" data-action="quiz:team-size" data-d="-1" aria-label="Kleinere Teams">${ICON.minus}</button>
        <output>${t.size}er</output><button class="icon-btn small" data-action="quiz:team-size" data-d="1" aria-label="Größere Teams">${ICON.plus}</button></div></div>
    ${tsw('quiz:team-keep', t.keep, 'Teams behalten (aus: bei jeder Team-Frage neu auslosen)')}
    ${tsw('quiz:team-fixed', t.fixed, 'Feste Teams: Alle Punkte zählen fürs Team')}
    <p class="hint">${
      t.fixed
        ? 'Feste Teams: Was ein Mitglied holt, wird im Team aufgeteilt – der Teamstand ist die Summe. Beim Auflösen entscheidest du, wie die Punkte verteilt werden.'
        : 'Tipp auf eine Person, um sie in ein anderes Team zu schieben – auch während einer Frage.'
    }</p>
    ${t.list.length && !t.fixed ? '<div class="row-wrap"><button class="btn ghost" data-action="quiz:team-clear">Teams auflösen</button></div>' : ''}`;
}

screens['quiz:hostLobby'] = {
  key: (api) => api.roomId,
  mount(el, api) {
    const room = roomOf(api);
    el.innerHTML = `${api.topbar({ tape: room.title || NAME })}<main class="screen">
      <div class="stack-tight"><h1>Dein Raum ist offen</h1>
        <p class="muted">Deine Freunde sehen ihn auf der Startseite unter ${NAME} und können beitreten. Du moderierst, und die Lösungen siehst nur du.</p></div>
      <div data-slot="missing"></div>
      <section class="section"><div class="row space"><h2 class="section-title" data-slot="count"></h2>
        <button class="btn ghost" data-action="quiz:shuffle">Reihenfolge mischen</button></div>
        <ol class="host-players" data-slot="players"></ol></section>
      <section class="section panel"><h2 class="section-title">Regeln</h2><div class="stack" data-slot="rules"></div>
        <p class="hint">Alle Zusatzregeln sind aus, bis du sie einschaltest. Du kannst sie auch mitten im Spiel ändern.</p></section>
      <section class="section panel"><h2 class="section-title">Ton- und Videotest</h2><div data-slot="mtest-media"></div><div class="stack" data-slot="mtest"></div></section>
      <section class="section panel"><h2 class="section-title">Teams</h2><div class="stack" data-slot="teams"></div></section>
      <section class="section panel"><h2 class="section-title">Joker</h2><div data-slot="jokers"></div>
        <p class="hint">Die Zahl ist, wie viele jede Person bekommt – am Anfang alle 0. Im Spiel kannst du einzelnen Leuten Joker geben, nehmen, für sie einsetzen oder zurückgeben (auf die Person tippen).</p></section>
      <div data-slot="media"></div>
      <button class="btn primary big" data-action="quiz:start" data-slot="start">Spiel starten</button>
      <div class="row-wrap"><button class="btn ghost danger" data-action="quiz:close">Raum schließen</button></div></main>`;
  },
  update(el, api) {
    const room = roomOf(api);
    const st = stOf(api, room);
    const n = Q.list(st.order).length;
    setHTML(slot(el, 'missing'), hostNotice(api));
    slot(el, 'count').textContent = `Spielende (${n})`;
    setHTML(slot(el, 'players'), playerRowsHost(api, room, st));
    setHTML(slot(el, 'rules'), rulesHTML(st));
    setHTML(slot(el, 'jokers'), jokerSetHTML(st));
    const teamSec = slot(el, 'teams').closest('section');
    teamSec.hidden = !teamsShown(st);
    setHTML(slot(el, 'teams'), teamSec.hidden ? '' : teamsPanelHTML(api, room, st));
    setHTML(slot(el, 'mtest-media'), mediaTestMediaHTML(st));
    setHTML(slot(el, 'mtest'), mediaTestHostHTML(api, room, st));
    syncTestMedia(api, st);
    setHTML(slot(el, 'media'), mediaProgressHTML());
    slot(el, 'start').disabled = !n || !H.quiz;
  },
};

function timerCtl(st) {
  const q = st.q;
  if (q.deadline) {
    return `<span class="timer-ctl"><button class="btn ghost" data-action="quiz:timer" data-op="add" data-s="-10">−10 s</button><button class="btn ghost" data-action="quiz:timer" data-op="add" data-s="10">+10 s</button><button class="btn ghost" data-action="quiz:timer" data-op="stop">Timer aus</button></span>`;
  }
  const own = q.time || st.rules.answerTime || 0;
  const opts = [...new Set([10, 20, 30, own].filter((x) => x > 0))].sort((a, b) => a - b);
  return `<span class="timer-ctl"><span class="timer-label">${ICON.timer} Timer</span>${opts.map((x) => `<button class="btn ghost" data-action="quiz:timer" data-op="set" data-s="${x}">${x} s</button>`).join('')}</span>`;
}

/** Host: welcher Joker gerade gilt (oder für die nächste Frage eingesetzt ist) – mit Zurückgeben. */
function hostJokerNote(api, room, st) {
  const a = Q.activeJoker(st);
  if (!a || (st.phase === 'question' && st.q.stage === 'joker')) return '';
  const line = jokerLine(api, room, { ...a, armed: a.when === 'next' });
  return `<div class="jk-armed host"><span class="jk-ico">${jokerIcon(a.type)}</span><p>${esc(line)}</p>
    <button class="btn ghost" data-action="quiz:jreturn">Joker zurückgeben</button></div>`;
}

function hostSolutionBox(st) {
  const question = questionOf(st);
  if (!question) return '<div class="notice warn"><p>Die Lösung ist auf diesem Gerät nicht gespeichert.</p></div>';
  const extra = [];
  if (question.type === 'text' && (question.accept || []).length) extra.push(`<small>Auch richtig: ${esc(question.accept.join(', '))}</small>`);
  if (question.type === 'estimate') {
    const q = st.q;
    const scoring = q && q.mode === 'all' && !q.team && q.est && !['range', 'tiers'].includes(q.est.scoring) ? q.est.scoring : null;
    const txt = { farthest: 'Die weiteste Schätzung verliert.', closest: 'Die nächste Schätzung gewinnt.', rank: 'Rangliste: je näher, desto mehr Punkte.' };
    if (!(q && q.est && q.est.scoring === 'tiers')) extra.push(`<small>${esc(scoring ? txt[scoring] : Q.tolText(question.tolerance, question.unit))}</small>`);
  }
  if (question.type === 'estimate' && question.scoring === 'tiers') extra.push(`<small>${esc(Q.tiersText(question.tiers, question.unit))}</small>`);
  const note = question.note ? `<p class="host-note"><span>Deine Notiz</span>${esc(question.note)}</p>` : '';
  const prize = question.prize && !(st.q && st.q.prize) ? `<p class="host-prize">${question.prize === 'duel' ? ICON.duel : ICON.gift}Versteckt: ${esc(Q.prizeName(question.prize))} – bekommt, wer richtig liegt</p>` : '';
  const sol = question.team === 'same' && !String(question.answer || '').trim() ? 'Keine feste Lösung – im Team muss alles gleich sein' : solutionText(question);
  return `<div class="host-solution"><span>Lösung (nur du)</span><strong>${esc(sol)}</strong>${extra.join('')}${note}${prize}</div>`;
}

/** Länge eines Mediums auf deinem Gerät (0 = noch unbekannt). */
function durOf(key) {
  const el = document.querySelector(`.qmedia[data-mkey="${CSS.escape(key)}"] [data-mel]`);
  if (!el) return 0;
  if (el.tagName === 'IFRAME') return Number(el.dataset.dur) || 0;
  return Number.isFinite(el.duration) && el.duration > 0 ? el.duration : 0;
}

const mmss = (sec) => {
  const s = Math.max(0, Math.floor(sec || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** Wo die Wiedergabe gerade steht (für deine Zeitleiste). */
function playInfo(api, q, which) {
  const m = which === 'sol' ? q.solMedia : q.media;
  const key = which === 'sol' ? `${q.key}-sol` : q.key;
  const play = which === 'sol' ? q.solPlay : q.play;
  const start = Number(m.start) || 0;
  const len = durOf(key);
  const cut = Number(m.end) || 0;
  const end = cut && len ? Math.min(cut, len) : cut || len || 0;
  let pos = Q.mediaPos(play, api.b.now(), start);
  if (end) pos = Math.min(pos, end);
  const ended = !!(end && play && play.state === 'play' && pos >= end - 0.05);
  return { play, start, end, pos, ended, playing: !!(play && play.state === 'play' && !ended) };
}

const toggleLabel = (i) => (i.playing ? `${ICON.pause} Pause` : `${ICON.play} ${!i.play ? 'Abspielen' : i.ended ? 'Nochmal' : 'Weiter'}`);

/** Deine Steuerung für Video oder Ton – bei allen läuft es gleichzeitig, nur du bedienst es. */
function mediaControlsHTML(api, st, which = 'media') {
  const q = st.q;
  const m = which === 'sol' ? q.solMedia : q.media;
  if (!m) return '';
  if (m.pending) return which === 'media' ? '<p class="muted small">Die Datei wird noch hochgeladen. Sie erscheint bei allen, sobald sie da ist.</p>' : '';
  const r = readyCount(api, st);
  if (m.kind === 'image' || m.kind === 'gallery') return which === 'media' ? `<p class="muted small">${m.kind === 'gallery' ? 'Bilder' : 'Bild'} geladen bei ${r.ready} von ${r.total}.</p>` : '';
  const w = `data-which="${which}"`;
  const note =
    which === 'media'
      ? `Bereit: ${r.ready} von ${r.total}${!q.play && m.autoplay ? '. Startet von selbst, sobald alle bereit sind.' : ''}`
      : 'Nur du steuerst – bei allen läuft es gleichzeitig.';
  // Das HTML hängt nur vom Zustand ab, nicht von der laufenden Zeit: So bleiben die Knöpfe beim
  // Neuzeichnen dieselben (sonst geht ein Klick genau in dem Moment verloren). Stelle, Länge und
  // Beschriftung zieht updateMediaControls() laufend nach.
  const playing = !!(q[which === 'sol' ? 'solPlay' : 'play'] && q[which === 'sol' ? 'solPlay' : 'play'].state === 'play');
  return `<div class="media-ctl" data-mctl="${which}">
    <div class="row-wrap">
      <button class="btn secondary" data-action="quiz:media" ${w} data-op="${playing ? 'pause' : 'play'}" data-mtoggle>${playing ? `${ICON.pause} Pause` : `${ICON.play} Abspielen`}</button>
      <button class="btn ghost" data-action="quiz:media" ${w} data-op="skip" data-d="-5" aria-label="5 Sekunden zurück">−5 s</button>
      <button class="btn ghost" data-action="quiz:media" ${w} data-op="skip" data-d="5" aria-label="5 Sekunden vor">+5 s</button>
      <button class="btn ghost" data-action="quiz:media" ${w} data-op="restart">${ICON.restart} Von vorn</button>
    </div>
    <div class="media-seek"><input type="range" data-mseek="${which}" min="0" max="1" step="0.1" value="0" aria-label="Stelle wählen" hidden>
      <span class="media-pos" data-mpos></span></div>
    <span class="muted small">${note}</span></div>`;
}

/** Zeitleiste des Hosts laufend nachziehen (Position, Länge, Knopf am Ende). */
function updateMediaControls() {
  const api = window.__quizHostApi;
  const room = api && roomOf(api);
  const st = room && stOf(api, room);
  const q = st && st.q;
  if (!q) return;
  document.querySelectorAll('[data-mctl]').forEach((box) => {
    const which = box.dataset.mctl;
    if (!(which === 'sol' ? q.solMedia : q.media)) return;
    const i = playInfo(api, q, which);
    const dragging = H.seekDrag && H.seekDrag.which === which && performance.now() < H.seekDrag.until;
    const range = box.querySelector('[data-mseek]');
    if (range) {
      range.hidden = !i.end;
      if (i.end) {
        range.min = String(i.start);
        range.max = String(i.end);
        if (!dragging) range.value = String(i.pos);
      }
    }
    const lab = box.querySelector('[data-mpos]');
    if (lab && !dragging) lab.textContent = `${mmss(i.pos)}${i.end ? ` / ${mmss(i.end)}` : ''}`;
    const btn = box.querySelector('[data-mtoggle]');
    const op = i.playing ? 'pause' : 'play';
    if (btn && (btn.dataset.op !== op || btn.dataset.label !== toggleLabel(i))) {
      btn.dataset.op = op;
      btn.dataset.label = toggleLabel(i);
      btn.innerHTML = toggleLabel(i);
    }
  });
}

if (typeof document !== 'undefined') {
  // Zeitleiste: Ziehen zeigt die Stelle, Loslassen springt für alle dorthin.
  document.addEventListener('input', (e) => {
    const r = e.target.closest && e.target.closest('[data-mseek]');
    if (!r) return;
    H.seekDrag = { which: r.dataset.mseek, until: performance.now() + 2000 };
    const lab = r.parentElement.querySelector('[data-mpos]');
    if (lab) lab.textContent = `${mmss(Number(r.value))} / ${mmss(Number(r.max))}`;
  });
  document.addEventListener('change', (e) => {
    const r = e.target.closest && e.target.closest('[data-mseek]');
    const api = window.__quizHostApi;
    if (!r || !api) return;
    const which = r.dataset.mseek === 'sol' ? 'sol' : 'media';
    const q = cur(api) && cur(api).q;
    if (!q) return;
    const dur = durOf(which === 'sol' ? `${q.key}-sol` : q.key);
    mutate(api, (s) => Q.setPlay(s, { state: 'seek', which, pos: Number(r.value), dur, now: api.b.now() }));
    H.seekDrag = { which, until: performance.now() + 600 };
  });
  setInterval(() => {
    if (window.__quizHostApi) updateMediaControls();
  }, 250);
}

/** Verlauf: jeder Schritt, neueste zuerst – mit „Hierhin zurück“. */
function timelineHTML() {
  const list = H.timeline.slice().reverse();
  if (!list.length) return '<p class="muted small">Noch keine Schritte.</p>';
  const time = (t) => new Date(t).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  return `<p class="muted small">Tipp auf einen Schritt, um das Spiel für alle auf genau diesen Stand zurückzusetzen – Punkte, Joker, Board, Frage. Der jetzige Stand bleibt im Verlauf, du kannst also auch wieder vorspringen.</p>
    <ol class="timeline">${list
      .map(
        (e, i) => `<li${i === 0 ? ' class="now"' : ''}><span class="tl-time">${time(e.at)}</span><span class="tl-label">${esc(e.label)}</span>${
          i === 0 ? '<span class="tl-now">jetzt</span>' : `<button class="btn ghost small" data-action="quiz:tl-restore" data-id="${e.id}">Hierhin zurück</button>`
        }</li>`
      )
      .join('')}</ol>`;
}

/** Erklärung einer Kategorie – für alle, bevor die Frage (und die Joker-Runde) kommt. */
function introHTML(api, room, st, { host = false } = {}) {
  const i = st.intro;
  const paras = String(i.text || '')
    .split(/\n{2,}/)
    .map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`)
    .join('');
  const sub = i.only ? 'So funktioniert diese Kategorie' : `Neue Kategorie – gleich kommt die Frage für ${i.value}`;
  const actions = host
    ? i.only
      ? '<div class="row-wrap"><button class="btn primary" data-action="quiz:intro-back">Schließen</button></div>'
      : `<div class="row-wrap"><button class="btn primary big" data-action="quiz:intro-go">Weiter zur Frage</button><button class="btn ghost" data-action="quiz:intro-back">Abbrechen – zurück zum Board</button></div>
        <p class="muted small">Die Joker-Runde kommt erst nach der Erklärung.</p>`
    : `<p class="muted small">${esc(hostName(api, room))} geht gleich weiter.</p>`;
  return `<section class="intro-card"><p class="intro-sub">${esc(sub)}</p><h2 class="intro-title">${esc(i.cat)}</h2><div class="intro-text">${paras}</div>${actions}</section>`;
}

/** Teams nur zeigen, wenn es im Quiz wirklich um Teams geht (oder sie fest sind). */
function teamsShown(st) {
  return Q.teamsOf(st).fixed || (st.q && !!st.q.team) || quizUsesTeams(H.quiz);
}

function quizUsesTeams(quiz) {
  if (!quiz) return false;
  return quiz.boards.some(
    (b) => b.fixedTeams || Q.isTeamKind(b.team) || b.categories.some((c) => Q.isTeamKind(c.team) || c.questions.some((q) => Q.isTeamKind(q.team)))
  );
}

/** Host beim Buzzer: Wer kann noch buzzern, wer hat schon, wer setzt aus? */
/** Kurzfassung über dem Buzzer-Kasten; wer was tut, steht rechts in der Liste. */
function buzzSummaryHTML(st, pressed) {
  const n = Q.eligibleForBuzz(st).filter((u) => !pressed.has(u)).length;
  return `<p class="muted small">${n ? `${n} ${n === 1 ? 'Person kann' : 'Personen können'} noch buzzern.` : 'Niemand kann mehr buzzern.'} Wer gedrückt hat, wer gesperrt ist und „Freigeben“ stehen rechts bei den Namen.</p>`;
}

function hostStageHTML(api, room, st) {
  const q = st.q;
  const who = (uid) => esc(pname(api, room, uid));
  const skip = '<button class="btn ghost" data-action="quiz:skip">Niemand weiß es</button>';
  // Zurücklegen geht immer – auch nach der Wertung: alles von dieser Frage wird zurückgenommen.
  const putBack = '<button class="btn ghost" data-action="quiz:put-back" title="Als wäre die Frage nie gewählt worden">Frage zurücklegen</button>';
  // Buzzer zurückgeben: Der Druck zählt nicht, der Buzzer geht für alle wieder auf (auch für diese Person).
  const giveBack = (uid) =>
    q.buzz && uid
      ? `<button class="btn secondary" data-action="quiz:buzz-return" data-uid="${esc(uid)}" title="Zählt nicht als Antwort – der Buzzer geht für alle wieder auf">Buzzer zurückgeben</button>`
      : '';
  // Zeit um: Buzzer und Eingaben sind zu – du entscheidest.
  const timeUp = q.timeUp
    ? `<div class="time-up"><p class="stage-title">${ICON.timer} Zeit um!</p>
        <p class="muted small">${q.stage === 'buzz' ? 'Niemand kann mehr buzzern.' : 'Niemand kann mehr abgeben.'} Wie geht es weiter?</p>
        <div class="row-wrap"><button class="btn primary" data-action="quiz:time-end">${q.stage === 'buzz' ? 'Frage beenden – niemand hat sie' : 'Zur Auswertung'}</button>
          <button class="btn secondary" data-action="quiz:timer" data-op="add" data-s="10">+10 s</button>
          <button class="btn secondary" data-action="quiz:timer" data-op="add" data-s="20">+20 s</button>
          <button class="btn ghost" data-action="quiz:timer" data-op="stop">Ohne Timer weiter</button></div></div>`
    : '';
  if (q.stage === 'joker') {
    const j = q.joker;
    const status = (uid) => {
      if (j && j.uid === uid) return `<strong>${esc(jokerLine(api, room, j))}</strong>`;
      if (!api.isOnline(uid)) return 'offline';
      if (q.jpass && q.jpass[uid]) return 'ohne Joker';
      if (j) return '';
      return Q.usableJokers(st, uid).length ? 'überlegt …' : 'kein passender Joker';
    };
    return `<div class="stage-box"><p class="stage-title">${
      j ? `<span class="jk-ico">${jokerIcon(j.type)}</span>${who(j.uid)} setzt ${esc(Q.JOKERS[j.type].name)} ein` : `Joker-Runde <span class="jr-time">noch <span class="countdown" data-until="${q.jokerUntil}"></span> s</span>`
    }</p>
      <p class="muted small">${
        j ? 'Pro Frage geht nur ein Joker. Gleich geht die Frage für alle auf.' : 'Alle sehen Kategorie und Wert, aber noch nicht die Frage. Wer zuerst einen Joker einsetzt, bekommt ihn – pro Frage geht nur einer.'
      }</p>
      <ul class="buzz-live jr-status">${Q.list(st.order)
        .map((uid) => `<li><span class="swatch ${colorOf(api, room, uid)}"></span>${who(uid)}<span>${status(uid)}</span></li>`)
        .join('')}</ul>
      <div class="row-wrap"><button class="btn primary" data-action="quiz:open-question">Frage jetzt aufdecken</button>${j ? '<button class="btn ghost" data-action="quiz:jreturn">Joker zurückgeben</button>' : '<button class="btn ghost" data-action="quiz:joker-more">+10 s</button>'}${putBack}</div></div>`;
  }
  if (q.stage === 'relay') {
    const opts = Q.list(q.relay && q.relay.options);
    return `<div class="stage-box"><p class="stage-title"><span class="swatch ${colorOf(api, room, q.relay.presser)}"></span>${who(q.relay.presser)} hat gebuzzert und wählt, wer antwortet <span class="countdown" data-until="${q.deadline}"></span></p>
      <p class="muted small">Buzzer-Staffel: Wer buzzert, antwortet nicht selbst. Läuft die Zeit ab, lost die App aus dem Team. Du kannst auch selbst wählen:</p>
      <div class="chips">${opts.map((u) => `<button class="chip" data-action="quiz:relay-pick" data-uid="${esc(u)}"><span class="swatch ${colorOf(api, room, u)}"></span>${who(u)}</button>`).join('')}</div>
      <div class="row-wrap">${giveBack(q.relay.presser)}${skip}${putBack}</div></div>`;
  }
  if (q.stage === 'answer') {
    const relay = q.relay && q.relay.presser && q.relay.presser !== q.answering ? `<p class="muted small">Buzzer-Staffel: ${who(q.relay.presser)} hat für das Team gebuzzert.</p>` : '';
    return `<div class="stage-box"><p class="stage-title"><span class="swatch ${colorOf(api, room, q.answering)}"></span>${who(q.answering)} antwortet${
      q.deadline ? ` <span class="countdown" data-until="${q.deadline}"></span>` : ''
    }</p>${relay}${buzzTimesHTML(api, room, st)}
      <p class="muted small">Kommt die Antwort im Discord, entscheide direkt. Tippt ${who(q.answering)} sie ein, siehst du gleich einen Vorschlag.</p>
      ${timeUp}
      <div class="judge-row"><button class="btn judge ok" data-action="quiz:quick" data-ok="1">${ICON.check} Richtig</button>
        <button class="btn judge no" data-action="quiz:quick" data-ok="0">${ICON.cross} Falsch</button></div>
      <div class="row-wrap">${giveBack(q.answering)}${q.timeUp ? '' : timerCtl(st)}${skip}${putBack}</div></div>`;
  }
  if (q.stage === 'buzz') {
    const pressed = pressedNow(st);
    if (Q.buzzExhausted(st) && !pressed.size) {
      // Alle, die buzzern durften, haben geantwortet oder sind gesperrt – der Host entscheidet.
      return `<div class="stage-box"><p class="stage-title">Niemand kann mehr buzzern</p>
        <p class="muted small">Alle haben geantwortet oder sind gesperrt. Gib jemandem rechts in der Liste den Buzzer zurück („Freigeben“) – oder beende die Frage.</p>
        <div class="row-wrap"><button class="btn primary" data-action="quiz:skip">Frage beenden – niemand hat sie</button>${putBack}</div></div>`;
    }
    const waiting = q.buzz.openAt > api.b.now();
    const waitsForMedia = q.media && Q.PLAYABLE.includes(q.media.kind) && !q.play;
    return `<div class="stage-box"><p class="stage-title">${
      waiting
        ? waitsForMedia
          ? 'Buzzer öffnet, sobald abgespielt wird'
          : `Buzzer öffnet in <span class="countdown" data-until="${q.buzz.openAt}"></span> s`
        : `Buzzer ist offen${q.deadline ? ` <span class="countdown" data-until="${q.deadline}"></span>` : ''}`
    }</p>
      ${q.team === 'relay' ? '<p class="muted small">Buzzer-Staffel: Wer buzzert, wählt eine Person aus dem Team, die antwortet.</p>' : ''}
      ${timeUp}
      ${buzzSummaryHTML(st, pressed)}
      <div class="row-wrap">${waiting ? '<button class="btn secondary" data-action="quiz:open-now">Jetzt öffnen</button>' : ''}${q.timeUp ? '' : timerCtl(st)}${skip}${putBack}</div>
      ${q.deadline ? '<p class="muted small">Ist die Zeit um, kann niemand mehr buzzern – dann entscheidest du, ob die Frage endet.</p>' : ''}
      <p class="muted small">Ausgleich für langsames Internet: ${q.buzz.window} ms. Es gewinnt die schnellste Reaktion, nicht die schnellste Leitung.</p></div>`;
  }
  if (q.stage === 'all') {
    const order = Q.list(st.order);
    const given = q.given || {};
    return `<div class="stage-box"><p class="stage-title">Alle antworten${q.deadline ? ` <span class="countdown" data-until="${q.deadline}"></span>` : ''}</p>
      <p class="muted small">${order.filter((u) => given[u]).length} von ${order.filter((u) => !Q.sitsOut(st, u)).length} haben abgegeben – wer schon fertig ist, steht rechts bei den Namen. Bis alle abgegeben haben, kann jede Person ihre Antwort noch ändern.</p>
      ${timeUp}
      <div class="row-wrap"><button class="btn primary" data-action="quiz:to-review">Jetzt auswerten</button>${q.timeUp ? '' : timerCtl(st)}${skip}${putBack}</div></div>`;
  }
  if (q.stage === 'review') {
    const rows = reviewRows(api, st);
    const given = (row) => {
      if (!row.given) return '<em>keine Eingabe</em>';
      if (row.given.timeout) return '<em>Zeit abgelaufen</em>';
      return esc(givenText(q, row.given));
    };
    const rowHTML = (row) => `<li class="review-row ${row.ok === true ? 'ok' : row.ok === false ? 'no' : 'open'}">
          <div class="review-who"><span class="review-name"><span class="swatch ${colorOf(api, room, row.uid)}"></span><strong>${who(row.uid)}</strong></span><span class="review-given">${given(row)}</span>
            <span class="muted small">${row.auto === true ? 'App meint: richtig' : row.auto === false ? 'App meint: falsch' : 'App kann es nicht prüfen'}${row.reason ? ` – ${esc(row.reason)}` : ''}</span></div>
          <div class="review-actions">
            <button class="mini ok${row.ok === true ? ' on' : ''}" data-action="quiz:verdict" data-uid="${esc(row.uid)}" data-ok="1" aria-label="richtig">${ICON.check}</button>
            <button class="mini no${row.ok === false ? ' on' : ''}" data-action="quiz:verdict" data-uid="${esc(row.uid)}" data-ok="0" aria-label="falsch">${ICON.cross}</button>
            <button class="delta-btn ${row.delta > 0 ? 'plus' : row.delta < 0 ? 'minus' : ''}" data-action="quiz:custom" data-uid="${esc(row.uid)}" title="Punkte selbst festlegen">${fmtPoints(row.delta)}${row.custom ? '*' : ''}</button>
          </div></li>`;
    const t = Q.teamsOf(st);
    let list;
    if (q.team && t.list.length && q.team !== 'relay') {
      // Team-Frage: nach Teams gruppiert, mit einem Knopf für das ganze Team
      const byUid = Object.fromEntries(rows.map((r) => [r.uid, r]));
      list = t.list
        .map((team) => {
          const rs = team.members.map((u) => byUid[u]).filter(Boolean);
          if (!rs.length) return '';
          const split = t.fixed || st.rules.teamSplit;
          const sum = split ? rs.reduce((a, r) => a + (r.delta || 0), 0) : rs[0].delta || 0;
          return `<li class="review-team"><div class="team-head">${teamTag(st, team.members[0])}<strong>${esc(teamName(st, team.id))}</strong>
              <span class="delta ${sum > 0 ? 'plus' : sum < 0 ? 'minus' : ''}">${fmtPoints(sum)}${split ? ' zusammen' : ' je Person'}</span>
              <span class="review-actions"><button class="mini ok" data-action="quiz:team-verdict" data-team="${esc(team.id)}" data-ok="1" aria-label="Ganzes Team richtig">${ICON.check}</button>
              <button class="mini no" data-action="quiz:team-verdict" data-team="${esc(team.id)}" data-ok="0" aria-label="Ganzes Team falsch">${ICON.cross}</button></span></div>
            <ul class="review">${rs.map(rowHTML).join('')}</ul></li>`;
        })
        .join('');
      list = `<ul class="review-teams">${list}</ul>`;
    } else list = `<ul class="review">${rows.map(rowHTML).join('')}</ul>`;
    return `<div class="stage-box"><p class="stage-title">Vorschlag – du entscheidest</p>
      ${q.team ? `<p class="muted small">Team-Frage „${esc(Q.TEAM_SHORT[q.team])}“: ${esc(Q.TEAM_KINDS[q.team])}.${Q.teamsOf(st).fixed || st.rules.teamSplit ? ' Die Punkte werden im Team geteilt.' : ' Jedes Mitglied bekommt die Punkte des Teams.'}</p>` : ''}
      ${list}
      <div class="row-wrap"><button class="btn primary" data-action="quiz:apply">Übernehmen</button>${skip}${putBack}</div></div>`;
  }
  if (q.stage === 'closed') {
    const res = resultsHTML(api, room, st);
    const title = q.timedOut && !Q.list(q.results).length ? 'Zeit um – niemand hat gebuzzert' : q.winner ? `${who(q.winner)} hat die Frage` : 'Niemand hat die Frage';
    return `<div class="stage-box"><p class="stage-title">${title}</p>${res}${prizeHTML(api, room, st)}${fairSummaryHTML(api, room, st)}
      ${solutionHTML(api, room, st)}${q.solution != null && q.solMedia ? mediaControlsHTML(api, st, 'sol') : ''}
      <div class="row-wrap">${q.solution == null ? `<button class="btn secondary" data-action="quiz:solution">Lösung allen zeigen</button>` : ''}
        <button class="btn primary" data-action="quiz:back">Zurück zum Board</button>${putBack}</div></div>`;
  }
  return '';
}

screens['quiz:hostGame'] = {
  key: (api) => api.roomId,
  mount(el, api) {
    const room = roomOf(api);
    el.innerHTML = `${api.topbar({ tape: room.title || NAME })}<main class="screen host">
      <div data-slot="notice"></div>
      <div data-slot="jlog"></div>
      <div class="host-grid">
        <section class="host-main">
          <div data-slot="board" data-fit="14" data-fit-target=".qboard" data-fit-min="300"></div>
          <section class="qcard host" data-slot="qcard" hidden>
            <div data-slot="qhead"></div><div data-slot="qmedia" data-fit="330" data-fit-min="220"></div><div data-slot="mctl"></div><div data-slot="qhints"></div><div data-slot="qopts"></div><div data-slot="qsol"></div><div data-slot="solmedia"></div>
          </section>
          <div data-slot="stage"></div>
        </section>
        <aside class="host-side">
          <section class="panel"><div class="row space"><h2 class="section-title">Punkte und Reihenfolge</h2></div>
            <ol class="host-players" data-slot="players"></ol>
            <p class="hint">Tippe auf eine Person für Punkte, Reihenfolge und mehr. Der Karten-Knopf rechts gibt oder nimmt Joker – jederzeit, auch während einer Frage.</p>
            <div class="row-wrap" data-slot="undo"></div></section>
          <details class="panel" data-slot="teams-wrap"><summary class="section-title">Teams</summary><div class="stack" data-slot="teams"></div></details>
          <details class="panel" data-slot="mtest-wrap"><summary class="section-title">Ton- und Videotest</summary><div data-slot="mtest-media"></div><div class="stack" data-slot="mtest"></div></details>
          <details class="panel" data-slot="rules-wrap"><summary class="section-title">Regeln</summary><div class="stack" data-slot="rules"></div></details>
          <details class="panel" data-slot="tl-wrap"><summary class="section-title">Verlauf – zu jedem Schritt zurück</summary><div class="stack" data-slot="timeline"></div></details>
          <section class="panel row-wrap">
            <button class="btn ghost" data-action="quiz:end">Spiel beenden</button>
            <button class="btn ghost danger" data-action="quiz:close">Raum schließen</button></section>
        </aside></div></main>`;
    window.__quizHostApi = api;
  },
  unmount() {
    window.__quizHostApi = null;
  },
  update(el, api) {
    const room = roomOf(api);
    const st = stOf(api, room);
    const inQ = st.phase === 'question' && !!st.q;
    let board = '';
    if (!inQ) {
      const turnName = st.turn ? esc(pname(api, room, st.turn)) : '';
      const done = Q.boardDone(st);
      const nextBoard = st.board + 1 < st.boards.length;
      const bq = H.quiz && H.quiz.boards[st.board];
      const teamBoard =
        bq && bq.fixedTeams && !Q.teamsOf(st).fixed
          ? '<div class="notice"><p>Dieses Board ist ein Teamspiel: Beim ersten Feld werden die Teams fest – alle Punkte zählen dann fürs Team. Einteilen kannst du die Teams vorher rechts unter „Teams“.</p></div>'
          : '';
      const others = st.rules && st.rules.pickBy === 'turn';
      board = st.intro
        ? introHTML(api, room, st, { host: true })
        : `${boardTabs(st, { host: true })}${hostJokerNote(api, room, st)}${teamBoard}${finalBannerHTML(st)}
        <p class="board-hint">${
          turnName
            ? `<span class="swatch ${colorOf(api, room, st.turn)}"></span><strong>${turnName}</strong> ist dran${others ? ' und wählt eine Frage – oder du tippst für ' + turnName + ' auf ein Feld.' : '. Tipp auf das Feld, das ' + turnName + ' sich aussucht.'}`
            : 'Tippe auf ein Feld.'
        }</p>
        ${boardHTML(api, room, st, { mode: 'host' })}
        ${done ? `<div class="notice"><p>Dieses Board ist durch.</p><div class="row-wrap">${nextBoard ? '<button class="btn primary" data-action="quiz:next-board">Nächstes Board</button>' : ''}<button class="btn secondary" data-action="quiz:end">Spiel beenden</button></div></div>` : ''}`;
    }
    setHTML(slot(el, 'notice'), hostNotice(api) + (H.media && (H.media.busy || H.media.error || (H.media.missing || []).length) ? mediaProgressHTML() : ''));
    setHTML(slot(el, 'jlog'), jlogHTML(api, room, st));
    setHTML(slot(el, 'board'), board);
    if (H.wasInQ && !inQ) window.scrollTo({ top: 0, behavior: 'smooth' });
    H.wasInQ = inQ;
    slot(el, 'qcard').hidden = !inQ;
    const question = inQ ? questionOf(st) : null;
    const veiled = inQ && Q.inJokerRound(st);
    setHTML(slot(el, 'qhead'), inQ ? qheadHTML(st, { question: veiled ? question : null }) : '');
    setHTML(slot(el, 'qmedia'), inQ ? qmediaHTML(st) : '');
    setHTML(slot(el, 'mctl'), inQ ? mediaControlsHTML(api, st) : '');
    setHTML(slot(el, 'qhints'), inQ ? qhintsHTML(st, { host: true, question }) : '');
    const optsSt = veiled && question && question.type === 'choice' ? { ...st, q: { ...st.q, options: (question.options || []).map(String) } } : st;
    setHTML(slot(el, 'qopts'), inQ ? qoptsHTML(optsSt, { host: true, question }) : '');
    setHTML(slot(el, 'qsol'), inQ ? hostSolutionBox(st) : '');
    setHTML(slot(el, 'solmedia'), inQ ? solMediaHTML(st) : '');
    setHTML(slot(el, 'stage'), inQ ? hostJokerNote(api, room, st) + hostStageHTML(api, room, st) : '');
    if (inQ) updateMediaControls();
    setHTML(slot(el, 'players'), playerRowsHost(api, room, st));
    const last = Q.list(st.history).slice(-1)[0];
    setHTML(slot(el, 'undo'), last ? `<button class="btn ghost" data-action="quiz:undo">Rückgängig: ${esc(historyLabel(api, room, last))}</button>` : '');
    setHTML(slot(el, 'rules'), rulesHTML(st));
    const tw0 = slot(el, 'teams-wrap');
    tw0.hidden = !teamsShown(st);
    setHTML(slot(el, 'teams'), tw0.hidden ? '' : teamsPanelHTML(api, room, st));
    setHTML(slot(el, 'timeline'), slot(el, 'tl-wrap').open ? timelineHTML() : '');
    if (!slot(el, 'tl-wrap').dataset.bound) {
      slot(el, 'tl-wrap').dataset.bound = '1';
      slot(el, 'tl-wrap').addEventListener('toggle', () => api.render());
    }
    setHTML(slot(el, 'mtest-media'), inQ ? '' : mediaTestMediaHTML(st));
    setHTML(slot(el, 'mtest'), inQ ? '<p class="muted small">Während einer Frage geht kein Test.</p>' : mediaTestHostHTML(api, room, st));
    syncTestMedia(api, st);
    // Teams-Bereich bei Team-Fragen von selbst aufklappen (einmal pro Frage)
    const tw = slot(el, 'teams-wrap');
    const tkey = inQ && st.q.team ? st.q.key : null;
    if (tkey && tw.dataset.auto !== tkey) {
      tw.dataset.auto = tkey;
      tw.open = true;
    }
  },
};

// ---------- Bildschirme: Spielende ----------

screens['quiz:lobby'] = {
  key: (api) => api.roomId,
  mount(el, api) {
    const room = roomOf(api);
    el.innerHTML = `${api.topbar({ tape: room.title || NAME })}<main class="screen">
      <div class="stack-tight"><h1>${esc(room.title || NAME)}</h1><p class="muted" data-slot="sub"></p></div>
      <div data-slot="banner"></div>
      <section class="section"><h2 class="section-title" data-slot="count"></h2><ul class="people" data-slot="players"></ul></section>
      <section class="section panel"><h2 class="section-title">Regeln in diesem Spiel</h2><ul class="rule-list" data-slot="rules"></ul></section>
      <div class="notice"><p data-slot="ping"></p></div>
      <section class="section panel"><h2 class="section-title">Ton- und Videotest</h2><div data-slot="mtest-media"></div><div class="stack" data-slot="mtest"></div></section>
      <p class="lead">Warte, bis das Spiel startet.</p>
      <div class="row-wrap"><button class="btn ghost" data-action="quiz:leave">Raum verlassen</button></div></main>`;
  },
  update(el, api) {
    const room = roomOf(api);
    const st = room.st;
    slot(el, 'sub').textContent = `${hostName(api, room)} moderiert.`;
    setHTML(slot(el, 'banner'), hostOfflineNotice(api, room));
    const order = Q.list(st.order).length ? Q.list(st.order) : Object.keys(room.players || {});
    slot(el, 'count').textContent = `Dabei (${order.length})`;
    setHTML(
      slot(el, 'players'),
      order.map((u) => api.personRow(u, { meta: api.onlineMeta(u, { ping: true }), color: colorOf(api, room, u), name: pname(api, room, u) })).join('')
    );
    const jk = jokerSummary(st);
    const jkWhen = !jk ? [] : Q.jokerModeOf(st) === 'board'
      ? ['Joker setzt ihr auf dem Board ein – sie gelten für die nächste Frage. Pro Frage geht nur einer, wer zuerst kommt. Passt er nicht zur Frage, bekommt ihr ihn zurück.']
      : ['Joker setzt ihr nach der Feldwahl ein, bevor die Frage aufgeht. Pro Frage geht nur einer – wer zuerst kommt.'];
    setHTML(slot(el, 'rules'), [...activeRules(st), ...(jk ? [jk] : []), ...jkWhen].map((t) => `<li>${esc(t)}</li>`).join(''));
    const rtt = api.rttOf(api.uid);
    slot(el, 'ping').textContent = `Dein Ping: ${rtt != null ? rtt + ' ms' : 'wird gemessen …'}. Beim Buzzer zählt nur deine Reaktionszeit – langsames Internet wird ausgeglichen.`;
    setHTML(slot(el, 'mtest-media'), mediaTestMediaHTML(st));
    setHTML(slot(el, 'mtest'), mediaTestPlayerHTML(api, room, st));
    syncTestMedia(api, st);
  },
};

function playerInteraction(api, room, st) {
  const q = st.q;
  const me = api.uid;
  const inGame = Q.list(st.order).includes(me);
  const who = (uid) => (uid === me ? 'Du' : esc(pname(api, room, uid)));
  const sentKey = `${q.key}:${q.attempt}`;
  const hd = P.hostData && P.hostData.key === q.key ? P.hostData : null;
  const peekBox = () => {
    if (!(st.fx && st.fx.peek && st.fx.peek[me]) || q.stage !== 'all') return '';
    const data = (hd && hd.peek) || {};
    const others = Q.list(st.order).filter((u) => u !== me && !Q.sitsOut(st, u));
    const val = (g) => (!g || g.none ? '<em>noch nichts</em>' : g.raw ? esc(g.text) : esc(givenText(q, g)));
    return `<div class="peek-box"><p class="peek-title">${ICON.eye} Spicken: Das geben die anderen gerade ein – live</p>
      <ul class="peek-list">${others
        .map((u) => `<li><span class="swatch ${colorOf(api, room, u)}"></span><span class="peek-who">${who(u)}</span><span class="peek-val">${val(data[u])}</span>${data[u] && data[u].done ? '<span class="tag">abgegeben</span>' : ''}</li>`)
        .join('')}</ul>
      <p class="muted small">Nur du siehst das. Übernommen wird nichts – deine Antwort gibst du selbst ab.</p></div>`;
  };
  if (q.stage === 'joker') return jokerRoundHTML(api, room, st);
  if (q.stage === 'relay') {
    const r = q.relay || {};
    if (r.presser === me) {
      return `<div class="stage-box mine">${buzzResultHTML(api, room, st)}<p class="stage-title me">Du hast gebuzzert! Wer aus deinem Team antwortet? <span class="countdown" data-until="${q.deadline}"></span></p>
        <div class="chips big">${Q.list(r.options)
          .map((u) => `<button class="chip" data-action="quiz:relay" data-uid="${esc(u)}"><span class="swatch ${colorOf(api, room, u)}"></span>${esc(pname(api, room, u))}</button>`)
          .join('')}</div>
        <p class="muted small">Wählst du nicht rechtzeitig, lost die App aus.</p></div>`;
    }
    const mine = Q.list(r.options).includes(me);
    return `<div class="stage-box${mine ? ' mine' : ''}">${buzzResultHTML(api, room, st)}<p class="stage-title"><span class="swatch ${colorOf(api, room, r.presser)}"></span>${who(r.presser)} hat gebuzzert und wählt, wer antwortet …</p>${
      mine ? '<p class="me">Mach dich bereit – vielleicht bist du gleich dran!</p>' : ''
    }</div>`;
  }
  const canLose = Q.canLose(st, q);
  // Schätzfragen, die Minuspunkte bringen können: Man darf auch passen.
  const passBtn = q.type === 'estimate' && canLose && q.stage === 'all' ? '<button class="btn ghost" data-action="quiz:pass">Ich antworte nicht (keine Minuspunkte)</button>' : '';
  const answerForm = () => {
    if (q.timeUp) return `<p class="stage-title">${ICON.timer} Zeit um – ${esc(hostName(api, room))} entscheidet, wie es weitergeht.</p>`;
    // auch nach Neuladen: wer schon abgegeben hat, gibt nicht noch einmal ab
    if (!P.editing[sentKey] && (P.sent[sentKey] || (q.stage === 'all' && q.given && q.given[me]))) {
      const mine = P.sentText[sentKey];
      // Fragen für alle: Ändern geht, bis alle abgegeben haben
      const others = Q.list(st.order).filter((u) => !Q.sitsOut(st, u));
      const allIn = others.every((u) => q.given && q.given[u]);
      const change = q.stage === 'all' && !allIn ? '<button class="btn secondary" data-action="quiz:edit-answer">Antwort ändern</button>' : '';
      return `<p class="stage-title"><span>Abgegeben${mine ? `: <span class="my-answer">${esc(mine)}</span>` : ''}.</span></p>${
        change ? `<div class="row-wrap">${change}</div><p class="muted small">Ändern geht, bis alle abgegeben haben.</p>` : '<p class="muted small">Warte auf die Auswertung.</p>'
      }`;
    }
    const editNote = P.editing[sentKey] ? '<p class="muted small">Zurückgenommen – gib deine neue Antwort ab. Bis dahin wartet die Auswertung auf dich.</p>' : '';
    if (q.type === 'choice') {
      if (P.choiceKey !== sentKey) {
        P.choiceKey = sentKey;
        P.choice = null;
      }
      const hide = new Set((hd && hd.hide) || []);
      return `${editNote}${peekBox()}<ol class="qoptions pick">${q.options
        .map((o, i) =>
          hide.has(i)
            ? `<li><span class="opt gone" aria-label="${'ABCDEF'[i]}: fällt weg"><span class="opt-letter">${'ABCDEF'[i]}</span>${esc(o)}</span></li>`
            : `<li><button class="opt${P.choice === i ? ' on' : ''}" data-action="quiz:choose" data-i="${i}" aria-pressed="${P.choice === i}"><span class="opt-letter">${'ABCDEF'[i]}</span>${esc(o)}</button></li>`
        )
        .join('')}</ol>
        <button class="btn primary big" data-action="quiz:send" ${P.choice == null ? 'disabled' : ''}>Antwort abgeben</button>
        <p class="muted small kbd-hint">Am PC: Taste ${q.options.length > 1 ? `1–${q.options.length}` : '1'} wählt, Enter gibt ab.</p>`;
    }
    if (q.type === 'estimate') {
      return `${editNote}${peekBox()}<form class="answer-form est" data-form="quiz-answer" autocomplete="off">
        <div class="est-input"><input data-keep="ans:${esc(sentKey)}" class="answer-input" name="answer" inputmode="decimal" maxlength="30" placeholder="Deine Schätzung" aria-label="Deine Schätzung" enterkeyhint="send">${
          q.unit ? `<span class="est-unit">${esc(q.unit)}</span>` : ''
        }</div>
        <button class="btn primary" type="submit">Abgeben</button></form>${passBtn ? `<div class="row-wrap">${passBtn}</div>` : ''}`;
    }
    return `${editNote}${peekBox()}<form class="answer-form" data-form="quiz-answer" autocomplete="off">
        <input data-keep="ans:${esc(sentKey)}" class="answer-input" name="answer" maxlength="200" placeholder="Deine Antwort" aria-label="Deine Antwort" enterkeyhint="send">
        <button class="btn primary" type="submit">Abgeben</button></form>`;
  };
  if (q.stage === 'answer') {
    const countdown = q.deadline ? ` <span class="countdown" data-until="${q.deadline}"></span>` : '';
    const relay = q.relay && q.relay.presser && q.relay.presser !== q.answering ? `<p class="muted small">Buzzer-Staffel: ${who(q.relay.presser)} ${q.relay.presser === me ? 'hast' : 'hat'} gebuzzert.</p>` : '';
    if (q.answering === me) {
      return `<div class="stage-box mine">${buzzResultHTML(api, room, st)}<p class="stage-title me">Du antwortest${q.relay && q.relay.presser !== me ? ' für dein Team' : ''}!${countdown}</p>${relay}${buzzTimesHTML(api, room, st)}${answerForm()}
        <p class="muted small">Du kannst auch im Discord antworten – ${esc(hostName(api, room))} entscheidet.</p></div>`;
    }
    return `<div class="stage-box">${buzzResultHTML(api, room, st)}<p class="stage-title"><span class="swatch ${colorOf(api, room, q.answering)}"></span>${who(q.answering)} antwortet …${countdown}</p>${relay}${buzzTimesHTML(api, room, st)}</div>`;
  }
  if (q.stage === 'buzz') {
    const eligible = inGame && Q.eligibleForBuzz(st).includes(me);
    if (!eligible) {
      const why = !inGame
        ? 'Die anderen buzzern.'
        : Q.sitsOut(st, me)
          ? 'Du setzt bei dieser Frage aus.'
          : q.blocked && q.blocked[me]
            ? `${esc(hostName(api, room))} hat deinen Buzzer bei dieser Frage gesperrt.`
            : q.team === 'relay'
              ? 'Dein Team hat bei dieser Frage schon geantwortet.'
              : 'Du hast bei dieser Frage schon geantwortet.';
      const none = Q.buzzExhausted(st) ? `<p class="muted small">Niemand kann mehr buzzern. ${esc(hostName(api, room))} beendet die Frage oder gibt jemandem den Buzzer zurück.</p>` : '';
      return `<div class="stage-box"><p class="stage-title">${why}</p>${none}</div>`;
    }
    if (q.timeUp) return `<div class="stage-box"><p class="stage-title">${ICON.timer} Zeit um – der Buzzer ist zu.</p><p class="muted small">${esc(hostName(api, room))} entscheidet, wie es weitergeht.</p></div>`;
    const waiting = !P.open;
    let label = 'BUZZ';
    let cls = 'buzzer';
    let sub = 'Tippen oder Leertaste';
    const waitsForMedia = q.media && Q.PLAYABLE.includes(q.media.kind) && !q.play;
    if (waiting) {
      cls += ' waiting';
      label = waitsForMedia ? '…' : `<span class="countdown" data-until="${q.buzz.openAt}"></span>`;
      sub = waitsForMedia ? (q.media.kind === 'audio' ? 'Geht auf, sobald der Ton läuft' : 'Geht auf, sobald das Video läuft') : 'Gleich geht’s los';
    } else {
      cls += ' open';
    }
    if (P.tooEarly) {
      cls += ' early';
      sub = st.rules && st.rules.earlyLock ? 'Zu früh! Kurz gesperrt' : 'Zu früh!';
    }
    if (P.pressed) {
      cls = 'buzzer pressed';
      label = `${ICON.check}<span>${fmtSeconds(P.reaction)}</span><small>gedrückt</small>`;
      sub = 'Gedrückt! Gleich steht fest, wer am schnellsten war …';
    }
    const bcount = q.deadline && !waiting ? `<p class="buzz-time">Noch <span class="countdown" data-until="${q.deadline}"></span> s</p>` : '';
    const relayNote = q.team === 'relay' ? '<p class="muted small">Buzzer-Staffel: Buzzerst du, wählst du, wer aus deinem Team antwortet.</p>' : '';
    return `<div class="stage-box buzz-box"><button class="${cls}" data-buzzer aria-label="Buzzer">${label}</button><p class="buzz-sub">${sub}</p>${bcount}${relayNote}
      <p class="muted small">Gezählt wird deine Reaktionszeit ab dem Moment, in dem der Buzzer bei dir aufleuchtet.</p></div>`;
  }
  if (q.stage === 'all') {
    const countdown = q.deadline ? ` <span class="countdown" data-until="${q.deadline}"></span>` : '';
    if (!inGame) return '<div class="stage-box"><p class="stage-title">Alle antworten gerade.</p></div>';
    if (Q.sitsOut(st, me)) return `<div class="stage-box"><p class="stage-title">Du setzt bei dieser Frage aus.${countdown}</p></div>`;
    return `<div class="stage-box mine"><p class="stage-title me">Alle antworten!${countdown}</p>${answerForm()}</div>`;
  }
  if (q.stage === 'review') {
    const given = q.given || {};
    const shown = Object.entries(given)
      .filter(([, g]) => g && g !== true)
      .map(([uid, g]) => `<li><span class="swatch ${colorOf(api, room, uid)}"></span>${who(uid)}<span>${esc(givenText(q, g))}</span></li>`)
      .join('');
    return `<div class="stage-box"><p class="stage-title">${esc(hostName(api, room))} prüft …</p>${shown ? `<ul class="buzz-live">${shown}</ul>` : ''}</div>`;
  }
  if (q.stage === 'closed') {
    const title = q.timedOut && !Q.list(q.results).length ? 'Zeit um – niemand hat gebuzzert.' : q.winner ? `${who(q.winner)} ${q.winner === me ? 'hast' : 'hat'} die Frage!` : 'Niemand hat die Frage.';
    return `<div class="stage-box"><p class="stage-title">${title}</p>
      ${resultsHTML(api, room, st)}${prizeHTML(api, room, st)}${solutionHTML(api, room, st)}
      <p class="muted small">Gleich geht es weiter.</p></div>`;
  }
  return '';
}

screens['quiz:play'] = {
  key: (api) => api.roomId,
  mount(el, api) {
    const room = roomOf(api);
    el.innerHTML = `${api.topbar({ tape: room.title || NAME })}<main class="screen play">
      <div data-slot="banner"></div>
      <div data-slot="jlog"></div>
      <div class="play-grid">
        <aside class="play-side"><div data-slot="scores"></div><div data-slot="jokers"></div></aside>
        <section class="play-main">
          <section class="panel mtest-live" data-slot="mtest-wrap" hidden><h2 class="section-title">Ton- und Videotest</h2><div data-slot="mtest-media"></div><div class="stack" data-slot="mtest"></div></section>
          <div data-slot="board" data-fit="20" data-fit-target=".qboard" data-fit-min="300"></div>
          <section class="qcard" data-slot="qcard" hidden><div data-slot="qhead"></div><div data-slot="qmedia" data-fit="280" data-fit-min="220"></div><div data-slot="qhints"></div><div data-slot="qopts"></div><div data-slot="solmedia"></div></section>
          <div data-slot="interaction"></div></section>
      </div>
      <div class="row-wrap play-foot"><button class="btn ghost" data-action="quiz:leave">Raum verlassen</button></div></main>`;
    window.__quizApi = api;
    bindFair(() => {
      const room = roomOf(api);
      if (!room || !room.st || api.roomId == null) return null;
      return {
        st: room.st,
        me: api.uid,
        isHost: isHost(api, room),
        now: () => api.b.now(),
        send: (data) => api.b.sendInput(api.roomId, 'fair', data).catch(() => {}),
        toast,
      };
    });
  },
  unmount() {
    bindFair(() => null);
    checkFair();
    window.__quizApi = null;
  },
  update(el, api) {
    const room = roomOf(api);
    const st = room.st;
    const inQ = st.phase === 'question' && !!st.q;
    setHTML(slot(el, 'banner'), hostOfflineNotice(api, room));
    setHTML(slot(el, 'jlog'), Q.inJokerRound(st) && st.q.joker ? '' : jlogHTML(api, room, st));
    setHTML(slot(el, 'scores'), scorebar(api, room, st));
    setHTML(slot(el, 'jokers'), jokerBarHTML(api, room, st));
    let board = '';
    if (!inQ) {
      const myTurn = st.turn === api.uid && Q.list(st.order).includes(api.uid);
      const turnName = st.turn ? esc(pname(api, room, st.turn)) : '';
      const ncols = (st.boards[st.board] && st.boards[st.board].cats.length) || 1;
      // Fragen öffnet standardmäßig nur der Host – wer dran ist, sagt ihm das Feld.
      const selfPick = st.rules && st.rules.pickBy === 'turn';
      const host = esc(hostName(api, room));
      const hint = myTurn
        ? selfPick
          ? '<strong class="me">Du bist dran – wähl eine Frage!</strong>'
          : `<strong class="me">Du bist dran!</strong> Sag ${host}, welche Frage du willst.`
        : turnName
          ? `<span class="swatch ${colorOf(api, room, st.turn)}"></span><strong>${turnName}</strong> ${selfPick ? 'wählt eine Frage …' : `ist dran – ${host} öffnet die Frage.`}`
          : `${host} öffnet die nächste Frage.`;
      board = st.intro
        ? introHTML(api, room, st)
        : `<div class="board-wrap" style="--cols:${ncols}">${boardTabs(st, { host: false })}
        ${finalBannerHTML(st)}<p class="board-hint">${hint}</p>
        ${boardHTML(api, room, st, { mode: myTurn && selfPick ? 'pick' : 'view' })}</div>`;
    }
    setHTML(slot(el, 'board'), board);
    // Zurück aufs Board: nach oben, damit das ganze Board zu sehen ist
    if (P.wasInQ && !inQ) window.scrollTo({ top: 0, behavior: 'smooth' });
    P.wasInQ = inQ;
    const testing = !inQ && !!st.mtest;
    slot(el, 'mtest-wrap').hidden = !testing;
    setHTML(slot(el, 'mtest-media'), testing ? mediaTestMediaHTML(st) : '');
    setHTML(slot(el, 'mtest'), testing ? mediaTestPlayerHTML(api, room, st) : '');
    if (testing) syncTestMedia(api, st);
    slot(el, 'qcard').hidden = !inQ;
    setHTML(slot(el, 'qhead'), inQ ? qheadHTML(st) : '');
    setHTML(slot(el, 'qmedia'), inQ ? qmediaHTML(st) : '');
    setHTML(slot(el, 'qhints'), inQ ? qhintsHTML(st) : '');
    // Wer gerade selbst auswählt, sieht die Antworten unten zum Antippen – oben nicht noch einmal.
    const picking =
      inQ && st.q.type === 'choice' && !P.sent[`${st.q.key}:${st.q.attempt}`] &&
      ((st.q.stage === 'answer' && st.q.answering === api.uid) || (st.q.stage === 'all' && Q.list(st.order).includes(api.uid) && !Q.sitsOut(st, api.uid)));
    setHTML(slot(el, 'qopts'), inQ && !picking ? qoptsHTML(st) : '');
    setHTML(slot(el, 'solmedia'), inQ ? solMediaHTML(st) : '');
    setHTML(slot(el, 'interaction'), inQ ? teamBannerHTML(api, room, st) + playerInteraction(api, room, st) : '');
    // Fair-Play: Text, der über der verschwommenen Frage steht, solange das Fenster nicht aktiv ist
    const away = `Zurück zum Quiz! Klick hier, dann ist die Frage wieder da.${fairRules(st).watch ? ` ${hostName(api, room)} sieht, wie lange du weg warst.` : ''}`;
    if (slot(el, 'qcard').dataset.away !== away) slot(el, 'qcard').dataset.away = away;
    checkFair();
    const q = st.q;
    const focusKey = q && inQ && (q.stage === 'joker' || q.stage === 'buzz' || q.stage === 'all' || (q.stage === 'answer' && q.answering === api.uid)) ? `${q.key}:${q.attempt}:${q.stage}` : null;
    if (focusKey && focusKey !== P.focusKey) {
      const box = el.querySelector('.stage-box');
      if (box) box.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
    P.focusKey = focusKey;
  },
};

screens['quiz:end'] = {
  key: (api) => api.roomId,
  mount(el, api) {
    const room = roomOf(api);
    el.innerHTML = `${api.topbar({ tape: room.title || NAME })}<main class="screen">
      <div class="stack-tight"><h1>Endstand</h1><p class="muted" data-slot="sub"></p></div>
      <ol class="final" data-slot="final"></ol>
      <div class="stack" data-slot="extra"></div>
      <div class="stack" data-slot="actions"></div></main>`;
  },
  update(el, api) {
    const room = roomOf(api);
    const st = stOf(api, room);
    const rows = Q.standings(st);
    const winners = rows.filter((r) => r.place === 1);
    const nameOf = (uid) => (uid === api.uid ? 'du' : pname(api, room, uid));
    slot(el, 'sub').textContent = !winners.length
      ? ''
      : winners.length > 1
        ? `Gleichstand: ${winners.map((r) => nameOf(r.uid)).join(' und ')} mit ${winners[0].score} Punkten.`
        : `${winners[0].uid === api.uid ? 'Du gewinnst' : `${pname(api, room, winners[0].uid)} gewinnt`} mit ${winners[0].score} Punkten.`;
    setHTML(
      slot(el, 'final'),
      rows
        .map(
          (r) => `<li class="final-row${r.uid === api.uid ? ' me' : ''}${r.place === 1 ? ' first' : ''}"><span class="rank-place">${r.place}.</span>
          <span class="swatch ${colorOf(api, room, r.uid)}"></span><strong>${esc(r.uid === api.uid ? 'Du' : pname(api, room, r.uid))} ${teamTag(st, r.uid)}</strong><span class="final-score">${r.score}</span></li>`
        )
        .join('')
    );
    const kings = Q.list(st.kingPaid);
    const log = Q.list(st.duelLog);
    const teams = Q.teamsOf(st).fixed ? `<section class="panel"><h2 class="section-title">Teams</h2>${teamScoresHTML(api, room, st)}</section>` : '';
    setHTML(
      slot(el, 'extra'),
      `${teams}${
        kings.length
          ? `<section class="panel"><h2 class="section-title">Königinnen und Könige</h2><ul class="king-list">${kings
              .map((k) => `<li>${ICON.crown}<strong>${esc(nameOf(k.uid))}</strong> in „${esc(k.cat)}“ <span class="delta plus">+${k.bonus}</span></li>`)
              .join('')}</ul></section>`
          : ''
      }${log.length ? `<section class="panel"><h2 class="section-title">Duelle</h2><ul class="duel-log">${log.map((x) => `<li>${esc(duelLogLine(api, room, x))}</li>`).join('')}</ul></section>` : ''}`
    );
    setHTML(
      slot(el, 'actions'),
      isHost(api, room)
        ? '<div class="row-wrap"><button class="btn secondary" data-action="quiz:resume">Weiterspielen</button><button class="btn ghost danger" data-action="quiz:close">Raum schließen</button></div>'
        : `<p class="lead">Danke fürs Mitspielen! ${esc(hostName(api, room))} schließt gleich den Raum.</p><div class="row-wrap"><button class="btn ghost" data-action="quiz:leave">Raum verlassen</button></div>`
    );
  },
};

// ---------- Ton- und Videotest ----------

/** Kurzes Testvideo mit Piepton – liegt bei der App, verrät nichts aus dem Quiz. */
const TEST_MEDIA = { kind: 'video', src: new URL('./medientest.mp4', import.meta.url).href, start: 0, end: 0, autoplay: true };

/** Testvideo abgleichen (läuft bei allen gleichzeitig, gesteuert vom Host). */
function syncTestMedia(api, st) {
  const t = st && st.mtest;
  if (!t || st.phase === 'question') return;
  syncMedia(document.getElementById('app'), TEST_MEDIA, `mtest-${t.id}`, t.play, { api, roomId: api.roomId, now: () => api.b.now() });
}

/** Das Medium des Tests: gemeinsam (Host-Test) oder nur bei mir (mit eigenen Knöpfen). */
function mediaTestMediaHTML(st) {
  const t = st.mtest;
  if (t && st.phase !== 'question') return mediaHTML(TEST_MEDIA, { key: `mtest-${t.id}`, label: 'zum Test' });
  if (P.selfTest) return mediaHTML(TEST_MEDIA, { key: 'mtest-self', native: true, label: 'zum Test' });
  return '';
}

/** Host: Test starten, Rückmeldungen sehen. */
function mediaTestHostHTML(api, room, st) {
  const t = st.mtest;
  if (!t) {
    return `<p class="muted small">Spielt bei allen ein kurzes Testvideo mit Piepton – nichts aus deinem Quiz. Alle melden zurück, ob sie Bild und Ton haben. So merkt ihr Probleme vor dem Spiel und nicht mitten in einer Frage.</p>
      <div class="row-wrap"><button class="btn secondary" data-action="quiz:mtest" data-op="start">${ICON.play} Test für alle starten</button></div>`;
  }
  const key = Q.mediaTestKey(st);
  const mark = (v, label) =>
    v === true ? `<span class="mt-mark ok">${ICON.check}${label}</span>` : v === false ? `<span class="mt-mark no">${ICON.cross}${label}</span>` : `<span class="mt-mark">${label} ?</span>`;
  const rows = Q.list(st.order)
    .map((u) => {
      const r = H.inputs[u] && H.inputs[u].ready;
      const a = r && r.key === key ? r : {};
      return `<li><span class="swatch ${colorOf(api, room, u)}"></span><strong>${esc(pname(api, room, u))}</strong>${api.isOnline(u) ? '' : '<span class="muted small">offline</span>'}
        <span class="mt-marks">${mark(a.see, 'Bild')}${mark(a.hear, 'Ton')}</span></li>`;
    })
    .join('');
  const n = Q.list(st.order).length;
  const okAll = n && Q.list(st.order).every((u) => {
    const r = H.inputs[u] && H.inputs[u].ready;
    return r && r.key === key && r.see === true && r.hear === true;
  });
  return `${okAll ? '<p class="mt-all">Alle sehen und hören den Test.</p>' : ''}<ul class="mt-list">${rows || '<li class="muted">Noch niemand da.</li>'}</ul>
    <div class="row-wrap"><button class="btn secondary" data-action="quiz:mtest" data-op="again">${ICON.restart} Nochmal für alle</button>
      <button class="btn ghost" data-action="quiz:mtest" data-op="stop">Test beenden</button></div>
    <p class="hint">Wer kein Bild oder keinen Ton hat, sieht auf dem eigenen Gerät, was zu prüfen ist. Der Test endet von selbst, sobald eine Frage aufgeht.</p>`;
}

/** Spielende: Rückmeldung zum Test, Tipps bei Problemen, Selbsttest. */
function mediaTestPlayerHTML(api, room, st) {
  const t = st.mtest;
  const self = `<button class="btn ghost" data-action="quiz:mtest-self">${P.selfTest ? 'Selbsttest schließen' : `${ICON.play} Nur bei mir testen`}</button>`;
  if (!t || st.phase === 'question') {
    return `<p class="muted small">Prüf vor dem Spiel, ob du Videos siehst und Ton hörst: Das Testvideo zeigt bunte Bewegung und piept jede Sekunde.</p><div class="row-wrap">${self}</div>`;
  }
  const key = Q.mediaTestKey(st);
  const mine = (P.mtestSent && P.mtestSent.key === key && P.mtestSent) || {};
  const q = (what, label) => `<div class="mt-q"><span>${label}</span>
    <button class="chip toggle-chip" data-action="quiz:mtest-answer" data-what="${what}" data-v="1" aria-pressed="${mine[what] === true}">${ICON.check} Ja</button>
    <button class="chip toggle-chip" data-action="quiz:mtest-answer" data-what="${what}" data-v="0" aria-pressed="${mine[what] === false}">${ICON.cross} Nein</button></div>`;
  const tips = [];
  if (mine.see === false) tips.push('Kein Bild: Lade die App neu (Menü → neu laden). Hilft das nicht, nimm einen aktuellen Browser (Chrome oder Safari).');
  if (mine.hear === false) tips.push('Kein Ton: Ist das Gerät stumm geschaltet (iPhone: Schalter an der Seite) oder die Lautstärke ganz unten? Sind Kopfhörer verbunden? Steht „Zum Abspielen tippen“ auf dem Video, tipp darauf.');
  return `<p class="stage-title">${esc(hostName(api, room))} testet Bild und Ton</p>
    ${q('see', 'Siehst du das bunte Testbild?')}${q('hear', 'Hörst du den Piepton?')}
    ${tips.length ? `<div class="notice warn">${tips.map((x) => `<p>${esc(x)}</p>`).join('')}<p>Danach kannst du es mit „Nur bei mir testen“ nochmal probieren.</p></div>` : ''}
    <div class="row-wrap">${self}</div>`;
}

// ---------- Duelle ----------

const duelName = (api, room, uid) => (uid === api.uid ? 'Du' : pname(api, room, uid));

function duelHeadHTML(api, room, st) {
  const d = st.duel;
  const side = (u) => `<div class="duel-side${d.winner === u ? ' won' : d.loser === u && d.stage === 'done' ? ' lost' : ''}"><span class="swatch ${colorOf(api, room, u)}"></span><strong>${esc(duelName(api, room, u))}</strong><span class="duel-score">${(st.scores || {})[u] || 0}</span></div>`;
  return `<div class="duel-head">${side(d.a)}<div class="duel-vs">${ICON.duel}<span>Einsatz ${d.stake}</span></div>${side(d.b)}</div>`;
}

/** Aufzählung: aufgedeckte Einträge (für alle) bzw. alle Einträge zum Antippen (Host). */
function duelItemsHTML(api, room, st, items = null) {
  const l = st.duel.list;
  const shown = new Map(Q.list(l.shown).map((x) => [x.i, x]));
  if (items) {
    return `<div class="duel-items">${items
      .map((t, i) => {
        const x = shown.get(i);
        return x
          ? `<span class="duel-item on" title="${esc(duelName(api, room, x.by))}"><span class="swatch ${colorOf(api, room, x.by)}"></span>${esc(t)}</span>`
          : `<button class="duel-item" data-action="quiz:duel-item" data-i="${i}">${esc(t)}</button>`;
      })
      .join('')}</div>`;
  }
  const list = Q.list(l.shown);
  return `<p class="muted small">${list.length} von ${l.total} genannt</p>${
    list.length ? `<div class="duel-items">${list.map((x) => `<span class="duel-item on"><span class="swatch ${colorOf(api, room, x.by)}"></span>${esc(x.text)}</span>`).join('')}</div>` : ''
  }`;
}

function duelTurnHTML(api, room, st, { host = false } = {}) {
  const d = st.duel;
  const l = d.list;
  if (d.stage === 'timeup') return `<p class="duel-turn timeup">Zeit um für ${esc(duelName(api, room, d.loser))}!${host ? '' : ` ${esc(hostName(api, room))} entscheidet.`}</p>`;
  if (l.done) return '<p class="duel-turn">Alle Einträge sind genannt.</p>';
  const mine = l.turn === api.uid;
  const starter = mine ? 'Du fängst an' : `${esc(pname(api, room, l.turn))} fängt an`;
  if (l.waiting) return `<p class="duel-turn${mine ? ' me' : ''}">Lest das Thema in Ruhe. ${starter}.${host ? '' : ` ${esc(hostName(api, room))} startet gleich.`}</p>`;
  if (l.startAt && api.b.now() < l.startAt) return `<p class="duel-turn${mine ? ' me' : ''}">${starter} – los in <span class="countdown" data-until="${l.startAt}"></span> s</p>`;
  const time = l.deadline ? `<span class="countdown" data-until="${l.deadline}"></span> s` : l.paused != null ? `pausiert (${Math.ceil(l.paused / 1000)} s)` : '';
  return `<p class="duel-turn${mine ? ' me' : ''}"><span class="swatch ${colorOf(api, room, l.turn)}"></span>${mine ? 'Du bist dran – sag laut einen Eintrag!' : `${esc(pname(api, room, l.turn))} ist dran`} <span class="duel-time">${time}</span></p>`;
}

/** Wer bei der nächsten Aufzählung anfängt: Host-Auswahl für dieses Duell, sonst wer gerade dran ist. */
const duelFirstOf = (d) => (H.duelFirst && H.duelFirst.id === d.id && [d.a, d.b].includes(H.duelFirst.uid) ? H.duelFirst.uid : d.list ? d.list.turn : d.a);

/** Host: Aufzählung oder Frage fürs Duell auswählen. */
function duelChooserHTML(api, room, st) {
  const d = st.duel;
  if (!H.quiz) return '<div class="notice warn"><p>Das Quiz liegt nicht auf diesem Gerät – ohne Quiz gibt es keine Aufzählungen und Duell-Fragen. Du kannst das Duell trotzdem mündlich entscheiden.</p></div>';
  const lists = playableLists(H.quiz);
  const qs = playableQuestions(H.quiz);
  const first = duelFirstOf(d);
  const usedL = new Set(Q.list(d.usedLists));
  return `<div class="stack-tight"><span class="field-label">Wer fängt an?</span><div class="segmented">${[d.a, d.b]
      .map((u) => `<button class="seg${first === u ? ' on' : ''}" data-action="quiz:duel-first" data-uid="${esc(u)}" aria-pressed="${first === u}">${esc(pname(api, room, u))}</button>`)
      .join('')}</div></div>
    <div class="stack-tight"><span class="field-label">Aufzählung</span>${
      lists.length
        ? `<div class="duel-pick">${lists
            .map((l) => `<button class="btn secondary" data-action="quiz:duel-list" data-i="${l.i}">${esc(l.title || 'Aufzählung')} <small>${l.items.length} Einträge, ${l.seconds} s${usedL.has(l.i) ? ', schon gespielt' : ''}</small></button>`)
            .join('')}</div>`
        : '<p class="muted small">Im Quiz sind keine Aufzählungen gespeichert (Editor → Duelle).</p>'
    }</div>
    <div class="stack-tight"><span class="field-label">Duell-Frage</span>${
      qs.length
        ? `<div class="duel-pick">${qs.map((x) => `<button class="btn secondary" data-action="quiz:duel-q" data-i="${x.i}">${esc(x.q.question.slice(0, 80))} <small>${esc(Q.QTYPE_LABEL[x.q.type] || '')}</small></button>`).join('')}</div>`
        : '<p class="muted small">Im Quiz sind keine Duell-Fragen gespeichert.</p>'
    }</div>`;
}

function duelQuestionHost(api, room, st) {
  const d = st.duel;
  const raw = H.quiz && H.quiz.duels && H.quiz.duels.questions[d.question.item];
  const question = raw ? playableDuelQ(raw) : null;
  const answers = duelAnswersOf(st);
  const sol = question ? solutionText(question) : '';
  const given = (u) => {
    if (d.revealed) return d.shown && d.shown[u] ? esc(givenText(d.question, d.shown[u])) : '<em>keine Antwort</em>';
    if (answers[u]) return `<em>abgegeben</em> – ${esc(givenText(d.question, Q.givenOf(d.question, answers[u])))}`;
    return '<em>überlegt …</em>';
  };
  const tip = question ? Q.duelSuggest(st, question, answers) : null;
  return `<div class="qcard"><p class="qtext">${esc(d.question.text)}</p>${
    d.question.options ? `<ol class="qoptions">${d.question.options.map((o, i) => `<li><span class="opt${question && Number(question.correct) === i ? ' right' : ''}"><span class="opt-letter">${'ABCDEF'[i]}</span>${esc(o)}</span></li>`).join('')}</ol>` : ''
  }
    ${question ? `<div class="host-solution"><span>Lösung (nur du)</span><strong>${esc(sol)}</strong></div>` : ''}</div>
    <ul class="buzz-live">${[d.a, d.b].map((u) => `<li><span class="swatch ${colorOf(api, room, u)}"></span>${esc(pname(api, room, u))}<span>${given(u)}</span></li>`).join('')}</ul>
    ${tip ? `<p class="duel-tip">Vorschlag: <strong>${esc(pname(api, room, tip))}</strong> gewinnt.</p>` : Object.keys(answers).length === 2 ? '<p class="muted small">Kein eindeutiger Vorschlag – du entscheidest (oder nimm eine weitere Frage).</p>' : ''}
    <div class="row-wrap">${d.revealed ? '' : '<button class="btn secondary" data-action="quiz:duel-reveal">Antworten und Lösung allen zeigen</button>'}</div>`;
}

/** Duell-Frage für das Spiel (leere Auswahl-Antworten weg). */
function playableDuelQ(raw) {
  const x = playableQuestions({ duels: { questions: [raw] } })[0];
  return x ? x.q : null;
}

/** Antworten der beiden auf die laufende Duell-Frage (nur Host). */
function duelAnswersOf(st) {
  const d = st.duel;
  const key = Q.duelKey(d);
  const out = {};
  [d.a, d.b].forEach((u) => {
    const a = H.inputs[u] && H.inputs[u].answer;
    if (a && a.key === key) out[u] = a;
  });
  return out;
}

function hostDuelHTML(api, room, st) {
  const d = st.duel;
  if (!d) {
    const holders = Q.duelHolders(st);
    const log = Q.list(st.duelLog);
    return `<div class="stack-tight"><h1>Duelle</h1><p class="muted">${
      holders.length ? 'Wer einen Duell-Joker hat, kann jetzt jemanden herausfordern – auf dem eigenen Gerät. Du kannst es auch für die Person tun.' : 'Alle Duell-Joker sind eingesetzt.'
    }</p></div>
      ${
        holders.length
          ? `<ul class="duel-holders">${holders
              .map((u) => `<li><span class="swatch ${colorOf(api, room, u)}"></span><strong>${esc(pname(api, room, u))}</strong><span class="muted small">${Q.duelsLeft(st, u)} Duell-Joker, ${(st.scores || {})[u] || 0} Punkte</span>
              <button class="btn ghost" data-action="quiz:duel-host" data-uid="${esc(u)}">Für ${esc(pname(api, room, u))} herausfordern</button></li>`)
              .join('')}</ul>`
          : ''
      }
      ${log.length ? `<section class="panel"><h2 class="section-title">Bisherige Duelle</h2><ul class="duel-log">${log.map((x) => `<li>${esc(duelLogLine(api, room, x))}</li>`).join('')}</ul></section>` : ''}
      <div class="row-wrap"><button class="btn primary" data-action="quiz:duels-done">${holders.length ? 'Duelle beenden – Endstand zeigen' : 'Endstand zeigen'}</button><button class="btn ghost" data-action="quiz:resume">Weiterspielen</button></div>
      ${holders.length ? '<p class="hint">Beendest du die Duelle, verfallen übrige Duell-Joker.</p>' : ''}`;
  }
  let body = '';
  if (d.stage === 'setup') {
    body = `<p class="stage-title">${esc(pname(api, room, d.a))} fordert ${esc(pname(api, room, d.b))} heraus. Was wird gespielt?</p>${duelChooserHTML(api, room, st)}
      <div class="row-wrap"><button class="btn ghost" data-action="quiz:duel-cancel">Abbrechen – Joker zurückgeben</button></div>`;
  } else if (d.stage === 'list' || d.stage === 'timeup') {
    const l = d.list;
    const raw = H.quiz && H.quiz.duels && H.quiz.duels.lists[l.item];
    const items = raw ? raw.items : null;
    const running = !!l.deadline;
    const timeup = d.stage === 'timeup';
    body = `<p class="stage-title">Aufzählung: ${esc(l.title || 'ohne Thema')}</p>${duelTurnHTML(api, room, st, { host: true })}
      ${
        timeup
          ? `<div class="notice warn"><p>${esc(pname(api, room, d.loser))} hat nichts mehr genannt. Duell vorbei?</p><div class="row-wrap">
            <button class="btn primary" data-action="quiz:duel-win" data-uid="${esc(d.loser === d.a ? d.b : d.a)}">Ja – ${esc(pname(api, room, d.loser === d.a ? d.b : d.a))} gewinnt</button>
            <button class="btn secondary" data-action="quiz:duel-time" data-op="add" data-s="5">Doch noch 5 s</button></div></div>`
          : ''
      }
      ${l.waiting ? '<div class="row-wrap"><button class="btn primary big" data-action="quiz:duel-go">Los (3, 2, 1 …)</button></div><p class="muted small">Die Zeit läuft erst, wenn du startest – so können alle das Thema lesen.</p>' : ''}
      <div class="duel-ctl">${
        !l.done && !timeup && !l.waiting
          ? `<button class="btn secondary" data-action="quiz:duel-time" data-op="${running ? 'pause' : 'resume'}">${running ? `${ICON.pause} Pause` : `${ICON.play} Weiter`}</button>
        <button class="btn ghost" data-action="quiz:duel-time" data-op="add" data-s="-5">−5 s</button><button class="btn ghost" data-action="quiz:duel-time" data-op="add" data-s="5">+5 s</button>`
          : ''
      }
        <label class="field small"><span>Zeit pro Zug</span><select data-duel-sec>${[5, 8, 10, 15, 20, 30, 45, 60].map((x) => `<option value="${x}" ${l.seconds === x ? 'selected' : ''}>${x} s</option>`).join('')}</select></label></div>
      <div class="row-wrap"><span class="muted small">Dran ist:</span>${[d.a, d.b]
        .map((u) => `<button class="btn ${l.turn === u ? 'primary' : 'ghost'}" data-action="quiz:duel-turn" data-uid="${esc(u)}">${esc(pname(api, room, u))}</button>`)
        .join('')}</div>
      <p class="muted small">Tipp auf das, was genannt wurde – es erscheint bei allen, und die andere Person ist dran.</p>
      ${items ? duelItemsHTML(api, room, st, items) : '<div class="notice warn"><p>Die Liste ist auf diesem Gerät nicht gespeichert.</p></div>'}
      ${l.done ? '<p class="muted">Liste aufgebraucht – nimm eine andere oder entscheide.</p>' : ''}`;
  } else if (d.stage === 'question') {
    body = `<p class="stage-title">Duell-Frage</p>${duelQuestionHost(api, room, st)}`;
  } else if (d.stage === 'done') {
    body = `<p class="stage-title">${esc(pname(api, room, d.winner))} gewinnt das Duell!</p>
      <p>${d.lost ? `${esc(pname(api, room, d.winner))} nimmt ${esc(pname(api, room, d.loser))} ${d.lost} Punkte ab.` : `${esc(pname(api, room, d.loser))} hatte keine Punkte zu verlieren.`}</p>
      <div class="row-wrap"><button class="btn primary" data-action="quiz:duel-close">Weiter</button></div>`;
  }
  const decide =
    ['list', 'question', 'timeup'].includes(d.stage)
      ? `<div class="stack-tight"><span class="field-label">Wer gewinnt?</span><div class="row-wrap">${[d.a, d.b]
          .map((u) => `<button class="btn judge ok" data-action="quiz:duel-win" data-uid="${esc(u)}">${esc(pname(api, room, u))} gewinnt</button>`)
          .join('')}</div></div>
        <div class="row-wrap"><button class="btn ghost" data-action="quiz:duel-switch">Andere Aufzählung oder Frage</button><button class="btn ghost" data-action="quiz:duel-cancel">Abbrechen – Joker zurückgeben</button></div>`
      : '';
  return `${duelHeadHTML(api, room, st)}<div class="stage-box">${body}</div>${decide}`;
}

function duelLogLine(api, room, x) {
  const n = (u) => (u === api.uid ? 'du' : pname(api, room, u));
  return `${n(x.a)} gegen ${n(x.b)} um ${x.stake}: ${n(x.winner)} ${x.winner === api.uid ? 'gewinnst' : 'gewinnt'}`;
}

function playerDuelHTML(api, room, st) {
  const d = st.duel;
  const me = api.uid;
  if (!d) {
    const holders = Q.duelHolders(st);
    const log = Q.list(st.duelLog);
    let body = '';
    if (Q.duelsLeft(st, me) > 0) {
      const rej = st.jrej && st.jrej[me] && st.jrej[me].id === P.duelSent ? st.jrej[me].why : '';
      const pending = P.duelSent && !rej && !(st.jseen && st.jseen[me] === P.duelSent);
      const others = Q.list(st.order).filter((u) => u !== me);
      const tgt = others.includes(P.duelTarget) ? P.duelTarget : null;
      const mine = (st.scores || {})[me] || 0;
      const theirs = tgt ? (st.scores || {})[tgt] || 0 : null;
      body = `<div class="stage-box mine"><p class="stage-title me">${ICON.duel} Du hast einen Duell-Joker!</p>
        <p>Fordere jemanden heraus und setz Punkte. Wer gewinnt, nimmt der anderen Person den Einsatz ab.</p>
        <span class="field-label">Wen forderst du heraus?</span>
        <div class="chips">${others
          .map((u) => `<button class="chip toggle-chip" data-action="quiz:duel-target" data-uid="${esc(u)}" aria-pressed="${tgt === u}"><span class="swatch ${colorOf(api, room, u)}"></span>${esc(pname(api, room, u))} <small>${(st.scores || {})[u] || 0}</small></button>`)
          .join('')}</div>
        <form class="answer-form" data-form="quiz-duel" autocomplete="off">
          <input data-keep="duel-stake" class="answer-input" name="stake" inputmode="numeric" placeholder="Einsatz (höchstens ${mine})" aria-label="Einsatz in Punkten" ${mine < 1 ? 'disabled' : ''}>
          <button class="btn primary" type="submit" ${!tgt || mine < 1 || pending ? 'disabled' : ''}>Herausfordern</button></form>
        ${tgt && theirs < mine ? `<p class="muted small">${esc(pname(api, room, tgt))} hat ${theirs} Punkte – mehr kannst du nicht gewinnen.</p>` : ''}
        ${mine < 1 ? '<p class="muted small">Du hast keine Punkte, die du setzen kannst.</p>' : ''}
        ${rej ? `<p class="form-error">${esc(rej)}</p>` : ''}${pending ? '<p class="muted small">Herausforderung wird gesendet …</p>' : ''}</div>`;
    } else if (holders.length) {
      body = `<div class="stage-box"><p class="stage-title">${esc(namesOf(api, room, holders))} ${holders.length > 1 ? 'haben' : 'hat'} einen Duell-Joker und ${holders.length > 1 ? 'überlegen' : 'überlegt'}, wen es trifft …</p></div>`;
    } else body = `<div class="stage-box"><p class="stage-title">Gleich kommt der Endstand.</p></div>`;
    return `<div class="stack-tight"><h1>Duelle</h1></div>${body}${log.length ? `<ul class="duel-log">${log.map((x) => `<li>${esc(duelLogLine(api, room, x))}</li>`).join('')}</ul>` : ''}`;
  }
  const inDuel = me === d.a || me === d.b;
  let body = '';
  if (d.stage === 'setup') body = `<p class="stage-title">${esc(duelName(api, room, d.a))} ${d.a === me ? 'forderst' : 'fordert'} ${d.b === me ? 'dich' : esc(pname(api, room, d.b))} heraus!</p><p class="muted">${esc(hostName(api, room))} wählt aus, was gespielt wird.</p>`;
  else if (d.stage === 'list' || d.stage === 'timeup') body = `<p class="stage-title">Aufzählung: ${esc(d.list.title || '')}</p>${duelTurnHTML(api, room, st)}${duelItemsHTML(api, room, st)}`;
  else if (d.stage === 'question') {
    const q = d.question;
    const key = Q.duelKey(d);
    const sent = P.duelAnswered[key] || (d.given && d.given[me]);
    let form = '';
    if (inDuel && !d.revealed) {
      if (sent) form = '<p class="stage-title">Abgegeben. Warte auf die andere Person.</p>';
      else if (q.type === 'choice') {
        form = `<ol class="qoptions pick">${q.options
          .map((o, i) => `<li><button class="opt${P.duelChoice === i ? ' on' : ''}" data-action="quiz:duel-choose" data-i="${i}" aria-pressed="${P.duelChoice === i}"><span class="opt-letter">${'ABCDEF'[i]}</span>${esc(o)}</button></li>`)
          .join('')}</ol><button class="btn primary big" data-action="quiz:duel-send" ${P.duelChoice == null ? 'disabled' : ''}>Antwort abgeben</button>`;
      } else {
        form = `<form class="answer-form${q.type === 'estimate' ? ' est' : ''}" data-form="quiz-duel-answer" autocomplete="off">
          <input data-keep="duel:${esc(key)}" class="answer-input" name="answer" ${q.type === 'estimate' ? 'inputmode="decimal"' : ''} maxlength="200" placeholder="${q.type === 'estimate' ? 'Deine Schätzung' : 'Deine Antwort'}" aria-label="Deine Antwort">${q.unit ? `<span class="est-unit">${esc(q.unit)}</span>` : ''}
          <button class="btn primary" type="submit">Abgeben</button></form>`;
      }
    }
    const shown = d.revealed
      ? `<ul class="buzz-live">${[d.a, d.b].map((u) => `<li><span class="swatch ${colorOf(api, room, u)}"></span>${esc(duelName(api, room, u))}<span>${d.shown && d.shown[u] ? esc(givenText(q, d.shown[u])) : '<em>keine Antwort</em>'}</span></li>`).join('')}</ul>
        ${d.solution ? `<p class="solution"><span>Lösung</span><strong>${esc(d.solution)}</strong></p>` : ''}`
      : !inDuel
        ? `<p class="muted small">${[d.a, d.b].map((u) => `${esc(pname(api, room, u))}: ${d.given && d.given[u] ? 'abgegeben' : 'überlegt …'}`).join(' · ')}</p>`
        : '';
    const opts = q.options && (!inDuel || sent || d.revealed) ? `<ol class="qoptions">${q.options.map((o, i) => `<li><span class="opt"><span class="opt-letter">${'ABCDEF'[i]}</span>${esc(o)}</span></li>`).join('')}</ol>` : '';
    body = `<p class="stage-title">Duell-Frage</p><p class="qtext">${esc(q.text)}</p>${opts}${form}${shown}`;
  } else if (d.stage === 'done') {
    const won = d.winner === me;
    body = `<p class="stage-title${won ? ' me' : ''}">${won ? 'Du gewinnst das Duell!' : `${esc(pname(api, room, d.winner))} gewinnt das Duell!`}</p>
      <p>${d.lost ? `${esc(duelName(api, room, d.winner))} ${won ? 'nimmst' : 'nimmt'} ${d.loser === me ? 'dir' : esc(pname(api, room, d.loser))} ${d.lost} Punkte ab.` : 'Es gab keine Punkte zu holen.'}</p>`;
  }
  return `${duelHeadHTML(api, room, st)}<div class="stage-box${inDuel ? ' mine' : ''}">${body}</div>`;
}

screens['quiz:hostDuel'] = {
  key: (api) => api.roomId,
  mount(el, api) {
    const room = roomOf(api);
    el.innerHTML = `${api.topbar({ tape: room.title || NAME })}<main class="screen duel-screen">
      <div data-slot="notice"></div><div data-slot="main"></div>
      <section class="panel"><h2 class="section-title">Punkte</h2><ol class="host-players" data-slot="players"></ol></section>
      <div class="row-wrap"><button class="btn ghost danger" data-action="quiz:close">Raum schließen</button></div></main>`;
    el.addEventListener('change', (e) => {
      if (e.target.matches('[data-duel-sec]')) mutate(api, (s) => Q.duelControl(s, { op: 'set', seconds: Number(e.target.value), now: api.b.now() }));
    });
  },
  update(el, api) {
    const room = roomOf(api);
    const st = stOf(api, room);
    setHTML(slot(el, 'notice'), hostNotice(api));
    setHTML(slot(el, 'main'), hostDuelHTML(api, room, st));
    setHTML(slot(el, 'players'), playerRowsHost(api, room, st));
    renderAtDuelStart(api, st);
  },
};

/** Nach dem 3-2-1 einmal neu zeichnen, damit „Du bist dran“ erscheint. */
function renderAtDuelStart(api, st) {
  const l = st && st.duel && st.duel.list;
  const wait = l && l.startAt ? l.startAt - api.b.now() : -1;
  if (wait > 0 && P.duelGoAt !== l.startAt) {
    P.duelGoAt = l.startAt;
    setTimeout(() => api.render(), wait + 60);
  }
}

screens['quiz:duel'] = {
  key: (api) => api.roomId,
  mount(el, api) {
    const room = roomOf(api);
    el.innerHTML = `${api.topbar({ tape: room.title || NAME })}<main class="screen duel-screen">
      <div data-slot="banner"></div><div data-slot="main"></div><div data-slot="scores"></div>
      <div class="row-wrap play-foot"><button class="btn ghost" data-action="quiz:leave">Raum verlassen</button></div></main>`;
  },
  update(el, api) {
    const room = roomOf(api);
    const st = room.st;
    setHTML(slot(el, 'banner'), hostOfflineNotice(api, room));
    setHTML(slot(el, 'main'), playerDuelHTML(api, room, st));
    setHTML(slot(el, 'scores'), scorebar(api, room, st));
    renderAtDuelStart(api, st);
  },
};

/** Host fordert für jemanden heraus: Gegner und Einsatz wählen. */
function openHostChallenge(api, uid) {
  const room = roomOf(api);
  const st = cur(api);
  if (!room || !st) return;
  const max = (st.scores || {})[uid] || 0;
  const others = Q.list(st.order).filter((u) => u !== uid);
  openSheet({
    title: `${pname(api, room, uid)} fordert heraus`,
    body: `<form class="stack-tight" data-sheet-form="duel" novalidate>
      <label class="field"><span>Gegen wen?</span><select name="target">${others.map((u) => `<option value="${esc(u)}">${esc(pname(api, room, u))} (${(st.scores || {})[u] || 0})</option>`).join('')}</select></label>
      <label class="field"><span>Einsatz (höchstens ${max})</span><input name="stake" type="number" min="1" max="${max}" inputmode="numeric" data-autofocus></label>
      <div class="sheet-actions"><button class="btn primary" type="submit">Duell starten</button></div></form>`,
    onSubmit(form, sh) {
      const target = form.target.value;
      const stake = Math.round(Number(form.stake.value));
      const why = Q.challengeBlocked(cur(api), uid, target, stake);
      if (why) return toast(why);
      sh.close();
      mutate(api, (s) => Q.challenge(s, uid, { target, stake, now: api.b.now(), byHost: true }));
    },
  });
}

// ---------- Host: Teams ----------

function openTeamMemberSheet(api, uid) {
  const room = roomOf(api);
  const st = cur(api);
  if (!room || !st) return;
  const t = Q.teamsOf(st);
  const mine = Q.teamOf(st, uid);
  const moves = t.list
    .filter((x) => !mine || x.id !== mine.id)
    .map((x) => `<button class="btn secondary" data-sa="move" data-to="${esc(x.id)}">In ${esc(teamName(st, x.id))} (${esc(namesOf(api, room, x.members))})</button>`)
    .join('');
  const swaps = t.list
    .filter((x) => !mine || x.id !== mine.id)
    .flatMap((x) => x.members)
    .map((u) => `<button class="chip" data-sa="swap" data-uid="${esc(u)}"><span class="swatch ${colorOf(api, room, u)}"></span>${esc(pname(api, room, u))}</button>`)
    .join('');
  openSheet({
    title: `${pname(api, room, uid)}${mine ? ` – ${teamName(st, mine.id)}` : ''}`,
    body: `<div class="stack">
      ${moves ? `<div class="sheet-actions">${moves}</div>` : ''}
      <div class="sheet-actions"><button class="btn ghost" data-sa="move" data-to="new">In ein neues Team</button></div>
      ${swaps ? `<div class="stack-tight"><span class="field-label">Tauschen mit</span><div class="chips">${swaps}</div></div>` : ''}
      <p class="hint">Geht auch während einer Frage – gewertet wird nach den Teams beim Übernehmen.${t.fixed ? ' Die Punkte bleiben bei der Person.' : ''}</p></div>`,
    onAction(action, b2, sh) {
      sh.close();
      if (action === 'move') mutate(api, (s) => Q.moveToTeam(s, uid, b2.dataset.to));
      if (action === 'swap') mutate(api, (s) => Q.swapTeams(s, uid, b2.dataset.uid));
    },
  });
}

async function setFixed(api, on) {
  if (on) return mutate(api, (s) => Q.setFixedTeams(s, true));
  openSheet({
    title: 'Feste Teams auflösen',
    body: `<p>Wie sollen die Punkte verteilt werden?</p>
      <div class="sheet-actions"><button class="btn primary" data-sa="earned">Jede Person behält ihre Punkte</button>
      <button class="btn secondary" data-sa="even">Teampunkte gleich aufteilen</button></div>
      <p class="hint">„Gleich aufteilen“: Jedes Mitglied bekommt denselben Anteil am Teamstand.</p>`,
    onAction(action, b2, sh) {
      sh.close();
      mutate(api, (s) => Q.setFixedTeams(s, false, { split: action === 'even' ? 'even' : 'earned' }));
    },
  });
}

function sendDuelAnswer(api, key, data) {
  P.duelAnswered[key] = true;
  api.b.sendInput(api.roomId, 'answer', data).catch(() => {
    delete P.duelAnswered[key];
    toast('Antwort konnte nicht gesendet werden. Versuch es nochmal.');
    api.render();
  });
  api.renderNow();
}

// ---------- Host: Spieler-Blatt ----------

function openPlayerSheet(api, uid) {
  const room = roomOf(api);
  if (!room || !isHost(api, room)) return;
  const st = cur(api);
  const order = Q.list(st.order);
  const i = order.indexOf(uid);
  const name = pname(api, room, uid);
  const score = (st.scores || {})[uid] || 0;
  const step = st.q ? st.q.value : 100;
  openSheet({
    title: name,
    body: `<form class="stack-tight" data-sheet-form="score" novalidate><label class="field"><span>Punkte</span>
        <input name="score" type="number" step="50" value="${score}" inputmode="numeric"></label>
        <div class="row-wrap"><button type="button" class="btn secondary" data-sa="add" data-d="${-step}">${fmtPoints(-step)}</button>
          <button type="button" class="btn secondary" data-sa="add" data-d="${step}">${fmtPoints(step)}</button>
          <button class="btn primary" type="submit">Punkte setzen</button></div></form>
      ${
        st.phase !== 'lobby'
          ? `<hr><div class="stack-tight"><h3>Joker von ${esc(name)}</h3><ul class="joker-set compact" data-jgive>${jokerGiveRows(api, room, st, uid)}</ul></div>`
          : ''
      }
      <hr>
      <div class="sheet-actions">
        ${st.phase !== 'lobby' && st.turn !== uid ? '<button class="btn secondary" data-sa="turn">Ist jetzt dran</button>' : ''}
        <div class="row-wrap"><button class="btn secondary" data-sa="up" ${i <= 0 ? 'disabled' : ''}>${ICON.up} Früher dran</button>
          <button class="btn secondary" data-sa="down" ${i < 0 || i >= order.length - 1 ? 'disabled' : ''}>${ICON.down} Später dran</button></div>
        <button class="btn ghost danger" data-sa="kick">Aus dem Raum entfernen</button>
      </div>`,
    onAction(action, btn, sh) {
      const refresh = (pickSkip = false) => {
        const list = sh.el.querySelector('[data-jgive]');
        if (list) list.innerHTML = jokerGiveRows(api, room, cur(api), uid, pickSkip);
      };
      if (jokerSheetAction(api, uid, action, btn, sh, refresh)) return;
      if (action === 'add') {
        H.tlManual = true;
        mutate(api, (s) => Q.addScore(s, uid, Number(btn.dataset.d), `${name} ${fmtPoints(Number(btn.dataset.d))}`));
        sh.close();
      }
      if (action === 'turn') {
        mutate(api, (s) => Q.setTurn(s, uid));
        sh.close();
      }
      if (action === 'up' || action === 'down') {
        mutate(api, (s) => Q.moveInOrder(s, uid, action === 'up' ? -1 : 1));
        sh.close();
      }
      if (action === 'kick') {
        sh.close();
        kickPlayer(api, api.roomId, uid);
      }
    },
    onSubmit(form, sh) {
      const raw = String(form.score.value).trim();
      const v = Number(raw);
      if (raw === '' || !Number.isFinite(v)) return toast('Gib eine Zahl ein.');
      H.tlManual = true;
      mutate(api, (s) => Q.setScore(s, uid, v, `${name} auf ${Math.round(v)}`));
      sh.close();
    },
  });
}

function jokerGiveRows(api, room, st, uid, pickSkip = false) {
  const left = Q.jokersLeft(st, uid);
  const when = st.phase === 'board' ? 'für die nächste Frage' : 'für diese Frage';
  const rows = Q.jokerTypesFor(st)
    .map((j) => {
      const block = j === 'skip' ? Q.hostJokerBlocked(st, uid, 'skip', Q.list(st.order).find((u) => u !== uid) || null) : Q.hostJokerBlocked(st, uid, j);
      const canUse = !block || (j === 'skip' && block === 'Diese Person antwortet gerade.');
      return `<li><span class="jk-ico">${jokerIcon(j)}</span><div class="jk-text"><strong>${esc(Q.JOKERS[j].name)}</strong></div>
      <div class="stepper"><button class="icon-btn small" data-sa="jgive" data-type="${j}" data-d="-1" ${left[j] > 0 ? '' : 'disabled'} aria-label="${esc(Q.JOKERS[j].name)} wegnehmen">${ICON.minus}</button>
      <output>${left[j]}</output><button class="icon-btn small" data-sa="jgive" data-type="${j}" data-d="1" aria-label="${esc(Q.JOKERS[j].name)} geben">${ICON.plus}</button></div>
      ${j !== 'swap' ? `<button class="btn ghost small" data-sa="juse" data-type="${j}" ${canUse && (st.phase === 'board' || st.phase === 'question') ? '' : 'disabled'} title="${esc(block || `${Q.JOKERS[j].name} ${when} einsetzen`)}">Einsetzen</button>` : ''}</li>`;
    })
    .join('');
  const targets = pickSkip
    ? `<li class="jk-targets"><span class="field-label">Wer soll aussetzen?</span><div class="chips">${Q.list(st.order)
        .filter((u) => u !== uid)
        .map((u) => {
          const why = Q.hostJokerBlocked(st, uid, 'skip', u);
          return `<button class="chip" type="button" data-sa="jskip" data-target="${esc(u)}" ${why ? `disabled title="${esc(why)}"` : ''}><span class="swatch ${colorOf(api, room, u)}"></span>${esc(pname(api, room, u))}</button>`;
        })
        .join('')}</div></li>`
    : '';
  const a = Q.activeJoker(st);
  const note = a
    ? `<p class="muted small">Es gilt schon ein Joker (${esc(jokerLine(api, room, { ...a, armed: a.when === 'next' }))}). Gib ihn zuerst zurück, dann kannst du einen anderen einsetzen.</p>`
    : `<p class="muted small">Einsetzen wirkt ${when}, auch wenn die App den Joker für unpassend hält. Hat die Person keinen mehr, ist er geschenkt.</p>`;
  const nd = Q.duelsLeft(st, uid);
  const duel = `<li><span class="jk-ico">${ICON.duel}</span><div class="jk-text"><strong>Duell-Joker</strong><span class="muted small">nur am Spielende</span></div>
      <div class="stepper"><button class="icon-btn small" data-sa="dgive" data-d="-1" ${nd > 0 ? '' : 'disabled'} aria-label="Duell-Joker wegnehmen">${ICON.minus}</button>
      <output>${nd}</output><button class="icon-btn small" data-sa="dgive" data-d="1" aria-label="Duell-Joker geben">${ICON.plus}</button></div></li>`;
  return `${rows}${duel}${targets}<li class="jk-note">${note}</li>`;
}

async function kickPlayer(api, roomId, uid, { silent = false } = {}) {
  const room = api.ctx.rooms && api.ctx.rooms[roomId];
  if (!room) return;
  if (!silent) {
    const ok = await confirmDialog({ title: `${pname(api, room, uid)} entfernen?`, text: 'Die Person fliegt aus dem Raum. Ihre Punkte bleiben gespeichert, falls sie wiederkommt.', ok: 'Entfernen', danger: true });
    if (!ok) return;
  }
  await api.b.write(`rooms/${roomId}/players/${uid}`, null).catch(() => toast('Das hat nicht geklappt.'));
}

async function leaveRoom(api, roomId, { silent = false } = {}) {
  const room = api.ctx.rooms && api.ctx.rooms[roomId];
  if (!room) return;
  if (isHost(api, room)) return closeRoom(api, roomId, { silent });
  if (!silent && room.st && room.st.phase !== 'lobby' && room.st.phase !== 'end') {
    const ok = await confirmDialog({ title: 'Raum verlassen?', text: 'Deine Punkte bleiben gespeichert, falls du zurückkommst.', ok: 'Verlassen', danger: true });
    if (!ok) return;
  }
  api.leaving();
  await api.b.write(`rooms/${roomId}/players/${api.uid}`, null).catch(() => toast('Das hat nicht geklappt.'));
}

async function closeRoom(api, roomId, { silent = false } = {}) {
  if (!silent) {
    const ok = await confirmDialog({ title: 'Raum schließen?', text: 'Das Spiel endet für alle.', ok: 'Schließen', danger: true });
    if (!ok) return;
  }
  api.leaving();
  engineStop();
  forgetMediaMap(roomId);
  tlForget(roomId);
  await api.b.deleteRoom(roomId).catch(() => toast('Das hat nicht geklappt.'));
}

async function hostQuiz(api, id) {
  const quiz = getQuiz(id);
  if (!quiz) return;
  if (!stats(quiz).filled) return toast('Das Quiz hat noch keine Fragen.');
  // Eigene alte Quiz-Räume aufräumen – sonst bleiben ihre Medien ewig in der Datenbank liegen.
  const mine = Object.entries(api.ctx.rooms || {}).filter(([, r]) => r && r.game === ID && r.host === api.uid);
  const running = mine.filter(([, r]) => r.st && r.st.phase !== 'lobby' && r.st.phase !== 'end' && Object.keys(r.players || {}).some((u) => api.isOnline(u)));
  if (running.length) {
    const ok = await confirmDialog({
      title: 'Laufendes Quiz schließen?',
      text: `„${running[0][1].title || NAME}“ läuft noch mit Leuten, die online sind. Wenn du ein neues Quiz hostest, wird es geschlossen.`,
      ok: 'Schließen und neu hosten',
      danger: true,
    });
    if (!ok) return;
  }
  for (const [oldId] of mine) {
    if (H.roomId === oldId) engineStop();
    forgetMediaMap(oldId);
    tlForget(oldId);
    await api.b.deleteRoom(oldId).catch(() => {});
  }
  const roomId = makeId();
  const room = { game: ID, host: api.uid, createdAt: api.b.now(), title: quiz.title, quizId: quiz.id, st: Q.musicClock(null, Q.newGame(quiz), api.b.now()) };
  try {
    await api.b.write(`rooms/${roomId}`, room);
    api.enterRoom(roomId);
  } catch (err) {
    console.error(err);
    toast('Der Raum konnte nicht geöffnet werden.');
  }
}

// ---------- Medien abgleichen ----------

function leavePlayerRoom() {
  clearTimeout(P.openTimer);
  stopCountdown();
  if (P.hostOff) P.hostOff();
  Object.assign(P, { hostOff: null, hostRoom: null, hostData: null, readySent: {} });
  stopPrefetch();
}

function syncQuestionMedia(api) {
  const room = roomOf(api);
  const st = room && stOf(api, room);
  const q = st && st.phase === 'question' && st.q;
  if (!q) return;
  const root = document.getElementById('app');
  const ctx = {
    api,
    roomId: api.roomId,
    now: () => api.b.now(),
    onReady(key) {
      if (isHost(api, room)) return;
      // Raster: bereit, wenn alle Bilder geladen sind
      if (q.media && q.media.kind === 'gallery' && key.startsWith(`${q.key}-g`)) {
        const n = Q.list(q.media.items).length;
        const done = root.querySelectorAll(`.qgallery[data-grid="${CSS.escape(q.key)}"] .qmedia[data-ready]`).length;
        if (done < n) return;
        key = q.key;
      }
      if (P.readySent[key] || key !== q.key) return;
      P.readySent[key] = true;
      api.b.sendInput(api.roomId, 'ready', { key }).catch(() => {});
    },
  };
  if (q.media && q.media.kind === 'gallery' && !q.media.pending) {
    Q.list(q.media.items).forEach((it, i) => syncMedia(root, it, `${q.key}-g${i}`, null, ctx));
  } else if (q.media && !q.media.pending) syncMedia(root, q.media, q.key, q.play, ctx);
  if (q.solMedia && !q.solMedia.pending) syncMedia(root, q.solMedia, q.key + '-sol', q.solPlay || null, ctx);
  Q.list(q.hints).forEach((h, i) => {
    if (h && h.media && !h.media.pending) syncMedia(root, h.media, `${q.key}-h${i}`, null, ctx);
  });
}

// Wiedergabe regelmäßig nachziehen (z. B. wenn ein Gerät kurz hängt)
setInterval(() => {
  if (window.__quizApi || document.querySelector('.view-quiz-hostGame')) {
    const api = window.__quizApi || window.__quizHostApi;
    if (api) syncQuestionMedia(api);
  }
}, 1000);

// ---------- Musik ----------

/** Spielt gerade ein Video oder Ton der Frage (oder der Ton-Test)? Dann macht die Musik Pause. */
function mediaPlaying(api, st) {
  const q = st.phase === 'question' && st.q;
  if (q) {
    const playable = (m) => m && !m.pending && ['video', 'audio', 'youtube'].includes(m.kind);
    if (playable(q.media) && playInfo(api, q, 'media').playing) return true;
    if (playable(q.solMedia) && playInfo(api, q, 'sol').playing) return true;
  }
  // Ton-Test und alles andere, was hier gerade hörbar läuft
  return [...document.querySelectorAll('#app video, #app audio')].some((el) => !el.paused && !el.ended && !el.muted && el.currentTime > 0);
}

// ---------- Spiel-Definition ----------

const QUIZ = {
  id: ID,
  name: NAME,
  tagline: 'Fragen-Board im Jeopardy-Stil mit Buzzer. Du moderierst, die anderen raten.',
  art: () =>
    `<div class="art-quiz">${[100, 200, 300, 200, 400, 300]
      .map((v, i) => `<span class="${i === 4 ? 'lit' : ''}">${v}</span>`)
      .join('')}</div>`,
  cardButtons: () => '<button class="btn primary" data-action="quiz:library">Quiz hosten</button>',
  screens,

  isIn: (room, uid) => !!room && (room.host === uid || !!(room.players && room.players[uid])),
  cams: true, // Kamerabilder in der Spielerliste

  roomSummary(api, room) {
    const n = Object.keys(room.players || {}).length;
    const phase = room.st && room.st.phase;
    return {
      title: `${room.title || NAME} mit ${api.memberName(room.host)}`,
      meta: `${n} ${n === 1 ? 'Person' : 'Leute'}${phase === 'lobby' ? ', wartet auf Start' : phase === 'end' ? ', vorbei' : ', läuft'}`,
      joinLabel: 'Beitreten',
    };
  },

  /** Welche Musik gerade passt (siehe core/music.js); duck = Video/Ton der Frage läuft. */
  musicFor(api, room, roomId) {
    const st = stOf(api, room) || {};
    const p = st.mus && st.mus.p;
    return {
      slot: Q.musicSlot(st),
      duck: mediaPlaying(api, st),
      pos: Q.musicPos(st, api.b.now()),
      seed: roomId,
      paused: !!p,
      pausedBy: typeof p === 'string' ? p : null,
    };
  },

  /** Musik für alle anhalten oder weiterlaufen lassen – nur der Host (er leitet die Quizwand). */
  async musicPause(api, room, roomId, on) {
    if (!isHost(api, room) || H.roomId !== roomId) return;
    H.tlSkip = true; // kein Eintrag im Verlauf
    await mutate(api, (s) => Q.musicHold(s, on, api.b.now(), api.uid));
  },

  screenFor(api, room) {
    const st = room.st || {};
    if (isHost(api, room)) return st.phase === 'lobby' ? 'quiz:hostLobby' : st.phase === 'end' ? 'quiz:end' : st.phase === 'duel' ? 'quiz:hostDuel' : 'quiz:hostGame';
    return st.phase === 'lobby' ? 'quiz:lobby' : st.phase === 'end' ? 'quiz:end' : st.phase === 'duel' ? 'quiz:duel' : 'quiz:play';
  },

  localScreenFor(api, route) {
    if (route.view === 'editor' && E.quizId) return 'quiz:editor';
    if (route.view === 'duels' && E.quizId) return 'quiz:e-duels';
    return 'quiz:library';
  },

  async joinRoom(api, roomId, room) {
    const players = (room && room.players) || {};
    try {
      await api.b.write(`rooms/${roomId}/players/${api.uid}`, { name: api.myName(), joinedAt: api.b.now(), color: freeColor(players) });
      api.enterRoom(roomId);
    } catch (err) {
      console.error(err);
      toast('Beitreten hat nicht geklappt.');
    }
  },

  leave: leaveRoom,
  kick: kickPlayer,

  async rename(api, roomId, name) {
    const room = api.ctx.rooms && api.ctx.rooms[roomId];
    if (room && room.players && room.players[api.uid]) await api.b.write(`rooms/${roomId}/players/${api.uid}/name`, name);
  },

  onRoom(api, roomId, prev, next) {
    if (!next) {
      if (H.roomId === roomId) engineStop();
      if (P.hostRoom === roomId) leavePlayerRoom();
      keepScreenOn(false);
      return;
    }
    const st = next.st || {};
    // Joker-Ansage für alle
    const lastJ = Q.list(st.jlog).slice(-1)[0];
    if (lastJ && lastJ.id !== P.jlogSeen) {
      const fresh = P.jlogSeen !== null && api.b.now() - lastJ.at < JLOG_MS;
      P.jlogSeen = lastJ.id;
      if (fresh) {
        sound('joker');
        announce(jokerLine(api, next, lastJ));
        setTimeout(() => api.render(), JLOG_MS + 100);
      }
    } else if (!lastJ && P.jlogSeen === null) P.jlogSeen = '';
    if (isHost(api, next)) {
      engineStart(api, roomId, next);
      mutate(api, (s) => Q.syncPlayers(s, next.players || {}));
      processInputs(api);
    } else {
      startPrefetch(api, roomId);
      if (P.hostRoom !== roomId) {
        if (P.hostOff) P.hostOff();
        P.hostRoom = roomId;
        P.hostData = null;
        P.hostOff = api.b.watch(`inputs/${roomId}/${api.uid}/host`, (v) => {
          P.hostData = v || null;
          api.render();
        });
      }
      const rej = st.jrej && st.jrej[api.uid];
      if (rej && rej.id === P.jokerSent && P.rejSeen !== rej.id) {
        P.rejSeen = rej.id;
        P.jusing = null;
        P.bpending = false;
        toast(`${rej.why} Der Joker bleibt dir.`);
      }
      if (P.bpending && (st.jarm ? st.jarm.id === P.jokerSent : st.phase !== 'board')) P.bpending = false;
      if (st.phase !== 'board') P.bsel = null;
      // Fängt jemand an zu spicken, geht auch schon Getipptes raus
      if (st.q && st.q.stage === 'all' && Object.keys((st.fx && st.fx.peek) || {}).some((u) => u !== api.uid)) {
        const input = document.querySelector('.answer-input');
        if (input && input.value) sendDraft(api, { text: String(input.value).slice(0, 200) });
        else if (st.q.type === 'choice' && P.choice != null && P.choiceKey === `${st.q.key}:${st.q.attempt}`) sendDraft(api, { choice: P.choice });
      }
      // Joker-Runde beginnt: wer einen passenden Joker hat, bekommt einen Hinweis
      const jr = st.phase === 'question' && st.q && st.q.stage === 'joker' ? roundOf(st.q) : null;
      if (jr && jr !== P.jroundSeen) {
        P.jroundSeen = jr;
        P.jsel = null;
        if (!st.q.joker && Q.usableJokers(st, api.uid).length) {
          sound('jround');
          vibrate(60);
          announce('Joker-Runde: Willst du für diese Frage einen Joker einsetzen?');
        }
      }
      syncBuzzer(api, next);
      const q = st.q;
      // Ton, wenn man dran ist oder ein Ergebnis kommt
      if (st.phase === 'board' && st.turn === api.uid && P.lastTurnAlert !== `${st.v}:${st.turn}` && (!prev || !prev.st || prev.st.turn !== api.uid || prev.st.phase !== 'board')) {
        P.lastTurnAlert = `${st.v}:${st.turn}`;
        sound('turn');
        vibrate([100, 60, 100]);
        announce(st.rules && st.rules.pickBy === 'turn' ? 'Du bist dran – wähl eine Frage.' : `Du bist dran – sag ${hostName(api, next)}, welche Frage du willst.`);
      }
      if (q && q.stage === 'answer' && q.answering === api.uid && !(prev && prev.st && prev.st.q && prev.st.q.stage === 'answer' && prev.st.q.answering === api.uid && prev.st.q.attempt === q.attempt)) {
        sound('turn');
        vibrate([80, 50, 80]);
        announce('Du antwortest!');
      }
      const res = q && Q.list(q.results).filter((r) => r.uid === api.uid);
      const resKey = q && res.length ? `${q.key}:${res.length}` : null;
      if (resKey && resKey !== P.lastResultKey) {
        P.lastResultKey = resKey;
        sound(res[res.length - 1].ok ? 'right' : 'wrong');
      }
    }
    if (prev && prev.st && prev.st.phase !== st.phase) closeSheets();
    keepScreenOn(st.phase === 'board' || st.phase === 'question');
  },

  onStatus(api) {
    const room = roomOf(api);
    if (room && isHost(api, room)) api.render();
  },

  onReset() {
    engineStop();
    leavePlayerRoom();
  },

  afterRender(api) {
    fitGrids();
    syncQuestionMedia(api);
    animateQuiz(api);
  },

  forms: {
    'quiz-duel': (api, form) => {
      const room = roomOf(api);
      const st = room && room.st;
      if (!st || !P.duelTarget) return toast('Wähl zuerst aus, wen du herausforderst.');
      const stake = Math.round(Q.parseNumber(form.stake.value));
      const why = Q.challengeBlocked(st, api.uid, P.duelTarget, stake);
      if (why) return toast(why);
      const id = makeId();
      P.duelSent = id;
      api.b.sendInput(api.roomId, 'joker', { id, type: 'duel', target: P.duelTarget, stake }).catch(() => {
        P.duelSent = null;
        toast('Die Herausforderung konnte nicht gesendet werden.');
        api.render();
      });
      api.renderNow();
    },
    'quiz-duel-answer': (api, form) => {
      const room = roomOf(api);
      const d = room && room.st && room.st.duel;
      if (!d || !d.question) return;
      const text = String(form.answer.value || '').trim();
      if (!text) return toast('Schreib zuerst eine Antwort.');
      const key = Q.duelKey(d);
      const data = { key, text };
      if (d.question.type === 'estimate') {
        const n = Q.parseNumber(text);
        if (!Number.isFinite(n)) return toast('Gib eine Zahl ein, z. B. 1.250 oder 3,5.');
        data.num = n;
      }
      sendDuelAnswer(api, key, data);
    },
    'quiz-answer': (api, form) => {
      const room = roomOf(api);
      const q = room && room.st && room.st.q;
      if (!q) return;
      const text = String(form.answer.value || '').trim();
      if (!text) return toast('Schreib zuerst eine Antwort.');
      const data = { key: q.key, attempt: q.attempt, text };
      if (q.type === 'estimate') {
        const n = Q.parseNumber(text);
        if (!Number.isFinite(n)) return toast('Gib eine Zahl ein, z. B. 1.250 oder 3,5.');
        data.num = n;
      }
      const k = `${q.key}:${q.attempt}`;
      P.sent[k] = true;
      P.sentText[k] = q.type === 'estimate' ? `${Q.fmtNumber(data.num)}${q.unit ? ' ' + q.unit : ''}` : text;
      P.sentRaw[k] = text;
      delete P.editing[k];
      api.b.sendInput(api.roomId, 'answer', data).catch(() => {
        delete P.sent[k];
        toast('Antwort konnte nicht gesendet werden. Versuch es nochmal.');
        api.render();
      });
      api.renderNow();
    },
  },

  actions: {
    ...studioActions,
    'quiz:host': (api, btn) => hostQuiz(api, btn.dataset.id),
    // Host
    'quiz:shuffle': (api) => mutate(api, (s) => Q.shuffleOrder(s)),
    'quiz:rule': (api, btn) => {
      const rule = btn.dataset.rule;
      let value = btn.dataset.value;
      if (value === 'true' || value === 'false') value = value === 'true';
      else if (rule === 'answerTime') value = Number(value);
      mutate(api, (s) => Q.setRule(s, rule, value));
    },
    'quiz:after-wrong': (api, btn) => mutate(api, (s) => Q.setAfterWrong(s, btn.dataset.value)),
    'quiz:start': (api) => mutate(api, (s) => Q.startGame(s, { now: api.b.now() })),
    'quiz:host-pick': (api, btn) => pickFlow(api, Number(btn.dataset.b), Number(btn.dataset.c), Number(btn.dataset.r)),
    'quiz:intro-go': (api) => {
      const i = cur(api) && cur(api).intro;
      if (!i) return;
      H.tlSkip = true; // „Erklärung geschlossen“ und „Frage gewählt“ sind ein Schritt
      mutate(api, (s) => Q.closeIntro(s));
      revealTile(api, i.b, i.c, i.r);
    },
    // Abbrechen: Die Erklärung kommt beim nächsten Mal wieder. Über „?“ gezeigt: gilt als gelesen.
    'quiz:intro-back': (api) => mutate(api, (s) => Q.closeIntro(s, { seen: !!(s.intro && s.intro.only) })),
    'quiz:intro-show': (api, btn) => {
      // Erklärung einer Kategorie jederzeit zeigen (ohne Frage): Host-Knopf am Kategorienamen
      const b = Number(btn.dataset.b);
      const c = Number(btn.dataset.c);
      const cat = H.quiz && H.quiz.boards[b] && H.quiz.boards[b].categories[c];
      const st = cur(api);
      if (!cat || !String(cat.intro || '').trim() || !st || st.phase !== 'board' || st.intro) return;
      mutate(api, (s) => ({ ...s, intro: { b, c, r: -1, cat: cat.name, value: null, text: String(cat.intro).slice(0, 2000), at: api.b.now(), only: true }, v: (s.v || 0) + 1 }));
    },
    'quiz:time-end': (api) => mutate(api, (s) => Q.endAfterTime(s, { now: api.b.now() })),
    'quiz:tl-restore': async (api, btn) => {
      const e = H.timeline.find((x) => String(x.id) === btn.dataset.id);
      if (!e) return;
      const ok = await confirmDialog({ title: 'Zu diesem Stand zurück?', text: `„${e.label}“ (${new Date(e.at).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}). Alles danach wird für alle zurückgenommen. Du kannst auch wieder vorspringen – der jetzige Stand bleibt im Verlauf.`, ok: 'Zurückspringen' });
      if (ok) tlRestore(api, e);
    },
    'quiz:used-tile': async (api, btn) => {
      const ok = await confirmDialog({ title: 'Feld wieder öffnen?', text: 'Die Frage kann dann noch einmal gewählt werden. Vergebene Punkte bleiben, wie sie sind.', ok: 'Wieder öffnen' });
      if (ok) mutate(api, (s) => Q.reopenTile(s, btn.dataset.key));
    },
    'quiz:board': (api, btn) => mutate(api, (s) => Q.switchBoard(s, Number(btn.dataset.b))),
    'quiz:next-board': (api) => mutate(api, (s) => Q.switchBoard(s, s.board + 1)),
    'quiz:quick': (api, btn) => quickJudge(api, btn.dataset.ok === '1'),
    'quiz:skip': (api) => mutate(api, (s) => Q.skipQuestion(s, { now: api.b.now() })),
    'quiz:put-back': (api) => putBackFully(api),
    'quiz:buzz-allow': (api, btn) => mutate(api, (s) => Q.setBuzzAllowed(s, btn.dataset.uid, btn.dataset.on === '1')),
    'quiz:buzz-return': (api) => mutate(api, (s) => Q.returnBuzz(s, { now: api.b.now(), window: windowFor(api, s) })),
    'quiz:jokers': (api, btn) => openJokerGiveSheet(api, btn.dataset.uid),
    'quiz:open-now': (api) => mutate(api, (s) => Q.openBuzzerNow(s, { now: api.b.now() })),
    'quiz:to-review': (api) => mutate(api, (s) => Q.toReview(s)),
    'quiz:verdict': (api, btn) => {
      const uid = btn.dataset.uid;
      const ok = btn.dataset.ok === '1';
      H.verdicts[uid] = H.verdicts[uid] === ok ? null : ok;
      delete H.custom[uid];
      api.renderNow();
    },
    'quiz:custom': (api, btn) => {
      const uid = btn.dataset.uid;
      const room = roomOf(api);
      openSheet({
        title: `Punkte für ${pname(api, room, uid)}`,
        body: `<form class="stack-tight" data-sheet-form="custom" novalidate><label class="field"><span>Punkte für diese Frage (auch minus)</span>
          <input name="pts" type="number" step="50" value="" inputmode="numeric" data-autofocus></label>
          <div class="sheet-actions"><button class="btn primary" type="submit">Übernehmen</button><button class="btn ghost" type="button" data-sa="reset">Wieder Vorschlag nehmen</button></div></form>`,
        onAction(action, b2, sh) {
          if (action === 'reset') {
            delete H.custom[uid];
            sh.close();
            api.renderNow();
          }
        },
        onSubmit(form, sh) {
          const v = Number(form.pts.value);
          if (!Number.isFinite(v) || form.pts.value === '') return toast('Gib eine Zahl ein.');
          H.custom[uid] = Math.round(v);
          if (!(uid in H.verdicts) || H.verdicts[uid] == null) H.verdicts[uid] = v > 0;
          sh.close();
          api.renderNow();
        },
      });
    },
    'quiz:apply': (api) => applyReview(api),
    'quiz:solution': (api) =>
      mutate(api, (s) => {
        const question = questionOf(s);
        const extra = question && question.type === 'estimate' && question.number != null ? { target: Number(question.number) } : null;
        return Q.showSolution(s, solutionText(question), question ? publicMedia(question.solutionMedia) : null, extra);
      }),
    'quiz:media': (api, btn) => {
      const which = btn.dataset.which === 'sol' ? 'sol' : 'media';
      const q = cur(api) && cur(api).q;
      if (!q) return;
      const dur = durOf(which === 'sol' ? `${q.key}-sol` : q.key);
      mutate(api, (s) => Q.setPlay(s, { state: btn.dataset.op, which, delta: Number(btn.dataset.d) || 0, dur, now: api.b.now() }));
    },
    'quiz:hint': (api) => revealHints(api),
    'quiz:hints-rest': (api) => revealHints(api, { rest: true }),
    'quiz:timer': (api, btn) => mutate(api, (s) => Q.changeDeadline(s, { now: api.b.now(), op: btn.dataset.op, seconds: Number(btn.dataset.s) || 10 })),
    // Ton- und Videotest
    'quiz:mtest': (api, btn) => {
      const now = api.b.now();
      const op = btn.dataset.op;
      mutate(api, (s) => (op === 'start' ? Q.startMediaTest(s, { now }) : op === 'again' ? Q.replayMediaTest(s, { now }) : Q.stopMediaTest(s)));
    },
    'quiz:mtest-self': (api) => {
      P.selfTest = !P.selfTest;
      api.renderNow();
    },
    'quiz:mtest-answer': (api, btn) => {
      const room = roomOf(api);
      const key = room && Q.mediaTestKey(room.st);
      if (!key) return;
      const prev = P.mtestSent && P.mtestSent.key === key ? P.mtestSent : { key };
      const next = { ...prev, [btn.dataset.what === 'hear' ? 'hear' : 'see']: btn.dataset.v === '1' };
      P.mtestSent = next;
      api.b.sendInput(api.roomId, 'ready', next).catch(() => toast('Die Rückmeldung konnte nicht gesendet werden.'));
      api.renderNow();
    },
    // Teams
    'quiz:team-roll': async (api) => {
      const t = Q.teamsOf(cur(api));
      if (t.fixed && !(await confirmDialog({ title: 'Feste Teams neu auslosen?', text: 'Die Punkte bleiben bei den Personen. Ab jetzt zählen sie für die neuen Teams.', ok: 'Neu auslosen' }))) return;
      mutate(api, (s) => Q.rollTeams(s));
    },
    'quiz:team-size': (api, btn) => mutate(api, (s) => Q.setTeamOption(s, 'size', Q.teamsOf(s).size + Number(btn.dataset.d))),
    'quiz:team-keep': (api, btn) => mutate(api, (s) => Q.setTeamOption(s, 'keep', btn.dataset.value === 'true')),
    'quiz:team-fixed': (api, btn) => setFixed(api, btn.dataset.value === 'true'),
    'quiz:team-clear': (api) => mutate(api, (s) => Q.clearTeams(s)),
    'quiz:team-member': (api, btn) => openTeamMemberSheet(api, btn.dataset.uid),
    'quiz:team-verdict': (api, btn) => {
      const team = Q.teamsOf(cur(api)).list.find((x) => x.id === btn.dataset.team);
      if (!team) return;
      const ok = btn.dataset.ok === '1';
      team.members.forEach((u) => {
        H.verdicts[u] = ok;
        delete H.custom[u];
      });
      api.renderNow();
    },
    'quiz:relay-pick': (api, btn) => {
      const q = cur(api).q;
      if (!q || q.stage !== 'relay') return;
      mutate(api, (s) => Q.relayPick(s, q.relay.presser, btn.dataset.uid, { now: api.b.now(), force: true }));
    },
    'quiz:relay': (api, btn) => {
      const q = roomOf(api) && roomOf(api).st.q;
      if (!q || q.stage !== 'relay') return;
      api.b.sendInput(api.roomId, 'joker', { id: makeId(), type: 'relay', target: btn.dataset.uid, key: q.key }).catch(() => toast('Das hat nicht geklappt. Versuch es nochmal.'));
      btn.classList.add('picked');
    },
    // Duelle (Host)
    'quiz:duel-host': (api, btn) => openHostChallenge(api, btn.dataset.uid),
    'quiz:duel-first': (api, btn) => {
      const d = cur(api).duel;
      if (d) H.duelFirst = { id: d.id, uid: btn.dataset.uid };
      api.renderNow();
    },
    'quiz:duel-list': (api, btn) => {
      const l = H.quiz && H.quiz.duels && H.quiz.duels.lists[Number(btn.dataset.i)];
      if (!l || !l.items.length) return;
      closeSheets();
      const st = cur(api);
      const first = st.duel ? duelFirstOf(st.duel) : null;
      mutate(api, (s) => {
        const n = Q.startDuelList(s, { item: Number(btn.dataset.i), title: l.title, total: l.items.length, seconds: l.seconds, first, now: api.b.now() });
        return n === s ? s : { ...n, duel: { ...n.duel, usedLists: [...new Set([...Q.list(s.duel.usedLists), Number(btn.dataset.i)])] } };
      });
    },
    'quiz:duel-q': (api, btn) => {
      const raw = H.quiz && H.quiz.duels && H.quiz.duels.questions[Number(btn.dataset.i)];
      const question = raw && playableDuelQ(raw);
      if (!question) return;
      closeSheets();
      mutate(api, (s) => Q.startDuelQuestion(s, { item: Number(btn.dataset.i), question, now: api.b.now() }));
    },
    'quiz:duel-switch': (api) => {
      const room = roomOf(api);
      const sh = openSheet({ title: 'Was wird als Nächstes gespielt?', wide: true, body: `<div class="stack">${duelChooserHTML(api, room, cur(api))}</div>` });
      // Knöpfe im Blatt lösen die normalen Aktionen aus (die globale Klick-Verarbeitung lässt Blätter aus)
      sh.el.addEventListener('click', (e) => {
        const b = e.target.closest('[data-action]');
        const fn = b && QUIZ.actions[b.dataset.action];
        if (!fn) return;
        e.preventDefault();
        fn(api, b);
        if (b.dataset.action === 'quiz:duel-first') {
          sh.el.querySelectorAll('[data-action="quiz:duel-first"]').forEach((x) => {
            x.classList.toggle('on', x === b);
            x.setAttribute('aria-pressed', String(x === b));
          });
        }
      });
    },
    'quiz:duel-item': (api, btn) => {
      const st = cur(api);
      const l = st.duel && st.duel.list;
      const raw = l && H.quiz && H.quiz.duels && H.quiz.duels.lists[l.item];
      const i = Number(btn.dataset.i);
      if (!raw || raw.items[i] == null) return;
      mutate(api, (s) => Q.revealDuelItem(s, { i, text: raw.items[i], now: api.b.now() }));
    },
    'quiz:duel-go': (api) => mutate(api, (s) => Q.duelGo(s, { now: api.b.now() })),
    'quiz:duel-time': (api, btn) => mutate(api, (s) => Q.duelControl(s, { op: btn.dataset.op, seconds: Number(btn.dataset.s) || 0, now: api.b.now() })),
    'quiz:duel-turn': (api, btn) => mutate(api, (s) => Q.duelControl(s, { op: 'turn', uid: btn.dataset.uid, now: api.b.now() })),
    'quiz:duel-reveal': (api) => {
      const st = cur(api);
      const d = st.duel;
      if (!d || !d.question) return;
      const raw = H.quiz && H.quiz.duels && H.quiz.duels.questions[d.question.item];
      const question = raw && playableDuelQ(raw);
      mutate(api, (s) => Q.duelReveal(s, { answers: duelAnswersOf(s), solution: question ? solutionText(question) : '' }));
    },
    'quiz:duel-win': async (api, btn) => {
      const room = roomOf(api);
      const d = cur(api).duel;
      if (!d) return;
      const w = btn.dataset.uid;
      const ok = await confirmDialog({ title: `${pname(api, room, w)} gewinnt?`, text: `${pname(api, room, w)} nimmt ${pname(api, room, w === d.a ? d.b : d.a)} bis zu ${d.stake} Punkte ab.`, ok: 'Ja, so ist es' });
      if (ok) mutate(api, (s) => Q.finishDuel(s, { winner: w, now: api.b.now() }));
    },
    'quiz:duel-cancel': async (api) => {
      const ok = await confirmDialog({ title: 'Duell abbrechen?', text: 'Niemand gewinnt oder verliert etwas. Der Duell-Joker geht zurück.', ok: 'Abbrechen' });
      if (ok) mutate(api, (s) => Q.cancelDuel(s));
    },
    'quiz:duel-close': (api) => mutate(api, (s) => Q.closeDuel(s)),
    'quiz:duels-done': async (api) => {
      const st = cur(api);
      if (Q.duelHolders(st).length && !(await confirmDialog({ title: 'Duelle beenden?', text: 'Übrige Duell-Joker verfallen. Alle sehen den Endstand.', ok: 'Beenden' }))) return;
      mutate(api, (s) => Q.finishDuels(s, { now: api.b.now() }));
    },
    // Duelle (Spielende)
    'quiz:duel-target': (api, btn) => {
      P.duelTarget = P.duelTarget === btn.dataset.uid ? null : btn.dataset.uid;
      api.renderNow();
    },
    'quiz:duel-choose': (api, btn) => {
      P.duelChoice = Number(btn.dataset.i);
      api.renderNow();
    },
    'quiz:duel-send': (api) => {
      const room = roomOf(api);
      const d = room && room.st && room.st.duel;
      if (!d || !d.question || P.duelChoice == null) return;
      const key = Q.duelKey(d);
      sendDuelAnswer(api, key, { key, choice: P.duelChoice });
      P.duelChoice = null;
    },
    'quiz:jset': (api, btn) => mutate(api, (s) => Q.setJokerSet(s, btn.dataset.type, ((s.jokers && s.jokers.set && s.jokers.set[btn.dataset.type]) || 0) + Number(btn.dataset.d))),
    'quiz:joker': (api, btn) => openJokerSheet(api, btn.dataset.type),
    'quiz:open-question': (api) => openTile(api),
    'quiz:joker-more': (api) => mutate(api, (s) => Q.extendJokerRound(s, { now: api.b.now(), seconds: 10 })),
    'quiz:jsel': (api, btn) => {
      const q = roomOf(api) && roomOf(api).st.q;
      if (!q || q.stage !== 'joker') return;
      const round = roundOf(q);
      const type = btn.dataset.type;
      P.jsel = P.jsel && P.jsel.round === round && P.jsel.type === type ? null : { round, type, target: null };
      api.renderNow();
    },
    'quiz:jtarget': (api, btn) => {
      if (!P.jsel) return;
      P.jsel = { ...P.jsel, target: P.jsel.target === btn.dataset.uid ? null : btn.dataset.uid };
      api.renderNow();
    },
    'quiz:juse': (api) => sendJoker(api),
    'quiz:jpass': (api) => passJokerRound(api),
    'quiz:jmode': (api, btn) => mutate(api, (s) => Q.setJokerMode(s, btn.dataset.mode)),
    'quiz:jreturn': async (api) => {
      const st = cur(api);
      const a = st && Q.activeJoker(st);
      if (!a) return;
      const scored = st.q && Q.list(st.q.results).length;
      const ok = await confirmDialog({
        title: 'Joker zurückgeben?',
        text: `${pname(api, roomOf(api), a.uid)} bekommt den Joker ${Q.JOKERS[a.type].name} zurück, und er wirkt nicht mehr.${scored ? ' Schon vergebene Punkte bleiben – korrigier sie bei Bedarf.' : ''}`,
        ok: 'Zurückgeben',
      });
      if (ok) mutate(api, (s) => Q.hostReturnJoker(s, { now: api.b.now() }));
    },
    'quiz:bsel': (api, btn) => {
      const type = btn.dataset.type;
      P.bsel = P.bsel && P.bsel.type === type ? null : { type, target: null };
      api.renderNow();
    },
    'quiz:btarget': (api, btn) => {
      if (!P.bsel) return;
      P.bsel = { ...P.bsel, target: P.bsel.target === btn.dataset.uid ? null : btn.dataset.uid };
      api.renderNow();
    },
    'quiz:barm': (api) => {
      const room = roomOf(api);
      const sel = P.bsel;
      if (!room || !sel || room.st.phase !== 'board') return;
      const id = makeId();
      P.jokerSent = id;
      P.bpending = true;
      P.bsel = null;
      api.b.sendInput(api.roomId, 'joker', { id, type: sel.type, target: sel.target || null }).catch(() => {
        P.bpending = false;
        toast('Der Joker konnte nicht gesendet werden.');
        api.render();
      });
      api.renderNow();
    },
    'quiz:bcancel': (api) => {
      api.b.sendInput(api.roomId, 'joker', { id: makeId(), cancel: true }).catch(() => toast('Das hat nicht geklappt.'));
    },
    'quiz:back': (api) => mutate(api, (s) => Q.backToBoard(s)),
    'quiz:undo': async (api) => {
      const last = Q.list(cur(api).history).slice(-1)[0];
      const ok = await confirmDialog({ title: 'Rückgängig machen?', text: `Die Punkte werden auf den Stand vor „${last ? historyLabel(api, roomOf(api), last) : 'der letzten Änderung'}“ zurückgesetzt.`, ok: 'Rückgängig' });
      if (!ok) return;
      // Rückgängig einer Änderung von Hand zählt auch als „von Hand“
      const top = Q.list(cur(api).history).slice(-1)[0];
      H.tlManual = !!(top && top.manual);
      mutate(api, (s) => Q.undo(s));
    },
    'quiz:player': (api, btn) => openPlayerSheet(api, btn.dataset.uid),
    'quiz:end': async (api) => {
      const st = cur(api);
      if (st.phase === 'question') return toast('Schließ zuerst die offene Frage.');
      const duels = Q.duelHolders(st).length;
      const kings = Number(st.rules && st.rules.kingBonus) > 0 ? Q.kingsOf(st).length : 0;
      const text = `${duels ? 'Erst kommen die Duelle, dann der Endstand.' : 'Alle sehen den Endstand.'}${kings ? ` Dabei gibt es den Königsbonus für ${kings} ${kings === 1 ? 'Kategorie' : 'Kategorien'}.` : ''} Du kannst danach weiterspielen.`;
      const ok = await confirmDialog({ title: 'Spiel beenden?', text, ok: 'Beenden' });
      if (ok) mutate(api, (s) => Q.endGame(s, { now: api.b.now() }));
    },
    'quiz:resume': (api) => mutate(api, (s) => Q.resumeGame(s)),
    'quiz:close': (api) => closeRoom(api, api.roomId),
    'quiz:leave': (api) => leaveRoom(api, api.roomId),
    // Spielende
    'quiz:pick': (api, btn) => {
      const room = roomOf(api);
      if (!room || room.st.turn !== api.uid) return;
      btn.classList.add('picked');
      api.b
        .sendInput(api.roomId, 'pick', { b: Number(btn.dataset.b), c: Number(btn.dataset.c), r: Number(btn.dataset.r) })
        .catch(() => toast('Auswahl konnte nicht gesendet werden.'));
    },
    'quiz:choose': (api, btn) => {
      P.choice = Number(btn.dataset.i);
      sendDraft(api, { choice: P.choice });
      api.renderNow();
    },
    'quiz:edit-answer': (api) => {
      const room = roomOf(api);
      const q = room && room.st && room.st.q;
      if (!q || q.stage !== 'all') return;
      const k = `${q.key}:${q.attempt}`;
      // Abgabe zurücknehmen: Bis die neue Antwort da ist, wartet die Auswertung auf dich.
      // Das Feld erscheint sofort; klappt das Senden nicht, bleibt die alte Abgabe stehen.
      P.editing[k] = true;
      const wasSent = P.sent[k];
      delete P.sent[k];
      api.renderNow();
      const input = document.querySelector('.answer-input');
      if (input) {
        if (!input.value && P.sentRaw[k]) input.value = P.sentRaw[k];
        input.focus();
      }
      api.b.sendInput(api.roomId, 'answer', { key: q.key, attempt: q.attempt, retract: true }).catch(() => {
        delete P.editing[k];
        if (wasSent) P.sent[k] = wasSent;
        toast('Das hat nicht geklappt. Versuch es nochmal.');
        api.render();
      });
    },
    'quiz:pass': async (api) => {
      const room = roomOf(api);
      const q = room && room.st && room.st.q;
      if (!q) return;
      const ok = await confirmDialog({ title: 'Nicht antworten?', text: 'Du bekommst bei dieser Frage keine Punkte – aber auch keine Minuspunkte.', ok: 'Nicht antworten' });
      if (!ok) return;
      const k = `${q.key}:${q.attempt}`;
      P.sent[k] = true;
      P.sentText[k] = 'nicht geantwortet';
      delete P.editing[k];
      api.b.sendInput(api.roomId, 'answer', { key: q.key, attempt: q.attempt, pass: true }).catch(() => {
        delete P.sent[k];
        toast('Das konnte nicht gesendet werden. Versuch es nochmal.');
        api.render();
      });
      api.renderNow();
    },
    'quiz:send': (api) => {
      const room = roomOf(api);
      const q = room && room.st && room.st.q;
      if (!q || P.choice == null) return;
      const k = `${q.key}:${q.attempt}`;
      P.sent[k] = true;
      P.sentText[k] = `${'ABCDEF'[P.choice]}: ${(q.options || [])[P.choice] || ''}`;
      delete P.editing[k];
      api.b.sendInput(api.roomId, 'answer', { key: q.key, attempt: q.attempt, choice: P.choice }).catch(() => {
        delete P.sent[k];
        toast('Antwort konnte nicht gesendet werden. Versuch es nochmal.');
        api.render();
      });
      api.renderNow();
    },
  },
};

export default QUIZ;

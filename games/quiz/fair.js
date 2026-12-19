// games/quiz/fair.js – Fair-Play bei der Quizwand.
//
// Ein Browser kann nicht sehen, was jemand außerhalb der App tut: nicht, welches Programm oder
// welcher Tab geöffnet wurde, und nicht, was dort gesucht wird. Er merkt nur, wann das Quiz-Fenster
// den Fokus verliert (anderes Programm, anderer Tab, ein Fenster auf dem zweiten Bildschirm wurde
// angeklickt) und wann es zurückkommt. Daraus werden drei Regeln, jede einzeln abschaltbar:
//
//   fairWatch – Spielende melden dem Host, wie lange sie während einer Frage weg waren, ob sie
//               den Fragetext kopiert haben und ob mehrere Bildschirme angeschlossen sind.
//   fairBlur  – Die Frage verschwimmt, solange das Quiz-Fenster nicht aktiv ist („Zurück zum Quiz“).
//   fairCopy  – Frage, Bilder und Antworten lassen sich nicht markieren, kopieren, ziehen oder per
//               Rechtsklick suchen (z. B. „Mit Google Lens suchen“).
//
// Gezählt wird nur, während eine Frage offen ist (Buzzer, Antworten, Abgabe). Wer kürzer als eine
// halbe Sekunde weg war, zählt nicht. Bestraft wird niemand automatisch – der Host entscheidet.

import { DEFAULT_RULES, list } from './logic.js';

/** Bei diesen Abschnitten einer Frage zählt Weggehen. */
export const FAIR_STAGES = ['buzz', 'answer', 'all', 'relay'];
export const MIN_AWAY_MS = 500;

/** Welche Fair-Play-Regeln gelten? (Ältere Spiele ohne Eintrag: Standard = an) */
export function fairRules(st) {
  const r = { ...DEFAULT_RULES, ...((st && st.rules) || {}) };
  return { watch: !!r.fairWatch, blur: !!r.fairBlur, copy: !!r.fairCopy };
}

/** Läuft für diese Person gerade eine Frage, bei der Weggehen zählt? */
export function fairActive(st, uid) {
  return !!(st && st.phase === 'question' && st.q && FAIR_STAGES.includes(st.q.stage) && list(st.order).includes(uid));
}

/** Text für die Liste beim Host: „7 s weg (2×)“ */
export function fairAwayText(ms, n) {
  const s = Math.max(1, Math.round(ms / 1000));
  return `${s} s weg${n > 1 ? ` (${n}×)` : ''}`;
}

// ---------- Spielende: mitzählen ----------

const T = {
  get: null, // () => { st, me, isHost, now, send, toast } | null
  key: null, // Frage, für die gerade gezählt wird
  away: 0, // ms weg (abgeschlossene Abschnitte)
  n: 0, // wie oft weg
  copy: 0, // wie oft kopiert
  out: false, // gerade weg?
  since: 0, // seit wann weg (performance.now)
  sinceServer: 0, // dasselbe in Serverzeit (für die Anzeige beim Host)
  multi: false, // mehrere Bildschirme (nur Chrome/Edge können das sagen)
  sent: '', // zuletzt gemeldet (nicht doppelt schicken)
  outTimer: null,
  menuNote: null, // Frage, bei der der Hinweis zum Rechtsklick schon kam
};

const isAway = () => document.hidden || !document.hasFocus();

/** Einmal einrichten. get liefert bei jedem Ereignis den aktuellen Stand. */
export function bindFair(get) {
  T.get = get;
  if (T.bound) return;
  T.bound = true;
  try {
    T.multi = !!(window.screen && window.screen.isExtended);
  } catch {
    T.multi = false;
  }
  // Fokus wechselt erst nach dem Ereignis wirklich (z. B. in ein eingebettetes Video) – kurz warten.
  const later = () => setTimeout(() => checkFair(), 0);
  window.addEventListener('blur', later);
  window.addEventListener('focus', later);
  document.addEventListener('visibilitychange', later);
  document.addEventListener('copy', onCopy, true);
  document.addEventListener('contextmenu', onMenu, true);
  document.addEventListener('dragstart', onDrag, true);
}

function ctx() {
  const c = T.get && T.get();
  return c && c.st && !c.isHost ? c : null;
}

/** Stand abgleichen – nach jedem Zeichnen und bei jedem Fokuswechsel. */
export function checkFair() {
  const c = ctx();
  const active = !!(c && fairActive(c.st, c.me));
  const rules = c ? fairRules(c.st) : { watch: false, blur: false, copy: false };
  if (!active) {
    if (T.key && T.out) closeAway(c);
    document.body.classList.remove('fair-away', 'fair-copy');
    return;
  }
  if (T.key !== c.st.q.key) {
    Object.assign(T, { key: c.st.q.key, away: 0, n: 0, copy: 0, out: false, since: 0, sinceServer: 0, sent: '' });
    clearTimeout(T.outTimer);
  }
  const away = isAway();
  if (away && !T.out) {
    T.out = true;
    T.since = performance.now();
    T.sinceServer = c.now();
    // Erst melden, wenn es länger als eine halbe Sekunde dauert
    clearTimeout(T.outTimer);
    T.outTimer = setTimeout(() => T.out && report(), MIN_AWAY_MS);
  } else if (!away && T.out) closeAway(c);
  document.body.classList.toggle('fair-away', away && rules.blur);
  document.body.classList.toggle('fair-copy', rules.copy);
  if (rules.watch && !T.out) report();
}

function closeAway(c) {
  clearTimeout(T.outTimer);
  const d = performance.now() - T.since;
  T.out = false;
  if (d >= MIN_AWAY_MS) {
    T.away += d;
    T.n++;
  }
  if (c && fairRules(c.st).watch) report();
}

/** Stand an den Host (nur wenn sich etwas geändert hat und es etwas zu melden gibt). */
function report() {
  const c = T.get && T.get();
  if (!c || c.isHost || !T.key || !fairRules(c.st).watch) return;
  const out = T.out && performance.now() - T.since >= MIN_AWAY_MS;
  const data = { key: T.key, away: Math.round(T.away), n: T.n, copy: T.copy, out, ...(out ? { since: Math.round(T.sinceServer) } : {}), ...(T.multi ? { multi: true } : {}) };
  if (!data.away && !data.n && !data.copy && !data.out && !data.multi) return;
  const json = JSON.stringify(data);
  if (json === T.sent) return;
  T.sent = json;
  c.send(data);
}

/** Liegt die Auswahl (oder das Ziel) in der Frage? */
const inQuestion = (node) => {
  const el = node && (node.nodeType === 1 ? node : node.parentElement);
  return !!(el && el.closest('.view-quiz-play [data-slot="qcard"], .view-quiz-play .peek-box'));
};

function onCopy(e) {
  const c = ctx();
  if (!c || !fairActive(c.st, c.me)) return;
  const sel = document.getSelection();
  const fromQ = sel && (inQuestion(sel.anchorNode) || inQuestion(sel.focusNode));
  if (!fromQ) return;
  const rules = fairRules(c.st);
  if (rules.copy) {
    e.preventDefault();
    c.toast('Kopieren ist bei Fragen aus.');
  }
  if (rules.watch) {
    T.copy++;
    report();
  }
}

function onMenu(e) {
  const c = ctx();
  if (!c || !fairActive(c.st, c.me) || !fairRules(c.st).copy) return;
  if (!e.target.closest || !e.target.closest('.view-quiz-play')) return;
  // Kein Rechtsklick während der Frage – sonst ginge „Bild mit Google suchen“ oder Google Lens
  e.preventDefault();
  if (T.menuNote !== c.st.q.key) {
    T.menuNote = c.st.q.key;
    c.toast('Rechtsklick ist während einer Frage aus.');
  }
}

function onDrag(e) {
  const c = ctx();
  if (!c || !fairActive(c.st, c.me) || !fairRules(c.st).copy) return;
  if (inQuestion(e.target)) e.preventDefault(); // Bild nicht in eine Suche ziehen
}

/** Für Tests */
export const fairDebug = () => ({ key: T.key, away: Math.round(T.away), n: T.n, copy: T.copy, out: T.out, multi: T.multi });

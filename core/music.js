// core/music.js – Hintergrundmusik: welches Stück wann läuft und das Abspielen selbst.
// (Die Oberfläche dazu – Leiste oben, „Musik & Töne“, „Anhören“ – steht in core/music-ui.js.)
//
// Jeder Spielmoment (Lobby, Board, Frage …) hat eine eigene Playlist (music/tracks.js).
// Wechselt der Moment, blendet die Musik weich über. Kommt man zu einem Moment zurück,
// geht dessen Stück dort weiter, wo es aufgehört hat – so hört man nicht ständig denselben
// Anfang. Läuft bei einer Frage ein Video oder Ton, macht die Musik Pause.
//
// Gleich bei allen: Das Spiel liefert die gemeinsame Stelle (wie lange der Moment schon
// Musik hatte) und den Raum. Daraus und aus einer festen, je Raum gemischten Reihenfolge
// rechnet jedes Gerät selbst aus, welches Stück an welcher Stelle läuft (locate).
// Überspringen kürzt das laufende Stück auf der gemeinsamen Zeitleiste – das sieht jedes
// Gerät im Raum (rooms/<id>/music/skips) und wechselt mit. Lautstärke, Aus und Pause
// bleiben pro Gerät; wer die Musik wieder anmacht, steigt an der gemeinsamen Stelle ein.
//
// Ohne gemeinsame Stelle (z. B. Räume von vor dem Update) spielt jedes Gerät für sich:
// eigene gemischte Reihenfolge, Weiterspielen über eine lokale Merkliste.

import { audioBus, soundPref, onAudioUnlock, unlockAudio } from './ui.js';
import { SLOTS, SLOT_LEVEL, TRACKS, trackUrl } from '../music/tracks.js';

export const FADE_IN = 1.5; // Sekunden: Einblenden beim Start oder Weitermachen
export const FADE_OUT = 1.2; // Sekunden: Ausblenden beim Wechsel
export const XFADE = 1.5; // Sekunden: Überblenden am Ende eines Stücks
const SKIP_FADE = 0.5; // Sekunden: schneller Wechsel nach dem Überspringen
const MEMORY_MS = 20 * 60 * 1000; // so lange merkt sich ein Moment (ohne gemeinsame Uhr), wo sein Stück stand
const SETTLE_MS = 150; // kurze Zwischenstände (z. B. Erklärung zu → Frage auf) nicht anspielen
const DRIFT_MAX = 2.5; // Sekunden: weicht ein Gerät weiter von der gemeinsamen Stelle ab, wird nachgestellt
const MAX_CYCLES = 5000; // so viele gemischte Runden je Moment werden gemerkt

const byId = new Map(TRACKS.map((t) => [t.id, t]));
export const tracksOf = (slot) => TRACKS.filter((t) => t.slot === slot);

// ---------- Reihenfolge und Zeitleiste (rein rechnerisch, auf jedem Gerät gleich) ----------

/**
 * Reihenfolge für eine Playlist: gemischt, nicht mit dem zuletzt gespielten Stück
 * anfangen und – wo es geht – nie zweimal denselben Künstler hintereinander.
 */
export function shuffleOrder(tracks, { last = null, rnd = Math.random } = {}) {
  const pool = tracks.slice();
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const out = [];
  const pick = (prev) => {
    let k = pool.findIndex((t) => !prev || (t.id !== prev.id && t.artist !== prev.artist));
    if (k < 0) k = pool.findIndex((t) => !prev || t.id !== prev.id);
    return pool.splice(Math.max(0, k), 1)[0];
  };
  let prev = (last && tracks.find((t) => t.id === last)) || null;
  while (pool.length) {
    prev = pick(prev);
    out.push(prev.id);
  }
  return out;
}

/** Zufallszahlen aus einem Text – auf jedem Gerät dieselben. */
export function seededRandom(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const orderCache = new Map();
/** Gemischte Reihenfolge der Runde `cycle` (jede Runde neu gemischt, fest je Raum). */
function cycleOrder(list, seed, cycle) {
  const key = `${seed}|${list[0].slot}|${list.map((t) => t.id).join(',')}`;
  let runs = orderCache.get(key);
  if (!runs) orderCache.set(key, (runs = []));
  const c = cycle % MAX_CYCLES;
  for (let n = runs.length; n <= c; n++) {
    const prev = n ? runs[n - 1] : null;
    runs.push(shuffleOrder(list, { last: prev ? prev[prev.length - 1] : null, rnd: seededRandom(`${key}|${n}`) }));
  }
  return runs[c];
}

/** So lange zählt ein Stück auf der gemeinsamen Zeitleiste – das nächste blendet schon XFADE vor dem Ende ein. */
export const slotLen = (t) => Math.max(5, t.dur - XFADE);

/** Die Stücke einer Runde mit ihrer Länge auf der Zeitleiste (übersprungene enden früher). */
function cycleItems(list, seed, c, cuts) {
  return cycleOrder(list, seed, c).map((id, i) => {
    const key = `${c}:${i}`;
    const full = slotLen(list.find((t) => t.id === id));
    const cut = cuts ? Number(cuts[key]) : NaN;
    return { id, key, len: Number.isFinite(cut) ? Math.max(0, Math.min(full, cut)) : full };
  });
}

/**
 * Welches Stück an der gemeinsamen Stelle `pos` (Sekunden Musik in diesem Moment) läuft.
 * cuts: { key: Sekunden } – übersprungene Stücke enden an dieser Stelle.
 * → { id, key („Runde:Platz“), offset (Sekunden im Stück), start (gemeinsame Stelle, an der es anfing), len }
 */
export function locate(list, seed, pos, cuts = null) {
  if (!list.length || !Number.isFinite(pos)) return null;
  const s = String(seed);
  const p0 = Math.max(0, pos);
  const base = list.reduce((sum, t) => sum + slotLen(t), 0);
  const cutCycles = new Set(Object.keys(cuts || {}).map((k) => parseInt(k, 10)).filter((c) => c >= 0));
  let p = p0;
  let c = 0;
  if (!cutCycles.size) {
    c = Math.floor(p / base);
    p -= c * base;
  } else {
    // Runden mit übersprungenen Stücken sind kürzer – Runde für Runde weiterzählen
    for (;;) {
      const len = cutCycles.has(c) ? cycleItems(list, s, c, cuts).reduce((sum, it) => sum + it.len, 0) : base;
      if (p < len || c >= MAX_CYCLES * 4) break;
      p -= len;
      c++;
    }
  }
  const items = cycleItems(list, s, c, cuts);
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (p < it.len || i === items.length - 1) {
      const offset = Math.max(0, Math.min(p, it.len));
      return { id: it.id, key: it.key, offset, start: p0 - offset, len: it.len };
    }
    p -= it.len;
  }
  return null;
}

/** Titel des Stücks an Platz `key` („Runde:Platz“) der gemeinsamen Reihenfolge. */
function titleAt(slot, seed, key) {
  const [c, i] = key.split(':').map(Number);
  const list = tracksOf(slot);
  if (!list.length || !(c >= 0) || !(i >= 0)) return null;
  const t = byId.get(cycleOrder(list, String(seed), c)[i]);
  return t ? t.title : null;
}

/** Soll ein Moment sein Stück weiterspielen? (nicht zu alt, nicht kurz vor Schluss) */
export function resumable(mem, now, dur) {
  return !!mem && now - mem.at < MEMORY_MS && mem.t >= 0 && (!dur || mem.t < dur - 4);
}

// ---------- Zustand ----------

const S = {
  want: null, // gewünschter Moment
  duck: false, // Video/Ton der Frage läuft → Pause
  active: null, // das Deck, das gerade für den Moment spielt
  decks: [],
  ctx: null,
  slots: {}, // ohne gemeinsame Uhr: je Moment { order, i, cur }
  pos: {}, // ohne gemeinsame Uhr: je Moment { id, t, at } – wo es weitergeht
  bad: new Set(), // Stücke, die nicht laden
  preview: null, // Probehören: { id, deck }
  sync: null, // gemeinsame Stelle: { slot, seed, pos, perf, cuts }
  skipSeen: { room: null, primed: new Set(), seen: new Set() }, // welches Überspringen schon gemeldet ist
  settle: null,
  log: [], // die letzten Wechsel (für die Fehlersuche)
};

const cfg = { me: () => null, requestSkip: null, onSkipped: null };

/** Die App gibt hier an, wie Überspringen gespeichert und angezeigt wird. */
export function configureMusic(options) {
  Object.assign(cfg, options);
}

const listeners = new Set();
let notifyQueued = false;
/** Bescheid geben, wenn sich etwas Sichtbares ändert (Stück, an/aus, Pause …). */
export function onMusicChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
function changed() {
  if (notifyQueued) return;
  notifyQueued = true;
  queueMicrotask(() => {
    notifyQueued = false;
    listeners.forEach((fn) => fn());
  });
}

function note(s) {
  S.log.push(`${Math.round(performance.now())} ${s}`);
  if (S.log.length > 40) S.log.shift();
}

/** Gemeinsame Stelle jetzt (Sekunden Musik im aktuellen Moment) – oder null ohne Musik-Uhr. */
function sharedPos() {
  const y = S.sync;
  return y ? y.pos + (performance.now() - y.perf) / 1000 : null;
}
const syncFor = (slot) => (S.sync && S.sync.slot === slot ? S.sync : null);
const level = (slot) => (SLOT_LEVEL[slot] == null ? 1 : SLOT_LEVEL[slot]);

/** Ohne gemeinsame Uhr: nächstes Stück der eigenen Reihenfolge. */
function nextId(slot) {
  const list = tracksOf(slot).filter((t) => !S.bad.has(t.id));
  if (!list.length) return null;
  const ss = S.slots[slot] || (S.slots[slot] = { order: [], i: 0, cur: null });
  ss.order = ss.order.filter((id) => !S.bad.has(id));
  if (ss.i >= ss.order.length) {
    ss.order = shuffleOrder(list, { last: ss.cur });
    ss.i = 0;
  }
  ss.cur = ss.order[ss.i++];
  return ss.cur;
}

// ---------- Decks: je ein <audio> mit eigener Blende ----------

function fade(d, to, sec) {
  const p = d.gain.gain;
  const t = d.ctx.currentTime;
  p.cancelScheduledValues(t);
  p.setValueAtTime(p.value, t);
  p.linearRampToValueAtTime(to, t + Math.max(0.02, sec));
}

function makeDeck(b) {
  const el = new Audio();
  el.preload = 'auto';
  const gain = b.ctx.createGain();
  gain.gain.value = 0;
  b.ctx.createMediaElementSource(el).connect(gain).connect(b.music);
  const d = { el, gain, ctx: b.ctx, slot: null, id: null, token: 0, idle: true, ending: false, pending: null, loc: null, aligned: false };
  el.addEventListener('playing', () => {
    // Laden hat gedauert: auf die gemeinsame Stelle vorspulen, solange noch leise
    if (d === S.active && d.loc && !d.aligned && syncFor(d.slot)) {
      d.aligned = true;
      const exp = sharedPos() - d.loc.start;
      if (exp > 0 && Math.abs(el.currentTime - exp) > 0.3) el.currentTime = exp;
    }
    if (d.pending && d.pending.token === d.token) {
      fade(d, d.pending.to, d.pending.sec);
      d.pending = null;
    }
    changed();
  });
  el.addEventListener('timeupdate', () => {
    if (d !== S.active || d.ending) return;
    const left = el.duration - el.currentTime;
    if (Number.isFinite(left) && left <= XFADE) advance(d, XFADE);
  });
  el.addEventListener('ended', () => {
    if (d === S.active) advance(d, 0.05);
    else if (S.preview && S.preview.deck === d) stopPreview();
  });
  el.addEventListener('error', () => {
    if (!d.id || d.idle) return;
    S.bad.add(d.id);
    if (d === S.active) {
      S.active = null;
      d.idle = true;
      changed();
      setTimeout(apply, 500);
    } else if (S.preview && S.preview.deck === d) stopPreview();
  });
  return d;
}

function freeDeck(b) {
  let d = S.decks.find((x) => x.idle && x !== S.active);
  if (!d && S.decks.length < 3) {
    d = makeDeck(b);
    S.decks.push(d);
  }
  if (!d) d = S.decks.find((x) => x !== S.active && !(S.preview && S.preview.deck === x)) || S.decks[0];
  d.token++;
  d.el.pause();
  return d;
}

/** Datei laden, an Stelle `t` springen und abspielen. onBlocked: Browser lässt (noch) nicht abspielen. */
function load(d, track, t, onBlocked) {
  const url = new URL(trackUrl(track), document.baseURI).href;
  if (d.el.src !== url) d.el.src = url;
  const token = d.token;
  const go = () => {
    if (d.token !== token) return;
    try {
      d.el.currentTime = t || 0;
    } catch {
      /* noch nicht spulbar – dann eben von vorn */
    }
    d.el.play().catch(() => {
      if (d.token === token) onBlocked();
    });
  };
  if (d.el.readyState >= 1) go();
  else d.el.addEventListener('loadedmetadata', go, { once: true });
}

function startDeck(b, slot, id, t, sec, to) {
  const d = freeDeck(b);
  note(`start ${slot} ${id} @${Math.round(t || 0)} deck${S.decks.indexOf(d)}`);
  Object.assign(d, { slot, id, idle: false, ending: false, loc: null, aligned: false, pending: { token: d.token, to, sec } });
  d.gain.gain.cancelScheduledValues(b.ctx.currentTime);
  d.gain.gain.setValueAtTime(0, b.ctx.currentTime);
  load(d, byId.get(id), t, () => {
    d.idle = true;
    if (S.active === d) {
      S.active = null; // beim nächsten Klick oder Abgleich neu versuchen
      changed();
    }
  });
  changed();
  return d;
}

function stopDeck(d, sec, remember) {
  if (!d || d.idle) return;
  note(`stop ${d.slot} ${d.id} deck${S.decks.indexOf(d)}${remember ? ' merken' : ''}`);
  if (remember && d.slot && d.id && d.el.currentTime > 0) S.pos[d.slot] = { id: d.id, t: d.el.currentTime, at: Date.now() };
  d.pending = null;
  fade(d, 0, sec);
  const token = ++d.token;
  setTimeout(() => {
    if (d.token !== token) return;
    d.el.pause();
    d.idle = true;
  }, sec * 1000 + 80);
}

function startSynced(b, slot, loc, sec) {
  const now = sharedPos();
  const offset = Math.max(0, Math.min(now == null ? loc.offset : now - loc.start, byId.get(loc.id).dur - 0.5));
  S.active = startDeck(b, slot, loc.id, offset, sec, level(slot));
  S.active.loc = loc;
}

/** Stückende: das nächste Stück weich einblenden. */
function advance(d, sec) {
  note(`advance ${d.slot} ${d.id} deck${S.decks.indexOf(d)}`);
  d.ending = true;
  const { slot, loc } = d;
  stopDeck(d, sec, false);
  delete S.pos[slot];
  S.active = null;
  const b = audioBus();
  if (b) {
    const y = syncFor(slot);
    if (y && loc) {
      const next = locate(tracksOf(slot), y.seed, loc.start + loc.len + 0.05, y.cuts);
      if (next && !S.bad.has(next.id)) startSynced(b, slot, next, Math.min(0.6, sec + 0.1));
    } else {
      const id = nextId(slot);
      if (id) S.active = startDeck(b, slot, id, 0, Math.min(0.6, sec + 0.1), level(slot));
    }
  }
  changed();
}

/** Läuft hier noch das gemeinsame Stück an der gemeinsamen Stelle? Sonst angleichen. */
function checkSync() {
  const a = S.active;
  const y = S.sync;
  if (!y || !a || a.slot !== y.slot || a.ending || !a.loc) return;
  const pos = sharedPos();
  const loc = locate(tracksOf(y.slot), y.seed, pos, y.cuts);
  if (!loc) return;
  if (loc.key !== a.loc.key) {
    if (a.loc.start > pos && a.loc.start - pos <= XFADE + 1) return; // nächstes Stück schon eingeblendet
    const skipped = Number.isFinite(Number(y.cuts && y.cuts[a.loc.key]));
    const end = a.loc.start + a.loc.len;
    if (!skipped && pos >= end && pos - end < 1) return; // Stückende: der Übergang kommt gleich von selbst
    note(`${skipped ? 'übersprungen' : 'anderes Stück dran'}: ${loc.id}`);
    stopDeck(a, skipped ? SKIP_FADE : FADE_OUT, false);
    S.active = null;
    const b = audioBus();
    if (b && !S.bad.has(loc.id)) startSynced(b, y.slot, loc, skipped ? SKIP_FADE : FADE_IN);
    changed();
    return;
  }
  if (a.aligned && !a.el.paused && a.el.readyState >= 2 && Math.abs(a.el.currentTime - (pos - loc.start)) > DRIFT_MAX) {
    note(`nachgestellt ${a.el.currentTime.toFixed(1)} → ${(pos - loc.start).toFixed(1)}`);
    a.el.currentTime = pos - loc.start;
  }
}

/** Abspielen an den gewünschten Moment angleichen. */
function apply() {
  const b = audioBus();
  if (!b || b.ctx.state !== 'running') return;
  if (S.ctx !== b.ctx) {
    S.decks = [];
    S.active = null;
    S.ctx = b.ctx;
  }
  const want = soundPref('music') && !S.preview && !S.duck ? S.want : null;
  const a = S.active;
  if (a && a.slot === want) {
    checkSync();
    return;
  }
  if (a) {
    stopDeck(a, FADE_OUT, true);
    S.active = null;
    changed();
  }
  if (!want) return;
  const y = syncFor(want);
  if (y) {
    const loc = locate(tracksOf(want), y.seed, sharedPos(), y.cuts);
    if (loc && !S.bad.has(loc.id)) startSynced(b, want, loc, FADE_IN);
    return;
  }
  const mem = S.pos[want];
  const memTrack = mem && byId.get(mem.id);
  let id;
  let t = 0;
  if (memTrack && !S.bad.has(mem.id) && memTrack.slot === want && resumable(mem, Date.now(), memTrack.dur)) {
    id = mem.id;
    t = mem.t;
  } else id = nextId(want);
  delete S.pos[want];
  if (id) S.active = startDeck(b, want, id, t, FADE_IN, level(want));
}

onAudioUnlock(apply);

/** Neues Überspringen im Raum melden (nicht das eigene, nicht was schon vor dem Betreten da war). */
function noticeSkips(seed, slot, raw) {
  const w = S.skipSeen;
  if (w.room !== seed) {
    w.room = seed;
    w.primed = new Set();
    w.seen = new Set();
  }
  const keys = Object.keys(raw || {});
  const fresh = !w.primed.has(slot);
  w.primed.add(slot);
  for (const k of keys) {
    const id = `${slot}|${k}`;
    if (w.seen.has(id)) continue;
    w.seen.add(id);
    const by = raw[k] && raw[k].by;
    if (!fresh && by && by !== cfg.me() && cfg.onSkipped) cfg.onSkipped({ by, title: titleAt(slot, seed, k) });
  }
}

// ---------- Für das Spiel ----------

/**
 * Welcher Moment gerade ist (vom Spiel). duck: Video/Ton der Frage läuft.
 * pos/seed: gemeinsame Stelle in Sekunden und Raum – dann hören alle dasselbe.
 * skips: Überspringen in diesem Moment ({ key: { cut, by } } aus rooms/<id>/music/skips/<Moment>).
 */
export function setMusic(slot, { duck = false, pos = null, seed = null, skips = null } = {}) {
  const s = slot && SLOTS[slot] ? slot : null;
  const synced = s && Number.isFinite(pos) && seed != null;
  if (synced) noticeSkips(String(seed), s, skips);
  const cuts = {};
  if (synced && skips) for (const [k, v] of Object.entries(skips)) if (v && Number.isFinite(Number(v.cut))) cuts[k] = Number(v.cut);
  S.sync = synced ? { slot: s, seed: String(seed), pos, perf: performance.now(), cuts } : null;
  if (s === S.want && !!duck === S.duck) {
    if (!S.settle) apply(); // gleicher Moment: nur angleichen (oder nach einem Fehler neu starten)
    return;
  }
  note(`moment ${s}${duck ? ' (Pause)' : ''}`);
  S.want = s;
  S.duck = !!duck;
  clearTimeout(S.settle);
  S.settle = setTimeout(() => {
    S.settle = null;
    apply();
  }, SETTLE_MS);
  changed();
}

/** Nach dem Ein- oder Ausschalten der Musik in den Einstellungen. */
export function refreshMusic() {
  apply();
  changed();
}

/**
 * Das laufende Stück überspringen. Mit gemeinsamer Uhr für alle im Raum (wird gespeichert),
 * sonst nur hier. → true, wenn übersprungen wurde.
 */
export async function skipTrack() {
  const slot = S.want;
  const list = slot ? tracksOf(slot) : [];
  if (list.length < 2) return false;
  const y = syncFor(slot);
  if (y) {
    if (!cfg.requestSkip) return false;
    const pos = sharedPos();
    const loc = locate(list, y.seed, pos, y.cuts);
    if (!loc) return false;
    S.skipSeen.seen.add(`${slot}|${loc.key}`); // eigenes Überspringen nicht ansagen
    note(`überspringe ${loc.id}`);
    await cfg.requestSkip(slot, loc.key, Math.min(1000, Math.round(Math.max(0, pos - loc.start) * 10) / 10));
    return true;
  }
  const a = S.active;
  if (!a || a.ending) return false;
  advance(a, SKIP_FADE);
  return true;
}

/**
 * Was gerade läuft – für die Anzeige.
 * state: 'playing' | 'loading' (startet gleich / Browser wartet auf einen Klick) | 'paused' (Video der Frage)
 *        | 'preview' (Probehören) | 'off' (Musik für dich aus)
 */
export function nowPlaying() {
  const slot = S.want;
  if (!slot) return null;
  const list = tracksOf(slot);
  const y = syncFor(slot);
  const loc = y ? locate(list, y.seed, sharedPos(), y.cuts) : null;
  const a = S.active && S.active.slot === slot ? S.active : null;
  const id = a ? a.id : loc ? loc.id : null;
  const track = id ? byId.get(id) : null;
  let next = null;
  if (loc) {
    const n = locate(list, y.seed, loc.start + loc.len + 0.01, y.cuts);
    next = n && n.id !== loc.id ? byId.get(n.id) : null;
  }
  let state = 'loading';
  if (!soundPref('music')) state = 'off';
  else if (S.preview) state = 'preview';
  else if (S.duck) state = 'paused';
  else if (a && !a.el.paused && !a.pending) state = 'playing';
  return {
    slot,
    track,
    state,
    t: a && !a.el.paused ? a.el.currentTime : loc ? loc.offset : 0,
    next,
    canSkip: list.length > 1,
    shared: !!y,
  };
}

// ---------- Probehören (Fenster „Anhören“) ----------

export const previewId = () => (S.preview ? S.preview.id : null);

export function previewTrack(id) {
  const track = byId.get(id);
  unlockAudio();
  const b = audioBus();
  if (!b || !track) return false;
  stopPreview(false);
  S.preview = { id, deck: null };
  apply(); // Spielmusik ausblenden
  const d = freeDeck(b);
  Object.assign(d, { slot: null, id, idle: false, ending: false, loc: null, pending: { token: d.token, to: 1, sec: 0.25 } });
  load(d, track, 0, () => stopPreview());
  S.preview.deck = d;
  changed();
  return true;
}

export function stopPreview(resume = true) {
  if (S.preview) {
    if (S.preview.deck) stopDeck(S.preview.deck, 0.3, false);
    S.preview = null;
    changed();
  }
  if (resume) apply();
}

// ---------- Für Tests ----------

export function musicState() {
  const a = S.active;
  return {
    want: S.want,
    duck: S.duck,
    slot: a ? a.slot : null,
    id: a ? a.id : null,
    t: a ? a.el.currentTime : 0,
    playing: !!(a && !a.el.paused),
    gain: a ? a.gain.gain.value : 0,
    preview: previewId(),
    pos: { ...S.pos },
    key: a && a.loc ? a.loc.key : null,
    shared: sharedPos(),
    log: S.log.slice(),
  };
}

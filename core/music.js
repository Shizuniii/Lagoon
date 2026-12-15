// core/music.js – Hintergrundmusik und das Fenster „Musik & Töne“.
//
// Jeder Spielmoment (Lobby, Board, Frage …) hat eine eigene Playlist (music/tracks.js).
// Wechselt der Moment, blendet die Musik weich über. Kommt man zu einem Moment zurück,
// geht dessen Stück dort weiter, wo es aufgehört hat – so hört man nicht ständig denselben
// Anfang, und es gibt keine Sprünge. Ist ein Stück zu Ende, kommt das nächste (gemischt,
// nie zweimal hintereinander, Künstler wechseln sich möglichst ab).
// Läuft bei einer Frage ein Video oder Ton, macht die Musik Pause.
//
// Gleich bei allen: Das Spiel führt eine Musik-Uhr (wie lange jeder Moment schon Musik hatte).
// Daraus und aus einer festen, je Raum gemischten Reihenfolge rechnet jedes Gerät dasselbe
// Stück an derselben Stelle aus. Lautstärke, Aus und Pause bleiben pro Gerät; wer die Musik
// wieder anmacht, steigt an der gemeinsamen Stelle ein.

import { ICON, esc, store, openSheet, audioBus, applyAudioPrefs, soundPref, onAudioUnlock, unlockAudio, FX, playFx, sound } from './ui.js';
import { SLOTS, SLOT_LEVEL, TRACKS, trackUrl } from '../music/tracks.js';

export const FADE_IN = 1.5; // Sekunden: Einblenden beim Start oder Weitermachen
export const FADE_OUT = 1.2; // Sekunden: Ausblenden beim Wechsel
export const XFADE = 1.5; // Sekunden: Überblenden am Ende eines Stücks
const MEMORY_MS = 20 * 60 * 1000; // so lange merkt sich ein Moment, wo sein Stück stand
const SETTLE_MS = 150; // kurze Zwischenstände (z. B. Erklärung zu → Frage auf) nicht anspielen
const DRIFT_MAX = 2.5; // Sekunden: weicht ein Gerät weiter von der gemeinsamen Stelle ab, wird nachgestellt

const byId = new Map(TRACKS.map((t) => [t.id, t]));
export const tracksOf = (slot) => TRACKS.filter((t) => t.slot === slot);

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
function cycleOrder(list, seed, cycle) {
  const key = `${seed}|${list[0].slot}|${list.map((t) => t.id).join(',')}`;
  let runs = orderCache.get(key);
  if (!runs) orderCache.set(key, (runs = []));
  for (let c = runs.length; c <= cycle; c++) {
    const prev = c ? runs[c - 1] : null;
    runs.push(shuffleOrder(list, { last: prev ? prev[prev.length - 1] : null, rnd: seededRandom(`${key}|${c}`) }));
  }
  return runs[cycle];
}

/** So lange zählt ein Stück auf der gemeinsamen Zeitleiste – das nächste blendet schon XFADE vor dem Ende ein. */
export const slotLen = (t) => Math.max(5, t.dur - XFADE);

/**
 * Welches Stück an der gemeinsamen Stelle `pos` (Sekunden Musik in diesem Moment) läuft:
 * Die Stücke laufen in Runden; jede Runde ist neu gemischt (fest je Raum).
 * → { id, offset (Sekunden im Stück), start (gemeinsame Stelle, an der es anfing), key }
 */
export function locate(list, seed, pos) {
  const total = list.reduce((sum, t) => sum + slotLen(t), 0);
  if (!list.length || !(total > 0) || !Number.isFinite(pos)) return null;
  const p = Math.max(0, pos);
  const cycle = Math.floor(p / total) % 5000;
  let off = p % total;
  const order = cycleOrder(list, String(seed), cycle);
  for (let i = 0; i < order.length; i++) {
    const t = list.find((x) => x.id === order[i]);
    const len = slotLen(t);
    if (off < len || i === order.length - 1) return { id: t.id, offset: Math.min(off, len), start: p - Math.min(off, len), key: `${cycle}:${i}` };
    off -= len;
  }
  return null;
}

/** Soll ein Moment sein Stück weiterspielen? (nicht zu alt, nicht kurz vor Schluss) */
export function resumable(mem, now, dur) {
  return !!mem && now - mem.at < MEMORY_MS && mem.t >= 0 && (!dur || mem.t < dur - 4);
}

// ---------- Abspielen ----------

const S = {
  want: null, // gewünschter Moment
  duck: false, // Video/Ton der Frage läuft → Pause
  active: null, // das Deck, das gerade für den Moment spielt
  decks: [],
  ctx: null,
  slots: {}, // je Moment: { order, i, cur }
  pos: {}, // je Moment: { id, t, at } – wo es weitergeht
  bad: new Set(), // Stücke, die nicht laden
  preview: null, // Probehören im Fenster
  onPreview: null,
  log: [], // die letzten Wechsel (für die Fehlersuche)
  settle: null,
  sync: null, // gemeinsame Stelle: { slot, seed, pos, perf }
};

/** Gemeinsame Stelle jetzt (Sekunden Musik im aktuellen Moment) – oder null ohne Musik-Uhr. */
function sharedPos() {
  const y = S.sync;
  return y ? y.pos + (performance.now() - y.perf) / 1000 : null;
}
const syncFor = (slot) => (S.sync && S.sync.slot === slot ? S.sync : null);
const note = (s) => {
  S.log.push(`${Math.round(performance.now())} ${s}`);
  if (S.log.length > 40) S.log.shift();
};

function level(slot) {
  return SLOT_LEVEL[slot] == null ? 1 : SLOT_LEVEL[slot];
}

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

function startDeck(b, slot, id, t, sec, to) {
  const track = byId.get(id);
  const d = freeDeck(b);
  note(`start ${slot} ${id} @${Math.round(t || 0)} deck${S.decks.indexOf(d)}`);
  Object.assign(d, { slot, id, idle: false, ending: false, loc: null, aligned: false, pending: { token: d.token, to, sec } });
  d.gain.gain.cancelScheduledValues(b.ctx.currentTime);
  d.gain.gain.setValueAtTime(0, b.ctx.currentTime);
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
      if (d.token !== token) return;
      d.idle = true;
      if (S.active === d) S.active = null; // Browser blockt (noch) – beim nächsten Klick neu versuchen
    });
  };
  if (d.el.readyState >= 1) go();
  else d.el.addEventListener('loadedmetadata', go, { once: true });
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

function advance(d, sec) {
  note(`advance ${d.slot} ${d.id} deck${S.decks.indexOf(d)}`);
  d.ending = true;
  const slot = d.slot;
  const loc = d.loc;
  stopDeck(d, sec, false);
  delete S.pos[slot];
  S.active = null;
  const b = audioBus();
  if (!b) return;
  const y = syncFor(slot);
  if (y && loc) {
    // gemeinsame Reihenfolge: das Stück, das nach diesem dran ist
    const next = locate(tracksOf(slot), y.seed, loc.start + slotLen(byId.get(loc.id)) + 0.05);
    if (next && !S.bad.has(next.id)) startSynced(b, slot, next, Math.min(0.6, sec + 0.1));
    return;
  }
  const id = nextId(slot);
  if (id) S.active = startDeck(b, slot, id, 0, Math.min(0.6, sec + 0.1), level(slot));
}

function startSynced(b, slot, loc, sec) {
  const now = sharedPos();
  const offset = Math.max(0, Math.min(now == null ? loc.offset : now - loc.start, byId.get(loc.id).dur - 0.5));
  S.active = startDeck(b, slot, loc.id, offset, sec, level(slot));
  S.active.loc = loc;
}

/** Läuft hier noch das gemeinsame Stück an der gemeinsamen Stelle? Sonst weich angleichen. */
function checkSync() {
  const a = S.active;
  const y = S.sync;
  if (!y || !a || a.slot !== y.slot || a.ending || !a.loc) return;
  const pos = sharedPos();
  const loc = locate(tracksOf(y.slot), y.seed, pos);
  if (!loc) return;
  if (loc.key !== a.loc.key) {
    if (a.loc.start > pos && a.loc.start - pos <= XFADE + 1) return; // nächstes Stück schon eingeblendet
    const end = a.loc.start + slotLen(byId.get(a.loc.id));
    if (pos >= end && pos - end < 1) return; // Stückende: der Übergang kommt gleich von selbst
    note(`anderes Stück dran: ${loc.id}`);
    stopDeck(a, FADE_OUT, false);
    S.active = null;
    const b = audioBus();
    if (b && !S.bad.has(loc.id)) startSynced(b, y.slot, loc, FADE_IN);
    return;
  }
  if (a.aligned && !a.el.paused && a.el.readyState >= 2 && Math.abs(a.el.currentTime - (pos - loc.start)) > DRIFT_MAX) {
    note(`nachgestellt ${a.el.currentTime.toFixed(1)} → ${(pos - loc.start).toFixed(1)}`);
    a.el.currentTime = pos - loc.start;
  }
}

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
  }
  if (!want) return;
  const y = syncFor(want);
  if (y) {
    const loc = locate(tracksOf(want), y.seed, sharedPos());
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

/**
 * Welcher Moment gerade ist (vom Spiel). duck: Video/Ton der Frage läuft.
 * pos/seed: gemeinsame Stelle in Sekunden und Raum – dann hören alle dasselbe.
 */
export function setMusic(slot, { duck = false, pos = null, seed = null } = {}) {
  const s = slot && SLOTS[slot] ? slot : null;
  S.sync = s && Number.isFinite(pos) && seed != null ? { slot: s, seed: String(seed), pos, perf: performance.now() } : null;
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
}

/** Für Tests: was gerade läuft. */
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
    preview: S.preview ? S.preview.id : null,
    pos: { ...S.pos },
    key: a && a.loc ? a.loc.key : null,
    shared: sharedPos(),
    log: S.log.slice(),
  };
}

// ---------- Probehören ----------

function previewTrack(id) {
  unlockAudio();
  const b = audioBus();
  if (!b) return false;
  stopPreview(false);
  S.preview = { id, deck: null };
  apply();
  const d = freeDeck(b);
  Object.assign(d, { slot: null, id, idle: false, ending: false, pending: { token: d.token, to: 1, sec: 0.25 } });
  const url = new URL(trackUrl(byId.get(id)), document.baseURI).href;
  if (d.el.src !== url) d.el.src = url;
  const token = d.token;
  const go = () => {
    if (d.token !== token) return;
    try {
      d.el.currentTime = 0;
    } catch {
      /* egal */
    }
    d.el.play().catch(() => stopPreview());
  };
  if (d.el.readyState >= 1) go();
  else d.el.addEventListener('loadedmetadata', go, { once: true });
  S.preview.deck = d;
  if (S.onPreview) S.onPreview();
  return true;
}

function stopPreview(resume = true) {
  if (S.preview) {
    if (S.preview.deck) stopDeck(S.preview.deck, 0.3, false);
    S.preview = null;
    if (S.onPreview) S.onPreview();
  }
  if (resume) apply();
}

// ---------- Fenster „Musik & Töne“ ----------

const mmss = (sec) => `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, '0')}`;

function rangeHTML(key, label) {
  const v = soundPref(key);
  return `<label class="field range-field"><span>${esc(label)} <output data-out="${key}">${v} %</output></span>
    <input type="range" min="0" max="100" step="5" value="${v}" data-pref="${key}" aria-label="${esc(label)}"></label>`;
}

function switchHTML(key, label, sub = '') {
  return `<div class="toggle"><span>${esc(label)}${sub ? `<small class="toggle-sub">${esc(sub)}</small>` : ''}</span>
    <button class="switch" role="switch" aria-checked="${soundPref(key)}" data-sa="pref" data-key="${key}" aria-label="${esc(label)}"></button></div>`;
}

export function openSoundSettings() {
  openSheet({
    title: 'Musik & Töne',
    body: `<div class="stack-tight sound-set">
        ${switchHTML('music', 'Musik')}
        ${rangeHTML('musicLevel', 'Lautstärke Musik')}
        <p class="muted small">Alle hören dasselbe Stück an derselben Stelle – nur die Lautstärke stellt jede Person selbst ein. Bei Fragen läuft die Musik leiser; spielt eine Frage ein Video oder einen Ton ab, macht sie Pause.</p>
        <hr>
        ${switchHTML('sound', 'Effekte', 'z. B. wenn du dran bist oder gebuzzert hast')}
        ${rangeHTML('sfxLevel', 'Lautstärke Effekte')}
        <hr>
        ${switchHTML('soft', 'Höhen dämpfen', 'macht helle Töne weicher')}
        <button class="btn secondary block" data-sa="listen">${ICON.audio} Musik und Effekte anhören</button>
        <p class="muted small">Gilt nur auf diesem Gerät.</p></div>`,
    onAction(action, btn, api) {
      if (action === 'pref') {
        const key = btn.dataset.key;
        const on = !soundPref(key);
        store.set(key, on);
        btn.setAttribute('aria-checked', String(on));
        unlockAudio();
        applyAudioPrefs();
        if (key === 'sound' && on) sound('turn');
        if (key === 'music') apply();
      }
      if (action === 'listen') {
        api.close();
        openListen();
      }
    },
    onInput(el, api) {
      const key = el.dataset && el.dataset.pref;
      if (!key) return;
      const v = Math.max(0, Math.min(100, Math.round(Number(el.value) || 0)));
      store.set(key, v);
      const out = api.el.querySelector(`[data-out="${key}"]`);
      if (out) out.textContent = `${v} %`;
      unlockAudio();
      applyAudioPrefs();
    },
  });
}

function listenHTML() {
  const playing = S.preview && S.preview.id;
  const slots = Object.entries(SLOTS)
    .map(([slot, name]) => {
      const rows = tracksOf(slot)
        .map((t) => {
          const on = playing === t.id;
          return `<li class="track-row${on ? ' on' : ''}"><div class="track-text"><strong>${esc(t.title)}</strong>
            <span>${esc(t.artist)} · ${mmss(t.dur)} · ${esc(t.license)}</span></div>
            <button class="btn ${on ? 'primary' : 'secondary'}" data-sa="pv" data-id="${esc(t.id)}" aria-label="${esc(t.title)} ${on ? 'stoppen' : 'abspielen'}">${on ? `${ICON.pause} Stopp` : `${ICON.play} Anhören`}</button></li>`;
        })
        .join('');
      const quiet = SLOT_LEVEL[slot] < 0.7 ? ' <span class="muted small">(läuft leiser)</span>' : '';
      return `<section class="stack-tight"><h3>${esc(name)}${quiet}</h3><ul class="track-list">${rows}</ul></section>`;
    })
    .join('');
  const fx = Object.entries(FX)
    .map(
      ([kind, set]) => `<li class="fx-row"><span>${esc(set.label)}</span><div class="fx-btns">${['now', 'A', 'B', 'C']
        .filter((v) => set[v])
        .map((v) => `<button class="btn ${v === 'now' ? 'ghost' : 'secondary'}" data-sa="fx" data-k="${kind}" data-v="${v}">${v === 'now' ? 'Jetzt' : v}</button>`)
        .join('')}</div></li>`
    )
    .join('');
  const credits = TRACKS.filter((t) => t.credit)
    .map((t) => `<li>${esc(t.credit)}</li>`)
    .join('');
  return `<div class="stack listen">
    ${slots}
    <section class="stack-tight"><h3>Effekte</h3>
      <p class="muted small">„Jetzt“ ist der Ton, der gerade im Spiel läuft. A, B und C sind neue Vorschläge.</p>
      <ul class="fx-list">${fx}</ul></section>
    <section class="stack-tight credits"><h3>Musik von</h3><ul>${credits}</ul>
      <p class="muted small">HoliznaCC0, gilzoide und burabotti: gemeinfrei (CC0). Melodigne, Music_For_Videos, PaoloArgento, Franzian-Deo, Sonican und NiKneT_Art: Pixabay-Lizenz (pixabay.com).</p></section>
  </div>`;
}

function openListen() {
  const sheet = openSheet({
    title: 'Musik und Effekte anhören',
    wide: true,
    body: `<div data-listen>${listenHTML()}</div>`,
    onAction(action, btn) {
      if (action === 'pv') {
        const id = btn.dataset.id;
        if (S.preview && S.preview.id === id) stopPreview();
        else previewTrack(id);
      }
      if (action === 'fx') {
        unlockAudio();
        playFx(btn.dataset.k, btn.dataset.v);
      }
    },
    onClose() {
      S.onPreview = null;
      stopPreview();
    },
  });
  S.onPreview = () => {
    const box = sheet.el.querySelector('[data-listen]');
    if (!box) return;
    const top = box.closest('.sheet') ? box.closest('.sheet').scrollTop : 0;
    box.innerHTML = listenHTML();
    if (box.closest('.sheet')) box.closest('.sheet').scrollTop = top;
  };
}

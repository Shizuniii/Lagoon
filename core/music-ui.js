// core/music-ui.js – alles, was man von der Musik sieht:
//  • die kleine Leiste oben („läuft gerade“ + Überspringen), aufklappbar mit Lautstärke,
//    „für mich aus“ und „als Nächstes“,
//  • das Fenster „Musik & Töne“ (Einstellungen) und „Musik und Effekte anhören“.
// Das Abspielen selbst steht in core/music.js; hier wird nur angezeigt und weitergereicht.

import { ICON, esc, store, openSheet, toast, applyAudioPrefs, soundPref, unlockAudio, FX, playFx, sound } from './ui.js';
import { isPermissionError } from './backend.js';
import { SLOTS, SLOT_LEVEL, TRACKS } from '../music/tracks.js';
import { tracksOf, nowPlaying, onMusicChange, skipTrack, refreshMusic, previewTrack, stopPreview, previewId } from './music.js';

const SVG = {
  disc: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9.25" fill="none" stroke="currentColor" stroke-width="1.9"/><circle cx="12" cy="12" r="2.4" fill="currentColor"/><path d="M12 5.6a6.4 6.4 0 0 1 6.4 6.4" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" opacity=".6"/></svg>',
  skip: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5.5 6.2v11.6L13.6 12zM12.5 6.2v11.6L20.6 12z" fill="currentColor"/></svg>',
  volume: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor"/><path d="M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.8 7.8 0 0 1 0 11" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  mute: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor"/><path d="M16 9.5l5 5M21 9.5l-5 5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
};

const mmss = (sec) => {
  const s = Math.max(0, Math.floor(sec || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

// ---------- Leiste oben ----------

let panel = null; // aufgeklapptes Fenster der Leiste
let tick = null;
let skipping = false;

const pillKey = (np) => (np ? [np.slot, np.state, np.track ? np.track.id : '', np.canSkip, !!panel, skipping].join('|') : '');

function pillHTML(np) {
  const off = np.state === 'off';
  const name = off ? 'Musik aus' : np.track ? np.track.title : SLOTS[np.slot];
  const extra = np.state === 'paused' ? ' – Pause, solange die Frage etwas abspielt' : np.state === 'preview' ? ' – Pause zum Probehören' : '';
  const aria = off ? 'Musik ist für dich aus. Öffnen' : `Läuft gerade: ${name}${np.track ? ` von ${np.track.artist}` : ''}${extra}. Mehr anzeigen`;
  const skip =
    np.canSkip && !off
      ? `<button class="np-skip" type="button" data-action="np-skip" aria-label="Stück überspringen – für alle im Raum" title="Überspringen (für alle)"${skipping ? ' disabled' : ''}>${SVG.skip}</button>`
      : '';
  return `<button class="np-main" type="button" data-action="np-open" aria-haspopup="dialog" aria-expanded="${!!panel}" aria-label="${esc(aria)}" title="${esc(name)}">
      <span class="np-disc">${off ? SVG.mute : SVG.disc}</span><span class="np-title">${esc(name)}</span></button>${skip}`;
}

/** Platz für die Leiste in der Kopfzeile (wird nach jedem Zeichnen und bei jedem Wechsel aufgefrischt). */
export function musicWidgetHTML() {
  const np = nowPlaying();
  return `<div class="np${np ? ` np-${np.state}` : ''}" data-np data-k="${esc(pillKey(np))}"${np ? '' : ' hidden'}>${np ? pillHTML(np) : ''}</div>`;
}

export function syncMusicWidget() {
  const np = nowPlaying();
  const key = pillKey(np);
  document.querySelectorAll('[data-np]').forEach((el) => {
    el.hidden = !np;
    if (el.dataset.k === key) return;
    el.dataset.k = key;
    el.className = np ? `np np-${np.state}` : 'np';
    el.innerHTML = np ? pillHTML(np) : '';
  });
  if (!np) closePanel();
  else updatePanel(np);
}

onMusicChange(syncMusicWidget);

/** Überspringen – mit gemeinsamer Uhr für alle im Raum. */
export async function skipMusic() {
  if (skipping) return;
  skipping = true;
  syncMusicWidget();
  unlockAudio();
  try {
    if (!(await skipTrack())) toast('Hier gibt es gerade nichts zu überspringen.');
  } catch (err) {
    console.warn('Überspringen fehlgeschlagen', err);
    toast(isPermissionError(err) ? 'Überspringen geht erst, wenn die neuen Firebase-Regeln drin sind.' : 'Überspringen hat nicht geklappt.');
  } finally {
    skipping = false;
    syncMusicWidget();
  }
}

export function toggleMusicPanel() {
  if (panel) closePanel(true);
  else openPanel();
}

function panelSkeleton() {
  return `<div class="np-head"><span class="np-disc big">${SVG.disc}</span>
      <div class="np-text"><strong data-p="title"></strong><span data-p="artist"></span></div></div>
    <div class="np-time"><span data-p="slot"></span><span data-p="time"></span></div>
    <div class="np-bar" aria-hidden="true"><span data-p="bar"></span></div>
    <p class="np-next" data-p="next"></p>
    <div class="np-ctrls">
      <button class="btn secondary" type="button" data-np-act="skip">${SVG.skip} Überspringen</button>
      <button class="btn ghost" type="button" data-np-act="mute"></button>
    </div>
    <label class="np-vol"><span class="np-vol-icon">${SVG.volume}</span>
      <input type="range" min="0" max="100" step="5" data-np-vol aria-label="Lautstärke Musik (nur für dich)">
      <output data-p="vol"></output></label>
    <p class="np-hint" data-p="hint"></p>
    <button class="btn ghost np-more" type="button" data-np-act="settings">Musik &amp; Töne …</button>`;
}

function setText(sel, text) {
  const el = panel && panel.querySelector(`[data-p="${sel}"]`);
  if (el && el.textContent !== text) el.textContent = text;
  return el;
}

function updatePanel(np = nowPlaying()) {
  if (!panel) return;
  if (!np) return closePanel();
  panel.className = `np-panel np-${np.state}`;
  const off = np.state === 'off';
  const t = np.track;
  setText('title', off ? 'Musik ist für dich aus' : t ? t.title : '–');
  setText('artist', t ? t.artist : '');
  setText('slot', `${SLOTS[np.slot]}${SLOT_LEVEL[np.slot] < 0.7 ? ' · leiser' : ''}${np.state === 'paused' ? ' · Pause (Frage spielt etwas ab)' : ''}`);
  setText('time', t ? `${mmss(np.t)} / ${mmss(t.dur)}` : '');
  const bar = panel.querySelector('[data-p="bar"]');
  if (bar) bar.style.width = `${t ? Math.min(100, Math.max(0, (np.t / t.dur) * 100)).toFixed(1) : 0}%`;
  const next = setText('next', np.next ? `Als Nächstes: ${np.next.title} – ${np.next.artist}` : '');
  if (next) next.hidden = !np.next;
  const skip = panel.querySelector('[data-np-act="skip"]');
  if (skip) {
    skip.hidden = !np.canSkip || off;
    skip.disabled = skipping;
  }
  const mute = panel.querySelector('[data-np-act="mute"]');
  const muteHTML = off ? `${SVG.volume} Musik an` : `${SVG.mute} Für mich aus`;
  if (mute && mute.dataset.k !== String(off)) {
    mute.dataset.k = String(off);
    mute.innerHTML = muteHTML;
  }
  const range = panel.querySelector('[data-np-vol]');
  const v = soundPref('musicLevel');
  if (range && document.activeElement !== range && Number(range.value) !== v) range.value = String(v);
  setText('vol', `${v} %`);
  setText('hint', np.shared ? 'Überspringen gilt für alle im Raum. Lautstärke und „Für mich aus“ nur für dich.' : 'Lautstärke und „Für mich aus“ gelten nur für dich.');
}

function place() {
  const anchor = document.querySelector('.topbar [data-np]:not([hidden]) .np-main');
  if (!panel || !anchor) return;
  const r = anchor.getBoundingClientRect();
  panel.style.setProperty('--top', `${Math.max(8, Math.round(r.bottom + 6))}px`);
  panel.style.setProperty('--right', `${Math.max(8, Math.round(document.documentElement.clientWidth - r.right))}px`);
}

function onPanelClick(e) {
  const btn = e.target.closest('[data-np-act]');
  if (!btn || btn.disabled) return;
  const act = btn.dataset.npAct;
  if (act === 'skip') skipMusic();
  if (act === 'mute') {
    store.set('music', !soundPref('music'));
    unlockAudio();
    refreshMusic();
  }
  if (act === 'settings') {
    closePanel();
    openSoundSettings();
  }
}

function onPanelInput(e) {
  if (!e.target.matches('[data-np-vol]')) return;
  const v = Math.max(0, Math.min(100, Math.round(Number(e.target.value) || 0)));
  store.set('musicLevel', v);
  unlockAudio();
  applyAudioPrefs();
  setText('vol', `${v} %`);
}

function onOutside(e) {
  if (!panel || panel.contains(e.target) || e.target.closest('[data-np]')) return;
  closePanel();
}

function onKey(e) {
  if (e.key === 'Escape' && panel) {
    e.stopPropagation();
    closePanel(true);
  }
}

function openPanel() {
  const np = nowPlaying();
  if (panel || !np) return;
  panel = document.createElement('div');
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'Musik');
  panel.innerHTML = panelSkeleton();
  document.body.append(panel);
  place();
  updatePanel(np);
  panel.addEventListener('click', onPanelClick);
  panel.addEventListener('input', onPanelInput);
  document.addEventListener('pointerdown', onOutside, true);
  document.addEventListener('keydown', onKey, true);
  window.addEventListener('resize', place);
  tick = setInterval(() => updatePanel(), 500);
  syncMusicWidget();
  const first = panel.querySelector('button:not([hidden]):not(:disabled)');
  if (first) first.focus({ preventScroll: true });
}

function closePanel(refocus = false) {
  if (!panel) return;
  panel.remove();
  panel = null;
  clearInterval(tick);
  document.removeEventListener('pointerdown', onOutside, true);
  document.removeEventListener('keydown', onKey, true);
  window.removeEventListener('resize', place);
  syncMusicWidget();
  if (refocus) {
    const b = document.querySelector('.topbar [data-np]:not([hidden]) .np-main');
    if (b) b.focus({ preventScroll: true });
  }
}

// ---------- Fenster „Musik & Töne“ ----------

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
        if (key === 'music') refreshMusic();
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
      syncMusicWidget();
    },
  });
}

// ---------- Fenster „Musik und Effekte anhören“ ----------

function listenHTML() {
  const playing = previewId();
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
  let shown = previewId();
  let unsub = null;
  const sheet = openSheet({
    title: 'Musik und Effekte anhören',
    wide: true,
    body: `<div data-listen>${listenHTML()}</div>`,
    onAction(action, btn) {
      if (action === 'pv') {
        const id = btn.dataset.id;
        if (previewId() === id) stopPreview();
        else previewTrack(id);
      }
      if (action === 'fx') {
        unlockAudio();
        playFx(btn.dataset.k, btn.dataset.v);
      }
    },
    onClose() {
      if (unsub) unsub();
      stopPreview();
    },
  });
  // Nur neu zeichnen, wenn sich das Probehören ändert (Start, Stopp, Ende des Stücks)
  unsub = onMusicChange(() => {
    if (previewId() === shown) return;
    shown = previewId();
    const box = sheet.el.querySelector('[data-listen]');
    if (!box) return;
    const scroller = box.closest('.sheet');
    const top = scroller ? scroller.scrollTop : 0;
    box.innerHTML = listenHTML();
    if (scroller) scroller.scrollTop = top;
  });
}

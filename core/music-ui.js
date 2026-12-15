// core/music-ui.js – alles, was man von der Musik sieht:
//  • die kleine Leiste oben („läuft gerade“ + Überspringen), aufklappbar mit Pause, Lautstärke,
//    „für mich aus“, „als Nächstes“ und „wieder mit allen hören“ / „alle zurückholen“,
//  • das Fenster „Musik & Töne“ (Einstellungen) und „Musik und Effekte anhören“.
// Das Abspielen selbst steht in core/music.js; hier wird nur angezeigt und weitergereicht.

import { ICON, esc, store, openSheet, toast, applyAudioPrefs, soundPref, unlockAudio, FX, SAMPLES, playFx, sound } from './ui.js';
import { isPermissionError } from './backend.js';
import { SLOTS, SLOT_LEVEL, TRACKS } from '../music/tracks.js';
import { tracksOf, nowPlaying, onMusicChange, skipTrack, togglePause, rejoinMusic, regroupMusic, refreshMusic, previewTrack, stopPreview, previewId } from './music.js';

const SVG = {
  disc: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9.25" fill="none" stroke="currentColor" stroke-width="1.9"/><circle cx="12" cy="12" r="2.4" fill="currentColor"/><path d="M12 5.6a6.4 6.4 0 0 1 6.4 6.4" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" opacity=".6"/></svg>',
  skip: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5.5 6.2v11.6L13.6 12zM12.5 6.2v11.6L20.6 12z" fill="currentColor"/></svg>',
  pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6.5" y="5.5" width="4" height="13" rx="1.2" fill="currentColor"/><rect x="13.5" y="5.5" width="4" height="13" rx="1.2" fill="currentColor"/></svg>',
  play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.6v12.8L18.4 12z" fill="currentColor"/></svg>',
  group: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8.5" r="3.2" fill="currentColor"/><circle cx="16.5" cy="9.5" r="2.6" fill="currentColor" opacity=".7"/><path d="M3 19c.6-3.4 3-5.2 6-5.2s5.4 1.8 6 5.2zM14.6 14.2c2.9-.4 5.6 1 6.4 4.8h-4.6" fill="currentColor"/></svg>',
  volume: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor"/><path d="M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.8 7.8 0 0 1 0 11" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  mute: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor"/><path d="M16 9.5l5 5M21 9.5l-5 5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
};

const mmss = (sec) => {
  const s = Math.max(0, Math.floor(sec || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

// ---------- Was man gerade tun darf ----------
// Wer den Raum leitet (Quizwand: Host, Wer bin ich: Admin), steuert für alle. Alle anderen
// überspringen und pausieren nur für sich – ab dann hören sie für sich, bis sie zurückkommen.

/** Für alle? (Raumleitung und gemeinsame Uhr) */
const forAll = (np) => np.lead && np.shared;

/** Darf jetzt übersprungen werden? (Nicht, wenn gar nichts läuft oder die Leitung angehalten hat.) */
const canSkip = (np) => np.canSkip && ['playing', 'loading', 'mypause'].includes(np.state);

/** Darf jetzt pausiert / weitergespielt werden? Bei „für alle angehalten“ nur die Leitung. */
const canPause = (np) => ['playing', 'loading', 'mypause', 'duck'].includes(np.state) || (np.state === 'held' && forAll(np));

function skipLabel(np) {
  if (!np.shared) return { text: 'Überspringen', aria: 'Stück überspringen' };
  return forAll(np)
    ? { text: 'Für alle überspringen', aria: 'Stück überspringen – für alle im Raum' }
    : { text: 'Für mich überspringen', aria: 'Stück überspringen – nur für dich' };
}

function pauseLabel(np) {
  if (forAll(np)) return np.state === 'held' ? { icon: SVG.play, text: 'Für alle weiter' } : { icon: SVG.pause, text: 'Für alle pausieren' };
  if (np.state === 'mypause') return { icon: SVG.play, text: 'Weiter' };
  return { icon: SVG.pause, text: np.shared ? 'Für mich pausieren' : 'Pause' };
}

const STATE_TEXT = {
  duck: 'Pause, solange die Frage etwas abspielt',
  held: 'von der Spielleitung für alle angehalten',
  mypause: 'für dich angehalten',
  preview: 'Pause zum Probehören',
};

// ---------- Leiste oben ----------

let panel = null; // aufgeklapptes Fenster der Leiste
let tick = null;
let busy = false; // Befehl für alle wird gerade gespeichert

const pillKey = (np) => (np ? [np.slot, np.state, np.track ? np.track.id : '', canSkip(np), forAll(np), np.solo, !!panel, busy].join('|') : '');

function pillHTML(np) {
  const off = np.state === 'off';
  const name = off ? 'Musik aus' : np.track ? np.track.title : SLOTS[np.slot];
  const extra = [STATE_TEXT[np.state], np.solo && np.shared ? 'du hörst gerade für dich' : ''].filter(Boolean).join(', ');
  const aria = off ? 'Musik ist für dich aus. Öffnen' : `Läuft gerade: ${name}${np.track ? ` von ${np.track.artist}` : ''}${extra ? ` – ${extra}` : ''}. Mehr anzeigen`;
  const sk = skipLabel(np);
  const skip =
    canSkip(np) && !off
      ? `<button class="np-skip" type="button" data-action="np-skip" aria-label="${esc(sk.aria)}" title="${esc(sk.text)}"${busy ? ' disabled' : ''}>${SVG.skip}</button>`
      : '';
  const badge = np.solo && np.shared && !off ? '<span class="np-badge" aria-hidden="true">für dich</span>' : '';
  return `<button class="np-main" type="button" data-action="np-open" aria-haspopup="dialog" aria-expanded="${!!panel}" aria-label="${esc(aria)}" title="${esc(name)}">
      <span class="np-disc">${off ? SVG.mute : SVG.disc}</span><span class="np-title">${esc(name)}</span>${badge}</button>${skip}`;
}

const pillClass = (np) => (np ? `np np-${np.state}${np.solo && np.shared ? ' np-solo' : ''}` : 'np');

/** Platz für die Leiste in der Kopfzeile (wird nach jedem Zeichnen und bei jedem Wechsel aufgefrischt). */
export function musicWidgetHTML() {
  const np = nowPlaying();
  return `<div class="${pillClass(np)}" data-np data-k="${esc(pillKey(np))}"${np ? '' : ' hidden'}>${np ? pillHTML(np) : ''}</div>`;
}

export function syncMusicWidget() {
  const np = nowPlaying();
  const key = pillKey(np);
  document.querySelectorAll('[data-np]').forEach((el) => {
    el.hidden = !np;
    if (el.dataset.k === key) return;
    el.dataset.k = key;
    el.className = pillClass(np);
    el.innerHTML = np ? pillHTML(np) : '';
  });
  if (!np) closePanel();
  else updatePanel(np);
}

onMusicChange(syncMusicWidget);

/** Befehl ausführen; was für alle gilt, wird gespeichert (kann an fehlenden Regeln scheitern). */
async function run(fn, none, fail) {
  if (busy) return;
  busy = true;
  syncMusicWidget();
  unlockAudio();
  try {
    if (!(await fn())) toast(none);
  } catch (err) {
    console.warn(fail, err);
    toast(isPermissionError(err) ? 'Das geht erst, wenn die neuen Firebase-Regeln drin sind.' : fail);
  } finally {
    busy = false;
    syncMusicWidget();
  }
}

/** Überspringen – für alle (Raumleitung) oder nur für sich. */
export const skipMusic = () => run(skipTrack, 'Hier gibt es gerade nichts zu überspringen.', 'Überspringen hat nicht geklappt.');
const pauseMusic = () => run(togglePause, 'Hier läuft gerade keine Musik.', 'Pause hat nicht geklappt.');
const regroup = () => run(regroupMusic, 'Zurückholen geht nur für die Spielleitung.', 'Zurückholen hat nicht geklappt.');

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
      <button class="btn secondary" type="button" data-np-act="skip"></button>
      <button class="btn secondary" type="button" data-np-act="pause"></button>
    </div>
    <div class="np-ctrls">
      <button class="btn primary" type="button" data-np-act="rejoin">${SVG.group} Wieder mit allen hören</button>
      <button class="btn secondary" type="button" data-np-act="regroup">${SVG.group} Alle zurückholen</button>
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

/** Knopf nur neu beschriften, wenn sich etwas ändert (sonst springt der Fokus). */
function setBtn(act, show, html, disabled = false) {
  const btn = panel && panel.querySelector(`[data-np-act="${act}"]`);
  if (!btn) return;
  btn.hidden = !show;
  btn.disabled = disabled;
  if (html != null && btn.dataset.k !== html) {
    btn.dataset.k = html;
    btn.innerHTML = html;
  }
}

function hintText(np) {
  if (!np.shared) return 'Lautstärke und „Für mich aus“ gelten nur für dich.';
  if (forAll(np)) return 'Du leitest den Raum: Überspringen und Pause gelten für alle. „Alle zurückholen“ holt alle dazu, die gerade für sich hören. Lautstärke und „Für mich aus“ gelten nur für dich.';
  if (np.solo) return 'Du hörst gerade für dich. „Wieder mit allen hören“ bringt dich zur gemeinsamen Stelle zurück.';
  return 'Alle hören dasselbe. Überspringen und Pause gelten nur für dich – danach hörst du für dich. Für alle steuert nur die Spielleitung.';
}

function updatePanel(np = nowPlaying()) {
  if (!panel) return;
  if (!np) return closePanel();
  panel.className = `np-panel np-${np.state}${np.solo && np.shared ? ' np-solo' : ''}`;
  const off = np.state === 'off';
  const t = np.track;
  setText('title', off ? 'Musik ist für dich aus' : t ? t.title : '–');
  setText('artist', t ? t.artist : '');
  const status = [SLOTS[np.slot], SLOT_LEVEL[np.slot] < 0.7 ? 'leiser' : '', STATE_TEXT[np.state] || '', np.solo && np.shared ? 'für dich' : '']
    .filter(Boolean)
    .join(' · ');
  setText('slot', status);
  setText('time', t ? `${mmss(np.t)} / ${mmss(t.dur)}` : '');
  const bar = panel.querySelector('[data-p="bar"]');
  if (bar) bar.style.width = `${t ? Math.min(100, Math.max(0, (np.t / t.dur) * 100)).toFixed(1) : 0}%`;
  const next = setText('next', np.next ? `Als Nächstes: ${np.next.title} – ${np.next.artist}` : '');
  if (next) next.hidden = !np.next;
  const sk = skipLabel(np);
  setBtn('skip', canSkip(np) && !off, `${SVG.skip} ${esc(sk.text)}`, busy);
  const pl = pauseLabel(np);
  setBtn('pause', canPause(np) && !off, `${pl.icon} ${esc(pl.text)}`, busy);
  setBtn('rejoin', np.shared && !np.lead && np.solo, null, busy);
  setBtn('regroup', forAll(np), null, busy);
  setBtn('mute', true, off ? `${SVG.volume} Musik an` : `${SVG.mute} Für mich aus`);
  const range = panel.querySelector('[data-np-vol]');
  const v = soundPref('musicLevel');
  if (range && document.activeElement !== range && Number(range.value) !== v) range.value = String(v);
  setText('vol', `${v} %`);
  setText('hint', hintText(np));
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
  if (act === 'pause') pauseMusic();
  if (act === 'rejoin') {
    unlockAudio();
    rejoinMusic();
  }
  if (act === 'regroup') regroup();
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
        <p class="muted small">Alle hören dasselbe Stück an derselben Stelle. Für alle überspringen oder anhalten kann nur die Spielleitung – wer sonst überspringt oder anhält, hört ab dann für sich. Lautstärke und „Musik“ stellt jede Person selbst ein. Bei Fragen läuft die Musik leiser; spielt eine Frage ein Video oder einen Ton ab, macht sie Pause.</p>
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
    .map(([kind, set]) => {
      const vars = ['now', 'A', 'B', 'C'].filter((v) => set[v]);
      const btns =
        vars.length === 1
          ? `<button class="btn secondary" data-sa="fx" data-k="${kind}" data-v="now" aria-label="${esc(set.label)} anhören">${ICON.play} Anhören</button>`
          : vars.map((v) => `<button class="btn ${v === 'now' ? 'ghost' : 'secondary'}" data-sa="fx" data-k="${kind}" data-v="${v}">${v === 'now' ? 'Jetzt' : v}</button>`).join('');
      return `<li class="fx-row"><span>${esc(set.label)}</span><div class="fx-btns">${btns}</div></li>`;
    })
    .join('');
  const hasVariants = Object.values(FX).some((set) => set.A);
  const credits = TRACKS.filter((t) => t.credit)
    .map((t) => `<li>${esc(t.credit)}</li>`)
    .join('');
  const sfxCredits = Object.values(SAMPLES)
    .map((x) => `<li>${esc(x.credit)}</li>`)
    .join('');
  return `<div class="stack listen">
    ${slots}
    <section class="stack-tight"><h3>Effekte</h3>
      ${hasVariants ? '<p class="muted small">„Jetzt“ ist der Ton, der gerade im Spiel läuft. A, B und C sind neue Vorschläge.</p>' : ''}
      <ul class="fx-list">${fx}</ul></section>
    <section class="stack-tight credits"><h3>Musik von</h3><ul>${credits}</ul>
      <p class="muted small">HoliznaCC0, gilzoide und burabotti: gemeinfrei (CC0). Melodigne, Music_For_Videos, PaoloArgento, Franzian-Deo, Sonican und NiKneT_Art: Pixabay-Lizenz (pixabay.com).</p>
      <h3>Effekte von</h3><ul>${sfxCredits}</ul>
      <p class="muted small">Pixabay-Lizenz (pixabay.com). Die übrigen Töne sind im Spiel gebaut.</p></section>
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

// core/ui.js – gemeinsame Bausteine für Plattform und Spiele.

export const COLORS = ['c-yellow', 'c-pink', 'c-mint', 'c-sky', 'c-orange', 'c-lilac'];

export const ICON = {
  menu: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg>',
  close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>',
  crown: '<svg class="crown" viewBox="0 0 24 24" fill="currentColor" aria-label="Admin" role="img"><path d="M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5L3 8z"/></svg>',
  mic: '<svg class="crown" viewBox="0 0 24 24" fill="currentColor" aria-label="Host" role="img"><path d="M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zm-7 9h2a5 5 0 0 0 10 0h2a7 7 0 0 1-6 6.9V21h-2v-2.1A7 7 0 0 1 5 12z"/></svg>',
  check: '<svg class="check" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7"/></svg>',
  cross: '<svg class="check" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17"/></svg>',
  up: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 15l6-6 6 6"/></svg>',
  down: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>',
  share: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="vertical-align:-3px"><path d="M12 3v12M7.5 7.5L12 3l4.5 4.5M5 11v9h14v-9"/></svg>',
  dots: '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true" style="vertical-align:-3px"><circle cx="12" cy="5" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="12" cy="19" r="2"/></svg>',
  dice: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="3.5"/><circle cx="9" cy="9" r="1.4" fill="currentColor" stroke="none"/><circle cx="15" cy="15" r="1.4" fill="currentColor" stroke="none"/><circle cx="15" cy="9" r="1.4" fill="currentColor" stroke="none"/><circle cx="9" cy="15" r="1.4" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none"/></svg>',
  arrow: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12h15M13 6l6 6-6 6"/></svg>',
  play: '<svg class="ico" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z"/></svg>',
  pause: '<svg class="ico" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4.2" height="14" rx="1.2"/><rect x="13.8" y="5" width="4.2" height="14" rx="1.2"/></svg>',
  restart: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12a8 8 0 1 0 2.4-5.7"/><path d="M4 4v4.5h4.5"/></svg>',
  image: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><circle cx="9" cy="10" r="1.8"/><path d="M4 17l5-4.5 4 3.5 3-2.5 4 3.5"/></svg>',
  video: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="6" width="13" height="12" rx="2.5"/><path d="M16 10.5l5-3v9l-5-3z"/></svg>',
  audio: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/></svg>',
  timer: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="13.5" r="7.5"/><path d="M12 9.5v4l2.5 2M9.5 3h5"/></svg>',
  camera: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="6.5" width="13" height="11" rx="2.5"/><path d="M15.5 10.5l6-3.5v10l-6-3.5z"/></svg>',
  card: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><rect x="5.5" y="3" width="13" height="18" rx="2.5" transform="rotate(8 12 12)"/><path d="M12.6 8.6l1.2 2.4 2.6.4-1.9 1.8.5 2.6-2.4-1.3-2.3 1.3.4-2.6-1.9-1.8 2.6-.4z" fill="currentColor" stroke="none"/></svg>',
  eye: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/></svg>',
  shield: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l7.5 3v5.5c0 4.6-3.2 8.2-7.5 9.5-4.3-1.3-7.5-4.9-7.5-9.5V6z"/></svg>',
  swap: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9h13l-3.5-3.5M20 15H7l3.5 3.5"/></svg>',
  team: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="8" r="3.2"/><circle cx="17" cy="9.5" r="2.6"/><path d="M3 19.5c.6-3.4 3-5.3 6-5.3s5.4 1.9 6 5.3M15 14.6c2.9-.3 5.2 1.4 5.8 4.6"/></svg>',
  zoom: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7"/></svg>',
  gift: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 11h16v9H4zM3 7.5h18V11H3zM12 7.5V20M12 7.5c-1.6-3.6-5.6-3.9-5.6-1.6 0 1.5 2.4 1.6 5.6 1.6zM12 7.5c1.6-3.6 5.6-3.9 5.6-1.6 0 1.5-2.4 1.6-5.6 1.6z"/></svg>',
  duel: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 4l9.5 9.5M20 4l-9.5 9.5M6.5 14.5l3 3M17.5 14.5l-3 3M4.5 19.5l3-3M19.5 19.5l-3-3"/></svg>',
  ban: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M6 6l12 12"/></svg>',
  plus: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
  minus: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M5 12h14"/></svg>',
  left: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>',
  right: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>',
  trash: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13"/></svg>',
  copy: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2.5"/><path d="M16 8V5.5A1.5 1.5 0 0 0 14.5 4h-9A1.5 1.5 0 0 0 4 5.5v9A1.5 1.5 0 0 0 5.5 16H8"/></svg>',
  warn: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4l9 16H3z"/><path d="M12 10v4.5M12 17.5v.01"/></svg>',
  emote: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M8.5 14.2c.9 1.3 2.1 2 3.5 2s2.6-.7 3.5-2"/><path d="M9 9.6v.6M15 9.6v.6"/></svg>',
  bulb: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.5 18h5M10.5 21h3"/><path d="M12 3a6 6 0 0 0-3.7 10.7c.7.6 1.2 1.4 1.2 2.3h5c0-.9.5-1.7 1.2-2.3A6 6 0 0 0 12 3z"/></svg>',
};

export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export function hash(str) {
  let h = 2166136261;
  for (const ch of String(str)) {
    h ^= ch.codePointAt(0);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export const tilt = (key) => (((hash(key) % 7) - 3) * 0.8).toFixed(1);

export const store = {
  get(key, fallback) {
    try {
      const v = localStorage.getItem('wbi:' + key);
      return v == null ? fallback : JSON.parse(v);
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem('wbi:' + key, JSON.stringify(value));
      return true;
    } catch {
      return false;
    }
  },
  del(key) {
    try {
      localStorage.removeItem('wbi:' + key);
    } catch {}
  },
};

export const makeId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
export const $ = (sel, root = document) => root.querySelector(sel);
export const slot = (root, name) => root.querySelector(`[data-slot="${name}"]`);

export function setHTML(el, html) {
  if (!el || el._html === html) return;
  // Was gerade getippt wird, überlebt das Neuzeichnen – aber nur in dasselbe Feld (gleiches data-keep).
  const kept = [...el.querySelectorAll('[data-keep]')]
    .map((i) => ({ k: i.dataset.keep, v: i.value, f: document.activeElement === i, s: i.selectionStart, e: i.selectionEnd }))
    .filter((x) => x.v || x.f);
  el.innerHTML = html;
  el._html = html;
  kept.forEach((x) => {
    const i = [...el.querySelectorAll('[data-keep]')].find((n) => n.dataset.keep === x.k);
    if (!i) return;
    if (x.v && !i.value) i.value = x.v;
    if (x.f) {
      i.focus({ preventScroll: true });
      try {
        i.setSelectionRange(x.s, x.e);
      } catch {
        /* Zahlenfelder kennen keine Auswahl */
      }
    }
  });
}

/**
 * Bildschirmhöhe ausnutzen: Elemente mit data-fit bekommen --fit-h – den Platz von ihrer Oberkante
 * (oder der von data-fit-target) bis zum unteren Fensterrand, abzüglich data-fit Pixel für das, was
 * darunter noch zu sehen sein soll (z. B. der Buzzer). So passen Board und Video auf jeden
 * Bildschirm, ohne dass jemand zoomen muss. data-fit-min: nie kleiner als so viele Pixel.
 */
export function fitHeights(root = document) {
  const vh = window.innerHeight;
  root.querySelectorAll('[data-fit]').forEach((el) => {
    const target = (el.dataset.fitTarget && el.querySelector(el.dataset.fitTarget)) || el;
    if (!target.getClientRects().length) return; // versteckt
    const top = target.getBoundingClientRect().top + window.scrollY;
    const h = Math.max(Number(el.dataset.fitMin) || 220, Math.round(vh - top - (Number(el.dataset.fit) || 0)));
    const v = `${h}px`;
    if (el.style.getPropertyValue('--fit-h') !== v) el.style.setProperty('--fit-h', v);
  });
}

/** Videos merken sich ihr Seitenverhältnis (--ar) – damit sie ohne schwarze Balken groß werden. */
export function watchVideoRatios() {
  document.addEventListener(
    'loadedmetadata',
    (e) => {
      const v = e.target;
      if (!v || v.tagName !== 'VIDEO' || !v.videoWidth || !v.videoHeight) return;
      const ar = (v.videoWidth / v.videoHeight).toFixed(4);
      v.style.setProperty('--ar', ar);
      const box = v.closest('.qmedia');
      if (box) box.style.setProperty('--ar', ar); // der Rahmen passt sich an – der Vergrößern-Knopf sitzt dann am Bild
    },
    true
  );
}

// ---------- Kleine Effekte (Punkte fliegen, Konfetti) ----------
// Liegen in einer eigenen Ebene über der Seite – so überleben sie das Neuzeichnen der Listen.

export const reducedMotion = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

function fxLayer() {
  let el = document.getElementById('fx-layer');
  if (!el) {
    el = document.createElement('div');
    el.id = 'fx-layer';
    el.setAttribute('aria-hidden', 'true');
    document.body.append(el);
  }
  return el;
}

/**
 * CSS-Animation (Klasse) neu starten – auch wenn sie gerade schon läuft. Die Klasse geht wieder weg,
 * wenn die eigene Animation des Elements endet – oder nach ms (für Klassen, die nur Kinder bewegen).
 */
export function restartAnim(el, cls, ms = 0) {
  if (!el || reducedMotion()) return;
  el.classList.remove(cls);
  void el.offsetWidth; // neu starten
  el.classList.add(cls);
  if (ms) {
    setTimeout(() => el.classList.remove(cls), ms);
    return;
  }
  const done = (e) => {
    if (e.target !== el) return;
    el.removeEventListener('animationend', done);
    el.classList.remove(cls);
  };
  el.addEventListener('animationend', done);
}

/** Text, der über einem Element aufsteigt und verblasst (z. B. „+200“). */
export function floatText(anchor, text, cls = '') {
  if (!anchor || reducedMotion() || !anchor.getClientRects().length) return;
  const r = anchor.getBoundingClientRect();
  const el = document.createElement('span');
  el.className = `fx-float ${cls}`;
  el.textContent = text;
  el.style.left = `${r.left + r.width / 2}px`;
  el.style.top = `${r.top}px`;
  fxLayer().append(el);
  el.animate(
    [
      { transform: 'translate(-50%, 0) scale(0.7)', opacity: 0 },
      { transform: 'translate(-50%, -14px) scale(1.15)', opacity: 1, offset: 0.2 },
      { transform: 'translate(-50%, -44px) scale(1)', opacity: 0 },
    ],
    { duration: 1400, easing: 'cubic-bezier(.2,.8,.2,1)' }
  ).onfinish = () => el.remove();
}

const CONFETTI = ['#ffd84d', '#ff8dbb', '#7fe3b6', '#86ccff', '#ffae63', '#cdb0ff'];

/** Konfetti aus der Mitte eines Elements (oder des Fensters). n: wie viele Schnipsel. */
export function confetti(anchor = null, n = 60) {
  if (reducedMotion()) return;
  const r = anchor && anchor.getClientRects().length ? anchor.getBoundingClientRect() : { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight * 0.6 };
  const x0 = r.left + r.width / 2;
  const y0 = r.top + r.height / 2;
  const layer = fxLayer();
  for (let i = 0; i < n; i++) {
    const el = document.createElement('i');
    el.className = 'fx-confetti';
    el.style.background = CONFETTI[i % CONFETTI.length];
    el.style.left = `${x0}px`;
    el.style.top = `${y0}px`;
    if (i % 3 === 0) el.style.borderRadius = '50%';
    layer.append(el);
    const ang = Math.random() * Math.PI * 2;
    const power = 90 + Math.random() * (n > 30 ? 260 : 120);
    const dx = Math.cos(ang) * power;
    const dy = Math.sin(ang) * power * 0.7 - 120;
    const spin = (Math.random() - 0.5) * 900;
    el.animate(
      [
        { transform: 'translate(-50%, -50%) rotate(0deg)', opacity: 1 },
        { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) rotate(${spin / 2}deg)`, opacity: 1, offset: 0.45 },
        { transform: `translate(calc(-50% + ${dx * 1.3}px), calc(-50% + ${dy + 260}px)) rotate(${spin}deg)`, opacity: 0 },
      ],
      { duration: 1300 + Math.random() * 700, easing: 'cubic-bezier(.15,.7,.35,1)' }
    ).onfinish = () => el.remove();
  }
}

export function fmtDuration(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(total / 60);
  const s = String(total % 60).padStart(2, '0');
  return `${m}:${s}`;
}

export const fmtSeconds = (ms) => (ms / 1000).toFixed(2).replace('.', ',') + ' s';
export const fmtPoints = (n) => (n > 0 ? '+' : n < 0 ? '−' : '±') + Math.abs(n);

export const normalize = (s) =>
  String(s || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '');

/** Klebezettel mit Marker-Schrift. color = CSS-Klasse wie 'c-yellow'. */
/** Nur Bilder, die wir selbst erzeugen (JPEG als data:-Link) oder https-Links – alles andere wird ignoriert. */
export function safeImg(src) {
  if (typeof src !== 'string') return '';
  if (src.length <= 200000 && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(src)) return src;
  if (src.length <= 2000 && /^https:\/\/[^\s"'<>\\]+$/i.test(src)) return src;
  return '';
}

export function noteHTML({ color = 'c-yellow', key = '', name = null, hint = null, img = null, mystery = false, fit = 40, extra = '', sub = '', cls = '' } = {}) {
  let inner;
  const pic = mystery || name == null ? '' : safeImg(img);
  const f = pic ? Math.round(fit * 0.6) : fit;
  if (mystery) inner = `<div class="note-name"><span data-fit="${Math.round(fit * 1.6)}">?</span></div>`;
  else if (name == null) inner = `<div class="note-name"><span data-fit="${fit}">…</span></div>`;
  else inner = `<div class="note-name"><span data-fit="${f}">${esc(name)}</span></div>`;
  if (pic) inner = `<div class="note-img"><img src="${esc(pic)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" draggable="false"></div>${inner}`;
  if (hint && !mystery) inner += `<div class="note-hint" title="${esc(hint)}">${esc(hint)}</div>`;
  if (sub) inner += `<div class="note-sub">${esc(sub)}</div>`;
  const classes = ['note', color, mystery ? 'mystery' : '', !mystery && name == null ? 'pending' : '', pic ? 'has-img' : '', cls].filter(Boolean).join(' ');
  return `<div class="${classes}" style="--tilt:${tilt(key)}deg">${inner}${extra}</div>`;
}

/** Schrift in Zetteln so groß wie möglich, ohne Wörter zu trennen. */
export function fitNotes(root) {
  root.querySelectorAll('.note-name > span[data-fit]').forEach((span) => {
    const box = span.parentElement;
    if (!box.clientWidth || !box.clientHeight) return;
    const key = span.textContent + '|' + box.clientWidth + '|' + box.clientHeight;
    if (span._fitKey === key) return;
    span._fitKey = key;
    span.style.display = 'block';
    span.style.overflowWrap = 'normal';
    let size = Number(span.dataset.fit) || 40;
    span.style.fontSize = size + 'px';
    while (size > 11 && (span.offsetHeight > box.clientHeight || span.scrollWidth > span.clientWidth + 1)) {
      size -= 1.5;
      span.style.fontSize = size + 'px';
    }
    if (span.scrollWidth > span.clientWidth + 1) span.style.overflowWrap = 'anywhere';
  });
}

/** Einzeilige Beschriftungen verkleinern, bis das längste Wort passt (keine Trennung mitten im Wort). */
export function fitWords(root) {
  root.querySelectorAll('[data-fitw]').forEach((el) => {
    const box = el.parentElement;
    if (!box || !box.clientWidth) return;
    const key = el.textContent + '|' + box.clientWidth;
    if (el._fitKey === key) return;
    el._fitKey = key;
    // data-fitw="css": mit der Größe aus dem Stylesheet anfangen (z. B. mit clamp() je nach Bildschirm)
    let size = Number(el.dataset.fitw);
    if (!size) {
      el.style.fontSize = '';
      size = parseFloat(getComputedStyle(el).fontSize) || 16;
    }
    el.style.fontSize = size + 'px';
    while (size > 9 && el.scrollWidth > el.clientWidth + 1) {
      size -= 0.5;
      el.style.fontSize = size + 'px';
    }
  });
}

if (typeof document !== 'undefined' && document.fonts) {
  document.fonts.addEventListener('loadingdone', () => {
    document.querySelectorAll('[data-fit]').forEach((span) => {
      span._fitKey = null;
    });
    fitNotes(document.body);
    document.querySelectorAll('[data-fitw]').forEach((el) => {
      el._fitKey = null;
    });
    fitWords(document.body);
  });
}

// ---------- Meldungen ----------

export function announce(text) {
  const live = document.getElementById('live');
  if (!live) return;
  live.textContent = '';
  setTimeout(() => {
    live.textContent = text;
  }, 50);
}

let toastTimer = null;
export function toast(text) {
  let el = document.getElementById('toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'toast';
    el.className = 'toast';
    el.setAttribute('role', 'status');
    document.body.appendChild(el);
  }
  el.textContent = text;
  el.style.animation = 'none';
  void el.offsetWidth;
  el.style.animation = '';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.remove(), 3200);
}

// ---------- Blätter & Dialoge ----------

const openSheets = new Set();

export function openSheet({ title, body, wide = false, onAction = () => {}, onSubmit = () => {}, onClose = () => {}, onInput = null }) {
  const layer = document.getElementById('layer');
  const overlay = document.createElement('div');
  overlay.className = 'overlay';
  overlay.innerHTML = `<div class="sheet${wide ? ' wide' : ''}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
    <div class="sheet-head"><h2>${esc(title)}</h2><button class="icon-btn" data-sa="close" aria-label="Schließen">${ICON.close}</button></div>
    ${body}</div>`;
  const lastFocus = document.activeElement;
  let closed = false;
  const api = {
    el: overlay,
    close() {
      if (closed) return;
      closed = true;
      overlay.remove();
      openSheets.delete(api);
      document.removeEventListener('keydown', onKey);
      onClose();
      if (lastFocus && lastFocus.focus) lastFocus.focus({ preventScroll: true });
    },
  };
  const onKey = (e) => {
    // Esc schließt nur das oberste Fenster (z. B. das Zuschneiden, nicht auch den Editor darunter)
    if (e.key === 'Escape' && [...openSheets].pop() === api) api.close();
  };
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) return api.close();
    const btn = e.target.closest('[data-sa]');
    if (!btn || btn.disabled) return;
    if (btn.dataset.sa === 'close') return api.close();
    onAction(btn.dataset.sa, btn, api);
  });
  overlay.addEventListener('submit', (e) => {
    e.preventDefault();
    onSubmit(e.target, api);
  });
  if (onInput) overlay.addEventListener('input', (e) => onInput(e.target, api));
  document.addEventListener('keydown', onKey);
  layer.appendChild(overlay);
  openSheets.add(api);
  fitNotes(overlay);
  const first = overlay.querySelector('[data-autofocus]') || overlay.querySelector('.sheet-head .icon-btn');
  if (first) first.focus({ preventScroll: true });
  return api;
}

export function closeSheets() {
  [...openSheets].forEach((s) => s.close());
}

export function confirmDialog({ title, text, ok = 'Ja', cancel = 'Abbrechen', danger = false }) {
  return new Promise((resolve) => {
    let answered = false;
    openSheet({
      title,
      body: `<p class="lead">${esc(text)}</p><div class="sheet-actions">
        <button class="btn ${danger ? 'secondary danger' : 'primary'}" data-sa="ok" data-autofocus>${esc(ok)}</button>
        <button class="btn ghost" data-sa="cancel">${esc(cancel)}</button></div>`,
      onAction(name, btn, api) {
        answered = true;
        api.close();
        resolve(name === 'ok');
      },
      onClose() {
        if (!answered) resolve(false);
      },
    });
  });
}

// ---------- Ton, Vibration, Bildschirm an ----------

let audioCtx = null;
const unlockListeners = new Set();
/** Wird aufgerufen, sobald der Ton freigegeben ist (Browser erlauben ihn erst nach einem Klick). */
export const onAudioUnlock = (fn) => unlockListeners.add(fn);
const fireUnlock = () => unlockListeners.forEach((fn) => fn());
export function unlockAudio() {
  try {
    const fresh = !audioCtx;
    if (fresh) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume().then(fireUnlock, () => {});
    else if (fresh) fireUnlock();
  } catch {
    audioCtx = null;
  }
}
if (typeof document !== 'undefined') {
  document.addEventListener('pointerdown', unlockAudio, { passive: true });
  document.addEventListener('keydown', unlockAudio, { passive: true });
}

// Einstellungen für Musik und Töne (pro Gerät). „sound“ schaltet die Effekte.
export const SOUND_DEFAULTS = { music: true, musicLevel: 50, sound: true, sfxLevel: 50, soft: true };
export const soundPref = (key) => store.get(key, SOUND_DEFAULTS[key]);
/**
 * Regler 0–100 → Verstärkung. 50 % ist die Grundlautstärke; jeder Schritt ändert gleich viel
 * fürs Ohr (in Dezibel), nach oben wie nach unten. 0 % ist stumm.
 */
export const LEVELS = {
  music: { base: 0.173, db: 0.3 }, // 50 %: etwas leiser als vorher; 100 %: fast volle Lautstärke
  sfx: { base: 0.565, db: 0.18 },
};
export function levelGain(kind, v) {
  const n = Math.max(0, Math.min(100, Number(v) || 0));
  if (!n) return 0;
  const L = LEVELS[kind];
  return L.base * Math.pow(10, ((n - 50) * L.db) / 20);
}

let bus = null;
/** Ausgänge für Musik und Effekte – je mit eigener Lautstärke, danach „Höhen dämpfen“. */
export function audioBus() {
  if (!audioCtx) return null;
  if (!bus || bus.ctx !== audioCtx) {
    const soft = audioCtx.createBiquadFilter();
    soft.type = 'highshelf';
    soft.frequency.value = 3200;
    soft.gain.value = 0;
    const music = audioCtx.createGain();
    const fx = audioCtx.createGain();
    music.connect(soft);
    fx.connect(soft);
    soft.connect(audioCtx.destination);
    bus = { ctx: audioCtx, music, fx, soft };
    applyAudioPrefs(true);
  }
  return bus;
}

/** Lautstärken und Höhen-Dämpfer übernehmen (nach einer Änderung in den Einstellungen). */
export function applyAudioPrefs(instant = false) {
  if (!bus) return;
  const t = bus.ctx.currentTime;
  const set = (param, v) => (instant ? param.setValueAtTime(v, t) : param.setTargetAtTime(v, t, 0.06));
  set(bus.soft.gain, soundPref('soft') ? -8 : 0);
  set(bus.fx.gain, levelGain('sfx', soundPref('sfxLevel')));
  set(bus.music.gain, levelGain('music', soundPref('musicLevel')));
}

// ---------- Effekte ----------
// Jeder Moment hat seinen eigenen Klang, damit man sie auseinanderhalten kann: Marimba, Bläser und
// Posaune sind hier gebaut, Countdown, Buzzer und Joker sind Aufnahmen (sfx/). „now“ ist der Ton im
// Spiel; weitere Schlüssel (A, B, C) wären Vorschläge zum Probehören im Fenster „Musik & Töne“.

const NOTE = { C4: 261.63, E4: 329.63, G4: 392, C5: 523.25, E5: 659.25, G5: 783.99 };

function synth(b) {
  const ctx = b.ctx;
  const t0 = ctx.currentTime + 0.005;
  const at0 = (at) => t0 + at;
  /** Kleiner Raumhall (einmal je Ausgang gebaut) – macht die Töne voller. */
  const room = () => {
    if (!b.room) {
      const len = Math.floor(ctx.sampleRate * 0.9);
      const ir = ctx.createBuffer(2, len, ctx.sampleRate);
      for (let ch = 0; ch < 2; ch++) {
        const d = ir.getChannelData(ch);
        for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
      }
      const conv = ctx.createConvolver();
      conv.buffer = ir;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 3000;
      const g = ctx.createGain();
      g.gain.value = 0.22;
      conv.connect(lp).connect(g).connect(b.fx);
      b.room = conv;
    }
    return b.room;
  };
  /** Ausgang für einen Klang: optional Tiefpass und etwas Hall. */
  const dest = ({ lp = null, wet = 0 } = {}) => {
    const g = ctx.createGain();
    let last = g;
    if (lp) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = lp;
      g.connect(f);
      last = f;
    }
    last.connect(b.fx);
    if (wet) {
      const w = ctx.createGain();
      w.gain.value = wet;
      last.connect(w).connect(room());
    }
    return g;
  };
  const env = (g, at, len, vol, attack) => {
    g.gain.setValueAtTime(0.0001, at0(at));
    g.gain.exponentialRampToValueAtTime(vol, at0(at) + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, at0(at) + len);
  };
  const osc = (type, f, at, len, out, detune = 0) => {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f, at0(at));
    o.detune.value = detune;
    o.connect(out);
    o.start(at0(at));
    o.stop(at0(at) + len + 0.05);
    return o;
  };
  const vibrato = (o, at, len, f, depth = 0.012, rate = 5.5) => {
    const lfo = ctx.createOscillator();
    const amt = ctx.createGain();
    lfo.frequency.value = rate;
    amt.gain.setValueAtTime(0, at0(at));
    amt.gain.linearRampToValueAtTime(f * depth, at0(at) + Math.min(0.25, len / 2));
    lfo.connect(amt).connect(o.frequency);
    lfo.start(at0(at));
    lfo.stop(at0(at) + len + 0.05);
  };
  const S = {
    tone(f, at, len, { type = 'sine', vol = 0.2, attack = 0.006, to = null, glide = null, lp = null, wet = 0 } = {}) {
      const g = ctx.createGain();
      env(g, at, len, vol, attack);
      g.connect(dest({ lp, wet }));
      const o = osc(type, f, at, len, g);
      if (to) o.frequency.exponentialRampToValueAtTime(to, at0(at) + (glide || len));
    },
    /** Holz/Marimba: Grundton plus kurzer vierfacher Oberton. */
    mallet(f, at, len = 0.45, vol = 0.22, wet = 0) {
      S.tone(f, at, len, { vol, wet });
      S.tone(f * 3.9, at, Math.min(0.08, len), { vol: vol * 0.18 });
    },
    /** Bläser: je Ton zwei leicht verstimmte Sägezähne, Filter öffnet sich wie beim Anblasen. */
    brass(freqs, at, len, vol = 0.05) {
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, at0(at));
      g.gain.exponentialRampToValueAtTime(vol, at0(at) + 0.03);
      g.gain.setValueAtTime(vol, at0(at) + len * 0.6);
      g.gain.exponentialRampToValueAtTime(0.0001, at0(at) + len);
      const flt = ctx.createBiquadFilter();
      flt.type = 'lowpass';
      flt.Q.value = 1.5;
      flt.frequency.setValueAtTime(300, at0(at));
      flt.frequency.exponentialRampToValueAtTime(2200, at0(at) + 0.06);
      flt.frequency.exponentialRampToValueAtTime(900, at0(at) + len);
      flt.connect(g).connect(dest({ wet: 0.35 }));
      freqs.forEach((f) => [-7, 7].forEach((cents) => osc('sawtooth', f, at, len, flt, cents)));
    },
    /** Posaune mit Dämpfer: „wah“ durch den Filter, auf Wunsch mit Vibrato. */
    trombone(f, at, len, { to = null, vib = false, vol = 0.16 } = {}) {
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, at0(at));
      g.gain.exponentialRampToValueAtTime(vol, at0(at) + 0.04);
      g.gain.setValueAtTime(vol, at0(at) + len * 0.7);
      g.gain.exponentialRampToValueAtTime(0.0001, at0(at) + len);
      const flt = ctx.createBiquadFilter();
      flt.type = 'lowpass';
      flt.Q.value = 4;
      flt.frequency.setValueAtTime(250, at0(at));
      flt.frequency.exponentialRampToValueAtTime(1300, at0(at) + Math.min(0.12, len / 2));
      flt.frequency.exponentialRampToValueAtTime(450, at0(at) + len);
      flt.connect(g).connect(dest({ wet: 0.25 }));
      const o = osc('sawtooth', f, at, len, flt);
      if (to) o.frequency.exponentialRampToValueAtTime(to, at0(at) + len);
      if (vib) vibrato(o, at, len, f, 0.02, 6);
    },
    /** Aufgenommener Klang aus sfx/ (siehe SAMPLES); from: Stelle in der Datei oder 'last' = letzter Ton. */
    sample(name, at = 0, from = 0) {
      playSample(b, name, at0(at), from);
    },
  };
  return S;
}

// ---------- Aufgenommene Effekte (sfx/, Pixabay-Lizenz) ----------
// Beim ersten Klick geladen und einmal dekodiert. vol gleicht die Dateien an die übrigen Effekte an.

export const SAMPLES = {
  countdown: { url: 'sfx/countdown.mp3', vol: 0.8, credit: 'Countdown Sound Effect 8 Bit – lesiakower' },
  buzz: { url: 'sfx/buzz.mp3', vol: 0.56, credit: 'TV Show Hiter – alexis_gaming_cam' },
  joker: { url: 'sfx/joker.mp3', vol: 0.56, credit: 'Item Pick Up – freesound_community' },
};
const samples = new Map(); // Name → { promise, data: { buf, hits } | null }

/** Wo in der Datei die einzelnen Töne einsetzen (Sekunden) – für den Countdown. */
export function findHits(buf) {
  const d = buf.getChannelData(0);
  const step = Math.max(1, Math.round(buf.sampleRate * 0.005));
  const peaks = [];
  let top = 1e-6;
  for (let i = 0; i < d.length; i += step) {
    let m = 0;
    for (let j = i; j < Math.min(d.length, i + step); j++) m = Math.max(m, Math.abs(d[j]));
    peaks.push(m);
    top = Math.max(top, m);
  }
  const hits = [];
  let quiet = Infinity; // Blöcke seit dem letzten lauten Block
  peaks.forEach((m, i) => {
    if (m > top * 0.1) {
      if (quiet >= 20) hits.push((i * step) / buf.sampleRate); // ≥ 0,1 s Ruhe davor → neuer Ton
      quiet = 0;
    } else quiet++;
  });
  return hits;
}

/** Datei laden und dekodieren (einmal je Datei; nach einem Fehler beim nächsten Mal erneut). */
export function loadSample(name, ctx = audioCtx) {
  const def = SAMPLES[name];
  if (!def) return Promise.resolve(null);
  const have = samples.get(name);
  if (have) return have.promise;
  const dec = ctx || new OfflineAudioContext(1, 1, 44100);
  const entry = { promise: null, data: null };
  entry.promise = fetch(new URL(def.url, document.baseURI))
    .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`${def.url}: ${r.status}`))))
    .then((bytes) => dec.decodeAudioData(bytes))
    .then((buf) => (entry.data = { buf, hits: findHits(buf) }))
    .catch((err) => {
      console.warn('Effekt lädt nicht', err);
      samples.delete(name);
      return null;
    });
  samples.set(name, entry);
  return entry.promise;
}
onAudioUnlock(() => Object.keys(SAMPLES).forEach((n) => loadSample(n)));

const sampleNow = (name) => {
  const e = samples.get(name);
  return e && e.data;
};

/** Sample starten: when = Zeit der Audio-Uhr, from = Sekunde in der Datei oder 'last'. → Quelle */
function startSample(b, name, data, when, from) {
  const last = data.hits.length ? data.hits[data.hits.length - 1] : 0;
  const off = Math.max(0, from === 'last' ? last - 0.004 : from);
  const src = b.ctx.createBufferSource();
  src.buffer = data.buf;
  const g = b.ctx.createGain();
  g.gain.value = SAMPLES[name].vol;
  src.connect(g).connect(b.fx);
  src.start(Math.max(b.ctx.currentTime, when), off);
  return src;
}

/** Sample abspielen. Ist es noch nicht geladen, kommt es nur, wenn es gleich da ist (sonst zu spät). */
function playSample(b, name, when, from = 0) {
  const data = sampleNow(name);
  if (data) return void startSample(b, name, data, when, from);
  const asked = performance.now();
  loadSample(name, b.ctx).then((d) => {
    if (d && performance.now() - asked < 400) startSample(b, name, d, b.ctx.currentTime, from);
  });
}

/**
 * Countdown, dessen letzter Ton genau dann erklingt, wenn der Buzzer aufgeht (ms: Millisekunden
 * bis dahin). Reicht die Zeit nicht für den ganzen Countdown, setzt er beim nächsten passenden Ton
 * ein (nie mitten in einem); ist es schon so weit, kommt nur der letzte Ton. → Funktion zum Abbrechen.
 */
export function countdownSound(ms) {
  const b = audioBus();
  if (!soundPref('sound') || !b || b.ctx.state !== 'running') return () => {};
  const due = performance.now() + Math.max(0, ms);
  let src = null;
  let gone = false;
  const go = (data) => {
    if (gone || !data) return;
    const lat = b.ctx.outputLatency || b.ctx.baseLatency || 0; // bis der Ton aus dem Lautsprecher kommt
    const hits = data.hits.length ? data.hits : [0];
    const last = hits[hits.length - 1];
    const pos = last - ((due - performance.now()) / 1000 - lat); // Stelle, die jetzt dran wäre
    const t = b.ctx.currentTime;
    if (pos <= 0) src = startSample(b, 'countdown', data, t - pos, 0);
    else if (pos >= last) src = startSample(b, 'countdown', data, t, 'last');
    else {
      const next = hits.find((h) => h >= pos - 0.03); // gerade erst angefangen: mit einsteigen
      src = next <= pos ? startSample(b, 'countdown', data, t, pos) : startSample(b, 'countdown', data, t + (next - pos) - 0.004, next - 0.004);
    }
  };
  const data = sampleNow('countdown');
  if (data) go(data);
  else loadSample('countdown', b.ctx).then(go);
  return () => {
    gone = true;
    if (src) {
      try {
        src.stop();
      } catch {
        /* schon zu Ende */
      }
    }
  };
}

export const FX = {
  turn: {
    label: 'Du bist dran / du antwortest',
    now: (s) => { s.mallet(NOTE.C5, 0, 0.3, 0.18); s.mallet(NOTE.E5, 0.07, 0.3, 0.18); s.mallet(NOTE.G5, 0.14, 0.5, 0.18); }, // Marimba aufwärts
  },
  open: {
    label: 'Buzzer geht auf (Countdown, der letzte Ton ist das Öffnen)',
    now: (s) => s.sample('countdown'),
  },
  jround: {
    label: 'Joker-Runde beginnt',
    now: (s) => s.sample('countdown', 0, 'last'), // nur der hohe Schlusston des Countdowns
  },
  buzz: {
    label: 'Du hast gebuzzert',
    now: (s) => s.sample('buzz'),
  },
  right: {
    label: 'Deine Antwort war richtig',
    now: (s) => { s.brass([NOTE.C4, NOTE.E4, NOTE.G4], 0, 0.14); s.brass([NOTE.C4, NOTE.E4, NOTE.G4, NOTE.C5], 0.16, 0.85); }, // Bläser „Ta-daa“
  },
  wrong: {
    label: 'Deine Antwort war falsch',
    now: (s) => { [233.08, 220, 207.65].forEach((f, i) => s.trombone(f, i * 0.3, 0.28)); s.trombone(196, 0.9, 0.95, { vib: true }); }, // traurige Posaune
  },
  joker: {
    label: 'Jemand setzt einen Joker ein',
    now: (s) => s.sample('joker'),
  },
};
/** Für Tests: einen Effekt in einen beliebigen Ausgang rendern. */
export const fxSynth = (b) => synth(b);

/** Einen Effekt abspielen – auch zum Probehören einer bestimmten Variante. */
export function playFx(kind, variant = null) {
  const b = audioBus();
  const set = FX[kind] || FX.turn;
  const make = set[variant || 'now'] || set.now;
  if (!b || b.ctx.state !== 'running') return;
  make(synth(b));
}

export function sound(kind = 'turn') {
  if (!soundPref('sound')) return;
  playFx(kind);
}

export function vibrate(pattern) {
  const touched = !navigator.userActivation || navigator.userActivation.hasBeenActive;
  if (navigator.vibrate && touched) navigator.vibrate(pattern);
}

let wakeLock = null;
let wakeBusy = false;
let wakeWanted = false;
export async function keepScreenOn(want) {
  wakeWanted = !!want;
  if (wakeBusy || !('wakeLock' in navigator)) return;
  wakeBusy = true;
  try {
    const shouldHold = wakeWanted && document.visibilityState === 'visible';
    if (shouldHold && !wakeLock) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => {
        wakeLock = null;
      });
    } else if (!shouldHold && wakeLock) {
      await wakeLock.release();
      wakeLock = null;
    }
  } catch {
    wakeLock = null;
  } finally {
    wakeBusy = false;
  }
}
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => keepScreenOn(wakeWanted));
}

/**
 * Takt, der auch weiterläuft, wenn das Fenster verdeckt oder minimiert ist. Browser bremsen normale
 * Timer dort auf einmal pro Sekunde (Chrome nach 5 Minuten sogar auf einmal pro Minute) – Timer in
 * einem Web Worker bremsen sie nicht. Gibt eine Funktion zum Anhalten zurück.
 */
export function steadyInterval(fn, ms) {
  try {
    const src = 'let t=null;onmessage=(e)=>{clearInterval(t);t=null;if(e.data>0)t=setInterval(()=>postMessage(0),e.data)};';
    const url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
    const worker = new Worker(url);
    let revoked = false;
    worker.onmessage = () => {
      if (!revoked) {
        revoked = true;
        URL.revokeObjectURL(url);
      }
      fn();
    };
    worker.onerror = () => {
      // Worker geht nicht (z. B. gesperrt) – normaler Timer als Ersatz
      worker.terminate();
      if (!fallback) fallback = setInterval(fn, ms);
    };
    let fallback = null;
    worker.postMessage(ms);
    return () => {
      worker.postMessage(0);
      worker.terminate();
      if (fallback) clearInterval(fallback);
    };
  } catch {
    const id = setInterval(fn, ms);
    return () => clearInterval(id);
  }
}

/** Datei zum Herunterladen anbieten (für Quiz-Export). */
export function downloadFile(filename, text, type = 'application/json') {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

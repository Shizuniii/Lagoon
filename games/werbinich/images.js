// games/werbinich/images.js – freiwilliges Bild zum Charakter.
// Wege rein: Strg+V (kopiertes Bild oder Bildlink), Hineinziehen, Datei wählen, Bildlink eintippen.
// Bilder werden auf diesem Gerät verkleinert und als JPEG gespeichert (klein genug für die Datenbank).
// Lässt eine Seite das Umwandeln nicht zu, wird nur der https-Link gespeichert.
import { ICON, toast, openSheet } from '../../core/ui.js';

/** Format des Bildbereichs auf dem Zettel. Zuschnitt und Anzeige nutzen genau dieses Format. */
export const IMG_W = 480;
export const IMG_H = 300;
const SRC_MAX = 1600; // große Bilder vorab verkleinern, damit Verschieben flüssig bleibt
const MAX_DATA = 190000; // Zeichen im data:-Link (die Regeln erlauben 200000)
const MAX_LINK = 2000;
const LOAD_MS = 12000;

let cur = null; // { el, api, ctl, src } – der gerade offene Auswahl-Bildschirm (src: Original fürs Nachschneiden)
let bound = false;

export function pickImageHTML() {
  return `<div class="pick-img">
    <p class="pick-img-label">Bild <em>(freiwillig)</em></p>
    <p class="hint">Bei Google suchen, Rechtsklick aufs Bild → „Bild kopieren“, dann hier mit Strg+V einfügen. Hineinziehen geht auch.</p>
    <div class="row-wrap">
      <button class="btn secondary" type="button" data-action="wbi:img-search">${ICON.image} Bei Google suchen</button>
      <label class="btn ghost file-btn">Datei wählen<input type="file" accept="image/*" data-input="img-file" hidden></label>
      <button class="btn ghost" type="button" data-action="wbi:img-link">Bildlink einfügen</button>
      <button class="btn ghost" type="button" data-action="wbi:img-crop" data-slot="img-remove" hidden>Ausschnitt ändern</button>
      <button class="btn ghost danger" type="button" data-action="wbi:img-remove" data-slot="img-remove" hidden>Bild entfernen</button>
    </div>
    <p class="hint" data-slot="img-status" aria-live="polite"></p>
  </div>`;
}

/**
 * ctl: { get(), set(img|null), editing(), name(), topic() }
 */
export function bindPickImage(el, api, ctl) {
  cur = { el, api, ctl };
  if (!bound) {
    bound = true;
    document.addEventListener('paste', onPaste);
    document.addEventListener('dragover', onDragOver);
    document.addEventListener('drop', onDrop);
  }
  const file = el.querySelector('[data-input="img-file"]');
  if (file) {
    file.addEventListener('change', () => {
      const f = file.files && file.files[0];
      file.value = '';
      if (f) useBlob(f);
    });
  }
}

const active = () => (cur && cur.el.isConnected && cur.ctl.editing() ? cur : null);

function status(text) {
  const c = cur;
  const out = c && c.el.querySelector('[data-slot="img-status"]');
  if (out) out.textContent = text;
}

const isImageLink = (t) => (/^https:\/\/\S+$/i.test(t) && t.length <= 4000) || /^data:image\/[a-z+.-]+;base64,[a-z0-9+/=\s]+$/i.test(t);

function srcFromHTML(html) {
  const m = /<img[^>]+src\s*=\s*["']([^"']+)["']/i.exec(html || '');
  return m ? m[1].replace(/&amp;/g, '&').trim() : '';
}

function imageFile(dt) {
  if (!dt) return null;
  const files = [...(dt.files || [])].filter((f) => /^image\//.test(f.type));
  if (files.length) return files[0];
  const items = [...(dt.items || [])].filter((i) => i.kind === 'file' && /^image\//.test(i.type));
  return items.length ? items[0].getAsFile() : null;
}

function onPaste(e) {
  const c = active();
  if (!c) return;
  const dt = e.clipboardData;
  const file = imageFile(dt);
  if (file) {
    e.preventDefault();
    useBlob(file);
    return;
  }
  const t = e.target;
  const typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA');
  if (typing) return; // in Name oder Hinweis wird normal eingefügt
  const text = ((dt && dt.getData('text/plain')) || '').trim();
  const src = isImageLink(text) ? text : srcFromHTML(dt && dt.getData('text/html'));
  if (src && isImageLink(src)) {
    e.preventDefault();
    useLink(src);
  }
}

function onDragOver(e) {
  if (!active() || !e.dataTransfer) return;
  const types = [...(e.dataTransfer.types || [])];
  if (types.includes('Files') || types.includes('text/uri-list') || types.includes('text/html')) {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  }
}

function onDrop(e) {
  if (!active() || !e.dataTransfer) return;
  const dt = e.dataTransfer;
  const file = imageFile(dt);
  const link = srcFromHTML(dt.getData('text/html')) || (dt.getData('text/uri-list') || '').split('\n').find((l) => l && !l.startsWith('#')) || '';
  if (!file && !isImageLink(link.trim())) return;
  e.preventDefault();
  if (file) useBlob(file);
  else useLink(link.trim());
}

function loadImg(src, cors) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const timer = setTimeout(() => reject(new Error('timeout')), LOAD_MS);
    if (cors) img.crossOrigin = 'anonymous';
    img.referrerPolicy = 'no-referrer';
    img.decoding = 'async';
    img.onload = () => {
      clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      clearTimeout(timer);
      reject(new Error('load'));
    };
    img.src = src;
  });
}

/** Bild als Zeichenquelle vorbereiten (große Bilder verkleinert). */
function toSource(img) {
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  if (!w || !h) throw new Error('empty');
  const k = Math.min(1, SRC_MAX / Math.max(w, h));
  if (k === 1) return { el: img, w, h };
  const c = document.createElement('canvas');
  c.width = Math.round(w * k);
  c.height = Math.round(h * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return { el: c, w: c.width, h: c.height };
}

function encode(canvas) {
  for (const q of [0.85, 0.75, 0.62, 0.5, 0.38]) {
    const out = canvas.toDataURL('image/jpeg', q);
    if (out.length <= MAX_DATA) return out;
  }
  throw new Error('big');
}

/**
 * Fenster zum Zuschneiden: Rahmen im Zettel-Format, Bild verschieben (ziehen) und zoomen
 * (Regler, Mausrad, zwei Finger). Gibt ein JPEG im Rahmen-Format zurück oder null (abgebrochen).
 */
export function openCropper(src) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => {
      if (done) return;
      done = true;
      resolve(v);
    };
    const sheet = openSheet({
      title: 'Bildausschnitt wählen',
      body: `<div class="crop">
        <div class="crop-frame" style="aspect-ratio:${IMG_W} / ${IMG_H}"><canvas></canvas></div>
        <p class="hint">So erscheint das Bild auf dem Zettel. Ziehen zum Verschieben, Regler oder Mausrad zum Zoomen.</p>
        <label class="crop-zoom"><span>Zoom</span><input type="range" min="0" max="1000" step="1" aria-label="Zoom"></label>
        <div class="row-wrap">
          <button class="btn ghost" type="button" data-x="whole">Ganzes Bild zeigen</button>
          <button class="btn ghost" type="button" data-x="fill">Rahmen füllen</button>
        </div>
        <div class="row-wrap"><button class="btn primary" type="button" data-x="ok">Übernehmen</button>
          <button class="btn ghost" type="button" data-x="cancel">Abbrechen</button></div>
      </div>`,
      onClose: () => finish(null),
    });
    const root = sheet.el;
    const frame = root.querySelector('.crop-frame');
    const view = frame.querySelector('canvas');
    const slider = root.querySelector('.crop-zoom input');
    // Alles in Ausgabe-Koordinaten (IMG_W × IMG_H)
    const fit = Math.min(IMG_W / src.w, IMG_H / src.h); // ganzes Bild sichtbar
    const fill = Math.max(IMG_W / src.w, IMG_H / src.h); // Rahmen ganz gefüllt
    const minS = fit;
    const maxS = fill * 5;
    let s = fill;
    let x = (IMG_W - src.w * s) / 2;
    let y = 0; // Köpfe sind meist oben – deshalb oben anfangen
    const clamp = () => {
      const W = src.w * s;
      const H = src.h * s;
      x = W >= IMG_W ? Math.min(0, Math.max(IMG_W - W, x)) : Math.max(0, Math.min(IMG_W - W, x));
      y = H >= IMG_H ? Math.min(0, Math.max(IMG_H - H, y)) : Math.max(0, Math.min(IMG_H - H, y));
    };
    const draw = (g, k) => {
      g.fillStyle = '#fff';
      g.fillRect(0, 0, IMG_W * k, IMG_H * k);
      g.imageSmoothingQuality = 'high';
      g.drawImage(src.el, x * k, y * k, src.w * s * k, src.h * s * k);
    };
    const toSlider = () => (slider.value = String(Math.round((Math.log(s / minS) / Math.log(maxS / minS)) * 1000)));
    const render = () => {
      const r = frame.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      const w = Math.max(1, Math.round(r.width * dpr));
      const h = Math.max(1, Math.round(r.height * dpr));
      if (view.width !== w || view.height !== h) {
        view.width = w;
        view.height = h;
      }
      draw(view.getContext('2d'), w / IMG_W);
    };
    /** Zoomen um einen Punkt (Ausgabe-Koordinaten), der dabei an Ort und Stelle bleibt. */
    const zoomTo = (next, px = IMG_W / 2, py = IMG_H / 2) => {
      next = Math.min(maxS, Math.max(minS, next));
      x = px - ((px - x) * next) / s;
      y = py - ((py - y) * next) / s;
      s = next;
      clamp();
      toSlider();
      render();
    };
    const toOut = (e) => {
      const r = frame.getBoundingClientRect();
      return [((e.clientX - r.left) / r.width) * IMG_W, ((e.clientY - r.top) / r.height) * IMG_H];
    };
    const pts = new Map();
    let pinch = null;
    frame.addEventListener('pointerdown', (e) => {
      frame.setPointerCapture(e.pointerId);
      pts.set(e.pointerId, toOut(e));
      if (pts.size === 2) {
        const [a, b] = [...pts.values()];
        pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, s };
      }
    });
    frame.addEventListener('pointermove', (e) => {
      if (!pts.has(e.pointerId)) return;
      const prev = pts.get(e.pointerId);
      const now = toOut(e);
      pts.set(e.pointerId, now);
      if (pts.size >= 2 && pinch) {
        const [a, b] = [...pts.values()];
        const d = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1;
        zoomTo((pinch.s * d) / pinch.d, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
      } else if (pts.size === 1) {
        x += now[0] - prev[0];
        y += now[1] - prev[1];
        clamp();
        render();
      }
    });
    const up = (e) => {
      pts.delete(e.pointerId);
      if (pts.size < 2) pinch = null;
    };
    frame.addEventListener('pointerup', up);
    frame.addEventListener('pointercancel', up);
    frame.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const [px, py] = toOut(e);
        zoomTo(s * Math.exp(-e.deltaY * 0.0015), px, py);
      },
      { passive: false }
    );
    slider.addEventListener('input', () => zoomTo(minS * Math.pow(maxS / minS, Number(slider.value) / 1000)));
    // Pfeiltasten verschieben, +/- zoomen (für Tastatur)
    frame.tabIndex = 0;
    frame.setAttribute('aria-label', 'Bildausschnitt – mit Pfeiltasten verschieben, Plus und Minus zum Zoomen');
    frame.addEventListener('keydown', (e) => {
      const step = e.shiftKey ? 40 : 10;
      const k = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[e.key];
      if (k) {
        e.preventDefault();
        x += k[0];
        y += k[1];
        clamp();
        render();
      } else if (e.key === '+' || e.key === '=') zoomTo(s * 1.1);
      else if (e.key === '-') zoomTo(s / 1.1);
    });
    root.addEventListener('click', (e) => {
      const b = e.target.closest('[data-x]');
      if (!b) return;
      const act = b.dataset.x;
      if (act === 'whole') zoomTo(fit);
      else if (act === 'fill') zoomTo(fill);
      else if (act === 'cancel') sheet.close();
      else if (act === 'ok') {
        try {
          const out = document.createElement('canvas');
          out.width = IMG_W;
          out.height = IMG_H;
          draw(out.getContext('2d'), 1);
          const data = encode(out);
          finish(data);
          sheet.close();
        } catch {
          toast('Das Bild konnte nicht gespeichert werden. Probier ein anderes.');
        }
      }
    });
    clamp();
    toSlider();
    requestAnimationFrame(render);
    if (window.ResizeObserver) new ResizeObserver(render).observe(frame);
  });
}

/** Bild laden, zuschneiden lassen und setzen. `keep` merkt sich die Quelle für „Ausschnitt ändern“. */
async function cropAndSet(c, img) {
  const src = toSource(img);
  status('');
  const out = await openCropper(src);
  if (out && active() === c) {
    c.src = src;
    c.ctl.set(out);
  }
}

async function useBlob(blob) {
  const c = active();
  if (!c) return;
  if (blob.size > 25 * 1024 * 1024) return toast('Das Bild ist zu groß (über 25 MB).');
  status('Bild wird vorbereitet …');
  const url = URL.createObjectURL(blob);
  try {
    await cropAndSet(c, await loadImg(url, false));
  } catch {
    toast('Mit diesem Bild klappt es nicht. Probier ein anderes.');
  } finally {
    URL.revokeObjectURL(url);
    status('');
  }
}

async function useLink(raw) {
  const c = active();
  if (!c) return;
  const url = String(raw || '').replace(/\s+/g, '');
  if (!isImageLink(url)) return toast('Das ist kein Bildlink. Er muss mit https:// anfangen.');
  status('Bild wird geladen …');
  try {
    let img = null;
    try {
      // Erlaubt die Seite es, wird das Bild selbst gespeichert (und lässt sich zuschneiden).
      img = await loadImg(url, true);
      // Testen, ob das Bild verarbeitet werden darf (sonst ist die Zeichenfläche gesperrt)
      const t = document.createElement('canvas');
      t.width = t.height = 1;
      t.getContext('2d').drawImage(img, 0, 0, 1, 1);
      t.toDataURL();
    } catch {
      img = null;
    }
    if (img) {
      await cropAndSet(c, img);
      return;
    }
    if (url.startsWith('data:')) throw new Error('bad');
    await loadImg(url, false);
    if (url.length > MAX_LINK) throw new Error('long');
    if (active() === c) {
      c.src = null;
      c.ctl.set(url);
      toast('Das Bild ist nur verlinkt und lässt sich nicht zuschneiden. Zum Zuschneiden: „Bild kopieren“ und hier mit Strg+V einfügen.');
    }
  } catch {
    toast('Das Bild ließ sich nicht laden. Tipp: Rechtsklick aufs Bild → „Bild kopieren“ und hier mit Strg+V einfügen.');
  } finally {
    status('');
  }
}

export const imageActions = {
  'wbi:img-search': () => {
    const c = cur;
    const name = c ? String(c.ctl.name() || '').trim() : '';
    if (!name) return toast('Schreib zuerst den Namen auf den Zettel.');
    window.open('https://www.google.com/search?tbm=isch&q=' + encodeURIComponent(name), '_blank', 'noopener,noreferrer');
  },
  'wbi:img-link': () => {
    if (!active()) return;
    openSheet({
      title: 'Bildlink einfügen',
      body: `<form class="stack" data-sheet-form="img-link" novalidate>
        <label class="field"><span>Link zum Bild</span>
          <input name="url" type="url" inputmode="url" placeholder="https://…" autocomplete="off" required></label>
        <p class="hint">Bei Google: Rechtsklick aufs Bild → „Bildadresse kopieren“. Einfacher ist meist „Bild kopieren“ und dann Strg+V.</p>
        <button class="btn primary" type="submit">Übernehmen</button></form>`,
      onSubmit(form, sheet) {
        const url = String(form.url.value || '').trim();
        if (!url) return toast('Füg zuerst einen Link ein.');
        sheet.close();
        useLink(url);
      },
    });
  },
  'wbi:img-remove': () => {
    const c = active();
    if (!c) return;
    c.src = null;
    c.ctl.set(null);
  },
  'wbi:img-crop': async () => {
    const c = active();
    if (!c) return;
    const current = c.ctl.get();
    if (!current) return;
    try {
      // Am liebsten das Originalbild (mehr Spielraum); sonst das gespeicherte Bild
      if (c.src) {
        const out = await openCropper(c.src);
        if (out && active() === c) c.ctl.set(out);
        return;
      }
      const img = await loadImg(current, true);
      await cropAndSet(c, img);
    } catch {
      toast('Dieses Bild ist nur verlinkt und lässt sich nicht zuschneiden. Füg es mit „Bild kopieren“ und Strg+V neu ein.');
    }
  },
};

// games/quiz/crop.js – Bilder zuschneiden (im Editor).
// Der Ausschnitt wird als neue Bilddatei gespeichert: Im Spiel bekommen die anderen nur den
// Ausschnitt, nie das ganze Bild. Das Original bleibt auf diesem Gerät, damit du später neu
// zuschneiden oder zurück zum ganzen Bild kannst.

import { ICON, esc, openSheet, toast } from '../../core/ui.js';
import { getFile, putFile } from './media.js';

const MAX_SIDE = 1600;
const MIN = 0.04; // kleinster Ausschnitt (Anteil der Bildbreite/-höhe)
const RATIOS = [
  ['free', 'Frei', 0],
  ['orig', 'Original', -1],
  ['1', '1:1', 1],
  ['43', '4:3', 4 / 3],
  ['169', '16:9', 16 / 9],
  ['34', '3:4', 3 / 4],
];

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** Ausschnitt (Anteile 0–1) so verschieben/verkleinern, dass er ins Bild passt. */
function fitRect(r) {
  const w = clamp(r.w, MIN, 1);
  const h = clamp(r.h, MIN, 1);
  return { x: clamp(r.x, 0, 1 - w), y: clamp(r.y, 0, 1 - h), w, h };
}

/** Größter Ausschnitt mit Seitenverhältnis ar (Breite/Höhe in Pixeln), mittig um den alten. */
function withRatio(r, ar, W, H) {
  if (!ar) return r;
  const cx = r.x + r.w / 2;
  const cy = r.y + r.h / 2;
  // in Pixeln: w*W / (h*H) = ar
  let w = r.w;
  let h = (w * W) / (H * ar);
  if (h > 1) {
    h = 1;
    w = (h * H * ar) / W;
  }
  if (w > 1) {
    w = 1;
    h = (w * W) / (H * ar);
  }
  return fitRect({ x: cx - w / 2, y: cy - h / 2, w, h });
}

/** Ausschnitt aus dem Original als neue Datei speichern. */
async function bake(rec, r) {
  const bmp = await createImageBitmap(rec.blob);
  const sx = Math.round(r.x * bmp.width);
  const sy = Math.round(r.y * bmp.height);
  const sw = Math.max(1, Math.round(r.w * bmp.width));
  const sh = Math.max(1, Math.round(r.h * bmp.height));
  const scale = Math.min(1, MAX_SIDE / Math.max(sw, sh));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(sw * scale));
  canvas.height = Math.max(1, Math.round(sh * scale));
  canvas.getContext('2d').drawImage(bmp, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
  if (bmp.close) bmp.close();
  const encode = (type) =>
    new Promise((res) => {
      canvas.toBlob(res, type, 0.9);
    });
  let blob = await encode('image/webp');
  if (!blob || blob.type !== 'image/webp') blob = await encode('image/jpeg');
  if (!blob) throw new Error('Das Bild konnte nicht zugeschnitten werden.');
  const name = String(rec.name || 'Bild').replace(/(\.[a-z0-9]+)?$/i, ' (Ausschnitt)$1');
  const saved = await putFile({ blob, name, mime: blob.type });
  return { file: saved.id, size: saved.size, w: canvas.width, h: canvas.height };
}

/**
 * Zuschneiden. m: das Bild-Medium (eigene Datei). tile: Seitenverhältnis der Kachel (für „Wie Kachel“).
 * Ergebnis: neues Medium (mit orig und crop) oder null (abgebrochen). Zurück zum ganzen Bild: ohne orig/crop.
 */
export async function cropImage(m, { tile = 0 } = {}) {
  if (!m || m.kind !== 'image' || !m.file) {
    toast('Zuschneiden geht bei eigenen Bildern, nicht bei Links.');
    return null;
  }
  const origId = m.orig || m.file;
  const rec = await getFile(origId);
  if (!rec) {
    toast('Das Original ist auf diesem Gerät nicht mehr da.');
    return null;
  }
  if (/gif|svg/.test(rec.mime || '')) {
    toast('GIFs und SVGs kann die App nicht zuschneiden (sonst wäre die Bewegung weg).');
    return null;
  }
  let W = 0;
  let H = 0;
  try {
    const bmp = await createImageBitmap(rec.blob);
    W = bmp.width;
    H = bmp.height;
    if (bmp.close) bmp.close();
  } catch {
    toast('Dieses Bild kann die App nicht öffnen.');
    return null;
  }
  const url = URL.createObjectURL(rec.blob);
  const ratios = tile > 0 ? [...RATIOS.slice(0, 2), ['tile', 'Wie Kachel', tile], ...RATIOS.slice(2)] : RATIOS;
  let rect = fitRect(m.orig && m.crop ? m.crop : { x: 0, y: 0, w: 1, h: 1 });
  // zurück zum ganzen Bild: das Original ohne Ausschnitt
  const full = () => {
    const out = { ...m, file: origId, name: rec.name || m.name, size: rec.size, w: W, h: H };
    delete out.orig;
    delete out.crop;
    return out;
  };
  let ratio = 0;

  return new Promise((resolve) => {
    let result = null;
    const sheet = openSheet({
      title: 'Bild zuschneiden',
      wide: true,
      body: `<div class="stack">
        <div class="segmented crop-ratios" role="radiogroup" aria-label="Seitenverhältnis">${ratios
          .map(([k, l]) => `<button type="button" class="seg${k === 'free' ? ' on' : ''}" data-sa="ratio" data-k="${k}" aria-pressed="${k === 'free'}">${esc(l)}</button>`)
          .join('')}</div>
        <div class="crop-stage"><div class="crop-wrap"><img class="crop-img" src="${url}" alt="Bild zum Zuschneiden" draggable="false">
          <div class="crop-shade" aria-hidden="true"></div>
          <div class="crop-box" tabindex="0" role="group" aria-label="Ausschnitt – verschieben mit Ziehen oder Pfeiltasten">
            ${['nw', 'ne', 'sw', 'se'].map((c) => `<span class="crop-handle ${c}" data-h="${c}"></span>`).join('')}</div></div></div>
        <p class="hint" data-crop-info></p>
        <p class="hint">Ziehen verschiebt den Ausschnitt, die Ecken ändern die Größe. Die anderen bekommen im Spiel nur den Ausschnitt.</p>
        <div class="sheet-actions">
          <button class="btn primary" type="button" data-sa="apply">${ICON.check} Übernehmen</button>
          <button class="btn secondary" type="button" data-sa="full">Ganzes Bild</button>
          <button class="btn ghost" type="button" data-sa="cancel">Abbrechen</button>
        </div></div>`,
      async onAction(action, btn, sh) {
        if (action === 'ratio') {
          const r = ratios.find(([k]) => k === btn.dataset.k);
          ratio = !r ? 0 : r[2] === -1 ? W / H : r[2];
          sh.el.querySelectorAll('[data-sa="ratio"]').forEach((b) => {
            b.classList.toggle('on', b === btn);
            b.setAttribute('aria-pressed', String(b === btn));
          });
          rect = withRatio(rect, ratio, W, H);
          draw();
        }
        if (action === 'full') {
          // zurück zum ganzen Bild: kein Ausschnitt mehr
          result = full();
          sh.close();
        }
        if (action === 'cancel') sh.close();
        if (action === 'apply') {
          btn.disabled = true;
          try {
            const whole = rect.x < 0.002 && rect.y < 0.002 && rect.w > 0.996 && rect.h > 0.996;
            if (whole) {
              result = full();
            } else {
              const baked = await bake(rec, rect);
              result = { ...m, ...baked, orig: origId, crop: { ...rect } };
            }
            sh.close();
          } catch (err) {
            btn.disabled = false;
            toast(err.message || 'Das hat nicht geklappt.');
          }
        }
      },
      onClose() {
        URL.revokeObjectURL(url);
        resolve(result);
      },
    });

    const img = sheet.el.querySelector('.crop-img');
    const box = sheet.el.querySelector('.crop-box');
    const shade = sheet.el.querySelector('.crop-shade');
    const info = sheet.el.querySelector('[data-crop-info]');

    function draw() {
      const pct = (v) => `${(v * 100).toFixed(3)}%`;
      Object.assign(box.style, { left: pct(rect.x), top: pct(rect.y), width: pct(rect.w), height: pct(rect.h) });
      // abgedunkelt außerhalb des Ausschnitts
      shade.style.clipPath = `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${pct(rect.x)} ${pct(rect.y)}, ${pct(rect.x + rect.w)} ${pct(rect.y)}, ${pct(rect.x + rect.w)} ${pct(rect.y + rect.h)}, ${pct(rect.x)} ${pct(rect.y + rect.h)}, ${pct(rect.x)} ${pct(rect.y)})`;
      info.textContent = `Ausschnitt: ${Math.round(rect.w * W)} × ${Math.round(rect.h * H)} Pixel (Original ${W} × ${H})`;
    }

    // Ziehen und Größe ändern (Maus, Finger, Stift)
    let drag = null;
    box.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      const b = img.getBoundingClientRect();
      drag = { id: e.pointerId, h: e.target.dataset.h || null, sx: e.clientX, sy: e.clientY, r: { ...rect }, bw: b.width, bh: b.height };
      box.setPointerCapture(e.pointerId);
    });
    box.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const dx = (e.clientX - drag.sx) / drag.bw;
      const dy = (e.clientY - drag.sy) / drag.bh;
      const r0 = drag.r;
      if (!drag.h) {
        rect = fitRect({ ...r0, x: r0.x + dx, y: r0.y + dy });
      } else {
        // feste Ecke gegenüber
        const left = drag.h.includes('w');
        const top = drag.h.includes('n');
        const ax = left ? r0.x + r0.w : r0.x;
        const ay = top ? r0.y + r0.h : r0.y;
        let w = clamp(left ? r0.w - dx : r0.w + dx, MIN, left ? ax : 1 - ax);
        let h = clamp(top ? r0.h - dy : r0.h + dy, MIN, top ? ay : 1 - ay);
        if (ratio) {
          // Seitenverhältnis halten: die längere Bewegung zählt, dann in die Grenzen passen
          const hFromW = (w * W) / (H * ratio);
          if (hFromW <= (top ? ay : 1 - ay)) h = hFromW;
          else w = (h * H * ratio) / W;
          h = (w * W) / (H * ratio);
        }
        rect = fitRect({ x: left ? ax - w : ax, y: top ? ay - h : ay, w, h });
      }
      draw();
    });
    const end = (e) => {
      if (drag && e.pointerId === drag.id) drag = null;
    };
    box.addEventListener('pointerup', end);
    box.addEventListener('pointercancel', end);
    box.addEventListener('keydown', (e) => {
      const step = e.shiftKey ? 0.05 : 0.01;
      const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
      if (!d) return;
      e.preventDefault();
      rect = fitRect({ ...rect, x: rect.x + d[0], y: rect.y + d[1] });
      draw();
    });
    draw();
  });
}

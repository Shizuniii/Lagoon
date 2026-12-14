// games/quiz/media.js – Bilder, Videos und Töne für die Quizwand.
//
// Eigene Dateien liegen nur auf dem Gerät des Hosts (IndexedDB). Für ein Spiel werden sie
// verschlüsselt in die Datenbank geladen; den Schlüssel bekommt der Spielstand erst, wenn die
// Frage aufgedeckt wird. So laden alle Geräte vorab, aber niemand sieht oder hört etwas zu früh.
// Links (Bild-, Video-, Ton-Adressen und YouTube) laden die Geräte beim Aufdecken direkt.

import { esc, ICON, makeId, store } from '../../core/ui.js';
import { mediaPos } from './logic.js';

const MB = 1024 * 1024;
export const LIMITS = { image: 25 * MB, gif: 5 * MB, audio: 8 * MB, video: 40 * MB };
export const KIND_LABEL = { image: 'Bild', video: 'Video', audio: 'Ton', youtube: 'YouTube', gallery: 'Bilder' };

// ---------- Raster für mehrere Bilder (und Bild-Hinweise) ----------

/** Kachelform: ar = Breite / Höhe. „Originalformat“: jedes Bild behält seine Form, die Reihen werden gleich hoch. */
export const SHAPES = {
  auto: { label: 'Originalformat', ar: null },
  square: { label: 'Quadrat', ar: 1 },
  landscape: { label: 'Querformat 4:3', ar: 4 / 3 },
  wide: { label: 'Breitbild 16:9', ar: 16 / 9 },
  portrait: { label: 'Hochformat 3:4', ar: 3 / 4 },
};
/** Größe einer Kachel im Raster (nur bei fester Kachelform). */
export const SPANS = { normal: 'Normal', wide: 'Doppelt breit', tall: 'Doppelt hoch', big: 'Groß (2 × 2)' };
export const LABELS = { none: 'Keine', num: '1, 2, 3 …', abc: 'A, B, C …' };
export const GALLERY_MAX = 12;

export function normalizeLayout(raw, def = {}) {
  const l = raw && typeof raw === 'object' ? raw : {};
  const cols = Math.round(Number(l.cols));
  return {
    shape: SHAPES[l.shape] ? l.shape : SHAPES[def.shape] ? def.shape : 'auto',
    cols: cols >= 1 && cols <= 6 ? cols : 0, // 0 = automatisch
    fit: l.fit === 'contain' ? 'contain' : 'cover',
    labels: LABELS[l.labels] ? l.labels : 'none',
  };
}

/** Spalten bei „automatisch“: je nach Zahl der Bilder. */
export const autoCols = (n) => (n <= 1 ? 1 : n <= 3 ? n : n === 4 ? 2 : n <= 6 ? 3 : n <= 9 ? 3 : 4);
export const cellLabel = (labels, i) => (labels === 'num' ? String(i + 1) : labels === 'abc' ? String.fromCharCode(65 + (i % 26)) : '');

// ---------- Zeit und Größe ----------

/** „1:23“ → 83, „90“ → 90, „1:02:03“ → 3723; leer → 0. */
export function parseTime(text) {
  const t = String(text ?? '').trim().replace(',', '.');
  if (!t) return 0;
  const parts = t.split(':').map((x) => Number(x));
  if (parts.some((x) => !Number.isFinite(x) || x < 0)) return NaN;
  return Math.round(parts.reduce((acc, x) => acc * 60 + x, 0) * 10) / 10;
}

export function fmtTime(sec) {
  if (!Number.isFinite(sec) || sec <= 0) return '';
  const s = Math.round(sec * 10) / 10;
  const m = Math.floor(s / 60);
  const r = s - m * 60;
  const rs = (Number.isInteger(r) ? String(r) : r.toFixed(1)).padStart(Number.isInteger(r) ? 2 : 4, '0');
  return `${m}:${rs}`;
}

export const fmtSize = (bytes) =>
  bytes >= MB ? `${(bytes / MB).toLocaleString('de-DE', { maximumFractionDigits: 1 })} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;

// ---------- Links erkennen ----------

export function youtubeId(url) {
  const m = String(url || '').match(/(?:youtube(?:-nocookie)?\.com\/(?:watch\?(?:[^#]*&)?v=|embed\/|shorts\/|live\/|v\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/);
  return m ? m[1] : null;
}

/** Startzeit aus einem YouTube-Link (?t=90, &t=1m30s, &start=90). */
export function youtubeStart(url) {
  const m = String(url || '').match(/[?&#](?:t|start)=([0-9hms]+)/);
  if (!m) return 0;
  const v = m[1];
  if (/^\d+$/.test(v)) return Number(v);
  const h = /(\d+)h/.exec(v);
  const mi = /(\d+)m/.exec(v);
  const s = /(\d+)s/.exec(v);
  return (h ? Number(h[1]) * 3600 : 0) + (mi ? Number(mi[1]) * 60 : 0) + (s ? Number(s[1]) : 0);
}

export function linkKind(url) {
  if (youtubeId(url)) return 'youtube';
  const path = String(url || '').split(/[?#]/)[0].toLowerCase();
  if (/\.(mp3|ogg|oga|wav|m4a|aac|flac|opus)$/.test(path)) return 'audio';
  if (/\.(mp4|webm|mov|m4v|ogv)$/.test(path)) return 'video';
  if (/\.(png|jpe?g|gif|webp|avif|svg|bmp)$/.test(path)) return 'image';
  return null;
}

export const isHttps = (url) => /^https:\/\/\S+$/i.test(String(url || '').trim());

// ---------- Dateien auf diesem Gerät (IndexedDB) ----------

const DB_NAME = 'spieleabend';
const DB_STORE = 'quizMedia';
let dbPromise = null;

function openDb() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(DB_STORE)) req.result.createObjectStore(DB_STORE, { keyPath: 'id' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('Der Speicher für Mediendateien ist nicht verfügbar.'));
    });
  }
  return dbPromise;
}

const done = (req) =>
  new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

async function os(mode) {
  const db = await openDb();
  return db.transaction(DB_STORE, mode).objectStore(DB_STORE);
}

export async function putFile({ blob, name, mime, id = null }) {
  const rec = { id: id || 'f' + makeId(), name: String(name || 'Datei').slice(0, 120), mime: mime || blob.type || 'application/octet-stream', size: blob.size, blob, createdAt: Date.now() };
  await done((await os('readwrite')).put(rec));
  return { id: rec.id, name: rec.name, mime: rec.mime, size: rec.size };
}

export async function getFile(id) {
  if (!id) return null;
  try {
    return (await done((await os('readonly')).get(id))) || null;
  } catch {
    return null;
  }
}

export async function deleteFiles(ids) {
  if (!ids || !ids.length) return;
  const store = await os('readwrite');
  await Promise.all(ids.map((id) => done(store.delete(id)).catch(() => {})));
}

export async function allFileIds() {
  try {
    return await done((await os('readonly')).getAllKeys());
  } catch {
    return [];
  }
}

export function kindOfFile(file) {
  const t = String(file.type || '');
  if (t.startsWith('image/')) return 'image';
  if (t.startsWith('audio/')) return 'audio';
  if (t.startsWith('video/')) return 'video';
  return linkKind(file.name || '');
}

/** Bild verkleinern; liefert auch die Größe in Pixeln (für die Kacheln im Raster). */
async function shrinkImage(file, maxSide = 1600, quality = 0.86) {
  let bmp = null;
  try {
    bmp = await createImageBitmap(file);
  } catch {
    return { blob: file, w: 0, h: 0 };
  }
  const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  if (scale === 1 && file.size <= 700 * 1024) return { blob: file, w: bmp.width, h: bmp.height };
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bmp.width * scale));
  canvas.height = Math.max(1, Math.round(bmp.height * scale));
  canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height);
  const encode = (type) =>
    new Promise((res) => {
      canvas.toBlob(res, type, quality);
    });
  let blob = await encode('image/webp');
  if (!blob || blob.type !== 'image/webp') blob = await encode('image/jpeg');
  return blob && blob.size < file.size ? { blob, w: canvas.width, h: canvas.height } : { blob: file, w: bmp.width, h: bmp.height };
}

async function sizeOnly(file) {
  try {
    const bmp = await createImageBitmap(file);
    return { blob: file, w: bmp.width, h: bmp.height };
  } catch {
    return { blob: file, w: 0, h: 0 };
  }
}

/** Eigene Datei als Adresse für die Vorschau im Editor (bleibt bis zum Neuladen gültig). */
const LOCAL_URLS = new Map();
export async function localUrl(id) {
  if (!id) return null;
  if (LOCAL_URLS.has(id)) return LOCAL_URLS.get(id);
  const rec = await getFile(id);
  if (!rec) return null;
  const url = URL.createObjectURL(rec.blob);
  LOCAL_URLS.set(id, url);
  if (LOCAL_URLS.size > 80) {
    // älteste freigeben (Maps behalten die Reihenfolge)
    const [old, oldUrl] = LOCAL_URLS.entries().next().value;
    URL.revokeObjectURL(oldUrl);
    LOCAL_URLS.delete(old);
  }
  return url;
}

/** Datei für ein Quiz vorbereiten: Bilder werden verkleinert, zu große Dateien abgelehnt. */
export async function prepareFile(file) {
  const kind = kindOfFile(file);
  if (!kind) throw new Error('Diese Datei kann die Quizwand nicht zeigen. Erlaubt sind Bilder, Videos und Töne.');
  if (kind === 'image') {
    const animated = /gif|svg/.test(file.type);
    if (file.size > (animated ? LIMITS.gif : LIMITS.image)) throw new Error(`Das Bild ist zu groß (höchstens ${fmtSize(animated ? LIMITS.gif : LIMITS.image)}).`);
    const out = animated ? await sizeOnly(file) : await shrinkImage(file);
    return { kind, blob: out.blob, w: out.w, h: out.h, name: file.name, mime: out.blob.type || file.type };
  }
  if (file.size > LIMITS[kind]) {
    throw new Error(`${kind === 'audio' ? 'Die Tondatei' : 'Das Video'} ist zu groß (höchstens ${fmtSize(LIMITS[kind])}). Kürz es oder nimm einen YouTube-Link.`);
  }
  return { kind, blob: file, name: file.name, mime: file.type || (kind === 'audio' ? 'audio/mpeg' : 'video/mp4') };
}

// ---------- Base64 ----------

export function toB64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export function fromB64(b64) {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

export async function blobToB64(blob) {
  return toB64(new Uint8Array(await blob.arrayBuffer()));
}

// ---------- Übertragung im Spiel ----------

const CHUNK = 400 * 1024; // Zeichen pro Datenbank-Eintrag

/** Host: eine Datei verschlüsselt hochladen. Gibt den (geheimen) Schlüssel zurück. */
async function uploadOne(api, roomId, rec, onBytes) {
  const plain = new Uint8Array(await rec.blob.arrayBuffer());
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const enc = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plain));
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', key));
  const mid = makeId();
  const data = toB64(enc);
  const n = Math.ceil(data.length / CHUNK);
  await api.b.write(`media/${roomId}/files/${mid}`, { n, size: enc.length, done: false });
  for (let i = 0; i < n; i++) {
    await api.b.write(`media/${roomId}/chunks/${mid}/${i}`, data.slice(i * CHUNK, (i + 1) * CHUNK));
    if (onBytes) onBytes(Math.min(data.length, (i + 1) * CHUNK) * 0.75);
  }
  await api.b.write(`media/${roomId}/files/${mid}/done`, true);
  return { mid, key: toB64(raw), iv: toB64(iv), mime: rec.mime };
}

const mapKey = (roomId) => `quizMedia:${roomId}`;
export const loadMediaMap = (roomId) => store.get(mapKey(roomId), {}) || {};
export const forgetMediaMap = (roomId) => store.del(mapKey(roomId));

/**
 * Host: alle eigenen Dateien eines Quiz für diesen Raum hochladen (im Hintergrund, schon in der Lobby).
 * `first` = Datei, die gerade gebraucht wird – sie kommt zuerst dran.
 */
export async function uploadQuizMedia(api, roomId, fileIds, { onProgress, first = () => null, cancelled = () => false } = {}) {
  const map = loadMediaMap(roomId);
  const todo = fileIds.filter((id) => !(map[id] && map[id].mid));
  const total = fileIds.length;
  let ready = total - todo.length;
  const missing = [];
  onProgress && onProgress({ ready, total, busy: todo.length > 0, missing });
  while (todo.length) {
    if (cancelled()) return map;
    const want = first();
    const idx = want && todo.includes(want) ? todo.indexOf(want) : 0;
    const id = todo.splice(idx, 1)[0];
    const rec = await getFile(id);
    if (!rec) missing.push(id); // Datei liegt nicht (mehr) auf diesem Gerät
    if (rec) {
      try {
        map[id] = await uploadOne(api, roomId, rec);
        store.set(mapKey(roomId), map);
      } catch (err) {
        console.error(err);
        onProgress && onProgress({ ready, total, busy: true, missing, error: 'Eine Datei konnte nicht hochgeladen werden. Prüf deine Verbindung.' });
        todo.push(id);
        await new Promise((r) => {
          setTimeout(r, 4000);
        });
        continue;
      }
    }
    ready++;
    onProgress && onProgress({ ready, total, busy: todo.length > 0, missing });
  }
  return map;
}

// Geräte der Mitspielenden: vorab laden (verschlüsselt), beim Aufdecken entschlüsseln.
const M = { roomId: null, off: null, meta: {}, data: new Map(), urls: new Map(), local: null };

export function startPrefetch(api, roomId) {
  if (M.roomId === roomId) return;
  stopPrefetch();
  M.roomId = roomId;
  M.off = api.b.watch(`media/${roomId}/files`, (files) => {
    M.meta = files || {};
    Object.entries(M.meta).forEach(([mid, f]) => {
      if (f && f.done && !M.data.has(mid) && !M.urls.has(mid)) prefetch(api, roomId, mid);
    });
  });
}

export function stopPrefetch() {
  if (M.off) M.off();
  M.urls.forEach((u) => URL.revokeObjectURL(u));
  Object.assign(M, { roomId: null, off: null, meta: {}, data: new Map(), urls: new Map(), local: null });
}

/** Host: eigene Dateien direkt vom Gerät nehmen statt aus der Datenbank. */
export function useLocalFiles(lookup) {
  M.local = lookup;
}

/** Verschlüsselte Daten laden und merken. Schlägt es fehl, wird nichts gemerkt – der nächste Versuch lädt neu. */
function prefetch(api, roomId, mid) {
  const p = fetchData(api, roomId, mid);
  M.data.set(mid, p);
  p.catch(() => {
    if (M.data.get(mid) === p) M.data.delete(mid);
  });
  return p;
}

async function fetchData(api, roomId, mid) {
  const chunks = await api.b.read(`media/${roomId}/chunks/${mid}`);
  const list = Array.isArray(chunks) ? chunks : Object.keys(chunks || {}).sort((a, b) => a - b).map((k) => chunks[k]);
  const n = M.meta[mid] && M.meta[mid].n;
  if (!list.length || (n && list.length !== n)) throw new Error('Mediendatei unvollständig');
  return list.join('');
}

function waitDone(api, roomId, mid) {
  return new Promise((resolve) => {
    if (M.meta[mid] && M.meta[mid].done) {
      resolve();
      return;
    }
    const off = api.b.watch(`media/${roomId}/files/${mid}/done`, (v) => {
      if (v) {
        off();
        resolve();
      }
    });
  });
}

/** Adresse zum Abspielen einer eigenen Datei (entschlüsselt, nur im Speicher dieses Geräts). */
export async function urlForFile(api, roomId, file) {
  if (!file || !file.mid) return null;
  if (M.urls.has(file.mid)) return M.urls.get(file.mid);
  let blob = null;
  if (M.local) blob = await M.local(file.mid);
  if (!blob) {
    if (!M.data.has(file.mid)) {
      await waitDone(api, roomId, file.mid);
      if (!M.data.has(file.mid)) prefetch(api, roomId, file.mid);
    }
    const data = await M.data.get(file.mid);
    const key = await crypto.subtle.importKey('raw', fromB64(file.key), 'AES-GCM', false, ['decrypt']);
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(file.iv) }, key, fromB64(data));
    blob = new Blob([plain], { type: file.mime || '' });
  }
  if (M.urls.has(file.mid)) return M.urls.get(file.mid); // gleichzeitig schon fertig geworden
  const url = URL.createObjectURL(blob);
  M.urls.set(file.mid, url);
  // Die verschlüsselte Kopie wird nicht mehr gebraucht – bei großen Videos spart das viel Speicher.
  M.data.delete(file.mid);
  return url;
}

// ---------- Darstellung ----------

function ytSrc(m, native) {
  const id = youtubeId(m.src);
  const p = new URLSearchParams({ enablejsapi: '1', rel: '0', playsinline: '1', modestbranding: '1', controls: native ? '1' : '0' });
  if (Number(m.start) > 0) p.set('start', String(Math.floor(m.start)));
  if (Number(m.end) > 0) p.set('end', String(Math.ceil(m.end)));
  if (typeof location !== 'undefined' && /^https?:/.test(location.origin)) p.set('origin', location.origin);
  return `https://www.youtube-nocookie.com/embed/${id}?${p}`;
}

/**
 * Raster aus Kacheln – für mehrere Bilder einer Frage und für Hinweise als Kacheln.
 * cells: [{ html, ar (Breite/Höhe, nur „Originalformat“), span, caption, covered }]
 * Die Reihenhöhe rechnet fitGrids() passend zur Breite aus.
 */
export function gridHTML(cells, layout, { key = '', cls = '' } = {}) {
  const L = normalizeLayout(layout);
  const cols = L.cols || autoCols(cells.length);
  const fixed = SHAPES[L.shape].ar;
  const spanOk = !!fixed && cols >= 2;
  const items = cells.map((c, i) => {
    const span = spanOk && c.span && SPANS[c.span] ? c.span : 'normal';
    const label = cellLabel(L.labels, i);
    const ar = fixed ? 0 : c.ar > 0 ? c.ar : 0;
    const style = fixed ? '' : ` style="--ar:${(ar || 1).toFixed(4)}"${ar ? ' data-ar="1"' : ''}`;
    return `<div class="gcell span-${span}${c.covered ? ' covered' : ''}" data-gi="${i}"${style}>${c.html || ''}${label ? `<span class="glabel" aria-hidden="true">${label}</span>` : ''}${
      c.caption ? `<span class="gcap">${esc(c.caption)}</span>` : ''
    }</div>`;
  });
  return `<div class="qgrid shape-${L.shape} fit-${L.fit}${cls}" data-grid="${esc(key)}" data-cols="${cols}"${fixed ? ` data-tar="${fixed}"` : ''}>${items.join('')}</div>`;
}

/** Reihenhöhe der Raster an die Breite anpassen (nach jedem Zeichnen und bei geänderter Fenstergröße). */
export function fitGrids(root = document) {
  root.querySelectorAll('.qgrid').forEach(fitGrid);
}
// Ändert sich die Breite eines Rasters (Fenster, Bildlaufleiste, Seitenleiste), passen sich die Reihen an
const GRID_RO =
  typeof ResizeObserver !== 'undefined'
    ? new ResizeObserver((entries) =>
        entries.forEach((e) => {
          if (e.target.isConnected) fitGrid(e.target);
          else GRID_RO.unobserve(e.target); // weg aus der Seite: nicht weiter beobachten
        })
      )
    : null;
function fitGrid(g) {
  if (GRID_RO && !g.__ro) {
    g.__ro = true;
    GRID_RO.observe(g);
  }
  const cs = getComputedStyle(g);
  const width = g.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0);
  if (!(width > 0)) return;
  let cols = Number(g.dataset.cols) || 1;
  if (width < 480) cols = Math.min(cols, 2); // Handy: höchstens zwei nebeneinander
  const gap = parseFloat(cs.columnGap) || 0;
  const colW = (width - gap * (cols - 1)) / cols;
  let ar = Number(g.dataset.tar) || 0;
  if (!ar) {
    const ars = [...g.children].map((c) => parseFloat(c.style.getPropertyValue('--ar')) || 1);
    ar = ars.length ? ars.reduce((a, b) => a + b, 0) / ars.length : 1;
  }
  const rowh = Math.max(40, Math.round(colW / ar));
  const key = `${cols}:${rowh}`;
  if (g.__fit === key) return;
  g.__fit = key;
  g.style.setProperty('--c', cols);
  g.style.setProperty('--rowh', rowh + 'px');
}
if (typeof window !== 'undefined' && !GRID_RO) {
  let t = null;
  window.addEventListener('resize', () => {
    clearTimeout(t);
    t = setTimeout(() => fitGrids(), 120);
  });
}

/**
 * Editor-Vorschau: Bilder ohne bekannte Größe – sobald geladen, Kachel anpassen und Größe melden
 * (onSize(i, w, h), i = Nummer der Kachel).
 */
export function watchGridImages(root, onSize = () => {}) {
  root.querySelectorAll('.gcell img').forEach((img) => {
    const cell = img.closest('.gcell');
    const box = img.closest('.qmedia');
    const done = () => {
      if (!img.naturalWidth) return;
      if (box) noteImageShape(box, img);
      onSize(Number(cell.dataset.gi), img.naturalWidth, img.naturalHeight);
    };
    if (img.complete) done();
    else img.addEventListener('load', done, { once: true });
  });
  fitGrids(root);
}

/** Kachel im Originalformat: Seitenverhältnis nachtragen, sobald das Bild da ist (falls unbekannt). */
function noteImageShape(box, img) {
  const cell = box.closest('.gcell');
  if (!cell || cell.dataset.ar || !img.naturalWidth || !img.naturalHeight) return;
  cell.dataset.ar = '1';
  cell.style.setProperty('--ar', (img.naturalWidth / img.naturalHeight).toFixed(4));
  const g = cell.closest('.qgrid');
  if (g) {
    g.__fit = null;
    fitGrids(g.parentElement || document);
  }
}

/**
 * Feste HTML-Hülle für ein Medium. Sie ändert sich während einer Frage nicht – so läuft die
 * Wiedergabe beim Neuzeichnen einfach weiter. native = eigene Bedienelemente (z. B. bei der Lösung).
 */
export function mediaHTML(m, { key, native = false, label = 'zur Frage' } = {}) {
  if (!m || !m.kind) return '';
  if (m.kind === 'gallery') {
    const items = Array.isArray(m.items) ? m.items : [];
    return gridHTML(
      items.map((it, i) => ({
        html: mediaHTML(it, { key: `${key}-g${i}`, native, label: `${i + 1} ${label}` }),
        ar: it.w > 0 && it.h > 0 ? it.w / it.h : 0,
        span: it.span,
        caption: it.caption,
      })),
      m.layout,
      { key, cls: ' qgallery' }
    );
  }
  const k = esc(key);
  const src = m.src ? `src="${esc(m.src)}"` : '';
  const mid = m.file && m.file.mid ? `data-mid="${esc(m.file.mid)}"` : '';
  if (m.kind === 'image') {
    return `<figure class="qmedia image" data-mkey="${k}"><img data-mel ${src} ${mid} alt="Bild ${esc(label)}" referrerpolicy="no-referrer" decoding="async"><button class="zoom-btn" type="button" data-zoom aria-label="Groß ansehen und zoomen" title="Groß ansehen und zoomen">${ICON.zoom}</button></figure>`;
  }
  if (m.kind === 'youtube') {
    if (!youtubeId(m.src)) return '';
    return `<div class="qmedia youtube" data-mkey="${k}" data-native="${native ? 1 : 0}"><iframe data-mel src="${esc(ytSrc(m, native))}" title="Video ${esc(label)}"
      allow="autoplay; encrypted-media; picture-in-picture" referrerpolicy="strict-origin-when-cross-origin" loading="eager"></iframe><button class="zoom-btn" type="button" data-zoom aria-label="Groß ansehen und zoomen" title="Groß ansehen und zoomen">${ICON.zoom}</button></div>`;
  }
  const tag = m.kind === 'video' ? 'video' : 'audio';
  return `<div class="qmedia ${m.kind}" data-mkey="${k}" data-native="${native ? 1 : 0}">
    <${tag} data-mel ${src} ${mid} preload="auto" playsinline ${native ? 'controls' : ''}></${tag}>
    ${m.kind === 'audio' && !native ? `<div class="audio-card">${ICON.audio}<span data-mstate>Gleich geht es los</span></div>` : ''}
    ${native ? '' : `<button class="media-tap" type="button" data-media-tap hidden>${ICON.play} Zum Abspielen tippen</button>`}
    ${m.kind === 'video' ? `<button class="zoom-btn" type="button" data-zoom aria-label="Groß ansehen und zoomen" title="Groß ansehen und zoomen">${ICON.zoom}</button>` : ''}</div>`;
}

// ---------- Groß ansehen: Bild oder Video bildschirmfüllend, zoomen und verschieben ----------
// Das Medium bleibt an seinem Platz im Dokument (sonst würde ein Video anhalten) und wird nur
// bildschirmfüllend darübergelegt. Zoomen: Mausrad, zwei Finger, Doppelklick oder die Knöpfe.

const Z = { box: null, s: 1, x: 0, y: 0, ptrs: new Map(), pinch: null, drag: null, moved: false };
const ZMAX = 8;

function zApply() {
  if (!Z.box) return;
  const el = Z.box.querySelector('[data-mel]');
  if (el) el.style.transform = `translate(${Z.x}px, ${Z.y}px) scale(${Z.s})`;
  const lvl = Z.box.querySelector('[data-zlevel]');
  if (lvl) lvl.textContent = `${Math.round(Z.s * 100)} %`;
}

function zSet(s, cx = window.innerWidth / 2, cy = window.innerHeight / 2) {
  const ns = Math.max(1, Math.min(ZMAX, s));
  // um den Punkt (cx, cy) zoomen: dieser Punkt bleibt, wo er ist
  const ox = cx - window.innerWidth / 2;
  const oy = cy - window.innerHeight / 2;
  Z.x = ox - ((ox - Z.x) * ns) / Z.s;
  Z.y = oy - ((oy - Z.y) * ns) / Z.s;
  Z.s = ns;
  if (ns === 1) {
    Z.x = 0;
    Z.y = 0;
  }
  zApply();
}

/** Offene große Ansicht – oder null. Ist das Medium inzwischen ersetzt (Frage vorbei), wird aufgeräumt. */
function zBox() {
  if (Z.box && !Z.box.isConnected) zoomClose();
  return Z.box;
}

function onWheel(e) {
  if (!zBox()) return;
  e.preventDefault();
  zSet(Z.s * Math.exp(-e.deltaY * 0.0015), e.clientX, e.clientY);
}

export function zoomOpen(box) {
  if (!box || Z.box === box) return;
  zoomClose();
  document.addEventListener('wheel', onWheel, { passive: false });
  const ph = document.createElement('div');
  ph.className = 'zoom-ph';
  ph.style.height = `${box.offsetHeight}px`;
  box.parentNode.insertBefore(ph, box);
  Z.box = box;
  Z.s = 1;
  Z.x = 0;
  Z.y = 0;
  box.classList.add('zoomed');
  const bar = document.createElement('div');
  bar.className = 'zoom-bar';
  bar.innerHTML = `<button type="button" data-zop="out" aria-label="Kleiner">−</button><span data-zlevel>100 %</span><button type="button" data-zop="in" aria-label="Größer">+</button>
    <button type="button" data-zop="fit">Passend</button><button type="button" data-zop="close" aria-label="Schließen">${ICON.close || '✕'} Schließen</button>`;
  box.appendChild(bar);
  const help = document.createElement('p');
  help.className = 'zoom-help';
  help.textContent = 'Mausrad oder zwei Finger: zoomen · Ziehen: verschieben · Doppelklick: näher ran · Esc: schließen';
  box.appendChild(help);
  zApply();
}

export function zoomClose() {
  const box = Z.box;
  if (!box) return;
  document.removeEventListener('wheel', onWheel, { passive: false });
  box.classList.remove('zoomed');
  const el = box.querySelector('[data-mel]');
  if (el) el.style.transform = '';
  box.querySelectorAll('.zoom-bar, .zoom-help').forEach((n) => n.remove());
  const ph = box.previousElementSibling;
  if (ph && ph.classList.contains('zoom-ph')) ph.remove();
  Z.box = null;
  Z.ptrs.clear();
  Z.pinch = null;
  Z.drag = null;
}

if (typeof document !== 'undefined') {
  document.addEventListener('click', (e) => {
    const op = e.target.closest && e.target.closest('[data-zop]');
    if (op && zBox()) {
      e.preventDefault();
      e.stopPropagation();
      const k = op.dataset.zop;
      if (k === 'close') zoomClose();
      else if (k === 'fit') zSet(1);
      else zSet(Z.s * (k === 'in' ? 1.5 : 1 / 1.5));
      return;
    }
    const btn = e.target.closest && e.target.closest('[data-zoom]');
    if (btn) {
      e.preventDefault();
      zoomOpen(btn.closest('.qmedia'));
      return;
    }
    // Ein Bild (oder ein Video ohne eigene Knöpfe) anklicken öffnet die große Ansicht
    const media = e.target.closest && e.target.closest('.qmedia.image img[data-mel], .qmedia.video[data-native="0"] video[data-mel]');
    if (media && !zBox()) {
      zoomOpen(media.closest('.qmedia'));
      return;
    }
    // Klick daneben (nicht gezoomt, nicht verschoben): schließen
    if (Z.box && e.target === Z.box && Z.s === 1 && !Z.moved) zoomClose();
  });
  document.addEventListener('keydown', (e) => {
    if (!zBox()) return;
    if (e.key === 'Escape') zoomClose();
    else if (e.key === '+' || e.key === '=') zSet(Z.s * 1.5);
    else if (e.key === '-') zSet(Z.s / 1.5);
    else if (e.key === '0') zSet(1);
  });
  document.addEventListener('dblclick', (e) => {
    if (!zBox() || !Z.box.contains(e.target) || e.target.closest('.zoom-bar')) return;
    zSet(Z.s > 1.01 ? 1 : 2.5, e.clientX, e.clientY);
  });
  document.addEventListener('pointerdown', (e) => {
    if (!zBox() || !Z.box.contains(e.target) || e.target.closest('.zoom-bar')) return;
    Z.ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    Z.moved = false;
    if (Z.ptrs.size === 2) {
      const [a, b] = [...Z.ptrs.values()];
      Z.pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), s: Z.s };
      Z.drag = null;
    } else Z.drag = { x: e.clientX, y: e.clientY, ox: Z.x, oy: Z.y };
  });
  document.addEventListener('pointermove', (e) => {
    if (!Z.box || !Z.ptrs.has(e.pointerId)) return;
    Z.ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (Z.pinch && Z.ptrs.size >= 2) {
      const [a, b] = [...Z.ptrs.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      zSet((Z.pinch.s * d) / (Z.pinch.d || 1), (a.x + b.x) / 2, (a.y + b.y) / 2);
      Z.moved = true;
    } else if (Z.drag) {
      const dx = e.clientX - Z.drag.x;
      const dy = e.clientY - Z.drag.y;
      if (Math.abs(dx) + Math.abs(dy) > 4) Z.moved = true;
      if (Z.s > 1) {
        Z.x = Z.drag.ox + dx;
        Z.y = Z.drag.oy + dy;
        zApply();
      }
    }
  });
  const up = (e) => {
    Z.ptrs.delete(e.pointerId);
    if (Z.ptrs.size < 2) Z.pinch = null;
    if (!Z.ptrs.size) Z.drag = null;
  };
  document.addEventListener('pointerup', up);
  document.addEventListener('pointercancel', up);
}

// YouTube meldet seine Länge, wenn man „zuhört“ – für die Zeitleiste des Hosts.
if (typeof window !== 'undefined') {
  window.addEventListener('message', (e) => {
    let d = e.data;
    if (typeof d === 'string') {
      if (!d.includes('duration')) return;
      try {
        d = JSON.parse(d);
      } catch {
        return;
      }
    }
    const dur = d && d.info && Number(d.info.duration);
    if (!(dur > 0)) return;
    document.querySelectorAll('.qmedia.youtube iframe[data-mel]').forEach((f) => {
      if (f.contentWindow === e.source) f.dataset.dur = String(dur);
    });
  });
}

const ytCmd = (iframe, func, args = []) => {
  try {
    iframe.contentWindow.postMessage(JSON.stringify({ event: 'command', func, args }), '*');
  } catch {
    /* noch nicht geladen */
  }
};

/**
 * Wiedergabe abgleichen. play = { state: 'play'|'pause', pos, at } aus dem Spielstand (oder null = noch nicht gestartet).
 * ctx = { api, roomId, now, onReady(key), onEnd }
 */
export function syncMedia(root, m, key, play, ctx) {
  if (!root || !m) return;
  const box = root.querySelector(`.qmedia[data-mkey="${key}"]`);
  if (!box) return;
  const el = box.querySelector('[data-mel]');
  if (!el) return;
  const native = box.dataset.native === '1';

  // eigene Datei: Adresse erst holen
  if (el.dataset.mid && !el.getAttribute('src')) {
    if (!el.dataset.loading) {
      el.dataset.loading = '1';
      box.classList.add('loading');
      urlForFile(ctx.api, ctx.roomId, m.file)
        .then((url) => {
          if (!url) return;
          el.src = url;
          box.classList.remove('loading');
          syncMedia(root, m, key, play, ctx);
        })
        .catch((err) => {
          console.warn('Medium konnte nicht geladen werden, neuer Versuch gleich', err);
          box.classList.add('failed');
          // nach kurzer Pause erneut versuchen (z. B. wenn das Internet kurz weg war)
          setTimeout(() => {
            delete el.dataset.loading;
            box.classList.remove('failed');
          }, 3000);
        });
    }
    return;
  }

  if (!el.dataset.bound) {
    el.dataset.bound = '1';
    const ready = () => {
      if (box.dataset.ready) return;
      box.dataset.ready = '1';
      ctx.onReady && ctx.onReady(key);
    };
    if (m.kind === 'image') {
      if (el.complete && el.naturalWidth) {
        noteImageShape(box, el);
        ready();
      }
      el.addEventListener('load', () => {
        noteImageShape(box, el);
        ready();
      });
    } else if (m.kind === 'youtube') {
      el.addEventListener('load', () => {
        setTimeout(() => {
          box.dataset.loaded = '1';
          try {
            el.contentWindow.postMessage(JSON.stringify({ event: 'listening', id: key }), '*');
          } catch {
            /* egal – dann gibt es keine Zeitleiste */
          }
          ready();
          delete box.dataset.applied;
          syncMedia(root, m, key, box.__play || play, ctx);
        }, 600);
      });
    } else {
      if (el.readyState >= 3) ready();
      el.addEventListener('canplay', ready);
      el.addEventListener('loadedmetadata', () => {
        const start = Number(m.start) || 0;
        if (start && el.currentTime < start && el.paused) el.currentTime = start;
      });
      el.addEventListener('timeupdate', () => {
        const end = Number(m.end) || 0;
        if (end && el.currentTime >= end && !el.paused) el.pause();
      });
      const state = box.querySelector('[data-mstate]');
      const label = () => state && (state.textContent = el.paused ? (el.currentTime > (Number(m.start) || 0) + 0.2 ? 'Pausiert' : 'Gleich geht es los') : 'Läuft');
      el.addEventListener('play', () => {
        box.classList.add('playing');
        label();
      });
      el.addEventListener('pause', () => {
        box.classList.remove('playing');
        label();
      });
      const tap = box.querySelector('[data-media-tap]');
      if (tap) {
        tap.addEventListener('click', () => {
          tap.hidden = true;
          const p = box.__play;
          if (p && p.state === 'play') {
            el.currentTime = mediaPos(p, ctx.now(), Number(m.start) || 0);
            el.play().catch(() => (tap.hidden = false));
          }
        });
      }
    }
  }
  if (native || m.kind === 'image') return;
  box.__play = play;

  const start = Number(m.start) || 0;
  const end = Number(m.end) || 0;
  if (m.kind === 'youtube') {
    if (!box.dataset.loaded) return;
    const sig = play ? `${play.state}:${play.at}` : 'none';
    if (box.dataset.applied === sig) return;
    box.dataset.applied = sig;
    if (!play) return;
    const target = mediaPos(play, ctx.now(), start);
    if (play.state === 'play' && (!end || target < end)) {
      ytCmd(el, 'seekTo', [target, true]);
      ytCmd(el, 'playVideo');
    } else {
      ytCmd(el, 'pauseVideo');
      ytCmd(el, 'seekTo', [Math.min(target, end || target), true]);
    }
    return;
  }

  if (!play) {
    if (!el.paused) el.pause();
    return;
  }
  const target = mediaPos(play, ctx.now(), start);
  // Ende: festgelegtes Ende – oder das echte Ende der Datei. Sonst würde ein beendetes Medium
  // bei jedem Abgleich wieder von vorn starten (play() auf ein beendetes Medium beginnt neu).
  const len = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : 0;
  const stop = end || len;
  const over = !!(stop && target >= stop - 0.05);
  // Neue Anweisung vom Host (Abspielen, Pause, Springen): sofort genau übernehmen.
  // Sonst nur große Abweichungen korrigieren – und nicht, während das Gerät noch spult oder lädt.
  // Zu häufiges Nachspulen ließ Video und Ton hin und her springen.
  const sig = `${play.state}:${play.pos}:${play.at}`;
  const fresh = box.__sig !== sig;
  const nowMs = performance.now();
  const calm = !el.seeking && el.readyState >= 3 && nowMs - (box.__seekAt || 0) > 3000;
  const seek = (t) => {
    el.currentTime = t;
    box.__seekAt = nowMs;
  };
  if (el.readyState >= 1) box.__sig = sig;
  if (play.state === 'play' && !over) {
    if (el.readyState >= 1) {
      const diff = Math.abs(el.currentTime - target);
      if ((fresh && diff > 0.25) || (!fresh && calm && diff > 1.2)) seek(target);
    }
    if (el.paused && (!el.ended || fresh)) {
      el.play().catch((err) => {
        if (err && err.name === 'NotAllowedError') {
          const tap = box.querySelector('[data-media-tap]');
          if (tap) tap.hidden = false;
        }
      });
    }
  } else {
    if (!el.paused) el.pause();
    const at = Math.min(target, stop || target);
    if (el.readyState >= 1 && !el.ended && Math.abs(el.currentTime - at) > 0.3 && (fresh || calm)) seek(at);
  }
}

/** Kleine Vorschau im Editor (mit eigenen Bedienelementen). */
export async function previewHTML(media) {
  if (!media || !media.kind) return '';
  if (media.kind === 'gallery') {
    const items = await Promise.all((media.items || []).map(async (it) => (it.file ? { ...it, src: (await localUrl(it.file)) || '', file: null } : it)));
    return mediaHTML({ ...media, items }, { key: 'preview', native: true });
  }
  const start = Number(media.start) || 0;
  const end = Number(media.end) || 0;
  const frag = media.kind === 'audio' || media.kind === 'video' ? (start || end ? `#t=${start}${end ? ',' + end : ''}` : '') : '';
  if (media.file) {
    const rec = await getFile(media.file);
    if (!rec) return '<p class="hint">Die Datei ist auf diesem Gerät nicht mehr da.</p>';
    const url = URL.createObjectURL(rec.blob);
    setTimeout(() => URL.revokeObjectURL(url), 10 * 60 * 1000);
    return mediaHTML({ ...media, src: url + frag, file: null }, { key: 'preview', native: true, label: 'zur Frage' });
  }
  return mediaHTML({ ...media, src: media.kind === 'youtube' ? media.src : media.src + frag }, { key: 'preview', native: true });
}

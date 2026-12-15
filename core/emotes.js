// core/emotes.js – Emotes (Sticker) im Raum: schicken, bei allen kurz einblenden, Spam bremsen,
// und die Verwaltung der Emotes durch den Gruppenbesitzer.
//
// Die Emotes liegen in eurer Datenbank, nicht im (öffentlichen) Repository – sehen kann sie nur,
// wer in der Gruppe ist:
//   /emoteSet/meta/<id> = { name, gruppe, n (Reihenfolge), v (Version), s (Größe in Bytes) }
//   /emoteSet/img/<id>  = "data:image/…;base64,…" (klein, Standbilder verkleinert die App selbst)
// Jedes Gerät lädt ein Bild nur einmal und merkt es sich (IndexedDB).
//
// Schicken: /reactions/<raum>/<uid> = { e: <id>, at: <Serverzeit> } – pro Person nur das letzte Emote.
// Die Regeln lassen höchstens alle 2 Sekunden eins zu; die App bremst zusätzlich (siehe LIMITS).
// Der Host (bei „Wer bin ich“ der Admin) kann Emotes für den Raum ausschalten (rooms/<raum>/emotesOff),
// jede Person kann sie nur bei sich ausblenden.

import { ICON, esc, store, toast, openSheet, confirmDialog } from './ui.js';

export const ID_RE = /^[a-z0-9-]{1,32}$/;
export const LIMITS = {
  cooldown: 3000, // nach jedem Emote kurz warten
  burst: 5, // höchstens so viele …
  burstMs: 30000, // … in dieser Zeit
  fresh: 5000, // ältere Emotes (z. B. nach dem Beitreten) werden nicht mehr gezeigt
  shown: 8, // höchstens so viele gleichzeitig auf dem Bildschirm
  life: 3200, // so lange bleibt eins sichtbar
  max: 100, // so viele Emotes kann die Gruppe haben
  bytes: 500 * 1024, // größte Bilddatei (bewegte Bilder werden nicht verkleinert)
  side: 256, // Standbilder werden auf höchstens so viele Pixel verkleinert
};
const GROUPS = ['Gefühle', 'Spiel', 'Anime', 'Memes'];

// Platzhalter nur im Testmodus (?dev), solange die Gruppe noch keine Emotes hat
const DEV_EMOTES = [
  { id: 'test-gg', name: 'GG', text: 'GG', gruppe: 'Test' },
  { id: 'test-lol', name: 'LOL', text: 'LOL', gruppe: 'Test' },
  { id: 'test-hype', name: 'Hype', text: 'HYPE', gruppe: 'Test' },
  { id: 'test-f', name: 'F', text: 'F', gruppe: 'Noch ein Test' },
  { id: 'test-wow', name: 'Wow', text: 'WOW', gruppe: 'Noch ein Test' },
];

// ---------- Reine Hilfen (auch in Tests) ----------

/** Name aus dem Dateinamen: ohne Endung, Trennzeichen werden Leerzeichen. */
export function nameFromFile(fname) {
  const n = String(fname || '')
    .replace(/\.[a-z0-9]{2,5}$/i, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 40);
  return n || 'Emote';
}

/** Aus einem Namen eine id machen (a–z, 0–9, Bindestrich), die es noch nicht gibt. */
export function emoteId(name, taken) {
  const base =
    String(name || '')
      .toLowerCase()
      .replace(/ä/g, 'ae')
      .replace(/ö/g, 'oe')
      .replace(/ü/g, 'ue')
      .replace(/ß/g, 'ss')
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 28)
      .replace(/-+$/, '') || 'emote';
  let id = base;
  for (let i = 2; taken.has(id); i++) id = `${base}-${i}`;
  return id;
}

/** Bewegtes Bild? GIF immer, WebP mit ANIM-Block, PNG mit acTL-Block (APNG). */
export function isAnimated(bytes, mime) {
  if (/gif/i.test(mime)) return true;
  let head = '';
  const n = Math.min(bytes.length, 4096);
  for (let i = 0; i < n; i++) head += String.fromCharCode(bytes[i]);
  if (/webp/i.test(mime)) return head.includes('ANIM');
  if (/png/i.test(mime)) return head.includes('acTL');
  return false;
}

/** Wie lange muss ich noch warten (ms)? 0 = darf schicken. sent: Zeitpunkte meiner letzten Emotes. */
export function waitFor(sent, now, L = LIMITS) {
  const recent = (sent || []).filter((t) => now - t < L.burstMs);
  if (!recent.length) return 0;
  let wait = Math.max(0, L.cooldown - (now - Math.max(...recent)));
  if (recent.length >= L.burst) wait = Math.max(wait, L.burstMs - (now - Math.min(...recent)));
  return wait;
}

/**
 * Neue Emotes aus /reactions/<raum>: von jeder Person nur das neueste, nur einmal (Firebase meldet
 * ein eigenes Emote erst mit geschätzter, dann mit echter Serverzeit), nur frische und bekannte.
 * seen wird dabei weitergeschrieben.
 */
export function incoming(val, seen, { since, now, known }) {
  const out = [];
  Object.entries(val && typeof val === 'object' ? val : {}).forEach(([uid, r]) => {
    if (!r || typeof r.at !== 'number' || typeof r.e !== 'string') return;
    const prev = seen[uid];
    if (prev && (r.at <= prev.at || (r.e === prev.e && r.at - prev.at < 1500))) return;
    seen[uid] = { at: r.at, e: r.e };
    if (r.at < since || now - r.at > LIMITS.fresh || !known.has(r.e)) return;
    out.push({ uid, e: r.e, at: r.at });
  });
  return out;
}

/** Emotes der Gruppe aus /emoteSet/meta, sortiert. */
export function readMeta(meta) {
  return Object.entries(meta && typeof meta === 'object' ? meta : {})
    .filter(([id, m]) => ID_RE.test(id) && m && typeof m.name === 'string')
    .map(([id, m]) => ({ id, name: m.name.slice(0, 40), gruppe: String(m.gruppe || '').slice(0, 30), n: Number(m.n) || 0, v: Number(m.v) || 0, s: Number(m.s) || 0 }))
    .sort((a, b) => a.n - b.n || a.id.localeCompare(b.id));
}

/**
 * Emote-Paket (JSON-Datei) lesen: { art: 'spieleabend-emotes', emotes: [{ name, gruppe, bild: 'data:image/…' }] }.
 * Ergebnis: gültige Einträge in Reihenfolge; wirft einen Fehler, wenn es kein Paket ist.
 */
export function readPack(text) {
  let raw;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('Die Datei ist kein Emote-Paket.');
  }
  if (!raw || raw.art !== 'spieleabend-emotes' || !Array.isArray(raw.emotes)) throw new Error('Die Datei ist kein Emote-Paket.');
  return raw.emotes
    .filter((e) => e && typeof e.bild === 'string' && /^data:image\/[a-z+.-]+;base64,/i.test(e.bild))
    .map((e) => ({
      name: String(e.name || '').replace(/\s+/g, ' ').trim().slice(0, 40) || 'Emote',
      gruppe: String(e.gruppe || '').replace(/\s+/g, ' ').trim().slice(0, 30),
      bild: e.bild,
    }));
}

// ---------- Bilder vorbereiten ----------

/** Standbild verkleinern (Durchsichtigkeit bleibt), bewegtes Bild so lassen. Ergebnis: Blob. */
export async function prepareEmote(file) {
  const mime = String(file.type || '');
  if (!/^image\//.test(mime)) throw new Error('Das ist kein Bild.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const kb = (n) => `${Math.round(n / 1024)} KB`;
  if (isAnimated(bytes, mime) || /svg/i.test(mime)) {
    if (file.size > LIMITS.bytes) throw new Error(`Das bewegte Bild ist zu groß (${kb(file.size)}, höchstens ${kb(LIMITS.bytes)}). Nimm eine kleinere Version, z. B. 128 Pixel.`);
    return file;
  }
  let bmp;
  try {
    bmp = await createImageBitmap(file);
  } catch {
    throw new Error('Dieses Bildformat kann die App nicht lesen.');
  }
  const scale = Math.min(1, LIMITS.side / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bmp.width * scale));
  canvas.height = Math.max(1, Math.round(bmp.height * scale));
  canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height);
  if (bmp.close) bmp.close();
  const encode = (type) =>
    new Promise((res) => {
      canvas.toBlob(res, type, 0.9);
    });
  let out = await encode('image/webp');
  if (!out || out.type !== 'image/webp') out = await encode('image/png');
  if (!out) throw new Error('Das Bild konnte nicht umgewandelt werden.');
  if (out.size > LIMITS.bytes) throw new Error(`Das Bild ist auch verkleinert zu groß (${kb(out.size)}).`);
  return out;
}

const toDataUrl = (blob) =>
  new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });

/** Bild von einem Link holen – geht nur, wenn die Seite das erlaubt. */
async function blobFromLink(url) {
  const res = await fetch(url, { mode: 'cors', referrerPolicy: 'no-referrer' });
  if (!res.ok) throw new Error();
  const blob = await res.blob();
  if (!/^image\//.test(blob.type)) throw new Error();
  return blob;
}

// ---------- Zwischenspeicher auf dem Gerät (IndexedDB) ----------

let cacheDb = null;
function cacheStore(mode) {
  if (!cacheDb) {
    cacheDb = new Promise((resolve, reject) => {
      const req = indexedDB.open('spieleabend-emotes', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('img');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return cacheDb.then((db) => db.transaction('img', mode).objectStore('img'));
}
const idb = (req) =>
  new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
const cacheGet = (key) => cacheStore('readonly').then((s) => idb(s.get(key))).catch(() => null);
const cachePut = (key, blob) => cacheStore('readwrite').then((s) => idb(s.put(blob, key))).catch(() => {});
async function cachePrune(keep) {
  try {
    const s = await cacheStore('readwrite');
    const keys = await idb(s.getAllKeys());
    keys.filter((k) => !keep.has(k)).forEach((k) => s.delete(k));
  } catch {
    /* kein Speicher – dann eben nicht aufräumen */
  }
}

/** Sticker-Darstellung (Bild mit weißem Rand oder Platzhalter-Text). */
function stickerHTML(em) {
  return em.src ? `<img src="${esc(em.src)}" alt="" draggable="false" decoding="async">` : `<span class="emote-text">${esc(em.text || em.name)}</span>`;
}

/**
 * Emotes für die App. api: Schnittstelle der Plattform (Raum, Backend, Namen, Farben).
 * Gibt zurück: buttonHTML() für die Kopfzeile, sync() nach jedem Zeichnen, toggle() für den Knopf,
 * openManager() zum Verwalten (nur Gruppenbesitzer).
 */
export function createEmotes(api, { dev = false } = {}) {
  const S = {
    roomId: null,
    unwatch: null,
    seen: {},
    since: 0,
    sent: [],
    panel: null,
    panelKey: '',
    layer: null,
    flies: new Map(),
    tick: null,
    retryAt: 0,
    // Emotes der Gruppe
    meta: null,
    metaOff: null,
    metaRetryAt: 0,
    group: [], // alle Einträge aus der Datenbank (auch noch nicht geladene)
    srcs: new Map(), // "<id>@<v>" → Adresse des geladenen Bildes
    loading: new Set(),
    ver: 0,
    manager: null,
    pending: new Set(), // ids, die gerade hinzugefügt werden
    pruned: '', // zuletzt aufgeräumter Stand des Gerätespeichers
  };
  let catalog = [];
  let byId = new Map();
  const hiddenHere = () => store.get('emotesHidden', false) === true;
  const room = () => (S.roomId ? api.room : null);
  const isOff = () => !!(room() && room().emotesOff === true);
  const isBoss = () => {
    const r = room();
    return !!r && (r.admin ? r.admin === api.uid : r.host === api.uid);
  };
  const isOwner = () => api.ctx.boot === 'ready' && !!api.uid && api.ctx.owner === api.uid;
  const bossName = () => {
    const r = room();
    return r ? api.memberName(r.admin || r.host) : 'Der Host';
  };
  const keyOf = (e) => `${e.id}@${e.v}`;

  function buttonHTML() {
    return `<button class="icon-btn emote-btn" type="button" data-action="emotes" aria-label="Emote schicken" aria-haspopup="dialog" aria-expanded="false" hidden>${ICON.emote}</button>`;
  }

  // ---------- Emotes der Gruppe laden ----------

  function rebuild() {
    S.group = readMeta(S.meta);
    const ready = S.group.filter((e) => S.srcs.has(keyOf(e))).map((e) => ({ ...e, src: S.srcs.get(keyOf(e)) }));
    catalog = ready.length || S.group.length || !dev ? ready : DEV_EMOTES;
    byId = new Map(catalog.map((e) => [e.id, e]));
    S.ver += 1;
  }

  function watchMeta() {
    if (S.metaOff || !api.b || api.ctx.boot !== 'ready' || Date.now() < S.metaRetryAt) return;
    S.metaOff = api.b.watch(
      'emoteSet/meta',
      (val) => {
        S.meta = val || {};
        rebuild();
        loadImages();
        refresh();
      },
      (err) => {
        // z. B. Regeln noch nicht eingespielt: nicht ständig neu versuchen
        console.warn('Emotes nicht lesbar', err);
        S.metaOff = null;
        S.metaRetryAt = Date.now() + 30000;
      }
    );
  }

  /** Bilder holen: erst aus dem Gerätespeicher, sonst einmal aus der Datenbank. Nur im Raum oder beim Verwalten. */
  async function loadImages() {
    if (!S.meta || !(S.roomId || S.manager)) return;
    const keys = new Set(S.group.map(keyOf));
    S.srcs.forEach((url, k) => {
      if (keys.has(k)) return;
      URL.revokeObjectURL(url);
      S.srcs.delete(k);
    });
    // Gelöschte oder geänderte Emotes auch aus dem Gerätespeicher räumen
    const pruneKey = [...keys].sort().join(' ');
    if (pruneKey !== S.pruned) {
      S.pruned = pruneKey;
      cachePrune(keys);
    }
    const missing = S.group.filter((e) => !S.srcs.has(keyOf(e)) && !S.loading.has(keyOf(e)));
    if (!missing.length) return;
    await Promise.all(
      missing.map(async (e) => {
        const k = keyOf(e);
        S.loading.add(k);
        try {
          let blob = await cacheGet(k);
          if (!blob) {
            const data = await api.b.read(`emoteSet/img/${e.id}`);
            if (typeof data !== 'string' || !data.startsWith('data:image/')) return;
            blob = await (await fetch(data)).blob();
            cachePut(k, blob);
          }
          S.srcs.set(k, URL.createObjectURL(blob));
        } catch (err) {
          console.warn('Emote nicht geladen', e.id, err);
        } finally {
          S.loading.delete(k);
        }
      })
    );
    rebuild();
    refresh();
  }

  function refresh() {
    sync();
    if (S.manager) renderManager();
  }

  // ---------- Anzeigen ----------

  function layer() {
    if (!S.layer || !S.layer.isConnected) {
      S.layer = document.createElement('div');
      S.layer.className = 'emote-layer';
      S.layer.setAttribute('aria-hidden', 'true');
      document.body.append(S.layer);
    }
    return S.layer;
  }

  function clearFlies() {
    S.flies.forEach((el) => el.remove());
    S.flies.clear();
  }

  function show({ uid, e }) {
    const em = byId.get(e);
    if (!em) return;
    const L = layer();
    const old = S.flies.get(uid);
    if (old) old.remove(); // pro Person nur eins
    while (L.children.length >= LIMITS.shown) {
      const first = L.firstElementChild;
      S.flies.forEach((el, k) => el === first && S.flies.delete(k));
      first.remove();
    }
    const r = room();
    const left = Math.random() < 0.5;
    const fly = document.createElement('div');
    fly.className = `emote-fly ${left ? 'left' : 'right'}`;
    fly.style.setProperty('--x', `${2 + Math.random() * 12}%`); // Abstand vom linken oder rechten Rand
    fly.style.setProperty('--y', `${14 + Math.random() * 22}%`);
    fly.style.setProperty('--tilt', `${(Math.random() * 16 - 8).toFixed(1)}deg`);
    fly.innerHTML = `<div class="emote-sticker">${stickerHTML(em)}</div><span class="emote-who"><span class="swatch ${r ? api.roomColor(r, uid) : ''}"></span>${esc(api.memberName(uid))}</span>`;
    S.flies.set(uid, fly);
    const done = () => {
      fly.remove();
      if (S.flies.get(uid) === fly) S.flies.delete(uid);
    };
    fly.addEventListener('animationend', (ev) => ev.target === fly && done());
    setTimeout(done, LIMITS.life + 1500); // falls die Animation nicht läuft
    const img = fly.querySelector('img');
    const go = () => fly.isConnected && fly.classList.add('go');
    L.append(fly);
    if (img) {
      // erst zeigen, wenn das Bild bereit ist (sonst fliegt ein leerer Rahmen)
      img.addEventListener('error', done, { once: true });
      const t = setTimeout(go, 1200);
      (img.decode ? img.decode() : Promise.resolve()).then(go, () => {}).finally(() => clearTimeout(t));
    } else go();
  }

  function onValue(val) {
    const list = incoming(val, S.seen, { since: S.since, now: api.b.now(), known: byId });
    if (!list.length || isOff() || hiddenHere()) return;
    list.forEach(show);
  }

  // ---------- Schicken ----------

  async function send(id) {
    if (!S.roomId || isOff() || !byId.has(id)) return;
    const now = Date.now();
    if (waitFor(S.sent, now) > 0) return updatePanel();
    S.sent = [...S.sent.filter((t) => now - t < LIMITS.burstMs), now];
    const roomId = S.roomId;
    closePanel();
    markCooldown();
    try {
      await api.b.sendReaction(roomId, id);
    } catch (err) {
      console.warn('Emote ging nicht raus', err);
      toast('Das Emote ging nicht raus – kurz warten und nochmal.');
    }
  }

  /** Knopf in der Kopfzeile zeigt die Wartezeit (Ring läuft ab). */
  function markCooldown() {
    const wait = waitFor(S.sent, Date.now());
    document.querySelectorAll('.topbar .emote-btn').forEach((b) => {
      b.style.setProperty('--wait', `${wait}ms`);
      b.classList.remove('cooling');
      void b.offsetWidth; // Animation neu starten
      if (wait > 0) b.classList.add('cooling');
    });
  }

  // ---------- Auswahl ----------

  function panelHTML() {
    const off = isOff();
    const groups = [];
    catalog.forEach((em) => {
      let g = groups.find((x) => x.name === em.gruppe);
      if (!g) groups.push((g = { name: em.gruppe, items: [] }));
      g.items.push(em);
    });
    const waiting = S.group.length > catalog.length && S.group.length ? `<p class="hint">Emotes werden geladen …</p>` : '';
    return `<div class="emote-head"><strong>Emotes</strong><span class="emote-wait" data-ewait aria-live="polite"></span></div>
      ${off ? `<p class="hint">${esc(bossName())} hat Emotes in diesem Raum ausgeschaltet.</p>` : ''}
      ${hiddenHere() && !off ? '<p class="hint">Du hast Emotes ausgeblendet – die anderen sehen deine trotzdem.</p>' : ''}
      <div class="emote-groups">${groups
        .map(
          (g) => `${groups.length > 1 ? `<p class="emote-group">${esc(g.name || 'Sonstige')}</p>` : ''}<div class="emote-grid">${g.items
            .map((em) => `<button type="button" class="emote-pick" data-emote="${esc(em.id)}" title="${esc(em.name)}" aria-label="${esc(em.name)}"${off ? ' disabled' : ''}>${stickerHTML(em)}</button>`)
            .join('')}</div>`
        )
        .join('')}</div>${waiting}
      <div class="emote-opts">
        <label class="check-row"><input type="checkbox" data-eo="hide" ${hiddenHere() ? 'checked' : ''}> Bei mir ausblenden</label>
        ${isBoss() ? `<button type="button" class="btn small ghost" data-eo="off">${off ? 'Für alle einschalten' : 'Für alle ausschalten'}</button>` : ''}
        ${isOwner() ? '<button type="button" class="btn small ghost" data-eo="manage">Emotes verwalten</button>' : ''}
      </div>`;
  }

  function updatePanel() {
    const p = S.panel;
    if (!p) return;
    const key = `${isOff()}|${isBoss()}|${hiddenHere()}|${S.ver}`;
    if (key !== S.panelKey) {
      S.panelKey = key;
      p.innerHTML = panelHTML();
    }
    const wait = waitFor(S.sent, Date.now());
    const off = isOff();
    p.querySelectorAll('[data-emote]').forEach((b) => {
      b.disabled = off || wait > 0;
    });
    const w = p.querySelector('[data-ewait]');
    if (w) w.textContent = !off && wait > 0 ? `Gleich wieder – noch ${Math.ceil(wait / 1000)} s` : '';
    clearTimeout(S.tick);
    if (wait > 0) S.tick = setTimeout(updatePanel, Math.min(wait, 500));
  }

  function onPanelClick(e) {
    const pick = e.target.closest('[data-emote]');
    if (pick && !pick.disabled) return send(pick.dataset.emote);
    const opt = e.target.closest('[data-eo]');
    if (!opt) return;
    if (opt.dataset.eo === 'off' && isBoss() && S.roomId) {
      api.b.patch(`rooms/${S.roomId}`, { emotesOff: isOff() ? null : true }).catch((err) => {
        console.warn(err);
        toast('Das hat nicht geklappt. Prüf deine Verbindung.');
      });
    }
    if (opt.dataset.eo === 'manage') {
      closePanel();
      openManager();
    }
  }

  function onPanelChange(e) {
    if (e.target.dataset.eo !== 'hide') return;
    store.set('emotesHidden', e.target.checked);
    if (e.target.checked) clearFlies();
    updatePanel();
  }

  function onOutside(e) {
    if (!S.panel || S.panel.contains(e.target) || e.target.closest('.emote-btn')) return;
    closePanel();
  }

  function onKey(e) {
    if (e.key === 'Escape' && S.panel) {
      e.stopPropagation();
      closePanel(true);
    }
  }

  /** Unter den Knopf in der Kopfzeile, rechts bündig. */
  function place() {
    const b = document.querySelector('.topbar .emote-btn:not([hidden])');
    if (!S.panel || !b) return;
    const r = b.getBoundingClientRect();
    S.panel.style.setProperty('--top', `${Math.max(8, Math.round(r.bottom + 6))}px`);
    S.panel.style.setProperty('--right', `${Math.max(8, Math.round(document.documentElement.clientWidth - r.right - 50))}px`);
  }

  function openPanel() {
    if (S.panel || !S.roomId) return;
    const p = document.createElement('div');
    p.className = 'emote-panel';
    p.setAttribute('role', 'dialog');
    p.setAttribute('aria-label', 'Emotes');
    S.panel = p;
    S.panelKey = '';
    place();
    document.body.append(p);
    updatePanel();
    p.addEventListener('click', onPanelClick);
    p.addEventListener('change', onPanelChange);
    document.addEventListener('pointerdown', onOutside, true);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', place);
    setExpanded();
    const first = p.querySelector('[data-emote]:not([disabled])') || p.querySelector('input, button');
    if (first) first.focus({ preventScroll: true });
  }

  function closePanel(refocus = false) {
    if (!S.panel) return;
    S.panel.remove();
    S.panel = null;
    clearTimeout(S.tick);
    document.removeEventListener('pointerdown', onOutside, true);
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('resize', place);
    setExpanded();
    if (refocus) {
      const b = document.querySelector('.topbar .emote-btn:not([hidden])');
      if (b) b.focus({ preventScroll: true });
    }
  }

  function setExpanded() {
    document.querySelectorAll('.topbar .emote-btn').forEach((b) => b.setAttribute('aria-expanded', String(!!S.panel)));
  }

  function toggle() {
    if (S.panel) closePanel();
    else openPanel();
  }

  // ---------- Verwalten (nur Gruppenbesitzer) ----------

  function managerHTML() {
    const list = S.group;
    if (!list.length) return '<p class="muted">Noch keine Emotes. Füg oben welche hinzu.</p>';
    const groups = [...new Set([...GROUPS, ...list.map((e) => e.gruppe).filter(Boolean)])];
    const total = list.reduce((a, e) => a + e.s, 0);
    const rows = list
      .map((e, i) => {
        const src = S.srcs.get(keyOf(e));
        return `<li class="em-row">
          <span class="em-thumb">${src ? `<img src="${esc(src)}" alt="">` : '<span class="muted small">lädt …</span>'}</span>
          <div class="em-fields">
            <input class="input" data-keep="n-${esc(e.id)}" data-em-name="${esc(e.id)}" value="${esc(e.name)}" maxlength="40" aria-label="Name von ${esc(e.name)}">
            <input class="input" data-keep="g-${esc(e.id)}" data-em-group="${esc(e.id)}" value="${esc(e.gruppe)}" maxlength="30" list="em-groups" placeholder="Gruppe, z. B. Gefühle" aria-label="Gruppe von ${esc(e.name)}">
          </div>
          <div class="em-btns">
            <button type="button" class="icon-btn small" data-sa="em-move" data-id="${esc(e.id)}" data-d="-1" ${i ? '' : 'disabled'} aria-label="${esc(e.name)} nach vorn">${ICON.up}</button>
            <button type="button" class="icon-btn small" data-sa="em-move" data-id="${esc(e.id)}" data-d="1" ${i < list.length - 1 ? '' : 'disabled'} aria-label="${esc(e.name)} nach hinten">${ICON.down}</button>
            <button type="button" class="icon-btn small" data-sa="em-del" data-id="${esc(e.id)}" aria-label="${esc(e.name)} löschen">${ICON.trash}</button>
          </div></li>`;
      })
      .join('');
    return `<datalist id="em-groups">${groups.map((g) => `<option value="${esc(g)}">`).join('')}</datalist>
      <ul class="em-list">${rows}</ul>
      <p class="muted small">${list.length} von ${LIMITS.max} Emotes, zusammen ${Math.round(total / 1024)} KB. Im Emote-Fenster stehen sie in dieser Reihenfolge, nach Gruppen zusammengefasst.</p>`;
  }

  function renderManager() {
    const box = S.manager && S.manager.el.querySelector('[data-em-list]');
    if (!box) return;
    const add = S.manager.el.querySelector('[data-sa="em-add"]');
    if (add) add.disabled = S.group.length >= LIMITS.max;
    if (!S.meta) return;
    const html = managerHTML();
    if (box._html === html) return;
    // ein Feld, in dem gerade getippt wird, behält Text und Fokus
    const a = document.activeElement;
    const kept = a && box.contains(a) && a.dataset.keep ? { k: a.dataset.keep, v: a.value, s: a.selectionStart, e: a.selectionEnd } : null;
    box.innerHTML = html;
    box._html = html;
    const i = kept && box.querySelector(`[data-keep="${CSS.escape(kept.k)}"]`);
    if (i) {
      i.value = kept.v;
      i.focus({ preventScroll: true });
      try {
        i.setSelectionRange(kept.s, kept.e);
      } catch {
        /* egal */
      }
    }
  }

  function status(text) {
    const out = S.manager && S.manager.el.querySelector('[data-em-status]');
    if (out) out.textContent = text;
  }

  /** files: Dateien oder { file, name, gruppe } (aus einem Paket). */
  async function addFiles(files) {
    if (!isOwner() || !files.length) return;
    const errors = [];
    let added = 0;
    let skipped = 0;
    let named = 0;
    let n = S.group.reduce((a, e) => Math.max(a, e.n), 0);
    for (let i = 0; i < files.length; i++) {
      const entry = files[i] instanceof Blob ? { file: files[i] } : files[i];
      const f = entry.file;
      const name = entry.name || nameFromFile(f.name);
      const gruppe = entry.gruppe || '';
      // aus einem Paket zweimal importiert? Dann nicht doppelt anlegen
      if (entry.name && S.group.some((e) => e.name === name && e.gruppe === gruppe)) {
        skipped += 1;
        continue;
      }
      if (S.group.length + S.pending.size >= LIMITS.max) {
        errors.push(`Mehr als ${LIMITS.max} Emotes gehen nicht.`);
        break;
      }
      status(`Bild ${i + 1} von ${files.length} wird vorbereitet …`);
      let id = '';
      try {
        const blob = await prepareEmote(f);
        const data = await toDataUrl(blob);
        id = emoteId(name, new Set([...S.group.map((e) => e.id), ...S.pending]));
        S.pending.add(id);
        const v = Date.now();
        n += 1;
        await api.b.patch('emoteSet', { [`img/${id}`]: data, [`meta/${id}`]: { name, gruppe, n, v, s: blob.size } });
        cachePut(`${id}@${v}`, blob); // dann muss dieses Gerät es nicht nochmal laden
        added += 1;
        if (entry.name) named += 1;
      } catch (err) {
        errors.push(`${f.name || 'Bild'}: ${err && err.message ? err.message : 'Das hat nicht geklappt.'}`);
      } finally {
        S.pending.delete(id);
      }
    }
    const done = !added
      ? ''
      : named === added
        ? `${added === 1 ? '1 Emote' : `${added} Emotes`} hinzugefügt.`
        : `${added === 1 ? '1 Emote hinzugefügt. Gib ihm' : `${added} Emotes hinzugefügt. Gib ihnen`} unten einen Namen und eine Gruppe.`;
    const dup = skipped ? `${skipped === 1 ? '1 Emote gab es schon' : `${skipped} Emotes gab es schon`}, ${skipped === 1 ? 'es wurde' : 'sie wurden'} übersprungen.` : '';
    status([done, dup, ...errors].filter(Boolean).join(' ') || 'Nichts hinzugefügt.');
  }

  /** Emote-Paket (JSON-Datei mit Namen, Gruppen und Bildern) auf einmal übernehmen. */
  async function addPack(file) {
    status('Paket wird gelesen …');
    try {
      const list = readPack(await file.text());
      if (!list.length) throw new Error('In dem Paket sind keine Emotes.');
      const entries = await Promise.all(
        list.map(async (e) => {
          const blob = await (await fetch(e.bild)).blob();
          return { file: new File([blob], e.name, { type: blob.type }), name: e.name, gruppe: e.gruppe };
        })
      );
      await addFiles(entries);
    } catch (err) {
      status(err && err.message ? err.message : 'Das Paket konnte nicht gelesen werden.');
    }
  }

  async function addLink(url) {
    status('Bild wird geholt …');
    try {
      const blob = await blobFromLink(url);
      const name = url.startsWith('data:') ? 'Emote' : decodeURIComponent(url.split(/[?#]/)[0].split('/').pop() || 'Emote').slice(0, 80);
      await addFiles([new File([blob], name, { type: blob.type })]);
    } catch {
      status('Diese Seite lässt das nicht zu. Speichere das Bild (Rechtsklick → „Bild speichern unter …“) und wähle es dann mit „Bilder hinzufügen“.');
    }
  }

  const onTop = () => S.manager && document.getElementById('layer').lastElementChild === S.manager.el;
  const imageFiles = (dt) => [...((dt && dt.files) || [])].filter((f) => /^image\//.test(f.type));
  function linkFrom(dt) {
    if (!dt) return '';
    const html = /<img[^>]+src\s*=\s*["']([^"']+)["']/i.exec(dt.getData('text/html') || '');
    const text = (html ? html[1].replace(/&amp;/g, '&') : dt.getData('text/uri-list') || dt.getData('text/plain') || '').trim().split('\n')[0];
    return /^(https:\/\/\S+|data:image\/[a-z+.-]+;base64,\S+)$/i.test(text) ? text : '';
  }
  function onManagerPaste(e) {
    if (!onTop()) return;
    const t = e.target;
    const files = imageFiles(e.clipboardData);
    const typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA');
    const link = !files.length && !typing ? linkFrom(e.clipboardData) : '';
    if (!files.length && !link) return;
    e.preventDefault();
    e.stopPropagation(); // nicht auch noch woanders einfügen (z. B. Zettel bei „Wer bin ich“)
    if (files.length) addFiles(files);
    else addLink(link);
  }
  function onManagerDragOver(e) {
    if (!onTop() || !e.dataTransfer) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'copy';
  }
  function onManagerDrop(e) {
    if (!onTop() || !e.dataTransfer) return;
    e.preventDefault();
    e.stopPropagation();
    const files = imageFiles(e.dataTransfer);
    const link = files.length ? '' : linkFrom(e.dataTransfer);
    if (files.length) addFiles(files);
    else if (link) addLink(link);
  }

  async function removeEmote(id) {
    const e = S.group.find((x) => x.id === id);
    if (!e) return;
    const ok = await confirmDialog({ title: `„${e.name}“ löschen?`, text: 'Das Emote verschwindet für alle in der Gruppe.', ok: 'Löschen', danger: true });
    if (!ok) return;
    try {
      await api.b.patch('emoteSet', { [`meta/${id}`]: null, [`img/${id}`]: null });
    } catch (err) {
      console.warn(err);
      toast('Das hat nicht geklappt. Prüf deine Verbindung.');
    }
  }

  async function moveEmote(id, d) {
    const order = S.group.map((e) => e.id);
    const i = order.indexOf(id);
    const j = i + d;
    if (i < 0 || j < 0 || j >= order.length) return;
    [order[i], order[j]] = [order[j], order[i]];
    const patch = {};
    order.forEach((x, k) => {
      const e = S.group.find((y) => y.id === x);
      if (e.n !== k + 1) patch[`${x}/n`] = k + 1;
    });
    await api.b.patch('emoteSet/meta', patch).catch(() => toast('Das hat nicht geklappt. Prüf deine Verbindung.'));
  }

  function onManagerChange(e) {
    const t = e.target;
    const id = t.dataset.emName || t.dataset.emGroup;
    const entry = id && S.group.find((x) => x.id === id);
    if (!entry) return;
    const value = t.value.replace(/\s+/g, ' ').trim();
    if (t.dataset.emName) {
      if (!value) {
        t.value = entry.name;
        return toast('Der Name darf nicht leer sein.');
      }
      if (value !== entry.name) api.b.patch(`emoteSet/meta/${id}`, { name: value.slice(0, 40) }).catch(() => toast('Der Name konnte nicht gespeichert werden.'));
    } else if (value !== entry.gruppe) {
      api.b.patch(`emoteSet/meta/${id}`, { gruppe: value.slice(0, 30) }).catch(() => toast('Die Gruppe konnte nicht gespeichert werden.'));
    }
  }

  function openManager() {
    if (!isOwner() || S.manager) return;
    const sheet = openSheet({
      title: 'Emotes verwalten',
      wide: true,
      body: `<div class="stack">
        <p class="hint">Die Emotes liegen in eurer Datenbank – sehen und schicken kann sie nur, wer in der Gruppe ist. Am besten quadratisch mit durchsichtigem Hintergrund. Standbilder verkleinert die App selbst, bewegte Bilder (GIF, WebP) dürfen höchstens ${Math.round(LIMITS.bytes / 1024)} KB groß sein.</p>
        <div class="row-wrap"><button class="btn primary" type="button" data-sa="em-add">${ICON.plus} Bilder hinzufügen</button>
          <button class="btn secondary" type="button" data-sa="em-pack">Emote-Paket importieren</button></div>
        <p class="muted small">Oder ein kopiertes Bild hier mit Strg+V einfügen bzw. ins Fenster ziehen.</p>
        <input type="file" hidden data-em-files accept="image/*" multiple>
        <input type="file" hidden data-em-pack accept=".json,application/json">
        <p class="hint em-status" data-em-status aria-live="polite"></p>
        <div data-em-list><p class="muted">Lädt …</p></div></div>`,
      onAction(action, btn) {
        if (action === 'em-add') sheet.el.querySelector('[data-em-files]').click();
        if (action === 'em-pack') sheet.el.querySelector('[data-em-pack]').click();
        if (action === 'em-del') removeEmote(btn.dataset.id);
        if (action === 'em-move') moveEmote(btn.dataset.id, Number(btn.dataset.d));
      },
      onClose() {
        S.manager = null;
        document.removeEventListener('paste', onManagerPaste, true);
        document.removeEventListener('dragover', onManagerDragOver, true);
        document.removeEventListener('drop', onManagerDrop, true);
      },
    });
    S.manager = sheet;
    sheet.el.querySelector('[data-em-pack]').addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      e.target.value = '';
      if (file) addPack(file);
    });
    sheet.el.querySelector('[data-em-files]').addEventListener('change', (e) => {
      const files = [...(e.target.files || [])];
      e.target.value = '';
      addFiles(files);
    });
    sheet.el.addEventListener('change', onManagerChange);
    document.addEventListener('paste', onManagerPaste, true);
    document.addEventListener('dragover', onManagerDragOver, true);
    document.addEventListener('drop', onManagerDrop, true);
    watchMeta();
    renderManager();
    loadImages();
  }

  // ---------- Abgleich nach jedem Zeichnen ----------

  function sync() {
    watchMeta();
    const id = api.b && api.room && Date.now() >= S.retryAt ? api.roomId : null;
    if (id !== S.roomId) {
      if (S.unwatch) S.unwatch();
      S.unwatch = null;
      closePanel();
      clearFlies();
      S.roomId = id;
      S.seen = {};
      if (id) {
        S.since = api.b.now() - 1000; // was vor dem Betreten geschickt wurde, nicht mehr zeigen
        S.unwatch = api.b.watch(`reactions/${id}`, onValue, (err) => {
          console.warn('Emotes nicht lesbar', err);
          S.retryAt = Date.now() + 30000;
          S.unwatch = null;
          S.roomId = null;
          api.render();
        });
        loadImages();
      }
    }
    const visible = !!id && catalog.length > 0;
    if (!visible && S.panel) closePanel();
    const off = isOff();
    if (off && S.flies.size) clearFlies();
    document.querySelectorAll('.topbar .emote-btn').forEach((b) => {
      b.hidden = !visible;
      b.classList.toggle('off', off);
      b.setAttribute('aria-expanded', String(!!S.panel));
    });
    if (S.panel) updatePanel();
  }

  rebuild();
  return { buttonHTML, sync, toggle, openManager };
}

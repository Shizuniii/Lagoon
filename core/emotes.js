// core/emotes.js – Emotes (Sticker) im Raum: schicken, bei allen kurz einblenden, Spam bremsen.
//
// Daten: /reactions/<raum>/<uid> = { e: <id>, at: <Serverzeit> } – pro Person nur das letzte Emote.
// Die Regeln lassen höchstens alle 2 Sekunden eins zu; die App bremst zusätzlich (siehe LIMITS).
// Der Host (bei „Wer bin ich“ der Admin) kann Emotes für den Raum ausschalten (rooms/<raum>/emotesOff),
// jede Person kann sie nur bei sich ausblenden.

import { EMOTES } from '../emotes/liste.js';
import { ICON, esc, store, toast } from './ui.js';

export const ID_RE = /^[a-z0-9-]{1,32}$/;
export const LIMITS = {
  cooldown: 3000, // nach jedem Emote kurz warten
  burst: 5, // höchstens so viele …
  burstMs: 30000, // … in dieser Zeit
  fresh: 5000, // ältere Emotes (z. B. nach dem Beitreten) werden nicht mehr gezeigt
  shown: 8, // höchstens so viele gleichzeitig auf dem Bildschirm
  life: 3200, // so lange bleibt eins sichtbar
};

// Platzhalter nur im Testmodus (?dev), solange es noch keine echten Emotes gibt
const DEV_EMOTES = [
  { id: 'test-gg', name: 'GG', text: 'GG', gruppe: 'Test' },
  { id: 'test-lol', name: 'LOL', text: 'LOL', gruppe: 'Test' },
  { id: 'test-hype', name: 'Hype', text: 'HYPE', gruppe: 'Test' },
  { id: 'test-f', name: 'F', text: 'F', gruppe: 'Noch ein Test' },
  { id: 'test-wow', name: 'Wow', text: 'WOW', gruppe: 'Noch ein Test' },
];

/** Liste bereinigen: gültige id, Bilddatei (oder im Test ein Text), jede id nur einmal. */
export function cleanCatalog(list) {
  const seen = new Set();
  const out = [];
  (Array.isArray(list) ? list : []).forEach((e) => {
    if (!e || typeof e !== 'object' || !ID_RE.test(String(e.id)) || seen.has(e.id)) return;
    const datei = typeof e.datei === 'string' && /^[\w.-]+\.(webp|png|gif|jpe?g|avif)$/i.test(e.datei) ? e.datei : '';
    const text = typeof e.text === 'string' ? e.text.slice(0, 8) : '';
    if (!datei && !text) return;
    seen.add(e.id);
    out.push({ id: e.id, name: String(e.name || e.id).slice(0, 40), datei, text, gruppe: String(e.gruppe || '').slice(0, 30) });
  });
  return out;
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

/** Sticker-Darstellung (Bild mit weißem Rand oder Platzhalter-Text). */
function stickerHTML(em) {
  return em.datei
    ? `<img src="emotes/${esc(em.datei)}" alt="" draggable="false" decoding="async">`
    : `<span class="emote-text">${esc(em.text)}</span>`;
}

/**
 * Emotes für die App. api: Schnittstelle der Plattform (Raum, Backend, Namen, Farben).
 * Gibt zurück: buttonHTML() für die Kopfzeile, sync() nach jedem Zeichnen, toggle() für den Knopf.
 */
export function createEmotes(api, { dev = false } = {}) {
  const catalog = cleanCatalog(EMOTES.length ? EMOTES : dev ? DEV_EMOTES : []);
  const byId = new Map(catalog.map((e) => [e.id, e]));
  const S = { roomId: null, unwatch: null, seen: {}, since: 0, sent: [], panel: null, panelKey: '', layer: null, flies: new Map(), tick: null, retryAt: 0 };
  const hiddenHere = () => store.get('emotesHidden', false) === true;
  const room = () => (S.roomId ? api.room : null);
  const isOff = () => !!(room() && room().emotesOff === true);
  const isBoss = () => {
    const r = room();
    return !!r && (r.admin ? r.admin === api.uid : r.host === api.uid);
  };
  const bossName = () => {
    const r = room();
    return r ? api.memberName(r.admin || r.host) : 'Der Host';
  };

  function buttonHTML() {
    if (!catalog.length) return '';
    return `<button class="icon-btn emote-btn" type="button" data-action="emotes" aria-label="Emote schicken" aria-haspopup="dialog" aria-expanded="false" hidden>${ICON.emote}</button>`;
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
      // erst zeigen, wenn das Bild da ist (sonst fliegt ein leerer Rahmen)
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
    return `<div class="emote-head"><strong>Emotes</strong><span class="emote-wait" data-ewait aria-live="polite"></span></div>
      ${off ? `<p class="hint">${esc(bossName())} hat Emotes in diesem Raum ausgeschaltet.</p>` : ''}
      ${hiddenHere() && !off ? '<p class="hint">Du hast Emotes ausgeblendet – die anderen sehen deine trotzdem.</p>' : ''}
      <div class="emote-groups">${groups
        .map(
          (g) => `${groups.length > 1 && g.name ? `<p class="emote-group">${esc(g.name)}</p>` : ''}<div class="emote-grid">${g.items
            .map((em) => `<button type="button" class="emote-pick" data-emote="${esc(em.id)}" title="${esc(em.name)}" aria-label="${esc(em.name)}"${off ? ' disabled' : ''}>${stickerHTML(em)}</button>`)
            .join('')}</div>`
        )
        .join('')}</div>
      <div class="emote-opts">
        <label class="check-row"><input type="checkbox" data-eo="hide" ${hiddenHere() ? 'checked' : ''}> Bei mir ausblenden</label>
        ${isBoss() ? `<button type="button" class="btn small ghost" data-eo="off">${off ? 'Für alle einschalten' : 'Für alle ausschalten'}</button>` : ''}
      </div>`;
  }

  function updatePanel() {
    const p = S.panel;
    if (!p) return;
    const key = `${isOff()}|${isBoss()}|${hiddenHere()}`;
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

  /** Unter den Knopf in der Kopfzeile, rechts bündig. */
  function place() {
    const b = document.querySelector('.topbar .emote-btn:not([hidden])');
    if (!S.panel || !b) return;
    const r = b.getBoundingClientRect();
    S.panel.style.setProperty('--top', `${Math.max(8, Math.round(r.bottom + 6))}px`);
    S.panel.style.setProperty('--right', `${Math.max(8, Math.round(document.documentElement.clientWidth - r.right - 50))}px`);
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

  // ---------- Abgleich nach jedem Zeichnen ----------

  function sync() {
    if (!catalog.length) return;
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
          // z. B. Regeln noch nicht eingespielt: nicht ständig neu versuchen
          console.warn('Emotes nicht lesbar', err);
          S.retryAt = Date.now() + 30000;
          S.unwatch = null;
          S.roomId = null;
          api.render();
        });
      }
    }
    const off = isOff();
    if (off && S.flies.size) clearFlies();
    document.querySelectorAll('.topbar .emote-btn').forEach((b) => {
      b.hidden = !id;
      b.classList.toggle('off', off);
      b.setAttribute('aria-expanded', String(!!S.panel));
    });
    if (S.panel) updatePanel();
  }

  return { buttonHTML, sync, toggle, get size() {
    return catalog.length;
  } };
}

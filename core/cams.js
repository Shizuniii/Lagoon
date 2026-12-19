// core/cams.js – Kameras im Raum.
//
// Wer möchte, schaltet seine Kamera ein; das Bild geht direkt von Gerät zu Gerät (WebRTC) an alle
// anderen im Raum. Die Datenbank vermittelt nur den Verbindungsaufbau:
//   rtc/<raum>/cams/<uid>        – wer gerade seine Kamera an hat
//   rtc/<raum>/sig/<an>/<nr>     – Briefkasten für Angebot und Antwort (Empfänger löscht nach dem Lesen)
// Nur Bild, kein Ton – gesprochen wird im Discord.
//
// Pro Paar baut immer dieselbe Seite auf (die kleinere uid), mit einer Video-Spur in beide Richtungen.
// Ein- und Ausschalten tauscht nur die Spur aus (replaceTrack) – ohne neue Verhandlung.
//
// Die Bilder hängen in Platzhaltern <span data-cam="uid"> der Spielerliste. Weil Listen beim
// Neuzeichnen ersetzt werden, setzt mountCams() die <video>-Elemente danach wieder ein.

import { ICON, esc } from './ui.js';

const ICE = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }];
const GATHER_MS = 3000; // so lange auf Verbindungswege warten, dann mit dem Gefundenen weiter
const ANSWER_MS = 12000; // keine Antwort auf das Angebot: neu versuchen
const RECOVER_MS = 6000; // Verbindung kurz weg: so lange warten, dann neu aufbauen
const MAX_BITRATE = 300000;
const VIDEO = { width: { ideal: 320 }, height: { ideal: 240 }, frameRate: { ideal: 15, max: 20 } };

const S = {
  b: null, // Backend
  me: null,
  room: null, // aktueller Raum
  people: [], // wer zum Raum gehört und online ist (ohne mich)
  cams: {}, // rtc/<raum>/cams
  local: null, // eigenes Kamerabild
  starting: false,
  error: null,
  peers: new Map(), // uid → Peer
  els: new Map(), // uid → <video>
  seen: new Set(), // verarbeitete Briefe
  unsubs: [],
  listeners: new Set(),
  ice: ICE,
};

// ---------- Außen ----------

/** Backend und eigene uid bekannt machen; turn: zusätzliche TURN-Server aus config.js (optional). */
export function configureCams({ backend, me, turn = null }) {
  S.b = backend;
  S.me = me;
  S.ice = turn ? [...ICE, ...(Array.isArray(turn) ? turn : [turn])] : ICE;
}

/** Bei jeder Änderung (Bild da, Verbindung weg …) – die App zeichnet dann neu. */
export function onCamsChange(fn) {
  S.listeners.add(fn);
  return () => S.listeners.delete(fn);
}

const changed = () => S.listeners.forEach((fn) => fn());

/** Hat diese Person ihre Kamera an (laut Datenbank, bei mir: laut Gerät)? */
export function camOn(uid) {
  if (!S.room) return false;
  if (uid === S.me) return !!S.local;
  return !!S.cams[uid] && S.people.includes(uid);
}

export const camActive = () => !!S.local;
export const camBusy = () => S.starting;

/** Platzhalter für das Bild einer Person – leer, wenn sie keine Kamera an hat. */
export function camSlot(uid) {
  return camOn(uid) ? `<span class="cam" data-cam="${esc(uid)}"></span>` : '';
}

/**
 * Raum abgleichen (nach jedem Zeichnen). room: Raum-ID oder null; people: alle im Raum, die online sind.
 * Verlässt man den Raum, geht die eigene Kamera aus und alle Verbindungen zu.
 */
export function syncCams(room, people) {
  if (!S.b || !S.me) return;
  if (room !== S.room) {
    leave();
    if (room) enter(room);
  }
  if (!S.room) return;
  const others = [...new Set(people)].filter((u) => u && u !== S.me).sort();
  if (others.join() !== S.people.join()) {
    S.people = others;
    reconcile();
  }
}

/** Eigene Kamera an oder aus. → true, wenn sie danach an ist. */
export async function toggleCam() {
  if (!S.room || S.starting) return !!S.local;
  if (S.local) {
    stopLocal();
    return false;
  }
  S.starting = true;
  S.error = null;
  changed();
  try {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw Object.assign(new Error('nicht unterstützt'), { name: 'NotSupportedError' });
    const stream = await navigator.mediaDevices.getUserMedia({ video: VIDEO, audio: false });
    if (!S.room) {
      stream.getTracks().forEach((t) => t.stop());
      return false;
    }
    try {
      await S.b.rtcSetCam(S.room, true);
    } catch (err) {
      // Ohne Eintrag sieht niemand das Bild – meist fehlen die neuen Firebase-Regeln.
      stream.getTracks().forEach((t) => t.stop());
      throw Object.assign(err, { name: 'RulesError' });
    }
    S.local = stream;
    const track = stream.getVideoTracks()[0];
    if (track) track.addEventListener('ended', () => S.local === stream && stopLocal());
    element(S.me).srcObject = stream;
    S.peers.forEach((p) => p.setTrack(track || null));
    reconcile();
    return true;
  } catch (err) {
    const name = err && err.name;
    S.error = name === 'NotAllowedError' ? 'denied' : name === 'NotFoundError' ? 'none' : name === 'RulesError' ? 'rules' : 'other';
    throw err;
  } finally {
    S.starting = false;
    changed();
  }
}

/** Was mit der eigenen Kamera zuletzt schiefging: 'denied' | 'none' | 'rules' | 'other' | null */
export const camError = () => S.error;

/** Video-Elemente in die Platzhalter setzen (nach jedem Zeichnen). */
export function mountCams(root = document) {
  const done = new Set();
  root.querySelectorAll('[data-cam]').forEach((slot) => {
    const uid = slot.dataset.cam;
    if (done.has(uid)) return;
    done.add(uid);
    const state = camState(uid);
    if (slot.dataset.state !== state) slot.dataset.state = state;
    const v = element(uid);
    if (v.parentNode !== slot) slot.append(v);
    if (v.srcObject && v.paused) v.play().catch(() => {});
  });
}

/** 'live' | 'wait' | 'fail' */
export function camState(uid) {
  if (uid === S.me) return S.local ? 'live' : 'wait';
  const p = S.peers.get(uid);
  if (!p) return 'wait';
  if (p.failed) return 'fail';
  return p.live ? 'live' : 'wait';
}

/** Knopf in der Kopfzeile (nur sichtbar in Räumen mit Kamera-Platz). */
export function camWidgetHTML() {
  return `<button class="icon-btn cam-btn" type="button" data-action="cam-toggle" data-camw hidden aria-pressed="false" aria-label="Kamera einschalten" title="Kamera einschalten">${ICON.camera}</button>`;
}

export function syncCamWidget(show) {
  document.querySelectorAll('[data-camw]').forEach((btn) => {
    const on = !!S.local;
    btn.hidden = !show;
    btn.classList.toggle('on', on);
    btn.classList.toggle('busy', S.starting);
    btn.setAttribute('aria-pressed', String(on));
    const label = S.starting ? 'Kamera startet …' : on ? 'Kamera ausschalten' : 'Kamera einschalten';
    if (btn.getAttribute('aria-label') !== label) {
      btn.setAttribute('aria-label', label);
      btn.title = label;
    }
  });
}

/** Für Tests */
export function camsDebug() {
  return {
    room: S.room,
    local: !!S.local,
    cams: Object.keys(S.cams),
    people: S.people.slice(),
    peers: [...S.peers.values()].map((p) => ({ uid: p.uid, sid: p.sid, state: p.pc ? p.pc.connectionState : 'none', live: p.live, failed: p.failed })),
  };
}

// ---------- Eine Verbindung ----------

const newSid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const msgKey = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

function waitGathered(pc) {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(t);
      pc.removeEventListener('icegatheringstatechange', check);
      resolve();
    };
    const check = () => pc.iceGatheringState === 'complete' && done();
    const t = setTimeout(done, GATHER_MS);
    pc.addEventListener('icegatheringstatechange', check);
  });
}

class Peer {
  constructor(uid) {
    this.uid = uid;
    this.caller = S.me < uid;
    this.pc = null;
    this.sid = null;
    this.sender = null;
    this.live = false;
    this.failed = false;
    this.tries = 0;
    this.timer = null;
    this.closed = false;
    this.offered = 0; // wann zuletzt ein Angebot kam
    this.key = '';
  }

  /** Neue Verbindung (eigenes Bild hinein, falls an) */
  open(sid) {
    this.drop();
    this.sid = sid;
    this.live = false;
    const pc = new RTCPeerConnection({ iceServers: S.ice });
    this.pc = pc;
    pc.ontrack = (e) => {
      const stream = e.streams[0] || new MediaStream([e.track]);
      const v = element(this.uid);
      if (v.srcObject !== stream) v.srcObject = stream;
      v.play().catch(() => {});
      e.track.onunmute = () => this.mark();
      e.track.onmute = () => this.mark();
      this.mark();
    };
    pc.onconnectionstatechange = () => {
      if (pc !== this.pc) return;
      const st = pc.connectionState;
      clearTimeout(this.timer);
      if (st === 'connected') {
        this.failed = false;
        this.tries = 0;
        this.limit();
      } else if (st === 'failed') this.retry(1500);
      else if (st === 'disconnected') this.retry(RECOVER_MS);
      this.mark();
    };
    return pc;
  }

  /** Läuft das Bild? Nur bei einer Änderung neu zeichnen lassen. */
  mark() {
    const r = this.pc && this.pc.getReceivers()[0];
    const track = r && r.track;
    const live = !!(this.pc && this.pc.connectionState === 'connected' && track && track.readyState === 'live' && !track.muted);
    const key = `${live}|${this.failed}`;
    if (key === this.key) return;
    this.key = key;
    this.live = live;
    changed();
  }

  /** Aufbauende Seite: Angebot schicken */
  async call() {
    if (this.closed || !this.caller) return;
    const sid = newSid();
    const pc = this.open(sid);
    const tr = pc.addTransceiver('video', { direction: 'sendrecv' });
    this.sender = tr.sender;
    await this.sender.replaceTrack(localTrack());
    await pc.setLocalDescription(await pc.createOffer());
    await waitGathered(pc);
    if (pc !== this.pc || this.closed) return;
    await send(this.uid, { t: 'offer', sid, d: pc.localDescription.sdp });
    this.retry(ANSWER_MS); // kommt keine Antwort, noch einmal
  }

  /** Antwortende Seite */
  async answer(sid, sdp) {
    if (this.closed || this.caller || !sdp) return;
    const pc = this.open(sid);
    await pc.setRemoteDescription({ type: 'offer', sdp });
    const tr = pc.getTransceivers().find((t) => t.receiver.track.kind === 'video') || pc.getTransceivers()[0];
    if (!tr) return;
    tr.direction = 'sendrecv';
    this.sender = tr.sender;
    await this.sender.replaceTrack(localTrack());
    await pc.setLocalDescription(await pc.createAnswer());
    await waitGathered(pc);
    if (pc !== this.pc || this.closed) return;
    await send(this.uid, { t: 'answer', sid, d: pc.localDescription.sdp });
  }

  /** Antwort auf das eigene Angebot */
  async accept(sid, sdp) {
    if (!this.pc || sid !== this.sid || this.pc.signalingState !== 'have-local-offer' || !sdp) return;
    clearTimeout(this.timer);
    await this.pc.setRemoteDescription({ type: 'answer', sdp });
  }

  setTrack(track) {
    if (this.sender) this.sender.replaceTrack(track).catch(() => {});
  }

  /** Höchstens ~300 kbit/s pro Empfänger – reicht für das kleine Bild. */
  limit() {
    if (!this.sender || !this.sender.getParameters) return;
    try {
      const prm = this.sender.getParameters();
      if (!prm.encodings || !prm.encodings.length) prm.encodings = [{}];
      prm.encodings[0].maxBitrate = MAX_BITRATE;
      this.sender.setParameters(prm).catch(() => {});
    } catch {
      /* ältere Browser: ohne Grenze */
    }
  }

  /** Neu aufbauen (nur die aufbauende Seite; die andere wartet auf ein neues Angebot). */
  retry(ms) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      if (this.closed || (this.pc && this.pc.connectionState === 'connected')) return;
      this.tries++;
      if (this.tries >= 3) this.failed = true;
      this.mark();
      if (this.caller) this.call().catch((err) => console.warn('Kamera-Verbindung', err));
    }, ms * Math.min(4, 1 + this.tries));
  }

  drop() {
    clearTimeout(this.timer);
    if (this.pc) {
      this.pc.ontrack = null;
      this.pc.onconnectionstatechange = null;
      this.pc.close();
    }
    this.pc = null;
    this.sender = null;
  }

  close() {
    this.closed = true;
    this.drop();
    const v = S.els.get(this.uid);
    if (v) v.srcObject = null;
    S.els.delete(this.uid);
  }
}

// ---------- Raum betreten / verlassen ----------

function enter(room) {
  S.room = room;
  S.cams = {};
  S.people = [];
  S.seen.clear();
  S.unsubs.push(
    S.b.watch(
      `rtc/${room}/cams`,
      (v) => {
        S.cams = v && typeof v === 'object' ? v : {};
        reconcile();
        changed();
      },
      (err) => console.warn('Kameras: keine Leserechte (neue Firebase-Regeln?)', err)
    )
  );
  S.unsubs.push(S.b.watch(`rtc/${room}/sig/${S.me}`, (v) => inbox(room, v), () => {}));
  S.b.rtcInboxCleanup(room).catch(() => {});
}

function leave() {
  if (!S.room) return;
  const room = S.room;
  S.unsubs.splice(0).forEach((off) => off());
  S.peers.forEach((p) => p.close());
  S.peers.clear();
  if (S.local) {
    S.local.getTracks().forEach((t) => t.stop());
    S.local = null;
    S.b.rtcSetCam(room, false).catch(() => {});
  }
  S.els.forEach((v) => (v.srcObject = null));
  S.els.clear();
  S.room = null;
  S.cams = {};
  S.people = [];
  changed();
}

function stopLocal() {
  if (!S.local) return;
  S.local.getTracks().forEach((t) => t.stop());
  S.local = null;
  const v = S.els.get(S.me);
  if (v) v.srcObject = null;
  S.peers.forEach((p) => p.setTrack(null));
  if (S.room) S.b.rtcSetCam(S.room, false).catch(() => {});
  reconcile();
  changed();
}

/**
 * Verbindung zu wem? Zu allen im Raum, solange einer von beiden die Kamera an hat. Ein frisches
 * Angebot zählt auch: Es kann ankommen, bevor man vom Einschalten der anderen Kamera erfahren hat.
 */
function needed(uid) {
  if (!S.people.includes(uid)) return false;
  const p = S.peers.get(uid);
  return !!S.local || !!S.cams[uid] || !!(p && Date.now() - p.offered < 15000);
}

function reconcile() {
  if (!S.room) return;
  S.peers.forEach((p, uid) => {
    if (!needed(uid)) {
      p.close();
      S.peers.delete(uid);
    }
  });
  S.people.forEach((uid) => {
    if (!needed(uid) || S.peers.has(uid)) return;
    const p = new Peer(uid);
    S.peers.set(uid, p);
    if (p.caller) p.call();
  });
}

// ---------- Briefkasten ----------

function inbox(room, box) {
  if (room !== S.room || !box) return;
  Object.keys(box)
    .sort()
    .forEach((key) => {
      if (S.seen.has(key)) return;
      S.seen.add(key);
      const m = box[key];
      S.b.rtcDrop(room, key).catch(() => {});
      if (!m || typeof m !== 'object' || !m.from || m.from === S.me) return;
      handle(m).catch((err) => console.warn('Kamera-Verbindung', err));
    });
}

async function handle(m) {
  if (!S.people.includes(m.from)) return;
  let p = S.peers.get(m.from);
  if (m.t === 'offer') {
    if (!p) {
      p = new Peer(m.from);
      S.peers.set(m.from, p);
    }
    p.offered = Date.now();
    await p.answer(m.sid, m.d);
  } else if (m.t === 'answer' && p) {
    await p.accept(m.sid, m.d);
  }
}

const localTrack = () => (S.local && S.local.getVideoTracks()[0]) || null;

function send(to, msg) {
  if (!S.room) return Promise.resolve();
  return S.b.rtcSend(S.room, to, msgKey(), msg).catch((err) => console.warn('Kamera: Nachricht nicht gesendet', err));
}

/** Ein <video> pro Person, das beim Neuzeichnen nur umgehängt wird. */
function element(uid) {
  let v = S.els.get(uid);
  if (!v) {
    v = document.createElement('video');
    v.autoplay = true;
    v.muted = true;
    v.playsInline = true;
    v.setAttribute('playsinline', '');
    v.className = uid === S.me ? 'cam-video self' : 'cam-video';
    S.els.set(uid, v);
  }
  return v;
}

// Test-Ersatz für vendor/firebase.js: gleiche Funktionsnamen wie das echte Firebase-SDK,
// redet aber per WebSocket mit dem lokalen Test-Server (mock-server.cjs), der die
// echten database.rules.json prüft.

const WS_URL = (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws';
const clone = (v) => (v === undefined ? null : JSON.parse(JSON.stringify(v)));
// Simuliertes langsames Internet (Millisekunden pro Richtung), nur für Tests
const LAT = Number(localStorage.getItem('fake-latency') || 0);

let auth = null;
let socket = null;
let connected = false;
let nextId = 1;
const pending = new Map();
const listeners = new Map(); // path -> Set<{cb, err}>
const cache = new Map(); // path -> value
const connListeners = new Set();
const disconnectOps = [];
let openPromise = null;
let openResolve = null;

function permissionError(path) {
  const e = new Error(`PERMISSION_DENIED: Permission denied (${path})`);
  e.code = 'PERMISSION_DENIED';
  return e;
}

function snap(path, value) {
  const key = path ? path.split('/').pop() : null;
  const v = clone(value);
  return { key, val: () => clone(v), exists: () => v !== null };
}

function norm(path) {
  return String(path || '').split('/').filter(Boolean).join('/');
}

function connect() {
  if (socket) return openPromise;
  openPromise = new Promise((resolve) => {
    openResolve = resolve;
  });
  socket = new WebSocket(WS_URL);
  socket.onopen = () => {
    rawSend({ id: nextId++, op: 'auth', uid: auth && auth.currentUser ? auth.currentUser.uid : null });
    connected = true;
    connListeners.forEach((cb) => cb(true));
    for (const path of listeners.keys()) rawSend({ id: nextId++, op: 'listen', path });
    for (const d of disconnectOps) rawSend({ id: nextId++, op: 'onDisconnect', ...d });
    openResolve();
  };
  socket.onmessage = (ev) => (LAT ? setTimeout(() => onMessage(ev), LAT) : onMessage(ev));
  const onMessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.op === 'value') {
      cache.set(msg.path, msg.value);
      const set = listeners.get(msg.path);
      if (set) set.forEach((l) => l.cb(snap(msg.path, msg.value)));
      return;
    }
    if (msg.op === 'cancel') {
      const set = listeners.get(msg.path);
      listeners.delete(msg.path);
      cache.delete(msg.path);
      if (set) set.forEach((l) => l.err && l.err(permissionError(msg.path)));
      return;
    }
    const p = pending.get(msg.id);
    if (!p) return;
    pending.delete(msg.id);
    if (msg.error) p.reject(msg.error === 'permission_denied' ? permissionError(msg.path || '') : new Error(msg.error));
    else p.resolve(msg);
  };
  socket.onclose = () => {
    connected = false;
    socket = null;
    connListeners.forEach((cb) => cb(false));
    setTimeout(connect, 400);
  };
  return openPromise;
}

function rawSend(msg) {
  const s = socket;
  const data = JSON.stringify(msg);
  if (LAT) setTimeout(() => s && s.readyState === 1 && s.send(data), LAT);
  else s.send(data);
}

async function send(msg) {
  await connect();
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    rawSend({ ...msg, id });
  });
}

function cachedValue(path) {
  if (cache.has(path)) return { hit: true, value: clone(cache.get(path)) };
  for (const [p, v] of cache) {
    if (p === '' || path.startsWith(p + '/')) {
      let cur = v;
      for (const part of path.slice(p ? p.length + 1 : 0).split('/')) cur = cur && typeof cur === 'object' ? cur[part] : null;
      return { hit: true, value: clone(cur === undefined ? null : cur) };
    }
  }
  return { hit: false, value: null };
}

// ---------- firebase/app ----------
export function initializeApp(config) {
  return { config };
}

// ---------- firebase/auth ----------
export const indexedDBLocalPersistence = 'idb';
export const browserLocalPersistence = 'local';

export function initializeAuth() {
  auth = {
    currentUser: null,
    async authStateReady() {
      const uid = localStorage.getItem('fake-auth-uid');
      if (uid) this.currentUser = { uid, isAnonymous: true };
    },
  };
  return auth;
}

export async function signInAnonymously(a) {
  let uid = localStorage.getItem('fake-auth-uid');
  if (!uid) {
    uid = 'u' + Math.random().toString(36).slice(2, 12);
    localStorage.setItem('fake-auth-uid', uid);
  }
  a.currentUser = { uid, isAnonymous: true };
  if (socket && connected) rawSend({ id: nextId++, op: 'auth', uid });
  return { user: a.currentUser };
}

export function onAuthStateChanged(a, cb) {
  cb(a.currentUser);
  return () => {};
}

// ---------- firebase/database ----------
export function getDatabase(app) {
  return { app };
}

export function ref(db, path = '') {
  const p = norm(path);
  return { db, path: p, key: p ? p.split('/').pop() : null };
}

export function child(parent, path) {
  return ref(parent.db, parent.path + '/' + path);
}

export function serverTimestamp() {
  return { '.sv': 'timestamp' };
}

export function onValue(r, cb, err) {
  if (r.path === '.info/connected') {
    const wrapped = (on) => cb(snap('connected', on));
    connListeners.add(wrapped);
    wrapped(connected);
    connect();
    return () => connListeners.delete(wrapped);
  }
  if (r.path === '.info/serverTimeOffset') {
    cb(snap('serverTimeOffset', 0));
    return () => {};
  }
  const entry = { cb, err };
  let set = listeners.get(r.path);
  const first = !set;
  if (!set) {
    set = new Set();
    listeners.set(r.path, set);
  }
  set.add(entry);
  if (!first && cache.has(r.path)) cb(snap(r.path, cache.get(r.path)));
  if (first) {
    connect().then(() => {
      if (listeners.get(r.path) === set) rawSend({ id: nextId++, op: 'listen', path: r.path });
    });
  }
  return () => {
    const s = listeners.get(r.path);
    if (!s) return;
    s.delete(entry);
    if (s.size === 0) {
      listeners.delete(r.path);
      cache.delete(r.path);
      if (socket && connected) rawSend({ id: nextId++, op: 'unlisten', path: r.path });
    }
  };
}

export async function get(r) {
  const res = await send({ op: 'get', path: r.path });
  return snap(r.path, res.value);
}

export async function set(r, value) {
  await send({ op: 'set', path: r.path, value: clone(value) });
}

export async function update(r, values) {
  await send({ op: 'update', path: r.path, value: clone(values) });
}

export async function remove(r) {
  await send({ op: 'set', path: r.path, value: null });
}

export async function runTransaction(r, fn) {
  await connect();
  let base = cachedValue(r.path).value;
  for (let attempt = 0; attempt < 30; attempt++) {
    const next = fn(clone(base));
    if (next === undefined) return { committed: false, snapshot: snap(r.path, base) };
    const res = await send({ op: 'tx', path: r.path, base, value: clone(next) });
    if (res.committed) return { committed: true, snapshot: snap(r.path, res.value) };
    base = res.current;
  }
  throw new Error('transaction: zu viele Versuche');
}

export function onDisconnect(r) {
  const register = async (kind, value) => {
    const op = { path: r.path, kind, value: clone(value) };
    for (let i = disconnectOps.length - 1; i >= 0; i--) if (disconnectOps[i].path === r.path) disconnectOps.splice(i, 1);
    disconnectOps.push(op);
    await send({ op: 'onDisconnect', ...op });
  };
  return {
    set: (value) => register('set', value),
    remove: () => register('set', null),
    update: (value) => register('update', value),
    cancel: async () => {
      for (let i = disconnectOps.length - 1; i >= 0; i--) if (disconnectOps[i].path === r.path) disconnectOps.splice(i, 1);
      await send({ op: 'cancelDisconnect', path: r.path });
    },
  };
}

export function goOffline() {
  if (socket) socket.close();
}
export function goOnline() {
  connect();
}

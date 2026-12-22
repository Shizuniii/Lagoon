// Lokaler Test-Server: liefert die App unter /app/ aus und spielt die Firebase-Datenbank nach –
// inklusive Prüfung der echten database.rules.json (über targaryen). Die Regeln werden nur beim Start gelesen.
// Start: im Ordner tests „npm run server“ (Port über PORT, Standard 8790).
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');
const targaryen = require('targaryen');

const APP = path.resolve(process.env.APP_DIR || path.join(__dirname, '..', '..'));
const PREFIX = process.env.PREFIX || '/app/';
const PORT = Number(process.env.PORT || 8790);
// Nur auf diesem Rechner erreichbar: der Server nimmt ohne Anmeldung Schreibzugriffe an (/__patch, /__reset).
const HOST = process.env.HOST || '127.0.0.1';
const rules = JSON.parse(fs.readFileSync(path.join(APP, 'database.rules.json'), 'utf8'));
let data = {};
const log = [];

const TEST_CONFIG = `export const firebaseConfig = {
  apiKey: 'test-key', authDomain: 'test.firebaseapp.com',
  databaseURL: 'https://test-default-rtdb.europe-west1.firebasedatabase.app',
  projectId: 'test', storageBucket: 'test.firebasestorage.app', messagingSenderId: '1', appId: '1:1:web:1' };`;

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.woff2': 'font/woff2', '.mp4': 'video/mp4' };

// ---------- Datenbaum ----------
const parts = (p) => String(p || '').split('/').filter(Boolean);
const clone = (v) => (v === undefined || v === null ? null : JSON.parse(JSON.stringify(v)));

function getAt(tree, p) {
  let cur = tree;
  for (const k of parts(p)) {
    if (cur === null || typeof cur !== 'object' || !(k in cur)) return null;
    cur = cur[k];
  }
  return cur === undefined ? null : cur;
}

function prune(v) {
  if (v === null || v === undefined) return null;
  if (Array.isArray(v)) {
    const out = {};
    v.forEach((x, i) => { const p = prune(x); if (p !== null) out[i] = p; });
    const keys = Object.keys(out);
    if (!keys.length) return null;
    // wie Firebase: dichte Zahlen-Schlüssel kommen als Array zurück
    if (keys.every((k, i) => String(i) === k)) return keys.map((k) => out[k]);
    return out;
  }
  if (typeof v === 'object') {
    const out = {};
    for (const [k, x] of Object.entries(v)) { const p = prune(x); if (p !== null) out[k] = p; }
    return Object.keys(out).length ? out : null;
  }
  return v;
}

function setAt(tree, p, value) {
  const ks = parts(p);
  if (!ks.length) return prune(value) || {};
  const root = clone(tree) || {};
  let cur = root;
  for (let i = 0; i < ks.length - 1; i++) {
    if (cur[ks[i]] === null || typeof cur[ks[i]] !== 'object') cur[ks[i]] = {};
    cur = cur[ks[i]];
  }
  cur[ks[ks.length - 1]] = value;
  return prune(root) || {};
}

function resolveServerValues(v, now) {
  if (v && typeof v === 'object') {
    if (v['.sv'] === 'timestamp') return now;
    if (Array.isArray(v)) return v.map((x) => resolveServerValues(x, now));
    const out = {};
    for (const [k, x] of Object.entries(v)) out[k] = resolveServerValues(x, now);
    return out;
  }
  return v;
}

// ---------- Regeln ----------
function dbAs(uid, now) {
  return targaryen.database(rules, data, now).as(uid ? { uid, provider: 'anonymous' } : null);
}

function canRead(uid, p) {
  return dbAs(uid, Date.now()).read('/' + parts(p).join('/')).allowed;
}

function tryWrite(uid, p, value, now) {
  const r = dbAs(uid, now).write('/' + parts(p).join('/'), value, { now });
  return r.allowed;
}

function tryUpdate(uid, p, patch, now) {
  const r = dbAs(uid, now).update('/' + parts(p).join('/'), patch, now);
  return r.allowed;
}

// ---------- Verbindungen ----------
const clients = new Set();

function notifyAll() {
  for (const c of clients) {
    for (const [p, last] of c.listens) {
      const val = getAt(data, p);
      const json = JSON.stringify(val);
      if (json !== last) {
        c.listens.set(p, json);
        c.ws.send(JSON.stringify({ op: 'value', path: p, value: val }));
      }
    }
  }
}

function applyWrite(uid, op, p, value, now) {
  if (op === 'set') {
    const v = resolveServerValues(value, now);
    if (!tryWrite(uid, p, v, now)) return false;
    data = setAt(data, p, v);
  } else if (op === 'update') {
    const v = resolveServerValues(value, now);
    if (!tryUpdate(uid, p, v, now)) return false;
    for (const [k, x] of Object.entries(v)) data = setAt(data, parts(p).concat(parts(k)).join('/'), x);
  }
  return true;
}

function handle(c, msg) {
  const reply = (extra) => c.ws.send(JSON.stringify({ id: msg.id, ...extra }));
  const now = Date.now();
  switch (msg.op) {
    case 'auth':
      c.uid = msg.uid;
      return reply({ ok: true });
    case 'listen': {
      if (!canRead(c.uid, msg.path)) {
        log.push({ t: now, uid: c.uid, denied: 'listen', path: msg.path });
        return c.ws.send(JSON.stringify({ op: 'cancel', path: msg.path }));
      }
      const val = getAt(data, msg.path);
      c.listens.set(msg.path, JSON.stringify(val));
      return c.ws.send(JSON.stringify({ op: 'value', path: msg.path, value: val }));
    }
    case 'unlisten':
      c.listens.delete(msg.path);
      return;
    case 'get':
      if (!canRead(c.uid, msg.path)) {
        log.push({ t: now, uid: c.uid, denied: 'get', path: msg.path });
        return reply({ error: 'permission_denied', path: msg.path });
      }
      return reply({ value: getAt(data, msg.path) });
    case 'set':
    case 'update':
      if (!applyWrite(c.uid, msg.op, msg.path, msg.value, now)) {
        log.push({ t: now, uid: c.uid, denied: msg.op, path: msg.path });
        return reply({ error: 'permission_denied', path: msg.path });
      }
      reply({ ok: true });
      return notifyAll();
    case 'tx': {
      const current = getAt(data, msg.path);
      if (JSON.stringify(prune(clone(msg.base))) !== JSON.stringify(current)) return reply({ committed: false, current });
      if (!applyWrite(c.uid, 'set', msg.path, msg.value, now)) {
        log.push({ t: now, uid: c.uid, denied: 'tx', path: msg.path });
        return reply({ error: 'permission_denied', path: msg.path });
      }
      reply({ committed: true, value: getAt(data, msg.path) });
      return notifyAll();
    }
    case 'onDisconnect':
      c.onDisconnect = c.onDisconnect.filter((d) => d.path !== msg.path);
      c.onDisconnect.push({ path: msg.path, kind: msg.kind, value: msg.value });
      return reply({ ok: true });
    case 'cancelDisconnect':
      c.onDisconnect = c.onDisconnect.filter((d) => d.path !== msg.path);
      return reply({ ok: true });
  }
}

// ---------- HTTP ----------
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/__data') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ data, log, clients: clients.size }));
  }
  if (url.pathname === '/__reset') {
    data = {};
    log.length = 0;
    res.writeHead(200);
    return res.end('ok');
  }
  if (url.pathname === '/__patch' && req.method === 'POST') {
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', () => {
      const { path: p, value } = JSON.parse(body);
      data = setAt(data, p, value);
      notifyAll();
      res.writeHead(200);
      res.end('ok');
    });
    return;
  }
  if (!url.pathname.startsWith(PREFIX)) {
    res.writeHead(302, { Location: PREFIX });
    return res.end();
  }
  let rel = url.pathname.slice(PREFIX.length) || 'index.html';
  if (rel === 'vendor/firebase.js' && !process.env.REAL_SDK) {
    res.writeHead(200, { 'Content-Type': MIME['.js'], 'Cache-Control': 'no-store' });
    return res.end(fs.readFileSync(path.join(__dirname, 'fake-firebase.js')));
  }
  if (rel === 'config.js' && !process.env.PLACEHOLDER_CONFIG) {
    res.writeHead(200, { 'Content-Type': MIME['.js'], 'Cache-Control': 'no-store' });
    return res.end(TEST_CONFIG);
  }
  const file = path.resolve(APP, rel);
  if (!file.startsWith(APP + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404);
    return res.end('not found');
  }
  const type = MIME[path.extname(file)] || ({ '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.mp4': 'video/mp4', '.webm': 'video/webm' })[path.extname(file)] || 'application/octet-stream';
  const body = fs.readFileSync(file);
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  if (range && /^(audio|video)\//.test(type)) {
    // Wie GitHub Pages: Stücke liefern, damit Spulen klappt
    const start = range[1] ? Number(range[1]) : 0;
    const end = range[2] ? Math.min(Number(range[2]), body.length - 1) : body.length - 1;
    res.writeHead(206, { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Content-Range': `bytes ${start}-${end}/${body.length}`, 'Content-Length': end - start + 1, 'Cache-Control': 'no-store' });
    return res.end(body.subarray(start, end + 1));
  }
  res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store', ...(/^(audio|video)\//.test(type) ? { 'Accept-Ranges': 'bytes' } : {}) });
  res.end(body);
});

const wss = new WebSocketServer({ server, path: '/ws' });
wss.on('connection', (ws) => {
  const c = { ws, uid: null, listens: new Map(), onDisconnect: [] };
  clients.add(c);
  ws.on('message', (raw) => {
    try {
      handle(c, JSON.parse(raw));
    } catch (err) {
      console.error('Fehler', err);
    }
  });
  ws.on('close', () => {
    clients.delete(c);
    const now = Date.now();
    for (const d of c.onDisconnect) {
      if (d.kind === 'set') applyWrite(c.uid, 'set', d.path, d.value, now);
      else applyWrite(c.uid, 'update', d.path, d.value, now);
    }
    notifyAll();
  });
});

server.on('error', (err) => {
  console.error(err.code === 'EADDRINUSE' ? `Port ${PORT} ist belegt – läuft schon ein Test-Server?` : err);
  process.exit(1);
});
server.listen(PORT, HOST, () => console.log('Test-Server läuft auf http://localhost:' + PORT + PREFIX));

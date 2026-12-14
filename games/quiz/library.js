// games/quiz/library.js – deine Quizze, gespeichert NUR auf diesem Gerät.
// Texte liegen im Browser-Speicher, eigene Bilder/Videos/Töne in der IndexedDB (media.js).
// Austausch nur über Dateien (Export/Import als .json). Kein Server sieht Fragen oder Antworten,
// bis du sie im Spiel aufdeckst.

import { store, makeId } from '../../core/ui.js';
import { getFile, putFile, deleteFiles, allFileIds, blobToB64, fromB64, isHttps, linkKind, youtubeId, normalizeLayout, SPANS, GALLERY_MAX } from './media.js';
import { normalizeTiers, isTeamKind, PRIZE_TYPES, isFilled } from './logic.js';

export const FORMAT = 'spieleabend-quiz';
const KEY = 'quizzes';
const MODES = ['', 'turn', 'buzzer', 'solo', 'all'];
export const TYPES = ['text', 'choice', 'estimate'];
export const SCORINGS = ['closest', 'farthest', 'range', 'rank', 'tiers'];
export const LIMITS = { boards: 10, cats: 8, rows: 10, options: 6, time: 600, value: 100000, hints: 6, duelLists: 30, duelItems: 200, duelQuestions: 30 };
/** Team-Art einer Frage: '' = wie Kategorie/Board, 'off' = keine Teams, sonst eine Art aus TEAM_KINDS. */
const teamOf = (v, allowOff = true) => (isTeamKind(v) ? v : allowOff && v === 'off' ? 'off' : '');
const prizeOf = (v) => (PRIZE_TYPES.includes(v) ? v : '');
export const DEFAULT_SIZE = { cats: 5, rows: 4 };

const str = (v, max = 500) => String(v ?? '').replace(/\r\n?/g, '\n').trim().slice(0, max);
const int = (v, fallback = 0) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? n : fallback;
};
const num = (v) => {
  if (v === '' || v == null) return NaN;
  const n = Number(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : NaN;
};

export function blankQuestion(value) {
  return {
    value,
    type: 'text',
    question: '',
    answer: '',
    accept: [],
    options: ['', '', '', ''],
    correct: 0,
    number: null,
    unit: '',
    tolerance: null,
    scoring: 'closest',
    mode: '',
    time: 0,
    media: null,
    solutionMedia: null,
    hints: [],
    hintCost: 0,
    hintView: 'list', // 'list' | 'grid' (Hinweise als Kacheln, die nacheinander aufgehen)
    hintLayout: normalizeLayout(null, { shape: 'landscape' }),
    note: '',
    team: '',
    prize: '',
    tiers: null,
  };
}

export const blankDuels = () => ({ lists: [], questions: [] });
export const blankDuelList = () => ({ title: '', items: [], seconds: 10 });
export const blankDuelQuestion = () => ({ type: 'text', question: '', answer: '', accept: [], options: ['', '', '', ''], correct: 0, number: null, unit: '', note: '' });

export const defaultValues = (rows) => Array.from({ length: rows }, (_, r) => (r + 1) * 100);

export function blankBoard(n, { cats = DEFAULT_SIZE.cats, rows = DEFAULT_SIZE.rows, values = null } = {}) {
  const vals = values || defaultValues(rows);
  return {
    title: `Board ${n}`,
    multiplier: 1,
    categories: Array.from({ length: cats }, (_, i) => ({
      name: `Kategorie ${i + 1}`,
      questions: Array.from({ length: rows }, (_, r) => blankQuestion(vals[r] ?? (r + 1) * 100)),
    })),
  };
}

export function newQuiz() {
  return { id: makeId(), title: 'Neues Quiz', defaultMode: 'turn', boards: [blankBoard(1)], updatedAt: Date.now() };
}

/** „10%“ → {10, pct}, „±100“ / 100 → {100, abs}; leer → null. */
export function parseTolerance(raw) {
  if (raw == null || raw === '') return null;
  if (typeof raw === 'object') {
    const v = num(raw.value);
    return v > 0 ? { value: v, mode: raw.mode === 'pct' ? 'pct' : 'abs' } : null;
  }
  const t = String(raw).trim();
  const v = num(t.replace(/[±+\-\s%]/g, ''));
  if (!(v > 0)) return null;
  return { value: v, mode: t.includes('%') ? 'pct' : 'abs' };
}

/** Medium in feste Form bringen: Link (https) oder eigene Datei (id in der IndexedDB). */
export function normalizeMedia(raw, errors = [], where = '') {
  if (!raw) return null;
  if (typeof raw === 'string') raw = { src: raw };
  if (typeof raw !== 'object') return null;
  // Mehrere Bilder als Raster
  const rawItems = raw.items ?? raw.bilder;
  if (raw.kind === 'gallery' || Array.isArray(rawItems)) {
    const items = (Array.isArray(rawItems) ? rawItems : [])
      .map((it) => normalizeMedia(it && typeof it === 'object' ? { kind: 'image', ...it } : it, errors, where))
      .filter((it) => it && it.kind === 'image')
      .slice(0, GALLERY_MAX);
    return items.length ? { kind: 'gallery', items, layout: normalizeLayout(raw.layout) } : null;
  }
  const m = { kind: null, src: '', file: '', name: str(raw.name, 120), size: int(raw.size, 0), start: 0, end: 0, autoplay: raw.autoplay !== false };
  if (raw.file) {
    m.file = str(raw.file, 60);
    m.kind = ['image', 'audio', 'video'].includes(raw.kind) ? raw.kind : null;
    if (!m.kind) return null;
  } else {
    const src = str(raw.src ?? raw.url ?? raw.link, 2000);
    if (!src) return null;
    if (!isHttps(src)) {
      errors.push(`${where}: Medien-Link muss mit https:// anfangen.`);
      return null;
    }
    m.src = src;
    m.kind = youtubeId(src) ? 'youtube' : ['image', 'audio', 'video'].includes(raw.kind) ? raw.kind : linkKind(src) || 'image';
  }
  const start = num(raw.start);
  const end = num(raw.end);
  m.start = start > 0 ? Math.round(start * 10) / 10 : 0;
  m.end = end > m.start ? Math.round(end * 10) / 10 : 0;
  if (m.kind === 'image') Object.assign(m, imageExtras(raw));
  return m;
}

/** Bild: Größe in Pixeln, Zuschnitt (Original bleibt zum erneuten Zuschneiden), Kachelgröße, Bildunterschrift. */
function imageExtras(raw) {
  const out = {};
  const w = int(raw.w, 0);
  const h = int(raw.h, 0);
  if (w > 0 && h > 0 && w < 100000 && h < 100000) Object.assign(out, { w, h });
  if (raw.orig && raw.file) out.orig = str(raw.orig, 60);
  const c = raw.crop;
  if (out.orig && c && typeof c === 'object') {
    const f = (v) => Math.min(1, Math.max(0, Number(v) || 0));
    const crop = { x: f(c.x), y: f(c.y), w: f(c.w), h: f(c.h) };
    if (crop.w > 0 && crop.h > 0) out.crop = crop;
  }
  if (SPANS[raw.span] && raw.span !== 'normal') out.span = raw.span;
  const caption = str(raw.caption ?? raw.beschriftung, 80);
  if (caption) out.caption = caption;
  return out;
}

/** Alle Medien-Objekte einer Frage (Frage, Lösung, Hinweise; bei Rastern die einzelnen Bilder). */
export function eachMedia(q, fn) {
  const visit = (m) => {
    if (!m || typeof m !== 'object') return;
    if (m.kind === 'gallery') (Array.isArray(m.items) ? m.items : []).forEach(visit);
    else fn(m);
  };
  if (!q || typeof q !== 'object') return;
  visit(q.media);
  visit(q.solutionMedia);
  (Array.isArray(q.hints) ? q.hints : []).forEach((h) => h && visit(h.media));
}

/** Medium mit geänderten Einzel-Medien (Raster: jedes Bild); fn darf null liefern = weglassen. */
export function mapMedia(m, fn) {
  if (!m || typeof m !== 'object') return m;
  if (m.kind === 'gallery') {
    const items = (Array.isArray(m.items) ? m.items : []).map(fn).filter(Boolean);
    return items.length ? { ...m, items } : null;
  }
  return fn(m);
}

/**
 * Hinweise in feste Form bringen: [{ text, media }]. Aus Dateien gehen auch einfache Texte
 * („hints": ["erster", "zweiter"]). Leere Hinweise fallen weg.
 */
export function normalizeHints(raw, errors = [], where = '') {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((h) => {
      if (h == null) return null;
      if (typeof h !== 'object') h = { text: h };
      const text = str(h.text ?? h.hinweis ?? h.hint, 300);
      let media = normalizeMedia(h.media ?? h.medien ?? h.image ?? h.bild ?? null, errors, where);
      if (media && media.kind === 'gallery') media = media.items[0]; // Ein Hinweis hat ein Medium
      const span = SPANS[h.span] && h.span !== 'normal' ? h.span : '';
      return text || media ? { text, media, ...(span ? { span } : {}) } : null;
    })
    .filter(Boolean)
    .slice(0, LIMITS.hints);
}

/** Bringt eine Frage in die feste Form – auch wenn sie aus einer fremden Datei kommt. */
function normalizeQuestion(raw, fallbackValue, errors, where) {
  const q = blankQuestion(fallbackValue);
  if (!raw || typeof raw !== 'object') return q;
  q.value = Math.min(LIMITS.value, Math.max(0, int(raw.value ?? raw.points ?? raw.punkte, fallbackValue)));
  q.question = str(raw.question ?? raw.frage, 600);
  q.note = str(raw.note ?? raw.notiz, 600);
  q.mode = MODES.includes(raw.mode) ? raw.mode : '';
  q.time = Math.max(0, Math.min(LIMITS.time, int(raw.time ?? raw.zeit ?? raw.timer, 0)));
  const legacyImage = raw.image ?? raw.bild;
  q.media = normalizeMedia(raw.media ?? raw.medien ?? (legacyImage ? { kind: 'image', src: legacyImage } : null), errors, where);
  q.solutionMedia = normalizeMedia(raw.solutionMedia ?? raw.loesungMedien ?? raw.lösungMedien, errors, where);
  if (q.solutionMedia && q.solutionMedia.kind === 'gallery') q.solutionMedia = q.solutionMedia.items[0]; // Raster gibt es nur bei der Frage
  q.hints = normalizeHints(raw.hints ?? raw.hinweise, errors, where);
  q.hintCost = Math.max(0, Math.min(LIMITS.value, int(raw.hintCost ?? raw.hinweisKosten ?? raw.hinweisAbzug, 0)));
  q.hintView = raw.hintView === 'grid' && q.hints.length ? 'grid' : 'list';
  q.hintLayout = normalizeLayout(raw.hintLayout, { shape: 'landscape' });
  q.team = teamOf(raw.team);
  q.prize = prizeOf(raw.prize ?? raw.joker);
  const options = Array.isArray(raw.options ?? raw.optionen) ? (raw.options ?? raw.optionen).map((o) => str(o, 200)) : null;
  const numberRaw = raw.number ?? raw.zahl;
  const type = TYPES.includes(raw.type)
    ? raw.type
    : options && options.filter(Boolean).length >= 2
      ? 'choice'
      : numberRaw != null && numberRaw !== ''
        ? 'estimate'
        : 'text';
  q.type = type;
  if (type === 'choice') {
    q.options = (options || ['', '', '', '']).slice(0, LIMITS.options);
    while (q.options.length < 2) q.options.push('');
    q.correct = Math.min(Math.max(0, int(raw.correct ?? raw.richtig, 0)), q.options.length - 1);
    q.answer = q.options[q.correct] || '';
    if (isFilled(q) && q.options.filter(Boolean).length < 2) errors.push(`${where}: Auswahlfrage braucht mindestens 2 Antworten.`);
  } else if (type === 'estimate') {
    const n = num(numberRaw ?? raw.answer ?? raw.antwort);
    q.number = Number.isFinite(n) ? n : null;
    q.unit = str(raw.unit ?? raw.einheit, 30);
    q.tolerance = parseTolerance(raw.tolerance ?? raw.toleranz ?? raw.fehlerbereich);
    q.scoring = SCORINGS.includes(raw.scoring ?? raw.wertung) ? raw.scoring ?? raw.wertung : 'closest';
    q.tiers = q.scoring === 'tiers' || raw.tiers ? normalizeTiers(raw.tiers ?? raw.stufen) : null;
    q.answer = q.number != null ? `${q.number}${q.unit ? ' ' + q.unit : ''}` : '';
    if (isFilled(q) && q.number == null) errors.push(`${where}: Schätzfrage braucht eine Zahl als Lösung.`);
  } else {
    q.answer = str(raw.answer ?? raw.antwort, 300);
    const accept = raw.accept ?? raw.auchRichtig ?? [];
    q.accept = (Array.isArray(accept) ? accept : String(accept).split(',')).map((a) => str(a, 200)).filter(Boolean).slice(0, 10);
    if (isFilled(q) && !q.answer && q.team !== 'same') errors.push(`${where}: Frage hat keine Antwort.`);
  }
  return q;
}

/** Was an einer Frage noch fehlt (für Hinweise im Editor). Leer = alles gut oder Feld leer. */
export function questionIssues(q) {
  if (!isFilled(q)) return [];
  const out = [];
  if (q.type === 'choice') {
    const opts = (q.options || []).filter((o) => String(o).trim());
    if (opts.length < 2) out.push('Mindestens zwei Antworten');
    if (!String((q.options || [])[q.correct] || '').trim()) out.push('Richtige Antwort markieren');
  } else if (q.type === 'estimate') {
    if (q.number == null || !Number.isFinite(Number(q.number))) out.push('Zahl fehlt');
  } else if (!String(q.answer || '').trim() && q.team !== 'same') out.push('Antwort fehlt');
  return out;
}

/** Duell-Bereich: Aufzählungen (Listen mit Einträgen) und eigene Fragen. */
export function normalizeDuels(raw, errors = []) {
  const out = blankDuels();
  if (!raw || typeof raw !== 'object') return out;
  out.lists = (Array.isArray(raw.lists ?? raw.listen) ? raw.lists ?? raw.listen : [])
    .slice(0, LIMITS.duelLists)
    .map((l) => {
      if (!l || typeof l !== 'object') return null;
      const items = (Array.isArray(l.items ?? l.eintraege ?? l.einträge) ? l.items ?? l.eintraege ?? l.einträge : String(l.items || '').split('\n'))
        .map((x) => str(x, 120))
        .filter(Boolean);
      const uniq = [...new Set(items)].slice(0, LIMITS.duelItems);
      return { title: str(l.title ?? l.titel, 120), items: uniq, seconds: Math.max(3, Math.min(120, int(l.seconds ?? l.sekunden, 10))) };
    })
    .filter((l) => l && (l.title || l.items.length));
  out.questions = (Array.isArray(raw.questions ?? raw.fragen) ? raw.questions ?? raw.fragen : [])
    .slice(0, LIMITS.duelQuestions)
    .map((q, i) => {
      const n = normalizeQuestion(q, 0, errors, `Duell-Frage ${i + 1}`);
      const keep = blankDuelQuestion();
      Object.keys(keep).forEach((k) => (keep[k] = n[k]));
      return keep;
    })
    .filter((q) => q.question);
  return out;
}

/** Prüft und normalisiert ein Quiz. Gibt { quiz, errors } zurück; errors sind Hinweise, kein Abbruch. */
export function validateQuiz(raw) {
  const errors = [];
  if (!raw || typeof raw !== 'object') throw new Error('Die Datei enthält kein Quiz.');
  const boardsRaw = Array.isArray(raw.boards) ? raw.boards : Array.isArray(raw.categories) ? [{ title: raw.title, categories: raw.categories }] : null;
  if (!boardsRaw || !boardsRaw.length) throw new Error('Im Quiz fehlt "boards" – mindestens ein Board mit Kategorien.');
  const quiz = {
    id: makeId(),
    title: str(raw.title ?? raw.titel, 80) || 'Quiz ohne Namen',
    defaultMode: MODES.includes(raw.defaultMode) && raw.defaultMode ? raw.defaultMode : 'turn',
    duels: normalizeDuels(raw.duels ?? raw.duelle, errors),
    boards: boardsRaw.slice(0, LIMITS.boards).map((b, bi) => {
      const cats = Array.isArray(b && (b.categories ?? b.kategorien)) ? b.categories ?? b.kategorien : [];
      if (!cats.length) errors.push(`Board ${bi + 1}: keine Kategorien.`);
      return {
        title: str(b && (b.title ?? b.titel), 60) || `Board ${bi + 1}`,
        multiplier: Math.max(1, Math.min(10, Number(b && (b.multiplier ?? b.multiplikator)) || 1)),
        team: teamOf(b && b.team, false),
        fixedTeams: !!(b && (b.fixedTeams ?? b.festeTeams)),
        categories: cats.slice(0, LIMITS.cats).map((c, ci) => {
          const qs = Array.isArray(c && (c.questions ?? c.fragen)) ? c.questions ?? c.fragen : [];
          return {
            name: str(c && (c.name ?? c.title), 40) || `Kategorie ${ci + 1}`,
            team: teamOf(c && c.team, false),
            intro: str(c && (c.intro ?? c.erklaerung ?? c.erklärung), 2000),
            questions: qs.slice(0, LIMITS.rows).map((q, qi) => normalizeQuestion(q, (qi + 1) * 100, errors, `Board ${bi + 1}, „${str(c && c.name, 40) || ci + 1}“, Frage ${qi + 1}`)),
          };
        }),
      };
    }),
    updatedAt: Date.now(),
  };
  return { quiz, errors };
}

export function listQuizzes() {
  const all = store.get(KEY, []);
  return Array.isArray(all) ? all.slice().sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)) : [];
}

export function getQuiz(id) {
  return listQuizzes().find((q) => q.id === id) || null;
}

// Bittet den Browser, die Quizze nicht bei Platzmangel automatisch wegzuräumen.
let askedPersist = false;
function keepStorage() {
  if (askedPersist || typeof navigator === 'undefined' || !navigator.storage || !navigator.storage.persist) return;
  askedPersist = true;
  navigator.storage
    .persisted()
    .then((yes) => yes || navigator.storage.persist())
    .catch(() => {});
}

export function saveQuiz(quiz) {
  const all = listQuizzes().filter((q) => q.id !== quiz.id);
  all.push({ ...quiz, updatedAt: Date.now() });
  if (!store.set(KEY, all)) throw new Error('Der Speicher auf diesem Gerät ist voll.');
  keepStorage();
  return quiz;
}

export function eachQuestion(quiz, fn) {
  (quiz.boards || []).forEach((b, bi) => (b.categories || []).forEach((c, ci) => (c.questions || []).forEach((q, qi) => fn(q, bi, ci, qi))));
}

/**
 * Ids aller eigenen Dateien, die ein Quiz benutzt. originals: auch die ungeschnittenen Originale
 * (zum Aufheben und Exportieren). Ins Spiel gehen nur die gezeigten Dateien.
 */
export function quizFileIds(quiz, { originals = false } = {}) {
  const ids = new Set();
  eachQuestion(quiz, (q) =>
    eachMedia(q, (m) => {
      if (m.file) ids.add(m.file);
      if (originals && m.orig) ids.add(m.orig);
    })
  );
  return [...ids];
}

/** Dateien wegräumen, die kein Quiz mehr benutzt. */
export async function cleanupFiles(extraKeep = []) {
  const used = new Set(extraKeep);
  listQuizzes().forEach((q) => quizFileIds(q, { originals: true }).forEach((id) => used.add(id)));
  const all = await allFileIds();
  await deleteFiles(all.filter((id) => !used.has(id)));
}

export function deleteQuiz(id) {
  store.set(
    KEY,
    listQuizzes().filter((q) => q.id !== id)
  );
  cleanupFiles().catch(() => {});
}

/** Als Datei: eigene Medien werden mit eingepackt, damit der Import auf einem anderen Gerät klappt. */
export async function exportQuiz(quiz) {
  // eslint-disable-next-line no-unused-vars -- id und updatedAt gehören nicht in die Datei
  const { id, updatedAt, ...rest } = quiz;
  const files = {};
  for (const fid of quizFileIds(quiz, { originals: true })) {
    const rec = await getFile(fid);
    if (rec) files[fid] = { name: rec.name, mime: rec.mime, data: await blobToB64(rec.blob) };
  }
  const out = { format: FORMAT, version: 2, ...rest };
  if (Object.keys(files).length) out.files = files;
  return JSON.stringify(out, null, 2);
}

function remapFiles(raw, map) {
  const one = (m) => {
    if (!m || typeof m !== 'object' || !m.file) return m;
    if (!map[m.file]) return null;
    const out = { ...m, file: map[m.file] };
    if (m.orig) {
      if (map[m.orig]) out.orig = map[m.orig];
      else delete out.orig;
    }
    return out;
  };
  const fix = (m) => mapMedia(m, one);
  (raw.boards || []).forEach((b) =>
    ((b && (b.categories ?? b.kategorien)) || []).forEach((c) =>
      ((c && (c.questions ?? c.fragen)) || []).forEach((q) => {
        if (!q || typeof q !== 'object') return;
        if (q.media) q.media = fix(q.media);
        if (q.solutionMedia) q.solutionMedia = fix(q.solutionMedia);
        const hints = q.hints ?? q.hinweise;
        if (Array.isArray(hints)) hints.forEach((h) => h && typeof h === 'object' && h.media && (h.media = fix(h.media)));
      })
    )
  );
}

export async function importQuiz(text) {
  let raw;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('Die Datei ist kein gültiges JSON.');
  }
  if (raw && typeof raw === 'object' && raw.files && typeof raw.files === 'object') {
    const map = {};
    for (const [oldId, f] of Object.entries(raw.files)) {
      if (!f || typeof f.data !== 'string') continue;
      try {
        const blob = new Blob([fromB64(f.data)], { type: f.mime || '' });
        const rec = await putFile({ blob, name: f.name, mime: f.mime });
        map[oldId] = rec.id;
      } catch {
        /* einzelne kaputte Datei überspringen */
      }
    }
    remapFiles(raw, map);
  }
  const { quiz, errors } = validateQuiz(raw);
  saveQuiz(quiz);
  return { quiz, errors };
}

export function stats(quiz) {
  let questions = 0;
  let filled = 0;
  let media = 0;
  let issues = 0;
  let categories = 0;
  (quiz.boards || []).forEach((b) =>
    (b.categories || []).forEach((c) => {
      categories++;
      (c.questions || []).forEach((q) => {
        questions++;
        if (isFilled(q)) filled++;
        if (q.media) media++;
        if (questionIssues(q).length) issues++;
      });
    })
  );
  return { boards: (quiz.boards || []).length, categories, questions, filled, media, issues };
}

export const fileName = (quiz) =>
  (String(quiz.title || 'quiz')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'quiz') + '.json';

// ---------- Beispiel-Quiz zum Ausprobieren ----------

export const SAMPLE = {
  format: FORMAT,
  version: 2,
  title: 'Beispiel-Quiz',
  defaultMode: 'turn',
  boards: [
    {
      title: 'Aufwärmen',
      multiplier: 1,
      categories: [
        {
          name: 'Allgemeinwissen',
          questions: [
            { value: 100, question: 'Wie viele Bits hat ein Byte?', answer: '8', accept: ['acht'] },
            { value: 200, question: 'Welches chemische Element hat das Zeichen O?', answer: 'Sauerstoff', accept: ['Oxygen'] },
            { value: 300, question: 'Was ist die Hauptstadt von Australien?', type: 'choice', options: ['Sydney', 'Canberra', 'Melbourne', 'Perth'], correct: 1 },
          ],
        },
        {
          name: 'Videospiele',
          questions: [
            { value: 100, question: 'Wie heißt Nintendos Klempner mit der roten Mütze?', answer: 'Mario', accept: ['Super Mario'] },
            { value: 200, question: 'In welchem Spiel jagen dich Creeper, während du mit Blöcken baust?', answer: 'Minecraft', mode: 'buzzer' },
            { value: 300, question: 'Welches Pokémon hat im Nationaldex die Nummer 25?', type: 'choice', options: ['Evoli', 'Pikachu', 'Glumanda', 'Mauzi'], correct: 1, mode: 'all' },
          ],
        },
        {
          name: 'Zahlen',
          questions: [
            { value: 100, question: 'Wie viele Felder hat ein Schachbrett?', answer: '64', accept: ['vierundsechzig'] },
            { value: 200, question: 'Wie viele Seiten hat ein Sechseck?', answer: '6', accept: ['sechs'], mode: 'solo', time: 20 },
            { value: 300, question: 'Wie hoch ist der Eiffelturm (mit Antennen)?', type: 'estimate', number: 330, unit: 'Meter', tolerance: { value: 10, mode: 'pct' }, scoring: 'closest', mode: 'all' },
          ],
        },
      ],
    },
    {
      title: 'Finale',
      multiplier: 2,
      categories: [
        {
          name: 'Gemischt',
          questions: [
            { value: 100, question: 'Welche Farbe entsteht, wenn man Blau und Gelb mischt?', answer: 'Grün' },
            { value: 200, question: 'In welchem Land wurde Tetris ursprünglich entwickelt?', answer: 'Sowjetunion', accept: ['UdSSR', 'Russland'], note: 'Alexei Paschitnow, 1984 in Moskau' },
            {
              value: 300,
              question: 'Welches Land ist gesucht? Es hat mehr Seen als jedes andere Land der Welt.',
              answer: 'Kanada',
              accept: ['Canada'],
              hints: ['Flächenmäßig ist es das zweitgrößte Land der Erde.', 'Auf seiner Flagge ist ein Ahornblatt.'],
              note: 'Mit Hinweisen: Jeder aufgedeckte Hinweis senkt den Wert, hier 600 → 400 → 200.',
            },
          ],
        },
        {
          name: 'Schnell!',
          questions: [
            { value: 100, question: 'Wie viele Minuten hat eine Stunde?', answer: '60', mode: 'buzzer' },
            { value: 200, question: 'Was ist 7 mal 8?', answer: '56', mode: 'buzzer' },
            { value: 300, question: 'Wie viele Beine hat eine Spinne?', answer: '8', accept: ['acht'], mode: 'buzzer' },
          ],
        },
      ],
    },
  ],
};

export function addSample() {
  const { quiz } = validateQuiz(JSON.parse(JSON.stringify(SAMPLE)));
  saveQuiz(quiz);
  return quiz;
}

/** Welche Team-Art bei diesem Feld gilt: Frage vor Kategorie vor Board; „off“ an der Frage schaltet Teams ab. */
export function teamKindAt(quiz, b, c, r) {
  const board = quiz && quiz.boards && quiz.boards[b];
  const cat = board && board.categories[c];
  const q = cat && cat.questions[r];
  if (!q || q.team === 'off') return null;
  return isTeamKind(q.team) ? q.team : isTeamKind(cat.team) ? cat.team : isTeamKind(board.team) ? board.team : null;
}

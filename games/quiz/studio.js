// games/quiz/studio.js – die Quiz-Werkstatt: deine Quizze und der Editor.
// Alles hier passiert nur auf deinem Gerät. Gespeichert wird automatisch.

import { ICON, esc, $, slot, setHTML, toast, openSheet, confirmDialog, downloadFile, makeId } from '../../core/ui.js';
import * as Q from './logic.js';
import {
  listQuizzes, getQuiz, saveQuiz, deleteQuiz, newQuiz, importQuiz, exportQuiz, stats, fileName, addSample,
  blankQuestion, blankBoard, questionIssues, normalizeMedia, cleanupFiles, LIMITS,
  blankDuels, blankDuelList, blankDuelQuestion,
} from './library.js';
import {
  prepareFile, putFile, previewHTML, parseTime, fmtTime, fmtSize, linkKind, youtubeStart, isHttps, KIND_LABEL,
  SHAPES, SPANS, LABELS, GALLERY_MAX, normalizeLayout, gridHTML, mediaHTML, localUrl, watchGridImages,
} from './media.js';
import { cropImage } from './crop.js';

const ID = 'quiz';
export const E = { quizId: null, board: 0, saveTimer: null, savedTimer: null, pending: null };
export const screens = {};
export const actions = {};

const TIMES = [0, 10, 15, 20, 30, 45, 60, 90, 120];
const editorEl = () => document.querySelector('.view-quiz-editor');

// ---------- Meine Quizze ----------

screens['quiz:library'] = {
  mount(el, api) {
    el.innerHTML = `${api.topbar({ back: 'home', title: 'Meine Quizze' })}<main class="screen">
      <div class="stack-tight"><h1>Meine Quizze</h1>
        <p class="muted">Deine Quizze liegen nur auf diesem Gerät. Niemand sonst sieht Fragen, Antworten oder Medien, bis du sie im Spiel aufdeckst.</p></div>
      <ul class="quiz-list" data-slot="list"></ul>
      <div class="row-wrap">
        <button class="btn primary" data-action="quiz:new">${ICON.plus} Neues Quiz</button>
        <button class="btn secondary" data-action="quiz:import">Datei importieren</button>
        <button class="btn ghost" data-action="quiz:sample">Beispiel-Quiz laden</button>
      </div>
      <input type="file" accept=".json,application/json" hidden data-slot="file">
      <p class="hint">Sichere deine Quizze ab und zu als Datei (Mehr → Als Datei exportieren). Eigene Bilder, Videos und Töne kommen mit in die Datei.</p>
    </main>`;
    const file = slot(el, 'file');
    file.addEventListener('change', async () => {
      const f = file.files && file.files[0];
      file.value = '';
      if (!f) return;
      toast('Wird importiert …');
      try {
        const { quiz, errors } = await importQuiz(await f.text());
        api.render();
        if (errors.length) {
          openSheet({
            title: 'Importiert – mit Hinweisen',
            body: `<p class="lead">„${esc(quiz.title)}“ ist da. Das solltest du dir noch ansehen:</p><ul class="steps">${errors
              .slice(0, 12)
              .map((e) => `<li>${esc(e)}</li>`)
              .join('')}</ul>`,
          });
        } else toast(`„${quiz.title}“ importiert.`);
      } catch (err) {
        toast(err.message || 'Die Datei konnte nicht gelesen werden.');
      }
    });
    cleanupFiles().catch(() => {});
  },
  update(el) {
    const all = listQuizzes();
    setHTML(
      slot(el, 'list'),
      all.length
        ? all
            .map((qz) => {
              const s = stats(qz);
              const media = s.media ? `, ${s.media} mit Medien` : '';
              const warn = s.issues ? `<span class="quiz-warn">${ICON.warn} ${s.issues} ${s.issues === 1 ? 'Frage braucht' : 'Fragen brauchen'} noch etwas</span>` : '';
              return `<li class="quiz-row"><div class="quiz-row-text"><strong>${esc(qz.title)}</strong>
                <span>${s.boards} ${s.boards === 1 ? 'Board' : 'Boards'}, ${s.filled} von ${s.questions} Fragen ausgefüllt${media}</span>${warn}</div>
                <div class="row-wrap">
                  <button class="btn primary" data-action="quiz:host" data-id="${esc(qz.id)}" ${s.filled ? '' : 'disabled'}>Hosten</button>
                  <button class="btn secondary" data-action="quiz:edit" data-id="${esc(qz.id)}">Bearbeiten</button>
                  <button class="btn ghost" data-action="quiz:more" data-id="${esc(qz.id)}">Mehr</button>
                </div></li>`;
            })
            .join('')
        : '<li class="empty-note">Noch keine Quizze. Leg eins an, importier eine Datei oder lade das Beispiel-Quiz zum Ausprobieren.</li>'
    );
  },
};

// ---------- Editor: Raster ----------

// Beim Tippen wird gesammelt und kurz danach gespeichert. Bis dahin arbeiten alle mit derselben Kopie,
// damit schnelle Änderungen an verschiedenen Feldern nicht verloren gehen.
function editorQuiz() {
  if (E.pending && E.pending.id === E.quizId) return E.pending;
  return E.quizId ? getQuiz(E.quizId) : null;
}

export function flushEditor() {
  if (E.pending) save(E.pending);
}

if (typeof window !== 'undefined') window.addEventListener('pagehide', flushEditor);

function save(quiz) {
  if (E.pending === quiz) {
    clearTimeout(E.saveTimer);
    E.pending = null;
  }
  try {
    saveQuiz(quiz);
    const s = $('[data-slot="saved"]');
    if (s) {
      s.textContent = 'Gespeichert.';
      clearTimeout(E.savedTimer);
      E.savedTimer = setTimeout(() => (s.textContent = 'Änderungen werden automatisch gespeichert.'), 1800);
    }
  } catch (err) {
    toast(err.message);
  }
}

const rowsOf = (board) => Math.max(0, ...board.categories.map((c) => c.questions.length));
const rowValue = (board, r) => {
  const first = board.categories.find((c) => c.questions[r]);
  return first ? first.questions[r].value : (r + 1) * 100;
};

function cellHTML(q, ci, r) {
  if (!q) return '<div class="ecell missing" aria-hidden="true"></div>';
  const text = String(q.question || '').trim();
  const filled = Q.isFilled(q);
  const issues = questionIssues(q);
  const mediaIcon = q.media ? ICON[q.media.kind === 'youtube' ? 'video' : q.media.kind === 'gallery' ? 'image' : q.media.kind] || '' : '';
  const badges = [
    q.type === 'choice' ? `<span class="ebadge">A–${'ABCDEF'[Math.max(1, Math.min(6, (q.options || []).filter((o) => String(o || '').trim()).length)) - 1]}</span>` : '',
    q.type === 'estimate' ? '<span class="ebadge">Schätzen</span>' : '',
    q.mode ? `<span class="ebadge">${Q.MODE_LABEL[q.mode]}</span>` : '',
    q.time ? `<span class="ebadge">${ICON.timer}${q.time} s</span>` : '',
    mediaIcon ? `<span class="ebadge" title="${esc(KIND_LABEL[q.media.kind] || '')}">${mediaIcon}</span>` : '',
    (q.hints || []).length ? `<span class="ebadge" title="${q.hints.length} ${q.hints.length === 1 ? 'Hinweis' : 'Hinweise'}">${ICON.bulb}${q.hints.length}</span>` : '',
    Q.isTeamKind(q.team) ? `<span class="ebadge team" title="Team-Frage: ${esc(Q.TEAM_SHORT[q.team])}">${ICON.team}</span>` : q.team === 'off' ? '<span class="ebadge" title="Einzeln, obwohl Kategorie oder Board Teams hat">einzeln</span>' : '',
    q.prize ? `<span class="ebadge prize" title="Versteckt: ${esc(Q.prizeName(q.prize))}">${q.prize === 'duel' ? ICON.duel : ICON.gift}</span>` : '',
  ].join('');
  const mediaOnly = filled && !text ? `nur ${KIND_LABEL[q.media.kind] || 'Medium'}` : '';
  return `<button class="ecell${filled ? ' filled' : ''}${issues.length ? ' warn' : ''}" data-action="quiz:e-question" data-c="${ci}" data-r="${r}"
      aria-label="${esc(`Frage ${r + 1}, ${text ? text.slice(0, 60) : mediaOnly || 'leer'}${issues.length ? '. Fehlt: ' + issues.join(', ') : ''}`)}">
    <span class="ecell-top"><span class="ecell-val">${q.value}</span>${badges}</span>
    <span class="ecell-q${mediaOnly ? ' media-only' : ''}">${text ? esc(text) : mediaOnly ? esc(mediaOnly) : 'leer'}</span>
    ${issues.length ? `<span class="ecell-issue">${ICON.warn}${esc(issues[0])}</span>` : ''}</button>`;
}

function editorGrid(quiz) {
  const board = quiz.boards[E.board];
  if (!board) return '';
  const cols = board.categories.length;
  const rows = rowsOf(board);
  if (!cols) return '<p class="empty-note">Dieses Board hat noch keine Kategorie. Stell oben bei „Kategorien“ ein, wie viele es haben soll.</p>';
  const head =
    '<div class="ecorner">Punkte</div>' +
    board.categories
      .map(
        (c, ci) => `<div class="ecat"><input data-e="cat" data-c="${ci}" value="${esc(c.name)}" maxlength="40" aria-label="Name der Kategorie ${ci + 1}">
        ${Q.isTeamKind(c.team) ? `<span class="ecat-team" title="Team-Kategorie: ${esc(Q.TEAM_SHORT[c.team])}">${ICON.team}</span>` : ''}
        ${String(c.intro || '').trim() ? '<span class="ecat-intro" title="Mit Erklärung vor der ersten Frage">?</span>' : ''}
        <button class="icon-btn small" data-action="quiz:e-cat-menu" data-c="${ci}" aria-label="Kategorie ${ci + 1} verschieben oder entfernen">${ICON.dots}</button></div>`
      )
      .join('');
  let cells = '';
  for (let r = 0; r < rows; r++) {
    const val = rowValue(board, r);
    const mixed = board.categories.some((c) => c.questions[r] && c.questions[r].value !== val);
    cells += `<div class="erow-val"><input data-e="rowval" data-r="${r}" type="number" inputmode="numeric" min="0" step="50" value="${mixed ? '' : val}" placeholder="${mixed ? 'versch.' : ''}" aria-label="Punkte für alle Fragen in Zeile ${r + 1}"></div>`;
    cells += board.categories.map((c, ci) => cellHTML(c.questions[r], ci, r)).join('');
  }
  return `<div class="egrid" style="--cols:${cols}">${head}${cells}</div>`;
}

function editorTabs(quiz) {
  return `${quiz.boards
    .map(
      (bd, i) =>
        `<button class="board-tab${i === E.board ? ' on' : ''}" data-action="quiz:e-board" data-b="${i}">${esc(bd.title || `Board ${i + 1}`)}${
          Number(bd.multiplier) > 1 ? ` <small>×${bd.multiplier}</small>` : ''
        }</button>`
    )
    .join('')}<button class="board-tab add" data-action="quiz:e-add-board">${ICON.plus} Board</button>`;
}

export function renderEditor(el = editorEl()) {
  const quiz = editorQuiz();
  if (!quiz || !el) return;
  if (E.board >= quiz.boards.length) E.board = quiz.boards.length - 1;
  const board = quiz.boards[E.board];
  setHTML(slot(el, 'tabs'), editorTabs(quiz));
  const bt = slot(el, 'board-title');
  if (document.activeElement !== bt) bt.value = board.title;
  slot(el, 'mult').value = String(board.multiplier || 1);
  slot(el, 'board-team').value = Q.isTeamKind(board.team) ? board.team : '';
  slot(el, 'fixed-teams').checked = !!board.fixedTeams;
  const nd = (quiz.duels && (quiz.duels.lists || []).length + (quiz.duels.questions || []).length) || 0;
  slot(el, 'duel-count').textContent = nd ? String(nd) : '';
  slot(el, 'ncats').textContent = String(board.categories.length);
  slot(el, 'nrows').textContent = String(rowsOf(board));
  const active = document.activeElement;
  const focusKey = active && active.dataset && active.dataset.e ? `${active.dataset.e}:${active.dataset.c ?? ''}:${active.dataset.r ?? ''}` : null;
  setHTML(slot(el, 'grid'), editorGrid(quiz));
  if (focusKey && !el.contains(active)) {
    const [e, c, r] = focusKey.split(':');
    const again = el.querySelector(`[data-e="${e}"]${c ? `[data-c="${c}"]` : ''}${r ? `[data-r="${r}"]` : ''}`);
    if (again) again.focus({ preventScroll: true });
  }
}

screens['quiz:editor'] = {
  key: () => `${E.quizId}`,
  mount(el, api) {
    const quiz = editorQuiz();
    if (!quiz) {
      el.innerHTML = `${api.topbar({ back: 'quiz:library-back', title: 'Quiz' })}<main class="screen"><p class="lead">Dieses Quiz gibt es nicht mehr.</p></main>`;
      return;
    }
    el.innerHTML = `${api.topbar({ back: 'quiz:library-back', title: 'Quiz bearbeiten' })}<main class="screen editor">
      <div class="editor-head">
        <label class="field grow"><span>Titel des Quiz</span><input data-e="title" maxlength="80" value="${esc(quiz.title)}"></label>
        <label class="field"><span>Wer antwortet, wenn bei einer Frage nichts anderes steht</span>
          <select data-e="defaultMode">${Q.MODES.map((m) => `<option value="${m}" ${quiz.defaultMode === m ? 'selected' : ''}>${Q.MODE_LABEL[m]}</option>`).join('')}</select></label>
        <button class="btn secondary" data-action="quiz:e-duels">${ICON.duel} Duelle <span class="count-pill" data-slot="duel-count"></span></button>
      </div>
      <div class="board-tabs" data-slot="tabs"></div>
      <div class="ed-boardbar">
        <label class="field grow"><span>Board-Titel</span><input data-e="boardTitle" data-slot="board-title" maxlength="60"></label>
        <label class="field"><span>Punkte</span><select data-e="mult" data-slot="mult"><option value="1">normal</option><option value="2">doppelt</option><option value="3">dreifach</option></select></label>
        <div class="field"><span>Kategorien</span><div class="stepper">
          <button class="icon-btn small" data-action="quiz:e-cats" data-d="-1" aria-label="Eine Kategorie weniger">${ICON.minus}</button>
          <output data-slot="ncats"></output>
          <button class="icon-btn small" data-action="quiz:e-cats" data-d="1" aria-label="Eine Kategorie mehr">${ICON.plus}</button></div></div>
        <div class="field"><span>Fragen pro Kategorie</span><div class="stepper">
          <button class="icon-btn small" data-action="quiz:e-rows" data-d="-1" aria-label="Eine Frage pro Kategorie weniger">${ICON.minus}</button>
          <output data-slot="nrows"></output>
          <button class="icon-btn small" data-action="quiz:e-rows" data-d="1" aria-label="Eine Frage pro Kategorie mehr">${ICON.plus}</button></div></div>
        <button class="btn ghost" data-action="quiz:e-board-menu">${ICON.dots} Board</button>
      </div>
      <div class="ed-teambar">
        <label class="field"><span>Team-Fragen auf diesem Board</span><select data-e="boardTeam" data-slot="board-team">
          <option value="">Keine – jede Frage einzeln</option>${Object.entries(Q.TEAM_SHORT).map(([k, l]) => `<option value="${k}">Alle Fragen: ${esc(l)}</option>`).join('')}</select></label>
        <label class="check-row"><input type="checkbox" data-e="fixedTeams" data-slot="fixed-teams"> Board als Teamspiel: feste Teams, Punkte zählen fürs Team</label>
      </div>
      <div class="egrid-wrap" data-slot="grid"></div>
      <p class="hint"><span data-slot="saved">Änderungen werden automatisch gespeichert.</span> Tipp auf ein Feld, um die Frage zu bearbeiten. Die Zahl links gilt für die ganze Zeile.</p>
    </main>`;
    el.addEventListener('input', (e) => {
      const t = e.target;
      const q = editorQuiz();
      if (!q || !t.dataset.e) return;
      const board = q.boards[E.board];
      if (t.dataset.e === 'title') q.title = t.value.slice(0, 80);
      if (t.dataset.e === 'defaultMode') q.defaultMode = t.value;
      if (t.dataset.e === 'boardTitle') board.title = t.value.slice(0, 60);
      if (t.dataset.e === 'mult') board.multiplier = Number(t.value) || 1;
      if (t.dataset.e === 'boardTeam') board.team = Q.isTeamKind(t.value) ? t.value : '';
      if (t.dataset.e === 'fixedTeams') board.fixedTeams = !!t.checked;
      if (t.dataset.e === 'cat') board.categories[Number(t.dataset.c)].name = t.value.slice(0, 40);
      if (t.dataset.e === 'rowval') {
        const v = Math.min(LIMITS.value, Math.round(Number(t.value)));
        if (!Number.isFinite(v) || v < 0 || t.value === '') return;
        board.categories.forEach((c) => c.questions[Number(t.dataset.r)] && (c.questions[Number(t.dataset.r)].value = v));
      }
      E.pending = q;
      clearTimeout(E.saveTimer);
      E.saveTimer = setTimeout(() => {
        save(q);
        if (['boardTitle', 'mult'].includes(t.dataset.e)) setHTML(slot(el, 'tabs'), editorTabs(q));
        if (['rowval', 'boardTeam'].includes(t.dataset.e)) renderEditor(el);
      }, 350);
    });
    el.addEventListener('change', (e) => e.target.dataset.e && e.target.dataset.e !== 'rowval' && e.target.dispatchEvent(new Event('input', { bubbles: true })));
    renderEditor(el);
  },
  update() {},
};

// ---------- Editor: eine Frage ----------

function finalize(D) {
  const q = { ...blankQuestion(0), ...D };
  q.value = Math.min(LIMITS.value, Math.max(0, Math.round(Number(q.value) || 0)));
  q.question = String(q.question || '').trim();
  q.note = String(q.note || '').trim();
  q.time = TIMES.includes(Number(q.time)) ? Number(q.time) : Math.max(0, Math.min(LIMITS.time, Math.round(Number(q.time) || 0)));
  if (q.type === 'choice') {
    const all = (q.options || []).map((o) => String(o || '').trim()).slice(0, LIMITS.options);
    // leere Felder weglassen – aber nur, wenn die markierte Antwort dabei bleibt (sonst zeigt der Editor den Fehler)
    const kept = all.map((o, i) => [o, i]).filter(([o]) => o);
    const at = kept.findIndex(([, i]) => i === Number(q.correct));
    if (kept.length >= 2 && at >= 0) {
      q.options = kept.map(([o]) => o);
      q.correct = at;
    } else {
      q.options = all;
      while (q.options.length < 2) q.options.push('');
      q.correct = Math.min(Math.max(0, Number(q.correct) || 0), q.options.length - 1);
    }
    q.answer = q.options[q.correct] || '';
    q.accept = [];
  } else if (q.type === 'estimate') {
    const n = q.numberText != null ? Q.parseNumber(q.numberText) : q.number != null && q.number !== '' ? Number(q.number) : NaN;
    q.number = Number.isFinite(n) ? n : null;
    q.unit = String(q.unit || '').trim().slice(0, 30);
    q.answer = q.number != null ? `${Q.fmtNumber(q.number)}${q.unit ? ' ' + q.unit : ''}` : '';
    q.accept = [];
  } else {
    q.answer = String(q.answer || '').trim();
    q.accept = (Array.isArray(q.accept) ? q.accept : String(q.accept || '').split(',')).map((a) => String(a).trim()).filter(Boolean).slice(0, 10);
  }
  q.hints = (Array.isArray(q.hints) ? q.hints : [])
    .map((h) => ({ text: String((h && h.text) || '').trim().slice(0, 300), media: (h && h.media) || null, ...(h && h.span && h.span !== 'normal' ? { span: h.span } : {}) }))
    .filter((h) => h.text || h.media)
    .slice(0, LIMITS.hints);
  q.hintCost = Math.max(0, Math.min(LIMITS.value, Math.round(Number(q.hintCost) || 0)));
  q.hintView = q.hintView === 'grid' && q.hints.length ? 'grid' : 'list';
  q.hintLayout = normalizeLayout(q.hintLayout, { shape: 'landscape' });
  q.team = Q.isTeamKind(q.team) || q.team === 'off' ? q.team : '';
  q.prize = Q.PRIZE_TYPES.includes(q.prize) ? q.prize : '';
  q.tiers = q.type === 'estimate' && q.scoring === 'tiers' ? Q.normalizeTiers(q.tiers) : null;
  delete q.numberText;
  delete q.image;
  return q;
}

/** So sinken die Punkte: 400 → 300 → 200 → 100. */
function hintLadder(D) {
  const n = (D.hints || []).length;
  const value = Math.max(0, Math.round(Number(D.value) || 0));
  const step = Q.hintStep(value, n, { cost: D.hintCost });
  return Array.from({ length: n + 1 }, (_, k) => Math.max(0, value - k * step)).join(' → ');
}

/** Auswahl der Kachelgröße. */
function spanSelect(attr, value, label) {
  return `<select ${attr} aria-label="${esc(label)}">${Object.entries(SPANS)
    .map(([k, l]) => `<option value="${k}" ${(value || 'normal') === k ? 'selected' : ''}>${esc(l)}</option>`)
    .join('')}</select>`;
}

/** Einstellungen für ein Raster: Kachelform, Spalten, wie das Bild in die Kachel kommt, Nummern. */
function layoutFieldsHTML(layout, attr, n) {
  const L = normalizeLayout(layout);
  const fixed = !!SHAPES[L.shape].ar;
  const opt = (v, l, cur) => `<option value="${v}" ${String(cur) === String(v) ? 'selected' : ''}>${esc(l)}</option>`;
  return `<div class="qform-row gal-layout">
    <label class="field small"><span>Kachelform</span><select ${attr}="shape">${Object.entries(SHAPES).map(([k, s]) => opt(k, s.label, L.shape)).join('')}</select></label>
    <label class="field small"><span>Nebeneinander</span><select ${attr}="cols">${opt(0, `Automatisch (${Math.min(n, 4) || 1})`, L.cols)}${[1, 2, 3, 4, 5, 6].map((c) => opt(c, String(c), L.cols)).join('')}</select></label>
    ${fixed ? `<label class="field small"><span>Bild in der Kachel</span><select ${attr}="fit">${opt('cover', 'Ausfüllen', L.fit)}${opt('contain', 'Ganz zeigen', L.fit)}</select></label>` : ''}
    <label class="field small"><span>Nummern</span><select ${attr}="labels">${Object.entries(LABELS).map(([k, l]) => opt(k, l, L.labels)).join('')}</select></label>
  </div>
  <p class="hint">${
    fixed
      ? 'Alle Kacheln haben dieselbe Form. „Ausfüllen“ schneidet überstehende Ränder ab, „Ganz zeigen“ lässt Platz frei. Mit „Zuschneiden“ legst du selbst fest, welcher Teil zu sehen ist; die Größe pro Kachel macht einzelne Bilder doppelt so breit, hoch oder groß.'
      : 'Originalformat: Jedes Bild behält seine Form, die Bilder einer Reihe werden gleich hoch und füllen die Breite.'
  } Auf dem Handy stehen höchstens zwei nebeneinander.</p>`;
}

/** Seitenverhältnis einer Kachel (für „Wie Kachel“ beim Zuschneiden), 0 = keins. */
function tileRatio(layout, span) {
  const ar = SHAPES[normalizeLayout(layout).shape].ar;
  if (!ar) return 0;
  return span === 'wide' ? ar * 2 : span === 'tall' ? ar / 2 : ar;
}

/** Mehrere Bilder: Einstellungen, Liste zum Sortieren und Anpassen, Vorschau. */
function galleryPartHTML(m, part) {
  const L = normalizeLayout(m.layout);
  const fixed = !!SHAPES[L.shape].ar;
  const items = m.items || [];
  const rows = items
    .map(
      (it, i) => `<li class="gal-item">
      <img class="gal-thumb" data-thumb="${esc(it.file || '')}" ${it.src ? `src="${esc(it.src)}"` : ''} alt="">
      <div class="gal-fields">
        <span class="field-label">Bild ${i + 1}${it.crop ? ' <span class="muted">· zugeschnitten</span>' : ''}</span>
        <input class="input" data-gcap="${i}" data-part="${part}" maxlength="80" value="${esc(it.caption || '')}" placeholder="Unterschrift (wenn du willst)" aria-label="Unterschrift von Bild ${i + 1}">
        ${fixed ? spanSelect(`class="input" data-gspan="${i}" data-part="${part}"`, it.span, `Größe von Bild ${i + 1}`) : ''}
      </div>
      <div class="gal-btns">
        <button type="button" class="icon-btn small" data-sa="gal-move" data-part="${part}" data-i="${i}" data-d="-1" ${i ? '' : 'disabled'} aria-label="Bild ${i + 1} nach vorn">${ICON.up}</button>
        <button type="button" class="icon-btn small" data-sa="gal-move" data-part="${part}" data-i="${i}" data-d="1" ${i < items.length - 1 ? '' : 'disabled'} aria-label="Bild ${i + 1} nach hinten">${ICON.down}</button>
        ${it.file ? `<button type="button" class="btn small ghost" data-sa="crop" data-part="${part}" data-i="${i}">Zuschneiden</button>` : ''}
        <button type="button" class="icon-btn small" data-sa="gal-del" data-part="${part}" data-i="${i}" aria-label="Bild ${i + 1} entfernen">${ICON.trash}</button>
      </div></li>`
    )
    .join('');
  return `<div class="media-edit gal-edit">
    <div class="media-preview" data-preview="${part}"><p class="hint">Vorschau lädt …</p></div>
    ${layoutFieldsHTML(L, `data-part="${part}" data-gl`, items.length)}
    <ol class="gal-items">${rows}</ol>
    <div class="row-wrap">
      ${items.length < GALLERY_MAX ? `<button type="button" class="btn secondary" data-sa="gal-add" data-part="${part}">${ICON.plus} Bilder hinzufügen</button>` : ''}
      <span class="muted small">${items.length} von ${GALLERY_MAX}</span>
      <button type="button" class="btn ghost danger" data-sa="media-del" data-part="${part}">${ICON.trash} Alle entfernen</button>
    </div></div>`;
}

function hintsPartHTML(D) {
  const hints = D.hints || [];
  const grid = D.hintView === 'grid';
  const fixed = !!SHAPES[normalizeLayout(D.hintLayout).shape].ar;
  const list = hints
    .map(
      (h, i) => `<li class="hint-edit-item">
        <div class="hint-edit-head"><span class="field-label">Hinweis ${i + 1}</span>
          <button type="button" class="icon-btn small" data-sa="hint-up" data-i="${i}" ${i ? '' : 'disabled'} aria-label="Hinweis ${i + 1} nach oben">${ICON.up}</button>
          <button type="button" class="icon-btn small" data-sa="hint-del" data-i="${i}" aria-label="Hinweis ${i + 1} entfernen">${ICON.trash}</button></div>
        <textarea name="hint${i}" rows="2" maxlength="300" aria-label="Text von Hinweis ${i + 1}" placeholder="z. B. Sie wirkt auf Champions, Vasallen und Türme.">${esc(h.text || '')}</textarea>
        ${grid && fixed ? `<label class="field small"><span>Größe der Kachel</span>${spanSelect(`data-hspan="${i}"`, h.span, `Größe von Hinweis ${i + 1}`)}</label>` : ''}
        <details class="hint-media"${h.media ? ' open' : ''}><summary>Bild, Video oder Ton zum Hinweis</summary><div class="stack-tight" data-part="hint${i}"></div></details>
      </li>`
    )
    .join('');
  const view = hints.length
    ? `<div class="stack-tight"><span class="field-label">So erscheinen die Hinweise</span>
        <div class="segmented" role="radiogroup" aria-label="Ansicht der Hinweise">${[
          ['list', 'Untereinander'],
          ['grid', 'Als Kacheln'],
        ]
          .map(([v, l]) => `<button type="button" class="seg${(D.hintView || 'list') === v ? ' on' : ''}" data-sa="hint-view" data-v="${v}" aria-pressed="${(D.hintView || 'list') === v}">${l}</button>`)
          .join('')}</div>
        ${
          grid
            ? `<p class="hint">Alle sehen von Anfang an die verdeckten Kacheln. Jedes Aufdecken öffnet die nächste – mit Bild (der Text steht darunter) oder nur mit Text.</p>
          ${layoutFieldsHTML(D.hintLayout, 'data-hl', D.hints.length)}
          <div class="media-preview" data-hint-preview><p class="hint">Vorschau lädt …</p></div>`
            : ''
        }</div>`
    : '';
  return `<p class="hint">Die Frage selbst ist die erste Stufe und bringt die vollen Punkte. Im Spiel deckst du jeden Hinweis selbst auf, dann sinkt der Wert für alle sichtbar.</p>
    ${view}
    ${list ? `<ol class="hint-edit">${list}</ol>` : ''}
    ${hints.length < LIMITS.hints ? `<div class="row-wrap"><button type="button" class="btn ghost" data-sa="hint-add">${ICON.plus} Hinweis</button></div>` : ''}
    ${
      hints.length
        ? `<div class="qform-row hint-cost"><label class="field small"><span>Abzug pro Hinweis</span><input name="hintCost" type="number" inputmode="numeric" min="0" step="10" value="${
            Number(D.hintCost) > 0 ? Number(D.hintCost) : ''
          }" placeholder="automatisch"></label>
          <p class="hint" data-ladder>Punkte im Spiel: ${hintLadder(D)}</p></div>
          <p class="hint">Leer lassen heißt: gleich große Stufen. Auf einem Board mit doppelten Punkten verdoppelt sich alles.</p>`
        : ''
    }`;
}

/** Stufen bei Schätzfragen: bis wie weit daneben wie viel Prozent der Punkte. */
function tiersPartHTML(D) {
  const t = D.tiers && Array.isArray(D.tiers.steps) ? D.tiers : Q.normalizeTiers(null);
  const pct = t.mode !== 'abs';
  const unit = pct ? '%' : esc(D.unit || '');
  return `<fieldset class="stack-tight tier-edit"><legend class="field-label">Stufen – je näher, desto mehr Punkte</legend>
    <div class="segmented" role="radiogroup" aria-label="Abstand messen in">
      <button type="button" class="seg${pct ? ' on' : ''}" data-sa="tiermode" data-mode="pct" aria-pressed="${pct}">in Prozent</button>
      <button type="button" class="seg${!pct ? ' on' : ''}" data-sa="tiermode" data-mode="abs" aria-pressed="${!pct}">als Zahl</button></div>
    <ol class="tier-list">${t.steps
      .map(
        (x, i) => `<li><span>bis</span><input name="tierD${i}" inputmode="decimal" value="${Number.isFinite(Number(x.d)) && x.d !== '' && x.d != null ? esc(String(x.d).replace('.', ',')) : ''}" aria-label="Stufe ${i + 1}: höchstens so weit daneben"><span>${unit} daneben:</span>
        <input name="tierP${i}" inputmode="numeric" value="${Number.isFinite(Number(x.p)) && x.p !== '' && x.p != null ? esc(String(x.p)) : ''}" aria-label="Stufe ${i + 1}: Prozent der Punkte"><span>% der Punkte</span>
        ${t.steps.length > 1 ? `<button type="button" class="icon-btn small" data-sa="tier-del" data-i="${i}" aria-label="Stufe ${i + 1} entfernen">${ICON.minus}</button>` : ''}</li>`
      )
      .join('')}</ol>
    ${t.steps.length < 6 ? `<button type="button" class="btn ghost" data-sa="tier-add">${ICON.plus} Stufe</button>` : ''}
    <p class="hint">Weiter daneben als die letzte Stufe gibt 0 Punkte.</p></fieldset>`;
}

function answerPartHTML(D) {
  if (D.type === 'choice') {
    const opts = D.options || [];
    return `<fieldset class="stack-tight"><legend class="field-label">Antworten – markier die richtige</legend>
      <ol class="opt-edit">${opts
        .map(
          (o, i) => `<li><label class="opt-radio"><input type="radio" name="correct" value="${i}" ${Number(D.correct) === i ? 'checked' : ''} aria-label="Antwort ${'ABCDEF'[i]} ist richtig"><span class="opt-letter">${'ABCDEF'[i]}</span></label>
          <input name="opt${i}" value="${esc(o)}" maxlength="200" placeholder="Antwort ${'ABCDEF'[i]}" aria-label="Antwort ${'ABCDEF'[i]}"></li>`
        )
        .join('')}</ol>
      <div class="row-wrap">${opts.length < LIMITS.options ? `<button type="button" class="btn ghost" data-sa="opt-add">${ICON.plus} Antwort</button>` : ''}${
      opts.length > 2 ? `<button type="button" class="btn ghost" data-sa="opt-del">${ICON.minus} letzte Antwort</button>` : ''
    }</div></fieldset>`;
  }
  if (D.type === 'estimate') {
    const tol = D.tolerance;
    const tmode = tol ? tol.mode : 'none';
    const numText = D.numberText != null ? D.numberText : D.number != null ? String(D.number).replace('.', ',') : '';
    return `<div class="qform-row">
        <label class="field"><span>Richtige Zahl</span><input name="number" inputmode="decimal" value="${esc(numText)}" placeholder="z. B. 860"></label>
        <label class="field"><span>Einheit (wenn du willst)</span><input name="unit" maxlength="30" value="${esc(D.unit || '')}" placeholder="z. B. Gemälde"></label>
      </div>
      <div class="stack-tight"><span class="field-label">Fehlerbereich – wie weit daneben noch zählt</span>
        <div class="tol-row">
          <div class="segmented" role="radiogroup" aria-label="Fehlerbereich">
            ${[['none', 'Nur genau'], ['abs', '± Zahl'], ['pct', '± Prozent']]
              .map(([v, l]) => `<button type="button" class="seg${tmode === v ? ' on' : ''}" data-sa="tol" data-tol="${v}" aria-pressed="${tmode === v}">${l}</button>`)
              .join('')}</div>
          ${
            tol
              ? `<label class="tol-value"><span class="visually-hidden">${tol.mode === 'pct' ? 'Prozent' : 'Abstand'}</span><span aria-hidden="true">±</span>
              <input name="tolValue" inputmode="decimal" value="${esc(String(tol.value).replace('.', ','))}"><span aria-hidden="true">${tol.mode === 'pct' ? '%' : esc(D.unit || '')}</span></label>`
              : ''
          }
        </div>
        <p class="tol-preview" data-tol-preview aria-live="polite"></p>
      </div>
      <label class="field"><span>Wertung</span>
        <select name="scoring">${Object.entries(Q.EST_SCORING)
          .map(([k, l]) => `<option value="${k}" ${D.scoring === k ? 'selected' : ''}>${l}</option>`)
          .join('')}</select></label>
      ${D.scoring === 'tiers' ? tiersPartHTML(D) : ''}
      <p class="hint">${
        D.scoring === 'tiers'
          ? 'Die Stufen gelten immer – auch wenn nur eine Person antwortet. Der Fehlerbereich oben wird dann nicht gebraucht.'
          : 'Antwortet nur eine Person, zählt der Fehlerbereich. Bei „Alle“ entscheidet die Wertung.'
      } Du kannst jeden Vorschlag im Spiel noch ändern.</p>`;
  }
  return `<label class="field"><span>Antwort</span><input name="answer" maxlength="300" value="${esc(D.answer || '')}"></label>
    <label class="field"><span>Auch richtig (mit Komma trennen)</span><input name="accept" maxlength="400" value="${esc(Array.isArray(D.accept) ? D.accept.join(', ') : String(D.accept || ''))}" placeholder="z. B. andere Schreibweise, Spitzname"></label>
    <p class="hint">Kleine Tippfehler erkennt die App selbst. Entscheiden tust im Spiel immer du.</p>`;
}

function mediaPartHTML(m, part) {
  if (m && m.kind === 'gallery') return galleryPartHTML(m, part);
  if (!m) {
    return `<div class="row-wrap"><button type="button" class="btn secondary" data-sa="pick-file" data-part="${part}">${ICON.image} Datei wählen</button>
        ${part === 'media' ? `<button type="button" class="btn secondary" data-sa="gal-add" data-part="${part}">${ICON.image} Mehrere Bilder</button>` : ''}
        <button type="button" class="btn ghost" data-sa="show-link" data-part="${part}">Link einfügen</button></div>
      <div class="link-box" data-linkbox="${part}" hidden><label class="field"><span>Link: YouTube oder direkte Adresse zu Bild, Video oder Ton</span>
        <input data-link="${part}" inputmode="url" placeholder="https://…"></label></div>
      ${part === 'media' ? '<p class="hint">Eigene Dateien bleiben auf deinem Gerät. Erst im Spiel gehen sie verschlüsselt an die anderen; den Schlüssel bekommen sie beim Aufdecken.</p>' : ''}`;
  }
  const timed = m.kind !== 'image';
  const what = m.file ? `${esc(m.name || 'Eigene Datei')}${m.size ? `, ${fmtSize(m.size)}` : ''}` : esc(m.src.length > 70 ? m.src.slice(0, 67) + '…' : m.src);
  return `<div class="media-edit">
      <div class="media-preview" data-preview="${part}"><p class="hint">Vorschau lädt …</p></div>
      <p class="media-what"><strong>${esc(KIND_LABEL[m.kind] || 'Medium')}</strong> ${what}</p>
      ${
        !m.file && m.kind !== 'youtube'
          ? `<label class="field small"><span>Art</span><select data-kind="${part}">${['image', 'video', 'audio']
              .map((k) => `<option value="${k}" ${m.kind === k ? 'selected' : ''}>${KIND_LABEL[k]}</option>`)
              .join('')}</select></label>`
          : ''
      }
      ${
        timed
          ? `<div class="qform-row">
          <label class="field small"><span>Start (m:ss)</span><input data-mt="start" data-part="${part}" value="${esc(fmtTime(m.start))}" placeholder="0:00"></label>
          <label class="field small"><span>Ende (m:ss)</span><input data-mt="end" data-part="${part}" value="${esc(fmtTime(m.end))}" placeholder="bis Schluss"></label>
        </div>
        ${part === 'media' ? `<label class="check-row"><input type="checkbox" data-autoplay ${m.autoplay !== false ? 'checked' : ''}> Abspielen, sobald alle bereit sind</label>` : ''}`
          : ''
      }
      ${m.kind === 'image' && m.crop ? '<p class="hint">Zugeschnitten – im Spiel ist nur der Ausschnitt zu sehen.</p>' : ''}
      <div class="row-wrap">
        ${m.kind === 'image' && m.file ? `<button type="button" class="btn secondary" data-sa="crop" data-part="${part}">Zuschneiden</button>` : ''}
        ${m.kind === 'image' && part === 'media' ? `<button type="button" class="btn ghost" data-sa="gal-add" data-part="${part}">${ICON.plus} Weitere Bilder (Raster)</button>` : ''}
        <button type="button" class="btn ghost danger" data-sa="media-del" data-part="${part}">${ICON.trash} Entfernen</button></div>
    </div>`;
}

function openQuestionEditor(api, c, r) {
  const quiz = editorQuiz();
  const board = quiz && quiz.boards[E.board];
  const cat = board && board.categories[c];
  if (!cat || !cat.questions[r]) return;
  const D = JSON.parse(JSON.stringify({ ...blankQuestion(100), ...cat.questions[r] }));
  if (!Array.isArray(D.options) || D.options.length < 4) D.options = [...(D.options || []), '', '', '', ''].slice(0, Math.max(4, (D.options || []).length));
  if (!Array.isArray(D.hints)) D.hints = [];
  let discard = false;
  let goNext = false;
  const modeLabel = (m) => (m ? Q.MODE_LABEL[m] : `Standard (${Q.MODE_LABEL[quiz.defaultMode] || 'Reihum'})`);
  const inherit = Q.isTeamKind(cat.team) ? ['der Kategorie', cat.team] : Q.isTeamKind(board.team) ? ['des Boards', board.team] : null;
  const teamNow = () => (D.team === 'off' ? null : Q.isTeamKind(D.team) ? D.team : inherit ? inherit[1] : null);

  const sheet = openSheet({
    title: `${cat.name || 'Kategorie'} – Frage ${r + 1}`,
    wide: true,
    body: `<form class="stack qform" data-sheet-form="question" autocomplete="off" novalidate>
      <div class="qform-row">
        <label class="field small"><span>Punkte</span><input name="value" type="number" inputmode="numeric" min="0" step="50" value="${D.value}"></label>
        <label class="field"><span>Wer antwortet</span><select name="mode">${['', ...Q.MODES]
          .map((m) => `<option value="${m}" ${D.mode === m ? 'selected' : ''}>${modeLabel(m)}</option>`)
          .join('')}</select></label>
        <label class="field small"><span>Timer</span><select name="time">${TIMES.map((t) => `<option value="${t}" ${Number(D.time) === t ? 'selected' : ''}>${t ? `${t} s` : 'Aus'}</option>`).join('')}</select></label>
      </div>
      <p class="hint" data-mode-help></p>
      <details class="qform-section"${D.team || D.prize || inherit ? ' open' : ''}><summary class="qform-sub">Team-Frage und versteckter Joker</summary>
        <div class="stack-tight">
          <label class="field"><span>Team-Frage</span><select name="team">
            <option value="">${inherit ? `Wie Einstellung ${inherit[0]}: ${esc(Q.TEAM_SHORT[inherit[1]])}` : 'Nein – jede Person für sich'}</option>
            ${inherit ? `<option value="off" ${D.team === 'off' ? 'selected' : ''}>Nein – hier jede Person für sich</option>` : ''}
            ${Object.entries(Q.TEAM_SHORT).map(([k, l]) => `<option value="${k}" ${D.team === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
          <p class="hint" data-team-help></p>
          <label class="field"><span>Versteckter Joker hinter dieser Frage</span><select name="prize">
            <option value="">Keiner</option>
            ${Q.JOKER_IDS.map((j) => `<option value="${j}" ${D.prize === j ? 'selected' : ''}>Joker „${esc(Q.JOKERS[j].name)}“</option>`).join('')}
            <option value="duel" ${D.prize === 'duel' ? 'selected' : ''}>Duell-Joker (gibt es nur hier)</option></select></label>
          <p class="hint">Niemand sieht vorher, dass hier ein Joker liegt. Wer die Frage richtig beantwortet, bekommt ihn. Liegen mehrere richtig, bekommen ihn alle mit den meisten Punkten.</p>
        </div></details>
      <div class="segmented qtype" role="radiogroup" aria-label="Art der Frage">${Q.QTYPES.map(
        (t) => `<button type="button" class="seg${D.type === t ? ' on' : ''}" data-sa="type" data-type="${t}" aria-pressed="${D.type === t}">${Q.QTYPE_LABEL[t]}</button>`
      ).join('')}</div>
      <label class="field"><span>Frage <span class="muted">– darf leer bleiben, wenn unten ein Bild, Video oder Ton dabei ist</span></span><textarea name="question" rows="3" maxlength="600" data-autofocus>${esc(D.question)}</textarea></label>
      <div class="stack" data-part="answer"></div>
      <label class="field"><span>Notiz für dich <span class="muted">– siehst nur du, schon während der Frage</span></span><textarea name="note" rows="2" maxlength="600" placeholder="z. B. Quelle: Lolalytics, alle Ränge, letzte 30 Tage">${esc(D.note || '')}</textarea></label>
      <section class="qform-section"><h3 class="qform-sub">Bild, Video oder Ton zur Frage</h3><div class="stack-tight" data-part="media"></div></section>
      <details class="qform-section"${(D.hints || []).length ? ' open' : ''}><summary class="qform-sub">Hinweise – mit jedem sinken die Punkte</summary>
        <div class="stack" data-part="hints"></div></details>
      <details class="qform-section"${D.solutionMedia ? ' open' : ''}><summary class="qform-sub">Bild, Video oder Ton zur Lösung</summary>
        <div class="stack">
          <div class="stack-tight"><span class="field-label">Wird zusammen mit „Lösung allen zeigen“ gezeigt</span><div class="stack-tight" data-part="solmedia"></div></div>
        </div></details>
      <div class="sheet-actions qform-actions">
        <button class="btn primary" type="button" data-sa="done">Fertig</button>
        <button class="btn secondary" type="button" data-sa="next">Nächste Frage ${ICON.right}</button>
        <button class="btn ghost danger" type="button" data-sa="clear">Frage leeren</button>
        <button class="btn ghost" type="button" data-sa="discard">Änderungen verwerfen</button>
      </div>
      <p class="hint">Wird beim Schließen automatisch gespeichert. Strg + Enter springt zur nächsten Frage.</p>
      <input type="file" hidden data-file accept="image/*,audio/*,video/*">
      <input type="file" hidden data-files accept="image/*" multiple>
    </form>`,
    onAction(action, btn, sh) {
      collect();
      if (action === 'type') {
        D.type = btn.dataset.type;
        sh.el.querySelectorAll('[data-sa="type"]').forEach((b) => {
          b.classList.toggle('on', b === btn);
          b.setAttribute('aria-pressed', String(b === btn));
        });
        renderAnswer();
      }
      if (action === 'opt-add' && D.options.length < LIMITS.options) {
        D.options.push('');
        renderAnswer();
        const inp = sh.el.querySelector(`[name="opt${D.options.length - 1}"]`);
        if (inp) inp.focus();
      }
      if (action === 'opt-del' && D.options.length > 2) {
        D.options.pop();
        if (Number(D.correct) >= D.options.length) D.correct = 0;
        renderAnswer();
      }
      if (action === 'tiermode') {
        D.tiers = { ...(D.tiers || Q.normalizeTiers(null)), mode: btn.dataset.mode === 'abs' ? 'abs' : 'pct' };
        renderAnswer();
      }
      if (action === 'tier-add') {
        const t = D.tiers || Q.normalizeTiers(null);
        const last = t.steps[t.steps.length - 1] || { d: 0, p: 100 };
        const d = Number(String(last.d).replace(',', '.')) || 0;
        D.tiers = { ...t, steps: [...t.steps, { d: d ? d * 2 : 10, p: Math.max(5, Math.round((Number(last.p) || 20) / 2)) }] };
        renderAnswer();
      }
      if (action === 'tier-del') {
        const t = D.tiers || Q.normalizeTiers(null);
        D.tiers = { ...t, steps: t.steps.filter((_, i) => i !== Number(btn.dataset.i)) };
        renderAnswer();
      }
      if (action === 'tol') {
        const mode = btn.dataset.tol;
        D.tolerance = mode === 'none' ? null : { value: (D.tolerance && D.tolerance.value) || (mode === 'pct' ? 10 : 1), mode };
        renderAnswer();
      }
      if (action === 'pick-file') {
        const input = sh.el.querySelector('[data-file]');
        input.dataset.part = btn.dataset.part;
        input.click();
      }
      if (action === 'show-link') {
        const box = sh.el.querySelector(`[data-linkbox="${btn.dataset.part}"]`);
        box.hidden = false;
        box.querySelector('input').focus();
      }
      if (action === 'media-del') {
        setMediaOf(btn.dataset.part, null);
        renderMedia(btn.dataset.part);
      }
      if (action === 'gal-add') {
        const input = sh.el.querySelector('[data-files]');
        input.dataset.part = btn.dataset.part;
        input.click();
      }
      if (action === 'gal-move' || action === 'gal-del') {
        collect();
        const m = mediaOf(btn.dataset.part);
        if (!m || m.kind !== 'gallery') return;
        const i = Number(btn.dataset.i);
        const items = [...m.items];
        if (action === 'gal-del') items.splice(i, 1);
        else {
          const j = i + Number(btn.dataset.d);
          if (j < 0 || j >= items.length) return;
          [items[i], items[j]] = [items[j], items[i]];
        }
        setMediaOf(btn.dataset.part, items.length ? { ...m, items } : null);
        renderMedia(btn.dataset.part);
      }
      if (action === 'crop') cropPart(btn.dataset.part, btn.dataset.i);
      if (action === 'hint-view') {
        collect();
        D.hintView = btn.dataset.v === 'grid' ? 'grid' : 'list';
        renderHints();
      }
      if (action === 'hint-add' && D.hints.length < LIMITS.hints) {
        D.hints.push({ text: '', media: null });
        renderHints();
        const inp = sh.el.querySelector(`[name="hint${D.hints.length - 1}"]`);
        if (inp) inp.focus();
      }
      if (action === 'hint-del') {
        D.hints.splice(Number(btn.dataset.i), 1);
        renderHints();
      }
      if (action === 'hint-up') {
        const i = Number(btn.dataset.i);
        if (i > 0) [D.hints[i - 1], D.hints[i]] = [D.hints[i], D.hints[i - 1]];
        renderHints();
      }
      if (action === 'done') sh.close();
      if (action === 'next') {
        goNext = true;
        sh.close();
      }
      if (action === 'discard') {
        discard = true;
        sh.close();
      }
      if (action === 'clear') {
        confirmDialog({ title: 'Frage leeren?', text: 'Text, Antworten, Hinweise und Medien dieser Frage werden gelöscht. Die Punkte bleiben.', ok: 'Leeren', danger: true }).then((ok) => {
          if (!ok) return;
          const qz = editorQuiz();
          qz.boards[E.board].categories[c].questions[r] = blankQuestion(D.value);
          save(qz);
          discard = true;
          sh.close();
        });
      }
    },
    onSubmit(form, sh) {
      sh.close();
    },
    onInput(t) {
      if (t.name === 'mode' || t.name === 'team') {
        collect();
        updateModeHelp();
      }
      if (t.name === 'scoring') {
        collect();
        if (D.scoring === 'tiers' && !D.tiers) D.tiers = Q.normalizeTiers(null);
        renderAnswer();
      }
      if (t.name === 'value' || t.name === 'hintCost') {
        collect();
        const lad = sheet.el.querySelector('[data-ladder]');
        if (lad) lad.textContent = `Punkte im Spiel: ${hintLadder(D)}`;
      }
    },
    onClose() {
      if (!discard) {
        collect();
        const qz = editorQuiz();
        if (qz && qz.boards[E.board] && qz.boards[E.board].categories[c]) {
          qz.boards[E.board].categories[c].questions[r] = finalize(D);
          save(qz);
        }
      }
      renderEditor();
      if (goNext) {
        const qz = editorQuiz();
        const bd = qz && qz.boards[E.board];
        if (!bd) return;
        let nc = c;
        let nr = r + 1;
        if (nr >= (bd.categories[nc] ? bd.categories[nc].questions.length : 0)) {
          nc += 1;
          nr = 0;
        }
        if (bd.categories[nc] && bd.categories[nc].questions[nr]) setTimeout(() => openQuestionEditor(api, nc, nr), 0);
      }
    },
  });

  const form = sheet.el.querySelector('form');

  function collect() {
    const f = form.elements;
    D.value = f.value.value;
    D.mode = f.mode.value;
    D.time = Number(f.time.value) || 0;
    D.question = f.question.value;
    D.note = f.note.value;
    D.team = f.team.value;
    D.prize = f.prize.value;
    if (D.type === 'choice') {
      D.options = D.options.map((_, i) => (f[`opt${i}`] ? f[`opt${i}`].value : D.options[i]));
      const checked = form.querySelector('input[name="correct"]:checked');
      if (checked) D.correct = Number(checked.value);
    } else if (D.type === 'estimate') {
      if (f.number) D.numberText = f.number.value;
      if (f.unit) D.unit = f.unit.value;
      if (f.scoring) D.scoring = f.scoring.value;
      if (f.tierD0 && D.tiers) {
        D.tiers = {
          ...D.tiers,
          steps: D.tiers.steps.map((x, i) => ({
            d: f[`tierD${i}`] ? Q.parseNumber(f[`tierD${i}`].value) : x.d,
            p: f[`tierP${i}`] ? Math.round(Number(String(f[`tierP${i}`].value).replace(',', '.'))) : x.p,
          })),
        };
      }
      if (D.tolerance && f.tolValue) {
        const v = Q.parseNumber(f.tolValue.value);
        D.tolerance = v > 0 ? { ...D.tolerance, value: v } : D.tolerance;
      }
    } else {
      if (f.answer) D.answer = f.answer.value;
      if (f.accept) D.accept = f.accept.value;
    }
    D.hints = D.hints.map((h, i) => ({ ...h, text: f[`hint${i}`] ? f[`hint${i}`].value : h.text }));
    if (f.hintCost) D.hintCost = Number(f.hintCost.value) > 0 ? Math.round(Number(f.hintCost.value)) : 0;
    ['media', 'solmedia', ...D.hints.map((_, i) => `hint${i}`)].forEach((part) => {
      const m = mediaOf(part);
      if (!m) return;
      if (m.kind === 'gallery') {
        form.querySelectorAll(`[data-gcap][data-part="${part}"]`).forEach((inp) => {
          const it = m.items[Number(inp.dataset.gcap)];
          if (it) it.caption = inp.value.trim().slice(0, 80);
        });
        return;
      }
      const s = form.querySelector(`[data-mt="start"][data-part="${part}"]`);
      const e = form.querySelector(`[data-mt="end"][data-part="${part}"]`);
      if (s) {
        const v = parseTime(s.value);
        if (Number.isFinite(v)) m.start = v;
      }
      if (e) {
        const v = parseTime(e.value);
        if (Number.isFinite(v)) m.end = v > m.start ? v : 0;
      }
      const ap = part === 'media' && form.querySelector('[data-autoplay]');
      if (ap) m.autoplay = ap.checked;
      const kind = form.querySelector(`[data-kind="${part}"]`);
      if (kind) m.kind = kind.value;
    });
  }

  function updateModeHelp() {
    const m = form.elements.mode.value || quiz.defaultMode;
    const team = teamNow();
    form.elements.mode.disabled = !!team;
    sheet.el.querySelector('[data-mode-help]').textContent = team
      ? team === 'relay'
        ? 'Team-Frage: Es wird gebuzzert – antworten muss aber jemand anderes aus dem Team.'
        : 'Team-Frage: Alle antworten gleichzeitig, gewertet wird pro Team.'
      : Q.MODE_HELP[m] || '';
    const th = sheet.el.querySelector('[data-team-help]');
    if (th) th.textContent = team ? Q.TEAM_KINDS[team] + '.' : 'Teams bildest du im Spiel (auslosen oder selbst einteilen).';
  }

  function renderAnswer() {
    setHTML(sheet.el.querySelector('[data-part="answer"]'), answerPartHTML(D));
    updateTolPreview();
  }

  /** Zeigt unter dem Fehlerbereich, welche Zahlen genau noch als richtig zählen. */
  function updateTolPreview() {
    const out = sheet.el.querySelector('[data-tol-preview]');
    if (!out) return;
    const f = form.elements;
    const target = f.number ? Q.parseNumber(f.number.value) : NaN;
    const unit = f.unit ? f.unit.value.trim() : '';
    const u = (n) => `${Q.fmtNumber(n)}${unit ? (unit === '%' ? ' %' : ' ' + unit) : ''}`;
    const mode = D.tolerance ? D.tolerance.mode : 'none';
    const tv = f.tolValue ? Q.parseNumber(f.tolValue.value) : NaN;
    if (!Number.isFinite(target)) {
      out.textContent = 'Trag oben die richtige Zahl ein, dann siehst du hier, was noch als richtig zählt.';
      return;
    }
    if (mode === 'none') {
      out.textContent = `Richtig ist nur genau ${u(target)}.`;
      return;
    }
    if (!(tv > 0)) {
      out.textContent = 'Gib beim Fehlerbereich eine Zahl größer als 0 ein.';
      return;
    }
    const r = Q.tolRange(target, { mode, value: tv });
    const how = mode === 'pct' ? `${Q.fmtNumber(tv)} % von ${Q.fmtNumber(target)} = ± ${Q.fmtNumber(r.delta)}. ` : '';
    out.innerHTML = `${esc(how)}Als richtig zählt alles von <strong>${esc(u(r.lo))}</strong> bis <strong>${esc(u(r.hi))}</strong>.`;
  }

  /** Medium eines Bereichs: 'media' (Frage), 'solmedia' (Lösung) oder 'hint0', 'hint1' … */
  function mediaOf(part) {
    if (part === 'media') return D.media;
    if (part === 'solmedia') return D.solutionMedia;
    const m = /^hint(\d+)$/.exec(part || '');
    return m && D.hints[Number(m[1])] ? D.hints[Number(m[1])].media || null : null;
  }

  function setMediaOf(part, v) {
    if (part === 'media') D.media = v;
    else if (part === 'solmedia') D.solutionMedia = v;
    else {
      const m = /^hint(\d+)$/.exec(part || '');
      if (m && D.hints[Number(m[1])]) D.hints[Number(m[1])] = { ...D.hints[Number(m[1])], media: v };
    }
  }

  function renderHints() {
    const box = sheet.el.querySelector('[data-part="hints"]');
    box.innerHTML = hintsPartHTML(D);
    D.hints.forEach((h, i) => renderMedia(`hint${i}`));
    renderHintPreview();
  }

  async function renderMedia(part) {
    const m = mediaOf(part);
    const box = sheet.el.querySelector(`[data-part="${part}"]`);
    box.innerHTML = mediaPartHTML(m, part);
    if (m) {
      const html = await previewHTML(m);
      const pv = sheet.el.querySelector(`[data-preview="${part}"]`);
      if (!pv || mediaOf(part) !== m) return; // inzwischen geändert
      pv.innerHTML = html || '<p class="hint">Keine Vorschau möglich.</p>';
      if (m.kind === 'gallery') {
        // Bilder ohne bekannte Größe: Größe nachtragen (für das Originalformat im Spiel)
        watchGridImages(pv, (i, w, h) => {
          const it = m.items[i];
          if (it && !(it.w > 0 && it.h > 0)) Object.assign(it, { w, h });
        });
        loadThumbs(box);
      } else if (m.kind === 'image' && !(m.w > 0 && m.h > 0)) {
        const img = pv.querySelector('img');
        const note = () => img.naturalWidth && mediaOf(part) === m && Object.assign(m, { w: img.naturalWidth, h: img.naturalHeight });
        if (img && img.complete) note();
        else if (img) img.addEventListener('load', note, { once: true });
      }
      if (/^hint\d+$/.test(part)) renderHintPreview();
    }
  }

  /** Kleine Bilder in der Liste zum Sortieren. */
  async function loadThumbs(box) {
    for (const img of box.querySelectorAll('img[data-thumb]')) {
      if (img.getAttribute('src') || !img.dataset.thumb) continue;
      const url = await localUrl(img.dataset.thumb);
      if (url && img.isConnected) img.src = url;
    }
  }

  /** Vorschau der Hinweis-Kacheln: alle aufgedeckt, wie am Ende im Spiel. */
  let hintPreviewRun = 0;
  async function renderHintPreview() {
    const pv = sheet.el.querySelector('[data-hint-preview]');
    if (!pv || D.hintView !== 'grid') return;
    const run = ++hintPreviewRun;
    collect();
    const cells = await Promise.all(
      D.hints.map(async (h, i) => {
        const m = h.media;
        const span = h.span || '';
        if (!m) return { html: `<div class="gtext"><p>${esc(h.text || `Hinweis ${i + 1}`)}</p></div>`, span };
        const src = m.file ? await localUrl(m.file) : m.src;
        if (!src) return { html: '<div class="gtext"><p>Datei fehlt auf diesem Gerät</p></div>', span };
        return {
          html: mediaHTML({ ...m, src, file: null }, { key: `hp${i}`, native: true, label: `zu Hinweis ${i + 1}` }),
          caption: h.text,
          span,
          ar: m.w > 0 && m.h > 0 ? m.w / m.h : 0,
        };
      })
    );
    if (run !== hintPreviewRun || !pv.isConnected) return;
    pv.innerHTML = gridHTML(cells, D.hintLayout, { key: 'hint-preview', cls: ' qhint-grid' });
    watchGridImages(pv, (i, w, hgt) => {
      const m = D.hints[i] && D.hints[i].media;
      if (m && m.kind === 'image' && !(m.w > 0 && m.h > 0)) Object.assign(m, { w, h: hgt });
    });
  }

  /** Bild zuschneiden: einzelnes Bild eines Bereichs oder Bild i im Raster. */
  async function cropPart(part, idx) {
    collect();
    const m = mediaOf(part);
    if (!m) return;
    const hint = /^hint(\d+)$/.exec(part);
    const it = m.kind === 'gallery' ? m.items[Number(idx)] : m;
    if (!it) return;
    const tile =
      m.kind === 'gallery'
        ? tileRatio(m.layout, it.span)
        : hint && D.hintView === 'grid'
          ? tileRatio(D.hintLayout, (D.hints[Number(hint[1])] || {}).span)
          : 0;
    const res = await cropImage(it, { tile });
    if (!res || !sheet.el.isConnected) return;
    const now = mediaOf(part);
    if (m.kind === 'gallery') {
      if (now !== m || m.items[Number(idx)] !== it) return;
      m.items[Number(idx)] = res;
    } else if (now === m) setMediaOf(part, res);
    else return;
    renderMedia(part);
  }

  form.addEventListener('change', (e) => {
    const t = e.target;
    if (t.dataset.link) {
      const url = t.value.trim();
      if (!url) return;
      if (!isHttps(url)) return toast('Der Link muss mit https:// anfangen.');
      const kind = linkKind(url);
      const m = normalizeMedia({ src: url, kind: kind || 'image', start: kind === 'youtube' ? youtubeStart(url) : 0 });
      if (!m) return toast('Mit diesem Link kann die Quizwand nichts anfangen.');
      collect();
      setMediaOf(t.dataset.link, m);
      renderMedia(t.dataset.link);
      if (!kind) toast('Stell unten ein, ob der Link ein Bild, Video oder Ton ist.');
    }
    if (t.dataset.kind) collect();
    if (t.dataset.gl || t.dataset.gspan != null) {
      collect();
      const m = mediaOf(t.dataset.part);
      if (!m || m.kind !== 'gallery') return;
      if (t.dataset.gl) m.layout = normalizeLayout({ ...m.layout, [t.dataset.gl]: t.value });
      else if (m.items[Number(t.dataset.gspan)]) m.items[Number(t.dataset.gspan)].span = t.value === 'normal' ? '' : t.value;
      renderMedia(t.dataset.part);
    }
    if (t.dataset.gcap != null) {
      collect();
      const pv = sheet.el.querySelector(`[data-preview="${t.dataset.part}"]`);
      const m = mediaOf(t.dataset.part);
      if (pv && m && m.kind === 'gallery') previewHTML(m).then((html) => {
        if (mediaOf(t.dataset.part) !== m || !pv.isConnected) return;
        pv.innerHTML = html;
        watchGridImages(pv);
      });
    }
    if (t.dataset.hl) {
      collect();
      D.hintLayout = normalizeLayout({ ...D.hintLayout, [t.dataset.hl]: t.value }, { shape: 'landscape' });
      renderHints();
    }
    if (t.dataset.hspan != null) {
      collect();
      const h = D.hints[Number(t.dataset.hspan)];
      if (h) h.span = t.value === 'normal' ? '' : t.value;
      renderHintPreview();
    }
  });

  form.querySelector('[data-files]').addEventListener('change', async (e) => {
    const input = e.target;
    const files = [...(input.files || [])];
    const part = input.dataset.part || 'media';
    input.value = '';
    if (!files.length) return;
    collect();
    const had = mediaOf(part);
    const before = had ? (had.kind === 'gallery' ? had.items.length : had.kind === 'image' ? 1 : 0) : 0;
    const room = GALLERY_MAX - before;
    if (files.length > room) toast(`Höchstens ${GALLERY_MAX} Bilder pro Frage – ${files.length - room} ${files.length - room === 1 ? 'bleibt' : 'bleiben'} weg.`);
    const box = sheet.el.querySelector(`[data-part="${part}"]`);
    box.innerHTML = '<p class="hint">Bilder werden vorbereitet …</p>';
    const added = [];
    let skipped = 0;
    for (const file of files.slice(0, Math.max(0, room))) {
      try {
        const p = await prepareFile(file);
        if (p.kind !== 'image') {
          skipped += 1;
          continue;
        }
        const rec = await putFile({ blob: p.blob, name: p.name, mime: p.mime });
        added.push({ kind: 'image', src: '', file: rec.id, name: rec.name, size: rec.size, start: 0, end: 0, autoplay: true, ...(p.w > 0 && p.h > 0 ? { w: p.w, h: p.h } : {}) });
      } catch (err) {
        skipped += 1;
        toast(err.message || 'Ein Bild konnte nicht gespeichert werden.');
      }
    }
    if (skipped) toast(`${skipped} ${skipped === 1 ? 'Datei ist kein Bild und bleibt' : 'Dateien sind keine Bilder und bleiben'} weg.`);
    // Stand jetzt (nicht von vorher): erst danach die neuen Bilder anhängen
    const now = mediaOf(part);
    const base = now ? (now.kind === 'gallery' ? now.items : now.kind === 'image' ? [now] : null) : [];
    if (base && added.length) {
      setMediaOf(part, { kind: 'gallery', items: [...base, ...added].slice(0, GALLERY_MAX), layout: now && now.kind === 'gallery' ? now.layout : normalizeLayout(null) });
    }
    renderMedia(part);
  });

  form.querySelector('[data-file]').addEventListener('change', async (e) => {
    const input = e.target;
    const file = input.files && input.files[0];
    const part = input.dataset.part || 'media';
    input.value = '';
    if (!file) return;
    const box = sheet.el.querySelector(`[data-part="${part}"]`);
    box.innerHTML = '<p class="hint">Datei wird vorbereitet …</p>';
    try {
      const prepared = await prepareFile(file);
      const rec = await putFile({ blob: prepared.blob, name: prepared.name, mime: prepared.mime });
      collect();
      const m = { kind: prepared.kind, src: '', file: rec.id, name: rec.name, size: rec.size, start: 0, end: 0, autoplay: true };
      if (prepared.kind === 'image' && prepared.w > 0 && prepared.h > 0) Object.assign(m, { w: prepared.w, h: prepared.h });
      setMediaOf(part, m);
    } catch (err) {
      toast(err.message || 'Die Datei konnte nicht gespeichert werden.');
    }
    renderMedia(part);
  });

  form.addEventListener('input', (e) => {
    if (['number', 'unit', 'tolValue'].includes(e.target.name)) updateTolPreview();
  });

  form.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      collect();
      goNext = true;
      sheet.close();
    } else if (e.key === 'Enter' && e.target.tagName === 'INPUT' && e.target.type !== 'checkbox') {
      e.preventDefault();
    }
  });

  updateModeHelp();
  renderAnswer();
  renderMedia('media');
  renderMedia('solmedia');
  renderHints();
}

// ---------- Duelle ----------

const duelsOf = (quiz) => {
  if (!quiz.duels || typeof quiz.duels !== 'object') quiz.duels = blankDuels();
  if (!Array.isArray(quiz.duels.lists)) quiz.duels.lists = [];
  if (!Array.isArray(quiz.duels.questions)) quiz.duels.questions = [];
  return quiz.duels;
};
const DUEL_SECONDS = [5, 8, 10, 15, 20, 30, 45, 60];
const itemsOf = (text) => [...new Set(String(text || '').split('\n').map((x) => x.trim().slice(0, 120)).filter(Boolean))].slice(0, LIMITS.duelItems);

function duelListCard(l, i) {
  const n = (l.items || []).length;
  return `<li class="duel-card">
    <div class="qform-row">
      <label class="field grow"><span>Thema</span><input data-d="ltitle" data-i="${i}" maxlength="120" value="${esc(l.title || '')}" placeholder="z. B. Pokémon der 1. Generation"></label>
      <label class="field small"><span>Sekunden pro Zug</span><select data-d="lsec" data-i="${i}">${DUEL_SECONDS.map((x) => `<option value="${x}" ${Number(l.seconds) === x ? 'selected' : ''}>${x} s</option>`).join('')}</select></label>
    </div>
    <label class="field"><span>Einträge – einer pro Zeile <span class="muted" data-d-count="${i}">(${n})</span></span>
      <textarea data-d="litems" data-i="${i}" rows="${Math.min(10, Math.max(4, n + 1))}" placeholder="Bisasam&#10;Bisaknosp&#10;Bisaflor">${esc((l.items || []).join('\n'))}</textarea></label>
    <div class="row-wrap"><button class="btn ghost danger" data-action="quiz:dl-del" data-i="${i}">${ICON.trash} Aufzählung löschen</button></div>
  </li>`;
}

function duelQuestionCard(q, i) {
  const type = Q.QTYPES.includes(q.type) ? q.type : 'text';
  let answer = '';
  if (type === 'choice') {
    const opts = Array.from({ length: 4 }, (_, k) => (q.options || [])[k] || '');
    answer = `<fieldset class="stack-tight"><legend class="field-label">Antworten – markier die richtige</legend><ol class="opt-edit">${opts
      .map(
        (o, k) => `<li><label class="opt-radio"><input type="radio" name="dqc${i}" data-d="qcorrect" data-i="${i}" value="${k}" ${Number(q.correct) === k ? 'checked' : ''} aria-label="Antwort ${'ABCD'[k]} ist richtig"><span class="opt-letter">${'ABCD'[k]}</span></label>
        <input data-d="qopt" data-i="${i}" data-o="${k}" maxlength="200" value="${esc(o)}" placeholder="Antwort ${'ABCD'[k]}" aria-label="Antwort ${'ABCD'[k]}"></li>`
      )
      .join('')}</ol></fieldset>`;
  } else if (type === 'estimate') {
    answer = `<div class="qform-row"><label class="field"><span>Richtige Zahl</span><input data-d="qnum" data-i="${i}" inputmode="decimal" value="${q.number != null ? esc(String(q.number).replace('.', ',')) : ''}"></label>
      <label class="field"><span>Einheit</span><input data-d="qunit" data-i="${i}" maxlength="30" value="${esc(q.unit || '')}"></label></div>
      <p class="hint">Wer näher dran ist, gewinnt.</p>`;
  } else {
    answer = `<label class="field"><span>Antwort</span><input data-d="qans" data-i="${i}" maxlength="300" value="${esc(q.answer || '')}"></label>`;
  }
  return `<li class="duel-card">
    <div class="segmented" role="radiogroup" aria-label="Art der Frage">${Q.QTYPES.map(
      (t) => `<button type="button" class="seg${type === t ? ' on' : ''}" data-action="quiz:dq-type" data-i="${i}" data-type="${t}" aria-pressed="${type === t}">${Q.QTYPE_LABEL[t]}</button>`
    ).join('')}</div>
    <label class="field"><span>Frage</span><textarea data-d="qtext" data-i="${i}" rows="2" maxlength="600">${esc(q.question || '')}</textarea></label>
    ${answer}
    <div class="row-wrap"><button class="btn ghost danger" data-action="quiz:dq-del" data-i="${i}">${ICON.trash} Frage löschen</button></div>
  </li>`;
}

export function renderDuels(el = document.querySelector('.view-quiz-e-duels')) {
  const quiz = editorQuiz();
  if (!quiz || !el) return;
  const d = duelsOf(quiz);
  setHTML(slot(el, 'lists'), d.lists.length ? d.lists.map(duelListCard).join('') : '<li class="empty-note">Noch keine Aufzählung.</li>');
  setHTML(slot(el, 'questions'), d.questions.length ? d.questions.map(duelQuestionCard).join('') : '<li class="empty-note">Noch keine Duell-Frage.</li>');
}

screens['quiz:e-duels'] = {
  key: () => `${E.quizId}`,
  mount(el, api) {
    const quiz = editorQuiz();
    if (!quiz) {
      el.innerHTML = `${api.topbar({ back: 'quiz:library-back', title: 'Duelle' })}<main class="screen"><p class="lead">Dieses Quiz gibt es nicht mehr.</p></main>`;
      return;
    }
    el.innerHTML = `${api.topbar({ back: 'quiz:e-duels-back', title: 'Duelle' })}<main class="screen editor duel-editor">
      <div class="stack-tight"><h1>Duelle</h1>
        <p class="muted">Duelle gibt es am Spielende – für alle, die einen Duell-Joker haben. Den Joker gibt es nur versteckt hinter einer Frage (im Frage-Editor unter „Team-Frage und versteckter Joker“). Wer herausfordert, setzt Punkte; wer gewinnt, nimmt sie der anderen Person ab.</p></div>
      <section class="stack"><h2>Aufzählungen</h2>
        <p class="hint">Beide nennen abwechselnd etwas aus der Liste. Du deckst Genanntes mit einem Tipp auf. Wer nichts mehr weiß oder zu lange braucht, verliert.</p>
        <ol class="duel-cards" data-slot="lists"></ol>
        <div class="row-wrap"><button class="btn secondary" data-action="quiz:dl-add">${ICON.plus} Aufzählung</button></div></section>
      <section class="stack"><h2>Duell-Fragen</h2>
        <p class="hint">Normale Fragen nur fürs Duell. Beide antworten gleichzeitig, du entscheidest.</p>
        <ol class="duel-cards" data-slot="questions"></ol>
        <div class="row-wrap"><button class="btn secondary" data-action="quiz:dq-add">${ICON.plus} Duell-Frage</button></div></section>
      <p class="hint"><span data-slot="saved">Änderungen werden automatisch gespeichert.</span></p>
    </main>`;
    const onEdit = (e) => {
      const t = e.target;
      const qz = editorQuiz();
      if (!qz || !t.dataset.d) return;
      const d = duelsOf(qz);
      const i = Number(t.dataset.i);
      const l = d.lists[i];
      const q = d.questions[i];
      if (t.dataset.d === 'ltitle' && l) l.title = t.value.slice(0, 120);
      if (t.dataset.d === 'lsec' && l) l.seconds = Number(t.value) || 10;
      if (t.dataset.d === 'litems' && l) {
        l.items = itemsOf(t.value);
        const c = el.querySelector(`[data-d-count="${i}"]`);
        if (c) c.textContent = `(${l.items.length})`;
      }
      if (q) {
        if (t.dataset.d === 'qtext') q.question = t.value.slice(0, 600);
        if (t.dataset.d === 'qans') q.answer = t.value.slice(0, 300);
        if (t.dataset.d === 'qunit') q.unit = t.value.slice(0, 30);
        if (t.dataset.d === 'qnum') {
          const n = Q.parseNumber(t.value);
          q.number = Number.isFinite(n) ? n : null;
          q.answer = q.number != null ? `${Q.fmtNumber(q.number)}${q.unit ? ' ' + q.unit : ''}` : '';
        }
        if (t.dataset.d === 'qopt') {
          q.options = Array.from({ length: 4 }, (_, k) => (q.options || [])[k] || '');
          q.options[Number(t.dataset.o)] = t.value.slice(0, 200);
          q.answer = q.options[Number(q.correct) || 0] || '';
        }
        if (t.dataset.d === 'qcorrect') {
          q.correct = Number(t.value) || 0;
          q.answer = (q.options || [])[q.correct] || '';
        }
      }
      E.pending = qz;
      clearTimeout(E.saveTimer);
      E.saveTimer = setTimeout(() => save(qz), 350);
    };
    el.addEventListener('input', onEdit);
    el.addEventListener('change', (e) => e.target.dataset.d && (e.target.type === 'radio' || e.target.tagName === 'SELECT') && onEdit(e));
    renderDuels(el);
  },
  update() {},
};

/** Aufzählung, wie sie ins Spiel geht: nur mit Einträgen. */
export const playableLists = (quiz) => ((quiz && quiz.duels && quiz.duels.lists) || []).map((l, i) => ({ ...l, i })).filter((l) => (l.items || []).length);
/** Duell-Frage, wie sie ins Spiel geht: leere Auswahl-Antworten fallen weg, die richtige bleibt markiert. */
export function playableDuelQuestion(q) {
  if (!q || !String(q.question || '').trim()) return null;
  if (q.type !== 'choice') return q;
  const kept = (q.options || []).map((o, i) => [String(o || '').trim(), i]).filter(([o]) => o);
  const at = kept.findIndex(([, i]) => i === Number(q.correct));
  if (kept.length < 2 || at < 0) return null;
  return { ...q, options: kept.map(([o]) => o), correct: at, answer: kept[at][0] };
}
export const playableQuestions = (quiz) =>
  ((quiz && quiz.duels && quiz.duels.questions) || []).map((q, i) => ({ q: playableDuelQuestion(q), i })).filter((x) => x.q);

// ---------- Aktionen ----------

function boardSizeOps(board) {
  const rows = rowsOf(board);
  return {
    addCat() {
      if (board.categories.length >= LIMITS.cats) return toast(`Mehr als ${LIMITS.cats} Kategorien passen nicht aufs Board.`);
      const n = rows || 4;
      board.categories.push({ name: `Kategorie ${board.categories.length + 1}`, questions: Array.from({ length: n }, (_, r) => blankQuestion(rows ? rowValue(board, r) : (r + 1) * 100)) });
      return true;
    },
    async delCat(ci = board.categories.length - 1) {
      const cat = board.categories[ci];
      if (!cat) return false;
      if (cat.questions.some((x) => Q.isFilled(x))) {
        const ok = await confirmDialog({ title: `„${cat.name}“ entfernen?`, text: 'Die Fragen dieser Kategorie gehen verloren.', ok: 'Entfernen', danger: true });
        if (!ok) return false;
      }
      board.categories.splice(ci, 1);
      return true;
    },
    addRow() {
      if (!board.categories.length) return toast('Leg zuerst eine Kategorie an.');
      if (rows >= LIMITS.rows) return toast(`Mehr als ${LIMITS.rows} Fragen pro Kategorie gehen nicht.`);
      const last = rows ? rowValue(board, rows - 1) : 0;
      const step = rows > 1 ? last - rowValue(board, rows - 2) || 100 : 100;
      board.categories.forEach((c) => {
        while (c.questions.length < rows) c.questions.push(blankQuestion(rowValue(board, c.questions.length)));
        c.questions.push(blankQuestion(last + step));
      });
      return true;
    },
    async delRow() {
      if (rows <= 1) return false;
      if (board.categories.some((c) => Q.isFilled(c.questions[rows - 1]))) {
        const ok = await confirmDialog({ title: 'Letzte Zeile entfernen?', text: 'Die Fragen in der letzten Zeile gehen verloren.', ok: 'Entfernen', danger: true });
        if (!ok) return false;
      }
      board.categories.forEach((c) => c.questions.splice(rows - 1));
      return true;
    },
  };
}

const withQuiz = (fn) => async (api, btn) => {
  const q = editorQuiz();
  if (!q) return;
  const changed = await fn(q, q.boards[E.board], btn, api);
  if (changed) {
    save(q);
    renderEditor();
  }
};

Object.assign(actions, {
  'quiz:library': (api) => api.navigate({ game: ID, view: 'library' }),
  'quiz:library-back': (api) => {
    flushEditor();
    E.quizId = null;
    api.navigate({ game: ID, view: 'library' });
  },
  'quiz:new': (api) => {
    const quiz = newQuiz();
    saveQuiz(quiz);
    E.quizId = quiz.id;
    E.board = 0;
    api.navigate({ game: ID, view: 'editor' });
  },
  'quiz:edit': (api, btn) => {
    E.quizId = btn.dataset.id;
    E.board = 0;
    api.navigate({ game: ID, view: 'editor' });
  },
  'quiz:import': () => {
    const input = $('[data-slot="file"]');
    if (input) input.click();
  },
  'quiz:sample': (api) => {
    addSample();
    toast('Beispiel-Quiz geladen.');
    api.render();
  },
  'quiz:more': (api, btn) => {
    const quiz = getQuiz(btn.dataset.id);
    if (!quiz) return;
    openSheet({
      title: quiz.title,
      body: `<div class="sheet-actions"><button class="btn secondary" data-sa="export">Als Datei exportieren</button>
        <button class="btn secondary" data-sa="copy">Kopie anlegen</button>
        <button class="btn ghost danger" data-sa="delete">Löschen</button></div>`,
      async onAction(action, b2, sh) {
        sh.close();
        if (action === 'export') {
          try {
            downloadFile(fileName(quiz), await exportQuiz(quiz));
          } catch (err) {
            toast('Export hat nicht geklappt: ' + (err.message || err));
          }
        }
        if (action === 'copy') {
          saveQuiz({ ...JSON.parse(JSON.stringify(quiz)), id: makeId(), title: `${quiz.title} (Kopie)` });
          api.render();
        }
        if (action === 'delete') {
          const ok = await confirmDialog({ title: `„${quiz.title}“ löschen?`, text: 'Das Quiz ist danach von diesem Gerät weg – mit seinen Bildern, Videos und Tönen. Exportier es vorher, wenn du es behalten willst.', ok: 'Löschen', danger: true });
          if (ok) {
            deleteQuiz(quiz.id);
            api.render();
          }
        }
      },
    });
  },
  'quiz:e-board': (api, btn) => {
    E.board = Number(btn.dataset.b);
    renderEditor();
  },
  'quiz:e-add-board': withQuiz((q, board) => {
    if (q.boards.length >= LIMITS.boards) return toast(`Mehr als ${LIMITS.boards} Boards gehen nicht.`);
    const rows = rowsOf(board) || 4;
    const values = Array.from({ length: rows }, (_, r) => rowValue(board, r));
    q.boards.push(blankBoard(q.boards.length + 1, { cats: board.categories.length || 5, rows, values }));
    E.board = q.boards.length - 1;
    return true;
  }),
  'quiz:e-board-menu': (api) => {
    const q = editorQuiz();
    if (!q) return;
    openSheet({
      title: q.boards[E.board].title || `Board ${E.board + 1}`,
      body: `<div class="sheet-actions">
        <button class="btn secondary" data-sa="dup">${ICON.copy} Board kopieren</button>
        ${E.board > 0 ? `<button class="btn secondary" data-sa="left">${ICON.left} Nach vorn</button>` : ''}
        ${E.board < q.boards.length - 1 ? `<button class="btn secondary" data-sa="right">${ICON.right} Nach hinten</button>` : ''}
        ${q.boards.length > 1 ? `<button class="btn ghost danger" data-sa="delete">${ICON.trash} Board löschen</button>` : ''}</div>`,
      async onAction(action, b2, sh) {
        sh.close();
        const qz = editorQuiz();
        const i = E.board;
        if (action === 'dup') {
          if (qz.boards.length >= LIMITS.boards) return toast(`Mehr als ${LIMITS.boards} Boards gehen nicht.`);
          const copy = JSON.parse(JSON.stringify(qz.boards[i]));
          copy.title = `${copy.title} (Kopie)`.slice(0, 60);
          qz.boards.splice(i + 1, 0, copy);
          E.board = i + 1;
        }
        if (action === 'left' || action === 'right') {
          const j = action === 'left' ? i - 1 : i + 1;
          [qz.boards[i], qz.boards[j]] = [qz.boards[j], qz.boards[i]];
          E.board = j;
        }
        if (action === 'delete') {
          const ok = await confirmDialog({ title: `„${qz.boards[i].title}“ löschen?`, text: 'Alle Fragen auf diesem Board gehen verloren.', ok: 'Löschen', danger: true });
          if (!ok) return;
          qz.boards.splice(i, 1);
          E.board = Math.max(0, i - 1);
        }
        save(qz);
        renderEditor();
      },
    });
  },
  'quiz:e-cats': withQuiz(async (q, board, btn) => {
    const ops = boardSizeOps(board);
    return Number(btn.dataset.d) > 0 ? ops.addCat() : ops.delCat();
  }),
  'quiz:e-rows': withQuiz(async (q, board, btn) => {
    const ops = boardSizeOps(board);
    return Number(btn.dataset.d) > 0 ? ops.addRow() : ops.delRow();
  }),
  'quiz:e-cat-menu': (api, btn) => {
    const q = editorQuiz();
    const ci = Number(btn.dataset.c);
    const board = q && q.boards[E.board];
    if (!board || !board.categories[ci]) return;
    const curTeam = Q.isTeamKind(board.categories[ci].team) ? board.categories[ci].team : '';
    openSheet({
      title: board.categories[ci].name || `Kategorie ${ci + 1}`,
      body: `<div class="stack-tight"><span class="field-label">Erklärung zur Kategorie</span>
        <p class="hint">${String(board.categories[ci].intro || '').trim() ? `„${esc(String(board.categories[ci].intro).slice(0, 90))}${String(board.categories[ci].intro).length > 90 ? ' …' : ''}“` : 'Noch keine. Sie erscheint im Spiel bei allen, bevor die erste Frage der Kategorie aufgeht – z. B. wie ein Soundboard funktioniert.'}</p>
        <div class="row-wrap"><button class="btn secondary" data-sa="intro">${String(board.categories[ci].intro || '').trim() ? 'Erklärung bearbeiten' : 'Erklärung schreiben'}</button></div></div>
      <div class="stack-tight"><span class="field-label">Team-Fragen in dieser Kategorie</span>
        <div class="row-wrap">${[['', 'Keine'], ...Object.entries(Q.TEAM_SHORT)]
          .map(([k, l]) => `<button class="btn ${curTeam === k ? 'primary' : 'secondary'}" data-sa="team" data-team="${k}" aria-pressed="${curTeam === k}">${esc(l)}</button>`)
          .join('')}</div>
        <p class="hint">Gilt für alle Fragen der Kategorie. Einzelne Fragen kannst du im Frage-Editor anders einstellen.</p></div>
      <div class="sheet-actions">
        ${ci > 0 ? `<button class="btn secondary" data-sa="left">${ICON.left} Nach links</button>` : ''}
        ${ci < board.categories.length - 1 ? `<button class="btn secondary" data-sa="right">${ICON.right} Nach rechts</button>` : ''}
        <button class="btn ghost danger" data-sa="delete">${ICON.trash} Kategorie entfernen</button></div>`,
      async onAction(action, b2, sh) {
        sh.close();
        const qz = editorQuiz();
        const bd = qz.boards[E.board];
        if (action === 'intro') return openIntroEditor(ci);
        if (action === 'team') bd.categories[ci].team = Q.isTeamKind(b2.dataset.team) ? b2.dataset.team : '';
        if (action === 'left' || action === 'right') {
          const j = action === 'left' ? ci - 1 : ci + 1;
          [bd.categories[ci], bd.categories[j]] = [bd.categories[j], bd.categories[ci]];
        }
        if (action === 'delete' && !(await boardSizeOps(bd).delCat(ci))) return;
        save(qz);
        renderEditor();
      },
    });
  },
  'quiz:e-question': (api, btn) => openQuestionEditor(api, Number(btn.dataset.c), Number(btn.dataset.r)),
  'quiz:e-duels': (api) => {
    flushEditor();
    api.navigate({ game: ID, view: 'duels' });
  },
  'quiz:e-duels-back': (api) => {
    flushEditor();
    api.navigate({ game: ID, view: 'editor' });
  },
  'quiz:dl-add': () => duelEdit((d) => {
    if (d.lists.length >= LIMITS.duelLists) return toast(`Mehr als ${LIMITS.duelLists} Aufzählungen gehen nicht.`);
    d.lists.push(blankDuelList());
    return 'list';
  }),
  'quiz:dq-add': () => duelEdit((d) => {
    if (d.questions.length >= LIMITS.duelQuestions) return toast(`Mehr als ${LIMITS.duelQuestions} Duell-Fragen gehen nicht.`);
    d.questions.push(blankDuelQuestion());
    return 'question';
  }),
  'quiz:dl-del': (api, btn) => duelEdit(async (d) => {
    const l = d.lists[Number(btn.dataset.i)];
    if (!l) return false;
    if ((l.title || l.items.length) && !(await confirmDialog({ title: 'Aufzählung löschen?', text: l.title || `${l.items.length} Einträge`, ok: 'Löschen', danger: true }))) return false;
    d.lists.splice(Number(btn.dataset.i), 1);
    return true;
  }),
  'quiz:dq-del': (api, btn) => duelEdit(async (d) => {
    const q = d.questions[Number(btn.dataset.i)];
    if (!q) return false;
    if (q.question && !(await confirmDialog({ title: 'Duell-Frage löschen?', text: q.question.slice(0, 80), ok: 'Löschen', danger: true }))) return false;
    d.questions.splice(Number(btn.dataset.i), 1);
    return true;
  }),
  'quiz:dq-type': (api, btn) => duelEdit((d) => {
    const q = d.questions[Number(btn.dataset.i)];
    if (!q || q.type === btn.dataset.type) return false;
    q.type = Q.QTYPES.includes(btn.dataset.type) ? btn.dataset.type : 'text';
    if (q.type === 'choice' && (!Array.isArray(q.options) || q.options.length < 4)) q.options = [...(q.options || []), '', '', '', ''].slice(0, 4);
    q.answer = q.type === 'choice' ? (q.options || [])[q.correct] || '' : q.type === 'estimate' ? '' : q.answer || '';
    return true;
  }),
});

/** Erklärung einer Kategorie schreiben. */
function openIntroEditor(ci) {
  const qz = editorQuiz();
  const cat = qz && qz.boards[E.board] && qz.boards[E.board].categories[ci];
  if (!cat) return;
  openSheet({
    title: `Erklärung: ${cat.name || `Kategorie ${ci + 1}`}`,
    wide: true,
    body: `<form class="stack" data-sheet-form="intro" novalidate>
      <label class="field"><span>So funktioniert die Kategorie</span>
        <textarea name="intro" rows="7" maxlength="2000" placeholder="z. B. Ihr hört ein Geräusch aus einem Spiel. Wer zuerst weiß, welcher Charakter es macht, buzzert. Ihr dürft nur einmal raten." data-autofocus>${esc(cat.intro || '')}</textarea></label>
      <p class="hint">Erscheint bei allen, bevor die erste Frage dieser Kategorie aufgeht – erst danach kommt die Joker-Runde. Ob sie nur beim ersten Mal, jedes Mal oder nie kommt, stellst du im Spiel unter Regeln ein. Leere Zeile = neuer Absatz.</p>
      <div class="sheet-actions"><button class="btn primary" type="submit">Speichern</button>${cat.intro ? '<button class="btn ghost danger" type="button" data-sa="clear">Erklärung löschen</button>' : ''}</div></form>`,
    onSubmit(form, sh) {
      const q2 = editorQuiz();
      const c2 = q2 && q2.boards[E.board] && q2.boards[E.board].categories[ci];
      if (!c2) return sh.close();
      c2.intro = String(form.intro.value || '').replace(/\r\n?/g, '\n').trim().slice(0, 2000);
      save(q2);
      sh.close();
      renderEditor();
    },
    onAction(action, b2, sh) {
      if (action !== 'clear') return;
      const q2 = editorQuiz();
      const c2 = q2 && q2.boards[E.board] && q2.boards[E.board].categories[ci];
      if (c2) c2.intro = '';
      save(q2);
      sh.close();
      renderEditor();
    },
  });
}

async function duelEdit(fn) {
  flushEditor();
  const quiz = editorQuiz();
  if (!quiz) return;
  const res = await fn(duelsOf(quiz));
  if (!res) return;
  save(quiz);
  renderDuels();
  if (res === 'list' || res === 'question') {
    const all = document.querySelectorAll(`.view-quiz-e-duels [data-slot="${res === 'list' ? 'lists' : 'questions'}"] .duel-card`);
    const last = all[all.length - 1];
    const inp = last && last.querySelector('input, textarea');
    if (inp) inp.focus();
  }
}

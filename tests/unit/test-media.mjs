// Unit-Tests für mehrere Bilder (Raster), Zuschnitt-Daten und Hinweis-Kacheln
// (cd tests && node --test unit/test-media.mjs)
import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../../games/quiz/library.js';
import * as M from '../../games/quiz/media.js';
import * as Q from '../../games/quiz/logic.js';

const img = (n, extra = {}) => ({ kind: 'image', file: `f${n}`, name: `b${n}.png`, size: 10, ...extra });

test('Raster: nur Bilder, höchstens 12, Einstellungen bereinigt', () => {
  const raw = {
    kind: 'gallery',
    layout: { shape: 'square', cols: 3, fit: 'contain', labels: 'num', junk: 1 },
    items: [img(1), { kind: 'video', file: 'v1' }, 'https://example.org/a.png', 'https://example.org/b.mp4', { items: [img(9)] }, ...Array.from({ length: 15 }, (_, i) => img(i + 10))],
  };
  const m = L.normalizeMedia(raw);
  assert.equal(m.kind, 'gallery');
  assert.equal(m.items.length, M.GALLERY_MAX);
  assert.ok(m.items.every((it) => it.kind === 'image'));
  assert.equal(m.items[1].src, 'https://example.org/a.png');
  assert.ok(!m.items.some((it) => /\.mp4$/.test(it.src) || it.file === 'v1'), 'Videos bleiben draußen');
  assert.deepEqual(m.layout, { shape: 'square', cols: 3, fit: 'contain', labels: 'num' });
  assert.equal(L.normalizeMedia({ kind: 'gallery', items: [] }), null);
  assert.equal(L.normalizeMedia({ bilder: [img(1)] }).kind, 'gallery'); // deutscher Schlüssel
});

test('Bild-Extras: Größe, Original nur bei eigener Datei, Zuschnitt nur mit Original', () => {
  const a = L.normalizeMedia(img(1, { w: 800, h: 600, orig: 'o1', crop: { x: -1, y: 0.2, w: 2, h: 0.5 }, span: 'wide', caption: 'x'.repeat(100) }));
  assert.equal(a.w, 800);
  assert.equal(a.orig, 'o1');
  assert.deepEqual(a.crop, { x: 0, y: 0.2, w: 1, h: 0.5 });
  assert.equal(a.span, 'wide');
  assert.equal(a.caption.length, 80);
  const b = L.normalizeMedia({ kind: 'image', src: 'https://example.org/a.png', orig: 'o1', crop: { x: 0, y: 0, w: 1, h: 1 }, span: 'normal', w: -3 });
  assert.equal(b.orig, undefined);
  assert.equal(b.crop, undefined);
  assert.equal(b.span, undefined);
  assert.equal(b.w, undefined);
  const c = L.normalizeMedia(img(2, { crop: { x: 0, y: 0, w: 0.5, h: 0.5 } }));
  assert.equal(c.crop, undefined, 'ohne Original kein Zuschnitt');
  const v = L.normalizeMedia({ kind: 'video', file: 'v', w: 10, h: 10, caption: 'c' });
  assert.equal(v.w, undefined, 'Extras nur bei Bildern');
});

test('Hinweise: Raster wird zum ersten Bild, Größe bleibt; Lösung ohne Raster', () => {
  const hints = L.normalizeHints([{ text: 'a', media: { items: [img(1), img(2)] }, span: 'big' }, { text: 'b', span: 'quatsch' }]);
  assert.equal(hints[0].media.file, 'f1');
  assert.equal(hints[0].span, 'big');
  assert.equal(hints[1].span, undefined);
  const { quiz } = L.validateQuiz({
    boards: [{ categories: [{ name: 'K', questions: [
      { question: 'Q', answer: 'A', media: { items: [img(1), img(2, { orig: 'o2', crop: { x: 0, y: 0, w: 0.5, h: 0.5 } })] }, solutionMedia: { items: [img(3), img(4)] },
        hints: [{ text: 'h', media: img(5, { orig: 'o5' }) }], hintView: 'grid' },
      { question: 'Q2', answer: 'A2', hintView: 'grid' },
    ] }] }],
  });
  const q1 = quiz.boards[0].categories[0].questions[0];
  assert.equal(q1.media.kind, 'gallery');
  assert.equal(q1.solutionMedia.kind, 'image');
  assert.equal(q1.solutionMedia.file, 'f3');
  assert.equal(q1.hintView, 'grid');
  assert.equal(q1.hintLayout.shape, 'landscape');
  assert.equal(quiz.boards[0].categories[0].questions[1].hintView, 'list', 'ohne Hinweise keine Kacheln');
  assert.deepEqual(L.quizFileIds(quiz).sort(), ['f1', 'f2', 'f3', 'f5']);
  assert.deepEqual(L.quizFileIds(quiz, { originals: true }).sort(), ['f1', 'f2', 'f3', 'f5', 'o2', 'o5']);
});

test('mapMedia: Raster ohne Bilder fällt weg', () => {
  const g = { kind: 'gallery', items: [img(1), img(2)], layout: M.normalizeLayout(null) };
  assert.equal(L.mapMedia(g, () => null), null);
  assert.deepEqual(L.mapMedia(g, (m) => (m.file === 'f1' ? null : m)).items.map((m) => m.file), ['f2']);
  assert.equal(L.mapMedia(img(1), (m) => ({ ...m, file: 'x' })).file, 'x');
});

test('Raster-HTML: Größen nur bei fester Form und mindestens 2 Spalten', () => {
  const cells = [{ html: 'a', span: 'wide', ar: 2 }, { html: 'b', span: 'big', caption: '<b>' }, { html: 'c' }];
  const auto = M.gridHTML(cells, { shape: 'auto' }, { key: 'k' });
  assert.ok(!/span-wide|span-big/.test(auto));
  assert.match(auto, /--ar:2\.0000/);
  const sq = M.gridHTML(cells, { shape: 'square', cols: 3, labels: 'abc' }, { key: 'k' });
  assert.match(sq, /span-wide/);
  assert.match(sq, /data-tar="1"/);
  assert.match(sq, />C</);
  assert.match(sq, /&lt;b&gt;/, 'Unterschrift wird maskiert');
  const one = M.gridHTML(cells, { shape: 'square', cols: 1 }, { key: 'k' });
  assert.ok(!/span-wide/.test(one));
  assert.deepEqual(M.normalizeLayout({ shape: 'x' }, { shape: 'landscape' }).shape, 'landscape');
});

test('Aufdecken: Hinweis-Kacheln mit Form und Größen, Liste ohne', () => {
  const quiz = { boards: [{ categories: [{ name: 'K', questions: [{ value: 100, question: 'Q', answer: 'A' }] }] }] };
  const players = { a: { name: 'A', joinedAt: 1 }, b: { name: 'B', joinedAt: 2 } };
  let st = Q.newGame(quiz);
  st = Q.syncPlayers(st, players);
  st = Q.startGame(st, { now: 0, shuffle: false });
  const question = {
    value: 100, question: 'Q', answer: 'A', hintView: 'grid', hintLayout: { shape: 'square', cols: 2, fit: 'cover', labels: 'num' },
    hints: [{ text: 'eins' }, { text: 'zwei', span: 'wide' }],
  };
  const g = Q.reveal(st, { b: 0, c: 0, r: 0, question, now: 1 });
  assert.deepEqual(g.q.hintGrid.spans, ['', 'wide']);
  assert.equal(g.q.hintGrid.layout.shape, 'square');
  const l = Q.reveal(st, { b: 0, c: 0, r: 0, question: { ...question, hintView: 'list' }, now: 1 });
  assert.equal(l.q.hintGrid, undefined);
});

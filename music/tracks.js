// music/tracks.js – welche Musik in welchem Moment läuft (Dateien liegen daneben).
//
// Die Dateien sind auf gleiche Lautheit gebracht (−20 LUFS, nur lauter/leiser gedreht,
// nicht komprimiert). Neue Stücke: Datei hier ablegen und unten eintragen.
// dur: genaue Länge in Sekunden – alle Geräte rechnen damit, welches Stück gerade dran ist.
// credit: Pflichtangabe bei CC BY; steht in der App unter „Musik & Töne“.

export const SLOTS = {
  lobby: 'Lobby',
  board: 'Board',
  category: 'Kategorie-Erklärung',
  question: 'Frage',
  countdown: 'Countdown',
  duel: 'Duell',
};

/** Lautstärke je Moment (1 = volle Musiklautstärke). Bei Fragen leiser, damit man sich konzentrieren kann. */
export const SLOT_LEVEL = { lobby: 1, board: 0.9, category: 0.8, question: 0.5, countdown: 0.6, duel: 0.75 };

const PIXABAY = 'Pixabay-Lizenz';
const KM = (title) => `„${title}“ Kevin MacLeod (incompetech.com), lizenziert unter Creative Commons: By Attribution 3.0 – creativecommons.org/licenses/by/3.0/`;

export const TRACKS = [
  { id: 'and-so-it-goes', slot: 'lobby', title: 'And So It Goes', artist: 'Blue Dot Sessions', license: 'CC BY-NC 4.0', dur: 103.31,
    credit: '„And So It Goes“ Blue Dot Sessions (sessions.blue), lizenziert unter CC BY-NC 4.0 – creativecommons.org/licenses/by-nc/4.0/' },
  { id: 'as-i-figure', slot: 'lobby', title: 'As I Figure', artist: 'Kevin MacLeod', license: 'CC BY 3.0', dur: 216.87, credit: KM('As I Figure') },
  { id: 'off-to-osaka', slot: 'lobby', title: 'Off to Osaka', artist: 'Kevin MacLeod', license: 'CC BY 3.0', dur: 109.74, credit: KM('Off to Osaka') },
  { id: 'two-hour-delay', slot: 'lobby', title: '2 Hour Delay', artist: 'HoliznaCC0', license: 'CC0', dur: 132.00 },
  { id: 'winter-blues', slot: 'lobby', title: 'Winter Blues', artist: 'HoliznaCC0', license: 'CC0', dur: 223.48 },

  { id: 'quiz-music', slot: 'board', title: 'Quiz Music', artist: 'Melodigne', license: PIXABAY, dur: 160.31 },

  { id: 'happy-party', slot: 'category', title: 'Happy Party Theme', artist: 'gilzoide', license: 'CC0', dur: 48.04 },
  { id: 'happy-beat', slot: 'category', title: 'Happy Beat', artist: 'burabotti', license: 'CC0', dur: 32.03 },

  { id: 'private-eye', slot: 'question', title: 'Private Eye', artist: 'Kevin MacLeod', license: 'CC BY 3.0', dur: 75.96, credit: KM('Private Eye') },
  { id: 'thinking-time', slot: 'question', title: 'Thinking Time', artist: 'Music_For_Videos', license: PIXABAY, dur: 53.89 },

  { id: 'quiz-countdown', slot: 'countdown', title: 'Quiz Countdown', artist: 'PaoloArgento', license: PIXABAY, dur: 95.06 },
  { id: 'question-thinking-time', slot: 'countdown', title: 'Question Thinking Time', artist: 'Franzian-Deo', license: PIXABAY, dur: 91.72 },

  { id: 'quiz-test', slot: 'duel', title: 'Quiz Test', artist: 'Melodigne', license: PIXABAY, dur: 98.14 },
  { id: 'quiz-news', slot: 'duel', title: 'Quiz News Music', artist: 'Sonican', license: PIXABAY, dur: 96.60 },
  { id: 'sci-fi-trailer', slot: 'duel', title: 'Sci-Fi Action Trailer Music', artist: 'NiKneT_Art', license: PIXABAY, dur: 102.06 },
];

export const trackUrl = (t) => `music/${t.id}.mp3`;

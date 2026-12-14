// emotes/liste.js – die Emotes (Sticker), die man im Raum schicken kann.
//
// So kommt ein Emote dazu:
// 1. Bild in diesen Ordner legen (emotes/), am besten quadratisch, ca. 256 × 256 Pixel,
//    als .webp, .png oder .gif (bewegt geht auch). Durchsichtiger Hintergrund sieht am besten aus.
// 2. Unten einen Eintrag ergänzen:
//      { id: 'gg', name: 'GG', datei: 'gg.webp', gruppe: 'Gaming' },
//    id:     kurz, nur a–z, 0–9 und Bindestrich, höchstens 32 Zeichen, darf sich nie ändern
//            (so wird das Emote verschickt). Jede id nur einmal.
//    name:   wird beim Darüberfahren und für Screenreader angezeigt.
//    datei:  Dateiname in diesem Ordner.
//    gruppe: optional – Emotes mit gleicher Gruppe stehen zusammen (z. B. Memes, Anime, Gaming).
//
// Solange die Liste leer ist, gibt es im Raum keinen Emote-Knopf.

export const EMOTES = [];

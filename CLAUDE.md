# Spieleabend (Repository „Lagoon“)

Web-App (PWA) für Shys Freundesgruppe: „Wer bin ich“ und die Quizwand (Jeopardy). Läuft über GitHub Pages,
Daten in der Firebase Realtime Database. Das Repository ist öffentlich, und GitHub Pages veröffentlicht alles darin,
auch `tests/`.

- App: `index.html`, `app.js`, `core/`, `games/`, `style.css`, `sw.js` (Offline-Speicher), `database.rules.json`
- Spiellogik als reine Funktionen in `games/*/logic.js` (der Host-Browser rechnet, die anderen zeigen an)
- Tests: alles in `tests/`, siehe unten. Die App selbst lädt nichts aus `tests/`.

## Tests

Einmalig einrichten (Node ≥ 20, Python 3, Google Chrome, ffmpeg):

```bash
cd tests
npm ci
pip install -r requirements.txt     # Playwright, numpy, Pillow
python3 -m playwright install chrome   # nur falls Google Chrome fehlt
```

| Befehl (im Ordner `tests`) | Was |
|---|---|
| `npm run lint` | ESLint 8 über die App-Dateien |
| `npm run test:unit` | Unit-Tests (`node --test`): Logik, Datenbank-Regeln über targaryen, Musik/Effekt-Dateien |
| `bash run-e2e.sh` | alle Browser-Tests (dauert rund 15 Minuten) |
| `bash run-e2e.sh e2e19 locks` | nur diese Browser-Tests, Namen stehen in `run-e2e.sh` |
| `npm run server` | Test-Server von Hand starten (`http://localhost:8790/app/?dev`) |

- `run-e2e.sh` erzeugt fehlende Testdateien (`fixtures/make_fixtures.py`), startet einen frischen Test-Server und
  beendet ihn wieder. Logs und Screenshots landen in `tests/.output/` (nicht im Repository).
- Ein Browser-Test endet mit Exit-Code 1, sobald eine Prüfung scheitert. Einzeln: Server starten, dann
  `python3 e2e/e2e19.py`.
- Der Test-Server (`mock/mock-server.cjs`) liefert die App aus, ersetzt `config.js` und das Firebase-SDK durch
  Testversionen und prüft jeden Schreibzugriff gegen die echte `database.rules.json`.

## Neue Version

1. Ändern. Neue Dateien, die die App lädt, in `sw.js` bei `ASSETS` eintragen.
2. `VERSION` in `app.js` und `CACHE` in `sw.js` auf dieselbe neue Nummer setzen.
3. Hat sich `database.rules.json` geändert: in der README die Zeile „zuletzt in Version …“ anpassen und Shy ganz
   oben in der Antwort sagen, dass er die Regeln in der Firebase-Konsole neu einfügen und veröffentlichen muss.
   Das macht er von Hand.
4. Sichtbare Änderungen in der README beschreiben.
5. Lint, Unit-Tests und Browser-Tests laufen lassen, für die betroffenen Teile neue Tests ergänzen.
6. Committen als „Version X.Y.Z: …“, dann `git fetch origin main`, `git merge --ff-only origin/main`,
   `git push origin main`. Claude pusht direkt, Shy lädt nichts hoch und will keine ZIP-Dateien.

## Stolperfallen

- **`config.js`** enthält die echten Firebase-Werte. Nie durch eine Vorlage ersetzen und nie in ZIP-Dateien packen,
  das ist schon einmal passiert. Die Tests brauchen sie nicht.
- **Öffentlich:** Keine echten Quizfragen (Shys Quizze liegen nur lokal bei ihm), keine Gruppencodes, keine echten
  Emotes (die liegen in der Datenbank) und keine Zugangsdaten ins Repository. Testdaten sind erfunden. Testdateien,
  die zu groß sind oder fremde Inhalte ersetzen, erzeugt `fixtures/make_fixtures.py`.
- **Datenbank-Regeln** liest der Test-Server nur beim Start. Nach einer Änderung den Server neu starten.
- **`setHTML`** (core/ui.js) ersetzt den Inhalt nur, wenn sich der HTML-Text ändert. Videos und Kameras werden
  deshalb über Platzhalter neu eingehängt, und Animationen dürfen nur bei echten Zustandsänderungen starten.
- **Buzzer:** Ein Klick kurz nach dem Öffnen zählt als Frühstart. Tests warten deshalb vor dem Buzzern.
- **Textsuche in Tests** findet auch versteckten Text, zum Beispiel aus dem Regel-Bereich. Nach dem genauen
  Hinweistext suchen, nicht nach einem Satzteil.
- **Google Chrome statt Chromium:** Das Chromium von Playwright spielt keine MP4-Videos (H.264). Die Tests starten
  Chrome über `channel='chrome'`, ein anderer Pfad geht über `CHROME_PATH`.
- **Wackelige Zeiten:** Läuft die ganze Reihe, scheitert selten ein Test an der Zeitabstimmung (z. B. Buzzer-Staffel
  in e2e7). Erst einzeln wiederholen, bevor du einen Fehler in der App suchst.
- **ESLint bleibt bei Version 8** mit der alten Konfiguration (`tests/eslint.json`, `--no-eslintrc`). Version 9
  braucht eine andere Konfigurationsdatei.
- Beim Push meldet GitHub, dass das Repository umgezogen ist. Das ist harmlos.

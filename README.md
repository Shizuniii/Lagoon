# Spieleabend

Eure eigene Spiele-App für die Gruppe. Läuft als installierbare App auf Android, iPhone und PC, und nur ihr kommt rein.

Drin sind zwei Spiele:

- **Wer bin ich?** – Zettel auf der Stirn, mit Charakteren, die ihr euch gegenseitig aussucht.
- **Quizwand** – Fragen-Board im Jeopardy-Stil mit Buzzer. Du moderierst, die anderen raten.

Weitere Spiele lassen sich später einbauen. Sie erscheinen dann als neue Karte auf der Startseite.

> Dieses Paket ersetzt das frühere `werbinich`-Paket. „Wer bin ich?“ ist hier komplett enthalten, du brauchst nur noch dieses Repository.

---

## So funktioniert die App

Wer die App installiert und einmal den Gruppencode eingegeben hat, ist in der Gruppe. Auf der Startseite stehen alle Spiele. Unter jedem Spiel siehst du die offenen Räume deiner Freunde und kommst mit **Beitreten** rein. Oder du öffnest selbst einen Raum; wer ihn öffnet, leitet das Spiel.

Schließt du die App oder ist das Netz kurz weg, landest du beim nächsten Öffnen wieder in deinem Raum. Verwaiste Räume räumt die App selbst auf.

**Emotes** – in jedem Raum (Wer bin ich und Quizwand) gibt es oben neben dem Menü einen Knopf mit Smiley. Darüber schickst du ein Emote wie einen Sticker: Es taucht bei allen im Raum kurz am Rand auf, mit deinem Namen darunter, und verschwindet wieder. Es fängt keine Klicks ab, beim Buzzern stört es also nicht.

- Gegen Spam: Nach jedem Emote kurz warten (3 Sekunden, der Ring am Knopf zeigt es), höchstens 5 in 30 Sekunden, und pro Person ist immer nur eins zu sehen. Die Datenbank-Regeln lassen auch mit Tricks höchstens eins alle 2 Sekunden durch.
- **Bei mir ausblenden** (im Emote-Fenster) gilt nur für dich. Wer den Raum leitet, kann Emotes mit **Für alle ausschalten** für den ganzen Raum abschalten und wieder einschalten.
- Welche Emotes es gibt, legt der Gruppenbesitzer in der App fest (siehe **Emotes hinzufügen**). Solange es keine gibt, gibt es keinen Emote-Knopf. Zum Ausprobieren ohne echte Emotes: die App mit `?dev` am Ende der Adresse öffnen, dann gibt es ein paar Platzhalter.

### Wer bin ich?

1. **Raum öffnen**, die anderen treten bei. Wer den Raum öffnet, ist Admin.
2. Der Admin legt das Thema fest, auf zwei Arten:
   - **Ein Thema für alle:** mit **Thema würfeln** oder selbst eingetippt (die Themenliste schlägt beim Tippen passende Themen vor).
   - **Jede Person ein eigenes:** Für jede Person ein Thema aus der Liste wählen, selbst eintippen oder mit dem Würfel daneben würfeln. Leer gelassen wird beim Start gewürfelt, **Freie Wahl** heißt: alles erlaubt. Wer für jemanden aussucht, sieht dessen Thema, und in der Raterunde steht es unter jedem Zettel.

   Unter „Aus welchen Bereichen gewürfelt wird“ stellst du ein, welche Themen der Würfel nimmt (z. B. nur Gaming und Internet). Ohne Thema ist alles erlaubt.
3. Unter **Wer sucht für wen aus?** sehen alle schon in der Lobby, wer wem einen Charakter gibt. Niemand bekommt sich selbst. Der Admin kann **Jetzt neu auslosen** und einstellen, ob die Zuteilung **jede Runde neu ausgelost** wird oder bleibt.
4. **Runde starten.** Jede Person schreibt einen Charakter auf den Zettel der zugeteilten Person, auf Wunsch mit Hinweis wie „aus Elden Ring“ und mit **Bild** (freiwillig): **Bei Google suchen** öffnet die Bildersuche mit dem Namen. Dort Rechtsklick aufs Bild → **Bild kopieren**, zurück in die App und **Strg+V**. Hineinziehen, **Datei wählen** oder **Bildlink einfügen** gehen auch. Das Bild wird auf deinem Gerät verkleinert und klebt dann auf dem Zettel.
5. Sobald alle ihren Zettel aufgeklebt haben, beginnt die Raterunde. Alle sehen die Zettel der anderen, nur den eigenen nicht. Die Reihenfolge ist zufällig.
6. Der Admin tippt auf **Nächster**, **Zurück** oder **Erraten**. Wer erraten hat, bekommt einen Platz und wird ab dann übersprungen. Wer dran ist, kann den Zug auch selbst beenden.
7. Wenn alle erraten haben oder der Admin die Runde beendet, gibt es die Auflösung mit Platzierung.

Außerdem: Aufgeben, eigene Notizen („männlich? kein Mensch“), Warnung bei doppelten Charakteren, Ton und Vibration, wenn du dran bist. Ist der Admin offline, kann jemand anderes **Admin übernehmen**. Wer mitten in einer Runde dazukommt, schaut zu und spielt ab der nächsten mit. Kommt jemand dazu oder geht, passt sich die Zuteilung an; die übrigen Paare bleiben, wie sie waren.

**Themen für die nächste Runde** lassen sich jederzeit einstellen, auch mitten in einer Runde (Link unten bzw. in der Leiste). Die laufende Runde bleibt dabei, wie sie ist.

**Rechte verteilen:** Tipp in der Lobby auf eine Person. Als Admin kannst du ihr einzeln Rechte geben: **Runden steuern** (starten, abbrechen, beenden, Nächster/Zurück/Erraten), **Themen einstellen** (Themen und Zuteilung) und **Leute entfernen**. Wer Rechte hat, bekommt ein kleines Schild neben dem Namen. Den Raum schließen und Rechte vergeben kann nur der Admin. Die Rechte gelten für diesen Raum.

**Themenliste:** Unter **Themenliste** (auf der Startseite bei Wer bin ich oder in der Lobby) siehst du alle Themen. Als Gruppenbesitzer kannst du dort Themen hinzufügen, ändern, löschen und neue Bereiche anlegen. Die Liste liegt in eurer Datenbank und gilt dauerhaft für alle. Ein selbst eingetipptes Thema übernimmst du mit **Dieses Thema dauerhaft in die Themenliste aufnehmen** direkt in den Bereich „Eigene Themen“. **Eingebaute Liste wiederherstellen** holt die ursprünglichen Themen zurück.

Den eigenen Zettel kann man auch mit Tricks nicht auslesen. Die Datenbank gibt ihn erst heraus, wenn du erraten oder aufgegeben hast.

### Quizwand

Du bist Host und moderierst, die anderen spielen. Als Host spielst du nicht mit, weil du die Lösungen siehst.

**Quiz vorbereiten**

Startseite → Quizwand → **Quiz hosten**. Unter **Meine Quizze** kannst du:

- **Neues Quiz** anlegen und im Editor füllen,
- eine Quiz-Datei mit **Datei importieren** laden,
- das **Beispiel-Quiz** laden, um alles einmal auszuprobieren.

Im Editor:

- **Boards** stehen oben als Reiter. Ein Quiz kann mehrere haben, die nacheinander gespielt werden (z. B. erst ein LoL-Board, dann eins zu Gaming allgemein). Über **⋮ Board** kopierst, verschiebst oder löschst du ein Board. Ein Board kann normale, doppelte oder dreifache Punkte geben.
- **Größe:** Bei „Kategorien“ und „Fragen pro Kategorie“ stellst du mit − und + ein, wie groß das Board ist (bis 8 × 10). Neue Boards starten mit 5 Kategorien und den Punkten 100, 200, 300, 400.
- **Punkte:** Die Zahl links neben jeder Zeile gilt für die ganze Zeile. Einzelne Fragen kannst du in der Frage selbst anders bewerten.
- **Kategorien** benennst du direkt im Kopf der Spalte; über **⋮** verschiebst oder entfernst du sie.
- Jedes Feld zeigt, was drin ist: Art der Frage, Modus, Timer, Medium. Fehlt noch etwas (z. B. die Antwort), ist es orange markiert.

Tipp auf ein Feld, um die Frage zu schreiben. Der Fragetext darf auch leer bleiben, wenn ein Bild, Video oder Ton dabei ist (z. B. „Wer ist das?“ als Kategorie und nur ein Bild):

- **Freitext** (die anderen tippen die Antwort), **Auswahl** (2 bis 6 Antworten, eine richtig) oder **Schätzfrage** (eine Zahl, siehe unten),
- weitere Antworten, die auch zählen (z. B. „UdSSR“ neben „Sowjetunion“),
- wer antwortet (siehe Fragemodi) und auf Wunsch ein **Timer** für diese Frage,
- **Bild, Video oder Ton** als eigene Datei oder als Link, auch YouTube, oder **mehrere Bilder** als Raster (siehe unten),
- **Hinweise** (bis zu 6), jeder mit Text und auf Wunsch eigenem Bild, Video oder Ton – untereinander oder als Kacheln (siehe unten),
- eine Notiz, die nur du siehst, und ein Medium, das mit der Lösung erscheint.

Mit **Nächste Frage** (oder Strg + Enter) springst du gleich zum Feld darunter. Gespeichert wird automatisch, auch beim Schließen.

**Spielen**

1. Bei deinem Quiz auf **Hosten**. Der Raum erscheint bei deinen Freunden auf der Startseite.
2. Alle treten bei. Du siehst den Ping jeder Person, kannst die Reihenfolge mischen oder per Hand ändern und die Regeln einstellen.
3. **Spiel starten.** Ab jetzt merkt sich die App, wer dran ist, und zählt die Punkte.
4. Wer dran ist, sagt dir ein Feld, und du öffnest es. Willst du, dass alle selbst auf ihr Feld tippen, stell unter **Regeln** „Wer öffnet die Fragen?“ auf **Wer dran ist**.
5. Die Frage erscheint bei allen. Bei dir steht zusätzlich **Lösung (nur du)**.
6. Je nach Modus antwortet eine Person oder alle. Die Antwort kann eingetippt, ausgewählt oder einfach im Discord gesagt werden. Im letzten Fall tippst du direkt auf **Richtig** oder **Falsch**.
7. Bei eingetippten Antworten zeigt die App erst einen Vorschlag: wer richtig liegt und wie sich die Punkte ändern würden. Du kannst jedes Häkchen umdrehen oder auf die Punktzahl tippen und selbst Punkte festlegen. Erst mit **Übernehmen** zählt es.
8. Danach auf Wunsch **Lösung allen zeigen**, dann **Zurück zum Board**. Die nächste Person ist automatisch dran.

Erledigte Felder sind auf dem Board eingedrückt und dunkel. Sie zeigen den durchgestrichenen Wert und darunter, wer gepunktet hat, jeweils in der Farbe der Person (bei Fragen für alle bis zu drei Namen, sonst „+N“). Hat niemand gepunktet, steht dort „niemand“.

Ist ein Board durch, geht es mit **Nächstes Board** weiter. **Spiel beenden** zeigt den Endstand mit Platzierung. Mit **Weiterspielen** geht es danach doch noch weiter.

**Fragemodi** – pro Frage einstellbar. Fragen ohne eigenen Modus nutzen den Standard des Quiz.

| Modus | Wer antwortet |
|---|---|
| Reihum | Wer dran ist. Ist die Antwort falsch, geht es so weiter, wie du es eingestellt hast: Buzzer für alle (Standard), nächste Person oder die Frage ist weg. |
| Buzzer | Alle dürfen buzzern, die schnellste Reaktion antwortet. Liegt sie falsch, ist der Buzzer für die anderen wieder offen. Am Buzzer sieht man: gedrückt (grau mit Haken und Zeit), dann grün „DRAN!“ oder rot „nicht dran“. |
| Solo | Nur wer dran ist. Niemand kann die Frage wegschnappen. |
| Alle | Alle antworten gleichzeitig, jede richtige Antwort bekommt die Punkte. |

**Zusatzregeln** – alle aus, bis du sie einschaltest. Du kannst sie auch mitten im Spiel ändern; die Mitspieler sehen in der Lobby, was gilt.

- Falsche Antwort kostet Punkte: die Hälfte oder den vollen Wert
- Minuspunkte erlaubt (sonst bleibt niemand unter 0)
- Wegschnappen bringt nur die Hälfte
- Wer richtig antwortet, wählt die nächste Frage (statt einfach reihum)
- Frühstarter am Buzzer kurz sperren
- Antwortzeit: 10, 20 oder 30 Sekunden
- Team-Fragen: Punkte im Team teilen (siehe Teams)
- **Endspurt:** Die letzten 2, 3, 5 oder 10 Fragen jedes Boards zählen mehr – mal 1,5, 2 oder 3 oder plus 50 bis 300 Punkte. Alle sehen über dem Board „Endspurt!“, und die Felder sind markiert.
- **Königin/König der Kategorie:** Ist eine Kategorie fertig gespielt, bekommt am Spielende einen Bonus (100 bis 500 Punkte), wer dort allein die meisten Fragen richtig hat. Bei Gleichstand gibt es keinen. Die Krone steht im Kopf der Kategorie. Spielt ihr nach dem Ende weiter, wird der Bonus wieder abgezogen.

**Timer** – standardmäßig aus. Stellst du bei einer Frage einen Timer ein (10 bis 120 Sekunden), läuft er bei allen sichtbar mit. Als Host kannst du in jeder Phase einen Timer starten (10, 20 oder 30 Sekunden), ihn um 10 Sekunden verlängern oder verkürzen und ausschalten – auch nachträglich, z. B. wenn beim Buzzer niemand drückt. **Ist die Zeit um**, kann niemand mehr buzzern oder abgeben, und du entscheidest: **Frage beenden** (beim Buzzer: niemand hat sie) bzw. **Zur Auswertung**, oder **+10 s**, **+20 s**, **Ohne Timer weiter**. Soll die Frage bei Ablauf sofort enden, schalte unter Regeln „Zeit um: Frage sofort beenden“ ein.

**Teams** – für einzelne Fragen, ganze Kategorien oder ganze Boards (im Editor einstellen; eine Frage kann auch „jede Person für sich“ bleiben, obwohl ihre Kategorie Teams hat). Die Team-Ansicht und die Teamnummern neben den Namen erscheinen nur, wenn das Quiz Team-Fragen hat oder die Teams fest sind – die Nummern nur während einer Team-Frage.

| Team-Frage | So wird gewertet |
|---|---|
| Alle richtig | Das Team bekommt die Punkte nur, wenn alle im Team richtig liegen. |
| Anteilig | Die Punkte richten sich danach, wie viele im Team richtig liegen (die Hälfte richtig = halbe Punkte). |
| Gleiche Antwort | Alle im Team müssen dasselbe schreiben, z. B. „Lieblings-Pokémon?“. Eine Lösung brauchst du dafür nicht. |
| Buzzer-Staffel | Wer buzzert, antwortet nicht selbst: In 2er-Teams antwortet die andere Person, in größeren Teams wählt die buzzernde Person aus (sonst lost die App nach 12 Sekunden). Liegt das Team falsch, ist es bei der Frage raus. |

- **Teams bilden:** In der Lobby oder im Spiel unter **Teams**: auslosen (2er bis 6er-Teams), **neu auslosen** oder per Tipp auf eine Person verschieben oder tauschen – auch während eine Frage läuft. Mit **Teams behalten** bleiben sie für die nächsten Team-Fragen, sonst lost die App bei jeder Team-Frage neu. Gibt es noch keine Teams, lost sie bei der ersten Team-Frage aus.
- **Punkte bei Team-Fragen:** Jedes Mitglied bekommt die vollen Punkte. Mit der Regel **Punkte im Team teilen** bekommen bei 600 Punkten zwei Mitglieder je 300.
- **Feste Teams** (Schalter unter Teams, oder im Editor „Board als Teamspiel“): Ab jetzt spielt ihr als Team. Der Teamstand ist die Summe der Einzelpunkte, und alles, was ein Mitglied holt oder verliert, wird im Team aufgeteilt. Beim Auflösen wählst du: Jede Person behält ihre Punkte, oder die Teampunkte werden gleich aufgeteilt.
- In der Auswertung siehst du die Antworten nach Teams und kannst mit einem Tipp das ganze Team richtig oder falsch setzen.

**Versteckte Joker** – im Editor kannst du hinter eine Frage einen Joker legen. Niemand sieht ihn vorher. Wer die Frage richtig beantwortet, bekommt ihn (liegen mehrere richtig, alle mit den meisten Punkten). Hat niemand die Frage, ist er weg. Du siehst als Host in der Lösungsbox, dass dort einer liegt.

**Duelle** – den **Duell-Joker** gibt es nur versteckt hinter Fragen. Am Spielende kommen zuerst die Duelle: Wer einen Duell-Joker hat, fordert auf dem eigenen Gerät jemanden heraus und setzt Punkte (höchstens so viele, wie er selbst hat). Wer gewinnt, nimmt der anderen Person den Einsatz ab – höchstens so viel, wie sie hat. Duelle gehen nie ins Minus, auch wenn „Minuspunkte erlaubt“ an ist. Du wählst aus, was gespielt wird:

- **Aufzählung** (z. B. „Pokémon der 1. Generation“): Erst sehen alle das Thema und wer anfängt – die Zeit läuft erst, wenn du **Los** tippst (dann 3, 2, 1). Beide nennen abwechselnd etwas aus der Liste. Du tippst an, was genannt wurde – es erscheint bei allen, und die andere Person ist dran. Pro Zug läuft eine Zeit (im Editor einstellbar); du kannst sie pausieren, weiterlaufen lassen, ±5 Sekunden ändern, die Zeit pro Zug ändern oder bestimmen, wer dran ist. Ist eine Liste leer gespielt, nimmst du mit **Andere Aufzählung oder Frage** eine neue.
- **Duell-Frage:** eine normale Frage (Freitext, Auswahl oder Schätzung) nur fürs Duell. Beide antworten gleichzeitig, du siehst einen Vorschlag und zeigst dann Antworten und Lösung allen.
- Aufzählungen und Duell-Fragen legst du im Editor unter **Duelle** an. Übrige Duell-Joker verfallen, wenn du die Duelle beendest. Als Host kannst du auch für jemanden herausfordern und unter der Person Duell-Joker geben oder nehmen.

**Schätzfragen** – die Antwort ist eine Zahl („Wie viele Gemälde hat Van Gogh gemalt?“). Die Mitspieler tippen eine Zahl; „1.250“, „3,5“ und „12 Mio“ versteht die App.

- **Antwortet eine Person** (Reihum, Solo, Buzzer), zählt der **Fehlerbereich**: nur genau, ± eine Zahl (z. B. ± 100) oder ± Prozent (z. B. ± 10 %). Wer innerhalb liegt, liegt richtig.
- **Antworten alle** (Modus „Alle“), stellst du ein, wie gewertet wird: **Nächste Schätzung gewinnt** (bei Gleichstand alle gleich nahen), **Weiteste Schätzung verliert** (alle anderen gewinnen), **Alle im Fehlerbereich gewinnen** oder **Rangliste**: Alle bekommen Punkte – die nächste Schätzung alle, die weiteste am wenigsten (bei 4 Leuten 100 %, 75 %, 50 %, 25 %).
- **Stufen** (gilt auch, wenn nur eine Person antwortet): z. B. bis 10 % daneben volle Punkte, bis 20 % die Hälfte, bis 30 % ein Viertel. Abstand in Prozent oder als Zahl, bis zu 6 Stufen.
- Mit **Lösung allen zeigen** sehen alle die Zahl und alle Schätzungen, sortiert nach Abstand.

**Hinweise** – für Fragen, bei denen die Punkte mit jedem Hinweis sinken (z. B. „Welche Fähigkeit ist gemeint?“ oder ein Bild, das Stück für Stück größer wird).

- Die Frage selbst ist die erste Stufe und bringt die vollen Punkte. Jeden weiteren Hinweis deckst du im Spiel mit **Hinweis aufdecken** auf; vorher siehst nur du, was als Nächstes kommt.
- Mit jedem Hinweis sinkt der Wert der Frage für alle sichtbar. Standard sind gleich große Stufen: 400 Punkte mit 3 Hinweisen ergeben 400, 300, 200, 100. Im Editor kannst du stattdessen einen festen **Abzug pro Hinweis** eintragen. Auf einem Board mit doppelten Punkten verdoppelt sich alles.
- Aufdecken geht, solange jemand antworten kann (Buzzer offen, jemand antwortet oder alle tippen). Bei **Alle** behält jede Person den Wert von dem Moment, in dem sie abgegeben hat. Wer früher antwortet, bekommt also mehr.
- Abzüge für falsche Antworten richten sich nach dem aktuellen Wert, Joker wie Doppelt wirken auf den gesenkten Wert.
- Ist die Frage vorbei, kannst du mit **Übrige Hinweise zeigen** den Rest noch zeigen. An den Punkten ändert das nichts.
- **Als Kacheln** (im Editor bei den Hinweisen umschalten): Alle sehen von Anfang an die verdeckten Kacheln „Hinweis 1, 2, 3 …“, jedes Aufdecken öffnet die nächste. Eine Kachel zeigt das Bild des Hinweises mit dem Text als Unterschrift, oder nur den Text. Kachelform, Spalten, Nummern und die Größe jeder Kachel stellst du ein wie bei mehreren Bildern (siehe unten); die Vorschau im Editor zeigt alle Kacheln aufgedeckt. Bilder von Hinweisen kannst du mit **Wie Kachel** genau passend zuschneiden.

**Joker** – stellst du in der Lobby ein (0 bis 3 pro Person und Art, am Anfang alle 0). Dort legst du auch fest, **wann** Joker eingesetzt werden – das gilt dann für das ganze Spiel:

| | Joker-Runde | Auf dem Board |
|---|---|---|
| Wann | nach der Feldwahl, bevor die Frage aufgeht | auf dem Board, bevor jemand ein Feld wählt |
| Was man dabei schon weiß | Kategorie, Wert, Modus und Art der Frage | noch nichts über die nächste Frage |
| Passt ein Joker nicht | ist er gar nicht erst wählbar (steht mit Grund unter „Passen hier nicht“) | Joker, die nie passen können, sind gesperrt. Passt einer beim Aufdecken nicht zur Frage, bekommt die Person ihn automatisch zurück. |
| Zurücknehmen | – | geht, bis ein Feld gewählt ist |
| Neues Feld | ja | gibt es nicht (man wählt ja einfach ein anderes Feld) |

In beiden Arten gilt: **Pro Frage geht nur ein Joker, und pro Person nur einer auf einmal.** Wer zuerst einsetzt, bekommt ihn. Alle sehen eine kurze Ansage, und in der Punkteliste steht, was gerade wirkt (×2, Schild, „setzt aus“).

*Joker-Runde im Detail:* Die Runde dauert 12 Sekunden. Sie endet früher, wenn ein Joker eingesetzt ist (kurze Ansage, dann geht die Frage auf), wenn alle „Ohne Joker weiter“ gewählt haben oder wenn du **Frage jetzt aufdecken** tippst. Mit **+10 s** gibst du mehr Bedenkzeit. Hat niemand einen passenden Joker übrig, gibt es keine Joker-Runde.

*Auf dem Board im Detail:* Unter „Deine Joker“ einen antippen, bei Aussetzen die Person wählen, dann **Für die nächste Frage einsetzen**. Alle sehen sofort, dass für die nächste Frage ein Joker gilt; die anderen können dann keinen mehr einsetzen.

**Du als Host greifst ein** (auf die Person tippen → „Joker von …“):

- **Geben und nehmen** mit − und +.
- **Einsetzen** – für die laufende Frage oder, auf dem Board, für die nächste. Das geht auch, wenn die App den Joker für unpassend hält. Hat die Person keinen mehr, ist er geschenkt.
- **Joker zurückgeben** (Knopf über der Frage bzw. auf dem Board): Der Joker wirkt nicht mehr, und die Person bekommt ihn zurück. Schon vergebene Punkte bleiben – die korrigierst du bei Bedarf selbst.
- Legst du eine Frage zurück, bekommt die Person ihren Joker ebenfalls wieder.

**Joker, der nicht zum Einsatz kam, kommt zurück** – automatisch, wenn die Frage endet:
- **Doppelt, Schutzschild, 50:50, Spicken:** wenn die Person bei der Frage gar nicht zum Antworten gekommen ist (z. B. beim Buzzer nicht drangekommen, bei „Alle“ nichts abgegeben). Wer geantwortet hat – auch falsch oder richtig ohne Schild-Bedarf –, hat den Joker verbraucht.
- **Aussetzen:** bei Reihum-Fragen, wenn die Frage gar nicht bis zur ausgesetzten Person gekommen wäre (z. B. die Person, die gewählt hat, lag gleich richtig). Bei Buzzer- und „Alle“-Fragen war sie wirklich draußen – dann ist er verbraucht.
- **Neues Feld** wirkt sofort und kommt nie zurück. Joker, die du als Host verschenkt hast, auch nicht.
- Endet die Frage schon in der Joker-Runde, kommt jeder eingesetzte Joker zurück.
Alle sehen dazu kurz „… bekommt den Joker zurück – er kam nicht zum Einsatz“.

| Joker | Was er tut | Passt nur, wenn … |
|---|---|---|
| Doppelt | Diese Frage zählt für dich doppelt, Gewinn wie Abzug. | du bei der Frage antworten kannst |
| Aussetzen | Eine Person deiner Wahl setzt bei dieser Frage aus. Wer bei einer Reihum-Frage das Feld gewählt hat, ist geschützt (der Joker kommt dann zurück). | die Person bei der Frage antworten könnte |
| Spicken | Du siehst **live**, was die anderen gerade eintippen oder auswählen, und wer schon abgegeben hat. Übernommen wird nichts – deine Antwort gibst du selbst ab. | die Frage für alle ist |
| 50:50 | Alle falschen Antworten bis auf eine verschwinden, nur bei dir. | es eine Auswahlfrage mit mindestens 3 Antworten ist |
| Schutzschild | Liegst du daneben, kostet es dich keine Punkte. | falsche Antworten gerade Punkte kosten (bei Schätzfragen nur mit der Regel „Schätzfragen können Minuspunkte geben“) |
| Neues Feld | Das Feld bleibt offen, du wählst ein anderes (nur Joker-Runde). | du das Feld gewählt hast |

„Bei der Frage antworten können“ heißt: Bei Solo (und Reihum mit „Frage ist weg“) antwortet nur, wer das Feld gewählt hat – sonst kann es jede Person werden.

Was beim Spicken oder bei 50:50 zu sehen ist, bekommt nur die Person selbst – die anderen nicht. Was jemand tippt, geht dafür nur an dein Gerät, und nur solange jemand anderes spickt.

**Am PC:** Leertaste buzzert, bei Auswahlfragen wählen die Tasten 1–6, Enter gibt ab.

**Bilder, Videos und Töne**

- **Eigene Dateien** wählst du im Editor mit **Datei wählen**. Bilder werden automatisch verkleinert. Ein Video darf höchstens 40 MB groß sein, ein Ton 8 MB. Für längere Videos nimm lieber einen YouTube-Link.
- **Links:** YouTube oder eine direkte Adresse zu einem Bild, Video oder Ton (muss mit https:// anfangen). Bei Videos und Tönen legst du Start und Ende fest, z. B. 1:20 bis 1:35. Bei YouTube-Links mit Zeitangabe (…&t=42) wird der Start übernommen.
- **Mehrere Bilder in einer Frage** (z. B. „Welches Bild passt nicht?“ oder vier Screenshots zum Vergleichen): im Editor **Mehrere Bilder** – oder bei einem Bild **Weitere Bilder (Raster)** – und bis zu 12 Bilder auf einmal wählen. Sie erscheinen als Raster, das sich an die Bildschirmbreite anpasst (auf dem Handy höchstens zwei nebeneinander). Einstellbar:
  - **Kachelform:** **Originalformat** (jedes Bild behält seine Form, die Bilder einer Reihe werden gleich hoch und füllen die Breite – gut bei sehr unterschiedlichen Bildern) oder feste Form: Quadrat, Quer 4:3, Breit 16:9, Hoch 3:4.
  - **Nebeneinander:** automatisch oder 1 bis 6 Spalten.
  - **Bild in der Kachel** (bei fester Form): **Ausfüllen** schneidet überstehende Ränder ab, **Ganz zeigen** lässt Platz frei.
  - **Nummern:** 1, 2, 3 … oder A, B, C … in der Ecke, damit alle sagen können, welches Bild sie meinen.
  - Pro Bild: Reihenfolge (↑ ↓), **Unterschrift**, **Größe** (doppelt breit, doppelt hoch oder groß 2 × 2, bei fester Form) und **Zuschneiden**. Die Vorschau zeigt das Raster gleich so, wie es im Spiel aussieht.
- **Zuschneiden** (eigene Bilder, keine Links und keine GIFs): Ausschnitt ziehen und an den Ecken größer oder kleiner machen, mit festem Seitenverhältnis (Original, 1:1, 4:3, 16:9, 3:4, **Wie Kachel**) oder frei. Die anderen bekommen im Spiel nur den Ausschnitt – der Rest des Bildes verlässt dein Gerät nie. Das Original bleibt bei dir, du kannst also jederzeit neu zuschneiden oder mit **Ganzes Bild** zurück.
- **Groß ansehen:** Ein Bild oder Video antippen (oder den Knopf oben rechts) öffnet es bildschirmfüllend. Zoomen mit Mausrad, zwei Fingern, Doppelklick oder **+ / −**, verschieben durch Ziehen, **Esc** oder **Schließen** beendet. Das macht jede Person für sich – bei den anderen ändert sich nichts.
- **Im Spiel** erscheint das Medium bei allen mit der Frage. Video und Ton starten von selbst, sobald alle Geräte bereit sind (spätestens nach 8 Sekunden). Bei Buzzer-Fragen mit Video oder Ton geht der Buzzer erst auf, wenn die Wiedergabe läuft.
- **Nur du steuerst** – bei der Frage und bei der Lösung. Die anderen haben keine Bedienknöpfe; bei ihnen läuft es immer gleichzeitig mit dir. Du hast **Abspielen / Pause / Weiter**, **−5 s** und **+5 s**, **Von vorn** und eine **Zeitleiste**, mit der du an jede Stelle springst (so oft du willst). Gesprungen wird innerhalb des Ausschnitts, den du im Editor mit Start und Ende festgelegt hast. Das Medium zur Lösung erscheint mit „Lösung allen zeigen“ und läuft erst, wenn du auf Abspielen tippst. Bei YouTube-Videos erscheint die Zeitleiste, sobald YouTube die Länge meldet (oder wenn du ein Ende festgelegt hast). Medien in Hinweisen kann dagegen jede Person selbst abspielen.
- **Ton- und Videotest vor dem Spiel:** In der Lobby (und im Spiel am Board unter „Ton- und Videotest“) tippst du **Test für alle starten**. Bei allen läuft dann ein kurzes Testvideo mit Piepton, das bei der App liegt – nichts aus deinem Quiz. Alle melden zurück, ob sie Bild und Ton haben, und du siehst es für jede Person. Wer kein Bild oder keinen Ton hat, bekommt auf dem eigenen Gerät Tipps (stumm geschaltet, Lautstärke, neu laden). Mit **Nur bei mir testen** kann jede Person das Testvideo auch allein abspielen. Der Test endet von selbst, sobald eine Frage aufgeht.
- Blockiert ein Handy das automatische Abspielen, erscheint dort **Zum Abspielen tippen**. Bei YouTube auf dem iPhone muss man manchmal selbst aufs Video tippen.

**Korrigieren, wenn etwas schiefgeht**

- Tipp in deiner Spielerliste auf eine Person: Punkte setzen, Punkte dazu oder abziehen, Joker geben oder abziehen, **Ist jetzt dran**, in der Reihenfolge verschieben oder **Aus dem Raum entfernen**.
- **Joker jederzeit geben oder abziehen:** Rechts in jeder Zeile steht ein Joker-Knopf mit der Zahl der Joker. Er öffnet „Joker von …“ mit Plus und Minus – nach dem Start jederzeit, auch mitten in einer Frage.
- **Verlauf** (in der Seitenleiste): Jeder Schritt steht dort mit Uhrzeit – Frage gewählt, Buzzer, Wertung, Punkte, Regeln, Joker, Teams. Mit **Hierhin zurück** setzt du das Spiel für alle auf genau diesen Stand zurück – ein Timer hat dann wieder so viel Zeit wie damals, und springst du zu einem offenen Buzzer zurück, wird neu gebuzzert. Der jetzige Stand bleibt im Verlauf, du kannst also auch wieder vorspringen. Der Verlauf bleibt auf deinem Gerät, auch wenn du die Seite neu lädst (die letzten 80 Schritte).
- **Rückgängig** nimmt die letzte Wertung zurück. Auf dem Knopf steht, welche (z. B. „Rückgängig: Videospiele 200 (Mia +200)“).
- Ein erledigtes Feld antippen öffnet es wieder.
- **Frage zurücklegen** geht in jeder Phase – auch nach der Wertung: Alles von dieser Frage wird zurückgenommen (Punkte, Joker, Ergebnis), als wäre sie nie gewählt worden. Was du währenddessen unabhängig davon geändert hast, bleibt: Regeln und Punkte, die du von Hand vergeben hast. Eine Erklärung, die schon alle gelesen haben, kommt nicht noch einmal. **Niemand weiß es** schließt sie ohne Punkte.
- **Alles in einer Liste:** Während einer Frage steht in deiner Spielerliste unter jedem Namen, was die Person gerade tut – **kann buzzern**, **gedrückt 0,32 s**, **antwortet**, **hat geantwortet**, **gesperrt**, **setzt aus**; bei Fragen für alle **überlegt** oder **abgegeben**. Wer antwortet, ist gelb umrandet. Die anderen sehen in ihrer Liste, wer gerade antwortet.
- **Buzzer für eine Person freigeben oder sperren** (dort in der Liste): Wer schon falsch geantwortet hat, darf mit **Freigeben** noch einmal buzzern. Mit **Sperren** ist der Buzzer einer Person bei dieser Frage zu – sie sieht, dass du ihn gesperrt hast. Beides gilt nur für die laufende Frage und steht im Verlauf.
- **Buzzer zurückgeben:** Hat jemand gebuzzert und du willst die Antwort nicht werten (zu früh gedrückt, falsch verstanden …), tippst du bei der Person oder im Antwort-Kasten auf **Buzzer zurückgeben**. Es gibt keine Punkte, und der Buzzer geht für alle wieder auf – auch für diese Person.
- **Niemand kann mehr buzzern:** Haben alle falsch geantwortet oder sind gesperrt, endet die Frage nicht mehr von selbst. Du entscheidest: **Frage beenden – niemand hat sie** oder jemandem in der Liste den Buzzer mit **Freigeben** zurückgeben.

**Erklärung einer Kategorie** – im Editor über das Menü einer Kategorie (**Erklärung schreiben**). Im Spiel erscheint sie bei allen, bevor die erste Frage der Kategorie aufgeht; erst wenn du **Weiter zur Frage** tippst, kommt die Joker-Runde und dann die Frage. Unter Regeln stellst du ein: vor der ersten Frage (Standard), vor jeder Frage oder nie. Über das **?** am Kategorienamen zeigst du sie jederzeit noch einmal.

**Antworten bei Fragen für alle** – wer abgegeben hat, kann mit **Antwort ändern** die Abgabe zurücknehmen und neu abgeben, so oft er will, bis alle abgegeben haben. Solange jemand seine Antwort zurückgenommen hat, wartet die Auswertung auf ihn. Gab es Hinweise, zählt der Wert vom Zeitpunkt der letzten Abgabe.

**Schätzfragen** geben standardmäßig keine Minuspunkte, auch wenn falsche Antworten sonst Punkte kosten. Mit der Regel „Schätzfragen können Minuspunkte geben“ ist das anders – dann kann jede Person bei Schätzfragen für alle auch **Ich antworte nicht** tippen und bekommt weder Plus noch Minus.

**So bleibt der Buzzer fair, auch bei langsamem Internet**

- Bevor der Buzzer aufgeht, läuft ein kurzer Countdown, damit alle die Frage zu Ende lesen können.
- Jedes Gerät misst selbst, wie schnell du drückst, ab dem Moment, in dem der Buzzer auf *deinem* Bildschirm aufleuchtet. Es gewinnt die schnellste Reaktion, nicht die schnellste Leitung.
- Nach dem ersten Drücken wartet die App noch kurz auf die anderen, bevor sie entscheidet. Wie lange, hängt vom schlechtesten Ping im Raum ab (0,3 bis 1,5 Sekunden). Den Ping misst die App laufend.
- Wer vor dem Aufleuchten oder unmenschlich schnell (unter 0,09 Sekunden) drückt, hat einen Frühstart.
- Du siehst als Host die Reaktionszeiten aller und kannst mit **Jetzt öffnen** den Countdown abkürzen.

### Deine Quizze bleiben bei dir

Deine Quizze liegen nur auf dem Gerät, auf dem du sie erstellst, nicht in der Datenbank. In die Datenbank kommt nur das Board-Gerüst (Kategorien und Punktwerte). Eine Frage wird erst gesendet, wenn sie im Spiel aufgedeckt wird, und die Lösung erst, wenn du auf **Lösung allen zeigen** tippst. Auch bei Auswahlfragen bleibt bis dahin geheim, welche Option richtig ist. Was die anderen eintippen, sieht bis zum Auswerten nur der Host. Erst dann sehen alle, wer was geantwortet hat.

Eigene Bilder, Videos und Töne lädt deine App schon in der Lobby hoch, damit sie im Spiel sofort da sind – aber **verschlüsselt**. Den Schlüssel bekommen die anderen erst, wenn du die Frage aufdeckst. Vorher kann niemand etwas damit anfangen, auch nicht mit Tricks. Schließt du den Raum, wird alles gelöscht.

Weil die Quizze nur in deinem Browser-Speicher liegen: **Exportier sie ab und zu als Datei** (bei einem Quiz auf **Mehr** → **Als Datei exportieren**). Eigene Medien kommen mit in die Datei. Löschst du Browser-Daten oder wechselst den PC, importierst du die Datei einfach wieder. Am besten hostest du immer vom selben Gerät aus.

---

## Einrichtung (einmalig, ca. 15 Minuten)

Du brauchst deinen Google-Account (für Firebase) und deinen GitHub-Account. Beides kostet nichts.

### 1. Firebase-Projekt anlegen

1. Öffne <https://console.firebase.google.com> und klicke **Create a new Firebase project** (bzw. **Add project**).
2. Name: `spieleabend` (oder etwas anderes). Google Analytics brauchst du nicht – ausschalten.
3. Nimm ein **neues** Projekt, nicht das von Treffpunkt („Stalker“). Die Regeln aus Schritt 3 würden sonst die von Treffpunkt ersetzen.

### 2. Datenbank anlegen

1. Links im Menü: **Databases & Storage → Realtime Database** → **Create Database**.
2. Location: **Belgium (europe-west1)**.
3. Security rules: **Start in locked mode** → **Enable**.

### 3. Regeln einfügen

1. In der Realtime Database oben den Tab **Rules** öffnen.
2. Alles im Editor löschen und den kompletten Inhalt von `database.rules.json` einfügen.
3. **Publish** klicken.

### 4. Anonyme Anmeldung einschalten

Niemand braucht ein Konto, jedes Gerät bekommt automatisch eine unsichtbare Kennung.

1. Links: **Security → Authentication** → **Get started**.
2. Tab **Sign-in method** → **Anonymous** → einschalten → **Save**.

### 5. Web-App registrieren und `config.js` ausfüllen

1. Oben links auf das Zahnrad → **Project settings** → Reiter **General**.
2. Unten bei **Your apps** auf das Web-Symbol **`</>`** klicken.
3. App nickname: `Spieleabend`. Firebase Hosting **nicht** ankreuzen. **Register app**.
4. Es erscheint ein Code-Block mit `const firebaseConfig = { … }`. Übertrage die Werte in `config.js` (die Anführungszeichen bleiben stehen).
5. Prüfe, dass `databaseURL` dabei ist und so ähnlich aussieht wie
   `https://spieleabend-xxxxx-default-rtdb.europe-west1.firebasedatabase.app`.
   Falls die Zeile fehlt: Die URL steht oben im Tab **Data** der Realtime Database.

Die Firebase-Werte sind nicht geheim, sie stehen bei jeder Firebase-Web-App öffentlich im Code. Den Zugang schützen der Gruppencode und die Regeln aus Schritt 3.

### 6. Auf GitHub Pages hochladen

1. Auf GitHub ein neues Repository `spieleabend` anlegen (**Public**, sonst geht GitHub Pages im Gratis-Tarif nicht).
2. **Add file → Upload files** und den kompletten Inhalt dieses Ordners hineinziehen, inklusive der Ordner `core`, `games`, `fonts`, `icons`, `vendor` und `vorlagen`. **Commit changes**.
3. **Settings → Pages** → Source: **Deploy from a branch** → Branch **main**, Ordner **/ (root)** → **Save**.
4. Nach 1–2 Minuten ist die App erreichbar unter `https://shizuniii.github.io/spieleabend/`.

Achte darauf, dass die Ordnerstruktur erhalten bleibt (`games/quiz/game.js` muss im Repository auch genau so liegen). Ziehst du den Ordner-Inhalt per Drag & Drop ins Upload-Fenster, klappt das automatisch.

### 7. App installieren und Gruppe einrichten

1. Öffne die Adresse auf deinem PC in **Chrome oder Edge** bzw. auf dem Handy.
2. Die Seite zeigt dir, wie du die App installierst (am PC: Installieren-Symbol in der Adressleiste; Android: **App installieren**; iPhone: in Safari **Teilen → Zum Home-Bildschirm**).
3. Öffne die installierte App. Weil du die erste Person bist, siehst du **Gruppe einrichten**: Tipp auf **Code würfeln** (oder denk dir einen mit mindestens 10 Zeichen aus) und gib deinen Namen ein. Merken musst du ihn nicht: Er steht in der Einladung, und du kannst ihn im Menü jederzeit ansehen.

Richte die Gruppe direkt nach dem Hochladen ein. Wer zuerst **Gruppe einrichten** drückt, wird Besitzer der Gruppe.

### 8. Freunde einladen

Menü (☰) → **Freunde einladen**. Das öffnet z. B. WhatsApp oder Discord mit Link und Gruppencode (am PC wird der Text kopiert). Deine Freunde öffnen den Link, installieren die App und geben den Code ein.

---

## Wer darf was?

| | Gruppenbesitzer (du) | Wer den Raum leitet | Alle |
|---|---|---|---|
| Gruppencode sehen und ändern, Mitglieder entfernen | ✓ | | |
| Räume öffnen und beitreten | ✓ | ✓ | ✓ |
| Wer bin ich: Thema, Zuteilung auslosen, Runde starten, Nächster/Zurück/Erraten, Leute entfernen | | ✓ (und wem der Admin das Recht gibt) | |
| Wer bin ich: Rechte vergeben, Admin übergeben, Raum schließen | | ✓ | |
| Wer bin ich: Themenliste der Gruppe ändern | ✓ | | ansehen |
| Wer bin ich: Admin übernehmen, wenn der Admin offline ist | | | ✓ |
| Quizwand: Fragen und Lösungen sehen, werten, Punkte korrigieren, Joker geben/einsetzen/zurückgeben, Medien steuern | | ✓ | |
| Quizwand: Feld wählen, Joker einsetzen, antworten, buzzern | | | ✓ |
| Quizwand: Buzzer einzelner Personen freigeben, sperren oder zurückgeben, Joker jederzeit geben oder abziehen | | ✓ | |
| Quizwand: eigene Kamera an- und ausschalten | | ✓ | ✓ |
| Quizwand: Fair-Play-Regeln an- und ausschalten, sehen, wer das Fenster verlassen oder kopiert hat | | ✓ | |
| Emotes der Gruppe hinzufügen, umbenennen, sortieren, löschen | ✓ | | |
| Emotes für den ganzen Raum aus- und einschalten | | ✓ | |
| Emotes schicken, bei sich ausblenden | | ✓ | ✓ |
| Musik für alle überspringen, anhalten, alle zurückholen (Quizwand: Host, Wer bin ich: Admin) | | ✓ | |
| Musik nur für sich überspringen oder anhalten, wieder mit allen hören | | | ✓ |
| Musik-Lautstärke, Musik und Effekte für sich aus | | ✓ | ✓ |

Ändert der Besitzer den Gruppencode, bleiben alle bisherigen Mitglieder drin. Neue Leute brauchen ab dann den neuen Code. Wer draußen bleiben soll: erst entfernen, dann den Code ändern.

---

## Eigene Quizze als Datei

Quizze lassen sich als `.json`-Datei austauschen. In `vorlagen/quiz-vorlage.json` steht ein Beispiel mit jeder Fragenart und kurzen Erklärungen. So sieht eine Frage aus:

```json
{ "value": 200, "question": "In welchem Land wurde Tetris entwickelt?", "answer": "Sowjetunion", "accept": ["UdSSR"] }
{ "value": 300, "type": "choice", "question": "Hauptstadt von Australien?", "options": ["Sydney", "Canberra", "Melbourne", "Perth"], "correct": 1 }
```

```json
{ "value": 400, "type": "estimate", "question": "Wie viele Gemälde hat Van Gogh gemalt?", "number": 860, "unit": "Gemälde", "tolerance": "10%", "mode": "solo" }
{ "value": 200, "question": "Aus welchem Spiel ist diese Musik?", "answer": "Zelda", "time": 30, "media": { "src": "https://www.youtube.com/watch?v=…", "start": 12, "end": 27 } }
```

- `correct` zählt ab 0, also ist `1` die zweite Option.
- `mode` ist `turn` (Reihum), `buzzer`, `solo` oder `all`. Ohne `mode` gilt `defaultMode` des Quiz.
- `type`: `text`, `choice` oder `estimate`. Bei Schätzfragen: `number`, optional `unit`, `tolerance` („10%“ oder eine Zahl) und `scoring` (`closest`, `farthest`, `range`, `rank`, `tiers`). Für Stufen: `"tiers": { "mode": "pct", "steps": [{ "d": 10, "p": 100 }, { "d": 20, "p": 50 }] }` (`d` = höchstens so weit daneben, `p` = Prozent der Punkte).
- `team` bei einer Frage, Kategorie oder einem Board: `all`, `count`, `same` oder `relay`; bei einer Frage auch `off` (jede Person für sich). `fixedTeams: true` bei einem Board macht es zum Teamspiel.
- `prize` bei einer Frage: versteckter Joker (`double`, `skip`, `peek`, `fifty`, `shield`, `swap` oder `duel`).
- `duels` beim Quiz: `{ "lists": [{ "title": "Farben", "items": ["Rot", "Blau"], "seconds": 10 }], "questions": [{ "question": "…", "answer": "…" }] }`.
- `time`: Timer in Sekunden. `media` / `solutionMedia`: Link mit optional `start`, `end` und `autoplay`.
- Mehrere Bilder (nur bei `media`): `{ "items": ["https://…/a.png", "https://…/b.png"], "layout": { "shape": "square", "cols": 2, "fit": "cover", "labels": "abc" } }`. `shape`: `auto` (Originalformat), `square`, `landscape` (4:3), `wide` (16:9) oder `portrait` (3:4); `cols` 0 (automatisch) bis 6; `fit` `cover` oder `contain`; `labels` `none`, `num` oder `abc`. Ein Bild darf auch ein Objekt sein mit `caption` (Unterschrift) und `span` (`wide`, `tall`, `big`).
- `hints`: bis zu 6 Hinweise, als Text (`"hints": ["erster", "zweiter"]`) oder mit Medium (`{ "text": "…", "media": { "src": "https://…" } }`). `hintCost`: fester Abzug pro Hinweis, ohne gibt es gleich große Stufen. `"hintView": "grid"` zeigt sie als Kacheln, eingestellt mit `hintLayout` (wie `layout` oben) und pro Hinweis `span`.
- `multiplier` bei einem Board: `2` für doppelte Punkte.
- Beim Import prüft die App die Datei und sagt dir, wenn etwas fehlt (z. B. eine Frage ohne Antwort).

Denk dran, wo die Datei liegt: In einem öffentlichen Repository kann sie jeder lesen. Lade echte Quizze **nicht** ins Repository hoch, sondern bewahr sie nur bei dir auf.

---

## Probleme und Lösungen

**„Firebase fehlt noch“** – `config.js` enthält noch die Platzhalter (Schritt 5).

**„Anmeldung ist in Firebase noch aus“** – Schritt 4 fehlt.

**„Keine Verbindung“ obwohl Internet da ist** – Meist stimmt `databaseURL` in `config.js` nicht. Vergleiche sie mit der URL im Tab **Data** der Realtime Database.

**„Etwas ist schiefgelaufen“ und in der Meldung steht „permission denied“** – Die Regeln aus Schritt 3 fehlen oder sind veraltet. Füge `database.rules.json` noch einmal komplett ein und klicke **Publish**.

**Die App lässt sich nicht installieren** – Am PC klappt es am zuverlässigsten mit Chrome oder Edge. Firefox kann Web-Apps je nach Version nicht oder nur eingeschränkt installieren – nimm dann Chrome oder Edge. Auf dem iPhone über Safari (Teilen → Zum Home-Bildschirm).

**Bild lässt sich nicht einfügen** – Manche Seiten erlauben das Kopieren über den Link nicht. Nimm in der Bildersuche **Bild kopieren** (nicht „Bildadresse kopieren“) und drück in der App Strg+V, oder speichere das Bild und nimm **Datei wählen**.

**Der Buzzer reagiert nicht** – Erst wenn er aufleuchtet, zählt das Drücken. Vorher ist es ein Frühstart. Am PC geht auch die Leertaste.

**„Du moderierst diesen Raum schon in einem anderen Fenster“** – Die App ist bei dir zweimal offen. Mach im anderen Fenster weiter oder schließ es, dann übernimmt dieses hier nach ein paar Sekunden.

**Video oder Ton startet nicht** – Erscheint **Zum Abspielen tippen**, hat der Browser das automatische Abspielen blockiert: einmal tippen, dann läuft es an der richtigen Stelle mit. Bei YouTube aufs Video tippen. Hilft das nicht, kurz **Von vorn** drücken.

**„Medien werden vorbereitet“ dauert lange** – Die eigenen Dateien gehen über deine Internetleitung raus. Große Videos brauchen etwas. Lass den Raum in der Lobby kurz offen, bevor ihr startet; was gebraucht wird, kommt zuerst dran.

**Meine Quizze sind weg** – Sie liegen nur im Browser-Speicher des Geräts, auf dem du sie erstellt hast. Öffne die App dort, oder importier deine exportierte Datei.

**Neues Handy oder App-Daten gelöscht** – Einfach mit dem Gruppencode wieder beitreten.
Betrifft das dein Gerät als Gruppenbesitzer: Tritt mit dem Code wieder bei, öffne Menü (☰) und lies unten deine neue **Geräte-ID** ab. Trag sie in der Firebase Console unter **Realtime Database → Data → config → owner** ein. Danach bist du wieder Besitzer.

**Jemand Fremdes hat den Code** – Menü → **Mitglieder verwalten** → entfernen, danach Menü → **Gruppencode ansehen oder ändern**.

**Testen im normalen Browser-Tab** – Hänge `?dev` an die Adresse (`…/spieleabend/?dev`). Das überspringt nur den Installations-Hinweis; der Gruppencode wird trotzdem verlangt. In einem **Inkognito-Fenster** kannst du so am PC als zweite Person mitspielen und z. B. dein eigenes Quiz testen. (Ein normales zweites Fenster gilt als dieselbe Person.) Die Test-Person entfernst du danach unter **Mitglieder verwalten**.

**Updates** – Geänderte Dateien einfach wieder ins Repository hochladen. Die App holt sich beim nächsten Öffnen die neue Version. Hat sich `database.rules.json` geändert (zuletzt in Version 2.13.0), füge die Regeln wie in Schritt 3 neu ein und klicke **Publish** – sonst funktionieren neue Funktionen wie Rechte, Bilder oder die Themenliste nicht.

---

## Probelauf vor dem ersten Spieleabend

Hier in der Entwicklung lief alles gegen eine nachgebaute Datenbank mit euren echten Regeln. Die echte Firebase-Verbindung und eure Geräte kann nur ein echter Test prüfen. 15 Minuten reichen:

1. Regeln neu einfügen und **Publish** (Schritt 3).
2. App am PC öffnen, dazu ein **Inkognito-Fenster** mit `?dev` als zweite Person (oder ein Handy).
3. **Wer bin ich:** Raum öffnen, zweite Person beitreten lassen, ihr **Runden steuern** geben, Themen pro Person einstellen, Runde starten, ein Bild per Strg+V einfügen, raten, Runde beenden.
4. **Quizwand:** Beispiel-Quiz hosten, eine Frage mit Buzzer, eine Frage für alle, einen Joker.
5. Themenliste öffnen, ein Thema hinzufügen, speichern, in der Lobby wiederfinden.
6. Danach die Test-Person unter **Mitglieder verwalten** entfernen.

Tipp für den Quiz-Abend: Lass das Host-Fenster sichtbar (nicht minimiert). Die App hält ihre Uhren zwar auch im Hintergrund am Laufen, aber manche Rechner drosseln versteckte Fenster stark oder schicken sie schlafen.

---

## Emotes hinzufügen

Emotes legst du als Gruppenbesitzer direkt in der App an: Menü (☰) → **Emotes verwalten** (oder im Emote-Fenster eines Raums). Die Bilder liegen in eurer Datenbank, nicht im Repository – sehen und schicken kann sie nur, wer in der Gruppe ist.

1. Ein Bild besorgen, am besten quadratisch mit durchsichtigem Hintergrund (z. B. von einer Emote-Seite: Rechtsklick → **Bild speichern unter …**).
2. **Bilder hinzufügen** und eine oder mehrere Dateien wählen. Oder ein kopiertes Bild im Fenster mit **Strg+V** einfügen bzw. hineinziehen.
   - Standbilder verkleinert die App selbst (auf 256 Pixel), die Durchsichtigkeit bleibt.
   - Bewegte Bilder (GIF, bewegtes WebP oder PNG) bleiben, wie sie sind, und dürfen höchstens 500 KB groß sein. Ist eins größer, nimm eine kleinere Version (z. B. 128 Pixel).
3. Jedes Emote bekommt erst den Dateinamen als Namen. In der Liste änderst du **Name** und **Gruppe** (z. B. Gefühle, Spiel, Anime, Memes) und die **Reihenfolge** mit ↑ ↓. Im Emote-Fenster stehen die Emotes nach Gruppen zusammen.
4. Mit dem Papierkorb löschst du ein Emote für alle.

**Emote-Paket importieren** übernimmt eine fertige Paket-Datei (`.json`) mit Bildern, Namen, Gruppen und Reihenfolge auf einmal. Emotes, die es mit gleichem Namen und gleicher Gruppe schon gibt, werden übersprungen – zweimal importieren schadet also nicht.

Bis zu 100 Emotes gehen. Jedes Gerät lädt ein Bild nur einmal und merkt es sich; geänderte oder gelöschte Emotes räumt die App dort selbst auf. Fügst du ein Bild per Link ein (z. B. aus einem anderen Tab hineingezogen), klappt das nur, wenn die Seite es erlaubt – sonst das Bild erst speichern.

## Musik & Töne

Im Menü (☰) unter **Musik & Töne** stellt jede Person für sich ein: Musik an/aus und Lautstärke, Effekte an/aus und Lautstärke und **Höhen dämpfen** (macht helle Töne weicher, ist am Anfang an). Beide Regler starten bei 50 % – von dort geht es gleich weit lauter und leiser.

Alle hören dasselbe Stück an derselben Stelle. Dafür führt das Spiel eine Musik-Uhr mit (wie lange jeder Moment schon Musik hatte); jedes Gerät rechnet daraus selbst aus, was gerade läuft – übertragen wird keine Musik. Lautstärke und Aus gelten nur für dich: Wer die Musik wieder anmacht, steigt an der gemeinsamen Stelle ein.

Jeder Moment im Spiel hat eigene Musik (festgelegt in `music/tracks.js`):

| Moment | Wann |
|---|---|
| Lobby | Warteraum vor dem Spiel und am Ende; bei Wer bin ich nur im Warteraum |
| Board | Auf dem Board, solange ein Feld gewählt wird, und wenn die Lösung zu sehen ist |
| Kategorie-Erklärung | Solange die Erklärung einer Kategorie zu sehen ist |
| Frage | Während eine Frage läuft – nur halb so laut |
| Countdown | Statt der Frage-Musik, solange bei einer Frage ein Timer läuft |
| Duell | Während der Duelle |

- Beim Wechsel blendet die Musik weich über. Kommt ein Moment wieder (z. B. nach jeder Frage das Board), geht sein Stück dort weiter, wo es aufgehört hat – so hört man nicht ständig denselben Anfang. Bei Wer bin ich läuft die Lobby-Musik wie ein Radio ab Raumstart weiter.
- Hat ein Moment mehrere Stücke, laufen sie gemischt (je Raum fest, bei allen gleich); dasselbe Stück kommt nie zweimal direkt hintereinander, Künstler wechseln sich ab.
- Spielt eine Frage selbst ein Video oder einen Ton ab, macht die Musik Pause.
- **Leiste oben:** Im Raum zeigt eine kleine Leiste, was gerade läuft (die Scheibe dreht sich), daneben **Überspringen**. Ein Klick auf den Titel klappt mehr auf: was als Nächstes kommt, **Pause**, die eigene Lautstärke und **Für mich aus**. Hat ein Moment nur ein Stück (Board), gibt es kein Überspringen.
- **Wer steuert was:** Wer den Raum leitet (Quizwand: der Host, Wer bin ich: der Admin), überspringt und hält die Musik **für alle** an; die anderen sehen kurz, wer das war. Alle anderen überspringen oder pausieren **nur für sich** – ab dann hören sie für sich (Leiste zeigt „für dich“), in derselben Reihenfolge, nur an eigener Stelle. **Wieder mit allen hören** bringt sie zur gemeinsamen Stelle zurück; die Leitung kann mit **Alle zurückholen** alle auf einmal zurückholen. Hält die Leitung für alle an, ist auch bei denen Pause, die für sich hören.
- Unter **Musik und Effekte anhören** lässt sich jedes Stück und jeder Effekt probehören.

Neue Musik: MP3 in `music/` legen und in `music/tracks.js` mit genauer Länge (`dur`, in Sekunden) eintragen – am besten vorher auf gleiche Lautheit bringen, etwa −20 LUFS. Nur Musik nehmen, die man weitergeben darf (z. B. CC0, CC BY, Pixabay-Lizenz), denn das Repository ist öffentlich.

**Effekte:** „Du bist dran“, „Richtig“ und „Falsch“ baut das Spiel selbst (Marimba, Bläser, Posaune). Buzzer auf, Gebuzzert und Joker sind Aufnahmen in `sfx/` (in `core/ui.js` unter `SAMPLES` eingetragen). Beim Buzzer läuft ein Countdown, dessen letzter Ton genau dann kommt, wenn der Buzzer aufgeht – bleibt dafür nicht genug Zeit, setzt er bei einem späteren Ton ein. Zu Beginn einer Joker-Runde kommt nur dieser letzte Ton. Neue Effekte: kurz schneiden, auf ähnliche Lautheit bringen und in `SAMPLES` eintragen (`vol` gleicht die Lautstärke an).

**Musik von:** Kevin MacLeod (incompetech.com, CC BY 3.0), Blue Dot Sessions (CC BY-NC 4.0), HoliznaCC0, gilzoide und burabotti (CC0) sowie Melodigne, Music_For_Videos, PaoloArgento, Franzian-Deo, Sonican und NiKneT_Art (Pixabay-Lizenz). **Effekte von:** lesiakower, alexis_gaming_cam und freesound_community (Pixabay-Lizenz). Die genauen Angaben stehen in der App unter **Musik und Effekte anhören**.

---

## Fair-Play (gegen Nachschlagen)

Ein Browser sieht nicht, was jemand außerhalb der App tut – nicht, welches Programm oder welcher Tab geöffnet wurde, und auch nicht, ob dort gesucht wird. Er merkt nur, **dass** das Quiz-Fenster nicht mehr aktiv ist (anderes Programm, anderer Tab, Klick in ein Fenster auf dem zweiten Bildschirm) und wann es wieder aktiv wird. Darauf bauen drei Regeln auf. Alle sind von Anfang an eingeschaltet und lassen sich unter **Regeln → Fair-Play während einer Frage** einzeln ausschalten:

- **Anzeigen, wer das Fenster verlässt oder kopiert:** Solange eine Frage offen ist (Buzzer, Antworten, Abgabe), steht in deiner Spielerliste bei der Person **gerade weg**, danach zum Beispiel **7 s weg (2×)** oder **kopiert**. Nach der Frage fasst der Kasten „Fair-Play bei dieser Frage“ zusammen, wer wie lange weg war. Wer laut Browser mehrere Bildschirme angeschlossen hat, ist mit **mehrere Bildschirme** markiert (das melden nur Chrome und Edge). Wer kürzer als eine halbe Sekunde weg war, zählt nicht. Ein Klick in ein eingebettetes Video zählt auch nicht – die Seite bleibt dabei aktiv.
- **Frage verschwimmt:** Verlässt jemand während einer Frage das Fenster, wird die Frage bei ihm unscharf und darüber steht „Zurück zum Quiz“. Sobald er wieder ins Fenster klickt, ist sie scharf. Abtippen in eine Suche wird so mühsam.
- **Kopierschutz:** Frage, Bilder und Antwortmöglichkeiten lassen sich nicht markieren, kopieren oder in eine Suche ziehen, und während einer Frage gibt es keinen Rechtsklick (also auch kein „Mit Google Lens suchen“ oder „Bild mit Google suchen“).

Bestraft wird niemand automatisch – du entscheidest. Denn auch ein Klick in Discord zählt als „Fenster verlassen“ (Push-to-Talk per Taste dagegen nicht). Nicht erkennen kann die App: ein Handy oder einen zweiten Rechner, einen Blick auf den zweiten Bildschirm ohne Klick, Bildschirmfotos. Die Spielenden sehen die Fair-Play-Regeln in der Lobby.

## Kameras

In der Quizwand kann jede Person oben mit dem **Kamera-Knopf** ihr Bild einschalten. Es erscheint in der Spielerliste rechts bei ihrem Namen – bei allen im Raum. Wer die Kamera aus hat, sieht in der Liste aus wie immer. Hat die Moderation ihre Kamera an, steht sie für die anderen ganz oben in der Liste.

- **Nur Bild, kein Ton** – gesprochen wird weiter im Discord.
- Das Bild geht **direkt von Gerät zu Gerät** (WebRTC), nicht über Firebase und nicht über GitHub. Die Datenbank vermittelt nur den Verbindungsaufbau (ein paar Kilobyte), gespeichert oder aufgezeichnet wird nichts. Verlässt du den Raum, geht deine Kamera aus.
- Das Bild ist klein (etwa 320 × 240) und braucht pro Person, die es sieht, höchstens rund 0,3 Mbit/s Upload. Bei 5 Leuten also etwa 1,5 Mbit/s – das schafft fast jeder Anschluss.
- Beim ersten Mal fragt der Browser, ob die App die Kamera benutzen darf. Hast du „Blockieren“ gewählt, erlaubst du sie über das Symbol links neben der Adresse.
- Kommt zu einer Person keine Verbindung zustande (in der Liste erscheint dann ein **!**), blockiert meist ein Router oder Firmennetz die direkte Verbindung. Dann hilft nur ein TURN-Server als Umweg. Die App kann einen benutzen: In `config.js` kommt dafür in `firebaseConfig` ein Eintrag `turn: { urls: '…', username: '…', credential: '…' }` dazu. Cloudflare bietet so einen Dienst mit 1.000 GB im Monat kostenlos, seine Zugangsdaten gelten aber höchstens 48 Stunden und müssten vor jedem Spieleabend neu erzeugt werden. Für Spieleabende von zuhause aus ist das meist nicht nötig.

## Grenzen

- **Schutz gegen Fremde:** Rein kommt nur, wer den Gruppencode kennt. Neue Codes müssen mindestens 10 Zeichen haben; ein gewürfelter Code hat rund 2 Milliarden Möglichkeiten – durch Ausprobieren findet ihn niemand.
- **Schummeln in der Gruppe:** Die Datenbank-Regeln verhindern das Naheliegende, auch mit Browser-Werkzeugen: Bei Wer bin ich kann niemand den eigenen Zettel schreiben, fremde Zettel ändern, „erraten“ oder „aufgegeben“ zurückdrehen oder heimlich Admin werden, solange der Admin online ist. Beim Quiz sieht niemand Fragen, Lösungen oder Antworten der anderen vor der Zeit, und nur dein Gerät schreibt Punkte. Eingaben haben feste Formen und Größen, damit niemand die Datenbank mit Unsinn füllt.
- **Was sich nicht verhindern lässt** (dafür bräuchte es einen eigenen Server): Die Reaktionszeit am Buzzer misst jedes Gerät selbst – wer sich mit Browser-Werkzeugen auskennt, könnte sie fälschen. Bei Wer bin ich könnte jemand mit solchen Werkzeugen die Runde für alle sichtbar vorzeitig beenden. Beides fällt sofort auf; unter Freunden passt das.
- Der Host muss die App während des Quiz offen haben, denn sein Gerät führt das Spiel. Geht er kurz offline, pausiert das Spiel und läuft weiter, sobald er zurück ist. Bei Fragen für alle wartet die App nicht auf Leute, deren Verbindung weg ist: Haben alle, die online sind, abgegeben, geht es nach ein paar Sekunden zur Auswertung.
- Schließt du den Browser, ohne den Quiz-Raum zu schließen, räumt die App ihn auf, sobald du das nächste Quiz hostest – samt hochgeladener Medien.
- **Bilder bei Wer bin ich** werden verkleinert in eurer Datenbank gespeichert (meist 20–80 KB) und mit dem Raum wieder gelöscht. Lässt eine Seite das Umwandeln nicht zu, wird nur der Link gespeichert; das Bild lädt dann bei jedem direkt von dieser Seite und kann verschwinden, wenn die Seite es löscht.
- **Rechte** gelten bei Wer bin ich. Bei der Quizwand bleibt die Leitung absichtlich bei dir allein, weil nur dein Gerät Fragen und Lösungen kennt – ein Mit-Host würde die Lösungen sehen.

## Kosten

Firebase im kostenlosen Spark-Tarif reicht locker: bis zu 100 Geräte gleichzeitig verbunden, 1 GB Speicher, 10 GB Download im Monat. Ohne eigene Medien fallen pro Spielabend nur ein paar Kilobyte an. Eigene Dateien lädt jedes Gerät einmal herunter: Ein Quiz mit 20 MB Medien und 5 Leuten braucht etwa 100 MB – damit gehen viele Spielabende im Monat. YouTube-Links kosten nichts davon. GitHub Pages ist für öffentliche Repositories kostenlos.

---

## Dateien

| Datei | Inhalt |
|---|---|
| `index.html`, `style.css` | Seite und Aussehen |
| `app.js` | Plattform: Gruppe, Startseite, Räume, Menü |
| `core/backend.js` | Verbindung zu Firebase, Online-Status, Ping |
| `core/ui.js`, `sfx/` | Gemeinsame Bausteine (Zettel, Fenster, Effekt-Töne); `sfx/` enthält die aufgenommenen Effekte |
| `core/emotes.js` | Emotes im Raum und ihre Verwaltung |
| `core/music.js`, `music/` | Hintergrundmusik: welches Stück wann läuft (gemeinsame Zeitleiste, Überspringen und Pause für alle oder für sich) und das Abspielen; die Stücke stehen in `music/tracks.js` |
| `core/music-ui.js` | Musik-Leiste oben, Fenster „Musik & Töne“ und „Musik und Effekte anhören“ |
| `core/cams.js` | Kameras im Raum: Verbindungen von Gerät zu Gerät (WebRTC), Bilder in der Spielerliste |
| `games/index.js` | Liste der Spiele – hier wird ein neues Spiel eingetragen |
| `games/werbinich/` | Wer bin ich? (`logic.js` Spielregeln und Rechte, `game.js` Bildschirme, `topics.js` eingebaute Themen, `catalog.js` Themenliste bearbeiten, `images.js` Bilder für Zettel) |
| `games/quiz/` | Quizwand (`logic.js` Spielregeln und Joker, `library.js` deine Quizze, `studio.js` Editor, `media.js` Bilder/Videos/Töne und Raster, `crop.js` Zuschneiden, `fair.js` Fair-Play, `game.js` Bildschirme und Host-Steuerung) |
| `config.js` | Deine Firebase-Daten |
| `database.rules.json` | Sicherheitsregeln für die Datenbank |
| `manifest.webmanifest`, `sw.js`, `icons/` | Installierbarkeit als App |
| `vorlagen/quiz-vorlage.json` | Vorlage für Quiz-Dateien |
| `vendor/firebase.js` | Firebase-Bibliothek 13.4.0 (Apache-2.0), gebündelt |
| `fonts/` | Bricolage Grotesque (OFL) und Permanent Marker (Apache-2.0) |

Ein neues Spiel ist ein eigener Ordner unter `games/` mit einer `game.js`, die in `games/index.js` eingetragen wird. Die Plattform kümmert sich um Gruppe, Räume, Online-Status und Startseite.

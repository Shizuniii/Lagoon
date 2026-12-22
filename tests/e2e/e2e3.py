# Neue Quiz-Funktionen: Editor (Größe, Zeilenpunkte, Fragearten, Medien), Joker, Schätzfragen,
# Timer, Medien (verschlüsselt, gemeinsame Wiedergabe) und Datenschutz.
import asyncio, json, sys, urllib.request
from playwright.async_api import async_playwright

import common

BASE = common.BASE
URL = BASE + '/app/?dev'
CODE = 'Pizza-Drache-42'
import os
DESK = os.environ.get('E2E_DESKTOP') == '1'
SHOTS = common.shots_dir(__file__, 'desktop' if DESK else 'mobile') + '/'
problems, checks = [], 0


def server():
    with urllib.request.urlopen(BASE + '/__data') as r:
        return json.loads(r.read())


def check(cond, msg):
    global checks
    checks += 1
    print(('  ✓ ' if cond else '  ✗ ') + msg)
    if not cond:
        problems.append(msg)


class Player:
    def __init__(self, name, ctx, page):
        self.name, self.ctx, self.page, self.errors = name, ctx, page, []

    @property
    def uid(self):
        return next((u for u, m in server()['data'].get('members', {}).items() if m['name'] == self.name), None)

    async def text(self):
        return await self.page.inner_text('body')

    async def wait(self, s, timeout=10000):
        try:
            await self.page.wait_for_function('s => document.body.innerText.includes(s)', arg=s, timeout=timeout)
            return True
        except Exception:
            body = (await self.text())[:500]
            problems.append(f'{self.name}: "{s}" erschien nicht. Seite: {body!r}')
            print(f'  ✗ {self.name}: wartete vergeblich auf "{s}"')
            return False

    async def gone(self, s, timeout=10000):
        try:
            await self.page.wait_for_function('s => !document.body.innerText.includes(s)', arg=s, timeout=timeout)
            return True
        except Exception:
            return False

    async def click(self, label, exact=False):
        await self.page.get_by_role('button', name=label, exact=exact).first.click()

    async def act(self, action, **data):
        sel = f'[data-action="{action}"]' + ''.join(f'[data-{k}="{v}"]' for k, v in data.items())
        await self.page.locator(sel).first.click()

    async def shot(self, name, full=False):
        await self.page.wait_for_timeout(250)
        try:
            await self.page.wait_for_function("() => !document.getElementById('toast')", timeout=4000)
        except Exception:
            pass
        if full:
            await self.page.add_style_tag(content='.topbar{position:static!important}')
        await self.page.screenshot(path=SHOTS + name + '.png', full_page=full)


CHEAT = """async ([path]) => {
  const m = await import('/app/vendor/firebase.js');
  const db = m.getDatabase();
  try { await m.get(m.ref(db, path)); return 'GELESEN'; } catch (e) { return e.code; }
}"""


SEND = """async ([path, value]) => {
  const m = await import('/app/vendor/firebase.js');
  const db = m.getDatabase();
  try { await m.set(m.ref(db, path), value); return 'OK'; } catch (e) { return e.code; }
}"""


async def main():
    import os
    os.makedirs(SHOTS, exist_ok=True)
    urllib.request.urlopen(BASE + '/__reset').read()
    async with async_playwright() as p:
        browser = await p.chromium.launch(**common.CHROME)

        async def new_player(name, desktop=False):
            vp = ({'width': 1440, 'height': 900} if name != 'Shy' else {'width': 1280, 'height': 900}) if desktop else {'width': 390, 'height': 844}
            ctx = await browser.new_context(viewport=vp, device_scale_factor=1 if desktop else 2, service_workers='block',
                                            locale='de-DE', is_mobile=not desktop, has_touch=not desktop)
            page = await ctx.new_page()
            pl = Player(name, ctx, page)
            page.on('pageerror', lambda e: pl.errors.append(str(e)))
            page.on('console', lambda m: m.type == 'error' and 'youtube' not in m.text.lower() and 'ERR_' not in m.text and pl.errors.append(m.text))
            await page.goto(URL)
            return pl

        async def join(pl, setup=False):
            await pl.wait('Gruppe einrichten' if setup else 'Gruppe beitreten')
            await pl.page.fill('input[name=code]', CODE)
            await pl.page.fill('input[name=name]', pl.name)
            await pl.page.click('button[type=submit]')

        shy = await new_player('Shy', desktop=True)
        await join(shy, setup=True)
        await shy.wait('Was spielen wir?')
        lisa, tom, mia = await new_player('Lisa', DESK), await new_player('Tom', DESK), await new_player('Mia', DESK)
        for pl in (lisa, tom, mia):
            await join(pl)
            await pl.wait('Was spielen wir?')

        # ---------------- Editor ----------------
        print('\n== Editor: neues Quiz, Größe, Zeilenpunkte ==')
        await shy.click('Quiz hosten')
        await shy.click('Neues Quiz')
        await shy.page.wait_for_selector('.egrid .ecell')
        cells = await shy.page.locator('.egrid .ecell').count()
        vals = await shy.page.eval_on_selector_all('[data-e="rowval"]', 'els => els.map(e => e.value)')
        check(cells == 20 and vals == ['100', '200', '300', '400'], f'Neues Board: 5 Kategorien × 4 Fragen, 100–400 ({cells} Felder, {vals})')
        for _ in range(2):
            await shy.act('quiz:e-cats', d='-1')
        await shy.act('quiz:e-rows', d='-1')
        await shy.page.wait_for_timeout(300)
        cells = await shy.page.locator('.egrid .ecell').count()
        check(cells == 9, f'Größe geändert: 3 × 3 ({cells} Felder)')
        await shy.page.fill('[data-e="rowval"][data-r="0"]', '150')
        await shy.page.wait_for_timeout(900)
        top = await shy.page.eval_on_selector_all('.ecell[data-r="0"] .ecell-val', 'els => els.map(e => e.textContent)')
        check(top == ['150', '150', '150'], f'Zeilenpunkte gelten für die ganze Zeile: {top}')
        for i, name in enumerate(['Bilder & Farben', 'Schätzen', 'Töne']):
            await shy.page.fill(f'[data-e="cat"][data-c="{i}"]', name)
        await shy.page.fill('[data-e="title"]', 'Testabend')
        await shy.page.wait_for_timeout(500)

        async def open_q(c, r):
            await shy.page.locator(f'[data-action="quiz:e-question"][data-c="{c}"][data-r="{r}"]').click()
            await shy.page.wait_for_selector('.overlay textarea[name="question"]')

        async def pick_file(path):
            async with shy.page.expect_file_chooser() as fc:
                await shy.page.locator('.overlay [data-sa="pick-file"][data-part="media"]').click()
            chooser = await fc.value
            await chooser.set_files(path)
            await shy.page.wait_for_selector('.overlay .media-preview .qmedia', timeout=8000)

        print('\n== Editor: Fragearten und Medien ==')
        await open_q(0, 0)
        await shy.page.fill('.overlay textarea[name="question"]', 'Welches Tier ist das?')
        await shy.page.fill('.overlay input[name="answer"]', 'Katze')
        await shy.page.fill('.overlay textarea[name="note"]', 'Quelle: eigenes Foto, Herbst 2026')
        await pick_file(common.fixture('katze.png'))
        check(await shy.page.locator('.overlay .media-preview img').count() == 1, 'Bild-Datei hat eine Vorschau')
        await shy.shot('01-frage-mit-bild')
        await shy.page.locator('.overlay [data-sa="next"]').click()
        await shy.page.wait_for_selector('.overlay textarea[name="question"]')
        check(await shy.wait('Bilder & Farben – Frage 2'), '„Nächste Frage“ öffnet das Feld darunter')
        await shy.page.fill('.overlay textarea[name="question"]', 'Welche Farbe hat der Himmel?')
        await shy.page.locator('.overlay [data-sa="type"][data-type="choice"]').click()
        for i, o in enumerate(['Rot', 'Grün', 'Blau', 'Gelb']):
            await shy.page.fill(f'.overlay [name="opt{i}"]', o)
        await shy.page.locator('.overlay input[name="correct"][value="2"]').check()
        await shy.page.select_option('.overlay select[name="time"]', '20')
        await shy.page.locator('.overlay [data-sa="next"]').click()
        await shy.page.wait_for_selector('.overlay textarea[name="question"]')
        await shy.page.fill('.overlay textarea[name="question"]', 'Tauschfrage: Wie heißt der Mond der Erde?')
        await shy.page.fill('.overlay input[name="answer"]', 'Mond')
        await shy.page.select_option('.overlay select[name="mode"]', 'solo')
        await shy.page.locator('.overlay [data-sa="done"]').click()
        await shy.page.wait_for_timeout(300)

        await open_q(1, 0)
        await shy.page.fill('.overlay textarea[name="question"]', 'Wie viele Gemälde hat Van Gogh gemalt?')
        await shy.page.locator('.overlay [data-sa="type"][data-type="estimate"]').click()
        await shy.page.fill('.overlay [name="number"]', '860')
        await shy.page.fill('.overlay [name="unit"]', 'Gemälde')
        await shy.page.locator('.overlay [data-sa="tol"][data-tol="pct"]').click()
        await shy.page.fill('.overlay [name="tolValue"]', '10')
        prev = lambda: shy.page.locator('.overlay [data-tol-preview]').inner_text()
        t = await prev()
        check('10 % von 860 = ± 86' in t and '774 Gemälde bis 946 Gemälde' in t, f'Vorschau zeigt den Bereich ({t})')
        await shy.page.fill('.overlay [name="number"]', '53,74')
        await shy.page.fill('.overlay [name="unit"]', '%')
        await shy.page.fill('.overlay [name="tolValue"]', '3')
        t = await prev()
        check('3 % von 53,74 = ± 1,612' in t and '52,128 % bis 55,352 %' in t, f'Prozent von Kommazahl wird ausgerechnet ({t})')
        await shy.page.locator('.overlay [data-sa="tol"][data-tol="abs"]').click()
        await shy.page.fill('.overlay [name="tolValue"]', '3')
        t = await prev()
        check('50,74 % bis 56,74 %' in t, f'± Zahl zeigt Prozentpunkte ({t})')
        await shy.page.fill('.overlay [name="number"]', '53.74')
        t = await prev()
        check('50,74 % bis 56,74 %' in t, 'Punkt statt Komma geht genauso')
        await shy.page.locator('.overlay [data-sa="tol"][data-tol="none"]').click()
        t = await prev()
        check('Richtig ist nur genau 53,74 %' in t, f'Ohne Fehlerbereich: nur genau ({t})')
        await shy.page.fill('.overlay [name="number"]', '860')
        await shy.page.fill('.overlay [name="unit"]', 'Gemälde')
        await shy.page.locator('.overlay [data-sa="tol"][data-tol="pct"]').click()
        await shy.page.fill('.overlay [name="tolValue"]', '10')
        await shy.page.select_option('.overlay select[name="mode"]', 'solo')
        await shy.shot('02-schaetzfrage')
        await shy.page.locator('.overlay [data-sa="next"]').click()
        await shy.page.wait_for_selector('.overlay textarea[name="question"]')
        await shy.page.fill('.overlay textarea[name="question"]', 'Wie viele Einwohner hat Aachen, in Tausend?')
        await shy.page.locator('.overlay [data-sa="type"][data-type="estimate"]').click()
        await shy.page.fill('.overlay [name="number"]', '250')
        await shy.page.select_option('.overlay select[name="mode"]', 'all')
        await shy.page.select_option('.overlay select[name="scoring"]', 'closest')
        await shy.page.locator('.overlay [data-sa="done"]').click()
        await shy.page.wait_for_timeout(300)

        await open_q(2, 0)
        await shy.page.fill('.overlay textarea[name="question"]', 'Welcher Ton ist das?')
        await shy.page.fill('.overlay input[name="answer"]', 'Sinuston')
        await shy.page.select_option('.overlay select[name="mode"]', 'buzzer')
        await pick_file(common.fixture('ton.wav'))
        check(await shy.page.locator('.overlay .media-preview audio').count() == 1, 'Ton-Datei hat eine Vorschau')
        await shy.page.locator('.overlay [data-sa="next"]').click()
        await shy.page.wait_for_selector('.overlay textarea[name="question"]')
        await shy.page.fill('.overlay textarea[name="question"]', 'Aus welchem Video ist das?')
        await shy.page.fill('.overlay input[name="answer"]', 'Rickroll')
        await shy.page.locator('.overlay [data-sa="show-link"][data-part="media"]').click()
        await shy.page.fill('.overlay [data-link="media"]', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42')
        await shy.page.press('.overlay [data-link="media"]', 'Tab')
        await shy.page.wait_for_selector('.overlay .media-what')
        what = await shy.page.inner_text('.overlay .media-what')
        start = await shy.page.input_value('.overlay [data-mt="start"]')
        check('YouTube' in what and start == '0:42', f'YouTube-Link erkannt, Start aus dem Link: {what!r}, {start}')
        await shy.page.locator('.overlay [data-sa="done"]').click()
        await shy.page.wait_for_timeout(400)
        await shy.shot('03-editor-fertig')
        badges = await shy.page.locator('.ecell .ebadge').count()
        check(badges >= 8, f'Felder zeigen Art, Modus, Timer und Medien ({badges} Marken)')

        # Speicherorte: Text im localStorage, Datei in IndexedDB
        stored = await shy.page.evaluate("() => localStorage.getItem('wbi:quizzes')")
        check('Gemälde' in stored and 'data:' not in stored and 'iVBOR' not in stored, 'Quiz-Text im Browser-Speicher, Dateien nicht im Text')
        nfiles = await shy.page.evaluate("""() => new Promise((res) => { const r = indexedDB.open('spieleabend'); r.onsuccess = () => { const t = r.result.transaction('quizMedia').objectStore('quizMedia').count(); t.onsuccess = () => res(t.result); }; })""")
        check(nfiles == 2, f'Eigene Dateien liegen in der IndexedDB ({nfiles})')

        # ---------------- Hosten mit Jokern ----------------
        print('\n== Lobby: Joker und Medien vorbereiten ==')
        await shy.page.click('[data-action="quiz:library-back"]')
        await shy.wait('Testabend')
        await shy.shot('03b-bibliothek')
        await shy.page.locator('[data-action="quiz:host"]').first.click()
        await shy.wait('Dein Raum ist offen')
        check(await shy.wait('Alle 2 Mediendateien sind für die anderen bereit.', timeout=15000), 'Medien werden schon in der Lobby hochgeladen')
        d = server()['data']
        room_id = next(k for k, r in d['rooms'].items() if r['game'] == 'quiz')
        chunks = json.dumps(d.get('media', {}).get(room_id, {}).get('chunks', {}))
        check(len(chunks) > 1000 and 'iVBORw0KGgo' not in chunks and 'UklGR' not in chunks, 'In der Datenbank liegen die Dateien nur verschlüsselt')
        for j in ['double', 'skip', 'peek', 'fifty', 'shield', 'swap']:
            await shy.act('quiz:jset', type=j, d='1')
            await shy.page.wait_for_timeout(120)
        await shy.shot('04-host-lobby-joker', full=True)
        for pl in (lisa, tom, mia):
            await pl.wait('Testabend mit Shy')
            await pl.page.locator('[data-action="join-room"]').first.click()
            await pl.wait('Warte, bis das Spiel startet.')
        check(await lisa.wait('Joker für jede Person: 1× Doppelt'), 'Spielende sehen, welche Joker es gibt')
        await lisa.shot('04b-spieler-lobby', full=True)
        await shy.wait('Spielende (3)')
        await shy.page.locator('[data-action="quiz:rule"][data-rule="pickBy"][data-value="turn"]').first.click()  # Spielende wählen selbst (Standard: nur der Host)
        await shy.page.wait_for_timeout(250)
        await shy.click('Spiel starten')

        def st():
            return server()['data']['rooms'][room_id]['st']

        await shy.page.wait_for_timeout(600)
        order = st()['order']
        by_uid = {pl.uid: pl for pl in (lisa, tom, mia)}
        A, B, C = (by_uid[u] for u in order)
        print(f'  Reihenfolge: {A.name}, {B.name}, {C.name}')

        def jleft(pl, j):
            return st()['jokers']['left'][pl.uid][j]

        async def joker_round(pl):
            try:
                await pl.page.wait_for_selector('.stage-title:has-text("Joker-Runde")', timeout=10000)
                ok = True
            except Exception:
                ok = False
            check(ok, f'{pl.name} sieht die Joker-Runde')

        async def use(pl, j, target=None):
            await pl.page.locator(f'[data-action="quiz:jsel"][data-type="{j}"]').click()
            if target:
                await pl.page.locator(f'[data-action="quiz:jtarget"][data-uid="{target.uid}"]').click()
            await pl.page.locator('[data-action="quiz:juse"]').click()

        # ---- Doppelt + Bild, nur ein Joker pro Frage ----
        print('\n== Joker-Runde: Doppelt, nur ein Joker pro Frage, Bildfrage ==')
        await A.wait('Du bist dran')
        await A.shot('05-jokerleiste')
        await A.act('quiz:pick', b='0', c='0', r='0')
        for pl in (A, B, C):
            await joker_round(pl)
        q = st()['q']
        check(q['stage'] == 'joker' and not q.get('text') and 'Welches Tier' not in json.dumps(st()), 'In der Joker-Runde steht die Frage noch nicht im Spielstand')
        check('Welches Tier' not in await B.text(), 'Mitspielende sehen die Frage noch nicht')
        check(await shy.wait('Nur du siehst die Frage schon.'), 'Der Host sieht die Frage schon')
        await shy.shot('05b-host-joker-runde')
        await A.page.locator('.jr-off summary').click()
        why = await A.page.inner_text('.jr-off [data-off="shield"]')
        check('kosten gerade keine Punkte' in why and await A.page.locator('[data-action="quiz:jsel"][data-type="shield"]').count() == 0, 'Schutzschild ist ohne Punktabzug nicht wählbar – mit Grund')
        check(await A.page.locator('[data-action="quiz:jsel"][data-type="peek"]').count() == 0 and await A.page.locator('.jr-off [data-off="peek"]').count() == 1, 'Spicken geht nur bei Fragen für alle')
        await A.page.locator('[data-action="quiz:jsel"][data-type="double"]').click()
        await A.shot('05-joker-runde')
        await A.page.locator('[data-action="quiz:juse"]').click()
        check(await B.wait(f'{A.name} spielt diese Frage doppelt.'), 'Alle sehen die Joker-Ansage')
        check(await B.wait('Für diese Frage ist schon ein Joker eingesetzt.'), 'Die anderen können keinen Joker mehr einsetzen')
        await B.shot('05c-joker-vergeben')
        # C versucht es trotzdem (direkt über die Datenbank)
        res = await C.page.evaluate(SEND, [f'inputs/{room_id}/{C.uid}/joker', {'id': 'spaet', 'type': 'double', 'key': q['key']}])
        await shy.page.wait_for_timeout(500)
        rej = (st().get('jrej') or {}).get(C.uid) or {}
        check(res == 'OK' and rej.get('why') == 'Für diese Frage ist schon ein Joker eingesetzt.' and jleft(C, 'double') == 1, f'Zweiter Joker wird abgelehnt, {C.name} behält ihn ({rej})')
        for pl in (A, B, C):
            await pl.wait('Welches Tier ist das?')
        check(st()['q']['stage'] == 'answer' and st()['q']['joker']['type'] == 'double', 'Nach der Ansage geht die Frage auf')
        check(await shy.wait('Quelle: eigenes Foto, Herbst 2026'), 'Host sieht die eigene Notiz schon während der Frage')
        check('Quelle: eigenes Foto' not in await B.text() and 'Quelle: eigenes Foto' not in json.dumps(st()), 'Mitspielende sehen die Notiz nicht')
        ok_img = True
        for pl in (A, B, C):
            try:
                await pl.page.wait_for_function("() => { const i = document.querySelector('.qmedia.image img'); return i && i.complete && i.naturalWidth > 100; }", timeout=10000)
            except Exception:
                ok_img = False
        check(ok_img, 'Alle sehen das entschlüsselte Bild')
        await B.shot('06-bildfrage')
        await shy.page.locator('[data-action="quiz:quick"][data-ok="1"]').click()
        await shy.page.wait_for_timeout(500)
        check(st()['scores'][A.uid] == 300, f'Doppelt: 150 × 2 = {st()["scores"][A.uid]}')
        await shy.click('Zurück zum Board')

        # ---- Spicken + Schätzfrage für alle ----
        print('\n== Joker Spicken, Schätzfrage für alle ==')
        await B.wait('Du bist dran')
        check(not st().get('fx'), 'Nach der Frage ist die Joker-Wirkung vorbei')
        await B.act('quiz:pick', b='0', c='1', r='1')
        await joker_round(A)
        await use(A, 'peek')
        await A.wait('Alle antworten!')
        await A.wait('Das geben die anderen gerade ein')
        await B.page.locator('.answer-input').press_sequentially('24', delay=60)
        check(await A.wait('24'), 'Spicken zeigt live, was jemand tippt – vor dem Abgeben')
        peek_row = await A.page.inner_text('.peek-list')
        check('abgegeben' not in peek_row, 'Noch nicht als abgegeben markiert')
        check(await B.page.input_value('.answer-input') == '24', 'Beim Tippenden wird nichts verändert')
        await B.page.locator('.answer-input').press_sequentially('0', delay=60)
        await B.page.locator('.answer-form button[type="submit"]').click()
        check(await A.wait('abgegeben'), 'Abgegebene Antworten sind markiert')
        check(await A.wait('240'), 'Spicken zeigt die Schätzung der anderen')
        await A.shot('07-spicken')
        res = await C.page.evaluate(CHEAT, [f'inputs/{room_id}/{A.uid}/host'])
        check(res == 'PERMISSION_DENIED', 'Andere können das Gespickte nicht lesen')
        await A.page.fill('.answer-input', '255')
        await C.page.locator('.answer-input').press_sequentially('300', delay=50)
        await A.wait('300')
        await A.shot('07b-spicken-live')
        await C.page.locator('.answer-form button[type="submit"]').click()
        await A.page.wait_for_function("() => (document.querySelector('.peek-list') || {}).innerText.split('abgegeben').length > 2", timeout=8000)
        kept = await A.page.input_value('.answer-input')
        check(kept == '255', f'Neue Spick-Einträge löschen nicht, was man gerade tippt ({kept!r})')
        await A.page.locator('.answer-form button[type="submit"]').click()
        ok_rev = await shy.wait('Vorschlag – du entscheidest')
        if not ok_rev:
            dd = server()['data']
            print('  DEBUG q', json.dumps(dd['rooms'][room_id]['st']['q'])[:900])
            print('  DEBUG inputs', json.dumps(dd.get('inputs', {}).get(room_id, {}))[:1500])
            for pl in (A, B, C):
                print('  DEBUG', pl.name, (await pl.text())[-300:].replace('\n', ' | '))
        check(ok_rev, 'Auswertung startet, wenn alle abgegeben haben')
        rows = await shy.page.inner_text('.review')
        check('am nächsten dran' in rows, 'Nächste Schätzung wird als richtig vorgeschlagen')
        await shy.shot('08-host-schaetzung')
        await shy.click('Übernehmen')
        await shy.click('Lösung allen zeigen')
        check(await C.wait('Lösung: 250'), 'Lösung erscheint bei allen')
        first = await C.page.inner_text('.est-list li:first-child')
        check(A.name in first and '5 daneben' in first, f'Schätzungen nach Abstand sortiert: {first!r}')
        await C.shot('09-schaetzung-aufgeloest')
        check(st()['scores'][A.uid] == 500 and st()['scores'][B.uid] == 0, f'Punkte: {A.name} 300+200, {B.name} 0')
        await shy.click('Zurück zum Board')

        # ---- 50:50 + Timer, die anderen passen ----
        print('\n== Joker 50:50, „Ohne Joker“ und Timer ==')
        await C.wait('Du bist dran')
        await C.act('quiz:pick', b='0', c='0', r='1')
        for pl in (A, B):
            await joker_round(pl)
            await pl.click('Ohne Joker weiter')
        check(await A.wait('Du spielst diese Frage ohne Joker.'), 'Wer passt, sieht das')
        await shy.page.wait_for_timeout(600)
        check(st()['q']['stage'] == 'joker', f'{C.name} überlegt noch – die Runde läuft weiter')
        await use(C, 'fifty')
        await C.wait('Du antwortest!')
        q = st()['q']
        check(q['time'] == 20 and q['deadline'] and q['deadline'] - q['revealedAt'] == 20000, 'Timer der Frage läuft (20 s) ab dem Aufdecken')
        await shy.act('quiz:timer', op='add', s='10')
        await shy.page.wait_for_timeout(400)
        check(st()['q']['deadline'] - q['deadline'] >= 10000, 'Host verlängert um 10 Sekunden')
        await shy.act('quiz:timer', op='stop')
        await shy.page.wait_for_timeout(400)
        check(st()['q'].get('deadline') is None, 'Host stoppt den Timer')
        await C.page.wait_for_selector('.opt.gone', timeout=8000)
        gone = await C.page.eval_on_selector_all('.opt.gone', 'els => els.map(e => e.textContent)')
        check(len(gone) == 2 and not any('Blau' in g for g in gone), f'50:50 nimmt zwei falsche Antworten weg: {gone}')
        check('hide' not in json.dumps(st()), 'Was bei 50:50 wegfällt, steht nicht im Spielstand')
        await C.shot('10-fifty')
        await C.page.locator('[data-action="quiz:choose"][data-i="2"]').click()
        await C.click('Antwort abgeben')
        await shy.wait('App meint: richtig')
        await shy.click('Übernehmen')
        await shy.click('Zurück zum Board')

        # ---- Neues Feld (Tausch) + Aussetzen + Ton mit gemeinsamer Wiedergabe ----
        print('\n== Joker Neues Feld, Aussetzen, Tonfrage mit gemeinsamer Wiedergabe ==')
        await A.wait('Du bist dran')
        await A.act('quiz:pick', b='0', c='1', r='0')
        await joker_round(A)
        await use(A, 'swap')
        await A.wait('Du bist dran')
        s2 = st()
        check('0_1_0' not in (s2.get('used') or {}) and s2['turn'] == A.uid and s2['phase'] == 'board', 'Feld bleibt offen, dieselbe Person wählt neu')
        await A.act('quiz:pick', b='0', c='2', r='0')
        await joker_round(B)
        await B.page.locator('[data-action="quiz:jsel"][data-type="skip"]').click()
        check(await B.page.locator('[data-action="quiz:juse"]').is_disabled(), 'Aussetzen braucht ein Ziel')
        check(await B.page.locator('.jr-off [data-off="swap"]').count() == 1, 'Neues Feld nur für die Person, die gewählt hat')
        await B.page.locator(f'[data-action="quiz:jtarget"][data-uid="{C.uid}"]').click()
        await B.shot('11a-aussetzen-ziel')
        await B.page.locator('[data-action="quiz:juse"]').click()
        check(await C.wait(f'{B.name} lässt dich bei dieser Frage aussetzen.'), 'Die betroffene Person sieht, dass sie aussetzt')
        await shy.wait('Welcher Ton ist das?')
        check(await C.wait('Du setzt bei dieser Frage aus.'), 'Wer aussetzt, kann nicht buzzern')
        started = False
        for _ in range(40):
            await shy.page.wait_for_timeout(250)
            if (st()['q'] or {}).get('play'):
                started = True
                break
        check(started and st()['q']['play']['state'] == 'play', 'Ton startet von selbst, sobald alle bereit sind')
        await B.page.wait_for_timeout(1500)
        playing = await B.page.evaluate("() => { const a = document.querySelector('.qmedia.audio audio'); return a ? [a.paused, a.currentTime] : null; }")
        check(playing and playing[0] is False and playing[1] > 0.3, f'Ton läuft bei den Mitspielenden: {playing}')
        await shy.shot('11-host-ton')
        await shy.act('quiz:media', op='pause')
        await B.page.wait_for_timeout(1200)
        paused = await B.page.evaluate("() => document.querySelector('.qmedia.audio audio').paused")
        check(paused, 'Host pausiert – bei allen ist Pause')
        await shy.click('Niemand weiß es')
        await shy.click('Zurück zum Board')

        # ---- Schutzschild ----
        print('\n== Joker Schutzschild ==')
        await shy.page.locator('[data-slot="rules-wrap"] summary').click()
        await shy.act('quiz:rule', rule='penalty', value='full')
        await shy.act('quiz:rule', rule='negative', value='true')
        await B.wait('Du bist dran')
        before = st()['scores'][B.uid]
        await B.act('quiz:pick', b='0', c='0', r='2')
        await joker_round(B)
        await use(B, 'shield')
        await B.wait('Du antwortest!')
        await shy.page.locator('[data-action="quiz:quick"][data-ok="0"]').click()
        await shy.page.wait_for_timeout(600)
        check(st()['scores'][B.uid] == before, f'Falsch, aber kein Abzug dank Schild ({before} → {st()["scores"][B.uid]})')
        await shy.click('Zurück zum Board')

        # ---- Alle passen: Frage geht sofort auf ----
        print('\n== Alle ohne Joker: keine Wartezeit ==')
        await C.wait('Du bist dran')
        await C.act('quiz:pick', b='0', c='1', r='0')
        await joker_round(C)
        check(await B.wait('Deine Joker passen nicht zu dieser Frage.'), 'Wer keinen passenden Joker hat, sieht das')
        t0 = st()['q']['pickedAt']
        for pl in (A, C):
            await pl.click('Ohne Joker weiter')
        await C.wait('Du antwortest!')
        q = st()['q']
        check(q['revealedAt'] - t0 < 8000, f'Haben alle gepasst, geht die Frage gleich auf ({q["revealedAt"] - t0} ms)')
        await C.page.fill('.answer-input', '900')
        await C.page.locator('.answer-form button[type="submit"]').click()
        check(await shy.wait('App meint: richtig'), '900 liegt im Fehlerbereich von ±10 % um 860')
        await shy.click('Übernehmen')
        await shy.click('Zurück zum Board')

        # ================= Zweites Spiel: Joker auf dem Board =================
        print('\n== Board-Modus: Lobby ==')
        await shy.act('quiz:close')
        await shy.page.locator('.overlay [data-sa="ok"]').click()
        await shy.page.wait_for_timeout(800)
        await shy.click('Quiz hosten')
        await shy.wait('Testabend')
        await shy.page.locator('[data-action="quiz:host"]').first.click()
        await shy.wait('Dein Raum ist offen')
        await shy.act('quiz:jmode', mode='board')
        await shy.wait('gelten für die nächste Frage')
        check(await shy.page.locator('[data-action="quiz:jset"][data-type="swap"][data-d="1"]').is_disabled(), 'Neues Feld gibt es auf dem Board nicht')
        for j in ['double', 'skip', 'peek', 'fifty', 'shield']:
            await shy.act('quiz:jset', type=j, d='1')
            await shy.page.wait_for_timeout(120)
        await shy.page.locator('[data-slot="rules"] [data-rule="penalty"][data-value="half"]').click()
        await shy.shot('30-host-lobby-board', full=True)
        d = server()['data']
        room2 = next(k for k, r in d['rooms'].items() if r['game'] == 'quiz')
        for pl in (lisa, tom, mia):
            await pl.wait('Testabend mit Shy')
            await pl.page.locator('[data-action="join-room"]').first.click()
            await pl.wait('Warte, bis das Spiel startet.')
        check(await lisa.wait('Joker setzt ihr auf dem Board ein'), 'Mitspielende sehen, wie Joker gehen')
        await shy.wait('Spielende (3)')
        await shy.page.locator('[data-action="quiz:rule"][data-rule="pickBy"][data-value="turn"]').first.click()  # Spielende wählen selbst (Standard: nur der Host)
        await shy.page.wait_for_timeout(250)
        await shy.click('Spiel starten')
        await shy.page.wait_for_timeout(600)

        def st2():
            return server()['data']['rooms'][room2]['st']

        order = st2()['order']
        A2, B2, C2 = (by_uid[u] for u in order)
        print(f'  Reihenfolge: {A2.name}, {B2.name}, {C2.name}')

        def left2(pl, j):
            return st2()['jokers']['left'][pl.uid][j]

        print('\n== Board-Modus: einsetzen, zurücknehmen, nur einer pro Frage ==')
        await A2.wait('Du bist dran')
        await B2.wait('Deine Joker')
        await B2.act('quiz:bsel', type='double')
        await B2.shot('31-board-joker-auswahl')
        await B2.act('quiz:barm')
        check(await C2.wait(f'{B2.name} spielt die nächste Frage doppelt.'), 'Alle sehen den Joker für die nächste Frage')
        check(await C2.wait('Für die nächste Frage ist schon ein Joker eingesetzt.'), 'Die anderen können keinen mehr einsetzen')
        check(await C2.page.locator('[data-action="quiz:bsel"]').count() == 0, 'Ihre Joker sind gesperrt')
        await C2.shot('32-board-joker-vergeben')
        res = await C2.page.evaluate(SEND, [f'inputs/{room2}/{C2.uid}/joker', {'id': 'spaet2', 'type': 'fifty'}])
        await shy.page.wait_for_timeout(500)
        rej = (st2().get('jrej') or {}).get(C2.uid) or {}
        check('schon ein Joker' in (rej.get('why') or '') and left2(C2, 'fifty') == 1, f'Zweiter Joker wird abgelehnt ({rej})')
        check(await shy.wait('Joker zurückgeben'), 'Host sieht den Joker für die nächste Frage')
        await B2.act('quiz:bcancel')
        await shy.page.wait_for_timeout(600)
        check(not st2().get('jarm') and left2(B2, 'double') == 1, 'Zurücknehmen geht, solange keine Frage gewählt ist')
        check(await B2.page.locator('[data-action="quiz:jsel"][data-type="shield"], [data-action="quiz:bsel"][data-type="shield"]').count() == 1, 'Schutzschild ist da, weil falsche Antworten Punkte kosten')
        await B2.act('quiz:bsel', type='peek')
        await B2.act('quiz:barm')
        await shy.page.wait_for_timeout(600)
        check((st2().get('jarm') or {}).get('type') == 'peek', 'Spicken für die nächste Frage eingesetzt')

        print('\n== Board-Modus: unpassender Joker kommt zurück ==')
        await A2.act('quiz:pick', b='0', c='0', r='0')
        for pl in (A2, B2, C2):
            await pl.wait('Welches Tier ist das?')
        check(await B2.wait('Dein Joker Spicken passt nicht zu dieser Frage – du bekommst ihn zurück.'), 'Unpassender Joker wird angesagt und zurückgegeben')
        check(left2(B2, 'peek') == 1 and not st2()['q'].get('joker'), 'Spicken ist wieder da und wirkt nicht')
        await B2.shot('33-board-joker-zurueck')
        await shy.page.locator('[data-action="quiz:quick"][data-ok="1"]').click()
        await shy.click('Zurück zum Board')

        print('\n== Board-Modus: Aussetzen trifft die Person, die dran ist; Host greift ein ==')
        await B2.wait('Du bist dran')
        await C2.act('quiz:bsel', type='skip')
        await C2.act('quiz:btarget', uid=B2.uid)
        await C2.act('quiz:barm')
        check(await B2.wait(f'{C2.name} lässt dich bei der nächsten Frage aussetzen.'), 'B sieht, dass sie aussetzen soll')
        await B2.act('quiz:pick', b='0', c='0', r='1')
        await shy.wait('Welche Farbe hat der Himmel?')
        q2 = st2()['q']
        # Seit 2.7: Wer bei einer Reihum-Frage gewählt hat, ist vor dem Aussetzen geschützt
        check(q2['picker'] == B2.uid and q2['answering'] == B2.uid, f'{B2.name} hat gewählt und ist geschützt – {B2.name} antwortet')
        check(not (st2().get('fx') or {}).get('skip') and left2(C2, 'skip') == 1, 'Aussetzen gegen die wählende Person wirkt nicht, der Joker kommt zurück')
        check(await C2.wait('du bekommst ihn zurück'), f'{C2.name} erfährt, dass der Joker zurückkommt')
        await shy.act('quiz:player', uid=A2.uid)
        await shy.page.locator('.overlay [data-sa="juse"][data-type="double"]').click()
        await shy.page.wait_for_timeout(600)
        jq = st2()['q'].get('joker') or {}
        check(jq.get('by') == 'host' and jq.get('uid') == A2.uid and left2(A2, 'double') == 0, 'Host setzt einen Joker für jemanden ein')
        check(await A2.wait('setzt Doppelt für dich ein'), 'Die Person sieht es')
        await shy.shot('34-host-joker-aktiv')
        await shy.click('Niemand weiß es')
        await shy.click('Zurück zum Board')
        check(not st2().get('fx'), 'Nach der Frage wirkt kein Joker mehr')

        print('\n== Aufräumen ==')
        await shy.act('quiz:close')
        await shy.page.locator('.overlay [data-sa="ok"]').click()
        await shy.page.wait_for_timeout(800)
        d = server()['data']
        check(room2 not in d.get('rooms', {}) and room2 not in d.get('media', {}) and room2 not in d.get('inputs', {}) and room_id not in d.get('rooms', {}), 'Räume, Eingaben und Medien sind gelöscht')

        print('\n== Fehler in den Browsern ==')
        for pl in (shy, lisa, tom, mia):
            check(not pl.errors, f'{pl.name}: keine JavaScript-Fehler {pl.errors[:3]}')
        await browser.close()
    print(f'\n{checks - len(problems)} von {checks} Prüfungen ok')


asyncio.run(main())
# Exit-Code 1, wenn eine Prüfung gescheitert ist (run-e2e.sh wertet das aus)
sys.exit(1 if problems else 0)

# Randfälle: Feld wieder öffnen, Neuladen nach dem Abgeben, Nachschicken einer zweiten Antwort,
# Verbindung weg bei „Alle“-Fragen, Host lädt mitten in der Joker-Runde neu, Spieler lädt beim Buzzer neu,
# Rauswurf während jemand antwortet, Wiederkommen mit Punkten und Jokern. Alle Spielenden am PC.
import asyncio, json, sys, urllib.request
from playwright.async_api import async_playwright

import common

BASE = common.BASE
URL = BASE + '/app/?dev'
CODE = 'Pizza-Drache-Wolke-42'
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


SEND = """async ([path, value]) => {
  const m = await import('/app/vendor/firebase.js');
  const db = m.getDatabase();
  try { await m.set(m.ref(db, path), value); return 'OK'; } catch (e) { return e.code; }
}"""


class Player:
    def __init__(self, name, browser):
        self.name, self.browser, self.errors = name, browser, []
        self.ctx = self.page = None
        self.storage = None

    @property
    def uid(self):
        return next((u for u, m in server()['data'].get('members', {}).items() if m['name'] == self.name), None)

    async def open(self):
        vp = {'width': 1280, 'height': 900} if self.name == 'Shy' else {'width': 1440, 'height': 900}
        if not self.ctx:
            self.ctx = await self.browser.new_context(viewport=vp, service_workers='block', locale='de-DE', storage_state=self.storage)
        self.page = await self.ctx.new_page()
        self.page.on('pageerror', lambda e: self.errors.append(str(e)))
        self.page.on('console', lambda m: m.type == 'error' and 'ERR_' not in m.text and self.errors.append(m.text))
        await self.page.goto(URL)

    async def crash(self):
        """Fenster hart schließen (wie Absturz oder Internet weg)."""
        self.storage = await self.ctx.storage_state()
        await self.ctx.close()
        self.ctx = self.page = None

    async def text(self):
        return await self.page.inner_text('body')

    async def wait(self, s, timeout=10000):
        try:
            await self.page.wait_for_function('s => document.body.innerText.includes(s)', arg=s, timeout=timeout)
            return True
        except Exception:
            body = (await self.text())[:400]
            problems.append(f'{self.name}: "{s}" erschien nicht. Seite: {body!r}')
            print(f'  ✗ {self.name}: wartete vergeblich auf "{s}"')
            return False

    async def has(self, s):
        return s in await self.page.inner_text('body')

    async def click(self, label):
        await self.page.get_by_role('button', name=label).first.click()

    async def act(self, action, **data):
        sel = f'[data-action="{action}"]' + ''.join(f'[data-{k}="{v}"]' for k, v in data.items())
        await self.page.locator(sel).first.click()


async def main():
    urllib.request.urlopen(BASE + '/__reset').read()
    async with async_playwright() as p:
        browser = await p.chromium.launch(**common.CHROME)
        shy = Player('Shy', browser)
        await shy.open()
        await shy.wait('Gruppe einrichten')
        await shy.page.fill('input[name=code]', CODE)
        await shy.page.fill('input[name=name]', 'Shy')
        await shy.page.click('button[type=submit]')
        await shy.wait('Was spielen wir?')
        lisa, tom, mia = Player('Lisa', browser), Player('Tom', browser), Player('Mia', browser)
        for pl in (lisa, tom, mia):
            await pl.open()
            await pl.wait('Gruppe beitreten')
            await pl.page.fill('input[name=code]', CODE)
            await pl.page.fill('input[name=name]', pl.name)
            await pl.page.click('button[type=submit]')
            await pl.wait('Was spielen wir?')

        await shy.click('Quiz hosten')
        await shy.click('Beispiel-Quiz laden')
        await shy.wait('15 von 15 Fragen ausgefüllt')
        await shy.page.locator('[data-action="quiz:host"]').first.click()
        await shy.wait('Dein Raum ist offen')
        for j in ['double', 'peek']:
            await shy.act('quiz:jset', type=j, d='1')
            await shy.page.wait_for_timeout(150)
        d = server()['data']
        room = next(k for k, r in d['rooms'].items() if r['game'] == 'quiz')
        for pl in (lisa, tom, mia):
            await pl.wait('Beispiel-Quiz mit Shy')
            await pl.page.locator('[data-action="join-room"]').first.click()
            await pl.wait('Warte, bis das Spiel startet.')
        await shy.wait('Spielende (3)')
        await shy.page.locator('[data-action="quiz:rule"][data-rule="pickBy"][data-value="turn"]').first.click()  # Spielende wählen selbst (Standard: nur der Host)
        await shy.page.wait_for_timeout(250)
        await shy.click('Spiel starten')
        await shy.page.wait_for_timeout(600)

        def st():
            return server()['data']['rooms'][room]['st']

        by_uid = {pl.uid: pl for pl in (lisa, tom, mia)}
        order = st()['order']
        A, B, C = (by_uid[u] for u in order)
        print(f'  Reihenfolge: {A.name}, {B.name}, {C.name}')

        async def pass_round(players):
            for pl in players:
                try:
                    await pl.page.wait_for_selector('.stage-title:has-text("Joker-Runde")', timeout=8000)
                except Exception:
                    pass
                btn = pl.page.locator('[data-action="quiz:jpass"]')
                if await btn.count():
                    await btn.first.click()

        async def choose(pl, i):
            await pl.page.locator(f'[data-action="quiz:choose"][data-i="{i}"]').click()
            await pl.page.locator('[data-action="quiz:send"]').click()

        # ---------- 1. Feld wieder öffnen: alte Antworten zählen nicht ----------
        print('\n== Feld wird zurückgelegt bzw. wieder geöffnet ==')
        await A.wait('Du bist dran')
        await A.act('quiz:pick', b='0', c='1', r='2')  # Pikachu, Auswahl für alle
        await pass_round((A, B, C))
        for pl in (A, B, C):
            await pl.wait('Welches Pokémon hat im Nationaldex die Nummer 25?')
        await choose(A, 1)
        await choose(B, 0)
        await shy.click('Frage zurücklegen')
        await shy.page.wait_for_timeout(800)
        check(st()['phase'] == 'board' and '0_1_2' not in (st().get('used') or {}), 'Host legt die Frage zurück, das Feld ist wieder offen')
        await A.wait('Du bist dran')
        await A.act('quiz:pick', b='0', c='1', r='2')
        await pass_round((A, B, C))
        await A.wait('Welches Pokémon hat im Nationaldex die Nummer 25?')
        await shy.page.wait_for_timeout(800)
        q = st()['q']
        check(q['stage'] == 'all' and not q.get('given'), f'Neue Öffnung: keine alten Antworten übernommen (given={q.get("given")})')
        check(await A.page.locator('[data-action="quiz:choose"]').count() == 4, f'{A.name} kann neu antworten')

        # ---------- 2. Neuladen nach dem Abgeben, zweite Antwort nachschicken ----------
        print('\n== Neuladen nach dem Abgeben, zweite Antwort per Datenbank ==')
        await choose(A, 1)
        await A.wait('Abgegeben')
        await A.page.reload()
        check(await A.wait('Abgegeben.') and await A.has('Antwort ändern'), 'Nach dem Neuladen steht weiter „Abgegeben“ (ändern geht, bis alle abgegeben haben)')
        check(await A.page.locator('[data-action="quiz:choose"]').count() == 0, 'Kein zweites Abgeben über die Oberfläche')
        res = await A.page.evaluate(SEND, [f'inputs/{room}/{A.uid}/answer', {'key': q['key'], 'attempt': 1, 'choice': 3}])
        await choose(B, 1)
        # ---------- 3. Verbindung weg: C stürzt ab, Auswertung kommt trotzdem ----------
        print('\n== Jemand verliert die Verbindung bei einer Frage für alle ==')
        await C.crash()
        try:
            await shy.page.wait_for_function("() => document.body.innerText.includes('Vorschlag – du entscheidest')", timeout=15000)
            ok = True
        except Exception:
            ok = False
        check(ok, 'Haben alle, die online sind, abgegeben, kommt die Auswertung von selbst')
        await shy.page.wait_for_timeout(500)
        given = st()['q'].get('given') or {}
        check(res == 'OK' and (given.get(A.uid) or {}).get('choice') == 3, f'Bis alle abgegeben haben, zählt die zuletzt geschickte Antwort ({given.get(A.uid)})')
        await shy.click('Übernehmen')
        await shy.click('Zurück zum Board')
        await C.open()
        check(await C.wait('Beispiel-Quiz'), f'{C.name} ist nach dem Absturz wieder im Spiel')

        # ---------- 4. Host lädt mitten in der Joker-Runde neu ----------
        print('\n== Host lädt mitten in der Joker-Runde neu ==')
        await B.wait('Du bist dran')
        await B.act('quiz:pick', b='0', c='0', r='0')  # Reihum-Frage
        await B.page.wait_for_selector('.stage-title:has-text("Joker-Runde")', timeout=8000)
        await shy.page.reload()
        await shy.wait('Joker-Runde')
        check(await B.wait('Wie viele Bits hat ein Byte?', timeout=25000), 'Nach dem Neuladen geht die Frage trotzdem auf')
        check(st()['q']['stage'] == 'answer' and st()['q']['answering'] == B.uid, f'{B.name} antwortet')

        # ---------- 5. Rauswurf, während jemand antwortet; Wiederkommen ----------
        print('\n== Rauswurf während jemand antwortet ==')
        await shy.act('quiz:player', uid=B.uid)
        await shy.page.locator('.overlay [data-sa="kick"]').click()
        await shy.page.locator('.overlay [data-sa="ok"]').click()
        check(await B.wait('Du wurdest aus dem Raum entfernt.'), f'{B.name} sieht, dass sie entfernt wurde')
        await shy.page.locator('[data-action="quiz:quick"][data-ok="0"]').click()
        await shy.page.wait_for_timeout(800)
        q = st()['q']
        check(q['stage'] in ('buzz', 'closed') and B.uid not in (q.get('buzz') or {}).get('times', {}), f'Host kann weiter werten, Frage läuft für die anderen weiter ({q["stage"]})')
        score_before = st()['scores'].get(B.uid)
        jokers_before = st()['jokers']['left'].get(B.uid)
        await B.page.locator('[data-action="join-room"]').first.click()
        await B.wait('Beispiel-Quiz')
        await shy.page.wait_for_timeout(800)
        check(st()['scores'].get(B.uid) == score_before and st()['jokers']['left'].get(B.uid) == jokers_before, f'{B.name} kommt mit Punkten und Jokern zurück')
        await shy.click('Niemand weiß es') if await shy.page.locator('[data-action="quiz:skip"]').count() else None
        await shy.click('Zurück zum Board')

        # ---------- 6. Spieler lädt beim Buzzer neu ----------
        print('\n== Neuladen beim Buzzer ==')
        turn = by_uid[st()['turn']]
        await turn.wait('Du bist dran')
        await turn.act('quiz:pick', b='0', c='1', r='1')  # Buzzer-Frage
        await pass_round((lisa, tom, mia))
        other = next(pl for pl in (lisa, tom, mia) if pl is not turn)
        await other.wait('In welchem Spiel jagen dich Creeper')
        await other.page.reload()
        await other.page.wait_for_selector('[data-buzzer]', timeout=10000)
        await other.page.wait_for_selector('.buzzer.open', timeout=15000)
        await other.page.wait_for_timeout(300)
        await other.page.keyboard.press('Space')
        check(await shy.wait(f'{other.name} antwortet', timeout=8000), 'Nach dem Neuladen kann man normal buzzern (Leertaste)')
        await shy.page.locator('[data-action="quiz:quick"][data-ok="1"]').click()
        await shy.click('Zurück zum Board')

        # ---------- 7. Frage für alle: Die letzte fehlende Person verlässt den Raum ----------
        print('\n== Letzte fehlende Person verlässt den Raum ==')
        turn = by_uid[st()['turn']]
        await turn.wait('Du bist dran')
        await turn.act('quiz:pick', b='0', c='2', r='2')  # Eiffelturm, Schätzfrage für alle
        await pass_round((lisa, tom, mia))
        leaver = next(pl for pl in (lisa, tom, mia) if pl is not turn)
        answerers = [pl for pl in (lisa, tom, mia) if pl is not leaver]
        for pl, guess in zip(answerers, ('300', '400')):
            await pl.wait('Wie hoch ist der Eiffelturm')
            await pl.page.fill('.answer-input', guess)
            await pl.page.press('.answer-input', 'Enter')
            await pl.wait('Abgegeben')
        await shy.page.wait_for_timeout(600)
        check(st()['q']['stage'] == 'all', 'Zwei haben abgegeben, die dritte Person fehlt noch')
        await leaver.act('quiz:leave')
        await leaver.page.locator('.overlay [data-sa="ok"]').click()
        try:
            await shy.page.wait_for_function("() => document.body.innerText.includes('Vorschlag – du entscheidest')", timeout=2500)
            ok = True
        except Exception:
            ok = False
        check(ok, 'Geht die letzte fehlende Person, kommt die Auswertung sofort')

        # ---------- 8. Punkte frei eintragen (nicht nur in 50er-Schritten) ----------
        print('\n== Punkte frei eintragen ==')
        P1 = answerers[0]
        before = st()['scores'][P1.uid]
        await shy.act('quiz:custom', uid=P1.uid)
        await shy.page.fill('.overlay input[name=pts]', '25')
        await shy.page.locator('.overlay button[type=submit]').click()
        await shy.page.wait_for_timeout(300)
        check(await shy.page.locator('.overlay').count() == 0, 'Sonderpunkte 25 werden angenommen (Fenster geht zu)')
        await shy.act('quiz:apply')
        await shy.page.wait_for_timeout(800)
        check(st()['scores'][P1.uid] == before + 25, f'{P1.name} bekommt genau 25 Punkte ({before} → {st()["scores"][P1.uid]})')
        await shy.click('Zurück zum Board')
        await shy.act('quiz:player', uid=P1.uid)
        await shy.page.fill('.overlay input[name=score]', '205')
        await shy.page.locator('.overlay button[type=submit]').click()
        await shy.page.wait_for_timeout(800)
        check(st()['scores'][P1.uid] == 205, f'Punktestand lässt sich auf 205 setzen ({st()["scores"][P1.uid]})')
        await shy.act('quiz:player', uid=P1.uid)
        await shy.page.fill('.overlay input[name=score]', '')
        await shy.page.locator('.overlay button[type=submit]').click()
        check(await shy.wait('Gib eine Zahl ein.'), 'Leeres Feld: Hinweis statt Punkte auf 0')
        await shy.page.wait_for_timeout(500)
        check(st()['scores'][P1.uid] == 205, 'Punkte bleiben bei leerem Feld unverändert')
        await shy.page.keyboard.press('Escape')

        print('\n== Fehler in den Browsern ==')
        for pl in (shy, lisa, tom, mia):
            errs = [e for e in pl.errors if 'Raum' not in e]
            check(not errs, f'{pl.name}: keine JavaScript-Fehler {errs[:3]}')
        await browser.close()
    print(f'\n{checks - len(problems)} von {checks} Prüfungen ok')


asyncio.run(main())
# Exit-Code 1, wenn eine Prüfung gescheitert ist (run-e2e.sh wertet das aus)
sys.exit(1 if problems else 0)

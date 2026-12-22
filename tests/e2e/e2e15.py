# Emotes (Sticker) im Raum: schicken, bei allen sehen, Spam-Bremse, Host schaltet aus, ausblenden, Aufräumen.
# Läuft im Testmodus (?dev) mit Platzhalter-Emotes.
import asyncio, json, os, sys, urllib.request
from playwright.async_api import async_playwright

import common

BASE = common.BASE
URL = BASE + '/app/?dev'
CODE = 'Pizza-Drache-Wolke-42'
SHOTS = common.shots_dir(__file__)
os.makedirs(SHOTS, exist_ok=True)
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


QUIZ = {
    'title': 'Team-Test',
    'defaultMode': 'turn',
    'duels': {
        'lists': [{'title': 'Farben', 'items': ['Rot', 'Blau', 'Grün', 'Gelb'], 'seconds': 10}],
        'questions': [{'type': 'text', 'question': 'Hauptstadt von Italien?', 'answer': 'Rom'}],
    },
    'boards': [{
        'title': 'Eins',
        'categories': [
            {'name': 'Teams', 'team': 'all', 'questions': [
                {'value': 100, 'question': 'Hauptstadt von Frankreich?', 'answer': 'Paris'},
                {'value': 200, 'question': 'Lieblingsfarbe?', 'team': 'same', 'prize': 'duel'},
            ]},
            {'name': 'Staffel', 'questions': [
                {'value': 100, 'question': 'Größter Planet?', 'answer': 'Jupiter', 'team': 'relay'},
                {'value': 200, 'question': 'Pikachu-Nummer?', 'answer': '25', 'mode': 'buzzer'},
            ]},
            {'name': 'Schätzen', 'questions': [
                {'value': 100, 'question': 'Wie viele Beine haben 25 Spinnen?', 'type': 'estimate', 'number': 200, 'mode': 'all', 'scoring': 'rank'},
                {'value': 100, 'question': 'Wie hoch ist der Eiffelturm in Metern?', 'type': 'estimate', 'number': 330, 'mode': 'all', 'scoring': 'tiers',
                 'tiers': {'mode': 'pct', 'steps': [{'d': 10, 'p': 100}, {'d': 20, 'p': 50}]}},
            ]},
        ],
    }],
}

IMPORT = """async (raw) => {
  const L = await import('/app/games/quiz/library.js');
  const { quiz, errors } = L.validateQuiz(raw);
  L.saveQuiz(quiz);
  return { id: quiz.id, errors };
}"""


class Player:
    def __init__(self, name, browser, w=1440):
        self.name, self.browser, self.errors, self.w = name, browser, [], w
        self.ctx = self.page = None

    @property
    def uid(self):
        return next((u for u, m in server()['data'].get('members', {}).items() if m['name'] == self.name), None)

    async def open(self):
        self.ctx = await self.browser.new_context(viewport={'width': self.w, 'height': 900 if self.w > 700 else 844}, service_workers='block', locale='de-DE')
        self.page = await self.ctx.new_page()
        self.page.on('pageerror', lambda e: self.errors.append(str(e)))
        self.page.on('console', lambda m: m.type == 'error' and 'ERR_' not in m.text and 'PERMISSION' not in m.text and self.errors.append(m.text))
        await self.page.goto(URL)

    async def wait(self, s, timeout=10000):
        try:
            await self.page.wait_for_function('s => document.body.innerText.includes(s)', arg=s, timeout=timeout)
            return True
        except Exception:
            body = (await self.page.inner_text('body'))[:500]
            problems.append(f'{self.name}: "{s}" erschien nicht. Seite: {body!r}')
            print(f'  ✗ {self.name}: wartete vergeblich auf "{s}"')
            return False

    async def has(self, s):
        return s in await self.page.inner_text('body')

    async def act(self, action, **data):
        sel = f'[data-action="{action}"]' + ''.join(f'[data-{k}="{v}"]' for k, v in data.items())
        await self.page.locator(sel).first.click()

    async def answer(self, text):
        await self.page.wait_for_selector('[data-form="quiz-answer"] .answer-input', timeout=8000)
        await self.page.fill('[data-form="quiz-answer"] .answer-input', text)
        await self.page.press('[data-form="quiz-answer"] .answer-input', 'Enter')

    async def shot(self, name):
        await self.page.screenshot(path=f'{SHOTS}/{name}.png', full_page=True)




RAW = {'title': 'Emote-Test', 'boards': [{'title': 'Eins', 'categories': [
    {'name': 'Fragen', 'questions': [{'value': 100, 'question': 'Hauptstadt von Frankreich?', 'answer': 'Paris', 'mode': 'buzzer'}]}]}]}


# an der App vorbei direkt in die Datenbank schreiben (wie ein manipulierter Client)
DIRECT = """async ([room, uid, e]) => {
  const F = await import('/app/vendor/firebase.js');
  try { await F.set(F.ref(F.getDatabase(), `reactions/${room}/${uid}`), { e, at: F.serverTimestamp() }); return 'ging durch'; }
  catch (err) { return 'abgelehnt: ' + (err.code || err.message); }
}"""


def flies(pl, name=None):
    sel = '.emote-layer .emote-fly'
    if name:
        return pl.page.locator(sel, has_text=name).count()
    return pl.page.locator(sel).count()


async def send(pl, eid):
    await pl.page.locator('.topbar .emote-btn').click()
    await pl.page.wait_for_selector('.emote-panel')
    await pl.page.locator(f'.emote-panel [data-emote="{eid}"]').click()


async def main():
    urllib.request.urlopen(BASE + '/__reset').read()
    async with async_playwright() as p:
        browser = await p.chromium.launch(**common.CHROME)
        shy, lisa, tom = Player('Shy', browser, 1440), Player('Lisa', browser, 1440), Player('Tom', browser, 390)
        await shy.open(); await shy.wait('Gruppe einrichten')
        await shy.page.fill('input[name=code]', CODE); await shy.page.fill('input[name=name]', 'Shy'); await shy.page.click('button[type=submit]')
        await shy.wait('Was spielen wir?')
        for pl in (lisa, tom):
            await pl.open(); await pl.wait('Gruppe beitreten')
            await pl.page.fill('input[name=code]', CODE); await pl.page.fill('input[name=name]', pl.name); await pl.page.click('button[type=submit]')
            await pl.wait('Was spielen wir?')
        check(await shy.page.locator('.topbar .emote-btn:not([hidden])').count() == 0, 'Ohne Raum kein Emote-Knopf')
        res = await shy.page.evaluate(IMPORT, RAW)
        await shy.page.get_by_role('button', name='Quiz hosten').first.click()
        await shy.wait('Emote-Test')
        await shy.act('quiz:host', id=res['id'])
        await shy.wait('Dein Raum ist offen')
        room = next(k for k, r in server()['data']['rooms'].items() if r['game'] == 'quiz')
        for pl in (lisa, tom):
            await pl.wait('Emote-Test'); await pl.page.locator('[data-action="join-room"]').first.click()
            await pl.wait('Warte, bis das Spiel startet.')
        for pl in (shy, lisa, tom):
            await pl.page.wait_for_selector('.topbar .emote-btn:not([hidden])', timeout=5000)
        check(True, 'Alle im Raum haben den Emote-Knopf (auch der Host)')

        print('\n== Schicken und bei allen sehen ==')
        await send(lisa, 'test-gg')
        check(await lisa.page.locator('.emote-panel').count() == 0, 'Auswahl geht nach dem Schicken zu')
        for pl in (shy, tom, lisa):
            await pl.page.wait_for_selector('.emote-layer .emote-fly.go', timeout=5000)
        check(await shy.page.locator('.emote-fly', has_text='Lisa').count() == 1 and await shy.has('GG'), 'Shy sieht „GG“ von Lisa')
        await tom.page.screenshot(path=f'{SHOTS}/emote-tom.png')
        await shy.page.screenshot(path=f'{SHOTS}/emote-host.png')
        await lisa.page.wait_for_timeout(600)
        check(await flies(lisa, 'Lisa') == 1, 'Lisa sieht ihr eigenes Emote genau einmal')
        pe = await tom.page.evaluate("() => getComputedStyle(document.querySelector('.emote-layer')).pointerEvents")
        check(pe == 'none', 'Emotes fangen keine Klicks ab')
        r = server()['data'].get('reactions', {}).get(room, {})
        check(r.get(lisa.uid, {}).get('e') == 'test-gg', 'Server: Lisas letztes Emote gespeichert')

        print('\n== Spam-Bremse ==')
        await lisa.page.locator('.topbar .emote-btn').click()
        await lisa.page.wait_for_selector('.emote-panel')
        dis = await lisa.page.locator('.emote-panel [data-emote][disabled]').count()
        check(dis == await lisa.page.locator('.emote-panel [data-emote]').count() and await lisa.has('Gleich wieder'), 'Direkt danach: kurz warten')
        await lisa.page.wait_for_timeout(250)
        await lisa.page.screenshot(path=f'{SHOTS}/emote-panel-warten.png')
        await tom.page.screenshot(path=f'{SHOTS}/emote-tom-2.png')
        await lisa.page.keyboard.press('Escape')
        check(await lisa.page.locator('.emote-panel').count() == 0, 'Esc schließt die Auswahl')
        # an der App vorbei direkt schreiben: die Regeln lassen das zu schnelle Emote nicht durch
        ok = await lisa.page.evaluate(DIRECT, [room, lisa.uid, 'test-lol'])
        await lisa.page.wait_for_timeout(300)
        r = server()['data'].get('reactions', {}).get(room, {})
        check(r.get(lisa.uid, {}).get('e') == 'test-gg', f'Server lehnt Emotes schneller als alle 2 s ab ({ok})')
        await lisa.page.wait_for_timeout(3000)
        await send(lisa, 'test-lol')
        await shy.page.wait_for_function("() => [...document.querySelectorAll('.emote-fly')].some((e) => e.textContent.includes('LOL'))", timeout=5000)
        check(await flies(shy, 'Lisa') == 1, 'Neues Emote ersetzt das alte von Lisa (pro Person eins)')
        # 5 in 30 s: das sechste muss warten
        for i in range(3):
            await lisa.page.wait_for_timeout(3100)
            await send(lisa, 'test-wow')
        await lisa.page.wait_for_timeout(3100)
        await lisa.page.locator('.topbar .emote-btn').click()
        await lisa.page.wait_for_selector('.emote-panel')
        txt = await lisa.page.inner_text('.emote-panel [data-ewait]')
        check('Gleich wieder' in txt and await lisa.page.locator('.emote-panel [data-emote]:not([disabled])').count() == 0, f'Nach 5 Emotes in 30 s ist erst mal Pause ({txt})')
        await lisa.page.keyboard.press('Escape')

        print('\n== Bei mir ausblenden ==')
        await tom.page.locator('.topbar .emote-btn').click()
        await tom.page.wait_for_selector('.emote-panel')
        await tom.page.locator('.emote-panel [data-eo="hide"]').check()
        await tom.page.mouse.click(10, 500)
        check(await tom.page.locator('.emote-panel').count() == 0, 'Klick daneben schließt die Auswahl')
        await tom.page.wait_for_timeout(3500)
        await send(shy, 'test-hype')
        await lisa.page.wait_for_function("() => [...document.querySelectorAll('.emote-fly')].some((e) => e.textContent.includes('HYPE'))", timeout=5000)
        await tom.page.wait_for_timeout(500)
        check(await flies(tom, 'Shy') == 0, 'Tom hat Emotes ausgeblendet und sieht keins')
        await tom.page.locator('.topbar .emote-btn').click()
        await tom.page.locator('.emote-panel [data-eo="hide"]').uncheck()
        await tom.page.keyboard.press('Escape')

        print('\n== Host schaltet Emotes aus ==')
        await shy.page.locator('.topbar .emote-btn').click()
        await shy.page.wait_for_selector('.emote-panel [data-eo="off"]')
        check(await lisa.page.locator('.emote-panel [data-eo="off"]').count() == 0, 'Nur der Host kann für alle ausschalten')
        await shy.page.locator('.emote-panel [data-eo="off"]').click()
        await tom.page.wait_for_selector('.topbar .emote-btn.off', timeout=5000)
        check(server()['data']['rooms'][room].get('emotesOff') is True, 'Server: Emotes im Raum aus')
        await tom.page.locator('.topbar .emote-btn').click()
        await tom.page.wait_for_selector('.emote-panel')
        check(await tom.has('hat Emotes in diesem Raum ausgeschaltet') and await tom.page.locator('.emote-panel [data-emote]:not([disabled])').count() == 0, 'Tom sieht: ausgeschaltet')
        await tom.page.screenshot(path=f'{SHOTS}/emote-aus-tom.png')
        await tom.page.keyboard.press('Escape')
        await tom.page.wait_for_timeout(500)
        await tom.page.evaluate(DIRECT, [room, tom.uid, 'test-f'])
        await tom.page.wait_for_timeout(300)
        check(server()['data'].get('reactions', {}).get(room, {}).get(tom.uid) is None, 'Server nimmt bei ausgeschalteten Emotes nichts an')
        await shy.page.locator('.emote-panel [data-eo="off"]').click()
        await tom.page.wait_for_selector('.topbar .emote-btn:not(.off)', timeout=5000)
        check('emotesOff' not in server()['data']['rooms'][room], 'Wieder eingeschaltet')
        await shy.page.keyboard.press('Escape')
        await send(tom, 'test-f')
        await lisa.page.wait_for_function("() => [...document.querySelectorAll('.emote-fly')].some((e) => e.textContent.includes('Tom'))", timeout=5000)
        check(True, 'Nach dem Einschalten kommen Emotes wieder an')

        print('\n== Spiel läuft: Emotes stören nicht ==')
        await shy.act('quiz:start')
        await lisa.wait('Fragen')
        await shy.act('quiz:host-pick', b='0', c='0', r='0')
        await lisa.page.wait_for_selector('[data-buzzer].open', timeout=15000)
        await lisa.page.wait_for_timeout(2600)
        await send(tom, 'test-gg')
        await lisa.page.wait_for_selector('.emote-fly.go', timeout=5000)
        await lisa.page.locator('[data-buzzer]').click()
        await shy.wait('Lisa antwortet')
        check(True, 'Buzzern klappt, während ein Emote fliegt')
        await shy.act('quiz:quick', ok='1')
        await shy.wait('Zurück zum Board')

        print('\n== Raum schließen räumt auf ==')
        await shy.page.get_by_role('button', name='Raum schließen').click()
        await shy.page.locator('.overlay [data-sa="ok"]').click()
        await shy.page.wait_for_timeout(600)
        d = server()['data']
        check(room not in d.get('rooms', {}) and room not in d.get('reactions', {}), 'Raum und Emotes gelöscht')
        await tom.wait('Was spielen wir?')
        check(await tom.page.locator('.emote-layer .emote-fly').count() == 0 and await tom.page.locator('.topbar .emote-btn:not([hidden])').count() == 0, 'Nach dem Raum: kein Knopf, keine Emotes')

        print('\n== Auch bei „Wer bin ich“ ==')
        await shy.act('open-room', game='werbinich')
        await shy.wait('Du bist Admin')
        await lisa.wait('Lobby von Shy')
        await lisa.page.locator('[data-action="join-room"]').first.click()
        await lisa.wait('Warte, bis die Runde startet.')
        await lisa.page.wait_for_selector('.topbar .emote-btn:not([hidden])', timeout=5000)
        await lisa.page.wait_for_timeout(3000)
        await send(lisa, 'test-hype')
        await shy.page.wait_for_function("() => [...document.querySelectorAll('.emote-fly')].some((e) => e.textContent.includes('Lisa'))", timeout=5000)
        check(True, 'Shy sieht Lisas Emote im Wer-bin-ich-Raum')
        await shy.page.locator('.topbar .emote-btn').click()
        check(await shy.page.locator('.emote-panel [data-eo="off"]').count() == 1, 'Admin kann für alle ausschalten')
        await shy.page.screenshot(path=f'{SHOTS}/emote-werbinich-admin.png')
        await shy.page.keyboard.press('Escape')

        errs = [e for pl in (shy, lisa, tom) for e in pl.errors if 'Failed to load resource' not in e and 'PERMISSION' not in e.upper() and 'Emote ging nicht' not in e]
        check(not errs, f'Keine Fehler im Browser {errs[:3]}')
        await browser.close()
    print(f'\n{checks - len(problems)} von {checks} Prüfungen bestanden')
    for x in problems:
        print('  PROBLEM:', x)


asyncio.run(main())
# Exit-Code 1, wenn eine Prüfung gescheitert ist (run-e2e.sh wertet das aus)
sys.exit(1 if problems else 0)

# Quizwand 2.6: Teams (alle richtig, gleiche Antwort, Buzzer-Staffel), versteckte Joker,
# Timer nachträglich, Endspurt, Rangliste/Stufen, Königsbonus, Duelle (Aufzählung + Frage), Editor.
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



VID = "(sel) => { const v = document.querySelector(sel); return v ? { t: v.currentTime, paused: v.paused, controls: v.controls, ready: v.readyState, err: v.error && v.error.code } : null; }"


async def main():
    urllib.request.urlopen(BASE + '/__reset').read()
    async with async_playwright() as p:
        browser = await p.chromium.launch(**common.CHROME, args=['--autoplay-policy=no-user-gesture-required'])
        shy, lisa, tom = Player('Shy', browser, 1280), Player('Lisa', browser), Player('Tom', browser, 390)
        await shy.open(); await shy.wait('Gruppe einrichten')
        await shy.page.fill('input[name=code]', CODE); await shy.page.fill('input[name=name]', 'Shy'); await shy.page.click('button[type=submit]')
        await shy.wait('Was spielen wir?')
        for pl in (lisa, tom):
            await pl.open(); await pl.wait('Gruppe beitreten')
            await pl.page.fill('input[name=code]', CODE); await pl.page.fill('input[name=name]', pl.name); await pl.page.click('button[type=submit]')
            await pl.wait('Was spielen wir?')
        await shy.page.get_by_role('button', name='Quiz hosten').first.click()
        await shy.page.get_by_role('button', name='Beispiel-Quiz laden').first.click()
        await shy.wait('15 von 15 Fragen ausgefüllt')
        await shy.page.locator('[data-action="quiz:host"]').first.click()
        await shy.wait('Dein Raum ist offen')
        room = next(k for k, r in server()['data']['rooms'].items() if r['game'] == 'quiz')
        def ST():
            return (server()['data']['rooms'].get(room) or {}).get('st') or {}
        for pl in (lisa, tom):
            await pl.wait('Beispiel-Quiz'); await pl.page.locator('[data-action="join-room"]').first.click()
            await pl.wait('Warte, bis das Spiel startet.')

        print('\n== Selbsttest ohne Host ==')
        check(await lisa.has('Ton- und Videotest'), 'Lobby zeigt den Ton- und Videotest')
        await lisa.act('quiz:mtest-self')
        await lisa.page.wait_for_selector('.qmedia.video video[controls]', state='attached', timeout=5000)
        await lisa.page.locator('.qmedia.video video').evaluate('v => v.play()')
        await lisa.page.wait_for_timeout(1200)
        v = await lisa.page.evaluate(VID, '.qmedia.video video')
        check(v and v['controls'] and not v['paused'] and v['t'] > 0.3 and not v['err'], f'Selbsttest spielt mit eigenen Knöpfen ({v})')
        check(not ST().get('mtest'), 'Selbsttest betrifft niemanden sonst')

        print('\n== Host testet für alle ==')
        await shy.act('quiz:mtest', op='start')
        await tom.wait('Shy testet Bild und Ton')
        await lisa.wait('Hörst du den Piepton?')
        await lisa.page.wait_for_timeout(2500)
        for pl in (lisa, tom):
            v = await pl.page.evaluate(VID, '[data-slot="mtest-media"] video')
            check(v and not v['controls'] and not v['paused'] and v['t'] > 0.5 and not v['err'], f'{pl.name}: Testvideo läuft ohne eigene Knöpfe ({v})')
        sv = await shy.page.evaluate(VID, '[data-slot="mtest-media"] video')
        check(sv and not sv['paused'], 'Host sieht und hört den Test mit')
        await lisa.act('quiz:mtest-answer', what='see', v='1')
        await lisa.act('quiz:mtest-answer', what='hear', v='1')
        await tom.act('quiz:mtest-answer', what='see', v='1')
        await tom.act('quiz:mtest-answer', what='hear', v='0')
        await tom.wait('Kein Ton:')
        await shy.page.wait_for_timeout(600)
        check(await shy.page.locator('.mt-mark.ok').count() == 3 and await shy.page.locator('.mt-mark.no').count() == 1, 'Host sieht: Lisa Bild+Ton, Tom nur Bild')
        check(not await shy.has('Alle sehen und hören den Test'), 'Noch nicht alle ok')
        await tom.act('quiz:mtest-answer', what='hear', v='1')
        await shy.wait('Alle sehen und hören den Test')
        await shy.shot('mtest-host'); await tom.shot('mtest-tom')
        await lisa.page.wait_for_timeout(2500)
        await shy.act('quiz:mtest', op='again')
        await lisa.page.wait_for_timeout(900)
        v = await lisa.page.evaluate(VID, '[data-slot="mtest-media"] video')
        check(v and v['t'] < 1.5 and not v['paused'], f'Nochmal für alle: läuft wieder von vorn ({v})')

        print('\n== Test endet mit der ersten Frage ==')
        await shy.act('quiz:start')
        await lisa.wait('Hörst du den Piepton?')
        check(ST().get('mtest') is not None, 'Test läuft am Board weiter')
        await shy.act('quiz:host-pick', b='0', c='0', r='0')
        await shy.page.wait_for_timeout(800)
        check(ST().get('mtest') is None, 'Mit der Frage ist der Test vorbei')
        check(await lisa.page.locator('[data-slot="mtest-media"] video').count() == 0, 'Bei Lisa ist das Testvideo weg')
        errs = [e for pl in (shy, lisa, tom) for e in pl.errors if 'Failed to load resource' not in e]
        check(not errs, f'Keine Fehler im Browser {errs[:3]}')
        await browser.close()
    print(f'\n{checks - len(problems)} von {checks} Prüfungen bestanden')
    for x in problems:
        print('  PROBLEM:', x)


asyncio.run(main())
# Exit-Code 1, wenn eine Prüfung gescheitert ist (run-e2e.sh wertet das aus)
sys.exit(1 if problems else 0)

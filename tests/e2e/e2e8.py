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



async def main():
    urllib.request.urlopen(BASE + '/__reset').read()
    async with async_playwright() as p:
        browser = await p.chromium.launch(**common.CHROME)
        shy, lisa = Player('Shy', browser, 1280), Player('Lisa', browser, 390)
        await shy.open(); await shy.wait('Gruppe einrichten')
        await shy.page.fill('input[name=code]', CODE); await shy.page.fill('input[name=name]', 'Shy'); await shy.page.click('button[type=submit]')
        await shy.wait('Was spielen wir?')
        await lisa.open(); await lisa.wait('Gruppe beitreten')
        await lisa.page.fill('input[name=code]', CODE); await lisa.page.fill('input[name=name]', 'Lisa'); await lisa.page.click('button[type=submit]')
        await lisa.wait('Was spielen wir?')
        quiz = {'title': 'Bildquiz', 'boards': [{'title': 'B', 'categories': [{'name': 'Wer ist das?', 'questions': [
            {'value': 100, 'answer': 'Mario', 'mode': 'solo', 'media': {'src': 'https://upload.wikimedia.org/x.png', 'kind': 'image'}},
            {'value': 200, 'question': 'Normale Frage', 'answer': 'ja'}]}]}]}
        res = await shy.page.evaluate(IMPORT, quiz)
        check(not res['errors'], 'Bild-Frage ohne Text importiert ohne Fehler')
        await shy.page.get_by_role('button', name='Quiz hosten').first.click()
        await shy.wait('Bildquiz')
        check(await shy.has('2 von 2 Fragen ausgefüllt'), 'Bibliothek zählt die Bild-Frage als ausgefüllt')
        await shy.act('quiz:edit', id=res['id'])
        await shy.wait('nur Bild')
        check(await shy.page.locator('.ecell.filled').count() == 2, 'Editor: Bild-Frage ist ein volles Feld')
        await shy.act('quiz:library-back')
        await shy.act('quiz:host', id=res['id'])
        await shy.wait('Dein Raum ist offen')
        await lisa.wait('Bildquiz'); await lisa.page.locator('[data-action="join-room"]').first.click()
        await lisa.wait('Warte, bis das Spiel startet.')
        await shy.act('quiz:start')
        await shy.page.wait_for_timeout(500)
        check(await lisa.page.locator('button.tile.open').count() == 2 or await shy.page.locator('button.tile.open').count() == 2, 'Bild-Feld ist auf dem Board wählbar')
        await shy.act('quiz:host-pick', b='0', c='0', r='0')
        await lisa.wait('Du antwortest')
        check(await lisa.page.locator('.qcard [data-slot="qmedia"] img, .qcard .qmedia img, .qcard img').count() >= 1, 'Spielende sehen das Bild')
        check(await lisa.page.locator('.qcard .qtext').count() == 0, 'Kein leerer Fragetext')
        await lisa.answer('Mario')
        await shy.wait('Vorschlag')
        await shy.act('quiz:apply')
        await shy.wait('Zurück zum Board')
        await lisa.shot('bildfrage')
        errs = [e for pl in (shy, lisa) for e in pl.errors if 'Failed to load resource' not in e]
        check(not errs, f'Keine Fehler im Browser {errs[:3]}')
        await browser.close()
    print(f'\n{checks - len(problems)} von {checks} Prüfungen bestanden')
    for x in problems:
        print('  PROBLEM:', x)


asyncio.run(main())
# Exit-Code 1, wenn eine Prüfung gescheitert ist (run-e2e.sh wertet das aus)
sys.exit(1 if problems else 0)

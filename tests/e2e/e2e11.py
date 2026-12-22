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



import base64
WAV = base64.b64encode(open(common.generated('gross.mp4'), 'rb').read()).decode()
MAKE = """async ([b64]) => {
  const M = await import('/app/games/quiz/media.js');
  const L = await import('/app/games/quiz/library.js');
  const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const rec = await M.putFile({ blob: new Blob([bin], { type: 'video/mp4' }), name: 'gross.mp4', mime: 'video/mp4' });
  const media = { file: rec.id, kind: 'video', name: 'gross.mp4', autoplay: true };
  const raw = { title: 'Tonquiz', boards: [{ title: 'B', categories: [{ name: 'Hören', questions: [
    { value: 100, question: 'Welcher Ton?', answer: 'A', mode: 'solo', media, solutionMedia: { ...media } }] }] }] };
  const { quiz } = L.validateQuiz(raw);
  L.saveQuiz(quiz);
  return quiz.id;
}"""


async def main():
    urllib.request.urlopen(BASE + '/__reset').read()
    async with async_playwright() as p:
        browser = await p.chromium.launch(**common.CHROME, args=['--autoplay-policy=no-user-gesture-required'])
        shy, lisa = Player('Shy', browser, 1280), Player('Lisa', browser, 390)
        await shy.open(); await shy.wait('Gruppe einrichten')
        await shy.page.fill('input[name=code]', CODE); await shy.page.fill('input[name=name]', 'Shy'); await shy.page.click('button[type=submit]')
        await shy.wait('Was spielen wir?')
        await lisa.open(); await lisa.wait('Gruppe beitreten')
        await lisa.page.fill('input[name=code]', CODE); await lisa.page.fill('input[name=name]', 'Lisa'); await lisa.page.click('button[type=submit]')
        await lisa.wait('Was spielen wir?')
        qid = await shy.page.evaluate(MAKE, [WAV])
        await shy.page.get_by_role('button', name='Quiz hosten').first.click()
        await shy.wait('Tonquiz')
        await shy.act('quiz:host', id=qid)
        await shy.wait('Dein Raum ist offen')
        room = next(k for k, r in server()['data']['rooms'].items() if r['game'] == 'quiz')
        def Q():
            return ((server()['data']['rooms'].get(room) or {}).get('st') or {}).get('q') or {}
        await lisa.wait('Tonquiz'); await lisa.page.locator('[data-action="join-room"]').first.click()
        await lisa.wait('Warte, bis das Spiel startet.')
        await shy.act('quiz:start')
        await shy.page.wait_for_timeout(400)
        await shy.act('quiz:host-pick', b='0', c='0', r='0')

        import time; t0=time.time()
        await lisa.page.wait_for_selector('.qmedia.video video[data-mel][src]', timeout=240000, state='attached')
        print('  Video bei Lisa nach', round(time.time()-t0), 's')
        await lisa.page.wait_for_timeout(2500)
        v = await lisa.page.evaluate("() => { const v = document.querySelector('.qmedia.video video'); return { t: v.currentTime, err: v.error && v.error.code, dur: v.duration }; }")
        check(v['t'] > 0.5 and not v['err'] and v['dur'] > 59, f'Großes Video läuft bei Lisa ({v})')
        errs = [e for pl in (shy, lisa) for e in pl.errors if 'Failed to load resource' not in e]
        check(not errs, f'Keine Fehler {errs[:3]}')
        await browser.close()
    print(f'\n{checks - len(problems)} von {checks} Prüfungen bestanden')
    for x in problems:
        print('  PROBLEM:', x)


asyncio.run(main())
# Exit-Code 1, wenn eine Prüfung gescheitert ist (run-e2e.sh wertet das aus)
sys.exit(1 if problems else 0)

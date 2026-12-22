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
WAV = base64.b64encode(open(common.generated('lang.wav'), 'rb').read()).decode()
MAKE = """async ([b64]) => {
  const M = await import('/app/games/quiz/media.js');
  const L = await import('/app/games/quiz/library.js');
  const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const rec = await M.putFile({ blob: new Blob([bin], { type: 'audio/wav' }), name: 'lang.wav', mime: 'audio/wav' });
  const media = { file: rec.id, kind: 'audio', name: 'lang.wav', autoplay: true };
  const raw = { title: 'Tonquiz', boards: [{ title: 'B', categories: [{ name: 'Hören', questions: [
    { value: 100, question: 'Welcher Ton?', answer: 'A', mode: 'solo', media, solutionMedia: { ...media } },
    { value: 200, question: 'Wer macht diesen Ton?', answer: 'B', mode: 'buzzer', media }] }] }] };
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

        print('\n== Ton zur Frage: nur der Host steuert ==')
        try:
            await lisa.page.wait_for_selector('.qmedia.audio audio[data-mel][src]', timeout=20000, state='attached')
        except Exception:
            print('LISA:', (await lisa.page.inner_text('body'))[:600])
            print('SHY:', (await shy.page.inner_text('body'))[:900])
            print('Q:', json.dumps(Q())[:800])
            print('HTML:', (await lisa.page.inner_html('[data-slot="qmedia"]'))[:500])
            raise
        check(await lisa.page.locator('.qmedia.audio audio[controls]').count() == 0, 'Mitspielende haben keine Bedienknöpfe')
        for _ in range(40):
            if (Q().get('play') or {}).get('state') == 'play':
                break
            await shy.page.wait_for_timeout(250)
        check((Q().get('play') or {}).get('state') == 'play', 'Startet von selbst, sobald alle bereit sind')
        await shy.page.wait_for_timeout(1500)
        await shy.wait('/ 0:30')
        check(await shy.page.locator('[data-mctl="media"] [data-mseek]:not([hidden])').count() == 1, 'Host sieht die Zeitleiste')
        before = Q()['play']
        await shy.act('quiz:media', which='media', op='skip', d='5')
        await shy.page.wait_for_timeout(400)
        after = Q()['play']
        expect = before['pos'] + (after['at'] - before['at']) / 1000 + 5
        check(after['state'] == 'play' and abs(after['pos'] - expect) < 0.3, f'+5 s springt vor ({before["pos"]:.1f} -> {after["pos"]:.1f})')
        await shy.page.evaluate("""() => { const r = document.querySelector('[data-mseek="media"]'); r.value = '20'; r.dispatchEvent(new Event('input', { bubbles: true })); r.dispatchEvent(new Event('change', { bubbles: true })); }""")
        await shy.page.wait_for_timeout(1200)
        pl = Q()['play']
        check(abs(pl['pos'] - 20) < 0.05 and pl['state'] == 'play', 'Zeitleiste: Sprung an 0:20, läuft weiter')
        t = await lisa.page.evaluate("() => document.querySelector('.qmedia.audio audio').currentTime")
        check(20 <= t <= 23, f'Bei Lisa läuft es an der neuen Stelle ({t:.1f} s)')
        await shy.act('quiz:media', which='media', op='pause')
        await lisa.page.wait_for_timeout(1200)
        check(await lisa.page.evaluate("() => document.querySelector('.qmedia.audio audio').paused"), 'Pause gilt auch bei Lisa')
        await shy.act('quiz:media', which='media', op='skip', d='-5')
        await shy.page.wait_for_timeout(400)
        pl = Q()['play']
        check(pl['state'] == 'pause', 'Zurückspulen in der Pause bleibt pausiert')
        await shy.shot('ton-frage-host')

        print('\n== Ton zur Lösung: auch nur der Host ==')
        await shy.act('quiz:quick', ok='1')
        await shy.wait('Lösung allen zeigen')
        await shy.act('quiz:solution')
        await lisa.page.wait_for_selector('.sol-media .qmedia.audio audio[data-mel][src]', timeout=15000, state='attached')
        check(await lisa.page.locator('.sol-media audio[controls]').count() == 0, 'Lösung: keine Bedienknöpfe bei Mitspielenden')
        check(await shy.page.locator('[data-mctl="sol"]').count() == 1, 'Host hat die Steuerung für die Lösung')
        await lisa.page.wait_for_timeout(800)
        check(await lisa.page.evaluate("() => document.querySelector('.sol-media audio').paused"), 'Lösungston wartet auf den Host')
        await shy.act('quiz:media', which='sol', op='play')
        await lisa.page.wait_for_timeout(1500)
        check(not await lisa.page.evaluate("() => document.querySelector('.sol-media audio').paused"), 'Host startet den Lösungston bei Lisa')
        check((Q().get('solPlay') or {}).get('state') == 'play', 'Wiedergabe-Stand der Lösung im Spiel')
        await shy.act('quiz:media', which='sol', op='restart')
        await shy.page.wait_for_timeout(300)
        check(Q()['solPlay']['pos'] == 0, 'Von vorn')
        # Das Lösungs-Medium beim Host wird beim Neuzeichnen nicht neu aufgebaut (früher: Springen)
        await shy.page.evaluate("() => { const a = document.querySelector('.sol-media audio'); a.__mark = 1; window.__t0 = a.currentTime; }")
        for _ in range(6):
            await shy.act('quiz:media', which='sol', op='skip', d='5')
            await shy.page.wait_for_timeout(250)
        await shy.page.wait_for_timeout(1500)
        same = await shy.page.evaluate("() => { const a = document.querySelector('.sol-media audio'); return { same: a.__mark === 1, t: a.currentTime, paused: a.paused }; }")
        check(same['same'], f'Host: Lösungston bleibt dasselbe Element ({same})')
        check(same['t'] > 20, f'Host: Sprünge kommen an ({same["t"]:.1f} s)')
        await shy.shot('ton-loesung-host')
        await lisa.shot('ton-loesung-lisa')
        print('\n== Buzzer bei einer Ton-Frage geht auf, sobald der Ton läuft ==')
        await shy.act('quiz:back')
        await shy.page.wait_for_timeout(500)
        await shy.act('quiz:host-pick', b='0', c='0', r='1')
        import time
        t0 = time.time()
        for _ in range(80):
            if (Q().get('play') or {}).get('state') == 'play':
                break
            await shy.page.wait_for_timeout(250)
        t_play = time.time()
        check((Q().get('play') or {}).get('state') == 'play', 'Ton startet von selbst')
        await lisa.page.wait_for_selector('[data-buzzer].open', timeout=8000)
        waited = time.time() - t_play
        check(waited < 4, f'Buzzer offen {waited:.1f} s nach dem Start (früher erst nach 60 s)')
        await lisa.page.wait_for_timeout(300)
        await lisa.page.locator('[data-buzzer]').click()
        await shy.wait('Lisa antwortet')
        check(Q().get('answering') == lisa.uid, 'Lisa ist dran')
        errs = [e for pl in (shy, lisa) for e in pl.errors if 'Failed to load resource' not in e]
        check(not errs, f'Keine Fehler im Browser {errs[:3]}')
        await browser.close()
    print(f'\n{checks - len(problems)} von {checks} Prüfungen bestanden')
    for x in problems:
        print('  PROBLEM:', x)


asyncio.run(main())
# Exit-Code 1, wenn eine Prüfung gescheitert ist (run-e2e.sh wertet das aus)
sys.exit(1 if problems else 0)

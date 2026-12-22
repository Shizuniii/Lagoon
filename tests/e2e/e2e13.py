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



MAKE = """async () => {
  const M = await import('/app/games/quiz/media.js');
  const L = await import('/app/games/quiz/library.js');
  const c = document.createElement('canvas'); c.width = 1600; c.height = 900;
  const g = c.getContext('2d'); g.fillStyle = '#2b7'; g.fillRect(0, 0, 1600, 900);
  g.fillStyle = '#fff'; g.font = '28px sans-serif';
  for (let i = 0; i < 40; i++) g.fillText('Finde den Fehler ' + i, (i % 5) * 320 + 10, Math.floor(i / 5) * 110 + 60);
  g.fillStyle = '#f00'; g.fillRect(1500, 820, 6, 6);
  const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
  const rec = await M.putFile({ blob, name: 'bild.png', mime: 'image/png' });
  const raw = { title: 'Feedback-Test', boards: [{ title: 'Eins', categories: [
    { name: 'Soundboard', intro: 'Ihr hört gleich ein Geräusch.\\n\\nWer zuerst weiß, wer es macht, buzzert.', questions: [
      { value: 100, question: 'Wer macht „Wahoo“?', answer: 'Mario', mode: 'buzzer' },
      { value: 200, question: 'Hauptstadt von Frankreich?', answer: 'Paris', mode: 'all' },
      { value: 300, question: 'Wer ist schneller?', answer: 'egal', mode: 'buzzer' } ] },
    { name: 'Bilder', questions: [ { value: 100, question: 'Finde den Fehler!', answer: 'rechts unten', mode: 'solo', media: { file: rec.id, kind: 'image', name: 'bild.png' } } ] },
    { name: 'Schätzen', questions: [ { value: 100, question: 'Wie viele?', type: 'estimate', number: 100, tolerance: '10%', mode: 'all' } ] },
  ] }] };
  const { quiz, errors } = L.validateQuiz(raw);
  L.saveQuiz(quiz);
  return { id: quiz.id, errors };
}"""


async def main():
    urllib.request.urlopen(BASE + '/__reset').read()
    async with async_playwright() as p:
        browser = await p.chromium.launch(**common.CHROME)
        shy, lisa, tom = Player('Shy', browser, 1920), Player('Lisa', browser, 1440), Player('Tom', browser, 390)
        await shy.open(); await shy.wait('Gruppe einrichten')
        await shy.page.fill('input[name=code]', CODE); await shy.page.fill('input[name=name]', 'Shy'); await shy.page.click('button[type=submit]')
        await shy.wait('Was spielen wir?')
        for pl in (lisa, tom):
            await pl.open(); await pl.wait('Gruppe beitreten')
            await pl.page.fill('input[name=code]', CODE); await pl.page.fill('input[name=name]', pl.name); await pl.page.click('button[type=submit]')
            await pl.wait('Was spielen wir?')
        res = await shy.page.evaluate(MAKE)
        check(not res['errors'], f'Quiz importiert {res["errors"]}')
        await shy.page.get_by_role('button', name='Quiz hosten').first.click()
        await shy.wait('Feedback-Test')
        await shy.act('quiz:host', id=res['id'])
        await shy.wait('Dein Raum ist offen')
        room = next(k for k, r in server()['data']['rooms'].items() if r['game'] == 'quiz')
        def ST():
            return (server()['data']['rooms'].get(room) or {}).get('st') or {}
        for pl in (lisa, tom):
            await pl.wait('Feedback-Test'); await pl.page.locator('[data-action="join-room"]').first.click()
            await pl.wait('Warte, bis das Spiel startet.')
        await shy.act('quiz:rule', rule='answerTime', value='10')
        await shy.page.wait_for_timeout(200)
        await shy.act('quiz:start')
        await lisa.wait('Soundboard')

        print('\n== Zeit um beim Antworten, dann „Falsch“: die anderen können buzzern ==')
        await shy.act('quiz:host-pick', b='0', c='0', r='0')
        await shy.act('quiz:intro-go')
        await lisa.page.wait_for_selector('[data-buzzer].open', timeout=15000)
        await lisa.page.locator('[data-buzzer]').click()
        await shy.wait('Lisa antwortet')
        await shy.act('quiz:timer', op='add', s='-10')
        await shy.wait('Zeit um!', 6000)
        check(ST()['q'].get('timeUp') is True, 'Zeit um beim Antworten')
        await shy.act('quiz:quick', ok='0')
        await shy.page.wait_for_timeout(500)
        q = ST()['q']
        check(q['stage'] == 'buzz' and not q.get('timeUp'), f'Neue Buzzer-Runde ist offen, nicht „Zeit um“ ({q["stage"]}, timeUp={q.get("timeUp")})')
        check(await tom.page.locator('[data-buzzer]').count() == 1 and not await tom.has('der Buzzer ist zu'), 'Tom sieht den Buzzer, nicht „Zeit um“')
        await tom.page.wait_for_selector('[data-buzzer].open', timeout=15000)
        await tom.page.locator('[data-buzzer]').click()
        await shy.wait('Tom antwortet')
        check(ST()['q']['answering'] == tom.uid, 'Tom ist dran')
        await shy.act('quiz:quick', ok='1')
        await shy.wait('Zurück zum Board')
        await shy.act('quiz:back')

        print('\n== Buzzer zeigt: gedrückt, dann grün (dran) oder rot (nicht dran) ==')
        await shy.act('quiz:host-pick', b='0', c='0', r='2')
        await lisa.page.wait_for_selector('[data-buzzer].open', timeout=15000)
        await tom.page.wait_for_selector('[data-buzzer].open', timeout=15000)
        await asyncio.gather(lisa.page.locator('[data-buzzer]').click(), tom.page.locator('[data-buzzer]').click())
        pressed = await lisa.page.locator('.buzzer.pressed').count() + await tom.page.locator('.buzzer.pressed').count()
        await lisa.page.screenshot(path=f'{SHOTS}/buzz-pressed-lisa.png')
        await shy.page.wait_for_function("() => /antwortet/.test(document.body.innerText)", timeout=10000)
        await lisa.page.wait_for_selector('.buzzer.result', timeout=5000)
        await tom.page.wait_for_selector('.buzzer.result', timeout=5000)
        ans = ST()['q']['answering']
        win, lose = (lisa, tom) if ans == lisa.uid else (tom, lisa)
        check(pressed >= 1, 'Nach dem Drücken: Buzzer zeigt „gedrückt“')
        check(await win.page.locator('.buzzer.won').count() == 1 and await win.has('du bist dran'), f'{win.name}: grüner Buzzer „DRAN!“')
        check(await lose.page.locator('.buzzer.lost').count() == 1 and await lose.has('war schneller'), f'{lose.name}: roter Buzzer „nicht dran“')
        check(await win.page.locator('.buzzer.lost').count() == 0 and await lose.page.locator('.buzzer.won').count() == 0, 'Niemand sieht das falsche Ergebnis')
        await win.page.screenshot(path=f'{SHOTS}/buzz-won.png')
        await lose.page.screenshot(path=f'{SHOTS}/buzz-lost.png')
        await shy.act('quiz:quick', ok='1')
        await shy.wait('Zurück zum Board')
        await shy.act('quiz:back')

        print('\n== Große Ansicht offen, Frage endet: Seite scrollt wieder ==')
        await shy.act('quiz:host-pick', b='0', c='1', r='0')
        await lisa.page.wait_for_selector('.qmedia.image img[src]', timeout=15000)
        await lisa.page.wait_for_timeout(300)
        await lisa.page.locator('.qmedia.image img').click()
        check(await lisa.page.locator('.qmedia.zoomed').count() == 1, 'Lisa hat das Bild groß offen')
        await shy.act('quiz:skip')
        await shy.wait('Zurück zum Board')
        await shy.act('quiz:back')
        await lisa.wait('Bilder')
        await lisa.page.wait_for_timeout(300)
        prevented = await lisa.page.evaluate("() => { const ev = new WheelEvent('wheel', { deltaY: 100, bubbles: true, cancelable: true }); document.body.dispatchEvent(ev); return ev.defaultPrevented; }")
        check(not prevented, 'Mausrad wird nach dem Ende der Frage nicht mehr abgefangen')
        check(await lisa.page.locator('.qmedia.zoomed, .zoom-bar').count() == 0, 'Keine Reste der großen Ansicht')

        print('\n== Kein verlorener Klick: während gedrückt wird, wird nicht neu gezeichnet ==')
        # Fenster beim Host schon offen, damit die Änderung schnell kommt – geprüft wird das Festhalten bei Lisa
        await shy.act('quiz:player', uid=tom.uid)
        await shy.page.locator('.overlay [data-sa="add"]').last.wait_for(timeout=5000)
        await shy.page.wait_for_timeout(400)
        before = await lisa.page.inner_text('.scorebar')
        await lisa.page.evaluate("() => document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))")
        await shy.page.locator('.overlay [data-sa="add"]').last.click()
        await lisa.page.wait_for_timeout(350)
        held = await lisa.page.inner_text('.scorebar')
        check(held == before, 'Solange gedrückt ist, bleibt die Anzeige stehen')
        await lisa.page.evaluate("() => { document.body.dispatchEvent(new PointerEvent('pointerup', { bubbles: true })); document.body.dispatchEvent(new MouseEvent('click', { bubbles: true })); }")
        await lisa.page.wait_for_timeout(250)
        after = await lisa.page.inner_text('.scorebar')
        check(after != before, 'Nach dem Loslassen kommt der neue Stand sofort')

        print('\n== Spielstand: Server und Host stimmen überein (nur Änderungen geschrieben) ==')
        def norm(x):
            if isinstance(x, dict):
                d = {k: norm(v) for k, v in x.items()}
                return {k: v for k, v in d.items() if v not in (None, {}, [])}
            if isinstance(x, list):
                return [norm(v) for v in x]
            return x
        await shy.page.wait_for_timeout(500)
        local = await shy.page.evaluate("() => window.__quizH && JSON.stringify(window.__quizH.st)")
        same = local is not None and norm(json.loads(local)) == norm(ST())
        if not same and local:
            a, b2 = norm(json.loads(local)), norm(ST())
            print('    Unterschiede:', [k for k in set(a) | set(b2) if a.get(k) != b2.get(k)])
        check(same, 'Spielstand auf dem Server ist genau der des Hosts')

        errs = [e for pl in (shy, lisa, tom) for e in pl.errors if 'Failed to load resource' not in e]
        check(not errs, f'Keine Fehler im Browser {errs[:3]}')
        await browser.close()
    print(f'\n{checks - len(problems)} von {checks} Prüfungen bestanden')
    for x in problems:
        print('  PROBLEM:', x)


asyncio.run(main())
# Exit-Code 1, wenn eine Prüfung gescheitert ist (run-e2e.sh wertet das aus)
sys.exit(1 if problems else 0)

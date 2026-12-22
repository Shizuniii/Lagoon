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
      { value: 200, question: 'Hauptstadt von Frankreich?', answer: 'Paris', mode: 'all' } ] },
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
        await shy.page.set_viewport_size({'width': 1920, 'height': 1080})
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
        check(not await shy.page.locator('[data-slot="teams"]').first.is_visible(), 'Ohne Team-Fragen keine Team-Ansicht in der Lobby')
        await shy.act('quiz:rule', rule='penalty', value='full')
        await shy.page.wait_for_timeout(200)
        await shy.act('quiz:rule', rule='estPenalty', value='true')
        await shy.page.wait_for_timeout(200)
        await shy.act('quiz:start')
        await lisa.wait('Soundboard')

        print('\n== Nur der Host öffnet Fragen ==')
        check(await lisa.page.locator('button.tile.open').count() == 0, 'Mitspielende können keine Felder anklicken')
        check(await lisa.has('öffnet die Frage') or await lisa.has('welche Frage du willst'), 'Hinweis: der Host öffnet')
        check(await shy.page.locator('[data-slot="teams-wrap"]').is_hidden(), 'Keine Team-Ansicht beim Host')
        check(await lisa.page.locator('.team-tag').count() == 0, 'Keine Teamnummern neben Namen')
        await shy.shot('fb-board-host'); await lisa.shot('fb-board-lisa'); await tom.shot('fb-board-tom')
        tile = await lisa.page.locator('.qboard .tile').first.bounding_box()
        check(tile['width'] >= 200, f'Felder sind groß (Breite {tile["width"]:.0f} px bei 1440 px)')

        print('\n== Erklärung der Kategorie vor der ersten Frage ==')
        await shy.act('quiz:host-pick', b='0', c='0', r='0')
        await lisa.wait('Ihr hört gleich ein Geräusch.')
        check(not ST().get('q') and ST()['intro']['cat'] == 'Soundboard', 'Erst die Erklärung, noch keine Frage')
        await lisa.shot('fb-intro-lisa')
        await shy.act('quiz:intro-go')
        await lisa.wait('Wer macht „Wahoo“?')

        print('\n== Zeit um: Host entscheidet ==')
        await shy.wait('Buzzer ist offen', 10000)
        check(await shy.page.locator('.host-players .hp-live .bz-tag.ok').count() == 2, 'Host sieht in der Liste, wer noch buzzern kann')
        await shy.act('quiz:timer', op='set', s='10')
        await shy.page.wait_for_timeout(300)
        await shy.act('quiz:timer', op='add', s='-10')
        await lisa.wait('Zeit um – der Buzzer ist zu', 6000)
        check(ST()['q']['stage'] == 'buzz' and ST()['q'].get('timeUp'), 'Frage bleibt offen, bis du entscheidest')
        await shy.wait('Frage beenden – niemand hat sie')
        await shy.shot('fb-timeup-host')
        await shy.act('quiz:time-end')
        await lisa.wait('Zeit um – niemand hat gebuzzert')
        await shy.act('quiz:back')

        print('\n== Zweite Frage: keine Erklärung mehr, Antwort ändern ==')
        await shy.act('quiz:host-pick', b='0', c='0', r='1')
        await lisa.wait('Hauptstadt von Frankreich?')
        check(not ST().get('intro'), 'Erklärung kommt nur beim ersten Mal')
        await lisa.answer('Rom')
        await lisa.wait('Antwort ändern')
        await lisa.act('quiz:edit-answer')
        await lisa.page.wait_for_timeout(600)
        check(lisa.uid not in (ST()['q'].get('given') or {}), 'Antwort ändern nimmt die Abgabe zurück – Lisa zählt wieder als offen')
        check(await lisa.page.input_value('[data-form="quiz-answer"] .answer-input') == 'Rom', 'Die alte Antwort steht zum Ändern im Feld')
        check(await lisa.has('Zurückgenommen'), 'Lisa sieht, dass die Auswertung auf sie wartet')
        await lisa.answer('Paris')
        await lisa.wait('Abgegeben: Paris')
        await tom.answer('Paris')
        await shy.wait('Vorschlag – du entscheidest')
        check(await shy.page.locator('.review-row.ok').count() == 2, 'Die geänderte Antwort zählt (beide richtig)')
        await shy.act('quiz:apply')
        await shy.wait('Zurück zum Board')
        sc = ST()['scores']
        check(sc[lisa.uid] == 200 and sc[tom.uid] == 200, f'Punkte vergeben ({sc})')

        print('\n== Frage zurücklegen, als wäre sie nie gewählt worden ==')
        await shy.act('quiz:player', uid=tom.uid)
        await shy.page.locator('.overlay [data-sa="add"]').last.click()
        await shy.page.wait_for_timeout(600)
        manual = ST()['scores'][tom.uid] - 200
        check(manual > 0, f'Host gibt Tom währenddessen von Hand {manual} Punkte')
        await shy.page.locator('[data-slot="rules-wrap"] summary').click()
        await shy.act('quiz:rule', rule='timeUpAuto', value='true')
        await shy.page.wait_for_timeout(400)
        await shy.page.locator('[data-slot="rules-wrap"] summary').click()
        await shy.act('quiz:put-back')
        await shy.page.locator('.overlay [data-sa="ok"]').click()
        await shy.page.wait_for_timeout(700)
        st = ST()
        check(st['phase'] == 'board' and not st.get('q') and st['scores'][lisa.uid] == 0 and '0-0-1' not in (st.get('used') or {}), 'Punkte zurück, Feld wieder offen')
        check(st['scores'][tom.uid] == manual, f'Punkte von Hand bleiben ({st["scores"][tom.uid]})')
        check(st['rules'].get('timeUpAuto') is True and st['rules'].get('estPenalty') is True, 'Eine Regel, die währenddessen geändert wurde, bleibt')
        await shy.page.locator('[data-slot="rules-wrap"] summary').click()
        await shy.act('quiz:rule', rule='timeUpAuto', value='false')
        await shy.page.wait_for_timeout(300)
        await shy.page.locator('[data-slot="rules-wrap"] summary').click()

        print('\n== Schätzfrage mit Minuspunkten: passen ==')
        await shy.act('quiz:host-pick', b='0', c='2', r='0')
        await lisa.wait('Ich antworte nicht')
        await lisa.act('quiz:pass')
        await lisa.page.locator('.overlay [data-sa="ok"]').click()
        await tom.answer('500')
        await shy.wait('Vorschlag – du entscheidest')
        await shy.act('quiz:apply')
        await shy.wait('Zurück zum Board')
        sc = ST()['scores']
        check(sc[lisa.uid] == 0 and sc[tom.uid] == manual + 100, f'Gepasst: Lisa 0, Tom ist als Einziger am nächsten dran ({sc})')
        await shy.act('quiz:back')

        print('\n== Bild groß ansehen und zoomen ==')
        await shy.act('quiz:host-pick', b='0', c='1', r='0')
        await lisa.page.wait_for_selector('.qmedia.image img[src]', timeout=15000)
        await lisa.page.wait_for_timeout(500)
        box = await lisa.page.locator('.qmedia.image img').bounding_box()
        vh = await lisa.page.evaluate('innerHeight')
        check(box['height'] >= 400 and box['y'] + box['height'] <= vh, f'Bild ist groß und passt auf den Bildschirm ({box["width"]:.0f}×{box["height"]:.0f}, unten {box["y"] + box["height"]:.0f} von {vh})')
        await lisa.page.locator('.qmedia.image img').click()
        await lisa.page.wait_for_selector('.qmedia.zoomed', timeout=3000)
        await lisa.page.mouse.move(1300, 800)
        for _ in range(6):
            await lisa.page.mouse.wheel(0, -300)
        await lisa.page.wait_for_timeout(200)
        lvl = await lisa.page.inner_text('[data-zlevel]')
        check(int(lvl.replace('%', '').strip()) > 200, f'Zoomen mit dem Mausrad ({lvl})')
        await lisa.shot('fb-zoom-lisa')
        await lisa.page.keyboard.press('Escape')
        check(await lisa.page.locator('.qmedia.zoomed').count() == 0, 'Esc schließt')
        await tom.page.wait_for_selector('.qmedia.image [data-zoom]', timeout=8000)
        await tom.page.locator('.qmedia.image [data-zoom]').click()
        check(await tom.page.locator('.qmedia.zoomed').count() == 1, 'Handy: Vergrößern-Knopf öffnet')
        await tom.shot('fb-zoom-tom')
        await tom.page.locator('[data-zop="close"]').click()
        await shy.shot('fb-question-host')
        await lisa.shot('fb-question-lisa')

        print('\n== Verlauf: zu einem früheren Stand zurück ==')
        await shy.page.locator('[data-slot="tl-wrap"] summary').click()
        await shy.wait('Hierhin zurück')
        n = await shy.page.locator('.timeline li').count()
        check(n >= 6, f'Verlauf hat {n} Schritte')
        await shy.shot('fb-verlauf-host')
        await shy.page.locator('.timeline li', has_text='Spiel gestartet').locator('[data-action="quiz:tl-restore"]').click()
        await shy.page.locator('.overlay [data-sa="ok"]').click()
        await shy.page.wait_for_timeout(800)
        st = ST()
        check(st['phase'] == 'board' and not st.get('used') and not st.get('introSeen'), 'Zurück zum Spielstart: Board leer, Erklärung kommt wieder')
        await lisa.page.wait_for_timeout(600)
        check(await lisa.has('Sag Shy, welche Frage du willst') or await lisa.has('Shy öffnet die Frage'), 'Mitspielende sehen den alten Stand')
        check(await lisa.page.locator('.tile.used').count() == 0 and await lisa.page.locator('.tile.open').count() > 0, 'Alle Felder sind wieder offen')

        def norm(x):
            if isinstance(x, dict):
                d = {k: norm(v) for k, v in x.items()}
                return {k: v for k, v in d.items() if v not in (None, {}, [])}
            if isinstance(x, list):
                return [norm(v) for v in x]
            return x
        await shy.page.wait_for_timeout(600)
        local = await shy.page.evaluate("() => window.__quizH && window.__quizH.st && JSON.stringify(window.__quizH.st)")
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

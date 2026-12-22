# Emotes verwalten: Gruppenbesitzer fügt Bilder hinzu (Datei, Einfügen), benennt, sortiert, löscht;
# alle in der Gruppe sehen und schicken sie; Bilder werden auf dem Gerät gemerkt.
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






PACK = common.generated('emote-paket.json')
# Gruppen in Paket-Reihenfolge: [(Gruppe, [(Nr, Name), …]), …]
_PACK_EMOTES = json.load(open(PACK, encoding='utf-8'))['emotes']
COUNT = len(_PACK_EMOTES)
GIFS = sum(1 for e in _PACK_EMOTES if e['bild'].startswith('data:image/gif'))
GROUPS = []
for _i, _e in enumerate(_PACK_EMOTES):
    if not GROUPS or GROUPS[-1][0] != _e['gruppe']:
        GROUPS.append((_e['gruppe'], []))
    GROUPS[-1][1].append((_i, _e['name']))


def meta():
    return ((server()['data'].get('emoteSet') or {}).get('meta')) or {}


async def open_manager(pl):
    await pl.page.click('[data-action="menu"]')
    await pl.page.locator('.overlay [data-sa="emotes"]').click()
    await pl.page.wait_for_selector('.overlay [data-em-list]')


async def main():
    urllib.request.urlopen(BASE + '/__reset').read()
    async with async_playwright() as p:
        browser = await p.chromium.launch(**common.CHROME)
        shy, lisa = Player('Shy', browser, 1440), Player('Lisa', browser, 390)
        await shy.open(); await shy.wait('Gruppe einrichten')
        await shy.page.fill('input[name=code]', CODE); await shy.page.fill('input[name=name]', 'Shy'); await shy.page.click('button[type=submit]')
        await shy.wait('Was spielen wir?')
        await lisa.open(); await lisa.wait('Gruppe beitreten')
        await lisa.page.fill('input[name=code]', CODE); await lisa.page.fill('input[name=name]', 'Lisa'); await lisa.page.click('button[type=submit]')
        await lisa.wait('Was spielen wir?')
        S = shy.page

        print('\n== Emote-Paket importieren ==')
        await open_manager(shy)
        async with S.expect_file_chooser() as fc:
            await S.locator('.overlay [data-sa="em-pack"]').click()
        await (await fc.value).set_files(PACK)
        await S.wait_for_function("(n) => document.querySelector('[data-em-status]').textContent.includes(n + ' Emotes hinzugefügt.')", arg=COUNT, timeout=60000)
        m = meta()
        check(len(m) == COUNT, f'{COUNT} Emotes in der Datenbank ({len(m)})')
        order = sorted(m.values(), key=lambda e: e['n'])
        want = [(name, g) for g, l in GROUPS for _, name in l]
        check([(e['name'], e['gruppe']) for e in order] == want, 'Namen, Gruppen und Reihenfolge wie im Paket')
        imgs = (server()['data'].get('emoteSet') or {}).get('img') or {}
        gifs = sum(1 for v in imgs.values() if v.startswith('data:image/gif'))
        check(gifs == GIFS, f'Bewegte GIFs bleiben bewegt ({gifs} von {GIFS})')
        await S.wait_for_function("(n) => document.querySelectorAll('.overlay .em-thumb img').length === n", arg=COUNT, timeout=20000)
        await S.screenshot(path=f'{SHOTS}/verwalten.png')

        print('\n== Nochmal importieren: nichts doppelt ==')
        async with S.expect_file_chooser() as fc:
            await S.locator('.overlay [data-sa="em-pack"]').click()
        await (await fc.value).set_files(PACK)
        await S.wait_for_function("(n) => document.querySelector('[data-em-status]').textContent.includes(n + ' Emotes gab es schon')", arg=COUNT, timeout=30000)
        check(len(meta()) == COUNT, 'Zweiter Import legt nichts doppelt an')
        await S.keyboard.press('Escape')

        print('\n== Im Raum: nach Gruppen sortiert ==')
        await shy.act('open-room', game='werbinich')
        await shy.wait('Du bist Admin')
        await lisa.wait('Lobby von Shy')
        await lisa.page.locator('[data-action="join-room"]').first.click()
        await lisa.wait('Warte, bis die Runde startet.')
        for pl in (shy, lisa):
            await pl.page.locator('.topbar .emote-btn:not([hidden])').click()
            await pl.page.wait_for_function("(n) => document.querySelectorAll('.emote-panel [data-emote] img').length === n", arg=COUNT, timeout=20000)
        heads = await lisa.page.locator('.emote-panel .emote-group').all_inner_texts()
        check(heads == [g for g, _ in GROUPS], f'Gruppen-Überschriften in Reihenfolge {heads}')
        await lisa.page.wait_for_timeout(300)
        await lisa.page.screenshot(path=f'{SHOTS}/panel-handy.png')
        await S.wait_for_timeout(300)
        await S.locator('.emote-panel').screenshot(path=f'{SHOTS}/panel.png')
        await lisa.page.locator('.emote-panel [data-emote]').first.click()
        await S.wait_for_function("() => { const i = document.querySelector('.emote-fly.go img'); return i && i.complete && i.naturalWidth > 0; }", timeout=8000)
        check(True, f'Shy sieht Lisas Emote „{GROUPS[0][1][0][1]}“')

        errs = [e for pl in (shy, lisa) for e in pl.errors if 'Failed to load resource' not in e and 'PERMISSION' not in e.upper()]
        check(not errs, f'Keine Fehler im Browser {errs[:3]}')
        await browser.close()
    print(f'\n{checks - len(problems)} von {checks} Prüfungen bestanden')
    for x in problems:
        print('  PROBLEM:', x)


asyncio.run(main())
# Exit-Code 1, wenn eine Prüfung gescheitert ist (run-e2e.sh wertet das aus)
sys.exit(1 if problems else 0)

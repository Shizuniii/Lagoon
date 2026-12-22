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





IMG = common.fixture('emotes')
BIG_GIF = common.generated('riesig.gif')  # über der Größengrenze für bewegte Emotes
RAW = {'title': 'Emote-Test', 'boards': [{'title': 'Eins', 'categories': [
    {'name': 'Fragen', 'questions': [{'value': 100, 'question': 'Hauptstadt?', 'answer': 'Paris', 'mode': 'buzzer'}]}]}]}


def meta():
    return ((server()['data'].get('emoteSet') or {}).get('meta')) or {}


def img_of(eid):
    return ((server()['data'].get('emoteSet') or {}).get('img') or {}).get(eid, '')


async def open_manager(pl):
    await pl.page.click('[data-action="menu"]')
    await pl.page.locator('.overlay [data-sa="emotes"]').click()
    await pl.page.wait_for_selector('.overlay [data-em-list]')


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

        print('\n== Nur der Gruppenbesitzer verwaltet Emotes ==')
        await lisa.page.click('[data-action="menu"]')
        await lisa.page.wait_for_selector('.overlay .sheet')
        check(await lisa.page.locator('.overlay [data-sa="emotes"]').count() == 0, 'Lisa sieht „Emotes verwalten“ nicht')
        await lisa.page.keyboard.press('Escape')
        await open_manager(shy)
        S = shy.page
        await shy.wait('Noch keine Emotes')
        check(True, 'Shy öffnet „Emotes verwalten“ über das Menü')

        print('\n== Bilder hinzufügen ==')
        async with S.expect_file_chooser() as fc:
            await S.locator('.overlay [data-sa="em-add"]').click()
        await (await fc.value).set_files([f'{IMG}/hype.png', f'{IMG}/lol_lachen.png', f'{IMG}/tanzen.gif', BIG_GIF, f'{IMG}/notiz.txt'])
        await S.wait_for_function("() => /hinzugefügt/.test(document.querySelector('[data-em-status]').textContent)", timeout=20000)
        st = await S.inner_text('[data-em-status]')
        m = meta()
        check(sorted(m) == ['hype', 'lol-lachen', 'tanzen'], f'Drei Emotes gespeichert {sorted(m)}')
        check('3 Emotes hinzugefügt' in st and 'riesig.gif' in st and 'zu groß' in st and 'notiz.txt' in st, f'Meldung nennt, was nicht ging: {st[:160]}')
        await S.wait_for_function("() => document.querySelectorAll('.overlay .em-thumb img').length === 3", timeout=10000)
        check(True, 'Liste zeigt drei Vorschaubilder')
        check(m['lol-lachen']['name'] == 'lol lachen' and m['hype']['n'] < m['lol-lachen']['n'] < m['tanzen']['n'], 'Name aus dem Dateinamen, Reihenfolge wie gewählt')
        hype = img_of('hype')
        import base64, io
        from PIL import Image
        pic = Image.open(io.BytesIO(base64.b64decode(hype.split(',', 1)[1])))
        check(hype.startswith('data:image/webp') and max(pic.size) == 256 and pic.mode in ('RGBA', 'LA', 'PA') or 'A' in pic.getbands(), f'Großes Standbild verkleinert auf 256 px, durchsichtig ({pic.format} {pic.size} {pic.mode})')
        check(img_of('tanzen').startswith('data:image/gif'), 'Bewegtes GIF bleibt wie es ist')

        lim = await S.evaluate("""async () => {
          const E = await import('/app/core/emotes.js');
          const gif = (kb) => new File([new Uint8Array(kb * 1024).fill(65)], 'x.gif', { type: 'image/gif' });
          const ok = await E.prepareEmote(gif(450)).then(() => true, () => false);
          const tooBig = await E.prepareEmote(gif(520)).then(() => false, (e) => /zu groß/.test(e.message));
          return ok && tooBig;
        }""")
        check(lim, 'Bewegte Bilder bis 500 KB gehen, größere nicht')

        print('\n== Umbenennen, Gruppe, Reihenfolge ==')
        await S.fill('.overlay [data-em-name="lol-lachen"]', 'LOL')
        await S.press('.overlay [data-em-name="lol-lachen"]', 'Tab')
        await S.fill('.overlay [data-em-group="lol-lachen"]', 'Gefühle')
        await S.press('.overlay [data-em-group="lol-lachen"]', 'Tab')
        await S.wait_for_timeout(500)
        m = meta()
        check(m['lol-lachen']['name'] == 'LOL' and m['lol-lachen']['gruppe'] == 'Gefühle', f'Name und Gruppe gespeichert {m["lol-lachen"]}')
        await S.locator('.overlay [data-sa="em-move"][data-id="tanzen"][data-d="-1"]').click()
        await S.wait_for_timeout(500)
        m = meta()
        check(m['tanzen']['n'] < m['lol-lachen']['n'], 'Tanzen nach vorn verschoben')

        print('\n== Kopiertes Bild einfügen (Strg+V) ==')
        await S.evaluate("""async (b64) => {
          const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
          const dt = new DataTransfer();
          dt.items.add(new File([bin], 'image.png', { type: 'image/png' }));
          document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
        }""", __import__('base64').b64encode(open(f'{IMG}/kopiert.png', 'rb').read()).decode())
        await S.wait_for_function("() => document.querySelectorAll('.overlay .em-thumb img').length === 4", timeout=10000)
        check('image' in meta(), f'Eingefügtes Bild ist als Emote da {sorted(meta())}')
        await S.screenshot(path=f'{SHOTS}/emotes-verwalten.png')
        await S.keyboard.press('Escape')

        print('\n== Im Raum: alle sehen die Emotes der Gruppe ==')
        res = await shy.page.evaluate(IMPORT, RAW)
        await shy.page.get_by_role('button', name='Quiz hosten').first.click()
        await shy.wait('Emote-Test')
        await shy.act('quiz:host', id=res['id'])
        await shy.wait('Dein Raum ist offen')
        room = next(k for k, r in server()['data']['rooms'].items() if r['game'] == 'quiz')
        for pl in (lisa, tom):
            await pl.wait('Emote-Test'); await pl.page.locator('[data-action="join-room"]').first.click()
            await pl.wait('Warte, bis das Spiel startet.')
        await lisa.page.wait_for_selector('.topbar .emote-btn:not([hidden])', timeout=10000)
        await lisa.page.locator('.topbar .emote-btn').click()
        await lisa.page.wait_for_function("() => document.querySelectorAll('.emote-panel [data-emote] img').length === 4", timeout=10000)
        ids = await lisa.page.eval_on_selector_all('.emote-panel [data-emote]', 'els => els.map((e) => e.dataset.emote)')
        check(ids == ['hype', 'tanzen', 'image', 'lol-lachen'], f'Lisa sieht die 4 Emotes der Gruppe in Reihenfolge, nach Gruppe zusammengefasst, keine Platzhalter {ids}')
        check(await lisa.has('Gefühle'), 'Gruppen stehen als Überschrift im Fenster')
        await lisa.page.wait_for_timeout(200)
        await lisa.page.screenshot(path=f'{SHOTS}/emote-panel-gruppe.png')
        await lisa.page.locator('.emote-panel [data-emote="tanzen"]').click()
        await tom.page.wait_for_function("() => { const i = document.querySelector('.emote-fly.go img'); return i && i.complete && i.naturalWidth > 0; }", timeout=8000)
        check(await tom.page.locator('.emote-fly', has_text='Lisa').count() == 1, 'Tom sieht Lisas bewegtes Emote')
        await tom.page.screenshot(path=f'{SHOTS}/emote-fly-tom.png')
        keys = await tom.page.evaluate("""() => new Promise((res) => { const r = indexedDB.open('spieleabend-emotes'); r.onsuccess = () => { const q = r.result.transaction('img').objectStore('img').getAllKeys(); q.onsuccess = () => res(q.result.length); }; r.onerror = () => res(-1); })""")
        check(keys == 4, f'Tom hat die Bilder auf dem Gerät gemerkt ({keys})')

        print('\n== Löschen ==')
        await open_manager(shy)
        await S.locator('.overlay [data-sa="em-del"][data-id="hype"]').click()
        await S.locator('.overlay [data-sa="ok"]').click()
        await S.wait_for_timeout(600)
        check('hype' not in meta() and not img_of('hype'), 'Emote und Bild sind aus der Datenbank weg')
        await S.keyboard.press('Escape')
        await tom.page.locator('.topbar .emote-btn').click()
        await tom.page.wait_for_selector('.emote-panel [data-emote]')
        ids = await tom.page.eval_on_selector_all('.emote-panel [data-emote]', 'els => els.map((e) => e.dataset.emote)')
        check('hype' not in ids and len(ids) == 3, f'Tom hat es auch nicht mehr {ids}')
        await tom.page.keyboard.press('Escape')
        await tom.page.wait_for_timeout(500)
        keys = await tom.page.evaluate("""() => new Promise((res) => { const r = indexedDB.open('spieleabend-emotes'); r.onsuccess = () => { const q = r.result.transaction('img').objectStore('img').getAllKeys(); q.onsuccess = () => res(q.result.length); }; })""")
        check(keys == 3, f'Auch aus dem Gerätespeicher geräumt ({keys})')

        print('\n== Nach dem Neuladen: aus dem Gerätespeicher ==')
        await tom.page.reload()
        await tom.page.wait_for_selector('.topbar .emote-btn:not([hidden])', timeout=15000)
        await tom.page.locator('.topbar .emote-btn').click()
        await tom.page.wait_for_function("() => document.querySelectorAll('.emote-panel [data-emote] img').length === 3", timeout=10000)
        check(True, 'Nach dem Neuladen sind die Emotes sofort wieder da')

        errs = [e for pl in (shy, lisa, tom) for e in pl.errors if 'Failed to load resource' not in e and 'PERMISSION' not in e.upper()]
        check(not errs, f'Keine Fehler im Browser {errs[:3]}')
        await browser.close()
    print(f'\n{checks - len(problems)} von {checks} Prüfungen bestanden')
    for x in problems:
        print('  PROBLEM:', x)


asyncio.run(main())
# Exit-Code 1, wenn eine Prüfung gescheitert ist (run-e2e.sh wertet das aus)
sys.exit(1 if problems else 0)

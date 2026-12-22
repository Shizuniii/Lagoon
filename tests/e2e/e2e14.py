# Quizwand 2.8: mehrere Bilder (Raster), Zuschneiden, Hinweise als Kacheln, Buzzer pro Person freigeben/sperren.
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




IMG = common.fixture('formate')
RAW = {
    'title': 'Bilder-Test',
    'boards': [{'title': 'Eins', 'categories': [
        {'name': 'Bilder', 'questions': [
            {'value': 100, 'question': '', 'answer': '', 'mode': 'all'},
            {'value': 200, 'question': '', 'answer': '', 'mode': 'all'},
        ]},
        {'name': 'Buzzer', 'questions': [
            {'value': 100, 'question': 'Pikachu-Nummer?', 'answer': '25', 'mode': 'buzzer'},
            {'value': 200, 'question': 'Größter Planet?', 'answer': 'Jupiter', 'mode': 'buzzer'},
        ]},
    ]}],
}
GETQ = """(id) => import('/app/games/quiz/library.js').then((L) => JSON.parse(JSON.stringify(L.getQuiz(id))))"""


async def drag(page, sel, dx, dy):
    b = await page.locator(sel).bounding_box()
    x, y = b['x'] + b['width'] / 2, b['y'] + b['height'] / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + dx / 2, y + dy / 2, steps=4)
    await page.mouse.move(x + dx, y + dy, steps=4)
    await page.mouse.up()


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
        res = await shy.page.evaluate(IMPORT, RAW)
        qid = res['id']
        await shy.page.get_by_role('button', name='Quiz hosten').first.click()
        await shy.wait('Bilder-Test')
        await shy.act('quiz:edit', id=qid)
        await shy.page.wait_for_selector('.egrid .ecell')
        S = shy.page
        ov = '.overlay'

        print('\n== Editor: mehrere Bilder als Raster ==')
        await S.locator('[data-action="quiz:e-question"][data-c="0"][data-r="0"]').click()
        await S.wait_for_selector(f'{ov} textarea[name="question"]')
        await S.fill(f'{ov} textarea[name="question"]', 'Welches Bild passt nicht?')
        await S.fill(f'{ov} [name="answer"]', 'Das hohe')
        check(await S.locator(f'{ov} [data-sa="gal-add"][data-part="media"]').count() == 1, 'Knopf „Mehrere Bilder“ ist da')
        check(await S.locator(f'{ov} [data-part="solmedia"] [data-sa="gal-add"]').count() == 0, 'Bei der Lösung gibt es kein Raster')
        async with S.expect_file_chooser() as fc:
            await S.locator(f'{ov} [data-sa="gal-add"][data-part="media"]').click()
        await (await fc.value).set_files([f'{IMG}/breit.png', f'{IMG}/hoch.png', f'{IMG}/quadrat.png', f'{IMG}/notiz.txt'])
        await S.wait_for_selector(f'{ov} .gal-item >> nth=2', timeout=10000)
        await S.wait_for_function("() => document.querySelectorAll('.overlay [data-preview=\"media\"] .qgallery .gcell img').length === 3")
        check(await S.locator(f'{ov} .gal-item').count() == 3, 'Drei Bilder in der Liste (die Textdatei bleibt weg)')
        await S.wait_for_function("() => [...document.querySelectorAll('.overlay img[data-thumb]')].every((i) => i.complete && i.naturalWidth > 0)")
        check(True, 'Vorschaubilder in der Liste laden')
        # Originalformat: breites Bild ist breiter als das hohe
        w0 = await S.locator(f'{ov} [data-preview="media"] .gcell').nth(0).bounding_box()
        w1 = await S.locator(f'{ov} [data-preview="media"] .gcell').nth(1).bounding_box()
        check(abs(w0['height'] - w1['height']) < 2 and w0['width'] > w1['width'] * 2, f'Originalformat: gleiche Höhe, eigene Breite ({w0["width"]:.0f}/{w1["width"]:.0f})')
        check(await S.locator(f'{ov} [data-gspan]').count() == 0, 'Im Originalformat keine Kachelgrößen')
        await S.select_option(f'{ov} [data-gl="shape"]', 'square')
        await S.wait_for_selector(f'{ov} [data-gspan="0"]')
        await S.select_option(f'{ov} [data-gl="cols"]', '3')
        await S.select_option(f'{ov} [data-gl="labels"]', 'abc')
        await S.select_option(f'{ov} [data-gspan="0"]', 'wide')
        await S.locator(f'{ov} [data-sa="gal-move"][data-i="2"][data-d="-1"]').click()
        await S.fill(f'{ov} [data-gcap="2"]', 'Hochkant')
        await S.press(f'{ov} [data-gcap="2"]', 'Tab')
        await S.wait_for_function("() => [...document.querySelectorAll('.overlay [data-preview=\"media\"] .gcap')].some((e) => e.textContent === 'Hochkant')")
        cells = S.locator(f'{ov} [data-preview="media"] .gcell')
        b0, b1 = await cells.nth(0).bounding_box(), await cells.nth(1).bounding_box()
        check(abs(b0['width'] - 2 * b1['width'] - 8) < 3 and abs(b1['width'] - b1['height']) < 2, f'Quadrate, Bild 1 doppelt breit ({b0["width"]:.0f}×{b0["height"]:.0f}, {b1["width"]:.0f}×{b1["height"]:.0f})')
        labels = await S.locator(f'{ov} [data-preview="media"] .glabel').all_inner_texts()
        check(labels == ['A', 'B', 'C'], f'Buchstaben an den Kacheln {labels}')
        await S.screenshot(path=f'{SHOTS}/editor-raster.png', full_page=False)
        await S.locator(f'{ov} [data-preview="media"]').screenshot(path=f'{SHOTS}/editor-raster-vorschau.png')

        print('\n== Zuschneiden ==')
        await S.locator(f'{ov} [data-sa="crop"][data-i="1"]').click()
        await shy.wait('Bild zuschneiden')
        await S.wait_for_selector('.crop-box')
        check(await S.locator('[data-sa="ratio"][data-k="tile"]').count() == 1, 'Seitenverhältnis „Wie Kachel“ zur Auswahl')
        await S.keyboard.press('Escape')
        await S.wait_for_timeout(300)
        check(await S.locator('.crop-box').count() == 0 and await S.locator(f'{ov} textarea[name="question"]').count() == 1, 'Esc schließt nur das Zuschneiden, die Frage bleibt offen')
        await S.locator(f'{ov} [data-sa="crop"][data-i="1"]').click()
        await S.wait_for_selector('.crop-box')
        await S.locator('[data-sa="ratio"][data-k="169"]').click()
        bx = await S.locator('.crop-box').bounding_box()
        check(abs(bx['width'] / bx['height'] - 16 / 9) < 0.05, f'16:9 gewählt ({bx["width"]:.0f}×{bx["height"]:.0f})')
        await drag(S, '.crop-handle.se', -120, -60)
        bx2 = await S.locator('.crop-box').bounding_box()
        check(bx2['width'] < bx['width'] - 50 and abs(bx2['width'] / bx2['height'] - 16 / 9) < 0.06, 'Ecke ziehen verkleinert und hält das Format')
        await drag(S, '.crop-box', 40, 30)
        await S.screenshot(path=f'{SHOTS}/zuschneiden.png')
        await S.locator('[data-sa="apply"]').click()
        await S.wait_for_selector('.crop-box', state='detached')
        await S.wait_for_function("() => /zugeschnitten/.test(document.querySelector('.overlay .gal-items').innerText)")
        check(True, 'Bild 2 ist als zugeschnitten markiert')
        await S.locator(f'{ov} [data-sa="done"]').click()
        await S.wait_for_selector(f'{ov} textarea[name="question"]', state='detached')
        Qz = await S.evaluate(GETQ, qid)
        q0 = Qz['boards'][0]['categories'][0]['questions'][0]
        m = q0['media']
        check(m['kind'] == 'gallery' and len(m['items']) == 3, 'Gespeichert: Raster mit 3 Bildern')
        check(m['layout'] == {'shape': 'square', 'cols': 3, 'fit': 'cover', 'labels': 'abc'}, f'Gespeichert: Einstellungen {m["layout"]}')
        it = m['items']
        check(it[0].get('span') == 'wide' and it[2].get('caption') == 'Hochkant', 'Gespeichert: Größe und Unterschrift')
        check(it[1].get('orig') and it[1].get('crop') and it[1]['file'] != it[1]['orig'], 'Gespeichert: Ausschnitt als eigene Datei, Original bleibt')
        check(all(x.get('w', 0) > 0 and x.get('h', 0) > 0 for x in it), f'Gespeichert: Größe in Pixeln {[(x.get("w"), x.get("h")) for x in it]}')
        cw, ch = it[1]['w'], it[1]['h']
        check(abs(cw / ch - 16 / 9) < 0.03, f'Ausschnitt hat 16:9 ({cw}×{ch})')
        check(await S.locator('[data-action="quiz:e-question"][data-c="0"][data-r="0"] .ebadge').count() >= 1, 'Feld zeigt das Bild-Symbol')

        print('\n== Editor: Hinweise als Kacheln ==')
        await S.locator('[data-action="quiz:e-question"][data-c="0"][data-r="1"]').click()
        await S.wait_for_selector(f'{ov} textarea[name="question"]')
        await S.fill(f'{ov} textarea[name="question"]', 'Wer ist das?')
        await S.fill(f'{ov} [name="answer"]', 'Pikachu')
        await S.locator(f'{ov} [data-part="hints"]').evaluate('(el) => { const d = el.closest("details"); if (d) d.open = true; }')
        for i in range(3):
            await S.locator(f'{ov} [data-sa="hint-add"]').click()
            await S.wait_for_selector(f'{ov} [name="hint{i}"]')
        await S.fill(f'{ov} [name="hint0"]', 'Gelb')
        await S.fill(f'{ov} [name="hint1"]', 'So sieht er aus')
        await S.fill(f'{ov} [name="hint2"]', 'Elektro')
        await S.locator(f'{ov} div[data-part="hint1"]').evaluate('(el) => el.closest("details").open = true')
        async with S.expect_file_chooser() as fc:
            await S.locator(f'{ov} [data-sa="pick-file"][data-part="hint1"]').click()
        await (await fc.value).set_files(f'{IMG}/hinweis.png')
        await S.wait_for_selector(f'{ov} [data-preview="hint1"] img')
        await S.locator(f'{ov} [data-sa="hint-view"][data-v="grid"]').click()
        await S.wait_for_function("() => document.querySelectorAll('.overlay [data-hint-preview] .gcell').length === 3")
        check(await S.input_value(f'{ov} [data-hl="shape"]') == 'landscape', 'Kacheln starten im Querformat')
        check(await S.input_value(f'{ov} [name="hint0"]') == 'Gelb', 'Text bleibt beim Umschalten erhalten')
        await S.select_option(f'{ov} [data-hspan="0"]', 'wide')
        await S.select_option(f'{ov} [data-hl="labels"]', 'num')
        await S.wait_for_function("() => document.querySelector('.overlay [data-hint-preview] .gcell.span-wide')")
        await S.wait_for_function("() => document.querySelectorAll('.overlay [data-hint-preview] img').length === 1 && document.querySelector('.overlay [data-hint-preview] img').naturalWidth > 0")
        check(True, 'Vorschau der Kacheln: Größe und Bild')
        await S.locator(f'{ov} [data-sa="crop"][data-part="hint1"]').click()
        await S.wait_for_selector('.crop-box')
        await S.locator('[data-sa="ratio"][data-k="tile"]').click()
        await S.locator('[data-sa="apply"]').click()
        await S.wait_for_selector('.crop-box', state='detached')
        await S.wait_for_function("() => /Zugeschnitten/.test(document.querySelector('.overlay div[data-part=\"hint1\"]').innerText)")
        await S.locator(f'{ov} [data-hint-preview]').screenshot(path=f'{SHOTS}/editor-hinweis-kacheln.png')
        await S.locator(f'{ov} [data-sa="done"]').click()
        await S.wait_for_selector(f'{ov} textarea[name="question"]', state='detached')
        Qz = await S.evaluate(GETQ, qid)
        q1 = Qz['boards'][0]['categories'][0]['questions'][1]
        check(q1['hintView'] == 'grid' and q1['hintLayout']['shape'] == 'landscape' and q1['hintLayout']['labels'] == 'num', f'Gespeichert: Kacheln {q1["hintView"]} {q1["hintLayout"]}')
        check(q1['hints'][0].get('span') == 'wide' and q1['hints'][1]['media'].get('orig'), 'Gespeichert: Größe und Ausschnitt beim Hinweis')
        hm = q1['hints'][1]['media']
        check(abs(hm['w'] / hm['h'] - 4 / 3) < 0.03, f'Hinweis-Bild hat die Kachelform 4:3 ({hm["w"]}×{hm["h"]})')

        print('\n== Export und Import: Raster, Ausschnitte und Originale kommen mit ==')
        rt = await S.evaluate("""async (id) => {
          const L = await import('/app/games/quiz/library.js');
          const M = await import('/app/games/quiz/media.js');
          const text = await L.exportQuiz(L.getQuiz(id));
          const { quiz, errors } = await L.importQuiz(text);
          const q0 = quiz.boards[0].categories[0].questions[0], q1 = quiz.boards[0].categories[0].questions[1];
          const ids = [...q0.media.items.flatMap((m) => [m.file, m.orig].filter(Boolean)), q1.hints[1].media.file, q1.hints[1].media.orig];
          const have = await Promise.all(ids.map((f) => M.getFile(f).then((r) => !!r)));
          const old = L.getQuiz(id);
          const changed = q0.media.items.every((m, i) => m.file !== old.boards[0].categories[0].questions[0].media.items[i].file);
          const out = { errors, n: ids.length, all: have.every(Boolean), changed, crop: !!q0.media.items[1].crop, layout: q0.media.layout, grid: q1.hintView };
          L.deleteQuiz(quiz.id);
          return out;
        }""", qid)
        check(not rt['errors'] and rt['all'] and rt['n'] == 6 and rt['changed'], f'Alle Dateien (auch Originale) kommen beim Import mit neuen Kennungen an {rt}')
        check(rt['crop'] and rt['layout']['shape'] == 'square' and rt['grid'] == 'grid', 'Ausschnitt, Raster-Einstellungen und Kacheln bleiben erhalten')
        still = await S.evaluate("""async (id) => { const L = await import('/app/games/quiz/library.js'); const M = await import('/app/games/quiz/media.js');
          await new Promise((r) => setTimeout(r, 300));
          const q = L.getQuiz(id); const ids = L.quizFileIds(q, { originals: true });
          return (await Promise.all(ids.map((f) => M.getFile(f).then((r) => !!r)))).every(Boolean); }""", qid)
        check(still, 'Nach dem Löschen der Kopie sind die Dateien des Originals noch da')

        print('\n== Im Spiel: Raster bei allen ==')
        await S.click('[data-action="quiz:editor-back"]') if await S.locator('[data-action="quiz:editor-back"]').count() else None
        await S.evaluate("() => location.hash = ''")
        await shy.page.goto(URL)
        await shy.wait('Was spielen wir?')
        await shy.page.get_by_role('button', name='Quiz hosten').first.click()
        await shy.wait('Bilder-Test')
        await shy.act('quiz:host', id=qid)
        await shy.wait('Dein Raum ist offen')
        room = next(k for k, r in server()['data']['rooms'].items() if r['game'] == 'quiz')
        def ST():
            return (server()['data']['rooms'].get(room) or {}).get('st') or {}
        for pl in (lisa, tom):
            await pl.wait('Bilder-Test'); await pl.page.locator('[data-action="join-room"]').first.click()
            await pl.wait('Warte, bis das Spiel startet.')
        await shy.wait('hochgeladen', 20000) if False else None
        await shy.act('quiz:start')
        await lisa.wait('Bilder')
        await shy.act('quiz:host-pick', b='0', c='0', r='0')
        for pl in (lisa, tom):
            await pl.page.wait_for_function("() => document.querySelectorAll('.qgallery .gcell img[src]').length === 3", timeout=20000)
            await pl.page.wait_for_function("() => [...document.querySelectorAll('.qgallery .gcell img')].every((i) => i.complete && i.naturalWidth > 0)", timeout=20000)
        check(True, 'Lisa und Tom sehen alle drei Bilder')
        lab = await lisa.page.locator('.qgallery .glabel').all_inner_texts()
        check(lab == ['A', 'B', 'C'] and await lisa.has('Hochkant'), f'Buchstaben und Unterschrift im Spiel {lab}')
        cols_tom = await tom.page.evaluate("() => getComputedStyle(document.querySelector('.qgallery')).getPropertyValue('--c').trim()")
        cols_lisa = await lisa.page.evaluate("() => getComputedStyle(document.querySelector('.qgallery')).getPropertyValue('--c').trim()")
        check(cols_tom == '2' and cols_lisa == '3', f'Handy höchstens 2 nebeneinander, Laptop 3 ({cols_tom}/{cols_lisa})')
        await shy.wait('Bilder geladen bei 2 von 2', 15000)
        check(True, 'Host sieht: alle haben die Bilder geladen')
        await lisa.page.locator('.qgallery .gcell').nth(1).locator('img').click()
        check(await lisa.page.locator('.qmedia.zoomed').count() == 1, 'Ein Bild aus dem Raster lässt sich groß ansehen')
        await lisa.page.screenshot(path=f'{SHOTS}/spiel-raster-zoom.png')
        await lisa.page.keyboard.press('Escape')
        await lisa.page.wait_for_timeout(300)
        check(await lisa.page.locator('.qmedia.zoomed').count() == 0, 'Große Ansicht geht wieder zu')
        await lisa.page.screenshot(path=f'{SHOTS}/spiel-raster-lisa.png')
        await tom.page.screenshot(path=f'{SHOTS}/spiel-raster-tom.png', full_page=True)
        await shy.page.screenshot(path=f'{SHOTS}/spiel-raster-host.png')
        await shy.act('quiz:skip')
        await shy.wait('Zurück zum Board')
        await shy.act('quiz:back')

        print('\n== Im Spiel: Hinweise als Kacheln ==')
        await shy.act('quiz:host-pick', b='0', c='0', r='1')
        await lisa.page.wait_for_function("() => document.querySelectorAll('.qhint-grid .gcover').length === 3", timeout=10000)
        check(True, 'Drei verdeckte Kacheln von Anfang an')
        check(await lisa.page.locator('.qhint-grid .gcell.span-wide').count() == 1, 'Die breite Kachel ist schon verdeckt breit')
        await shy.act('quiz:hint')
        await lisa.page.wait_for_function("() => document.querySelectorAll('.qhint-grid .gcover').length === 2", timeout=10000)
        check(await lisa.page.locator('.qhint-grid .gtext').inner_text() == 'Gelb', 'Hinweis 1 aufgedeckt: Text-Kachel')
        await shy.act('quiz:hint')
        await lisa.page.wait_for_function("() => { const i = document.querySelector('.qhint-grid img[src]'); return i && i.complete && i.naturalWidth > 0; }", timeout=15000)
        check(await lisa.page.locator('.qhint-grid .gcap').inner_text() == 'So sieht er aus', 'Hinweis 2: Bild mit Text als Unterschrift')
        check(await lisa.page.locator('.qhint-grid .gcover').count() == 1, 'Hinweis 3 noch verdeckt')
        await lisa.page.locator('.qhint-grid').screenshot(path=f'{SHOTS}/spiel-hinweis-kacheln.png')
        await tom.page.screenshot(path=f'{SHOTS}/spiel-hinweis-kacheln-tom.png', full_page=True)
        await shy.act('quiz:skip')
        await shy.wait('Zurück zum Board')
        await shy.act('quiz:back')

        print('\n== Buzzer: wer falsch lag, wieder freigeben ==')
        await shy.act('quiz:host-pick', b='0', c='1', r='0')
        await lisa.page.wait_for_selector('[data-buzzer].open', timeout=15000)
        await lisa.page.locator('[data-buzzer]').click()
        await shy.wait('Lisa antwortet')
        await shy.act('quiz:quick', ok='0')
        await shy.page.wait_for_selector(f'[data-action="quiz:buzz-allow"][data-uid="{lisa.uid}"][data-on="1"]', timeout=8000)
        check(ST()['q'].get('tried', {}).get(lisa.uid), 'Lisa ist nach falscher Antwort raus')
        await shy.page.locator('.host-players').screenshot(path=f'{SHOTS}/buzz-status-freigeben.png')
        await shy.act('quiz:buzz-allow', uid=lisa.uid, on='1')
        await lisa.page.wait_for_selector('[data-buzzer].open', timeout=8000)
        check(not (ST()['q'].get('tried') or {}).get(lisa.uid), 'Freigegeben: Lisa darf wieder')
        await lisa.page.wait_for_timeout(300)  # wer schneller als 0,09 s nach dem Aufleuchten drückt, hat einen Frühstart
        await lisa.page.locator('[data-buzzer]').click()
        await shy.wait('Lisa antwortet')
        check(ST()['q']['answering'] == lisa.uid, 'Lisa ist wieder dran')
        await shy.act('quiz:quick', ok='1')
        await shy.wait('Zurück zum Board')
        await shy.act('quiz:back')

        print('\n== Buzzer: eine Person sperren ==')
        await shy.act('quiz:host-pick', b='0', c='1', r='1')
        await shy.page.wait_for_selector(f'[data-action="quiz:buzz-allow"][data-uid="{tom.uid}"][data-on="0"]', timeout=15000)
        await shy.act('quiz:buzz-allow', uid=tom.uid, on='0')
        await tom.wait('hat deinen Buzzer bei dieser Frage gesperrt')
        check((ST()['q'].get('blocked') or {}).get(tom.uid) is True, 'Tom ist gesperrt')
        check(await tom.page.locator('[data-buzzer].open').count() == 0, 'Tom hat keinen offenen Buzzer')
        await tom.page.screenshot(path=f'{SHOTS}/buzz-gesperrt-tom.png')
        await shy.act('quiz:buzz-allow', uid=tom.uid, on='1')
        await tom.page.wait_for_selector('[data-buzzer].open', timeout=8000)
        check(not (ST()['q'].get('blocked') or {}).get(tom.uid), 'Tom wieder freigegeben')
        await tom.page.wait_for_timeout(300)
        await tom.page.locator('[data-buzzer]').click()
        await shy.wait('Tom antwortet')
        await shy.act('quiz:quick', ok='1')
        await shy.wait('Zurück zum Board')
        await shy.page.wait_for_timeout(500)
        log = await shy.page.evaluate("() => window.__quizH && window.__quizH.timeline.map((e) => e.label).join(' | ')")
        check(log and 'Buzzer gesperrt: Tom' in log and 'Buzzer freigegeben: Tom' in log, 'Verlauf nennt Sperren und Freigeben')

        def norm(x):
            if isinstance(x, dict):
                d = {k: norm(v) for k, v in x.items()}
                return {k: v for k, v in d.items() if v not in (None, {}, [])}
            if isinstance(x, list):
                return [norm(v) for v in x]
            return x
        local = await shy.page.evaluate("() => window.__quizH && JSON.stringify(window.__quizH.st)")
        check(local is not None and norm(json.loads(local)) == norm(ST()), 'Spielstand auf dem Server ist genau der des Hosts')
        errs = [e for pl in (shy, lisa, tom) for e in pl.errors if 'Failed to load resource' not in e]
        check(not errs, f'Keine Fehler im Browser {errs[:3]}')
        await browser.close()
    print(f'\n{checks - len(problems)} von {checks} Prüfungen bestanden')
    for x in problems:
        print('  PROBLEM:', x)


asyncio.run(main())
# Exit-Code 1, wenn eine Prüfung gescheitert ist (run-e2e.sh wertet das aus)
sys.exit(1 if problems else 0)

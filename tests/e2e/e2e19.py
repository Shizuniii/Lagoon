# Version 2.12: Board-Design, Board passt auf den Bildschirm, Buzzer-Status in der Spielerliste,
# Buzzer zurückgeben, „niemand kann mehr buzzern“, Joker-Knopf pro Person, Video ohne Balken,
# Kameras in der Spielerliste.
import asyncio, base64, json, sys, urllib.request
from playwright.async_api import async_playwright

import common

BASE = common.BASE
URL = BASE + '/app/?dev'
CODE = 'Pizza-Drache-Wolke-42'
SHOTS = common.shots_dir(__file__)
problems, checks = [], 0


def server():
    return json.loads(urllib.request.urlopen(BASE + '/__data').read())


def check(cond, msg):
    global checks
    checks += 1
    print(('  ✓ ' if cond else '  ✗ ') + msg)
    if not cond:
        problems.append(msg)


class Player:
    def __init__(self, name, browser, w=1920, h=1080):
        self.name, self.browser, self.errors, self.w, self.h = name, browser, [], w, h

    @property
    def uid(self):
        return next((u for u, m in server()['data'].get('members', {}).items() if m['name'] == self.name), None)

    async def open(self, setup=False):
        self.ctx = await self.browser.new_context(viewport={'width': self.w, 'height': self.h}, service_workers='block', locale='de-DE')
        await self.ctx.grant_permissions(['camera'], origin=BASE)
        self.page = await self.ctx.new_page()
        self.page.on('pageerror', lambda e: self.errors.append(str(e)))
        self.page.on('console', lambda m: m.type == 'error' and 'ERR_' not in m.text and 'PERMISSION' not in m.text and self.errors.append(m.text))
        await self.page.goto(URL)
        await self.wait('Gruppe einrichten' if setup else 'Gruppe beitreten')
        await self.page.fill('input[name=code]', CODE)
        await self.page.fill('input[name=name]', self.name)
        await self.page.click('button[type=submit]')
        await self.wait('Was spielen wir?')

    async def wait(self, s, timeout=10000):
        try:
            await self.page.wait_for_function('s => document.body.innerText.includes(s)', arg=s, timeout=timeout)
            return True
        except Exception:
            problems.append(f'{self.name}: "{s}" erschien nicht')
            print(f'  ✗ {self.name}: wartete vergeblich auf "{s}"')
            return False

    async def act(self, action, **data):
        sel = f'[data-action="{action}"]' + ''.join(f'[data-{k}="{v}"]' for k, v in data.items())
        await self.page.locator(sel).first.click()


VIDEO = base64.b64encode(open(common.fixture('klein43.mp4'), 'rb').read()).decode()
MAKE = """async ([b64]) => {
  const M = await import('/app/games/quiz/media.js');
  const L = await import('/app/games/quiz/library.js');
  const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const rec = await M.putFile({ blob: new Blob([bin], { type: 'video/mp4' }), name: 'klein43.mp4', mime: 'video/mp4' });
  const media = { file: rec.id, kind: 'video', name: 'klein43.mp4' };
  const cat = (name, mode) => ({ name, questions: [100, 200, 300, 400, 500].map((value, i) => ({ value, question: `${name} Frage ${i + 1}?`, answer: 'A', mode })) });
  const raw = { title: 'Bildschirmtest', boards: [{ title: 'Eins', categories: [
    cat('Buzzer', 'buzzer'), cat('Geschichte', 'buzzer'), cat('Filme', 'buzzer'), cat('Lieder', 'buzzer'), cat('Sport', 'buzzer'),
    { name: 'Video', questions: [{ value: 100, question: 'Was siehst du?', answer: 'Testbild', mode: 'buzzer', media }] },
  ] }] };
  const { quiz } = L.validateQuiz(raw);
  L.saveQuiz(quiz);
  return quiz.id;
}"""

FITS = """() => { const b = document.querySelector('.qboard'); if (!b) return null; const r = b.getBoundingClientRect();
  const t = b.querySelector('.tile.open'); const tr = t && t.getBoundingClientRect();
  return { bottom: Math.round(r.bottom + window.scrollY), vh: window.innerHeight, tileH: tr && Math.round(tr.height), tileW: tr && Math.round(tr.width),
    bg: t && getComputedStyle(t).backgroundImage.slice(0, 40), color: t && getComputedStyle(t).color }; }"""

CAMS = """() => [...document.querySelectorAll('[data-cam]')].map((s) => { const v = s.querySelector('video');
  return { uid: s.dataset.cam, state: s.dataset.state, w: v ? v.videoWidth : 0, playing: !!(v && !v.paused && v.readyState >= 2) }; })"""


async def main():
    urllib.request.urlopen(BASE + '/__reset').read()
    async with async_playwright() as p:
        browser = await p.chromium.launch(**common.CHROME, args=[
            '--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'])
        shy, lisa, mia = Player('Shy', browser), Player('Lisa', browser), Player('Mia', browser, 1366, 768)
        await shy.open(setup=True)
        await lisa.open()
        await mia.open()
        for pl in (shy, lisa, mia):
            await pl.page.mouse.click(5, 300)
        qid = await shy.page.evaluate(MAKE, [VIDEO])
        await shy.page.get_by_role('button', name='Quiz hosten').first.click()
        await shy.wait('Bildschirmtest')
        await shy.act('quiz:host', id=qid)
        await shy.wait('Dein Raum ist offen')
        for pl in (lisa, mia):
            await pl.wait('Bildschirmtest')
            await pl.page.locator('[data-action="join-room"]').first.click()
            await pl.wait('Warte, bis das Spiel startet.')
        await shy.act('quiz:start')
        await lisa.wait('Geschichte')
        await mia.wait('Geschichte')

        print('\n== Board: neues Design, passt auf den Bildschirm ==')
        await shy.page.wait_for_timeout(600)
        for pl, who in ((shy, 'Host 1920×1080'), (lisa, 'Lisa 1920×1080'), (mia, 'Mia 1366×768')):
            f = await pl.page.evaluate(FITS)
            check(f and f['bottom'] <= f['vh'], f'{who}: ganzes Board sichtbar (unten {f and f["bottom"]} von {f and f["vh"]} px, Feld {f and f["tileW"]}×{f and f["tileH"]})')
            await pl.page.screenshot(path=f'{SHOTS}/board-{pl.name.lower()}.png')
        f = await lisa.page.evaluate(FITS)
        look = await lisa.page.evaluate("""() => { const t = document.querySelector('.qboard .tile.open'); const b = getComputedStyle(t, '::before');
          return { bg: b.backgroundImage, filter: b.filter, color: getComputedStyle(t).color, edge: getComputedStyle(t).boxShadow }; }""")
        check('gradient' in look['bg'] and 'saturate' in look['filter'] and look['color'] == 'rgb(29, 23, 48)' and '8px 0px' in look['edge'],
              f'Felder sind farbige Knöpfe mit dunkler Zahl und 3D-Rand ({look})')
        colors = await lisa.page.evaluate("() => [...new Set([...document.querySelectorAll('.qboard .tile.open')].map((t) => getComputedStyle(t, '::before').backgroundColor || getComputedStyle(t, '::before').backgroundImage))].length")
        check(colors >= 5, f'Jede Kategorie hat ihre Farbe ({colors} Farben)')
        await mia.page.set_viewport_size({'width': 1280, 'height': 640})
        await mia.page.wait_for_timeout(500)
        f = await mia.page.evaluate(FITS)
        check(f['bottom'] <= f['vh'], f'Fenster kleiner gezogen: Board passt sich an ({f["bottom"]} von {f["vh"]} px)')
        await mia.page.set_viewport_size({'width': 1366, 'height': 768})

        print('\n== Kameras ==')
        await lisa.page.locator('.topbar .cam-btn').click()
        await lisa.wait('Kamera an')
        await shy.page.locator('.topbar .cam-btn').click()
        await shy.wait('Kamera an')
        ok = True
        try:
            await mia.page.wait_for_function(f"() => {{ const v = document.querySelector('[data-cam=\"{lisa.uid}\"] video'); return v && v.videoWidth > 0 && !v.paused; }}", timeout=20000)
        except Exception:
            ok = False
        check(ok, 'Mia sieht Lisas Kamera in der Liste (Mia selbst ohne Kamera)')
        ok = True
        try:
            await shy.page.wait_for_function(f"() => {{ const v = document.querySelector('.host-players [data-cam=\"{lisa.uid}\"] video'); return v && v.videoWidth > 0 && !v.paused; }}", timeout=20000)
        except Exception:
            ok = False
        check(ok, 'Host sieht Lisas Kamera in seiner Liste')
        ok = True
        try:
            await lisa.page.wait_for_function(f"() => {{ const v = document.querySelector('.host-chip [data-cam=\"{shy.uid}\"] video'); return v && v.videoWidth > 0 && !v.paused; }}", timeout=20000)
        except Exception:
            ok = False
        check(ok, 'Lisa sieht die Kamera der Moderation oben in der Liste')
        cams = await mia.page.evaluate(CAMS)
        check(not any(c['uid'] == mia.uid for c in cams), 'Mia ohne Kamera: ihre Zeile sieht aus wie immer')
        check(await shy.page.locator('.hp.self [data-cam] video').count() == 1, 'Host sieht sein eigenes Bild')
        rtc = server()['data'].get('rtc', {})
        room = next(iter(rtc.values()), {})
        check(set((room.get('cams') or {}).keys()) == {lisa.uid, shy.uid}, 'In der Datenbank stehen nur die eingeschalteten Kameras')
        await mia.page.wait_for_timeout(800)
        await mia.page.screenshot(path=f'{SHOTS}/kamera-mia.png')
        await shy.page.screenshot(path=f'{SHOTS}/kamera-host.png')
        # Neu zeichnen darf das Bild nicht anhalten
        await shy.act('quiz:host-pick', b='0', c='1', r='0')
        await mia.wait('Geschichte Frage 1?')
        await mia.page.wait_for_timeout(700)
        cams = await mia.page.evaluate(CAMS)
        lc = next((c for c in cams if c['uid'] == lisa.uid), None)
        check(lc and lc['playing'] and lc['state'] == 'live', 'Nach dem Wechsel zur Frage läuft Lisas Bild weiter')

        print('\n== Buzzer in der Spielerliste ==')
        await lisa.page.wait_for_selector('[data-buzzer].open', timeout=15000)
        await lisa.page.wait_for_timeout(300)
        rows = await shy.page.evaluate("() => [...document.querySelectorAll('.host-players .hp:not(.self)')].map((li) => (li.querySelector('.hp-live') || {}).innerText || '')")
        check(all('kann buzzern' in r and 'Sperren' in r for r in rows) and len(rows) == 2, f'Liste: beide „kann buzzern“ mit „Sperren“ ({rows})')
        check(await shy.page.locator('.stage-box .buzz-status').count() == 0, 'Kein eigener Kasten mehr für den Buzzer-Status')
        await lisa.page.locator('[data-buzzer]').click()
        await shy.wait('Lisa antwortet')
        row = shy.page.locator(f'.host-players .hp[data-uid="{lisa.uid}"]')
        check('antwortet' in await row.inner_text() and await row.locator('[data-action="quiz:buzz-return"]').count() == 1, 'Lisas Zeile: „antwortet“ mit „Buzzer zurückgeben“')
        check('wartet' in await shy.page.locator(f'.host-players .hp[data-uid="{mia.uid}"]').inner_text(), 'Mias Zeile: „wartet“')
        check(await shy.page.locator('.stage-box [data-action="quiz:buzz-return"]').count() == 1, 'Im Antwort-Kasten: „Buzzer zurückgeben“')
        check('antwortet' in await mia.page.locator('.scorebar .score-chip.answering').inner_text(), 'Die anderen sehen in der Liste, wer antwortet')
        await shy.page.screenshot(path=f'{SHOTS}/host-antwortet.png')
        await row.locator('[data-action="quiz:buzz-return"]').click()
        await lisa.page.wait_for_selector('[data-buzzer].open', timeout=8000)
        await lisa.page.wait_for_timeout(300)
        st = server()['data']['rooms']
        st = next(r['st'] for r in st.values() if r.get('game') == 'quiz')
        check(st['q']['stage'] == 'buzz' and not (st['q'].get('tried') or {}).get(lisa.uid) and lisa.uid not in (st.get('scores') or {}) or (st.get('scores') or {}).get(lisa.uid, 0) == 0, 'Buzzer zurückgegeben: keine Punkte, Lisa darf wieder')
        log = await shy.page.evaluate("() => window.__quizH && window.__quizH.timeline.map((e) => e.label).join(' | ')")
        check(log and 'Buzzer zurückgegeben: Lisa' in log, 'Verlauf: „Buzzer zurückgegeben: Lisa“')

        print('\n== Niemand kann mehr buzzern ==')
        await lisa.page.locator('[data-buzzer]').click()
        await shy.wait('Lisa antwortet')
        await shy.act('quiz:quick', ok='0')
        await mia.page.wait_for_selector('[data-buzzer].open', timeout=8000)
        await mia.page.wait_for_timeout(300)
        await mia.page.locator('[data-buzzer]').click()
        await shy.wait('Mia antwortet')
        await shy.act('quiz:quick', ok='0')
        await shy.wait('Niemand kann mehr buzzern')
        check(await shy.page.locator('.stage-box [data-action="quiz:skip"]').count() == 1, 'Host: „Frage beenden“ statt automatischem Schluss')
        free = shy.page.locator(f'.host-players .hp[data-uid="{lisa.uid}"] [data-action="quiz:buzz-allow"][data-on="1"]')
        check(await free.count() == 1, 'Lisas Zeile: „hat geantwortet“ mit „Freigeben“')
        check(await lisa.wait('Niemand kann mehr buzzern'), 'Lisa sieht, dass niemand mehr buzzern kann')
        await shy.page.screenshot(path=f'{SHOTS}/host-niemand.png')
        await free.click()
        await lisa.page.wait_for_selector('[data-buzzer].open', timeout=8000)
        await lisa.page.wait_for_timeout(300)
        await lisa.page.locator('[data-buzzer]').click()
        await shy.wait('Lisa antwortet')
        await shy.act('quiz:quick', ok='1')
        ok = True
        try:
            await lisa.page.wait_for_function("() => [...document.querySelectorAll('#fx-layer .fx-float')].some((e) => e.textContent.includes('100')) && document.querySelectorAll('#fx-layer .fx-confetti').length > 30", timeout=4000)
        except Exception:
            ok = False
        check(ok, 'Richtig: Lisa sieht „+100“ aufsteigen und Konfetti')
        await lisa.page.wait_for_timeout(250)
        await lisa.page.screenshot(path=f'{SHOTS}/konfetti-lisa.png')
        ok = True
        try:
            await mia.page.wait_for_function("() => [...document.querySelectorAll('#fx-layer .fx-float')].some((e) => e.textContent.includes('100'))", timeout=4000)
        except Exception:
            ok = False
        check(ok, 'Mia sieht Lisas Punkte in der Liste aufsteigen')
        await shy.wait('Zurück zum Board')

        print('\n== Joker jederzeit geben ==')
        jk = shy.page.locator(f'.host-players .hp[data-uid="{mia.uid}"] .hp-jk')
        check(await jk.count() == 1, 'Joker-Knopf in Mias Zeile – auch während einer Frage')
        before = int(await jk.locator('b').inner_text())
        await jk.click()
        await shy.wait('Joker von Mia')
        await shy.page.locator('.sheet [data-sa="jgive"][data-d="1"]').first.click()
        await shy.page.wait_for_function(f"() => Number(document.querySelector('.host-players .hp[data-uid=\"{mia.uid}\"] .hp-jk b').textContent) === {before + 1}", timeout=5000)
        check(True, f'Joker gegeben: {before} → {before + 1}')
        await shy.page.keyboard.press('Escape')
        await shy.act('quiz:back')

        print('\n== Erledigte Felder ==')
        await mia.page.wait_for_selector('.qboard .tile.used', timeout=8000)
        used = await mia.page.evaluate("""() => { const t = document.querySelector('.qboard .tile.used'); const w = t.querySelector('.used-who');
          return { cls: t.className, val: t.querySelector('.used-val') && t.querySelector('.used-val').textContent, who: w && w.textContent,
            bg: w && getComputedStyle(w).backgroundColor, deco: getComputedStyle(t.querySelector('.used-val')).textDecorationLine,
            shadow: getComputedStyle(t).boxShadow, label: t.getAttribute('aria-label') }; }""")
        check('won' in used['cls'] and used['val'] == '100' and used['who'] == 'Lisa' and used['deco'] == 'line-through',
              f'Erledigtes Feld: durchgestrichener Wert und Name ({used["val"]}, {used["who"]})')
        check(used['bg'] not in (None, 'rgba(0, 0, 0, 0)', 'rgba(245, 240, 251, 0.1)'), f'Name im Farbschild der Person ({used["bg"]})')
        check('inset' in used['shadow'], 'Erledigtes Feld wirkt eingedrückt')
        mine = await lisa.page.evaluate("() => document.querySelector('.qboard .tile.used .used-who').textContent")
        check(mine == 'du', f'Lisa sieht bei ihrem Feld „du“ ({mine})')
        await mia.page.screenshot(path=f'{SHOTS}/erledigt-mia.png')

        print('\n== Video ohne Balken, alles auf dem Bildschirm ==')
        await shy.act('quiz:host-pick', b='0', c='5', r='0')
        await lisa.wait('Was siehst du?', timeout=30000)
        await lisa.page.wait_for_function("() => { const v = document.querySelector('.qmedia.video video'); return v && v.videoWidth > 0; }", timeout=15000)
        await lisa.page.wait_for_timeout(500)
        box = await lisa.page.evaluate("""() => { const v = document.querySelector('.qmedia.video video'); const r = v.getBoundingClientRect();
          const s = document.querySelector('[data-buzzer]'); const sr = s && s.getBoundingClientRect();
          const z = document.querySelector('.qmedia.video .zoom-btn'); const zr = z && z.getBoundingClientRect();
          return { w: r.width, h: r.height, bottom: r.bottom, stage: sr ? sr.top : null, stageBottom: sr ? sr.bottom : null, vh: innerHeight,
            zoomIn: !!zr && zr.right <= r.right + 1 && zr.left >= r.left }; }""")
        check(abs(box['w'] / box['h'] - 4 / 3) < 0.03, f'Video im eigenen Format 4:3 ({box["w"]:.0f}×{box["h"]:.0f}) – keine Balken links und rechts')
        check(box['bottom'] <= box['vh'] and box['stageBottom'] is not None and box['stageBottom'] <= box['vh'], f'Frage, Video und Buzzer auf dem Bildschirm (Video bis {box["bottom"]:.0f}, Buzzer bis {box["stageBottom"]:.0f} von {box["vh"]})')
        check(box['zoomIn'], 'Vergrößern-Knopf sitzt am Video')
        await lisa.page.screenshot(path=f'{SHOTS}/video-lisa.png')
        await mia.page.screenshot(path=f'{SHOTS}/video-mia.png')

        print('\n== Kamera aus ==')
        await lisa.page.locator('.topbar .cam-btn').click()
        await lisa.wait('Kamera aus')
        await mia.page.wait_for_function(f"() => !document.querySelector('[data-cam=\"{lisa.uid}\"]')", timeout=8000)
        check(True, 'Lisa aus: Mia sieht wieder die normale Zeile')
        rtc = server()['data'].get('rtc', {})
        room = next(iter(rtc.values()), {})
        check(set((room.get('cams') or {}).keys()) == {shy.uid}, 'Lisas Eintrag ist weg')

        for pl in (shy, lisa, mia):
            check(not pl.errors, f'{pl.name}: keine Fehler {pl.errors[:2]}')
        await browser.close()
    print(f'\n{checks} Prüfungen, {len(problems)} Probleme')
    for pr in problems:
        print('  -', pr)


import os
os.makedirs(SHOTS, exist_ok=True)
asyncio.run(main())
# Exit-Code 1, wenn eine Prüfung gescheitert ist (run-e2e.sh wertet das aus)
sys.exit(1 if problems else 0)

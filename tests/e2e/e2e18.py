# Musik & Töne: Musik je Spielmoment, weich überblenden, leiser bei Fragen, Countdown bei Timer,
# Weiterspielen an derselben Stelle, Pause bei Frage-Medien, Einstellungen, Probehören, Effekt-Varianten.
import asyncio, json, os, sys, urllib.request
import numpy as np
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


class Player:
    def __init__(self, name, browser, w=1440):
        self.name, self.browser, self.errors, self.w = name, browser, [], w

    async def open(self):
        self.ctx = await self.browser.new_context(viewport={'width': self.w, 'height': 900}, service_workers='block', locale='de-DE')
        self.page = await self.ctx.new_page()
        self.page.on('pageerror', lambda e: self.errors.append(str(e)))
        self.page.on('console', lambda m: m.type == 'error' and 'ERR_' not in m.text and 'PERMISSION' not in m.text and self.errors.append(m.text))
        await self.page.goto(URL)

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

    async def ms(self):
        return await self.page.evaluate("() => import('/app/core/music.js').then((m) => m.musicState())")

    async def until(self, cond_js, timeout=8000, label=''):
        await self.page.evaluate("() => import('/app/core/music.js').then((m) => { window.__M = m; })")
        try:
            await self.page.wait_for_function("(c) => { const s = window.__M.musicState(); return eval(c); }", arg=cond_js, timeout=timeout, polling=100)
            return True
        except Exception:
            s = await self.ms()
            print('\n'.join('      ' + x for x in s['log'][-12:]))
            print(f'    ({self.name}: {label or cond_js} – Stand: slot={s["slot"]} id={s["id"]} playing={s["playing"]} gain={s["gain"]:.2f} want={s["want"]} duck={s["duck"]} preview={s["preview"]})')
            return False


RAW = {
    'title': 'Musik-Test',
    'boards': [{'title': 'Eins', 'categories': [
        {'name': 'Erklärt', 'intro': 'So geht diese Kategorie.', 'questions': [
            {'value': 100, 'question': 'Hauptstadt von Frankreich?', 'answer': 'Paris', 'mode': 'buzzer'},
            {'value': 200, 'question': 'Größter Planet?', 'answer': 'Jupiter', 'mode': 'all'},
        ]},
        {'name': 'Normal', 'questions': [
            {'value': 100, 'question': 'Pikachu-Nummer?', 'answer': '25', 'mode': 'all'},
        ]},
    ]}],
}
IMPORT = """async (raw) => {
  const L = await import('/app/games/quiz/library.js');
  const { quiz, errors } = L.validateQuiz(raw);
  L.saveQuiz(quiz);
  return { id: quiz.id, errors };
}"""

RENDER_FX = """async () => {
  const U = await import('/app/core/ui.js');
  await Promise.all(Object.keys(U.SAMPLES).map((n) => U.loadSample(n)));
  const out = {};
  for (const [kind, set] of Object.entries(U.FX)) {
    for (const v of ['now', 'A', 'B', 'C'].filter((x) => set[x])) {
      const off = new OfflineAudioContext(2, 44100 * 4, 44100);
      const g = off.createGain();
      g.connect(off.destination);
      set[v](U.fxSynth({ ctx: off, fx: g }));
      const buf = await off.startRendering();
      out[kind + ':' + v] = Array.from(buf.getChannelData(0));
      out[kind + ':' + v + ':R'] = Array.from(buf.getChannelData(1));
    }
  }
  return out;
}"""


async def sync_check(label):
    a, b = await PLAYERS[0].ms(), await PLAYERS[1].ms()
    same = a['id'] == b['id'] and a['key'] == b['key'] and a['key'] is not None
    check(same and abs(a['t'] - b['t']) < 1.0, f'{label}: bei Shy und Lisa dasselbe Stück an derselben Stelle ({a["id"]} {a["t"]:.1f} s / {b["id"]} {b["t"]:.1f} s)')


PLAYERS = []


async def main():
    urllib.request.urlopen(BASE + '/__reset').read()
    async with async_playwright() as p:
        browser = await p.chromium.launch(**common.CHROME, args=['--autoplay-policy=no-user-gesture-required'])
        shy, lisa = Player('Shy', browser, 1440), Player('Lisa', browser, 1280)
        PLAYERS[:] = [shy, lisa]
        await shy.open(); await shy.wait('Gruppe einrichten')
        await shy.page.fill('input[name=code]', CODE); await shy.page.fill('input[name=name]', 'Shy'); await shy.page.click('button[type=submit]')
        await shy.wait('Was spielen wir?')
        await lisa.open(); await lisa.wait('Gruppe beitreten')
        await lisa.page.fill('input[name=code]', CODE); await lisa.page.fill('input[name=name]', 'Lisa'); await lisa.page.click('button[type=submit]')
        await lisa.wait('Was spielen wir?')

        print('\n== Startseite: keine Musik ==')
        s = await lisa.ms()
        check(s['want'] is None and not s['playing'], 'Auf der Startseite läuft keine Musik')

        print('\n== Lobby ==')
        res = await shy.page.evaluate(IMPORT, RAW)
        await shy.page.get_by_role('button', name='Quiz hosten').first.click()
        await shy.wait('Musik-Test')
        await shy.act('quiz:host', id=res['id'])
        await shy.wait('Dein Raum ist offen')
        await lisa.wait('Musik-Test'); await lisa.page.locator('[data-action="join-room"]').first.click()
        await lisa.wait('Warte, bis das Spiel startet.')
        ok = await lisa.until("s.slot === 'lobby' && s.playing && s.t > 0.3", label='Lobby-Musik')
        s = await lisa.ms()
        check(ok and s['id'] in ('and-so-it-goes', 'as-i-figure', 'off-to-osaka', 'two-hour-delay', 'winter-blues'), f'Lisa: Lobby-Musik läuft ({s["id"]})')
        await lisa.page.wait_for_timeout(1700)
        s = await lisa.ms()
        check(abs(s['gain'] - 1.0) < 0.05, f'Lobby: nach dem Einblenden volle Stufe ({s["gain"]:.2f})')
        ok = await shy.until("s.slot === 'lobby' && s.playing && s.t > 0.3", label='Host Lobby')
        check(ok, 'Auch beim Host läuft Lobby-Musik')
        await sync_check('Lobby')

        print('\n== Leiste oben: Host überspringt für alle ==')
        TITLES = {'and-so-it-goes': 'And So It Goes', 'as-i-figure': 'As I Figure', 'off-to-osaka': 'Off to Osaka', 'two-hour-delay': '2 Hour Delay', 'winter-blues': 'Winter Blues'}
        TOAST = "() => (document.getElementById('toast') || {}).textContent || ''"
        s = await lisa.ms()
        npbar = lisa.page.locator('.topbar [data-np]')
        shybar = shy.page.locator('.topbar [data-np]')
        await lisa.page.wait_for_function("t => { const e = document.querySelector('.topbar [data-np] .np-title'); return e && e.textContent === t; }", arg=TITLES[s['id']], timeout=5000)
        check(await npbar.is_visible() and await npbar.locator('.np-skip').count() == 1, f'Leiste zeigt „{TITLES[s["id"]]}“ mit Überspringen')
        check('np-playing' in (await npbar.get_attribute('class')), 'Leiste zeigt: läuft')
        check('nur für dich' in (await npbar.locator('.np-skip').get_attribute('aria-label')), 'Lisa: Überspringen gilt nur für sie')
        check('für alle' in (await shybar.locator('.np-skip').get_attribute('aria-label')), 'Host: Überspringen gilt für alle')
        sm = await shy.ms()
        check(sm['lead'] and not s['lead'], 'Host leitet den Raum, Lisa nicht')
        await lisa.page.screenshot(path=f'{SHOTS}/leiste.png', clip={'x': 700, 'y': 0, 'width': 580, 'height': 70})
        before = s['key']
        await shybar.locator('.np-skip').click()
        ok = await lisa.until(f"s.key && s.key !== '{before}' && s.playing", timeout=6000, label='Lisa nach Überspringen')
        ok2 = await shy.until(f"s.key && s.key !== '{before}' && s.playing", timeout=6000, label='Shy nach Überspringen')
        check(ok and ok2, 'Host überspringt: bei beiden läuft das nächste Stück')
        await lisa.page.wait_for_timeout(1200)
        await sync_check('Nach dem Überspringen für alle')
        a = await lisa.ms()
        check(a['t'] < 4, f'Das nächste Stück fängt vorn an ({a["t"]:.1f} s)')
        toast = await lisa.page.evaluate(TOAST)
        check('Shy hat' in toast and 'für alle übersprungen' in toast and TITLES[s['id']] in toast, f'Lisa sieht, wer für alle übersprungen hat ({toast})')
        own = await shy.page.evaluate(TOAST)
        check('übersprungen' not in own, 'Shy bekommt keine Meldung über das eigene Überspringen')
        srv = server()['data']['rooms']
        rec = next((r.get('music', {}).get('skips', {}).get('lobby') for r in srv.values() if r.get('game') == 'quiz'), None)
        shy_uid = next(uid for uid, m in server()['data']['members'].items() if m.get('name') == 'Shy')
        check(rec and len(rec) == 1 and list(rec.values())[0]['by'] == shy_uid, 'Gespeichert, wer für alle übersprungen hat')

        print('\n== Lisa überspringt nur für sich ==')
        a, b = await lisa.ms(), await shy.ms()
        await npbar.locator('.np-skip').click()
        ok = await lisa.until(f"s.key && s.key !== '{a['key']}' && s.playing && s.solo", timeout=6000, label='Lisa für sich weiter')
        check(ok, 'Lisa hört das nächste Stück')
        await lisa.page.wait_for_timeout(1500)
        b2 = await shy.ms()
        check(b2['key'] == b['key'] and b2['playing'], f'Shy hört weiter das alte Stück ({b2["id"]})')
        rec = next((r.get('music', {}).get('skips', {}).get('lobby') for r in server()['data']['rooms'].values() if r.get('game') == 'quiz'), None)
        check(rec and len(rec) == 1, 'Nichts für alle gespeichert')
        check('Shy hat' not in (await shy.page.evaluate(TOAST)) and 'übersprungen' not in (await shy.page.evaluate(TOAST)), 'Shy bekommt keine Meldung')
        cls = await npbar.get_attribute('class')
        check('np-solo' in cls and await npbar.locator('.np-badge').count() == 1, 'Leiste zeigt „für dich“')
        await npbar.locator('.np-main').click()
        panel = lisa.page.locator('.np-panel')
        await panel.wait_for(timeout=3000)
        check(await panel.locator('[data-np-act="rejoin"]').is_visible(), 'Fenster: „Wieder mit allen hören“')
        check(not await panel.locator('[data-np-act="regroup"]').is_visible(), 'Lisa kann niemanden zurückholen')
        check('Für mich überspringen' in (await panel.locator('[data-np-act="skip"]').inner_text()), 'Knopf heißt „Für mich überspringen“')
        await lisa.page.wait_for_timeout(400)
        await lisa.page.screenshot(path=f'{SHOTS}/leiste-solo.png', clip={'x': 480, 'y': 0, 'width': 520, 'height': 560})
        await panel.locator('[data-np-act="rejoin"]').click()
        ok = await lisa.until("!s.solo && s.playing", timeout=5000, label='wieder mit allen')
        await lisa.page.wait_for_timeout(1700)
        check(ok, 'Lisa hört wieder mit allen')
        await sync_check('Wieder mit allen')
        check(not await panel.locator('[data-np-act="rejoin"]').is_visible(), '„Wieder mit allen hören“ verschwindet')

        print('\n== Lisa pausiert für sich, der Host holt alle zurück ==')
        await panel.locator('[data-np-act="pause"]').click()
        ok = await lisa.until("s.myPause && !s.playing", timeout=4000, label='Lisa Pause')
        a = await lisa.ms()
        check(ok, 'Lisa: Pause für sich')
        check('Weiter' in (await panel.locator('[data-np-act="pause"]').inner_text()), 'Knopf wird zu „Weiter“')
        b = await shy.ms()
        check(b['playing'], 'Shy hört weiter')
        await lisa.page.wait_for_timeout(2500)
        await panel.locator('[data-np-act="pause"]').click()
        ok = await lisa.until("!s.myPause && s.playing && s.gain > 0.3", timeout=5000, label='Lisa weiter')
        a2, b2 = await lisa.ms(), await shy.ms()
        check(ok and a2['solo'], 'Lisa hört an ihrer Stelle weiter (für sich)')
        check(a2['key'] == b2['key'] and 1.5 < b2['t'] - a2['t'] < 5, f'Lisa liegt so weit zurück, wie sie pausiert hat ({b2["t"] - a2["t"]:.1f} s)')
        await lisa.page.keyboard.press('Escape')
        await shybar.locator('.np-main').click()
        spanel = shy.page.locator('.np-panel')
        await spanel.wait_for(timeout=3000)
        check(await spanel.locator('[data-np-act="regroup"]').is_visible(), 'Host: „Alle zurückholen“')
        check(not await spanel.locator('[data-np-act="rejoin"]').is_visible(), 'Host hört immer mit allen')
        check('Für alle überspringen' in (await spanel.locator('[data-np-act="skip"]').inner_text()), 'Host: „Für alle überspringen“')
        await shy.page.wait_for_timeout(300)
        await shy.page.screenshot(path=f'{SHOTS}/leiste-host.png', clip={'x': 640, 'y': 0, 'width': 520, 'height': 560})
        await spanel.locator('[data-np-act="regroup"]').click()
        ok = await lisa.until("!s.solo && !s.myPause && s.playing", timeout=5000, label='zurückgeholt')
        check(ok, 'Lisa ist zurückgeholt')
        await lisa.page.wait_for_timeout(1800)
        await sync_check('Nach „Alle zurückholen“')
        toast = await lisa.page.evaluate(TOAST)
        check('wieder mit allen' in toast, f'Lisa bekommt Bescheid ({toast})')

        print('\n== Host hält für alle an ==')
        b = await shy.ms()
        await spanel.locator('[data-np-act="pause"]').click()
        ok = await shy.until("s.held && !s.playing", timeout=5000, label='Shy angehalten')
        ok2 = await lisa.until("s.held && !s.playing", timeout=5000, label='Lisa angehalten')
        check(ok and ok2, 'Pause für alle: bei beiden still')
        toast = await lisa.page.evaluate(TOAST)
        check('Shy hat die Musik für alle pausiert' in toast, f'Lisa sieht, wer angehalten hat ({toast})')
        check('Für alle weiter' in (await spanel.locator('[data-np-act="pause"]').inner_text()), 'Host-Knopf wird zu „Für alle weiter“')
        await npbar.locator('.np-main').click()
        await panel.wait_for(timeout=3000)
        check(not await panel.locator('[data-np-act="pause"]').is_visible() and not await panel.locator('[data-np-act="skip"]').is_visible(), 'Lisa: kein Pause-/Weiter- oder Überspringen-Knopf, solange die Leitung angehalten hat')
        check('np-held' in (await npbar.get_attribute('class')), 'Leiste zeigt: angehalten')
        await lisa.page.keyboard.press('Escape')
        await shy.page.wait_for_timeout(2500)
        await spanel.locator('[data-np-act="pause"]').click()
        ok = await shy.until("!s.held && s.playing", timeout=6000, label='Shy weiter')
        ok2 = await lisa.until("!s.held && s.playing", timeout=6000, label='Lisa weiter')
        check(ok and ok2, 'Für alle weiter: bei beiden läuft es wieder')
        await lisa.page.wait_for_timeout(1700)
        await sync_check('Nach der Pause für alle')
        a = await lisa.ms()
        check(a['key'] == b['key'] and a['t'] - b['t'] < 3.5, f'Weiter an der Stelle, wo angehalten wurde ({b["t"]:.1f} → {a["t"]:.1f} s)')
        check('läuft wieder' in (await lisa.page.evaluate(TOAST)), 'Lisa bekommt Bescheid, dass es weitergeht')
        await shy.page.keyboard.press('Escape')

        print('\n== Leiste aufklappen ==')
        await npbar.locator('.np-main').click()
        panel = lisa.page.locator('.np-panel')
        await panel.wait_for(timeout=3000)
        txt = await panel.inner_text()
        a = await lisa.ms()
        check(TITLES[a['id']] in txt and 'Lobby' in txt and 'Als Nächstes:' in txt, 'Fenster zeigt Stück, Moment und was als Nächstes kommt')
        check('50 %' in txt, 'Lautstärke steht bei 50 %')
        await lisa.page.wait_for_timeout(600)
        await lisa.page.screenshot(path=f'{SHOTS}/leiste-offen.png', clip={'x': 480, 'y': 0, 'width': 520, 'height': 460})
        await panel.locator('[data-np-act="mute"]').click()
        ok = await lisa.until("!s.slot", timeout=4000, label='für mich aus')
        s_shy = await shy.ms()
        check(ok and s_shy['playing'], 'Für mich aus: nur bei Lisa still, Shy hört weiter')
        await lisa.page.wait_for_function("() => { const e = document.querySelector('.topbar [data-np] .np-title'); return e && e.textContent === 'Musik aus'; }", timeout=3000)
        check(await npbar.locator('.np-skip').count() == 0, 'Aus: Leiste zeigt „Musik aus“, ohne Überspringen')
        await panel.locator('[data-np-act="mute"]').click()
        ok = await lisa.until("s.slot === 'lobby' && s.playing", timeout=5000, label='wieder an')
        check(ok, 'Wieder an: Musik läuft')
        await lisa.page.keyboard.press('Escape')
        check(await lisa.page.locator('.np-panel').count() == 0, 'Esc schließt das Fenster')
        await lisa.page.wait_for_timeout(1500)
        await sync_check('Nach Aus/An in der Lobby')
        if os.environ.get('DBG'):
            for pl in (shy, lisa):
                s_ = await pl.ms()
                print('   ', pl.name, s_['id'], s_['key'], round(s_['shared'] or 0, 1))
                print('\n'.join('      ' + x for x in s_['log'][-14:]))
            room_ = next(r for r in server()['data']['rooms'].values() if r.get('game') == 'quiz')
            print('    music', room_.get('music'), 'mus', room_.get('st', {}).get('mus'))

        print('\n== Board ==')
        lobby_id = (await lisa.ms())['id']
        await shy.act('quiz:start')
        await lisa.wait('Erklärt')
        ok = await lisa.until("s.slot === 'board' && s.id === 'quiz-music' && s.playing", label='Board')
        check(ok, 'Board: „Quiz Music“ läuft')
        await lisa.page.wait_for_function("() => { const e = document.querySelector('.topbar [data-np] .np-title'); return e && e.textContent === 'Quiz Music'; }", timeout=4000)
        check(await lisa.page.locator('.topbar [data-np] .np-skip').count() == 0, 'Board hat nur ein Stück: kein Überspringen')
        s = await lisa.ms()
        check('lobby' in s['pos'] and s['pos']['lobby']['id'] == lobby_id, 'Lobby merkt sich, wo ihr Stück stand')
        await lisa.page.wait_for_timeout(3000)

        print('\n== Kategorie-Erklärung ==')
        await shy.act('quiz:host-pick', b='0', c='0', r='0')
        ok = await lisa.until("s.slot === 'category' && s.playing", label='Kategorie')
        s = await lisa.ms()
        check(ok and s['id'] in ('happy-party', 'happy-beat'), f'Kategorie-Erklärung: eigene Musik ({s["id"]})')

        board_mem = s['pos'].get('board')
        check(board_mem and board_mem['id'] == 'quiz-music' and board_mem['t'] > 2.5, f'Board-Stück gemerkt bei {board_mem and round(board_mem["t"], 1)} s')

        print('\n== Frage (leiser) ==')
        await shy.act('quiz:intro-go')
        ok = await lisa.until("s.slot === 'question' && s.playing", timeout=12000, label='Frage')
        s = await lisa.ms()
        check(ok and s['id'] in ('private-eye', 'thinking-time'), f'Frage: eigene Musik ({s["id"]})')
        after = s['log'][max(i for i, x in enumerate(s['log']) if 'start category' in x):]
        check(not any('start board' in x for x in after), f'Kein kurzes Board-Zwischenspiel zwischen Erklärung und Frage {after}')
        await lisa.page.wait_for_timeout(1800)
        s = await lisa.ms()
        check(abs(s['gain'] - 0.5) < 0.05, f'Frage läuft halb so laut ({s["gain"]:.2f})')
        await lisa.page.screenshot(path=f'{SHOTS}/frage.png')

        print('\n== Zurück zum Board: geht dort weiter ==')
        await shy.page.wait_for_selector('[data-action="quiz:skip"], [data-action="quiz:quick"]', timeout=8000)
        if await shy.page.locator('[data-action="quiz:skip"]').count():
            await shy.act('quiz:skip')
            if await shy.page.locator('.overlay [data-sa="ok"]').count():
                await shy.page.locator('.overlay [data-sa="ok"]').click()
        await shy.wait('Zurück zum Board')
        ok = await lisa.until("s.slot === 'board' && s.playing", label='Board nach Frage')
        s = await lisa.ms()
        check(ok and s['id'] == 'quiz-music' and s['t'] >= board_mem['t'] - 1.0, f'Board-Stück macht weiter bei {s["t"]:.1f} s (gemerkt: {board_mem["t"]:.1f} s)')
        await lisa.page.wait_for_timeout(1500)
        await sync_check('Board nach der Frage')
        await shy.act('quiz:back')
        await lisa.page.wait_for_timeout(500)

        print('\n== Frage mit Timer → Countdown ==')
        await shy.act('quiz:host-pick', b='0', c='1', r='0')
        await shy.page.wait_for_selector('[data-action="quiz:timer"][data-op="set"]', timeout=12000)
        ok = await lisa.until("s.slot === 'question'", label='Frage vor Timer')
        check(ok, 'Ohne Timer: Frage-Musik')
        await shy.act('quiz:timer', op='set', s='30')
        ok = await lisa.until("s.slot === 'countdown' && s.playing", label='Countdown')
        s = await lisa.ms()
        check(ok and s['id'] in ('quiz-countdown', 'question-thinking-time'), f'Timer läuft: Countdown-Musik ({s["id"]})')
        await shy.act('quiz:timer', op='stop')
        ok = await lisa.until("s.slot === 'question'", label='Timer aus')
        check(ok, 'Timer aus: zurück zur Frage-Musik')

        print('\n== Video/Ton läuft → Musik macht Pause ==')
        await lisa.page.evaluate("""() => { const a = document.createElement('audio'); a.id = 'fake-media'; a.src = 'music/happy-beat.mp3'; document.querySelector('#app main').appendChild(a); return a.play(); }""")
        ok = await lisa.until("s.duck && !s.slot", timeout=4000, label='Pause bei Medien')
        check(ok, 'Spielt ein Ton der Seite, macht die Musik Pause')
        await lisa.page.evaluate("() => { const a = document.getElementById('fake-media'); a.pause(); a.remove(); }")
        ok = await lisa.until("!s.duck && s.slot === 'question' && s.playing", timeout=4000, label='weiter nach Medien')
        check(ok, 'Danach geht die Musik weiter')

        print('\n== Einstellungen ==')
        await lisa.page.locator('[data-action="menu"]').first.click()
        await lisa.page.locator('.overlay [data-sa="sound"]').click()
        await lisa.wait('Musik & Töne')
        await lisa.page.wait_for_timeout(400)
        await lisa.page.screenshot(path=f'{SHOTS}/einstellungen.png')
        sw = lisa.page.locator('.overlay [data-sa="pref"][data-key="music"]')
        check(await sw.get_attribute('aria-checked') == 'true', 'Musik ist an')
        await sw.click()
        ok = await lisa.until("!s.slot", label='Musik aus')
        check(ok and await sw.get_attribute('aria-checked') == 'false', 'Musik aus: hört auf')
        await sw.click()
        await lisa.page.wait_for_timeout(2500)
        ok = await lisa.until("s.slot === 'question' && s.playing", label='Musik wieder an')
        check(ok, 'Musik an: läuft wieder')
        await lisa.page.wait_for_timeout(1500)
        await sync_check('nach Aus/An – steigt an der gemeinsamen Stelle ein')
        check('50 %' in await lisa.page.locator('.overlay [data-out="musicLevel"]').inner_text() and '50 %' in await lisa.page.locator('.overlay [data-out="sfxLevel"]').inner_text(), 'Beide Regler starten bei 50 %')
        rng = lisa.page.locator('.overlay input[data-pref="musicLevel"]')
        await rng.fill('25')
        await lisa.page.wait_for_timeout(200)
        stored = await lisa.page.evaluate("() => import('/app/core/ui.js').then((U) => [U.soundPref('musicLevel'), U.soundPref('soft'), U.soundPref('sfxLevel')])")
        check(stored[0] == 25 and stored[1] is True and stored[2] == 50, f'Lautstärke gespeichert, Höhen-Dämpfer an, Effekte 50 % ({stored})')
        check('25 %' in await lisa.page.locator('.overlay [data-out="musicLevel"]').inner_text(), 'Anzeige zeigt 25 %')
        bus = await lisa.page.evaluate("() => import('/app/core/ui.js').then((U) => { const b = U.audioBus(); return [b.music.gain.value, b.soft.gain.value]; })")
        check(abs(bus[0] - 0.173 * 10 ** (-25 * 0.3 / 20)) < 0.005 and bus[1] < -7, f'Musik-Ausgang leiser, Höhen gedämpft ({bus[0]:.3f}, {bus[1]:.1f} dB)')
        shy_bus = await shy.page.evaluate("() => import('/app/core/ui.js').then((U) => U.audioBus().music.gain.value)")
        check(abs(shy_bus - 0.173) < 0.005, f'Lautstärke ist nicht geteilt: Shy bleibt bei 50 % ({shy_bus:.3f})')
        s_shy = await shy.ms()
        check(s_shy['slot'] == 'question' and s_shy['playing'], 'Lisas Aus/An ändert bei Shy nichts')
        await lisa.page.locator('.overlay [data-sa="pref"][data-key="soft"]').click()
        await lisa.page.wait_for_timeout(400)
        bus = await lisa.page.evaluate("() => import('/app/core/ui.js').then((U) => U.audioBus().soft.gain.value)")
        check(abs(bus) < 0.5, f'Höhen-Dämpfer aus ({bus:.1f} dB)')
        await lisa.page.locator('.overlay [data-sa="pref"][data-key="soft"]').click()

        print('\n== Anhören ==')
        await lisa.page.locator('.overlay [data-sa="listen"]').click()
        await lisa.wait('Musik und Effekte anhören')
        check(await lisa.page.locator('.overlay .track-row').count() == 15, '15 Stücke zum Anhören')
        check(await lisa.page.locator('.overlay .fx-row').count() == 7 and await lisa.page.locator('.overlay [data-sa="fx"]').count() == 7, 'Sieben Effekt-Momente, je ein Ton zum Anhören')
        ltxt = await lisa.page.locator('.overlay').inner_text()
        check('Effekte von' in ltxt and 'lesiakower' in ltxt and 'alexis_gaming_cam' in ltxt and 'freesound_community' in ltxt, 'Angaben zu den Effekten stehen da')
        body = await lisa.page.locator('.overlay').inner_text()
        check('Kevin MacLeod (incompetech.com)' in body and 'Blue Dot Sessions' in body and 'Pixabay' in body, 'Pflichtangaben zur Musik stehen da')
        await lisa.page.locator('.overlay [data-sa="pv"][data-id="sci-fi-trailer"]').click()
        ok = await lisa.until("s.preview === 'sci-fi-trailer' && !s.slot", label='Probehören')
        check(ok, 'Probehören: Spielmusik pausiert')
        await lisa.page.wait_for_timeout(600)
        check(await lisa.page.locator('.overlay .track-row.on').count() == 1, 'Laufendes Stück ist markiert')
        await lisa.page.screenshot(path=f'{SHOTS}/anhoeren.png')
        await lisa.page.locator('.overlay .fx-list').scroll_into_view_if_needed()
        await lisa.page.screenshot(path=f'{SHOTS}/anhoeren-effekte.png')
        await lisa.page.set_viewport_size({'width': 390, 'height': 844})
        await lisa.page.wait_for_timeout(300)
        await lisa.page.locator('.overlay .track-list').first.scroll_into_view_if_needed()
        await lisa.page.screenshot(path=f'{SHOTS}/anhoeren-handy.png')
        await lisa.page.set_viewport_size({'width': 1280, 'height': 900})
        await lisa.page.evaluate('() => { window.__fxStarts = 0; const s0 = AudioBufferSourceNode.prototype.start; AudioBufferSourceNode.prototype.start = function (...a) { window.__fxStarts++; return s0.apply(this, a); }; }')
        for k in ('open', 'buzz', 'joker', 'jround'):
            await lisa.page.locator(f'.overlay [data-sa="fx"][data-k="{k}"]').click()
            await lisa.page.wait_for_timeout(150)
        check(await lisa.page.evaluate('() => window.__fxStarts') == 4, 'Effekt-Knöpfe spielen die Aufnahmen ab')
        await lisa.page.keyboard.press('Escape')
        ok = await lisa.until("!s.preview && s.slot === 'question' && s.playing", label='nach dem Anhören')
        check(ok, 'Fenster zu: Probehören endet, Spielmusik läuft weiter')

        print('\n== Effekte: nicht übersteuert, wenig grelle Höhen ==')
        data = await lisa.page.evaluate(RENDER_FX)
        for k, arr in data.items():
            if k.endswith(':R'):
                continue
            x = (np.array(arr) + np.array(data[k + ':R'])) / 2
            peak = float(np.max(np.abs(x)))
            spec = np.abs(np.fft.rfft(x)) ** 2
            f = np.fft.rfftfreq(len(x), 1 / 44100)
            hi = float(spec[f > 4000].sum() / max(spec.sum(), 1e-12))
            new = not k.endswith(':now')
            cen = float((f * spec).sum() / max(spec.sum(), 1e-12))
            env = np.abs(x)
            dur = float(np.nonzero(env > peak * 0.01)[0][-1] / 44100) if peak > 0 else 0
            print(f'    {k:12s} Spitze {peak:.2f}  über 4 kHz {hi * 100:4.1f} %  Schwerpunkt {cen:5.0f} Hz  Länge {dur:.2f} s')
            check(0.02 < peak < 0.9, f'{k}: hörbar und nicht übersteuert ({peak:.2f})')
            if new:
                check(hi < 0.08, f'{k}: kaum grelle Höhen ({hi * 100:.1f} %)')

        print('\n== Ende → Lobby-Musik ==')
        await shy.page.locator('[data-action="quiz:skip"]').first.click()
        if await shy.page.locator('.overlay [data-sa="ok"]').count():
            await shy.page.locator('.overlay [data-sa="ok"]').click()
        await shy.wait('Zurück zum Board')
        await shy.act('quiz:back')

        for pl in (shy, lisa):
            check(not pl.errors, f'{pl.name}: keine Fehler {pl.errors[:3]}')
        await browser.close()
    print(f'\n{checks} Prüfungen, {len(problems)} Probleme')
    for pr in problems:
        print('  - ' + pr)


asyncio.run(main())
# Exit-Code 1, wenn eine Prüfung gescheitert ist (run-e2e.sh wertet das aus)
sys.exit(1 if problems else 0)

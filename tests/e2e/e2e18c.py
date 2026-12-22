# Wer bin ich: Lobby-Musik bei allen gleich; der Admin überspringt / hält an für alle, andere nur für sich –
# und der Raum bleibt danach voll nutzbar (Wer bin ich schreibt den ganzen Raum auf einmal).
import asyncio, json, sys, urllib.request
from playwright.async_api import async_playwright

import common

BASE = common.BASE
URL = BASE + '/app/?dev'
CODE = 'Pizza-Drache-Wolke-42'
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
    def __init__(self, name, browser):
        self.name, self.browser, self.errors = name, browser, []

    async def open(self, setup=False):
        self.ctx = await self.browser.new_context(viewport={'width': 1280, 'height': 860}, service_workers='block', locale='de-DE')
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

    async def ms(self):
        return await self.page.evaluate("() => import('/app/core/music.js').then((m) => m.musicState())")

    async def until(self, cond_js, timeout=8000):
        await self.page.evaluate("() => import('/app/core/music.js').then((m) => { window.__M = m; })")
        try:
            await self.page.wait_for_function("(c) => { const s = window.__M.musicState(); return eval(c); }", arg=cond_js, timeout=timeout, polling=100)
            return True
        except Exception:
            return False


async def main():
    urllib.request.urlopen(BASE + '/__reset').read()
    async with async_playwright() as p:
        browser = await p.chromium.launch(**common.CHROME, args=['--autoplay-policy=no-user-gesture-required'])
        shy, lisa, tom = Player('Shy', browser), Player('Lisa', browser), Player('Tom', browser)
        await shy.open(setup=True)
        await lisa.open()
        await tom.open()
        await shy.page.locator('[data-action="open-room"][data-game="werbinich"]').click()
        await shy.wait('Du bist Admin')
        await lisa.wait('Lobby von Shy')
        await lisa.page.locator('[data-action="join-room"]').first.click()
        await lisa.wait('Warte, bis die Runde startet.')
        ok = await lisa.until("s.slot === 'lobby' && s.playing && s.t > 0.3") and await shy.until("s.slot === 'lobby' && s.playing && s.t > 0.3")
        check(ok, 'Lobby-Musik läuft bei Shy und Lisa')
        await lisa.page.wait_for_timeout(1000)
        a, b = await shy.ms(), await lisa.ms()
        check(a['key'] == b['key'] and a['id'] == b['id'] and abs(a['t'] - b['t']) < 1, f'Dasselbe Stück an derselben Stelle ({a["id"]} {a["t"]:.1f} / {b["id"]} {b["t"]:.1f})')
        TOAST = "() => (document.getElementById('toast') || {}).textContent || ''"
        before = b['key']
        await shy.page.locator('.topbar [data-np] .np-skip').click()
        ok = await lisa.until(f"s.key && s.key !== '{before}' && s.playing") and await shy.until(f"s.key && s.key !== '{before}' && s.playing")
        check(ok, 'Admin überspringt: beide hören das nächste Stück')
        toast = await lisa.page.evaluate(TOAST)
        check('Shy hat' in toast and 'für alle' in toast, f'Lisa sieht, dass Shy für alle übersprungen hat ({toast})')
        # Lisa (kein Admin) überspringt nur für sich
        a = await shy.ms()
        await lisa.page.locator('.topbar [data-np] .np-skip').click()
        ok = await lisa.until(f"s.key && s.key !== '{a['key']}' && s.playing && s.solo")
        await lisa.page.wait_for_timeout(800)
        a2 = await shy.ms()
        check(ok and a2['key'] == a['key'], 'Lisa überspringt nur für sich, Shy hört weiter')
        # Admin hält für alle an – dann schreibt Wer bin ich den ganzen Raum (Tom tritt bei)
        await shy.page.locator('.topbar [data-np] .np-main').click()
        await shy.page.locator('.np-panel [data-np-act="pause"]').click()
        ok = await shy.until("s.held && !s.playing") and await lisa.until("s.held && !s.playing")
        check(ok, 'Admin hält an: bei Shy und Lisa (auch wenn sie für sich hört) still')
        await tom.wait('Lobby von Shy')
        await tom.page.locator('[data-action="join-room"]').first.click()
        check(await tom.wait('Warte, bis die Runde startet.'), 'Tom kann danach beitreten (Raum wird als Ganzes geschrieben)')
        check(await shy.wait('Dabei (3)'), 'Shy sieht alle drei')
        room = next(r for r in server()['data']['rooms'].values() if r.get('game') == 'werbinich')
        mu = room.get('music', {})
        check(len(mu.get('skips', {}).get('lobby', {})) == 1, 'Nur das Überspringen des Admins ist gespeichert')
        check(mu.get('pause', {}).get('by') and 'at' in mu.get('pause', {}), 'Pause bleibt gespeichert')
        ok = await tom.until("s.held && !s.playing", timeout=4000)
        check(ok, 'Tom kommt in die Pause und hört nichts')
        await shy.page.wait_for_timeout(1500)
        await shy.page.locator('.np-panel [data-np-act="pause"]').click()
        ok = await shy.until("!s.held && s.playing") and await tom.until("s.slot === 'lobby' && s.playing && s.t > 0.3")
        await tom.page.wait_for_timeout(1500)
        a, c = await shy.ms(), await tom.ms()
        check(ok and a['key'] == c['key'] and abs(a['t'] - c['t']) < 1, f'Weiter für alle: Tom hört an derselben Stelle ({c["id"]} {c["t"]:.1f} / {a["t"]:.1f})')
        room = next(r for r in server()['data']['rooms'].values() if r.get('game') == 'werbinich')
        check('pause' not in room.get('music', {}) and room['music'].get('hold', 0) >= 1.5, f'Pausenzeit gespeichert ({room["music"].get("hold")} s)')
        b = await lisa.ms()
        check(b['solo'] and b['playing'], 'Lisa hört weiter für sich')
        await shy.page.locator('.np-panel [data-np-act="regroup"]').click()
        ok = await lisa.until("!s.solo && s.playing")
        await lisa.page.wait_for_timeout(1800)
        a, b = await shy.ms(), await lisa.ms()
        check(ok and a['key'] == b['key'] and abs(a['t'] - b['t']) < 1, f'„Alle zurückholen“: Lisa hört wieder mit allen ({b["id"]} {b["t"]:.1f} / {a["t"]:.1f})')
        for pl in (shy, lisa, tom):
            check(not pl.errors, f'{pl.name}: keine Fehler {pl.errors[:2]}')
        await browser.close()
    print(f'\n{checks} Prüfungen, {len(problems)} Probleme')


asyncio.run(main())
# Exit-Code 1, wenn eine Prüfung gescheitert ist (run-e2e.sh wertet das aus)
sys.exit(1 if problems else 0)

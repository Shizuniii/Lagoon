# Zwei Fenster mit derselben Person: Nur eins moderiert, das andere übernimmt, wenn das erste zugeht.
import asyncio, json, sys, urllib.request
from playwright.async_api import async_playwright

import common

BASE = common.BASE
URL = BASE + '/app/?dev'
CODE = 'Pizza-Drache-42'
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


async def has(page, s):
    return s in await page.inner_text('body')


async def main():
    urllib.request.urlopen(BASE + '/__reset').read()
    async with async_playwright() as p:
        browser = await p.chromium.launch(**common.CHROME)
        errs = []
        ctx_a = await browser.new_context(viewport={'width': 1280, 'height': 860}, service_workers='block', locale='de-DE')
        p1 = await ctx_a.new_page()
        p1.on('pageerror', lambda e: errs.append('p1 ' + str(e)))
        await p1.goto(URL)
        await p1.wait_for_selector('input[name=code]')
        await p1.fill('input[name=code]', CODE)
        await p1.fill('input[name=name]', 'Shy')
        await p1.click('button[type=submit]')
        await p1.get_by_role('button', name='Quiz hosten').click()
        await p1.get_by_role('button', name='Beispiel-Quiz laden').click()
        await p1.wait_for_function("document.body.innerText.includes('15 von 15')")
        await p1.locator('[data-action="quiz:host"]').first.click()
        await p1.wait_for_function("document.body.innerText.includes('Dein Raum ist offen')")
        rid = next(k for k, r in server()['data']['rooms'].items() if r['game'] == 'quiz')

        ctx_b = await browser.new_context(viewport={'width': 390, 'height': 844}, service_workers='block', locale='de-DE')
        lisa = await ctx_b.new_page()
        lisa.on('pageerror', lambda e: errs.append('lisa ' + str(e)))
        await lisa.goto(URL)
        await lisa.wait_for_selector('input[name=code]')
        await lisa.fill('input[name=code]', CODE)
        await lisa.fill('input[name=name]', 'Lisa')
        await lisa.click('button[type=submit]')
        await lisa.wait_for_function("document.body.innerText.includes('Beispiel-Quiz mit Shy')")
        await lisa.locator('[data-action="join-room"]').first.click()
        await lisa.wait_for_function("document.body.innerText.includes('Warte, bis das Spiel startet.')")
        await p1.wait_for_function("document.body.innerText.includes('Spielende (1)')")

        print('\n== Zweites Fenster derselben Person ==')
        p2 = await ctx_a.new_page()
        p2.on('pageerror', lambda e: errs.append('p2 ' + str(e)))
        await p2.goto(URL)
        try:
            await p2.wait_for_function("document.body.innerText.includes('moderierst diesen Raum schon in einem anderen Fenster')", timeout=8000)
            ok = True
        except Exception:
            ok = False
        check(ok, 'Zweites Fenster zeigt: Du moderierst schon in einem anderen Fenster')
        check(not await has(p1, 'moderierst diesen Raum schon in einem anderen Fenster'), 'Erstes Fenster moderiert normal weiter')
        check(await p2.locator('[data-action="quiz:start"]').is_disabled(), 'Im zweiten Fenster lässt sich das Spiel nicht starten')
        rules_before = server()['data']['rooms'][rid]['st']['rules']
        await p2.locator('[data-action="quiz:rule"][data-rule="penalty"][data-value="half"]').click()
        await p2.wait_for_timeout(600)
        check(server()['data']['rooms'][rid]['st']['rules'] == rules_before, 'Das zweite Fenster schreibt nichts in den Spielstand')

        await p1.get_by_role('button', name='Spiel starten').click()
        await lisa.wait_for_function("document.body.innerText.includes('Du bist dran')")
        await p2.wait_for_function("document.body.innerText.includes('ist dran')")
        check(True, 'Spiel läuft, das zweite Fenster zeigt das Board mit')

        print('\n== Erstes Fenster geht zu ==')
        await p1.close()
        try:
            await p2.wait_for_function("!document.body.innerText.includes('moderierst diesen Raum schon in einem anderen Fenster')", timeout=8000)
            ok = True
        except Exception:
            ok = False
        check(ok, 'Zweites Fenster übernimmt die Moderation')
        await p2.locator('[data-action="quiz:host-pick"]').first.click()
        await p2.wait_for_timeout(800)
        st = server()['data']['rooms'][rid]['st']
        check(st['phase'] == 'question', f'Moderation geht weiter (Phase: {st["phase"]})')
        check(await has(p2, 'Lösung (nur du)'), 'Lösung ist im übernehmenden Fenster sichtbar')
        await lisa.wait_for_timeout(500)
        check(await has(lisa, st['q']['text']), 'Lisa sieht die Frage')
        check(not errs, f'Keine JavaScript-Fehler {errs}')
        await browser.close()
    print(f'\n{checks - len(problems)} von {checks} Prüfungen ok')


asyncio.run(main())
# Exit-Code 1, wenn eine Prüfung gescheitert ist (run-e2e.sh wertet das aus)
sys.exit(1 if problems else 0)

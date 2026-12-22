# Wer bin ich – Randfälle: Gehen während des Aussuchens, Schummelversuche gegen die Regeln,
# Admin stürzt ab und wird übernommen, Spätbeitritt, Rauswurf in der Runde. Alle am PC.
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


DB = """async ([op, path, value]) => {
  const m = await import('/app/vendor/firebase.js');
  const db = m.getDatabase();
  try {
    if (op === 'get') { const s = await m.get(m.ref(db, path)); return 'GELESEN:' + JSON.stringify(s.val()); }
    await m.set(m.ref(db, path), value); return 'OK';
  } catch (e) { return e.code || String(e); }
}"""


class Player:
    def __init__(self, name, browser):
        self.name, self.browser, self.errors = name, browser, []
        self.ctx = self.page = None
        self.storage = None

    @property
    def uid(self):
        return next((u for u, m in server()['data'].get('members', {}).items() if m['name'] == self.name), None)

    async def open(self):
        if not self.ctx:
            self.ctx = await self.browser.new_context(viewport={'width': 1440, 'height': 900}, service_workers='block', locale='de-DE', storage_state=self.storage)
        self.page = await self.ctx.new_page()
        self.page.on('pageerror', lambda e: self.errors.append(str(e)))
        self.page.on('console', lambda m: m.type == 'error' and 'ERR_' not in m.text and 'PERMISSION' not in m.text and self.errors.append(m.text))
        await self.page.goto(URL)

    async def crash(self):
        self.storage = await self.ctx.storage_state()
        await self.ctx.close()
        self.ctx = self.page = None

    async def wait(self, s, timeout=10000):
        try:
            await self.page.wait_for_function('s => document.body.innerText.includes(s)', arg=s, timeout=timeout)
            return True
        except Exception:
            body = (await self.page.inner_text('body'))[:400]
            problems.append(f'{self.name}: "{s}" erschien nicht. Seite: {body!r}')
            print(f'  ✗ {self.name}: wartete vergeblich auf "{s}"')
            return False

    async def db(self, op, path, value=None):
        return await self.page.evaluate(DB, [op, path, value])

    async def act(self, action, **data):
        sel = f'[data-action="{action}"]' + ''.join(f'[data-{k}="{v}"]' for k, v in data.items())
        await self.page.locator(sel).first.click()


async def main():
    urllib.request.urlopen(BASE + '/__reset').read()
    async with async_playwright() as p:
        browser = await p.chromium.launch(**common.CHROME)
        shy, lisa, tom, mia = (Player(n, browser) for n in ('Shy', 'Lisa', 'Tom', 'Mia'))
        await shy.open()
        await shy.wait('Gruppe einrichten')
        await shy.page.fill('input[name=code]', CODE)
        await shy.page.fill('input[name=name]', 'Shy')
        await shy.page.click('button[type=submit]')
        await shy.wait('Was spielen wir?')
        for pl in (lisa, tom, mia):
            await pl.open()
            await pl.wait('Gruppe beitreten')
            await pl.page.fill('input[name=code]', CODE)
            await pl.page.fill('input[name=name]', pl.name)
            await pl.page.click('button[type=submit]')
            await pl.wait('Was spielen wir?')

        await shy.act('open-room', game='werbinich')
        await shy.wait('Du bist Admin')
        room = next(k for k, r in server()['data']['rooms'].items() if r['game'] == 'werbinich')
        for pl in (lisa, tom, mia):
            await pl.wait('Lobby von Shy')
            await pl.page.locator('[data-action="join-room"]').first.click()
            await pl.wait('Warte, bis die Runde startet.')

        def R():
            return server()['data']['rooms'].get(room) or {}

        await shy.act('wbi:start-round')
        await shy.wait('Du suchst einen Charakter aus')
        rid = R()['round']['rid']
        assign = R()['round']['assign']
        name_of = {pl.uid: pl for pl in (shy, lisa, tom, mia)}

        print('\n== Schummelversuche während des Aussuchens ==')
        res = await lisa.db('set', f'secrets/{room}/{rid}/{lisa.uid}', {'name': 'Ich selbst', 'by': lisa.uid})
        check(res == 'PERMISSION_DENIED', 'Den eigenen Zettel schreiben geht nicht')
        not_mine = next(u for u in assign if u != assign[lisa.uid] and u != lisa.uid)
        res = await lisa.db('set', f'secrets/{room}/{rid}/{not_mine}', {'name': 'Quatsch', 'by': lisa.uid})
        check(res == 'PERMISSION_DENIED', 'Fremden Zettel (nicht zugeteilt) schreiben geht nicht')
        res = await lisa.db('set', f'secrets/{room}', None)
        check(res == 'PERMISSION_DENIED', 'Alle Zettel löschen geht nicht')
        res = await lisa.db('set', f'rooms/{room}/admin', lisa.uid)
        check(res == 'PERMISSION_DENIED', 'Heimlich Admin werden geht nicht, solange der Admin online ist')

        print('\n== Jemand geht während des Aussuchens ==')
        chooser_of_mia = next(u for u, t in assign.items() if t == mia.uid)
        mia_target = assign[mia.uid]
        await mia.act('wbi:leave')
        await mia.page.locator('.overlay [data-sa="ok"]').click()
        await mia.wait('Was spielen wir?')
        await shy.page.wait_for_timeout(800)
        a2 = R()['round']['assign']
        check(mia.uid not in a2 and a2.get(chooser_of_mia) == mia_target and len(a2) == 3, 'Der Kreis schließt sich: wer für Mia aussuchte, sucht jetzt für Mias Ziel aus')
        ch = name_of[chooser_of_mia]
        check(await ch.wait(f'Du suchst einen Charakter aus für'), f'{ch.name} sucht neu aus')
        rid = R()['round']['rid']
        for pl in (shy, lisa, tom):
            tgt = R()['round']['assign'][pl.uid]
            await pl.page.fill('[data-input="character"]', f'Figur für {name_of[tgt].name}')
            await pl.act('wbi:submit-pick')
            await pl.page.wait_for_timeout(300)
        check(await tom.wait('ist dran', timeout=10000), 'Alle haben ausgesucht, die Raterunde läuft')
        res = await tom.db('set', f'secrets/{room}/{rid}/{R()["round"]["assign"][tom.uid]}', {'name': 'Nachträglich', 'by': tom.uid})
        check(res == 'PERMISSION_DENIED', 'Während des Ratens kann niemand Zettel ändern')

        print('\n== Aufgeben und zurückdrehen ==')
        await lisa.act('wbi:give-up')
        await lisa.page.locator('.overlay [data-sa="ok"]').click()
        check(await lisa.wait('Du warst'), 'Wer aufgibt, sieht den eigenen Zettel')
        await lisa.page.locator('[data-reveal-close]').click()
        res = await lisa.db('set', f'rooms/{room}/round/status/{lisa.uid}/state', 'playing')
        check(res == 'PERMISSION_DENIED', '„Aufgegeben“ lässt sich nicht zurückdrehen')
        res = await lisa.db('set', f'rooms/{room}/round/status/{tom.uid}/state', 'gaveup')
        check(res == 'PERMISSION_DENIED', 'Andere aufgeben lassen geht nicht')

        print('\n== Spätbeitritt während der Runde ==')
        await mia.page.locator('[data-action="join-room"]').first.click()
        check(await mia.wait('Du schaust bei dieser Runde zu'), 'Wer später kommt, schaut zu')

        print('\n== Admin stürzt ab und wird übernommen ==')
        await shy.crash()
        check(await tom.wait('Admin übernehmen', timeout=40000), 'Nach kurzer Zeit kann jemand anderes Admin werden')
        await tom.act('wbi:take-admin')
        await tom.page.wait_for_timeout(800)
        check(R().get('admin') == tom.uid, 'Tom ist jetzt Admin')
        await tom.act('wbi:end-round')
        await tom.page.locator('.overlay [data-sa="ok"]').click()
        check(await tom.wait('Runde vorbei'), 'Neuer Admin kann die Runde beenden')
        await tom.page.locator('[data-reveal-close]').click()
        await tom.act('wbi:new-round')
        check(await mia.wait('Lobby'), 'Zurück in der Lobby, Mia spielt ab jetzt mit')
        await shy.open()
        check(await shy.wait('Lobby'), 'Shy kommt nach dem Absturz zurück in den Raum')

        print('\n== Rauswurf während des Aussuchens ==')
        await tom.act('wbi:start-round')
        await tom.wait('Du suchst einen Charakter aus')
        n_before = len(R()['round']['assign'])
        await tom.act('wbi:player', uid=lisa.uid)
        await tom.page.locator('.overlay [data-sa="kick"]').click()
        await tom.page.locator('.overlay [data-sa="ok"]').click()
        check(await lisa.wait('Du wurdest aus dem Raum entfernt.'), 'Lisa sieht, dass sie entfernt wurde')
        await tom.page.wait_for_timeout(800)
        a3 = R()['round']['assign']
        check(lisa.uid not in a3 and len(a3) == n_before - 1, 'Runde läuft ohne Lisa weiter')
        res = await lisa.db('set', f'rooms/{room}', None)
        check(res == 'PERMISSION_DENIED', 'Wer nicht Admin ist, kann den Raum nicht löschen')
        await tom.act('wbi:cancel-round')
        await tom.page.locator('.overlay [data-sa="ok"]').click()
        await tom.wait('Lobby')
        await tom.act('wbi:close')
        await tom.page.locator('.overlay [data-sa="ok"]').click()
        await tom.page.wait_for_timeout(800)
        d = server()['data']
        check(room not in d.get('rooms', {}) and room not in d.get('secrets', {}), 'Raum und Zettel sind weg')

        print('\n== Gleicher Name in der Gruppe ==')
        tom2 = Player('Tom', browser)
        await tom2.open()
        await tom2.wait('Gruppe beitreten')
        await tom2.page.fill('input[name=code]', CODE)
        await tom2.page.fill('input[name=name]', 'tom')
        await tom2.page.click('button[type=submit]')
        check(await tom2.wait('„tom“ gibt es schon'), 'Beitreten mit einem Namen, den es schon gibt: Hinweis kommt')
        await tom2.page.locator('.overlay [data-sa="ok"]').click()
        check(await tom2.page.locator('.overlay input[name=name]').count() == 1, '„Namen ändern“ öffnet gleich das Namensfeld')
        await tom2.page.fill('.overlay input[name=name]', 'Tom Laptop')
        await tom2.page.locator('.overlay form[data-sheet-form="rename"] button[type=submit]').click()
        check(await tom2.wait('Name gespeichert.'), 'Neuer Name wird gespeichert')
        await mia.page.locator('[data-action="menu"]').click()
        await mia.page.fill('.overlay input[name=name]', 'Shy')
        await mia.page.locator('.overlay form[data-sheet-form="rename"] button[type=submit]').click()
        check(await mia.wait('„Shy“ gibt es schon'), 'Umbenennen auf einen vergebenen Namen fragt nach')
        await mia.page.locator('.overlay [data-sa="cancel"]').click()
        await mia.page.wait_for_timeout(500)
        names = [m['name'] for m in server()['data']['members'].values()]
        check(names.count('Shy') == 1 and 'Mia' in names, f'Ohne Bestätigung bleibt der alte Name ({names})')
        await mia.page.keyboard.press('Escape')

        print('\n== Fehler in den Browsern ==')
        for pl in (shy, lisa, tom, mia, tom2):
            check(not pl.errors, f'{pl.name}: keine JavaScript-Fehler {pl.errors[:3]}')
        await browser.close()
    print(f'\n{checks - len(problems)} von {checks} Prüfungen ok')


asyncio.run(main())
# Exit-Code 1, wenn eine Prüfung gescheitert ist (run-e2e.sh wertet das aus)
sys.exit(1 if problems else 0)

# Wer bin ich – neue Funktionen: Rechte, Themen pro Person, Themen für die nächste Runde, Bilder, Themenliste.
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
            self.ctx = await self.browser.new_context(viewport={'width': getattr(self, 'vw', 1440), 'height': 900 if getattr(self, 'vw', 1440) > 700 else 844}, service_workers='block', locale='de-DE', storage_state=self.storage)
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



import os
SHOTS = common.shots_dir(__file__)
os.makedirs(SHOTS, exist_ok=True)
W = int(os.environ.get('E2E_W', '1440'))

PASTE = """async () => {
  const c = document.createElement('canvas'); c.width = 320; c.height = 220;
  const g = c.getContext('2d'); g.fillStyle = '#d33'; g.fillRect(0, 0, 320, 220); g.fillStyle = '#fff'; g.fillRect(60, 50, 120, 80);
  const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
  const dt = new DataTransfer(); dt.items.add(new File([blob], 'bild.png', { type: 'image/png' }));
  document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
}"""

FILE = """async () => {
  const c = document.createElement('canvas'); c.width = 900; c.height = 1400;
  const g = c.getContext('2d'); g.fillStyle = '#e22'; g.fillRect(0, 0, 900, 700); g.fillStyle = '#2c2'; g.fillRect(0, 700, 900, 700);
  const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
  const dt = new DataTransfer(); dt.items.add(new File([blob], 'gross.png', { type: 'image/png' }));
  const i = document.querySelector('[data-input="img-file"]'); i.files = dt.files; i.dispatchEvent(new Event('change', { bubbles: true }));
}"""


PIXEL = """async (sel) => {
  const img = document.querySelector(sel); await img.decode();
  const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
  const g = c.getContext('2d'); g.drawImage(img, 0, 0);
  const d = g.getImageData(c.width >> 1, c.height >> 1, 1, 1).data;
  return [c.width, c.height, d[0], d[1], d[2]];
}"""


async def close_reveal(pl):
    try:
        await pl.page.wait_for_selector('[data-reveal-close]', timeout=2500)
    except Exception:
        return
    await pl.page.locator('[data-reveal-close]').first.click()


async def main():
    urllib.request.urlopen(BASE + '/__reset').read()
    async with async_playwright() as p:
        browser = await p.chromium.launch(**common.CHROME)
        shy, lisa, tom, mia = (Player(n, browser) for n in ('Shy', 'Lisa', 'Tom', 'Mia'))
        for pl in (shy, lisa, tom, mia):
            pl.vw = W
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

        # ---------- Rechte vergeben ----------
        print('\n== Rechte ==')
        check(await lisa.page.locator('[data-action="wbi:start-round"]').is_hidden(), 'Ohne Rechte: kein Start-Knopf')
        check(await lisa.page.locator('[data-action="wbi:cat-mode"]').count() == 0, 'Ohne Rechte: Themen nur ansehen')
        await shy.act('wbi:player', uid=tom.uid)
        await shy.page.locator('.overlay [data-sa="right"][data-right="round"]').click()
        await shy.page.locator('.overlay [data-sa="right"][data-right="topic"]').click()
        await shy.page.wait_for_timeout(500)
        check(R().get('rights', {}).get(tom.uid) == {'round': True, 'topic': True}, f'Tom hat „Runden steuern“ und „Themen einstellen“ ({R().get("rights")})')
        on = await shy.page.locator('.overlay [data-sa="right"][aria-checked="true"]').count()
        off = await shy.page.locator('.overlay [data-sa="right"][data-right="kick"][aria-checked="false"]').count()
        check(on == 2 and off == 1, f'Schalter zeigen den gespeicherten Stand ({on} an)')
        await shy.page.screenshot(path=f'{SHOTS}/rechte-{W}.png')
        await shy.page.keyboard.press('Escape')
        check(await tom.wait('Du darfst hier: Runden steuern, Themen einstellen'), 'Tom sieht, was er darf')
        check(await tom.page.locator('[data-action="wbi:start-round"]').is_visible(), 'Tom bekommt den Start-Knopf')
        check(await shy.page.locator(f'[data-uid="{tom.uid}"] .mod-badge').count() == 1, 'Abzeichen neben Tom in der Liste')
        res = await lisa.db('set', f'rooms/{room}/rights/{lisa.uid}/round', True)
        check(res == 'PERMISSION_DENIED', 'Lisa kann sich nicht selbst Rechte geben')

        # ---------- Themen pro Person ----------
        print('\n== Themen pro Person ==')
        await tom.act('wbi:cat-mode', mode='each')
        await tom.page.wait_for_timeout(400)
        check(R().get('catMode') == 'each', 'Tom stellt auf „Jede Person ein eigenes“')
        inp = tom.page.locator(f'[data-input="pcat"][data-uid="{lisa.uid}"]')
        await inp.fill('Disney-Figuren')
        await inp.press('Enter')
        inp = tom.page.locator(f'[data-input="pcat"][data-uid="{mia.uid}"]')
        await inp.fill('freie wahl')
        await inp.press('Enter')
        await tom.page.wait_for_timeout(600)
        cats = R().get('cats', {})
        check(cats.get(lisa.uid) == 'Disney-Figuren' and cats.get(mia.uid) == '-', f'Themen gespeichert ({cats})')
        check(await lisa.wait('Disney-Figuren') and await lisa.wait('Zufall beim Start'), 'Lisa sieht die Themen (nur lesen)')
        await tom.page.screenshot(path=f'{SHOTS}/themen-pro-person-{W}.png', full_page=True)
        await tom.act('wbi:start-round')
        await tom.page.wait_for_timeout(800)
        r = R().get('round', {})
        rc = r.get('cats', {})
        check(R().get('phase') == 'picking', 'Tom startet die Runde')
        check(rc.get(lisa.uid) == 'Disney-Figuren' and rc.get(mia.uid) == '', f'Feste Themen und freie Wahl übernommen ({rc})')
        check(bool(rc.get(shy.uid)) and bool(rc.get(tom.uid)) and rc.get(shy.uid) != rc.get(tom.uid), 'Zufall wurde beim Start gewürfelt, ohne Doppelung')

        # ---------- Bilder ----------
        print('\n== Bilder ==')
        assign = r['assign']
        by_uid = {pl.uid: pl for pl in (shy, lisa, tom, mia)}
        C = by_uid[next(c for c, t in assign.items() if t == lisa.uid)]
        D = by_uid[next(c for c, t in assign.items() if t == mia.uid)]
        check(await C.wait('Thema: Disney-Figuren'), f'{C.name} sieht Lisas Thema beim Aussuchen')
        check(await D.wait('Thema: Freie Wahl'), f'{D.name} sieht „Freie Wahl“ für Mia')
        await C.page.evaluate("() => { window.__opened = null; window.open = (u) => { window.__opened = u; return null; }; }")
        await C.act('wbi:img-search')
        check(await C.wait('Schreib zuerst den Namen'), 'Google-Suche ohne Namen: Hinweis')
        await C.page.fill('[data-input="character"]', 'Arielle')
        await C.act('wbi:img-search')
        opened = await C.page.evaluate('() => window.__opened')
        check(bool(opened) and 'google.com/search' in opened and 'tbm=isch' in opened and 'Arielle' in opened, f'Google-Bildersuche öffnet sich mit dem Namen ({opened})')
        await C.page.fill('[data-input="hint"]', 'Meerjungfrau aus einem bekannten Zeichentrickfilm')
        await C.page.evaluate(PASTE)
        await C.page.wait_for_selector('.overlay .crop-frame canvas', timeout=5000)
        check(True, 'Nach dem Einfügen öffnet sich „Bildausschnitt wählen“')
        await C.page.wait_for_timeout(600)
        await C.page.screenshot(path=f'{SHOTS}/zuschneiden-{W}.png')
        await C.page.locator('.overlay [data-x="ok"]').click()
        await C.page.wait_for_selector('.pick-note .note-img:not([hidden]) img', timeout=5000)
        check(True, 'Zugeschnittenes Bild erscheint auf dem Zettel')
        px = await C.page.evaluate(PIXEL, '.pick-note .note-img img')
        check(px[0] == 480 and px[1] == 300, f'Bild hat genau das Zettel-Format 480×300 ({px[:2]})')
        await C.page.screenshot(path=f'{SHOTS}/aussuchen-mit-bild-{W}.png', full_page=True)
        await C.act('wbi:submit-pick')
        await C.page.wait_for_timeout(700)
        sec = server()['data']['secrets'][room][r['rid']][lisa.uid]
        check(sec.get('img', '').startswith('data:image/jpeg;base64,') and len(sec['img']) < 200000, f'Bild als kleines JPEG gespeichert ({len(sec.get("img", ""))} Zeichen)')
        # schlechter Link, dann Datei, dann wieder entfernen
        await D.act('wbi:img-link')
        await D.page.fill('.overlay input[name=url]', 'https://bilder.invalid/x.png')
        await D.page.locator('.overlay button[type=submit]').click()
        check(await D.wait('Das Bild ließ sich nicht laden', 15000), 'Kaputter Bildlink: verständlicher Hinweis')
        await D.page.evaluate(FILE)
        await D.page.wait_for_selector('.overlay .crop-frame canvas', timeout=5000)
        await D.page.locator('.overlay [data-x="ok"]').click()
        await D.page.wait_for_selector('.pick-note .note-img:not([hidden]) img', timeout=5000)
        px = await D.page.evaluate(PIXEL, '.pick-note .note-img img')
        check(px[2] > 180 and px[3] < 90, f'Hohes Bild startet oben (Kopf sichtbar): rot in der Mitte ({px[2:]})')
        # Ausschnitt ändern: nach oben ziehen -> unterer (grüner) Teil
        await D.act('wbi:img-crop')
        await D.page.wait_for_selector('.overlay .crop-frame canvas', timeout=5000)
        box = await D.page.locator('.overlay .crop-frame').bounding_box()
        cx, cy = box['x'] + box['width'] / 2, box['y'] + box['height'] / 2
        await D.page.mouse.move(cx, cy)
        await D.page.mouse.down()
        await D.page.mouse.move(cx, cy - box['height'] * 3, steps=8)
        await D.page.mouse.up()
        await D.page.locator('.overlay [data-x="ok"]').click()
        await D.page.wait_for_timeout(300)
        px = await D.page.evaluate(PIXEL, '.pick-note .note-img img')
        check(px[3] > 150 and px[2] < 90, f'Verschieben im Rahmen wirkt (jetzt grün) ({px[2:]})')
        await D.act('wbi:img-crop')
        await D.page.wait_for_selector('.overlay [data-x="whole"]', timeout=5000)
        await D.page.locator('.overlay [data-x="whole"]').click()
        await D.page.wait_for_timeout(500)
        await D.page.screenshot(path=f'{SHOTS}/zuschneiden-ganz-{W}.png')
        await D.page.locator('.overlay [data-x="ok"]').click()
        await D.page.wait_for_timeout(300)
        px = await D.page.evaluate(PIXEL, '.pick-note .note-img img')
        check(px[0] == 480 and px[1] == 300, '„Ganzes Bild zeigen“ klappt')
        await D.act('wbi:img-crop')
        await D.page.locator('.overlay [data-x="cancel"]').click()
        check(await D.page.locator('.pick-note .note-img:not([hidden]) img').count() == 1, 'Abbrechen behält das Bild')
        await D.act('wbi:img-remove')
        await D.page.wait_for_timeout(200)
        check(await D.page.locator('.pick-note .note-img:not([hidden])').count() == 0, 'Bild entfernen klappt')
        await D.page.fill('[data-input="character"]', 'Shrek')
        await D.act('wbi:submit-pick')
        first = True
        for pl in (shy, lisa, tom, mia):
            if pl in (C, D):
                continue
            if first:
                await pl.page.fill('[data-input="character"]', 'Daenerys Sturmtochter aus dem Hause Targaryen')
                await pl.page.fill('[data-input="hint"]', 'Mutter der Drachen, Khaleesi, die Unverbrannte und noch viel mehr')
                await pl.page.wait_for_timeout(300)
                await pl.page.screenshot(path=f'{SHOTS}/v-aussuchen-ohne-bild-{W}.png', full_page=True)
                first = False
            else:
                await pl.page.fill('[data-input="character"]', 'Figur von ' + pl.name)
            await pl.act('wbi:submit-pick')
        await shy.page.wait_for_timeout(1200)
        check(R().get('phase') == 'playing', 'Alle fertig: Raterunde läuft')
        others = [pl for pl in (shy, tom, mia) if pl is not lisa]
        ok = True
        for pl in others:
            try:
                await pl.page.wait_for_selector(f'.slot[data-uid="{lisa.uid}"] .note.has-img img', timeout=5000)
            except Exception:
                ok = False
        check(ok, 'Die anderen sehen Lisas Zettel mit Bild')
        geo = await shy.page.evaluate("""(uid) => {
          const n = document.querySelector(`.slot[data-uid="${uid}"] .note`);
          const h = n.querySelector('.note-hint'); const nm = n.querySelector('.note-name');
          const a = n.getBoundingClientRect(), b = h.getBoundingClientRect(), c = nm.getBoundingClientRect();
          return { hint: b.height, inside: b.bottom <= a.bottom + 1 && b.top >= a.top, name: c.height, full: h.scrollHeight <= h.clientHeight + 1 };
        }""", lisa.uid)
        check(geo['hint'] >= 10 and geo['inside'] and geo['name'] >= 10, f'Hinweis auf dem Bild-Zettel vollständig sichtbar ({geo})')
        check(await lisa.page.locator(f'.slot[data-uid="{lisa.uid}"] img').count() == 0, 'Lisa selbst sieht ihr Bild nicht')
        own = await lisa.page.locator(f'.slot[data-uid="{lisa.uid}"] .slot-by').inner_text()
        check(f'ausgesucht von {C.name}' == own.strip(), f'Lisa sieht in der Raterunde, wer ihren Charakter ausgesucht hat ({own})')
        txt = await shy.page.locator(f'.slot[data-uid="{lisa.uid}"] .slot-topic').inner_text()
        check('Disney-Figuren' in txt, 'Thema steht unter Lisas Zettel')
        await shy.page.screenshot(path=f'{SHOTS}/brett-mit-bild-{W}.png', full_page=True)
        for pl in (tom, mia):
            await pl.page.screenshot(path=f'{SHOTS}/v-brett-{pl.name}-{W}.png', full_page=True)
        await shy.act('wbi:player', uid=lisa.uid)
        await shy.page.wait_for_timeout(500)
        await shy.page.screenshot(path=f'{SHOTS}/v-person-{W}.png')
        full = await shy.page.locator('.overlay .sheet-hint').inner_text()
        check('Meerjungfrau aus einem bekannten Zeichentrickfilm' in full, 'Personen-Fenster zeigt den ganzen Hinweis')
        await shy.page.keyboard.press('Escape')

        # ---------- Themen für die nächste Runde, mitten in der Runde ----------
        print('\n== Themen für die nächste Runde ==')
        check(await lisa.page.locator('[data-action="wbi:topic-sheet"]').count() == 0, 'Lisa (ohne Recht) kann keine Themen einstellen')
        await tom.act('wbi:topic-sheet')
        await tom.page.locator('.overlay [data-action="wbi:cat-mode"][data-mode="all"]').click()
        await tom.page.wait_for_selector('.overlay [data-input="category"]', timeout=5000)
        await tom.page.fill('.overlay [data-input="category"]', 'Royals')
        await tom.page.press('.overlay [data-input="category"]', 'Enter')
        await tom.page.wait_for_timeout(700)
        check(R().get('catMode') == 'all' and R().get('category') == 'Royals', 'Mitten in der Runde fürs nächste Mal umgestellt')
        check(R()['round'].get('cats', {}).get(lisa.uid) == 'Disney-Figuren', 'Laufende Runde bleibt unverändert')
        await tom.page.screenshot(path=f'{SHOTS}/naechste-runde-{W}.png')
        await tom.page.keyboard.press('Escape')
        check('eigenes Thema' in await shy.page.locator('.topbar').inner_text(), 'Oben steht weiter das Thema der laufenden Runde')

        # ---------- Runden-Recht in der Raterunde ----------
        print('\n== Runden steuern ==')
        check(await lisa.page.locator('[data-action="wbi:guessed-current"]').count() == 0, 'Lisa hat keine Admin-Knöpfe')
        check(await tom.page.locator('[data-action="wbi:guessed-current"]').count() == 1, 'Tom hat die Knöpfe zum Steuern')
        await tom.act('wbi:player', uid=lisa.uid)
        await tom.page.locator('.overlay [data-sa="guessed"]').click()
        await tom.page.locator('.overlay [data-sa="ok"]').click()
        await tom.page.wait_for_timeout(600)
        check(R()['round']['status'][lisa.uid]['state'] == 'guessed', 'Tom trägt „erraten“ ein (von den Regeln erlaubt)')
        try:
            await lisa.page.wait_for_selector('.reveal .note.back.has-img img', timeout=5000)
            ok = True
        except Exception:
            ok = False
        check(ok, 'Lisa sieht bei der Auflösung ihr Bild')
        await lisa.page.wait_for_timeout(1500)
        await lisa.page.screenshot(path=f'{SHOTS}/v-aufloesung-{W}.png')
        await close_reveal(lisa)
        await tom.act('wbi:end-round')
        await tom.page.locator('.overlay [data-sa="ok"]').click()
        for pl in (shy, lisa, tom, mia):
            await pl.wait('Runde vorbei')
            await close_reveal(pl)
        check(await shy.page.locator(f'.rank-row .note.has-img img').count() >= 1, 'Ergebnisliste zeigt das Bild')
        await shy.page.wait_for_timeout(400)
        await shy.page.screenshot(path=f'{SHOTS}/v-ergebnis-{W}.png', full_page=True)
        await tom.act('wbi:new-round')
        check(await shy.wait('Royals'), 'Neue Runde: Lobby zeigt das neue Thema')
        await shy.act('wbi:player', uid=tom.uid)
        await shy.page.locator('.overlay [data-sa="right"][data-right="round"]').click()
        await shy.page.wait_for_timeout(500)
        await shy.page.keyboard.press('Escape')
        await tom.page.wait_for_timeout(500)
        check(await tom.page.locator('[data-action="wbi:start-round"]').is_hidden(), 'Recht entzogen: Tom kann nicht mehr starten')

        # ---------- Leute entfernen ----------
        print('\n== Leute entfernen ==')
        await shy.act('wbi:player', uid=mia.uid)
        await shy.page.locator('.overlay [data-sa="right"][data-right="kick"]').click()
        await shy.page.wait_for_timeout(500)
        await shy.page.keyboard.press('Escape')
        await mia.page.wait_for_timeout(500)
        await mia.act('wbi:player', uid=shy.uid)
        await mia.page.wait_for_timeout(300)
        check(await mia.page.locator('.overlay [data-sa="kick"]').count() == 0, 'Admin-Person kann niemand entfernen')
        await mia.page.keyboard.press('Escape')
        await mia.act('wbi:player', uid=lisa.uid)
        await mia.page.locator('.overlay [data-sa="kick"]').click()
        await mia.page.locator('.overlay [data-sa="ok"]').click()
        check(await lisa.wait('Du wurdest aus dem Raum entfernt.'), 'Mia (mit Recht) entfernt Lisa')

        # ---------- Themenliste ----------
        print('\n== Themenliste ==')
        await shy.act('wbi:topics')
        await shy.page.wait_for_selector('.overlay [data-x="add-group"]', timeout=5000)
        await shy.page.locator('.overlay [data-x="add-group"]').click()
        grp = shy.page.locator('.overlay .cat-group').last
        await grp.locator('.cat-group-name').fill('Unsere Insider')
        await grp.locator('.cat-name').first.fill('Leute aus der Uni')
        await grp.locator('.cat-name').first.press('Enter')
        await grp.locator('.cat-hint').first.fill('Alle, die wir kennen')
        await grp.locator('.cat-hint').first.press('Enter')
        await grp.locator('.cat-name').nth(1).fill('Lehrer:innen')
        await shy.page.screenshot(path=f'{SHOTS}/themenliste-{W}.png')
        await shy.page.locator('.overlay button[type=submit]').click()
        check(await shy.wait('Themenliste gespeichert.'), 'Shy speichert die Themenliste')
        data = json.loads(server()['data']['topics']['data'])
        ins = next((g for g in data['groups'] if g['name'] == 'Unsere Insider'), None)
        check(ins and [t['name'] for t in ins['topics']] == ['Leute aus der Uni', 'Lehrer:innen'] and ins['topics'][0]['hint'] == 'Alle, die wir kennen', f'Neuer Bereich mit zwei Themen gespeichert ({ins})')
        check(sum(len(g['topics']) for g in data['groups']) == 106, 'Alle alten Themen sind noch da (104 + 2)')
        await lisa.wait('Was spielen wir?')
        await lisa.act('wbi:topics')
        await lisa.page.wait_for_selector('.overlay .cat-view', state='attached', timeout=5000)
        check(await lisa.page.locator('.overlay .cat-view li', has_text='Leute aus der Uni').count() == 1, 'Lisa sieht die neue Liste')
        check(await lisa.page.locator('.overlay .cat-name').count() == 0, 'Lisa kann die Liste nicht bearbeiten')
        await lisa.page.keyboard.press('Escape')
        res = await lisa.db('set', 'topics', {'data': '{}', 'updatedAt': 1})
        check(res == 'PERMISSION_DENIED', 'Datenbank blockt Änderungen von anderen')
        # eingetipptes Thema dauerhaft übernehmen
        inp = shy.page.locator('.view-wbi-lobby [data-input="category"]')
        await inp.fill('Unsere Spieleabende')
        await inp.press('Enter')
        await shy.page.wait_for_selector('[data-action="wbi:keep-topic"]', timeout=5000)
        await shy.act('wbi:keep-topic')
        check(await shy.wait('ist jetzt in der Themenliste'), 'Eingetipptes Thema landet dauerhaft in der Liste')
        data = json.loads(server()['data']['topics']['data'])
        own = next((g for g in data['groups'] if g['id'] == 'eigene'), None)
        names = [t['name'] for g in data['groups'] for t in g['topics']]
        check('Unsere Spieleabende' in names and 'Leute aus der Uni' in names, 'Beide eigenen Themen sind gespeichert')
        n_opts = await shy.page.locator('#wbi-topic-list option[value="Leute aus der Uni"]').count()
        check(n_opts == 1, 'Neue Themen tauchen in der Auswahl auf')
        await shy.act('wbi:topics')
        await shy.page.locator('.overlay [data-x="reset"]').click()
        await shy.page.locator('.overlay [data-sa="ok"]').click()
        check(await shy.wait('Die eingebaute Themenliste gilt wieder.'), 'Zurück zur eingebauten Liste')
        check('topics' not in server()['data'], 'Eigene Liste in der Datenbank gelöscht')

        print('\n== Fehler in den Browsern ==')
        for pl in (shy, lisa, tom, mia):
            check(not pl.errors, f'{pl.name}: keine JavaScript-Fehler {pl.errors[:3]}')
        await browser.close()
    print(f'\n{checks - len(problems)} von {checks} Prüfungen ok')
    for pr in problems[:12]:
        print('  -', pr[:300])


asyncio.run(main())
# Exit-Code 1, wenn eine Prüfung gescheitert ist (run-e2e.sh wertet das aus)
sys.exit(1 if problems else 0)

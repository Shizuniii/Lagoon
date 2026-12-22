# Plattform-Test: Gruppe, Wer bin ich in Räumen, Quizwand mit Buzzer-Ausgleich (Tom hat langsames Internet).
import asyncio, json, sys, urllib.request
from playwright.async_api import async_playwright

import common

BASE = common.BASE
URL = BASE + '/app/?dev'
CODE = 'Pizza-Drache-42'
import os
DESK = os.environ.get('E2E_DESKTOP') == '1'
SHOTS = common.shots_dir(__file__, 'desktop' if DESK else 'mobile') + '/'
problems, checks = [], 0
SECRET_ANSWERS = ['Sauerstoff', 'Oxygen', 'Nintendos Klempner', 'Schachbrett']  # Fragen/Antworten, die nie aufgedeckt werden


def server():
    with urllib.request.urlopen(BASE + '/__data') as r:
        return json.loads(r.read())


def check(cond, msg):
    global checks
    checks += 1
    if cond:
        print('  ✓', msg)
    else:
        problems.append(msg)
        print('  ✗', msg)


class Player:
    def __init__(self, name, ctx, page):
        self.name, self.ctx, self.page, self.errors = name, ctx, page, []

    @property
    def uid(self):
        return next((u for u, m in server()['data'].get('members', {}).items() if m['name'] == self.name), None)

    async def text(self):
        return await self.page.inner_text('body')

    async def wait(self, s, timeout=10000):
        try:
            await self.page.wait_for_function('s => document.body.innerText.includes(s)', arg=s, timeout=timeout)
            return True
        except Exception:
            body = (await self.text())[:400]
            problems.append(f'{self.name}: "{s}" erschien nicht. Seite: {body!r}')
            print(f'  ✗ {self.name}: wartete vergeblich auf "{s}"')
            return False

    async def click(self, label, exact=False):
        await self.page.get_by_role('button', name=label, exact=exact).first.click()

    async def act(self, action, **data):
        sel = f'[data-action="{action}"]' + ''.join(f'[data-{k}="{v}"]' for k, v in data.items())
        await self.page.locator(sel).first.click()

    async def confirm(self):
        await self.page.locator('.overlay [data-sa="ok"]').click()

    async def shot(self, name, full=False):
        await self.page.wait_for_timeout(250)
        try:
            await self.page.wait_for_function("() => !document.getElementById('toast')", timeout=4000)
        except Exception:
            pass
        if full:
            await self.page.add_style_tag(content='.topbar{position:static!important}')
        await self.page.screenshot(path=SHOTS + name + '.png', full_page=full)


AUTO_PRESS = """(delay) => new Promise((resolve) => {
  let done = false;
  const tryIt = () => {
    const el = document.querySelector('.buzzer.open');
    if (!el || done) return false;
    done = true;
    setTimeout(() => {
      const b = document.querySelector('.buzzer.open');
      if (b) b.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }));
      resolve(true);
    }, delay);
    return true;
  };
  if (tryIt()) return;
  const mo = new MutationObserver(() => { if (tryIt()) mo.disconnect(); });
  mo.observe(document.body, { subtree: true, childList: true, attributes: true });
})"""

CHEAT = """async ([path, write]) => {
  const m = await import('/app/vendor/firebase.js');
  const db = m.getDatabase();
  try {
    if (write) { await m.set(m.ref(db, path), write); return 'GESCHRIEBEN'; }
    await m.get(m.ref(db, path)); return 'GELESEN';
  } catch (e) { return e.code; }
}"""


async def main():
    urllib.request.urlopen(BASE + '/__reset').read()
    async with async_playwright() as p:
        browser = await p.chromium.launch(**common.CHROME)

        async def new_player(name, desktop=False, latency=0):
            vp = ({'width': 1280, 'height': 860} if name == 'Shy' else {'width': 1440, 'height': 900}) if desktop else {'width': 390, 'height': 844}
            ctx = await browser.new_context(viewport=vp, device_scale_factor=1 if desktop else 2, service_workers='block',
                                            locale='de-DE', is_mobile=not desktop, has_touch=not desktop)
            if latency:
                await ctx.add_init_script(f"localStorage.setItem('fake-latency', '{latency}')")
            page = await ctx.new_page()
            pl = Player(name, ctx, page)
            page.on('pageerror', lambda e: pl.errors.append(str(e)))
            page.on('console', lambda m: m.type == 'error' and pl.errors.append(m.text))
            await page.goto(URL)
            return pl

        async def join(pl, code=CODE, setup=False):
            await pl.wait('Gruppe einrichten' if setup else 'Gruppe beitreten')
            await pl.page.fill('input[name=code]', code)
            await pl.page.fill('input[name=name]', pl.name)
            await pl.page.click('button[type=submit]')

        print('\n== Gruppe ==')
        shy = await new_player('Shy', desktop=True)
        await join(shy, setup=True)
        check(await shy.wait('Was spielen wir?'), 'Shy richtet die Gruppe ein und sieht die Spiele')
        eve = await new_player('Eve')
        await join(eve, code='falsch-123')
        check(await eve.wait('Der Gruppencode stimmt nicht'), 'Falscher Code wird abgelehnt')
        lisa = await new_player('Lisa', DESK)
        tom = await new_player('Tom', DESK, latency=250)
        mia = await new_player('Mia', DESK)
        for pl in (lisa, tom, mia):
            await join(pl)
        for pl in (lisa, tom, mia):
            check(await pl.wait('Was spielen wir?'), f'{pl.name} ist drin')
        await lisa.shot('10-start-handy', full=True)

        # ---------------- Wer bin ich ----------------
        print('\n== Wer bin ich im Raum ==')
        await shy.act('open-room', game='werbinich')
        check(await shy.wait('Du bist Admin'), 'Shy öffnet einen Wer-bin-ich-Raum')
        for pl in (lisa, mia):
            await pl.wait('Lobby von Shy')
            await pl.page.locator('[data-action="join-room"]').first.click()
            check(await pl.wait('Warte, bis die Runde startet.'), f'{pl.name} tritt dem Raum bei')
        await shy.wait('Dabei (3)')
        print('\n== Wer bin ich: Themen-Würfel und Zuteilung ==')
        check(await lisa.wait('Freie Wahl'), 'Ohne Thema steht für alle „Freie Wahl“')
        await shy.click('Thema würfeln')
        await shy.page.wait_for_timeout(1800)
        d = server()['data']
        wroom_id = next(k for k, r in d['rooms'].items() if r['game'] == 'werbinich')
        topic = d['rooms'][wroom_id].get('category', '')
        check(bool(topic), f'Würfel legt ein Thema fest: {topic}')
        check(await lisa.wait(topic), 'Mitspielende sehen das gewürfelte Thema')
        assign = d['rooms'][wroom_id].get('assign') or {}
        ok_assign = sorted(assign.keys()) == sorted([shy.uid, lisa.uid, mia.uid]) and all(a != b for a, b in assign.items()) and len(set(assign.values())) == 3
        check(ok_assign, 'Zuteilung steht schon in der Lobby: jede Person sucht für genau eine andere aus')
        n_rows = await mia.page.locator('.assign-list li').count()
        check(n_rows == 3, f'Alle sehen, wer für wen aussucht ({n_rows} Zeilen)')
        await mia.shot('10b-wbi-lobby', full=True)
        await shy.act('wbi:reroll-mode')
        await shy.page.wait_for_timeout(400)
        check(server()['data']['rooms'][wroom_id].get('reroll') is False, 'Admin stellt um: Zuteilung behalten')
        check(await lisa.wait('Bleibt auch in den nächsten Runden so.'), 'Mitspielende sehen, dass die Zuteilung bleibt')
        await shy.act('wbi:reroll-mode')
        await shy.page.wait_for_timeout(300)
        await shy.click('Jetzt neu auslosen')
        await shy.page.wait_for_timeout(400)
        assign = server()['data']['rooms'][wroom_id]['assign']
        await shy.shot('10c-wbi-lobby-admin', full=True)
        await shy.click('Runde starten')
        await shy.page.wait_for_timeout(500)
        check(server()['data']['rooms'][wroom_id]['round']['assign'] == assign, 'Die Runde nutzt genau die gezeigte Zuteilung')
        wb = {'Shy': 'Kirby', 'Lisa': 'Geralt', 'Mia': 'Hatsune Miku'}
        for pl in (shy, lisa, mia):
            await pl.wait('Du suchst einen Charakter aus für')
            await pl.page.fill('[data-input="character"]', wb[pl.name])
            if pl is lisa:
                await lisa.page.fill('[data-input="hint"]', 'aus The Witcher')
                await lisa.shot('10d-wbi-zettel')
            await pl.click('Zettel aufkleben')
        for pl in (shy, lisa, mia):
            await pl.page.wait_for_selector('.board .slot', timeout=10000)
        await shy.page.wait_for_timeout(600)
        d = server()['data']
        wroom_id, wroom = next((k, r) for k, r in d['rooms'].items() if r['game'] == 'werbinich')
        rid = wroom['round']['rid']
        sec = d['secrets'][wroom_id][rid]
        for pl in (shy, lisa, mia):
            html = await pl.page.content()
            check(sec[pl.uid]['name'] not in html, f'{pl.name} sieht den eigenen Zettel nicht')
        res = await lisa.page.evaluate(CHEAT, [f'secrets/{wroom_id}/{rid}/{lisa.uid}', None])
        check(res == 'PERMISSION_DENIED', 'Datenbank verweigert Lisa den eigenen Zettel')
        await lisa.shot('11-wbi-runde')
        cur = wroom['round']['turn']['uid']
        cur_pl = next(pl for pl in (shy, lisa, mia) if pl.uid == cur)
        await shy.click('Erraten', exact=True)
        await shy.confirm()
        await cur_pl.page.wait_for_selector('.reveal', timeout=8000)
        check(sec[cur]['name'] in await cur_pl.page.inner_text('.reveal'), f'{cur_pl.name} sieht nach dem Erraten den eigenen Zettel')
        await cur_pl.click('Weiter')
        await shy.page.get_by_role('button', name='Runde beenden').click()
        await shy.confirm()
        for pl in (shy, lisa, mia):
            await pl.wait('Runde vorbei')
            await pl.page.wait_for_timeout(700)
            for _ in range(3):
                if await pl.page.locator('.reveal').count():
                    await pl.click('Weiter')
                    await pl.page.wait_for_timeout(300)
        body = await mia.text()
        check(all(v in body for v in wb.values()), 'Ergebnis zeigt alle Zettel')
        await mia.shot('11b-wbi-ende', full=True)
        await shy.act('wbi:close')
        await shy.confirm()
        check(await lisa.wait('Der Raum wurde geschlossen.'), 'Raum geschlossen, alle zurück auf der Startseite')
        await shy.page.wait_for_timeout(500)
        d = server()['data']
        check(wroom_id not in d.get('rooms', {}) and wroom_id not in d.get('secrets', {}), 'Raum und Zettel sind gelöscht')

        # ---------------- Quizwand ----------------
        print('\n== Quiz: Bibliothek und Editor ==')
        await shy.click('Quiz hosten')
        await shy.wait('Meine Quizze')
        await shy.click('Beispiel-Quiz laden')
        await shy.wait('15 von 15 Fragen ausgefüllt')
        await shy.click('Bearbeiten')
        await shy.page.wait_for_selector('.egrid .ecell')
        await shy.shot('12-editor')
        await shy.page.locator('[data-action="quiz:e-question"][data-c="0"][data-r="0"]').click()
        await shy.page.wait_for_selector('.overlay textarea[name="question"]')
        await shy.shot('13-frage-bearbeiten')
        await shy.page.fill('.overlay textarea[name="question"]', 'Wie viele Bits hat ein Byte? (geändert)')
        await shy.page.locator('.overlay [data-sa="done"]').click()
        check(await shy.wait('(geändert)'), 'Frage im Editor geändert')
        await shy.page.click('[data-action="quiz:library-back"]')
        await shy.wait('Meine Quizze')
        await shy.shot('14-bibliothek')
        await shy.page.locator('[data-action="quiz:host"]').first.click()
        check(await shy.wait('Dein Raum ist offen'), 'Shy hostet das Quiz')
        d = server()['data']
        qroom_id = next(k for k, r in d['rooms'].items() if r['game'] == 'quiz')
        room_json = json.dumps(d['rooms'][qroom_id], ensure_ascii=False)
        check(not any(a in room_json for a in ['Canberra', 'Sauerstoff', 'Hauptstadt', 'Mario', 'Pikachu']), 'Im Raum stehen keine Fragen oder Antworten')

        print('\n== Quiz: Beitreten und Regeln ==')
        for pl in (lisa, tom, mia):
            await pl.wait('Beispiel-Quiz mit Shy')
            await pl.page.locator('[data-action="join-room"]').first.click()
            check(await pl.wait('Warte, bis das Spiel startet.'), f'{pl.name} ist im Quiz-Raum')
        await shy.wait('Spielende (3)')
        await shy.act('quiz:rule', rule='penalty', value='half')
        await shy.act('quiz:rule', rule='negative', value='true')
        check(await lisa.wait('Falsche Antwort kostet die Hälfte'), 'Spielende sehen die aktiven Regeln')
        await lisa.wait('Minuspunkte erlaubt')
        # Reihenfolge festlegen: Lisa, Tom, Mia
        await shy.page.locator(f'.host-player[data-uid="{lisa.uid}"]').click()
        await shy.page.locator('.overlay [data-sa="down"]').click()
        await shy.page.wait_for_timeout(300)
        await shy.page.locator(f'.host-player[data-uid="{lisa.uid}"]').click()
        await shy.page.locator('.overlay [data-sa="up"]').click()
        await shy.page.wait_for_timeout(600)
        await shy.shot('15-host-lobby', full=True)
        await tom.wait(' ms')
        await tom.page.wait_for_timeout(1200)
        await tom.shot('16-spieler-lobby', full=True)
        tom_rtt = server()['data']['status'][tom.uid].get('rtt')
        check(tom_rtt and tom_rtt >= 400, f'Toms Ping wird gemessen ({tom_rtt} ms)')
        await shy.page.locator('[data-action="quiz:rule"][data-rule="pickBy"][data-value="turn"]').first.click()  # Spielende wählen selbst (Standard: nur der Host)
        await shy.page.wait_for_timeout(250)
        await shy.click('Spiel starten')

        def st():
            return server()['data']['rooms'][qroom_id]['st']

        await lisa.wait('Du bist dran – wähl eine Frage!')
        s = st()
        check(s['order'] == [lisa.uid, tom.uid, mia.uid] and s['turn'] == lisa.uid, 'Festgelegte Reihenfolge bleibt, Lisa beginnt')
        await lisa.shot('17-board-dran')

        print('\n== Quiz: Auswahlfrage, falsch, Wegschnappen per Buzzer ==')
        await lisa.act('quiz:pick', b='0', c='0', r='2')
        for pl in (lisa, tom, mia, shy):
            await pl.wait('Was ist die Hauptstadt von Australien?')
        check(await shy.wait('Lösung (nur du)'), 'Host sieht die Lösung')
        for pl in (lisa, tom, mia):
            check(await pl.page.locator('.qoptions li.correct, .host-solution').count() == 0, f'{pl.name} sieht nicht, welche Option richtig ist')
        check('"correct"' not in json.dumps(st()), 'Im Spielstand steht nicht, welche Option richtig ist')
        await lisa.act('quiz:choose', i='0')
        await lisa.shot('18-auswahl')
        await lisa.click('Antwort abgeben')
        check(await shy.wait('App meint: falsch'), 'Host bekommt den Vorschlag „falsch“')
        await shy.shot('19-host-vorschlag')
        await shy.click('Übernehmen')
        await shy.page.wait_for_timeout(500)
        s = st()
        check(s['scores'][lisa.uid] == -150, f'Halber Abzug mit Minuspunkten: Lisa {s["scores"][lisa.uid]}')
        check(s['q']['stage'] == 'buzz', 'Danach Buzzer für die anderen')
        await mia.page.wait_for_selector('.buzzer.waiting', timeout=5000)
        await mia.shot('20-buzzer-countdown')
        check(await lisa.wait('Du hast bei dieser Frage schon geantwortet.'), 'Lisa darf nicht mehr buzzern')
        # Tom: langsames Internet, reagiert aber schneller (110 ms) als Mia (330 ms)
        await asyncio.gather(tom.page.evaluate(AUTO_PRESS, 110), mia.page.evaluate(AUTO_PRESS, 330))
        await tom.page.wait_for_timeout(300)
        await tom.shot('21-buzzer-gedrueckt')
        await tom.wait('Du antwortest!', timeout=8000)
        s = st()
        times = s['q']['buzz']['times']
        check(s['q']['answering'] == tom.uid, f'Tom gewinnt trotz langsamer Leitung (Reaktion {times.get(tom.uid)} ms gegen Mia {times.get(mia.uid)} ms, Ausgleich {s["q"]["buzz"]["window"]} ms)')
        check(times.get(tom.uid, 999) < times.get(mia.uid, 0), 'Gemessen wird die Reaktionszeit, nicht die Leitung')
        await mia.wait('Reaktionszeiten:')
        await tom.act('quiz:choose', i='1')
        await tom.shot('22-tom-antwortet')
        await tom.click('Antwort abgeben')
        check(await shy.wait('App meint: richtig'), 'Richtige Auswahl wird als richtig vorgeschlagen')
        await shy.click('Übernehmen')
        await shy.wait('Lösung allen zeigen')
        await shy.click('Lösung allen zeigen')
        check(await mia.wait('Lösung: Canberra'), 'Lösung erscheint bei allen')
        await mia.shot('23-loesung')
        s = st()
        check(s['scores'][tom.uid] == 300 and s['used']['0_0_2']['by'] == tom.uid, 'Tom bekommt 300 und das Feld ist seins')
        await shy.click('Zurück zum Board')
        await tom.wait('Du bist dran – wähl eine Frage!')
        check(st()['turn'] == tom.uid, 'Reihum: nach Lisa ist Tom dran')

        print('\n== Quiz: Buzzer-Frage, mündlich beantwortet ==')
        await shy.act('quiz:host-pick', b='0', c='1', r='1')
        await shy.wait('Buzzer öffnet in')
        await shy.click('Jetzt öffnen')
        await lisa.page.evaluate(AUTO_PRESS, 150)
        await shy.wait('antwortet', timeout=8000)
        await shy.shot('24-host-buzzer')
        await shy.page.locator('[data-action="quiz:quick"][data-ok="1"]').click()
        await shy.page.wait_for_timeout(500)
        check(st()['scores'][lisa.uid] == 50, 'Host gibt Lisa für die mündliche Antwort 200 (−150 + 200 = 50)')
        await shy.click('Zurück zum Board')
        await mia.wait('Du bist dran – wähl eine Frage!')

        print('\n== Quiz: Alle antworten gleichzeitig, Host korrigiert ==')
        await mia.act('quiz:pick', b='0', c='1', r='2')
        for pl, i in ((lisa, 1), (tom, 0), (mia, 1)):
            await pl.wait('Alle antworten!')
            if pl is mia:
                await shy.page.wait_for_timeout(600)
                g = st()['q'].get('given') or {}
                check(g == {lisa.uid: True, tom.uid: True}, f'Während der Antwortphase steht im Spielstand nur, wer abgegeben hat: {g}')
            await pl.act('quiz:choose', i=str(i))
            await pl.click('Antwort abgeben')
        check(await shy.wait('Vorschlag – du entscheidest'), 'Auswertung startet, sobald alle abgegeben haben')
        await mia.page.wait_for_selector('.stage-box .buzz-live li', timeout=5000)
        await mia.page.wait_for_timeout(300)
        n_seen = await mia.page.locator('.stage-box .buzz-live li').count()
        check(n_seen == 3, f'Beim Auswerten sehen alle, wer was geantwortet hat ({n_seen} Antworten)')
        await shy.page.locator(f'[data-action="quiz:verdict"][data-uid="{tom.uid}"][data-ok="1"]').click()
        await shy.page.wait_for_timeout(200)
        await shy.shot('25-host-alle-korrigiert')
        await shy.click('Übernehmen')
        await shy.page.wait_for_timeout(500)
        s = st()
        check(s['scores'] == {lisa.uid: 350, tom.uid: 600, mia.uid: 300}, f'Punkte nach Korrektur stimmen: {s["scores"]}')
        await shy.click('Zurück zum Board')
        await shy.page.wait_for_timeout(400)
        check(st()['turn'] == lisa.uid, 'Danach ist wieder Lisa dran')

        print('\n== Quiz: Moderation ==')
        await shy.page.locator(f'.host-player[data-uid="{mia.uid}"]').click()
        await shy.page.fill('.overlay input[name="score"]', '1000')
        await shy.page.locator('.overlay button[type="submit"]').click()
        await shy.page.wait_for_timeout(400)
        check(st()['scores'][mia.uid] == 1000, 'Host setzt Mias Punkte auf 1000')
        await shy.page.locator('[data-action="quiz:undo"]').click()
        await shy.confirm()
        await shy.page.wait_for_timeout(400)
        check(st()['scores'][mia.uid] == 300, 'Rückgängig stellt 300 wieder her')
        await shy.page.locator(f'.host-player[data-uid="{tom.uid}"]').click()
        await shy.page.locator('.overlay [data-sa="turn"]').click()
        await tom.wait('Du bist dran – wähl eine Frage!')
        check(st()['turn'] == tom.uid, 'Host nimmt Tom dran')

        print('\n== Quiz: Solo-Frage ohne Wegschnappen ==')
        await tom.act('quiz:pick', b='0', c='2', r='1')
        await tom.wait('Du antwortest!')
        await tom.page.fill('.answer-input', '5')
        await tom.page.locator('.answer-form button[type="submit"]').click()
        await shy.wait('App meint: falsch')
        await shy.click('Übernehmen')
        await shy.page.wait_for_timeout(500)
        s = st()
        check(s['q']['stage'] == 'closed' and s['scores'][tom.uid] == 500, f'Solo falsch: Frage zu, Tom 600 − 100 = {s["scores"][tom.uid]}')
        await shy.click('Zurück zum Board')

        print('\n== Quiz: Board wechseln, Host offline ==')
        await shy.act('quiz:board', b='1')
        check(await lisa.wait('Finale'), 'Spielende sehen das zweite Board')
        await lisa.page.wait_for_timeout(300)
        tiles = await lisa.page.locator('.qboard .tile.open').all_inner_texts()
        check('400' in tiles and '200' in tiles, f'Doppelte Punkte auf dem Finale-Board: {tiles}')
        await lisa.shot('26-board2')
        await mia.act('quiz:pick', b='1', c='0', r='0')
        await mia.wait('Du antwortest!')
        await mia.page.fill('.answer-input', 'gruen')
        await mia.shot('26b-texteingabe')
        await mia.page.locator('.answer-form button[type="submit"]').click()
        check(await shy.wait('App meint: richtig'), 'Texteingabe „gruen“ wird als „Grün“ erkannt')
        await shy.click('Übernehmen')
        await shy.page.wait_for_timeout(400)
        check(st()['scores'][mia.uid] == 500, 'Mia bekommt 200 (100 × 2 im Finale)')
        await shy.click('Zurück zum Board')
        await shy.shot('27-host-desktop')
        for pl in (lisa, tom, mia):
            html = await pl.page.content()
            check(not any(a in html for a in SECRET_ANSWERS), f'{pl.name}: nie gezeigte Fragen/Antworten tauchen nicht auf')
        data_json = json.dumps(server()['data'], ensure_ascii=False)
        check(not any(a in data_json for a in SECRET_ANSWERS), 'Nicht aufgedeckte Fragen liegen nirgends auf dem Server')
        r1 = await lisa.page.evaluate(CHEAT, [f'inputs/{qroom_id}', None])
        r2 = await lisa.page.evaluate(CHEAT, [f'inputs/{qroom_id}/{tom.uid}', None])
        r3 = await lisa.page.evaluate(CHEAT, [f'rooms/{qroom_id}/st/scores/{lisa.uid}', 99999])
        check(r1 == r2 == r3 == 'PERMISSION_DENIED', f'Spielende können Eingaben anderer nicht lesen und Punkte nicht ändern ({r1}, {r2}, {r3})')

        await shy.page.close()
        check(await lisa.wait('ist gerade offline', timeout=12000), 'Spielende sehen, dass der Host offline ist')
        shy.page = await shy.ctx.new_page()
        await shy.page.goto(URL)
        check(await shy.wait('Punkte und Reihenfolge'), 'Host kommt zurück und kann weitermachen')
        await shy.page.wait_for_timeout(800)
        check('ist gerade offline' not in await lisa.text(), 'Hinweis verschwindet wieder')

        print('\n== Quiz: Ende ==')
        await shy.click('Spiel beenden')
        await shy.confirm()
        for pl in (lisa, tom, mia):
            check(await pl.wait('Endstand'), f'{pl.name} sieht den Endstand')
        body = await mia.text()
        check('Gleichstand: Tom und du mit 500 Punkten' in body or 'Gleichstand: du und Tom mit 500 Punkten' in body, 'Gleichstand wird erkannt')
        await mia.shot('28-endstand', full=True)
        await shy.click('Raum schließen')
        await shy.confirm()
        check(await tom.wait('Der Raum wurde geschlossen.'), 'Raum geschlossen')
        await shy.page.wait_for_timeout(500)
        d = server()['data']
        check(qroom_id not in d.get('rooms', {}) and qroom_id not in d.get('inputs', {}), 'Quiz-Raum und Eingaben gelöscht')

        print('\n== Fehler in den Browsern ==')
        for pl in (shy, lisa, tom, mia, eve):
            errs = [e for e in pl.errors if 'PERMISSION_DENIED' not in e and 'Permission denied' not in e]
            check(not errs, f'{pl.name}: keine JavaScript-Fehler {errs[:3]}')
        await browser.close()

    print(f'\n{checks - len(problems)} von {checks} Prüfungen ok')
    if problems:
        print('PROBLEME:')
        for pr in problems:
            print(' -', pr)
        sys.exit(1)


asyncio.run(main())
# Exit-Code 1, wenn eine Prüfung gescheitert ist (run-e2e.sh wertet das aus)
sys.exit(1 if problems else 0)

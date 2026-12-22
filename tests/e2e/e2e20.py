# Fair-Play (2.13): Fenster verlassen wird beim Host angezeigt, die Frage verschwimmt, Kopieren und
# Rechtsklick sind aus, mehrere Bildschirme werden gemeldet; alles einzeln abschaltbar.
import asyncio, base64, json, os, sys, urllib.request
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
        if getattr(self, 'multi', False):
            await self.ctx.add_init_script("Object.defineProperty(Screen.prototype, 'isExtended', { get: () => true, configurable: true });")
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



IMG = base64.b64encode(open(common.fixture('katze.png'), 'rb').read()).decode()
MAKE = """async ([b64]) => {
  const M = await import('/app/games/quiz/media.js');
  const L = await import('/app/games/quiz/library.js');
  const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const rec = await M.putFile({ blob: new Blob([bin], { type: 'image/png' }), name: 'katze.png', mime: 'image/png' });
  const media = { file: rec.id, kind: 'image', name: 'katze.png' };
  const raw = { title: 'Fair-Play-Test', boards: [{ title: 'Eins', categories: [
    { name: 'Wissen', questions: [100, 200, 300].map((value, i) => ({ value, question: `Frage Nummer ${i + 1}?`, answer: 'A', mode: 'buzzer' })) },
    { name: 'Bilder', questions: [{ value: 100, question: 'Welches Tier ist das?', answer: 'Katze', mode: 'buzzer', media }] },
  ] }] };
  const { quiz } = L.validateQuiz(raw);
  L.saveQuiz(quiz);
  return quiz.id;
}"""

AWAY = "() => { document.hasFocus = () => false; window.dispatchEvent(new Event('blur')); }"
BACK = "() => { document.hasFocus = () => true; window.dispatchEvent(new Event('focus')); }"


ROW_WAIT = """([uid, pat]) => { const r = document.querySelector('.host-players .hp[data-uid="' + uid + '"]'); return !!r && new RegExp(pat).test(r.innerText); }"""


async def row_wait(host, pl, pat, timeout=5000):
    try:
        await host.page.wait_for_function(ROW_WAIT, arg=[pl.uid, pat], timeout=timeout)
        return True
    except Exception:
        return False


async def row_text(host, pl):
    return await host.page.locator(f'.host-players .hp[data-uid="{pl.uid}"]').inner_text()


async def main():
    urllib.request.urlopen(BASE + '/__reset').read()
    async with async_playwright() as p:
        browser = await p.chromium.launch(**common.CHROME, args=['--autoplay-policy=no-user-gesture-required'])
        shy, lisa, mia = Player('Shy', browser), Player('Lisa', browser), Player('Mia', browser, 1366, 768)
        mia.multi = True
        await shy.open(setup=True)
        await lisa.open()
        await mia.open()
        qid = await shy.page.evaluate(MAKE, [IMG])
        await shy.page.get_by_role('button', name='Quiz hosten').first.click()
        await shy.wait('Fair-Play-Test')
        await shy.act('quiz:host', id=qid)
        await shy.wait('Dein Raum ist offen')
        for pl in (lisa, mia):
            await pl.wait('Fair-Play-Test')
            await pl.page.locator('[data-action="join-room"]').first.click()
            await pl.wait('Warte, bis das Spiel startet.')
        print('\n== Regeln ==')
        check(await lisa.wait('Fair-Play: Wer während einer Frage das Quiz-Fenster verlässt'), 'Spielende sehen die Fair-Play-Regeln in der Lobby')
        check(await lisa.wait('Fragen lassen sich nicht markieren, kopieren oder per Rechtsklick suchen'), 'und den Kopierschutz')
        await shy.act('quiz:start')
        await lisa.wait('Wissen')

        print('\n== Fenster verlassen: Frage verschwimmt, Host sieht es ==')
        await shy.act('quiz:host-pick', b='0', c='0', r='0')
        await lisa.wait('Frage Nummer 1?')
        await lisa.page.wait_for_timeout(400)
        await lisa.page.evaluate(AWAY)
        await lisa.page.wait_for_timeout(200)
        info = await lisa.page.evaluate("""() => { const q = document.querySelector('.view-quiz-play [data-slot="qcard"]');
          return { cls: document.body.classList.contains('fair-away'), filter: getComputedStyle(q.firstElementChild).filter, text: getComputedStyle(q, '::after').content }; }""")
        check(info['cls'] and 'blur' in info['filter'], f'Frage verschwimmt ({info["filter"]})')
        check('Zurück zum Quiz' in info['text'] and 'Shy sieht, wie lange du weg warst' in info['text'], 'Hinweis über der Frage: zurück zum Quiz, Shy sieht es')
        await lisa.page.screenshot(path=f'{SHOTS}/verschwommen-lisa.png')
        ok = await row_wait(shy, lisa, 'gerade weg')
        check(ok, 'Host sieht „gerade weg“ bei Lisa')
        await lisa.page.wait_for_timeout(1700)
        await lisa.page.evaluate(BACK)
        await lisa.page.wait_for_timeout(200)
        check(not await lisa.page.evaluate("document.body.classList.contains('fair-away')"), 'Zurück: Frage wieder scharf')
        ok = await row_wait(shy, lisa, '[0-9]+ s weg')
        t = await row_text(shy, lisa)
        check(ok and 'gerade weg' not in t, f'Host sieht, wie lange Lisa weg war ({" ".join(t.split())})')
        # Kurzes Wegklicken (unter 0,5 s) zählt nicht
        await lisa.page.evaluate(AWAY)
        await lisa.page.wait_for_timeout(150)
        await lisa.page.evaluate(BACK)
        await lisa.page.wait_for_timeout(300)
        dbg = await lisa.page.evaluate("async () => (await import('/app/games/quiz/fair.js')).fairDebug()")
        check(dbg['n'] == 1 and dbg['away'] >= 1500, f'Kurzes Wegklicken zählt nicht ({dbg})')
        # Klick in ein eingebettetes Video/Frame zählt nicht: blur, aber die Seite hat den Fokus noch
        await lisa.page.evaluate("() => window.dispatchEvent(new Event('blur'))")
        await lisa.page.wait_for_timeout(700)
        dbg2 = await lisa.page.evaluate("async () => (await import('/app/games/quiz/fair.js')).fairDebug()")
        check(not dbg2['out'] and dbg2['n'] == 1, 'Fokus bleibt in der Seite (z. B. YouTube-Video): zählt nicht')

        print('\n== Kopierschutz und Rechtsklick ==')
        info = await lisa.page.evaluate("""() => { const q = document.querySelector('.view-quiz-play [data-slot="qcard"]');
          const ev = new MouseEvent('contextmenu', { bubbles: true, cancelable: true }); q.dispatchEvent(ev);
          return { sel: getComputedStyle(q).userSelect, menu: ev.defaultPrevented }; }""")
        check(info['sel'] == 'none', 'Frage lässt sich nicht markieren')
        check(info['menu'], 'Rechtsklick auf der Frage ist aus (kein „Mit Google Lens suchen“)')
        check(await lisa.wait('Rechtsklick ist während einer Frage aus.'), 'Hinweis zum Rechtsklick')

        print('\n== Mehrere Bildschirme ==')
        ok = await row_wait(shy, mia, 'mehrere Bildschirme', 6000)
        check(ok, 'Mia (zwei Bildschirme) ist beim Host markiert')
        check('mehrere Bildschirme' not in await row_text(shy, lisa), 'Lisa (ein Bildschirm) nicht')
        await shy.page.locator('.host-players').screenshot(path=f'{SHOTS}/host-liste.png')

        print('\n== Nach der Frage: Zusammenfassung ==')
        await shy.act('quiz:skip')
        await shy.wait('Fair-Play bei dieser Frage')
        box = await shy.page.locator('.fair-note').inner_text()
        check('Lisa' in box and 'in einem anderen Fenster' in box and 'Mia' not in box, f'Host: Lisa war weg, Mia nicht ({" ".join(box.split())[:120]})')
        check(not await lisa.page.evaluate("document.body.classList.contains('fair-copy')"), 'Nach der Frage: wieder alles normal')
        await shy.page.locator('.stage-box').screenshot(path=f'{SHOTS}/host-zusammenfassung.png')
        await shy.act('quiz:back')

        print('\n== Bild: nicht ziehen ==')
        await shy.act('quiz:host-pick', b='0', c='1', r='0')
        await lisa.page.wait_for_selector('.view-quiz-play [data-slot="qcard"] .qmedia.image img[src]', timeout=20000)
        drag = await lisa.page.evaluate("""() => { const i = document.querySelector('.view-quiz-play [data-slot="qcard"] img');
          const ev = new DragEvent('dragstart', { bubbles: true, cancelable: true }); i.dispatchEvent(ev); return ev.defaultPrevented; }""")
        check(drag, 'Bild der Frage lässt sich nicht in eine Suche ziehen')
        await shy.act('quiz:skip')
        await shy.wait('Zurück zum Board')
        await shy.act('quiz:back')

        print('\n== Regeln aus ==')
        await shy.page.locator('[data-slot="rules-wrap"] summary').click()
        for rule in ('fairBlur', 'fairCopy'):
            await shy.page.locator(f'[data-action="quiz:rule"][data-rule="{rule}"]').click()
            await shy.page.wait_for_timeout(300)
        rules = next(r['st']['rules'] for r in server()['data']['rooms'].values() if r.get('game') == 'quiz')
        check(rules.get('fairBlur') is False and rules.get('fairCopy') is False and rules.get('fairWatch') is not False, 'Verschwimmen und Kopierschutz aus, Anzeige an')
        await shy.act('quiz:host-pick', b='0', c='0', r='1')
        await lisa.wait('Frage Nummer 2?')
        await lisa.page.wait_for_timeout(300)
        await lisa.page.evaluate(AWAY)
        await lisa.page.wait_for_timeout(300)
        check(not await lisa.page.evaluate("document.body.classList.contains('fair-away')"), 'Ohne Verschwimmen: Frage bleibt scharf')
        await lisa.page.evaluate(BACK)
        copied = await lisa.page.evaluate("""() => { const h = document.querySelector('.view-quiz-play [data-slot="qcard"] .qtext, .view-quiz-play [data-slot="qcard"] h2, .view-quiz-play [data-slot="qcard"] [data-slot="qhead"] *');
          const t = [...document.querySelectorAll('.view-quiz-play [data-slot="qcard"] *')].find((e) => e.children.length === 0 && e.textContent.includes('Frage Nummer 2'));
          const r = document.createRange(); r.selectNodeContents(t); const s = getSelection(); s.removeAllRanges(); s.addRange(r);
          const ev = new ClipboardEvent('copy', { bubbles: true, cancelable: true }); t.dispatchEvent(ev); return { prevented: ev.defaultPrevented, sel: String(s) }; }""")
        check(not copied['prevented'] and 'Frage Nummer 2' in copied['sel'], 'Ohne Kopierschutz: Kopieren geht')
        ok = await row_wait(shy, lisa, 'kopiert')
        check(ok, 'Host sieht trotzdem, dass Lisa kopiert hat')

        for pl in (shy, lisa, mia):
            check(not pl.errors, f'{pl.name}: keine Fehler {pl.errors[:2]}')
        await browser.close()
    print(f'\n{checks} Prüfungen, {len(problems)} Probleme')
    for pr in problems:
        print('  -', pr)


os.makedirs(SHOTS, exist_ok=True)
asyncio.run(main())
# Exit-Code 1, wenn eine Prüfung gescheitert ist (run-e2e.sh wertet das aus)
sys.exit(1 if problems else 0)

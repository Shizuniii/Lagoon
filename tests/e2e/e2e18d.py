# Effekte aus Dateien: Countdown, dessen letzter Ton genau beim Öffnen des Buzzers kommt (auch wenn
# die Zeit nur für einen Teil reicht, nie mitten in einem Ton), „Jetzt öffnen“ bricht ihn ab,
# Gebuzzert- und Joker-Ton, Joker-Runde = nur der Schlusston.
import asyncio, json, sys, urllib.request
from playwright.async_api import async_playwright

import common

BASE = common.BASE
URL = BASE + '/app/?dev'
CODE = 'Pizza-Drache-Wolke-42'
problems, checks = [], 0

# Jede gestartete Buffer-Quelle mitschreiben (nur die Effekte aus Dateien nutzen welche).
SPY = """
window.__src = [];
window.__openAt = null;
const st0 = AudioBufferSourceNode.prototype.start;
AudioBufferSourceNode.prototype.start = function (when = 0, offset = 0, ...rest) {
  const c = this.context;
  const rec = { when, offset, ctxNow: c.currentTime, perf: performance.now(), dur: this.buffer ? this.buffer.duration : 0,
    lat: c.outputLatency || c.baseLatency || 0, stopped: null, live: !(c instanceof OfflineAudioContext) };
  this.__rec = rec;
  window.__src.push(rec);
  return st0.call(this, when, offset, ...rest);
};
const sp0 = AudioBufferSourceNode.prototype.stop;
AudioBufferSourceNode.prototype.stop = function (...a) {
  if (this.__rec) this.__rec.stopped = this.context.currentTime;
  return sp0.apply(this, a);
};
window.__mo = new MutationObserver(() => {
  if (window.__openAt == null && document.querySelector('.buzzer.open')) window.__openAt = performance.now();
  if (!document.querySelector('[data-buzzer]')) window.__openAt = null;
});
window.__mo.observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
"""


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
        await self.ctx.add_init_script(SPY)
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

    async def src(self):
        return await self.page.evaluate('() => window.__src.filter((r) => r.live)')

    async def clear(self):
        await self.page.evaluate('() => { window.__src.length = 0; }')


LONG = 'Welche Stadt ist die Hauptstadt von Frankreich, liegt an der Seine, hat den Eiffelturm, den Louvre und Notre-Dame und wird oft die Stadt der Liebe genannt?'
RAW = {
    'title': 'Countdown-Test',
    'boards': [{'title': 'Eins', 'categories': [
        {'name': 'Buzzer', 'questions': [
            {'value': 100, 'question': LONG, 'answer': 'Paris', 'mode': 'buzzer'},
            {'value': 200, 'question': 'Größter Planet?', 'answer': 'Jupiter', 'mode': 'buzzer'},
        ]},
    ]}],
}
IMPORT = """async (raw) => {
  const L = await import('/app/games/quiz/library.js');
  const { quiz } = L.validateQuiz(raw);
  L.saveQuiz(quiz);
  return quiz.id;
}"""

# Wann der letzte Ton einer aufgezeichneten Quelle aus dem Lautsprecher kommt (performance.now)
def heard(rec, last):
    return rec['perf'] + (rec['when'] - rec['ctxNow'] + (last - rec['offset']) + rec['lat']) * 1000


async def main():
    urllib.request.urlopen(BASE + '/__reset').read()
    async with async_playwright() as p:
        browser = await p.chromium.launch(**common.CHROME, args=['--autoplay-policy=no-user-gesture-required'])
        shy, lisa = Player('Shy', browser), Player('Lisa', browser)
        await shy.open(setup=True)
        await lisa.open()
        await lisa.page.mouse.click(5, 5)  # Ton freigeben
        await lisa.page.wait_for_timeout(800)

        print('\n== Dateien ==')
        info = await lisa.page.evaluate("""async () => {
          const U = await import('/app/core/ui.js');
          const out = {};
          for (const n of Object.keys(U.SAMPLES)) {
            const d = await U.loadSample(n);
            out[n] = d && { dur: d.buf.duration, hits: d.hits, peak: d.buf.getChannelData(0).reduce((m, v) => Math.max(m, Math.abs(v)), 0) };
          }
          return out;
        }""")
        print('   ', json.dumps(info))
        cd = info['countdown']
        check(cd and len(cd['hits']) == 4, f'Countdown: vier Töne erkannt ({cd and [round(h, 3) for h in cd["hits"]]})')
        last = cd['hits'][-1]
        check(abs(last - 3.008) < 0.02, f'Letzter Ton bei {last:.3f} s – wie in der Datei (kein Versatz beim Dekodieren)')
        check(all(0.95 < b - a < 1.05 for a, b in zip(cd['hits'], cd['hits'][1:])), 'Töne im Sekundentakt')
        check(info['buzz'] and 0.9 < info['buzz']['dur'] < 1.3 and info['joker'] and 1.0 < info['joker']['dur'] < 1.4, 'Gebuzzert- und Joker-Ton geladen, kurz')
        check(all(0.05 < v['peak'] < 0.99 for v in info.values()), 'Nichts übersteuert')

        print('\n== Countdown auf den Öffnungs-Zeitpunkt ==')
        for ms in (6000, 3008, 2540, 1500, 1000, 400, 120, 0):
            await lisa.clear()
            await lisa.page.evaluate('async (ms) => { const U = await import("/app/core/ui.js"); window.__stop = U.countdownSound(ms); window.__t0 = performance.now(); }', ms)
            recs = await lisa.src()
            t0 = await lisa.page.evaluate('() => window.__t0')
            if not recs:
                check(False, f'{ms} ms: kein Ton')
                continue
            r = recs[0]
            err = heard(r, last) - (t0 + ms)
            # sauber: am Anfang, kurz vor einem Ton, oder höchstens 30 ms in einen gerade begonnenen Ton hinein
            clean = r['offset'] == 0 or any(-0.005 <= r['offset'] - h < 0.03 for h in cd['hits'])
            first = max(i for i in range(4) if cd['hits'][i] - 0.005 <= r['offset'] + 1e-9) if r['offset'] > 0 else 0
            # Bei 0 ms kann der Ton nicht früher kommen als jetzt plus Ausgabe-Verzögerung
            ok = (0 <= err < r['lat'] * 1000 + 8) if ms == 0 else abs(err) < 15
            check(ok and clean, f'{ms:5d} ms vorher: letzter Ton {err:+.1f} ms daneben, beginnt bei Ton {first + 1} (Stelle {r["offset"]:.3f} s, Ausgabe {r["lat"] * 1000:.0f} ms)')
            await lisa.page.evaluate('() => window.__stop()')
        recs = await lisa.src()
        check(recs and recs[0]['stopped'] is not None, 'Abbrechen hält den Ton an')
        await lisa.clear()
        await lisa.page.evaluate('async () => { const U = await import("/app/core/ui.js"); U.playFx("jround"); }')
        recs = await lisa.src()
        check(recs and abs(recs[0]['offset'] - (last - 0.004)) < 0.002, 'Joker-Runde: nur der Schlusston')
        await lisa.clear()
        await lisa.page.evaluate('async () => { const U = await import("/app/core/ui.js"); U.store.set("sound", false); window.__stop = U.countdownSound(3000); U.store.set("sound", true); }')
        check(not await lisa.src(), 'Effekte aus: kein Countdown')

        print('\n== Im Spiel: lange Frage → ganzer Countdown ==')
        qid = await shy.page.evaluate(IMPORT, RAW)
        await shy.page.get_by_role('button', name='Quiz hosten').first.click()
        await shy.wait('Countdown-Test')
        await shy.page.locator(f'[data-action="quiz:host"][data-id="{qid}"]').first.click()
        await shy.wait('Dein Raum ist offen')
        await lisa.wait('Countdown-Test')
        await lisa.page.locator('[data-action="join-room"]').first.click()
        await lisa.wait('Warte, bis das Spiel startet.')
        await shy.page.locator('[data-action="quiz:start"]').click()
        await lisa.wait('Buzzer')
        await lisa.clear()
        await shy.clear()
        await shy.page.locator('[data-action="quiz:host-pick"][data-b="0"][data-c="0"][data-r="0"]').click()
        await lisa.page.wait_for_function('() => window.__openAt != null', timeout=15000)
        opened = await lisa.page.evaluate('() => window.__openAt')
        recs = [r for r in await lisa.src() if r['dur'] > 3]
        check(len(recs) == 1, 'Ein Countdown bei Lisa')
        if recs:
            r = recs[0]
            lead = r['when'] - r['ctxNow']
            check(r['offset'] == 0 and lead > 3, f'Ganzer Countdown: beginnt {lead:.1f} s nach dem Erscheinen der Frage')
            d = heard(r, last) - opened
            check(abs(d) < 40, f'Letzter Ton und Aufleuchten des Buzzers fallen zusammen ({d:+.0f} ms)')
        check(not [r for r in await shy.src() if r['dur'] > 3], 'Der Host hört keinen Countdown')
        await lisa.clear()
        await lisa.page.wait_for_timeout(300)
        await lisa.page.locator('[data-buzzer]').click()
        await lisa.page.wait_for_timeout(300)
        recs = await lisa.src()
        check(len(recs) == 1 and 0.9 < recs[0]['dur'] < 1.3, 'Gebuzzert: TV-Show-Ton')
        await shy.wait('Lisa')
        await shy.page.wait_for_selector('[data-action="quiz:skip"]', timeout=8000)
        await shy.page.locator('[data-action="quiz:skip"]').first.click()
        if await shy.page.locator('.overlay [data-sa="ok"]').count():
            await shy.page.locator('.overlay [data-sa="ok"]').click()
        await shy.wait('Zurück zum Board')
        await shy.page.locator('[data-action="quiz:back"]').click()

        print('\n== Kurze Frage, Host tippt „Jetzt öffnen“ ==')
        await lisa.page.wait_for_timeout(800)
        await lisa.clear()
        await shy.page.locator('[data-action="quiz:host-pick"][data-b="0"][data-c="0"][data-r="1"]').click()
        await lisa.page.wait_for_function('() => window.__src.some((r) => r.live && r.dur > 3)', timeout=8000)
        r = [x for x in await lisa.src() if x['dur'] > 3][0]
        hits = [h - 0.004 for h in cd['hits']]
        check(r['offset'] > 0.5 and any(abs(r['offset'] - h) < 0.002 for h in hits), f'Zu wenig Zeit für alles: setzt bei einem späteren Ton ein (Stelle {r["offset"]:.3f} s)')
        await shy.page.locator('[data-action="quiz:open-now"]').click()
        await lisa.page.wait_for_function('() => window.__openAt != null', timeout=6000)
        opened = await lisa.page.evaluate('() => window.__openAt')
        recs = [x for x in await lisa.src() if x['dur'] > 3]
        check(recs[0]['stopped'] is not None, 'Der laufende Countdown hört auf')
        fin = recs[-1] if len(recs) > 1 else None
        check(fin and abs(fin['offset'] - (last - 0.004)) < 0.002, 'Statt dessen sofort der Schlusston')
        if fin:
            d = heard(fin, last) - opened
            check(abs(d) < 60, f'Schlusston kommt mit dem Aufleuchten ({d:+.0f} ms)')

        for pl in (shy, lisa):
            check(not pl.errors, f'{pl.name}: keine Fehler {pl.errors[:2]}')
        await browser.close()
    print(f'\n{checks} Prüfungen, {len(problems)} Probleme')
    for pr in problems:
        print('  -', pr)


asyncio.run(main())
# Exit-Code 1, wenn eine Prüfung gescheitert ist (run-e2e.sh wertet das aus)
sys.exit(1 if problems else 0)

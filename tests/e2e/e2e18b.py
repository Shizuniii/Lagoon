# Musik synchron über ein Stückende hinweg: weicher Übergang ins gemeinsame nächste Stück, kein Hin und Her.
import asyncio, sys
from playwright.async_api import async_playwright

import common

BASE = common.BASE
problems, checks = [], 0


def check(cond, msg):
    global checks
    checks += 1
    print(('  ✓ ' if cond else '  ✗ ') + msg)
    if not cond:
        problems.append(msg)


async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch(**common.CHROME, args=['--autoplay-policy=no-user-gesture-required'])
        page = await browser.new_page()
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        await page.goto(BASE + '/app/manifest.webmanifest')
        res = await page.evaluate("""async () => {
          const U = await import('/app/core/ui.js');
          const M = await import('/app/core/music.js');
          U.unlockAudio();
          await new Promise((r) => setTimeout(r, 300));
          const list = M.tracksOf('category');
          const first = M.locate(list, 'grenz', 0);
          const dur = M.slotLen(list.find((t) => t.id === first.id));
          const p0 = dur - 4;
          const t0 = performance.now();
          const keys = [];
          while (performance.now() - t0 < 9000) {
            M.setMusic('category', { pos: p0 + (performance.now() - t0) / 1000, seed: 'grenz' });
            const s = M.musicState();
            if (s.key && keys[keys.length - 1] !== s.key) keys.push(s.key);
            await new Promise((r) => setTimeout(r, 250));
          }
          const s = M.musicState();
          const second = M.locate(list, 'grenz', dur + 1);
          return { keys, log: s.log, id: s.id, t: s.t, expect: second.id, shared: s.shared - dur, playing: s.playing };
        }""")
        print('   ', res['keys'], res['id'], round(res['t'], 2), 'erwartet', res['expect'], round(res['shared'], 2))
        print('\n'.join('      ' + x for x in res['log']))
        check(res['keys'] == ['0:0', '0:1'], 'Erst das erste, dann das zweite Stück – ohne Hin und Her')
        check(res['id'] == res['expect'] and res['playing'], 'Das nächste Stück ist das gemeinsame nächste')
        check(abs(res['t'] - res['shared']) < 1.0, f'Und läuft an der gemeinsamen Stelle ({res["t"]:.1f} / {res["shared"]:.1f})')
        check(not any('anderes Stück' in x or 'nachgestellt' in x for x in res['log']), 'Kein Nachstellen nötig')
        check(not errors, f'keine Fehler {errors[:2]}')
        await browser.close()
    print(f'\n{checks} Prüfungen, {len(problems)} Probleme')


asyncio.run(main())
# Exit-Code 1, wenn eine Prüfung gescheitert ist (run-e2e.sh wertet das aus)
sys.exit(1 if problems else 0)

# Quizwand 2.6: Teams (alle richtig, gleiche Antwort, Buzzer-Staffel), versteckte Joker,
# Timer nachträglich, Endspurt, Rangliste/Stufen, Königsbonus, Duelle (Aufzählung + Frage), Editor.
import asyncio, json, os, sys, urllib.request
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


QUIZ = {
    'title': 'Team-Test',
    'defaultMode': 'turn',
    'duels': {
        'lists': [{'title': 'Farben', 'items': ['Rot', 'Blau', 'Grün', 'Gelb'], 'seconds': 10}],
        'questions': [{'type': 'text', 'question': 'Hauptstadt von Italien?', 'answer': 'Rom'}],
    },
    'boards': [{
        'title': 'Eins',
        'categories': [
            {'name': 'Teams', 'team': 'all', 'questions': [
                {'value': 100, 'question': 'Hauptstadt von Frankreich?', 'answer': 'Paris'},
                {'value': 200, 'question': 'Lieblingsfarbe?', 'team': 'same', 'prize': 'duel'},
            ]},
            {'name': 'Staffel', 'questions': [
                {'value': 100, 'question': 'Größter Planet?', 'answer': 'Jupiter', 'team': 'relay'},
                {'value': 200, 'question': 'Pikachu-Nummer?', 'answer': '25', 'mode': 'buzzer'},
            ]},
            {'name': 'Schätzen', 'questions': [
                {'value': 100, 'question': 'Wie viele Beine haben 25 Spinnen?', 'type': 'estimate', 'number': 200, 'mode': 'all', 'scoring': 'rank'},
                {'value': 100, 'question': 'Wie hoch ist der Eiffelturm in Metern?', 'type': 'estimate', 'number': 330, 'mode': 'all', 'scoring': 'tiers',
                 'tiers': {'mode': 'pct', 'steps': [{'d': 10, 'p': 100}, {'d': 20, 'p': 50}]}},
            ]},
        ],
    }],
}

IMPORT = """async (raw) => {
  const L = await import('/app/games/quiz/library.js');
  const { quiz, errors } = L.validateQuiz(raw);
  L.saveQuiz(quiz);
  return { id: quiz.id, errors };
}"""


class Player:
    def __init__(self, name, browser, w=1440):
        self.name, self.browser, self.errors, self.w = name, browser, [], w
        self.ctx = self.page = None

    @property
    def uid(self):
        return next((u for u, m in server()['data'].get('members', {}).items() if m['name'] == self.name), None)

    async def open(self):
        self.ctx = await self.browser.new_context(viewport={'width': self.w, 'height': 900 if self.w > 700 else 844}, service_workers='block', locale='de-DE')
        self.page = await self.ctx.new_page()
        self.page.on('pageerror', lambda e: self.errors.append(str(e)))
        self.page.on('console', lambda m: m.type == 'error' and 'ERR_' not in m.text and 'PERMISSION' not in m.text and self.errors.append(m.text))
        await self.page.goto(URL)

    async def wait(self, s, timeout=10000):
        try:
            await self.page.wait_for_function('s => document.body.innerText.includes(s)', arg=s, timeout=timeout)
            return True
        except Exception:
            body = (await self.page.inner_text('body'))[:500]
            problems.append(f'{self.name}: "{s}" erschien nicht. Seite: {body!r}')
            print(f'  ✗ {self.name}: wartete vergeblich auf "{s}"')
            return False

    async def has(self, s):
        return s in await self.page.inner_text('body')

    async def act(self, action, **data):
        sel = f'[data-action="{action}"]' + ''.join(f'[data-{k}="{v}"]' for k, v in data.items())
        await self.page.locator(sel).first.click()

    async def answer(self, text):
        await self.page.wait_for_selector('[data-form="quiz-answer"] .answer-input', timeout=8000)
        await self.page.fill('[data-form="quiz-answer"] .answer-input', text)
        await self.page.press('[data-form="quiz-answer"] .answer-input', 'Enter')

    async def shot(self, name):
        await self.page.screenshot(path=f'{SHOTS}/{name}.png', full_page=True)


async def main():
    urllib.request.urlopen(BASE + '/__reset').read()
    async with async_playwright() as p:
        browser = await p.chromium.launch(**common.CHROME)
        shy = Player('Shy', browser, 1280)
        lisa, tom, mia, ben = Player('Lisa', browser), Player('Tom', browser, 390), Player('Mia', browser), Player('Ben', browser)
        players = (lisa, tom, mia, ben)
        await shy.open()
        await shy.wait('Gruppe einrichten')
        await shy.page.fill('input[name=code]', CODE)
        await shy.page.fill('input[name=name]', 'Shy')
        await shy.page.click('button[type=submit]')
        await shy.wait('Was spielen wir?')
        for pl in players:
            await pl.open()
            await pl.wait('Gruppe beitreten')
            await pl.page.fill('input[name=code]', CODE)
            await pl.page.fill('input[name=name]', pl.name)
            await pl.page.click('button[type=submit]')
            await pl.wait('Was spielen wir?')

        print('\n== Editor: Teams, versteckter Joker, Stufen, Duelle ==')
        res = await shy.page.evaluate(IMPORT, QUIZ)
        qid = res['id']
        check(not res['errors'], f'Import ohne Fehler ({res["errors"]})')
        await shy.page.get_by_role('button', name='Quiz hosten').first.click()
        await shy.wait('Team-Test')
        await shy.act('quiz:edit', id=qid)
        await shy.wait('Team-Fragen auf diesem Board')
        cat_team = await shy.page.locator('.ecat .ecat-team').count()
        check(cat_team == 1, 'Kategorie „Teams“ zeigt das Team-Zeichen')
        check(await shy.page.locator('.ebadge.prize').count() == 1, 'Feld mit verstecktem Joker ist markiert')
        await shy.act('quiz:e-question', c='0', r='1')
        await shy.wait('Versteckter Joker hinter dieser Frage')
        check(await shy.page.locator('select[name="prize"]').input_value() == 'duel', 'Frage-Editor: Duell-Joker ausgewählt')
        check(await shy.page.locator('select[name="team"]').input_value() == 'same', 'Frage-Editor: Team-Art „Gleiche Antwort“')
        check(await shy.page.locator('select[name="mode"]').is_disabled(), 'Bei Team-Fragen ist „Wer antwortet“ gesperrt')
        await shy.page.locator('.overlay [data-sa="done"]').click()
        await shy.act('quiz:e-question', c='2', r='1')
        await shy.wait('Stufen – je näher, desto mehr Punkte')
        check(await shy.page.locator('input[name="tierD1"]').input_value() == '20', 'Stufen-Editor zeigt die Stufen')
        await shy.page.locator('.overlay [data-sa="tier-add"]').click()
        check(await shy.page.locator('input[name="tierD2"]').count() == 1, 'Stufe hinzufügen geht')
        await shy.page.fill('input[name="tierD2"]', '40')
        await shy.page.fill('input[name="tierP2"]', '10')
        await shy.page.locator('.overlay [data-sa="done"]').click()
        await shy.page.wait_for_timeout(300)
        saved = await shy.page.evaluate(f"() => JSON.parse(localStorage.getItem('wbi:quizzes')).find(q => q.id === '{qid}').boards[0].categories[2].questions[1].tiers")
        check(saved and len(saved['steps']) == 3 and saved['steps'][2] == {'d': 40, 'p': 10}, f'Stufen gespeichert: {saved}')
        await shy.page.select_option('select[data-e="boardTeam"]', 'count')
        await shy.page.wait_for_timeout(600)
        bt = await shy.page.evaluate(f"() => JSON.parse(localStorage.getItem('wbi:quizzes')).find(q => q.id === '{qid}').boards[0].team")
        check(bt == 'count', 'Board-Team-Einstellung gespeichert')
        await shy.page.select_option('select[data-e="boardTeam"]', '')
        await shy.page.wait_for_timeout(600)
        await shy.act('quiz:e-duels')
        await shy.wait('Aufzählungen')
        check(await shy.page.locator('textarea[data-d="litems"]').first.input_value() == 'Rot\nBlau\nGrün\nGelb', 'Duelle: gespeicherte Aufzählung')
        await shy.act('quiz:dl-add')
        await shy.page.locator('input[data-d="ltitle"]').nth(1).fill('Planeten')
        await shy.page.locator('textarea[data-d="litems"]').nth(1).fill('Merkur\nVenus\nErde\nVenus\n')
        await shy.act('quiz:dq-add')
        await shy.page.locator('[data-action="quiz:dq-type"][data-i="1"][data-type="choice"]').click()
        await shy.page.locator('textarea[data-d="qtext"]').nth(1).fill('Welche Farbe hat die Sonne?')
        for i, t in enumerate(['Blau', 'Gelb', 'Grün']):
            await shy.page.locator(f'input[data-d="qopt"][data-i="1"][data-o="{i}"]').fill(t)
        await shy.page.locator('input[data-d="qcorrect"][data-i="1"][value="1"]').check()
        await shy.page.wait_for_timeout(600)
        duels = await shy.page.evaluate(f"() => JSON.parse(localStorage.getItem('wbi:quizzes')).find(q => q.id === '{qid}').duels")
        check(duels['lists'][1] == {'title': 'Planeten', 'items': ['Merkur', 'Venus', 'Erde'], 'seconds': 10}, f'Neue Aufzählung ohne Doppelte gespeichert')
        q1 = duels['questions'][1]
        check(q1['type'] == 'choice' and q1['correct'] == 1 and q1['answer'] == 'Gelb', f'Duell-Auswahlfrage gespeichert ({q1.get("answer")})')
        await shy.shot('editor-duels')
        await shy.act('quiz:e-duels-back')
        await shy.wait('Team-Fragen auf diesem Board')
        await shy.act('quiz:library-back')

        print('\n== Raum, Regeln, Teams auslosen ==')
        await shy.act('quiz:host', id=qid)
        await shy.wait('Dein Raum ist offen')
        room = next(k for k, r in server()['data']['rooms'].items() if r['game'] == 'quiz')
        for pl in players:
            await pl.wait('Team-Test')
            await pl.page.locator('[data-action="join-room"]').first.click()
            await pl.wait('Warte, bis das Spiel startet.')
        def ST():
            return (server()['data']['rooms'].get(room) or {}).get('st') or {}
        await shy.act('quiz:rule', rule='kingBonus', value='100')
        await shy.page.wait_for_timeout(200)
        await shy.act('quiz:rule', rule='finalN', value='2')
        await shy.page.wait_for_timeout(300)
        r = ST()['rules']
        check(r['kingBonus'] == 100 and r['finalN'] == 2 and r['finalKind'] == 'mult', 'Regeln: Königsbonus 100, Endspurt letzte 2')
        await shy.act('quiz:team-roll')
        await shy.page.wait_for_timeout(400)
        teams = [t['members'] for t in ST()['teams']['list']]
        check(len(teams) == 2 and sorted(len(t) for t in teams) == [2, 2], f'Zwei 2er-Teams gelost')
        uid = {pl.uid: pl for pl in players}
        # Lisa mit Tom in ein Team, Mia mit Ben (Tauschen über das Teams-Blatt)
        L, T = lisa.uid, tom.uid
        if not any(L in t and T in t for t in teams):
            await shy.act('quiz:team-member', uid=T)
            await shy.page.locator('.overlay [data-sa="swap"]').filter(has_text='Lisa').count()
            mate = next(u for t in teams if L in t for u in t if u != L)
            await shy.page.locator(f'.overlay [data-sa="swap"][data-uid="{mate}"]').click()
            await shy.page.wait_for_timeout(400)
        teams = [t['members'] for t in ST()['teams']['list']]
        tA = next(t for t in teams if L in t)
        tB = next(t for t in teams if L not in t)
        check(sorted(tA) == sorted([L, T]), 'Host tauscht: Lisa und Tom im selben Team')
        check(ST()['teams'].get('keep') is True, 'Von Hand geänderte Teams bleiben (behalten)')
        await shy.act('quiz:start')
        await lisa.wait('Schätzen')

        print('\n== Team-Frage „alle richtig“ (Kategorie-Einstellung) ==')
        await shy.act('quiz:host-pick', b='0', c='0', r='0')
        await lisa.wait('Team-Frage: Alle richtig')
        check(await lisa.has('Dein Team: Tom'), 'Lisa sieht ihr Team')
        await lisa.answer('Paris')
        await tom.answer('paris')
        await uid[tB[0]].answer('Paris')
        await uid[tB[1]].answer('Rom')
        await shy.wait('Vorschlag – du entscheidest')
        check(await shy.page.locator('.review-team').count() == 2, 'Auswertung nach Teams gruppiert')
        await shy.shot('review-teams')
        await shy.act('quiz:apply')
        await shy.wait('Zurück zum Board')
        sc = ST()['scores']
        check(sc[L] == 100 and sc[T] == 100 and sc[tB[0]] == 0 and sc[tB[1]] == 0, f'Team A je 100, Team B nichts ({sc})')
        await shy.act('quiz:back')

        print('\n== Gleiche Antwort + versteckter Duell-Joker ==')
        await shy.act('quiz:host-pick', b='0', c='0', r='1')
        await lisa.wait('Gleiche Antwort')
        await lisa.answer('Blau')
        await tom.answer('blau')
        await uid[tB[0]].answer('Rot')
        await uid[tB[1]].answer('Grün')
        await shy.wait('Vorschlag – du entscheidest')
        check(await shy.has('Keine feste Lösung'), 'Host: Hinweis „keine feste Lösung“')
        check(await shy.has('Versteckt: Duell-Joker'), 'Host sieht, dass hier ein Duell-Joker liegt')
        check(not await lisa.has('Duell-Joker'), 'Spielende sehen den versteckten Joker vorher nicht')
        await shy.act('quiz:apply')
        await lisa.wait('Versteckter Joker!')
        check(await lisa.has('Du und Tom bekommt je einen Duell-Joker. Eingesetzt wird er am Spielende.'), 'Ansage: Duell-Joker fürs Spielende')
        dj = ST().get('duelJ', {})
        check(dj.get(L) == 1 and dj.get(T) == 1 and not dj.get(tB[0]), f'Lisa und Tom haben je einen Duell-Joker ({dj})')
        await lisa.shot('prize')
        await shy.act('quiz:back')
        await lisa.wait('Duell-Joker')

        print('\n== Buzzer-Staffel ==')
        await shy.act('quiz:host-pick', b='0', c='1', r='0')
        presser = uid[tB[0]]
        await presser.page.wait_for_selector('[data-buzzer].open', timeout=15000)
        await presser.page.locator('[data-buzzer]').click()
        other = uid[tB[1]]
        await other.wait('für dein Team')
        check(ST()['q']['answering'] == tB[1] and ST()['q']['relay']['presser'] == tB[0], 'Das andere Teammitglied antwortet')
        await shy.act('quiz:quick', ok='1')
        await shy.wait('Zurück zum Board')
        sc = ST()['scores']
        check(sc[tB[0]] == 100 and sc[tB[1]] == 100, f'Staffel richtig: beide im Team +100 ({sc})')
        await shy.act('quiz:back')

        print('\n== Timer nachträglich beim Buzzer ==')
        await shy.act('quiz:host-pick', b='0', c='1', r='1')
        await shy.wait('Buzzer ist offen', 15000)
        await shy.act('quiz:timer', op='set', s='10')
        await shy.page.wait_for_timeout(300)
        check(bool(ST()['q'].get('deadline')), 'Timer läuft beim Buzzer')
        await lisa.wait('Noch')
        await shy.act('quiz:timer', op='add', s='-10')
        await lisa.wait('Zeit um – der Buzzer ist zu', 6000)
        check(ST()['q']['stage'] == 'buzz' and ST()['q'].get('timeUp'), 'Zeit um: Buzzer zu, die Frage bleibt offen, bis der Host entscheidet')
        await shy.act('quiz:time-end')
        await lisa.wait('Zeit um – niemand hat gebuzzert', 6000)
        check(ST()['q']['stage'] == 'closed', 'Host beendet die Frage nach Ablauf')
        await shy.act('quiz:back')
        await lisa.wait('Endspurt!')
        check(await lisa.page.locator('.tile.open.final').count() == 2, 'Endspurt: die letzten 2 Felder markiert')

        print('\n== Rangliste (Endspurt ×2) ==')
        await shy.act('quiz:host-pick', b='0', c='2', r='0')
        await lisa.wait('Alle bekommen Punkte')
        before = dict(ST()['scores'])
        for pl, n in ((lisa, '200'), (tom, '190'), (mia, '150'), (ben, '400')):
            await pl.answer(n)
        await shy.wait('Vorschlag – du entscheidest')
        await shy.act('quiz:apply')
        await shy.wait('Zurück zum Board')
        sc = ST()['scores']
        gain = {pl.name: sc[pl.uid] - before[pl.uid] for pl in players}
        check(gain == {'Lisa': 200, 'Tom': 150, 'Mia': 100, 'Ben': 50}, f'Rangliste mit Endspurt: {gain}')
        await shy.act('quiz:back')

        print('\n== Stufen ==')
        await shy.act('quiz:host-pick', b='0', c='2', r='1')
        await lisa.wait('Je näher, desto mehr Punkte')
        before = dict(ST()['scores'])
        for pl, n in ((lisa, '330'), (tom, '370'), (mia, '450'), (ben, '200')):
            await pl.answer(n)
        await shy.wait('Vorschlag – du entscheidest')
        await shy.act('quiz:apply')
        await shy.wait('Zurück zum Board')
        sc = ST()['scores']
        gain = {pl.name: sc[pl.uid] - before[pl.uid] for pl in players}
        # Endspurt: 100 ×2 = 200. Lisa genau (100 %), Tom 12 % daneben (50 %), Mia 36 % (10 %), Ben 39 % (10 %)
        check(gain == {'Lisa': 200, 'Tom': 100, 'Mia': 20, 'Ben': 20}, f'Stufen mit Endspurt: {gain}')
        await shy.act('quiz:back')

        print('\n== Spielende: Königsbonus, dann Duelle ==')
        before = dict(ST()['scores'])
        await shy.act('quiz:end')
        await shy.wait('Erst kommen die Duelle')
        await shy.page.locator('.overlay [data-sa="ok"]').click()
        await lisa.wait('Du hast einen Duell-Joker!')
        st = ST()
        kings = {k['cat']: k['uid'] for k in st.get('kingPaid', [])}
        check(st['phase'] == 'duel', 'Phase Duelle')
        check(kings.get('Schätzen') == L and kings.get('Staffel') == tB[1], f'Könige: Schätzen Lisa, Staffel {uid[tB[1]].name} ({kings})')
        check(st['scores'][L] == before[L] + 100, 'Lisa bekommt den Königsbonus')
        await mia.wait('überlegen, wen es trifft')
        # Lisa fordert Mia heraus
        await lisa.act('quiz:duel-target', uid=mia.uid)
        mia_pts = st['scores'][mia.uid]
        lisa_pts = st['scores'][L]
        await lisa.page.fill('[data-form="quiz-duel"] input[name=stake]', str(lisa_pts + 50))
        await lisa.page.press('[data-form="quiz-duel"] input[name=stake]', 'Enter')
        await lisa.page.wait_for_timeout(300)
        check(ST().get('duel') is None, 'Zu hoher Einsatz wird abgelehnt')
        await lisa.page.fill('[data-form="quiz-duel"] input[name=stake]', '100')
        await lisa.page.press('[data-form="quiz-duel"] input[name=stake]', 'Enter')
        await shy.wait('Was wird gespielt?')
        await mia.wait('fordert dich heraus')
        await shy.act('quiz:duel-first', uid=mia.uid)
        await shy.act('quiz:duel-list', i='0')
        await mia.wait('Lest das Thema in Ruhe. Du fängst an')
        check(not ST()['duel']['list'].get('deadline'), 'Erst lesen: die Zeit läuft noch nicht')
        await shy.act('quiz:duel-go')
        await mia.wait('los in')
        await mia.wait('Du bist dran', 6000)
        await shy.act('quiz:duel-item', i='2')
        await lisa.wait('Grün')
        check(ST()['duel']['list']['turn'] == L, 'Nach dem Aufdecken ist Lisa dran')
        await shy.act('quiz:duel-time', op='pause')
        await lisa.wait('pausiert')
        await shy.act('quiz:duel-time', op='add', s='5')
        await shy.act('quiz:duel-time', op='resume')
        await lisa.wait('Du bist dran')
        await shy.shot('duel-host')
        await lisa.shot('duel-lisa')
        await shy.act('quiz:duel-win', uid=L)
        await shy.page.locator('.overlay [data-sa="ok"]').click()
        await mia.wait('gewinnt das Duell')
        sc = ST()['scores']
        lost = min(100, mia_pts)
        check(sc[L] == lisa_pts + lost and sc[mia.uid] == mia_pts - lost, f'Lisa nimmt Mia {lost} Punkte ab')
        await shy.act('quiz:duel-close')

        print('\n== Duell mit Frage ==')
        await tom.wait('Du hast einen Duell-Joker!')
        await tom.act('quiz:duel-target', uid=ben.uid)
        await tom.page.fill('[data-form="quiz-duel"] input[name=stake]', '50')
        await tom.page.press('[data-form="quiz-duel"] input[name=stake]', 'Enter')
        await shy.wait('Was wird gespielt?')
        await shy.act('quiz:duel-q', i='1')
        await tom.wait('Welche Farbe hat die Sonne?')
        await tom.act('quiz:duel-choose', i='1')
        await tom.act('quiz:duel-send')
        await ben.act('quiz:duel-choose', i='0')
        await ben.act('quiz:duel-send')
        await shy.wait('Vorschlag: Tom gewinnt')
        await shy.act('quiz:duel-reveal')
        await mia.wait('Lösung')
        check(await mia.has('Gelb'), 'Nach dem Auflösen sehen alle die Lösung')
        before = dict(ST()['scores'])
        await shy.act('quiz:duel-win', uid=T)
        await shy.page.locator('.overlay [data-sa="ok"]').click()
        await ben.wait('gewinnt das Duell')
        sc = ST()['scores']
        lost = min(50, before[ben.uid])
        check(sc[T] == before[T] + lost and sc[ben.uid] == before[ben.uid] - lost, 'Tom nimmt Ben den Einsatz ab')
        await shy.act('quiz:duel-close')
        await shy.wait('Alle Duell-Joker sind eingesetzt')
        await shy.act('quiz:duels-done')
        await lisa.wait('Königinnen und Könige')
        check(await lisa.has('Endstand') and await lisa.has('Duelle') and await lisa.has('in „Schätzen“'), 'Endstand zeigt Könige und Duelle')
        await lisa.shot('end')

        print('\n== Weiterspielen nimmt den Königsbonus zurück ==')
        sc_end = dict(ST()['scores'])
        await shy.act('quiz:resume')
        await shy.page.wait_for_timeout(500)
        sc = ST()['scores']
        check(sc[L] == sc_end[L] - 100 and ST()['phase'] == 'board', 'Bonus wieder abgezogen, zurück am Board')

        print('\n== Feste Teams ==')
        await shy.page.locator('[data-slot="teams-wrap"] summary').click()
        await shy.act('quiz:team-fixed', value='true')
        await shy.page.wait_for_timeout(400)
        check(ST()['teams']['fixed'] is True, 'Feste Teams an')
        check(await lisa.page.locator('.team-scores li').count() == 2, 'Spielende sehen den Teamstand')
        sc0 = dict(ST()['scores'])
        await shy.act('quiz:team-fixed', value='false')
        await shy.page.locator('.overlay [data-sa="even"]').click()
        await shy.page.wait_for_timeout(400)
        sc = ST()['scores']
        tot = sc0[L] + sc0[T]
        check(sorted([sc[L], sc[T]]) == sorted([tot // 2 + tot % 2, tot // 2]) and not ST()['teams'].get('fixed'), 'Auflösen: Teampunkte gleich aufgeteilt')

        def norm(x):
            if isinstance(x, dict):
                d = {k: norm(v) for k, v in x.items()}
                return {k: v for k, v in d.items() if v not in (None, {}, [])}
            if isinstance(x, list):
                return [norm(v) for v in x]
            return x
        await shy.page.wait_for_timeout(600)
        local = await shy.page.evaluate("() => window.__quizH && window.__quizH.st && JSON.stringify(window.__quizH.st)")
        same = local is not None and norm(json.loads(local)) == norm(ST())
        if not same and local:
            a, b2 = norm(json.loads(local)), norm(ST())
            print('    Unterschiede:', [k for k in set(a) | set(b2) if a.get(k) != b2.get(k)])
        check(same, 'Spielstand auf dem Server ist genau der des Hosts')

        for pl in (shy, *players):
            check(not pl.errors, f'{pl.name}: keine Fehler im Browser {pl.errors[:3]}')
        await browser.close()
    print(f'\n{checks - len(problems)} von {checks} Prüfungen bestanden')
    for x in problems:
        print('  PROBLEM:', x)


asyncio.run(main())
# Exit-Code 1, wenn eine Prüfung gescheitert ist (run-e2e.sh wertet das aus)
sys.exit(1 if problems else 0)

# Gemeinsame Einstellungen der Browser-Tests: Adresse des Test-Servers, Browser, Testdateien, Ausgabeordner.
import os

TESTS = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUTPUT = os.path.join(TESTS, '.output')

BASE = 'http://localhost:' + os.environ.get('PORT', '8790')

# Google Chrome statt des Chromium von Playwright: nur Chrome spielt H.264-Videos, und die Testvideos sind MP4.
# Mit CHROME_PATH lässt sich ein anderer Chrome angeben.
CHROME = {'executable_path': os.environ['CHROME_PATH']} if os.environ.get('CHROME_PATH') else {'channel': 'chrome'}


def fixture(name):
    """Kleine Testdatei aus tests/fixtures (liegt im Repository)."""
    return os.path.join(TESTS, 'fixtures', name)


def generated(name):
    """Große oder erzeugte Testdatei aus tests/.output/fixtures (macht fixtures/make_fixtures.py)."""
    path = os.path.join(OUTPUT, 'fixtures', name)
    if not os.path.exists(path):
        raise SystemExit(f'Testdatei fehlt: {path}\nZuerst im Ordner tests "python3 fixtures/make_fixtures.py" ausführen.')
    return path


def shots_dir(test_file, sub=''):
    """Ordner für die Screenshots eines Tests, z. B. tests/.output/shots/e2e19."""
    name = os.path.splitext(os.path.basename(test_file))[0]
    return os.path.join(OUTPUT, 'shots', name, sub) if sub else os.path.join(OUTPUT, 'shots', name)

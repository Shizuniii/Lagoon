# Erzeugt die Testdateien, die zu groß fürs Repository sind oder fremde Inhalte ersetzen,
# nach tests/.output/fixtures. Vorhandene Dateien bleiben stehen, ein zweiter Lauf ist also schnell.
# Braucht: Pillow (pip) und ffmpeg (für das große Video).
import base64, colorsys, io, json, math, os, random, shutil, struct, subprocess, sys, wave

from PIL import Image, ImageDraw

TESTS = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(TESTS, '.output', 'fixtures')

# Mehr als die Grenze der App für bewegte Emotes (LIMITS.bytes in core/emotes.js: 500 KB).
BIG_GIF_MIN_BYTES = 2 * 1024 * 1024
# Erfundene Gruppen und Namen. Echte Emotes der Gruppe gehören nicht ins öffentliche Repository.
EMOTE_GROUPS = [
    ('Spaß', ['Lachtränen', 'Glucksen', 'Grinsen', 'Prusten', 'Lachkrampf', 'Schmunzeln']),
    ('Gute Laune', ['Jubel', 'Hüpfen', 'Strahlen', 'Party', 'Daumen hoch', 'Konfetti']),
    ('Erschrecken', ['Erschrocken', 'Kinnlade', 'Zittern', 'Ohje', 'Umgekippt', 'Augen auf']),
    ('Rätseln', ['Fragezeichen', 'Kopfkratzen', 'Starren', 'Hä?', 'Schulterzucken', 'Verknotet']),
    ('Denken', ['Grübeln', 'Idee', 'Rechnen', 'Notiz', 'Lupe']),
    ('Traurig', ['Tränchen', 'Durchatmen', 'Regenwolke', 'Schmollen', 'Kopf hängen']),
    ('Wut', ['Dampf', 'Faust', 'Grummeln', 'Tisch hauen', 'Rot sehen', 'Augenrollen']),
    ('Gruß', ['Winken', 'Verbeugen', 'Tschüss', 'Hallo', 'Gute Nacht', 'Bis gleich']),
]
EMOTE_GIFS = 15  # so viele Emotes werden als bewegtes GIF erzeugt, der Rest als PNG


def target(name):
    return os.path.join(OUT, name)


def make_long_wav(path):
    """30 Sekunden Ton (8 kHz, mono), wie das frühere lang.wav."""
    rate, seconds = 8000, 30
    with wave.open(path, 'wb') as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        frames = bytearray()
        for i in range(rate * seconds):
            freq = 330 + 110 * ((i // rate) % 4)  # jede Sekunde ein anderer Ton
            frames += struct.pack('<h', int(9000 * math.sin(2 * math.pi * freq * i / rate)))
        w.writeframes(bytes(frames))


def make_big_gif(path):
    """Bewegtes Rausch-GIF, das sich kaum komprimieren lässt und deshalb über der Emote-Grenze liegt."""
    rng = random.Random(16)
    frames = [Image.frombytes('P', (400, 400), bytes(rng.getrandbits(8) for _ in range(400 * 400))) for _ in range(30)]
    palette = [rng.randrange(256) for _ in range(768)]
    for f in frames:
        f.putpalette(palette)
    frames[0].save(path, save_all=True, append_images=frames[1:], duration=80, loop=0)
    if os.path.getsize(path) < BIG_GIF_MIN_BYTES:
        raise SystemExit(f'{path} ist zu klein für den Test ({os.path.getsize(path)} Bytes)')


def make_big_video(path):
    """60 Sekunden Testbild als H.264-MP4, etwa 35 MB – prüft große Videos (e2e11)."""
    if not shutil.which('ffmpeg'):
        raise SystemExit('ffmpeg fehlt – wird für das große Testvideo gebraucht (z. B. "sudo apt install ffmpeg").')
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=30:duration=60',
                    '-f', 'lavfi', '-i', 'sine=frequency=440:duration=60', '-c:v', 'libx264', '-preset', 'veryfast',
                    '-b:v', '4500k', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', '-movflags', '+faststart', path], check=True)


def emote_image(index, animated):
    """Einfaches Bild: farbiger Kreis mit Nummer; bewegte Variante pulsiert."""
    hue = (index * 37) % 360
    color = tuple(int(255 * c) for c in colorsys.hsv_to_rgb(hue / 360, 0.65, 0.95))

    def frame(scale):
        im = Image.new('RGBA', (128, 128), (0, 0, 0, 0))
        d = ImageDraw.Draw(im)
        r = int(52 * scale)
        d.ellipse((64 - r, 64 - r, 64 + r, 64 + r), fill=color + (255,))
        d.text((52, 56), f'{index + 1:02d}', fill=(20, 20, 30, 255))
        return im

    buf = io.BytesIO()
    if animated:
        frames = [frame(0.75 + 0.25 * math.sin(i / 8 * 2 * math.pi)) for i in range(8)]
        frames[0].save(buf, 'GIF', save_all=True, append_images=frames[1:], duration=90, loop=0, disposal=2)
        return 'data:image/gif;base64,' + base64.b64encode(buf.getvalue()).decode()
    frame(1).save(buf, 'PNG')
    return 'data:image/png;base64,' + base64.b64encode(buf.getvalue()).decode()


def make_emote_pack(path):
    """Emote-Paket im Format der App (siehe readPack in core/emotes.js), Gruppen in Reihenfolge."""
    emotes, i = [], 0
    for gruppe, names in EMOTE_GROUPS:
        for name in names:
            emotes.append({'name': name, 'gruppe': gruppe, 'bild': emote_image(i, i % 3 == 0 and i // 3 < EMOTE_GIFS)})
            i += 1
    with open(path, 'w', encoding='utf-8') as f:
        json.dump({'art': 'spieleabend-emotes', 'emotes': emotes}, f, ensure_ascii=False)


FILES = {
    'lang.wav': make_long_wav,
    'riesig.gif': make_big_gif,
    'gross.mp4': make_big_video,
    'emote-paket.json': make_emote_pack,
}


def main():
    os.makedirs(OUT, exist_ok=True)
    for name, make in FILES.items():
        path = target(name)
        if os.path.exists(path):
            continue
        print('Erzeuge', os.path.relpath(path, TESTS))
        tmp = path + '.tmp' + os.path.splitext(path)[1]
        try:
            make(tmp)
            os.replace(tmp, path)  # erst am Ende umbenennen: ein Abbruch hinterlässt keine halbe Datei
        finally:
            if os.path.exists(tmp):
                os.remove(tmp)


if __name__ == '__main__':
    sys.exit(main())

#!/usr/bin/env python3
"""Baut aus src/ eine einzelne HTML-Datei (LetzterAusgang.html im Repo-Hauptordner).
Die Datei läuft ohne Server direkt in Safari auf dem iPad."""
import pathlib
import subprocess
from datetime import datetime
from zoneinfo import ZoneInfo

ROOT = pathlib.Path(__file__).resolve().parent
SRC = ROOT / 'src'
ORDER = ['rng.js', 'weapons.js', 'levelgen.js', 'sim.js', 'audio.js', 'input.js', 'render.js', 'post.js', 'env.js', 'fx.js', 'chars.js', 'ui.js', 'main.js']

tpl = (SRC / 'index.html').read_text(encoding='utf-8')
three = (ROOT / 'vendor' / 'three.min.js').read_text(encoding='utf-8')
game = "'use strict';\n" + "\n".join(
    f"/* ===== {name} ===== */\n" + (SRC / name).read_text(encoding='utf-8') for name in ORDER)
game = game.replace("if (typeof module !== 'undefined') module.exports", "if (false) module.exports")

# Versionsnummer = Anzahl der Commits am Spiel + 1 (der Commit, der gerade gebaut wird), dazu Datum/Uhrzeit
try:
    n = int(subprocess.check_output(['git', 'rev-list', '--count', 'HEAD', '--', '.'], cwd=ROOT, text=True).strip()) + 1
except Exception:
    n = 0
stamp = datetime.now(ZoneInfo('Europe/Berlin')).strftime('%d.%m.%Y %H:%M')
version = f'Version {n} · {stamp}'
tpl = tpl.replace('<!--VERSION-->', version)
game = f'const GAME_VERSION = {n};\n' + game
# winzige Datei, über die das Spiel prüft, ob es eine neuere Version gibt
(ROOT.parent / 'LetzterAusgang.version.txt').write_text(str(n), encoding='utf-8')

out = tpl.replace('<!--THREE-->', '<script>' + three + '</script>').replace('<!--GAME-->', '<script>\n' + game + '\n</script>')
target = ROOT.parent / 'LetzterAusgang.html'
target.write_text(out, encoding='utf-8')
print(f'{target.name}: {len(out) / 1024:.0f} KB · {version}')

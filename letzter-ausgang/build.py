#!/usr/bin/env python3
"""Baut aus src/ eine einzelne HTML-Datei (LetzterAusgang.html im Repo-Hauptordner).
Die Datei läuft ohne Server direkt in Safari auf dem iPad."""
import pathlib

ROOT = pathlib.Path(__file__).resolve().parent
SRC = ROOT / 'src'
ORDER = ['rng.js', 'levelgen.js', 'sim.js', 'audio.js', 'input.js', 'render.js', 'ui.js', 'main.js']

tpl = (SRC / 'index.html').read_text(encoding='utf-8')
three = (ROOT / 'vendor' / 'three.min.js').read_text(encoding='utf-8')
game = "'use strict';\n" + "\n".join(
    f"/* ===== {name} ===== */\n" + (SRC / name).read_text(encoding='utf-8') for name in ORDER)
game = game.replace("if (typeof module !== 'undefined') module.exports", "if (false) module.exports")

out = tpl.replace('<!--THREE-->', '<script>' + three + '</script>').replace('<!--GAME-->', '<script>\n' + game + '\n</script>')
target = ROOT.parent / 'LetzterAusgang.html'
target.write_text(out, encoding='utf-8')
print(f'{target.name}: {len(out) / 1024:.0f} KB')

# Letzter Ausgang

Isometrischer Zombie-Shooter mit prozeduralen Levels. Prototyp für das iPad (Safari), läuft auch am PC.

**Spielen:** `LetzterAusgang.html` (im Hauptordner des Repos) in Safari öffnen. Auf dem iPad über „Teilen → Zum Home-Bildschirm“ wie eine App im Vollbild starten.

## Spielprinzip

- Jedes Level ist ein zufällig erzeugtes Gebäude (Bürokomplex, Lagerhalle, Klinik, Wohnblock, Bunker, danach gemischt).
- Ziel: **Schlüsselkarte finden** → Alarm geht los, der **Ausgang** öffnet sich, Zombies strömen herbei → lebend rauskommen.
- Nur die **Pistole** (12 Schuss, Nachladen, Munition liegt in den Räumen). Verbände heilen.
- **Sichtkegel:** Man sieht nur, was vor einem liegt, plus einen kleinen Kreis um sich herum. Wände verdecken alles dahinter. Erkundetes bleibt schwach sichtbar.
- Schüsse machen Lärm. Der Lärm breitet sich durch Türen und Flure aus und lockt Zombies an. Manche Zombies liegen am Boden und stehen erst auf, wenn man nah kommt.
- Zombie-Arten: Schlurfer, Renner (ab Level 2), Brocken (ab Level 4).
- Leben, Munition und Verbände werden ins nächste Level mitgenommen (+25 Leben). Der Fortschritt wird automatisch gespeichert.

## Steuerung

| | iPad | PC |
|---|---|---|
| Laufen | links ziehen | WASD / Pfeiltasten |
| Zielen | rechts ziehen (Lampe bündelt sich, Kamera schaut voraus) | Maus |
| Schießen | loslassen · zurück zur Mitte = abbrechen · kurz tippen = geradeaus | Linksklick / Leertaste |
| Ruhige Hand | beim Zielen stillstehen: präziser, mehr Kopfschüsse | |
| Nachladen | Knopf rechts | R |
| Verband | 🩹-Knopf | Q |
| Pause | ⏸ | Esc |

## Aufbau

```
letzter-ausgang/
  src/rng.js        Zufall mit Seed, Hilfsfunktionen
  src/levelgen.js   Levelgenerator (BSP-Räume, Flure, Türen, Möbel, Beute, Zombies)  ← reine Logik
  src/sim.js        Spiellogik: Spieler, Pistole, Zombie-KI, Kollision, Sichtkegel    ← reine Logik
  src/audio.js      synthetischer Ton (WebAudio)
  src/input.js      Touch-Sticks, Tastatur, Maus
  src/weapons.js    Waffenklassen, Munition, Werte                                    ← reine Daten
  src/render.js     three.js-Grafik: Szene, Licht (Sichtkegel als Licht mit Schatten), Möbel, Kamera
  src/env.js        Böden (Dielen, Fliesen, Teppich, Beton), Wände, Fenster mit Mondlicht, Türen, Wanddetails
  src/chars.js      Figuren mit Gelenken (Hüfte, Knie, Schulter, Ellbogen) und Animation
  src/fx.js         Patronenhülsen, Blutspritzer, Staub im Lichtkegel, Mündungsfeuer
  src/post.js       Nachbearbeitung: Bloom, Farbstimmung, Vignette, Filmkorn
  src/ui.js         HUD, Minikarte, Menüs
  src/main.js       Spielablauf, Speichern
  src/index.html    Oberfläche & CSS
  vendor/three.min.js  three.js r159 (MIT)
  build.py          baut alles zu ../LetzterAusgang.html zusammen
  test/             Tests (Levelgenerator, Bot spielt viele Level durch)
```

Bauen und testen:

```
python3 letzter-ausgang/build.py
node letzter-ausgang/test/levelgen.test.js
node letzter-ausgang/test/sim.test.js
```

## Später nach Godot

`levelgen.js` und `sim.js` benutzen kein three.js. Sie lassen sich fast Zeile für Zeile nach GDScript übertragen:

- `generateLevel()` liefert reine Daten: Raster, Räume, Türen, Möbel, Lampen, Beute, Zombies. In Godot daraus eine `GridMap` oder einzelne `MeshInstance3D` bauen.
- `simUpdate()` entspricht `_physics_process()`. Die Ereignisse in `G.ev` (`shot`, `hit`, `kill`, `alarm` …) werden in Godot zu Signalen.
- Den Sichtkegel (`computeView`) und das Wegfeld der Zombies (`computeFlow`, BFS) kann man direkt übernehmen. Alternativ eignet sich für die Wege der Zombies `NavigationServer`.
- Die Grafik (`render.js`) wird in Godot neu gebaut, mit `SpotLight3D` für die Taschenlampe und einem Shader für die Sichtmaske.

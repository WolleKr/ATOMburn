# Sprint 17 Bericht - Raster-Nachzeichnen

## Stand vom 22. September 2026

ATOMburn wurde auf Version `0.17.0` gehoben. Die erste hardwarelose
Implementierung der LightBurn-ähnlichen Funktion **Nachzeichnen** ist integriert.
Ein Lasergerät wurde nicht verbunden und kein realer Job ausgeführt.

## Umsetzung

- Rasterobjekte können über den neuen Dialog in Vektorpfade umgewandelt werden.
- Der Einstieg **Nachzeichnen** liegt im Menü **Laserwerkzeuge** und ist ohne
  ausgewähltes Rasterbild deaktiviert.
- Die Vorschau wird lokal im Electron-Main-Prozess berechnet; Bilddaten werden
  nicht an einen Dienst übertragen.
- Drei Modi sind vorhanden: Kontur/Schwellwert, Transparenz und Sketch/adaptiver
  Schwellwert.
- Schwellwert, unterdrückte Kleinstflächen, Optimierung und Glättung sind
  einstellbar. Die erzeugten Pfade werden gemeinsam gruppiert, behalten die
  Raster-Transformation und können das Quellbild optional entfernen.
- Undo/Redo bleibt über einen einzelnen Editor-Befehl möglich.
- Die Vektorisierung verwendet `@visioncortex/vtracer` lokal mit SVG-Import in
  das bestehende Millimeter-/Koordinatensystem.

Die Auswahl der Parameter folgt den dokumentierten LightBurn-Reglern für
Cutoff/Threshold, Transparenz, Sketch, Kleinstflächen, Glättung und Optimierung:
[LightBurn Trace Image](https://docs.lightburnsoftware.com/2.2/Reference/TraceImage/).
VTracer ist als lokale WASM/JavaScript-Bibliothek eingebunden:
[visioncortex/vtracer](https://github.com/visioncortex/vtracer).

## Verifikation

| Prüfung | Ergebnis |
|---|---|
| `git diff --check` | bestanden |
| Paketgrenzen und Markdown-Links | bestanden |
| Lizenzhinweise regeneriert | bestanden; VTracer enthalten |
| fokussierte Vitest-Tests | bestanden; 5 Testdateien, 11 Tests inklusive Trace-Dialog, Raster-Trace, Editor-Undo/Redo und Trim |
| `pnpm lint` | bestanden |
| `pnpm typecheck` | bestanden |
| Produktionsbuild | bestanden; Trace-Dialog als eigener Lazy-Chunk enthalten |
| Gesamt-Vitest | 27/28 Tests bestanden; ein unabhängiger STL-Exporter-Test erwartet veraltete Koordinaten |
| Playwright | kein E2E-Test im Repository vorhanden (`No tests found`) |
| Hardware-/Laserprüfung | absichtlich nicht ausgeführt; für morgen offen |

Die Tests für Trace-Serverdaten und Editor-Undo/Redo liegen unter
`tests/sprint17/`. Centerline-Trace und interaktive Bildgrenzen sind als nächste
Ausbaustufe offen; die aktuelle Version deckt den belastbaren Kontur-/Raster-
MVP ab.

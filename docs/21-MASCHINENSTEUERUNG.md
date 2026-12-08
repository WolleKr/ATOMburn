# Maschinensteuerung

## SVG als Laserauftrag

1. SVG importieren und auf der Arbeitsfläche platzieren. Die App legt beim
   Import Linienoperationen mit 0 % Leistung an.
2. ATOMburn versucht beim Öffnen, die konfigurierte LaserCam zu verbinden.
   Der Laserbereich zeigt den GRBL-Zustand. Bei Bedarf dort die Verbindung
   erneut versuchen oder die Geräteeinstellungen öffnen.
3. **Rahmen** fährt das gemeinsame Begrenzungsrechteck der sichtbaren Objekte
   mit aktivierter Bearbeitung bei ausgeschaltetem Laser ab.
4. Unter **Ebenen** Leistung, Vorschub und Durchläufe einstellen. Anschließend
   im Laserbereich **Laser starten** wählen. Die App sendet den erzeugten
   G-Code über die bestehende GRBL-Verbindung. Eine Rahmenfahrt ist optional.

Linien und Füllungen können direkt ausgegeben werden. Für Rasterbilder steht
das Nachzeichnen zur Verfügung. Texte vor der Laserausgabe als Pfade
importieren. Für bestehende Projekte lassen sich Bearbeitungen in der
Ebenenliste zuweisen.

## Maschinenzustand und Auftragsgrenzen

Rahmen und Start benötigen eine freie GRBL-Verbindung im Zustand `Idle`
und einen gültigen Auftrag. Die Referenzfahrt steht unter **Bewegen** zur
Verfügung. ATOMburn liest die Controllerparameter für Leistung, Vorschub
und Verfahrweg und prüft die Auftragskoordinaten ab X/Y 0 gegen den
zulässigen Arbeitsbereich.

Die Rahmenfahrt beginnt mit `M5` und verwendet begrenzte absolute
Jog-Befehle. Für den Start erzeugt der Hauptprozess den G-Code aus dem
Projekt, prüft Rahmen, Koordinaten und Controllergrenzen und sendet Zeilen
einzeln mit GRBL-Bestätigung. Nach erfolgreicher Laserarbeit wartet ATOMburn
auf `Idle`. Ist **Nach jedem Laserauftrag zu Home fahren** im Laserbereich
aktiviert, fährt ATOMburn anschließend mit ausgeschaltetem Laser zur unter
**Bewegen** gespeicherten Software-Home-Position. Standard ist X1/Y1 mm.
Die App meldet den Abschluss, sobald der Controller auch nach einer
eventuellen Rückfahrt wieder `Idle` meldet.

**Pause** hält den Auftrag an. **Fortsetzen** führt ihn in derselben
Verbindung weiter. **Stopp** sendet Hold und Soft-Reset. Vor einem neuen
Auftrag die Verbindung erneut herstellen und die Referenzfahrt ausführen.
Nach einem unerwarteten Reset oder ungültigen GRBL-Daten schließt ATOMburn
die alte Verbindung. Über **Laser neu verbinden** lässt sich bei geöffnetem
Projekt eine neue Verbindung aufbauen. ATOMburn wartet auf eine aktuelle
GRBL-Statusantwort. Einen unterbrochenen Auftrag startest du erneut manuell.
Bei Verlust der Verbindung kann der Controller bereits empfangene
Bewegungen noch ausführen.

## Kamera

Die Kameraansicht bietet das LaserCam-Livebild und einen Software-Stopp für
den aktiven Auftrag. Kamerabild und GRBL-Zustand werden getrennt erfasst.

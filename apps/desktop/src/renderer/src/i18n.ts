export type Language = "en" | "de";

export const LANGUAGE_STORAGE_KEY = "atomburn-language";

export type TranslationKey =
  | "deleteLayer"
  | "project" | "newProject" | "openProject" | "save" | "saveAs" | "import" | "exportSvg" | "exportDxf" | "exportStl"
  | "undo" | "redo" | "previewExport" | "arrange" | "machine" | "device"
  | "motion" | "camera" | "workspaceCamera" | "calibration"
  | "cameraConnecting" | "cameraLive" | "cameraSnapshots" | "cameraOffline" | "cameraPaused" | "cameraImage" | "cameraIllustration" | "cameraEnlarge"
  | "laserTools" | "materialLibrary" | "settings"
  | "laserPanel" | "laserConnection" | "connectLaser" | "disconnectLaser" | "close" | "laserOffline" | "usbFallback" | "laserSupervision" | "frameJob" | "startLaser" | "pause" | "resume" | "stop" | "homeLaser" | "assignLaserLayers" | "traceRasterFirst" | "setLaserPower" | "framingJob" | "runningJob" | "frameComplete" | "jobComplete" | "laserStopped"
  | "laserNeedsConnection" | "laserNeedsHoming" | "laserNeedsIdle" | "laserFault"
  | "returningHome" | "returnHomeAfterJob" | "reconnectLaser"
  | "language" | "systemDefault" | "english" | "german" | "about"
  | "languageSystem" | "properties" | "layers" | "move" | "inspector" | "projectName" | "workArea"
  | "objects" | "selected" | "layer" | "layersCount" | "processPalette" | "mode" | "speedPower"
  | "passes" | "show" | "hide" | "speed" | "power" | "line" | "fill" | "raster"
  | "fillSettings" | "lineSpacing" | "noAdditionalOperations" | "addLineOperation" | "addFillOperation"
  | "color" | "increasePasses" | "noProjectOpen" | "noLayers" | "text" | "content" | "replacePlaceholder"
  | "font" | "installedFonts" | "sizeMm" | "alignment" | "left" | "center" | "right" | "curveRadius"
  | "straightText" | "radiusClamped" | "rectangle" | "cornerRadius" | "radiusClampedShort"
  | "emptyProject" | "createOrOpen" | "selectedCount" | "delete" | "copy" | "paste" | "duplicate" | "zoom" | "canvasZoom"
  | "editorActions" | "layerColors" | "newProjectNotSaved"
  | "rotateSelection" | "dialogError"
  | "workspaceError" | "workspaceRecoveryHint" | "workspaceReload" | "workspaceOpenBlank" | "workspaceRecovered" | "workspaceBackupFailed" | "replaceProject"
  | "trace" | "traceImage" | "traceMode" | "outlineTrace" | "transparencyTrace" | "sketchTrace"
  | "cutoff" | "threshold" | "ignoreLessThan" | "optimize" | "smoothness" | "deleteImageAfterTrace"
  | "tracePreview" | "traceNoPaths" | "traceBusy" | "traceApply" | "traceCancel"
  | "tracePaths" | "traceFadeImage" | "traceShowPoints" | "traceClearBoundary" | "traceApplied"
  | "dropFileOnCanvas" | "dropOneFile" | "dropUnsupportedFile" | "dropReplaceProject";



const translations: Record<Language, Record<TranslationKey, string>> = {
  en: {
    deleteLayer: "Delete layer and its objects",
    laserNeedsConnection: "Connect the laser to frame or start a job.",
    laserNeedsHoming: "Run Home laser for this connection.",
    laserNeedsIdle: "Controller state is {state}. Framing and starting require Idle.",
    laserFault: "Laser fault",
    laserPanel: "Laser", laserConnection: "Laser connection", connectLaser: "Connect laser", disconnectLaser: "Disconnect", close: "Close", laserOffline: "Disconnected", usbFallback: "USB (diagnostic connection)", laserSupervision: "I am at the laser, the work area is clear, the emergency stop is accessible, and other controllers are closed.", frameJob: "Frame", startLaser: "Start laser", pause: "Pause", resume: "Resume", stop: "Stop", homeLaser: "Home laser", assignLaserLayers: "Assign an operation to the visible objects in Layers.", traceRasterFirst: "Trace raster images to vectors for laser output.", setLaserPower: "Set the power for the material in Layers.", framingJob: "Framing with the laser off…", runningJob: "Laser job in progress…", frameComplete: "Frame complete.", jobComplete: "Laser job complete.", laserStopped: "Stop sent. Reconnect and home before a new job.",
    project: "Project", newProject: "New project", openProject: "Open project", save: "Save", saveAs: "Save as", import: "Import", exportSvg: "Export SVG", exportDxf: "Export DXF", exportStl: "Export STL (1 mm)",
    undo: "Undo", redo: "Redo", previewExport: "Preview & export", arrange: "Arrange", machine: "Machine", device: "Device", motion: "Motion",
    camera: "Camera", workspaceCamera: "Workspace camera", calibration: "Calibration", laserTools: "Laser tools", materialLibrary: "Material library", settings: "Settings", language: "Language",
    cameraConnecting: "Connecting to camera…", cameraLive: "Live video", cameraSnapshots: "Snapshot · updates every second", cameraOffline: "Camera offline · reconnecting automatically", cameraPaused: "Camera paused", cameraImage: "Current LaserCam image", cameraIllustration: "Laser camera illustration", cameraEnlarge: "Enlarge view",
    returningHome: "Returning to software home…",
    returnHomeAfterJob: "Return to home after each job",
    reconnectLaser: "Reconnect laser",
    systemDefault: "System default", english: "English", german: "German", about: "About", languageSystem: "Language follows your system by default.",
    properties: "Properties", layers: "Layers", move: "Move", inspector: "Inspector", projectName: "Project name", workArea: "Work area",
    objects: "Objects", selected: "Selected", layer: "layer", layersCount: "layers", processPalette: "Process palette", mode: "Mode", speedPower: "Speed / power",
    passes: "Passes", show: "Show", hide: "Hide", speed: "Speed", power: "Power", line: "Line", fill: "Fill", raster: "Raster",
    fillSettings: "Fill settings", lineSpacing: "Line spacing mm", noAdditionalOperations: "No additional operations", addLineOperation: "Add line operation", addFillOperation: "Add fill operation",
    color: "color", increasePasses: "Increase passes", noProjectOpen: "No project open", noLayers: "No layers", text: "Text", content: "Content", replacePlaceholder: "Click the Text tool, then type here to replace the placeholder.",
    font: "Font", installedFonts: "Showing fonts installed on this computer.", sizeMm: "Size mm", alignment: "Alignment", left: "Left", center: "Center", right: "Right", curveRadius: "Curve radius mm",
    straightText: "0 keeps the text straight; smaller radii are clamped to a valid arc.", radiusClamped: "Radius is clamped to half the shorter side.", rectangle: "Rectangle", cornerRadius: "Corner radius mm", radiusClampedShort: "Radius is clamped to half the shorter side.",
    emptyProject: "Empty project", createOrOpen: "Create a new project or open an existing file.", selectedCount: "selected", delete: "Delete", copy: "Copy", paste: "Paste", duplicate: "Duplicate", zoom: "Zoom", canvasZoom: "Canvas zoom", editorActions: "Editor actions", layerColors: "Layer colors", newProjectNotSaved: "New project · not saved",
    trace: "Trace", traceImage: "Trace image", traceMode: "Trace mode", outlineTrace: "Outline", transparencyTrace: "Transparency", sketchTrace: "Sketch / adaptive", cutoff: "Cutoff", threshold: "Threshold", ignoreLessThan: "Ignore less than (px)", optimize: "Optimize", smoothness: "Smoothness", deleteImageAfterTrace: "Delete image after trace", tracePreview: "Preview", traceNoPaths: "No vector paths found. Adjust the trace settings.", traceBusy: "Tracing…", traceApply: "Apply trace", traceCancel: "Cancel",
    tracePaths: "paths", traceFadeImage: "Fade image", traceShowPoints: "Show points", traceClearBoundary: "Clear selection", traceApplied: "Vector paths created",
    dropFileOnCanvas: "Drop a file on the canvas", dropOneFile: "Drop one file at a time.", dropUnsupportedFile: "Choose an ATOMburn project, an SVG, or another supported artwork file.", dropReplaceProject: "Discard unsaved changes and open the dropped project?",
    rotateSelection: "Rotate selection", dialogError: "Open dialog",
    workspaceError: "The workspace stopped responding",
    workspaceRecoveryHint: "Reload the workspace to open the last automatically backed-up changes.",
    workspaceReload: "Reload workspace", workspaceOpenBlank: "Open a blank workspace",
    workspaceRecovered: "Unsaved workspace restored. Save it as an ATOMburn project.",
    workspaceBackupFailed: "Automatic workspace backup failed. Save the project manually.",
    replaceProject: "Discard unsaved changes and switch projects?",
  },
  de: {
    deleteLayer: "Ebene samt Objekten löschen",
    laserNeedsConnection: "Zum Rahmen oder Start zuerst den Laser verbinden.",
    laserNeedsHoming: "Für diese Verbindung fehlt die Referenzfahrt.",
    laserNeedsIdle: "Controllerzustand {state}. Rahmen und Start sind bei Idle verfügbar.",
    laserFault: "Laserstörung",
    laserPanel: "Laser", laserConnection: "Laserverbindung", connectLaser: "Laser verbinden", disconnectLaser: "Verbindung trennen", close: "Schließen", laserOffline: "Nicht verbunden", usbFallback: "USB (Diagnoseverbindung)", laserSupervision: "Ich bin am Laser. Der Arbeitsbereich ist frei, der Not-Aus ist erreichbar und andere Steuerprogramme sind geschlossen.", frameJob: "Rahmen", startLaser: "Laser starten", pause: "Pause", resume: "Fortsetzen", stop: "Stopp", homeLaser: "Referenzfahrt", assignLaserLayers: "Unter Ebenen den sichtbaren Objekten eine Bearbeitung zuweisen.", traceRasterFirst: "Rasterbilder für die Laserausgabe zuerst nachzeichnen.", setLaserPower: "Unter Ebenen die Leistung für das Material einstellen.", framingJob: "Rahmenfahrt bei ausgeschaltetem Laser …", runningJob: "Laserauftrag läuft …", frameComplete: "Rahmenfahrt abgeschlossen.", jobComplete: "Laserauftrag abgeschlossen.", laserStopped: "Stopp gesendet. Vor einem neuen Auftrag erneut verbinden und referenzieren.",
    project: "Projekt", newProject: "Neues Projekt", openProject: "Projekt öffnen", save: "Speichern", saveAs: "Speichern unter", import: "Importieren", exportSvg: "SVG exportieren", exportDxf: "DXF exportieren", exportStl: "STL exportieren (1 mm)",
    undo: "Rückgängig", redo: "Wiederholen", previewExport: "Vorschau & Export", arrange: "Anordnen", machine: "Maschine", device: "Gerät", motion: "Bewegung",
    camera: "Kamera", workspaceCamera: "Arbeitsbereichskamera", calibration: "Kalibrierung", laserTools: "Laserwerkzeuge", materialLibrary: "Materialbibliothek", settings: "Einstellungen", language: "Sprache",
    cameraConnecting: "Kamera wird verbunden …", cameraLive: "Livebild", cameraSnapshots: "Einzelbild · jede Sekunde aktualisiert", cameraOffline: "Kamera offline · Verbindung wird erneut versucht", cameraPaused: "Kamera pausiert", cameraImage: "Aktuelles LaserCam-Bild", cameraIllustration: "Illustration einer Laserkamera", cameraEnlarge: "Ansicht vergrößern",
    returningHome: "Fährt zur Home-Position zurück …",
    returnHomeAfterJob: "Nach jedem Laserauftrag zu Home fahren",
    reconnectLaser: "Laser neu verbinden",
    systemDefault: "Systemstandard", english: "Englisch", german: "Deutsch", about: "Über", languageSystem: "Die Sprache folgt standardmäßig der Systemsprache.",
    properties: "Eigenschaften", layers: "Ebenen", move: "Bewegen", inspector: "Inspektor", projectName: "Projektname", workArea: "Arbeitsbereich",
    objects: "Objekte", selected: "Ausgewählt", layer: "Ebene", layersCount: "Ebenen", processPalette: "Prozesspalette", mode: "Modus", speedPower: "Geschwindigkeit / Leistung",
    passes: "Durchläufe", show: "Anzeigen", hide: "Ausblenden", speed: "Geschwindigkeit", power: "Leistung", line: "Linie", fill: "Füllung", raster: "Raster",
    fillSettings: "Fülleinstellungen", lineSpacing: "Linienabstand mm", noAdditionalOperations: "Keine weiteren Operationen", addLineOperation: "Linienoperation hinzufügen", addFillOperation: "Fülloperation hinzufügen",
    color: "Farbe", increasePasses: "Durchläufe erhöhen", noProjectOpen: "Kein Projekt geöffnet", noLayers: "Keine Ebenen", text: "Text", content: "Inhalt", replacePlaceholder: "Textwerkzeug auswählen und hier den Platzhalter ersetzen.",
    font: "Schriftart", installedFonts: "Auf diesem Computer installierte Schriftarten.", sizeMm: "Größe mm", alignment: "Ausrichtung", left: "Links", center: "Zentriert", right: "Rechts", curveRadius: "Kurvenradius mm",
    straightText: "0 lässt den Text gerade; kleinere Radien werden auf einen gültigen Bogen begrenzt.", radiusClamped: "Der Radius wird auf die Hälfte der kürzeren Seite begrenzt.", rectangle: "Rechteck", cornerRadius: "Eckenradius mm", radiusClampedShort: "Der Radius wird auf die Hälfte der kürzeren Seite begrenzt.",
    emptyProject: "Leeres Projekt", createOrOpen: "Neues Projekt erstellen oder vorhandene Datei öffnen.", selectedCount: "ausgewählt", delete: "Löschen", copy: "Kopieren", paste: "Einfügen", duplicate: "Duplizieren", zoom: "Zoom", canvasZoom: "Canvas-Zoom", editorActions: "Editoraktionen", layerColors: "Ebenenfarben", newProjectNotSaved: "Neues Projekt · nicht gespeichert",
    trace: "Nachzeichnen", traceImage: "Bild nachzeichnen", traceMode: "Nachzeichnungsmodus", outlineTrace: "Kontur", transparencyTrace: "Transparenz", sketchTrace: "Skizze / adaptiv", cutoff: "Untere Schwelle", threshold: "Obere Schwelle", ignoreLessThan: "Kleiner als ignorieren (px)", optimize: "Optimierung", smoothness: "Glättung", deleteImageAfterTrace: "Bild nach dem Nachzeichnen löschen", tracePreview: "Vorschau", traceNoPaths: "Keine Vektorkonturen gefunden. Passe die Einstellungen an.", traceBusy: "Nachzeichnen…", traceApply: "Nachzeichnen übernehmen", traceCancel: "Abbrechen",
    tracePaths: "Pfade", traceFadeImage: "Bild abdunkeln", traceShowPoints: "Knoten anzeigen", traceClearBoundary: "Ausschnitt zurücksetzen", traceApplied: "Vektorpfade erstellt",
    dropFileOnCanvas: "Datei auf der Arbeitsfläche ablegen", dropOneFile: "Bitte jeweils eine Datei ablegen.", dropUnsupportedFile: "Wähle ein ATOMburn-Projekt, eine SVG oder eine andere unterstützte Grafikdatei.", dropReplaceProject: "Ungespeicherte Änderungen verwerfen und das abgelegte Projekt öffnen?",
    rotateSelection: "Auswahl drehen", dialogError: "Dialog öffnen",
    workspaceError: "Die Arbeitsfläche ist abgestürzt",
    workspaceRecoveryHint: "Lade die Arbeitsfläche neu, um den letzten automatisch gesicherten Stand zu öffnen.",
    workspaceReload: "Arbeitsfläche neu laden", workspaceOpenBlank: "Leere Arbeitsfläche öffnen",
    workspaceRecovered: "Ungespeicherter Arbeitsstand wiederhergestellt. Speichere ihn als ATOMburn-Projekt.",
    workspaceBackupFailed: "Automatische Sicherung fehlgeschlagen. Speichere das Projekt manuell.",
    replaceProject: "Ungespeicherte Änderungen verwerfen und das Projekt wechseln?",
  },
};

function isLanguage(value: unknown): value is Language { return value === "en" || value === "de"; }

export function languageFromSystem(languages: readonly string[] = typeof navigator === "undefined" ? [] : navigator.languages?.length ? navigator.languages : [navigator.language]): Language {
  return languages.some((language) => language.toLowerCase().startsWith("de")) ? "de" : "en";
}

export function getInitialLanguage(storage: Storage | undefined = typeof localStorage === "undefined" ? undefined : localStorage, systemLanguages?: readonly string[]): Language {
  try {
    const stored = storage?.getItem(LANGUAGE_STORAGE_KEY);
    if (isLanguage(stored)) return stored;
  } catch { /* use the system default when storage is unavailable */ }
  return languageFromSystem(systemLanguages);
}

export function getTranslations(language: Language): Record<TranslationKey, string> { return translations[language]; }

export type Translator = Record<TranslationKey, string>;

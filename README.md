# ATOMburn 0.55.0

ATOMburn is a private Windows application for preparing, simulating, and
executing laser jobs on exactly one device chain: **Windows PC -> Wi-Fi ->
Mintion LaserCam V2 -> USB -> ATOMSTACK X30 Pro**.

## Start ATOMburn

Use Windows with Node.js 24 or newer and pnpm 11.16.0.
[ATOMburn.cmd](ATOMburn.cmd) builds and opens the desktop app. You can also
open [ATOMburn-Test.cmd](ATOMburn-Test.cmd) and choose **2** to build and start
the production app locally. Options **3** and **4** run offline checks.

1. ATOMburn attempts to connect to the configured LaserCam when the desktop
   app opens and retries while waiting for the laser's first connection.
   The laser controls show the GRBL state. Use **Connect laser**
   to retry if needed, or **Device** to review connection settings.
2. Drag an SVG from Windows Explorer onto the work area or choose
   **Project → Import**. The import keeps existing layers and adds a vector
   layer with a line operation at 0% power.
3. Use **Frame** to check the bounding rectangle of the visible, enabled
   operations with the laser off, or go straight to the layer settings.
4. In **Layers**, set power, speed, and passes. Select **Start laser** in the
   controls below. ATOMburn sends the job to GRBL, displays progress, and
   waits for the controller to return to **Idle**. The laser head then
   returns with the laser off to the software home set under **Move**.
   The standard home position is X1/Y1 mm.

Framing and starting are independent actions available with an idle
controller and a valid job. A reference run is available under **Move**
when needed. If a button is disabled, the laser controls explain the
current blocker. A live camera image can be available while GRBL is offline.

Direct output supports vector line and fill operations. Trace images to vectors
and convert text to paths before sending them. Older projects can assign a line
or fill operation from the **Layers** panel.

## Implemented Application Capabilities

### Projects, imports, and editing

- Choose the file type under **Project → Save as**. Use `.atomburn` for the
  complete project, SVG for artwork, LBRN2 for LightBurn vectors and line or
  fill settings, DXF for CAD, or STL for closed contours as a 3D mesh.
  LBRN2 export reports any raster or text objects it omits. Convert these
  objects to paths to include them. Saving an export keeps the current
  ATOMburn project and its save location.
- Drag one file from Windows Explorer onto the grid. An `.atomburn` file
  opens as a project and keeps its saved coordinates. If the current project
  has unsaved changes, ATOMburn asks before replacing it.
- Dropped artwork such as SVG, PNG, or JPEG is added to the current project
  around the drop point at its original scale. Artwork that fits is kept
  inside the grid. Larger artwork can extend beyond the work area.
- Create, open, save, and save-as V3 `.atomburn` projects with legacy-version
  migration and recovery from backup or recovery copies.
- Unsaved workspace edits are backed up locally and restored on the next
  startup. Save the restored workspace as an ATOMburn project to keep it.
- Import SVG/SVGZ, DXF, CDR, LightBurn `.lbrn`/`.lbrn2`, PNG, JPEG, and BMP
  files, while preserving layers and reporting unsupported or malformed content.
- Trace raster outlines, transparency, or sketches with a live contour preview
  and optional selection area. Applying the trace creates a vector layer at the
  original image position and scale. The source image can be kept or removed.
- Export visible artwork as millimetre SVG or DXF, or as a 1 mm-extruded ASCII
  STL mesh for closed vector contours.
- Edit a 400 × 400 mm canvas with millimetre scales above and below the
  work area, a left-hand Y scale, software-home display, and cursor-centred zoom.
- Select and multi-select objects, move and resize with a live canvas preview,
  rotate, move with the keyboard, and use undo, redo, copy, paste, duplicate,
  and delete.
- Delete a layer and its objects from **Layers**, or undo the deletion.
- Draw rectangles, rounded rectangles, ellipses, lines, polygons, and text.
- Edit path nodes, split or cut paths, and create rectangular, circular, or
  path-based arrays.
- Edit text content, installed font, size, alignment, and curve radius; edit
  rectangle corner radii.
- Group, ungroup, align, distribute, mirror, rotate, scale, reorder, lock, and
  unlock objects; move selections to the origin or bed centre and create
  selection outlines.

### Operations, CAM, and materials

- Configure independent line, fill, and raster/image operations per layer,
  including speed, power, visibility, colour, passes, and fill spacing.
- Generate deterministic vector paths and even-odd fill scanlines with holes,
  islands, multiple passes, bounded resources, and conservative path planning.
- Process raster images with threshold, grayscale, or Floyd–Steinberg dithering,
  configurable interval, and bounded command counts.
- Preview toolpaths, bounds, estimated duration, power, and generated G-code;
  validate safe headers, footers, controller limits, and machine bounds before
  export as `.gc` or `.nc`.
- Open LightBurn `.clb` material libraries and native ATOMburn material-library
  JSON, save native libraries, and assign presets to layers.

### Camera, connection, and machine control

- View the LaserCam V2 MJPEG stream in **Camera**, pause it, or open a
  larger view. When streaming is unavailable, the app requests a snapshot
  each second. If the camera is offline, an illustration appears while the
  app retries automatically. A software-stop control remains available.
- Export printable lens and bed-alignment targets; capture eight lens-target
  views, detect the 44 circles, calculate lens distortion, and persist the
  resulting camera calibration.
- Detect five bed markers automatically, review quality, manually correct,
  accept or discard proposals, reject stale snapshots, and save verified
  camera-to-bed alignment with RMS and maximum-error limits.
- Connect through LaserCam TCP or direct USB diagnostics, store a local device
  profile, enumerate ports, and export redacted controller diagnostics.
- Home, jog, position the laser, frame the visible work, and start, pause,
  resume, or stop vector jobs from the workspace.
- Recover from connection loss, sleep/wake, network changes, timeouts, alarms,
  and renderer failures without automatic job resume.

### Application features

- Fixed-width sidebar with collapsible **Camera**, **Layers**, **Properties**,
  **Move**, and **Material Library** sections and laser controls at the bottom.
- Workspace menus close after selection or when the pointer leaves the menu.
- English and German interface selection with persisted preference.
- About dialog with platform, architecture, version, and repository actions.
- Central error reports with copyable details and explicit user-triggered issue
  handoff.
- Keyboard shortcuts, status and progress feedback, and reduced-motion-aware
  startup splash screen.

## Disclaimer

ATOMburn is provided as development and utility software without any guarantee
of particular suitability, availability, or freedom from defects. The software
may contain motion, communication, or output problems and is not a safety
control, protective device, or guarantee of any particular result.

Responsibility for the machine, workpiece, material, settings, working
environment, and compliance with all applicable regulations remains with the
user at all times. Before every job, the specific machine type, firmware state,
coordinates, focus, power, speed, material compatibility, and extraction must
be checked in particular. Unknown materials or parameters must first be tested
in a safe, supervised test.

An ATOMSTACK X30 Pro is a Class 4 laser system. Suitable enclosure, laser
protection, fire protection, ventilation or extraction, and a physical
emergency stop that is accessible at all times are required. The room must not
be left during a job. A software stop, preview, camera image, or successful
previous execution never replaces the manufacturer's operating instructions,
your own safety inspection, or the physical emergency stop.

By using ATOMburn, the user assumes responsibility for the risks of injury,
fire, smoke and material damage, machine damage, data loss, and damage to third
parties. To the extent permitted by law, the authors and contributors are not
liable for damage or loss resulting from use of, misuse of, or reliance on the
software. If anything is uncertain, do not start the job and consult a
qualified professional or the machine manufacturer.

## Documentation

1. [Goals and Scope](https://github.com/WolleKr/ATOMburn/blob/main/docs/01-ZIELBILD.md)
2. [LightBurn Feature Analysis](https://github.com/WolleKr/ATOMburn/blob/main/docs/02-LIGHTBURN-FUNKTIONEN.md)
3. [ATOMSTACK X30 Pro](https://github.com/WolleKr/ATOMburn/blob/main/docs/03-ATOMSTACK-X30-PRO.md)
4. [GRBL Communication](https://github.com/WolleKr/ATOMburn/blob/main/docs/04-GRBL-KOMMUNIKATION.md)
5. [Proposed Architecture](https://github.com/WolleKr/ATOMburn/blob/main/docs/05-ARCHITEKTUR.md)
6. [CAM, Rasterization, and G-Code](https://github.com/WolleKr/ATOMburn/blob/main/docs/06-CAM-UND-GCODE.md)
7. [Open-Source Projects](https://github.com/WolleKr/ATOMburn/blob/main/docs/07-OPEN-SOURCE-PROJEKTE.md)
8. [Library Candidates](https://github.com/WolleKr/ATOMburn/blob/main/docs/08-BIBLIOTHEKEN.md)
9. [Roadmap](https://github.com/WolleKr/ATOMburn/blob/main/docs/09-ROADMAP.md)
10. [Safety](https://github.com/WolleKr/ATOMburn/blob/main/docs/10-SICHERHEIT.md)
11. [Licenses and Reuse Rules](https://github.com/WolleKr/ATOMburn/blob/main/docs/11-LIZENZEN.md)
12. [Hardware and Test Plan](https://github.com/WolleKr/ATOMburn/blob/main/docs/12-TESTPLAN.md)
13. [Open Questions and Required Data](https://github.com/WolleKr/ATOMburn/blob/main/docs/13-OFFENE-FRAGEN.md)
14. [Mintion LaserCam V2](https://github.com/WolleKr/ATOMburn/blob/main/docs/14-MINTION-LASERCAM-V2.md)
15. [MeerK40t Analysis and Reuse](https://github.com/WolleKr/ATOMburn/blob/main/docs/15-MEERK40T-ANALYSE.md)
16. [Binding Development Plan with Sprints and Test Gates](https://github.com/WolleKr/ATOMburn/blob/main/docs/16-DEV-PLAN.md)
17. [Project Format](https://github.com/WolleKr/ATOMburn/blob/main/docs/17-PROJEKTFORMAT.md)
18. [Import Formats](https://github.com/WolleKr/ATOMburn/blob/main/docs/18-IMPORT-FORMATE.md)
19. [Offline GRBL Core](https://github.com/WolleKr/ATOMburn/blob/main/docs/19-GRBL-KERN.md)
20. [Connection Diagnostics](https://github.com/WolleKr/ATOMburn/blob/main/docs/20-VERBINDUNGSDIAGNOSE.md)
21. [Safe Machine Control](https://github.com/WolleKr/ATOMburn/blob/main/docs/21-MASCHINENSTEUERUNG.md)
22. [Camera-Based Workpiece Localization](docs/22-KAMERA-WERKSTUECKLOKALISIERUNG.md)

## Open-source references and licensing

ATOMburn is released under the [MIT License](LICENSE). Runtime dependency
licenses and notices are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

ATOMburn does not bundle the referenced LaserWeb4 or MeerK40t applications.
They are external technical references only; their official repositories and
licenses are documented in [docs/REFERENCES.md](docs/REFERENCES.md). Reference
links do not grant permission to copy source code, assets, documentation, or
trademarks.

ATOMburn is not affiliated with, sponsored by, or endorsed by ATOMSTACK,
Mintion, LaserCam, LightBurn, LaserWeb4, MeerK40t, or the other referenced
projects. Product names are used only to describe compatibility or references.

import { describe, expect, it } from "vitest";
import { createProject, parseProject } from "../apps/desktop/src/domain/project";
import { createEditorHistory, reduceEditor } from "../apps/desktop/src/editor/editor-state";

describe("delete layer", () => {
  it("removes its objects and operation references, supports undo and redo", () => {
    const project = createProject();
    project.layers.push({ id: "import", name: "SVG", visible: true, locked: false });
    project.objects = [
      { id: "a", name: "A", type: "rectangle", layerId: project.layers[0]!.id, transform: [1,0,0,1,1,1], widthMm: 10, heightMm: 10, cornerRadiusMm: 0 },
      { id: "b", name: "B", type: "rectangle", layerId: "import", transform: [1,0,0,1,20,20], widthMm: 10, heightMm: 10, cornerRadiusMm: 0 }
    ];
    project.operations = [
      { id: "shared", name: "Shared", kind: "line", objectIds: ["a","b"], enabled: true, speedMmPerMin: 1000, powerPercent: 10, passes: 1 },
      { id: "only", name: "Only", kind: "line", objectIds: ["b"], enabled: true, speedMmPerMin: 1000, powerPercent: 10, passes: 1 }
    ];
    let history = reduceEditor(createEditorHistory(project), { type: "select", id: "b" });
    history = reduceEditor(history, { type: "delete-layer", layerId: "import" });
    expect(history.present.project.objects.map(o => o.id)).toEqual(["a"]);
    expect(history.present.project.operations).toEqual([{ ...project.operations[0], objectIds: ["a"] }]);
    expect(history.present.selectedIds).toEqual([]);
    expect(parseProject(history.present.project)).toEqual(history.present.project);
    const undone = reduceEditor(history, { type: "undo" });
    expect(undone.present.project).toEqual(project);
    expect(reduceEditor(undone, { type: "redo" }).present).toEqual(history.present);
  });

  it("keeps a valid empty layer when deleting the final layer", () => {
    const project = createProject();
    const history = reduceEditor(createEditorHistory(project), { type: "delete-layer", layerId: project.layers[0]!.id });
    expect(history.present.project.layers).toHaveLength(1);
    expect(parseProject(history.present.project)).toEqual(history.present.project);
  });
});

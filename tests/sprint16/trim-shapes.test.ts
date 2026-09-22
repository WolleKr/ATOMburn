import { describe, expect, it } from "vitest";
import { createProject, type ProjectDocument } from "../../apps/desktop/src/domain/project";
import { createEditorHistory, reduceEditor } from "../../apps/desktop/src/editor/editor-state";
import { findTrimSegment } from "../../apps/desktop/src/editor/trim-shapes";

const identity = [1, 0, 0, 1, 0, 0] as [number, number, number, number, number, number];
const layer = { id: "layer-1", name: "Layer 1", visible: true, locked: false, color: "#68c5e8" } as const;

function project(objects: ProjectDocument["objects"], operations: ProjectDocument["operations"] = []): ProjectDocument {
  return { ...createProject(), layers: [layer], objects, operations };
}

function path(id: string, pointsMm: Array<[number, number]>, closed = false, transform = identity) {
  return { id, name: id, layerId: layer.id, type: "path" as const, closed, pointsMm, transform };
}

describe("Trim Shapes", () => {
  it("deletes an unconnected shape completely", () => {
    const history = createEditorHistory(project([path("line", [[0, 0], [100, 0]])]));
    const trimmed = reduceEditor(history, { type: "trim-path", objectId: "line", segmentIndex: 0, pointMm: [40, 0] });
    expect(trimmed.present.project.objects).toEqual([]);
    expect(trimmed.present.selectedIds).toEqual([]);
  });

  it("trims an open line only from the click side to the crossing", () => {
    const history = createEditorHistory(project([path("line", [[0, 0], [100, 0]]), path("crossing", [[50, -20], [50, 20]])]));
    const left = reduceEditor(history, { type: "trim-path", objectId: "line", segmentIndex: 0, pointMm: [20, 0] });
    expect(left.present.project.objects.find((object) => object.id === "line")).toMatchObject({ type: "path", pointsMm: [[50, 0], [100, 0]], transform: identity });
    const right = reduceEditor(history, { type: "trim-path", objectId: "line", segmentIndex: 0, pointMm: [80, 0] });
    expect(right.present.project.objects.find((object) => object.id === "line")).toMatchObject({ type: "path", pointsMm: [[0, 0], [50, 0]], transform: identity });
  });

  it("keeps the remainder of a crossed closed shape together and converts it to a path", () => {
    const rectangle = { id: "target", name: "Target", layerId: layer.id, type: "rectangle" as const, widthMm: 100, heightMm: 80, cornerRadiusMm: 0, transform: [1, 0, 0, 1, 20, 20] as [number, number, number, number, number, number] };
    const history = createEditorHistory(project([rectangle, path("crossing", [[70, 10], [70, 120]])]));
    const trimmed = reduceEditor(history, { type: "trim-path", objectId: "target", segmentIndex: 0, pointMm: [40, 20] });
    expect(trimmed.present.project.objects).toHaveLength(2);
    expect(trimmed.present.project.objects.find((object) => object.id === "target")).toMatchObject({ type: "path", closed: false, pointsMm: [[70, 20], [120, 20], [120, 100], [20, 100], [20, 20]], transform: identity });
    expect(trimmed.present.selectedIds).toEqual(["target"]);
    expect(reduceEditor(trimmed, { type: "undo" }).present.project.objects).toHaveLength(2);
  });

  it("uses the clicked interval between multiple crossings and updates operation references", () => {
    const document = project([path("target", [[0, 0], [100, 0]]), path("left", [[25, -20], [25, 20]]), path("right", [[75, -20], [75, 20]])], [{ id: "line-1", name: "Line", kind: "line", objectIds: ["target"], enabled: true, speedMmPerMin: 100, powerPercent: 10, passes: 1 }]);
    const trimmed = reduceEditor(createEditorHistory(document), { type: "trim-path", objectId: "target", segmentIndex: 0, pointMm: [50, 0] });
    expect(trimmed.present.project.objects.filter((object) => object.id.startsWith("target"))).toHaveLength(2);
    expect(trimmed.present.project.operations[0]?.objectIds).toEqual(["target", "target-trim-1"]);
  });

  it("previews the interval that will actually be removed", () => {
    const document = project([path("line", [[0, 0], [100, 0]]), path("crossing", [[50, -20], [50, 20]])]);
    const candidate = findTrimSegment(document, [20, 0], new Set([layer.id]), new Set());
    expect(candidate).toMatchObject({ objectId: "line", segmentIndex: 0, a: [0, 0], b: [50, 0] });
  });
});

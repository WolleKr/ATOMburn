import { expect, test } from "vitest";
import { createProject, type ProjectObject } from "../apps/desktop/src/domain/project";
import { createEditorHistory, reduceEditor } from "../apps/desktop/src/editor/editor-state";

test("pastes a separate group and carries over its layer and operation", () => {
  const project = createProject();
  const layerId = project.layers[0]!.id;
  const rectangle: ProjectObject = {
    id: "shape", name: "Rectangle", type: "rectangle", layerId, groupId: "group-1",
    widthMm: 10, heightMm: 8, cornerRadiusMm: 0, transform: [1, 0, 0, 1, 20, 20]
  };
  project.objects.push(rectangle, { ...rectangle, id: "second" });
  project.operations.push({
    id: "line", name: "Line", kind: "line", objectIds: ["shape", "second"],
    enabled: true, speedMmPerMin: 1_000, powerPercent: 15, passes: 1
  });
  const selected = reduceEditor(createEditorHistory(project), { type: "select", id: "shape" });
  const copied = reduceEditor(selected, { type: "copy" });
  const pasted = reduceEditor(copied, { type: "paste" });
  const [first, second] = pasted.present.project.objects.slice(2);
  expect(first).toMatchObject({ layerId, transform: [1, 0, 0, 1, 25, 25] });
  expect(first?.groupId).toBe(second?.groupId);
  expect(first?.groupId).not.toBe(rectangle.groupId);
  expect(pasted.present.project.operations[0]?.objectIds).toEqual(["shape", "second", first?.id, second?.id]);
  expect(reduceEditor(pasted, { type: "undo" }).present.project).toEqual(project);
});

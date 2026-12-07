import { describe, expect, it } from "vitest";
import { rasterTransform } from "../../apps/desktop/src/domain/project-geometry";
import { createProject } from "../../apps/desktop/src/domain/project";
import { createEditorHistory, reduceEditor } from "../../apps/desktop/src/editor/editor-state";

describe("Raster trace editor command", () => {
  it("creates grouped paths in the raster coordinate system and can undo", () => {
    const project = createProject("Trace fixture");
    const raster = {
      id: "image-1",
      name: "image.png",
      layerId: "layer-1",
      type: "raster" as const,
      widthMm: 40,
      heightMm: 20,
      mimeType: "image/png" as const,
      dataBase64: "AAAA",
      transform: rasterTransform(12, 18, 20)
    };
    const history = createEditorHistory({ ...project, objects: [raster] });
    const traced = reduceEditor(history, {
      type: "trace-raster",
      sourceObjectId: raster.id,
      deleteSource: true,
      paths: [
        { closed: true, pointsMm: [[0, 0], [40, 0], [40, 20], [0, 20]] },
        { closed: false, pointsMm: [[4, 4], [36, 16]] }
      ]
    });

    expect(traced.present.project.objects).toHaveLength(2);
    expect(traced.present.project.objects.every((object) => object.type === "path")).toBe(true);
    expect(traced.present.project.objects.map((object) => object.groupId)).toEqual(["trace-group-1", "trace-group-1"]);
    expect(traced.present.project.objects.map((object) => object.transform)).toEqual([raster.transform, raster.transform]);
    expect(traced.present.project.operations).toEqual([
      expect.objectContaining({ kind: "line", objectIds: traced.present.selectedIds, powerPercent: 0 })
    ]);
    expect(traced.present.selectedIds).toHaveLength(2);
    expect(reduceEditor(traced, { type: "undo" }).present.project.objects).toEqual([raster]);
  });
});

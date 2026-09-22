import { describe, expect, it } from "vitest";
import { createProject, type ProjectDocument } from "../../apps/desktop/src/domain/project.js";
import { exportDocument } from "../../apps/desktop/src/exporters/export-document.js";

function projectWithObjects(): ProjectDocument {
  const project = createProject("Export fixture");
  const layer = project.layers[0]!;
  return {
    ...project,
    objects: [
      { id: "rectangle-1", name: "Rectangle", layerId: layer.id, type: "rectangle", widthMm: 10, heightMm: 20, cornerRadiusMm: 0, transform: [1, 0, 0, 1, 5, 6] },
      { id: "path-1", name: "Triangle", layerId: layer.id, type: "path", closed: true, pointsMm: [[0, 0], [5, 0], [0, 5]], transform: [1, 0, 0, 1, 30, 30] }
    ]
  };
}

describe("artwork export", () => {
  it("writes millimetre SVG with project geometry and layer metadata", () => {
    const result = exportDocument(projectWithObjects(), "svg");
    expect(result.content).toContain('width="400mm"');
    expect(result.content).toContain('data-layer="Layer 1"');
    expect(result.content).toContain('width="10" height="20"');
    expect(result.content).toContain("M 0 0 L 5 0 L 0 5 Z");
  });

  it("writes a standards-readable DXF with closed and open geometry entities", () => {
    const result = exportDocument(projectWithObjects(), "dxf");
    expect(result.content).toContain("$INSUNITS\n70\n4");
    expect(result.content).toContain("LWPOLYLINE");
    expect(result.content).toContain("\n70\n1\n");
  });

  it("extrudes closed vector contours into an ASCII STL", () => {
    const result = exportDocument(projectWithObjects(), "stl", { stlThicknessMm: 2 });
    expect(result.content.startsWith("solid atomburn\n")).toBe(true);
    expect(result.content).toContain("vertex 5 6 2");
    expect((result.content.match(/facet normal/g) ?? []).length).toBeGreaterThan(12);
  });

  it("rejects STL export when only open paths are present", () => {
    const project = createProject("Open path");
    project.objects = [{ id: "line-1", name: "Line", layerId: project.layers[0]!.id, type: "path", closed: false, pointsMm: [[0, 0], [10, 0]], transform: [1, 0, 0, 1, 0, 0] }];
    expect(() => exportDocument(project, "stl")).toThrow(/closed vector geometry/);
  });
});

import type { ProjectDocument } from "./project.js";

export function laserOperations(project: ProjectDocument): ProjectDocument["operations"] {
  const visibleLayers = new Set(project.layers.filter(layer => layer.visible).map(layer => layer.id));
  const visibleObjects = new Set(project.objects.filter(object => visibleLayers.has(object.layerId)).map(object => object.id));
  return project.operations.filter(operation => operation.enabled).flatMap(operation => {
    const objectIds = operation.objectIds.filter(id => visibleObjects.has(id));
    return objectIds.length ? [{ ...operation, objectIds }] : [];
  });
}

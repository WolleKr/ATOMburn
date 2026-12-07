export const VECTOR_FILE_EXTENSIONS = ["svg", "svgz", "dxf", "cdr", "lbrn", "lbrn2"] as const;
export const RASTER_FILE_EXTENSIONS = ["png", "jpg", "jpeg", "bmp"] as const;
export const ARTWORK_FILE_EXTENSIONS: readonly string[] = [...VECTOR_FILE_EXTENSIONS, ...RASTER_FILE_EXTENSIONS];

export function fileExtension(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
}

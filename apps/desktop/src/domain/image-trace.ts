export type ImageTraceMode = "outline" | "transparency" | "sketch";

export interface ImageTraceBoundary {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ImageTraceRequest {
  dataBase64: string;
  widthMm: number;
  heightMm: number;
  mode: ImageTraceMode;
  cutoff: number;
  threshold: number;
  ignoreLessThan: number;
  optimize: number;
  smoothness: number;
  boundary?: ImageTraceBoundary;
}

export interface ImageTracePath {
  pointsMm: Array<[number, number]>;
  closed: boolean;
}

export interface ImageTraceResult {
  sourceWidthPx: number;
  sourceHeightPx: number;
  paths: ImageTracePath[];
}

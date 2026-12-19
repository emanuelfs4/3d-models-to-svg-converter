export type SvgExportMode =
  | 'hidden-line'
  | 'shaded-lines'
  | 'flat-shaded'
  | 'wireframe';

export type CameraProjection = 'perspective' | 'orthographic';

export type CameraPreset =
  | 'isometric'
  | 'front'
  | 'back'
  | 'left'
  | 'right'
  | 'top'
  | 'bottom';

export type HlrQuality = 'fast' | 'balanced' | 'high';

export type SvgResolutionPreset =
  | 'viewport'
  | '1920x1080'
  | '1080x1080'
  | 'a4-landscape'
  | 'a4-portrait';

export type ViewportDisplayStyle = 'shaded' | 'clay' | 'wireframe';

export type TransformGizmoMode = 'orbit' | 'translate' | 'rotate' | 'scale';

export interface ModelTransform {
  position: { x: number; y: number; z: number };
  rotation: { x: number; y: number; z: number };
  scale: { x: number; y: number; z: number };
}

export const DEFAULT_MODEL_TRANSFORM: ModelTransform = {
  position: { x: 0, y: 0, z: 0 },
  rotation: { x: 0, y: 0, z: 0 },
  scale: { x: 1, y: 1, z: 1 },
};

export interface ModelFootprint {
  widthRatio: number;
  heightRatio: number;
  outWidth: number;
  outHeight: number;
  unit: 'px' | 'mm';
  modelSpanW: number;
  modelSpanH: number;
}

export interface CameraState {
  position: [number, number, number];
  target: [number, number, number];
  zoom: number;
}

export type HistoryCategory =
  | 'model'
  | 'style'
  | 'transform'
  | 'camera'
  | 'canvas';

export interface EditorSnapshot {
  exportOptions: SvgExportOptions;
  modelTransform: ModelTransform;
  proportionalScale: boolean;
  projection: CameraProjection;
  displayStyle: ViewportDisplayStyle;
  cameraState: CameraState | null;
}

export interface HistoryEntry {
  id: number;
  label: string;
  category: HistoryCategory;
  timestamp: number;
  snapshot: EditorSnapshot;
  coalesceKey?: string;
}

export interface SvgExportOptions {
  mode: SvgExportMode;
  creaseAngle: number;
  strokeColor: string;
  strokeWidth: number;
  silhouetteMultiplier: number;
  showHiddenLines: boolean;
  hiddenLineColor: string;
  hiddenLineDash: string;
  backgroundColor: string;
  transparentBackground: boolean;
  quality: HlrQuality;
  optimizePaths: boolean;
  wireframeCreasesOnly: boolean;
  resolutionPreset: SvgResolutionPreset;
}

export interface ModelInfo {
  name: string;
  format: string;
  meshCount: number;
  triangleCount: number;
  vertexCount: number;
  dimensions: { x: number; y: number; z: number };
}

export interface SvgExportStats {
  silhouettePaths: number;
  creasePaths: number;
  hiddenPaths: number;
  polygonCount: number;
  durationMs: number;
  byteSize: number;
}

export interface SvgExportResult {
  svg: string;
  width: number;
  height: number;
  stats: SvgExportStats;
}

export interface ModelRotation {
  x: number;
  y: number;
  z: number;
}

export interface ExportProgress {
  stage: string;
  percent: number;
}

export const DEFAULT_EXPORT_OPTIONS: SvgExportOptions = {
  mode: 'hidden-line',
  creaseAngle: 22,
  strokeColor: '#111827',
  strokeWidth: 1.25,
  silhouetteMultiplier: 1.65,
  showHiddenLines: false,
  hiddenLineColor: '#94a3b8',
  hiddenLineDash: '5 4',
  backgroundColor: '#ffffff',
  transparentBackground: false,
  quality: 'balanced',
  optimizePaths: true,
  wireframeCreasesOnly: false,
  resolutionPreset: 'viewport',
};

export const SUPPORTED_EXTENSIONS = [
  '.obj',
  '.stl',
  '.glb',
  '.gltf',
  '.fbx',
  '.ply',
  '.3mf',
] as const;

export const SUPPORTED_ACCEPT_ATTR =
  '.obj,.mtl,.stl,.glb,.gltf,.fbx,.ply,.3mf';

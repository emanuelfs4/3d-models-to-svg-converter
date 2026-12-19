import * as THREE from 'three';
import {
  ExportProgress,
  SvgExportOptions,
  SvgExportResult,
  SvgResolutionPreset,
} from '../types/svg';
import { bakeSceneForExport, extractEdges } from './edgeExtractor';
import { computeHiddenLineRemoval, projectEdgesDirect } from './hlrEngine';
import { projectShadedPolygons } from './shadedProjector';

export interface ResolvedSvgDimensions {
  width: number;
  height: number;
  attrWidth: string;
  attrHeight: string;
  unit: 'px' | 'mm';
  physicalWidth: number;
  physicalHeight: number;
}

export interface ExportFrameRect {
  left: number;
  top: number;
  width: number;
  height: number;
  isCropped: boolean;
  dims: ResolvedSvgDimensions;
}

export function resolveOutputDimensions(
  preset: SvgResolutionPreset,
  viewportWidth: number,
  viewportHeight: number
): ResolvedSvgDimensions {
  const safeW = Math.max(100, Math.round(viewportWidth));
  const safeH = Math.max(100, Math.round(viewportHeight));

  switch (preset) {
    case '1920x1080':
      return {
        width: 1920,
        height: 1080,
        attrWidth: '1920',
        attrHeight: '1080',
        unit: 'px',
        physicalWidth: 1920,
        physicalHeight: 1080,
      };
    case '1080x1080':
      return {
        width: 1080,
        height: 1080,
        attrWidth: '1080',
        attrHeight: '1080',
        unit: 'px',
        physicalWidth: 1080,
        physicalHeight: 1080,
      };
    case 'a4-landscape':
      return {
        width: 1122.52,
        height: 793.7,
        attrWidth: '297mm',
        attrHeight: '210mm',
        unit: 'mm',
        physicalWidth: 297,
        physicalHeight: 210,
      };
    case 'a4-portrait':
      return {
        width: 793.7,
        height: 1122.52,
        attrWidth: '210mm',
        attrHeight: '297mm',
        unit: 'mm',
        physicalWidth: 210,
        physicalHeight: 297,
      };
    case 'viewport':
    default:
      return {
        width: safeW,
        height: safeH,
        attrWidth: String(safeW),
        attrHeight: String(safeH),
        unit: 'px',
        physicalWidth: safeW,
        physicalHeight: safeH,
      };
  }
}

/**
 * Computes the centered viewfinder rectangle inside the 3D viewport that matches
 * the selected SVG output aspect ratio 1:1.
 */
export function computeExportFrameRect(
  viewportWidth: number,
  viewportHeight: number,
  preset: SvgResolutionPreset
): ExportFrameRect {
  const dims = resolveOutputDimensions(preset, viewportWidth, viewportHeight);
  const vw = Math.max(1, viewportWidth);
  const vh = Math.max(1, viewportHeight);

  if (preset === 'viewport') {
    return {
      left: 0,
      top: 0,
      width: vw,
      height: vh,
      isCropped: false,
      dims,
    };
  }

  const targetAspect = dims.width / dims.height;
  const viewAspect = vw / vh;

  let frameW: number;
  let frameH: number;
  if (targetAspect <= viewAspect) {
    frameH = vh;
    frameW = vh * targetAspect;
  } else {
    frameW = vw;
    frameH = vw / targetAspect;
  }

  return {
    left: (vw - frameW) / 2,
    top: (vh - frameH) / 2,
    width: frameW,
    height: frameH,
    isCropped: Math.abs(frameW - vw) > 2 || Math.abs(frameH - vh) > 2,
    dims,
  };
}

/**
 * Clones the active camera and adjusts its projection to match the exact viewfinder
 * rectangle inside the 3D viewport (so what appears inside the crop frame exports 1:1).
 */
export function createExportCamera(
  sourceCamera: THREE.Camera,
  targetWidth: number,
  targetHeight: number,
  viewportWidth?: number,
  viewportHeight?: number
): THREE.Camera {
  sourceCamera.updateMatrixWorld(true);
  const targetAspect = targetWidth / targetHeight;
  const viewAspect =
    viewportWidth && viewportHeight && viewportHeight > 0
      ? viewportWidth / viewportHeight
      : targetAspect;

  // Vertical scale factor relative to full viewport height when letterboxed top/bottom
  const verticalFraction = targetAspect > viewAspect ? viewAspect / targetAspect : 1;

  if (sourceCamera instanceof THREE.PerspectiveCamera) {
    const cam = sourceCamera.clone();
    cam.aspect = targetAspect;
    if (verticalFraction < 0.999) {
      const halfFovRad = THREE.MathUtils.degToRad(sourceCamera.fov / 2);
      const croppedFovRad = 2 * Math.atan(Math.tan(halfFovRad) * verticalFraction);
      cam.fov = THREE.MathUtils.radToDeg(croppedFovRad);
    }
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld(true);
    return cam;
  }

  if (sourceCamera instanceof THREE.OrthographicCamera) {
    const cam = sourceCamera.clone();
    const halfH = ((cam.top - cam.bottom) / 2) * verticalFraction;
    const centerY = (cam.top + cam.bottom) / 2;
    const centerX = (cam.left + cam.right) / 2;
    const halfW = halfH * targetAspect;
    cam.left = centerX - halfW;
    cam.right = centerX + halfW;
    cam.top = centerY + halfH;
    cam.bottom = centerY - halfH;
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld(true);
    return cam;
  }

  return sourceCamera;
}

function escapeXmlAttr(val: string): string {
  return val.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

/**
 * Generates a clean, layered vector SVG snapshot of the exact current 3D view.
 */
export async function generateSvgFromView(
  modelRoot: THREE.Object3D,
  activeCamera: THREE.Camera,
  viewportWidth: number,
  viewportHeight: number,
  options: SvgExportOptions,
  onProgress?: (progress: ExportProgress) => void
): Promise<SvgExportResult> {
  const startTime = performance.now();

  const dims = resolveOutputDimensions(
    options.resolutionPreset,
    viewportWidth,
    viewportHeight
  );
  const exportCamera = createExportCamera(
    activeCamera,
    dims.width,
    dims.height,
    viewportWidth,
    viewportHeight
  );

  onProgress?.({ stage: 'Preparing 3D geometry & BVH index', percent: 5 });
  await new Promise((resolve) => setTimeout(resolve, 0));

  const baked = bakeSceneForExport(modelRoot, exportCamera);

  let silhouettePaths: string[] = [];
  let creasePaths: string[] = [];
  let hiddenPaths: string[] = [];
  let polygons: ReturnType<typeof projectShadedPolygons> = [];

  if (options.mode === 'wireframe') {
    onProgress?.({ stage: 'Projecting wireframe edges', percent: 45 });
    const edges = extractEdges(
      baked,
      options.creaseAngle,
      !options.wireframeCreasesOnly
    );
    creasePaths = projectEdgesDirect(
      edges,
      exportCamera,
      dims.width,
      dims.height,
      options.optimizePaths
    );
  } else if (options.mode === 'flat-shaded') {
    onProgress?.({ stage: 'Projecting & sorting shaded polygons', percent: 55 });
    polygons = projectShadedPolygons(baked, exportCamera, dims.width, dims.height);
  } else if (options.mode === 'hidden-line' || options.mode === 'shaded-lines') {
    if (options.mode === 'shaded-lines') {
      onProgress?.({ stage: 'Projecting shaded polygons', percent: 12 });
      polygons = projectShadedPolygons(baked, exportCamera, dims.width, dims.height);
    }

    onProgress?.({ stage: 'Extracting silhouettes & sharp creases', percent: 18 });
    const edges = extractEdges(baked, options.creaseAngle, false);

    const hlr = await computeHiddenLineRemoval(
      baked,
      edges,
      exportCamera,
      dims.width,
      dims.height,
      {
        quality: options.quality,
        showHiddenLines: options.mode === 'hidden-line' && options.showHiddenLines,
        optimizePaths: options.optimizePaths,
        onProgress,
      }
    );
    silhouettePaths = hlr.silhouettePaths;
    creasePaths = hlr.creasePaths;
    hiddenPaths = hlr.hiddenPaths;
  }

  // Dispose temporary baked geometry
  baked.geometry.dispose();

  onProgress?.({ stage: 'Assembling SVG document', percent: 97 });

  const lines: string[] = [];
  lines.push(`<?xml version="1.0" encoding="UTF-8"?>`);
  lines.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${dims.attrWidth}" height="${dims.attrHeight}" viewBox="0 0 ${dims.width} ${dims.height}">`
  );
  lines.push(
    `  <!-- Generated by 3D to SVG Studio (${escapeXmlAttr(options.mode)} mode) -->`
  );

  if (!options.transparentBackground) {
    lines.push(
      `  <rect id="background" width="${dims.width}" height="${dims.height}" fill="${escapeXmlAttr(options.backgroundColor)}" />`
    );
  }

  // Layer 1: Shaded polygons (flat-shaded or shaded-lines mode)
  if (polygons.length > 0) {
    lines.push(
      `  <g id="shaded-faces" stroke-width="0.45" stroke-linejoin="round">`
    );
    for (let i = 0; i < polygons.length; i++) {
      const p = polygons[i];
      lines.push(
        `    <polygon points="${p.pointsAttr}" fill="${p.fill}" stroke="${p.fill}" />`
      );
    }
    lines.push(`  </g>`);
  }

  // Layer 2: Hidden dashed lines (technical drawing mode)
  if (hiddenPaths.length > 0) {
    const hiddenWidth = Math.max(0.4, Number((options.strokeWidth * 0.72).toFixed(2)));
    lines.push(
      `  <g id="hidden-lines" fill="none" stroke="${escapeXmlAttr(options.hiddenLineColor)}" stroke-width="${hiddenWidth}" stroke-dasharray="${escapeXmlAttr(options.hiddenLineDash)}" stroke-linecap="round" stroke-linejoin="round">`
    );
    for (let i = 0; i < hiddenPaths.length; i++) {
      lines.push(`    <path d="${hiddenPaths[i]}" />`);
    }
    lines.push(`  </g>`);
  }

  // Layer 3: Interior crease / wireframe lines
  if (creasePaths.length > 0) {
    const groupId = options.mode === 'wireframe' ? 'wireframe' : 'creases';
    lines.push(
      `  <g id="${groupId}" fill="none" stroke="${escapeXmlAttr(options.strokeColor)}" stroke-width="${options.strokeWidth}" stroke-linecap="round" stroke-linejoin="round">`
    );
    for (let i = 0; i < creasePaths.length; i++) {
      lines.push(`    <path d="${creasePaths[i]}" />`);
    }
    lines.push(`  </g>`);
  }

  // Layer 4: Outer silhouettes & open boundaries (heavier stroke for visual hierarchy)
  if (silhouettePaths.length > 0) {
    const silWidth = Number(
      (options.strokeWidth * options.silhouetteMultiplier).toFixed(2)
    );
    lines.push(
      `  <g id="silhouettes" fill="none" stroke="${escapeXmlAttr(options.strokeColor)}" stroke-width="${silWidth}" stroke-linecap="round" stroke-linejoin="round">`
    );
    for (let i = 0; i < silhouettePaths.length; i++) {
      lines.push(`    <path d="${silhouettePaths[i]}" />`);
    }
    lines.push(`  </g>`);
  }

  lines.push(`</svg>`);

  const svg = lines.join('\n');
  const durationMs = Math.round(performance.now() - startTime);
  const byteSize = new Blob([svg]).size;

  onProgress?.({ stage: 'Done', percent: 100 });

  return {
    svg,
    width: dims.width,
    height: dims.height,
    stats: {
      silhouettePaths: silhouettePaths.length,
      creasePaths: creasePaths.length,
      hiddenPaths: hiddenPaths.length,
      polygonCount: polygons.length,
      durationMs,
      byteSize,
    },
  };
}

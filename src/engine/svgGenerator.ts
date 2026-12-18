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
      return { width: 1920, height: 1080, attrWidth: '1920', attrHeight: '1080' };
    case '1080x1080':
      return { width: 1080, height: 1080, attrWidth: '1080', attrHeight: '1080' };
    case 'a4-landscape':
      return { width: 1122.52, height: 793.7, attrWidth: '297mm', attrHeight: '210mm' };
    case 'a4-portrait':
      return { width: 793.7, height: 1122.52, attrWidth: '210mm', attrHeight: '297mm' };
    case 'viewport':
    default:
      return { width: safeW, height: safeH, attrWidth: String(safeW), attrHeight: String(safeH) };
  }
}

/**
 * Clones the active camera and adjusts its projection aspect ratio to match the target
 * SVG dimensions without stretching the 3D scene.
 */
function createExportCamera(
  sourceCamera: THREE.Camera,
  targetWidth: number,
  targetHeight: number
): THREE.Camera {
  sourceCamera.updateMatrixWorld(true);
  const targetAspect = targetWidth / targetHeight;

  if (sourceCamera instanceof THREE.PerspectiveCamera) {
    const cam = sourceCamera.clone();
    cam.aspect = targetAspect;
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld(true);
    return cam;
  }

  if (sourceCamera instanceof THREE.OrthographicCamera) {
    const cam = sourceCamera.clone();
    const halfH = (cam.top - cam.bottom) / 2;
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
  const exportCamera = createExportCamera(activeCamera, dims.width, dims.height);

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

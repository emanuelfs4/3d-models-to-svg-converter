import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { bakeSceneForExport, extractEdges } from '../edgeExtractor';
import { chainSegmentsToSvgPaths } from '../hlrEngine';
import {
  computeExportFrameRect,
  generateSvgFromView,
} from '../svgGenerator';
import { loadModelFromFiles, normalizeModelObject } from '../modelLoader';
import { SAMPLE_MODELS } from '../sampleModels';
import { DEFAULT_EXPORT_OPTIONS } from '../../types/svg';

function createIsometricCamera(orthographic = false): THREE.Camera {
  if (orthographic) {
    const cam = new THREE.OrthographicCamera(-3, 3, 3, -3, 0.1, 100);
    cam.position.set(4, 4, 4);
    cam.lookAt(0, 0, 0);
    cam.updateMatrixWorld(true);
    cam.updateProjectionMatrix();
    return cam;
  }
  const cam = new THREE.PerspectiveCamera(45, 1, 0.1, 100);
  cam.position.set(4, 4, 4);
  cam.lookAt(0, 0, 0);
  cam.updateMatrixWorld(true);
  cam.updateProjectionMatrix();
  return cam;
}

describe('SVG Vector Export Engine', () => {
  it('welds unindexed STL-like box geometry and ignores coplanar triangle diagonals', () => {
    const boxGeo = new THREE.BoxGeometry(2, 2, 2).toNonIndexed();
    const mesh = new THREE.Mesh(boxGeo, new THREE.MeshStandardMaterial({ color: 0x3b82f6 }));
    const group = new THREE.Group();
    group.add(mesh);

    const camera = createIsometricCamera(false);
    const baked = bakeSceneForExport(group, camera);
    const edges = extractEdges(baked, 25, false);

    // A cube has 12 true geometric edges (the 6 coplanar face diagonals must NOT be extracted)
    expect(edges.length).toBe(12);

    const silhouettes = edges.filter((e) => e.kind === 'silhouette');
    const creases = edges.filter((e) => e.kind === 'crease');

    // From (4,4,4) looking at origin: 3 faces are front-facing, 3 back-facing
    // -> 6 silhouette edges on the outer hexagon, 3 front creases + 3 back creases = 6 creases
    expect(silhouettes.length).toBe(6);
    expect(creases.length).toBe(6);

    baked.geometry.dispose();
  });

  it('culls back-occluded edges in hidden-line mode and shows them when showHiddenLines is enabled', async () => {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(2, 2, 2),
      new THREE.MeshStandardMaterial({ color: 0x64748b })
    );
    const group = new THREE.Group();
    group.add(mesh);
    const camera = createIsometricCamera(false);

    // Without hidden lines
    const resClean = await generateSvgFromView(group, camera, 800, 800, {
      ...DEFAULT_EXPORT_OPTIONS,
      mode: 'hidden-line',
      showHiddenLines: false,
      optimizePaths: false,
    });

    // 6 silhouette edges + 3 visible front creases (the 3 back creases must be culled!)
    expect(resClean.stats.silhouettePaths).toBe(6);
    expect(resClean.stats.creasePaths).toBe(3);
    expect(resClean.stats.hiddenPaths).toBe(0);
    expect(resClean.svg).toContain('<g id="silhouettes"');
    expect(resClean.svg).toContain('<g id="creases"');
    expect(resClean.svg).not.toContain('<g id="hidden-lines"');

    // With hidden lines enabled
    const resDashed = await generateSvgFromView(group, camera, 800, 800, {
      ...DEFAULT_EXPORT_OPTIONS,
      mode: 'hidden-line',
      showHiddenLines: true,
      optimizePaths: false,
    });

    expect(resDashed.stats.silhouettePaths).toBe(6);
    expect(resDashed.stats.creasePaths).toBe(3);
    expect(resDashed.stats.hiddenPaths).toBe(3);
    expect(resDashed.svg).toContain('<g id="hidden-lines"');
  });

  it('supports orthographic camera projection and all 4 export modes', async () => {
    const group = new THREE.Group();
    group.add(
      new THREE.Mesh(
        new THREE.BoxGeometry(1.5, 1.5, 1.5),
        new THREE.MeshStandardMaterial({ color: 0x2563eb })
      )
    );
    const orthoCam = createIsometricCamera(true);

    for (const mode of ['hidden-line', 'shaded-lines', 'flat-shaded', 'wireframe'] as const) {
      const res = await generateSvgFromView(group, orthoCam, 640, 480, {
        ...DEFAULT_EXPORT_OPTIONS,
        mode,
      });

      expect(res.svg.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
      expect(res.svg).toContain('viewBox="0 0 640 480"');
      expect(res.svg.endsWith('</svg>')).toBe(true);

      if (mode === 'flat-shaded' || mode === 'shaded-lines') {
        expect(res.stats.polygonCount).toBeGreaterThan(0);
        expect(res.svg).toContain('<g id="shaded-faces"');
      }
      if (mode === 'wireframe') {
        expect(res.svg).toContain('<g id="wireframe"');
      }
    }
  });

  it('chains connected segments and simplifies collinear points', () => {
    const segments = [
      { x1: 0, y1: 0, x2: 50, y2: 0 },
      { x1: 50, y1: 0, x2: 100, y2: 0 },
      { x1: 100, y1: 0, x2: 100, y2: 100 },
    ];
    const paths = chainSegmentsToSvgPaths(segments, true);
    // All 3 segments should merge into a single polyline and collapse (50,0) as collinear
    expect(paths.length).toBe(1);
    expect(paths[0]).toBe('M0 0L100 0L100 100');
  });

  it('exports physical millimeter dimensions for A4 presets', async () => {
    const group = new THREE.Group();
    group.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1)));
    const cam = createIsometricCamera(false);

    const res = await generateSvgFromView(group, cam, 800, 600, {
      ...DEFAULT_EXPORT_OPTIONS,
      resolutionPreset: 'a4-landscape',
      transparentBackground: true,
    });

    expect(res.svg).toContain('width="297mm" height="210mm"');
    expect(res.svg).not.toContain('<rect id="background"');
  });

  it('imports ASCII .obj and .stl files via loadModelFromFiles and normalizes geometry', async () => {
    const objSource = [
      'v 0 0 0',
      'v 2 0 0',
      'v 2 2 0',
      'v 0 2 0',
      'f 1 2 3',
      'f 1 3 4',
    ].join('\n');
    const objFile = new File([objSource], 'square.obj', { type: 'text/plain' });
    const loadedObj = await loadModelFromFiles([objFile]);

    expect(loadedObj.info.format).toBe('OBJ');
    expect(loadedObj.info.name).toBe('square');
    expect(loadedObj.info.triangleCount).toBe(2);

    const stlSource = [
      'solid tri',
      'facet normal 0 0 1',
      '  outer loop',
      '    vertex 0 0 0',
      '    vertex 1 0 0',
      '    vertex 0 1 0',
      '  endloop',
      'endfacet',
      'endsolid tri',
    ].join('\n');
    const stlFile = new File([stlSource], 'triangle.stl', { type: 'text/plain' });
    const loadedStl = await loadModelFromFiles([stlFile]);

    expect(loadedStl.info.format).toBe('STL');
    expect(loadedStl.info.triangleCount).toBe(1);
  });

  it('generates clean hidden-line and shaded+lines SVGs for all built-in sample models', async () => {
    const cam = createIsometricCamera(false);
    cam.position.set(4.2, 3.2, 4.2);
    cam.lookAt(0, 1, 0);
    cam.updateMatrixWorld(true);

    for (const sample of SAMPLE_MODELS) {
      const normalized = normalizeModelObject(sample.build(), sample.label, 'SAMPLE');
      const res = await generateSvgFromView(normalized.object, cam, 1024, 768, {
        ...DEFAULT_EXPORT_OPTIONS,
        mode: 'hidden-line',
        quality: 'fast',
      });

      expect(res.stats.silhouettePaths).toBeGreaterThan(0);
      expect(res.stats.byteSize).toBeGreaterThan(200);
      expect(res.svg).toContain('<g id="silhouettes"');
    }
  });

  it('computes exact centered viewfinder crop frames for square and A4 presets', () => {
    const squareInWide = computeExportFrameRect(1200, 800, '1080x1080');
    expect(squareInWide.isCropped).toBe(true);
    expect(squareInWide.width).toBeCloseTo(800);
    expect(squareInWide.height).toBeCloseTo(800);
    expect(squareInWide.left).toBeCloseTo(200);
    expect(squareInWide.top).toBeCloseTo(0);

    const wideInTall = computeExportFrameRect(600, 800, '1920x1080');
    expect(wideInTall.isCropped).toBe(true);
    expect(wideInTall.width).toBeCloseTo(600);
    expect(wideInTall.height).toBeCloseTo(337.5);
    expect(wideInTall.left).toBeCloseTo(0);
    expect(wideInTall.top).toBeCloseTo(231.25);

    const a4 = computeExportFrameRect(1000, 700, 'a4-landscape');
    expect(a4.dims.unit).toBe('mm');
    expect(a4.dims.physicalWidth).toBe(297);
    expect(a4.dims.physicalHeight).toBe(210);
  });

  it('preserves exact hidden-line silhouettes and creases under non-uniform per-axis scaling', async () => {
    const group = new THREE.Group();
    const box = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1));
    group.add(box);
    group.scale.set(2.4, 0.5, 1.3);

    const cam = createIsometricCamera(false);
    const res = await generateSvgFromView(group, cam, 800, 800, {
      ...DEFAULT_EXPORT_OPTIONS,
      mode: 'hidden-line',
      optimizePaths: false,
    });

    // Stretched rectangular prism viewed isometrically still has 6 silhouettes + 3 visible front creases
    expect(res.stats.silhouettePaths).toBe(6);
    expect(res.stats.creasePaths).toBe(3);
  });
});

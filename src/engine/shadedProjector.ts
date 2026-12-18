import * as THREE from 'three';
import { BakedScene } from './edgeExtractor';
import { projectPointToSvg } from './hlrEngine';

export interface ProjectedPolygon {
  pointsAttr: string;
  fill: string;
  depth: number;
}

const KEY_LIGHT_DIR = new THREE.Vector3(5, 8, 6).normalize();
const FILL_LIGHT_DIR = new THREE.Vector3(-4, 3, -5).normalize();

function computeFlatShadedColor(baseColor: THREE.Color, normal: THREE.Vector3): string {
  const key = Math.max(0, normal.dot(KEY_LIGHT_DIR));
  const fill = Math.max(0, normal.dot(FILL_LIGHT_DIR)) * 0.35;
  const hemi = (normal.y * 0.5 + 0.5) * 0.22;
  const ambient = 0.26;

  const intensity = Math.min(1.18, ambient + hemi + key * 0.68 + fill);
  const r = Math.min(255, Math.max(0, Math.round(baseColor.r * intensity * 255)));
  const g = Math.min(255, Math.max(0, Math.round(baseColor.g * intensity * 255)));
  const b = Math.min(255, Math.max(0, Math.round(baseColor.b * intensity * 255)));

  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
}

/**
 * Projects front-facing triangles into depth-sorted (painter's algorithm) 2D SVG polygons
 * with directional + hemisphere lighting matching the 3D viewport.
 */
export function projectShadedPolygons(
  scene: BakedScene,
  camera: THREE.Camera,
  width: number,
  height: number
): ProjectedPolygon[] {
  camera.updateMatrixWorld(true);
  const viewMatrix = camera.matrixWorldInverse;
  const viewProj = new THREE.Matrix4().multiplyMatrices(
    camera.projectionMatrix,
    viewMatrix
  );

  const fmt = (n: number): string => {
    const r = Math.round(n * 100) / 100;
    return Object.is(r, -0) ? '0' : String(r);
  };

  const tmpView = new THREE.Vector3();
  const polygons: ProjectedPolygon[] = [];
  const margin = 8;

  for (let i = 0; i < scene.triangles.length; i++) {
    const tri = scene.triangles[i];
    if (!tri.frontFacing) continue;

    // Check view-space z (camera looks down -Z; require all vertices in front of camera)
    const za = tmpView.copy(tri.a).applyMatrix4(viewMatrix).z;
    const zb = tmpView.copy(tri.b).applyMatrix4(viewMatrix).z;
    const zc = tmpView.copy(tri.c).applyMatrix4(viewMatrix).z;

    if (camera instanceof THREE.PerspectiveCamera) {
      if (za > -camera.near || zb > -camera.near || zc > -camera.near) continue;
    }

    const p0 = projectPointToSvg(tri.a, viewProj, width, height);
    const p1 = projectPointToSvg(tri.b, viewProj, width, height);
    const p2 = projectPointToSvg(tri.c, viewProj, width, height);

    // Frustum cull triangles fully outside the SVG frame
    if (
      (p0.x < -margin && p1.x < -margin && p2.x < -margin) ||
      (p0.x > width + margin && p1.x > width + margin && p2.x > width + margin) ||
      (p0.y < -margin && p1.y < -margin && p2.y < -margin) ||
      (p0.y > height + margin && p1.y > height + margin && p2.y > height + margin)
    ) {
      continue;
    }

    // Skip sub-pixel sliver triangles
    const area2 = Math.abs(
      (p1.x - p0.x) * (p2.y - p0.y) - (p2.x - p0.x) * (p1.y - p0.y)
    );
    if (area2 < 0.05) continue;

    // Painter's depth: sort from farthest (most negative view-space Z) to nearest
    const avgDepth = (za + zb + zc) / 3;
    const fill = computeFlatShadedColor(tri.color, tri.normal);

    polygons.push({
      pointsAttr: `${fmt(p0.x)},${fmt(p0.y)} ${fmt(p1.x)},${fmt(p1.y)} ${fmt(p2.x)},${fmt(p2.y)}`,
      fill,
      depth: avgDepth,
    });
  }

  // Sort back-to-front (smaller/more-negative Z drawn first)
  polygons.sort((a, b) => a.depth - b.depth);
  return polygons;
}

import * as THREE from 'three';
import { BakedScene, ExtractedEdge } from './edgeExtractor';
import { ExportProgress, HlrQuality } from '../types/svg';

export interface Point2D {
  x: number;
  y: number;
}

export interface Segment2D {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface HlrResult {
  silhouettePaths: string[];
  creasePaths: string[];
  hiddenPaths: string[];
}

const QUALITY_STEP_PX: Record<HlrQuality, number> = {
  fast: 8,
  balanced: 4,
  high: 2,
};

const QUALITY_BINARY_STEPS: Record<HlrQuality, number> = {
  fast: 4,
  balanced: 6,
  high: 8,
};

/**
 * Clips a 3D world-space segment against the camera's near plane (z_clip >= -w_clip)
 * so points behind the camera do not invert when projected.
 * Returns null if the entire segment is behind the near plane.
 */
function clipSegmentNearPlane(
  p0: THREE.Vector3,
  p1: THREE.Vector3,
  viewProjMatrix: THREE.Matrix4
): { a: THREE.Vector3; b: THREE.Vector3 } | null {
  const c0 = new THREE.Vector4(p0.x, p0.y, p0.z, 1).applyMatrix4(viewProjMatrix);
  const c1 = new THREE.Vector4(p1.x, p1.y, p1.z, 1).applyMatrix4(viewProjMatrix);

  // Near plane in OpenGL/Three.js NDC is z >= -w  =>  d = z + w >= 0
  const d0 = c0.z + c0.w;
  const d1 = c1.z + c1.w;

  if (d0 < 0 && d1 < 0) return null;
  if (d0 >= 0 && d1 >= 0) return { a: p0, b: p1 };

  const t = d0 / (d0 - d1);
  const clipped = new THREE.Vector3().lerpVectors(p0, p1, t);
  return d0 < 0 ? { a: clipped, b: p1 } : { a: p0, b: clipped };
}

/**
 * Projects a 3D world-space point into 2D SVG pixel coordinates.
 */
export function projectPointToSvg(
  point: THREE.Vector3,
  viewProjMatrix: THREE.Matrix4,
  width: number,
  height: number
): Point2D {
  const v = new THREE.Vector4(point.x, point.y, point.z, 1).applyMatrix4(viewProjMatrix);
  const invW = Math.abs(v.w) > 1e-8 ? 1 / v.w : 1;
  const ndcX = v.x * invW;
  const ndcY = v.y * invW;
  return {
    x: (ndcX * 0.5 + 0.5) * width,
    y: (-ndcY * 0.5 + 0.5) * height,
  };
}

function isSegmentOutsideViewport(
  p0: Point2D,
  p1: Point2D,
  width: number,
  height: number
): boolean {
  const margin = 4;
  if (p0.x < -margin && p1.x < -margin) return true;
  if (p0.x > width + margin && p1.x > width + margin) return true;
  if (p0.y < -margin && p1.y < -margin) return true;
  if (p0.y > height + margin && p1.y > height + margin) return true;
  return false;
}

/**
 * Chains 2D line segments that share endpoints into continuous polylines,
 * optionally simplifying nearly collinear vertices to keep SVG paths clean & compact.
 */
export function chainSegmentsToSvgPaths(
  segments: Segment2D[],
  optimize: boolean
): string[] {
  if (segments.length === 0) return [];

  const fmt = (n: number): string => {
    const r = Math.round(n * 100) / 100;
    return Object.is(r, -0) ? '0' : String(r);
  };

  if (!optimize) {
    return segments.map(
      (s) => `M${fmt(s.x1)} ${fmt(s.y1)}L${fmt(s.x2)} ${fmt(s.y2)}`
    );
  }

  // Spatial bucket hashing for fast endpoint lookup (tolerance ~0.25px)
  const snap = 4; // 1/4 px grid
  const keyOf = (x: number, y: number): string =>
    `${Math.round(x * snap)},${Math.round(y * snap)}`;

  // Adjacency map: endpoint key -> list of { segIdx, isStart }
  const adj = new Map<string, Array<{ idx: number; atStart: boolean }>>();
  const addAdj = (k: string, idx: number, atStart: boolean) => {
    let list = adj.get(k);
    if (!list) {
      list = [];
      adj.set(k, list);
    }
    list.push({ idx, atStart });
  };

  for (let i = 0; i < segments.length; i++) {
    const s = segments[i];
    addAdj(keyOf(s.x1, s.y1), i, true);
    addAdj(keyOf(s.x2, s.y2), i, false);
  }

  const used = new Uint8Array(segments.length);
  const paths: string[] = [];

  const findUnusedNeighbor = (pt: Point2D): { idx: number; nextPt: Point2D } | null => {
    const list = adj.get(keyOf(pt.x, pt.y));
    if (!list) return null;
    for (let i = 0; i < list.length; i++) {
      const entry = list[i];
      if (used[entry.idx]) continue;
      const seg = segments[entry.idx];
      const matchX = entry.atStart ? seg.x1 : seg.x2;
      const matchY = entry.atStart ? seg.y1 : seg.y2;
      const dx = matchX - pt.x;
      const dy = matchY - pt.y;
      if (dx * dx + dy * dy <= 0.36) {
        used[entry.idx] = 1;
        return {
          idx: entry.idx,
          nextPt: entry.atStart
            ? { x: seg.x2, y: seg.y2 }
            : { x: seg.x1, y: seg.y1 },
        };
      }
    }
    return null;
  };

  for (let i = 0; i < segments.length; i++) {
    if (used[i]) continue;
    used[i] = 1;
    const s = segments[i];

    // Grow forward from end
    const forward: Point2D[] = [
      { x: s.x1, y: s.y1 },
      { x: s.x2, y: s.y2 },
    ];
    let curr = forward[forward.length - 1];
    while (true) {
      const next = findUnusedNeighbor(curr);
      if (!next) break;
      forward.push(next.nextPt);
      curr = next.nextPt;
    }

    // Grow backward from start
    const backward: Point2D[] = [];
    curr = forward[0];
    while (true) {
      const prev = findUnusedNeighbor(curr);
      if (!prev) break;
      backward.push(prev.nextPt);
      curr = prev.nextPt;
    }

    backward.reverse();
    const fullChain = backward.length > 0 ? backward.concat(forward) : forward;
    const simplified = simplifyCollinear(fullChain, 0.14);

    if (simplified.length >= 2) {
      let d = `M${fmt(simplified[0].x)} ${fmt(simplified[0].y)}`;
      for (let k = 1; k < simplified.length; k++) {
        d += `L${fmt(simplified[k].x)} ${fmt(simplified[k].y)}`;
      }
      paths.push(d);
    }
  }

  return paths;
}

/**
 * Removes redundant nearly-collinear intermediate vertices along a polyline.
 */
function simplifyCollinear(pts: Point2D[], tolerancePx: number): Point2D[] {
  if (pts.length <= 2) return pts;
  const tolSq = tolerancePx * tolerancePx;
  const out: Point2D[] = [pts[0]];

  for (let i = 1; i < pts.length - 1; i++) {
    const prev = out[out.length - 1];
    const curr = pts[i];
    const next = pts[i + 1];

    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const lenSq = dx * dx + dy * dy;

    if (lenSq < 1e-8) continue;

    // Perpendicular squared distance from curr to line (prev -> next)
    const cross = (curr.x - prev.x) * dy - (curr.y - prev.y) * dx;
    const distSq = (cross * cross) / lenSq;

    // Also make sure curr lies strictly between prev and next (not a foldback)
    const dot = (curr.x - prev.x) * dx + (curr.y - prev.y) * dy;
    if (distSq <= tolSq && dot >= 0 && dot <= lenSq) {
      continue;
    }
    out.push(curr);
  }

  out.push(pts[pts.length - 1]);
  return out;
}

/**
 * Projects edges directly without hidden-line removal (for Wireframe mode).
 */
export function projectEdgesDirect(
  edges: ExtractedEdge[],
  camera: THREE.Camera,
  width: number,
  height: number,
  optimizePaths: boolean
): string[] {
  camera.updateMatrixWorld(true);
  const viewProj = new THREE.Matrix4().multiplyMatrices(
    camera.projectionMatrix,
    camera.matrixWorldInverse
  );

  const segs: Segment2D[] = [];
  for (let i = 0; i < edges.length; i++) {
    const clipped = clipSegmentNearPlane(edges[i].a, edges[i].b, viewProj);
    if (!clipped) continue;
    const p0 = projectPointToSvg(clipped.a, viewProj, width, height);
    const p1 = projectPointToSvg(clipped.b, viewProj, width, height);
    if (isSegmentOutsideViewport(p0, p1, width, height)) continue;
    const dx = p1.x - p0.x;
    const dy = p1.y - p0.y;
    if (dx * dx + dy * dy < 0.04) continue;
    segs.push({ x1: p0.x, y1: p0.y, x2: p1.x, y2: p1.y });
  }

  return chainSegmentsToSvgPaths(segs, optimizePaths);
}

/**
 * Performs BVH-accelerated Hidden-Line Removal on extracted silhouette, crease,
 * and boundary edges. Refines occlusion boundaries with binary search and chains
 * visible/hidden segments into crisp SVG paths.
 */
export async function computeHiddenLineRemoval(
  scene: BakedScene,
  edges: ExtractedEdge[],
  camera: THREE.Camera,
  width: number,
  height: number,
  options: {
    quality: HlrQuality;
    showHiddenLines: boolean;
    optimizePaths: boolean;
    onProgress?: (progress: ExportProgress) => void;
  }
): Promise<HlrResult> {
  camera.updateMatrixWorld(true);
  const viewProj = new THREE.Matrix4().multiplyMatrices(
    camera.projectionMatrix,
    camera.matrixWorldInverse
  );

  const isOrtho = camera instanceof THREE.OrthographicCamera;
  const cameraWorldPos = new THREE.Vector3();
  camera.getWorldPosition(cameraWorldPos);

  const orthoRayDir = new THREE.Vector3(0, 0, -1)
    .applyQuaternion(camera.getWorldQuaternion(new THREE.Quaternion()))
    .normalize();
  const orthoBackOffset = scene.boundingRadius * 4 + 10;

  // Adaptive depth bias relative to model size to prevent self-intersection speckles
  const depthBias = Math.max(scene.boundingRadius * 1.8e-3, 1e-4);
  const stepPx = QUALITY_STEP_PX[options.quality];
  const binarySteps = QUALITY_BINARY_STEPS[options.quality];
  const bvh = scene.bvh;

  const ray = new THREE.Ray();
  const samplePt = new THREE.Vector3();

  const isPointVisible = (
    worldPoint: THREE.Vector3,
    ownFaces: number[]
  ): boolean => {
    let dist: number;
    if (isOrtho) {
      ray.origin
        .copy(worldPoint)
        .addScaledVector(orthoRayDir, -orthoBackOffset);
      ray.direction.copy(orthoRayDir);
      dist = orthoBackOffset;
    } else {
      ray.origin.copy(cameraWorldPos);
      ray.direction.subVectors(worldPoint, cameraWorldPos);
      dist = ray.direction.length();
      if (dist < 1e-6) return true;
      ray.direction.multiplyScalar(1 / dist);
    }

    const maxDist = dist - depthBias;
    if (maxDist <= 0) return true;

    const firstHit = bvh.raycastFirst(ray, THREE.DoubleSide, 0, maxDist);
    if (!firstHit) return true;

    // Ignore grazing self-hits on triangles directly adjacent to this edge
    if (
      firstHit.faceIndex !== undefined &&
      firstHit.faceIndex !== null &&
      ownFaces.includes(firstHit.faceIndex)
    ) {
      const allHits = bvh.raycast(ray, THREE.DoubleSide, 0, maxDist);
      for (let h = 0; h < allHits.length; h++) {
        const hit = allHits[h];
        if (
          hit.distance < maxDist &&
          (hit.faceIndex === undefined ||
            hit.faceIndex === null ||
            !ownFaces.includes(hit.faceIndex))
        ) {
          return false;
        }
      }
      return true;
    }

    return false;
  };

  const silhouetteSegs: Segment2D[] = [];
  const creaseSegs: Segment2D[] = [];
  const hiddenSegs: Segment2D[] = [];

  const totalEdges = edges.length;
  let lastYield = performance.now();

  for (let i = 0; i < totalEdges; i++) {
    // Keep UI responsive on heavy meshes
    if ((i & 127) === 0 && performance.now() - lastYield > 16) {
      options.onProgress?.({
        stage: 'Computing hidden-line visibility',
        percent: Math.min(85, Math.round((i / Math.max(totalEdges, 1)) * 80) + 5),
      });
      await new Promise((resolve) => setTimeout(resolve, 0));
      lastYield = performance.now();
    }

    const edge = edges[i];
    const clipped = clipSegmentNearPlane(edge.a, edge.b, viewProj);
    if (!clipped) continue;

    const start2D = projectPointToSvg(clipped.a, viewProj, width, height);
    const end2D = projectPointToSvg(clipped.b, viewProj, width, height);

    if (isSegmentOutsideViewport(start2D, end2D, width, height)) continue;

    const pxLen = Math.hypot(end2D.x - start2D.x, end2D.y - start2D.y);
    if (pxLen < 0.25) continue;

    const numSteps = Math.max(2, Math.min(256, Math.ceil(pxLen / stepPx)));
    const targetVisibleList =
      edge.kind === 'silhouette' || edge.kind === 'boundary'
        ? silhouetteSegs
        : creaseSegs;

    const evalVisible = (t: number): boolean => {
      // Avoid exact endpoints where adjacent faces meet at corners
      const clampedT = Math.max(0.002, Math.min(0.998, t));
      samplePt.lerpVectors(clipped.a, clipped.b, clampedT);
      return isPointVisible(samplePt, edge.faceIndices);
    };

    const pushSubSegment = (tStart: number, tEnd: number, visible: boolean) => {
      if (tEnd - tStart < 1e-4) return;
      if (!visible && !options.showHiddenLines) return;

      const pA =
        tStart <= 0
          ? start2D
          : projectPointToSvg(
              samplePt.lerpVectors(clipped.a, clipped.b, tStart),
              viewProj,
              width,
              height
            );
      const pB =
        tEnd >= 1
          ? end2D
          : projectPointToSvg(
              samplePt.lerpVectors(clipped.a, clipped.b, tEnd),
              viewProj,
              width,
              height
            );

      const dx = pB.x - pA.x;
      const dy = pB.y - pA.y;
      if (dx * dx + dy * dy < 0.04) return;

      const list = visible ? targetVisibleList : hiddenSegs;
      list.push({ x1: pA.x, y1: pA.y, x2: pB.x, y2: pB.y });
    };

    let runStartT = 0;
    let prevT = 0;
    let prevVis = evalVisible(0);

    for (let s = 1; s <= numSteps; s++) {
      const currT = s / numSteps;
      const currVis = evalVisible(currT);

      if (currVis !== prevVis) {
        // Binary search exact visibility transition boundary
        let lo = prevT;
        let hi = currT;
        const loVis = prevVis;
        for (let b = 0; b < binarySteps; b++) {
          const mid = (lo + hi) * 0.5;
          if (evalVisible(mid) === loVis) {
            lo = mid;
          } else {
            hi = mid;
          }
        }
        const splitT = (lo + hi) * 0.5;
        pushSubSegment(runStartT, splitT, prevVis);
        runStartT = splitT;
        prevVis = currVis;
      }

      prevT = currT;
    }

    pushSubSegment(runStartT, 1, prevVis);
  }

  options.onProgress?.({
    stage: 'Optimizing vector paths',
    percent: 92,
  });

  const silhouettePaths = chainSegmentsToSvgPaths(
    silhouetteSegs,
    options.optimizePaths
  );
  const creasePaths = chainSegmentsToSvgPaths(
    creaseSegs,
    options.optimizePaths
  );
  const hiddenPaths = options.showHiddenLines
    ? chainSegmentsToSvgPaths(hiddenSegs, options.optimizePaths)
    : [];

  return {
    silhouettePaths,
    creasePaths,
    hiddenPaths,
  };
}

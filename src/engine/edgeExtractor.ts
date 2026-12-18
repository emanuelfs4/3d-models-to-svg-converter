import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';

export type EdgeKind = 'silhouette' | 'crease' | 'boundary' | 'interior';

export interface ExtractedEdge {
  /** World-space start point */
  a: THREE.Vector3;
  /** World-space end point */
  b: THREE.Vector3;
  kind: EdgeKind;
  /** Triangle indices in the BVH geometry that share this edge */
  faceIndices: number[];
}

export interface TriangleData {
  a: THREE.Vector3;
  b: THREE.Vector3;
  c: THREE.Vector3;
  normal: THREE.Vector3;
  centroid: THREE.Vector3;
  color: THREE.Color;
  frontFacing: boolean;
}

export interface BakedScene {
  geometry: THREE.BufferGeometry;
  bvh: MeshBVH;
  triangles: TriangleData[];
  boundingRadius: number;
  boundingBox: THREE.Box3;
}

function getMeshMaterialColor(mesh: THREE.Mesh, materialIndex = 0): THREE.Color {
  const mat = Array.isArray(mesh.material)
    ? mesh.material[materialIndex] ?? mesh.material[0]
    : mesh.material;

  if (mat && 'color' in mat && mat.color instanceof THREE.Color) {
    return mat.color.clone();
  }
  return new THREE.Color(0xcbd5e1);
}

/**
 * Bakes all visible meshes under `root` into a single world-space indexed BufferGeometry,
 * builds a MeshBVH on it (which may reorder indices), and then computes per-triangle metadata
 * indexed identically to `bvh.geometry` so `hit.faceIndex` maps 1:1 to `triangles[faceIndex]`.
 */
export function bakeSceneForExport(
  root: THREE.Object3D,
  camera: THREE.Camera
): BakedScene {
  root.updateMatrixWorld(true);
  camera.updateMatrixWorld(true);

  const rawPositions: number[] = [];
  const rawTriColors: number[] = []; // r, g, b per triangle (3 floats)

  const vA = new THREE.Vector3();
  const vB = new THREE.Vector3();
  const vC = new THREE.Vector3();
  const edge1 = new THREE.Vector3();
  const edge2 = new THREE.Vector3();
  const cross = new THREE.Vector3();
  const cA = new THREE.Color();
  const cB = new THREE.Color();
  const cC = new THREE.Color();

  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh) || !obj.visible || !obj.geometry) return;

    const geo = obj.geometry as THREE.BufferGeometry;
    const pos = geo.attributes.position;
    if (!pos || pos.count < 3) return;

    const colorAttr = geo.attributes.color;
    const matrixWorld = obj.matrixWorld;
    const flipWinding = matrixWorld.determinant() < 0;
    const index = geo.index;
    const groups = geo.groups;

    const totalIndices = index ? index.count : pos.count;
    const triCount = Math.floor(totalIndices / 3);

    // Pre-build a quick lookup for material index per triangle if multi-material
    const getMaterialIdx = (triStartIndex: number): number => {
      if (!groups || groups.length === 0) return 0;
      for (let g = 0; g < groups.length; g++) {
        const grp = groups[g];
        if (triStartIndex >= grp.start && triStartIndex < grp.start + grp.count) {
          return grp.materialIndex ?? 0;
        }
      }
      return 0;
    };

    const cachedColors = new Map<number, THREE.Color>();

    for (let t = 0; t < triCount; t++) {
      const i0 = index ? index.getX(t * 3) : t * 3;
      const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1;
      const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2;

      vA.fromBufferAttribute(pos, i0).applyMatrix4(matrixWorld);
      vB.fromBufferAttribute(pos, flipWinding ? i2 : i1).applyMatrix4(matrixWorld);
      vC.fromBufferAttribute(pos, flipWinding ? i1 : i2).applyMatrix4(matrixWorld);

      // Skip degenerate zero-area triangles
      edge1.subVectors(vB, vA);
      edge2.subVectors(vC, vA);
      cross.crossVectors(edge1, edge2);
      if (cross.lengthSq() < 1e-14) continue;

      rawPositions.push(
        vA.x, vA.y, vA.z,
        vB.x, vB.y, vB.z,
        vC.x, vC.y, vC.z
      );

      const matIdx = getMaterialIdx(t * 3);
      let baseColor = cachedColors.get(matIdx);
      if (!baseColor) {
        baseColor = getMeshMaterialColor(obj, matIdx);
        cachedColors.set(matIdx, baseColor);
      }

      if (colorAttr) {
        cA.fromBufferAttribute(colorAttr, i0);
        cB.fromBufferAttribute(colorAttr, i1);
        cC.fromBufferAttribute(colorAttr, i2);
        const r = ((cA.r + cB.r + cC.r) / 3) * baseColor.r;
        const g = ((cA.g + cB.g + cC.g) / 3) * baseColor.g;
        const b = ((cA.b + cB.b + cC.b) / 3) * baseColor.b;
        rawTriColors.push(r, g, b);
      } else {
        rawTriColors.push(baseColor.r, baseColor.g, baseColor.b);
      }
    }
  });

  const triCount = Math.floor(rawPositions.length / 9);
  const geometry = new THREE.BufferGeometry();
  const posArray = new Float32Array(rawPositions);
  geometry.setAttribute('position', new THREE.BufferAttribute(posArray, 3));

  // Build explicit 0..N-1 index array before MeshBVH so MeshBVH reorders indices
  // and we can track the exact post-BVH triangle order!
  const indices = new Uint32Array(triCount * 3);
  for (let i = 0; i < triCount * 3; i++) {
    indices[i] = i;
  }
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();

  const boundingBox = geometry.boundingBox
    ? geometry.boundingBox.clone()
    : new THREE.Box3();
  const boundingRadius = geometry.boundingSphere
    ? Math.max(geometry.boundingSphere.radius, 1e-4)
    : 1;

  // Build BVH (reorders geometry.index in-place for cache-friendly raycasting)
  const bvh = new MeshBVH(geometry);

  // Camera view vector setup for accurate front-facing classification
  const isOrtho = camera instanceof THREE.OrthographicCamera;
  const cameraWorldPos = new THREE.Vector3();
  camera.getWorldPosition(cameraWorldPos);
  const orthoViewDir = new THREE.Vector3(0, 0, 1)
    .applyQuaternion(camera.getWorldQuaternion(new THREE.Quaternion()))
    .normalize();

  // Read triangles in the EXACT post-BVH index order
  const bvhIndex = geometry.index!;
  const triangles: TriangleData[] = new Array(triCount);
  const viewDir = new THREE.Vector3();

  for (let t = 0; t < triCount; t++) {
    const idx0 = bvhIndex.getX(t * 3);
    const idx1 = bvhIndex.getX(t * 3 + 1);
    const idx2 = bvhIndex.getX(t * 3 + 2);

    const a = new THREE.Vector3(
      posArray[idx0 * 3],
      posArray[idx0 * 3 + 1],
      posArray[idx0 * 3 + 2]
    );
    const b = new THREE.Vector3(
      posArray[idx1 * 3],
      posArray[idx1 * 3 + 1],
      posArray[idx1 * 3 + 2]
    );
    const c = new THREE.Vector3(
      posArray[idx2 * 3],
      posArray[idx2 * 3 + 1],
      posArray[idx2 * 3 + 2]
    );

    const normal = new THREE.Vector3()
      .subVectors(b, a)
      .cross(new THREE.Vector3().subVectors(c, a))
      .normalize();

    const centroid = new THREE.Vector3()
      .add(a)
      .add(b)
      .add(c)
      .multiplyScalar(1 / 3);

    if (isOrtho) {
      viewDir.copy(orthoViewDir);
    } else {
      viewDir.subVectors(cameraWorldPos, centroid);
    }

    const frontFacing = normal.dot(viewDir) > 0;

    // Original triangle index before BVH reordering is Math.floor(idx0 / 3)
    const origTri = Math.floor(idx0 / 3);
    const color = new THREE.Color(
      rawTriColors[origTri * 3],
      rawTriColors[origTri * 3 + 1],
      rawTriColors[origTri * 3 + 2]
    );

    triangles[t] = { a, b, c, normal, centroid, color, frontFacing };
  }

  return {
    geometry,
    bvh,
    triangles,
    boundingRadius,
    boundingBox,
  };
}

interface EdgeRecord {
  a: THREE.Vector3;
  b: THREE.Vector3;
  faceIndices: number[];
}

/**
 * Welds coincident vertices (essential for unindexed .stl / .obj meshes) and
 * classifies every unique edge as silhouette, crease, boundary, or smooth interior.
 */
export function extractEdges(
  scene: BakedScene,
  creaseAngleDeg: number,
  includeInteriorEdges = false
): ExtractedEdge[] {
  const { triangles, boundingRadius } = scene;
  if (triangles.length === 0) return [];

  // Spatial quantization epsilon for welding duplicate vertices (STL, flat-shaded OBJ, etc.)
  const weldEps = Math.max(boundingRadius * 1e-5, 1e-6);
  const invEps = 1 / weldEps;

  const vertexKeyToId = new Map<string, number>();
  const weldedPositions: THREE.Vector3[] = [];

  const getWeldedId = (v: THREE.Vector3): number => {
    const qx = Math.round(v.x * invEps);
    const qy = Math.round(v.y * invEps);
    const qz = Math.round(v.z * invEps);
    const key = `${qx},${qy},${qz}`;
    const existing = vertexKeyToId.get(key);
    if (existing !== undefined) return existing;
    const id = weldedPositions.length;
    vertexKeyToId.set(key, id);
    weldedPositions.push(v);
    return id;
  };

  const edgeMap = new Map<string, EdgeRecord>();

  const registerEdge = (u: number, v: number, faceIdx: number): void => {
    if (u === v) return;
    const minId = u < v ? u : v;
    const maxId = u < v ? v : u;
    const key = `${minId}_${maxId}`;
    let rec = edgeMap.get(key);
    if (!rec) {
      rec = {
        a: weldedPositions[minId],
        b: weldedPositions[maxId],
        faceIndices: [faceIdx],
      };
      edgeMap.set(key, rec);
    } else {
      rec.faceIndices.push(faceIdx);
    }
  };

  for (let t = 0; t < triangles.length; t++) {
    const tri = triangles[t];
    const i0 = getWeldedId(tri.a);
    const i1 = getWeldedId(tri.b);
    const i2 = getWeldedId(tri.c);
    registerEdge(i0, i1, t);
    registerEdge(i1, i2, t);
    registerEdge(i2, i0, t);
  }

  const creaseCosThreshold = Math.cos(THREE.MathUtils.degToRad(creaseAngleDeg));
  const result: ExtractedEdge[] = [];

  for (const rec of edgeMap.values()) {
    const faces = rec.faceIndices;
    if (faces.length === 1) {
      result.push({
        a: rec.a,
        b: rec.b,
        kind: 'boundary',
        faceIndices: faces,
      });
      continue;
    }

    // Check silhouette: at least one front-facing and one back-facing adjacent face
    let hasFront = false;
    let hasBack = false;
    for (let i = 0; i < faces.length; i++) {
      if (triangles[faces[i]].frontFacing) hasFront = true;
      else hasBack = true;
    }

    if (hasFront && hasBack) {
      result.push({
        a: rec.a,
        b: rec.b,
        kind: 'silhouette',
        faceIndices: faces,
      });
      continue;
    }

    // Check sharp crease between adjacent faces
    let isCrease = false;
    if (faces.length === 2) {
      const dot = triangles[faces[0]].normal.dot(triangles[faces[1]].normal);
      if (dot <= creaseCosThreshold) {
        isCrease = true;
      }
    } else {
      // Non-manifold edge shared by 3+ faces: treat as crease if any pair exceeds threshold
      outer: for (let i = 0; i < faces.length; i++) {
        for (let j = i + 1; j < faces.length; j++) {
          if (
            triangles[faces[i]].normal.dot(triangles[faces[j]].normal) <=
            creaseCosThreshold
          ) {
            isCrease = true;
            break outer;
          }
        }
      }
    }

    if (isCrease) {
      result.push({
        a: rec.a,
        b: rec.b,
        kind: 'crease',
        faceIndices: faces,
      });
    } else if (includeInteriorEdges) {
      result.push({
        a: rec.a,
        b: rec.b,
        kind: 'interior',
        faceIndices: faces,
      });
    }
  }

  return result;
}

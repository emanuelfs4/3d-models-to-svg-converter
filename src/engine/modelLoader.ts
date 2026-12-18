import * as THREE from 'three';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { MTLLoader } from 'three/examples/jsm/loaders/MTLLoader.js';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { PLYLoader } from 'three/examples/jsm/loaders/PLYLoader.js';
import { ThreeMFLoader } from 'three/examples/jsm/loaders/3MFLoader.js';
import { ModelInfo, SUPPORTED_EXTENSIONS } from '../types/svg';

export interface LoadedModelResult {
  object: THREE.Group;
  info: ModelInfo;
}

const DEFAULT_MODEL_COLOR = 0xcbd5e1;

function getExtension(filename: string): string {
  const dot = filename.lastIndexOf('.');
  return dot >= 0 ? filename.slice(dot).toLowerCase() : '';
}

function stripExtension(filename: string): string {
  const dot = filename.lastIndexOf('.');
  return dot >= 0 ? filename.slice(0, dot) : filename;
}

function createDefaultMaterial(hasVertexColors = false): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: hasVertexColors ? 0xffffff : DEFAULT_MODEL_COLOR,
    vertexColors: hasVertexColors,
    roughness: 0.55,
    metalness: 0.1,
    side: THREE.DoubleSide,
  });
}

function ensureMaterialsAndNormals(root: THREE.Object3D): void {
  root.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      const geo = child.geometry as THREE.BufferGeometry;
      if (geo && !geo.attributes.normal) {
        geo.computeVertexNormals();
      }
      const hasVertexColors = Boolean(geo?.attributes?.color);

      if (!child.material) {
        child.material = createDefaultMaterial(hasVertexColors);
      } else if (Array.isArray(child.material)) {
        child.material = child.material.map((m) =>
          m ? m : createDefaultMaterial(hasVertexColors)
        );
      }

      // Ensure materials work gracefully under lighting
      const mats = Array.isArray(child.material) ? child.material : [child.material];
      for (const mat of mats) {
        if (mat instanceof THREE.MeshBasicMaterial || mat instanceof THREE.MeshLambertMaterial || mat instanceof THREE.MeshPhongMaterial || mat instanceof THREE.MeshStandardMaterial) {
          mat.needsUpdate = true;
        }
      }

      child.castShadow = true;
      child.receiveShadow = true;
    }
  });
}

/**
 * Normalizes any loaded 3D object so it sits centered on the XZ plane with
 * its bottom at Y=0 and a comfortable bounding extent of ~3.2 units.
 */
export function normalizeModelObject(
  raw: THREE.Object3D,
  name: string,
  format: string
): LoadedModelResult {
  ensureMaterialsAndNormals(raw);

  const wrapper = new THREE.Group();
  wrapper.name = name;
  wrapper.add(raw);
  wrapper.updateMatrixWorld(true);

  const box = new THREE.Box3().setFromObject(raw);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const originalDims = {
    x: Number(size.x.toFixed(3)),
    y: Number(size.y.toFixed(3)),
    z: Number(size.z.toFixed(3)),
  };

  const maxDim = Math.max(size.x, size.y, size.z);
  const targetExtent = 3.2;
  const scale = maxDim > 1e-6 ? targetExtent / maxDim : 1;

  raw.position.sub(center);
  raw.position.y += size.y / 2;
  wrapper.scale.setScalar(scale);

  // Re-bake scale onto inner container so wrapper stays clean at scale=1
  const normalizedGroup = new THREE.Group();
  normalizedGroup.name = name;
  normalizedGroup.add(wrapper);
  normalizedGroup.updateMatrixWorld(true);

  let meshCount = 0;
  let triangleCount = 0;
  let vertexCount = 0;

  normalizedGroup.traverse((child) => {
    if (child instanceof THREE.Mesh && child.geometry) {
      meshCount++;
      const geo = child.geometry as THREE.BufferGeometry;
      const pos = geo.attributes.position;
      if (pos) {
        vertexCount += pos.count;
        if (geo.index) {
          triangleCount += Math.floor(geo.index.count / 3);
        } else {
          triangleCount += Math.floor(pos.count / 3);
        }
      }
    }
  });

  if (meshCount === 0) {
    throw new Error('No 3D mesh geometry was found in the imported file.');
  }

  return {
    object: normalizedGroup,
    info: {
      name,
      format: format.toUpperCase(),
      meshCount,
      triangleCount,
      vertexCount,
      dimensions: originalDims,
    },
  };
}

/**
 * Loads one or more user-selected/dropped files into a normalized Three.js Group.
 * Supports .obj (+ optional .mtl), .stl, .glb, .gltf, .fbx, .ply, and .3mf.
 */
export async function loadModelFromFiles(files: FileList | File[]): Promise<LoadedModelResult> {
  const fileArray = Array.from(files);
  if (fileArray.length === 0) {
    throw new Error('No files selected.');
  }

  // Pick the primary 3D model file
  const primary = fileArray.find((f) =>
    (SUPPORTED_EXTENSIONS as readonly string[]).includes(getExtension(f.name))
  );

  if (!primary) {
    throw new Error(
      `Unsupported file format. Supported formats: ${SUPPORTED_EXTENSIONS.join(', ')}`
    );
  }

  const ext = getExtension(primary.name);
  const baseName = stripExtension(primary.name);

  if (ext === '.obj') {
    const objText = await primary.text();
    const objLoader = new OBJLoader();

    // Check if an accompanying .mtl file was provided
    const mtlFile = fileArray.find((f) => getExtension(f.name) === '.mtl');
    if (mtlFile) {
      const mtlText = await mtlFile.text();
      const mtlLoader = new MTLLoader();
      const materials = mtlLoader.parse(mtlText, '');
      materials.preload();
      objLoader.setMaterials(materials);
    }

    const obj = objLoader.parse(objText);
    return normalizeModelObject(obj, baseName, 'OBJ');
  }

  if (ext === '.stl') {
    const buffer = await primary.arrayBuffer();
    const loader = new STLLoader();
    const geometry = loader.parse(buffer);
    geometry.computeVertexNormals();
    const mesh = new THREE.Mesh(geometry, createDefaultMaterial(Boolean(geometry.attributes.color)));
    mesh.name = baseName;
    const group = new THREE.Group();
    group.add(mesh);
    return normalizeModelObject(group, baseName, 'STL');
  }

  if (ext === '.glb' || ext === '.gltf') {
    const loader = new GLTFLoader();
    const buffer = await primary.arrayBuffer();

    // Support sibling resource files (.bin, textures) if dropped alongside a .gltf
    const resourceMap = new Map<string, string>();
    for (const f of fileArray) {
      if (f !== primary) {
        const blobUrl = URL.createObjectURL(f);
        resourceMap.set(f.name, blobUrl);
      }
    }

    if (resourceMap.size > 0) {
      loader.manager.setURLModifier((url) => {
        const fileName = url.split('/').pop() ?? url;
        return resourceMap.get(fileName) ?? url;
      });
    }

    try {
      const gltf = await new Promise<{ scene: THREE.Group }>((resolve, reject) => {
        loader.parse(
          buffer,
          '',
          (result) => resolve(result),
          (err) => reject(err instanceof Error ? err : new Error(String(err)))
        );
      });
      return normalizeModelObject(gltf.scene, baseName, ext.slice(1));
    } finally {
      for (const url of resourceMap.values()) {
        URL.revokeObjectURL(url);
      }
    }
  }

  if (ext === '.fbx') {
    const buffer = await primary.arrayBuffer();
    const loader = new FBXLoader();
    const fbx = loader.parse(buffer, '');
    return normalizeModelObject(fbx, baseName, 'FBX');
  }

  if (ext === '.ply') {
    const buffer = await primary.arrayBuffer();
    const loader = new PLYLoader();
    const geometry = loader.parse(buffer);
    geometry.computeVertexNormals();
    const hasColors = Boolean(geometry.attributes.color);
    const mesh = new THREE.Mesh(geometry, createDefaultMaterial(hasColors));
    mesh.name = baseName;
    const group = new THREE.Group();
    group.add(mesh);
    return normalizeModelObject(group, baseName, 'PLY');
  }

  if (ext === '.3mf') {
    const buffer = await primary.arrayBuffer();
    const loader = new ThreeMFLoader();
    const group = loader.parse(buffer);
    return normalizeModelObject(group, baseName, '3MF');
  }

  throw new Error(`Unsupported file extension: ${ext}`);
}

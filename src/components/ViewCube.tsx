import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { Home } from 'lucide-react';

interface ViewCubeProps {
  /** Shared ref updated every animation frame by Viewport3D with the active camera quaternion */
  cameraQuaternionRef: React.MutableRefObject<THREE.Quaternion>;
  /** Called when user clicks a face, edge, or corner of the cube */
  onSelectDirection: (dir: [number, number, number]) => void;
  /** Called continuously when user drags the ViewCube to orbit the main camera */
  onOrbitDrag: (deltaX: number, deltaY: number) => void;
  /** Called when user clicks the Home button */
  onResetHome: () => void;
}

interface HitRegionMeta {
  dir: [number, number, number];
  label: string;
}

function createFaceTexture(label: string): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Clean CAD metallic/matte gray face background
  ctx.fillStyle = '#d1d5db';
  ctx.fillRect(0, 0, size, size);

  // Subtle radial gradient for depth
  const grad = ctx.createRadialGradient(
    size * 0.5,
    size * 0.5,
    18,
    size * 0.5,
    size * 0.5,
    size * 0.72
  );
  grad.addColorStop(0, '#e5e7eb');
  grad.addColorStop(1, '#cbd5e1');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Subtle 3x3 zone guide lines (matches Fusion 360 / CAD ViewCube style)
  const edgeMargin = size * 0.21;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(edgeMargin, 0);
  ctx.lineTo(edgeMargin, size);
  ctx.moveTo(size - edgeMargin, 0);
  ctx.lineTo(size - edgeMargin, size);
  ctx.moveTo(0, edgeMargin);
  ctx.lineTo(size, edgeMargin);
  ctx.moveTo(0, size - edgeMargin);
  ctx.lineTo(size, size - edgeMargin);
  ctx.stroke();

  // Crisp outer bevel border
  ctx.strokeStyle = 'rgba(71, 85, 105, 0.45)';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, size - 4, size - 4);

  // Face label
  ctx.fillStyle = '#1e293b';
  ctx.font = '600 44px Inter, -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, size / 2, size / 2 + 2);

  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = 4;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createAxisLabelSprite(text: string, color: string): THREE.Sprite {
  const size = 96;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);
  ctx.fillStyle = color;
  ctx.font = '700 62px Inter, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, size / 2, size / 2);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    depthTest: false,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(0.32, 0.32, 1);
  return sprite;
}

function describeDirection(dx: number, dy: number, dz: number): string {
  const parts: string[] = [];
  if (dy === 1) parts.push('Top');
  if (dy === -1) parts.push('Bottom');
  if (dz === 1) parts.push('Front');
  if (dz === -1) parts.push('Back');
  if (dx === 1) parts.push('Right');
  if (dx === -1) parts.push('Left');
  return parts.join(' · ');
}

export const ViewCube: React.FC<ViewCubeProps> = ({
  cameraQuaternionRef,
  onSelectDirection,
  onOrbitDrag,
  onResetHome,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [hoverLabel, setHoverLabel] = useState<string | null>(null);
  const [isDraggingCube, setIsDraggingCube] = useState(false);

  // Latest callbacks in refs so the Three.js loop doesn't re-init on prop changes
  const onSelectRef = useRef(onSelectDirection);
  const onDragRef = useRef(onOrbitDrag);
  onSelectRef.current = onSelectDirection;
  onDragRef.current = onOrbitDrag;

  useEffect(() => {
    const host = mountRef.current;
    if (!host) return;

    const size = 136;
    const scene = new THREE.Scene();

    const camera = new THREE.OrthographicCamera(-1.45, 1.45, 1.45, -1.45, 0.1, 20);
    camera.position.set(0, 0, 5);

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(size, size);
    renderer.setClearColor(0x000000, 0);
    host.appendChild(renderer.domElement);

    // Soft bright lighting for CAD cube appearance
    const ambient = new THREE.AmbientLight(0xffffff, 1.2);
    scene.add(ambient);
    const dirLight = new THREE.DirectionalLight(0xffffff, 0.85);
    dirLight.position.set(2.5, 4, 3);
    scene.add(dirLight);
    const backLight = new THREE.DirectionalLight(0xcbd5e1, 0.45);
    backLight.position.set(-3, -2, -3);
    scene.add(backLight);

    // Base textured cube (Three.js BoxGeometry material order: +X, -X, +Y, -Y, +Z, -Z)
    const faceLabels = ['Right', 'Left', 'Top', 'Bottom', 'Front', 'Back'];
    const faceTextures = faceLabels.map((lbl) => createFaceTexture(lbl));
    const faceMaterials = faceTextures.map(
      (tex) =>
        new THREE.MeshStandardMaterial({
          map: tex,
          roughness: 0.72,
          metalness: 0.05,
        })
    );

    const baseGeo = new THREE.BoxGeometry(1, 1, 1);
    const baseCube = new THREE.Mesh(baseGeo, faceMaterials);
    scene.add(baseCube);

    // Build 26 interactive hover/click regions (6 faces + 12 edges + 8 corners)
    const hitGroup = new THREE.Group();
    scene.add(hitGroup);

    const hitMeshes: THREE.Mesh[] = [];
    const regionMetaMap = new Map<THREE.Object3D, HitRegionMeta>();
    const centerSize = 0.58;
    const cornerSize = 0.215; // 0.58 + 2 * 0.215 = 1.01 (sits flush outside base cube)
    const offset = 0.398;

    const normalMat = new THREE.MeshBasicMaterial({
      color: 0x3b82f6,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });

    const hoverMat = new THREE.MeshBasicMaterial({
      color: 0x3b82f6,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
    });

    for (const dx of [-1, 0, 1]) {
      for (const dy of [-1, 0, 1]) {
        for (const dz of [-1, 0, 1]) {
          if (dx === 0 && dy === 0 && dz === 0) continue;

          const sx = dx === 0 ? centerSize : cornerSize;
          const sy = dy === 0 ? centerSize : cornerSize;
          const sz = dz === 0 ? centerSize : cornerSize;

          const geo = new THREE.BoxGeometry(sx, sy, sz);
          const mesh = new THREE.Mesh(geo, normalMat);
          mesh.position.set(dx * offset, dy * offset, dz * offset);
          hitGroup.add(mesh);
          hitMeshes.push(mesh);
          regionMetaMap.set(mesh, {
            dir: [dx, dy, dz],
            label: describeDirection(dx, dy, dz),
          });
        }
      }
    }

    // XYZ axis arrows anchored at (-0.6, -0.6, -0.6) so they never obstruct Front/Top/Right labels
    const axisOrigin = new THREE.Vector3(-0.6, -0.6, -0.6);
    const axisLen = 1.28;
    const headLen = 0.24;
    const headWidth = 0.14;

    const arrowX = new THREE.ArrowHelper(
      new THREE.Vector3(1, 0, 0),
      axisOrigin,
      axisLen,
      0xef4444,
      headLen,
      headWidth
    );
    const arrowY = new THREE.ArrowHelper(
      new THREE.Vector3(0, 1, 0),
      axisOrigin,
      axisLen,
      0x22c55e,
      headLen,
      headWidth
    );
    const arrowZ = new THREE.ArrowHelper(
      new THREE.Vector3(0, 0, 1),
      axisOrigin,
      axisLen,
      0x6366f1,
      headLen,
      headWidth
    );
    scene.add(arrowX, arrowY, arrowZ);

    const labelX = createAxisLabelSprite('X', '#f87171');
    labelX.position.set(axisOrigin.x + axisLen + 0.16, axisOrigin.y, axisOrigin.z);
    const labelY = createAxisLabelSprite('Y', '#4ade80');
    labelY.position.set(axisOrigin.x, axisOrigin.y + axisLen + 0.16, axisOrigin.z);
    const labelZ = createAxisLabelSprite('Z', '#818cf8');
    labelZ.position.set(axisOrigin.x, axisOrigin.y, axisOrigin.z + axisLen + 0.16);
    scene.add(labelX, labelY, labelZ);

    // Raycaster & pointer interaction
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let hoveredMesh: THREE.Mesh | null = null;
    let isPointerDown = false;
    let hasDragged = false;
    let downX = 0;
    let downY = 0;
    let lastX = 0;
    let lastY = 0;

    const updatePointer = (e: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    };

    const pickHit = (e: PointerEvent): THREE.Mesh | null => {
      updatePointer(e);
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(hitMeshes, false);
      return hits.length > 0 ? (hits[0].object as THREE.Mesh) : null;
    };

    const setHovered = (mesh: THREE.Mesh | null) => {
      if (hoveredMesh === mesh) return;
      if (hoveredMesh) hoveredMesh.material = normalMat;
      hoveredMesh = mesh;
      if (hoveredMesh) {
        hoveredMesh.material = hoverMat;
        const meta = regionMetaMap.get(hoveredMesh);
        setHoverLabel(meta ? meta.label : null);
      } else {
        setHoverLabel(null);
      }
    };

    const handlePointerDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      isPointerDown = true;
      hasDragged = false;
      downX = e.clientX;
      downY = e.clientY;
      lastX = e.clientX;
      lastY = e.clientY;
      renderer.domElement.setPointerCapture(e.pointerId);
    };

    const handlePointerMove = (e: PointerEvent) => {
      if (isPointerDown) {
        const dx = e.clientX - lastX;
        const dy = e.clientY - lastY;
        lastX = e.clientX;
        lastY = e.clientY;
        if (!hasDragged && Math.hypot(e.clientX - downX, e.clientY - downY) >= 4) {
          hasDragged = true;
          setIsDraggingCube(true);
          setHovered(null);
        }
        if (hasDragged) {
          onDragRef.current(dx, dy);
        }
        return;
      }

      const picked = pickHit(e);
      setHovered(picked);
    };

    const handlePointerUp = (e: PointerEvent) => {
      if (!isPointerDown) return;
      isPointerDown = false;
      setIsDraggingCube(false);
      if (renderer.domElement.hasPointerCapture(e.pointerId)) {
        renderer.domElement.releasePointerCapture(e.pointerId);
      }

      if (!hasDragged) {
        const picked = pickHit(e);
        if (picked) {
          const meta = regionMetaMap.get(picked);
          if (meta) {
            onSelectRef.current(meta.dir);
          }
        }
      }
    };

    const handlePointerLeave = () => {
      if (!isPointerDown) setHovered(null);
    };

    const domEl = renderer.domElement;
    domEl.addEventListener('pointerdown', handlePointerDown);
    domEl.addEventListener('pointermove', handlePointerMove);
    domEl.addEventListener('pointerup', handlePointerUp);
    domEl.addEventListener('pointerleave', handlePointerLeave);

    let animId = 0;
    const camPos = new THREE.Vector3();
    const animate = () => {
      animId = requestAnimationFrame(animate);
      const q = cameraQuaternionRef.current;
      // Place ViewCube camera along the exact same viewing direction as main camera
      camPos.set(0, 0, 5).applyQuaternion(q);
      camera.position.copy(camPos);
      camera.quaternion.copy(q);
      renderer.render(scene, camera);
    };
    animate();

    return () => {
      cancelAnimationFrame(animId);
      domEl.removeEventListener('pointerdown', handlePointerDown);
      domEl.removeEventListener('pointermove', handlePointerMove);
      domEl.removeEventListener('pointerup', handlePointerUp);
      domEl.removeEventListener('pointerleave', handlePointerLeave);

      baseGeo.dispose();
      faceMaterials.forEach((m) => m.dispose());
      faceTextures.forEach((t) => t.dispose());
      normalMat.dispose();
      hoverMat.dispose();
      hitMeshes.forEach((m) => m.geometry.dispose());
      renderer.dispose();
      if (domEl.parentNode === host) {
        host.removeChild(domEl);
      }
    };
  }, [cameraQuaternionRef]);

  return (
    <div
      className={`viewcube-container ${isDraggingCube ? 'dragging' : ''}`}
      title="Click any face, edge, or corner to snap view — or drag to rotate"
    >
      <button
        type="button"
        className="viewcube-home-btn"
        onClick={onResetHome}
        title="Reset to Home Isometric View"
        aria-label="Home View"
      >
        <Home size={13} />
      </button>
      <div ref={mountRef} className="viewcube-canvas-host" />
      <div className={`viewcube-caption ${hoverLabel ? 'visible' : ''}`}>
        {hoverLabel ?? 'Drag or click'}
      </div>
    </div>
  );
};

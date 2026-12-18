import React, {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { Upload, Maximize2, ZoomIn, ZoomOut, Grid3X3 } from 'lucide-react';
import {
  CameraPreset,
  CameraProjection,
  ExportProgress,
  ModelRotation,
  SvgExportOptions,
  SvgExportResult,
  ViewportDisplayStyle,
} from '../types/svg';
import { generateSvgFromView } from '../engine/svgGenerator';

export interface Viewport3DHandle {
  exportCurrentView: (
    options: SvgExportOptions,
    onProgress?: (progress: ExportProgress) => void
  ) => Promise<SvgExportResult>;
  setCameraPreset: (preset: CameraPreset) => void;
  fitView: () => void;
}

interface Viewport3DProps {
  modelObject: THREE.Group | null;
  modelRotation: ModelRotation;
  projection: CameraProjection;
  displayStyle: ViewportDisplayStyle;
  showGrid: boolean;
  onToggleGrid: () => void;
  onFilesDropped: (files: FileList) => void;
  onProjectionChange: (proj: CameraProjection) => void;
  onCameraPreset: (preset: CameraPreset) => void;
}

const CLAY_MATERIAL = new THREE.MeshStandardMaterial({
  color: 0xe2e8f0,
  roughness: 0.72,
  metalness: 0.04,
  side: THREE.DoubleSide,
});

const WIREFRAME_MATERIAL = new THREE.MeshBasicMaterial({
  color: 0x38bdf8,
  wireframe: true,
});

const PRESET_DIRS: Record<CameraPreset, [number, number, number]> = {
  isometric: [1, 0.78, 1],
  front: [0, 0, 1],
  back: [0, 0, -1],
  right: [1, 0, 0],
  left: [-1, 0, 0],
  top: [0, 1, 0.001],
  bottom: [0, -1, 0.001],
};

export const Viewport3D = forwardRef<Viewport3DHandle, Viewport3DProps>(
  function Viewport3D(
    {
      modelObject,
      modelRotation,
      projection,
      displayStyle,
      showGrid,
      onToggleGrid,
      onFilesDropped,
      onProjectionChange,
    },
    ref
  ) {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const [isDragging, setIsDragging] = useState(false);

    // Three.js mutable refs
    const sceneRef = useRef<THREE.Scene | null>(null);
    const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
    const perspCamRef = useRef<THREE.PerspectiveCamera | null>(null);
    const orthoCamRef = useRef<THREE.OrthographicCamera | null>(null);
    const activeCamRef = useRef<THREE.PerspectiveCamera | THREE.OrthographicCamera | null>(null);
    const controlsRef = useRef<OrbitControls | null>(null);
    const pivotRef = useRef<THREE.Group | null>(null);
    const gridRef = useRef<THREE.GridHelper | null>(null);
    const axesRef = useRef<THREE.AxesHelper | null>(null);
    const originalMaterialsRef = useRef<WeakMap<THREE.Mesh, THREE.Material | THREE.Material[]>>(
      new WeakMap()
    );
    const currentModelRef = useRef<THREE.Group | null>(null);

    const frameObjectInView = (preset: CameraPreset = 'isometric') => {
      const pivot = pivotRef.current;
      const persp = perspCamRef.current;
      const ortho = orthoCamRef.current;
      const activeCam = activeCamRef.current;
      const controls = controlsRef.current;
      const container = containerRef.current;
      if (!pivot || !persp || !ortho || !activeCam || !controls || !container) return;

      pivot.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(pivot);
      const center = new THREE.Vector3(0, 1, 0);
      let radius = 1.8;

      if (!box.isEmpty()) {
        box.getCenter(center);
        const sphere = new THREE.Sphere();
        box.getBoundingSphere(sphere);
        radius = Math.max(sphere.radius, 0.5);
      }

      const [dx, dy, dz] = PRESET_DIRS[preset];
      const dir = new THREE.Vector3(dx, dy, dz).normalize();
      const fovRad = THREE.MathUtils.degToRad(persp.fov);
      const dist = (radius / Math.sin(fovRad / 2)) * 1.18;

      const pos = center.clone().addScaledVector(dir, dist);
      controls.target.copy(center);

      persp.position.copy(pos);
      persp.lookAt(center);
      persp.updateProjectionMatrix();

      const aspect = Math.max(container.clientWidth, 1) / Math.max(container.clientHeight, 1);
      const frustumH = radius * 2.6;
      ortho.left = (-frustumH * aspect) / 2;
      ortho.right = (frustumH * aspect) / 2;
      ortho.top = frustumH / 2;
      ortho.bottom = -frustumH / 2;
      ortho.zoom = 1;
      ortho.position.copy(pos);
      ortho.lookAt(center);
      ortho.updateProjectionMatrix();

      controls.object = activeCam;
      controls.update();
    };

    const applyDisplayStyle = (root: THREE.Object3D | null, style: ViewportDisplayStyle) => {
      if (!root) return;
      const origMap = originalMaterialsRef.current;
      root.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          if (!origMap.has(child)) {
            origMap.set(child, child.material);
          }
          if (style === 'shaded') {
            const orig = origMap.get(child);
            if (orig) child.material = orig;
          } else if (style === 'clay') {
            child.material = CLAY_MATERIAL;
          } else if (style === 'wireframe') {
            child.material = WIREFRAME_MATERIAL;
          }
        }
      });
    };

    // Initialize Three.js scene once
    useEffect(() => {
      const container = containerRef.current;
      if (!container) return;

      const width = Math.max(container.clientWidth, 300);
      const height = Math.max(container.clientHeight, 300);
      const aspect = width / height;

      const scene = new THREE.Scene();
      scene.background = new THREE.Color(0x0f172a);
      sceneRef.current = scene;

      const persp = new THREE.PerspectiveCamera(40, aspect, 0.05, 500);
      persp.position.set(4.2, 3.2, 4.2);
      perspCamRef.current = persp;

      const frustumH = 5.2;
      const ortho = new THREE.OrthographicCamera(
        (-frustumH * aspect) / 2,
        (frustumH * aspect) / 2,
        frustumH / 2,
        -frustumH / 2,
        -100,
        500
      );
      ortho.position.copy(persp.position);
      orthoCamRef.current = ortho;

      activeCamRef.current = persp;

      const renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: false,
        powerPreference: 'high-performance',
      });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(width, height);
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.08;
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      container.appendChild(renderer.domElement);
      rendererRef.current = renderer;

      // Studio lighting matching shadedProjector.ts light directions
      const hemiLight = new THREE.HemisphereLight(0xf8fafc, 0x334155, 0.9);
      hemiLight.position.set(0, 12, 0);
      scene.add(hemiLight);

      const keyLight = new THREE.DirectionalLight(0xffffff, 1.5);
      keyLight.position.set(5, 8, 6);
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      scene.add(keyLight);

      const fillLight = new THREE.DirectionalLight(0x93c5fd, 0.6);
      fillLight.position.set(-4, 3, -5);
      scene.add(fillLight);

      // Ground grid & subtle origin axes (excluded from export pivot)
      const grid = new THREE.GridHelper(12, 24, 0x334155, 0x1e293b);
      grid.position.y = -0.002;
      scene.add(grid);
      gridRef.current = grid;

      const axes = new THREE.AxesHelper(1.2);
      axes.position.set(-2.5, 0.005, -2.5);
      scene.add(axes);
      axesRef.current = axes;

      // Pivot group holds ONLY the user's 3D model
      const pivot = new THREE.Group();
      pivot.name = 'ExportModelPivot';
      scene.add(pivot);
      pivotRef.current = pivot;

      const controls = new OrbitControls(persp, renderer.domElement);
      controls.enableDamping = true;
      controls.dampingFactor = 0.08;
      controls.screenSpacePanning = true;
      controls.minDistance = 0.25;
      controls.maxDistance = 80;
      controls.target.set(0, 1, 0);
      controls.update();
      controlsRef.current = controls;

      // Resize observer
      const resizeObserver = new ResizeObserver((entries) => {
        for (const entry of entries) {
          const w = Math.max(Math.round(entry.contentRect.width), 1);
          const h = Math.max(Math.round(entry.contentRect.height), 1);
          const nextAspect = w / h;

          renderer.setSize(w, h);
          persp.aspect = nextAspect;
          persp.updateProjectionMatrix();

          const currentH = ortho.top - ortho.bottom;
          const centerY = (ortho.top + ortho.bottom) / 2;
          const centerX = (ortho.left + ortho.right) / 2;
          ortho.left = centerX - (currentH * nextAspect) / 2;
          ortho.right = centerX + (currentH * nextAspect) / 2;
          ortho.top = centerY + currentH / 2;
          ortho.bottom = centerY - currentH / 2;
          ortho.updateProjectionMatrix();
        }
      });
      resizeObserver.observe(container);

      let animId = 0;
      const animate = () => {
        animId = requestAnimationFrame(animate);
        controls.update();
        if (activeCamRef.current) {
          renderer.render(scene, activeCamRef.current);
        }
      };
      animate();

      return () => {
        cancelAnimationFrame(animId);
        resizeObserver.disconnect();
        controls.dispose();
        renderer.dispose();
        if (renderer.domElement.parentNode === container) {
          container.removeChild(renderer.domElement);
        }
      };
    }, []);

    // Update grid visibility
    useEffect(() => {
      if (gridRef.current) gridRef.current.visible = showGrid;
      if (axesRef.current) axesRef.current.visible = showGrid;
    }, [showGrid]);

    // Mount new 3D model into pivot
    useEffect(() => {
      const pivot = pivotRef.current;
      if (!pivot) return;

      while (pivot.children.length > 0) {
        pivot.remove(pivot.children[0]);
      }

      currentModelRef.current = modelObject;
      if (modelObject) {
        // Store original materials before any display style override
        const origMap = originalMaterialsRef.current;
        modelObject.traverse((child) => {
          if (child instanceof THREE.Mesh && !origMap.has(child)) {
            origMap.set(child, child.material);
          }
        });
        pivot.add(modelObject);
        pivot.rotation.set(
          THREE.MathUtils.degToRad(modelRotation.x),
          THREE.MathUtils.degToRad(modelRotation.y),
          THREE.MathUtils.degToRad(modelRotation.z)
        );
        applyDisplayStyle(modelObject, displayStyle);
        frameObjectInView('isometric');
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [modelObject]);

    // Update model rotation cleanly around its bounding center
    useEffect(() => {
      const pivot = pivotRef.current;
      if (!pivot) return;
      pivot.rotation.set(
        THREE.MathUtils.degToRad(modelRotation.x),
        THREE.MathUtils.degToRad(modelRotation.y),
        THREE.MathUtils.degToRad(modelRotation.z)
      );
      pivot.updateMatrixWorld(true);
    }, [modelRotation]);

    // Update display style
    useEffect(() => {
      applyDisplayStyle(currentModelRef.current, displayStyle);
    }, [displayStyle]);

    // Seamlessly switch Perspective <-> Orthographic preserving exact view framing
    useEffect(() => {
      const persp = perspCamRef.current;
      const ortho = orthoCamRef.current;
      const controls = controlsRef.current;
      const container = containerRef.current;
      if (!persp || !ortho || !controls || !container) return;

      const aspect = Math.max(container.clientWidth, 1) / Math.max(container.clientHeight, 1);
      const target = controls.target.clone();

      if (projection === 'orthographic' && activeCamRef.current === persp) {
        const dist = persp.position.distanceTo(target);
        const frustumH = 2 * dist * Math.tan(THREE.MathUtils.degToRad(persp.fov / 2));
        ortho.left = (-frustumH * aspect) / 2;
        ortho.right = (frustumH * aspect) / 2;
        ortho.top = frustumH / 2;
        ortho.bottom = -frustumH / 2;
        ortho.zoom = 1;
        ortho.position.copy(persp.position);
        ortho.quaternion.copy(persp.quaternion);
        ortho.updateProjectionMatrix();

        activeCamRef.current = ortho;
        controls.object = ortho;
        controls.update();
      } else if (projection === 'perspective' && activeCamRef.current === ortho) {
        const frustumH = (ortho.top - ortho.bottom) / Math.max(ortho.zoom, 1e-4);
        const dist = frustumH / 2 / Math.tan(THREE.MathUtils.degToRad(persp.fov / 2));
        const dir = ortho.position.clone().sub(target).normalize();
        persp.position.copy(target).addScaledVector(dir, dist);
        persp.quaternion.copy(ortho.quaternion);
        persp.aspect = aspect;
        persp.updateProjectionMatrix();

        activeCamRef.current = persp;
        controls.object = persp;
        controls.update();
      }
    }, [projection]);

    // Imperative handle for exact-moment SVG capture & camera presets
    useImperativeHandle(ref, () => ({
      async exportCurrentView(options, onProgress) {
        const pivot = pivotRef.current;
        const activeCam = activeCamRef.current;
        const container = containerRef.current;
        if (!pivot || !activeCam || !container || pivot.children.length === 0) {
          throw new Error('No 3D model is currently loaded.');
        }

        // Restore original materials briefly during export so Flat-Shaded uses true model colors
        const wasNonShaded = displayStyle !== 'shaded';
        if (wasNonShaded) {
          applyDisplayStyle(currentModelRef.current, 'shaded');
        }

        try {
          const width = Math.max(container.clientWidth, 1);
          const height = Math.max(container.clientHeight, 1);
          return await generateSvgFromView(
            pivot,
            activeCam,
            width,
            height,
            options,
            onProgress
          );
        } finally {
          if (wasNonShaded) {
            applyDisplayStyle(currentModelRef.current, displayStyle);
          }
        }
      },
      setCameraPreset(preset: CameraPreset) {
        frameObjectInView(preset);
      },
      fitView() {
        frameObjectInView('isometric');
      },
    }));

    const nudgeZoom = (factor: number) => {
      const cam = activeCamRef.current;
      const controls = controlsRef.current;
      if (!cam || !controls) return;
      if (cam instanceof THREE.OrthographicCamera) {
        cam.zoom = THREE.MathUtils.clamp(cam.zoom * factor, 0.1, 20);
        cam.updateProjectionMatrix();
      } else {
        const offset = cam.position.clone().sub(controls.target);
        offset.multiplyScalar(1 / factor);
        if (offset.length() >= controls.minDistance && offset.length() <= controls.maxDistance) {
          cam.position.copy(controls.target).add(offset);
        }
      }
      controls.update();
    };

    const handleDragOver = (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (!isDragging) setIsDragging(true);
    };

    const handleDragLeave = (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.currentTarget.contains(e.relatedTarget as Node)) return;
      setIsDragging(false);
    };

    const handleDrop = (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDragging(false);
      if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        onFilesDropped(e.dataTransfer.files);
      }
    };

    return (
      <div
        className="viewport-wrapper"
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        <div ref={containerRef} className="viewport-canvas-host" />

        {/* Subtle bottom-left interaction hint */}
        <div className="viewport-hint">
          <span>Left-drag: Rotate</span>
          <span className="dot" />
          <span>Right-drag: Pan</span>
          <span className="dot" />
          <span>Scroll: Zoom</span>
          <span className="dot" />
          <span>Drop 3D files anywhere</span>
        </div>

        {/* Floating viewport quick toolbar (top-left) */}
        <div className="viewport-floating-bar">
          <div className="segmented-mini">
            <button
              type="button"
              className={projection === 'perspective' ? 'active' : ''}
              onClick={() => onProjectionChange('perspective')}
              title="Perspective Camera"
            >
              Persp
            </button>
            <button
              type="button"
              className={projection === 'orthographic' ? 'active' : ''}
              onClick={() => onProjectionChange('orthographic')}
              title="Orthographic Camera (ideal for technical CAD drawings)"
            >
              Ortho
            </button>
          </div>

          <div className="floating-icon-group">
            <button
              type="button"
              onClick={() => nudgeZoom(1.2)}
              title="Zoom In"
              aria-label="Zoom In"
            >
              <ZoomIn size={15} />
            </button>
            <button
              type="button"
              onClick={() => nudgeZoom(0.83)}
              title="Zoom Out"
              aria-label="Zoom Out"
            >
              <ZoomOut size={15} />
            </button>
            <button
              type="button"
              onClick={() => frameObjectInView('isometric')}
              title="Reset & Fit View"
              aria-label="Reset and Fit View"
            >
              <Maximize2 size={15} />
            </button>
            <button
              type="button"
              className={showGrid ? 'active' : ''}
              onClick={onToggleGrid}
              title="Toggle Floor Grid (excluded from SVG)"
              aria-label="Toggle Grid"
            >
              <Grid3X3 size={15} />
            </button>
          </div>
        </div>

        {/* Drag-and-drop overlay */}
        {isDragging && (
          <div className="drop-overlay">
            <div className="drop-overlay-card">
              <Upload size={40} strokeWidth={1.6} />
              <h3>Drop 3D Model to Import</h3>
              <p>.OBJ (+ .MTL), .STL, .GLB, .GLTF, .FBX, .PLY, .3MF</p>
            </div>
          </div>
        )}
      </div>
    );
  }
);

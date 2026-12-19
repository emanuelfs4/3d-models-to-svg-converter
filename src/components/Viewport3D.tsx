import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import {
  Upload,
  Maximize2,
  ZoomIn,
  ZoomOut,
  Grid3X3,
  Move,
  RotateCw,
  Scaling,
  Orbit,
  Frame,
  Sparkles,
} from 'lucide-react';
import {
  CameraPreset,
  CameraProjection,
  CameraState,
  ExportProgress,
  ModelFootprint,
  ModelTransform,
  SvgExportOptions,
  SvgExportResult,
  TransformGizmoMode,
  ViewportDisplayStyle,
} from '../types/svg';
import {
  createExportCamera,
  generateSvgFromView,
  resolveOutputDimensions,
} from '../engine/svgGenerator';
import { ViewCube } from './ViewCube';
import { ExportFrameOverlay } from './ExportFrameOverlay';

export interface Viewport3DHandle {
  exportCurrentView: (
    options: SvgExportOptions,
    onProgress?: (progress: ExportProgress) => void
  ) => Promise<SvgExportResult>;
  setCameraPreset: (preset: CameraPreset) => void;
  setCameraDirection: (dir: [number, number, number]) => void;
  fitView: () => void;
  getViewportSize: () => { width: number; height: number };
  getCameraState: () => CameraState | null;
  setCameraState: (state: CameraState) => void;
}

interface Viewport3DProps {
  modelObject: THREE.Group | null;
  modelTransform: ModelTransform;
  onChangeModelTransform: (next: ModelTransform) => void;
  proportionalScale: boolean;
  gizmoMode: TransformGizmoMode;
  onChangeGizmoMode: (mode: TransformGizmoMode) => void;
  projection: CameraProjection;
  displayStyle: ViewportDisplayStyle;
  showGrid: boolean;
  onToggleGrid: () => void;
  showFrameGuide: boolean;
  onToggleFrameGuide: () => void;
  showLiveCreaseOverlay: boolean;
  onToggleLiveCreaseOverlay: () => void;
  exportOptions: SvgExportOptions;
  footprint: ModelFootprint | null;
  onFootprintChange: (fp: ModelFootprint | null) => void;
  onViewportSizeChange: (w: number, h: number) => void;
  onViewChanged: () => void;
  onCameraAction?: (label: string, cameraState: CameraState, coalesceKey?: string) => void;
  onInitialCameraReady?: (cameraState: CameraState) => void;
  onFilesDropped: (files: FileList) => void;
  onProjectionChange: (proj: CameraProjection) => void;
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

interface CameraAnimation {
  startDir: THREE.Vector3;
  endDir: THREE.Vector3;
  dist: number;
  target: THREE.Vector3;
  startTime: number;
  durationMs: number;
  label?: string;
}

export const Viewport3D = forwardRef<Viewport3DHandle, Viewport3DProps>(
  function Viewport3D(
    {
      modelObject,
      modelTransform,
      onChangeModelTransform,
      proportionalScale,
      gizmoMode,
      onChangeGizmoMode,
      projection,
      displayStyle,
      showGrid,
      onToggleGrid,
      showFrameGuide,
      onToggleFrameGuide,
      showLiveCreaseOverlay,
      onToggleLiveCreaseOverlay,
      exportOptions,
      footprint,
      onFootprintChange,
      onViewportSizeChange,
      onViewChanged,
      onCameraAction,
      onInitialCameraReady,
      onFilesDropped,
      onProjectionChange,
    },
    ref
  ) {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const [isDraggingFile, setIsDraggingFile] = useState(false);
    const [viewportSize, setViewportSize] = useState({ width: 800, height: 600 });

    // Shared ref for 60fps ViewCube sync without React re-renders
    const cameraQuaternionRef = useRef<THREE.Quaternion>(new THREE.Quaternion());

    // Three.js mutable refs
    const sceneRef = useRef<THREE.Scene | null>(null);
    const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
    const perspCamRef = useRef<THREE.PerspectiveCamera | null>(null);
    const orthoCamRef = useRef<THREE.OrthographicCamera | null>(null);
    const activeCamRef = useRef<
      THREE.PerspectiveCamera | THREE.OrthographicCamera | null
    >(null);
    const controlsRef = useRef<OrbitControls | null>(null);
    const transformControlsRef = useRef<TransformControls | null>(null);
    const pivotRef = useRef<THREE.Group | null>(null);
    const creaseOverlayRef = useRef<THREE.Group | null>(null);
    const gridRef = useRef<THREE.GridHelper | null>(null);
    const axesRef = useRef<THREE.AxesHelper | null>(null);
    const originalMaterialsRef = useRef<
      WeakMap<THREE.Mesh, THREE.Material | THREE.Material[]>
    >(new WeakMap());
    const currentModelRef = useRef<THREE.Group | null>(null);
    const camAnimRef = useRef<CameraAnimation | null>(null);
    const isGizmoDraggingRef = useRef(false);

    // Latest prop refs for callbacks inside Three.js event listeners
    const onTransformChangeRef = useRef(onChangeModelTransform);
    onTransformChangeRef.current = onChangeModelTransform;
    const proportionalScaleRef = useRef(proportionalScale);
    proportionalScaleRef.current = proportionalScale;
    const dragStartScaleRef = useRef(new THREE.Vector3(1, 1, 1));
    const onViewChangedRef = useRef(onViewChanged);
    onViewChangedRef.current = onViewChanged;
    const onCameraActionRef = useRef(onCameraAction);
    onCameraActionRef.current = onCameraAction;
    const onInitialCameraReadyRef = useRef(onInitialCameraReady);
    onInitialCameraReadyRef.current = onInitialCameraReady;
    const onFootprintRef = useRef(onFootprintChange);
    onFootprintRef.current = onFootprintChange;
    const onSizeChangeRef = useRef(onViewportSizeChange);
    onSizeChangeRef.current = onViewportSizeChange;
    const resolutionPresetRef = useRef(exportOptions.resolutionPreset);
    resolutionPresetRef.current = exportOptions.resolutionPreset;
    const displayStyleRef = useRef(displayStyle);
    displayStyleRef.current = displayStyle;

    /**
     * Projects the model's 8 bounding-box corners through the exact export camera
     * so the UI can display live model size on the SVG page (mm or px).
     */
    const updateFootprintNow = useCallback(() => {
      const pivot = pivotRef.current;
      const activeCam = activeCamRef.current;
      const container = containerRef.current;
      if (!pivot || !activeCam || !container || pivot.children.length === 0) {
        onFootprintRef.current(null);
        return;
      }

      const vw = Math.max(container.clientWidth, 1);
      const vh = Math.max(container.clientHeight, 1);
      const dims = resolveOutputDimensions(resolutionPresetRef.current, vw, vh);
      const exportCam = createExportCamera(
        activeCam,
        dims.width,
        dims.height,
        vw,
        vh
      );

      pivot.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(pivot);
      if (box.isEmpty()) {
        onFootprintRef.current(null);
        return;
      }

      const corners = [
        new THREE.Vector3(box.min.x, box.min.y, box.min.z),
        new THREE.Vector3(box.min.x, box.min.y, box.max.z),
        new THREE.Vector3(box.min.x, box.max.y, box.min.z),
        new THREE.Vector3(box.min.x, box.max.y, box.max.z),
        new THREE.Vector3(box.max.x, box.min.y, box.min.z),
        new THREE.Vector3(box.max.x, box.min.y, box.max.z),
        new THREE.Vector3(box.max.x, box.max.y, box.min.z),
        new THREE.Vector3(box.max.x, box.max.y, box.max.z),
      ];

      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;

      for (const c of corners) {
        c.project(exportCam);
        const u = c.x * 0.5 + 0.5;
        const v = -c.y * 0.5 + 0.5;
        if (u < minX) minX = u;
        if (u > maxX) maxX = u;
        if (v < minY) minY = v;
        if (v > maxY) maxY = v;
      }

      const widthRatio = Math.max(0, Math.min(2, maxX - minX));
      const heightRatio = Math.max(0, Math.min(2, maxY - minY));

      onFootprintRef.current({
        widthRatio,
        heightRatio,
        outWidth: dims.physicalWidth,
        outHeight: dims.physicalHeight,
        unit: dims.unit,
        modelSpanW: widthRatio * dims.physicalWidth,
        modelSpanH: heightRatio * dims.physicalHeight,
      });
    }, []);

    const applyDisplayStyle = useCallback(
      (root: THREE.Object3D | null, style: ViewportDisplayStyle) => {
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
      },
      []
    );

    const readCameraState = useCallback((): CameraState | null => {
      const activeCam = activeCamRef.current;
      const controls = controlsRef.current;
      if (!activeCam || !controls) return null;
      return {
        position: [
          Number(activeCam.position.x.toFixed(4)),
          Number(activeCam.position.y.toFixed(4)),
          Number(activeCam.position.z.toFixed(4)),
        ],
        target: [
          Number(controls.target.x.toFixed(4)),
          Number(controls.target.y.toFixed(4)),
          Number(controls.target.z.toFixed(4)),
        ],
        zoom: Number(activeCam.zoom.toFixed(4)),
      };
    }, []);

    const frameObjectInView = useCallback(
      (preset: CameraPreset = 'isometric', recordHistory = false) => {
        const pivot = pivotRef.current;
        const persp = perspCamRef.current;
        const ortho = orthoCamRef.current;
        const activeCam = activeCamRef.current;
        const controls = controlsRef.current;
        const container = containerRef.current;
        if (!pivot || !persp || !ortho || !activeCam || !controls || !container)
          return;

        camAnimRef.current = null;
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

        const aspect =
          Math.max(container.clientWidth, 1) / Math.max(container.clientHeight, 1);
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
        updateFootprintNow();
        onViewChangedRef.current();

        const camState = readCameraState();
        if (camState) {
          if (recordHistory) {
            onCameraActionRef.current?.('Reset camera view', camState);
          } else {
            onInitialCameraReadyRef.current?.(camState);
          }
        }
      },
      [updateFootprintNow, readCameraState]
    );

    /**
     * Smoothly animates the active camera to look from the given direction vector
     * (used by ViewCube faces, edges, and corners).
     */
    const animateCameraToDirection = useCallback(
      (dirTuple: [number, number, number], customLabel?: string) => {
        const activeCam = activeCamRef.current;
        const controls = controlsRef.current;
        if (!activeCam || !controls) return;

        const target = controls.target.clone();
        const currentOffset = activeCam.position.clone().sub(target);
        const dist = Math.max(currentOffset.length(), 1.5);
        const startDir = currentOffset.normalize();

        // Tiny Z tilt at exact +/-Y poles so Three.js lookAt never gimbal-flips
        let [dx, dy, dz] = dirTuple;
        if (dx === 0 && dz === 0 && Math.abs(dy) === 1) {
          dz = dy > 0 ? 0.001 : -0.001;
        }
        const endDir = new THREE.Vector3(dx, dy, dz).normalize();

        camAnimRef.current = {
          startDir,
          endDir,
          dist,
          target,
          startTime: performance.now(),
          durationMs: 240,
          label: customLabel ?? 'Camera snap view',
        };
      },
      []
    );

    /**
     * Orbits the main camera smoothly when the user drags directly on the ViewCube.
     */
    const handleViewCubeOrbitDrag = useCallback(
      (deltaX: number, deltaY: number) => {
        const activeCam = activeCamRef.current;
        const controls = controlsRef.current;
        if (!activeCam || !controls) return;

        camAnimRef.current = null;
        const target = controls.target;
        const offset = activeCam.position.clone().sub(target);
        const spherical = new THREE.Spherical().setFromVector3(offset);

        const speed = 0.011;
        spherical.theta -= deltaX * speed;
        spherical.phi = THREE.MathUtils.clamp(
          spherical.phi - deltaY * speed,
          0.02,
          Math.PI - 0.02
        );

        offset.setFromSpherical(spherical);
        activeCam.position.copy(target).add(offset);
        activeCam.lookAt(target);

        // Keep sibling camera synced too
        const persp = perspCamRef.current;
        const ortho = orthoCamRef.current;
        if (persp && persp !== activeCam) {
          persp.position.copy(activeCam.position);
          persp.lookAt(target);
        }
        if (ortho && ortho !== activeCam) {
          ortho.position.copy(activeCam.position);
          ortho.lookAt(target);
        }

        controls.update();
        updateFootprintNow();
        onViewChangedRef.current();
        const camState = readCameraState();
        if (camState) {
          onCameraActionRef.current?.('ViewCube orbit', camState, 'cam:viewcube');
        }
      },
      [updateFootprintNow, readCameraState]
    );

    // Rebuild real-time GPU crease edge overlay on the 3D model whenever creaseAngle / strokeColor / visibility changes
    const rebuildCreaseOverlay = useCallback(() => {
      const overlayGroup = creaseOverlayRef.current;
      const model = currentModelRef.current;
      if (!overlayGroup) return;

      // Dispose previous line geometries & materials
      while (overlayGroup.children.length > 0) {
        const child = overlayGroup.children[0];
        overlayGroup.remove(child);
        if (child instanceof THREE.LineSegments) {
          child.geometry.dispose();
          if (Array.isArray(child.material)) {
            child.material.forEach((m) => m.dispose());
          } else {
            child.material.dispose();
          }
        }
      }

      if (!showLiveCreaseOverlay || !model || exportOptions.mode === 'flat-shaded') {
        overlayGroup.visible = false;
        return;
      }

      overlayGroup.visible = true;
      model.updateMatrixWorld(true);
      const pivot = pivotRef.current;
      const invPivot = new THREE.Matrix4();
      if (pivot) {
        pivot.updateMatrixWorld(true);
        invPivot.copy(pivot.matrixWorld).invert();
      }

      const lineColor = new THREE.Color(exportOptions.strokeColor);
      // Make very dark ink slightly visible on dark 3D viewport background if needed,
      // while preserving exact hue when user picks a color!
      const hsl = { h: 0, s: 0, l: 0 };
      lineColor.getHSL(hsl);
      const previewColor =
        hsl.l < 0.28 && displayStyleRef.current !== 'clay'
          ? new THREE.Color(0x38bdf8)
          : lineColor;

      const lineMat = new THREE.LineBasicMaterial({
        color: previewColor,
        transparent: true,
        opacity: 0.9,
        depthTest: true,
      });

      const thresholdAngle =
        exportOptions.mode === 'wireframe' && !exportOptions.wireframeCreasesOnly
          ? 0.5
          : exportOptions.creaseAngle;

      model.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh) || !obj.visible || !obj.geometry) return;
        const edgesGeo = new THREE.EdgesGeometry(
          obj.geometry as THREE.BufferGeometry,
          thresholdAngle
        );
        const lines = new THREE.LineSegments(edgesGeo, lineMat);
        // Position lines in pivot-local space so copying pivot transform aligns 1:1
        const localMat = new THREE.Matrix4().multiplyMatrices(
          invPivot,
          obj.matrixWorld
        );
        lines.matrixAutoUpdate = false;
        lines.matrix.copy(localMat);
        overlayGroup.add(lines);
      });
    }, [
      exportOptions.creaseAngle,
      exportOptions.mode,
      exportOptions.strokeColor,
      exportOptions.wireframeCreasesOnly,
      showLiveCreaseOverlay,
    ]);

    // Initialize Three.js scene once
    useEffect(() => {
      const container = containerRef.current;
      if (!container) return;

      const width = Math.max(container.clientWidth, 300);
      const height = Math.max(container.clientHeight, 300);
      const aspect = width / height;
      setViewportSize({ width, height });
      onSizeChangeRef.current(width, height);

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

      // Studio lighting matching shadedProjector.ts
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

      // Sibling group for live GPU crease edge preview (never included in SVG export)
      const creaseOverlay = new THREE.Group();
      creaseOverlay.name = 'LiveCreaseOverlay';
      scene.add(creaseOverlay);
      creaseOverlayRef.current = creaseOverlay;

      const controls = new OrbitControls(persp, renderer.domElement);
      controls.enableDamping = true;
      controls.dampingFactor = 0.08;
      controls.screenSpacePanning = true;
      controls.minDistance = 0.25;
      controls.maxDistance = 80;
      // Bambu Studio / CAD mouse layout: Left = Orbit, Middle & Right = Pan, Wheel = Zoom
      controls.mouseButtons = {
        LEFT: THREE.MOUSE.ROTATE,
        MIDDLE: THREE.MOUSE.PAN,
        RIGHT: THREE.MOUSE.PAN,
      };
      controls.target.set(0, 1, 0);
      controls.update();
      controlsRef.current = controls;

      // Prevent browser auto-scroll icon on middle mouse press/drag
      const preventMiddleAutoScroll = (e: MouseEvent) => {
        if (e.button === 1) {
          e.preventDefault();
        }
      };
      renderer.domElement.addEventListener('mousedown', preventMiddleAutoScroll);
      renderer.domElement.addEventListener('auxclick', preventMiddleAutoScroll);

      // Interactive Move / Rotate / Scale gizmo attached to pivot when active
      const transformControls = new TransformControls(persp, renderer.domElement);
      transformControls.setSize(0.85);
      scene.add(transformControls.getHelper());
      transformControlsRef.current = transformControls;

      let lastFootprintTime = 0;
      controls.addEventListener('change', () => {
        const now = performance.now();
        if (now - lastFootprintTime > 85) {
          lastFootprintTime = now;
          updateFootprintNow();
        }
      });

      controls.addEventListener('end', () => {
        updateFootprintNow();
        onViewChangedRef.current();
        const camState = readCameraState();
        if (camState) {
          onCameraActionRef.current?.('Camera orbit / pan', camState, 'cam:orbit');
        }
      });

      transformControls.addEventListener('dragging-changed', (event) => {
        const dragging = Boolean(event.value);
        isGizmoDraggingRef.current = dragging;
        controls.enabled = !dragging;
        if (dragging) {
          dragStartScaleRef.current.copy(pivot.scale);
        } else {
          updateFootprintNow();
          onViewChangedRef.current();
        }
      });

      transformControls.addEventListener('objectChange', () => {
        if (!isGizmoDraggingRef.current) return;
        if (transformControls.getMode() === 'scale') {
          if (proportionalScaleRef.current) {
            const start = dragStartScaleRef.current;
            const axis = transformControls.axis;
            let ratio = 1;
            if (axis === 'X') ratio = pivot.scale.x / Math.max(start.x, 1e-4);
            else if (axis === 'Y') ratio = pivot.scale.y / Math.max(start.y, 1e-4);
            else if (axis === 'Z') ratio = pivot.scale.z / Math.max(start.z, 1e-4);
            else {
              const rx = pivot.scale.x / Math.max(start.x, 1e-4);
              const ry = pivot.scale.y / Math.max(start.y, 1e-4);
              const rz = pivot.scale.z / Math.max(start.z, 1e-4);
              ratio = (rx + ry + rz) / 3;
            }
            const clampedRatio = Math.max(0.05, Math.min(10, ratio));
            pivot.scale.set(
              THREE.MathUtils.clamp(start.x * clampedRatio, 0.1, 4),
              THREE.MathUtils.clamp(start.y * clampedRatio, 0.1, 4),
              THREE.MathUtils.clamp(start.z * clampedRatio, 0.1, 4)
            );
          } else {
            pivot.scale.set(
              THREE.MathUtils.clamp(pivot.scale.x, 0.1, 4),
              THREE.MathUtils.clamp(pivot.scale.y, 0.1, 4),
              THREE.MathUtils.clamp(pivot.scale.z, 0.1, 4)
            );
          }
        }

        const normDeg = (rad: number) => {
          const d = Math.round(THREE.MathUtils.radToDeg(rad)) % 360;
          return d < 0 ? d + 360 : d;
        };

        onTransformChangeRef.current({
          position: {
            x: Number(pivot.position.x.toFixed(2)),
            y: Number(pivot.position.y.toFixed(2)),
            z: Number(pivot.position.z.toFixed(2)),
          },
          rotation: {
            x: normDeg(pivot.rotation.x),
            y: normDeg(pivot.rotation.y),
            z: normDeg(pivot.rotation.z),
          },
          scale: {
            x: Number(pivot.scale.x.toFixed(2)),
            y: Number(pivot.scale.y.toFixed(2)),
            z: Number(pivot.scale.z.toFixed(2)),
          },
        });

        const now = performance.now();
        if (now - lastFootprintTime > 75) {
          lastFootprintTime = now;
          updateFootprintNow();
        }
      });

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

          setViewportSize({ width: w, height: h });
          onSizeChangeRef.current(w, h);
          updateFootprintNow();
        }
      });
      resizeObserver.observe(container);

      let animId = 0;
      const tmpDir = new THREE.Vector3();
      const animate = () => {
        animId = requestAnimationFrame(animate);

        // Step smooth ViewCube snap animation if running
        const anim = camAnimRef.current;
        if (anim && activeCamRef.current) {
          const elapsed = performance.now() - anim.startTime;
          const rawT = Math.min(1, elapsed / anim.durationMs);
          // Smooth cubic ease-out
          const t = 1 - Math.pow(1 - rawT, 3);

          tmpDir.copy(anim.startDir).lerp(anim.endDir, t).normalize();
          activeCamRef.current.position
            .copy(anim.target)
            .addScaledVector(tmpDir, anim.dist);
          activeCamRef.current.lookAt(anim.target);
          controls.target.copy(anim.target);

          if (rawT >= 1) {
            const finishedLabel = anim.label ?? 'Camera view';
            camAnimRef.current = null;
            updateFootprintNow();
            onViewChangedRef.current();
            const camState = readCameraState();
            if (camState) {
              onCameraActionRef.current?.(finishedLabel, camState);
            }
          }
        }

        controls.update();

        // Sync live crease overlay transform with pivot
        creaseOverlay.position.copy(pivot.position);
        creaseOverlay.rotation.copy(pivot.rotation);
        creaseOverlay.scale.copy(pivot.scale);

        if (activeCamRef.current) {
          cameraQuaternionRef.current.copy(activeCamRef.current.quaternion);
          renderer.render(scene, activeCamRef.current);
        }
      };
      animate();

      return () => {
        cancelAnimationFrame(animId);
        resizeObserver.disconnect();
        renderer.domElement.removeEventListener('mousedown', preventMiddleAutoScroll);
        renderer.domElement.removeEventListener('auxclick', preventMiddleAutoScroll);
        transformControls.dispose();
        controls.dispose();
        renderer.dispose();
        if (renderer.domElement.parentNode === container) {
          container.removeChild(renderer.domElement);
        }
      };
    }, [updateFootprintNow]);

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
        const origMap = originalMaterialsRef.current;
        modelObject.traverse((child) => {
          if (child instanceof THREE.Mesh && !origMap.has(child)) {
            origMap.set(child, child.material);
          }
        });
        pivot.add(modelObject);
        pivot.position.set(
          modelTransform.position.x,
          modelTransform.position.y,
          modelTransform.position.z
        );
        pivot.rotation.set(
          THREE.MathUtils.degToRad(modelTransform.rotation.x),
          THREE.MathUtils.degToRad(modelTransform.rotation.y),
          THREE.MathUtils.degToRad(modelTransform.rotation.z)
        );
        pivot.scale.set(
          modelTransform.scale.x,
          modelTransform.scale.y,
          modelTransform.scale.z
        );

        applyDisplayStyle(modelObject, displayStyle);
        frameObjectInView('isometric');
        rebuildCreaseOverlay();
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [modelObject]);

    // Sync transform state from sidebar controls to pivot
    useEffect(() => {
      const pivot = pivotRef.current;
      if (!pivot || isGizmoDraggingRef.current) return;
      pivot.position.set(
        modelTransform.position.x,
        modelTransform.position.y,
        modelTransform.position.z
      );
      pivot.rotation.set(
        THREE.MathUtils.degToRad(modelTransform.rotation.x),
        THREE.MathUtils.degToRad(modelTransform.rotation.y),
        THREE.MathUtils.degToRad(modelTransform.rotation.z)
      );
      pivot.scale.set(
        modelTransform.scale.x,
        modelTransform.scale.y,
        modelTransform.scale.z
      );
      pivot.updateMatrixWorld(true);
      updateFootprintNow();
    }, [modelTransform, updateFootprintNow]);

    // Update TransformControls mode & attachment
    useEffect(() => {
      const tc = transformControlsRef.current;
      const pivot = pivotRef.current;
      if (!tc || !pivot) return;

      if (gizmoMode === 'orbit' || !currentModelRef.current) {
        tc.detach();
      } else {
        tc.attach(pivot);
        tc.setMode(gizmoMode);
      }
    }, [gizmoMode, modelObject]);

    // Keyboard shortcuts for fast CAD manipulation: Q (Orbit), W/G (Move), E/R (Rotate), S (Scale)
    useEffect(() => {
      const onKeyDown = (e: KeyboardEvent) => {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
        if (e.metaKey || e.ctrlKey || e.altKey) return;

        const key = e.key.toLowerCase();
        if (key === 'q' || key === 'escape') onChangeGizmoMode('orbit');
        else if (key === 'w' || key === 'g') onChangeGizmoMode('translate');
        else if (key === 'e' || key === 'r') onChangeGizmoMode('rotate');
        else if (key === 's') onChangeGizmoMode('scale');
      };
      window.addEventListener('keydown', onKeyDown);
      return () => window.removeEventListener('keydown', onKeyDown);
    }, [onChangeGizmoMode]);

    // Update display style & rebuild crease overlay colors if needed
    useEffect(() => {
      applyDisplayStyle(currentModelRef.current, displayStyle);
      rebuildCreaseOverlay();
    }, [displayStyle, applyDisplayStyle, rebuildCreaseOverlay]);

    // Recompute footprint when resolution preset changes
    useEffect(() => {
      updateFootprintNow();
    }, [exportOptions.resolutionPreset, updateFootprintNow]);

    // Seamlessly switch Perspective <-> Orthographic preserving exact framing
    useEffect(() => {
      const persp = perspCamRef.current;
      const ortho = orthoCamRef.current;
      const controls = controlsRef.current;
      const tc = transformControlsRef.current;
      const container = containerRef.current;
      if (!persp || !ortho || !controls || !container) return;

      const aspect =
        Math.max(container.clientWidth, 1) / Math.max(container.clientHeight, 1);
      const target = controls.target.clone();

      if (projection === 'orthographic' && activeCamRef.current === persp) {
        const dist = persp.position.distanceTo(target);
        const frustumH =
          2 * dist * Math.tan(THREE.MathUtils.degToRad(persp.fov / 2));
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
        if (tc) tc.camera = ortho;
        controls.update();
        updateFootprintNow();
        onViewChangedRef.current();
      } else if (projection === 'perspective' && activeCamRef.current === ortho) {
        const frustumH = (ortho.top - ortho.bottom) / Math.max(ortho.zoom, 1e-4);
        const dist =
          frustumH / 2 / Math.tan(THREE.MathUtils.degToRad(persp.fov / 2));
        const dir = ortho.position.clone().sub(target).normalize();
        persp.position.copy(target).addScaledVector(dir, dist);
        persp.quaternion.copy(ortho.quaternion);
        persp.aspect = aspect;
        persp.updateProjectionMatrix();

        activeCamRef.current = persp;
        controls.object = persp;
        if (tc) tc.camera = persp;
        controls.update();
        updateFootprintNow();
        onViewChangedRef.current();
      }
    }, [projection, updateFootprintNow]);

    // Imperative handle for exact-moment SVG capture & camera presets
    useImperativeHandle(ref, () => ({
      async exportCurrentView(options, onProgress) {
        const pivot = pivotRef.current;
        const activeCam = activeCamRef.current;
        const container = containerRef.current;
        if (!pivot || !activeCam || !container || pivot.children.length === 0) {
          throw new Error('No 3D model is currently loaded.');
        }

        const wasNonShaded = displayStyleRef.current !== 'shaded';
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
            applyDisplayStyle(currentModelRef.current, displayStyleRef.current);
          }
        }
      },
      setCameraPreset(preset: CameraPreset) {
        const pretty = preset.charAt(0).toUpperCase() + preset.slice(1);
        animateCameraToDirection(PRESET_DIRS[preset], `View → ${pretty}`);
      },
      setCameraDirection(dir: [number, number, number]) {
        animateCameraToDirection(dir, 'ViewCube snap');
      },
      fitView() {
        frameObjectInView('isometric', true);
      },
      getViewportSize() {
        const c = containerRef.current;
        return {
          width: Math.max(c?.clientWidth ?? 800, 1),
          height: Math.max(c?.clientHeight ?? 600, 1),
        };
      },
      getCameraState() {
        return readCameraState();
      },
      setCameraState(state: CameraState) {
        const persp = perspCamRef.current;
        const ortho = orthoCamRef.current;
        const activeCam = activeCamRef.current;
        const controls = controlsRef.current;
        if (!persp || !ortho || !activeCam || !controls) return;

        camAnimRef.current = null;
        const [px, py, pz] = state.position;
        const [tx, ty, tz] = state.target;
        controls.target.set(tx, ty, tz);

        persp.position.set(px, py, pz);
        persp.lookAt(tx, ty, tz);
        persp.zoom = state.zoom;
        persp.updateProjectionMatrix();

        ortho.position.set(px, py, pz);
        ortho.lookAt(tx, ty, tz);
        ortho.zoom = state.zoom;
        ortho.updateProjectionMatrix();

        controls.object = activeCam;
        controls.update();
        updateFootprintNow();
        onViewChangedRef.current();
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
        if (
          offset.length() >= controls.minDistance &&
          offset.length() <= controls.maxDistance
        ) {
          cam.position.copy(controls.target).add(offset);
        }
      }
      controls.update();
      updateFootprintNow();
      onViewChangedRef.current();
      const camState = readCameraState();
      if (camState) {
        onCameraActionRef.current?.(
          factor > 1 ? 'Zoom in' : 'Zoom out',
          camState,
          'cam:zoom'
        );
      }
    };

    const handleDragOver = (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (!isDraggingFile) setIsDraggingFile(true);
    };

    const handleDragLeave = (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.currentTarget.contains(e.relatedTarget as Node)) return;
      setIsDraggingFile(false);
    };

    const handleDrop = (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDraggingFile(false);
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

        {/* Viewfinder Crop Frame, Rulers & Live Size Footprint */}
        <ExportFrameOverlay
          viewportWidth={viewportSize.width}
          viewportHeight={viewportSize.height}
          resolutionPreset={exportOptions.resolutionPreset}
          showFrameGuide={showFrameGuide}
          footprint={footprint}
        />

        {/* Interactive 3D ViewCube Gizmo (top-right) */}
        <ViewCube
          cameraQuaternionRef={cameraQuaternionRef}
          onSelectDirection={(dir) => {
            const parts: string[] = [];
            if (dir[1] === 1) parts.push('Top');
            if (dir[1] === -1) parts.push('Bottom');
            if (dir[2] === 1) parts.push('Front');
            if (dir[2] === -1) parts.push('Back');
            if (dir[0] === 1) parts.push('Right');
            if (dir[0] === -1) parts.push('Left');
            animateCameraToDirection(
              dir,
              parts.length > 0 ? `View → ${parts.join(' · ')}` : 'ViewCube snap'
            );
          }}
          onOrbitDrag={handleViewCubeOrbitDrag}
          onResetHome={() => frameObjectInView('isometric', true)}
        />

        {/* Floating viewport toolbar (top-left) */}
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

          {/* Interactive Transform Gizmo Mode Selector */}
          <div
            className="floating-icon-group"
            role="group"
            aria-label="Manipulation Tools"
          >
            <button
              type="button"
              className={gizmoMode === 'orbit' ? 'active' : ''}
              onClick={() => onChangeGizmoMode('orbit')}
              title="Orbit Camera (Q)"
              aria-label="Orbit Camera"
            >
              <Orbit size={15} />
            </button>
            <button
              type="button"
              className={gizmoMode === 'translate' ? 'active' : ''}
              onClick={() => onChangeGizmoMode('translate')}
              title="Move Model (W / G)"
              aria-label="Move Model"
            >
              <Move size={15} />
            </button>
            <button
              type="button"
              className={gizmoMode === 'rotate' ? 'active' : ''}
              onClick={() => onChangeGizmoMode('rotate')}
              title="Rotate Model (E / R)"
              aria-label="Rotate Model"
            >
              <RotateCw size={15} />
            </button>
            <button
              type="button"
              className={gizmoMode === 'scale' ? 'active' : ''}
              onClick={() => onChangeGizmoMode('scale')}
              title="Resize / Scale Model (S)"
              aria-label="Scale Model"
            >
              <Scaling size={15} />
            </button>
          </div>

          {/* Viewport helpers */}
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
              onClick={() => frameObjectInView('isometric', true)}
              title="Fit & Center Model"
              aria-label="Fit View"
            >
              <Maximize2 size={15} />
            </button>
            <button
              type="button"
              className={showLiveCreaseOverlay ? 'active' : ''}
              onClick={onToggleLiveCreaseOverlay}
              title="Toggle Live 3D Crease Edge Overlay (shows Crease Angle live on 3D model)"
              aria-label="Toggle Crease Overlay"
            >
              <Sparkles size={15} />
            </button>
            <button
              type="button"
              className={showFrameGuide ? 'active' : ''}
              onClick={onToggleFrameGuide}
              title="Toggle Export Frame & Size Rulers"
              aria-label="Toggle Export Frame"
            >
              <Frame size={15} />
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

        {/* Bottom-left concise interaction hint */}
        <div className="viewport-hint">
          <span>
            {gizmoMode === 'orbit'
              ? 'Left-drag: Orbit · Middle/Right-drag: Pan · Scroll: Zoom'
              : `Gizmo: ${gizmoMode.toUpperCase()} model (press Q to return to Orbit)`}
          </span>
        </div>

        {/* Drag-and-drop overlay */}
        {isDraggingFile && (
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

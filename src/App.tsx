import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { AlertCircle, CheckCircle2, X } from 'lucide-react';
import {
  CameraPreset,
  CameraProjection,
  CameraState,
  DEFAULT_EXPORT_OPTIONS,
  DEFAULT_MODEL_TRANSFORM,
  EditorSnapshot,
  ExportProgress,
  HistoryCategory,
  ModelFootprint,
  ModelInfo,
  ModelTransform,
  SvgExportOptions,
  SvgExportResult,
  TransformGizmoMode,
  ViewportDisplayStyle,
} from './types/svg';
import { loadModelFromFiles, normalizeModelObject } from './engine/modelLoader';
import { SAMPLE_MODELS } from './engine/sampleModels';
import { TopBar } from './components/TopBar';
import { ControlPanel } from './components/ControlPanel';
import { Viewport3D, Viewport3DHandle } from './components/Viewport3D';
import { SvgPreviewModal } from './components/SvgPreviewModal';
import { LiveSvgPane } from './components/LiveSvgPane';
import { HistoryPopover } from './components/HistoryPopover';
import { useHistory } from './hooks/useHistory';

interface ToastNotice {
  type: 'success' | 'error';
  message: string;
}

function triggerSvgDownload(svg: string, fileName: string): void {
  const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function disposeObjectTree(root: THREE.Object3D | null): void {
  if (!root) return;
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry?.dispose();
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        m?.dispose?.();
      }
    }
  });
}

function describeOptionPatch(patch: Partial<SvgExportOptions>): {
  label: string;
  category: HistoryCategory;
  coalesceKey?: string;
} {
  if (patch.mode !== undefined) {
    return { label: `Style → ${patch.mode}`, category: 'style' };
  }
  if (patch.creaseAngle !== undefined) {
    return {
      label: `Crease angle → ${patch.creaseAngle}°`,
      category: 'style',
      coalesceKey: 'opt:creaseAngle',
    };
  }
  if (patch.strokeWidth !== undefined) {
    return {
      label: `Stroke width → ${patch.strokeWidth.toFixed(2)}px`,
      category: 'style',
      coalesceKey: 'opt:strokeWidth',
    };
  }
  if (patch.silhouetteMultiplier !== undefined) {
    return {
      label: `Silhouette weight → ${patch.silhouetteMultiplier.toFixed(2)}×`,
      category: 'style',
      coalesceKey: 'opt:silhouetteMultiplier',
    };
  }
  if (patch.strokeColor !== undefined) {
    return {
      label: `Stroke color → ${patch.strokeColor}`,
      category: 'style',
      coalesceKey: 'opt:strokeColor',
    };
  }
  if (patch.showHiddenLines !== undefined) {
    return {
      label: patch.showHiddenLines ? 'Show hidden lines' : 'Hide hidden lines',
      category: 'style',
    };
  }
  if (patch.hiddenLineColor !== undefined) {
    return {
      label: `Hidden color → ${patch.hiddenLineColor}`,
      category: 'style',
      coalesceKey: 'opt:hiddenLineColor',
    };
  }
  if (patch.wireframeCreasesOnly !== undefined) {
    return {
      label: patch.wireframeCreasesOnly
        ? 'Wireframe creases only'
        : 'Wireframe all edges',
      category: 'style',
    };
  }
  if (patch.quality !== undefined) {
    return { label: `Precision → ${patch.quality}`, category: 'style' };
  }
  if (patch.optimizePaths !== undefined) {
    return {
      label: patch.optimizePaths ? 'Optimize paths on' : 'Optimize paths off',
      category: 'style',
    };
  }
  if (patch.resolutionPreset !== undefined) {
    return { label: `Canvas → ${patch.resolutionPreset}`, category: 'canvas' };
  }
  if (patch.transparentBackground !== undefined) {
    return {
      label: patch.transparentBackground
        ? 'Transparent background'
        : 'Solid background',
      category: 'canvas',
    };
  }
  if (patch.backgroundColor !== undefined) {
    return {
      label: `Background → ${patch.backgroundColor}`,
      category: 'canvas',
      coalesceKey: 'opt:backgroundColor',
    };
  }
  return { label: 'Updated SVG settings', category: 'style' };
}

function describeTransformDelta(
  prev: ModelTransform,
  next: ModelTransform
): { label: string; coalesceKey?: string } {
  const isReset =
    next.scale.x === 1 &&
    next.scale.y === 1 &&
    next.scale.z === 1 &&
    next.position.x === 0 &&
    next.position.y === 0 &&
    next.position.z === 0 &&
    next.rotation.x === 0 &&
    next.rotation.y === 0 &&
    next.rotation.z === 0;

  if (isReset) {
    return { label: 'Reset model transform' };
  }

  const scaleChanged =
    prev.scale.x !== next.scale.x ||
    prev.scale.y !== next.scale.y ||
    prev.scale.z !== next.scale.z;
  const rotChanged =
    prev.rotation.x !== next.rotation.x ||
    prev.rotation.y !== next.rotation.y ||
    prev.rotation.z !== next.rotation.z;
  const posChanged =
    prev.position.x !== next.position.x ||
    prev.position.y !== next.position.y ||
    prev.position.z !== next.position.z;

  if (scaleChanged && !posChanged && !rotChanged) {
    const uniform =
      Math.abs(next.scale.x - next.scale.y) < 0.005 &&
      Math.abs(next.scale.y - next.scale.z) < 0.005;
    if (uniform) {
      return {
        label: `Resize → ${Math.round(next.scale.x * 100)}%`,
        coalesceKey: 'transform:scale',
      };
    }
    return {
      label: `Resize → ${Math.round(next.scale.x * 100)}% / ${Math.round(
        next.scale.y * 100
      )}% / ${Math.round(next.scale.z * 100)}%`,
      coalesceKey: 'transform:scale',
    };
  }

  if (rotChanged && !posChanged && !scaleChanged) {
    return {
      label: `Rotate → ${next.rotation.x}°, ${next.rotation.y}°, ${next.rotation.z}°`,
      coalesceKey: 'transform:rot',
    };
  }

  if (posChanged) {
    return {
      label: `Move → (${next.position.x.toFixed(1)}, ${next.position.y.toFixed(
        1
      )}, ${next.position.z.toFixed(1)})`,
      coalesceKey: 'transform:pos',
    };
  }

  return { label: 'Transform model', coalesceKey: 'transform:any' };
}

export const App: React.FC = () => {
  const viewportRef = useRef<Viewport3DHandle | null>(null);

  const [modelObject, setModelObject] = useState<THREE.Group | null>(null);
  const [modelInfo, setModelInfo] = useState<ModelInfo | null>(null);
  const [activeSampleId, setActiveSampleId] = useState<string | null>('bracket');
  const [modelTransform, setModelTransform] = useState<ModelTransform>(
    DEFAULT_MODEL_TRANSFORM
  );
  const [proportionalScale, setProportionalScale] = useState(true);
  const [gizmoMode, setGizmoMode] = useState<TransformGizmoMode>('orbit');

  const [projection, setProjection] = useState<CameraProjection>('perspective');
  const [displayStyle, setDisplayStyle] = useState<ViewportDisplayStyle>('shaded');
  const [showGrid, setShowGrid] = useState(true);
  const [showFrameGuide, setShowFrameGuide] = useState(true);
  const [showLiveCreaseOverlay, setShowLiveCreaseOverlay] = useState(true);
  const [showLiveSplit, setShowLiveSplit] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1040 : true
  );
  const [historyOpen, setHistoryOpen] = useState(false);

  const [viewportDims, setViewportDims] = useState({ width: 800, height: 600 });
  const [footprint, setFootprint] = useState<ModelFootprint | null>(null);

  const [exportOptions, setExportOptions] = useState<SvgExportOptions>(
    DEFAULT_EXPORT_OPTIONS
  );
  const [isExporting, setIsExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState<ExportProgress | null>(null);
  const [previewResult, setPreviewResult] = useState<SvgExportResult | null>(null);

  // Live split preview state
  const [liveSvgResult, setLiveSvgResult] = useState<SvgExportResult | null>(null);
  const [isUpdatingLive, setIsUpdatingLive] = useState(false);
  const [viewRevision, setViewRevision] = useState(0);
  const liveSeqRef = useRef(0);

  const [toast, setToast] = useState<ToastNotice | null>(null);

  // Refs holding latest editor state so history recording is always synchronous & exact
  const stateSnapRef = useRef<EditorSnapshot>({
    exportOptions: DEFAULT_EXPORT_OPTIONS,
    modelTransform: DEFAULT_MODEL_TRANSFORM,
    proportionalScale: true,
    projection: 'perspective',
    displayStyle: 'shaded',
    cameraState: null,
  });

  const history = useHistory('Loaded Mechanical Bracket', stateSnapRef.current);

  const buildCurrentSnapshot = useCallback(
    (overrides?: Partial<EditorSnapshot>): EditorSnapshot => ({
      ...stateSnapRef.current,
      cameraState: viewportRef.current?.getCameraState() ?? stateSnapRef.current.cameraState,
      ...overrides,
    }),
    []
  );

  const applySnapshot = useCallback((snap: EditorSnapshot) => {
    stateSnapRef.current = snap;
    setExportOptions(snap.exportOptions);
    setModelTransform(snap.modelTransform);
    setProportionalScale(snap.proportionalScale);
    setProjection(snap.projection);
    setDisplayStyle(snap.displayStyle);

    // Restore camera pose cleanly on the next frame (after any projection toggle settles)
    if (snap.cameraState) {
      const targetCam = snap.cameraState;
      requestAnimationFrame(() => {
        viewportRef.current?.setCameraState(targetCam);
      });
    }
    setViewRevision((r) => r + 1);
  }, []);

  const showToast = useCallback((type: 'success' | 'error', message: string) => {
    setToast({ type, message });
  }, []);

  const handleUndo = useCallback(() => {
    const snap = history.undo();
    if (snap) {
      applySnapshot(snap);
    }
  }, [history, applySnapshot]);

  const handleRedo = useCallback(() => {
    const snap = history.redo();
    if (snap) {
      applySnapshot(snap);
    }
  }, [history, applySnapshot]);

  const handleJumpHistory = useCallback(
    (idx: number) => {
      const snap = history.jumpTo(idx);
      if (snap) {
        applySnapshot(snap);
      }
    },
    [history, applySnapshot]
  );

  // Global keyboard shortcuts: Ctrl+Z / Cmd+Z (Undo) & Ctrl+Y / Cmd+Shift+Z (Redo)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
        const inputType = (target as HTMLInputElement).type;
        // Allow Ctrl+Z/Y inside range sliders & checkboxes, but keep native text undo in text/number fields
        if (inputType !== 'range' && inputType !== 'checkbox') return;
      }

      const mod = e.ctrlKey || e.metaKey;
      if (!mod || e.altKey) return;

      const key = e.key.toLowerCase();
      if (key === 'z' && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
      } else if (key === 'y' || (key === 'z' && e.shiftKey)) {
        e.preventDefault();
        handleRedo();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleUndo, handleRedo]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 4200);
    return () => clearTimeout(timer);
  }, [toast]);

  const bumpViewRevision = useCallback(() => {
    setViewRevision((r) => r + 1);
  }, []);

  const loadSampleModel = useCallback(
    (sampleId: string) => {
      const def = SAMPLE_MODELS.find((s) => s.id === sampleId);
      if (!def) return;

      const rawGroup = def.build();
      const normalized = normalizeModelObject(rawGroup, def.label, 'SAMPLE');

      setModelObject((prev) => {
        disposeObjectTree(prev);
        return normalized.object;
      });
      setModelInfo(normalized.info);
      setActiveSampleId(sampleId);
      setModelTransform(DEFAULT_MODEL_TRANSFORM);
      setGizmoMode('orbit');

      const nextSnap: EditorSnapshot = {
        ...stateSnapRef.current,
        modelTransform: DEFAULT_MODEL_TRANSFORM,
        cameraState: null,
      };
      stateSnapRef.current = nextSnap;
      history.reset(`Loaded ${def.label}`, nextSnap);
      setViewRevision((r) => r + 1);
    },
    [history]
  );

  useEffect(() => {
    loadSampleModel('bracket');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleImportFiles = useCallback(
    async (files: FileList) => {
      try {
        const loaded = await loadModelFromFiles(files);
        setModelObject((prev) => {
          disposeObjectTree(prev);
          return loaded.object;
        });
        setModelInfo(loaded.info);
        setActiveSampleId(null);
        setModelTransform(DEFAULT_MODEL_TRANSFORM);
        setGizmoMode('orbit');

        const nextSnap: EditorSnapshot = {
          ...stateSnapRef.current,
          modelTransform: DEFAULT_MODEL_TRANSFORM,
          cameraState: null,
        };
        stateSnapRef.current = nextSnap;
        history.reset(`Imported ${loaded.info.name}`, nextSnap);

        setViewRevision((r) => r + 1);
        showToast(
          'success',
          `Imported "${loaded.info.name}" (${loaded.info.triangleCount.toLocaleString()} triangles)`
        );
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Failed to import 3D model.';
        showToast('error', msg);
      }
    },
    [showToast, history]
  );

  const handleUpdateOptions = useCallback(
    (patch: Partial<SvgExportOptions>) => {
      const nextOptions = { ...stateSnapRef.current.exportOptions, ...patch };
      const snap = buildCurrentSnapshot({ exportOptions: nextOptions });
      stateSnapRef.current = snap;
      setExportOptions(nextOptions);

      const meta = describeOptionPatch(patch);
      history.record(meta.label, meta.category, snap, meta.coalesceKey);
    },
    [buildCurrentSnapshot, history]
  );

  const handleChangeTransform = useCallback(
    (next: ModelTransform) => {
      const prev = stateSnapRef.current.modelTransform;
      const snap = buildCurrentSnapshot({ modelTransform: next });
      stateSnapRef.current = snap;
      setModelTransform(next);
      setViewRevision((r) => r + 1);

      const meta = describeTransformDelta(prev, next);
      history.record(meta.label, 'transform', snap, meta.coalesceKey);
    },
    [buildCurrentSnapshot, history]
  );

  const handleChangeProportionalScale = useCallback(
    (nextProportional: boolean) => {
      const snap = buildCurrentSnapshot({ proportionalScale: nextProportional });
      stateSnapRef.current = snap;
      setProportionalScale(nextProportional);
      history.record(
        nextProportional
          ? 'Lock proportional resize'
          : 'Unlock per-axis resize',
        'transform',
        snap
      );
    },
    [buildCurrentSnapshot, history]
  );

  const handleProjectionChange = useCallback(
    (nextProj: CameraProjection) => {
      const snap = buildCurrentSnapshot({ projection: nextProj });
      stateSnapRef.current = snap;
      setProjection(nextProj);
      history.record(
        `Camera → ${nextProj === 'orthographic' ? 'Orthographic' : 'Perspective'}`,
        'camera',
        snap
      );
    },
    [buildCurrentSnapshot, history]
  );

  const handleDisplayStyleChange = useCallback(
    (nextStyle: ViewportDisplayStyle) => {
      const snap = buildCurrentSnapshot({ displayStyle: nextStyle });
      stateSnapRef.current = snap;
      setDisplayStyle(nextStyle);
      history.record(`Display → ${nextStyle}`, 'style', snap);
    },
    [buildCurrentSnapshot, history]
  );

  const handleCameraAction = useCallback(
    (label: string, cameraState: CameraState, coalesceKey?: string) => {
      const snap: EditorSnapshot = {
        ...stateSnapRef.current,
        cameraState,
      };
      stateSnapRef.current = snap;
      history.record(label, 'camera', snap, coalesceKey);
    },
    [history]
  );

  const handleInitialCameraReady = useCallback(
    (cameraState: CameraState) => {
      stateSnapRef.current = {
        ...stateSnapRef.current,
        cameraState,
      };
      history.patchCurrentCamera(cameraState);
    },
    [history]
  );

  const getExportFileName = useCallback(() => {
    const safeName = (modelInfo?.name || 'model')
      .toLowerCase()
      .replace(/[^a-z0-9-_]+/g, '-')
      .replace(/^-|-$/g, '');
    return `${safeName || 'model'}-${exportOptions.mode}.svg`;
  }, [modelInfo, exportOptions.mode]);

  // Always keep liveSvgResult up-to-date for both the Live SVG Split Pane and the
  // Line & Edge Styling actual-object thumbnail preview!
  useEffect(() => {
    if (!modelObject) return;

    const seq = ++liveSeqRef.current;
    setIsUpdatingLive(true);

    const timer = window.setTimeout(async () => {
      if (!viewportRef.current || seq !== liveSeqRef.current) return;
      try {
        const useFast =
          !showLiveSplit ||
          (modelInfo !== null &&
            modelInfo.triangleCount > 12000 &&
            exportOptions.quality === 'high');
        const liveOpts: SvgExportOptions = useFast
          ? { ...exportOptions, quality: 'fast' }
          : exportOptions;

        const res = await viewportRef.current.exportCurrentView(liveOpts);
        if (seq === liveSeqRef.current) {
          setLiveSvgResult(res);
          setIsUpdatingLive(false);
        }
      } catch {
        if (seq === liveSeqRef.current) {
          setIsUpdatingLive(false);
        }
      }
    }, 140);

    return () => {
      window.clearTimeout(timer);
    };
  }, [showLiveSplit, modelObject, modelInfo, exportOptions, viewRevision]);

  const runCapture = useCallback(
    async (downloadImmediately: boolean) => {
      if (!viewportRef.current || isExporting) return;

      setIsExporting(true);
      setExportProgress({ stage: 'Capturing 3D view', percent: 2 });

      try {
        const result = await viewportRef.current.exportCurrentView(
          exportOptions,
          (progress) => setExportProgress(progress)
        );

        const fileName = getExportFileName();
        if (downloadImmediately) {
          triggerSvgDownload(result.svg, fileName);
          showToast(
            'success',
            `Exported ${fileName} (${(result.stats.byteSize / 1024).toFixed(1)} KB in ${result.stats.durationMs} ms)`
          );
        } else {
          setPreviewResult(result);
        }
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Failed to export SVG.';
        showToast('error', msg);
      } finally {
        setIsExporting(false);
        setExportProgress(null);
      }
    },
    [exportOptions, getExportFileName, isExporting, showToast]
  );

  const handleCameraPreset = useCallback((preset: CameraPreset) => {
    viewportRef.current?.setCameraPreset(preset);
  }, []);

  const handleViewportSizeChange = useCallback((width: number, height: number) => {
    setViewportDims({ width, height });
    setViewRevision((r) => r + 1);
  }, []);

  return (
    <div className="app-shell">
      <TopBar
        modelInfo={modelInfo}
        isExporting={isExporting}
        exportProgress={exportProgress}
        showLiveSplit={showLiveSplit}
        onToggleLiveSplit={() => setShowLiveSplit((s) => !s)}
        canUndo={history.canUndo}
        canRedo={history.canRedo}
        undoLabel={history.undoLabel}
        redoLabel={history.redoLabel}
        historyCount={history.entries.length}
        historyOpen={historyOpen}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onToggleHistory={() => setHistoryOpen((o) => !o)}
        onImportFiles={handleImportFiles}
        onPreviewSvg={() => runCapture(false)}
        onExportSvg={() => runCapture(true)}
      />

      {historyOpen && (
        <HistoryPopover
          entries={history.entries}
          currentIndex={history.index}
          canUndo={history.canUndo}
          canRedo={history.canRedo}
          onUndo={handleUndo}
          onRedo={handleRedo}
          onJumpTo={handleJumpHistory}
          onClose={() => setHistoryOpen(false)}
        />
      )}

      <main className="workspace-main">
        <div className={`canvas-stage-area ${showLiveSplit ? 'split-mode' : ''}`}>
          <Viewport3D
            ref={viewportRef}
            modelObject={modelObject}
            modelTransform={modelTransform}
            onChangeModelTransform={handleChangeTransform}
            proportionalScale={proportionalScale}
            gizmoMode={gizmoMode}
            onChangeGizmoMode={setGizmoMode}
            projection={projection}
            displayStyle={displayStyle}
            showGrid={showGrid}
            onToggleGrid={() => setShowGrid((g) => !g)}
            showFrameGuide={showFrameGuide}
            onToggleFrameGuide={() => setShowFrameGuide((f) => !f)}
            showLiveCreaseOverlay={showLiveCreaseOverlay}
            onToggleLiveCreaseOverlay={() => setShowLiveCreaseOverlay((v) => !v)}
            exportOptions={exportOptions}
            footprint={footprint}
            onFootprintChange={setFootprint}
            onViewportSizeChange={handleViewportSizeChange}
            onViewChanged={bumpViewRevision}
            onCameraAction={handleCameraAction}
            onInitialCameraReady={handleInitialCameraReady}
            onFilesDropped={handleImportFiles}
            onProjectionChange={handleProjectionChange}
          />

          {showLiveSplit && (
            <LiveSvgPane
              result={liveSvgResult}
              isUpdating={isUpdatingLive}
              options={exportOptions}
              viewportWidth={viewportDims.width}
              viewportHeight={viewportDims.height}
              footprint={footprint}
              onRefresh={bumpViewRevision}
              onExpandModal={() => {
                if (liveSvgResult) setPreviewResult(liveSvgResult);
                else runCapture(false);
              }}
              onDownload={() => {
                if (liveSvgResult) {
                  triggerSvgDownload(liveSvgResult.svg, getExportFileName());
                  showToast('success', `Downloaded ${getExportFileName()}`);
                } else {
                  runCapture(true);
                }
              }}
              onClose={() => setShowLiveSplit(false)}
            />
          )}
        </div>

        <ControlPanel
          options={exportOptions}
          onChangeOptions={handleUpdateOptions}
          modelInfo={modelInfo}
          activeSampleId={activeSampleId}
          onSelectSample={loadSampleModel}
          onCameraPreset={handleCameraPreset}
          modelTransform={modelTransform}
          onChangeTransform={handleChangeTransform}
          proportionalScale={proportionalScale}
          onChangeProportionalScale={handleChangeProportionalScale}
          gizmoMode={gizmoMode}
          onChangeGizmoMode={setGizmoMode}
          displayStyle={displayStyle}
          onChangeDisplayStyle={handleDisplayStyleChange}
          liveSvgResult={liveSvgResult}
          isUpdatingLive={isUpdatingLive}
          onOpenPreviewModal={() => {
            if (liveSvgResult) setPreviewResult(liveSvgResult);
            else runCapture(false);
          }}
        />
      </main>

      {previewResult && (
        <SvgPreviewModal
          result={previewResult}
          fileName={getExportFileName()}
          transparentBackground={exportOptions.transparentBackground}
          resolutionPreset={exportOptions.resolutionPreset}
          footprint={footprint}
          onClose={() => setPreviewResult(null)}
          onDownload={() => {
            triggerSvgDownload(previewResult.svg, getExportFileName());
            showToast('success', `Downloaded ${getExportFileName()}`);
          }}
        />
      )}

      {toast && (
        <div className={`toast-banner toast-${toast.type}`} role="status">
          {toast.type === 'success' ? (
            <CheckCircle2 size={16} />
          ) : (
            <AlertCircle size={16} />
          )}
          <span>{toast.message}</span>
          <button
            type="button"
            className="toast-close"
            onClick={() => setToast(null)}
            aria-label="Dismiss notification"
          >
            <X size={14} />
          </button>
        </div>
      )}
    </div>
  );
};

export default App;

import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { AlertCircle, CheckCircle2, X } from 'lucide-react';
import {
  CameraPreset,
  CameraProjection,
  DEFAULT_EXPORT_OPTIONS,
  DEFAULT_MODEL_TRANSFORM,
  ExportProgress,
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

  const showToast = useCallback((type: 'success' | 'error', message: string) => {
    setToast({ type, message });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 4200);
    return () => clearTimeout(timer);
  }, [toast]);

  const bumpViewRevision = useCallback(() => {
    setViewRevision((r) => r + 1);
  }, []);

  const loadSampleModel = useCallback((sampleId: string) => {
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
    setViewRevision((r) => r + 1);
  }, []);

  useEffect(() => {
    loadSampleModel('bracket');
  }, [loadSampleModel]);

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
    [showToast]
  );

  const handleUpdateOptions = useCallback((patch: Partial<SvgExportOptions>) => {
    setExportOptions((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleChangeTransform = useCallback((next: ModelTransform) => {
    setModelTransform(next);
    setViewRevision((r) => r + 1);
  }, []);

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
        // Use fast precision when only updating the small sidebar thumbnail or on heavy meshes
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
        onImportFiles={handleImportFiles}
        onPreviewSvg={() => runCapture(false)}
        onExportSvg={() => runCapture(true)}
      />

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
            onFilesDropped={handleImportFiles}
            onProjectionChange={setProjection}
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
          onChangeProportionalScale={setProportionalScale}
          gizmoMode={gizmoMode}
          onChangeGizmoMode={setGizmoMode}
          displayStyle={displayStyle}
          onChangeDisplayStyle={setDisplayStyle}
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

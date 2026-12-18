import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { AlertCircle, CheckCircle2, X } from 'lucide-react';
import {
  CameraPreset,
  CameraProjection,
  DEFAULT_EXPORT_OPTIONS,
  ExportProgress,
  ModelInfo,
  ModelRotation,
  SvgExportOptions,
  SvgExportResult,
  ViewportDisplayStyle,
} from './types/svg';
import { loadModelFromFiles, normalizeModelObject } from './engine/modelLoader';
import { SAMPLE_MODELS } from './engine/sampleModels';
import { TopBar } from './components/TopBar';
import { ControlPanel } from './components/ControlPanel';
import { Viewport3D, Viewport3DHandle } from './components/Viewport3D';
import { SvgPreviewModal } from './components/SvgPreviewModal';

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
  const [modelRotation, setModelRotation] = useState<ModelRotation>({
    x: 0,
    y: 0,
    z: 0,
  });

  const [projection, setProjection] = useState<CameraProjection>('perspective');
  const [displayStyle, setDisplayStyle] = useState<ViewportDisplayStyle>('shaded');
  const [showGrid, setShowGrid] = useState(true);

  const [exportOptions, setExportOptions] = useState<SvgExportOptions>(
    DEFAULT_EXPORT_OPTIONS
  );
  const [isExporting, setIsExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState<ExportProgress | null>(null);
  const [previewResult, setPreviewResult] = useState<SvgExportResult | null>(null);
  const [toast, setToast] = useState<ToastNotice | null>(null);

  const showToast = useCallback((type: 'success' | 'error', message: string) => {
    setToast({ type, message });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 4200);
    return () => clearTimeout(timer);
  }, [toast]);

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
    setModelRotation({ x: 0, y: 0, z: 0 });
  }, []);

  // Load initial sample model so user can immediately rotate & test SVG export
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
        setModelRotation({ x: 0, y: 0, z: 0 });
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

  const getExportFileName = useCallback(() => {
    const safeName = (modelInfo?.name || 'model')
      .toLowerCase()
      .replace(/[^a-z0-9-_]+/g, '-')
      .replace(/^-|-$/g, '');
    return `${safeName || 'model'}-${exportOptions.mode}.svg`;
  }, [modelInfo, exportOptions.mode]);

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

  return (
    <div className="app-shell">
      <TopBar
        modelInfo={modelInfo}
        isExporting={isExporting}
        exportProgress={exportProgress}
        onImportFiles={handleImportFiles}
        onPreviewSvg={() => runCapture(false)}
        onExportSvg={() => runCapture(true)}
      />

      <main className="workspace-main">
        <Viewport3D
          ref={viewportRef}
          modelObject={modelObject}
          modelRotation={modelRotation}
          projection={projection}
          displayStyle={displayStyle}
          showGrid={showGrid}
          onToggleGrid={() => setShowGrid((g) => !g)}
          onFilesDropped={handleImportFiles}
          onProjectionChange={setProjection}
          onCameraPreset={handleCameraPreset}
        />

        <ControlPanel
          options={exportOptions}
          onChangeOptions={handleUpdateOptions}
          modelInfo={modelInfo}
          activeSampleId={activeSampleId}
          onSelectSample={loadSampleModel}
          onCameraPreset={handleCameraPreset}
          modelRotation={modelRotation}
          onChangeRotation={setModelRotation}
          displayStyle={displayStyle}
          onChangeDisplayStyle={setDisplayStyle}
        />
      </main>

      {previewResult && (
        <SvgPreviewModal
          result={previewResult}
          fileName={getExportFileName()}
          transparentBackground={exportOptions.transparentBackground}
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

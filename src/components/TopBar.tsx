import React, { useRef } from 'react';
import {
  Box,
  Columns2,
  Download,
  Eye,
  FolderOpen,
  Loader2,
  Sparkles,
} from 'lucide-react';
import {
  ExportProgress,
  ModelInfo,
  SUPPORTED_ACCEPT_ATTR,
} from '../types/svg';

interface TopBarProps {
  modelInfo: ModelInfo | null;
  isExporting: boolean;
  exportProgress: ExportProgress | null;
  showLiveSplit: boolean;
  onToggleLiveSplit: () => void;
  onImportFiles: (files: FileList) => void;
  onPreviewSvg: () => void;
  onExportSvg: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  modelInfo,
  isExporting,
  exportProgress,
  showLiveSplit,
  onToggleLiveSplit,
  onImportFiles,
  onPreviewSvg,
  onExportSvg,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      onImportFiles(e.target.files);
      e.target.value = '';
    }
  };

  return (
    <header className="topbar">
      <div className="topbar-left">
        <div className="brand">
          <div className="brand-icon">
            <Box size={18} strokeWidth={2.2} />
          </div>
          <div className="brand-text">
            <h1>3D to SVG Studio</h1>
            <span>Vector View Exporter</span>
          </div>
        </div>

        {modelInfo && (
          <div className="model-pill" title="Currently loaded 3D model">
            <span className="format-badge">{modelInfo.format}</span>
            <span className="model-name">{modelInfo.name}</span>
            <span className="model-meta">
              {modelInfo.triangleCount.toLocaleString()} tris
            </span>
          </div>
        )}
      </div>

      <div className="topbar-actions">
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept={SUPPORTED_ACCEPT_ATTR}
          onChange={handleFileChange}
          style={{ display: 'none' }}
        />

        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => fileInputRef.current?.click()}
          disabled={isExporting}
        >
          <FolderOpen size={16} />
          <span>Import 3D</span>
        </button>

        <button
          type="button"
          className={`btn ${showLiveSplit ? 'btn-active-toggle' : 'btn-secondary'}`}
          onClick={onToggleLiveSplit}
          disabled={!modelInfo}
          title="Show live side-by-side SVG output that updates automatically as you adjust settings or move the model"
        >
          <Columns2 size={16} />
          <span>Live SVG</span>
        </button>

        <button
          type="button"
          className="btn btn-secondary"
          onClick={onPreviewSvg}
          disabled={!modelInfo || isExporting}
          title="Open fullscreen zoomable SVG preview"
        >
          {isExporting ? (
            <Loader2 size={16} className="spin" />
          ) : (
            <Eye size={16} />
          )}
          <span>Preview</span>
        </button>

        <button
          type="button"
          className="btn btn-primary"
          onClick={onExportSvg}
          disabled={!modelInfo || isExporting}
          title="Capture the exact current 3D view and download as an SVG file"
        >
          {isExporting ? (
            <>
              <Loader2 size={16} className="spin" />
              <span>
                {exportProgress ? `${exportProgress.percent}%` : 'Exporting…'}
              </span>
            </>
          ) : (
            <>
              <Download size={16} />
              <span>Export SVG</span>
            </>
          )}
        </button>
      </div>

      {isExporting && exportProgress && (
        <div className="export-progress-strip">
          <div
            className="export-progress-fill"
            style={{ width: `${exportProgress.percent}%` }}
          />
          <span className="export-progress-label">
            <Sparkles size={12} />
            {exportProgress.stage} ({exportProgress.percent}%)
          </span>
        </div>
      )}
    </header>
  );
};

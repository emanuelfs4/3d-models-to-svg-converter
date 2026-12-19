import React, { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Maximize2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  ModelFootprint,
  SvgExportResult,
  SvgResolutionPreset,
} from '../types/svg';
import { resolveOutputDimensions } from '../engine/svgGenerator';

interface SvgPreviewModalProps {
  result: SvgExportResult;
  fileName: string;
  transparentBackground: boolean;
  resolutionPreset: SvgResolutionPreset;
  footprint: ModelFootprint | null;
  onClose: () => void;
  onDownload: () => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const SvgPreviewModal: React.FC<SvgPreviewModalProps> = ({
  result,
  fileName,
  transparentBackground,
  resolutionPreset,
  footprint,
  onClose,
  onDownload,
}) => {
  const [zoom, setZoom] = useState(1);
  const [copied, setCopied] = useState(false);

  const dims = useMemo(
    () => resolveOutputDimensions(resolutionPreset, result.width, result.height),
    [resolutionPreset, result.width, result.height]
  );

  const svgDataUrl = useMemo(() => {
    const encoded = encodeURIComponent(result.svg);
    return `data:image/svg+xml;charset=utf-8,${encoded}`;
  }, [result.svg]);

  const topTicks = useMemo(
    () => Array.from({ length: 5 }, (_, i) => Math.round((dims.physicalWidth / 4) * i)),
    [dims.physicalWidth]
  );

  const leftTicks = useMemo(
    () => Array.from({ length: 5 }, (_, i) => Math.round((dims.physicalHeight / 4) * i)),
    [dims.physicalHeight]
  );

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(result.svg);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback ignored
    }
  };

  const totalPaths =
    result.stats.silhouettePaths +
    result.stats.creasePaths +
    result.stats.hiddenPaths;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-dialog"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="SVG Export Preview"
      >
        <div className="modal-header">
          <div className="modal-title-group">
            <h3>SVG Vector Preview</h3>
            <span className="modal-filename">{fileName}</span>
          </div>

          <div className="modal-header-actions">
            <div className="preview-zoom-controls">
              <button
                type="button"
                onClick={() =>
                  setZoom((z) => Math.max(0.25, Number((z - 0.25).toFixed(2))))
                }
                title="Zoom Out"
              >
                <ZoomOut size={15} />
              </button>
              <span className="zoom-readout">{Math.round(zoom * 100)}%</span>
              <button
                type="button"
                onClick={() =>
                  setZoom((z) => Math.min(4, Number((z + 0.25).toFixed(2))))
                }
                title="Zoom In"
              >
                <ZoomIn size={15} />
              </button>
              <button
                type="button"
                onClick={() => setZoom(1)}
                title="Reset Zoom"
              >
                <Maximize2 size={14} />
              </button>
            </div>

            <button
              type="button"
              className="btn btn-secondary"
              onClick={handleCopy}
            >
              {copied ? <Check size={15} /> : <Copy size={15} />}
              <span>{copied ? 'Copied SVG' : 'Copy SVG'}</span>
            </button>

            <button
              type="button"
              className="btn btn-primary"
              onClick={onDownload}
            >
              <Download size={15} />
              <span>Download .svg</span>
            </button>

            <button
              type="button"
              className="icon-close-btn"
              onClick={onClose}
              aria-label="Close preview"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        <div
          className={`modal-canvas-stage ${
            transparentBackground ? 'checkerboard' : ''
          }`}
        >
          <div
            className="svg-preview-frame"
            style={{
              transform: `scale(${zoom})`,
              transformOrigin: 'center center',
            }}
          >
            <div className="modal-ruled-artboard">
              <div className="live-ruler-top">
                {topTicks.map((t, idx) => (
                  <span key={idx} className="live-ruler-label">
                    {t}
                    {idx === topTicks.length - 1 ? ` ${dims.unit}` : ''}
                  </span>
                ))}
              </div>
              <div className="live-artboard-row">
                <div className="live-ruler-left">
                  {leftTicks.map((t, idx) => (
                    <span key={idx} className="live-ruler-label">
                      {t}
                    </span>
                  ))}
                </div>
                <img
                  src={svgDataUrl}
                  alt="Generated SVG Preview"
                  className="svg-preview-image"
                />
              </div>
            </div>
          </div>
        </div>

        <div className="modal-footer">
          <div className="preview-stats-bar">
            <span>
              Page:{' '}
              <strong>
                {dims.physicalWidth} × {dims.physicalHeight} {dims.unit}
              </strong>
            </span>
            {footprint && footprint.widthRatio > 0 && (
              <span>
                Model size:{' '}
                <strong>
                  {Math.round(footprint.modelSpanW)} ×{' '}
                  {Math.round(footprint.modelSpanH)} {footprint.unit}
                </strong>{' '}
                ({Math.round(footprint.widthRatio * 100)}% ×{' '}
                {Math.round(footprint.heightRatio * 100)}%)
              </span>
            )}
            {totalPaths > 0 && (
              <span>
                <strong>{totalPaths.toLocaleString()}</strong> paths (
                {result.stats.silhouettePaths} silhouettes,{' '}
                {result.stats.creasePaths} creases
                {result.stats.hiddenPaths > 0
                  ? `, ${result.stats.hiddenPaths} hidden`
                  : ''}
                )
              </span>
            )}
            {result.stats.polygonCount > 0 && (
              <span>
                <strong>{result.stats.polygonCount.toLocaleString()}</strong>{' '}
                polygons
              </span>
            )}
            <span>
              <strong>{formatBytes(result.stats.byteSize)}</strong>
            </span>
            <span>
              <strong>{result.stats.durationMs} ms</strong>
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};

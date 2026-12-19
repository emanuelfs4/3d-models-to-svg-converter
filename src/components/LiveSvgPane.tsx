import React, { useMemo } from 'react';
import {
  Download,
  Loader2,
  Maximize2,
  RefreshCw,
  Ruler,
  X,
} from 'lucide-react';
import {
  ModelFootprint,
  SvgExportOptions,
  SvgExportResult,
} from '../types/svg';
import { resolveOutputDimensions } from '../engine/svgGenerator';

interface LiveSvgPaneProps {
  result: SvgExportResult | null;
  isUpdating: boolean;
  options: SvgExportOptions;
  viewportWidth: number;
  viewportHeight: number;
  footprint: ModelFootprint | null;
  onRefresh: () => void;
  onExpandModal: () => void;
  onDownload: () => void;
  onClose: () => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

export const LiveSvgPane: React.FC<LiveSvgPaneProps> = ({
  result,
  isUpdating,
  options,
  viewportWidth,
  viewportHeight,
  footprint,
  onRefresh,
  onExpandModal,
  onDownload,
  onClose,
}) => {
  const dims = useMemo(
    () =>
      resolveOutputDimensions(
        options.resolutionPreset,
        viewportWidth,
        viewportHeight
      ),
    [options.resolutionPreset, viewportWidth, viewportHeight]
  );

  const svgDataUrl = useMemo(() => {
    if (!result) return null;
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(result.svg)}`;
  }, [result]);

  const topTicks = useMemo(() => {
    const count = 4;
    return Array.from({ length: count + 1 }, (_, i) =>
      Math.round((dims.physicalWidth / count) * i)
    );
  }, [dims.physicalWidth]);

  const leftTicks = useMemo(() => {
    const count = 4;
    return Array.from({ length: count + 1 }, (_, i) =>
      Math.round((dims.physicalHeight / count) * i)
    );
  }, [dims.physicalHeight]);

  return (
    <section className="live-svg-pane" aria-label="Live SVG Output Preview">
      <div className="live-svg-header">
        <div className="live-svg-title">
          <span className={`live-dot ${isUpdating ? 'updating' : ''}`} />
          <strong>Live SVG Preview</strong>
          <span className="live-mode-tag">{options.mode}</span>
        </div>

        <div className="live-svg-actions">
          <button
            type="button"
            onClick={onRefresh}
            title="Force Refresh SVG Preview"
            aria-label="Refresh SVG Preview"
          >
            <RefreshCw size={13} className={isUpdating ? 'spin' : ''} />
          </button>
          <button
            type="button"
            onClick={onExpandModal}
            disabled={!result}
            title="Open Fullscreen SVG Preview"
            aria-label="Expand Preview"
          >
            <Maximize2 size={13} />
          </button>
          <button
            type="button"
            onClick={onDownload}
            disabled={!result}
            title="Download Current SVG"
            aria-label="Download SVG"
          >
            <Download size={13} />
          </button>
          <button
            type="button"
            onClick={onClose}
            title="Hide Live Preview Pane"
            aria-label="Close Live Preview"
          >
            <X size={14} />
          </button>
        </div>
      </div>

      <div className="live-svg-stage">
        {svgDataUrl ? (
          <div className="live-artboard-wrapper">
            {/* Horizontal top ruler */}
            <div className="live-ruler-top">
              {topTicks.map((t, idx) => (
                <span key={idx} className="live-ruler-label">
                  {t}
                  {idx === topTicks.length - 1 ? ` ${dims.unit}` : ''}
                </span>
              ))}
            </div>

            <div className="live-artboard-row">
              {/* Vertical left ruler */}
              <div className="live-ruler-left">
                {leftTicks.map((t, idx) => (
                  <span key={idx} className="live-ruler-label">
                    {t}
                  </span>
                ))}
              </div>

              {/* Scaled SVG Artboard */}
              <div
                className={`live-artboard-paper ${
                  options.transparentBackground ? 'checkerboard' : ''
                }`}
                style={{
                  aspectRatio: `${dims.width} / ${dims.height}`,
                }}
              >
                <img
                  src={svgDataUrl}
                  alt="Live SVG Vector Output"
                  className="live-svg-img"
                />
                {isUpdating && (
                  <div className="live-updating-chip">
                    <Loader2 size={12} className="spin" />
                    <span>Updating…</span>
                  </div>
                )}
              </div>
            </div>
          </div>
        ) : (
          <div className="live-svg-placeholder">
            <Loader2 size={18} className="spin" />
            <span>Generating live SVG…</span>
          </div>
        )}
      </div>

      <div className="live-svg-footer">
        <div className="live-size-summary">
          <Ruler size={12} />
          <span>
            Page:{' '}
            <strong>
              {dims.physicalWidth} × {dims.physicalHeight} {dims.unit}
            </strong>
          </span>
          {footprint && footprint.widthRatio > 0 && (
            <span>
              · Model:{' '}
              <strong>
                {Math.round(footprint.modelSpanW)} ×{' '}
                {Math.round(footprint.modelSpanH)} {footprint.unit}
              </strong>
            </span>
          )}
        </div>
        {result && (
          <div className="live-perf-summary">
            <span>{formatBytes(result.stats.byteSize)}</span>
            <span>·</span>
            <span>{result.stats.durationMs} ms</span>
          </div>
        )}
      </div>
    </section>
  );
};

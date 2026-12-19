import React from 'react';
import { ModelFootprint, SvgResolutionPreset } from '../types/svg';
import { computeExportFrameRect } from '../engine/svgGenerator';

interface ExportFrameOverlayProps {
  viewportWidth: number;
  viewportHeight: number;
  resolutionPreset: SvgResolutionPreset;
  showFrameGuide: boolean;
  footprint: ModelFootprint | null;
}

function buildRulerTicks(physicalLen: number, unit: 'px' | 'mm'): number[] {
  const targetStep =
    unit === 'mm'
      ? physicalLen > 240
        ? 50
        : 25
      : physicalLen > 1400
      ? 300
      : physicalLen > 800
      ? 200
      : 100;

  const ticks: number[] = [];
  for (let v = 0; v <= physicalLen; v += targetStep) {
    ticks.push(v);
  }
  return ticks;
}

export const ExportFrameOverlay: React.FC<ExportFrameOverlayProps> = ({
  viewportWidth,
  viewportHeight,
  resolutionPreset,
  showFrameGuide,
  footprint,
}) => {
  if (!showFrameGuide || viewportWidth < 120 || viewportHeight < 120) return null;

  const frame = computeExportFrameRect(
    viewportWidth,
    viewportHeight,
    resolutionPreset
  );
  const { dims } = frame;
  const hTicks = buildRulerTicks(dims.physicalWidth, dims.unit);
  const vTicks = buildRulerTicks(dims.physicalHeight, dims.unit);

  return (
    <div className="export-frame-overlay" aria-hidden="true">
      {/* Subtle letterbox masks outside the export area */}
      {frame.isCropped && (
        <>
          {frame.top > 0 && (
            <div
              className="frame-mask"
              style={{ left: 0, top: 0, width: '100%', height: frame.top }}
            />
          )}
          {frame.top > 0 && (
            <div
              className="frame-mask"
              style={{
                left: 0,
                top: frame.top + frame.height,
                width: '100%',
                height: Math.max(0, viewportHeight - frame.top - frame.height),
              }}
            />
          )}
          {frame.left > 0 && (
            <div
              className="frame-mask"
              style={{
                left: 0,
                top: frame.top,
                width: frame.left,
                height: frame.height,
              }}
            />
          )}
          {frame.left > 0 && (
            <div
              className="frame-mask"
              style={{
                left: frame.left + frame.width,
                top: frame.top,
                width: Math.max(0, viewportWidth - frame.left - frame.width),
                height: frame.height,
              }}
            />
          )}
        </>
      )}

      {/* Active export artboard frame */}
      <div
        className={`export-frame-box ${frame.isCropped ? 'cropped' : ''}`}
        style={{
          left: frame.left,
          top: frame.top,
          width: frame.width,
          height: frame.height,
        }}
      >
        {/* Top ruler ticks */}
        <div className="frame-ruler-top">
          {hTicks.map((val) => {
            const pct = (val / dims.physicalWidth) * 100;
            return (
              <div
                key={val}
                className="ruler-tick-h"
                style={{ left: `${pct}%` }}
              >
                <span className="ruler-mark" />
                {val > 0 && val < dims.physicalWidth * 0.94 && (
                  <span className="ruler-num">{val}</span>
                )}
              </div>
            );
          })}
        </div>

        {/* Left ruler ticks */}
        <div className="frame-ruler-left">
          {vTicks.map((val) => {
            const pct = (val / dims.physicalHeight) * 100;
            return (
              <div
                key={val}
                className="ruler-tick-v"
                style={{ top: `${pct}%` }}
              >
                <span className="ruler-mark" />
                {val > 0 && val < dims.physicalHeight * 0.94 && (
                  <span className="ruler-num">{val}</span>
                )}
              </div>
            );
          })}
        </div>

        {/* Bottom-right live size & footprint readout */}
        <div className="frame-size-badge">
          <span className="frame-artboard-size">
            Canvas: {dims.physicalWidth} × {dims.physicalHeight} {dims.unit}
          </span>
          {footprint && footprint.widthRatio > 0 && (
            <>
              <span className="badge-sep">•</span>
              <span className="frame-model-size">
                Model: {Math.round(footprint.modelSpanW)} ×{' '}
                {Math.round(footprint.modelSpanH)} {footprint.unit} (
                {Math.round(footprint.widthRatio * 100)}% ×{' '}
                {Math.round(footprint.heightRatio * 100)}%)
              </span>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

import React, { useEffect, useMemo, useState } from 'react';
import {
  Camera,
  Cuboid,
  Layers,
  Loader2,
  Maximize2,
  Move,
  Orbit,
  PenTool,
  RotateCcw,
  RotateCw,
  Scaling,
  Sliders,
} from 'lucide-react';
import {
  CameraPreset,
  DEFAULT_MODEL_TRANSFORM,
  HlrQuality,
  ModelInfo,
  ModelTransform,
  SvgExportMode,
  SvgExportOptions,
  SvgExportResult,
  SvgResolutionPreset,
  TransformGizmoMode,
  ViewportDisplayStyle,
} from '../types/svg';
import { SAMPLE_MODELS } from '../engine/sampleModels';

interface ControlPanelProps {
  options: SvgExportOptions;
  onChangeOptions: (patch: Partial<SvgExportOptions>) => void;
  modelInfo: ModelInfo | null;
  activeSampleId: string | null;
  onSelectSample: (sampleId: string) => void;
  onCameraPreset: (preset: CameraPreset) => void;
  modelTransform: ModelTransform;
  onChangeTransform: (next: ModelTransform) => void;
  proportionalScale: boolean;
  onChangeProportionalScale: (proportional: boolean) => void;
  gizmoMode: TransformGizmoMode;
  onChangeGizmoMode: (mode: TransformGizmoMode) => void;
  displayStyle: ViewportDisplayStyle;
  onChangeDisplayStyle: (style: ViewportDisplayStyle) => void;
  liveSvgResult: SvgExportResult | null;
  isUpdatingLive: boolean;
  onOpenPreviewModal: () => void;
}

const EXPORT_MODES: Array<{
  id: SvgExportMode;
  label: string;
  desc: string;
}> = [
  {
    id: 'hidden-line',
    label: 'Hidden-Line',
    desc: 'Clean silhouettes & sharp creases with true occlusion culling',
  },
  {
    id: 'shaded-lines',
    label: 'Shaded + Lines',
    desc: 'Flat-shaded vector faces topped with crisp vector outlines',
  },
  {
    id: 'flat-shaded',
    label: 'Flat Shaded',
    desc: 'Colored vector polygons matching viewport lighting',
  },
  {
    id: 'wireframe',
    label: 'Wireframe',
    desc: 'All projected edges (x-ray / blueprint look)',
  },
];

const CAMERA_PRESETS: Array<{ id: CameraPreset; label: string }> = [
  { id: 'isometric', label: 'Iso' },
  { id: 'front', label: 'Front' },
  { id: 'back', label: 'Back' },
  { id: 'left', label: 'Left' },
  { id: 'right', label: 'Right' },
  { id: 'top', label: 'Top' },
  { id: 'bottom', label: 'Bottom' },
];

const MmAxisInput: React.FC<{
  axis: 'x' | 'y' | 'z';
  valueMm: number;
  onCommit: (mm: number) => void;
}> = ({ axis, valueMm, onCommit }) => {
  const formatted = Number(valueMm.toFixed(1)).toString();
  const [draft, setDraft] = useState(formatted);
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) {
      setDraft(Number(valueMm.toFixed(1)).toString());
    }
  }, [valueMm, focused]);

  const commitDraft = () => {
    const parsed = parseFloat(draft);
    if (Number.isFinite(parsed) && parsed > 0) {
      onCommit(parsed);
    } else {
      setDraft(Number(valueMm.toFixed(1)).toString());
    }
  };

  return (
    <label className="mm-dim-field" title={`Edit ${axis.toUpperCase()} size in millimeters`}>
      <span className={`axis-tag axis-${axis}`}>{axis.toUpperCase()}</span>
      <input
        type="number"
        step="0.5"
        min="0.1"
        value={draft}
        onFocus={() => setFocused(true)}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          setFocused(false);
          commitDraft();
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            commitDraft();
            (e.target as HTMLInputElement).blur();
          } else if (e.key === 'Escape') {
            setDraft(Number(valueMm.toFixed(1)).toString());
            (e.target as HTMLInputElement).blur();
          }
        }}
      />
      <span className="mm-unit">mm</span>
    </label>
  );
};

/**
 * Live preview inside Line & Edge Styling showing the ACTUAL loaded 3D object's
 * rendered vector SVG alongside the exact stroke weights & dashed style legend.
 */
const LineStyleObjectPreview: React.FC<{
  options: SvgExportOptions;
  liveSvgResult: SvgExportResult | null;
  isUpdatingLive: boolean;
  onOpenPreviewModal: () => void;
}> = ({ options, liveSvgResult, isUpdatingLive, onOpenPreviewModal }) => {
  const usesHlr = options.mode === 'hidden-line' || options.mode === 'shaded-lines';
  const silWidth = Number(
    (options.strokeWidth * (usesHlr ? options.silhouetteMultiplier : 1)).toFixed(2)
  );
  const hiddenWidth = Math.max(0.4, Number((options.strokeWidth * 0.72).toFixed(2)));
  const showDashed = options.mode === 'hidden-line' && options.showHiddenLines;

  const svgDataUrl = useMemo(() => {
    if (!liveSvgResult) return null;
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(liveSvgResult.svg)}`;
  }, [liveSvgResult]);

  return (
    <div className="style-preview-card">
      <button
        type="button"
        className={`style-object-thumb ${
          options.transparentBackground ? 'checkerboard' : ''
        }`}
        style={{
          backgroundColor: options.transparentBackground
            ? undefined
            : options.backgroundColor,
        }}
        onClick={onOpenPreviewModal}
        title="Live SVG preview of your current 3D object — click to open fullscreen"
      >
        {svgDataUrl ? (
          <img
            src={svgDataUrl}
            alt="Live SVG preview of current 3D object"
            className="style-object-thumb-img"
          />
        ) : (
          <div className="style-thumb-loading">
            <Loader2 size={15} className="spin" />
            <span>Rendering…</span>
          </div>
        )}
        {isUpdatingLive && svgDataUrl && (
          <span className="thumb-updating-badge" aria-label="Updating preview">
            <Loader2 size={11} className="spin" />
          </span>
        )}
        <span className="thumb-expand-hint">
          <Maximize2 size={11} />
        </span>
      </button>

      {/* Compact live stroke weight legend */}
      <div className="style-legend-strip">
        <div className="legend-chip">
          <svg width="24" height="10" viewBox="0 0 24 10">
            <line
              x1="1"
              y1="5"
              x2="23"
              y2="5"
              stroke={options.strokeColor}
              strokeWidth={Math.min(4.5, silWidth)}
              strokeLinecap="round"
            />
          </svg>
          <span>{usesHlr ? `Out ${silWidth}px` : `Edge ${options.strokeWidth}px`}</span>
        </div>

        <div className="legend-chip">
          <svg width="24" height="10" viewBox="0 0 24 10">
            <line
              x1="1"
              y1="5"
              x2="23"
              y2="5"
              stroke={options.strokeColor}
              strokeWidth={Math.min(4, options.strokeWidth)}
              strokeLinecap="round"
            />
          </svg>
          <span>Crease {options.strokeWidth.toFixed(1)}px</span>
        </div>

        {showDashed && (
          <div className="legend-chip">
            <svg width="24" height="10" viewBox="0 0 24 10">
              <line
                x1="1"
                y1="5"
                x2="23"
                y2="5"
                stroke={options.hiddenLineColor}
                strokeWidth={Math.min(3, hiddenWidth)}
                strokeDasharray="4 3"
                strokeLinecap="round"
              />
            </svg>
            <span>Hidden</span>
          </div>
        )}
      </div>
    </div>
  );
};

export const ControlPanel: React.FC<ControlPanelProps> = ({
  options,
  onChangeOptions,
  modelInfo,
  activeSampleId,
  onSelectSample,
  onCameraPreset,
  modelTransform,
  onChangeTransform,
  proportionalScale,
  onChangeProportionalScale,
  gizmoMode,
  onChangeGizmoMode,
  displayStyle,
  onChangeDisplayStyle,
  liveSvgResult,
  isUpdatingLive,
  onOpenPreviewModal,
}) => {
  const usesLines = options.mode !== 'flat-shaded';
  const usesHlr = options.mode === 'hidden-line' || options.mode === 'shaded-lines';

  const rotateAxis90 = (axis: 'x' | 'y' | 'z') => {
    onChangeTransform({
      ...modelTransform,
      rotation: {
        ...modelTransform.rotation,
        [axis]: (modelTransform.rotation[axis] + 90) % 360,
      },
    });
  };

  const { scale } = modelTransform;
  const isUniformScale =
    Math.abs(scale.x - scale.y) < 0.005 && Math.abs(scale.y - scale.z) < 0.005;
  const avgScale = Number(((scale.x + scale.y + scale.z) / 3).toFixed(2));

  const handleProportionalScaleSlider = (nextAvg: number) => {
    if (isUniformScale || avgScale < 1e-4) {
      onChangeTransform({
        ...modelTransform,
        scale: { x: nextAvg, y: nextAvg, z: nextAvg },
      });
    } else {
      const ratio = nextAvg / avgScale;
      onChangeTransform({
        ...modelTransform,
        scale: {
          x: Number(Math.max(0.1, Math.min(4, scale.x * ratio)).toFixed(2)),
          y: Number(Math.max(0.1, Math.min(4, scale.y * ratio)).toFixed(2)),
          z: Number(Math.max(0.1, Math.min(4, scale.z * ratio)).toFixed(2)),
        },
      });
    }
  };

  const handleAxisScaleSlider = (axis: 'x' | 'y' | 'z', value: number) => {
    onChangeTransform({
      ...modelTransform,
      scale: {
        ...modelTransform.scale,
        [axis]: value,
      },
    });
  };

  const baseDims = modelInfo?.dimensions ?? { x: 100, y: 100, z: 100 };
  const currentMm = {
    x: baseDims.x * scale.x,
    y: baseDims.y * scale.y,
    z: baseDims.z * scale.z,
  };

  const handleAxisMmCommit = (axis: 'x' | 'y' | 'z', targetMm: number) => {
    const base = baseDims[axis];
    if (!Number.isFinite(targetMm) || targetMm <= 0 || base <= 1e-6) return;
    const targetAxisScale = Math.max(0.05, Math.min(10, targetMm / base));

    if (proportionalScale) {
      const currentAxisScale = Math.max(scale[axis], 1e-4);
      const ratio = targetAxisScale / currentAxisScale;
      onChangeTransform({
        ...modelTransform,
        scale: {
          x: Number(Math.max(0.05, Math.min(10, scale.x * ratio)).toFixed(3)),
          y: Number(Math.max(0.05, Math.min(10, scale.y * ratio)).toFixed(3)),
          z: Number(Math.max(0.05, Math.min(10, scale.z * ratio)).toFixed(3)),
        },
      });
    } else {
      onChangeTransform({
        ...modelTransform,
        scale: {
          ...modelTransform.scale,
          [axis]: Number(targetAxisScale.toFixed(3)),
        },
      });
    }
  };

  const isTransformModified =
    scale.x !== 1 ||
    scale.y !== 1 ||
    scale.z !== 1 ||
    modelTransform.position.x !== 0 ||
    modelTransform.position.y !== 0 ||
    modelTransform.position.z !== 0 ||
    modelTransform.rotation.x !== 0 ||
    modelTransform.rotation.y !== 0 ||
    modelTransform.rotation.z !== 0;

  return (
    <aside className="sidebar">
      <div className="sidebar-scroll">
        {/* Section 1: SVG Export Mode */}
        <section className="panel-section">
          <div className="section-header">
            <PenTool size={14} />
            <h2>SVG Export Style</h2>
          </div>

          <div className="mode-grid">
            {EXPORT_MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                className={`mode-card ${options.mode === m.id ? 'active' : ''}`}
                onClick={() => onChangeOptions({ mode: m.id })}
                title={m.desc}
              >
                <span className="mode-card-title">{m.label}</span>
              </button>
            ))}
          </div>
          <p className="field-hint">
            {EXPORT_MODES.find((m) => m.id === options.mode)?.desc}
          </p>
        </section>

        {/* Section 2: Vector Line Settings + Live Actual Object Preview */}
        {usesLines && (
          <section className="panel-section">
            <div className="section-header">
              <Sliders size={14} />
              <h2>Line & Edge Styling</h2>
            </div>

            <LineStyleObjectPreview
              options={options}
              liveSvgResult={liveSvgResult}
              isUpdatingLive={isUpdatingLive}
              onOpenPreviewModal={onOpenPreviewModal}
            />

            {(usesHlr || options.wireframeCreasesOnly) && (
              <div className="control-row">
                <div className="control-label">
                  <span>Crease Angle</span>
                  <span className="value-badge">{options.creaseAngle}°</span>
                </div>
                <input
                  type="range"
                  min={5}
                  max={85}
                  step={1}
                  value={options.creaseAngle}
                  onChange={(e) =>
                    onChangeOptions({ creaseAngle: Number(e.target.value) })
                  }
                />
              </div>
            )}

            <div className="control-row">
              <div className="control-label">
                <span>Stroke Width</span>
                <span className="value-badge">{options.strokeWidth.toFixed(2)} px</span>
              </div>
              <input
                type="range"
                min={0.3}
                max={4.0}
                step={0.05}
                value={options.strokeWidth}
                onChange={(e) =>
                  onChangeOptions({ strokeWidth: Number(e.target.value) })
                }
              />
            </div>

            {usesHlr && (
              <div className="control-row">
                <div className="control-label">
                  <span>Silhouette Weight</span>
                  <span className="value-badge">
                    {options.silhouetteMultiplier.toFixed(2)}×
                  </span>
                </div>
                <input
                  type="range"
                  min={1.0}
                  max={3.0}
                  step={0.05}
                  value={options.silhouetteMultiplier}
                  onChange={(e) =>
                    onChangeOptions({
                      silhouetteMultiplier: Number(e.target.value),
                    })
                  }
                />
              </div>
            )}

            <div className="control-inline-row">
              <label className="color-picker-label">
                <span>Stroke Color</span>
                <div className="color-input-wrap">
                  <input
                    type="color"
                    value={options.strokeColor}
                    onChange={(e) =>
                      onChangeOptions({ strokeColor: e.target.value })
                    }
                  />
                  <code>{options.strokeColor}</code>
                </div>
              </label>
            </div>

            {options.mode === 'hidden-line' && (
              <>
                <label className="toggle-row">
                  <span>Show Hidden Lines (Dashed)</span>
                  <input
                    type="checkbox"
                    checked={options.showHiddenLines}
                    onChange={(e) =>
                      onChangeOptions({ showHiddenLines: e.target.checked })
                    }
                  />
                </label>

                {options.showHiddenLines && (
                  <div className="control-inline-row">
                    <label className="color-picker-label">
                      <span>Hidden Color</span>
                      <div className="color-input-wrap">
                        <input
                          type="color"
                          value={options.hiddenLineColor}
                          onChange={(e) =>
                            onChangeOptions({ hiddenLineColor: e.target.value })
                          }
                        />
                        <code>{options.hiddenLineColor}</code>
                      </div>
                    </label>
                  </div>
                )}
              </>
            )}

            {options.mode === 'wireframe' && (
              <label className="toggle-row">
                <span>Sharp Creases & Outlines Only</span>
                <input
                  type="checkbox"
                  checked={options.wireframeCreasesOnly}
                  onChange={(e) =>
                    onChangeOptions({ wireframeCreasesOnly: e.target.checked })
                  }
                />
              </label>
            )}

            {usesHlr && (
              <div className="control-row">
                <div className="control-label">
                  <span>Occlusion Precision</span>
                </div>
                <div className="segmented-control">
                  {(['fast', 'balanced', 'high'] as HlrQuality[]).map((q) => (
                    <button
                      key={q}
                      type="button"
                      className={options.quality === q ? 'active' : ''}
                      onClick={() => onChangeOptions({ quality: q })}
                    >
                      {q.charAt(0).toUpperCase() + q.slice(1)}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <label className="toggle-row">
              <span>Merge & Optimize SVG Paths</span>
              <input
                type="checkbox"
                checked={options.optimizePaths}
                onChange={(e) =>
                  onChangeOptions({ optimizePaths: e.target.checked })
                }
              />
            </label>
          </section>
        )}

        {/* Section 3: Model Move, Resize & Rotate */}
        <section className="panel-section">
          <div className="section-header-row">
            <div className="section-header">
              <Move size={14} />
              <h2>Move, Resize & Rotate</h2>
            </div>
            {isTransformModified && (
              <button
                type="button"
                className="text-reset-btn"
                onClick={() => onChangeTransform(DEFAULT_MODEL_TRANSFORM)}
                title="Reset model position, scale, and rotation"
              >
                <RotateCcw size={11} />
                Reset
              </button>
            )}
          </div>

          <div className="gizmo-pill-row">
            {(
              [
                { id: 'orbit', label: 'Orbit', icon: Orbit },
                { id: 'translate', label: 'Move', icon: Move },
                { id: 'rotate', label: 'Rotate', icon: RotateCw },
                { id: 'scale', label: 'Resize', icon: Scaling },
              ] as const
            ).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                className={`gizmo-pill-btn ${gizmoMode === id ? 'active' : ''}`}
                onClick={() => onChangeGizmoMode(id)}
              >
                <Icon size={12} />
                <span>{label}</span>
              </button>
            ))}
          </div>

          {/* Resize controls: Proportional toggle + editable mm dimensions + Unified or Per-Axis sliders */}
          <label className="toggle-row">
            <span>Proportional Resize (Lock X/Y/Z)</span>
            <input
              type="checkbox"
              checked={proportionalScale}
              onChange={(e) => onChangeProportionalScale(e.target.checked)}
            />
          </label>

          {/* Editable actual dimensions in mm (always visible — Bambu Studio style) */}
          <div className="mm-dims-grid">
            {(['x', 'y', 'z'] as const).map((axis) => (
              <MmAxisInput
                key={axis}
                axis={axis}
                valueMm={currentMm[axis]}
                onCommit={(mm) => handleAxisMmCommit(axis, mm)}
              />
            ))}
          </div>

          {proportionalScale ? (
            <div className="control-row">
              <div className="control-label">
                <span>Model Scale (All Axes)</span>
                <div className="scale-value-group">
                  {!isUniformScale && (
                    <button
                      type="button"
                      className="text-reset-btn"
                      onClick={() =>
                        onChangeTransform({
                          ...modelTransform,
                          scale: { x: avgScale, y: avgScale, z: avgScale },
                        })
                      }
                      title="Make X, Y, and Z equal"
                    >
                      1:1
                    </button>
                  )}
                  <span className="value-badge">
                    {Math.round(avgScale * 100)}%
                  </span>
                </div>
              </div>
              <input
                type="range"
                min={0.25}
                max={2.5}
                step={0.05}
                value={Math.max(0.25, Math.min(2.5, avgScale))}
                onChange={(e) =>
                  handleProportionalScaleSlider(Number(e.target.value))
                }
              />
            </div>
          ) : (
            <div className="control-row">
              <div className="control-label">
                <span>Scale Per Side (X / Y / Z)</span>
                {!isUniformScale && (
                  <button
                    type="button"
                    className="text-reset-btn"
                    onClick={() =>
                      onChangeTransform({
                        ...modelTransform,
                        scale: { x: 1, y: 1, z: 1 },
                      })
                    }
                    title="Reset scale to 100% on all axes"
                  >
                    Reset Scale
                  </button>
                )}
              </div>
              <div className="position-sliders">
                {(['x', 'y', 'z'] as const).map((axis) => (
                  <div key={axis} className="scale-axis-row">
                    <span className={`axis-tag axis-${axis}`}>
                      {axis.toUpperCase()}
                    </span>
                    <input
                      type="range"
                      min={0.1}
                      max={3}
                      step={0.05}
                      value={Math.max(0.1, Math.min(3, scale[axis]))}
                      onChange={(e) =>
                        handleAxisScaleSlider(axis, Number(e.target.value))
                      }
                    />
                    <span className="scale-dual-readout">
                      <strong>{currentMm[axis].toFixed(1)}mm</strong>
                      <small>{Math.round(scale[axis] * 100)}%</small>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Position sliders */}
          <div className="control-row">
            <div className="control-label">
              <span>Position Offset</span>
            </div>
            <div className="position-sliders">
              {(['x', 'y', 'z'] as const).map((axis) => (
                <div key={axis} className="pos-slider-row">
                  <span className={`axis-tag axis-${axis}`}>
                    {axis.toUpperCase()}
                  </span>
                  <input
                    type="range"
                    min={-3}
                    max={3}
                    step={0.05}
                    value={modelTransform.position[axis]}
                    onChange={(e) =>
                      onChangeTransform({
                        ...modelTransform,
                        position: {
                          ...modelTransform.position,
                          [axis]: Number(e.target.value),
                        },
                      })
                    }
                  />
                  <span className="pos-num">
                    {modelTransform.position[axis].toFixed(1)}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="control-row">
            <div className="control-label">
              <span>Rotate 90° Steps</span>
            </div>
            <div className="rotate-btn-row">
              <button
                type="button"
                className="preset-btn"
                onClick={() => rotateAxis90('x')}
                title="Rotate +90° around X axis (handy for Z-up STL/OBJ models)"
              >
                <RotateCw size={12} /> X {modelTransform.rotation.x}°
              </button>
              <button
                type="button"
                className="preset-btn"
                onClick={() => rotateAxis90('y')}
              >
                <RotateCw size={12} /> Y {modelTransform.rotation.y}°
              </button>
              <button
                type="button"
                className="preset-btn"
                onClick={() => rotateAxis90('z')}
              >
                <RotateCw size={12} /> Z {modelTransform.rotation.z}°
              </button>
            </div>
          </div>
        </section>

        {/* Section 4: Output Canvas */}
        <section className="panel-section">
          <div className="section-header">
            <Layers size={14} />
            <h2>SVG Output Canvas</h2>
          </div>

          <div className="control-row">
            <div className="control-label">
              <span>Page / Dimensions</span>
            </div>
            <select
              className="select-input"
              value={options.resolutionPreset}
              onChange={(e) =>
                onChangeOptions({
                  resolutionPreset: e.target.value as SvgResolutionPreset,
                })
              }
            >
              <option value="viewport">Match Viewport (Exact 1:1)</option>
              <option value="1920x1080">1920 × 1080 px (16:9)</option>
              <option value="1080x1080">1080 × 1080 px (Square)</option>
              <option value="a4-landscape">A4 Landscape (297 × 210 mm)</option>
              <option value="a4-portrait">A4 Portrait (210 × 297 mm)</option>
            </select>
          </div>

          <label className="toggle-row">
            <span>Transparent Background</span>
            <input
              type="checkbox"
              checked={options.transparentBackground}
              onChange={(e) =>
                onChangeOptions({ transparentBackground: e.target.checked })
              }
            />
          </label>

          {!options.transparentBackground && (
            <div className="control-inline-row">
              <label className="color-picker-label">
                <span>Background</span>
                <div className="color-input-wrap">
                  <input
                    type="color"
                    value={options.backgroundColor}
                    onChange={(e) =>
                      onChangeOptions({ backgroundColor: e.target.value })
                    }
                  />
                  <code>{options.backgroundColor}</code>
                </div>
              </label>
            </div>
          )}
        </section>

        {/* Section 5: Camera Views & Display */}
        <section className="panel-section">
          <div className="section-header">
            <Camera size={14} />
            <h2>Camera Views</h2>
          </div>

          <div className="preset-grid">
            {CAMERA_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                className="preset-btn"
                onClick={() => onCameraPreset(p.id)}
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className="control-row" style={{ marginTop: '6px' }}>
            <div className="control-label">
              <span>Viewport Display</span>
            </div>
            <div className="segmented-control">
              {(['shaded', 'clay', 'wireframe'] as ViewportDisplayStyle[]).map(
                (style) => (
                  <button
                    key={style}
                    type="button"
                    className={displayStyle === style ? 'active' : ''}
                    onClick={() => onChangeDisplayStyle(style)}
                  >
                    {style.charAt(0).toUpperCase() + style.slice(1)}
                  </button>
                )
              )}
            </div>
          </div>
        </section>

        {/* Section 6: Sample Models & Model Info */}
        <section className="panel-section">
          <div className="section-header">
            <Cuboid size={14} />
            <h2>Sample 3D Models</h2>
          </div>

          <div className="sample-list">
            {SAMPLE_MODELS.map((sample) => (
              <button
                key={sample.id}
                type="button"
                className={`sample-btn ${
                  activeSampleId === sample.id ? 'active' : ''
                }`}
                onClick={() => onSelectSample(sample.id)}
              >
                <span className="sample-title">{sample.label}</span>
                <span className="sample-desc">{sample.description}</span>
              </button>
            ))}
          </div>

          {modelInfo && (
            <div className="model-stats-box">
              <div className="stat-item">
                <span>Meshes</span>
                <strong>{modelInfo.meshCount}</strong>
              </div>
              <div className="stat-item">
                <span>Triangles</span>
                <strong>{modelInfo.triangleCount.toLocaleString()}</strong>
              </div>
              <div className="stat-item">
                <span>Vertices</span>
                <strong>{modelInfo.vertexCount.toLocaleString()}</strong>
              </div>
              <div className="stat-item">
                <span>Size (mm)</span>
                <strong>
                  {currentMm.x.toFixed(1)} × {currentMm.y.toFixed(1)} ×{' '}
                  {currentMm.z.toFixed(1)}
                </strong>
              </div>
            </div>
          )}
        </section>
      </div>
    </aside>
  );
};

import React from 'react';
import {
  Camera,
  Cuboid,
  Layers,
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
  gizmoMode: TransformGizmoMode;
  onChangeGizmoMode: (mode: TransformGizmoMode) => void;
  displayStyle: ViewportDisplayStyle;
  onChangeDisplayStyle: (style: ViewportDisplayStyle) => void;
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

/**
 * Live interactive inline SVG swatch showing exact stroke weights, colors,
 * silhouette multiplier, and dashed hidden-line appearance in real time.
 */
const LineStyleSwatch: React.FC<{ options: SvgExportOptions }> = ({ options }) => {
  const usesHlr = options.mode === 'hidden-line' || options.mode === 'shaded-lines';
  const silWidth = Number(
    (options.strokeWidth * (usesHlr ? options.silhouetteMultiplier : 1)).toFixed(2)
  );
  const hiddenWidth = Math.max(0.4, Number((options.strokeWidth * 0.72).toFixed(2)));
  const showDashed = options.mode === 'hidden-line' && options.showHiddenLines;
  const showShadedFill = options.mode === 'shaded-lines';

  return (
    <div
      className={`line-style-swatch ${
        options.transparentBackground ? 'checkerboard' : ''
      }`}
      style={{
        backgroundColor: options.transparentBackground
          ? undefined
          : options.backgroundColor,
      }}
      title="Live visual guide of current stroke width, silhouette weight, color, and hidden-line style"
    >
      <svg viewBox="0 0 260 76" width="100%" height="76">
        {/* Mini isometric cube preview on the left */}
        <g transform="translate(14, 6)">
          {showShadedFill && (
            <>
              <polygon points="32,6 60,20 32,34 4,20" fill="#93c5fd" />
              <polygon points="4,20 32,34 32,62 4,48" fill="#60a5fa" />
              <polygon points="60,20 32,34 32,62 60,48" fill="#3b82f6" />
            </>
          )}
          {/* Hidden back edges */}
          {(showDashed || options.mode === 'wireframe') && (
            <g
              fill="none"
              stroke={
                options.mode === 'wireframe'
                  ? options.strokeColor
                  : options.hiddenLineColor
              }
              strokeWidth={
                options.mode === 'wireframe' ? options.strokeWidth : hiddenWidth
              }
              strokeDasharray={
                options.mode === 'wireframe' ? undefined : options.hiddenLineDash
              }
              strokeLinecap="round"
            >
              <line x1="32" y1="6" x2="32" y2="34" opacity={options.mode === 'wireframe' ? 0.6 : 1} />
              <line x1="4" y1="48" x2="32" y2="34" opacity={options.mode === 'wireframe' ? 0.6 : 1} />
              <line x1="60" y1="48" x2="32" y2="34" opacity={options.mode === 'wireframe' ? 0.6 : 1} />
            </g>
          )}
          {/* Interior front creases */}
          <g
            fill="none"
            stroke={options.strokeColor}
            strokeWidth={options.strokeWidth}
            strokeLinecap="round"
          >
            <line x1="4" y1="20" x2="32" y2="34" />
            <line x1="60" y1="20" x2="32" y2="34" />
            <line x1="32" y1="34" x2="32" y2="62" />
          </g>
          {/* Outer hexagon silhouette */}
          <polygon
            points="32,6 60,20 60,48 32,62 4,48 4,20"
            fill="none"
            stroke={options.strokeColor}
            strokeWidth={silWidth}
            strokeLinejoin="round"
          />
        </g>

        {/* Line weight legend on the right */}
        <g transform="translate(94, 14)" fontFamily="JetBrains Mono, monospace" fontSize="9.5">
          {/* Silhouette sample */}
          <line
            x1="0"
            y1="8"
            x2="58"
            y2="8"
            stroke={options.strokeColor}
            strokeWidth={silWidth}
            strokeLinecap="round"
          />
          <text
            x="66"
            y="11"
            fill={options.transparentBackground ? '#cbd5e1' : '#475569'}
          >
            {usesHlr ? `Outline ${silWidth}px` : `Edges ${options.strokeWidth}px`}
          </text>

          {/* Crease sample */}
          <line
            x1="0"
            y1="26"
            x2="58"
            y2="26"
            stroke={options.strokeColor}
            strokeWidth={options.strokeWidth}
            strokeLinecap="round"
          />
          <text
            x="66"
            y="29"
            fill={options.transparentBackground ? '#cbd5e1' : '#475569'}
          >
            Crease {options.strokeWidth.toFixed(2)}px
          </text>

          {/* Hidden dashed sample */}
          <line
            x1="0"
            y1="44"
            x2="58"
            y2="44"
            stroke={options.hiddenLineColor}
            strokeWidth={hiddenWidth}
            strokeDasharray={options.hiddenLineDash}
            strokeLinecap="round"
            opacity={showDashed ? 1 : 0.25}
          />
          <text
            x="66"
            y="47"
            fill={options.transparentBackground ? '#94a3b8' : '#64748b'}
            opacity={showDashed ? 1 : 0.45}
          >
            {showDashed ? `Hidden ${hiddenWidth}px` : 'Hidden off'}
          </text>
        </g>
      </svg>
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
  gizmoMode,
  onChangeGizmoMode,
  displayStyle,
  onChangeDisplayStyle,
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

  const isTransformModified =
    modelTransform.scale !== 1 ||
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

        {/* Section 2: Vector Line Settings + Live Visual Swatch */}
        {usesLines && (
          <section className="panel-section">
            <div className="section-header">
              <Sliders size={14} />
              <h2>Line & Edge Styling</h2>
            </div>

            <LineStyleSwatch options={options} />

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

          <div className="control-row">
            <div className="control-label">
              <span>Model Scale (Size)</span>
              <span className="value-badge">
                {Math.round(modelTransform.scale * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0.25}
              max={2.5}
              step={0.05}
              value={modelTransform.scale}
              onChange={(e) =>
                onChangeTransform({
                  ...modelTransform,
                  scale: Number(e.target.value),
                })
              }
            />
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
                <span>Original Size</span>
                <strong>
                  {modelInfo.dimensions.x} × {modelInfo.dimensions.y} ×{' '}
                  {modelInfo.dimensions.z}
                </strong>
              </div>
            </div>
          )}
        </section>
      </div>
    </aside>
  );
};

import React from 'react';
import {
  Camera,
  Cuboid,
  Layers,
  PenTool,
  RotateCcw,
  RotateCw,
  Sliders,
} from 'lucide-react';
import {
  CameraPreset,
  HlrQuality,
  ModelInfo,
  ModelRotation,
  SvgExportMode,
  SvgExportOptions,
  SvgResolutionPreset,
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
  modelRotation: ModelRotation;
  onChangeRotation: (rot: ModelRotation) => void;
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

export const ControlPanel: React.FC<ControlPanelProps> = ({
  options,
  onChangeOptions,
  modelInfo,
  activeSampleId,
  onSelectSample,
  onCameraPreset,
  modelRotation,
  onChangeRotation,
  displayStyle,
  onChangeDisplayStyle,
}) => {
  const usesLines = options.mode !== 'flat-shaded';
  const usesHlr = options.mode === 'hidden-line' || options.mode === 'shaded-lines';

  const rotateAxis90 = (axis: keyof ModelRotation) => {
    const next = { ...modelRotation };
    next[axis] = (next[axis] + 90) % 360;
    onChangeRotation(next);
  };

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

        {/* Section 2: Vector Line Settings */}
        {usesLines && (
          <section className="panel-section">
            <div className="section-header">
              <Sliders size={14} />
              <h2>Line & Edge Styling</h2>
            </div>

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

        {/* Section 3: Output Canvas */}
        <section className="panel-section">
          <div className="section-header">
            <Layers size={14} />
            <h2>SVG Output Canvas</h2>
          </div>

          <div className="control-row">
            <div className="control-label">
              <span>Dimensions</span>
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

        {/* Section 4: Camera & Model Orientation */}
        <section className="panel-section">
          <div className="section-header">
            <Camera size={14} />
            <h2>Camera & Orientation</h2>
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

          <div className="control-row" style={{ marginTop: '10px' }}>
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

          <div className="control-row" style={{ marginTop: '10px' }}>
            <div className="control-label">
              <span>Rotate Model (90° steps)</span>
              {(modelRotation.x !== 0 ||
                modelRotation.y !== 0 ||
                modelRotation.z !== 0) && (
                <button
                  type="button"
                  className="text-reset-btn"
                  onClick={() => onChangeRotation({ x: 0, y: 0, z: 0 })}
                  title="Reset model rotation"
                >
                  <RotateCcw size={11} />
                  Reset
                </button>
              )}
            </div>
            <div className="rotate-btn-row">
              <button
                type="button"
                className="preset-btn"
                onClick={() => rotateAxis90('x')}
                title="Rotate +90° around X axis (handy for Z-up STL/OBJ models)"
              >
                <RotateCw size={12} /> X {modelRotation.x}°
              </button>
              <button
                type="button"
                className="preset-btn"
                onClick={() => rotateAxis90('y')}
              >
                <RotateCw size={12} /> Y {modelRotation.y}°
              </button>
              <button
                type="button"
                className="preset-btn"
                onClick={() => rotateAxis90('z')}
              >
                <RotateCw size={12} /> Z {modelRotation.z}°
              </button>
            </div>
          </div>
        </section>

        {/* Section 5: Sample Models & Model Info */}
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
                <span>Size</span>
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

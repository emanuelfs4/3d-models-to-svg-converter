# 3D to SVG Studio

An interactive browser-based studio for importing 3D models, orienting and sizing them freely in a real-time 3D viewport, and exporting crisp vector `.svg` drawings of the exact current camera view.

**Live Web App:** https://emanuelfs4.github.io/3d-models-to-svg-converter/

> All 3D processing and SVG generation run **100% locally in your browser** — your models are never uploaded to an external server.

---

## Motivation

I created this project because I kept running into a simple but surprisingly annoying problem: having a 3D object and needing clean **2D vector views of its different sides** (front, top, right, isometric, or any custom angle) without opening heavy CAD suites or manually tracing screenshots.

The goal was a fast, zero-install web tool accessible from anywhere where you can drop in a 3D model, snap to any side or rotate it freely, adjust its exact dimensions and line styling with live feedback, and export a clean `.svg` in one click—ready for technical documentation, laser cutting, pen plotters, illustrations, or vector editors like Inkscape, Illustrator, and Figma.

---

## Features

### 3D Import & Viewport Navigation
- **Multi-Format 3D Import** — Drag-and-drop or browse `.obj` (with optional `.mtl`), `.stl`, `.glb`, `.gltf`, `.fbx`, `.ply`, and `.3mf` files, plus three built-in sample models to try immediately.
- **Interactive 26-Zone 3D ViewCube** — Click any of the 6 faces, 12 edges, or 8 corners to smoothly animate to that exact view, drag directly on the cube to orbit, or click **Home** to reset to isometric.
- **Familiar Slicer / CAD Mouse Controls** — Left-drag to orbit, **middle (scroll wheel) or right-drag to pan** (matching Bambu Studio / PrusaSlicer), and scroll to zoom.
- **Perspective & Orthographic Cameras** — Toggle seamlessly between Perspective and Orthographic projection while preserving framing (Orthographic is ideal for true-scale technical elevations).

### Model Positioning & Millimeter Sizing
- **On-Canvas 3D Transform Gizmos** — Switch between **Orbit**, **Move**, **Rotate**, and **Resize** directly on the model.
- **Proportional & Per-Axis Resizing in `mm` and `%`** — View and edit exact **X / Y / Z dimensions in millimeters** (preserving native millimeter dimensions of `.stl` / `.3mf` / `.obj` files). Keep **Proportional Resize** locked or uncheck it to scale individual sides independently.
- **Export Frame & Size Rulers** — Optional viewfinder crop overlay in the 3D viewport displaying exact canvas bounds, `mm` or `px` rulers, and the live projected footprint of your model on the output page.

### Real-Time Vector SVG Preview & Export Modes
- **Live Split Preview & Object Styling Swatch** — View the actual rendered SVG side-by-side in real time as you adjust sliders or move the model, plus a live actual-object thumbnail inside *Line & Edge Styling* and a GPU 3D crease-angle overlay directly on the mesh.
- **Four SVG Export Modes**:
  - **Hidden-Line** — Extracts true silhouettes, sharp creases (configurable dihedral angle), and open boundaries; performs BVH-accelerated occlusion culling (`three-mesh-bvh`) with binary-search intersection refinement; and chains connected segments into clean, grouped `<path>` layers (`silhouettes`, `creases`, and optional dashed `hidden-lines`).
  - **Shaded + Lines** — Flat-shaded vector polygons layered underneath hidden-line-removed vector outlines.
  - **Flat Shaded** — Back-to-front depth-sorted vector polygons with directional + hemisphere lighting matching the viewport.
  - **Wireframe** — Fast vector projection of all mesh edges or sharp creases only.
- **Output Presets** — Match Viewport (exact 1:1), `1920×1080`, `1080×1080`, **A4 Landscape** (`297mm × 210mm`), and **A4 Portrait** (`210mm × 297mm`), with solid or transparent backgrounds.
- **Fullscreen Inspection** — Zoomable SVG preview modal with rulers, path/polygon metrics, file size, copy-to-clipboard, and instant `.svg` download.

---

## Controls & Keyboard Shortcuts

| Input | Action |
| :--- | :--- |
| **Left-drag** | Orbit camera around model |
| **Middle-drag (wheel) / Right-drag** | Pan camera (Bambu Studio style) |
| **Scroll wheel** | Zoom in / out |
| **Click ViewCube face / edge / corner** | Smoothly snap to that view |
| **Drag ViewCube** | Orbit camera directly from the cube |
| **`Q` / `Esc`** | Orbit camera mode |
| **`W` / `G`** | Move model gizmo |
| **`E` / `R`** | Rotate model gizmo |
| **`S`** | Resize / Scale model gizmo |
| **`Ctrl+Z` / `Cmd+Z`** | Undo last change |
| **`Ctrl+Y` / `Cmd+Shift+Z`** | Redo change |

---

## How the Vector Engine Works

1. **World-Space Baking & Vertex Welding** ([edgeExtractor.ts](src/engine/edgeExtractor.ts)) — Traverses all loaded meshes, applies world transforms (handling negative-scale winding and non-uniform scaling accurately), and welds coincident vertices via spatial hashing so unindexed formats like `.stl` produce smooth silhouettes instead of noisy triangle facets.
2. **Edge Classification** ([edgeExtractor.ts](src/engine/edgeExtractor.ts)) — Classifies every unique edge into **silhouette** (front/back facing boundary), **crease** (exceeds dihedral angle threshold), or **open boundary**.
3. **BVH Hidden-Line Removal** ([hlrEngine.ts](src/engine/hlrEngine.ts)) — Builds a `MeshBVH` acceleration structure, clips edges against the near plane, adaptively samples visibility rays (ignoring self-hits on adjacent faces), refines exact occlusion junctions with binary search, and merges/simplifies connected segments into compact SVG `<path>` polylines.
4. **Painter's Shaded Projection** ([shadedProjector.ts](src/engine/shadedProjector.ts)) — Depth-sorts front-facing polygons with studio lighting for *Flat Shaded* and *Shaded + Lines* modes.

---

## Project Structure

```text
src/
├── App.tsx                       # Main application state & live SVG orchestration
├── components/
│   ├── Viewport3D.tsx            # Three.js viewport, OrbitControls, TransformControls & crease overlay
│   ├── ViewCube.tsx              # Interactive 26-zone 3D orientation cube with XYZ axes
│   ├── ExportFrameOverlay.tsx    # Viewfinder crop frame, mm/px rulers & live footprint badge
│   ├── LiveSvgPane.tsx           # Real-time side-by-side SVG output panel
│   ├── ControlPanel.tsx          # Export modes, actual-object line preview, mm resizing & presets
│   ├── TopBar.tsx                # Import, Live SVG toggle, Preview & Export actions
│   └── SvgPreviewModal.tsx       # Fullscreen zoomable SVG preview with copy & download
├── engine/
│   ├── modelLoader.ts            # Multi-format 3D file loaders & normalization
│   ├── sampleModels.ts           # Built-in procedural sample models
│   ├── edgeExtractor.ts          # World-space baking, vertex welding & edge classification
│   ├── hlrEngine.ts              # BVH hidden-line removal, clipping & polyline optimization
│   ├── shadedProjector.ts        # Depth-sorted flat-shaded polygon projection
│   ├── svgGenerator.ts           # SVG assembly, resolution presets & viewfinder camera sync
│   └── __tests__/
│       └── svgGenerator.test.ts  # Unit tests covering loaders, HLR, scaling & SVG output
└── types/
    └── svg.ts                    # Shared TypeScript interfaces and defaults
```

---

## Tech Stack

- **React 19** + **TypeScript** + **Vite 6**
- **Three.js** (`OrbitControls`, `TransformControls`, multi-format 3D loaders)
- **three-mesh-bvh** (fast BVH raycasting for hidden-line removal)
- **Lucide React** (icons) & **Vitest** (unit tests)

---

## Getting Started

### Option 1: Run with Docker (No Node.js Required)

You only need [Docker](https://docs.docker.com/get-docker/) installed on your machine.

**Run the latest published image directly (no clone needed):**

```bash
docker run -d -p 8080:80 --name 3d-to-svg-studio ghcr.io/emanuelfs4/3d-models-to-svg-converter:latest
```

**Or run from this repository with Docker Compose:**

```bash
git clone https://github.com/emanuelfs4/3d-models-to-svg-converter.git
cd 3d-models-to-svg-converter
docker compose up -d --build
```

Then open **http://localhost:8080** in your browser.

- To pull the latest pre-built image: `docker compose pull && docker compose up -d`
- To run with **live hot-reload** as you edit local code (no local Node.js needed): `docker compose --profile dev up` (opens on **http://localhost:5173**)
- To use a different port: `PORT=3000 docker compose up -d --build`
- To stop the container: `docker compose down`

### Option 2: Run Locally with Node.js

Prerequisites: **Node.js 20+** and **npm**.

```bash
git clone https://github.com/emanuelfs4/3d-models-to-svg-converter.git
cd 3d-models-to-svg-converter
npm install
npm run dev
```

Open `http://localhost:5173` in your browser.

### Available Scripts

| Command | Description |
| :--- | :--- |
| `npm run dev` | Start the local Vite development server |
| `npm run build` | Type-check and build the production bundle into `dist/` |
| `npm run preview` | Preview the production build locally |
| `npm run test` | Run the Vitest unit test suite |
| `npm run typecheck` | Run TypeScript compiler checks without emitting files |

---

## Automated Deployment & Sync

Every push to `main` automatically runs tests and replicates changes across all hosted and containerized options from the single `src/` codebase:

- **GitHub Pages** ([`.github/workflows/deploy.yml`](.github/workflows/deploy.yml)) — Rebuilds and deploys the live web app at https://emanuelfs4.github.io/3d-models-to-svg-converter/.
- **Docker Image (GHCR)** ([`.github/workflows/docker.yml`](.github/workflows/docker.yml)) — Rebuilds and publishes `ghcr.io/emanuelfs4/3d-models-to-svg-converter:latest` (plus commit SHA tags).
- **Local Docker & Node.js** — Both `docker compose up -d --build`, `docker compose --profile dev up`, and `npm run dev` build directly from the same `src/` source files.

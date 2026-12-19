# 3D to SVG Studio

An interactive web application for importing 3D models, orbiting and orienting them freely in a real-time 3D viewport, and exporting crisp vector `.svg` files matching the exact current camera view.

**Live Web App (GitHub Pages):** https://emanuelfs4.github.io/3d-models-to-svg-converter/

## Features

- **Multi-Format 3D Import** — Drag-and-drop or browse to import `.obj` (with optional `.mtl`), `.stl`, `.glb`, `.gltf`, `.fbx`, `.ply`, and `.3mf` files.
- **Interactive 3D Viewport & ViewCube** — Smooth orbit, pan, zoom, an interactive 26-zone **3D ViewCube** (click any face, edge, or corner to snap smoothly, or drag to orbit), **Transform Gizmos** (`Move`, `Rotate`, `Resize/Scale` on-canvas or via sidebar sliders), seamless **Perspective / Orthographic** switching, and **Export Frame Rulers** showing real-time model dimensions on the page (`mm` or `px`).
- **Real-Time Live SVG & Styling Preview** — Toggleable side-by-side **Live SVG** split pane that automatically updates whenever you adjust sliders or move the model, plus a real-time 3D **Crease Edge Overlay** and live **Line Style Swatch** in the sidebar.
- **Four Vector SVG Export Modes**:
  - **Hidden-Line** — Extracts true silhouettes, sharp creases, and open boundaries, performs BVH-accelerated occlusion culling (`three-mesh-bvh`) with binary-search intersection refinement, and chains connected segments into clean SVG `<path>` elements. Optional dashed hidden lines for technical CAD drawings.
  - **Shaded + Lines** — Flat-shaded vector polygons layered underneath hidden-line-removed vector outlines.
  - **Flat Shaded** — Back-to-front depth-sorted vector polygons with directional lighting matching the 3D view.
  - **Wireframe** — Fast vector projection of all edges or sharp creases.
- **Live SVG Preview & Instant Download** — Inspect the generated SVG with zoom controls, path/polygon metrics, copy SVG markup to clipboard, or click **Export SVG** for immediate download.
- **Output Presets** — Match Viewport (exact 1:1), 1920×1080, 1080×1080, A4 Landscape (`297mm × 210mm`), and A4 Portrait (`210mm × 297mm`), with solid or transparent background.

## Getting Started

```bash
npm install
npm run dev
```

Then open the local URL printed by Vite (default `http://localhost:5173`).

## Scripts

- `npm run dev` — Start the development server
- `npm run build` — Type-check and build production bundle to `dist/`
- `npm run test` — Run unit tests (`vitest`)
- `npm run typecheck` — Run TypeScript compiler check

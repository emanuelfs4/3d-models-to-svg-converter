import * as THREE from 'three';

export interface SampleModelDefinition {
  id: string;
  label: string;
  description: string;
  build: () => THREE.Group;
}

function createMaterial(color: number, roughness = 0.55, metalness = 0.08): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    roughness,
    metalness,
    flatShading: false,
    side: THREE.FrontSide,
  });
}

/**
 * Mechanical Mounting Bracket — crisp chamfers, bosses, flanges, and curved cylinders
 * that demonstrate silhouettes + sharp creases + hidden-line removal.
 */
function buildMechanicalBracket(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'Mechanical_Bracket';

  const steel = createMaterial(0x64748b, 0.45, 0.25);
  const accent = createMaterial(0x3b82f6, 0.4, 0.15);
  const darkMetal = createMaterial(0x334155, 0.5, 0.3);

  // Base plate with rounded corners via ExtrudeGeometry
  const baseShape = new THREE.Shape();
  const w = 2.6;
  const d = 1.8;
  const r = 0.22;
  baseShape.moveTo(-w / 2 + r, -d / 2);
  baseShape.lineTo(w / 2 - r, -d / 2);
  baseShape.quadraticCurveTo(w / 2, -d / 2, w / 2, -d / 2 + r);
  baseShape.lineTo(w / 2, d / 2 - r);
  baseShape.quadraticCurveTo(w / 2, d / 2, w / 2 - r, d / 2);
  baseShape.lineTo(-w / 2 + r, d / 2);
  baseShape.quadraticCurveTo(-w / 2, d / 2, -w / 2, d / 2 - r);
  baseShape.lineTo(-w / 2, -d / 2 + r);
  baseShape.quadraticCurveTo(-w / 2, -d / 2, -w / 2 + r, -d / 2);

  // Bolt holes in corners
  const holePositions = [
    [-0.95, -0.58],
    [0.95, -0.58],
    [-0.95, 0.58],
    [0.95, 0.58],
  ];
  for (const [hx, hy] of holePositions) {
    const hole = new THREE.Path();
    hole.absarc(hx, hy, 0.14, 0, Math.PI * 2, true);
    baseShape.holes.push(hole);
  }

  const baseGeo = new THREE.ExtrudeGeometry(baseShape, {
    depth: 0.26,
    bevelEnabled: true,
    bevelThickness: 0.03,
    bevelSize: 0.03,
    bevelSegments: 1,
    curveSegments: 16,
  });
  baseGeo.rotateX(-Math.PI / 2);
  const baseMesh = new THREE.Mesh(baseGeo, steel);
  group.add(baseMesh);

  // Vertical upright fin with circular bore
  const finShape = new THREE.Shape();
  finShape.moveTo(-0.75, 0);
  finShape.lineTo(0.75, 0);
  finShape.lineTo(0.55, 1.45);
  finShape.absarc(0, 1.45, 0.55, 0, Math.PI, false);
  finShape.lineTo(-0.75, 0);

  const bore = new THREE.Path();
  bore.absarc(0, 1.45, 0.27, 0, Math.PI * 2, true);
  finShape.holes.push(bore);

  const finGeo = new THREE.ExtrudeGeometry(finShape, {
    depth: 0.34,
    bevelEnabled: true,
    bevelThickness: 0.025,
    bevelSize: 0.025,
    bevelSegments: 1,
    curveSegments: 24,
  });
  finGeo.translate(0, 0.26, -0.17);
  const finMesh = new THREE.Mesh(finGeo, steel);
  group.add(finMesh);

  // Gusset ribs on front and back
  const ribShape = new THREE.Shape();
  ribShape.moveTo(0, 0);
  ribShape.lineTo(0.55, 0);
  ribShape.lineTo(0, 0.85);
  ribShape.closePath();

  const ribGeo = new THREE.ExtrudeGeometry(ribShape, {
    depth: 0.14,
    bevelEnabled: false,
  });
  ribGeo.rotateY(-Math.PI / 2);
  const ribFront = new THREE.Mesh(ribGeo, darkMetal);
  ribFront.position.set(0.07, 0.26, 0.17);
  group.add(ribFront);

  const ribBack = new THREE.Mesh(ribGeo.clone(), darkMetal);
  ribBack.rotation.y = Math.PI;
  ribBack.position.set(-0.07, 0.26, -0.17);
  group.add(ribBack);

  // Cylindrical bearing sleeve protruding through the bore
  const sleeveOuter = new THREE.Mesh(
    new THREE.CylinderGeometry(0.4, 0.4, 0.62, 28, 1, false),
    accent
  );
  sleeveOuter.rotation.x = Math.PI / 2;
  sleeveOuter.position.set(0, 1.71, 0);
  group.add(sleeveOuter);

  // Hex bolts in the 4 corners
  const boltGeo = new THREE.CylinderGeometry(0.11, 0.11, 0.12, 6);
  for (const [hx, hz] of holePositions) {
    const bolt = new THREE.Mesh(boltGeo, darkMetal);
    bolt.position.set(hx, 0.32, hz);
    group.add(bolt);
  }

  // Scale sample model into realistic millimeter dimensions (~100 mm class)
  group.scale.setScalar(30);
  return group;
}

/**
 * Modern Architectural Pavilion — clean planar masses, columns, cantilevered roof, and steps.
 */
function buildArchitecturalPavilion(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'Architectural_Pavilion';

  const concrete = createMaterial(0xe2e8f0, 0.8, 0.05);
  const warmWood = createMaterial(0xc08457, 0.65, 0.05);
  const darkSteel = createMaterial(0x334155, 0.45, 0.25);
  const glassTint = createMaterial(0x7dd3fc, 0.2, 0.1);

  // Plinth & steps
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.22, 2.4), concrete);
  plinth.position.set(0, 0.11, 0);
  group.add(plinth);

  const step1 = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.11, 0.45), concrete);
  step1.position.set(0.4, 0.055, 1.42);
  group.add(step1);

  // Main cantilevered roof slab
  const roof = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.18, 2.6), concrete);
  roof.position.set(0.15, 1.75, 0.05);
  group.add(roof);

  // Second story clerestory volume
  const upperBox = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.68, 1.35), warmWood);
  upperBox.position.set(-0.55, 2.18, -0.2);
  group.add(upperBox);

  const upperRoof = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.1, 1.55), darkSteel);
  upperRoof.position.set(-0.55, 2.57, -0.2);
  group.add(upperRoof);

  // Structural back & side shear walls
  const backWall = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.44, 0.16), concrete);
  backWall.position.set(-0.25, 0.94, -0.92);
  group.add(backWall);

  const leftWall = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.44, 1.85), warmWood);
  leftWall.position.set(-1.47, 0.94, -0.05);
  group.add(leftWall);

  // Interior glass partition
  const glassWall = new THREE.Mesh(new THREE.BoxGeometry(1.3, 1.44, 0.06), glassTint);
  glassWall.position.set(-0.55, 0.94, 0.72);
  group.add(glassWall);

  // Cylindrical columns on the open corner
  const colGeo = new THREE.CylinderGeometry(0.08, 0.08, 1.44, 18);
  const colPositions: [number, number][] = [
    [1.45, 0.92],
    [1.45, -0.82],
    [0.35, 0.92],
  ];
  for (const [cx, cz] of colPositions) {
    const col = new THREE.Mesh(colGeo, darkSteel);
    col.position.set(cx, 0.94, cz);
    group.add(col);
  }

  // Sun-shading louvers on the right side
  const louverGeo = new THREE.BoxGeometry(0.05, 1.44, 0.16);
  for (let i = 0; i < 4; i++) {
    const louver = new THREE.Mesh(louverGeo, warmWood);
    louver.position.set(1.45, 0.94, -0.5 + i * 0.34);
    group.add(louver);
  }

  // Scale sample model into realistic millimeter dimensions (~120 mm architectural scale model)
  group.scale.setScalar(35);
  return group;
}

/**
 * Sculptural Torus Knot & Pedestal — smooth organic curvature to showcase silhouette extraction.
 */
function buildSculpturalKnot(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'Sculptural_Knot';

  const ceramic = createMaterial(0xf8fafc, 0.35, 0.05);
  const brass = createMaterial(0xd97706, 0.3, 0.45);
  const slate = createMaterial(0x475569, 0.6, 0.1);

  const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.08, 0.24, 32), slate);
  pedestal.position.set(0, 0.12, 0);
  group.add(pedestal);

  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.06, 14, 36), brass);
  ring.rotation.x = Math.PI / 2;
  ring.position.set(0, 0.26, 0);
  group.add(ring);

  const knot = new THREE.Mesh(new THREE.TorusKnotGeometry(0.68, 0.21, 96, 18, 2, 3), ceramic);
  knot.position.set(0, 1.38, 0);
  group.add(knot);

  // Scale sample model into realistic millimeter dimensions (~85 mm sculpture)
  group.scale.setScalar(38);
  return group;
}

export const SAMPLE_MODELS: SampleModelDefinition[] = [
  {
    id: 'bracket',
    label: 'Mechanical Bracket',
    description: 'Hard-surface CAD part with bosses, holes & ribs',
    build: buildMechanicalBracket,
  },
  {
    id: 'pavilion',
    label: 'Architectural Pavilion',
    description: 'Modernist building massing with columns & louvers',
    build: buildArchitecturalPavilion,
  },
  {
    id: 'knot',
    label: 'Sculptural Knot',
    description: 'Smooth organic torus knot on a pedestal',
    build: buildSculpturalKnot,
  },
];

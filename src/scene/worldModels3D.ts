import * as THREE from 'three';

/**
 * Pure procedural 3D geometry builders for the Kathmandu Valley open world.
 * Every helper merges multi-part geometry into clean single-draw-call BufferGeometries
 * suitable for InstancedMesh rendering at both hardware WebGL and SwiftShader speeds.
 */

export function mergeGeoList(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const posArr: number[] = [];
  const normArr: number[] = [];
  const uvArr: number[] = [];
  const idxArr: number[] = [];
  let offset = 0;

  for (const raw of geos) {
    const g = raw.index ? raw : raw.clone();
    if (!g.attributes.normal) g.computeVertexNormals();
    const pa = g.attributes.position as THREE.BufferAttribute;
    const na = g.attributes.normal as THREE.BufferAttribute;
    const ua = g.attributes.uv as THREE.BufferAttribute | undefined;

    for (let i = 0; i < pa.count; i++) {
      posArr.push(pa.getX(i), pa.getY(i), pa.getZ(i));
      normArr.push(na.getX(i), na.getY(i), na.getZ(i));
      if (ua) {
        uvArr.push(ua.getX(i), ua.getY(i));
      } else {
        uvArr.push(0.5, 0.5);
      }
    }

    if (g.index) {
      const ia = g.index;
      for (let i = 0; i < ia.count; i++) {
        idxArr.push(ia.getX(i) + offset);
      }
    } else {
      for (let i = 0; i < pa.count; i++) {
        idxArr.push(offset + i);
      }
    }

    offset += pa.count;
    raw.dispose();
    if (g !== raw) g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.Float32BufferAttribute(posArr, 3));
  merged.setAttribute('normal', new THREE.Float32BufferAttribute(normArr, 3));
  merged.setAttribute('uv', new THREE.Float32BufferAttribute(uvArr, 2));
  merged.setIndex(idxArr);
  return merged;
}

/** Smoothly tapered tube along a 3D spline (for organic trunks, limbs, and curved poles). */
function buildTaperedTube(
  points: THREE.Vector3[],
  rStart: number,
  rEnd: number,
  tubularSegs: number,
  radialSegs: number,
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points);
  const frames = curve.computeFrenetFrames(tubularSegs, false);
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= tubularSegs; i++) {
    const t = i / tubularSegs;
    const p = curve.getPointAt(t);
    const n = frames.normals[i];
    const b = frames.binormals[i];
    // Natural root flare near t=0
    const flare = i === 0 ? 1.38 : i === 1 ? 1.12 : 1.0;
    const radius = (rStart * (1 - t) + rEnd * t) * flare;

    for (let j = 0; j <= radialSegs; j++) {
      const v = j / radialSegs;
      const ang = v * Math.PI * 2;
      const cos = Math.cos(ang);
      const sin = Math.sin(ang);
      const vx = p.x + radius * (cos * n.x + sin * b.x);
      const vy = p.y + radius * (cos * n.y + sin * b.y);
      const vz = p.z + radius * (cos * n.z + sin * b.z);
      positions.push(vx, vy, vz);
      uvs.push(v, t * 2.5);
    }
  }

  const stride = radialSegs + 1;
  for (let i = 0; i < tubularSegs; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * stride + j;
      const b = a + 1;
      const c = (i + 1) * stride + j;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * 1. Broadleaf 3D Tree: Curved root-flared main trunk + 4 diverging secondary limbs
 *    + organic multi-cluster displaced leaf crown (NO smooth spheres, NO flat cards!).
 */
export function buildBroadleafTrunkGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  // Main sinuous trunk
  parts.push(
    buildTaperedTube(
      [
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0.08, 1.3, 0.04),
        new THREE.Vector3(-0.06, 2.7, -0.05),
        new THREE.Vector3(0.04, 3.9, 0.03),
      ],
      0.34,
      0.16,
      7,
      7,
    ),
  );
  // 4 organic diverging primary branches reaching into the canopy clusters
  const limbs: [number, number, number, number][] = [
    [0.0, 2.45, 0.0, 0.0],
    [1.35, 3.95, 0.9, 1.25],
    [-1.4, 4.1, 0.75, 2.8],
    [0.35, 4.4, -1.45, 4.4],
  ];
  for (let i = 0; i < 4; i++) {
    const ang = limbs[i][3] || i * 1.57 + 0.3;
    const reach = 1.25 + (i % 2) * 0.3;
    const startY = 2.15 + i * 0.38;
    const endY = 3.85 + (i % 3) * 0.35;
    parts.push(
      buildTaperedTube(
        [
          new THREE.Vector3(0, startY, 0),
          new THREE.Vector3(Math.cos(ang) * reach * 0.55, startY + (endY - startY) * 0.55, Math.sin(ang) * reach * 0.55),
          new THREE.Vector3(Math.cos(ang) * reach, endY, Math.sin(ang) * reach),
        ],
        0.14,
        0.05,
        4,
        5,
      ),
    );
  }
  return mergeGeoList(parts);
}

function makeOrganicLobe(
  radius: number,
  sx: number,
  sy: number,
  sz: number,
  seed: number,
  baseRgb: [number, number, number] = [0.055, 0.145, 0.038],
): THREE.BufferGeometry {
  // Indexed SphereGeometry gives TRUE smooth vertex normals (unlike non-indexed IcosahedronGeometry!)
  const geo = new THREE.SphereGeometry(radius, 14, 10);
  const pa = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pa.count * 3);
  for (let i = 0; i < pa.count; i++) {
    const x = pa.getX(i);
    const y = pa.getY(i);
    const z = pa.getZ(i);
    // Multi-frequency deterministic organic leaf-clump displacement
    const noise =
      1.0 +
      0.16 * Math.sin(x * 3.1 + seed) +
      0.13 * Math.cos(y * 3.9 + seed * 1.7) +
      0.13 * Math.sin(z * 2.8 - seed * 0.9) +
      0.07 * Math.sin((x + z) * 5.2 + seed * 0.4);
    const yScale = y < 0 ? sy * 0.78 : sy;
    const ny = y * yScale * noise;
    pa.setXYZ(i, x * sx * noise, ny, z * sz * noise);
    // Linear-space natural ambient occlusion: cool shadowed underside -> warm sunlit canopy crest
    const hNorm = Math.max(0, Math.min(1, (y / (radius || 1) + 0.85) / 1.75));
    const ao = 0.42 + hNorm * 0.78;
    colors[i * 3] = Math.min(1, baseRgb[0] * ao * (0.9 + hNorm * 0.3));
    colors[i * 3 + 1] = Math.min(1, baseRgb[1] * ao * (0.95 + hNorm * 0.16));
    colors[i * 3 + 2] = Math.min(1, baseRgb[2] * ao * (1.0 - hNorm * 0.18));
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

export function buildBroadleafCanopyGeo(): THREE.BufferGeometry {
  const lobes: { x: number; y: number; z: number; r: number; sx: number; sy: number; sz: number; s: number; rgb: [number, number, number] }[] = [
    { x: 0.0, y: 5.1, z: 0.0, r: 1.68, sx: 1.25, sy: 0.84, sz: 1.2, s: 0.5, rgb: [0.055, 0.15, 0.036] },
    { x: 1.38, y: 4.35, z: 0.65, r: 1.26, sx: 1.18, sy: 0.76, sz: 1.05, s: 1.9, rgb: [0.044, 0.128, 0.03] },
    { x: -1.35, y: 4.48, z: 0.72, r: 1.24, sx: 1.12, sy: 0.78, sz: 1.15, s: 3.1, rgb: [0.062, 0.162, 0.038] },
    { x: 0.28, y: 4.62, z: -1.38, r: 1.3, sx: 1.2, sy: 0.75, sz: 1.08, s: 4.7, rgb: [0.04, 0.118, 0.028] },
    { x: -0.68, y: 5.82, z: -0.35, r: 1.1, sx: 1.15, sy: 0.8, sz: 1.1, s: 5.9, rgb: [0.072, 0.18, 0.044] },
    { x: 0.72, y: 5.58, z: 0.55, r: 1.0, sx: 1.12, sy: 0.74, sz: 1.15, s: 7.2, rgb: [0.064, 0.165, 0.038] },
    { x: -0.15, y: 3.9, z: 1.25, r: 1.06, sx: 1.2, sy: 0.68, sz: 1.0, s: 8.6, rgb: [0.038, 0.112, 0.028] },
  ];
  const geos = lobes.map((l) => {
    const g = makeOrganicLobe(l.r, l.sx, l.sy, l.sz, l.s, l.rgb);
    g.translate(l.x, l.y, l.z);
    return g;
  });
  return mergeGeoListWithColors(geos);
}

function mergeGeoListWithColors(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const posArr: number[] = [];
  const normArr: number[] = [];
  const uvArr: number[] = [];
  const colArr: number[] = [];
  const idxArr: number[] = [];
  let offset = 0;

  for (const g of geos) {
    if (!g.attributes.normal) g.computeVertexNormals();
    const pa = g.attributes.position as THREE.BufferAttribute;
    const na = g.attributes.normal as THREE.BufferAttribute;
    const ua = g.attributes.uv as THREE.BufferAttribute | undefined;
    const ca = g.attributes.color as THREE.BufferAttribute | undefined;

    for (let i = 0; i < pa.count; i++) {
      posArr.push(pa.getX(i), pa.getY(i), pa.getZ(i));
      normArr.push(na.getX(i), na.getY(i), na.getZ(i));
      uvArr.push(ua ? ua.getX(i) : 0.5, ua ? ua.getY(i) : 0.5);
      colArr.push(ca ? ca.getX(i) : 0.24, ca ? ca.getY(i) : 0.44, ca ? ca.getZ(i) : 0.19);
    }
    if (g.index) {
      const ia = g.index;
      for (let i = 0; i < ia.count; i++) idxArr.push(ia.getX(i) + offset);
    } else {
      for (let i = 0; i < pa.count; i++) idxArr.push(offset + i);
    }
    offset += pa.count;
    g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.Float32BufferAttribute(posArr, 3));
  merged.setAttribute('normal', new THREE.Float32BufferAttribute(normArr, 3));
  merged.setAttribute('uv', new THREE.Float32BufferAttribute(uvArr, 2));
  merged.setAttribute('color', new THREE.Float32BufferAttribute(colArr, 3));
  merged.setIndex(idxArr);
  return merged;
}

/**
 * 2. Himalayan Chir Pine: Tall tapered trunk + 6 staggered whorls of sculpted downward-sweeping
 *    serrated 3D pine boughs (NO smooth cones!).
 */
export function buildPineTrunkGeo(): THREE.BufferGeometry {
  return buildTaperedTube(
    [
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0.05, 2.5, -0.04),
      new THREE.Vector3(-0.04, 5.2, 0.05),
      new THREE.Vector3(0.02, 8.8, 0.0),
    ],
    0.34,
    0.06,
    8,
    7,
  );
}

function buildPineBoughFrond(length: number, width: number, droop: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.lineTo(width * 0.42, length * 0.2);
  shape.lineTo(width * 0.26, length * 0.34);
  shape.lineTo(width * 0.52, length * 0.52);
  shape.lineTo(width * 0.28, length * 0.68);
  shape.lineTo(width * 0.36, length * 0.84);
  shape.lineTo(0, length);
  shape.lineTo(-width * 0.36, length * 0.84);
  shape.lineTo(-width * 0.28, length * 0.68);
  shape.lineTo(-width * 0.52, length * 0.52);
  shape.lineTo(-width * 0.26, length * 0.34);
  shape.lineTo(-width * 0.42, length * 0.2);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.14,
    bevelEnabled: true,
    bevelThickness: 0.07,
    bevelSize: 0.06,
    bevelSegments: 1,
    steps: 1,
  });
  // Lay flat along +Z, then apply graceful downward sweep + slight V-camber
  geo.rotateX(Math.PI / 2);
  const pa = geo.attributes.position as THREE.BufferAttribute;
  const cols = new Float32Array(pa.count * 3);
  for (let i = 0; i < pa.count; i++) {
    const x = pa.getX(i);
    const y = pa.getY(i);
    const z = pa.getZ(i);
    const t = Math.max(0, Math.min(1, z / (length || 1)));
    const arcY = -droop * t * t + Math.sin(t * Math.PI) * 0.14 - Math.abs(x) * 0.24;
    pa.setY(i, y + arcY);
    // Linear-space deep Himalayan pine green: darker trunk core, fresh sunlit needle tips!
    const lum = 0.55 + t * 0.52 + (y > 0.04 ? 0.14 : -0.12);
    cols[i * 3] = Math.min(1, 0.03 * lum);
    cols[i * 3 + 1] = Math.min(1, 0.095 * lum);
    cols[i * 3 + 2] = Math.min(1, 0.042 * lum);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  const out = geo.index ? geo.toNonIndexed() : geo;
  if (out !== geo) geo.dispose();
  out.computeVertexNormals();
  return out;
}

export function buildPineBoughsGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const tiers = [
    { y: 2.85, count: 7, len: 2.65, w: 1.7, droop: 0.72, twist: 0.0 },
    { y: 3.9, count: 7, len: 2.38, w: 1.56, droop: 0.62, twist: 0.45 },
    { y: 4.9, count: 6, len: 2.08, w: 1.38, droop: 0.52, twist: 0.18 },
    { y: 5.85, count: 6, len: 1.76, w: 1.18, droop: 0.44, twist: 0.72 },
    { y: 6.75, count: 5, len: 1.44, w: 0.98, droop: 0.35, twist: 0.35 },
    { y: 7.55, count: 5, len: 1.1, w: 0.78, droop: 0.25, twist: 0.95 },
    { y: 8.28, count: 4, len: 0.76, w: 0.58, droop: 0.15, twist: 0.5 },
  ];
  for (const tier of tiers) {
    for (let i = 0; i < tier.count; i++) {
      const ang = tier.twist + (i / tier.count) * Math.PI * 2;
      const bough = buildPineBoughFrond(tier.len, tier.w, tier.droop);
      bough.rotateY(ang);
      bough.translate(0, tier.y, 0);
      parts.push(bough);
    }
  }
  // Tapered needle apex tuft overlapping top whorl seamlessly (zero floating knob!)
  const tip = makeOrganicLobe(0.54, 0.78, 1.38, 0.78, 9.4, [0.032, 0.1, 0.044]);
  tip.translate(0, 8.78, 0);
  parts.push(tip);
  return mergeGeoListWithColors(parts);
}

export function buildShrubGeo(): THREE.BufferGeometry {
  const a = makeOrganicLobe(0.55, 1.25, 0.72, 1.15, 1.2, [0.045, 0.125, 0.035]);
  a.translate(0, 0.38, 0);
  const b = makeOrganicLobe(0.42, 1.1, 0.76, 1.0, 3.8, [0.058, 0.15, 0.04]);
  b.translate(0.42, 0.34, 0.25);
  const c = makeOrganicLobe(0.4, 1.05, 0.7, 1.1, 6.1, [0.038, 0.11, 0.03]);
  c.translate(-0.38, 0.32, -0.22);
  return mergeGeoListWithColors([a, b, c]);
}

/**
 * 3. Stratified Weathered Himalayan Granite Boulder (smooth high-detail angular rock strata)
 */
export function buildBoulderGeo(seed = 1.0): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(1, 14, 10);
  const pa = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pa.count; i++) {
    let x = pa.getX(i);
    let y = pa.getY(i);
    let z = pa.getZ(i);
    const strata = 0.08 * Math.sin(y * 7.5 + seed);
    const n =
      0.86 +
      strata +
      0.2 * Math.sin(x * 2.4 + seed) +
      0.18 * Math.cos(y * 3.2 - seed * 1.3) +
      0.16 * Math.sin(z * 2.7 + seed * 0.8);
    x *= n * 1.22;
    y *= n * 0.68;
    z *= n * 1.08;
    if (y < -0.32) y = -0.32;
    pa.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * 4. Architectural Models: Curved Pagoda Roof, 13-Step Stupa Spire, Hip Tile Roof
 */
export function buildPagodaRoofGeo(baseRadius: number, height: number): THREE.BufferGeometry {
  // Concave curved 4-sided swept Nepali pagoda roof with upturned corner eaves!
  const rings = 7;
  const sides = 4;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let r = 0; r <= rings; r++) {
    const t = r / rings; // 0 = outer wide eave, 1 = inner top collar
    // Graceful concave flare
    const rad = baseRadius * (1 - t * 0.62) + Math.pow(1 - t, 2.2) * baseRadius * 0.16;
    const y = height * Math.pow(t, 0.72) + (r === 0 ? 0.14 * height : 0);
    for (let s = 0; s <= sides; s++) {
      const ang = (s / sides) * Math.PI * 2 + Math.PI / 4;
      // Extra upward sweep at the 4 corners!
      const cornerLift = r === 0 ? 0.12 * height : 0;
      positions.push(Math.cos(ang) * rad, y + cornerLift, Math.sin(ang) * rad);
      uvs.push(s / sides, t);
    }
  }
  const stride = sides + 1;
  for (let r = 0; r < rings; r++) {
    for (let s = 0; s < sides; s++) {
      const a = r * stride + s;
      const b = a + 1;
      const c = (r + 1) * stride + s;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function buildStupaSpireGeo(scale: number): THREE.BufferGeometry {
  // Authentic 13-stepped Bodhisattva golden spire (Trayastrimsa) + lotus parasol (Chhatra) + finial
  const pts: THREE.Vector2[] = [new THREE.Vector2(0.01, 0), new THREE.Vector2(3.6 * scale, 0)];
  const steps = 13;
  const spireH = 11.2 * scale;
  for (let i = 0; i < steps; i++) {
    const t0 = i / steps;
    const t1 = (i + 1) / steps;
    const rOuter = (3.35 - t0 * 2.55) * scale;
    const rInner = (3.0 - t0 * 2.42) * scale;
    pts.push(new THREE.Vector2(rOuter, t0 * spireH + 0.12 * scale));
    pts.push(new THREE.Vector2(rOuter, (t0 + 0.55 / steps) * spireH));
    pts.push(new THREE.Vector2(rInner, (t0 + 0.78 / steps) * spireH));
    pts.push(new THREE.Vector2(Math.max(0.55 * scale, rOuter * 0.92), t1 * spireH));
  }
  // Parasol canopy (Chhatra) + Gajur pinnacle
  pts.push(new THREE.Vector2(0.42 * scale, spireH + 0.4 * scale));
  pts.push(new THREE.Vector2(2.35 * scale, spireH + 0.85 * scale));
  pts.push(new THREE.Vector2(2.1 * scale, spireH + 1.25 * scale));
  pts.push(new THREE.Vector2(0.85 * scale, spireH + 1.65 * scale));
  pts.push(new THREE.Vector2(0.28 * scale, spireH + 2.35 * scale));
  pts.push(new THREE.Vector2(0.02, spireH + 3.6 * scale));
  return new THREE.LatheGeometry(pts, 20);
}

/** Realistic pitched Nepali hipped tile roof with beveled ridge beam (unit 1×1 footprint). */
export function buildHipRoofGeo(): THREE.BufferGeometry {
  const hw = 0.54;
  const hd = 0.54;
  const ridge = 0.24;
  const h = 1.0;

  const base = [
    [-hw, 0, -hd],
    [hw, 0, -hd],
    [hw, 0, hd],
    [-hw, 0, hd],
    [-ridge, h, 0],
    [ridge, h, 0],
  ];
  const faces = [
    // Front slope (z+)
    [3, 2, 5], [3, 5, 4],
    // Back slope (z-)
    [1, 0, 4], [1, 4, 5],
    // Right hip (x+)
    [2, 1, 5],
    // Left hip (x-)
    [0, 3, 4],
  ];
  const pos: number[] = [];
  const uv: number[] = [];
  for (const [a, b, c] of faces) {
    pos.push(...base[a], ...base[b], ...base[c]);
    uv.push(0, 0, 1, 0, 0.5, 1);
  }
  const slopeGeo = new THREE.BufferGeometry();
  slopeGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  slopeGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  slopeGeo.computeVertexNormals();

  // Overhanging horizontal ridge cap beam
  const ridgeBeam = new THREE.BoxGeometry(ridge * 2.15, 0.08, 0.08);
  ridgeBeam.translate(0, h + 0.02, 0);
  const nonIdxBeam = ridgeBeam.toNonIndexed();
  ridgeBeam.dispose();

  return mergeGeoList([slopeGeo, nonIdxBeam]);
}

/**
 * 5. Sculpted Himalayan Griffon Eagle Geometry (Lathe body + cambered airfoil wings + fingered primaries)
 */
export function buildEagleParts(): {
  bodyGeo: THREE.BufferGeometry;
  innerWingGeo: THREE.BufferGeometry;
  outerWingGeo: THREE.BufferGeometry;
  tailGeo: THREE.BufferGeometry;
  beakGeo: THREE.BufferGeometry;
} {
  // Streamlined fusiform LatheGeometry torso + arched neck
  const bodyPts = [
    new THREE.Vector2(0.01, -0.58), // Tail root
    new THREE.Vector2(0.1, -0.36),
    new THREE.Vector2(0.17, -0.1),
    new THREE.Vector2(0.2, 0.14), // Broad chest
    new THREE.Vector2(0.15, 0.34), // Shoulders
    new THREE.Vector2(0.1, 0.48), // Neck
    new THREE.Vector2(0.125, 0.58), // Head crown
    new THREE.Vector2(0.07, 0.67),
    new THREE.Vector2(0.01, 0.7),
  ];
  const bodyGeo = new THREE.LatheGeometry(bodyPts, 10);
  bodyGeo.rotateX(-Math.PI / 2); // Align head toward -Z

  // Hooked raptor beak
  const beakGeo = new THREE.ConeGeometry(0.048, 0.2, 6);
  beakGeo.rotateX(-Math.PI / 2 - 0.25);

  // Fanned 5-feather tail wedge
  const tailShape = new THREE.Shape();
  tailShape.moveTo(-0.1, 0);
  tailShape.lineTo(-0.36, 0.54);
  tailShape.lineTo(-0.2, 0.58);
  tailShape.lineTo(-0.08, 0.62);
  tailShape.lineTo(0.08, 0.62);
  tailShape.lineTo(0.2, 0.58);
  tailShape.lineTo(0.36, 0.54);
  tailShape.lineTo(0.1, 0);
  tailShape.closePath();
  const tailGeo = new THREE.ExtrudeGeometry(tailShape, {
    depth: 0.025,
    bevelEnabled: true,
    bevelThickness: 0.008,
    bevelSize: 0.008,
    bevelSegments: 1,
  });
  tailGeo.rotateX(Math.PI / 2);

  // Cambered airfoil inner wing
  const innerShape = new THREE.Shape();
  innerShape.moveTo(0, -0.32);
  innerShape.quadraticCurveTo(0.55, -0.34, 1.08, -0.24);
  innerShape.lineTo(1.08, 0.24);
  innerShape.quadraticCurveTo(0.5, 0.34, 0, 0.3);
  innerShape.closePath();
  const innerWingGeo = new THREE.ExtrudeGeometry(innerShape, {
    depth: 0.042,
    bevelEnabled: true,
    bevelThickness: 0.018,
    bevelSize: 0.014,
    bevelSegments: 1,
  });
  innerWingGeo.rotateX(Math.PI / 2);

  // Swept outer wing with scalloped primary wingtip "fingers" (classic Griffon vulture/eagle silhouette!)
  const outerShape = new THREE.Shape();
  outerShape.moveTo(0, -0.24);
  outerShape.quadraticCurveTo(0.58, -0.22, 1.02, -0.14);
  // Slotted primary feathers!
  outerShape.lineTo(1.36, -0.12);
  outerShape.lineTo(1.06, -0.05);
  outerShape.lineTo(1.42, -0.01);
  outerShape.lineTo(1.08, 0.05);
  outerShape.lineTo(1.34, 0.11);
  outerShape.lineTo(1.02, 0.13);
  outerShape.lineTo(1.18, 0.21);
  outerShape.lineTo(0.84, 0.2);
  outerShape.quadraticCurveTo(0.45, 0.24, 0, 0.24);
  outerShape.closePath();
  const outerWingGeo = new THREE.ExtrudeGeometry(outerShape, {
    depth: 0.024,
    bevelEnabled: true,
    bevelThickness: 0.01,
    bevelSize: 0.008,
    bevelSegments: 1,
  });
  outerWingGeo.rotateX(Math.PI / 2);

  return { bodyGeo, innerWingGeo, outerWingGeo, tailGeo, beakGeo };
}

/**
 * 6. Gooseneck Cobra-Head Street Lamp Parts (TubeGeometry curved arch + gusset + beveled luminaire)
 */
export function buildLampParts(): {
  plinthGeo: THREE.BufferGeometry;
  poleGeo: THREE.BufferGeometry;
  cobraGeo: THREE.BufferGeometry;
  bulbGeo: THREE.BufferGeometry;
  haloGeo: THREE.BufferGeometry;
} {
  // Chamfered concrete footing + octagonal flange collar
  const plinthPts = [
    new THREE.Vector2(0.01, 0),
    new THREE.Vector2(0.32, 0),
    new THREE.Vector2(0.28, 0.56),
    new THREE.Vector2(0.22, 0.66),
    new THREE.Vector2(0.26, 0.72),
    new THREE.Vector2(0.16, 0.78),
    new THREE.Vector2(0.01, 0.78),
  ];
  const plinthGeo = new THREE.LatheGeometry(plinthPts, 8);

  // Tapered vertical mast + smooth sweeping CatmullRom gooseneck arch + triangular gusset brace
  const mast = buildTaperedTube(
    [new THREE.Vector3(0, 0.72, 0), new THREE.Vector3(0, 4.0, 0), new THREE.Vector3(0, 6.95, 0)],
    0.135,
    0.088,
    6,
    8,
  );
  const arch = buildTaperedTube(
    [
      new THREE.Vector3(0, 6.9, 0),
      new THREE.Vector3(0.08, 7.52, 0),
      new THREE.Vector3(0.56, 7.98, 0),
      new THREE.Vector3(1.32, 8.18, 0),
      new THREE.Vector3(2.12, 8.16, 0),
    ],
    0.082,
    0.056,
    10,
    7,
  );
  const gusset = buildTaperedTube(
    [new THREE.Vector3(0.06, 6.42, 0), new THREE.Vector3(0.68, 7.36, 0), new THREE.Vector3(1.16, 8.1, 0)],
    0.036,
    0.032,
    3,
    6,
  );
  const poleGeo = mergeGeoList([mast, arch, gusset]);

  // Aerodynamic beveled cobra-head LED housing with cooling fins
  const cobraShape = new THREE.Shape();
  cobraShape.moveTo(-0.46, -0.05);
  cobraShape.lineTo(0.32, -0.06);
  cobraShape.quadraticCurveTo(0.54, -0.02, 0.56, 0.06);
  cobraShape.quadraticCurveTo(0.42, 0.16, 0.06, 0.15);
  cobraShape.lineTo(-0.44, 0.09);
  cobraShape.closePath();
  const cobraBody = new THREE.ExtrudeGeometry(cobraShape, {
    depth: 0.3,
    bevelEnabled: true,
    bevelThickness: 0.03,
    bevelSize: 0.022,
    bevelSegments: 2,
  });
  cobraBody.translate(0, 0, -0.15);
  const cobraGeo = mergeGeoList([cobraBody]);

  const bulbGeo = new THREE.PlaneGeometry(0.68, 0.24);
  bulbGeo.rotateX(Math.PI / 2);
  const haloGeo = new THREE.PlaneGeometry(3.4, 3.4);
  haloGeo.rotateX(-Math.PI / 2);

  return { plinthGeo, poleGeo, cobraGeo, bulbGeo, haloGeo };
}

/**
 * 7. Steel X-Braced Truss Gantry Bridge Builder
 */
export function buildTrussGantryStructure(
  halfSpan: number,
  steelMat: THREE.Material,
  concreteMat: THREE.Material,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
): THREE.Group {
  const g = new THREE.Group();
  const height = 7.6;
  const trussDepth = 0.86;
  const trussH = 0.92;
  const baseY = 6.75;

  // Twin tubular legs with concrete footings & upper collar brackets
  const legGeo = trackGeo(new THREE.CylinderGeometry(0.24, 0.3, height, 10));
  const footingGeo = trackGeo(new THREE.CylinderGeometry(0.48, 0.58, 0.85, 8));
  for (const s of [-1, 1]) {
    const leg = new THREE.Mesh(legGeo, steelMat);
    leg.position.set(s * halfSpan, height * 0.5, 0);
    const foot = new THREE.Mesh(footingGeo, concreteMat);
    foot.position.set(s * halfSpan, 0.4, 0);
    g.add(leg, foot);
  }

  // 4 horizontal main truss chords spanning across the road
  const spanLen = halfSpan * 2 + 0.6;
  const chordGeo = trackGeo(new THREE.CylinderGeometry(0.085, 0.085, spanLen, 6));
  chordGeo.rotateZ(Math.PI / 2);
  for (const dy of [0, trussH]) {
    for (const dz of [-trussDepth * 0.5, trussDepth * 0.5]) {
      const chord = new THREE.Mesh(chordGeo, steelMat);
      chord.position.set(0, baseY + dy, dz);
      g.add(chord);
    }
  }

  // Vertical mullions & diagonal X-bracing bays
  const bays = Math.max(6, Math.round(spanLen / 2.2));
  const bayW = spanLen / bays;
  const diagLen = Math.hypot(bayW, trussH);
  const diagAngle = Math.atan2(trussH, bayW);
  const postGeo = trackGeo(new THREE.CylinderGeometry(0.045, 0.045, trussH, 5));
  const diagGeo = trackGeo(new THREE.CylinderGeometry(0.036, 0.036, diagLen, 5));
  const tieGeo = trackGeo(new THREE.CylinderGeometry(0.04, 0.04, trussDepth, 5));
  tieGeo.rotateX(Math.PI / 2);

  for (let i = 0; i <= bays; i++) {
    const x = -spanLen * 0.5 + i * bayW;
    for (const dz of [-trussDepth * 0.5, trussDepth * 0.5]) {
      const vPost = new THREE.Mesh(postGeo, steelMat);
      vPost.position.set(x, baseY + trussH * 0.5, dz);
      g.add(vPost);
    }
    const tie = new THREE.Mesh(tieGeo, steelMat);
    tie.position.set(x, baseY + trussH, 0);
    g.add(tie);

    if (i < bays) {
      const cx = x + bayW * 0.5;
      for (const dz of [-trussDepth * 0.5, trussDepth * 0.5]) {
        const d1 = new THREE.Mesh(diagGeo, steelMat);
        d1.position.set(cx, baseY + trussH * 0.5, dz);
        d1.rotation.z = Math.PI / 2 - diagAngle;
        const d2 = new THREE.Mesh(diagGeo, steelMat);
        d2.position.set(cx, baseY + trussH * 0.5, dz);
        d2.rotation.z = Math.PI / 2 + diagAngle;
        g.add(d1, d2);
      }
    }
  }
  return g;
}

/**
 * 8. 3-Aspect Cantilever Traffic Signal
 */
export function buildTrafficSignalGroup(
  poleMat: THREE.Material,
  housingMat: THREE.Material,
  redMat: THREE.Material,
  amberMat: THREE.Material,
  greenMat: THREE.Material,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
): THREE.Group {
  const g = new THREE.Group();
  const base = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.22, 0.3, 0.55, 8)), housingMat);
  base.position.set(0, 0.28, 0);
  const mast = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.095, 0.12, 6.0, 8)), poleMat);
  mast.position.set(0, 3.3, 0);
  const arm = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.07, 0.085, 3.6, 8)), poleMat);
  arm.rotation.z = Math.PI / 2;
  arm.position.set(1.75, 5.95, 0);
  const brace = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.032, 0.032, 1.85, 6)), poleMat);
  brace.position.set(0.75, 5.45, 0);
  brace.rotation.z = -1.0;

  // Signal head housing + backplate + hooded 3-aspect lenses
  const head = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.46, 1.24, 0.34)), housingMat);
  head.position.set(3.25, 5.92, 0);
  const backplate = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.62, 1.4, 0.05)), housingMat);
  backplate.position.set(3.25, 5.92, -0.16);
  const lensGeo = trackGeo(new THREE.CylinderGeometry(0.13, 0.13, 0.08, 12));
  lensGeo.rotateX(Math.PI / 2);
  const hoodGeo = trackGeo(new THREE.CylinderGeometry(0.145, 0.145, 0.22, 12, 1, true, 0, Math.PI));
  hoodGeo.rotateX(Math.PI / 2);
  hoodGeo.rotateZ(Math.PI);

  const colors = [
    { dy: 0.36, mat: redMat },
    { dy: 0.0, mat: amberMat },
    { dy: -0.36, mat: greenMat },
  ];
  for (const c of colors) {
    const lens = new THREE.Mesh(lensGeo, c.mat);
    lens.position.set(3.25, 5.92 + c.dy, 0.17);
    const hood = new THREE.Mesh(hoodGeo, housingMat);
    hood.position.set(3.25, 5.92 + c.dy, 0.25);
    g.add(lens, hood);
  }
  g.add(base, mast, arm, brace, head, backplate);
  return g;
}

/**
 * 9. Detailed TIA Parked Passenger Jet (Lathe fuselage, swept beveled wings + winglets, turbofans, gear)
 */
export function buildPassengerJetGroup(
  whiteMat: THREE.Material,
  redMat: THREE.Material,
  metalMat: THREE.Material,
  glassMat: THREE.Material,
  tireMat: THREE.Material,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
): THREE.Group {
  const jet = new THREE.Group();

  // Streamlined LatheGeometry fuselage (nose radome to tailcone APU!)
  const fusePts = [
    new THREE.Vector2(0.02, -21.8), // Nose tip
    new THREE.Vector2(0.95, -20.6),
    new THREE.Vector2(1.75, -18.5),
    new THREE.Vector2(2.05, -15.5),
    new THREE.Vector2(2.12, -10.0),
    new THREE.Vector2(2.12, 9.5),
    new THREE.Vector2(1.9, 13.5),
    new THREE.Vector2(1.25, 17.5),
    new THREE.Vector2(0.55, 20.4),
    new THREE.Vector2(0.18, 21.5), // Tailcone APU
  ];
  const fuseGeo = trackGeo(new THREE.LatheGeometry(fusePts, 20));
  fuseGeo.rotateX(Math.PI / 2); // -Z = nose
  const fuselage = new THREE.Mesh(fuseGeo, whiteMat);
  fuselage.position.y = 3.85;
  jet.add(fuselage);

  // Red airline belly cheatline stripe & cockpit windshield
  const cheat = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(2.14, 2.14, 26, 20, 1, true)), redMat);
  cheat.rotation.x = Math.PI / 2;
  cheat.position.set(0, 3.85, -1.5);
  cheat.scale.set(1.005, 1, 0.14);
  const cockpit = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(1.58, 1.88, 1.4, 14, 1, true, -0.9, 1.8)), glassMat);
  cockpit.rotation.x = Math.PI / 2;
  cockpit.position.set(0, 4.42, -18.1);
  jet.add(cheat, cockpit);

  // Swept beveled main wings + upturned winglets (L & R)
  const wingShape = new THREE.Shape();
  wingShape.moveTo(0, -4.5);
  wingShape.lineTo(17.5, 4.8);
  wingShape.lineTo(17.5, 6.4);
  wingShape.lineTo(0, 3.2);
  wingShape.closePath();
  const wingGeo = trackGeo(
    new THREE.ExtrudeGeometry(wingShape, { depth: 0.48, bevelEnabled: true, bevelThickness: 0.14, bevelSize: 0.1, bevelSegments: 1 }),
  );
  wingGeo.rotateX(Math.PI / 2);

  const wingletGeo = trackGeo(new THREE.BoxGeometry(0.18, 2.35, 1.45));
  const nacelleGeo = trackGeo(new THREE.CylinderGeometry(1.18, 1.06, 4.4, 16));
  nacelleGeo.rotateX(Math.PI / 2);
  const fanIntakeGeo = trackGeo(new THREE.CylinderGeometry(0.95, 0.95, 0.2, 14));
  fanIntakeGeo.rotateX(Math.PI / 2);
  const pylonGeo = trackGeo(new THREE.BoxGeometry(0.32, 1.45, 2.6));

  for (const s of [-1, 1]) {
    const wg = new THREE.Group();
    wg.position.set(s * 1.4, 3.15, -1.2);
    wg.rotation.z = s * 0.085; // Natural upward wing dihedral
    const wMesh = new THREE.Mesh(wingGeo, whiteMat);
    if (s < 0) wMesh.scale.x = -1;
    const wl = new THREE.Mesh(wingletGeo, redMat);
    wl.position.set(s * 17.5, 1.12, 5.5);
    wl.rotation.z = s * -0.22;
    wl.rotation.y = s * 0.18;
    // Underwing turbofan engine nacelle + pylon
    const eng = new THREE.Mesh(nacelleGeo, metalMat);
    eng.position.set(s * 5.8, -1.25, -1.2);
    const fan = new THREE.Mesh(fanIntakeGeo, tireMat);
    fan.position.set(s * 5.8, -1.25, -3.35);
    const pylon = new THREE.Mesh(pylonGeo, whiteMat);
    pylon.position.set(s * 5.8, -0.35, -0.8);
    wg.add(wMesh, wl, eng, fan, pylon);
    jet.add(wg);
  }

  // Swept vertical tail fin (crimson Nepal flag accent!)
  const finShape = new THREE.Shape();
  finShape.moveTo(0, 0);
  finShape.lineTo(5.6, 0);
  finShape.lineTo(8.8, 7.6);
  finShape.lineTo(6.4, 7.6);
  finShape.closePath();
  const finGeo = trackGeo(new THREE.ExtrudeGeometry(finShape, { depth: 0.34, bevelEnabled: true, bevelThickness: 0.08, bevelSize: 0.06, bevelSegments: 1 }));
  finGeo.rotateY(Math.PI / 2);
  finGeo.translate(-0.17, 0, 0);
  const vFin = new THREE.Mesh(finGeo, redMat);
  vFin.position.set(0, 5.15, 12.2);
  jet.add(vFin);

  // Swept horizontal stabilizers
  const hShape = new THREE.Shape();
  hShape.moveTo(0, -1.6);
  hShape.lineTo(6.6, 1.5);
  hShape.lineTo(6.6, 2.7);
  hShape.lineTo(0, 1.4);
  hShape.closePath();
  const hGeo = trackGeo(new THREE.ExtrudeGeometry(hShape, { depth: 0.24, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.05, bevelSegments: 1 }));
  hGeo.rotateX(Math.PI / 2);
  for (const s of [-1, 1]) {
    const hs = new THREE.Mesh(hGeo, whiteMat);
    hs.position.set(s * 0.8, 4.35, 16.4);
    if (s < 0) hs.scale.x = -1;
    jet.add(hs);
  }

  // Tricycle landing gear struts + rubber tires seated cleanly on y = 0 tarmac
  const strutGeo = trackGeo(new THREE.CylinderGeometry(0.16, 0.14, 2.6, 8));
  const tireGeo = trackGeo(new THREE.CylinderGeometry(0.58, 0.58, 0.36, 12));
  tireGeo.rotateZ(Math.PI / 2);
  for (const [gx, gz] of [
    [0, -15.2],
    [-3.1, 1.6],
    [3.1, 1.6],
  ]) {
    const strut = new THREE.Mesh(strutGeo, metalMat);
    strut.position.set(gx, 1.55, gz);
    const tL = new THREE.Mesh(tireGeo, tireMat);
    tL.position.set(gx - 0.32, 0.58, gz);
    const tR = new THREE.Mesh(tireGeo, tireMat);
    tR.position.set(gx + 0.32, 0.58, gz);
    jet.add(strut, tL, tR);
  }

  return jet;
}

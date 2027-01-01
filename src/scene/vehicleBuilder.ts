import * as THREE from 'three';
import type { ProceduralTextureSet } from './textures';
import { buildSportsCar, PAINT_FINISHES, type CarRig, type PaintFinish, type WheelRig } from './carBuilder';
import { getVehicleSpec, type VehicleId } from '../world/vehicleCatalog';

interface LoftStation {
  z: number;
  floorY: number;
  lowW: number;
  midY: number;
  midW: number;
  beltY: number;
  beltW: number;
  topY: number;
  topW: number;
}

/**
 * Smooth multi-station indexed lofted hull (identical studio-quality technique to carBuilder.ts).
 * Zero faceting, zero boxiness, silky continuous vertex normals & sculpted automotive tumblehome!
 */
function buildLoftedHull(stations: LoftStation[], crown = 0.032, ringSegs = 40): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const profilePoint = (st: LoftStation, u: number): [number, number] => {
    const isRight = u <= 0.5;
    const half = isRight ? u * 2 : (1 - u) * 2;
    const sign = isRight ? 1 : -1;

    let x = 0;
    let y = st.floorY;
    if (half < 0.14) {
      const t = half / 0.14;
      x = t * st.lowW;
      y = st.floorY;
    } else if (half < 0.42) {
      const t = (half - 0.14) / 0.28;
      x = st.lowW + (st.midW - st.lowW) * Math.sin(t * (Math.PI / 2));
      y = st.floorY + (st.midY - st.floorY) * t;
    } else if (half < 0.72) {
      const t = (half - 0.42) / 0.3;
      x = st.midW + (st.beltW - st.midW) * Math.pow(t, 1.15);
      y = st.midY + (st.beltY - st.midY) * t;
    } else {
      const t = (half - 0.72) / 0.28;
      const ease = Math.sin(t * (Math.PI / 2));
      x = st.beltW * (1 - ease) + st.topW * ease * 0.42;
      if (t > 0.45) {
        const ct = (t - 0.45) / 0.55;
        x = st.topW * (1 - ct);
      }
      y = st.beltY + (st.topY - st.beltY) * ease + Math.sin(t * Math.PI) * crown;
    }
    return [sign * x, y];
  };

  for (let i = 0; i < stations.length; i++) {
    const st = stations[i];
    const vCoord = i / (stations.length - 1);
    for (let j = 0; j <= ringSegs; j++) {
      const u = j / ringSegs;
      const [px, py] = profilePoint(st, u);
      positions.push(px, py, st.z);
      uvs.push(u, vCoord);
    }
  }

  const stride = ringSegs + 1;
  for (let i = 0; i < stations.length - 1; i++) {
    for (let j = 0; j < ringSegs; j++) {
      const a = i * stride + j;
      const b = a + 1;
      const c = (i + 1) * stride + j;
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }

  const capRing = (stationIdx: number, dirZ: -1 | 1) => {
    const st = stations[stationIdx];
    const centerIdx = positions.length / 3;
    positions.push(0, (st.floorY + st.topY) * 0.5, st.z);
    uvs.push(0.5, 0.5);
    const base = stationIdx * stride;
    for (let j = 0; j < ringSegs; j++) {
      const a = base + j;
      const b = base + j + 1;
      if (dirZ === 1) {
        indices.push(centerIdx, a, b);
      } else {
        indices.push(centerIdx, b, a);
      }
    }
  };
  capRing(0, -1);
  capRing(stations.length - 1, 1);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function makeWheelRig(
  posX: number,
  posZ: number,
  radius: number,
  width: number,
  isFront: boolean,
  isOffroad: boolean,
  spokeCount: number,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  tireMat: THREE.Material,
  rimMat: THREE.Material,
  caliperMat: THREE.Material,
  barrelMat: THREE.Material,
  rotorMap: THREE.Texture,
  trackMat: <T extends THREE.Material>(m: T) => T,
  isSoftwareGl: boolean,
): WheelRig {
  const isLeft = posX < 0;
  const outerSign = isLeft ? -1 : 1;
  const pivot = new THREE.Group();
  pivot.position.set(posX, radius, posZ);

  const camberGroup = new THREE.Group();
  pivot.add(camberGroup);

  const spinGroup = new THREE.Group();
  camberGroup.add(spinGroup);

  const hw = width * 0.5;
  const rimR = isOffroad ? radius * 0.55 : radius * 0.72;
  const pts = [
    new THREE.Vector2(rimR, -hw * 0.92),
    new THREE.Vector2(rimR + 0.035, -hw * 1.03),
    new THREE.Vector2(radius - (isOffroad ? 0.025 : 0.014), -hw * 0.99),
    new THREE.Vector2(radius, -hw * 0.78),
    new THREE.Vector2(radius, hw * 0.78),
    new THREE.Vector2(radius - (isOffroad ? 0.025 : 0.014), hw * 0.99),
    new THREE.Vector2(rimR + 0.035, hw * 1.03),
    new THREE.Vector2(rimR, hw * 0.92),
  ];
  const tireGeo = trackGeo(new THREE.LatheGeometry(pts, 32));
  tireGeo.rotateZ(Math.PI / 2);
  const tireMesh = new THREE.Mesh(tireGeo, tireMat);
  tireMesh.castShadow = !isSoftwareGl;
  spinGroup.add(tireMesh);

  if (isOffroad) {
    const lugGeo = trackGeo(new THREE.BoxGeometry(width * 0.88, 0.024, 0.064));
    for (let i = 0; i < 20; i++) {
      const a = (i / 20) * Math.PI * 2;
      const lug = new THREE.Mesh(lugGeo, tireMat);
      lug.position.set(0, Math.cos(a) * (radius - 0.004), Math.sin(a) * (radius - 0.004));
      lug.rotation.x = a;
      spinGroup.add(lug);
    }
  }

  const barrelGeo = trackGeo(new THREE.CylinderGeometry(rimR, rimR, width * 0.9, 28, 1, true));
  barrelGeo.rotateZ(Math.PI / 2);
  spinGroup.add(new THREE.Mesh(barrelGeo, barrelMat));

  const lipGeo = trackGeo(new THREE.TorusGeometry(rimR * 0.97, isOffroad ? 0.022 : 0.016, 10, 28));
  lipGeo.rotateY(Math.PI / 2);
  const lip = new THREE.Mesh(lipGeo, rimMat);
  lip.position.x = outerSign * (hw * 0.9);
  spinGroup.add(lip);

  const rotorMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: rotorMap,
      color: 0xc2cad6,
      metalness: 0.9,
      roughness: 0.24,
      emissive: new THREE.Color(0xff3c00),
      emissiveIntensity: 0,
    }),
  );
  const rotorGeo = trackGeo(new THREE.CylinderGeometry(rimR * 0.78, rimR * 0.78, 0.036, 22));
  rotorGeo.rotateZ(Math.PI / 2);
  const rotor = new THREE.Mesh(rotorGeo, rotorMat);
  rotor.position.x = outerSign * (width * 0.14);
  spinGroup.add(rotor);

  const caliper = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.088, 0.18, 0.1)), caliperMat);
  caliper.position.set(outerSign * (width * 0.22), 0.04, isFront ? 0.15 : -0.15);
  camberGroup.add(caliper);

  const spokeGeo = trackGeo(
    new THREE.BoxGeometry(0.022, rimR * 0.94, isOffroad ? 0.056 : spokeCount >= 10 ? 0.024 : 0.042),
  );
  for (let i = 0; i < spokeCount; i++) {
    const a = (i / spokeCount) * Math.PI * 2;
    const sp = new THREE.Mesh(spokeGeo, rimMat);
    sp.position.set(outerSign * (width * 0.4), Math.cos(a) * rimR * 0.45, Math.sin(a) * rimR * 0.45);
    sp.rotation.x = a;
    spinGroup.add(sp);
  }
  const hubGeo = trackGeo(new THREE.CylinderGeometry(rimR * 0.22, rimR * 0.26, 0.06, 16));
  hubGeo.rotateZ(Math.PI / 2);
  const hub = new THREE.Mesh(hubGeo, rimMat);
  hub.position.x = outerSign * (width * 0.43);
  spinGroup.add(hub);

  const capGeo = trackGeo(new THREE.CylinderGeometry(rimR * 0.11, rimR * 0.11, 0.075, 10));
  capGeo.rotateZ(Math.PI / 2);
  const cap = new THREE.Mesh(capGeo, caliperMat);
  cap.position.x = outerSign * (width * 0.45);
  spinGroup.add(cap);

  return { pivot, spinGroup, camberGroup, rotorMat };
}

function addSideMirror(
  parent: THREE.Group,
  x: number,
  y: number,
  z: number,
  paintMat: THREE.Material,
  darkMat: THREE.Material,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
): void {
  const s = Math.sign(x);
  const stalk = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.16, 0.04, 0.07)), darkMat);
  stalk.position.set(x, y - 0.03, z);
  stalk.rotation.z = s * 0.35;
  const housing = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.17, 0.095, 0.13)), paintMat);
  housing.position.set(x + s * 0.09, y + 0.01, z + 0.03);
  housing.rotation.y = s * -0.2;
  parent.add(stalk, housing);
}

function addWheelWellBacking(
  parent: THREE.Group,
  wheelX: number,
  wheelZ: number,
  radius: number,
  wellMat: THREE.Material,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
): void {
  // Sized strictly smaller than wheel radius & inset inward so it never pokes through sloped hoods/fenders
  const wellGeo = trackGeo(new THREE.CylinderGeometry(radius * 0.86, radius * 0.86, 0.26, 20));
  wellGeo.rotateZ(Math.PI / 2);
  const well = new THREE.Mesh(wellGeo, wellMat);
  well.position.set(Math.sign(wheelX) * (Math.abs(wheelX) - 0.22), radius - 0.02, wheelZ);
  parent.add(well);
}

function buildCustomVehicle(
  id: Exclude<VehicleId, 'm4'>,
  textures: ProceduralTextureSet,
  isSoftwareGl: boolean,
): CarRig {
  const spec = getVehicleSpec(id);
  const root = new THREE.Group();
  const chassisGroup = new THREE.Group();
  root.add(chassisGroup);

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  const initialFinish = PAINT_FINISHES.find((p) => p.id === spec.defaultPaintId) ?? PAINT_FINISHES[0];
  const basePaintColor = new THREE.Color(spec.defaultPaintHex);
  const paintMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: basePaintColor.clone(),
      metalness: id === 'defender' ? 0.62 : initialFinish.metalness,
      roughness: id === 'defender' ? 0.24 : 0.15,
      clearcoat: id === 'defender' ? 0.8 : 1.0,
      clearcoatRoughness: 0.03,
      envMapIntensity: 1.75,
    }),
  );
  const carbonMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x161a21,
      map: textures.carbonMap,
      bumpMap: textures.carbonBump,
      bumpScale: 0.008,
      metalness: 0.35,
      roughness: 0.22,
      clearcoat: 0.95,
      envMapIntensity: 1.45,
    }),
  );
  const glossBlackMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x0b0e13,
      metalness: 0.32,
      roughness: 0.18,
      clearcoat: 0.95,
      envMapIntensity: 1.4,
    }),
  );
  const matteTrimMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x14171d,
      metalness: 0.12,
      roughness: 0.72,
    }),
  );
  // Deep glossy smoked automotive glass (solid-looking dark tint!)
  const glassMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x070d16,
      metalness: 0.32,
      roughness: 0.05,
      clearcoat: 1.0,
      clearcoatRoughness: 0.02,
      envMapIntensity: 2.3,
    }),
  );
  const tireMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x14171c,
      roughness: id === 'defender' ? 0.94 : 0.8,
      metalness: 0.05,
      bumpMap: textures.tireBump,
      bumpScale: id === 'defender' ? 0.03 : 0.015,
    }),
  );
  const barrelMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x0e1117, metalness: 0.45, roughness: 0.46, side: THREE.DoubleSide }));
  const rimColor = id === 'gt3' ? 0x1d2330 : id === 'huracan' ? 0xd8a84e : id === 'defender' ? 0x262d38 : 0xd6dee9;
  const rimMat = trackMat(new THREE.MeshStandardMaterial({ color: rimColor, metalness: 0.92, roughness: 0.17, envMapIntensity: 1.65 }));
  const calColor = id === 'gt3' ? 0xf59e0b : id === 'huracan' ? 0xe11d48 : id === 'defender' ? 0x10b981 : 0xef4444;
  const caliperMat = trackMat(new THREE.MeshStandardMaterial({ color: calColor, metalness: 0.52, roughness: 0.24 }));
  const chromeMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.95, roughness: 0.14 }));
  const plateMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.35, metalness: 0.1 }));

  const drlMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xf8fbff }));
  const drlRMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xf8fbff }));
  const amberMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xffaa22 }));
  const tailMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xff1633 }));
  const flameMat = trackMat(
    new THREE.MeshBasicMaterial({ color: 0xff8a22, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  const flames: THREE.Mesh[] = [];
  const headSpotL = new THREE.SpotLight(0xeef6ff, 0, 58, Math.PI / 5.0, 0.45, 1.3);
  const headSpotR = new THREE.SpotLight(0xeef6ff, 0, 58, Math.PI / 5.0, 0.45, 1.3);
  const fireLight = new THREE.PointLight(0xff5500, 0, 14, 1.6);

  // Soft grounded contact shadow underneath tires
  const shadow = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(spec.halfWidth * 2.8, spec.halfLength * 2.45)),
    trackMat(new THREE.MeshBasicMaterial({ map: textures.contactShadowMap, transparent: true, opacity: 0.88, depthWrite: false })),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.02;
  root.add(shadow);

  const wingPivot = new THREE.Group();
  chassisGroup.add(wingPivot);

  let wheelX = 0.91;
  let wheelFrontZ = -1.36;
  let wheelRearZ = 1.36;
  let spokeCount = 10;

  if (id === 'defender') {
    // =========================================================================
    // LAND ROVER DEFENDER 110 4x4 — Smooth Lofted Body + Upright Glasshouse
    // =========================================================================
    wheelX = 0.96;
    wheelFrontZ = -1.48;
    wheelRearZ = 1.48;
    spokeCount = 6;

    // Lower SUV body (separate from glasshouse!)
    const lowerGeo = trackGeo(
      buildLoftedHull(
        [
          { z: -2.24, floorY: 0.56, lowW: 0.82, midY: 0.92, midW: 0.93, beltY: 1.24, beltW: 0.88, topY: 1.28, topW: 0.78 },
          { z: -1.96, floorY: 0.5, lowW: 0.89, midY: 0.94, midW: 0.98, beltY: 1.3, beltW: 0.93, topY: 1.33, topW: 0.84 },
          { z: -1.1, floorY: 0.48, lowW: 0.9, midY: 0.96, midW: 0.99, beltY: 1.34, beltW: 0.95, topY: 1.36, topW: 0.86 },
          { z: 0.0, floorY: 0.48, lowW: 0.9, midY: 0.96, midW: 0.99, beltY: 1.34, beltW: 0.95, topY: 1.35, topW: 0.88 },
          { z: 1.2, floorY: 0.48, lowW: 0.9, midY: 0.96, midW: 0.99, beltY: 1.34, beltW: 0.95, topY: 1.35, topW: 0.88 },
          { z: 2.02, floorY: 0.52, lowW: 0.88, midY: 0.94, midW: 0.97, beltY: 1.32, beltW: 0.92, topY: 1.34, topW: 0.84 },
          { z: 2.24, floorY: 0.58, lowW: 0.82, midY: 0.92, midW: 0.92, beltY: 1.26, beltW: 0.86, topY: 1.29, topW: 0.78 },
        ],
        0.015,
        36,
      ),
    );
    const lower = new THREE.Mesh(lowerGeo, paintMat);
    lower.castShadow = !isSoftwareGl;
    chassisGroup.add(lower);

    // Crisp upright Defender 110 upper cabin frame (painted exterior + flush recessed dark glass — ZERO windshield X-crease or protruding tabs!)
    const upperFrame = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(1.7, 0.64, 2.86)),
      paintMat,
    );
    upperFrame.position.set(0, 1.65, 0.6);
    upperFrame.castShadow = !isSoftwareGl;
    chassisGroup.add(upperFrame);

    // Flush chamfered front brow & rear roof cap matching the painted frame
    const roofCap = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.66, 0.07, 2.84)), paintMat);
    roofCap.position.set(0, 1.985, 0.6);
    chassisGroup.add(roofCap);

    // Clean flat tilted front windshield glass pane (no triangle-fan pinch!)
    const fGlass = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(1.52, 0.66)), glassMat);
    fGlass.position.set(0, 1.66, -0.9);
    fGlass.rotation.order = 'YXZ';
    fGlass.rotation.y = Math.PI;
    fGlass.rotation.x = -0.24; // In YXZ, local +Y leans toward local -Z which after Ry(PI) is world +Z (backward!)
    chassisGroup.add(fGlass);

    // Solid angled cabin cowl wedge behind windshield so there's zero gap at the bottom corners
    const cowlWedge = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.66, 0.62, 0.18)), paintMat);
    cowlWedge.position.set(0, 1.63, -0.84);
    cowlWedge.rotation.x = 0.24;
    chassisGroup.add(cowlWedge);

    // Smooth painted A-pillar trim framing the windshield left & right
    for (const s of [-1, 1]) {
      const aPillar = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.11, 0.72, 0.16)), paintMat);
      aPillar.position.set(s * 0.805, 1.65, -0.86);
      aPillar.rotation.x = 0.24;
      chassisGroup.add(aPillar);
    }

    // Flush rear tailgate window glass
    const rGlass = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(1.42, 0.5)), glassMat);
    rGlass.position.set(0, 1.66, 2.036);
    chassisGroup.add(rGlass);

    // Flush panoramic dark side glass panes framed cleanly inside body-colored pillars
    for (const s of [-1, 1]) {
      const sideGlass = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(2.68, 0.46)), glassMat);
      sideGlass.position.set(s * 0.854, 1.66, 0.6);
      sideGlass.rotation.y = s * (Math.PI / 2);
      chassisGroup.add(sideGlass);

      // Flush gloss-black B/C dividers sitting tightly against the side glass plane
      for (const pz of [0.12, 1.02]) {
        const pillar = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.016, 0.48, 0.085)), glossBlackMat);
        pillar.position.set(s * 0.856, 1.66, pz);
        chassisGroup.add(pillar);
      }

      // Chunky black wheel arch flares
      for (const fz of [wheelFrontZ, wheelRearZ]) {
        const archGeo = trackGeo(new THREE.TorusGeometry(0.49, 0.072, 10, 20, Math.PI));
        archGeo.rotateY(Math.PI / 2);
        const arch = new THREE.Mesh(archGeo, matteTrimMat);
        arch.position.set(s * 0.95, 0.5, fz);
        chassisGroup.add(arch);
      }
      // Rock sliders & aluminum side sill
      const slider = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.22, 0.08, 2.0)), matteTrimMat);
      slider.position.set(s * 0.96, 0.44, 0);
      const sill = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.18, 0.035, 1.94)), chromeMat);
      sill.position.set(s * 0.97, 0.485, 0);
      chassisGroup.add(slider, sill);

      addSideMirror(chassisGroup, s * 0.93, 1.4, -0.78, paintMat, matteTrimMat, trackGeo);
    }

    // Expedition snorkel snug along right A-pillar (leaning backward +0.24)
    const snorkel = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.036, 0.042, 0.78, 12)), matteTrimMat);
    snorkel.position.set(0.89, 1.59, -0.85);
    snorkel.rotation.x = 0.24;
    chassisGroup.add(snorkel);

    // Classic slatted grille + glowing halo LED round headlights + sleek rectangular bullbar
    const grilleBg = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.12, 0.3, 0.07)), matteTrimMat);
    grilleBg.position.set(0, 1.0, -2.23);
    chassisGroup.add(grilleBg);
    for (let i = 0; i < 3; i++) {
      const slat = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.04, 0.035, 0.08)), glossBlackMat);
      slat.position.set(0, 0.92 + i * 0.085, -2.24);
      chassisGroup.add(slat);
    }
    for (const s of [-1, 1]) {
      const bezel = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.145, 0.145, 0.08, 20)), glossBlackMat);
      bezel.rotation.x = Math.PI / 2;
      bezel.position.set(s * 0.68, 1.01, -2.22);
      const lens = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.105, 0.105, 0.095, 18)), s < 0 ? drlMat : drlRMat);
      lens.rotation.x = Math.PI / 2;
      lens.position.set(s * 0.68, 1.01, -2.24);
      const blinker = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.12, 0.055, 0.05)), amberMat);
      blinker.position.set(s * 0.68, 0.82, -2.24);
      for (const ty of [1.1, 0.91]) {
        const tl = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.12, 0.12, 0.06)), tailMat);
        tl.position.set(s * 0.76, ty, 2.24);
        chassisGroup.add(tl);
      }
      chassisGroup.add(bezel, lens, blinker);
    }

    // Crisp rectangular steel winch bumper + sleek A-bar + skid plate
    const bumper = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.94, 0.24, 0.2)), matteTrimMat);
    bumper.position.set(0, 0.62, -2.26);
    const barTop = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.12, 0.055, 0.06)), matteTrimMat);
    barTop.position.set(0, 0.96, -2.35);
    for (const s of [-1, 1]) {
      const post = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.055, 0.34, 0.06)), matteTrimMat);
      post.position.set(s * 0.52, 0.79, -2.35);
      post.rotation.z = s * -0.14;
      chassisGroup.add(post);
    }
    const skid = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.02, 0.2, 0.32)), chromeMat);
    skid.position.set(0, 0.46, -2.18);
    skid.rotation.x = 0.5;
    chassisGroup.add(bumper, barTop, skid);

    // Low-profile expedition roof rack + LED lightbar + cargo case
    for (const s of [-1, 1]) {
      const rail = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.05, 0.075, 2.38)), matteTrimMat);
      rail.position.set(s * 0.72, 2.08, 0.62);
      chassisGroup.add(rail);
    }
    for (const rz of [-0.46, 0.22, 0.9, 1.58]) {
      const cross = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.46, 0.036, 0.055)), matteTrimMat);
      cross.position.set(0, 2.07, rz);
      chassisGroup.add(cross);
    }
    const cargo = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.0, 0.16, 0.88)), matteTrimMat);
    cargo.position.set(0.14, 2.15, 1.12);
    const lightbar = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.12, 0.068, 0.085)), drlMat);
    lightbar.position.set(0, 2.07, -0.54);
    chassisGroup.add(cargo, lightbar);

    // Rear spare wheel & cover
    const spareTire = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.4, 0.4, 0.24, 24)), tireMat);
    spareTire.rotation.x = Math.PI / 2;
    spareTire.position.set(0, 1.22, 2.34);
    const spareCover = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.28, 0.28, 0.26, 20)), paintMat);
    spareCover.rotation.x = Math.PI / 2;
    spareCover.position.set(0, 1.22, 2.36);
    const plateRear = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.4, 0.095, 0.03)), plateMat);
    plateRear.position.set(-0.62, 0.7, 2.25);
    chassisGroup.add(spareTire, spareCover, plateRear);

    headSpotL.position.set(-0.68, 1.05, -2.3);
    headSpotR.position.set(0.68, 1.05, -2.3);
    fireLight.position.set(0, 1.4, -1.6);
  } else if (id === 'huracan') {
    // =========================================================================
    // HURACÁN STO V10 — Smooth Lofted Razor-Wedge + Tapered Glass Canopy
    // =========================================================================
    wheelX = 0.96;
    wheelFrontZ = -1.32;
    wheelRearZ = 1.32;
    spokeCount = 10;

    // Silky low-slung sculpted wedge lower hull (NO roof baked in!)
    const lowerGeo = trackGeo(
      buildLoftedHull(
        [
          { z: -2.22, floorY: 0.16, lowW: 0.88, midY: 0.28, midW: 0.94, beltY: 0.36, beltW: 0.88, topY: 0.38, topW: 0.76 },
          { z: -1.86, floorY: 0.15, lowW: 0.95, midY: 0.36, midW: 1.01, beltY: 0.56, beltW: 0.95, topY: 0.59, topW: 0.84 },
          { z: -1.32, floorY: 0.15, lowW: 0.93, midY: 0.42, midW: 1.03, beltY: 0.72, beltW: 0.98, topY: 0.74, topW: 0.86 },
          { z: -0.68, floorY: 0.16, lowW: 0.9, midY: 0.44, midW: 0.96, beltY: 0.76, beltW: 0.93, topY: 0.77, topW: 0.84 },
          { z: 0.45, floorY: 0.16, lowW: 0.92, midY: 0.46, midW: 1.02, beltY: 0.8, beltW: 0.97, topY: 0.82, topW: 0.86 },
          { z: 1.32, floorY: 0.16, lowW: 0.95, midY: 0.48, midW: 1.04, beltY: 0.84, beltW: 0.99, topY: 0.86, topW: 0.86 },
          { z: 1.98, floorY: 0.19, lowW: 0.92, midY: 0.46, midW: 0.98, beltY: 0.8, beltW: 0.93, topY: 0.82, topW: 0.8 },
          { z: 2.2, floorY: 0.24, lowW: 0.84, midY: 0.46, midW: 0.92, beltY: 0.74, beltW: 0.86, topY: 0.76, topW: 0.74 },
        ],
        0.025,
        40,
      ),
    );
    const lower = new THREE.Mesh(lowerGeo, paintMat);
    lower.castShadow = !isSoftwareGl;
    chassisGroup.add(lower);

    // Sleek cab-forward smoked glass canopy sitting cleanly ON TOP of the wedge beltline!
    const canopyGeo = trackGeo(
      buildLoftedHull(
        [
          { z: -1.12, floorY: 0.66, lowW: 0.78, midY: 0.74, midW: 0.74, beltY: 0.82, beltW: 0.68, topY: 0.84, topW: 0.6 },
          { z: -0.42, floorY: 0.72, lowW: 0.82, midY: 0.9, midW: 0.76, beltY: 1.06, beltW: 0.64, topY: 1.09, topW: 0.56 },
          { z: 0.26, floorY: 0.74, lowW: 0.81, midY: 0.92, midW: 0.75, beltY: 1.06, beltW: 0.63, topY: 1.08, topW: 0.54 },
          { z: 0.98, floorY: 0.78, lowW: 0.78, midY: 0.86, midW: 0.72, beltY: 0.92, beltW: 0.64, topY: 0.94, topW: 0.56 },
          { z: 1.66, floorY: 0.8, lowW: 0.68, midY: 0.84, midW: 0.62, beltY: 0.86, beltW: 0.56, topY: 0.88, topW: 0.48 },
        ],
        0.02,
        32,
      ),
    );
    chassisGroup.add(new THREE.Mesh(canopyGeo, glassMat));

    // STO roof scoop + shark-fin engine cover spine (no sharp overhanging rectangular lid!)
    const scoop = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.28, 0.11, 0.56)), carbonMat);
    scoop.position.set(0, 1.11, 0.24);
    const sharkFin = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.05, 0.22, 1.04)), carbonMat);
    sharkFin.position.set(0, 0.96, 1.24);
    sharkFin.rotation.x = -0.18;
    chassisGroup.add(scoop, sharkFin);

    // Side carbon intake blades, side skirts & aero mirrors
    for (const s of [-1, 1]) {
      const blade = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.11, 0.36, 0.62)), carbonMat);
      blade.position.set(s * 0.96, 0.5, 0.44);
      blade.rotation.y = s * -0.16;
      const intakeDark = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.09, 0.28, 0.46)), glossBlackMat);
      intakeDark.position.set(s * 0.95, 0.49, 0.54);
      const skirt = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.18, 0.05, 1.98)), carbonMat);
      skirt.position.set(s * 0.96, 0.17, 0);
      chassisGroup.add(blade, intakeDark, skirt);
      addSideMirror(chassisGroup, s * 0.86, 0.8, -0.58, carbonMat, glossBlackMat, trackGeo);
    }

    // Front splitter, rear diffuser, Y-LED lights & dual high center exhausts
    const splitter = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.04, 0.045, 0.42)), carbonMat);
    splitter.position.set(0, 0.14, -2.06);
    const diffuser = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.86, 0.22, 0.26)), carbonMat);
    diffuser.position.set(0, 0.26, 2.12);
    for (const s of [-1, 1]) {
      const hlBar = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.42, 0.055, 0.16)), s < 0 ? drlMat : drlRMat);
      hlBar.position.set(s * 0.62, 0.57, -1.86);
      hlBar.rotation.set(0.32, -s * 0.3, 0);
      const intakeF = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.48, 0.14, 0.08)), glossBlackMat);
      intakeF.position.set(s * 0.58, 0.26, -2.2);
      const tlBar = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.56, 0.055, 0.06)), tailMat);
      tlBar.position.set(s * 0.6, 0.66, 2.18);
      const tlDiag = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.18, 0.042, 0.06)), tailMat);
      tlDiag.position.set(s * 0.4, 0.7, 2.18);
      tlDiag.rotation.z = s * -0.5;
      chassisGroup.add(hlBar, intakeF, tlBar, tlDiag);
    }
    const rearGrille = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.7, 0.24, 0.06)), glossBlackMat);
    rearGrille.position.set(0, 0.64, 2.15);
    const plateR = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.42, 0.1, 0.03)), plateMat);
    plateR.position.set(0, 0.46, 2.19);
    chassisGroup.add(splitter, diffuser, rearGrille, plateR);

    // Tall swan-neck GT carbon wing
    wingPivot.position.set(0, 0.78, 1.94);
    const wingBlade = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.02, 0.042, 0.36)), carbonMat);
    wingBlade.position.set(0, 0.36, 0.12);
    wingBlade.rotation.x = 0.08;
    for (const s of [-1, 1]) {
      const strut = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.045, 0.38, 0.16)), glossBlackMat);
      strut.position.set(s * 0.56, 0.19, 0.04);
      strut.rotation.x = 0.24;
      const ep = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.03, 0.28, 0.44)), paintMat);
      ep.position.set(s * 1.0, 0.34, 0.12);
      wingPivot.add(strut, ep);
    }
    wingPivot.add(wingBlade);

    const pipeGeo = trackGeo(new THREE.CylinderGeometry(0.068, 0.068, 0.2, 16));
    pipeGeo.rotateX(Math.PI / 2);
    const flameGeo = trackGeo(new THREE.ConeGeometry(0.072, 0.46, 10));
    flameGeo.rotateX(Math.PI / 2);
    for (const px of [-0.18, 0.18]) {
      const p = new THREE.Mesh(pipeGeo, chromeMat);
      p.position.set(px, 0.64, 2.2);
      const f = new THREE.Mesh(flameGeo, flameMat);
      f.position.set(px, 0.64, 2.52);
      chassisGroup.add(p, f);
      flames.push(f);
    }
    headSpotL.position.set(-0.68, 0.6, -2.2);
    headSpotR.position.set(0.68, 0.6, -2.2);
    fireLight.position.set(0, 1.0, 0.9);
  } else if (id === 'gt3') {
    // =========================================================================
    // PORSCHE 911 GT3 RS — Wide Smooth Lofted Body + Teardrop Glasshouse
    // =========================================================================
    wheelX = 0.94;
    wheelFrontZ = -1.3;
    wheelRearZ = 1.3;
    spokeCount = 10;

    // Iconic curvy 911 lower body (cinched waist, wide rear hips, sleek hood!)
    const lowerGeo = trackGeo(
      buildLoftedHull(
        [
          { z: -2.18, floorY: 0.18, lowW: 0.84, midY: 0.34, midW: 0.92, beltY: 0.48, beltW: 0.86, topY: 0.5, topW: 0.74 },
          { z: -1.82, floorY: 0.16, lowW: 0.9, midY: 0.44, midW: 0.98, beltY: 0.68, beltW: 0.92, topY: 0.66, topW: 0.78 },
          { z: -1.28, floorY: 0.16, lowW: 0.91, midY: 0.48, midW: 1.0, beltY: 0.78, beltW: 0.94, topY: 0.74, topW: 0.8 },
          { z: -0.58, floorY: 0.17, lowW: 0.88, midY: 0.48, midW: 0.94, beltY: 0.84, beltW: 0.9, topY: 0.84, topW: 0.82 },
          { z: 0.5, floorY: 0.17, lowW: 0.9, midY: 0.5, midW: 0.98, beltY: 0.86, beltW: 0.94, topY: 0.86, topW: 0.84 },
          { z: 1.3, floorY: 0.18, lowW: 0.94, midY: 0.52, midW: 1.04, beltY: 0.9, beltW: 0.98, topY: 0.88, topW: 0.84 },
          { z: 1.94, floorY: 0.22, lowW: 0.88, midY: 0.5, midW: 0.96, beltY: 0.82, beltW: 0.9, topY: 0.82, topW: 0.78 },
          { z: 2.16, floorY: 0.26, lowW: 0.8, midY: 0.48, midW: 0.88, beltY: 0.74, beltW: 0.82, topY: 0.76, topW: 0.72 },
        ],
        0.024,
        40,
      ),
    );
    const lower = new THREE.Mesh(lowerGeo, paintMat);
    lower.castShadow = !isSoftwareGl;
    chassisGroup.add(lower);

    // Classic Porsche teardrop smoked glasshouse wrapping smoothly onto the wide hips!
    const cabinGeo = trackGeo(
      buildLoftedHull(
        [
          { z: -0.96, floorY: 0.72, lowW: 0.8, midY: 0.82, midW: 0.76, beltY: 0.9, beltW: 0.7, topY: 0.92, topW: 0.62 },
          { z: -0.46, floorY: 0.78, lowW: 0.82, midY: 1.0, midW: 0.76, beltY: 1.18, beltW: 0.64, topY: 1.22, topW: 0.56 },
          { z: 0.28, floorY: 0.82, lowW: 0.82, midY: 1.02, midW: 0.76, beltY: 1.2, beltW: 0.64, topY: 1.23, topW: 0.56 },
          { z: 1.08, floorY: 0.84, lowW: 0.78, midY: 0.94, midW: 0.7, beltY: 1.0, beltW: 0.6, topY: 1.02, topW: 0.52 },
          { z: 1.62, floorY: 0.82, lowW: 0.66, midY: 0.86, midW: 0.6, beltY: 0.88, beltW: 0.54, topY: 0.9, topW: 0.46 },
        ],
        0.022,
        32,
      ),
    );
    chassisGroup.add(new THREE.Mesh(cabinGeo, glassMat));

    for (const s of [-1, 1]) {
      // Sculpted oval Porsche LED headlights resting cleanly on the sloped nose!
      const bezel = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.14, 0.14, 0.06, 20)), glossBlackMat);
      bezel.rotation.x = Math.PI / 2 - 0.68;
      bezel.position.set(s * 0.66, 0.635, -1.84);
      const lamp = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.105, 0.105, 0.075, 18)), s < 0 ? drlMat : drlRMat);
      lamp.rotation.x = Math.PI / 2 - 0.68;
      lamp.position.set(s * 0.66, 0.648, -1.85);
      // Carbon side skirt & rear hip gill
      const skirt = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.16, 0.05, 1.98)), carbonMat);
      skirt.position.set(s * 0.94, 0.18, 0);
      const gill = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.05, 0.24, 0.34)), glossBlackMat);
      gill.position.set(s * 0.96, 0.54, 0.72);
      chassisGroup.add(bezel, lamp, skirt, gill);
      addSideMirror(chassisGroup, s * 0.86, 0.84, -0.58, paintMat, glossBlackMat, trackGeo);
    }

    // Front splitter, intake mouth, full-width crimson LED lightbar, diffuser
    const splitter = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.94, 0.05, 0.32)), carbonMat);
    splitter.position.set(0, 0.16, -2.08);
    const mouth = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.38, 0.15, 0.08)), glossBlackMat);
    mouth.position.set(0, 0.28, -2.16);
    const lightBarHousing = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.8, 0.1, 0.06)), glossBlackMat);
    lightBarHousing.position.set(0, 0.68, 2.13);
    const lightBar = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.72, 0.045, 0.075)), tailMat);
    lightBar.position.set(0, 0.68, 2.145);
    const diffuser = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.8, 0.2, 0.26)), carbonMat);
    diffuser.position.set(0, 0.26, 2.09);
    const plateR = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.42, 0.1, 0.03)), plateMat);
    plateR.position.set(0, 0.46, 2.15);
    chassisGroup.add(splitter, mouth, lightBarHousing, lightBar, diffuser, plateR);

    // Tall swan-neck RS carbon wing
    wingPivot.position.set(0, 0.84, 1.9);
    const wingBlade = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.98, 0.048, 0.38)), carbonMat);
    wingBlade.position.set(0, 0.48, 0.12);
    wingBlade.rotation.x = 0.06;
    for (const s of [-1, 1]) {
      const upright = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.048, 0.52, 0.2)), glossBlackMat);
      upright.position.set(s * 0.48, 0.26, 0.02);
      upright.rotation.x = 0.2;
      const ep = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.03, 0.3, 0.46)), paintMat);
      ep.position.set(s * 0.99, 0.46, 0.12);
      wingPivot.add(upright, ep);
    }
    wingPivot.add(wingBlade);

    const pipeGeo = trackGeo(new THREE.CylinderGeometry(0.062, 0.062, 0.22, 14));
    pipeGeo.rotateX(Math.PI / 2);
    const flameGeo = trackGeo(new THREE.ConeGeometry(0.065, 0.38, 10));
    flameGeo.rotateX(Math.PI / 2);
    for (const px of [-0.14, 0.14]) {
      const p = new THREE.Mesh(pipeGeo, chromeMat);
      p.position.set(px, 0.26, 2.16);
      const f = new THREE.Mesh(flameGeo, flameMat);
      f.position.set(px, 0.26, 2.46);
      chassisGroup.add(p, f);
      flames.push(f);
    }
    headSpotL.position.set(-0.68, 0.65, -2.15);
    headSpotR.position.set(0.68, 0.65, -2.15);
    fireLight.position.set(0, 1.0, 1.3);
  } else {
    // =========================================================================
    // TOYOTA SUPRA MK4 — Smooth Lofted Long-Hood JDM Legend + Hoop Wing
    // =========================================================================
    wheelX = 0.9;
    wheelFrontZ = -1.32;
    wheelRearZ = 1.32;
    spokeCount = 5;

    const lowerGeo = trackGeo(
      buildLoftedHull(
        [
          { z: -2.2, floorY: 0.2, lowW: 0.82, midY: 0.38, midW: 0.9, beltY: 0.56, beltW: 0.84, topY: 0.58, topW: 0.72 },
          { z: -1.8, floorY: 0.18, lowW: 0.88, midY: 0.44, midW: 0.96, beltY: 0.69, beltW: 0.9, topY: 0.72, topW: 0.78 },
          { z: -1.2, floorY: 0.18, lowW: 0.88, midY: 0.46, midW: 0.97, beltY: 0.76, beltW: 0.92, topY: 0.79, topW: 0.82 },
          { z: -0.35, floorY: 0.18, lowW: 0.87, midY: 0.46, midW: 0.95, beltY: 0.8, beltW: 0.91, topY: 0.82, topW: 0.82 },
          { z: 0.55, floorY: 0.18, lowW: 0.88, midY: 0.48, midW: 0.98, beltY: 0.82, beltW: 0.93, topY: 0.84, topW: 0.84 },
          { z: 1.32, floorY: 0.19, lowW: 0.9, midY: 0.5, midW: 1.0, beltY: 0.84, beltW: 0.95, topY: 0.86, topW: 0.82 },
          { z: 1.98, floorY: 0.22, lowW: 0.86, midY: 0.48, midW: 0.94, beltY: 0.8, beltW: 0.88, topY: 0.8, topW: 0.76 },
          { z: 2.18, floorY: 0.26, lowW: 0.78, midY: 0.48, midW: 0.86, beltY: 0.74, beltW: 0.8, topY: 0.76, topW: 0.7 },
        ],
        0.025,
        40,
      ),
    );
    const lower = new THREE.Mesh(lowerGeo, paintMat);
    lower.castShadow = !isSoftwareGl;
    chassisGroup.add(lower);

    // Bubble fastback smoked glasshouse sitting cleanly on the long hood!
    const cabinGeo = trackGeo(
      buildLoftedHull(
        [
          { z: -0.68, floorY: 0.74, lowW: 0.8, midY: 0.82, midW: 0.76, beltY: 0.88, beltW: 0.7, topY: 0.9, topW: 0.62 },
          { z: -0.18, floorY: 0.78, lowW: 0.8, midY: 0.98, midW: 0.74, beltY: 1.16, beltW: 0.62, topY: 1.19, topW: 0.54 },
          { z: 0.58, floorY: 0.8, lowW: 0.79, midY: 0.98, midW: 0.72, beltY: 1.14, beltW: 0.6, topY: 1.17, topW: 0.52 },
          { z: 1.38, floorY: 0.8, lowW: 0.74, midY: 0.88, midW: 0.66, beltY: 0.92, beltW: 0.58, topY: 0.94, topW: 0.5 },
          { z: 1.78, floorY: 0.78, lowW: 0.64, midY: 0.82, midW: 0.58, beltY: 0.84, beltW: 0.52, topY: 0.86, topW: 0.44 },
        ],
        0.022,
        32,
      ),
    );
    chassisGroup.add(new THREE.Mesh(cabinGeo, glassMat));

    // Clean fastback glasshouse silhouette (no flat overhanging rectangular lid!)
    // Front intercooler mouth + chin lip + rear diffuser
    const mouth = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.14, 0.2, 0.1)), glossBlackMat);
    mouth.position.set(0, 0.31, -2.18);
    const ic = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.96, 0.15, 0.12)), chromeMat);
    ic.position.set(0, 0.31, -2.19);
    const lip = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.86, 0.05, 0.3)), glossBlackMat);
    lip.position.set(0, 0.18, -2.08);
    const diffuser = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.78, 0.2, 0.24)), matteTrimMat);
    diffuser.position.set(0, 0.26, 2.1);
    const plateR = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.42, 0.1, 0.03)), plateMat);
    plateR.position.set(0, 0.46, 2.16);
    chassisGroup.add(mouth, ic, lip, diffuser, plateR);

    for (const s of [-1, 1]) {
      const hlBox = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.42, 0.1, 0.13)), glossBlackMat);
      hlBox.position.set(s * 0.58, 0.65, -1.96);
      hlBox.rotation.set(0.28, -s * 0.24, 0);
      const hlBeam = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.32, 0.06, 0.15)), s < 0 ? drlMat : drlRMat);
      hlBeam.position.set(s * 0.58, 0.655, -1.975);
      hlBeam.rotation.set(0.28, -s * 0.24, 0);

      const tlHousing = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.56, 0.14, 0.06)), glossBlackMat);
      tlHousing.position.set(s * 0.54, 0.66, 2.14);
      chassisGroup.add(hlBox, hlBeam, tlHousing);
      for (const offset of [-0.14, 0.12]) {
        const ring = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.054, 0.054, 0.075, 16)), tailMat);
        ring.rotation.x = Math.PI / 2;
        ring.position.set(s * (0.54 + offset * 0.72), 0.66, 2.16);
        chassisGroup.add(ring);
      }
      const skirt = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.15, 0.055, 1.98)), paintMat);
      skirt.position.set(s * 0.92, 0.19, 0);
      chassisGroup.add(skirt);
      addSideMirror(chassisGroup, s * 0.86, 0.84, -0.34, paintMat, glossBlackMat, trackGeo);
    }

    // Iconic tall curved Supra MK4 hoop wing
    wingPivot.position.set(0, 0.76, 1.92);
    const hoopGeo = trackGeo(new THREE.TorusGeometry(0.84, 0.072, 12, 28, Math.PI));
    const hoop = new THREE.Mesh(hoopGeo, paintMat);
    hoop.scale.set(1.02, 0.54, 1.65);
    hoop.position.set(0, 0.02, 0.02);
    wingPivot.add(hoop);

    // Angled titanium cannon exhaust
    const cannon = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.082, 0.082, 0.28, 18)), chromeMat);
    cannon.rotation.x = Math.PI / 2;
    cannon.rotation.z = -0.14;
    cannon.position.set(0.46, 0.28, 2.18);
    const flameGeo = trackGeo(new THREE.ConeGeometry(0.088, 0.48, 10));
    flameGeo.rotateX(Math.PI / 2);
    const f = new THREE.Mesh(flameGeo, flameMat);
    f.position.set(0.46, 0.28, 2.52);
    flames.push(f);
    chassisGroup.add(cannon, f);

    headSpotL.position.set(-0.62, 0.62, -2.2);
    headSpotR.position.set(0.62, 0.62, -2.2);
    fireLight.position.set(0, 1.1, -1.5);
  }

  for (const wx of [-wheelX, wheelX]) {
    for (const wz of [wheelFrontZ, wheelRearZ]) {
      addWheelWellBacking(chassisGroup, wx, wz, spec.wheelRadius, matteTrimMat, trackGeo);
    }
  }

  headSpotL.target.position.set(-0.62, 0.0, -28);
  headSpotR.target.position.set(0.62, 0.0, -28);
  chassisGroup.add(headSpotL, headSpotL.target, headSpotR, headSpotR.target, fireLight);

  const isOffroad = id === 'defender';
  const wW = isOffroad ? 0.36 : 0.32;
  const wheels = {
    fl: makeWheelRig(-wheelX, wheelFrontZ, spec.wheelRadius, wW, true, isOffroad, spokeCount, trackGeo, tireMat, rimMat, caliperMat, barrelMat, textures.rotorMap, trackMat, isSoftwareGl),
    fr: makeWheelRig(wheelX, wheelFrontZ, spec.wheelRadius, wW, true, isOffroad, spokeCount, trackGeo, tireMat, rimMat, caliperMat, barrelMat, textures.rotorMap, trackMat, isSoftwareGl),
    rl: makeWheelRig(-wheelX, wheelRearZ, spec.wheelRadius, wW + 0.02, false, isOffroad, spokeCount, trackGeo, tireMat, rimMat, caliperMat, barrelMat, textures.rotorMap, trackMat, isSoftwareGl),
    rr: makeWheelRig(wheelX, wheelRearZ, spec.wheelRadius, wW + 0.02, false, isOffroad, spokeCount, trackGeo, tireMat, rimMat, caliperMat, barrelMat, textures.rotorMap, trackMat, isSoftwareGl),
  };
  root.add(wheels.fl.pivot, wheels.fr.pivot, wheels.rl.pivot, wheels.rr.pivot);

  const _scratch = new THREE.Vector3();

  const setPaint = (finish: PaintFinish) => {
    basePaintColor.set(finish.hex);
    paintMat.color.copy(basePaintColor);
    paintMat.metalness = id === 'defender' ? Math.max(0.4, finish.metalness * 0.85) : finish.metalness;
    paintMat.roughness = id === 'defender' ? Math.max(0.24, finish.roughness) : Math.min(0.18, finish.roughness);
    paintMat.clearcoat = id === 'defender' ? 0.8 : finish.clearcoat;
  };

  const updateVisuals: CarRig['updateVisuals'] = (p) => {
    root.position.set(p.x, p.y + spec.rideHeightOffset, p.z);
    root.rotation.set(0, p.heading, 0);

    const d = p.damage;
    chassisGroup.position.set(0, p.heaveM - d.front * 0.055, 0);
    chassisGroup.rotation.set(p.pitchRad + d.front * 0.026 - d.rear * 0.022, 0, p.rollRad + (d.right - d.left) * 0.032);

    const dmgFactor = 1 - (1 - d.integrity / 100) * 0.24;
    paintMat.color.copy(basePaintColor).multiplyScalar(dmgFactor);

    wingPivot.visible = spec.hasSpoiler && !d.wingDetached;
    wingPivot.rotation.x = id === 'gt3' || id === 'huracan' ? p.wingRad * 0.45 : p.wingRad * 0.25;

    wheels.fl.pivot.rotation.y = p.steer;
    wheels.fr.pivot.rotation.y = p.steer;
    wheels.fl.camberGroup.rotation.z = d.left * 0.24;
    wheels.fr.camberGroup.rotation.z = -d.right * 0.24;
    wheels.fl.spinGroup.rotation.x = -p.wheelAngleRad;
    wheels.fr.spinGroup.rotation.x = -p.wheelAngleRad;
    wheels.rl.spinGroup.rotation.x = -p.wheelAngleRad;
    wheels.rr.spinGroup.rotation.x = -p.wheelAngleRad;

    const heatGlow = p.rotorHeat > 0.25 ? (p.rotorHeat - 0.25) * 2.1 : 0;
    wheels.fl.rotorMat.emissiveIntensity = heatGlow;
    wheels.fr.rotorMat.emissiveIntensity = heatGlow;
    wheels.rl.rotorMat.emissiveIntensity = heatGlow * 0.8;
    wheels.rr.rotorMat.emissiveIntensity = heatGlow * 0.8;

    const flickerL = d.headlightLeftBroken ? (Math.sin(p.simTime * 37) > 0.45 ? 0.35 : 0.0) : 1.0;
    const flickerR = d.headlightRightBroken ? (Math.sin(p.simTime * 43 + 1.2) > 0.55 ? 0.25 : 0.0) : 1.0;
    drlMat.color.setHex(flickerL > 0.1 ? 0xf8fbff : 0x1e293b);
    drlRMat.color.setHex(flickerR > 0.1 ? 0xf8fbff : 0x1e293b);
    headSpotL.intensity = p.isNight ? 55 * p.headlights * flickerL : 0;
    headSpotR.intensity = p.isNight ? 55 * p.headlights * flickerR : 0;

    tailMat.color.setHex(p.brakeLight > 0.3 ? 0xff223d : 0xd9112b);

    const showFlame = (p.throttle > 0.7 && p.rpm > spec.maxRpm * 0.78) || Boolean(p.boostActive);
    flameMat.color.setHex(p.boostActive ? 0x38bdf8 : 0xff8a22);
    flameMat.opacity = showFlame ? (p.boostActive ? 0.9 : 0.48 + 0.3 * Math.sin(p.simTime * 58)) : 0;
    const fScale = p.boostActive ? 1.9 : 1.0;
    for (const f of flames) {
      f.scale.set(fScale * 0.85, fScale * 0.85, fScale * (0.7 + 0.55 * Math.abs(Math.sin(p.simTime * 71))));
    }

    fireLight.intensity = d.onFire ? 18 + Math.sin(p.simTime * 29) * 8 : 0;
  };

  return {
    root,
    chassisGroup,
    wingPivot,
    wheels,
    paintMat,
    setPaint,
    updateVisuals,
    getWorldHoodPos: (target) => chassisGroup.localToWorld(target.copy(_scratch.set(0, id === 'defender' ? 1.4 : 0.82, -1.6))),
    getWorldRearWheelPos: (isLeft, target) =>
      (isLeft ? wheels.rl.pivot : wheels.rr.pivot).localToWorld(target.copy(_scratch.set(0, -spec.wheelRadius + 0.05, 0))),
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}

export function buildVehicleById(
  id: VehicleId,
  textures: ProceduralTextureSet,
  isSoftwareGl: boolean,
): CarRig {
  if (id === 'm4') {
    return buildSportsCar(textures, isSoftwareGl);
  }
  return buildCustomVehicle(id, textures, isSoftwareGl);
}

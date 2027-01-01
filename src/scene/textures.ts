import * as THREE from 'three';

export interface ProceduralTextureSet {
  asphaltMap: THREE.CanvasTexture;
  asphaltBump: THREE.CanvasTexture;
  asphaltRough: THREE.CanvasTexture;
  curbMap: THREE.CanvasTexture;
  terrainMap: THREE.CanvasTexture;
  terrainBump: THREE.CanvasTexture;
  barkMap: THREE.CanvasTexture;
  pineBranchMap: THREE.CanvasTexture;
  broadleafBranchMap: THREE.CanvasTexture;
  carbonMap: THREE.CanvasTexture;
  carbonBump: THREE.CanvasTexture;
  tireBump: THREE.CanvasTexture;
  rotorMap: THREE.CanvasTexture;
  contactShadowMap: THREE.CanvasTexture;
  tireShadowMap: THREE.CanvasTexture;
  particleMap: THREE.CanvasTexture;
  studioFloorMap: THREE.CanvasTexture;
  brickBuildingMap: THREE.CanvasTexture;
  terracottaBuildingMap: THREE.CanvasTexture;
  creamBuildingMap: THREE.CanvasTexture;
  modernBuildingMap: THREE.CanvasTexture;
  buildingRoughMap: THREE.CanvasTexture;
  modernRoughMap: THREE.CanvasTexture;
  buddhaEyesMap: THREE.CanvasTexture;
  prayerFlagMap: THREE.CanvasTexture;
  dispose: () => void;
}

function seededRand(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function createFacadeSet(
  baseHex: string,
  trimHex: string,
  windowDarkHex: string,
  windowSkyHex: string,
  litHex: string,
  seed: number,
  isNewari: boolean,
  isModern: boolean,
): { color: HTMLCanvasElement; rough: HTMLCanvasElement } {
  const w = 512;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  const rc = document.createElement('canvas');
  rc.width = w;
  rc.height = h;
  const rCtx = rc.getContext('2d')!;

  const rand = seededRand(seed);

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, w, h);

  // Masonry / concrete walls start rough (#e2 = ~0.88 roughness)
  rCtx.fillStyle = isModern ? '#9a9a9a' : '#e4e4e4';
  rCtx.fillRect(0, 0, w, h);

  // Subtle horizontal concrete slab courses & weathering streaks
  for (let y = 0; y < h; y += 10) {
    ctx.fillStyle = rand() > 0.5 ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.04)';
    ctx.fillRect(0, y, w, 2);
  }
  for (let i = 0; i < 180; i++) {
    const sx = rand() * w;
    const sy = rand() * h;
    ctx.fillStyle = 'rgba(0,0,0,0.035)';
    ctx.fillRect(sx, sy, 4 + rand() * 8, 22 + rand() * 48);
  }

  if (isNewari) {
    for (let i = 0; i < 1800; i++) {
      const bx = Math.floor(rand() * 64) * 8;
      const by = Math.floor(rand() * 64) * 8;
      ctx.fillStyle = rand() > 0.5 ? 'rgba(48,14,10,0.18)' : 'rgba(218,125,90,0.14)';
      ctx.fillRect(bx, by, 7, 4);
    }
  }

  const rows = 4;
  const cols = isModern ? 5 : 4;
  const cellW = w / cols;
  const cellH = h / rows;

  for (let r = 0; r < rows; r++) {
    const fy = r * cellH;
    // Floor slab / concrete ledge with subtle shadow underneath
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.fillRect(0, fy + cellH - 12, w, 4);
    ctx.fillStyle = trimHex;
    ctx.fillRect(0, fy + cellH - 16, w, 8);

    for (let col = 0; col < cols; col++) {
      const padX = isModern ? 10 : 22;
      const padY = isModern ? 18 : 26;
      const wx = col * cellW + padX;
      const wy = fy + padY;
      const ww = cellW - padX * 2;
      const wh = cellH - padY * 2 - 4;

      // Exterior recess shadow + sill
      ctx.fillStyle = 'rgba(0,0,0,0.34)';
      ctx.fillRect(wx - 6, wy - 6, ww + 12, wh + 10);
      ctx.fillStyle = trimHex;
      ctx.fillRect(wx - 4, wy - 4, ww + 8, wh + 8);

      // Glossy glass roughness (#26 = ~0.15 roughness so glass reflects sky/sun!)
      rCtx.fillStyle = '#242424';
      rCtx.fillRect(wx, wy, ww, wh);

      const isLit = rand() > 0.68;
      if (isLit) {
        const g = ctx.createLinearGradient(wx, wy, wx, wy + wh);
        g.addColorStop(0, '#ffe9b8');
        g.addColorStop(1, litHex);
        ctx.fillStyle = g;
      } else {
        const g = ctx.createLinearGradient(wx, wy, wx + ww, wy + wh);
        g.addColorStop(0, windowSkyHex);
        g.addColorStop(0.55, windowDarkHex);
        g.addColorStop(1, '#090d14');
        ctx.fillStyle = g;
      }
      ctx.fillRect(wx, wy, ww, wh);

      // Subtle interior curtain/blind variation for depth
      if (!isLit && rand() > 0.4) {
        ctx.fillStyle = 'rgba(255,255,255,0.06)';
        ctx.fillRect(wx + 2, wy + 2, ww * (0.3 + rand() * 0.4), wh * 0.55);
      }

      // Mullion dividers
      ctx.fillStyle = trimHex;
      ctx.fillRect(wx + ww / 2 - 2, wy, 4, wh);
      ctx.fillRect(wx, wy + wh * 0.46, ww, 3);
      if (isNewari) {
        // Traditional carved wooden lintel & sill
        ctx.fillRect(wx - 10, wy - 10, ww + 20, 6);
        ctx.fillRect(wx - 8, wy + wh + 4, ww + 16, 6);
      }
    }
  }

  return { color: c, rough: rc };
}

function createFoliageCardCanvas(kind: 'pine' | 'broadleaf', seed: number): HTMLCanvasElement {
  const s = 256;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  const rand = seededRand(seed);
  ctx.clearRect(0, 0, s, s);

  // Central woody stem + secondary twigs
  ctx.strokeStyle = '#3b281c';
  ctx.lineWidth = 7;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(128, 248);
  ctx.lineTo(128, 42);
  ctx.stroke();

  if (kind === 'pine') {
    for (let b = 0; b < 9; b++) {
      const y = 215 - b * 20;
      const spread = (9 - b * 0.65) * 11;
      for (const dir of [-1, 1]) {
        ctx.strokeStyle = '#3e291c';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(128, y);
        ctx.lineTo(128 + dir * spread * 0.8, y - 20);
        ctx.stroke();
      }
    }
    // Layered dark interior needles -> sunlit outer needle tips
    for (let layer = 0; layer < 2; layer++) {
      const count = layer === 0 ? 520 : 480;
      for (let i = 0; i < count; i++) {
        const tier = rand();
        const py = 24 + tier * 204;
        const maxW = 24 + tier * 96;
        const px = 128 + (rand() - 0.5) * 2 * maxW;
        const distNorm = Math.abs(px - 128) / (maxW || 1);
        const angle = (px < 128 ? -0.9 : 0.9) + (rand() - 0.5) * 1.1;
        const len = 11 + rand() * 14;
        const shade = layer === 0 ? 0.65 : 0.95 + (1 - tier) * 0.25 - distNorm * 0.1;
        const r = Math.round((24 + rand() * 18) * shade);
        const g = Math.round((68 + rand() * 34) * shade);
        const bCol = Math.round((32 + rand() * 16) * shade);
        ctx.strokeStyle = `rgb(${r},${g},${bCol})`;
        ctx.lineWidth = layer === 0 ? 2.6 : 1.9;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px + Math.sin(angle) * len, py - Math.cos(angle) * len);
        ctx.stroke();
      }
    }
  } else {
    // Broadleaf Pipal / Banyan organic clusters
    for (let b = 0; b < 7; b++) {
      const ang = (b / 7) * Math.PI - Math.PI * 0.95;
      ctx.strokeStyle = '#3c2a1e';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(128, 180);
      ctx.lineTo(128 + Math.cos(ang) * 85, 130 + Math.sin(ang) * 75);
      ctx.stroke();
    }
    for (let i = 0; i < 420; i++) {
      const rad = Math.sqrt(rand()) * 102;
      const ang = rand() * Math.PI * 2;
      const lx = 128 + Math.cos(ang) * rad;
      const ly = 126 + Math.sin(ang) * rad * 0.92;
      const sunFactor = 0.68 + Math.max(0, (128 - ly) / 220) * 0.55;
      const r = Math.round((34 + rand() * 26) * sunFactor);
      const g = Math.round((86 + rand() * 44) * sunFactor);
      const bCol = Math.round((30 + rand() * 20) * sunFactor);
      ctx.fillStyle = `rgb(${r},${g},${bCol})`;
      ctx.save();
      ctx.translate(lx, ly);
      ctx.rotate(rand() * Math.PI);
      ctx.beginPath();
      ctx.ellipse(0, 0, 7 + rand() * 6, 4 + rand() * 3.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }
  return c;
}

export function createProceduralTextures(maxAnisotropy: number): ProceduralTextureSet {
  const aniso = Math.max(1, Math.min(16, maxAnisotropy));

  // 1. Photorealistic Kathmandu Asphalt (512x512) with aggregate grit, hairline tar cracks, and lane markings
  const roadW = 512;
  const roadH = 512;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = roadW;
  colorCanvas.height = roadH;
  const cCtx = colorCanvas.getContext('2d')!;
  const rand = seededRand(42);

  cCtx.fillStyle = '#20242b';
  cCtx.fillRect(0, 0, roadW, roadH);

  for (let i = 0; i < 32000; i++) {
    const x = Math.floor(rand() * roadW);
    const y = Math.floor(rand() * roadH);
    const v = 24 + Math.floor(rand() * 34);
    cCtx.fillStyle = `rgb(${v},${v + 1},${v + 3})`;
    cCtx.fillRect(x, y, rand() > 0.72 ? 2 : 1, rand() > 0.72 ? 2 : 1);
  }

  // Polished dark tire-wear tracks
  const drawTrack = (cx: number, w: number, alpha: number) => {
    const g = cCtx.createLinearGradient(cx - w, 0, cx + w, 0);
    g.addColorStop(0, 'rgba(6,7,10,0)');
    g.addColorStop(0.5, `rgba(6,7,10,${alpha})`);
    g.addColorStop(1, 'rgba(6,7,10,0)');
    cCtx.fillStyle = g;
    cCtx.fillRect(cx - w, 0, w * 2, roadH);
  };
  drawTrack(roadW * 0.27, 42, 0.44);
  drawTrack(roadW * 0.73, 42, 0.44);

  // Subtle weathered tar crack seams
  cCtx.strokeStyle = 'rgba(10,12,16,0.55)';
  cCtx.lineWidth = 1.4;
  for (let c = 0; c < 6; c++) {
    let cx = 60 + rand() * 392;
    let cy = rand() * 512;
    cCtx.beginPath();
    cCtx.moveTo(cx, cy);
    for (let s = 0; s < 10; s++) {
      cx += (rand() - 0.5) * 26;
      cy += 16 + rand() * 22;
      cCtx.lineTo(cx, cy);
    }
    cCtx.stroke();
  }

  // Clean outer white shoulder lines & center dashed yellow stripes
  cCtx.fillStyle = '#dde2ea';
  cCtx.fillRect(18, 0, 9, roadH);
  cCtx.fillRect(roadW - 27, 0, 9, roadH);
  cCtx.fillStyle = '#eab308';
  cCtx.fillRect(roadW / 2 - 5, 20, 10, 148);
  cCtx.fillRect(roadW / 2 - 5, 276, 10, 148);

  // 2. Asphalt Bump Map
  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = 256;
  bumpCanvas.height = 256;
  const bCtx = bumpCanvas.getContext('2d')!;
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, 256, 256);
  const randB = seededRand(101);
  for (let i = 0; i < 20000; i++) {
    const x = Math.floor(randB() * 256);
    const y = Math.floor(randB() * 256);
    const v = 82 + Math.floor(randB() * 124);
    bCtx.fillStyle = `rgb(${v},${v},${v})`;
    bCtx.fillRect(x, y, 2, 2);
  }

  // 3. Controlled Asphalt Roughness Map (matte sunlit aggregate with fine micro-grain)
  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = 256;
  roughCanvas.height = 256;
  const rCtx = roughCanvas.getContext('2d')!;
  rCtx.fillStyle = '#dcdcdc';
  rCtx.fillRect(0, 0, 256, 256);
  const randR = seededRand(202);
  for (let i = 0; i < 9000; i++) {
    const px = Math.floor(randR() * 256);
    const py = Math.floor(randR() * 256);
    const v = 196 + Math.floor(randR() * 52);
    rCtx.fillStyle = `rgb(${v},${v},${v})`;
    rCtx.fillRect(px, py, 2, 2);
  }

  // 3b. Concrete Sidewalk & Curb Stone Paver Texture
  const curbCanvas = document.createElement('canvas');
  curbCanvas.width = 256;
  curbCanvas.height = 256;
  const cbCtx = curbCanvas.getContext('2d')!;
  cbCtx.fillStyle = '#737982';
  cbCtx.fillRect(0, 0, 256, 256);
  const randCb = seededRand(303);
  for (let i = 0; i < 6500; i++) {
    const v = 96 + Math.floor(randCb() * 38);
    cbCtx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
    cbCtx.fillRect(randCb() * 256, randCb() * 256, 2, 2);
  }
  cbCtx.strokeStyle = 'rgba(28,32,38,0.45)';
  cbCtx.lineWidth = 2;
  for (let y = 0; y < 256; y += 64) {
    cbCtx.beginPath();
    cbCtx.moveTo(0, y);
    cbCtx.lineTo(256, y);
    cbCtx.stroke();
  }

  // 3c. Terrain Macro-Detail Albedo & Bump (removes plastic flat polygons from hills & fields!)
  const terCanvas = document.createElement('canvas');
  terCanvas.width = 512;
  terCanvas.height = 512;
  const trCtx = terCanvas.getContext('2d')!;
  trCtx.fillStyle = '#c8cec4';
  trCtx.fillRect(0, 0, 512, 512);
  const randTr = seededRand(404);
  // Soft organic soil/grass patches modulated over vertex colors
  for (let i = 0; i < 320; i++) {
    const px = randTr() * 512;
    const py = randTr() * 512;
    const rad = 12 + randTr() * 36;
    const g = trCtx.createRadialGradient(px, py, 2, px, py, rad);
    const bright = randTr() > 0.48;
    g.addColorStop(0, bright ? 'rgba(242,248,232,0.34)' : 'rgba(130,138,118,0.36)');
    g.addColorStop(1, 'rgba(200,206,196,0)');
    trCtx.fillStyle = g;
    trCtx.beginPath();
    trCtx.arc(px, py, rad, 0, Math.PI * 2);
    trCtx.fill();
  }
  for (let i = 0; i < 18000; i++) {
    const v = 148 + Math.floor(randTr() * 92);
    trCtx.fillStyle = `rgba(${v},${v + 4},${v - 4},0.32)`;
    trCtx.fillRect(randTr() * 512, randTr() * 512, 2, 2);
  }

  const terBumpCanvas = document.createElement('canvas');
  terBumpCanvas.width = 256;
  terBumpCanvas.height = 256;
  const tbCtx = terBumpCanvas.getContext('2d')!;
  tbCtx.fillStyle = '#808080';
  tbCtx.fillRect(0, 0, 256, 256);
  const randTb = seededRand(405);
  for (let i = 0; i < 12000; i++) {
    const v = 70 + Math.floor(randTb() * 116);
    tbCtx.fillStyle = `rgb(${v},${v},${v})`;
    tbCtx.fillRect(randTb() * 256, randTb() * 256, 2, 2);
  }

  // 3d. Organic Tree Bark + Cutout Foliage Cards
  const barkCanvas = document.createElement('canvas');
  barkCanvas.width = 128;
  barkCanvas.height = 256;
  const bkCtx = barkCanvas.getContext('2d')!;
  bkCtx.fillStyle = '#473326';
  bkCtx.fillRect(0, 0, 128, 256);
  const randBk = seededRand(406);
  for (let i = 0; i < 600; i++) {
    const x = randBk() * 128;
    const y = randBk() * 256;
    bkCtx.fillStyle = randBk() > 0.5 ? 'rgba(22,14,10,0.45)' : 'rgba(110,82,64,0.28)';
    bkCtx.fillRect(x, y, 2 + randBk() * 3, 18 + randBk() * 36);
  }
  const pineCardCanvas = createFoliageCardCanvas('pine', 701);
  const broadleafCardCanvas = createFoliageCardCanvas('broadleaf', 702);

  // 4. Carbon Fiber Twill Weave
  const cfCanvas = document.createElement('canvas');
  cfCanvas.width = 128;
  cfCanvas.height = 128;
  const cfCtx = cfCanvas.getContext('2d')!;
  cfCtx.fillStyle = '#111317';
  cfCtx.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 128; y += 8) {
    for (let x = 0; x < 128; x += 8) {
      const diag = ((x + y) / 8) % 2 === 0;
      const g = cfCtx.createLinearGradient(x, y, x + 8, y + 8);
      if (diag) {
        g.addColorStop(0, '#0e1014');
        g.addColorStop(0.5, '#2b313a');
        g.addColorStop(1, '#0e1014');
      } else {
        g.addColorStop(0, '#191d24');
        g.addColorStop(0.5, '#0c0e11');
        g.addColorStop(1, '#191d24');
      }
      cfCtx.fillStyle = g;
      cfCtx.fillRect(x, y, 8, 8);
    }
  }

  // 5. Tire Tread Bump Map
  const tireCanvas = document.createElement('canvas');
  tireCanvas.width = 256;
  tireCanvas.height = 512;
  const tCtx = tireCanvas.getContext('2d')!;
  tCtx.fillStyle = '#d0d0d0';
  tCtx.fillRect(0, 0, 256, 512);
  tCtx.fillStyle = '#1c1c1c';
  [54, 102, 154, 202].forEach((gx) => tCtx.fillRect(gx, 0, 10, 512));
  tCtx.strokeStyle = '#2e2e2e';
  tCtx.lineWidth = 4;
  for (let y = 0; y < 512; y += 24) {
    tCtx.beginPath();
    tCtx.moveTo(0, y);
    tCtx.lineTo(54, y + 14);
    tCtx.moveTo(256, y);
    tCtx.lineTo(202, y + 14);
    tCtx.moveTo(64, y + 6);
    tCtx.lineTo(100, y + 18);
    tCtx.moveTo(192, y + 6);
    tCtx.lineTo(156, y + 18);
    tCtx.stroke();
  }

  // 6. Cross-Drilled Brake Rotor Texture
  const rotCanvas = document.createElement('canvas');
  rotCanvas.width = 256;
  rotCanvas.height = 256;
  const rotCtx = rotCanvas.getContext('2d')!;
  rotCtx.fillStyle = '#8b919c';
  rotCtx.fillRect(0, 0, 256, 256);
  for (let r = 46; r < 126; r += 2) {
    const shade = 120 + Math.floor(Math.sin(r * 1.4) * 18);
    rotCtx.strokeStyle = `rgb(${shade},${shade + 2},${shade + 5})`;
    rotCtx.lineWidth = 1.5;
    rotCtx.beginPath();
    rotCtx.arc(128, 128, r, 0, Math.PI * 2);
    rotCtx.stroke();
  }
  rotCtx.fillStyle = '#14171c';
  for (let a = 0; a < 16; a++) {
    const baseAngle = (a / 16) * Math.PI * 2;
    for (let k = 0; k < 3; k++) {
      const radius = 68 + k * 20;
      const ang = baseAngle + k * 0.08;
      rotCtx.beginPath();
      rotCtx.arc(128 + Math.cos(ang) * radius, 128 + Math.sin(ang) * radius, 3.2, 0, Math.PI * 2);
      rotCtx.fill();
    }
  }
  rotCtx.fillStyle = '#20242c';
  rotCtx.beginPath();
  rotCtx.arc(128, 128, 48, 0, Math.PI * 2);
  rotCtx.fill();

  // 7. Soft Elliptical Body Contact Shadow
  const shCanvas = document.createElement('canvas');
  shCanvas.width = 256;
  shCanvas.height = 512;
  const shCtx = shCanvas.getContext('2d')!;
  const shGrad = shCtx.createRadialGradient(128, 256, 18, 128, 256, 224);
  shGrad.addColorStop(0, 'rgba(0,0,0,0.96)');
  shGrad.addColorStop(0.58, 'rgba(0,0,0,0.72)');
  shGrad.addColorStop(0.86, 'rgba(0,0,0,0.22)');
  shGrad.addColorStop(1, 'rgba(0,0,0,0)');
  shCtx.save();
  shCtx.scale(1, 2);
  shCtx.fillStyle = shGrad;
  shCtx.beginPath();
  shCtx.arc(128, 128, 114, 0, Math.PI * 2);
  shCtx.fill();
  shCtx.restore();

  // 8. Individual Tire Ground AO Shadow
  const tsCanvas = document.createElement('canvas');
  tsCanvas.width = 128;
  tsCanvas.height = 128;
  const tsCtx = tsCanvas.getContext('2d')!;
  const tsGrad = tsCtx.createRadialGradient(64, 64, 8, 64, 64, 58);
  tsGrad.addColorStop(0, 'rgba(0,0,0,0.92)');
  tsGrad.addColorStop(0.6, 'rgba(0,0,0,0.48)');
  tsGrad.addColorStop(1, 'rgba(0,0,0,0)');
  tsCtx.fillStyle = tsGrad;
  tsCtx.fillRect(0, 0, 128, 128);

  // 9. Soft Radial Smoke/Particle Disc
  const ptCanvas = document.createElement('canvas');
  ptCanvas.width = 64;
  ptCanvas.height = 64;
  const ptCtx = ptCanvas.getContext('2d')!;
  const ptGrad = ptCtx.createRadialGradient(32, 32, 2, 32, 32, 30);
  ptGrad.addColorStop(0, 'rgba(255,255,255,0.9)');
  ptGrad.addColorStop(0.45, 'rgba(225,232,240,0.42)');
  ptGrad.addColorStop(1, 'rgba(225,232,240,0)');
  ptCtx.fillStyle = ptGrad;
  ptCtx.fillRect(0, 0, 64, 64);

  // 10. Architectural Studio Floor
  const sfCanvas = document.createElement('canvas');
  sfCanvas.width = 512;
  sfCanvas.height = 512;
  const sfCtx = sfCanvas.getContext('2d')!;
  sfCtx.fillStyle = '#14171d';
  sfCtx.fillRect(0, 0, 512, 512);
  sfCtx.strokeStyle = 'rgba(255,255,255,0.055)';
  sfCtx.lineWidth = 2;
  for (let p = 0; p <= 512; p += 128) {
    sfCtx.beginPath();
    sfCtx.moveTo(p, 0);
    sfCtx.lineTo(p, 512);
    sfCtx.stroke();
    sfCtx.beginPath();
    sfCtx.moveTo(0, p);
    sfCtx.lineTo(512, p);
    sfCtx.stroke();
  }

  // 11. 512px Kathmandu Architectural Facades with reflective window roughness maps
  const brickSet = createFacadeSet('#88382c', '#291710', '#16202e', '#7498bd', '#ffd28a', 501, true, false);
  const terraSet = createFacadeSet('#b25938', '#331d14', '#162130', '#7ca0c4', '#ffe0a3', 502, true, false);
  const creamSet = createFacadeSet('#d6c9b4', '#47392e', '#1a2736', '#7ea3c8', '#ffdc96', 503, false, false);
  const modernSet = createFacadeSet('#4c5766', '#232a35', '#101d2e', '#8bb6de', '#c7e3ff', 504, false, true);

  // 12. Iconic Boudhanath & Swayambhunath Buddha Eyes Harmika Texture
  const eyeCanvas = document.createElement('canvas');
  eyeCanvas.width = 256;
  eyeCanvas.height = 256;
  const eCtx = eyeCanvas.getContext('2d')!;
  eCtx.fillStyle = '#f8f5ef';
  eCtx.fillRect(0, 0, 256, 256);
  eCtx.fillStyle = '#b91c1c';
  eCtx.fillRect(0, 0, 256, 22);
  eCtx.fillStyle = '#f59e0b';
  eCtx.fillRect(0, 22, 256, 12);
  eCtx.fillStyle = '#b91c1c';
  eCtx.beginPath();
  eCtx.arc(128, 72, 16, 0, Math.PI * 2);
  eCtx.fill();
  for (const ex of [72, 184]) {
    eCtx.fillStyle = '#ffffff';
    eCtx.strokeStyle = '#111827';
    eCtx.lineWidth = 7;
    eCtx.beginPath();
    eCtx.moveTo(ex - 42, 118);
    eCtx.quadraticCurveTo(ex, 84, ex + 42, 118);
    eCtx.quadraticCurveTo(ex, 148, ex - 42, 118);
    eCtx.fill();
    eCtx.stroke();
    eCtx.fillStyle = '#1e3a8a';
    eCtx.beginPath();
    eCtx.arc(ex, 116, 15, 0, Math.PI * 2);
    eCtx.fill();
    eCtx.fillStyle = '#09090b';
    eCtx.beginPath();
    eCtx.arc(ex, 116, 7, 0, Math.PI * 2);
    eCtx.fill();
  }
  eCtx.strokeStyle = '#111827';
  eCtx.lineWidth = 8;
  eCtx.lineCap = 'round';
  eCtx.beginPath();
  eCtx.arc(128, 162, 12, Math.PI, Math.PI * 2.65);
  eCtx.quadraticCurveTo(132, 212, 118, 226);
  eCtx.stroke();

  // 13. Tibetan / Nepali Five-Color Prayer Flag Banner
  const flagCanvas = document.createElement('canvas');
  flagCanvas.width = 256;
  flagCanvas.height = 32;
  const fCtx = flagCanvas.getContext('2d')!;
  const flagColors = ['#2563eb', '#f8fafc', '#dc2626', '#16a34a', '#eab308'];
  for (let i = 0; i < 10; i++) {
    fCtx.fillStyle = flagColors[i % flagColors.length];
    fCtx.fillRect(i * 25.6, 0, 22, 32);
  }

  const setup = (
    canvas: HTMLCanvasElement,
    isColor: boolean,
    repeatX = 1,
    repeatY = 1,
    wrap = true,
  ): THREE.CanvasTexture => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    if (wrap) {
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(repeatX, repeatY);
    }
    tex.anisotropy = aniso;
    tex.needsUpdate = true;
    return tex;
  };

  const asphaltMap = setup(colorCanvas, true, 1, 8, true);
  const asphaltBump = setup(bumpCanvas, false, 2, 16, true);
  const asphaltRough = setup(roughCanvas, false, 1, 8, true);
  const curbMap = setup(curbCanvas, true, 1, 24, true);
  const terrainMap = setup(terCanvas, true, 48, 48, true);
  const terrainBump = setup(terBumpCanvas, false, 64, 64, true);
  const barkMap = setup(barkCanvas, true, 1, 2, true);
  const pineBranchMap = setup(pineCardCanvas, true, 1, 1, false);
  const broadleafBranchMap = setup(broadleafCardCanvas, true, 1, 1, false);
  const carbonMap = setup(cfCanvas, true, 8, 8, true);
  const carbonBump = setup(cfCanvas, false, 8, 8, true);
  const tireBump = setup(tireCanvas, false, 1, 4, true);
  const rotorMap = setup(rotCanvas, true, 1, 1, false);
  const contactShadowMap = setup(shCanvas, true, 1, 1, false);
  const tireShadowMap = setup(tsCanvas, true, 1, 1, false);
  const particleMap = setup(ptCanvas, true, 1, 1, false);
  const studioFloorMap = setup(sfCanvas, true, 14, 14, true);
  const brickBuildingMap = setup(brickSet.color, true, 1, 1, true);
  const terracottaBuildingMap = setup(terraSet.color, true, 1, 1, true);
  const creamBuildingMap = setup(creamSet.color, true, 1, 1, true);
  const modernBuildingMap = setup(modernSet.color, true, 1, 1, true);
  const buildingRoughMap = setup(brickSet.rough, false, 1, 1, true);
  const modernRoughMap = setup(modernSet.rough, false, 1, 1, true);
  const buddhaEyesMap = setup(eyeCanvas, true, 1, 1, false);
  const prayerFlagMap = setup(flagCanvas, true, 3, 1, true);

  return {
    asphaltMap,
    asphaltBump,
    asphaltRough,
    curbMap,
    terrainMap,
    terrainBump,
    barkMap,
    pineBranchMap,
    broadleafBranchMap,
    carbonMap,
    carbonBump,
    tireBump,
    rotorMap,
    contactShadowMap,
    tireShadowMap,
    particleMap,
    studioFloorMap,
    brickBuildingMap,
    terracottaBuildingMap,
    creamBuildingMap,
    modernBuildingMap,
    buildingRoughMap,
    modernRoughMap,
    buddhaEyesMap,
    prayerFlagMap,
    dispose: () => {
      asphaltMap.dispose();
      asphaltBump.dispose();
      asphaltRough.dispose();
      curbMap.dispose();
      terrainMap.dispose();
      terrainBump.dispose();
      barkMap.dispose();
      pineBranchMap.dispose();
      broadleafBranchMap.dispose();
      carbonMap.dispose();
      carbonBump.dispose();
      tireBump.dispose();
      rotorMap.dispose();
      contactShadowMap.dispose();
      tireShadowMap.dispose();
      particleMap.dispose();
      studioFloorMap.dispose();
      brickBuildingMap.dispose();
      terracottaBuildingMap.dispose();
      creamBuildingMap.dispose();
      modernBuildingMap.dispose();
      buildingRoughMap.dispose();
      modernRoughMap.dispose();
      buddhaEyesMap.dispose();
      prayerFlagMap.dispose();
    },
  };
}

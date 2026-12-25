import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ELEVATION, FURNACE_AZIMUTH } from '../config/furnaceParams';
import type { QualityTier } from '../store/useFurnaceStore';
import { innerRadiusAt } from './furnaceProfile';
import { createSolidSectorGeometry, DEG } from './hollowRevolution';

export interface BurdenBuildOptions {
  phiStart: number;
  phiLength: number;
  yMin: number;
  yMax: number;
  quality: QualityTier;
}

export interface RadialBandSpec {
  kind: 'ore' | 'coke' | 'cohesive' | 'dripping';
  /** Normalized radial samples s in [0, 1] -> [yBottom, yTop]. */
  samples: Array<{ s: number; y0: number; y1: number }>;
}

export interface FurnaceBurdenBundle {
  ironOre: THREE.BufferGeometry;
  coke: THREE.BufferGeometry;
  cohesive: THREE.BufferGeometry;
  dripping: THREE.BufferGeometry;
  raceways: THREE.BufferGeometry;
  racewayCores: THREE.BufferGeometry;
  slagBath: THREE.BufferGeometry;
  ironBath: THREE.BufferGeometry;
  chargeStream: THREE.BufferGeometry;
  dispose: () => void;
}

const WALL_CLEARANCE = 0.055;

function safeInnerRadius(y: number): number {
  const yc = Math.min(ELEVATION.throatTop - 0.12, Math.max(ELEVATION.bottomTop + 0.02, y));
  return Math.max(0.2, innerRadiusAt(yc) - WALL_CLEARANCE);
}

/**
 * All radial profile bands of the internal blast-furnace column:
 * 1. Lumpy zone (+21.8 ~ +37.25m): alternating V-shaped ore & coke layers + central coke chimney
 * 2. Cohesive softening-melting zone (+15.9 ~ +23.2m): inverted-V semi-molten arches + coke slits
 * 3. Dripping zone & deadman (+11.20 ~ +16.6m): incandescent active coke & central deadman cone
 */
export function getBurdenBandSpecs(): RadialBandSpec[] {
  const specs: RadialBandSpec[] = [];
  const radialSteps = 9;

  // 1. Lumpy zone: 10 alternating V-shaped layers (5 coke, 5 iron ore).
  // Bell-less chute charging produces a dish/V profile higher at the wall and dipping at center,
  // with a central coke-rich throat chimney (s < 0.16).
  const layerCount = 10;
  const baseStart = 22.1;
  const baseEnd = 36.15;
  const dz = (baseEnd - baseStart) / layerCount;
  for (let k = 0; k < layerCount; k += 1) {
    const isOre = k % 2 === 1;
    const yCenter0 = baseStart + k * dz;
    const yCenter1 = yCenter0 + dz * (isOre ? 0.94 : 0.96);
    const dishAmp = 1.05 - k * 0.022;
    const sStart = isOre ? 0.15 : 0.0; // central coke window at s in [0, 0.15]
    const samples: Array<{ s: number; y0: number; y1: number }> = [];
    for (let i = 0; i <= radialSteps; i += 1) {
      const s = sStart + ((1 - sStart) * i) / radialSteps;
      const dish = dishAmp * Math.pow(s, 1.35) + 0.08 * Math.sin(s * Math.PI * 2);
      const y0 = Math.min(37.28, yCenter0 + dish);
      const y1 = Math.min(37.32, yCenter1 + dish);
      samples.push({ s, y0, y1: Math.max(y0 + 0.06, y1) });
    }
    specs.push({ kind: isOre ? 'ore' : 'coke', samples });
  }

  // Central coke enrichment column along the furnace axis through the lumpy & cohesive zones.
  specs.push({
    kind: 'coke',
    samples: [
      { s: 0.0, y0: 19.8, y1: 36.6 },
      { s: 0.08, y0: 19.9, y1: 36.65 },
      { s: 0.155, y0: 20.2, y1: 36.75 },
    ],
  });

  // 2. Inverted-V cohesive softening-melting arches (+16.0 ~ +22.9m) interleaved with coke slits.
  const archCount = 4;
  for (let a = 0; a < archCount; a += 1) {
    const sIn = 0.16 + a * 0.17;
    const sOut = Math.min(0.99, sIn + 0.25);
    const yPeak = 22.45 - a * 1.48;
    const yRoot = yPeak - 1.65;
    specs.push({
      kind: 'cohesive',
      samples: [
        { s: sIn, y0: yPeak - 0.55, y1: yPeak + 0.38 },
        { s: (sIn + sOut) * 0.5, y0: (yPeak + yRoot) * 0.5 - 0.48, y1: (yPeak + yRoot) * 0.5 + 0.42 },
        { s: sOut, y0: yRoot - 0.42, y1: yRoot + 0.36 },
      ],
    });
    if (a < archCount - 1) {
      // Permeable hot coke slit ("焦窗") tucked directly beneath each cohesive arch.
      specs.push({
        kind: 'coke',
        samples: [
          { s: sIn + 0.02, y0: yPeak - 1.08, y1: yPeak - 0.57 },
          { s: (sIn + sOut) * 0.5, y0: (yPeak + yRoot) * 0.5 - 0.98, y1: (yPeak + yRoot) * 0.5 - 0.50 },
          { s: sOut, y0: yRoot - 0.92, y1: yRoot - 0.44 },
        ],
      });
    }
  }

  // 3. Dripping zone & central deadman (+11.20 ~ +19.8m): incandescent coke bed.
  specs.push({
    kind: 'dripping',
    samples: [
      { s: 0.0, y0: 11.20, y1: 19.75 },
      { s: 0.28, y0: 11.20, y1: 18.8 },
      { s: 0.56, y0: 11.20, y1: 16.9 },
      { s: 0.78, y0: 11.20, y1: 15.35 },
      { s: 0.98, y0: 11.20, y1: 14.65 },
    ],
  });

  return specs;
}

/** Revolve a radially sampled band [y0(s), y1(s)] into a closed sector solid clipped to [yMin, yMax]. */
function revolveRadialBand(
  band: RadialBandSpec,
  phiStart: number,
  phiLength: number,
  yMin: number,
  yMax: number,
  azSegments: number,
): THREE.BufferGeometry | null {
  const clipped = band.samples
    .map((pt) => {
      const y0 = Math.max(yMin, pt.y0);
      const y1 = Math.min(yMax, pt.y1);
      const ym = (y0 + y1) * 0.5;
      const rWall = safeInnerRadius(ym);
      const r0 = pt.s * safeInnerRadius(y0);
      const r1 = pt.s * safeInnerRadius(y1);
      void rWall;
      return { s: pt.s, y0, y1, r0, r1 };
    });

  if (clipped.every((c) => c.y1 - c.y0 < 0.02)) return null;

  const isFull = Math.abs(phiLength - Math.PI * 2) < 1e-6;
  const n = Math.max(6, azSegments);
  const positions: number[] = [];
  const uvs: number[] = [];

  const pushTri = (
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number,
    uvScale = 0.24,
  ) => {
    positions.push(ax, ay, az, bx, by, bz, cx, cy, cz);
    uvs.push(
      (ax + az) * uvScale, ay * uvScale,
      (bx + bz) * uvScale, by * uvScale,
      (cx + cz) * uvScale, cy * uvScale,
    );
  };

  const pt3 = (a: number, r: number, y: number): [number, number, number] => [
    Math.cos(a) * r,
    y,
    Math.sin(a) * r,
  ];

  for (let ia = 0; ia < n; ia += 1) {
    const a0 = phiStart + (ia / n) * phiLength;
    const a1 = phiStart + ((ia + 1) / n) * phiLength;

    for (let k = 0; k < clipped.length - 1; k += 1) {
      const L = clipped[k];
      const R = clipped[k + 1];
      if (L.y1 - L.y0 < 0.01 && R.y1 - R.y0 < 0.01) continue;

      // Upper surface (+Y normal)
      const t00 = pt3(a0, L.r1, L.y1);
      const t10 = pt3(a1, L.r1, L.y1);
      const t01 = pt3(a0, R.r1, R.y1);
      const t11 = pt3(a1, R.r1, R.y1);
      if (L.r1 > 1e-5) pushTri(...t00, ...t01, ...t10);
      pushTri(...t10, ...t01, ...t11);

      // Lower surface (-Y normal)
      const b00 = pt3(a0, L.r0, L.y0);
      const b10 = pt3(a1, L.r0, L.y0);
      const b01 = pt3(a0, R.r0, R.y0);
      const b11 = pt3(a1, R.r0, R.y0);
      if (L.r0 > 1e-5) pushTri(...b00, ...b10, ...b01);
      pushTri(...b10, ...b11, ...b01);
    }

    // Inner boundary wall (if band does not start on the axis s=0)
    const first = clipped[0];
    if (first.s > 1e-4 && first.y1 - first.y0 > 0.01) {
      const ib0 = pt3(a0, first.r0, first.y0);
      const it0 = pt3(a0, first.r1, first.y1);
      const ib1 = pt3(a1, first.r0, first.y0);
      const it1 = pt3(a1, first.r1, first.y1);
      pushTri(...ib0, ...it1, ...it0);
      pushTri(...ib0, ...ib1, ...it1);
    }

    // Outer boundary wall along the furnace lining
    const last = clipped[clipped.length - 1];
    if (last.y1 - last.y0 > 0.01) {
      const ob0 = pt3(a0, last.r0, last.y0);
      const ot0 = pt3(a0, last.r1, last.y1);
      const ob1 = pt3(a1, last.r0, last.y0);
      const ot1 = pt3(a1, last.r1, last.y1);
      pushTri(...ob0, ...ot0, ...ot1);
      pushTri(...ob0, ...ot1, ...ob1);
    }
  }

  // Radial cut end-caps for half / sector section modes so every V-layer shows a solid cut ribbon!
  if (!isFull) {
    const aStart = phiStart;
    const aEnd = phiStart + phiLength;
    for (let k = 0; k < clipped.length - 1; k += 1) {
      const L = clipped[k];
      const R = clipped[k + 1];
      if (L.y1 - L.y0 < 0.005 && R.y1 - R.y0 < 0.005) continue;
      // Start plane (-theta normal)
      const sb0 = pt3(aStart, L.r0, L.y0);
      const st0 = pt3(aStart, L.r1, L.y1);
      const sb1 = pt3(aStart, R.r0, R.y0);
      const st1 = pt3(aStart, R.r1, R.y1);
      pushTri(...sb0, ...st0, ...st1);
      pushTri(...sb0, ...st1, ...sb1);

      // End plane (+theta normal)
      const eb0 = pt3(aEnd, L.r0, L.y0);
      const et0 = pt3(aEnd, L.r1, L.y1);
      const eb1 = pt3(aEnd, R.r0, R.y0);
      const et1 = pt3(aEnd, R.r1, R.y1);
      pushTri(...eb0, ...eb1, ...et1);
      pushTri(...eb0, ...et1, ...et0);
    }
  }

  if (positions.length === 0) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.computeVertexNormals();
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

function mergeList(parts: Array<THREE.BufferGeometry | null>): THREE.BufferGeometry {
  const valid = parts.filter((p): p is THREE.BufferGeometry => Boolean(p && p.getAttribute('position')?.count > 0));
  if (valid.length === 0) {
    const empty = new THREE.BufferGeometry();
    empty.setAttribute('position', new THREE.Float32BufferAttribute([], 3));
    empty.setAttribute('normal', new THREE.Float32BufferAttribute([], 3));
    empty.setAttribute('uv', new THREE.Float32BufferAttribute([], 2));
    return empty;
  }
  if (valid.length === 1) return valid[0];
  const merged = mergeGeometries(valid, false);
  for (const g of valid) g.dispose();
  if (!merged) throw new Error('Failed to merge furnace burden geometries');
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}

function angleInSector(angleDeg: number, phiStart: number, phiLength: number): boolean {
  if (phiLength >= Math.PI * 2 - 1e-5) return true;
  const rel = (((angleDeg * DEG - phiStart) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  return rel <= phiLength + 1e-5;
}

/** Build one pear-shaped tuyere raceway cavity (+X local radial, centered near R=5.3m, Y=13.35m). */
function createSingleRaceway(scale: number, segs: number): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, segs, Math.max(6, Math.round(segs * 0.75)));
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i += 1) {
    const nx = pos.getX(i); // +1 toward tuyere nose (outer), -1 toward furnace center (inner)
    const ny = pos.getY(i);
    const nz = pos.getZ(i);
    // Taper narrow neck at tuyere nose (+X), swell bulbous raceway pocket inward (-X) and curl slightly upward!
    const t = (1 - nx) * 0.5; // 0 at tuyere nose, 1 at deep pocket end
    const bulge = (0.32 + 0.68 * Math.sin(Math.pow(t, 0.72) * Math.PI * 0.92)) * scale;
    const rx = (6.08 - t * 1.62 * scale);
    const ry = ELEVATION.tuyereCenter + 0.24 * Math.pow(t, 1.35) * scale + ny * bulge * 0.62;
    const rz = nz * bulge * 0.56;
    pos.setXYZ(i, rx, ry, rz);
  }
  const nonIndexed = g.index ? g.toNonIndexed() : g;
  if (nonIndexed !== g) g.dispose();
  nonIndexed.computeVertexNormals();
  const count = nonIndexed.getAttribute('position').count;
  if (!nonIndexed.getAttribute('uv')) {
    nonIndexed.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  }
  return nonIndexed;
}

export function buildFurnaceBurden(options: BurdenBuildOptions): FurnaceBurdenBundle {
  const { phiStart, phiLength, yMin, yMax, quality } = options;
  const baseSegs = quality === 'high' ? 84 : quality === 'medium' ? 56 : 32;
  const azSegments = Math.max(8, Math.round(baseSegs * (phiLength / (Math.PI * 2))));

  const specs = getBurdenBandSpecs();
  const oreParts: Array<THREE.BufferGeometry | null> = [];
  const cokeParts: Array<THREE.BufferGeometry | null> = [];
  const cohesiveParts: Array<THREE.BufferGeometry | null> = [];
  const drippingParts: Array<THREE.BufferGeometry | null> = [];

  for (const band of specs) {
    const geom = revolveRadialBand(band, phiStart, phiLength, yMin, yMax, azSegments);
    if (band.kind === 'ore') oreParts.push(geom);
    else if (band.kind === 'coke') cokeParts.push(geom);
    else if (band.kind === 'cohesive') cohesiveParts.push(geom);
    else drippingParts.push(geom);
  }

  // 32 tuyere combustion raceway envelopes + white-hot inner plasma cores.
  const racewayParts: THREE.BufferGeometry[] = [];
  const coreParts: THREE.BufferGeometry[] = [];
  if (yMax >= ELEVATION.tuyereCenter - 0.5 && yMin <= ELEVATION.tuyereCenter + 0.8) {
    const protoOuter = createSingleRaceway(1.0, quality === 'high' ? 16 : quality === 'medium' ? 12 : 8);
    const protoCore = createSingleRaceway(0.68, quality === 'high' ? 12 : 8);
    for (let i = 0; i < FURNACE_AZIMUTH.tuyereCount; i += 1) {
      const deg = FURNACE_AZIMUTH.tuyereStartDeg + i * FURNACE_AZIMUTH.tuyereStepDeg;
      if (!angleInSector(deg, phiStart, phiLength)) continue;
      const rad = deg * DEG;
      const outer = protoOuter.clone();
      outer.rotateY(-rad);
      racewayParts.push(outer);
      const core = protoCore.clone();
      core.rotateY(-rad);
      coreParts.push(core);
    }
    protoOuter.dispose();
    protoCore.dispose();
  }

  // Hearth molten iron pool (+8.53 ~ +10.50m) & floating molten slag bath (+10.51 ~ +11.18m).
  const bathRadius = safeInnerRadius(9.5); // 6.20 - 0.055 = 6.145m
  const ironY0 = Math.max(8.53, yMin);
  const ironY1 = Math.min(ELEVATION.tapHole, yMax);
  const ironBath = ironY1 - ironY0 > 0.03
    ? createSolidSectorGeometry({
        radius: bathRadius,
        yBottom: ironY0,
        yTop: ironY1,
        phiStart,
        phiLength,
        radialSegments: azSegments,
      })
    : mergeList([]);

  const slagY0 = Math.max(ELEVATION.tapHole + 0.015, yMin);
  const slagY1 = Math.min(11.18, yMax);
  const slagBath = slagY1 - slagY0 > 0.03
    ? createSolidSectorGeometry({
        radius: bathRadius,
        yBottom: slagY0,
        yTop: slagY1,
        phiStart,
        phiLength,
        radialSegments: azSegments,
      })
    : mergeList([]);

  // Falling burden curtain / granular stream from rotating distributor chute tip (+38.1m -> +36.8m).
  const streamParts: THREE.BufferGeometry[] = [];
  if (yMax > 36.9) {
    const chuteTipX = 3.65;
    const chuteTipY = 36.95;
    for (let k = 0; k < 7; k += 1) {
      const frac = k / 6;
      const gx = chuteTipX + frac * 0.42;
      const gy = Math.min(yMax - 0.15, chuteTipY - frac * 0.32);
      const gz = (k - 3) * 0.11;
      const lump = new THREE.DodecahedronGeometry(0.11 + (k % 3) * 0.035, 0);
      lump.translate(gx, gy, gz);
      const ni = lump.index ? lump.toNonIndexed() : lump;
      if (ni !== lump) lump.dispose();
      const cnt = ni.getAttribute('position').count;
      ni.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(cnt * 2), 2));
      streamParts.push(ni);
    }
  }

  const ironOre = mergeList(oreParts);
  const coke = mergeList(cokeParts);
  const cohesive = mergeList(cohesiveParts);
  const dripping = mergeList(drippingParts);
  const raceways = mergeList(racewayParts);
  const racewayCores = mergeList(coreParts);
  const chargeStream = mergeList(streamParts);

  return {
    ironOre,
    coke,
    cohesive,
    dripping,
    raceways,
    racewayCores,
    slagBath,
    ironBath,
    chargeStream,
    dispose() {
      ironOre.dispose();
      coke.dispose();
      cohesive.dispose();
      dripping.dispose();
      raceways.dispose();
      racewayCores.dispose();
      slagBath.dispose();
      ironBath.dispose();
      chargeStream.dispose();
    },
  };
}

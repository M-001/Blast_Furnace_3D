import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { FOUNDATION, PLATFORMS, TOP_FRAME, ELEVATOR } from '@/config/equipmentParams';
import { outerRadiusAtHeight } from '@/geometry/furnaceProfile';
import { createHollowRevolutionGeometry } from '@/geometry/hollowRevolution';
import { createChannelGeometry, createHBeamGeometry } from '@/geometry/steelProfile';
import { getMaterial } from '@/materials/pbrMaterials';
import { useFurnaceStore } from '@/store/useFurnaceStore';
import { Pickable, useFocusAlias } from '../Pickable';
import { box, cylinder, merge, rod, torus } from '../buildGeometry';

const DEG = Math.PI / 180;
const TAU = Math.PI * 2;
type V3 = [number, number, number];

// ---------------------------------------------------------------------------
// Small geometry helpers (all real H-section / channel extrusions come from
// src/geometry/steelProfile.ts; nothing here replaces a single mesh per part).
// ---------------------------------------------------------------------------
function hBeam(a: V3, b: V3, depth: number, flange: number, tf = 0.05, tw = 0.032): THREE.BufferGeometry {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const dz = b[2] - a[2];
  const len = Math.max(0.05, Math.hypot(dx, dy, dz));
  const g = createHBeamGeometry(len, depth, flange, tf, tw, 'x');
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), new THREE.Vector3(dx / len, dy / len, dz / len));
  g.applyQuaternion(q);
  g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  return g;
}

/** H-section in a vertical radial plane at azimuth theta, from (rA,yA) to (rB,yB). */
function radialH(theta: number, rA: number, yA: number, rB: number, yB: number, depth: number, flange: number, tf = 0.036, tw = 0.024): THREE.BufferGeometry {
  const dr = rB - rA;
  const dy = yB - yA;
  const len = Math.max(0.05, Math.hypot(dr, dy));
  const g = createHBeamGeometry(len, depth, flange, tf, tw, 'x');
  g.rotateZ(Math.atan2(dy, dr));
  g.rotateY(-theta);
  const rm = (rA + rB) / 2;
  g.translate(Math.cos(theta) * rm, (yA + yB) / 2, Math.sin(theta) * rm);
  return g;
}

function radBox(r0: number, r1: number, y0: number, y1: number, theta: number, tangential: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(r1 - r0, y1 - y0, tangential);
  g.rotateY(-theta);
  const rm = (r0 + r1) / 2;
  g.translate(Math.cos(theta) * rm, (y0 + y1) / 2, Math.sin(theta) * rm);
  return g;
}

function radCyl(radius: number, len: number, rCenter: number, y: number, theta: number, seg = 8): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(radius, radius, len, seg);
  g.rotateZ(-Math.PI / 2);
  g.rotateY(-theta);
  g.translate(Math.cos(theta) * rCenter, y, Math.sin(theta) * rCenter);
  return g;
}

function radTorus(radius: number, tube: number, rCenter: number, y: number, theta: number): THREE.BufferGeometry {
  const g = new THREE.TorusGeometry(radius, tube, 6, 14);
  g.rotateX(Math.PI / 2);
  g.translate(Math.cos(theta) * rCenter, y, Math.sin(theta) * rCenter);
  return g;
}

// ---------------------------------------------------------------------------
// Platform schedule: existing PLATFORMS are reused as-is; two additional
// intermediate shaft rings (+23.5 / +33.5) are inserted so the shaft carries
// six service rings (+12.0 / +20.4 / +23.5 / +29.0 / +33.5 / +39.6). The
// config's existing +20.4 / +29.0 rings stand in for the SPEC's +18.5 / +28.5
// (adding separate rings there would clash with the hot-blast bustle and the
// existing +29.0 ring; config files are read-only for this task).
// ---------------------------------------------------------------------------
interface PlatformSpec {
  id: string;
  y: number;
  rInner: number;
  rOuter: number;
  deck: number;
  railingOuter?: boolean;
  railingInner?: boolean;
  extra?: boolean;
}

const EXTRA_PLATFORMS: PlatformSpec[] = [
  { id: 'shaft-23.5', y: 23.5, rInner: outerRadiusAtHeight(23.5) + 0.09, rOuter: outerRadiusAtHeight(23.5) + 1.65, deck: 0.13, railingOuter: true, extra: true },
  { id: 'shaft-33.5', y: 33.5, rInner: outerRadiusAtHeight(33.5) + 0.09, rOuter: outerRadiusAtHeight(33.5) + 1.65, deck: 0.13, railingOuter: true, extra: true },
];

const ALL_PLATFORMS: PlatformSpec[] = [...PLATFORMS.map((p) => ({ ...p })), ...EXTRA_PLATFORMS].sort((a, b) => a.y - b.y);

// ---------------------------------------------------------------------------
// Continuous access stair: a self-supporting two-flight switchback tower in
// the clear strip between the west frame face and the casthouse ring platform.
// Flights run along Z (X = TOWER_X), landings sit exactly on every platform
// top elevation; flat radial gangways (z = STAIR_Z) enter each ring platform.
// ---------------------------------------------------------------------------
const STAIR_Z = -4.55;
const TOWER_X = -11.95;
const FLIGHT_HALF = 0.5; // flight width 1.0
const LAND_HX = 0.6; // landing half-size along X (1.2 m)
const LAND_HZ = 0.55; // landing half-size along Z (1.1 m)
const Z_INNER = STAIR_Z;
const Z_OUTER = -9.6;
const CLEAR_RUN = (Z_INNER - LAND_HZ) - (Z_OUTER + LAND_HZ); // 3.95 m nosing-to-nosing
const MAX_STAIR_SLOPE = Math.tan(39 * DEG);
const RING_GATE_HALF = 0.56; // half clear width at ring-railier gate

/** Layout constants shared by the stair renderer and the geometric clearance validator. */
export const STAIR_LAYOUT = {
  towerX: TOWER_X,
  innerZ: Z_INNER,
  outerZ: Z_OUTER,
  flightHalf: FLIGHT_HALF,
  landingHalfX: LAND_HX,
  landingHalfZ: LAND_HZ,
} as const;

export interface StairFlight {
  index: number;
  fromY: number;
  toY: number;
  zFrom: number;
  zTo: number;
  steps: number;
  riser: number;
  tread: number;
}
export interface StairLanding {
  y: number;
  z: number;
  kind: 'ground' | 'platform' | 'turn';
  platformId?: string;
}
export interface StairPlan {
  flights: StairFlight[];
  landings: StairLanding[];
}

export function planStairs(platforms: PlatformSpec[]): StairPlan {
  const flights: StairFlight[] = [];
  const landings: StairLanding[] = [];
  let curY = 0;
  let curZ = Z_INNER;
  landings.push({ y: 0, z: curZ, kind: 'ground' });
  for (const p of platforms) {
    const top = p.y + p.deck / 2;
    const rise = top - curY;
    if (rise <= 0.01) continue;
    let n = 2;
    while (rise / n / CLEAR_RUN > MAX_STAIR_SLOPE && n < 24) n += 2;
    const flightRise = rise / n;
    for (let k = 0; k < n; k += 1) {
      const fromZ = curZ;
      const toZ = Math.abs(curZ - Z_INNER) < 1e-6 ? Z_OUTER : Z_INNER;
      const y0 = curY;
      const y1 = k === n - 1 ? top : y0 + flightRise;
      const steps = Math.max(3, Math.round((y1 - y0) / 0.19));
      const riser = (y1 - y0) / steps;
      flights.push({ index: flights.length, fromY: y0, toY: y1, zFrom: fromZ, zTo: toZ, steps, riser, tread: CLEAR_RUN / steps });
      const isPlatform = k === n - 1;
      landings.push({ y: y1, z: toZ, kind: isPlatform ? 'platform' : 'turn', platformId: isPlatform ? p.id : undefined });
      curY = y1;
      curZ = toZ;
    }
  }
  return { flights, landings };
}

/** The plan consumed by both the stair renderer and geometry validation. */
export function getStairPlan(): StairPlan {
  return planStairs(ALL_PLATFORMS);
}

function makeDeck(y: number, rIn: number, rOut: number, thickness: number): THREE.BufferGeometry {
  return createHollowRevolutionGeometry({
    inner: [{ y: y - thickness / 2, r: rIn }, { y: y + thickness / 2, r: rIn }],
    outer: [{ y: y - thickness / 2, r: rOut }, { y: y + thickness / 2, r: rOut }],
    radialSegments: 96,
    uvScale: 0.18,
  });
}

export function SteelStructure() {
  const viewMode = useFurnaceStore((s) => s.viewMode);
  const explodeRadial = useFurnaceStore((s) => s.explodeRadial);
  const explodeVertical = useFurnaceStore((s) => s.explodeVertical);
  const exploded = viewMode === 'exploded';
  const er = exploded ? explodeRadial : 0;
  const ev = exploded ? explodeVertical : 0;

  const geos = useMemo(() => {
    const c = TOP_FRAME.columnXZ;
    const colW = TOP_FRAME.columnSize;
    const colBottom = TOP_FRAME.columnBottom;
    const colTop = TOP_FRAME.columnTop;
    const colH = colTop - colBottom;
    const faceIn = c - colW / 2; // inner column face, 12.26
    const pedTop = FOUNDATION.pedestalHeight + 0.3;

    // ---------------- 1. columns, pedestals, base plates, anchor rings ----
    const colParts: THREE.BufferGeometry[] = [];
    const colHardware: THREE.BufferGeometry[] = [];
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const x = sx * c;
        const z = sz * c;
        colParts.push(box(colW, colH, colW, x, colBottom + colH / 2, z));
        for (let yy = colBottom + 4; yy < colTop - 2; yy += 8.2) {
          colParts.push(box(0.14, 0.5, colW * 1.08, x + sx * (colW / 2 + 0.03), yy, z));
          colParts.push(box(colW * 1.08, 0.5, 0.14, x, yy + 1.8, z + sz * (colW / 2 + 0.03)));
        }
        // steel base plate seated on the concrete pedestal (+3mm clearance avoids coplanar Z-fighting)
        colHardware.push(box(colW + 0.78, 0.16, colW + 0.78, x, pedTop + 0.083, z));
        // gusset ribs on the base plate
        for (const [ux, uz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as [number, number][]) {
          const gx = x + ux * (colW / 2 + 0.16);
          const gz = z + uz * (colW / 2 + 0.16);
          colHardware.push(box(ux !== 0 ? 0.32 : 0.05, 0.42, uz !== 0 ? 0.32 : 0.05, gx, pedTop + 0.35, gz));
        }
        // anchor-bolt ring: 12 bolts with head + washer per column
        const boltR = colW / 2 + 0.28;
        for (let i = 0; i < 12; i += 1) {
          const a = (i / 12) * TAU + Math.PI / 12;
          const bx = x + Math.cos(a) * boltR;
          const bz = z + Math.sin(a) * boltR;
          colHardware.push(cylinder(0.045, 0.045, 0.36, bx, pedTop + 0.28, bz, 6));
          colHardware.push(cylinder(0.078, 0.078, 0.055, bx, pedTop + 0.49, bz, 6));
        }
      }
    }
    const columnsPrimary = merge(colParts);
    // Concrete pedestals are owned by <Foundation />; keep only the steel base hardware here
    // so the enlarged 2.4m pedestal never has coincident duplicate faces.
    const columnsSecondary = merge(colHardware);

    // ---------------- 2. top ring beams (real H sections) + tension ring ----
    const ringPrimaryParts: THREE.BufferGeometry[] = [];
    const ringSecondaryParts: THREE.BufferGeometry[] = [];
    for (const y of TOP_FRAME.ringBeamYs) {
      ringPrimaryParts.push(hBeam([-faceIn, y, c], [faceIn, y, c], 0.9, 0.46, 0.06, 0.036));
      ringPrimaryParts.push(hBeam([-faceIn, y, -c], [faceIn, y, -c], 0.9, 0.46, 0.06, 0.036));
      ringPrimaryParts.push(hBeam([c, y, -faceIn], [c, y, faceIn], 0.9, 0.46, 0.06, 0.036));
      ringPrimaryParts.push(hBeam([-c, y, -faceIn], [-c, y, faceIn], 0.9, 0.46, 0.06, 0.036));
      if (y > 47) ringSecondaryParts.push(torus(7.6, 0.16, 0, y - 0.6, 0, 8, 64));
      // hanger/corbel brackets where the top crane runway sits on the ring beams
      if (y === TOP_FRAME.ringBeamYs[TOP_FRAME.ringBeamYs.length - 1]) {
        for (const zz of [-c, c]) for (const xx of [-c, -c / 3, c / 3, c]) {
          ringPrimaryParts.push(box(0.42, 0.34, 0.8, xx, y - 0.58, zz));
        }
      }
    }
    for (const a of [45, 135, 225, 315]) {
      const x = Math.cos(a * DEG) * 7.7;
      const z = Math.sin(a * DEG) * 7.7;
      ringPrimaryParts.push(hBeam([x, 48.4, z], [x, 59.4, z], 0.32, 0.26, 0.04, 0.026));
    }
    // Cross girders under the +66.5 frame platform (support the big top ring).
    const crossY = 66.5 + 0.09 - 0.18 - 0.3 + 0.02; // 66.13, tucked under deck underside 66.41
    for (const off of [-4.6, 4.6]) {
      ringPrimaryParts.push(hBeam([-faceIn, crossY, off], [faceIn, crossY, off], 0.6, 0.34, 0.05, 0.03));
      ringPrimaryParts.push(hBeam([off, crossY, -faceIn], [off, crossY, faceIn], 0.6, 0.34, 0.05, 0.03));
    }
    // Hangers carrying the +50.0 charging platform from those top cross girders.
    for (const [hx, hz] of [[4.6, 5.08], [4.6, -5.08], [-4.6, 5.08], [-4.6, -5.08], [5.08, 4.6], [5.08, -4.6], [-5.08, 4.6], [-5.08, -4.6]] as [number, number][]) {
      ringSecondaryParts.push(rod([hx, 65.84, hz], [hx, 49.89, hz], 0.055, 8));
      ringSecondaryParts.push(box(0.26, 0.12, 0.26, hx, 49.92, hz));
      ringSecondaryParts.push(box(0.26, 0.12, 0.26, hx, 65.87, hz));
    }

    // ---------------- 3. lower tie beam / portal framing (+12 ... +39.6) ----
    const tieLevels = [12.0, 20.4, 29.0, 39.6];
    const mainD = 0.86;
    const mainF = 0.44;
    const southHalf = 11.1; // ±Z casthouse main bays (clear outside the casthouse roofs)
    const westHalf = 2.4; // -X belt gallery crossing
    const eastHalf = 2.6; // +X downcomer crossing
    const tieBottom = tieLevels[0] - mainD / 2;
    const tieTop = tieLevels[tieLevels.length - 1] + mainD / 2;
    const jambD = 0.46;
    const jambF = 0.38;
    // tie beams + lintels split by the openings
    for (const y of tieLevels) {
      for (const sz of [-1, 1]) {
        const zc = sz * c;
        ringPrimaryParts.push(hBeam([-faceIn, y, zc], [-southHalf, y, zc], mainD, mainF, 0.06, 0.035));
        ringPrimaryParts.push(hBeam([southHalf, y, zc], [faceIn, y, zc], mainD, mainF, 0.06, 0.035));
        // short mid-tie between the two jambs above the casthouse bay (acts as portal lintel)
        ringPrimaryParts.push(hBeam([-southHalf - 0.02, y, zc], [southHalf + 0.02, y, zc], mainD, mainF, 0.06, 0.035));
      }
      ringPrimaryParts.push(hBeam([-c, y, -faceIn], [-c, y, -westHalf], mainD, mainF, 0.06, 0.035));
      ringPrimaryParts.push(hBeam([-c, y, westHalf], [-c, y, faceIn], mainD, mainF, 0.06, 0.035));
      ringPrimaryParts.push(hBeam([c, y, -faceIn], [c, y, -eastHalf], mainD, mainF, 0.06, 0.035));
      ringPrimaryParts.push(hBeam([c, y, eastHalf], [c, y, faceIn], mainD, mainF, 0.06, 0.035));
    }
    // portal jamb columns (full height from the first tie beam to the top tie beam)
    for (const sz of [-1, 1]) {
      for (const sx of [-1, 1]) {
        ringPrimaryParts.push(hBeam([sx * southHalf, tieBottom, sz * c], [sx * southHalf, tieTop, sz * c], jambD, jambF, 0.045, 0.03));
      }
    }
    for (const sx of [-1, 1]) {
      const half = sx < 0 ? westHalf : eastHalf;
      for (const sz of [-1, 1]) {
        ringPrimaryParts.push(hBeam([sx * c, tieBottom, sz * half], [sx * c, tieTop, sz * half], jambD, jambF, 0.045, 0.03));
      }
    }
    // portal knee braces under the ±Z lintels (kept clear of the belt and downcomer faces)
    for (const y of tieLevels) {
      for (const sz of [-1, 1]) {
        for (const sx of [-1, 1]) {
          ringPrimaryParts.push(hBeam([sx * (southHalf + 0.10), y - 0.95, sz * c], [sx * (southHalf + 1.05), y - 0.45, sz * c], 0.3, 0.22, 0.034, 0.024));
        }
      }
    }

    // ---------------- 4. cable trays (channel sections) --------------------
    // vertical riser on the stair tower inner post (+Z face)
    const trayTower = createChannelGeometry(66.0, 0.10, 0.30, 0.018, 'y');
    trayTower.rotateY(Math.PI);
    trayTower.translate(-11.4, 33.25, -3.83);
    ringSecondaryParts.push(trayTower);
    for (let yy = 1.4; yy < 66.0; yy += 5.2) {
      ringSecondaryParts.push(box(0.16, 0.16, 0.07, -11.4, yy, -3.88));
    }
    // vertical riser on the -X/-Z frame column (+Z face of column at x=-c, z=-c)
    const trayCol = createChannelGeometry(64.8, 0.10, 0.28, 0.018, 'y');
    trayCol.rotateY(Math.PI);
    trayCol.translate(-c, 34.05, -c + colW / 2 + 0.075);
    ringSecondaryParts.push(trayCol);
    for (let yy = 2.0; yy < 66.0; yy += 6.0) {
      ringSecondaryParts.push(box(0.30, 0.10, 0.16, -c, yy, -c + colW / 2 + 0.04));
    }
    // horizontal trays under the four lower -X face tie beams
    for (const y of tieLevels) {
      const tray = createChannelGeometry(9.5, 0.10, 0.30, 0.018, 'z');
      tray.translate(-12.30, y - 0.63, -7.55);
      ringSecondaryParts.push(tray);
      for (const hz of [-12.0, -9.0, -6.0, -3.2]) {
        ringSecondaryParts.push(box(0.72, 0.06, 0.09, -12.60, y - 0.46, hz));
        ringSecondaryParts.push(box(0.06, 0.15, 0.09, -12.30, y - 0.52, hz));
      }
    }

    const ringPrimary = merge(ringPrimaryParts);
    const ringSecondary = merge(ringSecondaryParts);

    // ---------------- 5. bracing: K frames below 39.6, X frames above -------
    const braceParts: THREE.BufferGeometry[] = [];
    // K-bracing on both ±X faces: outer node at column mid-height, inner nodes on the tie beams either side of the opening
    for (let si = 0; si < tieLevels.length - 1; si += 1) {
      const y0 = tieLevels[si];
      const y1 = tieLevels[si + 1];
      const ym = (y0 + y1) / 2;
      for (const sx of [-1, 1]) {
        const half = sx < 0 ? westHalf : eastHalf;
        const inner = half + 0.18;
        const zMid = (inner + faceIn) / 2;
        for (const sz of [-1, 1]) {
          const xf = sx * c;
          const zOuter = sz * faceIn;
          const zInner = sz * zMid;
          braceParts.push(hBeam([xf, ym, zOuter], [xf, y0 + 0.45, zInner], 0.3, 0.24, 0.036, 0.026));
          braceParts.push(hBeam([xf, ym, zOuter], [xf, y1 - 0.45, zInner], 0.3, 0.24, 0.036, 0.026));
        }
      }
    }
    // X-bracing in the three upper bays on all four faces (H sections now)
    for (const [y0, y1] of TOP_FRAME.braceBays) {
      for (const face of [-1, 1]) {
        braceParts.push(hBeam([-faceIn, y0, face * c], [faceIn, y1, face * c], 0.26, 0.22, 0.032, 0.022));
        braceParts.push(hBeam([faceIn, y0, face * c], [-faceIn, y1, face * c], 0.26, 0.22, 0.032, 0.022));
        braceParts.push(hBeam([face * c, y0, -faceIn], [face * c, y1, faceIn], 0.26, 0.22, 0.032, 0.022));
        braceParts.push(hBeam([face * c, y0, faceIn], [face * c, y1, -faceIn], 0.26, 0.22, 0.032, 0.022));
      }
    }
    const braces = merge(braceParts);

    // ---------------- 6. top crane: H-section runway + bridge ---------------
    const cy = TOP_FRAME.craneGirderY;
    const craneParts: THREE.BufferGeometry[] = [];
    craneParts.push(hBeam([-c - 1.5, cy - 0.1, c], [c + 1.5, cy - 0.1, c], 1.0, 0.6, 0.07, 0.045));
    craneParts.push(hBeam([-c - 1.5, cy - 0.1, -c], [c + 1.5, cy - 0.1, -c], 1.0, 0.6, 0.07, 0.045));
    craneParts.push(box(2 * c + 3.0, 0.14, 0.13, 0, cy + 0.47, c));
    craneParts.push(box(2 * c + 3.0, 0.14, 0.13, 0, cy + 0.47, -c));
    for (const sz of [-1, 1]) {
      for (const xx of [-c, -c / 2, 0, c / 2, c]) {
        craneParts.push(box(0.35, 0.52, 0.8, xx, cy - 0.62, sz * c));
      }
    }
    const bx = TOP_FRAME.craneX;
    craneParts.push(hBeam([bx, cy + 0.62, -(c - 0.6)], [bx, cy + 0.62, c - 0.6], 1.05, 0.56, 0.06, 0.04));
    craneParts.push(hBeam([bx, cy + 1.23, -(c - 0.4)], [bx, cy + 1.23, c - 0.4], 0.46, 0.34, 0.04, 0.028));
    craneParts.push(box(1.55, 0.3, 1.75, bx + 0.3, cy + 1.6, 0));
    for (const sz of [-1, 1]) {
      craneParts.push(box(1.5, 0.66, 0.55, bx, cy + 0.66, sz * (c - 0.45)));
      craneParts.push(cylinder(0.28, 0.28, 0.4, bx, cy + 0.5, sz * (c - 0.45), 14, 0, 0, Math.PI / 2));
    }
    const tx = TOP_FRAME.craneBridgeTrolleyX;
    craneParts.push(cylinder(0.24, 0.24, 1.15, tx, cy + 1.86, 0, 16, Math.PI / 2));
    for (const dx of [-0.25, 0.25]) {
      for (const dz of [-0.25, 0.25]) {
        craneParts.push(rod([tx + dx, cy + 1.3, dz], [tx + dx, TOP_FRAME.craneHookY + 0.55, dz], 0.035, 6));
      }
    }
    craneParts.push(box(0.86, 0.55, 0.56, tx, TOP_FRAME.craneHookY + 0.38, 0));
    const hook = new THREE.TorusGeometry(0.24, 0.085, 8, 20, Math.PI * 1.48);
    hook.rotateZ(Math.PI * 0.28);
    hook.translate(tx, TOP_FRAME.craneHookY - 0.08, 0);
    const redParts: THREE.BufferGeometry[] = [hook];
    const crane = merge(craneParts);
    const hookGeo = merge(redParts);

    // ---------------- 7. platforms: decks + cantilever H brackets -----------
    const decks: THREE.BufferGeometry[] = [];
    const brackets: (THREE.BufferGeometry | null)[] = [];
    for (const p of ALL_PLATFORMS) {
      decks.push(makeDeck(p.y, p.rInner, p.rOuter, p.deck));
      if (p.y > 45) {
        brackets.push(null);
        continue;
      }
      const yC = p.y - 0.17; // top chord centre, embedded into the deck underside
      const rChordOuter = p.rOuter - 0.12;
      const rStart = outerRadiusAtHeight(yC) + 0.015;
      const anchorY = yC - 1.05;
      const rAnchor = outerRadiusAtHeight(anchorY) + 0.015;
      const bParts: THREE.BufferGeometry[] = [];
      const nB = 8;
      for (let i = 0; i < nB; i += 1) {
        const th = (i / nB) * TAU;
        // top chord: real H cantilever from the shell plate out under the deck rim
        bParts.push(radialH(th, rStart, yC, rChordOuter, yC, 0.3, 0.18, 0.036, 0.024));
        // diagonal bottom chord from the lower shell anchor up to the cantilever tip
        bParts.push(radialH(th, rAnchor, anchorY, rChordOuter - 0.35, yC - 0.24, 0.24, 0.16, 0.03, 0.02));
        // anchor plates cast/welded on the furnace shell
        bParts.push(radBox(rAnchor - 0.03, rAnchor + 0.16, anchorY - 0.22, anchorY + 0.22, th, 0.36));
        bParts.push(radBox(rStart - 0.03, rStart + 0.14, yC - 0.2, yC + 0.2, th, 0.3));
        // radial joist under the deck from chord tip to the ring girder
        bParts.push(hBeam([Math.cos(th) * (rChordOuter - 0.02), yC + 0.16, Math.sin(th) * (rChordOuter - 0.02)], [Math.cos(th) * (p.rInner + 0.05), yC + 0.16, Math.sin(th) * (p.rInner + 0.05)], 0.2, 0.14, 0.028, 0.018));
      }
      brackets.push(merge(bParts));
    }

    // ---------------- 8. railings (yellow), with a gate at each gangway ------
    const railParts: THREE.BufferGeometry[] = [];
    const addArcRing = (radius: number, topY: number, postCount: number, gateTheta: number, gateHalf: number) => {
      const start = gateTheta + gateHalf;
      const spanArc = TAU - 2 * gateHalf;
      const segs = Math.max(32, Math.ceil(spanArc / (4 * DEG)));
      for (const [h, tube] of [[1.08, 0.045], [0.62, 0.036], [0.06, 0.055]] as [number, number][]) {
        for (let i = 0; i < segs; i += 1) {
          const a0 = start + (spanArc * i) / segs;
          const a1 = start + (spanArc * (i + 1)) / segs;
          railParts.push(rod([Math.cos(a0) * radius, topY + h, Math.sin(a0) * radius], [Math.cos(a1) * radius, topY + h, Math.sin(a1) * radius], tube, 6));
        }
      }
      for (let i = 0; i < postCount; i += 1) {
        const a = start + (spanArc * i) / postCount;
        railParts.push(rod([Math.cos(a) * radius, topY, Math.sin(a) * radius], [Math.cos(a) * radius, topY + 1.08, Math.sin(a) * radius], 0.036, 6));
      }
    };
    for (const p of ALL_PLATFORMS) {
      const topY = p.y + p.deck / 2;
      if (p.railingOuter) {
        const rr = p.rOuter - 0.06;
        const gateTheta = Math.atan2(STAIR_Z, -Math.sqrt(rr * rr - STAIR_Z * STAIR_Z));
        const gateHalf = Math.asin(Math.min(0.98, RING_GATE_HALF / rr));
        addArcRing(rr, topY, Math.max(18, Math.round(p.rOuter * 2.1)), gateTheta, gateHalf);
      }
      if (p.railingInner) {
        addArcRing(p.rInner + 0.06, topY, Math.max(12, Math.round(p.rInner * 2.1)), 0, 0);
      }
    }

    // ---------------- 9. continuous stair tower + radial gangways -----------
    const plan = getStairPlan();
    const stairsDeckParts: THREE.BufferGeometry[] = [];
    const stairsSteelParts: THREE.BufferGeometry[] = [];
    const stairsRailParts: THREE.BufferGeometry[] = [];

    const addLanding = (y: number, zc: number, openPlusX: boolean) => {
      stairsDeckParts.push(box(2 * LAND_HX, 0.08, 2 * LAND_HZ, TOWER_X, y - 0.04, zc));
      for (const dz of [-0.34, 0.34]) {
        const ch = createChannelGeometry(2 * LAND_HX, 0.14, 0.08, 0.014, 'x');
        ch.translate(TOWER_X, y - 0.16, zc + dz);
        stairsSteelParts.push(ch);
      }
      // side rails along Z at both landing edges (offset +25mm outside deck edge to prevent coplanar shimmer)
      for (const sxx of [-1, 1]) {
        if (sxx === 1 && openPlusX) continue;
        const rx = TOWER_X + sxx * (LAND_HX + 0.025);
        for (const hh of [1.08, 0.58]) {
          stairsRailParts.push(rod([rx, y + hh, zc - LAND_HZ + 0.03], [rx, y + hh, zc + LAND_HZ - 0.03], hh > 1 ? 0.045 : 0.036, 6));
        }
        for (const dz of [-LAND_HZ + 0.03, 0, LAND_HZ - 0.03]) {
          stairsRailParts.push(rod([rx, y, zc + dz], [rx, y + 1.08, zc + dz], 0.036, 6));
        }
      }
      // closed rail at the end that has no flight attached
      const freeZ = zc < STAIR_Z ? zc - LAND_HZ - 0.025 : zc + LAND_HZ + 0.025;
      for (const hh of [1.08, 0.58]) {
        stairsRailParts.push(rod([TOWER_X - LAND_HX - 0.02, y + hh, freeZ], [TOWER_X + LAND_HX + 0.02, y + hh, freeZ], hh > 1 ? 0.045 : 0.036, 6));
      }
      for (const sxx of [-1, 1]) {
        stairsRailParts.push(rod([TOWER_X + sxx * (LAND_HX + 0.025), y, freeZ], [TOWER_X + sxx * (LAND_HX + 0.025), y + 1.08, freeZ], 0.036, 6));
      }
    };

    for (const l of plan.landings) {
      addLanding(l.y, l.z, l.kind === 'platform' && Math.abs(l.z - Z_INNER) < 1e-6);
    }

    for (const f of plan.flights) {
      const yA = f.fromY;
      const yB = f.toY;
      const zA = f.zFrom === Z_INNER ? Z_INNER - LAND_HZ : Z_OUTER + LAND_HZ;
      const zB = f.zTo === Z_INNER ? Z_INNER - LAND_HZ : Z_OUTER + LAND_HZ;
      const dz = zB - zA;
      const dy = yB - yA;
      const len = Math.hypot(dz, dy);
      const phi = Math.atan2(dy, dz);
      const n = f.steps;
      const run = Math.abs(dz) / n;
      for (let i = 0; i < n; i += 1) {
        const top = yA + ((i + 1) * dy) / n;
        const zc = zA + dz * ((i + 0.5) / n);
        stairsDeckParts.push(box(2 * FLIGHT_HALF - 0.04, 0.05, run + 0.025, TOWER_X, top - 0.025, zc));
      }
      // two channel stringers rotated into the stair slope (clear of 0.48m tread sides)
      for (const sxx of [-1, 1]) {
        const ch = createChannelGeometry(len + 0.12, 0.26, 0.085, 0.016, 'z');
        ch.rotateX(-phi);
        ch.translate(TOWER_X + sxx * 0.535, (yA + yB) / 2 - 0.1, (zA + zB) / 2);
        stairsSteelParts.push(ch);
      }
      // continuous handrails + posts on both sides of every flight
      for (const sxx of [-1, 1]) {
        const rx = TOWER_X + sxx * (FLIGHT_HALF + 0.065);
        for (const [hh, rr] of [[1.05, 0.046], [0.58, 0.036]] as [number, number][]) {
          stairsRailParts.push(rod([rx, yA + hh, zA], [rx, yB + hh, zB], rr, 6));
        }
        const posts = Math.max(2, Math.round(len / 1.25));
        for (let k = 0; k <= posts; k += 1) {
          const t = k / posts;
          const pz = zA + dz * t;
          const py = yA + dy * t;
          stairsRailParts.push(rod([rx, py - 0.14, pz], [rx, py + 1.05, pz], 0.032, 6));
        }
      }
    }

    // four continuous corner posts of the stair tower, grounded at y = 0
    const postTop = 66.59 + 1.12;
    for (const px of [TOWER_X - 0.69, TOWER_X + 0.69]) {
      for (const pz of [Z_INNER + LAND_HZ + 0.05, Z_OUTER - LAND_HZ - 0.05]) {
        stairsSteelParts.push(box(0.16, postTop, 0.16, px, postTop / 2, pz));
        stairsSteelParts.push(box(0.42, 0.06, 0.42, px, 0.033, pz));
      }
    }

    // flat radial gangways from the stair tower inner landings into each ring platform
    const gangwaySemantics: { platformId: string; topY: number; fromX: number; toX: number; z: number }[] = [];
    for (const p of ALL_PLATFORMS) {
      const topY = p.y + p.deck / 2;
      const xEdge = -Math.sqrt(Math.max(0.01, p.rOuter * p.rOuter - STAIR_Z * STAIR_Z));
      const xStart = TOWER_X + LAND_HX + 0.004;
      const xEnd = xEdge - 0.004;
      const len = xEnd - xStart;
      if (len < 0.12) continue;
      gangwaySemantics.push({ platformId: p.id, topY, fromX: xStart, toX: xEnd, z: STAIR_Z });
      stairsDeckParts.push(box(len, 0.08, 0.96, (xStart + xEnd) / 2, topY - 0.04, STAIR_Z));
      for (const sz of [-1, 1]) {
        // two H-section stringers carry the walkway clear outside the 0.96m deck width
        stairsSteelParts.push(hBeam([xStart - 0.02, topY - 0.24, STAIR_Z + sz * 0.565], [xEnd + 0.02, topY - 0.24, STAIR_Z + sz * 0.565], 0.3, 0.15, 0.032, 0.02));
        const rz = STAIR_Z + sz * 0.54;
        for (const [hh, rr] of [[1.08, 0.046], [0.58, 0.036]] as [number, number][]) {
          stairsRailParts.push(rod([xStart, topY + hh, rz], [xEnd, topY + hh, rz], rr, 6));
        }
        const intervals = Math.max(1, Math.round(len / 1.4));
        for (let k = 0; k <= intervals; k += 1) {
          const px = xStart + (len * k) / intervals;
          stairsRailParts.push(rod([px, topY, rz], [px, topY + 1.08, rz], 0.034, 6));
        }
      }
    }

    // ---------------- 10. caged vertical ladders ------------------------------
    const verticalLadders: { id: string; fromY: number; toY: number; note: string }[] = [];
    // A) +X vent stack (vent stack centre x=1.55, z=0, R≈0.56)
    {
      const sX = 1.55;
      const sR = 0.56;
      const ladX = sX + sR + 0.24;
      const y0 = 80.55;
      const y1 = 89.2;
      for (const sz of [-1, 1]) stairsSteelParts.push(rod([ladX, y0, sz * 0.24], [ladX, y1, sz * 0.24], 0.036, 6));
      for (let yy = y0 + 0.3; yy < y1; yy += 0.3) stairsSteelParts.push(rod([ladX, yy, -0.24], [ladX, yy, 0.24], 0.022, 5));
      for (let yy = y0 + 0.35; yy < y1; yy += 2.15) {
        for (const sz of [-1, 1]) stairsSteelParts.push(rod([sX + sR - 0.02, yy, sz * 0.24], [ladX, yy, sz * 0.24], 0.028, 5));
      }
      const cageCx = sX + sR + 0.06;
      const cageR = 0.4;
      const arc = Math.PI * 1.02;
      for (let yy = y0 + 0.55; yy < y1; yy += 1.05) {
        const hoop = new THREE.TorusGeometry(cageR, 0.022, 5, 14, arc);
        hoop.rotateX(Math.PI / 2);
        hoop.rotateY(-arc / 2);
        hoop.translate(cageCx, yy, 0);
        stairsRailParts.push(hoop);
      }
      for (const fr of [-0.46, -0.23, 0, 0.23, 0.46]) {
        const aa = fr * arc;
        const sx = cageCx + Math.cos(aa) * cageR;
        const sz = Math.sin(aa) * cageR;
        stairsRailParts.push(rod([sx, y0 + 0.3, sz], [sx, y1 - 0.15, sz], 0.02, 5));
      }
      verticalLadders.push({ id: 'vent-stack-east', fromY: y0, toY: y1, note: 'caged ladder on +X vent stack (x=2.35, z=0)' });
    }
    // B) east frame column, crane layer (57.2 → 68.6) on its inner -Z face
    {
      const lx = c;
      const lz = c - colW / 2 - 0.22;
      const y0 = 57.2;
      const y1 = 68.6;
      for (const dx of [-0.24, 0.24]) stairsSteelParts.push(rod([lx + dx, y0, lz], [lx + dx, y1, lz], 0.036, 6));
      for (let yy = y0 + 0.3; yy < y1; yy += 0.3) stairsSteelParts.push(rod([lx - 0.24, yy, lz], [lx + 0.24, yy, lz], 0.022, 5));
      for (let yy = y0 + 0.4; yy < y1; yy += 2.2) {
        for (const dx of [-0.24, 0.24]) stairsSteelParts.push(rod([lx + dx, yy, lz], [lx + dx, yy, c - colW / 2 + 0.01], 0.028, 5));
      }
      const cageR = 0.4;
      const arc = Math.PI * 1.02;
      const cz = lz - 0.06;
      for (let yy = y0 + 0.6; yy < y1; yy += 1.1) {
        const hoop = new THREE.TorusGeometry(cageR, 0.022, 5, 14, arc);
        hoop.rotateX(Math.PI / 2);
        hoop.rotateY(-arc / 2);
        hoop.rotateY(Math.PI / 2);
        hoop.translate(lx, yy, cz);
        stairsRailParts.push(hoop);
      }
      for (const fr of [-0.46, -0.23, 0, 0.23, 0.46]) {
        const aa = fr * arc;
        const sx = lx + Math.sin(aa) * cageR;
        const sz = cz - Math.cos(aa) * cageR;
        stairsRailParts.push(rod([sx, y0 + 0.3, sz], [sx, y1 - 0.15, sz], 0.02, 5));
      }
      verticalLadders.push({ id: 'east-column-crane-layer', fromY: y0, toY: y1, note: 'caged ladder on east column inner face (x=13, z≈12.25)' });
    }

    const stairsDeck = merge(stairsDeckParts);
    const stairsSteel = merge(stairsSteelParts);
    const stairsRails = merge(stairsRailParts);
    const railings = merge(railParts);
    const stairSemantics = {
      kind: 'continuous-industrial-stair',
      rule: 'Even-flight switchback tower; every flight arrival is the next flight departure landing (same Y). Platform tops are exact landing elevations.',
      flights: plan.flights,
      landings: plan.landings,
      gangways: gangwaySemantics,
      verticalLadders,
      tower: { x: TOWER_X, zInner: Z_INNER, zOuter: Z_OUTER, flightWidth: 2 * FLIGHT_HALF, landing: [2 * LAND_HX, 2 * LAND_HZ] },
    };

    // ---------------- 11. instruments: thermocouples, pressure taps, hearth terminals
    const sensorSteel: THREE.BufferGeometry[] = [];
    const sensorTeal: THREE.BufferGeometry[] = [];
    const sensorAngles = [22.5, 67.5, 112.5, 157.5, 202.5, 247.5, 292.5, 337.5];
    const tapLevels = [12.0, 20.4, 23.5, 29.0, 33.5];
    for (const baseY of tapLevels) {
      const platform = ALL_PLATFORMS.find((pp) => Math.abs(pp.y - baseY) < 0.25);
      const topY = platform ? platform.y + platform.deck / 2 : baseY + 0.07;
      const tcY = topY + 0.58;
      const tapY = topY + 0.3;
      const rTc0 = outerRadiusAtHeight(tcY) + 0.01;
      const rTap0 = outerRadiusAtHeight(tapY) + 0.01;
      for (const deg of sensorAngles) {
        const th = deg * DEG;
        const ct = Math.cos(th);
        const st = Math.sin(th);
        // thermocouple: nozzle stub + flange + teal connection head with gland
        sensorSteel.push(radCyl(0.055, 0.42, rTc0 + 0.21, tcY, th, 10));
        sensorSteel.push(radCyl(0.14, 0.055, rTc0 + 0.44, tcY, th, 12));
        const head = new THREE.BoxGeometry(0.17, 0.15, 0.17);
        head.rotateY(-th);
        head.translate(ct * (rTc0 + 0.56), tcY, st * (rTc0 + 0.56));
        sensorTeal.push(head);
        sensorSteel.push(cylinder(0.028, 0.028, 0.1, ct * (rTc0 + 0.56), tcY + 0.12, st * (rTc0 + 0.56), 6));
        // static pressure tap: thin stub + valve body + small handwheel below the TC
        sensorSteel.push(radCyl(0.034, 0.3, rTap0 + 0.15, tapY, th, 8));
        sensorSteel.push(radCyl(0.075, 0.18, rTap0 + 0.32, tapY, th, 8));
        sensorSteel.push(radTorus(0.08, 0.016, rTap0 + 0.32, tapY + 0.15, th));
        sensorSteel.push(cylinder(0.022, 0.022, 0.14, ct * (rTap0 + 0.32), tapY + 0.08, st * (rTap0 + 0.32), 6));
      }
    }
    // hearth shell erosion-monitoring terminal rows (y ≈ 8.25 / 8.75 / 9.25, below the casthouse ring platform at +10)
    for (const rowY of [8.25, 8.75, 9.25]) {
      for (let i = 0; i < 16; i += 1) {
        const th = (11.25 + i * 22.5) * DEG;
        const r0 = 8.1;
        const tb = new THREE.BoxGeometry(0.1, 0.15, 0.17);
        tb.rotateY(-th);
        tb.translate(Math.cos(th) * (r0 + 0.075), rowY, Math.sin(th) * (r0 + 0.075));
        sensorTeal.push(tb);
        sensorSteel.push(radCyl(0.028, 0.12, r0 + 0.075, rowY, th, 6));
      }
    }
    const sensorSteelGeo = merge(sensorSteel);
    const sensorTealGeo = merge(sensorTeal);

    // ---------------- 12. platform luminaires (merged, emissive) -------------
    const lampParts: THREE.BufferGeometry[] = [];
    const lampAngles = [10, 55, 100, 145, 190, 235, 280, 325];
    for (const p of ALL_PLATFORMS) {
      if (!p.railingOuter) continue;
      const topY = p.y + p.deck / 2;
      const lr = p.rOuter - 0.06;
      for (const deg of lampAngles) {
        const th = deg * DEG;
        const g = new THREE.BoxGeometry(0.27, 0.085, 0.16);
        g.rotateY(-(th + Math.PI / 2));
        g.translate(Math.cos(th) * lr, topY + 1.22, Math.sin(th) * lr);
        lampParts.push(g);
      }
    }
    const lighting = merge(lampParts);

    // ---------------- 13. inspection elevator (kept from original) -----------
    const ex = ELEVATOR.x;
    const ez = ELEVATOR.z;
    const ew = ELEVATOR.width;
    const ed = ELEVATOR.depth;
    const eb = ELEVATOR.bottomY;
    const et = ELEVATOR.topY;
    const elevH = et - eb;
    const elevSteelParts: THREE.BufferGeometry[] = [];
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        elevSteelParts.push(box(0.13, elevH, 0.13, ex + sx * (ew / 2), eb + elevH / 2, ez + sz * (ed / 2)));
      }
    }
    for (let y = eb; y <= et; y += 4.2) {
      elevSteelParts.push(box(ew + 0.16, 0.12, 0.12, ex, y, ez + ed / 2));
      elevSteelParts.push(box(ew + 0.16, 0.12, 0.12, ex, y, ez - ed / 2));
      elevSteelParts.push(box(0.12, 0.12, ed, ex + ew / 2, y, ez));
      elevSteelParts.push(box(0.12, 0.12, ed, ex - ew / 2, y, ez));
    }
    elevSteelParts.push(box(ew + 0.7, 0.2, ed + 0.7, ex, et + 0.1, ez));
    elevSteelParts.push(box(1.5, 0.85, 1.3, ex, et + 0.63, ez));
    elevSteelParts.push(box(ew + 0.4, 0.22, ed + 0.4, ex, eb - 0.1, ez));
    const elevatorFrame = merge(elevSteelParts);
    const carY = 24.2;
    const carParts: THREE.BufferGeometry[] = [];
    carParts.push(box(ew - 0.36, 2.62, ed - 0.4, ex, carY, ez));
    carParts.push(box(ew - 0.2, 0.14, ed - 0.24, ex, carY + 1.36, ez));
    carParts.push(box(ew - 0.42, 0.14, ed - 0.42, ex, carY - 1.34, ez));
    carParts.push(box(ew - 0.46, 0.08, ed - 0.46, ex, carY + 0.45, ez));
    carParts.push(box(0.08, 2.65, 0.1, ex - ew / 2 + 0.43, carY, ez - ed / 2 + 0.22));
    carParts.push(box(0.08, 2.65, 0.1, ex - ew / 2 + 0.43, carY, ez - ed / 2 + 0.86));
    const elevatorCar = merge(carParts);
    const carWindow = merge([
      box(0.04, 1.05, ed - 0.85, ex + ew / 2 - 0.2, carY + 0.52, ez),
      box(ew - 0.85, 1.05, 0.04, ex, carY + 0.52, ez + ed / 2 - 0.225),
      box(ew - 0.85, 1.05, 0.04, ex, carY + 0.52, ez - ed / 2 + 0.225),
    ]);
    const shaftGlass = merge([
      box(0.035, elevH - 0.35, ed - 0.3, ex + ew / 2 - 0.05, eb + elevH / 2, ez),
      box(ew - 0.28, elevH - 0.35, 0.035, ex, eb + elevH / 2, ez + ed / 2 - 0.05),
      box(0.035, elevH - 0.35, ed - 0.3, ex - ew / 2 + 0.05, eb + elevH / 2, ez),
      box(ew - 0.28, elevH - 0.35, 0.035, ex, eb + elevH / 2, ez - ed / 2 + 0.05),
    ]);
    const elevatorPanelBack = box(0.1, elevH - 0.2, ed - 0.12, ex + ew / 2 + 0.03, eb + elevH / 2, ez);

    return {
      columnsPrimary,
      columnsSecondary,
      ringPrimary,
      ringSecondary,
      braces,
      crane,
      hook: hookGeo,
      decks,
      brackets,
      railings,
      lighting,
      stairsDeck,
      stairsSteel,
      stairsRails,
      stairSemantics,
      sensorSteel: sensorSteelGeo,
      sensorTeal: sensorTealGeo,
      elevatorFrame,
      elevatorCar,
      carWindow,
      shaftGlass,
      elevatorPanelBack,
    };
  }, []);

  const primary = getMaterial('primary_steel');
  const secondary = getMaterial('secondary_steel');
  const truss = getMaterial('truss');
  const deckMat = getMaterial('platform_deck');
  const yellow = getMaterial('railing');
  const red = getMaterial('valve_red');
  const teal = getMaterial('electrical_teal');
  const glass = getMaterial('elevator_glass');
  const panel = getMaterial('elevator_panel');
  const white = getMaterial('white_steel');
  const glow = getMaterial('hot_glow');

  const alias = useRef<THREE.Group>(null!);
  useFocusAlias('steel.elevator', alias);

  return (
    <group name="steel_structure">
      <group name="steel.columns.group" scale={[1 + er * 0.06, 1, 1 + er * 0.06]}>
        <Pickable id="steel.columns">
          <mesh geometry={geos.columnsPrimary} material={primary} castShadow receiveShadow />
          <mesh geometry={geos.columnsSecondary} material={secondary} castShadow receiveShadow />
        </Pickable>
      </group>

      <group name="steel.ringbeams.group" position={[0, ev * 2.2, 0]}>
        <Pickable id="steel.ringbeams">
          <mesh geometry={geos.ringPrimary} material={primary} castShadow receiveShadow />
          <mesh geometry={geos.ringSecondary} material={secondary} castShadow receiveShadow />
        </Pickable>
      </group>

      <group name="steel.braces.group" position={[0, ev * 2.2, 0]}>
        <Pickable id="steel.braces">
          <mesh geometry={geos.braces} material={truss} castShadow receiveShadow />
        </Pickable>
      </group>

      <group name="steel.crane.group" position={[0, ev * 3.4, 0]}>
        <Pickable id="steel.crane">
          <mesh geometry={geos.crane} material={primary} castShadow receiveShadow />
          <mesh geometry={geos.hook} material={red} />
        </Pickable>
      </group>

      {/* Platforms, railings, stairs, instruments and luminaires rise together so
          every gangway stays flush with its platform deck while exploded. */}
      <group name="steel.platforms.explode" position={[0, ev * 1.2, 0]}>
        {ALL_PLATFORMS.map((p, i) => (
          <Pickable key={p.id} id={`platform.${p.id}`}>
            <mesh geometry={geos.decks[i]} material={deckMat} castShadow receiveShadow />
            {geos.brackets[i] ? <mesh geometry={geos.brackets[i] as THREE.BufferGeometry} material={primary} castShadow receiveShadow /> : null}
          </Pickable>
        ))}

        <Pickable id="platform.lighting">
          <mesh geometry={geos.lighting} material={glow} />
        </Pickable>

        <group name="platform.instruments.group" scale={[1 + er * 0.1, 1, 1 + er * 0.1]}>
          <Pickable id="platform.instruments">
            <mesh geometry={geos.sensorSteel} material={secondary} castShadow />
            <mesh geometry={geos.sensorTeal} material={teal} />
          </Pickable>
        </group>

        <Pickable id="steel.stairs">
          <mesh geometry={geos.stairsDeck} material={deckMat} castShadow receiveShadow userData={geos.stairSemantics} />
          <mesh geometry={geos.stairsSteel} material={truss} castShadow receiveShadow />
          <mesh geometry={geos.stairsRails} material={yellow} castShadow />
        </Pickable>

        <Pickable id="steel.railings">
          <mesh geometry={geos.railings} material={yellow} castShadow />
        </Pickable>
      </group>

      <group ref={alias} position={[er * 2.2, ev * 0.8, er * 2.2]}>
        <Pickable id="steel.elevator">
          <mesh geometry={geos.elevatorFrame} material={panel} castShadow receiveShadow />
          <mesh geometry={geos.elevatorPanelBack} material={white} />
          <mesh geometry={geos.elevatorCar} material={white} castShadow />
          <mesh geometry={geos.carWindow} material={teal} />
          <mesh geometry={geos.shaftGlass} material={glass} />
        </Pickable>
      </group>
    </group>
  );
}

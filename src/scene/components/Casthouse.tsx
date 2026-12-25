import { useMemo } from 'react';
import * as THREE from 'three';
import { CASTHOUSE, FOUNDATION, TOP_FRAME } from '@/config/equipmentParams';
import { ELEVATION } from '@/config/furnaceParams';
import { outerRadiusAtHeight } from '@/geometry/furnaceProfile';
import { getMaterial } from '@/materials/pbrMaterials';
import { useFurnaceStore } from '@/store/useFurnaceStore';
import { Pickable } from '../Pickable';
import { box, cylinder, merge, rod, torus, tubeFromPoints } from '../buildGeometry';

const DEG = Math.PI / 180;

type V3 = [number, number, number];

/** 出铁场平台顶 / 底标高与平面控制尺寸。 */
const TOP_Y = CASTHOUSE.platformY; // +10.0
const SLAB_BOTTOM_Y = ELEVATION.casthousePlatformBottom; // +9.2
const DECK_T = 0.04; // 钢格栅铺板厚
const SLAB_T = TOP_Y - SLAB_BOTTOM_Y - DECK_T; // 0.76 混凝土板
const HALF_X = 24;
const OUTER_Z = 24;
const CLEAR_R = outerRadiusAtHeight(TOP_Y) + 0.25; // 炉缸钢壳 R=8.10 + 0.25 间隙
const FRAME_HOLE_HALF = 1.55;

/** 屋面落地支柱：位于平台外圈，避开主框架巨柱（±13,±13）。 */
const ROOF_POST_X = 10.2;
const ROOF_POST_Z = [5.0, 15.6] as const;

const COLUMN_XS = [-22.5, -18, -11.2, -6.5, 0, 6.5, 11.2, 18, 22.5];
const COLUMN_ZS = [10.4, 14.8, 19.2, 23.2];
const BEAM_H = 0.52;
const BEAM_TOP_Y = SLAB_BOTTOM_Y - 0.008; // 钢梁顶面与混凝土底板留 8mm 物理退让，彻底消除 2300m² 板梁共面闪烁
const BEAM_C_Y = BEAM_TOP_Y - BEAM_H / 2;
const COLUMN_TOP_Y = BEAM_TOP_Y - BEAM_H;
const COLUMN_HALF = 0.3;

interface TroughParts {
  steel: THREE.BufferGeometry[];
  refractory: THREE.BufferGeometry[];
  hot: THREE.BufferGeometry[];
  slag: THREE.BufferGeometry[];
}
interface MachineParts {
  steel: THREE.BufferGeometry[];
  red: THREE.BufferGeometry[];
  teal: THREE.BufferGeometry[];
}
interface DischargeParts {
  steel: THREE.BufferGeometry[];
  refractory: THREE.BufferGeometry[];
  hot: THREE.BufferGeometry[];
  slag: THREE.BufferGeometry[];
  red: THREE.BufferGeometry[];
}
interface RunnerParts {
  refractory: THREE.BufferGeometry[];
  hot: THREE.BufferGeometry[];
}

/** 合并并释放源几何（merge 会克隆源几何，临时几何不释放会泄漏显存）。 */
function merged(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  if (parts.length === 0) return new THREE.BufferGeometry();
  const result = merge(parts);
  parts.forEach((g) => g.dispose());
  parts.length = 0;
  return result;
}

function atAngle(angleDeg: number, radius: number, y: number): V3 {
  const a = angleDeg * DEG;
  return [Math.cos(a) * radius, y, Math.sin(a) * radius];
}

/** 沿径向布置竖直圆筒，并使其轴线沿 angleDeg 方向。 */
function alignRadial(g: THREE.BufferGeometry, angleDeg: number, x: number, y: number, z: number): THREE.BufferGeometry {
  g.rotateZ(-Math.PI / 2);
  g.rotateY(-angleDeg * DEG);
  g.translate(x, y, z);
  return g;
}

/** 方截面杆件（沿 a→b，截面 size×size，长度方向为局部 X）。 */
function beamBetween(a: V3, b: V3, size: number): THREE.BufferGeometry {
  const va = new THREE.Vector3(...a);
  const vb = new THREE.Vector3(...b);
  const dir = vb.clone().sub(va);
  const len = dir.length();
  const g = new THREE.BoxGeometry(len, size, size);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), dir.clone().normalize()));
  g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  return g;
}

/** 水平直杆件（XZ 平面），盒子长度沿 A→B。 */
function flatBar(x1: number, z1: number, x2: number, z2: number, y: number, h: number, w: number): THREE.BufferGeometry {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const len = Math.hypot(dx, dz);
  const g = new THREE.BoxGeometry(len, h, w);
  g.rotateY(-Math.atan2(dz, dx));
  g.translate((x1 + x2) / 2, y, (z1 + z2) / 2);
  return g;
}

/** 方形等截面截锥罩体（有底有顶的闭合实体，保证任意角度可见）。 */
function frustumXZ(bhx: number, bhz: number, thx: number, thz: number, h: number): THREE.BufferGeometry {
  const b: V3[] = [[-bhx, 0, -bhz], [bhx, 0, -bhz], [bhx, 0, bhz], [-bhx, 0, bhz]];
  const t: V3[] = [[-thx, h, -thz], [thx, h, -thz], [thx, h, thz], [-thx, h, thz]];
  const quads: V3[][] = [
    [b[0], b[1], b[2], b[3]],
    [t[0], t[1], t[2], t[3]],
    [b[0], b[1], t[1], t[0]],
    [b[1], b[2], t[2], t[1]],
    [b[2], b[3], t[3], t[2]],
    [b[3], b[0], t[0], t[3]],
  ];
  const center = new THREE.Vector3(0, h / 2, 0);
  const positions: number[] = [];
  const tri = (a: THREE.Vector3, b2: THREE.Vector3, c: THREE.Vector3) => {
    positions.push(a.x, a.y, a.z, b2.x, b2.y, b2.z, c.x, c.y, c.z);
  };
  for (const q of quads) {
    const p = q.map((v) => new THREE.Vector3(...v));
    const n = new THREE.Vector3().subVectors(p[1], p[0]).cross(new THREE.Vector3().subVectors(p[2], p[0]));
    const cent = p[0].clone().add(p[1]).add(p[2]).add(p[3]).multiplyScalar(0.25).sub(center);
    if (n.dot(cent) < 0) {
      tri(p[0], p[2], p[1]);
      tri(p[0], p[3], p[2]);
    } else {
      tri(p[0], p[1], p[2]);
      tri(p[0], p[2], p[3]);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.computeVertexNormals();
  return g;
}

// ---------------------------------------------------------------------------
// 平台 / 柱梁 / 栏杆 / 钢梯
// ---------------------------------------------------------------------------

function addRectHole(shape: THREE.Shape, cx: number, cz: number, half: number): void {
  const p = new THREE.Path();
  p.moveTo(cx - half, cz - half);
  p.lineTo(cx - half, cz + half);
  p.lineTo(cx + half, cz + half);
  p.lineTo(cx + half, cz - half);
  p.closePath();
  shape.holes.push(p);
}

/** 南侧（+Z）平台板平面：矩形 48m×24m 减去炉缸避让半圆、主框架柱洞与屋面柱洞。 */
function makePlatformShape(): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(-HALF_X, 0);
  s.lineTo(-CLEAR_R, 0);
  s.absarc(0, 0, CLEAR_R, Math.PI, 0, true);
  s.lineTo(HALF_X, 0);
  s.lineTo(HALF_X, OUTER_Z);
  s.lineTo(-HALF_X, OUTER_Z);
  s.closePath();
  for (const sx of [-1, 1]) {
    addRectHole(s, sx * TOP_FRAME.columnXZ, TOP_FRAME.columnXZ, FRAME_HOLE_HALF);
    for (const z of ROOF_POST_Z) addRectHole(s, sx * ROOF_POST_X, z, 0.5);
  }
  return s;
}

/** 挤出平台板（顶面 topY，厚 thickness），南半；北半由 rotateY(π) 生成。 */
function makeSlabGeometry(topY: number, thickness: number): THREE.BufferGeometry {
  const g = new THREE.ExtrudeGeometry(makePlatformShape(), {
    depth: thickness,
    bevelEnabled: false,
    curveSegments: 36,
  });
  g.rotateX(Math.PI / 2);
  g.translate(0, topY, 0);
  return g;
}

/** 供指：south 坐标系下，该柱位是否与沟槽/设备/孔洞冲突。 */
function distToSeg(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const l2 = dx * dx + dz * dz;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2)) : 0;
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}

const SOUTH_TAP_SEGMENTS: Array<[number, number, number, number]> = [
  // main trough 60°/120° (mirror in X; pass absX)
  [4.26, 7.38, 9.68, 16.77],
  [10.53, 18.24, 13.856, 24.0],
  [11.26, 16.82, 24.0, 17.5],
];

function isReservedColumnPos(x: number, z: number): boolean {
  const ax = Math.abs(x);
  if (z < 0.55 || z > OUTER_Z - 0.55 || ax > HALF_X - 0.55) return true;
  // 避开高炉基础环（外径 11.6）与 8 个径向加劲墩（中心 r=11.85，径向半深 1.1、切向半宽 0.95）。
  if (Math.hypot(x, z) < FOUNDATION.ringOuterRadius + 0.55) return true;
  for (let i = 0; i < FOUNDATION.buttressCount; i += 1) {
    const a = (22.5 + (i * 360) / FOUNDATION.buttressCount) * DEG;
    const c = Math.cos(a);
    const s = Math.sin(a);
    const dx = x - (FOUNDATION.ringOuterRadius + 0.25) * c;
    const dz = z - (FOUNDATION.ringOuterRadius + 0.25) * s;
    if (Math.abs(dx * c + dz * s) < 1.1 + 0.35 && Math.abs(-dx * s + dz * c) < 0.95 + 0.35) return true;
  }
  // ±13,±13 主框架巨柱及屋面柱洞
  if (Math.abs(ax - TOP_FRAME.columnXZ) < 2.0 && Math.abs(z - TOP_FRAME.columnXZ) < 2.0) return true;
  if (Math.abs(ax - ROOF_POST_X) < 1.25 && ROOF_POST_Z.some((rz) => Math.abs(z - rz) < 1.25)) return true;
  for (const [ax1, az1, ax2, az2] of SOUTH_TAP_SEGMENTS) {
    if (distToSeg(ax, z, ax1, az1, ax2, az2) < 1.7) return true;
  }
  if (Math.hypot(ax - 10.1, z - 17.49) < 2.4) return true;
  // 60° 出铁口局部坐标：lx = x*sin60 - z*cos60，r = x*cos60 + z*sin60
  const lx = ax * Math.sin(60 * DEG) - z * Math.cos(60 * DEG);
  const r = ax * Math.cos(60 * DEG) + z * Math.sin(60 * DEG);
  if (Math.abs(lx) > 0.95 && Math.abs(lx) < 3.05 && r > 9.0 && r < 11.95) return true;
  if (Math.abs(lx) > 2.5 && Math.abs(lx) < 3.75 && Math.abs(r - 10.55) < 0.7) return true;
  if (Math.abs(lx) > 2.5 && Math.abs(lx) < 3.75 && Math.abs(r - 12.9) < 0.7) return true;
  return false;
}

/** 直跑安全护栏（含上/中横杆、立柱、踢脚板），gaps 为沿 A→B 的距离区间。 */
function addRailing(
  parts: THREE.BufferGeometry[],
  ax: number,
  az: number,
  bx: number,
  bz: number,
  gaps: Array<[number, number]>,
  yBase = TOP_Y,
  height = 1.1,
): void {
  const dx = bx - ax;
  const dz = bz - az;
  const len = Math.hypot(dx, dz);
  if (len < 0.2) return;
  const ux = dx / len;
  const uz = dz / len;
  let intervals: Array<[number, number]> = [[0, len]];
  for (const [g0, g1] of gaps) {
    const next: Array<[number, number]> = [];
    for (const [a0, a1] of intervals) {
      if (g1 <= a0 || g0 >= a1) {
        next.push([a0, a1]);
        continue;
      }
      if (g0 > a0 + 0.05) next.push([a0, Math.min(a1, g0)]);
      if (g1 < a1 - 0.05) next.push([Math.max(a0, g1), a1]);
    }
    intervals = next;
  }
  for (const [s0, s1] of intervals) {
    if (s1 - s0 < 0.28) continue;
    const x0 = ax + ux * s0;
    const z0 = az + uz * s0;
    const x1 = ax + ux * s1;
    const z1 = az + uz * s1;
    parts.push(rod([x0, yBase + height, z0], [x1, yBase + height, z1], 0.042, 6));
    parts.push(rod([x0, yBase + height * 0.54, z0], [x1, yBase + height * 0.54, z1], 0.032, 6));
    parts.push(flatBar(x0, z0, x1, z1, yBase + 0.075, 0.15, 0.028));
    const n = Math.max(1, Math.ceil((s1 - s0) / 1.75));
    for (let i = 0; i <= n; i += 1) {
      const s = s0 + ((s1 - s0) * i) / n;
      const px = ax + ux * s;
      const pz = az + uz * s;
      parts.push(rod([px, yBase, pz], [px, yBase + height + 0.02, pz], 0.046, 6));
    }
  }
}

/** 炉缸避让洞弧形护栏（跳过出铁口沟槽开口）。 */
function addArcRailing(parts: THREE.BufferGeometry[], radius: number, skipDegs: number[]): void {
  const step = 3;
  const halfGap = 8.6;
  for (let a = 0; a < 180; a += step) {
    const mid = a + step / 2;
    const nearTap = skipDegs.some((s) => Math.abs(((mid - s + 540) % 360) - 180) < halfGap);
    if (nearTap) continue;
    const p0 = atAngle(a, radius, TOP_Y);
    const p1 = atAngle(a + step, radius, TOP_Y);
    parts.push(rod([p0[0], TOP_Y + 1.1, p0[2]], [p1[0], TOP_Y + 1.1, p1[2]], 0.04, 6));
    parts.push(rod([p0[0], TOP_Y + 0.57, p0[2]], [p1[0], TOP_Y + 0.57, p1[2]], 0.03, 6));
    if (a % 6 === 0) parts.push(rod([p0[0], TOP_Y, p0[2]], [p0[0], TOP_Y + 1.12, p0[2]], 0.044, 6));
  }
}

interface PlatformSideParts {
  concrete: THREE.BufferGeometry[];
  deck: THREE.BufferGeometry[];
  steel: THREE.BufferGeometry[];
  railing: THREE.BufferGeometry[];
}

/** 斜钢梯（南半：+Z 方向自 z0 上升到平台顶面的附墙工业梯 + 顶部休息平台）。 */
function addStairs(out: PlatformSideParts, xSign: number): void {
  const width = 1.55;
  // 休息平台内边留 4mm 防共面退让缝，避免与平台边缘（x=±24）竖向共面闪面。
  const stairX = xSign * (HALF_X + width / 2 + 0.004);
  const steps = 50;
  const rise = TOP_Y / steps;
  const tread = 0.264;
  const z0 = 0.55;
  const runTop = z0 + steps * tread; // 13.75
  const landLen = 2.35;
  const zLandEnd = runTop + landLen; // 16.10

  // 踏步（每级 0.2m 高差、0.264m 踏面）
  for (let i = 0; i < steps; i += 1) {
    const top = (i + 1) * rise;
    out.steel.push(box(width, 0.055, tread + 0.02, stairX, top - 0.0275, z0 + (i + 0.5) * tread));
  }
  // 顶部休息平台面板（顶面与出铁场同高）
  out.steel.push(box(width, 0.075, landLen, stairX, TOP_Y - 0.0375, runTop + landLen / 2));

  // 斜梁（两侧）
  const slopeY0 = 0.14;
  const slopeY1 = TOP_Y - 0.14;
  const stringerAngle = Math.atan2(slopeY1 - slopeY0, runTop - z0);
  for (const sx of [-1, 1]) {
    const g = new THREE.BoxGeometry(0.13, 0.34, Math.hypot(slopeY1 - slopeY0, runTop - z0) + 0.3);
    g.rotateX(-stringerAngle);
    g.translate(stairX + sx * (width / 2 + 0.045), (slopeY0 + slopeY1) / 2 - 0.10, (z0 + runTop) / 2);
    out.steel.push(g);
  }

  // 梯段支柱（两侧，落地）
  for (const zc of [4.0, 8.9, 13.2]) {
    const lineY = slopeY0 + ((zc - z0) / (runTop - z0)) * (slopeY1 - slopeY0);
    for (const sx of [-1, 1]) {
      const px = stairX + sx * (width / 2 + 0.045);
      out.concrete.push(box(0.42, 0.10, 0.42, px, 0.05, zc));
      out.steel.push(box(0.13, lineY - 0.2, 0.13, px, (lineY - 0.2) / 2, zc));
    }
  }
  // 休息平台外角落地支柱
  for (const sx of [-1, 1]) {
    out.concrete.push(box(0.48, 0.12, 0.48, stairX + sx * (width / 2 - 0.06), 0.06, zLandEnd - 0.12));
    out.steel.push(box(0.16, TOP_Y - 0.075, 0.16, stairX + sx * (width / 2 - 0.06), (TOP_Y - 0.075) / 2, zLandEnd - 0.12));
  }

  // 梯段斜扶手（两侧立柱 + 上/中扶手）
  const railH = 1.06;
  for (const sx of [-1, 1]) {
    const rx = stairX + sx * (width / 2 + 0.06);
    for (let i = 0; i <= 6; i += 1) {
      const zc = z0 + 0.3 + ((runTop - z0 - 0.5) * i) / 6;
      const baseY = slopeY0 + ((zc - z0) / (runTop - z0)) * (slopeY1 - slopeY0);
      out.railing.push(rod([rx, baseY, zc], [rx, baseY + railH, zc], 0.042, 6));
    }
    const ya = slopeY0 + railH;
    const yb = slopeY1 + railH;
    out.railing.push(rod([rx, ya, z0 + 0.2], [rx, yb, runTop + 0.15], 0.045, 6));
    out.railing.push(rod([rx, ya - 0.5, z0 + 0.2], [rx, yb - 0.5, runTop + 0.15], 0.032, 6));
  }
  // 休息平台护栏：外侧 + 远端各一道；靠梯段入口一侧与靠平台一侧留作通行口
  addRailing(out.railing, stairX + (width / 2 + 0.04) * xSign, runTop, stairX + (width / 2 + 0.04) * xSign, zLandEnd, []);
  addRailing(out.railing, stairX - width / 2 - 0.04, zLandEnd, stairX + width / 2 + 0.04, zLandEnd, []);
}

/** 南半平台（+Z）：板、铺板、柱、梁、支撑、护栏、两部钢梯。 */
function buildSouthPlatform(): PlatformSideParts {
  const out: PlatformSideParts = { concrete: [], deck: [], steel: [], railing: [] };

  out.concrete.push(makeSlabGeometry(TOP_Y - DECK_T, SLAB_T));
  out.deck.push(makeSlabGeometry(TOP_Y, DECK_T));

  // ---- 承重柱阵列（按沟槽/设备/柱洞过滤） ----
  const keptByRow = new Map<number, number[]>();
  for (const z of COLUMN_ZS) {
    const kept: number[] = [];
    for (const x of COLUMN_XS) {
      if (isReservedColumnPos(x, z)) continue;
      kept.push(x);
      out.concrete.push(box(0.95, 0.22, 0.95, x, 0.113, z));
      const colBottom = 0.223;
      const colTop = COLUMN_TOP_Y - 0.144;
      out.concrete.push(box(COLUMN_HALF * 2, colTop - colBottom, COLUMN_HALF * 2, x, (colTop + colBottom) / 2, z));
      out.steel.push(box(0.94, 0.14, 0.94, x, COLUMN_TOP_Y - 0.074, z));
    }
    keptByRow.set(z, kept);
  }

  // ---- 内缘支承列（z=4.9）：托住平台靠炉侧/南北拼缝一侧的纵梁 ----
  // 该排横梁若通长布置会穿过炉缸，因此只在炉外落柱（|x|=18、22.5）。
  // |x|=11.2 处是 x=22.5°/157.5° 基础加劲墩，不能再落柱故不纳入本排。
  for (const sx of [-1, 1]) {
    for (const ax of [18, 22.5]) {
      const cx = sx * ax;
      out.concrete.push(box(0.95, 0.22, 0.95, cx, 0.113, 4.9));
      const colBottom = 0.223;
      const colTop = COLUMN_TOP_Y - 0.144;
      out.concrete.push(box(COLUMN_HALF * 2, colTop - colBottom, COLUMN_HALF * 2, cx, (colTop + colBottom) / 2, 4.9));
      out.steel.push(box(0.94, 0.14, 0.94, cx, COLUMN_TOP_Y - 0.074, 4.9));
    }
    // 18~22.5 柱间交叉斜撑
    out.steel.push(rod([sx * 18, 0.75, 4.9], [sx * 22.5, COLUMN_TOP_Y - 0.4, 4.9], 0.06, 6));
    out.steel.push(rod([sx * 22.5, 0.75, 4.9], [sx * 18, COLUMN_TOP_Y - 0.4, 4.9], 0.06, 6));
  }

  // ---- 底部钢梁格（腹板扣除翼缘厚度，纵横翼缘错开 4mm 消除交叉共面） ----
  const webH = BEAM_H - 0.12;
  for (const z of COLUMN_ZS) {
    out.steel.push(box(2 * HALF_X - 0.9, webH, 0.30, 0, BEAM_C_Y, z));
    out.steel.push(box(2 * HALF_X - 0.9, 0.058, 0.48, 0, BEAM_TOP_Y - 0.029, z));
    out.steel.push(box(2 * HALF_X - 0.9, 0.058, 0.48, 0, BEAM_TOP_Y - BEAM_H + 0.029, z));
  }
  for (const x of COLUMN_XS) {
    const zStart = Math.abs(x) < CLEAR_R ? Math.sqrt(CLEAR_R * CLEAR_R - x * x) + 0.5 : 0.35;
    const zEnd = OUTER_Z - 0.25;
    const len = zEnd - zStart;
    if (len < 0.4) continue;
    out.steel.push(box(0.292, webH - 0.008, len, x, BEAM_C_Y, (zStart + zEnd) / 2));
    out.steel.push(box(0.47, 0.054, len, x, BEAM_TOP_Y - 0.031, (zStart + zEnd) / 2));
    out.steel.push(box(0.47, 0.054, len, x, BEAM_TOP_Y - BEAM_H + 0.031, (zStart + zEnd) / 2));
  }
  // 四周圈梁与内缘边梁
  out.steel.push(box(2 * HALF_X + 0.2, 0.56, 0.34, 0, BEAM_TOP_Y - 0.28, OUTER_Z - 0.2));
  for (const sx of [-1, 1]) {
    out.steel.push(box(0.34, 0.56, OUTER_Z - 0.2, sx * (HALF_X - 0.2), BEAM_TOP_Y - 0.28, OUTER_Z / 2 + 0.1));
    const a0 = Math.sqrt(CLEAR_R * CLEAR_R - (CLEAR_R * 0)) + 0.35;
    const lenEdge = HALF_X - 0.2 - a0;
    out.steel.push(box(lenEdge, 0.5, 0.28, sx * (a0 + lenEdge / 2), BEAM_TOP_Y - 0.25, 0.24));
  }

  // ---- 柱间斜撑（每行相邻两柱间交叉布置） ----
  for (const z of COLUMN_ZS) {
    const kept = keptByRow.get(z) ?? [];
    for (let i = 0; i < kept.length - 1; i += 1) {
      const x1 = kept[i];
      const x2 = kept[i + 1];
      if (x2 - x1 > 8.2) continue;
      if ((i + Math.round(z)) % 2 === 0) {
        out.steel.push(rod([x1, 0.75, z], [x2, COLUMN_TOP_Y - 0.4, z], 0.06, 6));
      } else {
        out.steel.push(rod([x2, 0.75, z], [x1, COLUMN_TOP_Y - 0.4, z], 0.06, 6));
      }
    }
  }

  // ---- 四周安全护栏 ----
  const spoutGapX = 13.856;
  addRailing(out.railing, -HALF_X, OUTER_Z, HALF_X, OUTER_Z, [
    [spoutGapX - 1.25 + HALF_X, spoutGapX + 1.25 + HALF_X],
    [-spoutGapX - 1.25 + HALF_X, -spoutGapX + 1.25 + HALF_X],
  ]);
  for (const sx of [-1, 1]) {
    // 东/西边缘：楼梯平台开口 + 熔渣支沟出口开口
    addRailing(out.railing, sx * HALF_X, 0, sx * HALF_X, OUTER_Z, [
      [13.55, 16.25],
      [16.68, 18.32],
    ]);
  }
  addArcRailing(out.railing, CLEAR_R, [60, 120]);

  // ---- 东/西两侧落地钢梯 ----
  addStairs(out, 1);
  addStairs(out, -1);

  return out;
}

/** 把南半几何绕 Y 轴转 180° 得到北半（旋转保持法线与三角绕序，避免镜像翻面）。 */
function rotateHalf(list: THREE.BufferGeometry[]): void {
  list.forEach((g) => g.rotateY(Math.PI));
}

// ---------------------------------------------------------------------------
// 屋面与屋面支柱
// ---------------------------------------------------------------------------

function roofPanel(side: number, centerZ: number): THREE.BufferGeometry {
  const halfDepth = CASTHOUSE.roofHalfDepth;
  const rise = CASTHOUSE.roofRidgeY - CASTHOUSE.roofEaveY;
  const slope = Math.atan2(rise, halfDepth);
  const panelLength = Math.hypot(halfDepth, rise) + 0.45;
  const g = new THREE.BoxGeometry(CASTHOUSE.roofHalfLength * 2 + 0.8, 0.18, panelLength);
  g.rotateX(slope * side);
  g.translate(0, (CASTHOUSE.roofRidgeY + CASTHOUSE.roofEaveY) / 2 + 0.06, centerZ + side * (halfDepth / 2 + 0.05));
  return g;
}

function buildRoofs(): { steel: THREE.BufferGeometry; frame: THREE.BufferGeometry } {
  const roofParts: THREE.BufferGeometry[] = [];
  const frameParts: THREE.BufferGeometry[] = [];

  for (const canopyZ of [-CASTHOUSE.canopyCenterZ, CASTHOUSE.canopyCenterZ]) {
    roofParts.push(roofPanel(1, canopyZ), roofPanel(-1, canopyZ));
    roofParts.push(box(CASTHOUSE.roofHalfLength * 2 + 0.9, 0.22, 0.32, 0, CASTHOUSE.roofRidgeY + 0.12, canopyZ));
    for (const sz of [-1, 1]) {
      roofParts.push(box(CASTHOUSE.roofHalfLength * 2 + 0.8, 0.2, 0.22, 0, CASTHOUSE.roofEaveY + 0.04, canopyZ + sz * CASTHOUSE.roofHalfDepth));
      roofParts.push(box(CASTHOUSE.roofHalfLength * 2 + 0.8, 0.16, 0.16, 0, CASTHOUSE.roofEaveY - 0.15, canopyZ + sz * (CASTHOUSE.roofHalfDepth + 0.12)));
    }
    for (const p of [0.25, 0.5, 0.75]) {
      for (const side of [-1, 1]) {
        const zz = canopyZ + side * CASTHOUSE.roofHalfDepth * p;
        const yy = CASTHOUSE.roofRidgeY - (CASTHOUSE.roofRidgeY - CASTHOUSE.roofEaveY) * p + 0.16;
        roofParts.push(box(CASTHOUSE.roofHalfLength * 2 + 0.6, 0.11, 0.15, 0, yy, zz));
      }
    }
    // 屋面桁架
    for (const tx of [-7.4, 0, 7.4]) {
      const yEave = CASTHOUSE.roofEaveY - 0.25;
      const yRidge = CASTHOUSE.roofRidgeY - 0.25;
      frameParts.push(rod([tx, yEave, canopyZ - CASTHOUSE.roofHalfDepth], [tx, yRidge, canopyZ], 0.1, 8));
      frameParts.push(rod([tx, yEave, canopyZ + CASTHOUSE.roofHalfDepth], [tx, yRidge, canopyZ], 0.1, 8));
      frameParts.push(rod([tx, yEave, canopyZ - CASTHOUSE.roofHalfDepth], [tx, yEave, canopyZ + CASTHOUSE.roofHalfDepth], 0.11, 8));
      frameParts.push(rod([tx, yEave, canopyZ - 2.0], [tx, yRidge - 0.2, canopyZ], 0.075, 8));
      frameParts.push(rod([tx, yEave, canopyZ + 2.0], [tx, yRidge - 0.2, canopyZ], 0.075, 8));
    }
  }

  // 8 根落地屋面柱：x=±10.2，z=±5.0 / ±15.6；避开主框架柱并穿过平台预留柱洞。
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const x = sx * ROOF_POST_X;
      for (const [i, az] of ROOF_POST_Z.entries()) {
        const z = sz * az;
        frameParts.push(box(0.9, 0.16, 0.9, x, 0.08, z));
        frameParts.push(box(0.44, CASTHOUSE.roofEaveY, 0.44, x, CASTHOUSE.roofEaveY / 2, z));
        // 柱脚加劲
        frameParts.push(box(0.7, 0.3, 0.7, x, 0.31, z));
        if (i === 1) {
          // 外排柱偏离檐梁 1.4m，用牛腿挑梁与斜撑托住檐口梁
          frameParts.push(box(0.3, 0.26, 1.65, x, CASTHOUSE.roofEaveY - 0.12, sz * 16.28));
          frameParts.push(rod([x, 14.55, z], [x, CASTHOUSE.roofEaveY - 0.2, sz * 17.0], 0.065, 8));
        }
      }
    }
  }

  return { steel: merged(roofParts), frame: merged(frameParts) };
}

// ---------------------------------------------------------------------------
// 铁沟 / 撇渣器 / 支沟
// ---------------------------------------------------------------------------

/**
 * 真实开口 U 形槽：钢制外壳 + 耐火内衬 + 槽内铁水/熔渣带。
 * 起点 A、终点 B 均为槽底基准线，允许倾斜（用于摆动流嘴、渣溜槽）。
 */
function addTroughSegment(
  parts: TroughParts,
  A: V3,
  B: V3,
  width: number,
  height: number,
  opts: { hot?: boolean; ribs?: boolean; liquid?: 'hot' | 'slag' } = {},
): void {
  const va = new THREE.Vector3(...A);
  const vb = new THREE.Vector3(...B);
  const zAxis = vb.clone().sub(va);
  const len = zAxis.length();
  if (len < 0.05) return;
  zAxis.normalize();
  const xAxis = new THREE.Vector3(zAxis.z, 0, -zAxis.x);
  if (xAxis.lengthSq() < 1e-6) xAxis.set(1, 0, 0);
  xAxis.normalize();
  const yAxis = new THREE.Vector3().crossVectors(zAxis, xAxis).normalize();
  const mid = va.clone().add(vb).multiplyScalar(0.5);
  const M = new THREE.Matrix4().makeBasis(xAxis, yAxis, zAxis).setPosition(mid);
  const push = (list: THREE.BufferGeometry[], w: number, h: number, d: number, x: number, y: number, z: number) => {
    const g = new THREE.BoxGeometry(w, h, d);
    g.translate(x, y, z);
    g.applyMatrix4(M);
    list.push(g);
  };

  const tS = 0.07;
  const tL = 0.17;
  const pad = 0.08;
  const steelBaseH = 0.075;
  const offFloor = pad + steelBaseH; // 0.155
  const liningBaseH = Math.max(0.14, height * 0.24);
  const offCavity = offFloor + liningBaseH;
  const wallH = height - offFloor;

  // 底部垫钢板（与平台顶面留 3mm 防共面退让）
  push(parts.steel, width + 0.16, pad, len + 0.08, 0, pad / 2 + 0.003, 0);
  // 钢外壳底板
  push(parts.steel, width, steelBaseH, len, 0, offFloor - steelBaseH / 2 + 0.003, 0);
  // 耐火内衬底（与钢底板和侧壁留 3mm 防共面间距）
  push(parts.refractory, width - 2 * tS - 0.006, liningBaseH, len - 0.014, 0, offFloor + 0.006 + liningBaseH / 2, 0);

  for (const side of [-1, 1]) {
    // 钢外壳侧板
    push(parts.steel, tS, wallH, len, side * (width / 2 - tS / 2), offFloor + 0.003 + wallH / 2, 0);
    // 槽沿压顶角钢
    push(parts.steel, tS + 0.055, 0.045, len + 0.02, side * (width / 2 - tS / 2), offFloor + 0.003 + wallH + 0.023, 0);
    // 耐火侧壁
    const lh = Math.max(0.1, height - offCavity - 0.014);
    push(parts.refractory, tL - 0.004, lh, len - 0.04, side * (width / 2 - tS - tL / 2 - 0.002), offCavity + 0.006 + lh / 2, 0);
  }

  // 槽内铁水/熔渣液面
  const innerW = width - 2 * (tS + tL) - 0.06;
  if (opts.hot !== false) {
    const liquidList = opts.liquid === 'slag' ? parts.slag : parts.hot;
    push(liquidList, innerW, 0.05, len - 0.08, 0, offCavity + 0.025, 0);
  }
  // 横向支座肋板
  if (opts.ribs !== false) {
    const n = Math.max(2, Math.round(len / 2.4));
    for (let i = 0; i <= n; i += 1) {
      const z = -len / 2 + 0.16 + ((len - 0.32) * i) / n;
      push(parts.steel, width + 0.28, 0.13, 0.16, 0, 0.065, z);
    }
  }
}

function addRadialTrough(
  parts: TroughParts,
  thetaDeg: number,
  rStart: number,
  rEnd: number,
  width: number,
  height: number,
  yBase = TOP_Y,
): void {
  const a = thetaDeg * DEG;
  const A: V3 = [Math.cos(a) * rStart, yBase, Math.sin(a) * rStart];
  const B: V3 = [Math.cos(a) * rEnd, yBase, Math.sin(a) * rEnd];
  addTroughSegment(parts, A, B, width, height);
}

/** 活动沟盖：沿主铁沟成对双开钢盖板（耐火衬里），开启 58° 露出槽内铁水。 */
function addMainTroughCovers(
  parts: TroughParts,
  thetaDeg: number,
  rStart: number,
  rEnd: number,
  width: number,
  height: number,
): void {
  const a = thetaDeg * DEG;
  const A = new THREE.Vector3(Math.cos(a) * rStart, TOP_Y, Math.sin(a) * rStart);
  const B = new THREE.Vector3(Math.cos(a) * rEnd, TOP_Y, Math.sin(a) * rEnd);
  const zAxis = B.clone().sub(A);
  const len = zAxis.length();
  zAxis.normalize();
  const xAxis = new THREE.Vector3(zAxis.z, 0, -zAxis.x).normalize();
  const yAxis = new THREE.Vector3().crossVectors(zAxis, xAxis).normalize();
  const M = new THREE.Matrix4().makeBasis(xAxis, yAxis, zAxis).setPosition(A.clone().add(B).multiplyScalar(0.5));

  const hingeX = width / 2 + 0.065;
  const hingeY = height + 0.095;
  const openA = 58 * DEG;
  const leafW = hingeX - 0.025;
  const covStart = 0.55;
  const covEnd = rEnd - rStart - 1.25;
  const panels = Math.max(4, Math.floor((covEnd - covStart) / 1.08));
  const pitch = (covEnd - covStart) / panels;

  const place = (g: THREE.BufferGeometry): THREE.BufferGeometry => {
    g.applyMatrix4(M);
    return g;
  };

  for (let i = 0; i < panels; i += 1) {
    const z = -len / 2 + covStart + (i + 0.5) * pitch;
    const plen = pitch - 0.07;
    for (const side of [-1, 1]) {
      // 钢外盖板
      const leaf = new THREE.BoxGeometry(leafW, 0.055, plen);
      leaf.translate(-side * leafW / 2, 0.04, 0);
      leaf.rotateZ(-side * openA);
      leaf.translate(side * hingeX, hingeY, z);
      parts.steel.push(place(leaf));
      // 耐材内衬（盖板下表面）
      const lining = new THREE.BoxGeometry(leafW - 0.03, 0.035, plen - 0.04);
      lining.translate(-side * (leafW - 0.03) / 2, -0.005, 0);
      lining.rotateZ(-side * openA);
      lining.translate(side * hingeX, hingeY, z);
      parts.refractory.push(place(lining));
      // 铰轴
      const pin = new THREE.CylinderGeometry(0.045, 0.045, plen + 0.03, 8);
      pin.rotateX(Math.PI / 2);
      pin.translate(side * hingeX, hingeY, z);
      parts.steel.push(place(pin));
      // 铰座耳板：从槽沿压顶角钢向上生根，包住铰轴
      const ear = new THREE.BoxGeometry(0.14, 0.20, 0.10);
      ear.translate(side * (hingeX - 0.065), hingeY - 0.09, z);
      parts.steel.push(place(ear));
    }
  }
}

/**
 * 撇渣器（砂口/拨渣器）：钢壳 + 厚耐火内衬 + 横跨槽内的挡渣坝。
 * 近端开口接主铁沟，远端开口接铁水支沟，靠渣侧开口接熔渣支沟。
 */
function addSkimmer(
  parts: TroughParts,
  thetaDeg: number,
  rC: number,
  slagSide: number,
): void {
  const rotY = Math.PI / 2 - thetaDeg * DEG;
  const add = (list: THREE.BufferGeometry[], w: number, h: number, d: number, x: number, y: number, r: number) => {
    const g = new THREE.BoxGeometry(w, h, d);
    g.translate(x, y, r);
    g.rotateY(rotY);
    list.push(g);
  };
  const y0 = TOP_Y;
  const hw = 1.38;
  const hl = 0.88;
  const wt = 0.075;
  const wh = 0.95;
  const yBase = y0 + 0.09;
  const wallY = yBase + wh / 2;

  // 钢底板
  add(parts.steel, 2 * hw + 0.16, 0.09, 2 * hl + 0.16, 0, y0 + 0.045, rC);
  // 非出渣侧整墙
  add(parts.steel, wt, wh, 2 * hl, -slagSide * (hw - wt / 2), wallY, rC);
  // 出渣侧：留 0.84m 宽溢渣口，下部为钢门槛
  const slagOpenLen = 0.84;
  const sSeg = (2 * hl - slagOpenLen) / 2;
  add(parts.steel, wt, wh, sSeg, slagSide * (hw - wt / 2), wallY, rC - hl + sSeg / 2);
  add(parts.steel, wt, wh, sSeg, slagSide * (hw - wt / 2), wallY, rC + hl - sSeg / 2);
  add(parts.steel, wt, 0.18, slagOpenLen, slagSide * (hw - wt / 2), yBase + 0.09, rC);

  // 两端墙：主沟入口 1.20m、铁水支沟出口 0.80m 留空，下为钢门槛
  const addEndWall = (zLocal: number, openW: number) => {
    const sideW = (2 * hw - openW) / 2;
    add(parts.steel, sideW, wh, wt, -(hw - sideW / 2), wallY, zLocal);
    add(parts.steel, sideW, wh, wt, hw - sideW / 2, wallY, zLocal);
    add(parts.steel, openW, 0.22, wt, 0, yBase + 0.11, zLocal);
  };
  addEndWall(rC - hl + wt / 2, 1.20);
  addEndWall(rC + hl - wt / 2, 0.80);

  // 耐火炉底
  const floorTop = yBase + 0.25;
  add(parts.refractory, 2 * (hw - wt), 0.25, 2 * (hl - wt), 0, yBase + 0.125, rC);
  // 耐火侧衬（出渣侧留口）
  const innerHX = hw - wt - 0.11;
  const linWallH = 0.70;
  const linY = floorTop + linWallH / 2;
  const linT = 0.22;
  add(parts.refractory, linT, linWallH, 2 * (hl - wt), -slagSide * innerHX, linY, rC);
  const linLen = 2 * (hl - wt);
  const linOpen = 0.92;
  const lSeg = (linLen - linOpen) / 2;
  add(parts.refractory, linT, linWallH, lSeg, slagSide * innerHX, linY, rC - (hl - wt) + lSeg / 2);
  add(parts.refractory, linT, linWallH, lSeg, slagSide * innerHX, linY, rC + (hl - wt) - lSeg / 2);
  // 两端耐火衬壁（留主沟/铁水出口）
  const innerLZ = hl - wt - 0.11;
  const linFullW = 2 * innerHX - linT; // 2.17
  for (const [zLocal, openW] of [[rC - innerLZ, 1.14], [rC + innerLZ, 0.74]] as Array<[number, number]>) {
    const segW = (linFullW - openW) / 2;
    add(parts.refractory, segW, linWallH, linT, -(innerHX - linT / 2 - segW / 2), linY, zLocal);
    add(parts.refractory, segW, linWallH, linT, innerHX - linT / 2 - segW / 2, linY, zLocal);
  }
  // 撇渣坝（砂口挡墙）：中下部留 0.46m 宽 × 0.26m 高铁水过口，铁水从坝下砂口流向铁水支沟，
  // 熔渣被坝顶挡在近端并从出渣侧溢渣口排向渣支沟。
  const damW = linFullW + 0.06;
  const notchW = 0.46;
  const notchH = 0.26;
  const cheekW = (damW - notchW) / 2;
  const cheekX = notchW / 2 + cheekW / 2;
  add(parts.refractory, cheekW, 0.64, 0.40, -cheekX, floorTop + 0.32, rC);
  add(parts.refractory, cheekW, 0.64, 0.40, cheekX, floorTop + 0.32, rC);
  add(parts.refractory, notchW, 0.64 - notchH, 0.40, 0, floorTop + notchH + (0.64 - notchH) / 2, rC);
  add(parts.hot, notchW - 0.04, 0.05, 0.42, 0, floorTop + 0.025, rC); // 砂口内铁水带
  // 坝顶压条
  add(parts.steel, linFullW + 0.12, 0.05, 0.24, 0, floorTop + 0.665, rC);
  // 坝两侧液面
  add(parts.hot, linFullW - 0.04, 0.05, 0.58, 0, floorTop + 0.025, rC - 0.50);
  add(parts.hot, linFullW - 0.04, 0.05, 0.58, 0, floorTop + 0.025, rC + 0.50);
}

/** 出铁口小沟与贴壳铁口门框：炉缸钢壳 R=8.10m 焊接钢框套 + 受铁口挡墙 + 入流铁水，消除壳沟断缝。 */
function addReceivingLip(parts: TroughParts, thetaDeg: number): void {
  const rotY = Math.PI / 2 - thetaDeg * DEG;
  const add = (list: THREE.BufferGeometry[], w: number, h: number, d: number, x: number, y: number, r: number) => {
    const g = new THREE.BoxGeometry(w, h, d);
    g.translate(x, y, r);
    g.rotateY(rotY);
    list.push(g);
  };
  // 焊接在炉缸钢壳开口外表面的钢制出铁口框套（R=8.06..8.44m, 中心 Y=10.50m）
  add(parts.steel, 1.88, 0.14, 0.40, 0, 11.02, 8.24); // 上横框梁
  add(parts.steel, 1.88, 0.14, 0.40, 0, 9.98, 8.24);  // 下横框梁
  for (const s of [-1, 1]) {
    add(parts.steel, 0.15, 1.18, 0.40, s * 0.87, 10.50, 8.24); // 左右立框柱
    add(parts.steel, 0.24, 1.24, 0.07, s * 0.87, 10.50, 8.43); // 前部螺栓法兰边
  }
  // 受铁口挡墙从炉壳框套 R=8.38m 无缝延伸至主铁沟起点 R=9.48m
  for (const s of [-1, 1]) {
    add(parts.steel, 0.09, 0.86, 1.16, s * 1.14, TOP_Y + 0.433, 8.92);
    add(parts.refractory, 0.25, 0.82, 1.10, s * 0.955, TOP_Y + 0.415, 8.92);
    add(parts.steel, 0.30, 0.05, 1.12, s * 0.955, TOP_Y + 0.85, 8.92);
  }
  add(parts.steel, 2.36, 0.09, 1.20, 0, TOP_Y + 0.048, 8.92);
  add(parts.refractory, 1.70, 0.10, 1.08, 0, TOP_Y + 0.146, 8.92);
  // 出铁口到沟内的铁水射流
  const a = thetaDeg * DEG;
  const p0: V3 = [Math.cos(a) * 8.32, 10.48, Math.sin(a) * 8.32];
  const p1: V3 = [Math.cos(a) * 9.02, 10.41, Math.sin(a) * 9.02];
  parts.hot.push(rod(p0, p1, 0.15, 10));
}

interface TapholeGeo {
  trough: { steel: THREE.BufferGeometry; refractory: THREE.BufferGeometry; hot: THREE.BufferGeometry; slag: THREE.BufferGeometry };
  mudgun: { steel: THREE.BufferGeometry; red: THREE.BufferGeometry; teal: THREE.BufferGeometry };
  drill: { steel: THREE.BufferGeometry; red: THREE.BufferGeometry; teal: THREE.BufferGeometry };
  hood: { steel: THREE.BufferGeometry; teal: THREE.BufferGeometry };
  discharge: { steel: THREE.BufferGeometry; refractory: THREE.BufferGeometry; hot: THREE.BufferGeometry; slag: THREE.BufferGeometry; red: THREE.BufferGeometry };
  /** 世界坐标单位向量：径向 u=(cosθ,sinθ) 与局部横向 lx=(sinθ,-cosθ)。 */
  ux: number;
  uz: number;
  lx: number;
  lz: number;
  signX: number;
  signZ: number;
}

function buildTroughGroup(thetaDeg: number, idx: number): TroughParts {
  const parts: TroughParts = { steel: [], refractory: [], hot: [], slag: [] };
  const a = thetaDeg * DEG;
  const cosA = Math.cos(a);
  const sinA = Math.sin(a);
  const signX = cosA >= 0 ? 1 : -1;
  const signZ = sinA >= 0 ? 1 : -1;
  const slagSide = thetaDeg % 180 < 90 ? 1 : -1;

  const rStart = 8.52;
  const rEnd = 19.36;
  const rCenter = 20.2;
  const rIronStart = rCenter + 0.86;
  const rIronEdge = OUTER_Z / Math.abs(sinA); // 铁水支沟到平台外缘 |z|=24
  const rIronEnd = rIronEdge + 0.02;

  addReceivingLip(parts, thetaDeg);
  addRadialTrough(parts, thetaDeg, rStart, rEnd, 1.62, 0.95);
  addMainTroughCovers(parts, thetaDeg, rStart, rEnd, 1.62, 0.95);
  addSkimmer(parts, thetaDeg, rCenter, slagSide);

  // 铁水支沟：撇渣器出铁口 → 平台外缘摆动流嘴根部
  addRadialTrough(parts, thetaDeg, rIronStart - 0.04, rIronEnd, 1.20, 0.90);

  // 熔渣支沟：撇渣器出渣侧 → 平台东/西外缘 (x=±24, z=±17.5)
  const slagLocalX = slagSide * 1.34;
  const sX = slagLocalX * sinA + rCenter * cosA;
  const sZ = -slagLocalX * cosA + rCenter * sinA;
  const eX = signX * HALF_X;
  const eZ = signZ * 17.5;
  addTroughSegment(parts, [sX, TOP_Y, sZ], [eX, TOP_Y, eZ], 1.06, 0.82, { liquid: 'slag' });

  void idx;
  return parts;
}

// ---------------------------------------------------------------------------
// 炉前机械：全液压矮式泥炮 / 液压开口机 / 排烟罩
// ---------------------------------------------------------------------------

function toLocalRadial(list: THREE.BufferGeometry[], thetaDeg: number): void {
  const rotY = Math.PI / 2 - thetaDeg * DEG;
  list.forEach((g) => g.rotateY(rotY));
}

/** 局部坐标（x 横向、y 绝对标高、z 径向）下的液压泥炮。 */
function pushMudgun(out: MachineParts, side: number): void {
  const bx = side * 2.05;
  const S = out.steel;
  const R = out.red;
  // 底座 + 回转台座（完整落于平台顶面）
  S.push(box(1.46, 0.20, 1.74, bx, TOP_Y + 0.10, 10.42));
  S.push(box(1.18, 0.12, 1.42, bx, TOP_Y + 0.26, 10.42));
  S.push(cylinder(0.36, 0.46, 0.76, bx, TOP_Y + 0.70, 10.22, 16));
  S.push(cylinder(0.56, 0.56, 0.10, bx, TOP_Y + 0.37, 10.22, 18));
  S.push(box(0.68, 0.38, 0.68, bx, TOP_Y + 1.06, 10.22));
  // 四角地脚块
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    S.push(box(0.16, 0.10, 0.16, bx + sx * 0.58, TOP_Y + 0.25, 10.42 + sz * 0.70));
  }

  // 打泥缸筒轴线：炮口靠近出铁口一侧，炮尾在回转台座附近
  const M = new THREE.Vector3(side * 1.62, TOP_Y + 0.72, 8.95);
  const B = new THREE.Vector3(side * 2.20, TOP_Y + 0.88, 11.50);
  const d = B.clone().sub(M);
  const at = (t: number): V3 => [M.x + d.x * t, M.y + d.y * t, M.z + d.z * t];
  const up = (t: number, du: number): V3 => [M.x + d.x * t, M.y + d.y * t + du, M.z + d.z * t];

  S.push(rod(at(0.0), at(0.14), 0.33, 12)); // 炮口法兰
  S.push(rod(at(0.10), at(0.60), 0.265, 12)); // 缸筒
  S.push(rod(at(0.56), at(0.86), 0.345, 14)); // 后段粗缸
  S.push(rod(at(0.86), at(0.95), 0.39, 14)); // 炮尾封头
  S.push(rod(at(-0.04), at(0.02), 0.19, 10)); // 泥嘴
  // 缸体加强箍
  for (const t of [0.22, 0.42]) S.push(rod(at(t - 0.015), at(t + 0.015), 0.31, 12));
  // 主液压缸（红色）与活塞杆
  R.push(rod(up(0.30, 0.47), up(0.78, 0.47), 0.135, 10));
  S.push(rod(up(0.10, 0.42), up(0.32, 0.46), 0.065, 8));
  // 转臂（台座 → 缸筒中部）
  S.push(beamBetween([bx, TOP_Y + 1.12, 10.24], at(0.56), 0.34));
  S.push(beamBetween([bx, TOP_Y + 0.72, 10.5], at(0.34), 0.2));
  // 回转液压缸（红色）
  R.push(rod([side * 2.46, TOP_Y + 0.46, 10.88], [bx - side * 0.26, TOP_Y + 0.94, 10.48], 0.125, 10));
  // 液压软管
  out.teal.push(tubeFromPoints(
    [[bx + side * 0.22, TOP_Y + 0.37, 10.86], [bx + side * 0.16, TOP_Y + 0.95, 10.96], up(0.68, 0.34)],
    0.048, 6, 14,
  ));
}

/** 局部坐标下的液压开口机（钻杆、导轨梁、冲击锤、进给液压缸、回转台座）。 */
function pushDrill(out: MachineParts, side: number): void {
  const bx = side * 2.0;
  const S = out.steel;
  const R = out.red;
  S.push(box(1.38, 0.20, 1.78, bx, TOP_Y + 0.10, 10.48));
  S.push(box(1.10, 0.12, 1.46, bx, TOP_Y + 0.26, 10.48));
  S.push(cylinder(0.34, 0.42, 0.72, bx, TOP_Y + 0.68, 10.24, 14));
  S.push(cylinder(0.52, 0.52, 0.09, bx, TOP_Y + 0.365, 10.24, 16));
  S.push(box(0.62, 0.36, 0.62, bx, TOP_Y + 1.08, 10.24));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    S.push(box(0.14, 0.09, 0.14, bx + sx * 0.54, TOP_Y + 0.245, 10.48 + sz * 0.72));
  }

  // 低矮的进给导轨位于主沟外侧（局部 x 绝对值始终 > 0.86），钻杆钎头指向出铁口方向但
  // 不越过沟壁，避免与槽体/活动盖穿插。
  const T = new THREE.Vector3(side * 2.05, TOP_Y + 1.06, 12.40);
  const N = new THREE.Vector3(side * 1.02, TOP_Y + 0.74, 9.95);
  const d = N.clone().sub(T);
  const at = (t: number): V3 => [T.x + d.x * t, T.y + d.y * t, T.z + d.z * t];
  const hOff = (t: number, h: number): V3 => [T.x + d.x * t, T.y + d.y * t + h, T.z + d.z * t];

  S.push(beamBetween(at(0), at(1), 0.30)); // 倾斜进给导轨梁
  S.push(rod(hOff(0.04, 0.19), hOff(0.97, 0.19), 0.045, 8)); // 上导轨
  S.push(rod(hOff(0.04, -0.19), hOff(0.97, -0.19), 0.045, 8)); // 下导轨
  S.push(beamBetween(at(0.36), at(0.58), 0.54)); // 冲击锤壳体
  S.push(rod(at(0.56), at(0.82), 0.20, 12)); // 回转/冲击马达
  R.push(rod(at(0.80), at(0.95), 0.15, 10)); // 红色电机尾罩
  S.push(rod(at(0.26), at(0.99), 0.065, 8)); // 钻杆
  S.push(rod(at(0.99), at(1.03), 0.105, 10)); // 钎头
  // 进给液压缸
  R.push(rod(hOff(0.10, 0.31), hOff(0.38, 0.31), 0.09, 10));
  S.push(rod(hOff(0.38, 0.31), hOff(0.62, 0.31), 0.05, 8));
  // 回转台座 → 导轨梁的托臂与斜撑
  S.push(beamBetween([bx, TOP_Y + 1.14, 10.26], at(0.22), 0.30));
  S.push(rod([bx, TOP_Y + 0.52, 10.5], at(0.36), 0.085, 8));
  // 液压软管
  out.teal.push(tubeFromPoints(
    [[bx + side * 0.24, TOP_Y + 0.37, 10.95], [bx + side * 0.2, TOP_Y + 1.10, 10.78], hOff(0.75, 0.32)],
    0.048, 6, 14,
  ));
}

/** 局部坐标下的炉前局部排烟罩：四柱落地支架（世界半径 > 11.0，不穿风口平台）+ 锥形罩 + 排气弯管。 */
function pushFumeHood(out: MachineParts): void {
  const S = out.steel;
  const T = out.teal;
  const rC = 11.0;
  // 罩体：下口 4.0m(X)×3.9m(径向)，上口 1.9m×1.7m
  const hood = frustumXZ(2.0, 1.95, 0.95, 0.85, 1.0);
  hood.translate(0, 14.30, rC);
  S.push(hood);
  // 下口法兰翻边（青色）
  for (const sz of [-1, 1]) T.push(box(4.18, 0.12, 0.09, 0, 14.34, rC + sz * 1.95));
  for (const sx of [-1, 1]) T.push(box(0.09, 0.12, 3.9, sx * 2.0, 14.34, rC));
  // 收缩段颈部与立管
  S.push(box(2.06, 0.10, 1.84, 0, 15.31, rC));
  S.push(cylinder(0.46, 0.58, 0.52, 0, 15.60, rC, 16));
  S.push(cylinder(0.56, 0.56, 0.08, 0, 15.40, rC, 16));
  // 弯管排气管道（半径 0.3，最高点 y≈16.40，低于屋面檐口与热风围管底）
  T.push(tubeFromPoints(
    [[0, 15.84, rC], [0, 16.12, rC], [0, 16.16, rC + 0.55], [0, 16.16, rC + 1.50]],
    0.29, 10, 20,
  ));
  S.push(cylinder(0.37, 0.37, 0.07, 0, 16.16, rC + 1.52, 14, Math.PI / 2, 0, 0));

  // 落地支架：4 根方钢立柱 + 十字梁 + 前伸悬挑梁
  const colX = 3.15;
  const colZ = [10.55, 12.90];
  for (const sx of [-1, 1]) for (const z of colZ) {
    S.push(box(0.54, 0.12, 0.54, sx * colX, TOP_Y + 0.06, z));
    S.push(box(0.22, 4.32, 0.22, sx * colX, TOP_Y + 2.16, z));
  }
  // 横向框梁（下方托住罩体）
  for (const z of [9.08, 10.55, 12.90]) S.push(box(2 * colX + 0.22, 0.22, 0.22, 0, 14.19, z));
  // 纵向边梁（前后连通，前悬挑至 z=9.08）
  for (const sx of [-1, 1]) S.push(box(0.22, 0.24, 4.04, sx * colX, 14.18, 11.0));
  // 柱顶斜撑
  for (const sx of [-1, 1]) {
    S.push(rod([sx * colX, 11.1, 12.90], [sx * (colX - 0.85), 14.12, 12.90], 0.07, 8));
    S.push(rod([sx * colX, 12.9, 10.55], [sx * (colX - 0.85), 14.12, 10.55], 0.07, 8));
  }
}

// ---------------------------------------------------------------------------
// 摆动流嘴 / 铁水罐 / 熔渣罐
// ---------------------------------------------------------------------------

function addWheel(out: THREE.BufferGeometry[], x: number, y: number, z: number, r: number, w: number): void {
  out.push(cylinder(r, r, w, x, y, z, 14, Math.PI / 2, 0, 0));
}

function addRailTrack(out: THREE.BufferGeometry[], xc: number, zc: number, len: number, gaugeHalf: number): void {
  for (const sz of [-1, 1]) {
    out.push(box(len, 0.14, 0.16, xc, 0.07, zc + sz * gaugeHalf));
  }
  const ties = Math.floor(len / 1.25);
  for (let i = 0; i <= ties; i += 1) {
    const x = xc - len / 2 + (len * i) / ties;
    out.push(box(0.22, 0.08, gaugeHalf * 2 + 0.45, x, 0.04, zc));
  }
}

function buildDischarge(thetaDeg: number): DischargeParts {
  const out: DischargeParts = { steel: [], refractory: [], hot: [], slag: [], red: [] };
  const S = out.steel;
  const a = thetaDeg * DEG;
  const cosA = Math.cos(a);
  const sinA = Math.sin(a);
  const ux = cosA;
  const uz = sinA;
  const signX = cosA >= 0 ? 1 : -1;
  const signZ = sinA >= 0 ? 1 : -1;
  const rEdge = OUTER_Z / Math.abs(sinA);
  const edge: V3 = [ux * rEdge, TOP_Y, uz * rEdge];

  // ================= 铁水侧：摆动流嘴 + 临时铁水罐 + 轨道平车 =================
  // 两段式摆动流嘴：根部铰接于平台边缘，自平台外缘倾斜悬下至铁水罐上方。
  const e1: V3 = [ux * (rEdge + 0.60), TOP_Y - 0.68, uz * (rEdge + 0.60)];
  const mouth: V3 = [ux * (rEdge + 1.98), 4.74, uz * (rEdge + 1.98)];
  addTroughSegment(out, [edge[0], TOP_Y - 0.06, edge[2]], e1, 1.10, 0.78, { ribs: true, hot: true });
  addTroughSegment(out, [ux * (rEdge + 0.52), TOP_Y - 0.762, uz * (rEdge + 0.52)], mouth, 1.04, 0.72, { ribs: true, hot: true });
  // 第二段沟底局部 +Y 偏置（热铁水带中心/顶面）沿倾斜段换算后的出流口位置：
  // 热铁水顶面在径向 rEdge+2.327、标高 y≈4.89 处到达流嘴末端。
  const pourRadial = rEdge + 2.327;
  const pourX = ux * pourRadial;
  const pourZ = uz * pourRadial;
  const pourY = 4.89;

  // 摆动流嘴立柱支架（落于地面，位于平台外）
  const px = ux * (rEdge + 0.42);
  const pz = uz * (rEdge + 0.42);
  S.push(box(1.05, 0.14, 1.05, px, 0.07, pz));
  S.push(box(0.42, 9.32, 0.42, px, 4.66, pz));
  S.push(box(0.36, 0.22, 1.50, px, 9.36, pz));
  // 枢轴与耳座（横向轴，沿 lx 方向）
  const lxDirX = Math.sin(a);
  const lxDirZ = -Math.cos(a);
  const pivY = TOP_Y - 0.32;
  const pivX = edge[0] + ux * 0.14;
  const pivZ = edge[2] + uz * 0.14;
  S.push(rod(
    [pivX - lxDirX * 0.92, pivY, pivZ - lxDirZ * 0.92],
    [pivX + lxDirX * 0.92, pivY, pivZ + lxDirZ * 0.92],
    0.105, 10,
  ));
  for (const s of [-1, 1]) {
    S.push(rod([px, TOP_Y - 0.95, pz], [pivX + s * lxDirX * 0.86, pivY, pivZ + s * lxDirZ * 0.86], 0.09, 8));
  }
  // 倾翻液压缸（红色）：立柱 → 流嘴腹板
  const cylA: V3 = [px, 6.35, pz];
  const cylB: V3 = [ux * (rEdge + 1.10), 7.35, uz * (rEdge + 1.10)];
  out.red.push(rod(cylA, cylB, 0.125, 10));
  // 活塞杆顶到倾斜流嘴第二段底面钢壳（该处槽底 y≈6.34、钢底板下沿约 6.50）。
  S.push(rod(cylB, [ux * (rEdge + 1.46), 6.45, uz * (rEdge + 1.46)], 0.065, 8));

  // 铁水罐（临时铁水罐位，落地轨道平车）
  // 在局部坐标中：X=轨道方向（沿平台边缘），Z=径向（朝向炉体为负）；随后按 theta 旋转定位。
  const ironSteel: THREE.BufferGeometry[] = [];
  const ironHot: THREE.BufferGeometry[] = [];
  addRailTrack(ironSteel, 0, 0, 13.0, 0.64);
  // 罐车车架
  ironSteel.push(box(2.95, 0.16, 1.98, 0, 0.64, 0));
  ironSteel.push(box(2.65, 0.14, 1.70, 0, 0.50, 0));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    addWheel(ironSteel, sx * 0.85, 0.14 + 0.27, sz * 0.64, 0.27, 0.16);
    // 车轮护板/轴箱
    ironSteel.push(box(0.32, 0.30, 0.22, sx * 0.85, 0.64, sz * 0.64));
  }
  // 铁水罐罐体：底坐于车架顶面 y=0.72，罐顶 y≈3.99
  ironSteel.push(cylinder(1.24, 1.05, 3.24, 0, 0.72 + 1.62, 0, 22));
  ironSteel.push(torus(1.24, 0.085, 0, 3.97, 0, 8, 28)); // 默认 rotX=π/2 → 水平加强圈
  ironSteel.push(torus(1.05, 0.055, 0, 0.86, 0, 7, 24));
  // 罐耳轴与托架
  ironSteel.push(rod([-1.36, 3.25, 0], [1.36, 3.25, 0], 0.11, 10));
  for (const sx of [-1, 1]) {
    ironSteel.push(box(0.14, 2.65, 0.52, sx * 1.02, 2.06, 0));
    ironSteel.push(rod([sx * 1.02, 3.25, 0], [sx * 0.95, 3.86, 0], 0.07, 8));
  }
  // 罐内铁水液面（出铁流股在局部 z≈-0.29 处落入，位于液面半径 1.14 内）
  ironHot.push(cylinder(1.14, 1.14, 0.05, 0, 3.985, 0, 22));
  const ironCx = ux * (rEdge + 2.62);
  const ironCz = uz * (rEdge + 2.62);
  const ironRot = Math.PI / 2 - a;
  for (const g of ironSteel) {
    g.rotateY(ironRot);
    g.translate(ironCx, 0, ironCz);
    S.push(g);
  }
  for (const g of ironHot) {
    g.rotateY(ironRot);
    g.translate(ironCx, 0, ironCz);
    out.hot.push(g);
  }
  // 出铁射流：自倾斜流嘴热铁水带末端垂直落入罐内液面
  out.hot.push(rod([pourX, pourY, pourZ], [pourX, 4.02, pourZ], 0.085, 10));

  // ================= 熔渣侧：渣支沟末端溜槽 + 渣罐车 =================
  const sxEdge = signX * HALF_X;
  const szEdge = signZ * 17.5;
  const slagE1: V3 = [sxEdge + signX * 0.55, TOP_Y - 0.62, szEdge];
  const slagMouth: V3 = [sxEdge + signX * 3.35, 3.88, szEdge];
  addTroughSegment(out, [sxEdge - signX * 0.02, TOP_Y - 0.06, szEdge], slagE1, 1.06, 0.76, { ribs: true, hot: true, liquid: 'slag' });
  addTroughSegment(out, [sxEdge + signX * 0.47, TOP_Y - 0.655, szEdge], slagMouth, 1.0, 0.70, { ribs: true, hot: true, liquid: 'slag' });
  // 倾斜渣沟热熔渣面在沟端的实际出流点（槽底基准 + 局部 +Y 偏置换算）：x=边+3.661、y≈4.09。
  const slagPourX = sxEdge + signX * 3.661;
  const slagPourY = 4.09;

  // 渣溜槽支撑立柱（落地）+ 平台边缘铰座
  const scx = sxEdge + signX * 2.15;
  const chuteBaseY = 9.35 - 5.47 * ((2.15 - 0.55) / 2.80); // 沿第二段斜率
  S.push(box(0.82, 0.14, 0.82, scx, 0.07, szEdge));
  S.push(box(0.32, chuteBaseY - 0.15, 0.32, scx, (chuteBaseY - 0.15) / 2, szEdge));
  S.push(box(1.0, 0.18, 0.36, scx, chuteBaseY - 0.128, szEdge));
  S.push(box(0.30, 0.55, 1.05, sxEdge + signX * 0.06, TOP_Y - 0.36, szEdge));

  // 熔渣罐车位（地面轨道平车）：同样在局部坐标构建，X 沿世界 Z，Z 指向世界 X（signX）
  const potX = sxEdge + signX * 3.86;
  const potZ = szEdge;
  const slagSteel: THREE.BufferGeometry[] = [];
  const slagLiquid: THREE.BufferGeometry[] = [];
  addRailTrack(slagSteel, 0, 0, 7.0, 0.58);
  slagSteel.push(box(2.05, 0.14, 2.28, 0, 0.56, 0));
  for (const dx of [-1, 1]) for (const dz of [-1, 1]) {
    addWheel(slagSteel, dx * 0.66, 0.14 + 0.22, dz * 0.58, 0.22, 0.14);
  }
  // 渣罐
  slagSteel.push(cylinder(0.98, 0.84, 2.34, 0, 0.63 + 1.17, 0, 20));
  slagSteel.push(torus(0.98, 0.07, 0, 2.98, 0, 8, 26)); // 水平加强圈
  slagSteel.push(torus(0.84, 0.05, 0, 0.76, 0, 6, 22));
  slagLiquid.push(cylinder(0.90, 0.90, 0.05, 0, 2.995, 0, 20));
  const slagRot = signX * Math.PI / 2;
  for (const g of slagSteel) {
    g.rotateY(slagRot);
    g.translate(potX, 0, potZ);
    S.push(g);
  }
  for (const g of slagLiquid) {
    g.rotateY(slagRot);
    g.translate(potX, 0, potZ);
    out.slag.push(g);
  }
  // 熔渣射流：自倾斜渣沟热熔渣带末端垂直落入渣罐液面（罐中心朝炉侧 0.19m，半径 0.90 内）
  out.slag.push(rod([slagPourX, slagPourY, potZ], [slagPourX, 3.04, potZ], 0.085, 10));

  return out;
}

// ---------------------------------------------------------------------------
// 主组件
// ---------------------------------------------------------------------------

export function Casthouse() {
  const steel = getMaterial('primary_steel');
  const secondary = getMaterial('secondary_steel');
  const refractory = getMaterial('refractory_brick');
  const hot = getMaterial('hot_metal');
  const slag = getMaterial('molten_slag');
  const deckMat = getMaterial('platform_deck');
  const yellow = getMaterial('railing');
  const concrete = getMaterial('concrete');
  const red = getMaterial('valve_red');
  const teal = getMaterial('electrical_teal');

  const viewMode = useFurnaceStore((s) => s.viewMode);
  const explodeRadial = useFurnaceStore((s) => s.explodeRadial);
  const explodeVertical = useFurnaceStore((s) => s.explodeVertical);
  const er = viewMode === 'exploded' ? explodeRadial : 0;
  const ev = viewMode === 'exploded' ? explodeVertical : 0;

  const geos = useMemo(() => {
    // ---- 出铁口本体（耐火泥包 + 热铁口） ----
    const runners: RunnerParts = { refractory: [], hot: [] };
    for (const angle of CASTHOUSE.tapholeAngles) {
      const bossP = atAngle(angle, 7.86, 10.5);
      runners.refractory.push(alignRadial(new THREE.CylinderGeometry(0.62, 0.72, 0.95, 20), angle, bossP[0], bossP[1], bossP[2]));
      const holeP = atAngle(angle, 8.34, 10.5);
      runners.hot.push(alignRadial(new THREE.CylinderGeometry(0.33, 0.33, 0.06, 18), angle, holeP[0], holeP[1], holeP[2]));
    }
    const runnersRefractory = merged(runners.refractory);
    const runnersHot = merged(runners.hot);

    // ---- 平台（南/北两半各自成组，便于爆炸时向南北展开） ----
    const south = buildSouthPlatform();
    const southConcrete = merged(south.concrete);
    const southDeck = merged(south.deck);
    const southSteel = merged(south.steel);
    const southRailing = merged(south.railing);

    const north = buildSouthPlatform();
    [north.concrete, north.deck, north.steel, north.railing].forEach(rotateHalf);
    const northConcrete = merged(north.concrete);
    const northDeck = merged(north.deck);
    const northSteel = merged(north.steel);
    const northRailing = merged(north.railing);

    // ---- 屋面 ----
    const roofs = buildRoofs();

    // ---- 四条独立出铁沟系 + 四套炉前机械 + 四套摆动流嘴/罐位 ----
    const tapholes: TapholeGeo[] = CASTHOUSE.tapholeAngles.map((angle, i) => {
      const troughParts = buildTroughGroup(angle, i);
      const mudgunLocal: MachineParts = { steel: [], red: [], teal: [] };
      pushMudgun(mudgunLocal, 1);
      toLocalRadial(mudgunLocal.steel, angle);
      toLocalRadial(mudgunLocal.red, angle);
      toLocalRadial(mudgunLocal.teal, angle);
      const drillLocal: MachineParts = { steel: [], red: [], teal: [] };
      pushDrill(drillLocal, -1);
      toLocalRadial(drillLocal.steel, angle);
      toLocalRadial(drillLocal.red, angle);
      toLocalRadial(drillLocal.teal, angle);
      const hoodLocal: MachineParts = { steel: [], red: [], teal: [] };
      pushFumeHood(hoodLocal);
      toLocalRadial(hoodLocal.steel, angle);
      toLocalRadial(hoodLocal.teal, angle);

      const discharge = buildDischarge(angle);
      const a = angle * DEG;
      return {
        trough: {
          steel: merged(troughParts.steel),
          refractory: merged(troughParts.refractory),
          hot: merged(troughParts.hot),
          slag: merged(troughParts.slag),
        },
        mudgun: {
          steel: merged(mudgunLocal.steel),
          red: merged(mudgunLocal.red),
          teal: merged(mudgunLocal.teal),
        },
        drill: {
          steel: merged(drillLocal.steel),
          red: merged(drillLocal.red),
          teal: merged(drillLocal.teal),
        },
        hood: {
          steel: merged(hoodLocal.steel),
          teal: merged(hoodLocal.teal),
        },
        discharge: {
          steel: merged(discharge.steel),
          refractory: merged(discharge.refractory),
          hot: merged(discharge.hot),
          slag: merged(discharge.slag),
          red: merged(discharge.red),
        },
        ux: Math.cos(a),
        uz: Math.sin(a),
        lx: Math.sin(a),
        lz: -Math.cos(a),
        signX: Math.cos(a) >= 0 ? 1 : -1,
        signZ: Math.sin(a) >= 0 ? 1 : -1,
      };
    });

    return {
      runnersRefractory,
      runnersHot,
      southConcrete,
      southDeck,
      southSteel,
      southRailing,
      northConcrete,
      northDeck,
      northSteel,
      northRailing,
      roofs,
      tapholes,
    };
  }, []);

  return (
    <group name="casthouse">
      {/* 出铁口本体：耐火泥包 + 热铁口 */}
      <Pickable id="cast.runners">
        <group position={[0, ev * 0.32, 0]}>
          <mesh geometry={geos.runnersRefractory} material={refractory} castShadow receiveShadow />
          <mesh geometry={geos.runnersHot} material={hot} />
        </group>
      </Pickable>

      {/* 四条主铁沟 → 撇渣器 → 铁水支沟 / 熔渣支沟（均带活动半开沟盖） */}
      <Pickable id="cast.main">
        {geos.tapholes.map((t, i) => (
          <group key={`trough-${i}`} position={[t.ux * er * 1.15, -ev * 0.12, t.uz * er * 1.15]}>
            <Pickable id={`casthouse.trough.${i + 1}`}>
              <mesh geometry={t.trough.steel} material={steel} castShadow receiveShadow />
              <mesh geometry={t.trough.refractory} material={refractory} castShadow receiveShadow />
              <mesh geometry={t.trough.hot} material={hot} />
              <mesh geometry={t.trough.slag} material={slag} />
            </Pickable>
          </group>
        ))}
      </Pickable>

      {/* 南北双高架平台：混凝土板 / 钢格栅铺板 / 柱梁支撑 / 护栏与钢梯 */}
      <Pickable id="cast.platform">
        <group position={[0, ev * 0.28, er * 0.7]}>
          <Pickable id="casthouse.platform.south">
            <mesh geometry={geos.southConcrete} material={concrete} castShadow receiveShadow />
            <mesh geometry={geos.southDeck} material={deckMat} receiveShadow />
            <mesh geometry={geos.southSteel} material={secondary} castShadow receiveShadow />
            <mesh geometry={geos.southRailing} material={yellow} />
          </Pickable>
        </group>
        <group position={[0, ev * 0.28, -er * 0.7]}>
          <Pickable id="casthouse.platform.north">
            <mesh geometry={geos.northConcrete} material={concrete} castShadow receiveShadow />
            <mesh geometry={geos.northDeck} material={deckMat} receiveShadow />
            <mesh geometry={geos.northSteel} material={secondary} castShadow receiveShadow />
            <mesh geometry={geos.northRailing} material={yellow} />
          </Pickable>
        </group>
      </Pickable>

      {/* 双坡屋面 + 落地屋面柱 */}
      <Pickable id="cast.roof">
        <group position={[0, ev * 1.8, 0]}>
          <mesh geometry={geos.roofs.steel} material={steel} castShadow receiveShadow />
          <mesh geometry={geos.roofs.frame} material={secondary} castShadow receiveShadow />
        </group>
      </Pickable>

      {/* 炉前机械（泥炮/开口机/排烟罩）与摆动流嘴、铁水罐、渣罐 */}
      <Pickable id="cast.ancillary">
        {geos.tapholes.map((t, i) => (
          <group key={`equipment-${i}`}>
            <group position={[t.ux * er * 1.2 + t.lx * er * 0.9, ev * 0.55, t.uz * er * 1.2 + t.lz * er * 0.9]}>
              <Pickable id={`mudgun.${i + 1}`}>
                <mesh geometry={t.mudgun.steel} material={steel} castShadow receiveShadow />
                <mesh geometry={t.mudgun.red} material={red} castShadow />
                <mesh geometry={t.mudgun.teal} material={teal} />
              </Pickable>
            </group>
            <group position={[t.ux * er * 1.2 - t.lx * er * 0.9, ev * 0.65, t.uz * er * 1.2 - t.lz * er * 0.9]}>
              <Pickable id={`drill.${i + 1}`}>
                <mesh geometry={t.drill.steel} material={steel} castShadow receiveShadow />
                <mesh geometry={t.drill.red} material={red} castShadow />
                <mesh geometry={t.drill.teal} material={teal} />
              </Pickable>
            </group>
            <group position={[t.ux * er * 0.65, ev * 2.0, t.uz * er * 0.65]}>
              <Pickable id={`casthouse.hood.${i + 1}`}>
                <mesh geometry={t.hood.steel} material={secondary} castShadow receiveShadow />
                <mesh geometry={t.hood.teal} material={teal} />
              </Pickable>
            </group>
            <group position={[t.ux * er * 1.55, ev * 0.3, t.uz * er * 1.55]}>
              <Pickable id={`casthouse.spout.${i + 1}`}>
                <mesh geometry={t.discharge.steel} material={secondary} castShadow receiveShadow />
                <mesh geometry={t.discharge.refractory} material={refractory} castShadow receiveShadow />
                <mesh geometry={t.discharge.hot} material={hot} />
                <mesh geometry={t.discharge.slag} material={slag} />
                <mesh geometry={t.discharge.red} material={red} />
              </Pickable>
            </group>
          </group>
        ))}
      </Pickable>
    </group>
  );
}

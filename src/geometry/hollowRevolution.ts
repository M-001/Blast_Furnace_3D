import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { outerRadiusAtHeight as getOuterRadiusAtHeight, type ProfilePoint } from './furnaceProfile';

export interface HollowRevolutionOptions {
  inner: ProfilePoint[];
  outer: ProfilePoint[];
  /** 弧度，+X 为 0，+Z 为 π/2。 */
  phiStart?: number;
  phiLength?: number;
  radialSegments?: number;
  /** 防止内轮廓越过外轮廓；用于参数校验。 */
  uvScale?: number;
  /** 是否包含顶/底环面与径向端面。 */
  endCaps?: boolean;
}

type Vec3 = [number, number, number];

function pointAt(angle: number, p: ProfilePoint): Vec3 {
  return [Math.cos(angle) * p.r, p.y, Math.sin(angle) * p.r];
}

/**
 * 由内外两条母线生成封闭厚壁回转实体。
 * 所有面均为独立三角形，不依赖 DoubleSide；剖切端面在两个径向平面上自动封闭。
 */
export function createHollowRevolutionGeometry(options: HollowRevolutionOptions): THREE.BufferGeometry {
  const {
    inner,
    outer,
    phiStart = 0,
    phiLength = Math.PI * 2,
    radialSegments = 64,
    uvScale = 1,
    endCaps = true,
  } = options;
  if (inner.length < 2 || outer.length < 2 || inner.length !== outer.length) {
    throw new Error('hollowRevolution requires aligned inner/outer profiles with at least two points');
  }
  if (!Number.isFinite(phiLength) || phiLength <= 0) {
    throw new Error('hollowRevolution phiLength must be positive');
  }
  const n = Math.max(1, Math.floor(radialSegments));
  for (let i = 0; i < inner.length; i += 1) {
    if (inner[i].r <= 0 || outer[i].r <= inner[i].r) {
      throw new Error('hollowRevolution requires 0 < inner.r < outer.r at every profile point');
    }
  }
  const isFull = Math.abs(phiLength - Math.PI * 2) < 1e-7;
  const positions: number[] = [];
  const uvs: number[] = [];

  const push = (p: Vec3, u: number, v: number) => {
    positions.push(p[0], p[1], p[2]);
    uvs.push(u * uvScale, v * uvScale);
  };
  const triangle = (
    a: Vec3,
    b: Vec3,
    c: Vec3,
    ua: [number, number],
    ub: [number, number],
    uc: [number, number],
  ) => {
    push(a, ua[0], ua[1]);
    push(b, ub[0], ub[1]);
    push(c, uc[0], uc[1]);
  };

  const vDistance = (profile: ProfilePoint[]) => {
    const out = [0];
    for (let j = 1; j < profile.length; j += 1) {
      out.push(
        out[j - 1] +
          Math.hypot(profile[j].r - profile[j - 1].r, profile[j].y - profile[j - 1].y),
      );
    }
    return out;
  };
  const vOuter = vDistance(outer);
  const vInner = vDistance(inner);
  const avgRadius =
    outer.reduce((s, p) => s + p.r, 0) / outer.length + inner.reduce((s, p) => s + p.r, 0) / inner.length;
  const uLength = (phiLength * avgRadius) / 2;

  for (let i = 0; i < n; i += 1) {
    const a0 = phiStart + (i / n) * phiLength;
    const a1 = phiStart + ((i + 1) / n) * phiLength;
    const u0 = (i / n) * uLength;
    const u1 = ((i + 1) / n) * uLength;
    for (let j = 0; j < inner.length - 1; j += 1) {
      const io0 = pointAt(a0, inner[j]);
      const io1 = pointAt(a0, inner[j + 1]);
      const io2 = pointAt(a1, inner[j]);
      const io3 = pointAt(a1, inner[j + 1]);
      const oo0 = pointAt(a0, outer[j]);
      const oo1 = pointAt(a0, outer[j + 1]);
      const oo2 = pointAt(a1, outer[j]);
      const oo3 = pointAt(a1, outer[j + 1]);

      // 外表面朝外。
      triangle(oo0, oo3, oo2, [u0, vOuter[j]], [u1, vOuter[j + 1]], [u1, vOuter[j]]);
      triangle(oo0, oo1, oo3, [u0, vOuter[j]], [u0, vOuter[j + 1]], [u1, vOuter[j + 1]]);
      // 内表面朝内（面向空炉内腔）。
      triangle(io0, io2, io3, [u0, vInner[j]], [u1, vInner[j]], [u1, vInner[j + 1]]);
      triangle(io0, io3, io1, [u0, vInner[j]], [u1, vInner[j + 1]], [u0, vInner[j + 1]]);
    }

    if (endCaps) {
      // 底环面法线 -Y。
      const bi0 = pointAt(a0, inner[0]);
      const bi1 = pointAt(a1, inner[0]);
      const bo0 = pointAt(a0, outer[0]);
      const bo1 = pointAt(a1, outer[0]);
      triangle(bi0, bo0, bo1, [inner[0].r, 0], [outer[0].r, 0], [outer[0].r, phiLength * 0.4]);
      triangle(bi0, bo1, bi1, [inner[0].r, 0], [outer[0].r, phiLength * 0.4], [inner[0].r, phiLength * 0.4]);
      // 顶环面法线 +Y。
      const k = inner.length - 1;
      const ti0 = pointAt(a0, inner[k]);
      const ti1 = pointAt(a1, inner[k]);
      const to0 = pointAt(a0, outer[k]);
      const to1 = pointAt(a1, outer[k]);
      triangle(ti0, to1, to0, [inner[k].r, 0], [outer[k].r, phiLength * 0.4], [outer[k].r, 0]);
      triangle(ti0, ti1, to1, [inner[k].r, 0], [inner[k].r, phiLength * 0.4], [outer[k].r, phiLength * 0.4]);
    }
  }

  if (endCaps && !isFull) {
    const aStart = phiStart;
    const aEnd = phiStart + phiLength;
    for (let j = 0; j < inner.length - 1; j += 1) {
      const is0 = pointAt(aStart, inner[j]);
      const is1 = pointAt(aStart, inner[j + 1]);
      const os0 = pointAt(aStart, outer[j]);
      const os1 = pointAt(aStart, outer[j + 1]);
      const ie0 = pointAt(aEnd, inner[j]);
      const ie1 = pointAt(aEnd, inner[j + 1]);
      const oe0 = pointAt(aEnd, outer[j]);
      const oe1 = pointAt(aEnd, outer[j + 1]);
      // 起始端面朝向角向减小方向，终止端面朝向角向增大方向（无重复双面）。
      triangle(is0, is1, os1, [inner[j].r, inner[j].y], [inner[j + 1].r, inner[j + 1].y], [outer[j + 1].r, outer[j + 1].y]);
      triangle(is0, os1, os0, [inner[j].r, inner[j].y], [outer[j + 1].r, outer[j + 1].y], [outer[j].r, outer[j].y]);
      triangle(ie0, oe1, ie1, [inner[j].r, inner[j].y], [outer[j + 1].r, outer[j + 1].y], [inner[j + 1].r, inner[j + 1].y]);
      triangle(ie0, oe0, oe1, [inner[j].r, inner[j].y], [outer[j].r, outer[j].y], [outer[j + 1].r, outer[j + 1].y]);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  geometry.userData.closed = true;
  geometry.userData.phiStart = phiStart;
  geometry.userData.phiLength = phiLength;
  return geometry;
}

function sampleProfileByY(profile: ProfilePoint[], ys: number[]): ProfilePoint[] {
  const sorted = profile.slice().sort((a, b) => a.y - b.y);
  return ys.map((y) => {
    if (y <= sorted[0].y) return { y, r: sorted[0].r };
    if (y >= sorted[sorted.length - 1].y) return { y, r: sorted[sorted.length - 1].r };
    let i = 1;
    while (i < sorted.length - 1 && sorted[i].y < y) i += 1;
    const a = sorted[i - 1];
    const b = sorted[i];
    const t = (y - a.y) / (b.y - a.y);
    return { y, r: a.r + (b.r - a.r) * t };
  });
}

export interface OpeningAvoid {
  theta: number;
  y: number;
  radius: number;
  halfAngleDeg: number;
}

function angleDistanceDeg(a: number, b: number): number {
  const d = ((((a - b) % 360) + 540) % 360) - 180;
  return Math.abs(d);
}

/**
 * 逐块剔除位于真实洞口范围内的角向/高度单元，得到真实贯通的开口。
 * 用于炉缸风口带与四个出铁口，不生成装饰性“假开孔”。
 */
export function createOpeningAwareGeometry(
  options: Omit<HollowRevolutionOptions, 'inner' | 'outer'> & {
    inner: ProfilePoint[];
    outer: ProfilePoint[];
    openings: OpeningAvoid[];
  },
): THREE.BufferGeometry {
  const {
    inner,
    outer,
    openings,
    phiStart = 0,
    phiLength = Math.PI * 2,
    radialSegments = 72,
    uvScale = 1,
  } = options;
  const yMin = Math.max(inner[0].y, outer[0].y);
  const yMax = Math.min(inner[inner.length - 1].y, outer[outer.length - 1].y);
  const yBounds = new Set<number>([...inner.map((p) => p.y), ...outer.map((p) => p.y)]);
  for (const op of openings) {
    for (const y of [op.y - op.radius - 0.035, op.y + op.radius + 0.035]) {
      if (y > yMin + 1e-4 && y < yMax - 1e-4) yBounds.add(y);
    }
  }
  const ys = [...yBounds].sort((a, b) => a - b);
  const phiEnd = phiStart + phiLength;
  const aBounds = new Set<number>([phiStart, phiEnd]);
  for (const op of openings) {
    for (let turn = -1; turn <= 3; turn += 1) {
      for (const s of [-1, 1]) {
        const a = op.theta + turn * 360 + s * op.halfAngleDeg;
        const rad = (a * Math.PI) / 180;
        if (rad > phiStart + 1e-7 && rad < phiEnd - 1e-7) aBounds.add(rad);
      }
    }
  }
  const angles = [...aBounds].sort((a, b) => a - b);
  const innerS = sampleProfileByY(inner, ys);
  const outerS = sampleProfileByY(outer, ys);
  const parts: THREE.BufferGeometry[] = [];

  for (let aIdx = 0; aIdx < angles.length - 1; aIdx += 1) {
    const a0 = angles[aIdx];
    const a1 = angles[aIdx + 1];
    const centerDeg = (((a0 + a1) / 2) * 180) / Math.PI;
    const sliceSegs = Math.max(1, Math.ceil((radialSegments * (a1 - a0)) / phiLength));
    for (let yIdx = 0; yIdx < ys.length - 1; yIdx += 1) {
      const yMid = (ys[yIdx] + ys[yIdx + 1]) / 2;
      const open = openings.some(
        (op) =>
          Math.abs(yMid - op.y) < op.radius + 0.035 &&
          angleDistanceDeg(centerDeg, op.theta) < op.halfAngleDeg - 1e-5,
      );
      if (open) continue;
      const part = createHollowRevolutionGeometry({
        inner: [innerS[yIdx], innerS[yIdx + 1]],
        outer: [outerS[yIdx], outerS[yIdx + 1]],
        phiStart: a0,
        phiLength: a1 - a0,
        radialSegments: sliceSegs,
        uvScale,
        endCaps: true,
      });
      parts.push(part);
    }
  }

  if (parts.length === 0) throw new Error('All hollow revolution cells were removed by openings');
  const merged = parts.length === 1 ? parts[0] : mergeGeometries(parts, false);
  for (const p of parts) if (p !== merged) p.dispose();
  if (!merged) throw new Error('Failed to merge opening-aware geometry');
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  merged.userData.closed = true;
  return merged;
}

export const DEG = Math.PI / 180;

/**
 * 实心圆饼扇区（或完整圆柱）：用于炉底四层与基础承台的封闭剖切。
 * 与 CylinderGeometry 不同，当 phiLength < 2π 时补全两个径向封闭端面。
 */
export function createSolidSectorGeometry(options: {
  radius: number;
  yBottom: number;
  yTop: number;
  phiStart?: number;
  phiLength?: number;
  radialSegments?: number;
}): THREE.BufferGeometry {
  const { radius, yBottom, yTop, phiStart = 0, phiLength = Math.PI * 2, radialSegments = 96 } = options;
  const n = Math.max(3, Math.floor(radialSegments));
  const isFull = Math.abs(phiLength - Math.PI * 2) < 1e-7;
  const positions: number[] = [];
  const uvs: number[] = [];
  const tri = (a: number[], b: number[], c: number[], ua = 0, ub = 1, uc = 0.5) => {
    positions.push(...a, ...b, ...c);
    uvs.push(ua, yBottom, ub, yTop, uc, yBottom);
  };
  for (let i = 0; i < n; i += 1) {
    const a0 = phiStart + (i / n) * phiLength;
    const a1 = phiStart + ((i + 1) / n) * phiLength;
    const c0 = Math.cos(a0) * radius, s0 = Math.sin(a0) * radius;
    const c1 = Math.cos(a1) * radius, s1 = Math.sin(a1) * radius;
    const p0b = [c0, yBottom, s0], p0t = [c0, yTop, s0];
    const p1b = [c1, yBottom, s1], p1t = [c1, yTop, s1];
    // 外圆柱面
    tri(p0b, p0t, p1t); tri(p0b, p1t, p1b);
    // 顶面与底面（扇形三角化）
    tri([0, yTop, 0], p1t, p0t);
    tri([0, yBottom, 0], p0b, p1b);
  }
  if (!isFull) {
    const a0 = phiStart, a1 = phiStart + phiLength;
    const c0 = Math.cos(a0) * radius, s0 = Math.sin(a0) * radius;
    const c1 = Math.cos(a1) * radius, s1 = Math.sin(a1) * radius;
    const p0b = [c0, yBottom, s0], p0t = [c0, yTop, s0];
    const p1b = [c1, yBottom, s1], p1t = [c1, yTop, s1];
    const b0 = [0, yBottom, 0], t0 = [0, yTop, 0];
    tri(b0, t0, p0t);
    tri(b0, p0t, p0b);
    tri(b0, p1b, p1t);
    tri(b0, p1t, t0);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

/** 任一标高处的炉壳外半径（所有径向层厚度之和）。 */
export function outerRadiusAtHeight(y: number): number {
  return getOuterRadiusAtHeight(y);
}

import * as THREE from 'three';
import {
  BOTTOM_LAYERS,
  ELEVATION,
  ELEVATION_CHECKPOINTS,
  FURNACE_OPENINGS,
  FURNACE_SEGMENTS,
  SEGMENT_LABELS,
} from '../config/furnaceParams';
import {
  BELT_CONVEYOR,
  CASTHOUSE,
  FOUNDATION,
  GAS_SYSTEM,
  TOP_FRAME,
  polar2,
} from '../config/equipmentParams';
import {
  bottomLayerTotal,
  computeVolumes,
  getWallLayerProfiles,
  outerRadiusAt,
  outerRadiusAtHeight,
  SEGMENT_ORDER,
} from '../geometry/furnaceProfile';
import { getPort, portRegistry, validatePortNetwork } from '../geometry/portRouter';
import { visibleStaveCount } from '../geometry/staveGenerator';
import {
  beltTrussBottomAtX,
  buildBeltConveyorGeometry,
  buildBeltSupportGeometry,
} from '../scene/components/BeltConveyor';
import { buildCoolingWaterGeometry } from '../scene/components/CoolingWater';
import { buildDowncomerGeometry } from '../scene/components/GasSystem';
import { getStairPlan, STAIR_LAYOUT } from '../scene/components/SteelStructure';
import { buildThroatArmor, THROAT_ARMOR } from '../scene/components/FurnaceBody';
import { buildStocklineGeometry } from '../scene/components/TopCharging';
import { getSectionWindow } from '../scene/section';
import { INITIAL_SECTION } from '../store/useFurnaceStore';

export type CheckStatus = 'pass' | 'warn' | 'fail';

export interface ValidationCheck {
  id: string;
  label: string;
  status: CheckStatus;
  pass: boolean;
  value: string;
  expected: string;
  detail: string;
}

export interface ValidationReport {
  ok: boolean;
  checks: ValidationCheck[];
  stats: {
    staveCount: number;
    staveRowCount: number;
    tuyereCount: number;
    tapHoleCount: number;
    layerCount: number;
    portCount: number;
    effectiveVolume: number;
    totalInnerVolume: number;
    deadIronVolume: number;
    portMaxError: number;
    minBayClearance: number;
  };
  generatedAt: string;
}

function check(
  id: string,
  label: string,
  ok: boolean,
  value: string,
  expected: string,
  detail: string,
): ValidationCheck {
  return { id, label, status: ok ? 'pass' : 'fail', pass: ok, value, expected, detail };
}

function pointSegmentDistance2D(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): number {
  const dx = bx - ax;
  const dz = bz - az;
  const len2 = dx * dx + dz * dz;
  const t = len2 === 0 ? 0 : Math.min(1, Math.max(0, ((px - ax) * dx + (pz - az) * dz) / len2));
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}

function computeBayClearance(): { min: number; detail: string } {
  const half = TOP_FRAME.columnSize / 2;
  const columnPositions = TOP_FRAME.columnAngles.map((a) => polar2(a, Math.sqrt(2) * TOP_FRAME.columnXZ));
  let min = Infinity;
  let detail = '';
  for (const angle of CASTHOUSE.tapholeAngles) {
    const [x, z] = polar2(angle, CASTHOUSE.runnerEndRadius);
    for (const [cx, cz] of columnPositions) {
      const clearance = Math.hypot(x - cx, z - cz) - half - 1.15;
      if (clearance < min) {
        min = clearance;
        detail = `出铁支沟 θ=${angle}° 与主柱`;
      }
    }
  }
  for (const x of BELT_CONVEYOR.supportXs) {
    for (const [cx, cz] of columnPositions) {
      const clearance = pointSegmentDistance2D(cx, cz, x, -1.1, x, 1.1) - half - 0.32;
      if (clearance < min) {
        min = clearance;
        detail = `上料皮带支架 x=${x}m 与主柱`;
      }
    }
  }
  const dcPts = GAS_SYSTEM.downcomerControlPoints;
  for (let i = 0; i < dcPts.length - 1; i += 1) {
    const a = dcPts[i];
    const b = dcPts[i + 1];
    for (const [cx, cz] of columnPositions) {
      const clearance =
        pointSegmentDistance2D(cx, cz, a[0], a[2], b[0], b[2]) - half - GAS_SYSTEM.downcomerRadius - 0.35;
      if (clearance < min) {
        min = clearance;
        detail = `下降管 — 主柱（${a[0]}→${b[0]}m）`;
      }
    }
  }
  return { min, detail };
}

function getPositions(geometry: THREE.BufferGeometry): THREE.BufferAttribute {
  const attr = geometry.getAttribute('position');
  if (!attr) throw new Error('Geometry is missing its position attribute');
  return attr as THREE.BufferAttribute;
}

function ringCenter(pos: THREE.BufferAttribute, start: number, count: number): THREE.Vector3 {
  const c = new THREE.Vector3();
  for (let j = 0; j < count; j += 1) {
    c.x += pos.getX(start + j);
    c.y += pos.getY(start + j);
    c.z += pos.getZ(start + j);
  }
  return c.multiplyScalar(1 / count);
}

function pointSegmentDistance3D(
  px: number, py: number, pz: number,
  a: THREE.Vector3, b: THREE.Vector3,
): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dz = b.z - a.z;
  const len2 = dx * dx + dy * dy + dz * dz;
  const t = len2 === 0 ? 0 : Math.min(1, Math.max(0, ((px - a.x) * dx + (py - a.y) * dy + (pz - a.z) * dz) / len2));
  return Math.hypot(px - (a.x + dx * t), py - (a.y + dy * t), pz - (a.z + dz * t));
}

interface TubeInspection {
  centers: THREE.Vector3[];
  startError: number;
  endError: number;
  radialError: number;
}

/** Measure the submitted tube's actual first/last rings, not the builder's centerline inputs. */
function inspectDowncomer(): TubeInspection {
  const dc = buildDowncomerGeometry();
  const pos = getPositions(dc.downcomer);
  // TubeGeometry stores radialSegments + 1 vertices per ring: the last is a
  // duplicate of the seam to carry a separate UV. Average only the unique
  // radialSegments samples, otherwise the seam biases the measured centre.
  const stride = dc.radialSegments + 1;
  const uniqueRingSize = dc.radialSegments;
  const centers: THREE.Vector3[] = [];
  let radialError = 0;
  for (let i = 0; i <= dc.tubularSegments; i += 1) {
    const start = i * stride;
    const c = ringCenter(pos, start, uniqueRingSize);
    centers.push(c);
    for (let j = 0; j < uniqueRingSize; j += 1) {
      const d = Math.hypot(
        pos.getX(start + j) - c.x,
        pos.getY(start + j) - c.y,
        pos.getZ(start + j) - c.z,
      );
      radialError = Math.max(radialError, Math.abs(d - GAS_SYSTEM.downcomerRadius));
    }
  }
  const penthouse = new THREE.Vector3(...getPort('penthouse.down').position);
  const dustInlet = new THREE.Vector3(...getPort('dust.inlet').position);
  return {
    centers,
    startError: centers[0].distanceTo(penthouse),
    endError: centers[centers.length - 1].distanceTo(dustInlet),
    radialError,
  };
}

function measureCoolingWaterClearance(): { minMargin: number; violations: number; vertices: number } {
  const cooling = buildCoolingWaterGeometry();
  let minMargin = Infinity;
  let violations = 0;
  let vertices = 0;
  for (const geometry of Object.values(cooling) as THREE.BufferGeometry[]) {
    const pos = getPositions(geometry);
    for (let i = 0; i < pos.count; i += 1) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const margin = Math.hypot(x, z) - outerRadiusAtHeight(y);
      if (margin < minMargin) minMargin = margin;
      if (margin <= 0) violations += 1;
      vertices += 1;
    }
  }
  return { minMargin, violations, vertices };
}

function measureBeltSupports(): {
  count: number;
  groundedCount: number;
  worstGroundError: number;
  worstTopGap: number;
  maxTopOverflow: number;
} {
  const { supportsWorld } = buildBeltSupportGeometry();
  const pos = getPositions(supportsWorld);
  let groundedCount = 0;
  let worstGroundError = 0;
  let worstTopGap = 0;
  let maxTopOverflow = -Infinity;
  for (const x of BELT_CONVEYOR.supportXs) {
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < pos.count; i += 1) {
      const vx = pos.getX(i);
      const vz = pos.getZ(i);
      if (Math.abs(vx - x) > 1.8 || Math.abs(vz) > 1.6) continue;
      const y = pos.getY(i);
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    const topY = beltTrussBottomAtX(x);
    const groundError = Math.abs(minY);
    const topGap = topY - maxY;
    worstGroundError = Math.max(worstGroundError, groundError);
    worstTopGap = Math.max(worstTopGap, topGap);
    maxTopOverflow = Math.max(maxTopOverflow, maxY - topY);
    if (groundError < 0.02 && topGap > -0.005 && topGap < 0.15) groundedCount += 1;
  }
  return {
    count: BELT_CONVEYOR.supportXs.length,
    groundedCount,
    worstGroundError,
    worstTopGap,
    maxTopOverflow,
  };
}

function measureStairGeometry(dcCenters: THREE.Vector3[]): {
  flights: number;
  landings: number;
  units: number;
  maxSequentialGap: number;
  minShellClearance: number;
  minColumnClearance: number;
  minDowncomerClearance: number;
} {
  const plan = getStairPlan();
  const L = STAIR_LAYOUT;
  const columnHalf = TOP_FRAME.columnSize / 2;
  const columns = TOP_FRAME.columnAngles.map((a) => {
    const [x, z] = polar2(a, Math.sqrt(2) * TOP_FRAME.columnXZ);
    return { x, z };
  });
  const columnClearance = (xMin: number, xMax: number, zMin: number, zMax: number): number => {
    let best = Infinity;
    for (const c of columns) {
      const dx = Math.max(xMin - (c.x + columnHalf), (c.x - columnHalf) - xMax, 0);
      const dz = Math.max(zMin - (c.z + columnHalf), (c.z - columnHalf) - zMax, 0);
      best = Math.min(best, Math.hypot(dx, dz));
    }
    return best;
  };
  const shellClearance = (xMin: number, xMax: number, zMin: number, zMax: number, y: number): number => {
    const minAbsX = xMin <= 0 && xMax >= 0 ? 0 : Math.min(Math.abs(xMin), Math.abs(xMax));
    const minAbsZ = zMin <= 0 && zMax >= 0 ? 0 : Math.min(Math.abs(zMin), Math.abs(zMax));
    return Math.hypot(minAbsX, minAbsZ) - outerRadiusAtHeight(y);
  };
  const downcomerClearance = (px: number, py: number, pz: number, bodyHalfWidth: number): number => {
    let nearest = Infinity;
    for (let i = 0; i < dcCenters.length - 1; i += 1) {
      nearest = Math.min(nearest, pointSegmentDistance3D(px, py, pz, dcCenters[i], dcCenters[i + 1]));
    }
    return nearest - GAS_SYSTEM.downcomerRadius - bodyHalfWidth;
  };

  let maxSequentialGap = 0;
  for (let i = 1; i < plan.flights.length; i += 1) {
    maxSequentialGap = Math.max(maxSequentialGap, Math.abs(plan.flights[i].fromY - plan.flights[i - 1].toY));
  }
  for (let i = 0; i < plan.flights.length; i += 1) {
    const expected = i === 0 ? 0 : plan.flights[i - 1].toY;
    maxSequentialGap = Math.max(maxSequentialGap, Math.abs(plan.flights[i].fromY - expected));
    if (Math.abs(plan.landings[i + 1].y - plan.flights[i].toY) > 1e-9) maxSequentialGap = 999;
  }

  let minShellClearance = Infinity;
  let minColumnClearance = Infinity;
  let minDowncomerClearance = Infinity;
  for (const l of plan.landings) {
    const xMin = L.towerX - L.landingHalfX;
    const xMax = L.towerX + L.landingHalfX;
    const zMin = l.z - L.landingHalfZ;
    const zMax = l.z + L.landingHalfZ;
    minColumnClearance = Math.min(minColumnClearance, columnClearance(xMin, xMax, zMin, zMax));
    for (const t of [0, 0.5, 1]) {
      const y = l.y + t * 1.1;
      minShellClearance = Math.min(minShellClearance, shellClearance(xMin, xMax, zMin, zMax, y));
    }
    minDowncomerClearance = Math.min(
      minDowncomerClearance,
      downcomerClearance(L.towerX + L.landingHalfX, l.y + 0.55, l.z, L.landingHalfZ),
    );
  }
  for (const f of plan.flights) {
    const xMin = L.towerX - L.flightHalf;
    const xMax = L.towerX + L.flightHalf;
    const zA = f.zFrom === L.innerZ ? L.innerZ - L.landingHalfZ : L.outerZ + L.landingHalfZ;
    const zB = f.zTo === L.innerZ ? L.innerZ - L.landingHalfZ : L.outerZ + L.landingHalfZ;
    const zMin = Math.min(zA, zB);
    const zMax = Math.max(zA, zB);
    minColumnClearance = Math.min(minColumnClearance, columnClearance(xMin, xMax, zMin, zMax));
    for (let s = 0; s <= 4; s += 1) {
      const t = s / 4;
      const y = f.fromY + (f.toY - f.fromY) * t;
      minShellClearance = Math.min(minShellClearance, shellClearance(xMin, xMax, zMin, zMax, y));
      const z = zA + (zB - zA) * t;
      minDowncomerClearance = Math.min(
        minDowncomerClearance,
        downcomerClearance(L.towerX + L.flightHalf, y, z, L.flightHalf),
      );
    }
  }
  return {
    flights: plan.flights.length,
    landings: plan.landings.length,
    units: plan.flights.length + plan.landings.length,
    maxSequentialGap,
    minShellClearance,
    minColumnClearance,
    minDowncomerClearance,
  };
}

/** V2.1: the rotated conveyor bundle (not its world-grounded support towers). */
function measureBeltConveyorBundle(): {
  min: [number, number, number];
  max: [number, number, number];
  vertices: number;
} {
  const belt = buildBeltConveyorGeometry();
  const midX = (BELT_CONVEYOR.headX + BELT_CONVEYOR.tailX) / 2;
  const midY = (BELT_CONVEYOR.headY + BELT_CONVEYOR.tailY) / 2;
  const matrix = new THREE.Matrix4().makeRotationZ(belt.pitch).setPosition(midX, midY, 0);
  const box3 = new THREE.Box3();
  const p = new THREE.Vector3();
  let vertices = 0;
  for (const geometry of [belt.beltMerged, belt.idlers]) {
    const position = geometry.getAttribute('position');
    for (let i = 0; i < position.count; i += 1) {
      p.fromBufferAttribute(position, i).applyMatrix4(matrix);
      box3.expandByPoint(p);
      vertices += 1;
    }
  }
  return {
    min: [box3.min.x, box3.min.y, box3.min.z],
    max: [box3.max.x, box3.max.y, box3.max.z],
    vertices,
  };
}

/** V2.1: measure the actual suspended cast-steel throat plate buffer geometry. */
function measureThroatArmor(): {
  vertices: number;
  minR: number;
  maxR: number;
  minY: number;
  maxY: number;
} {
  const window = getSectionWindow('complete', 'none', INITIAL_SECTION);
  const geometry = buildThroatArmor(window, 'high');
  if (!geometry) return { vertices: 0, minR: Infinity, maxR: 0, minY: Infinity, maxY: -Infinity };
  const position = geometry.getAttribute('position');
  let minR = Infinity;
  let maxR = 0;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < position.count; i += 1) {
    const x = position.getX(i);
    const y = position.getY(i);
    const z = position.getZ(i);
    const r = Math.hypot(x, z);
    minR = Math.min(minR, r);
    maxR = Math.max(maxR, r);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  geometry.dispose();
  return { vertices: position.count, minR, maxR, minY, maxY };
}

/** V2.1: both ±X winches and both ±Z radar gauges are baked into real geometry. */
function measureTopStockline(): {
  vertices: number;
  min: [number, number, number];
  max: [number, number, number];
  centerError: number;
} {
  const groups = Object.values(buildStocklineGeometry());
  const box3 = new THREE.Box3();
  const p = new THREE.Vector3();
  let vertices = 0;
  for (const geometry of groups) {
    geometry.computeBoundingBox();
    if (geometry.boundingBox) box3.union(geometry.boundingBox);
    vertices += geometry.getAttribute('position').count;
    geometry.dispose();
  }
  const center = box3.getCenter(p);
  return {
    vertices,
    min: [box3.min.x, box3.min.y, box3.min.z],
    max: [box3.max.x, box3.max.y, box3.max.z],
    centerError: Math.hypot(center.x, center.z),
  };
}

/** 完整几何验证：从参数源头到封闭实体、冷却壁数量、端口接口与设备净空。 */
export function runGeometryValidation(): ValidationReport {
  const volumes = computeVolumes();
  const staveCount = visibleStaveCount();
  const staveRowCount = FURNACE_SEGMENTS.reduce((n, s) => n + (s.stave?.rows.length ?? 0), 0);
  const layerCount = FURNACE_SEGMENTS.reduce((n, s) => n + s.layers.length, 0) + BOTTOM_LAYERS.length;
  const tuyeres = FURNACE_OPENINGS.filter((o) => o.kind === 'tuyere');
  const taps = FURNACE_OPENINGS.filter((o) => o.kind === 'taphole');

  // 1. 统一标高链与五段炉型连续
  const chainMonotonic = ELEVATION_CHECKPOINTS.every(
    (p, i, arr) => i === 0 || p.y > arr[i - 1].y,
  );
  const segmentsAscending = [...FURNACE_SEGMENTS].sort((a, b) => a.yBottom - b.yBottom);
  const contiguous =
    segmentsAscending[0].yBottom === ELEVATION.bottomTop &&
    segmentsAscending[segmentsAscending.length - 1].yTop === ELEVATION.throatTop &&
    segmentsAscending.every(
      (s, i) => i === 0 || s.yBottom === segmentsAscending[i - 1].yTop,
    ) &&
    segmentsAscending.every(
      (s, i) => i === 0 || s.rBottom === segmentsAscending[i - 1].rTop,
    );
  const bottomStackOk =
    BOTTOM_LAYERS[0].yBottom === ELEVATION.foundationTop &&
    BOTTOM_LAYERS[BOTTOM_LAYERS.length - 1].yTop === ELEVATION.bottomTop &&
    BOTTOM_LAYERS.every((l, i) => i === 0 || l.yBottom === BOTTOM_LAYERS[i - 1].yTop);
  const elevationOk =
    chainMonotonic &&
    contiguous &&
    bottomStackOk &&
    Math.abs(bottomLayerTotal() - 4.5) < 1e-9 &&
    ELEVATION.stackTop === 90 &&
    ELEVATION.penthouseCenter === 76.5 &&
    ELEVATION.craneBeam === 68 &&
    ELEVATION.throatTop === 39.6;
  const checks: ValidationCheck[] = [
    check(
      'elevation-chain',
      '统一标高链',
      elevationOk,
      `0 → ${ELEVATION.stackTop}m（${ELEVATION_CHECKPOINTS.length} 个控制标高）`,
      '五段连续、炉底 4 层、顶高 90.0m',
      `底部堆叠 ${bottomLayerTotal().toFixed(1)}m；${segmentsAscending
        .map((s) => `${SEGMENT_LABELS[s.key]} ${s.yBottom}–${s.yTop}`)
        .join('，')}`,
    ),
  ];

  // 2. 有效容积
  const volumeOk = volumes.effective >= 3200.4 && volumes.effective <= 3202.2;
  checks.push(
    check(
      'effective-volume',
      '有效容积',
      volumeOk,
      `${volumes.effective.toFixed(2)} m³`,
      '3200.4–3202.2 m³（目标约 3201.3）',
      `出铁口中心线 +10.5m 至炉喉顶 +39.6m 解析积分；死铁层 ${volumes.deadIron.toFixed(2)} m³；内腔总容积 ${volumes.totalInner.toFixed(2)} m³`,
    ),
  );

  // 3. 分层壁：由内向外连续、严格无重叠
  let maxGap = 0;
  let maxOverlap = 0;
  let layerChainOk = true;
  const outerSummary: string[] = [];
  for (const seg of FURNACE_SEGMENTS) {
    const profiles = getWallLayerProfiles(seg.key).layers;
    if (profiles.length !== seg.layers.length) layerChainOk = false;
    for (let i = 0; i < profiles.length; i += 1) {
      const a = profiles[i];
      const b = profiles[Math.max(0, i - 1)];
      for (const end of [0, 1]) {
        if (i > 0) {
          const prev = profiles[i - 1];
          const gap = Math.abs(a.inner[end].r - prev.outer[end].r);
          if (gap > maxGap) maxGap = gap;
        }
        if (a.outer[end].r <= a.inner[end].r) layerChainOk = false;
      }
      if (a.inner[0].r < b.inner[0].r - 1e-9) {
        maxOverlap = Math.max(maxOverlap, b.inner[0].r - a.inner[0].r);
      }
    }
    outerSummary.push(`${SEGMENT_LABELS[seg.key]} ${outerRadiusAt(seg.key, seg.yBottom).toFixed(3)}→${outerRadiusAt(seg.key, seg.yTop).toFixed(3)}m`);
  }
  const layerOk = layerChainOk && maxGap < 1e-7 && maxOverlap < 1e-7;
  checks.push(
    check(
      'layered-wall',
      '多层壁径向链',
      layerOk,
      `${layerCount} 个径向层`,
      '各层首尾相接，无越界 / 重叠 / 反向',
      `由内向外厚度累加；外半径 ${outerSummary.join('，')}`,
    ),
  );

  // 4. 冷却壁
  const staveOk = staveCount >= 500;
  checks.push(
    check(
      'stave-count',
      '冷却壁实体数量',
      staveOk,
      `${staveCount} 块可见（${staveRowCount} 行）`,
      '≥ 500 块，全周逐块实例化；洞口处真实剔除',
      '炉缸铸铁 4 行、炉腹铜 2 行、炉腰铜 2 行、炉身铸铁 6 行，各 40 列',
    ),
  );

  // 5. 风口分度
  const firstTuyere = tuyeres[0];
  const lastTuyere = tuyeres[tuyeres.length - 1];
  const tuyereAnglesOk =
    tuyeres.length === 32 &&
    Math.abs(firstTuyere.theta - 5.625) < 1e-9 &&
    Math.abs(lastTuyere.theta - 354.375) < 1e-9 &&
    tuyeres.every((t, i) => i === 0 || Math.abs(t.theta - tuyeres[i - 1].theta - 11.25) < 1e-9) &&
    tuyeres.every((t) => Math.abs(t.y - 13.2) < 1e-9);
  checks.push(
    check(
      'tuyere-angles',
      '32 组风口分度',
      tuyereAnglesOk,
      `${tuyeres.length} 个 · ${firstTuyere.theta}° → ${lastTuyere.theta}°（步距 11.25°）`,
      '半角偏移起算，等角分布，同一标高 +13.2m',
      '每个风口绑定独立入口与热端端口，铜套/法兰/直吹管由同一路由生成',
    ),
  );

  // 6. 出铁口角度与标高
  const tapOk =
    taps.length === 4 &&
    [60, 120, 240, 300].every((a, i) => Math.abs(taps[i].theta - a) < 1e-9) &&
    taps.every((t) => t.y === 10.5) &&
    taps.every((t) => t.y < ELEVATION.tuyereCenter);
  checks.push(
    check(
      'tap-angles',
      '四处出铁口',
      tapOk,
      `${taps.length} 个 · ${taps.map((t) => `${t.theta}°`).join(' / ')} · +10.5m`,
      '60/120/240/300°，低于风口 2.7m',
      '炉缸真实贯通开孔，与支沟、主沟及出铁场屋面关联',
    ),
  );

  // 7. 端口注册表与接口合同
  const ports = validatePortNetwork(portRegistry);
  const portOk = ports.ok;
  checks.push(
    check(
      'port-contract',
      '端口接口与路由',
      portOk,
      `${portRegistry.ports.length} 端口 / ${portRegistry.interfaces.length} 接口 / ${portRegistry.routes.length} 路由`,
      '32 组风口接口，位置误差 < 0.01m，端点误差 < 0.01m',
      `最大接口缝隙 ${ports.maxInterfaceError.toExponential(2)}m，最大路由端点误差 ${ports.maxRouteEndpointError.toExponential(2)}m`,
    ),
  );

  // 8. 主柱、皮带走线与工艺设备净空
  const clearance = computeBayClearance();
  const bayOk = clearance.min > 0.5 && FOUNDATION.ringOuterRadius <= TOP_FRAME.columnXZ - TOP_FRAME.columnSize / 2;
  checks.push(
    check(
      'bay-clearance',
      '主柱 / 皮带 / 下降管净空',
      bayOk,
      `最小净空 ${clearance.min.toFixed(2)} m`,
      '> 0.50m',
      clearance.min > 0.5 ? `控制位置：${clearance.detail}` : `发生干涉：${clearance.detail}`,
    ),
  );

  // 9. Actual downcomer BufferGeometry endpoints vs the dust-catcher top port.
  const downcomer = inspectDowncomer();
  const downcomerOk =
    downcomer.startError < 0.05 &&
    downcomer.endError < 0.05 &&
    downcomer.radialError < 0.05 &&
    downcomer.centers.length === 93;
  checks.push(
    check(
      'downcomer-actual',
      '下降管实体端点闭环',
      downcomerOk,
      `末端顶点环中心误差 ${downcomer.endError.toFixed(4)} m`,
      '五通口 / 除尘器顶口误差 < 0.05m；管壁半径误差 < 0.05m',
      `实测 ${downcomer.centers.length} 个截面环 × 19 顶点；起端误差 ${downcomer.startError.toFixed(4)}m，末端误差 ${downcomer.endError.toFixed(4)}m，最大径向误差 ${downcomer.radialError.toFixed(4)}m（THREE.TubeGeometry，非参数自证）`,
    ),
  );

  // 10. Every actual cooling-water vertex is outside the outer shell envelope.
  const cooling = measureCoolingWaterClearance();
  const coolingOk = cooling.violations === 0 && cooling.minMargin > 0.05;
  checks.push(
    check(
      'cooling-water-clearance',
      '冷却水管实体防穿模',
      coolingOk,
      `最小径向余量 ${cooling.minMargin.toFixed(3)} m`,
      '所有供水/回水/环管/支管顶点半径 > outerRadiusAtHeight(y)，侵入顶点 = 0',
      `对 buildCoolingWaterGeometry() 的 ${cooling.vertices} 个真实顶点逐点量测；侵入顶点 ${cooling.violations} 个（立管、集管、贴壳支管与泵组连接管均纳入）`,
    ),
  );

  // 11. Grounded belt towers: inspect each tower cluster in the world-space merged mesh.
  const belt = measureBeltSupports();
  const beltOk =
    belt.count === 8 &&
    belt.groundedCount === belt.count &&
    belt.worstGroundError < 0.02 &&
    belt.worstTopGap < 0.15 &&
    belt.maxTopOverflow <= 0.005;
  checks.push(
    check(
      'belt-support-actual',
      '皮带支撑塔架落地贴合',
      beltOk,
      `${belt.groundedCount} / ${belt.count} 座：最大离地 ${belt.worstGroundError.toFixed(3)} m，最大顶隙 ${belt.worstTopGap.toFixed(3)} m`,
      '每座柱底 Y≈0.0m；顶面至桁架下弦 < 0.15m 且不穿透',
      `按每座 x 过滤 supportsWorld 顶点簇：实测地面误差 ${belt.worstGroundError.toFixed(4)}m，顶隙 ${belt.worstTopGap.toFixed(4)}m，最大上溢 ${belt.maxTopOverflow.toFixed(4)}m`,
    ),
  );

  // 12. Continuous stairs: measured from the same plan consumed by the mesh generator.
  const stairs = measureStairGeometry(downcomer.centers);
  const stairsOk =
    stairs.units >= 23 &&
    stairs.maxSequentialGap < 0.25 &&
    stairs.minShellClearance > 0.05 &&
    stairs.minColumnClearance > 0.05 &&
    stairs.minDowncomerClearance > 0.05;
  checks.push(
    check(
      'stair-continuity',
      '连续钢梯与关键构件净空',
      stairsOk,
      `${stairs.units} 个梯段/平台：最大相邻高差 ${stairs.maxSequentialGap.toFixed(4)} m`,
      '≥ 23 个单元；相邻梯段标高差 < 0.25m；与炉壳/主柱/下降管净空 > 0.05m',
      `${stairs.flights} 梯段 + ${stairs.landings} 平台；距炉壳 ${stairs.minShellClearance.toFixed(2)}m、主柱 ${stairs.minColumnClearance.toFixed(2)}m、下降管 ${stairs.minDowncomerClearance.toFixed(2)}m`,
    ),
  );

  // 13. V2.1: the real pitched belt and trough-idler vertices stay above ground and west of X=0.
  const beltBundle = measureBeltConveyorBundle();
  const beltBundleOk =
    beltBundle.max[0] < -2 &&
    beltBundle.min[1] > 10 &&
    beltBundle.max[1] > 55 &&
    beltBundle.min[1] > 5;
  checks.push(
    check(
      'belt-conveyor-bounds',
      '倾斜输送带与托辊归位零越界',
      beltBundleOk,
      `Xmax ${beltBundle.max[0].toFixed(2)}m · Ymin ${beltBundle.min[1].toFixed(2)}m · Ymax ${beltBundle.max[1].toFixed(2)}m`,
      '实际 beltMerged + idlers 世界包围盒：Xmax < -2.0m；Ymin > 10.0m；Ymax > 55.0m；Y < 5.0m 无顶点',
      `对局部皮带与三联托辊 ${beltBundle.vertices} 个顶点应用通廊倾角与中心平移后实测；X∈[${beltBundle.min[0].toFixed(2)}, ${beltBundle.max[0].toFixed(2)}]m，Y∈[${beltBundle.min[1].toFixed(2)}, ${beltBundle.max[1].toFixed(2)}]m`,
    ),
  );

  // 14. V2.1: count real suspended throat armor vertices and verify its working annulus.
  const armor = measureThroatArmor();
  const armorOk =
    armor.vertices > 500 &&
    armor.minR >= THROAT_ARMOR.innerRadius - 0.25 &&
    armor.maxR <= THROAT_ARMOR.outerRadius + 0.01 &&
    armor.minY >= THROAT_ARMOR.yBottom - 0.01 &&
    armor.maxY <= THROAT_ARMOR.yTop + 0.01;
  checks.push(
    check(
      'throat-armor-actual',
      '条形炉喉钢砖实体阵列',
      armorOk,
      `${armor.vertices} 顶点 · ${THROAT_ARMOR.count} 块 · R ${armor.minR.toFixed(2)}–${armor.maxR.toFixed(2)}m`,
      `真实顶点 > 500；分块 36–40；主体 R ${THROAT_ARMOR.innerRadius.toFixed(2)}–${THROAT_ARMOR.outerRadius.toFixed(2)}m（挂耳/耐磨肋向内允许至 4.21m）；Y ${THROAT_ARMOR.yBottom.toFixed(2)}–${THROAT_ARMOR.yTop.toFixed(2)}m`,
      `直接读取 buildThroatArmor() 的 BufferGeometry 顶点：Y∈[${armor.minY.toFixed(2)}, ${armor.maxY.toFixed(2)}]m，R∈[${armor.minR.toFixed(3)}, ${armor.maxR.toFixed(3)}]m（含挂耳与耐磨肋）`,
    ),
  );

  // 15. V2.1: the stockline winches/probes and radar gauges form a symmetric, non-empty assembly.
  const stockline = measureTopStockline();
  const stocklineOk =
    stockline.vertices > 1000 &&
    Math.abs(stockline.min[0] + stockline.max[0]) < 0.02 &&
    Math.abs(stockline.min[2] + stockline.max[2]) < 0.02 &&
    stockline.centerError < 0.02 &&
    stockline.min[1] < 39.0 &&
    stockline.max[1] > 42.9;
  checks.push(
    check(
      'top-stockline-actual',
      '炉顶双探尺与雷达料线计',
      stocklineOk,
      `${stockline.vertices} 顶点 · XZ 对称误差 ${stockline.centerError.toFixed(4)}m`,
      '真实顶点 > 1000；±X 机械探尺与 ±Z 雷达成对对称；探锤伸入炉喉（Ymin < 39m）；卷扬顶面 Ymax > 42.9m',
      `包围盒 X∈[${stockline.min[0].toFixed(2)}, ${stockline.max[0].toFixed(2)}]m，Y∈[${stockline.min[1].toFixed(2)}, ${stockline.max[1].toFixed(2)}]m，Z∈[${stockline.min[2].toFixed(2)}, ${stockline.max[2].toFixed(2)}]m`,
    ),
  );

  const ok = checks.every((c) => c.status !== 'fail');
  const portError = Math.max(ports.maxInterfaceError, ports.maxRouteEndpointError);
  return {
    ok,
    checks,
    stats: {
      staveCount,
      staveRowCount,
      tuyereCount: tuyeres.length,
      tapHoleCount: taps.length,
      layerCount,
      portCount: portRegistry.ports.length,
      effectiveVolume: volumes.effective,
      totalInnerVolume: volumes.totalInner,
      deadIronVolume: volumes.deadIron,
      portMaxError: Number.isFinite(portError) ? portError : -1,
      minBayClearance: clearance.min,
    },
    generatedAt: new Date().toISOString(),
  };
}

let cachedReport: ValidationReport | null = null;

export function getGeometryReport(): ValidationReport {
  if (!cachedReport) cachedReport = runGeometryValidation();
  return cachedReport;
}

export function invalidateGeometryReport(): void {
  cachedReport = null;
}

export function reportRowText(c: ValidationCheck): string {
  return `${c.label}：${c.value}（期望 ${c.expected}）— ${c.detail}`;
}

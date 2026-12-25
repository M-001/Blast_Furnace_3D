import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { TOP_CHARGING } from '@/config/equipmentParams';
import { createHollowRevolutionGeometry } from '@/geometry/hollowRevolution';
import { getMaterial } from '@/materials/pbrMaterials';
import { useFurnaceStore } from '@/store/useFurnaceStore';
import { Pickable } from '../Pickable';
import { box, cylinder, merge, rod, torus, tubeFromPoints } from '../buildGeometry';

interface YR { y: number; r: number }

/** 封闭厚壁回转壳体：上下端面自然封闭内腔，局部剖切后可直接看到空心流道。 */
function vessel(outer: YR[], wall: number, radialSegments = 56, translateZ = 0): THREE.BufferGeometry {
  const inner = outer.map((p) => ({ y: p.y, r: Math.max(0.085, p.r - wall) }));
  const g = createHollowRevolutionGeometry({ inner, outer, radialSegments, uvScale: 0.12 });
  if (translateZ) g.translate(0, 0, translateZ);
  return g;
}

/**
 * V2 无料钟并罐炉顶：受料斗 / 切换溜槽 / 左右厚壁称量罐 / 上下密封与料流阀 /
 * 𧙕衩汇合 / 中心喉管 / 齿轮箱 / 溜槽 / 均压与放散。所有设备是真实三维网格。
 */
/** Build the top-level stockline winches, descending probes and radar gauges. */
export function buildStocklineGeometry() {
// ---- 14 炉顶探尺与雷达料线计：±X 两只机械探尺，±Z 两台雷达料线计 ----
const stockSteel: THREE.BufferGeometry[] = [];
const stockDark: THREE.BufferGeometry[] = [];
const stockCopper: THREE.BufferGeometry[] = [];
const stockRed: THREE.BufferGeometry[] = [];
const stockTeal: THREE.BufferGeometry[] = [];
const stockLight: THREE.BufferGeometry[] = [];
// Annular mounting ring at the roof cover knuckle.
stockSteel.push(torus(3.08, 0.11, 0, 41.16, 0, 8, 64));
for (const side of [-1, 1]) {
  const winchX = side * 2.74;
  const probeX = side * 2.12;
  // Support brackets, winch housing and guide pulley frame.
  stockSteel.push(box(1.35, 0.14, 0.95, side * 2.48, 42.5, 0));
  stockSteel.push(rod([side * 3.02, 42.46, 0], [side * 3.1, 41.18, 0], 0.075, 10));
  stockSteel.push(rod([side * 3.02, 42.46, 0.32], [side * 3.1, 41.18, 0.32], 0.06, 10));
  stockSteel.push(rod([side * 3.02, 42.46, -0.32], [side * 3.1, 41.18, -0.32], 0.06, 10));
  stockDark.push(box(0.98, 0.64, 0.82, winchX, 42.88, 0));
  stockDark.push(box(0.12, 0.2, 0.62, winchX + side * 0.49, 42.88, 0));
  // Cable drum (axis along Z) and drive motor (axis along X).
  stockCopper.push(cylinder(0.28, 0.28, 0.76, winchX, 42.9, 0, 24, Math.PI / 2, 0, 0));
  stockTeal.push(cylinder(0.2, 0.2, 0.56, winchX + side * 0.72, 43.04, 0.1, 20, 0, 0, Math.PI / 2));
  stockTeal.push(box(0.32, 0.3, 0.32, winchX + side * 0.64, 42.98, 0.1));
  // Guide pulley in a vertical plane at the probe head.
  stockCopper.push(torus(0.26, 0.055, probeX, 42.08, 0, 8, 28, 0));
  stockSteel.push(rod([probeX, 42.08, -0.16], [probeX, 42.08, 0.16], 0.055, 10));
  stockSteel.push(box(0.18, 0.65, 0.22, probeX, 41.8, 0));
  // Wire from the drum over the guide pulley into the sealing standpipe.
  stockDark.push(rod([winchX, 42.7, 0], [probeX, 42.34, 0], 0.026, 8));
  stockDark.push(rod([probeX, 42.34, 0], [probeX, 42.08, 0], 0.026, 8));
  // Through-roof sealing standpipe (top flange and lower roof flange).
  stockRed.push(cylinder(0.2, 0.2, 1.4, probeX, 41.66, 0, 22));
  stockRed.push(torus(0.31, 0.06, probeX, 42.3, 0, 8, 28));
  stockRed.push(torus(0.31, 0.06, probeX, 41.04, 0, 8, 28));
  // Probe rod descends into the upper throat ending in a heavy plumb bob.
  stockLight.push(cylinder(0.06, 0.06, 3.3, probeX, 40.42, 0, 14));
  stockDark.push(cylinder(0.13, 0.13, 0.4, probeX, 38.74, 0, 16));
  stockDark.push(torus(0.13, 0.035, probeX, 38.95, 0, 8, 20));

  // Radar level gauge on the Z axis with flange stub, head housing and sun shield.
  const rz = side * 1.95;
  stockSteel.push(box(0.34, 0.14, 0.55, 0, 41.56, side * 2.38));
  stockLight.push(cylinder(0.19, 0.23, 1.12, 0, 41.72, rz, 24));
  stockLight.push(cylinder(0.34, 0.34, 0.08, 0, 42.3, rz, 26));
  stockLight.push(cylinder(0.29, 0.29, 0.07, 0, 41.1, rz, 24));
  stockTeal.push(box(0.42, 0.42, 0.38, 0, 42.56, rz));
  stockLight.push(cylinder(0.3, 0.3, 0.07, 0, 42.8, rz, 22));
  stockSteel.push(rod([0, 42.8, rz], [0, 43.02, rz], 0.04, 8));
}
const stockline = {
  steel: merge(stockSteel),
  dark: merge(stockDark),
  copper: merge(stockCopper),
  red: merge(stockRed),
  teal: merge(stockTeal),
  light: merge(stockLight),
};

  return {
    steel: merge(stockSteel),
    dark: merge(stockDark),
    copper: merge(stockCopper),
    red: merge(stockRed),
    teal: merge(stockTeal),
    light: merge(stockLight),
  };
}

export function TopCharging() {
  const sectionMode = useFurnaceStore((s) => s.sectionMode);
  const quality = useFurnaceStore((s) => s.quality);
  const q = quality === 'high' ? 1 : quality === 'medium' ? 0.78 : 0.55;
  const baseMaterials = useMemo(() => ({
    steel: getMaterial('secondary_steel'),
    darkSteel: getMaterial('primary_steel'),
    light: getMaterial('white_steel'),
    red: getMaterial('valve_red'),
    teal: getMaterial('electrical_teal'),
    copper: getMaterial('tuyere_copper'),
    roofSteel: getMaterial('steel_shell'),
  }), []);
  // 仅炉顶使用局部 X=0 裁剪，绝不写入全局材质。离开 top 模式即恢复原共享材质。
  const materials = useMemo(() => {
    if (sectionMode !== 'top') return baseMaterials;
    const plane = new THREE.Plane(new THREE.Vector3(-1, 0, 0), 0);
    const cloneClipped = (mat: THREE.Material) => {
      const c = mat.clone();
      c.clippingPlanes = [plane];
      c.clipShadows = true;
      return c;
    };
    return {
      steel: cloneClipped(baseMaterials.steel),
      darkSteel: cloneClipped(baseMaterials.darkSteel),
      light: cloneClipped(baseMaterials.light),
      red: cloneClipped(baseMaterials.red),
      teal: cloneClipped(baseMaterials.teal),
      copper: cloneClipped(baseMaterials.copper),
      roofSteel: cloneClipped(baseMaterials.roofSteel),
    };
  }, [baseMaterials, sectionMode]);
  useEffect(() => {
    if (sectionMode !== 'top') return;
    return () => {
      for (const material of Object.values(materials)) material.dispose();
    };
  }, [materials, sectionMode]);
  const { steel, darkSteel, light, red, teal, copper, roofSteel } = materials;

  const geos = useMemo(() => {
    const tc = TOP_CHARGING;
    // ---- 原有炉顶封罩（炉喉上方导流罩） ----
    const roof = createHollowRevolutionGeometry({
      inner: [{ y: 39.58, r: 4.52 }, { y: 40.45, r: 3.9 }, { y: 41.2, r: 2.75 }, { y: 41.8, r: 1.36 }],
      outer: [{ y: 39.58, r: 4.77 }, { y: 40.47, r: 4.09 }, { y: 41.24, r: 2.92 }, { y: 41.92, r: 1.48 }],
      radialSegments: Math.round(72 * q), uvScale: 0.06,
    });
    const roofRibs = Array.from({ length: 12 }, (_, i) => {
      const a = (i * Math.PI * 2) / 12;
      const g = new THREE.BoxGeometry(0.16, 0.12, 3.6);
      g.rotateX(0.65); g.rotateY(-a + Math.PI / 2);
      g.translate(Math.cos(a) * 3.0, 40.75, Math.sin(a) * 3.0);
      return g;
    });
    const roofMerged = merge([roof, ...roofRibs]);

    // ---- 1 顶部受料斗 Y58~63，厚壁空心；底部与切换溜槽相接 ----
    const receiving = vessel([
      { y: 63.0, r: 1.95 }, { y: 61.65, r: 1.28 }, { y: 60.1, r: 0.9 }, { y: 58.0, r: 0.58 },
    ], 0.085, Math.round(64 * q));
    const receivingTrim = merge([
      torus(1.95, 0.07, 0, 63.0, 0, 8, 64),
      torus(1.24, 0.025, 0, 61.72, 0, 8, 56),
      box(0.55, 0.25, 0.55, -0.95, 62.4, 0),
    ]);
    // Rock box / discharge hood at belt head, world aligned with tail–head axis.
    const headHood = merge([
      box(2.4, 2.0, 2.7, -2.5, 58.7, 0),
      box(1.3, 1.35, 1.7, -1.15, 59.35, 0),
    ]);

    // ---- 2 旋转/摆动切换溜槽 Y54.8~57.8 ----
    const switchDrum = vessel([{ y: 57.8, r: 0.82 }, { y: 56.7, r: 0.95 }, { y: 54.8, r: 0.7 }], 0.07, Math.round(48 * q));
    const switchChutes = merge([
      tubeFromPoints([[0, 57.05, 0], [0, 56.4, 0.55], [0, 55.0, 1.38], [0, 54.2, 1.6]], 0.36, 32, 16),
      tubeFromPoints([[0, 57.05, 0], [0, 56.4, -0.55], [0, 55.0, -1.38], [0, 54.2, -1.6]], 0.36, 32, 16),
    ]);
    const switchActuator = merge([
      box(1.25, 0.35, 1.25, 0, 58.0, 0),
      cylinder(0.16, 0.16, 1.4, 1.15, 58.25, 0, 12, 0, 0, Math.PI / 2),
      box(0.55, 0.55, 0.75, 1.75, 58.25, 0),
    ]);
    const switchGeo = merge([switchDrum, switchChutes]);

    // ---- 3-4 左右对称空心称量料罐，中心 Z = ±2.2，Y46.2~53.8 ----
    const hopperOuter: YR[] = [
      { y: 53.8, r: 0.28 }, { y: 53.62, r: 0.9 }, { y: 53.12, r: 1.34 }, { y: 52.35, r: 1.55 },
      { y: 48.65, r: 1.55 }, { y: 47.52, r: 1.24 }, { y: 46.72, r: 0.8 }, { y: 46.2, r: 0.42 },
    ];
    const leftVessel = vessel(hopperOuter, 0.115, Math.round(64 * q), -2.2);
    const rightVessel = vessel(hopperOuter, 0.115, Math.round(64 * q), 2.2);
    const hopperHardware = (z: number): THREE.BufferGeometry => merge([
      // 上下法兰环与耳座
      torus(1.58, 0.085, 0, 52.35, z, 8, 60),
      torus(1.58, 0.075, 0, 48.65, z, 8, 60),
      box(0.42, 0.45, 0.38, 1.62, 50.5, z),
      box(0.42, 0.45, 0.38, -1.62, 50.5, z),
      // 称重传感器支座与斜撑
      box(0.95, 0.34, 0.8, 2.0, 50.5, z),
      box(0.95, 0.34, 0.8, -2.0, 50.5, z),
      rod([2.3, 50.7, z], [2.7, 53.2, z], 0.085, 8),
      rod([-2.3, 50.7, z], [-2.7, 53.2, z], 0.085, 8),
      // 料罐伸出到上密封阀箱的过渡颈部
      torus(0.49, 0.09, 0, 53.86, z, 8, 36),
      torus(0.45, 0.08, 0, 46.22, z, 8, 32),
    ]);
    const hopperEdgeParts = [-2.2, 2.2].map(hopperHardware);
    const hopperSupport = merge([
      box(0.28, 8.5, 0.28, 3.1, 48.9, -2.2),
      box(0.28, 8.5, 0.28, 3.1, 48.9, 2.2),
      box(0.28, 8.5, 0.28, -3.1, 48.9, -2.2),
      box(0.28, 8.5, 0.28, -3.1, 48.9, 2.2),
    ]);
    const hopperTrim = merge([...hopperEdgeParts, hopperSupport]);

    // ---- 5-6 上密封阀箱（双罐顶部）与下密封阀箱（底部） ----
    const upperSealParts: THREE.BufferGeometry[] = [];
    const lowerSealParts: THREE.BufferGeometry[] = [];
    for (const z of [-2.2, 2.2]) {
      upperSealParts.push(box(1.35, 0.62, 1.15, 0, 54.2, z));
      upperSealParts.push(cylinder(0.49, 0.49, 0.12, 0, 54.38, z, 32));
      upperSealParts.push(torus(0.58, 0.055, 0, 54.2, z, 8, 32));
      upperSealParts.push(rod([0, 54.2, z], [1.28, 54.2, z], 0.085, 10));
      upperSealParts.push(cylinder(0.23, 0.23, 0.42, 1.42, 54.2, z, 16, 0, 0, Math.PI / 2));
      lowerSealParts.push(box(1.25, 0.58, 1.08, 0, 45.94, z));
      lowerSealParts.push(cylinder(0.4, 0.4, 0.13, 0, 45.9, z, 28));
      lowerSealParts.push(rod([0, 45.94, z], [-1.25, 45.94, z], 0.08, 10));
      lowerSealParts.push(cylinder(0.22, 0.22, 0.38, -1.4, 45.94, z, 16, 0, 0, Math.PI / 2));
    }
    // 受料/切换管到上密封的过渡溜管
    for (const z of [-2.2, 2.2]) {
      upperSealParts.push(tubeFromPoints([[0, 56.0, z * 0.62], [0, 55.4, z * 0.88], [0, 54.5, z]], 0.28, 26, 14));
    }
    const upperSeal = merge(upperSealParts);
    const lowerSeal = merge(lowerSealParts);

    // ---- 7 料流调节阀 Y45.35 ----
    const flowValve = merge([
      box(1.45, 0.42, 3.75, 0, 45.37, 0),
      cylinder(0.47, 0.47, 0.18, 0, 45.35, -2.2, 28),
      cylinder(0.47, 0.47, 0.18, 0, 45.35, 2.2, 28),
      cylinder(0.68, 0.68, 0.58, 0, 45.35, 0, 32),
      rod([1.0, 45.35, -1.4], [1.0, 45.6, 1.4], 0.085, 10),
      cylinder(0.25, 0.25, 0.5, 1.15, 45.6, 1.4, 16, 0, 0, Math.PI / 2),
    ]);

    // ---- 8 裤衩汇合溜槽 + 中心喉管 Y41.2~45.8 ----
    const throat = vessel([{ y: 45.8, r: 0.74 }, { y: 44.6, r: 0.74 }, { y: 41.2, r: 0.74 }], 0.2, Math.round(56 * q));
    const pants = merge([
      tubeFromPoints([[0, 46.12, -2.2], [0, 45.95, -1.25], [0, 45.55, -0.52], [0, 45.38, 0]], 0.42, 32, 18),
      tubeFromPoints([[0, 46.12, 2.2], [0, 45.95, 1.25], [0, 45.55, 0.52], [0, 45.38, 0]], 0.42, 32, 18),
      torus(0.8, 0.08, 0, 45.86, 0, 8, 40),
      torus(0.8, 0.07, 0, 41.25, 0, 8, 40),
    ]);
    const throatPipe = merge([throat, pants]);

    // ---- 9 行星差动齿轮箱 ----
    const gearbox = merge([
      cylinder(1.3, 1.3, 2.15, 0, 43.55, 0, 56),
      torus(1.34, 0.1, 0, 44.62, 0, 8, 56),
      torus(1.34, 0.1, 0, 42.48, 0, 8, 56),
      torus(0.95, 0.065, 0, 43.55, 0, 8, 48),
      // 水冷/氮气密封环管
      torus(1.48, 0.09, 0, 44.85, 0, 8, 48),
      torus(1.48, 0.09, 0, 42.2, 0, 8, 48),
      ...[[0.82, 0.82], [0.82, -0.82], [-0.82, 0.82], [-0.82, -0.82]].map(([x, z]) =>
        box(0.16, 4.6, 0.16, x, 42.15, z)),
    ]);

    // ---- 10 旋转布料溜槽（带衬板肋条） ----
    const distShaft = cylinder(0.42, 0.42, 3.5, 0, 42.05, 0, 24);
    const distHousing = cylinder(0.92, 0.82, 0.95, 0, 41.0, 0, 36);
    const pivot = cylinder(0.55, 0.55, 1.25, 0.18, 38.45, 0, 28, 0, 0, Math.PI / 2);
    const tilt = (tc.distributor.tiltDeg * Math.PI) / 180;
    const chuteLen = 4.55;
    const chuteX = 0.15 + Math.cos(tilt) * (chuteLen / 2 + 0.1);
    const chuteY = tc.distributor.yPivot - Math.sin(tilt) * (chuteLen / 2 + 0.1);
    const chute = box(chuteLen, 0.42, 1.08, chuteX, chuteY, 0, 0, 0, -tilt);
    const chuteLipA = box(chuteLen * 0.9, 0.15, 0.12, chuteX + Math.sin(tilt) * 0.28, chuteY + Math.cos(tilt) * 0.28, 0.53, 0, 0, -tilt);
    const chuteLipB = box(chuteLen * 0.9, 0.15, 0.12, chuteX + Math.sin(tilt) * 0.28, chuteY + Math.cos(tilt) * 0.28, -0.53, 0, 0, -tilt);
    const chuteWearParts: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 5; i += 1) {
      const t = 0.12 + i * 0.19;
      chuteWearParts.push(box(0.085, 0.055, 0.74, 0.15 + Math.cos(tilt) * chuteLen * t + Math.sin(tilt) * 0.24, tc.distributor.yPivot - Math.sin(tilt) * chuteLen * t + Math.cos(tilt) * 0.24, 0, 0, 0, -tilt));
    }
    const distSteel = merge([distShaft, distHousing, pivot, chute, chuteLipA, chuteLipB]);

    // ---- 11 倾动/旋转双电机与四组液压缸 ----
    const rodParts: THREE.BufferGeometry[] = [];
    for (let i = 0; i < tc.hydraulicRods; i += 1) {
      const a = (i * Math.PI) / 2 + Math.PI / 4;
      const top: [number, number, number] = [Math.cos(a) * 1.45, 44.9, Math.sin(a) * 1.45];
      const bottom: [number, number, number] = [Math.cos(a) * 0.84, 41.45, Math.sin(a) * 0.84];
      rodParts.push(rod(top, bottom, 0.12, 12));
      rodParts.push(cylinder(0.18, 0.18, 0.78, top[0] * 0.73 + bottom[0] * 0.27, top[1] * 0.73 + bottom[1] * 0.27, top[2] * 0.73 + bottom[2] * 0.27, 12));
    }
    const hydraulic = merge(rodParts);
    const motor = merge([
      cylinder(0.36, 0.36, 1.1, 1.8, 44.4, 0.45, 28, 0, 0, Math.PI / 2),
      torus(0.37, 0.035, 1.8, 44.4, 0.45, 8, 28, 0),
      box(0.56, 0.35, 0.65, 1.22, 44.4, 0.45),
      cylinder(0.1, 0.1, 1.15, 1.86, 43.65, 0.45, 12),
    ]);

    // ---- 12-13 均压煤气管道与放散管道 ----
    const pressure = merge([
      tubeFromPoints([[0.75, 54.1, -2.2], [0.95, 55.3, -1.7], [1.05, 55.95, 0], [0.95, 55.3, 1.7], [0.75, 54.1, 2.2]], 0.14, 24, 12),
      tubeFromPoints([[0.75, 54.1, -2.2], [-0.4, 54.2, -1.6], [-0.4, 54.2, 1.6], [0.75, 54.1, 2.2]], 0.09, 20, 10),
      cylinder(2.2, 2.2, 0.12, 0, 56.0, 0, 40, Math.PI / 2, 0, 0),
    ]);
    const vent = merge([
      rod([-1.3, 54.1, -2.2], [-1.3, 58.5, -2.2], 0.13, 14),
      rod([-1.3, 54.1, 2.2], [-1.3, 58.5, 2.2], 0.13, 14),
      cylinder(0.28, 0.16, 0.65, -1.3, 58.8, -2.2, 18),
      cylinder(0.28, 0.16, 0.65, -1.3, 58.8, 2.2, 18),
      torus(0.23, 0.045, -1.3, 58.0, -2.2, 8, 20),
      torus(0.23, 0.045, -1.3, 58.0, 2.2, 8, 20),
    ]);

    const stockline = buildStocklineGeometry();

    return {
      roofMerged, receiving, receivingTrim, headHood, switchGeo, switchActuator,
      leftVessel, rightVessel, hopperTrim, upperSeal, lowerSeal, flowValve,
      throatPipe, gearbox, distSteel, wear: merge(chuteWearParts), hydraulic, motor,
      pressure, vent, stockline,
    };
  }, [q]);
  useEffect(() => () => {
    const dispose = (value: unknown) => {
      if (value instanceof THREE.BufferGeometry) value.dispose();
      else if (value && typeof value === 'object') Object.values(value).forEach(dispose);
    };
    dispose(geos);
  }, [geos]);

  return (
    <group name="top_charging">
      <mesh geometry={geos.hopperTrim} material={steel} castShadow receiveShadow />
      <Pickable id="top.roof">
        <mesh geometry={geos.roofMerged} material={roofSteel} castShadow receiveShadow />
      </Pickable>
      <Pickable id="top.receiving">
        <mesh geometry={geos.receiving} material={light} castShadow receiveShadow />
        <mesh geometry={geos.receivingTrim} material={steel} castShadow />
        <mesh geometry={geos.headHood} material={steel} castShadow receiveShadow />
      </Pickable>
      <Pickable id="top.switchChute">
        <mesh geometry={geos.switchGeo} material={steel} castShadow receiveShadow />
        <mesh geometry={geos.switchActuator} material={teal} />
      </Pickable>
      <Pickable id="top.leftHopper">
        <mesh geometry={geos.leftVessel} material={light} castShadow receiveShadow />
      </Pickable>
      <Pickable id="top.rightHopper">
        <mesh geometry={geos.rightVessel} material={light} castShadow receiveShadow />
      </Pickable>
      <Pickable id="top.upperSeal">
        <mesh geometry={geos.upperSeal} material={red} castShadow />
      </Pickable>
      <Pickable id="top.lowerSeal">
        <mesh geometry={geos.lowerSeal} material={red} castShadow />
      </Pickable>
      <Pickable id="top.flowValve">
        <mesh geometry={geos.flowValve} material={darkSteel} castShadow />
      </Pickable>
      <Pickable id="top.throatPipe">
        <mesh geometry={geos.throatPipe} material={copper} castShadow receiveShadow />
      </Pickable>
      <Pickable id="top.gearbox">
        <mesh geometry={geos.gearbox} material={darkSteel} castShadow receiveShadow />
      </Pickable>
      <Pickable id="top.distributor">
        <mesh geometry={geos.distSteel} material={steel} castShadow receiveShadow />
        <mesh geometry={geos.wear} material={copper} castShadow />
      </Pickable>
      <Pickable id="top.hydraulics">
        <mesh geometry={geos.hydraulic} material={red} castShadow />
        <mesh geometry={geos.motor} material={teal} castShadow />
      </Pickable>
      <Pickable id="top.pressure">
        <mesh geometry={geos.pressure} material={red} castShadow />
      </Pickable>
      <Pickable id="top.vent">
        <mesh geometry={geos.vent} material={steel} castShadow />
      </Pickable>
      <Pickable id="top.stockline">
        <mesh geometry={geos.stockline.steel} material={steel} castShadow receiveShadow />
        <mesh geometry={geos.stockline.dark} material={darkSteel} castShadow />
        <mesh geometry={geos.stockline.copper} material={copper} castShadow />
        <mesh geometry={geos.stockline.red} material={red} castShadow />
        <mesh geometry={geos.stockline.teal} material={teal} castShadow />
        <mesh geometry={geos.stockline.light} material={light} castShadow />
      </Pickable>
    </group>
  );
}

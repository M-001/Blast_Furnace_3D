import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { polar2 } from '@/config/equipmentParams';
import { outerRadiusAtHeight } from '@/geometry/furnaceProfile';
import { routeOrthogonal } from '@/geometry/portRouter';
import { getMaterial } from '@/materials/pbrMaterials';
import { useFurnaceStore } from '@/store/useFurnaceStore';
import { Pickable } from '../Pickable';
import { box, cylinder, merge, rod, torus, tubeFromPoints } from '../buildGeometry';

const DEG = Math.PI / 180;
const HEADER_YS = [11.55, 20.98, 29.62, 38.62];

/** 分配集管/冷却壁小支管所在半径严格位于钢壳外轮廓外侧。 */
export function coolingHeaderRadius(y: number): number {
  return outerRadiusAtHeight(y) + 0.7;
}

/** 垂直供水干管半径；远离炉壳、位于四柱框架内。 */
export const COOLING_RISER_RADIUS = 11.85;

export function buildCoolingWaterGeometry() {
    const headers = HEADER_YS.map((y) => ({ y, r: coolingHeaderRadius(y) }));
    const supplyParts: THREE.BufferGeometry[] = [];
    const returnParts: THREE.BufferGeometry[] = [];
    const redParts: THREE.BufferGeometry[] = [];
    const pumpParts: THREE.BufferGeometry[] = [];
    const steelParts: THREE.BufferGeometry[] = [];
    const whiteParts: THREE.BufferGeometry[] = [];
    const tealParts: THREE.BufferGeometry[] = [];
    const towerParts: THREE.BufferGeometry[] = [];

    // 两根主立管位于四柱框架内侧，远离炉壳（R≈7.9m）。
    const supplyAngle = 326;
    const returnAngle = 34;
    const [sx, sz] = polar2(supplyAngle, COOLING_RISER_RADIUS);
    const [rx, rz] = polar2(returnAngle, COOLING_RISER_RADIUS);
    const topHeaderY = headers[headers.length - 1].y;

    // ---- 供水立管：从地面弯管起点直上 +38.6m，各层用短支管接集管 ----
    supplyParts.push(tubeFromPoints([[sx, 0.42, sz], [sx, 2.0, sz], [sx, 24, sz], [sx, topHeaderY, sz]], 0.36, 18, 72));
    supplyParts.push(cylinder(0.58, 0.58, 0.22, sx, 0.45, sz, 24));
    supplyParts.push(cylinder(0.48, 0.48, 0.16, sx, 8.2, sz, 20));
    // 压力表与检修阀
    supplyParts.push(rod([sx + 0.4, 2.4, sz], [sx + 1.05, 3.4, sz], 0.06, 8));
    supplyParts.push(cylinder(0.27, 0.27, 0.12, sx + 1.1, 3.55, sz, 18, Math.PI / 2));
    for (const a of [0, 1, 2, 3]) {
      const h = headers[a];
      const start: [number, number, number] = [sx, h.y, sz];
      const [bx, bz] = [Math.cos(supplyAngle * DEG) * h.r, Math.sin(supplyAngle * DEG) * h.r];
      supplyParts.push(rod(start, [bx, h.y, bz], 0.22, 14));
      // 电动调节阀体
      redParts.push(cylinder(0.34, 0.34, 0.58, sx + (bx - sx) * 0.3, h.y, sz + (bz - sz) * 0.3, 20, 0, -supplyAngle * DEG, Math.PI / 2));
      redParts.push(rod([sx + (bx - sx) * 0.3, h.y + 0.3, sz + (bz - sz) * 0.3], [sx + (bx - sx) * 0.3, h.y + 0.95, sz + (bz - sz) * 0.3], 0.055, 8));
      redParts.push(torus(0.25, 0.045, sx + (bx - sx) * 0.3, h.y + 1.0, sz + (bz - sz) * 0.3, 8, 24, 0));
    }
    // 立管上端与顶层集管短接
    supplyParts.push(rod([sx, topHeaderY, sz], [Math.cos(supplyAngle * DEG) * headers[3].r, topHeaderY, Math.sin(supplyAngle * DEG) * headers[3].r], 0.22, 14));

    // ---- 回水立管 ----
    returnParts.push(tubeFromPoints([[rx, 0.42, rz], [rx, 2.0, rz], [rx, 24, rz], [rx, topHeaderY, rz]], 0.38, 18, 72));
    returnParts.push(cylinder(0.60, 0.60, 0.24, rx, 0.45, rz, 24));
    returnParts.push(cylinder(0.50, 0.50, 0.16, rx, 16.0, rz, 20));
    for (const h of headers) {
      const [bx, bz] = [Math.cos(returnAngle * DEG) * h.r, Math.sin(returnAngle * DEG) * h.r];
      returnParts.push(rod([rx, h.y, rz], [bx, h.y, bz], 0.24, 14));
    }
    returnParts.push(torus(0.56, 0.065, rx, 16.0, rz, 6, 24, 0));
    returnParts.push(torus(0.56, 0.065, rx, 16.22, rz, 6, 24, 0));
    redParts.push(cylinder(0.44, 0.44, 0.82, rx - 0.15, 19.6, rz - 0.1, 22));
    redParts.push(torus(0.32, 0.045, rx - 0.15, 20.45, rz - 0.1, 8, 24, 0));
    redParts.push(rod([rx - 0.15, 19.6, rz - 0.1], [rx - 0.15, 20.45, rz - 0.1], 0.055, 8));

    // ---- 环形集管 + 12 组贴壳冷却壁支管束 + 沿壳折线的六根立管 ----
    const ringParts: THREE.BufferGeometry[] = [];
    for (const h of headers) ringParts.push(torus(h.r, 0.16, 0, h.y, 0, 8, 120));
    const feederAngles = [0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330];
    for (const a of feederAngles) {
      const pts: Array<[number, number, number]> = [];
      for (let i = 0; i <= 14; i += 1) {
        const y = 10.85 + (i / 14) * (topHeaderY - 10.85);
        const rr = outerRadiusAtHeight(y) + 0.55;
        pts.push([Math.cos(a * DEG) * rr, y, Math.sin(a * DEG) * rr]);
      }
      ringParts.push(tubeFromPoints(pts, 0.1, 10, 42));
      for (const h of headers) {
        const rr = outerRadiusAtHeight(h.y) + 0.55;
        ringParts.push(rod([Math.cos(a * DEG) * rr, h.y, Math.sin(a * DEG) * rr], [Math.cos(a * DEG) * h.r, h.y, Math.sin(a * DEG) * h.r], 0.115, 8));
      }
    }
    // 支承耳板与托架，把集管固定在炉壳或框架上（全部位于外轮廓之外）。
    for (let k = 0; k < 12; k += 1) {
      const a = (k * 30 + 15) * DEG;
      const h = headers[0];
      const r0 = outerRadiusAtHeight(h.y) + 0.08;
      ringParts.push(rod([Math.cos(a) * r0, h.y, Math.sin(a) * r0], [Math.cos(a) * h.r, h.y, Math.sin(a) * h.r], 0.075, 8));
    }

    // ---- 泵组、冷却塔与真实闭合的供回水管道 ----
    const bx = 28.2;
    const bz = -22.0;
    pumpParts.push(box(12.0, 0.65, 7.6, bx - 0.2, 0.33, bz + 0.4));
    pumpParts.push(box(11.0, 0.16, 6.9, bx - 0.2, 0.74, bz + 0.4));
    const pumpPts: Array<[number, number, number]> = [];
    for (const dz of [-1.2, 1.2]) {
      const px = bx - 2.8;
      const pz = bz + dz;
      steelParts.push(box(4.0, 0.2, 1.25, px, 0.96, pz));
      steelParts.push(box(0.32, 0.78, 0.92, px - 1.35, 1.3, pz));
      steelParts.push(cylinder(0.56, 0.56, 0.62, px - 0.35, 1.55, pz, 22, 0, 0, Math.PI / 2));
      tealParts.push(cylinder(0.39, 0.39, 1.45, px + 0.75, 1.55, pz, 20, 0, 0, Math.PI / 2));
      tealParts.push(box(0.46, 0.55, 0.5, px + 0.12, 1.5, pz));
      steelParts.push(tubeFromPoints([[px - 0.35, 1.55, pz], [px - 0.35, 1.25, pz], [px - 0.95, 0.45, pz], [px - 2.5, 0.2, pz]], 0.21, 10, 22));
      // 每台泵的出口先汇入水平集管
      steelParts.push(rod([px + 1.2, 1.55, pz], [px + 2.6, 1.55, 0], 0.21, 12));
      pumpPts.push([px + 2.6, 1.55, 0]);
      whiteParts.push(cylinder(0.23, 0.23, 0.07, px + 0.35, 2.42, pz + 0.55, 18, Math.PI / 2));
      steelParts.push(rod([px + 0.35, 2.02, pz + 0.55], [px + 0.35, 2.42, pz + 0.55], 0.04, 6));
    }
    const pumpHeader = [pumpPts[0][0], 1.55, 0] as [number, number, number];
    const pumpHeader2 = [pumpPts[1][0], 1.55, 0] as [number, number, number];
    // 将两台泵出口用总管串联，然后 routeOrthogonal 接至供水立管底部，不再半空断头。
    const supplyLine = routeOrthogonal([bx + 0.2, 1.55, bz + 0.4], [sx, 1.55, sz], 0.85, 6);
    const supplyReturnLine = routeOrthogonal([bx + 0.2, 2.25, bz + 0.4], [rx, 1.55, rz], 0.85, 6);
    // 先把总管抬到 2.25m 并与回水立管相连（两根立管均从 y=0.42 开始，底部封头已接）。
    const supply2 = routeOrthogonal([sx, 1.55, sz], [pumpHeader[0], 1.55, pumpHeader[2]], 0.85, 6);
    void pumpHeader2;
    supplyParts.push(tubeFromPoints(supplyLine, 0.32, 16, 80));
    returnParts.push(tubeFromPoints([[rx, 1.55, rz], [rx + 3.2, 1.55, rz], [rx + 5.0, 1.55, bz + 4.8], [bx - 0.2, 1.55, bz + 3.2], [bx + 1.2, 1.55, bz + 3.8]], 0.32, 16, 80));
    void supplyReturnLine;
    supplyParts.push(tubeFromPoints(supply2, 0.25, 12, 50));
    // 管廊支架：沿水平长管分段建立落地门式支架。
    for (const p of supplyLine.filter((_, idx) => idx > 0 && idx < supplyLine.length - 1 && idx % 2 === 0)) {
      steelParts.push(box(0.26, p[1], 0.26, p[0], p[1] / 2, p[2]));
      steelParts.push(box(1.1, 0.16, 0.42, p[0], p[1] - 0.08, p[2]));
    }
    for (const p of [[rx + 1.6, 1.55, rz], [rx + 4.2, 1.55, rz - 1.4], [bx - 2.0, 1.55, bz + 4.0]]) {
      steelParts.push(box(0.26, 1.55, 0.26, p[0], 0.775, p[2]));
      steelParts.push(box(1.0, 0.16, 0.42, p[0], 1.47, p[2]));
      steelParts.push(box(0.55, 0.22, 0.55, p[0], 0.11, p[2]));
    }

    // 冷却塔及侧向接管
    towerParts.push(box(6.2, 1.15, 4.6, bx + 3.2, 1.45, bz + 0.2));
    towerParts.push(box(5.45, 0.2, 4.2, bx + 3.2, 2.08, bz + 0.2));
    towerParts.push(cylinder(2.05, 2.15, 2.3, bx + 3.2, 3.2, bz + 0.2, 6));
    towerParts.push(torus(1.7, 0.18, bx + 3.2, 4.52, bz + 0.2, 8, 28, 0));
    steelParts.push(cylinder(0.35, 0.35, 0.7, bx + 3.2, 4.85, bz + 0.2, 16));
    for (let i = 0; i < 6; i += 1) {
      const a = (i * Math.PI) / 3;
      steelParts.push(box(2.5, 0.055, 0.35, bx + 3.2, 4.36, bz + 0.2, 0.24, -a, 0));
    }
    tealParts.push(box(4.9, 0.05, 3.65, bx + 3.2, 2.16, bz + 0.2));

    // 几条止回阀/隔离阀手轮
    for (const dz of [-1.2, 1.2]) {
      const px = bx - 2.8;
      redParts.push(cylinder(0.2, 0.2, 0.2, px + 1.9, 1.55, bz + dz * 0.45, 14));
      redParts.push(rod([px + 1.9, 1.55, bz + dz * 0.45], [px + 1.9, 2.2, bz + dz * 0.45], 0.055, 8));
      redParts.push(torus(0.28, 0.045, px + 1.9, 2.24, bz + dz * 0.45, 8, 20, 0));
    }

    return {
      supply: merge(supplyParts), returning: merge(returnParts), rings: merge(ringParts),
      red: merge(redParts), pumps: merge(pumpParts), pumpSteel: merge(steelParts),
      pumpWhite: merge(whiteParts), pumpTeal: merge(tealParts), tower: merge(towerParts),
    };
}

export function CoolingWater() {
  const water = getMaterial('water_pipe');
  const steel = getMaterial('primary_steel');
  const secondary = getMaterial('secondary_steel');
  const red = getMaterial('valve_red');
  const teal = getMaterial('electrical_teal');
  const white = getMaterial('white_steel');
  const concrete = getMaterial('concrete');

  const quality = useFurnaceStore((s) => s.quality);
  const geos = useMemo(() => buildCoolingWaterGeometry(), [quality]);
  useEffect(() => () => {
    Object.values(geos).forEach((geometry) => geometry.dispose());
  }, [geos]);

  return (
    <group name="cooling_water">
      <Pickable id="cool.supply">
        <mesh geometry={geos.supply} material={water} castShadow receiveShadow />
        <mesh geometry={geos.red} material={red} />
      </Pickable>
      <Pickable id="cool.return">
        <mesh geometry={geos.returning} material={water} castShadow receiveShadow />
      </Pickable>
      <Pickable id="cool.rings">
        <mesh geometry={geos.rings} material={water} castShadow />
      </Pickable>
      <Pickable id="cool.pumps">
        <mesh geometry={geos.pumps} material={concrete} receiveShadow castShadow />
        <mesh geometry={geos.pumpSteel} material={secondary} castShadow receiveShadow />
        <mesh geometry={geos.pumpTeal} material={teal} />
        <mesh geometry={geos.pumpWhite} material={white} />
        <mesh geometry={geos.tower} material={steel} castShadow />
      </Pickable>
    </group>
  );
}

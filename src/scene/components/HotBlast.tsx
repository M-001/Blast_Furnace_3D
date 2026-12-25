import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { ThreeEvent } from '@react-three/fiber';
import { HOT_BLAST } from '@/config/equipmentParams';
import { createTubeGeometry } from '@/geometry/portRouter';
import { createHollowRevolutionGeometry } from '@/geometry/hollowRevolution';
import { getMaterial } from '@/materials/pbrMaterials';
import { useFurnaceStore } from '@/store/useFurnaceStore';
import { Pickable } from '../Pickable';
import { registerPickable, unregisterPickable } from '../pickRegistry';
import { box, cylinder, merge, rod, torus, tubeFromPoints } from '../buildGeometry';
import { angleInWindow, getSectionWindow } from '../section';

const DEG = Math.PI / 180;
const TUYERE_COUNT = 32;
const TUYERE_START_DEG = 5.625;
const TUYERE_STEP_DEG = 11.25;

function torusAxisX(radius: number, tube: number, x: number, y: number, z: number): THREE.BufferGeometry {
  const tier = useFurnaceStore.getState().quality;
  const factor = tier === 'high' ? 1 : tier === 'medium' ? 0.72 : 0.48;
  const radialSegments = Math.max(5, Math.round(10 * factor));
  const tubularSegments = Math.max(10, Math.round(32 * factor));
  return new THREE.TorusGeometry(radius, tube, radialSegments, tubularSegments).rotateY(Math.PI / 2).translate(x, y, z);
}

interface TuyereBatch {
  material: string;
  geometry: THREE.BufferGeometry;
}

/** Canonical local frame: +X radial outward, Y up. Rotated into place for all 32 tuyeres. */
function buildTuyereBatches(): TuyereBatch[] {
  const steel: THREE.BufferGeometry[] = [];
  const secondary: THREE.BufferGeometry[] = [];
  const copper: THREE.BufferGeometry[] = [];
  const water: THREE.BufferGeometry[] = [];
  const red: THREE.BufferGeometry[] = [];
  const rubber: THREE.BufferGeometry[] = [];

  // 1. Gooseneck: entry port at (r=10.8, y=17.22), bends down/in to the blowpipe axis y=13.2.
  const gooseneckPts: Array<[number, number, number]> = [
    [10.8, 17.22, 0], [10.8, 16.62, 0], [10.53, 15.82, 0], [10.02, 15.02, 0],
    [9.3, 14.42, 0], [8.48, 14.02, 0], [7.72, 13.48, 0], [7.25, 13.2, 0],
  ];
  steel.push(tubeFromPoints(gooseneckPts, 0.38, 16, 44));
  // 1a. 围管下接管（每套风口的独立落管）、鞍座短管及波纹膨胀节。
  steel.push(cylinder(0.43, 0.50, 0.95, 10.8, 17.38, 0, 20));
  steel.push(cylinder(0.60, 0.60, 0.11, 10.8, 17.02, 0, 24));
  for (let i = 0; i < 3; i += 1) steel.push(torus(0.48, 0.065, 10.8, 17.17 + i * 0.14, 0, 8, 24));
  // 2. Inlet flange to bustle drop; 3. outlet flange.
  steel.push(cylinder(0.58, 0.58, 0.15, 10.8, 17.1, 0, 32));
  steel.push(cylinder(0.55, 0.55, 0.15, 8.42, 14.02, 0, 28, 0, 0, -0.74));
  // 4. Corrugated expansion joint below inlet flange.
  for (let i = 0; i < 3; i += 1) {
    steel.push(torus(0.455, 0.07, 10.8, 16.64 + i * 0.22, 0, 8, 28));
  }
  // 5. Hot-blast valve body and 6. actuator stem/wheel.
  red.push(cylinder(0.52, 0.52, 0.34, 10.27, 15.22, 0, 24, 0, 0, -0.68));
  red.push(box(0.42, 0.74, 0.36, 10.05, 15.82, 0, 0, 0, -0.15));
  red.push(cylinder(0.075, 0.075, 0.62, 9.86, 16.36, 0, 12));
  red.push(torus(0.36, 0.045, 9.86, 16.68, 0, 8, 26));
  // 7/8. Pair of tie rods with spring seats.
  for (const sz of [-0.43, 0.43]) {
    secondary.push(rod([9.2, 15.03, sz], [7.72, 14.1, sz], 0.045, 8));
    secondary.push(cylinder(0.085, 0.085, 0.24, 8.48, 14.53, sz, 10, 0, 0, -0.74));
  }
  // 9. Peephole / observation port; 10. plugged inspection boss.
  secondary.push(rod([8.16, 14.22, 0], [7.64, 15.0, 0], 0.095, 12));
  red.push(cylinder(0.16, 0.16, 0.14, 7.58, 15.08, 0, 14));
  steel.push(cylinder(0.14, 0.14, 0.33, 8.45, 14.47, 0, 12, 0, 0, 0.72));
  // 11. Blowpipe large sleeve; 12. outlet flange.
  steel.push(cylinder(0.44, 0.56, 1.12, 7.42, 13.2, 0, 28, 0, 0, Math.PI / 2));
  steel.push(torusAxisX(0.58, 0.075, 6.96, 13.2, 0));
  // 13. 三层同心递进套装：大套（带炉壳安装大法兰）→ 中套 → 紫铜水冷小套。
  // 大套和中套使用开口锥筒，露出内部紫铜小套及中心送风通道。
  steel.push(cylinder(0.58, 0.93, 1.48, 6.62, 13.2, 0, 32, 0, 0, Math.PI / 2, true));
  steel.push(torusAxisX(0.98, 0.105, 7.36, 13.2, 0));
  for (let i = 0; i < 8; i += 1) {
    const a = (i * Math.PI) / 4;
    secondary.push(cylinder(0.065, 0.065, 0.12, 7.50, 13.2 + Math.sin(a) * 0.83, Math.cos(a) * 0.83, 8, 0, 0, Math.PI / 2));
  }
  secondary.push(cylinder(0.37, 0.56, 1.14, 6.48, 13.2, 0, 28, 0, 0, Math.PI / 2, true));
  // 小套内部螺旋水冷腔芯体（可见于热面端）
  const spiralPts: Array<[number, number, number]> = [];
  for (let i = 0; i <= 28; i += 1) {
    const t = i / 28;
    const a = t * Math.PI * 5.2;
    spiralPts.push([6.16 + t * 0.78, 13.2 + Math.cos(a) * 0.22, Math.sin(a) * 0.22]);
  }
  copper.push(tubeFromPoints(spiralPts, 0.045, 8, 42));
  copper.push(cylinder(0.31, 0.39, 0.94, 6.53, 13.2, 0, 28, 0, 0, Math.PI / 2, true));
  // 14. Hot-face front seal / wear ring.
  copper.push(torusAxisX(0.34, 0.052, 6.055, 13.2, 0));
  // 15. Water cooling jacket ring; 16. inlet/return branches.
  water.push(torusAxisX(0.485, 0.06, 7.12, 13.2, 0));
  water.push(tubeFromPoints([[7.12, 13.68, 0.1], [7.03, 14.6, 0.25], [7.72, 15.22, 0.38]], 0.055, 8, 18));
  water.push(tubeFromPoints([[7.12, 13.68, -0.1], [6.94, 14.55, -0.24], [6.15, 14.93, -0.36]], 0.055, 8, 18));
  water.push(cylinder(0.12, 0.12, 0.2, 7.72, 15.28, 0.38, 10));
  water.push(cylinder(0.12, 0.12, 0.2, 6.15, 14.99, -0.36, 10));

  // 喷煤枪总成：斜插进入直吹管前端；枪管、球阀、供煤金属软管。
  const lanceStart: [number, number, number] = [8.58, 14.58, 0.48];
  const lanceEnd: [number, number, number] = [6.56, 13.25, 0.08];
  const lanceMid = new THREE.Vector3(
    (lanceStart[0] + lanceEnd[0]) / 2,
    (lanceStart[1] + lanceEnd[1]) / 2,
    (lanceStart[2] + lanceEnd[2]) / 2,
  );
  steel.push(rod(lanceStart, lanceEnd, 0.075, 12));
  red.push(cylinder(0.16, 0.16, 0.27, lanceMid.x, lanceMid.y, lanceMid.z, 14));
  red.push(box(0.18, 0.18, 0.25, lanceMid.x, lanceMid.y + 0.12, lanceMid.z));
  rubber.push(tubeFromPoints([
    [8.58, 14.58, 0.48], [8.92, 14.86, 0.7], [8.63, 15.32, 0.96],
    [8.0, 15.42, 1.03], [7.42, 15.01, 0.94], [7.1, 14.58, 0.8],
  ], 0.065, 8, 26));

  return [
    { material: 'primary_steel', geometry: merge(steel) },
    { material: 'secondary_steel', geometry: merge(secondary) },
    { material: 'tuyere_copper', geometry: merge(copper) },
    { material: 'water_pipe', geometry: merge(water) },
    { material: 'valve_red', geometry: merge(red) },
    { material: 'rubber_dark', geometry: merge(rubber) },
  ];
}

function TuyereField() {
  const materialMap = useMemo(() => {
    const map: Record<string, THREE.MeshStandardMaterial> = {};
    for (const key of ['primary_steel', 'secondary_steel', 'tuyere_copper', 'water_pipe', 'valve_red', 'rubber_dark']) {
      map[key] = getMaterial(key);
    }
    return map;
  }, []);
  const quality = useFurnaceStore((s) => s.quality);
  const batches = useMemo(buildTuyereBatches, [quality]);
  useEffect(() => () => batches.forEach((batch) => batch.geometry.dispose()), [batches]);
  const viewMode = useFurnaceStore((s) => s.viewMode);
  const sectionMode = useFurnaceStore((s) => s.sectionMode);
  const section = useFurnaceStore((s) => s.section);
  const explodeRadial = useFurnaceStore((s) => s.explodeRadial);
  const explodeVertical = useFurnaceStore((s) => s.explodeVertical);
  const visibility = useFurnaceStore((s) => s.visibility);
  const selectedId = useFurnaceStore((s) => s.selectedId);
  const hoveredId = useFurnaceStore((s) => s.hoveredId);
  const select = useFurnaceStore((s) => s.select);
  const hover = useFurnaceStore((s) => s.hover);
  const requestFocus = useFurnaceStore((s) => s.requestFocus);
  const rootRef = useRef<THREE.Group>(null);
  const win = getSectionWindow(viewMode, sectionMode, section);
  const er = viewMode === 'exploded' ? explodeRadial : 0;
  const ev = viewMode === 'exploded' ? explodeVertical : 0;
  const tuyereVisible = visibility['tuyere.all'] !== false;

  const instances = useMemo(() => {
    return Array.from({ length: TUYERE_COUNT }, (_, idx) => {
      const angle = TUYERE_START_DEG + idx * TUYERE_STEP_DEG;
      const rad = angle * DEG;
      const hidden = !angleInWindow(angle, win) || win.yMax < 13.15;
      const id = `tuyere.${String(idx + 1).padStart(2, '0')}`;
      const offset: [number, number, number] = [Math.cos(rad) * er * 3.2, -ev * 0.25, Math.sin(rad) * er * 3.2];
      const matrix = hidden
        ? new THREE.Matrix4().makeScale(0, 0, 0)
        : new THREE.Matrix4().compose(
          new THREE.Vector3(...offset),
          new THREE.Quaternion().setFromEuler(new THREE.Euler(0, -rad, 0)),
          new THREE.Vector3(1, 1, 1),
        );
      return { idx, id, rad, hidden, offset, matrix };
    });
  }, [er, ev, win]);

  // One invisible proxy per tuyere carries the same local geometry so camera focus and
  // report selection resolve exact bounds while rendering stays fully instanced.
  useEffect(() => {
    const registered: Array<{ id: string; proxy: THREE.Group; markerMaterial: THREE.MeshBasicMaterial }> = [];
    for (const inst of instances) {
      if (inst.hidden) continue;
      const proxy = new THREE.Group();
      proxy.position.fromArray(inst.offset);
      proxy.rotation.y = -inst.rad;
      const markerMaterial = new THREE.MeshBasicMaterial();
      const marker = new THREE.Mesh(batches[0].geometry, markerMaterial);
      marker.visible = false;
      proxy.add(marker);
      registerPickable(inst.id, proxy);
      registered.push({ id: inst.id, proxy, markerMaterial });
    }
    return () => {
      for (const { id, proxy, markerMaterial } of registered) {
        unregisterPickable(id, proxy);
        markerMaterial.dispose();
      }
    };
  }, [instances, batches]);

  const highlightIdx = (() => {
    const active = hoveredId?.startsWith('tuyere.') && /^tuyere\.\d{2}$/.test(hoveredId)
      ? hoveredId
      : selectedId && /^tuyere\.\d{2}$/.test(selectedId) ? selectedId : null;
    if (!active) return -1;
    return instances.findIndex((item) => item.id === active && !item.hidden);
  })();
  const highlightGeometry = useMemo(() => {
    const merged = merge(batches.map((batch) => batch.geometry.clone()));
    return merged;
  }, [batches]);
  useEffect(() => () => highlightGeometry.dispose(), [highlightGeometry]);

  const idForEvent = (event: ThreeEvent<PointerEvent | MouseEvent>) => {
    const inst = instances[event.instanceId ?? -1];
    return inst && !inst.hidden ? inst : null;
  };

  return (
    <group ref={rootRef} visible={tuyereVisible}>
      {batches.map((batch) => (
        <instancedMesh
          key={batch.material}
          args={[batch.geometry, materialMap[batch.material], TUYERE_COUNT] as [THREE.BufferGeometry, THREE.Material, number]}
          castShadow
          receiveShadow
          frustumCulled={false}
          ref={(mesh) => {
            if (!mesh) return;
            mesh.userData.instanceIds = instances.map((item) => item.id);
            for (let i = 0; i < instances.length; i += 1) mesh.setMatrixAt(i, instances[i].matrix);
            mesh.instanceMatrix.needsUpdate = true;
            mesh.computeBoundingSphere();
          }}
          onPointerDown={(event) => {
            const inst = idForEvent(event);
            if (!inst) return;
            event.stopPropagation();
            select(inst.id);
          }}
          onDoubleClick={(event) => {
            const inst = idForEvent(event as ThreeEvent<MouseEvent>);
            if (!inst) return;
            event.stopPropagation();
            select(inst.id);
            requestFocus(inst.id);
          }}
          onPointerOver={(event) => {
            const inst = idForEvent(event);
            if (!inst) return;
            event.stopPropagation();
            hover(inst.id);
          }}
          onPointerOut={(event) => {
            const inst = idForEvent(event);
            if (!inst) return;
            event.stopPropagation();
            if (useFurnaceStore.getState().hoveredId === inst.id) hover(null);
          }}
        />
      ))}
      {highlightIdx >= 0 && (
        <group position={instances[highlightIdx].offset} rotation={[0, -instances[highlightIdx].rad, 0]}>
          <mesh geometry={highlightGeometry} scale={1.018}>
            <meshBasicMaterial
              color={selectedId === instances[highlightIdx].id ? '#ffd166' : '#a8d8ff'}
              transparent
              opacity={selectedId === instances[highlightIdx].id ? 0.48 : 0.28}
              wireframe
              depthWrite={false}
            />
          </mesh>
        </group>
      )}
    </group>
  );
}

export function HotBlast() {
  const primary = getMaterial('primary_steel');
  const secondary = getMaterial('secondary_steel');
  const pipe = getMaterial('bustle');
  const brick = getMaterial('refractory_brick');
  const red = getMaterial('valve_red');
  const viewMode = useFurnaceStore((s) => s.viewMode);
  const sectionMode = useFurnaceStore((s) => s.sectionMode);
  const section = useFurnaceStore((s) => s.section);
  const quality = useFurnaceStore((s) => s.quality);
  const qualityFactor = quality === 'high' ? 1 : quality === 'medium' ? 0.72 : 0.48;
  const win = getSectionWindow(viewMode, sectionMode, section);

  const geos = useMemo(() => {
    const angle = HOT_BLAST.inletAngle;
    const rad = angle * DEG;
    const dir = new THREE.Vector3(Math.cos(rad), 0, Math.sin(rad));
    const down = new THREE.Vector3(0, -1, 0);
    const y = HOT_BLAST.bustleY;
    const R = HOT_BLAST.bustleRadius;
    const rMain = HOT_BLAST.coldBlastMainRadius;

    // The double-wall ring is rebuilt with the section window in `ringGeos`.
    const ringParts: THREE.BufferGeometry[] = [];
    const supportParts: THREE.BufferGeometry[] = [];
    for (let i = 0; i < HOT_BLAST.bustleSupportCount; i += 1) {
      const a = (i * Math.PI * 2) / HOT_BLAST.bustleSupportCount + 0.16;
      const sx = Math.cos(a);
      const sz = Math.sin(a);
      // Cantilever bracket below the ring, back to the furnace shell.
      const arm = new THREE.BoxGeometry(3.0, 0.22, 0.32);
      arm.rotateY(-a);
      arm.translate(sx * 9.52, y - 1.2, sz * 9.52);
      supportParts.push(arm);
      supportParts.push(rod([sx * 7.99, y - 2.55, sz * 7.99], [sx * 10.95, y - 1.23, sz * 10.95], 0.085, 8));
      supportParts.push(box(0.5, 0.22, 0.45, sx * 11.08, y - 1.83, sz * 11.08));
    }
    const supports = merge(supportParts);

    // Main: vertical riser at r=27, then horizontal 340° run into the bustle.
    const vx = Math.cos(rad) * HOT_BLAST.mainEndRadius;
    const vz = Math.sin(rad) * HOT_BLAST.mainEndRadius;
    const mainParts: THREE.BufferGeometry[] = [];
    mainParts.push(cylinder(rMain, rMain, y - 0.45, vx, (y + 0.45) / 2, vz, 28));
    mainParts.push(cylinder(rMain + 0.28, rMain + 0.28, 0.2, vx, 0.5, vz, 32));
    mainParts.push(cylinder(rMain + 0.24, rMain + 0.24, 0.18, vx, y, vz, 32));
    // Large-radius elbow from vertical riser into horizontal main.
    const elbowPts: Array<[number, number, number]> = [
      [vx, y - 2.9, vz], [vx, y - 1.7, vz], [vx - Math.cos(rad) * 0.35, y - 0.55, vz - Math.sin(rad) * 0.35],
      [vx - Math.cos(rad) * 1.25, y, vz - Math.sin(rad) * 1.25], [vx - Math.cos(rad) * 2.6, y, vz - Math.sin(rad) * 2.6],
    ];
    mainParts.push(tubeFromPoints(elbowPts, rMain, 16, 30));
    const startR = HOT_BLAST.mainEndRadius - 2.65;
    const endR = HOT_BLAST.bustleRadius + 0.7;
    const mainPts: Array<[number, number, number]> = [];
    for (let i = 0; i <= 6; i += 1) {
      const r = startR + (endR - startR) * (i / 6);
      mainPts.push([Math.cos(rad) * r, y, Math.sin(rad) * r]);
    }
    mainParts.push(tubeFromPoints(mainPts, rMain, 18, 48));
    // Hot-blast valve at 3.2 m inboard of the riser.
    const vr = HOT_BLAST.mainEndRadius - HOT_BLAST.valveDistance;
    const valveParts: THREE.BufferGeometry[] = [];
    valveParts.push(cylinder(rMain + 0.38, rMain + 0.38, 0.85, Math.cos(rad) * vr, y, Math.sin(rad) * vr, 28, 0, -rad + Math.PI / 2));
    valveParts.push(box(0.74, 1.2, 0.62, Math.cos(rad) * vr, y + 1.25, Math.sin(rad) * vr));
    valveParts.push(cylinder(0.1, 0.1, 0.55, Math.cos(rad) * vr, y + 0.9, Math.sin(rad) * vr, 12));
    valveParts.push(torus(0.48, 0.055, Math.cos(rad) * vr, y + 1.85, Math.sin(rad) * vr, 8, 28));
    // Small bypass around valve.
    valveParts.push(tubeFromPoints(
      Array.from({ length: 5 }, (_, i) => {
        const r = vr - 0.95 + i * 0.475;
        return [Math.cos(rad) * r, y + 1.62 + (i === 0 || i === 4 ? -0.55 : 0), Math.sin(rad) * r];
      }),
      0.14, 10, 24,
    ));
    // Trestle under horizontal main.
    const tr = 20.4;
    const tx = Math.cos(rad) * tr;
    const tz = Math.sin(rad) * tr;
    const txTan = -Math.sin(rad);
    const tzTan = Math.cos(rad);
    valveParts.push(box(0.36, y - rMain - 0.25, 0.36, tx + txTan * 1.55, (y - rMain - 0.1) / 2 + 0.1, tz + tzTan * 1.55));
    valveParts.push(box(0.36, y - rMain - 0.25, 0.36, tx - txTan * 1.55, (y - rMain - 0.1) / 2 + 0.1, tz - tzTan * 1.55));
    const cross = new THREE.BoxGeometry(0.34, 0.34, 3.55);
    cross.rotateY(-rad - Math.PI / 2); // align local Z along the tangent
    cross.translate(tx, y - rMain - 0.45, tz);
    valveParts.push(cross);
    mainParts.push(...valveParts);
    const main = merge(mainParts);
    // 热风总管耐火内衬：与外钢壳同心，剖面中可见内衬砖环与中心热风孔。
    const liningR = Math.max(0.35, rMain - 0.25);
    const mainLiningParts: THREE.BufferGeometry[] = [
      cylinder(liningR, liningR, y - 0.8, vx, (y + 0.25) / 2, vz, 24, 0, 0, 0, true),
      tubeFromPoints(elbowPts, liningR, 14, 26),
      tubeFromPoints(mainPts, liningR, 16, 40),
    ];
    const mainLining = merge(mainLiningParts);

    // Expansion joint near the bustle inlet with four external tie rods.
    const expansionParts: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 5; i += 1) {
      const r = 11.9 + i * 0.24;
      const g = new THREE.TorusGeometry(
        rMain + 0.13,
        0.075,
        Math.max(5, Math.round(10 * qualityFactor)),
        Math.max(12, Math.round(38 * qualityFactor)),
      );
      g.rotateY(Math.PI / 2);
      g.rotateY(-rad + Math.PI / 2);
      g.translate(Math.cos(rad) * r, y, Math.sin(rad) * r);
      expansionParts.push(g);
    }
    const txUnit = new THREE.Vector3(-Math.sin(rad), 0, Math.cos(rad));
    const tyUnit = new THREE.Vector3(0, 1, 0);
    for (const [du, sgn] of [[1, 1], [1, -1], [-1, 1], [-1, -1]] as Array<[number, number]>) {
      const off = txUnit.clone().multiplyScalar(du * (rMain + 0.32)).add(tyUnit.clone().multiplyScalar(sgn * 0.0));
      const a = new THREE.Vector3(Math.cos(rad) * 11.4, y, Math.sin(rad) * 11.4).add(off);
      const b = new THREE.Vector3(Math.cos(rad) * 13.65, y, Math.sin(rad) * 13.65).add(off);
      expansionParts.push(rod(a, b, 0.055, 8));
    }
    const expansion = merge(expansionParts);

    // Inlet flanges at the four cardinal positions on the bustle for readability.
    const bustleFlanges: THREE.BufferGeometry[] = [];
    for (const a of [0, 90, 180, 270]) {
      const ar = a * DEG;
      const g = torus(R, HOT_BLAST.bustlePipeRadius + 0.07, 0, y, 0, 8, 96);
      void g; // ring itself is continuous; local weld collars below mark the splits
      const collar = new THREE.CylinderGeometry(
        HOT_BLAST.bustlePipeRadius + 0.13,
        HOT_BLAST.bustlePipeRadius + 0.13,
        0.18,
        Math.max(10, Math.round(28 * qualityFactor)),
      );
      collar.rotateX(Math.PI / 2);
      collar.rotateY(-ar + Math.PI / 2);
      collar.translate(Math.cos(ar) * R, y, Math.sin(ar) * R);
      bustleFlanges.push(collar);
    }
    const bustle = merge([...ringParts, ...bustleFlanges]);
    return { bustle, supports, main, mainLining, expansion };
  }, [brick, quality, qualityFactor]);
  useEffect(() => () => {
    Object.values(geos).forEach((geometry) => geometry.dispose());
  }, [geos]);

  // 双层厚壁围管：外钢环 + 内偏心耐火砖环 + 中间环形热风空腔。随半剖/扇区剖切
  // 用真实 phiStart/phiLength 生成扇段，径向端面自动封闭。
  const ringGeos = useMemo(() => {
    const y = HOT_BLAST.bustleY;
    const R = HOT_BLAST.bustleRadius;
    const r = HOT_BLAST.bustlePipeRadius;
    const radialSegments = Math.max(10, Math.round(160 * (win.phiLength / (Math.PI * 2)) * qualityFactor));
    const shellW = 0.2;
    const liningW = 0.2;
    const halfH = r - 0.08;
    const shell = createHollowRevolutionGeometry({
      inner: [{ y: y - halfH, r: R + r - shellW }, { y: y + halfH, r: R + r - shellW }],
      outer: [{ y: y - halfH, r: R + r }, { y: y + halfH, r: R + r }],
      phiStart: win.phiStart,
      phiLength: win.phiLength,
      radialSegments,
      uvScale: 0.06,
    });
    const lining = createHollowRevolutionGeometry({
      inner: [{ y: y - halfH + 0.06, r: R - r }, { y: y + halfH - 0.06, r: R - r }],
      outer: [{ y: y - halfH + 0.06, r: R - r + liningW }, { y: y + halfH - 0.06, r: R - r + liningW }],
      phiStart: win.phiStart,
      phiLength: win.phiLength,
      radialSegments,
      uvScale: 0.06,
    });
    const coverParts: THREE.BufferGeometry[] = [];
    for (const sy of [-1, 1]) {
      const cover = new THREE.RingGeometry(R - r + liningW, R + r - shellW, radialSegments, 1, win.phiStart, win.phiLength);
      cover.rotateX(-Math.PI / 2);
      cover.translate(0, y + sy * halfH, 0);
      coverParts.push(cover);
    }
    const steel = merge([shell, ...coverParts]);
    shell.dispose();
    return { steel, lining };
  }, [win.phiStart, win.phiLength, qualityFactor]);
  useEffect(() => () => {
    ringGeos.steel.dispose();
    ringGeos.lining.dispose();
  }, [ringGeos]);

  return (
    <group name="hot_blast">
      <Pickable id="blast.bustle">
        <mesh geometry={ringGeos.steel} material={pipe} castShadow receiveShadow />
        <mesh geometry={ringGeos.lining} material={brick} castShadow receiveShadow />
        <mesh geometry={geos.bustle} material={pipe} castShadow receiveShadow />
        <mesh geometry={geos.supports} material={secondary} castShadow receiveShadow />
      </Pickable>
      <Pickable id="blast.main">
        <mesh geometry={geos.main} material={pipe} castShadow receiveShadow />
        <mesh geometry={geos.mainLining} material={brick} castShadow receiveShadow />
        <mesh geometry={geos.expansion} material={primary} />
      </Pickable>
      <Pickable id="blast.expansion">
        <mesh geometry={geos.expansion} material={primary} castShadow />
      </Pickable>
      <TuyereField />
    </group>
  );
}

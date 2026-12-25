import { useMemo } from 'react';
import * as THREE from 'three';
import { BELT_CONVEYOR, beltHeightAtX, beltPitchDeg } from '@/config/equipmentParams';
import { getMaterial } from '@/materials/pbrMaterials';
import { useFurnaceStore } from '@/store/useFurnaceStore';
import { Pickable } from '../Pickable';
import { box, cylinder, merge, rod, torus } from '../buildGeometry';

const DEG = Math.PI / 180;

/** 桁架下弦最底点（局部 y=-1.19）在世界坐标 X 处的高度。 */
export function beltTrussBottomAtX(x: number): number {
  const pitch = beltPitchDeg() * DEG;
  return beltHeightAtX(x) - 1.19 / Math.cos(pitch);
}

/** Build the grounded tower supports once, for both the renderer and geometry validation. */
export function buildBeltSupportGeometry(): {
  supportsWorld: THREE.BufferGeometry;
  footings: THREE.BufferGeometry;
} {
  const supportParts: THREE.BufferGeometry[] = [];
  const footingParts: THREE.BufferGeometry[] = [];
  for (const x of BELT_CONVEYOR.supportXs) {
    const topY = beltTrussBottomAtX(x);
    const halfX = 0.72;
    const halfZ = 1.02;
    const h = Math.max(1, topY);
    // Four legs from Y=0 to the underside of the truss (world coordinates, no inverse matrix).
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        supportParts.push(box(0.30, h, 0.30, x + sx * halfX, h / 2, sz * halfZ));
        footingParts.push(box(0.95, 0.42, 0.95, x + sx * halfX, 0.21, sz * halfZ));
      }
    }
    for (const level of [0.35, 0.68]) {
      if (topY * level < 1.4) continue;
      const y = topY * level;
      supportParts.push(box(halfX * 2 + 0.36, 0.18, 0.18, x, y, halfZ));
      supportParts.push(box(halfX * 2 + 0.36, 0.18, 0.18, x, y, -halfZ));
      supportParts.push(box(0.18, 0.18, halfZ * 2 + 0.16, x - halfX, y, 0));
      supportParts.push(box(0.18, 0.18, halfZ * 2 + 0.16, x + halfX, y, 0));
    }
    supportParts.push(rod([x - halfX, 0.25, halfZ], [x + halfX, topY * 0.68, -halfZ], 0.08, 8));
    supportParts.push(rod([x + halfX, 0.25, -halfZ], [x - halfX, topY * 0.68, halfZ], 0.08, 8));
    // Top saddle beams sit just below the truss underside.
    supportParts.push(box(0.48, 0.22, halfZ * 2 + 0.34, x, topY - 0.15, 0));
    supportParts.push(box(halfX * 2 + 0.24, 0.12, 0.22, x, topY - 0.10, 0));
  }
  return { supportsWorld: merge(supportParts), footings: merge(footingParts) };
}

/** Build the pitched conveyor bundle in its local coordinate system (used by render and validation). */
export function buildBeltConveyorGeometry() {
  const dx = BELT_CONVEYOR.headX - BELT_CONVEYOR.tailX;
  const dy = BELT_CONVEYOR.headY - BELT_CONVEYOR.tailY;
  const L = Math.hypot(dx, dy);
  const pitch = beltPitchDeg() * DEG;
  const half = L / 2;

  // 局部输送机坐标系中的输送带、头尾轮、卸料罩。
  const beltParts: THREE.BufferGeometry[] = [
    box(L, 0.14, BELT_CONVEYOR.beltWidth, 0, 0.22, 0),
    box(L * 0.985, 0.055, BELT_CONVEYOR.beltWidth - 0.12, 0, 0.305, 0),
    cylinder(0.62, 0.62, BELT_CONVEYOR.beltWidth + 0.28, -half - 0.05, 0.12, 0, 28, Math.PI / 2),
    cylinder(0.62, 0.62, BELT_CONVEYOR.beltWidth + 0.28, half + 0.05, 0.12, 0, 28, Math.PI / 2),
    box(2.2, 0.08, BELT_CONVEYOR.beltWidth + 0.7, -half + 1.5, 0.48, 0),
  ];
  const rollParts: THREE.BufferGeometry[] = [];
  for (let x = -half + 0.9; x < half - 0.6; x += 2.4) {
    rollParts.push(cylinder(0.085, 0.085, 0.62, x, 0.29, 0, 10, Math.PI / 2));
    rollParts.push(cylinder(0.07, 0.07, 0.58, x, 0.36, 0.55, 10, Math.PI / 2 + 0.56));
    rollParts.push(cylinder(0.07, 0.07, 0.58, x, 0.36, -0.55, 10, Math.PI / 2 - 0.56));
  }
  const idlers = merge(rollParts);
  const walkway = box(L * 0.92, 0.07, 0.55, 0, -0.34, 1.25);
  const railTop = rod([-half + 1.5, 0.76, 1.48], [half - 1.5, 0.76, 1.48], 0.04, 8);
  const railMid = rod([-half + 1.5, 0.25, 1.48], [half - 1.5, 0.25, 1.48], 0.04, 8);
  const railPosts: THREE.BufferGeometry[] = [];
  for (let x = -half + 1.5; x <= half - 1.4; x += 4.2) {
    railPosts.push(cylinder(0.045, 0.045, 1.1, x, 0.21, 1.48, 8));
  }
  const beltMerged = merge([...beltParts, walkway, railTop, railMid, ...railPosts]);

  // 上、下弦与腹杆。
  const zChord = 0.9;
  const chordParts: THREE.BufferGeometry[] = [
    box(L, 0.20, 0.20, 0, 0.55, zChord),
    box(L, 0.20, 0.20, 0, 0.55, -zChord),
    box(L, 0.25, 0.25, 0, -1.07, zChord),
    box(L, 0.25, 0.25, 0, -1.07, -zChord),
  ];
  // 中间纵梁把底面拉齐到局部 y=-1.19，与落柱顶面贴合。
  chordParts.push(box(L, 0.10, 0.30, 0, -1.14, 0.72));
  chordParts.push(box(L, 0.10, 0.30, 0, -1.14, -0.72));
  const panel = 3.4;
  let flip = false;
  for (let x = -half; x < half - 0.1; x += panel) {
    const next = Math.min(half, x + panel);
    for (const z of [zChord, -zChord]) {
      chordParts.push(rod([x, -0.94, z], [next, -0.94, z], 0.07, 8));
      chordParts.push(rod([x, 0.55, z], [x, -0.94, z], 0.07, 8));
      chordParts.push(rod([x, flip ? 0.55 : -0.94, z], [next, flip ? -0.94 : 0.55, z], 0.06, 8));
    }
    chordParts.push(rod([x, 0.5, -zChord], [next, 0.5, zChord], 0.05, 8));
    flip = !flip;
  }
  const trussLocal = merge(chordParts);

  // Grounded lattice towers, built in world coordinates by the shared geometry helper.
  const { supportsWorld, footings } = buildBeltSupportGeometry();

  // 封闭折板通廊罩壳 + 连续采光窗带（局部倾斜坐标系）。
  const galleryParts: THREE.BufferGeometry[] = [
    // 两侧折板
    box(L + 1.4, 0.09, 2.15, 0, 1.83, 1.13, -0.42, 0, 0),
    box(L + 1.4, 0.09, 2.15, 0, 1.83, -1.13, 0.42, 0, 0),
    // 脊部盖板
    box(L + 1.4, 0.10, 0.75, 0, 2.38, 0),
    // 裙板与下沿折边
    box(L + 1.4, 0.06, 0.34, 0, 0.55, 1.94),
    box(L + 1.4, 0.06, 0.34, 0, 0.55, -1.94),
  ];
  for (let x = -half + 0.2; x < half - 2; x += 7.6) {
    // 横向加强肋
    galleryParts.push(torus(2.09, 0.055, x, 0.74, 0, 5, 28, 0)); // 环向标识，主体仍由折板包覆
  }
  const galleryFrame = merge(galleryParts);
  const glassParts: THREE.BufferGeometry[] = [
    box(L * 0.96, 0.52, 0.035, 0, 1.22, 1.93, -0.42, 0, 0),
    box(L * 0.96, 0.52, 0.035, 0, 1.22, -1.93, 0.42, 0, 0),
  ];
  for (let x = -half + 2.5; x < half; x += 5.2) {
    glassParts.push(box(0.10, 0.72, 0.08, x, 1.23, 1.97));
    glassParts.push(box(0.10, 0.72, 0.08, x, 1.23, -1.97));
  }
  const galleryGlass = merge(glassParts);

  // 头部卸料罩与裙板。
  const headLocalX = half;
  const hopperLocal = merge([
    box(3.6, 0.85, 0.10, headLocalX - 2.2, 0.78, 0.93),
    box(3.6, 0.85, 0.10, headLocalX - 2.2, 0.78, -0.93),
    box(3.6, 0.10, 2.05, headLocalX - 2.2, 1.21, 0),
    box(1.15, 1.02, 2.36, headLocalX + 0.95, 1.21, 0),
    box(1.5, 0.16, 2.36, headLocalX + 0.55, 1.82, 0),
    box(1.2, 0.5, 2.0, headLocalX + 1.65, 0.98, 0),
    box(1.0, 0.42, 1.7, headLocalX + 2.8, 0.45, 0),
  ]);

  // 驱动站与尾部转运站。
  const driveParts: THREE.BufferGeometry[] = [
    box(3.7, 0.16, 1.25, headLocalX - 2.5, -0.55, 2.25),
    box(1.5, 1.05, 1.0, headLocalX - 1.9, 0.02, 2.25),
    cylinder(0.45, 0.45, 1.2, headLocalX - 2.65, 0.18, 2.25, 24, 0, 0, Math.PI / 2),
    cylinder(0.35, 0.35, 0.72, headLocalX - 1.55, 0.25, 2.25, 24),
    rod([headLocalX - 2.0, 0.22, 2.25], [headLocalX + 0.1, 0.12, 0.72], 0.11, 10),
  ];
  const driveLocal = merge(driveParts);
  const tailStation = merge([
    box(7.5, 18.5, 8.0, -142.5, 9.25, 0),
    box(8.4, 0.55, 8.9, -142.5, 18.75, 0),
    box(7.8, 0.25, 8.3, -142.5, 19.2, 0),
    box(4.0, 3.4, 4.3, -138.9, 16.0, 0),
  ]);

  return {
    L, pitch, beltMerged, idlers, trussLocal, supportsWorld, footings,
    galleryFrame, galleryGlass, hopperLocal, driveLocal, tailStation,
  };
}

export function BeltConveyor() {
  const rubber = getMaterial('belt_rubber');
  const beltSurface = getMaterial('belt_surface');
  const bracket = getMaterial('belt_bracket');
  const trussMat = getMaterial('truss');
  const primary = getMaterial('primary_steel');
  const teal = getMaterial('electrical_teal');
  const glass = getMaterial('glass');
  const concrete = getMaterial('concrete');
  const galleryVisible = useFurnaceStore((s) => s.beltGalleryVisible);

  const geometry = useMemo(() => buildBeltConveyorGeometry(), []);

  const midX = (BELT_CONVEYOR.headX + BELT_CONVEYOR.tailX) / 2;
  const midY = (BELT_CONVEYOR.headY + BELT_CONVEYOR.tailY) / 2;

  return (
    <group name="belt_conveyor">
      <Pickable id="belt.truss">
        <mesh geometry={geometry.supportsWorld} material={primary} castShadow receiveShadow />
        <mesh geometry={geometry.footings} material={concrete} receiveShadow castShadow />
        <mesh geometry={geometry.tailStation} material={beltSurface} castShadow receiveShadow />
        <group position={[midX, midY, 0]} rotation={[0, 0, geometry.pitch]}>
          <mesh geometry={geometry.trussLocal} material={trussMat} castShadow receiveShadow />
        </group>
      </Pickable>
      {/* 桁架属于局部倾斜坐标系 */}
      <group position={[midX, midY, 0]} rotation={[0, 0, geometry.pitch]}>
        <Pickable id="belt.conveyor">
          <mesh geometry={geometry.beltMerged} material={rubber} castShadow receiveShadow />
          <mesh geometry={geometry.idlers} material={bracket} castShadow />
        </Pickable>
        <Pickable id="belt.hopper">
          <mesh geometry={geometry.hopperLocal} material={beltSurface} castShadow receiveShadow />
        </Pickable>
        <Pickable id="belt.drive">
          <mesh geometry={geometry.driveLocal} material={teal} castShadow receiveShadow />
        </Pickable>
        <Pickable id="belt.gallery" hidden={!galleryVisible}>
          <mesh geometry={geometry.galleryFrame} material={beltSurface} castShadow receiveShadow />
          <mesh geometry={geometry.galleryGlass} material={glass} />
        </Pickable>
      </group>
    </group>
  );
}

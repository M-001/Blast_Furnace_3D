import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import {
  BOTTOM_LAYERS,
  ELEVATION,
  FURNACE_OPENINGS,
  FURNACE_SEGMENTS,
  type LayerKey,
  type SegmentKey,
} from '@/config/furnaceParams';
import { getWallLayerProfiles } from '@/geometry/furnaceProfile';
import { createHollowRevolutionGeometry, createOpeningAwareGeometry, createSolidSectorGeometry } from '@/geometry/hollowRevolution';
import { buildStaveRows, createStaveBodyGeometry, type StaveRow } from '@/geometry/staveGenerator';
import { getMaterial } from '@/materials/pbrMaterials';
import { useFurnaceStore } from '@/store/useFurnaceStore';
import { merge, cylinder } from '../buildGeometry';
import { Pickable, useFocusAlias } from '../Pickable';
import { orbitDragState, registerPickable, unregisterPickable } from '../pickRegistry';
import { angleInWindow, clipProfile, getSectionWindow } from '../section';
import { SectionCaps } from './SectionCaps';
import { FurnaceBurden } from './FurnaceBurden';
import type { ThreeEvent } from '@react-three/fiber';

const DEG = Math.PI / 180;
const SEGMENT_EXPLODE_Y: Record<SegmentKey, number> = {
  hearth: 1.2,
  bosh: 6.0,
  belly: 11.5,
  shaft: 17.5,
  throat: 24.0,
};

/** Move every vertex radially outward by `radial` metres and shift it in Y. */
function explodeGeometry(geometry: THREE.BufferGeometry, radial: number, dy: number): THREE.BufferGeometry {
  if (Math.abs(radial) < 1e-4 && Math.abs(dy) < 1e-4) return geometry;
  const position = geometry.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < position.count; i += 1) {
    const x = position.getX(i);
    const y = position.getY(i);
    const z = position.getZ(i);
    const r = Math.hypot(x, z);
    if (r > 1e-5) {
      const next = (r + radial) / r;
      position.setX(i, x * next);
      position.setZ(i, z * next);
    }
    position.setY(i, y + dy);
  }
  position.needsUpdate = true;
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

function layerOrdinal(segment: SegmentKey, layer: LayerKey): number {
  return Math.max(0, getWallLayerProfiles(segment).layers.findIndex((item) => item.layer === layer));
}

function materialKey(segment: SegmentKey, layer: LayerKey): string {
  if (layer === 'cooling_stave') return segment === 'hearth' ? 'iron_stave' : 'copper_stave';
  return layer;
}

/** A single wall layer, rebuilt when the active section window changes so cut faces stay solid. */
function WallLayer({ segment, layer, phiStart, phiLength, yMin, yMax, fullCircle, explodeRadial, explodeVertical }: {
  segment: SegmentKey;
  layer: LayerKey;
  phiStart: number;
  phiLength: number;
  yMin: number;
  yMax: number;
  fullCircle: boolean;
  explodeRadial: number;
  explodeVertical: number;
}) {
  const quality = useFurnaceStore((s) => s.quality);
  const pieces = useMemo(() => {
    const profile = getWallLayerProfiles(segment).layers.find((item) => item.layer === layer);
    if (!profile) return [] as Array<{ geometry: THREE.BufferGeometry; position: [number, number, number] }>;
    const inner = clipProfile(profile.inner, yMin, yMax);
    const outer = clipProfile(profile.outer, yMin, yMax);
    if (!inner || !outer) return [];
    const dy = explodeVertical * SEGMENT_EXPLODE_Y[segment];
    const radial = explodeRadial * (layerOrdinal(segment, layer) + 1.4) * 4.2;
    const baseSegments = quality === 'high' ? 128 : quality === 'medium' ? 72 : 40;
    const buildPiece = (ps: number, pl: number) => {
      const radialSegments = Math.max(10, Math.round(baseSegments * (pl / (Math.PI * 2))));
      if (segment === 'hearth') {
        const openings = FURNACE_OPENINGS.filter((op) => op.y >= yMin - op.radius && op.y <= yMax + op.radius);
        try {
          return createOpeningAwareGeometry({
            inner,
            outer,
            openings,
            phiStart: ps,
            phiLength: pl,
            radialSegments: baseSegments,
            uvScale: 0.045,
          });
        } catch {
          // Opening window excluded by section; fall back to a plain closed sector below.
        }
      }
      return createHollowRevolutionGeometry({
        inner,
        outer,
        phiStart: ps,
        phiLength: pl,
        radialSegments,
        uvScale: 0.045,
      });
    };
    const built: Array<{ geometry: THREE.BufferGeometry; position: [number, number, number] }> = [];
    // 爆炸模式将完整闭合壁层按 90° 叠瓦分成四瓣，沿各瓣角平分线向外平移。
    if (radial > 1e-4 && fullCircle && phiLength >= Math.PI * 2 - 1e-5) {
      for (let q = 0; q < 4; q += 1) {
        const ps = phiStart + (q * Math.PI) / 2;
        const centre = ps + Math.PI / 4;
        built.push({
          geometry: buildPiece(ps, Math.PI / 2),
          position: [Math.cos(centre) * radial, dy, Math.sin(centre) * radial],
        });
      }
    } else {
      const centre = phiStart + phiLength / 2;
      built.push({
        geometry: buildPiece(phiStart, phiLength),
        position: [Math.cos(centre) * radial, dy, Math.sin(centre) * radial],
      });
    }
    return built;
  }, [segment, layer, phiStart, phiLength, yMin, yMax, fullCircle, explodeRadial, explodeVertical, quality]);

  useEffect(() => () => {
    for (const piece of pieces) piece.geometry.dispose();
  }, [pieces]);

  const matKey = materialKey(segment, layer);
  const material = getMaterial(matKey);
  const viewMode = useFurnaceStore((s) => s.viewMode);
  const order = viewMode === 'layers' ? 10 + layerOrdinal(segment, layer) : 0;

  if (pieces.length === 0) return null;
  const id = `layer.${segment}.${layer}`;
  return (
    <Pickable id={id}>
      {pieces.map((piece, index) => (
        <mesh
          key={index}
          geometry={piece.geometry}
          material={material}
          position={piece.position}
          renderOrder={order}
          castShadow
          receiveShadow
        />
      ))}
    </Pickable>
  );
}

export const THROAT_ARMOR = {
  count: 40,
  innerRadius: 4.46,
  outerRadius: 4.55,
  yBottom: 37.46,
  yTop: 39.52,
  gapAngle: 0.015,
} as const;

function positiveMod(value: number, modulus: number): number {
  return ((value % modulus) + modulus) % modulus;
}

/** Intersect one physical armor sector with the visible angular stack. */
function clippedArmorRanges(a0: number, a1: number, win: ReturnType<typeof getSectionWindow>): Array<[number, number]> {
  const span = a1 - a0;
  if (win.fullCircle) return [[positiveMod(a0, Math.PI * 2), span]];
  const relative = positiveMod(a0 - win.phiStart, Math.PI * 2);
  const ranges: Array<[number, number]> = [];
  for (const shift of [-Math.PI * 2, 0, Math.PI * 2]) {
    const s = Math.max(0, relative + shift);
    const e = Math.min(win.phiLength, relative + shift + span);
    if (e - s > 1e-4) ranges.push([win.phiStart + s, e - s]);
  }
  return ranges;
}

/** Build one exploded petal / section piece of the 40-bar cast-steel throat armor. */
export function buildThroatArmor(win: ReturnType<typeof getSectionWindow>, quality: 'high' | 'medium' | 'low'): THREE.BufferGeometry | null {
  const yb = Math.max(THROAT_ARMOR.yBottom, win.yMin);
  const yt = Math.min(THROAT_ARMOR.yTop, win.yMax);
  if (yt - yb < 0.06) return null;
  const parts: THREE.BufferGeometry[] = [];
  const { count, innerRadius, outerRadius, gapAngle } = THROAT_ARMOR;
  const sector = (Math.PI * 2) / count;
  const radialSegments = quality === 'high' ? 3 : quality === 'medium' ? 2 : 1;
  const fullHeight = yb <= THROAT_ARMOR.yBottom + 1e-4 && yt >= THROAT_ARMOR.yTop - 1e-4;
  for (let i = 0; i < count; i += 1) {
    const a0 = i * sector + gapAngle / 2;
    const a1 = (i + 1) * sector - gapAngle / 2;
    const plateSpan = a1 - a0;
    const ranges = clippedArmorRanges(a0, a1, win);
    let visibleSpan = 0;
    for (const [start, length] of ranges) {
      visibleSpan += length;
      parts.push(createHollowRevolutionGeometry({
        inner: [{ y: yb, r: innerRadius }, { y: yt, r: innerRadius }],
        outer: [{ y: yb, r: outerRadius }, { y: yt, r: outerRadius }],
        phiStart: start,
        phiLength: length,
        radialSegments: Math.max(1, radialSegments),
        uvScale: 0.4,
      }));
    }
    if (!fullHeight || visibleSpan < plateSpan - 2e-3) continue;
    const centre = (a0 + a1) / 2;
    const tangent = innerRadius * plateSpan;

    // Three raised wear ribs near the furnace side, kept inside the 4.39..4.49m radial band.
    const ribLevels = quality === 'low' ? [37.93, 38.7] : [37.86, 38.5, 39.08];
    for (const y of ribLevels) {
      const rib = new THREE.BoxGeometry(0.10, 0.17, tangent * 0.62);
      rib.translate(4.435, y, 0);
      rib.rotateY(-centre);
      parts.push(rib);
    }
    // Upper hanging flange plus two downward hook teeth.
    const flange = new THREE.BoxGeometry(0.24, 0.13, tangent * 0.78);
    flange.translate(4.37, 39.43, 0);
    flange.rotateY(-centre);
    parts.push(flange);
    for (const side of [-0.17, 0.17]) {
      const hook = new THREE.BoxGeometry(0.13, 0.24, 0.075);
      hook.translate(4.31, 39.29, side);
      hook.rotateY(-centre);
      parts.push(hook);
    }
  }
  if (parts.length === 0) return null;
  const merged = merge(parts);
  for (const part of parts) part.dispose();
  return merged;
}

function ThroatArmor() {
  const viewMode = useFurnaceStore((s) => s.viewMode);
  const sectionMode = useFurnaceStore((s) => s.sectionMode);
  const section = useFurnaceStore((s) => s.section);
  const explodeRadial = useFurnaceStore((s) => s.explodeRadial);
  const explodeVertical = useFurnaceStore((s) => s.explodeVertical);
  const quality = useFurnaceStore((s) => s.quality);
  const exploded = viewMode === 'exploded';
  const er = exploded ? explodeRadial : 0;
  const ev = exploded ? explodeVertical : 0;
  const win = getSectionWindow(viewMode, sectionMode, section);
  const pieces = useMemo(() => {
    const built: Array<{ geometry: THREE.BufferGeometry; position: [number, number, number] }> = [];
    const radial = er * (layerOrdinal('throat', 'refractory_brick') + 1.4) * 4.2;
    const dy = ev * SEGMENT_EXPLODE_Y.throat;
    if (radial > 1e-4 && win.fullCircle && win.phiLength >= Math.PI * 2 - 1e-5) {
      for (let q = 0; q < 4; q += 1) {
        const ps = win.phiStart + (q * Math.PI) / 2;
        const petalWin = { ...win, fullCircle: false, phiStart: ps, phiLength: Math.PI / 2 };
        const geometry = buildThroatArmor(petalWin, quality);
        if (!geometry) continue;
        const centre = ps + Math.PI / 4;
        built.push({ geometry, position: [Math.cos(centre) * radial, dy, Math.sin(centre) * radial] });
      }
    } else {
      const geometry = buildThroatArmor(win, quality);
      if (geometry) {
        const centre = win.phiStart + win.phiLength / 2;
        built.push({ geometry, position: [Math.cos(centre) * radial, dy, Math.sin(centre) * radial] });
      }
    }
    return built;
  }, [er, ev, win, quality]);
  useEffect(() => () => {
    for (const piece of pieces) piece.geometry.dispose();
  }, [pieces]);
  if (pieces.length === 0) return null;
  return (
    <Pickable id="furnace.throat">
      {pieces.map((piece, index) => (
        <mesh
          key={index}
          geometry={piece.geometry}
          material={getMaterial('tuyere_steel')}
          position={piece.position}
          castShadow
          receiveShadow
        />
      ))}
    </Pickable>
  );
}

function StaveField({ rows, geoByRow }: { rows: StaveRow[]; geoByRow: Map<StaveRow, THREE.BufferGeometry> }) {
  const ref = useRef<THREE.Group>(null);
  useFocusAlias('furnace.cooling', ref);
  const viewMode = useFurnaceStore((s) => s.viewMode);
  const sectionMode = useFurnaceStore((s) => s.sectionMode);
  const section = useFurnaceStore((s) => s.section);
  const layerVisible = useFurnaceStore((s) => s.layerVisible);
  const visibility = useFurnaceStore((s) => s.visibility);
  const selectedId = useFurnaceStore((s) => s.selectedId);
  const hoveredId = useFurnaceStore((s) => s.hoveredId);
  const select = useFurnaceStore((s) => s.select);
  const hover = useFurnaceStore((s) => s.hover);
  const requestFocus = useFurnaceStore((s) => s.requestFocus);
  const explodeRadial = useFurnaceStore((s) => s.explodeRadial);
  const explodeVertical = useFurnaceStore((s) => s.explodeVertical);
  const exploded = viewMode === 'exploded';
  const er = exploded ? explodeRadial : 0;
  const ev = exploded ? explodeVertical : 0;
  const win = getSectionWindow(viewMode, sectionMode, section);
  const copper = getMaterial('copper_stave');
  const iron = getMaterial('iron_stave');
  const coolingVisible = visibility['furnace.cooling'] !== false && layerVisible.cooling_stave !== false;

  type StaveInstance = {
    id: string;
    row: StaveRow;
    theta: number;
    position: [number, number, number];
    matrix: THREE.Matrix4;
  };

  // Batch all visible staves per canonical row geometry. 516 staves become at most
  // 24 InstancedMesh draw calls while every instance keeps its own semantic id.
  const rowsWithInstances = useMemo(() => {
    const built: Array<{ row: StaveRow; geometry: THREE.BufferGeometry; material: THREE.Material; items: StaveInstance[] }> = [];
    for (const row of rows) {
      if (row.yBottom >= win.yMax || !coolingVisible) continue;
      const geometry = geoByRow.get(row)!;
      const material = row.material === 'copper' ? copper : iron;
      const coolingIndex = layerOrdinal(row.segment, 'cooling_stave');
      const wedgeDistance = er * (coolingIndex + 2.1) * 4.0;
      const dy = ev * SEGMENT_EXPLODE_Y[row.segment];
      const items: StaveInstance[] = [];
      for (const slot of row.slots) {
        if (slot.hiddenByOpening) continue;
        if (!angleInWindow(slot.angle, win)) continue;
        const theta = slot.angle * DEG;
        const normalised = ((slot.angle % 360) + 360) % 360;
        const wedgeCentre = win.fullCircle
          ? (Math.floor(normalised / 90) * Math.PI) / 2 + Math.PI / 4
          : win.phiStart + win.phiLength / 2;
        const position: [number, number, number] = [
          Math.cos(wedgeCentre) * wedgeDistance,
          dy,
          Math.sin(wedgeCentre) * wedgeDistance,
        ];
        const matrix = new THREE.Matrix4().makeRotationY(-theta);
        matrix.setPosition(position[0], position[1], position[2]);
        items.push({ id: `stave.${slot.id}`, row, theta, position, matrix });
      }
      if (items.length > 0) built.push({ row, geometry, material, items });
    }
    return built;
  }, [rows, geoByRow, copper, iron, coolingVisible, er, ev, win]);

  // Lightweight focus proxies for each instance let camera framing resolve a single
  // stave's world bounds even though the rendered geometry is instanced.
  useEffect(() => {
    const proxies: Array<{ id: string; proxy: THREE.Group }> = [];
    for (const entry of rowsWithInstances) {
      for (const item of entry.items) {
        const proxy = new THREE.Group();
        proxy.position.fromArray(item.position);
        proxy.rotation.y = -item.theta;
        proxy.updateMatrix();
        proxy.matrixAutoUpdate = true;
        const marker = new THREE.Mesh(entry.geometry, new THREE.MeshBasicMaterial());
        marker.visible = false;
        proxy.add(marker);
        registerPickable(item.id, proxy);
        proxies.push({ id: item.id, proxy });
      }
    }
    return () => {
      for (const { id, proxy } of proxies) unregisterPickable(id, proxy);
    };
  }, [rowsWithInstances]);

  const handlePick = (event: ThreeEvent<PointerEvent>, id: string) => {
    event.stopPropagation();
    select(id);
  };
  const handleHover = (event: ThreeEvent<PointerEvent>, id: string) => {
    if (orbitDragState.dragging) return;
    event.stopPropagation();
    hover(id);
  };
  const handleOut = (event: ThreeEvent<PointerEvent>, id: string) => {
    if (orbitDragState.dragging) return;
    event.stopPropagation();
    if (useFurnaceStore.getState().hoveredId === id) hover(null);
  };
  const handleDouble = (event: ThreeEvent<MouseEvent>, id: string) => {
    event.stopPropagation();
    select(id);
    requestFocus(id);
  };

  const activeStaveId = (hoveredId?.startsWith('stave.') ? hoveredId : selectedId?.startsWith('stave.') ? selectedId : null);
  let highlight: StaveInstance | null = null;
  if (activeStaveId) {
    for (const entry of rowsWithInstances) {
      const hit = entry.items.find((item) => item.id === activeStaveId);
      if (hit) { highlight = hit; break; }
    }
  }

  return (
    <group ref={ref}>
      {rowsWithInstances.map(({ row, geometry, material, items }) => (
        <instancedMesh
          key={row.key}
          args={[geometry, material, items.length] as [THREE.BufferGeometry, THREE.Material, number]}
          castShadow
          receiveShadow
          frustumCulled={false}
          ref={(mesh) => {
            if (!mesh) return;
            mesh.userData.instanceIds = items.map((item) => item.id);
            for (let index = 0; index < items.length; index += 1) mesh.setMatrixAt(index, items[index].matrix);
            mesh.instanceMatrix.needsUpdate = true;
            mesh.computeBoundingSphere();
          }}
          onPointerDown={(event) => {
            const item = items[event.instanceId ?? -1];
            if (item) handlePick(event as ThreeEvent<PointerEvent>, item.id);
          }}
          onDoubleClick={(event) => {
            const item = items[event.instanceId ?? -1];
            if (item) handleDouble(event as ThreeEvent<MouseEvent>, item.id);
          }}
          onPointerOver={(event) => {
            const item = items[event.instanceId ?? -1];
            if (item) handleHover(event as ThreeEvent<PointerEvent>, item.id);
          }}
          onPointerOut={(event) => {
            const item = items[event.instanceId ?? -1];
            if (item) handleOut(event as ThreeEvent<PointerEvent>, item.id);
          }}
        />
      ))}
      {highlight && (
        <group position={highlight.position} rotation={[0, -highlight.theta, 0]}>
          <mesh geometry={geoByRow.get(highlight.row)!} scale={1.012}>
            <meshBasicMaterial
              color={selectedId === highlight.id ? '#ffd166' : '#a8d8ff'}
              transparent
              opacity={selectedId === highlight.id ? 0.42 : 0.25}
              wireframe
              depthWrite={false}
            />
          </mesh>
        </group>
      )}
    </group>
  );
}

function BottomAssembly({ win }: { win: ReturnType<typeof getSectionWindow> }) {
  const ref = useRef<THREE.Group>(null);
  useFocusAlias('furnace.bottom', ref);
  const layerVisible = useFurnaceStore((s) => s.layerVisible);
  const viewMode = useFurnaceStore((s) => s.viewMode);
  const explodeRadial = useFurnaceStore((s) => s.explodeRadial);
  const explodeVertical = useFurnaceStore((s) => s.explodeVertical);
  const quality = useFurnaceStore((s) => s.quality);
  const deadIronRef = useRef<THREE.Group>(null);
  useFocusAlias('furnace.deadIron', deadIronRef);
  const hotIronMaterial = getMaterial('hot_metal');
  const exploded = viewMode === 'exploded';
  const er = exploded ? explodeRadial : 0;
  const ev = exploded ? explodeVertical : 0;

  const layers = useMemo(() => {
    const built: Array<{ id: string; geometry: THREE.BufferGeometry; matKey: string; layer: string; hidden: boolean }> = [];
    const radialSegs = Math.max(10, Math.round((quality === 'high' ? 96 : quality === 'medium' ? 64 : 36) * (win.phiLength / (Math.PI * 2))));
    BOTTOM_LAYERS.forEach((layer, index) => {
      const y0 = Math.max(layer.yBottom, win.yMin);
      const y1 = Math.min(layer.yTop, win.yMax);
      const hidden = y1 - y0 < 0.02;
      if (hidden) return;
      let geometry = createSolidSectorGeometry({
        radius: layer.radius,
        yBottom: y0,
        yTop: y1,
        phiStart: win.phiStart,
        phiLength: win.phiLength,
        radialSegments: radialSegs,
      });
      // 为炉底底板补齐 +4.6m→+8.5m 连续外包焊接钢壳筒裙与 24 道地脚锚固筋板，使炉底与炉缸钢壳严丝合缝过渡，告别裸砖外露。
      if (layer.id === 'bottom_plate') {
        const jacketParts: THREE.BufferGeometry[] = [geometry];
        const jy0 = Math.max(4.595, win.yMin);
        const jy1 = Math.min(8.51, win.yMax);
        if (jy1 - jy0 > 0.04) {
          const rInAt = (y: number) => 8.188 + ((8.03 - 8.188) * (y - 4.6)) / (8.5 - 4.6);
          const rOutAt = (y: number) => 8.275 + ((8.11 - 8.275) * (y - 4.6)) / (8.5 - 4.6);
          jacketParts.push(
            createHollowRevolutionGeometry({
              inner: [{ y: jy0, r: rInAt(jy0) }, { y: jy1, r: rInAt(jy1) }],
              outer: [{ y: jy0, r: rOutAt(jy0) }, { y: jy1, r: rOutAt(jy1) }],
              phiStart: win.phiStart,
              phiLength: win.phiLength,
              radialSegments: radialSegs,
              uvScale: 0.045,
            }),
          );
        }
        // 环形地脚锚固加劲肋板与压紧螺母块（R=8.24..8.54m, Y=4.58..5.18m）
        if (win.yMax > 5.2 && quality !== 'low') {
          for (let k = 0; k < 24; k += 1) {
            const deg = k * 15 + 7.5;
            if (!angleInWindow(deg, win)) continue;
            const rad = deg * DEG;
            const gusset = new THREE.BoxGeometry(0.30, 0.56, 0.065);
            gusset.rotateY(-rad);
            gusset.translate(Math.cos(rad) * 8.39, 4.88, Math.sin(rad) * 8.39);
            jacketParts.push(gusset);
            const bolt = cylinder(0.055, 0.055, 0.24, Math.cos(rad) * 8.44, 4.68, Math.sin(rad) * 8.44, 6);
            jacketParts.push(bolt);
          }
        }
        if (jacketParts.length > 1) {
          geometry = merge(jacketParts);
          jacketParts.forEach((p) => p.dispose());
        }
      }
      // 炉底四层沿同一竖轴呈阶梯状拉开；不再向外径放大。
      geometry.translate(0, -ev * (1.8 + index * 1.15), 0);
      void er;
      const matKey = layer.material === 'refractory' ? 'refractory_brick' : layer.material === 'carbon' ? 'carbon_brick' : layer.material === 'ceramic' ? 'ceramic_cup' : 'steel_shell';
      built.push({ id: layer.id, geometry, matKey, layer: layer.layer, hidden: !layerVisible[layer.layer] });
    });
    return built;
  }, [win.yMin, win.yMax, win.phiStart, win.phiLength, er, ev, layerVisible, quality]);

  useEffect(() => () => {
    for (const item of layers) item.geometry.dispose();
  }, [layers]);

  return (
    <group>
      <group ref={ref}>
        {layers.map((item) => {
          return (
            <Pickable key={item.id} id={`bottom.${item.id}`} hidden={item.hidden}>
              <mesh geometry={item.geometry} material={getMaterial(item.matKey)} castShadow receiveShadow />
            </Pickable>
          );
        })}
      </group>
      <group ref={deadIronRef}>
        <Pickable id="furnace.deadIron">
          <mesh position={[0, (ELEVATION.bottomTop + ELEVATION.tapHole) / 2, 0]} material={hotIronMaterial} castShadow={false}>
            <cylinderGeometry args={[6.18, 6.18, ELEVATION.tapHole - ELEVATION.bottomTop - 0.03, 64]} />
          </mesh>
        </Pickable>
      </group>
    </group>
  );
}

export function FurnaceBody() {
  const viewMode = useFurnaceStore((s) => s.viewMode);
  const sectionMode = useFurnaceStore((s) => s.sectionMode);
  const section = useFurnaceStore((s) => s.section);
  const explodeRadial = useFurnaceStore((s) => s.explodeRadial);
  const explodeVertical = useFurnaceStore((s) => s.explodeVertical);
  const exploded = viewMode === 'exploded';
  const er = exploded ? explodeRadial : 0;
  const ev = exploded ? explodeVertical : 0;
  const win = getSectionWindow(viewMode, sectionMode, section);
  const wallRef = useRef<THREE.Group>(null);
  useFocusAlias('wall.all', wallRef);
  const rows = useMemo(() => buildStaveRows(), []);
  const geoByRow = useMemo(() => {
    const map = new Map<StaveRow, THREE.BufferGeometry>();
    for (const row of rows) {
      const body = createStaveBodyGeometry(row);
      const height = row.yTop - row.yBottom;
      const outerR = row.innerRadiusBottom + row.thickness + 0.055;
      const halfArc = outerR * (row.bodySpan * DEG) / 2 - 0.06;
      // Water inlet/outlet nipples on the back of each stave.
      const pipeA = cylinder(0.034, 0.034, height * 0.64, outerR, (row.yBottom + row.yTop) / 2, halfArc * 0.55, 8);
      const pipeB = cylinder(0.034, 0.034, height * 0.64, outerR, (row.yBottom + row.yTop) / 2, -halfArc * 0.55, 8);
      const elbowTop = cylinder(0.038, 0.038, 0.2, outerR - 0.06, row.yTop - 0.3, halfArc * 0.55, 8, 0, 0, Math.PI / 2);
      const elbowBottom = cylinder(0.038, 0.038, 0.2, outerR - 0.06, row.yBottom + 0.3, -halfArc * 0.55, 8, 0, 0, Math.PI / 2);
      const combined = merge([body, pipeA, pipeB, elbowTop, elbowBottom]);
      body.dispose();
      pipeA.dispose(); pipeB.dispose(); elbowTop.dispose(); elbowBottom.dispose();
      map.set(row, combined);
    }
    return map;
  }, [rows]);

  return (
    <group name="furnace_body">
      <group ref={wallRef}>
        {FURNACE_SEGMENTS.map((segment) => {
          if (segment.yBottom >= win.yMax) return null;
          const content = getWallLayerProfiles(segment.key).layers
            .filter((profile) => profile.layer !== 'cooling_stave')
            .map((profile) => (
              <WallLayer
                key={profile.layer}
                segment={segment.key}
                layer={profile.layer}
                phiStart={win.phiStart}
                phiLength={win.phiLength}
                yMin={win.yMin}
                yMax={win.yMax}
                fullCircle={win.fullCircle}
                explodeRadial={er}
                explodeVertical={ev}
              />
            ));
          return <group key={segment.key}>{content}</group>;
        })}
      </group>
      <ThroatArmor />
      <StaveField rows={rows} geoByRow={geoByRow} />
      <BottomAssembly win={win} />
      <FurnaceBurden />
      <SectionCaps />
      <CoolingPipeHints />
    </group>
  );
}

/** Jacket cooling headers between stave rows: part of furnace.cooling. */
function CoolingPipeHints() {
  const ref = useRef<THREE.Group>(null);
  useFocusAlias('furnace.cooling', ref);
  const viewMode = useFurnaceStore((s) => s.viewMode);
  const sectionMode = useFurnaceStore((s) => s.sectionMode);
  const section = useFurnaceStore((s) => s.section);
  const explodeRadial = useFurnaceStore((s) => s.explodeRadial);
  const er = viewMode === 'exploded' ? explodeRadial : 0;
  const layerVisible = useFurnaceStore((s) => s.layerVisible);
  const geometry = useMemo(() => {
    const parts: THREE.BufferGeometry[] = [];
    const bands: Array<[number, number]> = [[13.62, 8.28], [17.12, 7.42], [19.53, 7.52], [37.3, 5.12]];
    for (const [y, r] of bands) {
      parts.push(new THREE.TorusGeometry(r + 0.06, 0.065, 8, 96).rotateX(Math.PI / 2).translate(0, y, 0));
    }
    return merge(parts);
  }, []);
  useEffect(() => () => geometry.dispose(), [geometry]);
  if (!layerVisible.cooling_stave) return null;
  // Keep the headers aligned with the exploded cooling rows: pure radial scaling
  // puts them just outside the shifted staves without affecting section windows.
  if (er > 0.01) return null;
  return (
    <group ref={ref}>
      <mesh geometry={geometry} material={getMaterial('water_pipe')} />
    </group>
  );
}

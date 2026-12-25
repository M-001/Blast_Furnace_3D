import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import {
  BOTTOM_LAYERS,
  ELEVATION,
  FURNACE_SEGMENTS,
  type LayerKey,
} from '@/config/furnaceParams';
import { FOUNDATION, HOT_BLAST, TOP_CHARGING } from '@/config/equipmentParams';
import { getWallLayerProfiles, type ProfilePoint } from '@/geometry/furnaceProfile';
import { getMaterial } from '@/materials/pbrMaterials';
import { useFurnaceStore } from '@/store/useFurnaceStore';
import { getSectionWindow } from '../section';

/**
 * Viewport AND export triangles for planar cuts. The live viewport uses WebGL clip
 * planes, which only remove fragments and do not create solid cut faces. These thin
 * analytic caps sit exactly on the active plane, use un-clipped copies of the real
 * material and remain in the scene as ordinary meshes, so the same faces are present
 * in browser screenshots and in exported GLB/GLTF files.
 */
interface CapPart {
  key: string;
  materialKey: string;
  geometry: THREE.BufferGeometry;
}

function radiusAt(points: ProfilePoint[], y: number): number {
  if (points.length === 2) {
    const [a, b] = points;
    const t = (y - a.y) / (b.y - a.y);
    return a.r + (b.r - a.r) * t;
  }
  for (let i = 0; i < points.length - 1; i += 1) {
    const a = points[i];
    const b = points[i + 1];
    if (y >= a.y - 1e-7 && y <= b.y + 1e-7) {
      const t = (y - a.y) / (b.y - a.y || 1);
      return a.r + (b.r - a.r) * t;
    }
  }
  return points[points.length - 1].r;
}

class Quads {
  positions: number[] = [];

  constructor(private readonly uvScale = 0.085) {}

  /** Axis-aligned planar rectangle; texture coordinates follow its two free coordinates. */
  rect(
    axis: 'x' | 'y' | 'z',
    plane: number,
    uMin: number,
    uMax: number,
    vMin: number,
    vMax: number,
  ): void {
    if (uMax - uMin < 1e-5 || vMax - vMin < 1e-5) return;
    const p = (u: number, v: number): [number, number, number] => {
      if (axis === 'x') return [plane, v, u]; // u = z, v = y
      if (axis === 'z') return [u, v, plane]; // u = x, v = y
      return [u, plane, v]; // u = x, v = z
    };
    const a = p(uMin, vMin);
    const b = p(uMax, vMin);
    const c = p(uMax, vMax);
    const d = p(uMin, vMax);
    this.positions.push(...a, ...b, ...c, ...a, ...c, ...d);
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    const uv: number[] = [];
    for (let i = 0; i < this.positions.length; i += 3) {
      const x = this.positions[i];
      const y = this.positions[i + 1];
      const z = this.positions[i + 2];
      uv.push((x + z) * this.uvScale, y * this.uvScale);
    }
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.computeVertexNormals();
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  }
}

function wallMaterialKey(segment: string, layer: LayerKey): string {
  if (layer === 'cooling_stave') return segment === 'hearth' ? 'iron_stave' : 'copper_stave';
  return layer;
}

function bottomMaterialKey(material: string): string {
  if (material === 'refractory') return 'refractory_brick';
  if (material === 'carbon') return 'carbon_brick';
  if (material === 'ceramic') return 'ceramic_cup';
  return 'steel_shell';
}

/** Remove the overlap at ±sqrt(...) by splitting an annulus into its + and - halves. */
function annulusSides(c: number, rIn: number, rOut: number): Array<[number, number]> {
  const c2 = c * c;
  if (rOut * rOut <= c2 + 1e-9) return [];
  const outer = Math.sqrt(Math.max(0, rOut * rOut - c2));
  const inner = rIn * rIn > c2 ? Math.sqrt(rIn * rIn - c2) : 0;
  if (outer - inner < 1e-5) return [];
  return inner < 1e-6 ? [[-outer, outer]] : [[inner, outer], [-outer, -inner]];
}

function addWallPlaneCaps(parts: CapPart[], axis: 'x' | 'z', c: number, yMax: number, visible: (segment: string, layer: LayerKey) => boolean): void {
  for (const segment of FURNACE_SEGMENTS) {
    const y0seg = Math.max(segment.yBottom, 4.05);
    const y1seg = Math.min(segment.yTop, yMax);
    if (y1seg - y0seg < 0.02) continue;
    const profiles = getWallLayerProfiles(segment.key).layers;
    for (const profile of profiles) {
      if (profile.layer === 'cooling_stave' || !visible(segment.key, profile.layer)) continue;
      const quads = new Quads();
      // Two samples are enough for the linear inner/outer segment profiles; subdivisions
      // keep the boundary smooth if a future profile becomes piecewise curved.
      const steps = 6;
      for (let i = 0; i < steps; i += 1) {
        const ya = y0seg + ((y1seg - y0seg) * i) / steps;
        const yb = y0seg + ((y1seg - y0seg) * (i + 1)) / steps;
        const sidesA = annulusSides(c, radiusAt(profile.inner, ya), radiusAt(profile.outer, ya));
        const sidesB = annulusSides(c, radiusAt(profile.inner, yb), radiusAt(profile.outer, yb));
        if (sidesA.length !== sidesB.length) continue;
        for (let s = 0; s < sidesA.length; s += 1) {
          const [inA, outA] = sidesA[s];
          const [inB, outB] = sidesB[s];
          // Build a trapezoid (different z extent at each y) from two triangles per strip.
          const pts = axis === 'x'
            ? [
                [c, ya, inA], [c, ya, outA], [c, yb, outB], [c, yb, inB],
              ]
            : [
                [inA, ya, c], [outA, ya, c], [outB, yb, c], [inB, yb, c],
              ];
          quads.positions.push(
            ...pts[0], ...pts[1], ...pts[2],
            ...pts[0], ...pts[2], ...pts[3],
          );
        }
      }
      if (quads.positions.length === 0) continue;
      parts.push({
        key: `wall.${segment.key}.${profile.layer}.${axis}`,
        materialKey: wallMaterialKey(segment.key, profile.layer),
        geometry: quads.geometry(),
      });
    }
  }
}

function addBottomPlaneCaps(parts: CapPart[], axis: 'x' | 'z', c: number, yMax: number, visible: (layer?: LayerKey) => boolean): void {
  for (const layer of BOTTOM_LAYERS) {
    if (!visible(layer.layer)) continue;
    const y0 = Math.max(layer.yBottom, 4.05);
    const y1 = Math.min(layer.yTop, yMax);
    if (y1 - y0 < 0.02) continue;
    const sides = annulusSides(c, 0, layer.radius);
    if (sides.length === 0) continue;
    const [u0, u1] = sides[0];
    const quads = new Quads();
    quads.rect(axis, c, u0, u1, y0, y1);
    parts.push({
      key: `bottom.${layer.id}.${axis}`,
      materialKey: bottomMaterialKey(layer.material),
      geometry: quads.geometry(),
    });
  }
  // The dead-iron cylinder is open after a shader clip; add its exposed hot-metal plane.
  if (visible()) {
    const r = 6.18;
    const sides = annulusSides(c, 0, r);
    if (sides.length > 0) {
      const y0 = ELEVATION.bottomTop + 0.02;
      const y1 = ELEVATION.tapHole - 0.02;
      const quads = new Quads();
      quads.rect(axis, c, sides[0][0], sides[0][1], y0, y1);
      parts.push({ key: `deadIron.${axis}`, materialKey: 'hot_metal', geometry: quads.geometry() });
    }
  }
}

/** Double-wall bustle ring: outer steel annulus + inner brick annulus, with the hot-blast
 *  bore left open between them. These intervals mirror `ringGeos` in HotBlast.tsx. */
function addBustleCaps(parts: CapPart[], mode: 'x' | 'z' | 'y', c: number): void {
  const R = HOT_BLAST.bustleRadius;
  const r = HOT_BLAST.bustlePipeRadius;
  const y = HOT_BLAST.bustleY;
  const shellW = 0.2;
  const liningW = 0.2;
  const halfH = r - 0.08;
  const y0 = y - halfH;
  const y1 = y + halfH;
  const bands: Array<{ suffix: string; materialKey: string; rIn: number; rOut: number }> = [
    { suffix: 'steel', materialKey: 'bustle', rIn: R + r - shellW, rOut: R + r },
    { suffix: 'brick', materialKey: 'refractory_brick', rIn: R - r, rOut: R - r + liningW },
  ];
  if (mode === 'y') {
    if (c <= y0 + 0.02 || c >= y1 - 0.02) return; // top cover already exists on uncut ring
    for (const band of bands) {
      const shape = new THREE.RingGeometry(band.rIn, band.rOut, 160, 1, 0, Math.PI * 2);
      shape.rotateX(-Math.PI / 2);
      shape.translate(0, c, 0);
      parts.push({ key: `bustle.${band.suffix}.y`, materialKey: band.materialKey, geometry: shape });
    }
    return;
  }
  for (const band of bands) {
    const sides = annulusSides(c, band.rIn, band.rOut);
    if (sides.length === 0) continue;
    const quads = new Quads();
    for (const [u0, u1] of sides) quads.rect(mode, c, u0, u1, y0, y1);
    parts.push({
      key: `bustle.${band.suffix}.${mode}`,
      materialKey: band.materialKey,
      geometry: quads.geometry(),
    });
  }
}

/** Concrete ring foundation: full annulus for a horizontal slice and a split annulus
 *  for vertical X/Z slices (the free coordinate is z on X planes, x on Z planes). */
function addFoundationCaps(parts: CapPart[], mode: 'x' | 'z' | 'y', c: number, visible: boolean): void {
  if (!visible) return;
  const rIn = FOUNDATION.ringInnerRadius;
  const rOut = FOUNDATION.ringOuterRadius;
  const y0 = 0;
  const y1 = FOUNDATION.topY;
  if (mode === 'y') {
    if (c <= y0 + 0.01 || c >= y1 - 0.01) return;
    const ring = new THREE.RingGeometry(rIn, rOut, 128, 1);
    ring.rotateX(-Math.PI / 2);
    ring.translate(0, c, 0);
    parts.push({ key: 'foundation.ring.y', materialKey: 'concrete', geometry: ring });
    return;
  }
  const sides = annulusSides(c, rIn, rOut);
  if (sides.length === 0) return;
  const quads = new Quads();
  for (const [u0, u1] of sides) quads.rect(mode, c, u0, u1, y0, y1);
  parts.push({ key: `foundation.ring.${mode}`, materialKey: 'concrete', geometry: quads.geometry() });
}

interface VesselProfile { y: number; r: number }
interface VesselSpec {
  key: string;
  materialKey: string;
  profile: VesselProfile[];
  wall: number;
  z0: number;
}

function radiusOnVessel(profile: VesselProfile[], y: number): number | null {
  for (let i = 0; i < profile.length - 1; i += 1) {
    const a = profile[i];
    const b = profile[i + 1];
    const lo = Math.min(a.y, b.y);
    const hi = Math.max(a.y, b.y);
    if (y >= lo - 1e-7 && y <= hi + 1e-7 && Math.abs(b.y - a.y) > 1e-7) {
      return a.r + ((b.r - a.r) * (y - a.y)) / (b.y - a.y);
    }
  }
  return null;
}

function topVesselSpecs(): VesselSpec[] {
  const hopperOuter: VesselProfile[] = [
    { y: 53.8, r: 0.28 }, { y: 53.62, r: 0.9 }, { y: 53.12, r: 1.34 }, { y: 52.35, r: 1.55 },
    { y: 48.65, r: 1.55 }, { y: 47.52, r: 1.24 }, { y: 46.72, r: 0.8 }, { y: 46.2, r: 0.42 },
  ];
  const tc = TOP_CHARGING;
  return [
    {
      key: 'receiving', materialKey: 'white_steel',
      profile: [{ y: 63.0, r: 1.95 }, { y: 61.65, r: 1.28 }, { y: 60.1, r: 0.9 }, { y: 58.0, r: 0.58 }],
      wall: 0.085, z0: 0,
    },
    {
      key: 'switch', materialKey: 'secondary_steel',
      profile: [{ y: 57.8, r: 0.82 }, { y: 56.7, r: 0.95 }, { y: 54.8, r: 0.7 }],
      wall: 0.07, z0: 0,
    },
    { key: 'leftHopper', materialKey: 'white_steel', profile: hopperOuter, wall: 0.115, z0: -tc.hopperZ },
    { key: 'rightHopper', materialKey: 'white_steel', profile: hopperOuter, wall: 0.115, z0: tc.hopperZ },
    {
      key: 'throatPipe', materialKey: 'tuyere_copper',
      profile: [{ y: 45.8, r: 0.74 }, { y: 44.6, r: 0.74 }, { y: 41.2, r: 0.74 }],
      wall: 0.2, z0: 0,
    },
  ];
}

/** Wall-thickness ribbons for the five top thick-wall vessels. They mirror the
 *  piecewise-linear outer profiles in TopCharging.tsx and its per-vessel z offsets. */
function addTopVesselCaps(
  parts: CapPart[],
  mode: 'x' | 'z' | 'y',
  c: number,
  visible: (key: string) => boolean,
): void {
  for (const vessel of topVesselSpecs()) {
    if (!visible(vessel.key)) continue;
    const capKey = `topvessel.${vessel.key}.${mode}`;
    if (mode === 'y') {
      for (let i = 0; i < vessel.profile.length - 1; i += 1) {
        const a = vessel.profile[i];
        const b = vessel.profile[i + 1];
        const lo = Math.min(a.y, b.y);
        const hi = Math.max(a.y, b.y);
        if (c <= lo + 1e-4 || c >= hi - 1e-4) continue;
        const rOut = radiusOnVessel(vessel.profile, c);
        if (rOut === null) continue;
        const rIn = Math.max(0.085, rOut - vessel.wall);
        if (rOut - rIn < 0.005) continue;
        const ring = new THREE.RingGeometry(rIn, rOut, 64, 1);
        ring.rotateX(-Math.PI / 2);
        ring.translate(0, c, vessel.z0);
        parts.push({ key: `${capKey}.${i}`, materialKey: vessel.materialKey, geometry: ring });
        break;
      }
      continue;
    }
    const d = mode === 'x' ? c : c - vessel.z0;
    const quads = new Quads();
    for (let i = 0; i < vessel.profile.length - 1; i += 1) {
      const a = vessel.profile[i];
      const b = vessel.profile[i + 1];
      const inA = Math.max(0.085, a.r - vessel.wall);
      const inB = Math.max(0.085, b.r - vessel.wall);
      const sidesA = annulusSides(d, inA, a.r);
      const sidesB = annulusSides(d, inB, b.r);
      if (sidesA.length !== sidesB.length) continue;
      for (let s = 0; s < sidesA.length; s += 1) {
        const [u0a, u1a] = sidesA[s];
        const [u0b, u1b] = sidesB[s];
        if (mode === 'x') {
          quads.positions.push(
            c, a.y, u0a + vessel.z0, c, a.y, u1a + vessel.z0, c, b.y, u1b + vessel.z0,
            c, a.y, u0a + vessel.z0, c, b.y, u1b + vessel.z0, c, b.y, u0b + vessel.z0,
          );
        } else {
          quads.positions.push(
            u0a, a.y, c, u1a, a.y, c, u1b, b.y, c,
            u0a, a.y, c, u1b, b.y, c, u0b, b.y, c,
          );
        }
      }
    }
    if (quads.positions.length > 0) {
      parts.push({ key: capKey, materialKey: vessel.materialKey, geometry: quads.geometry() });
    }
  }
}

export function SectionCaps() {
  const viewMode = useFurnaceStore((s) => s.viewMode);
  const sectionMode = useFurnaceStore((s) => s.sectionMode);
  const section = useFurnaceStore((s) => s.section);
  const layerVisible = useFurnaceStore((s) => s.layerVisible);
  const visibility = useFurnaceStore((s) => s.visibility);
  const win = getSectionWindow(viewMode, sectionMode, section);

  const parts = useMemo<CapPart[]>(() => {
    if (viewMode === 'exploded') return [];
    if (win.mode !== 'x' && win.mode !== 'z' && win.mode !== 'y' && win.mode !== 'top') return [];
    const out: CapPart[] = [];
    const planeX = section.x;
    const planeZ = section.z;
    const foundationVisible = visibility['foundation.ring'] !== false;
    const topVisible = (key: string) => visibility[`top.${key}`] !== false;
    if (win.mode === 'x' || win.mode === 'z') {
      const axis = win.mode;
      const c = axis === 'x' ? planeX : planeZ;
      const wallVisible = (segment: string, layer: LayerKey) =>
        layerVisible[layer] !== false && visibility[`wall.${segment}`] !== false;
      addWallPlaneCaps(out, axis, c, win.yMax, wallVisible);
      addBottomPlaneCaps(out, axis, c, win.yMax, (layer?: LayerKey) =>
        visibility['furnace.bottom'] !== false && (layer ? layerVisible[layer] !== false : true));
      addBustleCaps(out, axis, c);
      addFoundationCaps(out, axis, c, foundationVisible);
      addTopVesselCaps(out, axis, c, topVisible);
    } else if (win.mode === 'y') {
      addBustleCaps(out, 'y', win.yMax);
      addFoundationCaps(out, 'y', win.yMax, foundationVisible);
      addTopVesselCaps(out, 'y', win.yMax, topVisible);
    } else if (win.mode === 'top') {
      // 炉顶局部剖切只切 X=0 对称面；这些封口不经过局部裁剪材质，补上钢壳壁厚。
      addTopVesselCaps(out, 'x', 0, topVisible);
    }
    return out;
  }, [viewMode, win.mode, win.yMax, section.x, section.z, layerVisible, visibility]);

  // Clone the real PBR materials once per cap set, then strip the live clipping planes:
  // a face exactly on the plane would otherwise be clipped away by its own material.
  const render = useMemo(() => {
    return parts.map((part) => {
      const material = getMaterial(part.materialKey).clone();
      material.clippingPlanes = [];
      material.clipIntersection = false;
      material.side = THREE.DoubleSide;
      material.polygonOffset = true;
      material.polygonOffsetFactor = -2;
      material.polygonOffsetUnits = -2;
      material.depthWrite = true;
      material.needsUpdate = true;
      return { ...part, material };
    });
  }, [parts]);

  useEffect(() => () => {
    for (const part of parts) part.geometry.dispose();
  }, [parts]);
  useEffect(() => () => {
    for (const part of render) part.material.dispose();
  }, [render]);

  if (render.length === 0) return null;
  return (
    <group name="__section_caps">
      {render.map((part) => (
        <mesh
          key={part.key}
          name={`cap.${part.key}`}
          geometry={part.geometry}
          material={part.material}
          renderOrder={3}
          castShadow={false}
          receiveShadow
        />
      ))}
    </group>
  );
}

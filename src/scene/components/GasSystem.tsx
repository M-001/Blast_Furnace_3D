import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { GAS_SYSTEM } from '@/config/equipmentParams';
import { createTubeGeometry, getPort, polarPoint } from '@/geometry/portRouter';
import { getMaterial } from '@/materials/pbrMaterials';
import { useFurnaceStore } from '@/store/useFurnaceStore';
import { Pickable } from '../Pickable';
import { box, cylinder, merge, rod, torus } from '../buildGeometry';

const DEG = Math.PI / 180;
const RISER_ANGLES = [45, 135, 225, 315];
const RISER_PROFILE: Array<[number, number]> = [
  [41.5, 3.9], [48, 3.95], [56, 3.9], [64, 3.6], [70, 3.15], [74.2, 2.75], [76.5, 2.35],
];

function riserRadiusAt(y: number): number {
  for (let i = 1; i < RISER_PROFILE.length; i += 1) {
    const [y0, r0] = RISER_PROFILE[i - 1];
    const [y1, r1] = RISER_PROFILE[i];
    if (y <= y1) return r0 + ((r1 - r0) * (y - y0)) / (y1 - y0);
  }
  return 2.35;
}

function alignYTo(direction: THREE.Vector3): THREE.Quaternion {
  return new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.clone().normalize());
}

/**
 * Downcomer shell generated from the port registry. Exported so the validator can
 * measure the actual BufferGeometry endpoint ring (not a centreline proxy).
 */
export function buildDowncomerGeometry(quality: 'high' | 'medium' | 'low' = 'high'): {
  downcomer: THREE.BufferGeometry;
  start: THREE.Vector3;
  end: THREE.Vector3;
  radialSegments: number;
  tubularSegments: number;
  points: THREE.Vector3[];
} {
  const topPort = getPort('penthouse.down');
  const dustPort = getPort('dust.inlet');
  const start = new THREE.Vector3(...topPort.position);
  const end = new THREE.Vector3(...dustPort.position);
  const lead = start.clone().addScaledVector(new THREE.Vector3(...topPort.direction).normalize(), 1.15);
  const curve = new THREE.CatmullRomCurve3([
    start,
    lead,
    ...GAS_SYSTEM.downcomerControlPoints.slice(1, -1).map(([x, y, z]) => new THREE.Vector3(x, y, z)),
    end,
  ], false, 'centripetal', 0.5);
  const downPoints = curve.getPoints(96);
  const lod = quality === 'high' ? 1 : quality === 'medium' ? 0.72 : 0.48;
  const radialSegments = Math.max(6, Math.round(18 * lod));
  const tubularSegments = Math.max(32, Math.round(92 * lod));
  const downcomer = createTubeGeometry(
    downPoints.map((p) => [p.x, p.y, p.z]),
    GAS_SYSTEM.downcomerRadius,
    tubularSegments,
    radialSegments,
  );
  return { downcomer, start, end, radialSegments, tubularSegments, points: downPoints };
}

export function GasSystem() {
  const pipeMat = getMaterial('gas_pipe');
  const linerMat = getMaterial('gas_liner');
  const primary = getMaterial('primary_steel');
  const secondary = getMaterial('secondary_steel');
  const red = getMaterial('valve_red');
  const viewMode = useFurnaceStore((s) => s.viewMode);
  const explodeRadial = useFurnaceStore((s) => s.explodeRadial);
  const explodeVertical = useFurnaceStore((s) => s.explodeVertical);
  const quality = useFurnaceStore((s) => s.quality);
  const lod = quality === 'high' ? 1 : quality === 'medium' ? 0.72 : 0.48;
  const er = viewMode === 'exploded' ? explodeRadial : 0;
  const ev = viewMode === 'exploded' ? explodeVertical : 0;

  const geos = useMemo(() => {
    const low = quality === 'low';
    const high = quality === 'high';
    const risers = RISER_ANGLES.map((angle) => {
      const pts: Array<[number, number, number]> = [];
      const steps = Math.max(8, Math.round(18 * lod));
      for (let i = 0; i <= steps; i += 1) {
        const t = i / steps;
        const y = 41.5 + t * (76.5 - 41.5);
        const r = riserRadiusAt(y) + (i > 0 && i < steps ? 0.06 * Math.sin(t * Math.PI) : 0);
        pts.push(polarPoint(angle, r, y));
      }
      return createTubeGeometry(
        pts,
        GAS_SYSTEM.riserRadius,
        Math.max(18, Math.round(72 * lod)),
        Math.max(6, Math.round(16 * lod)),
      );
    });
    // Penthouse vessel sphere.
    const sphere = new THREE.SphereGeometry(
      GAS_SYSTEM.penthouseRadius,
      Math.max(14, Math.round(56 * lod)),
      Math.max(10, Math.round(36 * lod)),
    );
    sphere.translate(0, GAS_SYSTEM.penthouseCenterY, 0);
    const sphereLiner = new THREE.SphereGeometry(
      GAS_SYSTEM.penthouseRadius - 0.14,
      Math.max(12, Math.round(56 * lod)),
      Math.max(8, Math.round(36 * lod)),
    );
    sphereLiner.translate(0, GAS_SYSTEM.penthouseCenterY, 0);
    const sphereGeo = merge([
      sphere,
      torus(GAS_SYSTEM.penthouseRadius + 0.035, 0.085, 0, GAS_SYSTEM.penthouseCenterY, 0, 8, 84),
      torus(GAS_SYSTEM.penthouseRadius * 0.72, 0.06, 0, 78.78, 0, 8, 72),
      torus(GAS_SYSTEM.penthouseRadius * 0.72, 0.06, 0, 74.22, 0, 8, 72),
    ]);
    // The centerline starts at penthouse.down and ends at dust.inlet (portRegistry).
    const { downcomer, points: downPoints, radialSegments: downRadial, tubularSegments: downTubular } = buildDowncomerGeometry(quality);
    const downLiner = createTubeGeometry(
      downPoints.map((p) => [p.x, p.y, p.z]),
      Math.max(0.35, GAS_SYSTEM.downcomerRadius - 0.16),
      downTubular,
      downRadial,
    );
    // 管夹与桁架式支撑
    const downSupports: THREE.BufferGeometry[] = [];
    const downSupportLevels = high ? GAS_SYSTEM.downcomerSupports : quality === 'medium' ? GAS_SYSTEM.downcomerSupports.slice(0, 2) : [];
    for (const y of downSupportLevels) {
      let nearest = downPoints[0];
      let best = Infinity;
      for (const p of downPoints) {
        const d = Math.abs(p.y - y);
        if (d < best) { best = d; nearest = p; }
      }
      downSupports.push(torus(GAS_SYSTEM.downcomerRadius + 0.09, 0.085, nearest.x, nearest.y, 0, 8, 26));
      downSupports.push(box(2.4, 0.24, 0.34, nearest.x - 0.95, nearest.y + 0.72, 0));
      downSupports.push(rod([nearest.x - 1.5, 0, 2.8], [nearest.x - 0.45, nearest.y + 0.7, 0], 0.13, 10));
      downSupports.push(rod([nearest.x - 1.5, 0, -2.8], [nearest.x - 0.45, nearest.y + 0.7, 0], 0.13, 10));
    }
    const dc = GAS_SYSTEM.dustCatcher;
    const dcPipeParts: THREE.BufferGeometry[] = [
      cylinder(dc.radius, dc.radius, dc.shellTopY - dc.shellBottomY, dc.x, (dc.shellTopY + dc.shellBottomY) / 2, 0, 44),
      cylinder(1.15, dc.radius, dc.topConeTopY - dc.shellTopY, dc.x, (dc.topConeTopY + dc.shellTopY) / 2, 0, 44),
      cylinder(dc.radius, 0.42, dc.shellBottomY - dc.bottomConeBottomY, dc.x, (dc.shellBottomY + dc.bottomConeBottomY) / 2, 0, 44),
    ];
    const dustBandYs = low ? [] : [13.9, 17.4, 22, 26.1, 30.45, 33.75];
    for (const y of dustBandYs) {
      const r = y < 30.5 ? dc.radius + 0.05 : 1.15 + ((dc.topConeTopY - y) / (dc.topConeTopY - dc.shellTopY)) * (dc.radius - 1.15) + 0.05;
      dcPipeParts.push(torus(r, 0.075, dc.x, y, 0, 8, 56));
    }
    if (!low) {
      dcPipeParts.push(cylinder(dc.topOpeningRadius, dc.topOpeningRadius, 0.25, dc.x, dc.topConeTopY + 0.1, 0, 32));
    }
    const dustCatcher = merge(dcPipeParts);
    const dustLiner = cylinder(
      dc.radius - 0.16,
      dc.radius - 0.16,
      dc.shellTopY - dc.shellBottomY - 0.3,
      dc.x,
      (dc.shellTopY + dc.shellBottomY) / 2,
      0,
      44,
      0,
      0,
      0,
      true,
    );
    const supportParts: THREE.BufferGeometry[] = [];
    for (const [sx, sz] of low ? [] : [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const lx = dc.x + sx * 2.35;
      const lz = sz * 2.35;
      supportParts.push(box(0.42, 15.2, 0.42, lx, 7.6, lz));
      if (high) {
        supportParts.push(box(0.28, 0.28, 3.1, lx, 14.2, lz - sz * 0.4));
        supportParts.push(rod([lx, 0.35, lz], [lx - sx * 0.8, 11.2, lz - sz * 0.8], 0.085, 8));
        supportParts.push(box(1.2, 0.35, 0.9, lx, 0.25, lz));
      }
    }
    const dustSupports = supportParts.length ? merge(supportParts) : null;

    // External clean gas main along +Z at x=36.
    const mainParts: THREE.BufferGeometry[] = [
      cylinder(0.72, 0.72, 43.0, dc.x, dc.outletY, 2.8 + 21.5, 30, Math.PI / 2),
      torus(0.78, 0.085, dc.x, dc.outletY + 0.55, 44.8, 8, 36, 0),
      torus(0.78, 0.085, dc.x, dc.outletY, 13.2, 8, 36, 0),
    ];
    if (!low) mainParts.push(cylinder(0.025, 0.025, 16, dc.x, dc.outletY + 0.5, 38, 8, Math.PI / 2));
    const main = merge(mainParts);
    const mainSupportParts: THREE.BufferGeometry[] = low ? [] : [
      box(0.32, 27.5, 0.32, dc.x, 13.75, 24),
      box(0.32, 27.5, 0.32, dc.x, 13.75, 38),
    ];
    if (high) {
      mainSupportParts.push(box(2.4, 0.26, 0.42, dc.x, 27.0, 24));
      mainSupportParts.push(box(2.4, 0.26, 0.42, dc.x, 27.0, 38));
      mainSupportParts.push(box(1.1, 0.35, 1.1, dc.x, 0.2, 24));
      mainSupportParts.push(box(1.1, 0.35, 1.1, dc.x, 0.2, 38));
    }
    const mainSupports = mainSupportParts.length ? merge(mainSupportParts) : null;

    // Twin vent stacks at x=±1.55, z=0.
    const stacksParts: THREE.BufferGeometry[] = [];
    const stackValves: THREE.BufferGeometry[] = [];
    for (const sx of [-1.55, 1.55]) {
      stacksParts.push(cylinder(0.5, 0.56, 9.8, sx, 85.0, 0, 28));
      stacksParts.push(torus(0.56, 0.065, sx, 80.2, 0, 8, 32));
      stacksParts.push(torus(0.54, 0.06, sx, 86.4, 0, 8, 32));
      stacksParts.push(cylinder(0.75, 0.62, 0.28, sx, 88.96, 0, 28));
      stacksParts.push(cylinder(0.23, 0.23, 1.8, sx, 90.78, 0, 16));
      stackValves.push(cylinder(0.86, 0.86, 0.11, sx, 90.0, 0, 28));
      stackValves.push(box(0.88, 0.1, 0.16, sx, 90.0, 0));
      stackValves.push(box(0.5, 0.75, 0.5, sx, 90.9, 0.64));
    }
    const stacks = merge(stacksParts);
    const stackValveGeo = low ? null : merge(stackValves);

    // Valves and manholes on risers. Each riser owns its valve geometry so it can
    // follow that riser's radial explosion offset instead of being left behind.
    const riserValves: THREE.BufferGeometry[] = [];
    for (const angle of low ? [] : RISER_ANGLES) {
      const parts: THREE.BufferGeometry[] = [];
      for (const y of GAS_SYSTEM.riserValvesY) {
        const y2 = Math.min(76.2, y + 0.5);
        const y0 = y - 0.5;
        const p = polarPoint(angle, riserRadiusAt(y), y);
        const p0 = polarPoint(angle, riserRadiusAt(y0), y0);
        const p1 = polarPoint(angle, riserRadiusAt(y2), y2);
        const tangent = new THREE.Vector3(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]);
        const g = new THREE.CylinderGeometry(0.98, 0.98, 0.42, Math.max(8, Math.round(24 * lod)));
        g.applyQuaternion(alignYTo(tangent));
        g.translate(p[0], p[1], p[2]);
        parts.push(g);
        const radial = new THREE.Vector3(Math.cos(angle * DEG), 0, Math.sin(angle * DEG));
        const wx = p[0] + radial.x * 1.55;
        const wz = p[2] + radial.z * 1.55;
        if (high) {
          parts.push(box(0.65, 0.48, 0.65, wx, p[1] + 0.2, wz));
          parts.push(rod([p[0] + radial.x * 0.75, p[1] + 0.1, p[2] + radial.z * 0.75], [wx, p[1] + 0.2, wz], 0.07, 8));
        }
      }
      riserValves.push(merge(parts));
    }
    // Penthouse manhole covers (follow the penthouse's own axial lift).
    const penthouseValveParts: THREE.BufferGeometry[] = [];
    for (const angle of low ? [] : [0, 90, 180, 270]) {
      const rad = angle * DEG;
      const r = 3.21;
      const g = new THREE.CylinderGeometry(0.33, 0.33, 0.16, Math.max(8, Math.round(24 * lod)));
      g.rotateZ(Math.PI / 2);
      g.rotateY(-rad);
      g.translate(Math.cos(rad) * r, 75.3, Math.sin(rad) * r);
      penthouseValveParts.push(g);
    }
    const penthouseValves = penthouseValveParts.length ? merge(penthouseValveParts) : null;

    const riserFlanges: THREE.BufferGeometry[] = [];
    for (const angle of low ? [] : RISER_ANGLES) {
      const base = polarPoint(angle, riserRadiusAt(41.5), 41.52);
      const g = cylinder(1.02, 1.02, 0.16, 0, 0, 0, 28);
      g.translate(base[0], base[1], base[2]);
      riserFlanges.push(g);
    }

    return {
      risers, sphereGeo, sphereLiner, downcomer, downLiner,
      downSupports: downSupports.length ? merge(downSupports) : null,
      dustCatcher, dustLiner, dustSupports, main, mainSupports, stacks, stackValveGeo,
      riserValves, penthouseValves, riserFlanges,
    };
  }, [quality, lod]);

  useEffect(() => () => {
    for (const value of Object.values(geos)) {
      const geometries = Array.isArray(value) ? value : [value];
      for (const geometry of geometries) {
        if (geometry && typeof (geometry as THREE.BufferGeometry).dispose === 'function') {
          (geometry as THREE.BufferGeometry).dispose();
        }
      }
    }
  }, [geos]);

  // V2.1 aerial explosion gradient (at ev=0.65): rim of the throat < charging top
  // < crane underside, while risers fan well outside the crane footprint and the
  // penthouse / stacks rise above the riser tops.
  const RISER_EXPAND = 26;
  const PENTHOUSE_LIFT = 14;
  const STACK_LIFT = 16;
  const riserOffset = (angle: number): [number, number, number] => {
    const rad = angle * DEG;
    return [Math.cos(rad) * er * RISER_EXPAND, ev * 1.6, Math.sin(rad) * er * RISER_EXPAND];
  };

  return (
    <group name="gas_system">
      {RISER_ANGLES.map((angle, index) => (
        <Pickable key={angle} id={`gas.riser.${index + 1}`} position={riserOffset(angle)}>
          <mesh geometry={geos.risers[index]} material={pipeMat} castShadow receiveShadow />
        </Pickable>
      ))}
      <Pickable id="gas.penthouse" position={[0, ev * PENTHOUSE_LIFT, 0]}>
        <mesh geometry={geos.sphereGeo} material={pipeMat} castShadow receiveShadow />
        <mesh geometry={geos.sphereLiner} material={linerMat} />
      </Pickable>
      <Pickable id="gas.downcomer" position={[er * 2.4, ev * 3.5, 0]}>
        <mesh geometry={geos.downcomer} material={pipeMat} castShadow receiveShadow />
        <mesh geometry={geos.downLiner} material={linerMat} />
        {geos.downSupports && <mesh geometry={geos.downSupports} material={secondary} castShadow />}
      </Pickable>
      <Pickable id="gas.dustcatcher" position={[er * 5.5, 0, 0]}>
        <mesh geometry={geos.dustCatcher} material={pipeMat} castShadow receiveShadow />
        <mesh geometry={geos.dustLiner} material={linerMat} />
        {geos.dustSupports && <mesh geometry={geos.dustSupports} material={primary} castShadow receiveShadow />}
      </Pickable>
      <Pickable id="gas.main" position={[er * 5.5, 0, er * 3]}>
        <mesh geometry={geos.main} material={pipeMat} castShadow />
        {geos.mainSupports && <mesh geometry={geos.mainSupports} material={secondary} castShadow />}
      </Pickable>
      <Pickable id="gas.stacks" position={[0, ev * STACK_LIFT, 0]}>
        <mesh geometry={geos.stacks} material={pipeMat} castShadow />
        {geos.stackValveGeo && <mesh geometry={geos.stackValveGeo} material={red} castShadow />}
      </Pickable>
      <Pickable id="gas.valves">
        {geos.riserValves.map((geometry, index) => (
          <mesh key={`valve-${RISER_ANGLES[index]}`} geometry={geometry} material={red} castShadow position={riserOffset(RISER_ANGLES[index])} />
        ))}
        {geos.penthouseValves && <mesh geometry={geos.penthouseValves} material={red} castShadow position={[0, ev * PENTHOUSE_LIFT, 0]} />}
        {geos.riserFlanges.map((geometry, index) => (
          <mesh key={`flange-${RISER_ANGLES[index]}`} geometry={geometry} material={primary} castShadow position={riserOffset(RISER_ANGLES[index])} />
        ))}
      </Pickable>
    </group>
  );
}

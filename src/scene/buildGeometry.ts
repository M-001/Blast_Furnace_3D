import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createTubeGeometry } from '@/geometry/portRouter';
import { useFurnaceStore } from '@/store/useFurnaceStore';

/** Quality scaling shared by small procedural details. The components are keyed by
 * quality so every useMemo rebuilds with the current tier. */
function tierFactor(high: number, medium: number, low: number): number {
  const tier = useFurnaceStore.getState().quality;
  return tier === 'high' ? high : tier === 'medium' ? medium : low;
}

function seg(value: number, floor: number, factor = 1): number {
  return Math.max(floor, Math.round(value * factor));
}

/** Merge geometries after normalising to non-indexed position/normal/uv buffers. */
export function merge(geometries: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const normalised = geometries.map((source) => {
    const geometry = source.index ? source.toNonIndexed() : source.clone();
    if (!geometry.getAttribute('normal')) geometry.computeVertexNormals();
    if (!geometry.getAttribute('uv')) {
      const count = geometry.getAttribute('position').count;
      geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    }
    for (const key of Object.keys(geometry.attributes)) {
      if (!['position', 'normal', 'uv'].includes(key)) geometry.deleteAttribute(key);
    }
    return geometry;
  });
  const result = mergeGeometries(normalised, false);
  normalised.forEach((geometry) => geometry.dispose());
  if (!result) throw new Error('mergeGeometries failed');
  result.computeBoundingSphere();
  return result;
}

export function box(
  w: number,
  h: number,
  d: number,
  x = 0,
  y = 0,
  z = 0,
  rx = 0,
  ry = 0,
  rz = 0,
): THREE.BufferGeometry {
  const geometry = new THREE.BoxGeometry(w, h, d);
  if (rx || ry || rz) geometry.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)));
  if (x || y || z) geometry.translate(x, y, z);
  return geometry;
}

export function cylinder(
  radiusTop: number,
  radiusBottom: number,
  height: number,
  x = 0,
  y = 0,
  z = 0,
  segments = 16,
  rx = 0,
  ry = 0,
  rz = 0,
  openEnded = false,
): THREE.BufferGeometry {
  const geometry = new THREE.CylinderGeometry(radiusTop, radiusBottom, height, seg(segments, openEnded ? 8 : 6, tierFactor(1, 0.72, 0.46)), 1, openEnded);
  if (rx || ry || rz) geometry.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)));
  if (x || y || z) geometry.translate(x, y, z);
  return geometry;
}

/** Cylinder geometry running from a to b (local coordinates). */
export function rod(a: THREE.Vector3 | [number, number, number], b: THREE.Vector3 | [number, number, number], radius: number, segments = 10): THREE.BufferGeometry {
  const start = Array.isArray(a) ? new THREE.Vector3(...a) : a;
  const end = Array.isArray(b) ? new THREE.Vector3(...b) : b;
  const direction = end.clone().sub(start);
  const length = direction.length();
  const geometry = new THREE.CylinderGeometry(radius, radius, length, seg(segments, 5, tierFactor(1, 0.72, 0.46)));
  geometry.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.clone().normalize()));
  geometry.translate((start.x + end.x) / 2, (start.y + end.y) / 2, (start.z + end.z) / 2);
  return geometry;
}

export function tubeFromPoints(points: Array<[number, number, number]>, radius: number, radialSegments = 10, tubularSegments?: number): THREE.BufferGeometry {
  return createTubeGeometry(
    points,
    radius,
    tubularSegments === undefined ? undefined : seg(tubularSegments, 8, tierFactor(1, 0.76, 0.52)),
    seg(radialSegments, 5, tierFactor(1, 0.75, 0.5)),
  );
}

export function torus(radius: number, tube: number, x = 0, y = 0, z = 0, radialSegments = 10, tubularSegments = 64, rotX = Math.PI / 2): THREE.BufferGeometry {
  const geometry = new THREE.TorusGeometry(
    radius,
    tube,
    seg(radialSegments, 5, tierFactor(1, 0.75, 0.5)),
    seg(tubularSegments, 12, tierFactor(1, 0.76, 0.52)),
  );
  if (rotX) geometry.rotateX(rotX);
  if (x || y || z) geometry.translate(x, y, z);
  return geometry;
}

import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { createHollowRevolutionGeometry, createSolidSectorGeometry } from '../hollowRevolution';

const profile = (scale = 1) => ({
  inner: [
    { y: 0, r: 1 * scale },
    { y: 2, r: 1.4 * scale },
  ],
  outer: [
    { y: 0, r: 1.3 * scale },
    { y: 2, r: 1.7 * scale },
  ],
});

function openEdgeCount(geometry: THREE.BufferGeometry): number {
  const pos = geometry.getAttribute('position');
  const key = (i: number) =>
    [pos.getX(i), pos.getY(i), pos.getZ(i)]
      .map((n) => Math.round(n * 10000))
      .join(',');
  const counts = new Map<string, number>();
  const index = geometry.getIndex();
  const triangles = (index ? index.count : pos.count) / 3;
  for (let t = 0; t < triangles; t += 1) {
    const ids = [0, 1, 2].map((j) =>
      key(index ? index.getX(t * 3 + j) : t * 3 + j),
    );
    for (let e = 0; e < 3; e += 1) {
      const a = ids[e];
      const b = ids[(e + 1) % 3];
      const k = a < b ? `${a}|${b}` : `${b}|${a}`;
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
  }
  return [...counts.values()].filter((n) => n !== 2).length;
}

describe('封闭参数化回转体', () => {
  it('360° 全环的每个边均被两个三角面共享', () => {
    const geom = createHollowRevolutionGeometry({
      ...profile(),
      phiStart: 0,
      phiLength: Math.PI * 2,
      radialSegments: 36,
    });
    expect(geom.getAttribute('position').count).toBeGreaterThan(100);
    expect(openEdgeCount(geom)).toBe(0);
    geom.dispose();
  });

  it('90° 扇区自动生成径向封口且仍为封闭流形', () => {
    const geom = createHollowRevolutionGeometry({
      ...profile(),
      phiStart: Math.PI / 4,
      phiLength: Math.PI / 2,
      radialSegments: 12,
    });
    expect(openEdgeCount(geom)).toBe(0);
    geom.computeBoundingBox();
    expect(geom.boundingBox!.min.z).toBeGreaterThan(-1e-4);
    expect(geom.boundingBox!.max.x).toBeGreaterThan(1);
    geom.dispose();
  });

  it('拒绝空轮廓或非正角度', () => {
    expect(() =>
      createHollowRevolutionGeometry({
        inner: [],
        outer: [],
        phiLength: Math.PI,
      }),
    ).toThrow();
    expect(() =>
      createHollowRevolutionGeometry({
        ...profile(),
        phiLength: 0,
      }),
    ).toThrow();
  });

  it('实心圆饼扇区剖切端面严格限制在 [yBottom, yTop] 且水密闭合（不下刺原点）', () => {
    const geom = createSolidSectorGeometry({
      radius: 7.86,
      yBottom: 7.7,
      yTop: 8.5,
      phiStart: Math.PI,
      phiLength: Math.PI,
      radialSegments: 24,
    });
    geom.computeBoundingBox();
    expect(geom.boundingBox!.min.y).toBeCloseTo(7.7, 4);
    expect(geom.boundingBox!.max.y).toBeCloseTo(8.5, 4);
    expect(openEdgeCount(geom)).toBe(0);
    geom.dispose();
  });
});


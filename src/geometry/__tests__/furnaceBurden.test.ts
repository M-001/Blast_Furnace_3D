import { describe, expect, it } from 'vitest';
import { ELEVATION } from '../../config/furnaceParams';
import { innerRadiusAt } from '../furnaceProfile';
import { buildFurnaceBurden } from '../furnaceBurden';

describe('高炉炉内矿焦分层与燃烧回旋区几何', () => {
  it('生成完整五带冶炼几何且全部顶点严格位于炉膛内型以内（零穿模/零内壁共面）', () => {
    const burden = buildFurnaceBurden({
      phiStart: 0,
      phiLength: Math.PI * 2,
      yMin: 4.05,
      yMax: 96,
      quality: 'medium',
    });

    expect(burden.ironOre.getAttribute('position').count).toBeGreaterThan(300);
    expect(burden.coke.getAttribute('position').count).toBeGreaterThan(300);
    expect(burden.cohesive.getAttribute('position').count).toBeGreaterThan(200);
    expect(burden.dripping.getAttribute('position').count).toBeGreaterThan(100);
    expect(burden.raceways.getAttribute('position').count).toBeGreaterThan(300);
    expect(burden.slagBath.getAttribute('position').count).toBeGreaterThan(60);
    expect(burden.ironBath.getAttribute('position').count).toBeGreaterThan(60);

    for (const [label, geom] of [
      ['ironOre', burden.ironOre],
      ['coke', burden.coke],
      ['cohesive', burden.cohesive],
      ['dripping', burden.dripping],
      ['slagBath', burden.slagBath],
      ['ironBath', burden.ironBath],
    ] as const) {
      const pos = geom.getAttribute('position');
      for (let i = 0; i < pos.count; i += 1) {
        const x = pos.getX(i);
        const y = pos.getY(i);
        const z = pos.getZ(i);
        expect(y, `${label} y lower`).toBeGreaterThanOrEqual(ELEVATION.bottomTop + 0.01);
        expect(y, `${label} y upper`).toBeLessThanOrEqual(ELEVATION.throatTop - 0.1);
        const rLimit = innerRadiusAt(y) - 0.02;
        expect(Math.hypot(x, z), `${label} radial limit at y=${y.toFixed(2)}`).toBeLessThanOrEqual(rLimit + 1e-3);
      }
    }

    burden.dispose();
  });

  it('180° 半剖模式下料层与渣铁池严格裁剪至后半扇区并带闭合断面', () => {
    const burden = buildFurnaceBurden({
      phiStart: Math.PI,
      phiLength: Math.PI,
      yMin: 4.05,
      yMax: 96,
      quality: 'low',
    });

    for (const geom of [burden.ironOre, burden.coke, burden.cohesive, burden.slagBath, burden.ironBath]) {
      geom.computeBoundingBox();
      expect(geom.boundingBox!.max.z).toBeLessThanOrEqual(1e-3);
      expect(geom.boundingBox!.min.z).toBeLessThan(-3.5);
    }

    burden.dispose();
  });
});

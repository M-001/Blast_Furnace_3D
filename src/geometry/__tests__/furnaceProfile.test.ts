import { describe, expect, it } from 'vitest';
import {
  SEGMENT_ORDER,
  computeVolumes,
  getSegment,
  innerRadiusAt,
} from '../furnaceProfile';

describe('五段式高炉内型', () => {
  it('按炉喉→炉身→炉腰→炉腹→炉缸排列，边界标高连续', () => {
    expect(SEGMENT_ORDER).toEqual(['throat', 'shaft', 'belly', 'bosh', 'hearth']);
    for (let i = 0; i < SEGMENT_ORDER.length - 1; i += 1) {
      const upper = getSegment(SEGMENT_ORDER[i]);
      const lower = getSegment(SEGMENT_ORDER[i + 1]);
      expect(upper.yBottom).toBeCloseTo(lower.yTop, 8);
      expect(upper.rBottom).toBeCloseTo(lower.rTop, 8);
    }
  });

  it('关键标高处的内半径与规格表一致', () => {
    expect(innerRadiusAt(8.5)).toBeCloseTo(6.2, 6);
    expect(innerRadiusAt(13.7)).toBeCloseTo(6.2, 6);
    expect(innerRadiusAt(17.2)).toBeCloseTo(6.9, 6);
    expect(innerRadiusAt(19.6)).toBeCloseTo(6.9, 6);
    expect(innerRadiusAt(37.4)).toBeCloseTo(4.5, 6);
    expect(innerRadiusAt(39.6)).toBeCloseTo(4.5, 6);
  });

  it('实时积分得到的有效容积约 3201.3m³', () => {
    const v = computeVolumes();
    expect(v.effective).toBeGreaterThan(3200.4);
    expect(v.effective).toBeLessThan(3202.2);
    expect(v.totalInner).toBeGreaterThan(v.effective);
    expect(v.deadIron).toBeCloseTo(Math.PI * 6.2 ** 2 * 2.0, 2);
  });
});

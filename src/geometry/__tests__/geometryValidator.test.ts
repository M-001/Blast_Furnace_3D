import { describe, expect, it } from 'vitest';
import { runGeometryValidation } from '../../utils/geometryValidator';

describe('硬性几何断言自检', () => {
  it('所有检查通过且统计满足 SPEC', () => {
    const report = runGeometryValidation();
    const failed = report.checks.filter((c) => !c.pass);
    expect(failed).toEqual([]);
    expect(report.ok).toBe(true);
    expect(report.stats.effectiveVolume).toBeGreaterThan(3200.4);
    expect(report.stats.effectiveVolume).toBeLessThan(3202.2);
    expect(report.stats.staveCount).toBeGreaterThanOrEqual(500);
    expect(report.stats.tuyereCount).toBe(32);
    expect(report.stats.tapHoleCount).toBe(4);
    expect(report.stats.portMaxError).toBeLessThan(0.01);
  });

  it('包含高程、钢壳、炉底、端口、防碰撞与真实几何检查', () => {
    const report = runGeometryValidation();
    const ids = report.checks.map((c) => c.id);
    for (const id of [
      'elevation-chain',
      'effective-volume',
      'layered-wall',
      'stave-count',
      'tuyere-angles',
      'tap-angles',
      'port-contract',
      'bay-clearance',
      'downcomer-actual',
      'cooling-water-clearance',
      'belt-support-actual',
      'stair-continuity',
      'belt-conveyor-bounds',
      'throat-armor-actual',
      'top-stockline-actual',
    ]) {
      expect(ids).toContain(id);
    }
    expect(report.checks).toHaveLength(15);
  });

  it('真实几何量测反映实际 BufferGeometry 而非固定文案', () => {
    const report = runGeometryValidation();
    const byId = new Map(report.checks.map((c) => [c.id, c]));
    // 下降管顶点为三维坐标实测；确认误差量级与截面环数量已写入值/详情。
    const down = byId.get('downcomer-actual')!;
    expect(down.value).toMatch(/^末端顶点环中心误差 0\.0\d+ m$/);
    expect(down.detail).toContain('93 个截面环');
    expect(down.detail).toMatch(/最大径向误差 0\.0\d+m/);
    // 冷却水：必须报告逐顶点量测及零侵入。
    const cooling = byId.get('cooling-water-clearance')!;
    expect(cooling.detail).toMatch(/个真实顶点逐点量测；侵入顶点 0 个/);
    expect(cooling.value).toMatch(/^最小径向余量 \d+\.\d{3} m$/);
    // 皮带：8 座支撑均满足地面误差与顶隙门槛。
    const belt = byId.get('belt-support-actual')!;
    expect(belt.value).toMatch(/^8 \/ 8 座/);
    // 楼梯：相邻高差应精确为 0，并且逐项报告三类净空。
    const stairs = byId.get('stair-continuity')!;
    expect(stairs.value).toMatch(/最大相邻高差 0\.0000 m$/);
    expect(stairs.detail).toMatch(/距炉壳 \d+\.\d{2}m、主柱 \d+\.\d{2}m、下降管 \d+\.\d{2}m/);
  });
});

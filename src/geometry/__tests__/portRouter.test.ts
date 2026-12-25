import { describe, expect, it } from 'vitest';
import {
  buildPortNetwork,
  distance3,
  polarPoint,
  routeOrthogonal,
  sampleCylindricalArc,
  validatePortNetwork,
} from '../portRouter';

describe('端口锚点与路由契约', () => {
  it('32 套风口半角偏移且角度严格递增 11.25°', () => {
    const net = buildPortNetwork();
    const tuyeres = net.ports.filter((p) => p.id.startsWith('tuyere.inlet.'));
    expect(tuyeres).toHaveLength(32);
    expect(tuyeres[0].angle).toBeCloseTo(5.625, 6);
    expect(tuyeres[1].angle - tuyeres[0].angle).toBeCloseTo(11.25, 6);
    expect(tuyeres[31].angle + 11.25 - 360).toBeCloseTo(tuyeres[0].angle, 6);
  });

  it('每个风口入口和围管下接管完全重合，最大误差小于 0.01m', () => {
    const net = buildPortNetwork();
    const report = validatePortNetwork(net);
    expect(report.tuyereInterfaces).toBe(32);
    expect(report.maxInterfaceError).toBeLessThan(0.01);
    expect(report.maxRouteEndpointError).toBeLessThan(0.01);
    expect(report.ok).toBe(true);
  });

  it('极坐标转换遵循 +X=0°、+Z=90°', () => {
    const east = polarPoint(0, 10, 2);
    const south = polarPoint(90, 10, 2);
    expect(east[0]).toBeCloseTo(10, 6);
    expect(east[2]).toBeCloseTo(0, 6);
    expect(south[0]).toBeCloseTo(0, 6);
    expect(south[2]).toBeCloseTo(10, 6);
  });

  it('正交路由在每段转角生成圆弧过渡且首尾精确', () => {
    const a = [0, 0, 0] as [number, number, number];
    const b = [4, 3, 4] as [number, number, number];
    const pts = routeOrthogonal(a, b, 0.35, 4);
    expect(distance3(pts[0], a)).toBeLessThan(1e-8);
    expect(distance3(pts[pts.length - 1], b)).toBeLessThan(1e-8);
    expect(pts.length).toBeGreaterThan(10);
  });

  it('柱面圆弧扫描点始终位于指定半径与标高', () => {
    const pts = sampleCylindricalArc(10.8, 18.2, 330, 30, 24);
    for (const p of pts) {
      expect(Math.hypot(p[0], p[2])).toBeCloseTo(10.8, 5);
      expect(p[1]).toBeCloseTo(18.2, 5);
    }
  });
});


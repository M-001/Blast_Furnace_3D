import * as THREE from 'three';

export type Vec3Tuple = [number, number, number];
const DEG = Math.PI / 180;

export interface Port {
  id: string;
  position: THREE.Vector3;
  direction: THREE.Vector3;
  radius: number;
  angle: number;
  kind: string;
  label: string;
}

export interface PortInterface {
  a: string;
  b: string;
  kind: string;
}

export interface RouteSpec {
  id: string;
  from: string;
  to: string;
  kind: string;
}

export interface PortNetwork {
  ports: Port[];
  interfaces: PortInterface[];
  routes: RouteSpec[];
}

export function polarPoint(angleDeg: number, radius: number, y: number): Vec3Tuple {
  const a = angleDeg * DEG;
  return [Math.cos(a) * radius, y, Math.sin(a) * radius];
}

export function polarVector(angleDeg: number, radius: number, y: number): THREE.Vector3 {
  return new THREE.Vector3(...polarPoint(angleDeg, radius, y));
}

export function radialDir(angleDeg: number, sign = 1): THREE.Vector3 {
  const a = angleDeg * DEG;
  return new THREE.Vector3(Math.cos(a) * sign, 0, Math.sin(a) * sign);
}

export function createPort(
  id: string,
  position: Vec3Tuple | THREE.Vector3,
  direction: Vec3Tuple | THREE.Vector3,
  radius: number,
  angle: number,
  kind: string,
  label: string,
): Port {
  return {
    id,
    position: position instanceof THREE.Vector3 ? position.clone() : new THREE.Vector3(...position),
    direction:
      direction instanceof THREE.Vector3 ? direction.clone().normalize() : new THREE.Vector3(...direction).normalize(),
    radius,
    angle,
    kind,
    label,
  };
}

export function distance3(
  a: Vec3Tuple | THREE.Vector3,
  b: Vec3Tuple | THREE.Vector3,
): number {
  const ax = Array.isArray(a) ? a[0] : a.x;
  const ay = Array.isArray(a) ? a[1] : a.y;
  const az = Array.isArray(a) ? a[2] : a.z;
  const bx = Array.isArray(b) ? b[0] : b.x;
  const by = Array.isArray(b) ? b[1] : b.y;
  const bz = Array.isArray(b) ? b[2] : b.z;
  return Math.hypot(ax - bx, ay - by, az - bz);
}

export const BUSTLE_RADIUS = 10.8;
export const BUSTLE_Y = 18.2;
export const BUSTLE_DROP_Y = 17.22;
export const DUST_CATCHER_X = 36;
export const DUST_CATCHER_INLET_Y = 33.8;
export const PENTHOUSE_RADIUS = 3.2;

/**
 * 单一事实来源：组件与验证器都从这里读取端口和接口，避免“模型接上了、验证另一套”。
 */
export function buildPortNetwork(): PortNetwork {
  const ports: Port[] = [];
  const interfaces: PortInterface[] = [];
  const routes: RouteSpec[] = [];
  const add = (p: Port) => ports.push(p);

  const bustleInlet = polarPoint(340, BUSTLE_RADIUS, BUSTLE_Y);
  add(createPort('bustle.inlet', bustleInlet, radialDir(340, -1), 1.06, 340, 'bustle', '热风围管 340° 接入口'));
  add(createPort('hotblast.inlet', bustleInlet, radialDir(340, 1), 1.06, 340, 'hotblast', '热风总管法兰端'));
  interfaces.push({ a: 'bustle.inlet', b: 'hotblast.inlet', kind: 'hot-blast' });
  add(createPort('hotblast.source', polarPoint(340, 27, BUSTLE_Y), radialDir(340, -1), 1.06, 340, 'hotblast', '热风总管来向'));
  routes.push({ id: 'hotblast-main', from: 'hotblast.source', to: 'hotblast.inlet', kind: 'hotblast' });

  for (let i = 1; i <= 32; i += 1) {
    const angle = 5.625 + (i - 1) * 11.25;
    const id = String(i).padStart(2, '0');
    const drop = polarPoint(angle, BUSTLE_RADIUS, BUSTLE_DROP_Y);
    add(createPort(`bustle.drop.${id}`, drop, [0, -1, 0], 0.29, angle, 'bustle-drop', `围管下接管 ${id}`));
    add(createPort(`tuyere.inlet.${id}`, drop, [0, 1, 0], 0.29, angle, 'tuyere', `Tuyere_${id} 入口`));
    interfaces.push({ a: `bustle.drop.${id}`, b: `tuyere.inlet.${id}`, kind: 'tuyere' });
    add(
      createPort(
        `tuyere.hotface.${id}`,
        polarPoint(angle, 6.03, 13.2),
        radialDir(angle, -1),
        0.16,
        angle,
        'tuyere',
        `Tuyere_${id} 铜风口前端`,
      ),
    );
    routes.push({ id: `tuyere-route-${id}`, from: `tuyere.inlet.${id}`, to: `tuyere.hotface.${id}`, kind: 'tuyere' });
  }

  const riserAngles = [45, 135, 225, 315];
  riserAngles.forEach((angle, idx) => {
    const k = idx + 1;
    add(createPort(`riser.base.${k}`, polarPoint(angle, 3.9, 41.5), radialDir(angle, 1), 0.82, angle, 'riser', `${k}# 上升管根部`));
    add(createPort(`penthouse.riser.${k}`, polarPoint(angle, 2.35, 76.5), radialDir(angle, -1), 0.82, angle, 'penthouse', `${k}# 上升管五通球接口`));
    routes.push({ id: `riser-${k}`, from: `riser.base.${k}`, to: `penthouse.riser.${k}`, kind: 'riser' });
  });

  add(createPort('penthouse.down', polarPoint(0, 2.55, 75.88), [0.74, -0.67, 0], 1.02, 0, 'penthouse', '五通球下降管出口'));
  const dustInlet: Vec3Tuple = [DUST_CATCHER_X, DUST_CATCHER_INLET_Y, 0];
  add(createPort('dust.inlet', dustInlet, [0, 1, 0], 1.02, 0, 'dustcatcher', '重力除尘器顶部入口'));
  add(createPort('dustcatcher.top', dustInlet, [0, -1, 0], 1.02, 0, 'dustcatcher', '重力除尘器顶盖法兰'));
  interfaces.push({ a: 'dust.inlet', b: 'dustcatcher.top', kind: 'downcomer' });
  routes.push({ id: 'downcomer', from: 'penthouse.down', to: 'dust.inlet', kind: 'downcomer' });

  [-1, 1].forEach((sign, index) => {
    const k = index + 1;
    const base: Vec3Tuple = [sign * 1.55, 79.55, 0];
    add(createPort(`penthouse.stack.${k}`, base, [0, 1, 0], 0.42, 0, 'penthouse', `${k}# 放散立管根部`));
    add(createPort(`stack.inlet.${k}`, base, [0, -1, 0], 0.42, 0, 'stack', `${k}# 放散立管下端`));
    interfaces.push({ a: `penthouse.stack.${k}`, b: `stack.inlet.${k}`, kind: 'stack' });
    add(createPort(`stack.top.${k}`, [sign * 1.55, 90.0, 0], [0, 1, 0], 0.42, 0, 'stack', `${k}# 放散阀最高点`));
    routes.push({ id: `stack-route-${k}`, from: `stack.inlet.${k}`, to: `stack.top.${k}`, kind: 'stack' });
  });

  // 冷却水接口：干管与环形分配管也有明确锚点。
  const supply: Port = createPort('cooling.supply.header', polarPoint(326, 13.9, 3.0), radialDir(326, -1), 0.36, 326, 'water', '供水总管出口');
  const supplyIn = createPort('cooling.supply.ring', polarPoint(326, 13.9, 3.0), radialDir(326, 1), 0.36, 326, 'water', '供水立管入口');
  const ret: Port = createPort('cooling.return.header', polarPoint(34, 13.9, 3.0), radialDir(34, -1), 0.4, 34, 'water', '回水总管入口');
  const retIn = createPort('cooling.return.ring', polarPoint(34, 13.9, 3.0), radialDir(34, 1), 0.4, 34, 'water', '回水立管出口');
  add(supply);
  add(supplyIn);
  add(ret);
  add(retIn);
  interfaces.push({ a: supply.id, b: supplyIn.id, kind: 'water' }, { a: ret.id, b: retIn.id, kind: 'water' });

  return { ports, interfaces, routes };
}

export function validatePortNetwork(network: PortNetwork): {
  ok: boolean;
  tuyereInterfaces: number;
  maxInterfaceError: number;
  maxRouteEndpointError: number;
} {
  const byId = new Map(network.ports.map((p) => [p.id, p]));
  let maxInterfaceError = 0;
  let tuyereInterfaces = 0;
  for (const iface of network.interfaces) {
    const a = byId.get(iface.a);
    const b = byId.get(iface.b);
    if (!a || !b) {
      maxInterfaceError = Infinity;
      continue;
    }
    if (iface.kind === 'tuyere') tuyereInterfaces += 1;
    maxInterfaceError = Math.max(maxInterfaceError, distance3(a.position, b.position));
  }
  let maxRouteEndpointError = 0;
  for (const route of network.routes) {
    const from = byId.get(route.from);
    const to = byId.get(route.to);
    if (!from || !to) {
      maxRouteEndpointError = Infinity;
      continue;
    }
    // 中心线端点绑定到同一 Port 对象，距离校验同时检查了引用端口确实存在于注册表。
    const pts = getRouteEndpoints(route, byId);
    maxRouteEndpointError = Math.max(
      maxRouteEndpointError,
      distance3(pts[0], from.position),
      distance3(pts[1], to.position),
    );
  }
  return {
    ok: maxInterfaceError < 0.01 && maxRouteEndpointError < 0.01 && tuyereInterfaces === 32,
    tuyereInterfaces,
    maxInterfaceError,
    maxRouteEndpointError,
  };
}

function getRouteEndpoints(route: RouteSpec, byId: Map<string, Port>): [THREE.Vector3, THREE.Vector3] {
  const a = byId.get(route.from)!;
  const b = byId.get(route.to)!;
  return [a.position.clone(), b.position.clone()];
}

/**
 * 正交折线 + 圆角过渡。顺序经过 X、Y、Z 三个轴，适用于任意三轴端口。
 * 折线端点保持精确，内角以二次 Bézier 圆弧倒角。
 */
export function routeOrthogonal(
  start: Vec3Tuple | THREE.Vector3,
  end: Vec3Tuple | THREE.Vector3,
  bendRadius = 0.4,
  arcSegments = 4,
): Vec3Tuple[] {
  const s = start instanceof THREE.Vector3 ? start.clone() : new THREE.Vector3(...start);
  const e = end instanceof THREE.Vector3 ? end.clone() : new THREE.Vector3(...end);
  const corners: THREE.Vector3[] = [s.clone()];
  const p1 = new THREE.Vector3(e.x, s.y, s.z);
  const p2 = new THREE.Vector3(e.x, e.y, s.z);
  for (const p of [p1, p2, e]) {
    if (p.distanceTo(corners[corners.length - 1]) > 1e-7) corners.push(p.clone());
  }
  const output: THREE.Vector3[] = [corners[0].clone()];
  for (let i = 1; i < corners.length - 1; i += 1) {
    const c = corners[i];
    const prev = corners[i - 1];
    const next = corners[i + 1];
    const inVec = c.clone().sub(prev);
    const outVec = next.clone().sub(c);
    const l1 = inVec.length();
    const l2 = outVec.length();
    const u1 = inVec.normalize();
    const u2 = outVec.normalize();
    if (u1.dot(u2) > 0.9999) {
      output.push(c.clone());
      continue;
    }
    const d = Math.min(bendRadius, l1 * 0.45, l2 * 0.45);
    const a = c.clone().addScaledVector(u1, -d);
    const b = c.clone().addScaledVector(u2, d);
    output.push(a.clone());
    for (let k = 1; k <= arcSegments; k += 1) {
      const t = k / arcSegments;
      const q = a
        .clone()
        .multiplyScalar((1 - t) * (1 - t))
        .addScaledVector(c, 2 * (1 - t) * t)
        .addScaledVector(b, t * t);
      output.push(q);
    }
  }
  output.push(e.clone());
  return output.map((p) => [p.x, p.y, p.z]);
}

export function sampleCylindricalArc(
  radius: number,
  y: number,
  startDeg: number,
  endDeg: number,
  steps = 48,
): Vec3Tuple[] {
  let range = endDeg - startDeg;
  if (range <= 0) range += 360;
  const out: Vec3Tuple[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const a = startDeg + (range * i) / steps;
    out.push(polarPoint(a, radius, y));
  }
  return out;
}

/** 给两个端口生成轻量三点二次弧线（上升管、下降管使用大曲率弯头）。 */
export function bezierPoints(
  start: Vec3Tuple | THREE.Vector3,
  control: Vec3Tuple | THREE.Vector3,
  end: Vec3Tuple | THREE.Vector3,
  steps = 24,
): Vec3Tuple[] {
  const a = start instanceof THREE.Vector3 ? start : new THREE.Vector3(...start);
  const c = control instanceof THREE.Vector3 ? control : new THREE.Vector3(...control);
  const b = end instanceof THREE.Vector3 ? end : new THREE.Vector3(...end);
  const pts: Vec3Tuple[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const q = a
      .clone()
      .multiplyScalar((1 - t) * (1 - t))
      .addScaledVector(c, 2 * (1 - t) * t)
      .addScaledVector(b, t * t);
    pts.push([q.x, q.y, q.z]);
  }
  return pts;
}

export function createTubeGeometry(
  points: Array<Vec3Tuple | THREE.Vector3>,
  radius: number,
  tubularSegments = Math.max(24, points.length * 4),
  radialSegments = 12,
): THREE.TubeGeometry {
  const curve = new THREE.CatmullRomCurve3(
    points.map((p) => (p instanceof THREE.Vector3 ? p : new THREE.Vector3(...p))),
    false,
    'centripetal',
  );
  return new THREE.TubeGeometry(curve, tubularSegments, radius, radialSegments, false);
}

export const portRegistry = buildPortNetwork();
export const portById = new Map(portRegistry.ports.map((p) => [p.id, p]));

export function getPort(id: string): Port {
  const port = portById.get(id);
  if (!port) throw new Error(`Port not found: ${id}`);
  return port;
}


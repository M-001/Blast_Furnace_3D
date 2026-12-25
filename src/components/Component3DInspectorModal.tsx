import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Canvas, useFrame } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { Activity, Box, Droplets, Eye, EyeOff, Flame, RotateCcw, Scissors, ShieldCheck, X } from 'lucide-react';
import { box, cylinder, merge, rod, torus, tubeFromPoints } from '../scene/buildGeometry';

export type Component3DInspectorKind = 'stave' | 'tuyere';

interface Props {
  kind: Component3DInspectorKind;
  onClose: () => void;
}

function TorusAxisX(radius: number, tubeRadius: number, x: number, y: number, z: number): THREE.BufferGeometry {
  return new THREE.TorusGeometry(radius, tubeRadius, 10, 36).rotateY(Math.PI / 2).translate(x, y, z);
}

/* ───────────────────────── Single stave 3D ───────────────────────── */

const STAVE = {
  width: 1.1,
  height: 1.46,
  thickness: 0.23,
  centerRadius: 8.2,
};

function createCurvedStaveGeometry(half: boolean, cutDepth: number): THREE.BufferGeometry {
  const outerR = STAVE.centerRadius + STAVE.thickness / 2;
  const innerR = STAVE.centerRadius - STAVE.thickness / 2;
  const arc = STAVE.width / STAVE.centerRadius;
  const endAngle = half ? 0.004 : arc / 2;
  const shape = new THREE.Shape();
  const steps = 26;
  for (let i = 0; i <= steps; i += 1) {
    const a = -arc / 2 + (i / steps) * (endAngle + arc / 2);
    if (i === 0) shape.moveTo(Math.sin(a) * outerR, Math.cos(a) * outerR);
    else shape.lineTo(Math.sin(a) * outerR, Math.cos(a) * outerR);
  }
  for (let i = steps; i >= 0; i -= 1) {
    const a = -arc / 2 + (i / steps) * (endAngle + arc / 2);
    shape.lineTo(Math.sin(a) * innerR, Math.cos(a) * innerR);
  }
  shape.closePath();
  const depth = STAVE.height * cutDepth;
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth,
    steps: 1,
    bevelEnabled: true,
    bevelThickness: 0.012,
    bevelSize: 0.012,
    bevelSegments: 2,
    curveSegments: 4,
  });
  geometry.rotateX(Math.PI / 2);
  geometry.translate(0, STAVE.height - depth / 2, -STAVE.centerRadius);
  geometry.computeVertexNormals();
  return geometry;
}

function FlowRing({ curve, phase, speed = 0.075 }: { curve: THREE.CatmullRomCurve3; phase: number; speed?: number }) {
  const ref = useRef<THREE.Mesh>(null);
  const zAxis = useMemo(() => new THREE.Vector3(0, 0, 1), []);
  useFrame(({ clock }) => {
    const mesh = ref.current;
    if (!mesh) return;
    const t = (phase + clock.elapsedTime * speed) % 1;
    mesh.position.copy(curve.getPointAt(t));
    mesh.quaternion.setFromUnitVectors(zAxis, curve.getTangentAt(t).normalize());
  });
  return (
    <mesh ref={ref}>
      <torusGeometry args={[0.052, 0.016, 8, 20]} />
      <meshStandardMaterial color="#e9fdff" emissive="#7fe8ff" emissiveIntensity={1.2} roughness={0.2} metalness={0.1} />
    </mesh>
  );
}

function StaveModel({
  mode,
  materialKind,
  flow,
}: {
  mode: 'solid' | 'ghost' | 'section';
  materialKind: 'copper' | 'iron';
  flow: boolean;
}) {
  const half = mode === 'section';
  const ghost = mode === 'ghost';
  const bodyGeometry = useMemo(() => createCurvedStaveGeometry(half, 1), [half]);
  useEffect(() => () => bodyGeometry.dispose(), [bodyGeometry]);

  const channelCurve = useMemo(() => {
    const xs = [-0.36, -0.12, 0.12, 0.36];
    const points: THREE.Vector3[] = [];
    // Inlet passes down from the top; up; down; up and out at the top.
    points.push(new THREE.Vector3(xs[0], 0.72, 0.02));
    points.push(new THREE.Vector3(xs[0], 0.48, 0.02));
    points.push(new THREE.Vector3(xs[0], -0.46, 0.02));
    points.push(new THREE.Vector3(xs[0] + 0.1, -0.57, 0.02));
    points.push(new THREE.Vector3(-0.24, -0.57, 0.02));
    points.push(new THREE.Vector3(xs[1], -0.47, 0.02));
    points.push(new THREE.Vector3(xs[1], 0.0, 0.02));
    points.push(new THREE.Vector3(xs[1], 0.47, 0.02));
    points.push(new THREE.Vector3(-0.01, 0.58, 0.02));
    points.push(new THREE.Vector3(0.11, 0.47, 0.02));
    points.push(new THREE.Vector3(xs[2], 0.0, 0.02));
    points.push(new THREE.Vector3(xs[2], -0.47, 0.02));
    points.push(new THREE.Vector3(0.23, -0.57, 0.02));
    points.push(new THREE.Vector3(xs[3] - 0.1, -0.57, 0.02));
    points.push(new THREE.Vector3(xs[3], -0.46, 0.02));
    points.push(new THREE.Vector3(xs[3], 0.47, 0.02));
    points.push(new THREE.Vector3(xs[3], 0.72, 0.02));
    return new THREE.CatmullRomCurve3(points, false, 'centripetal', 0.4);
  }, []);
  const channelGeometry = useMemo(() => new THREE.TubeGeometry(channelCurve, 180, 0.036, 10, false), [channelCurve]);
  useEffect(() => () => channelGeometry.dispose(), [channelGeometry]);

  const pipeGeos = useMemo(() => {
    const inlet = tubeFromPoints([[-0.36, 0.72, 0.02], [-0.36, 0.82, -0.07], [-0.36, 0.82, -0.31]], 0.045, 10, 22);
    const outlet = tubeFromPoints([[0.36, 0.72, 0.02], [0.36, 0.82, -0.07], [0.36, 0.82, -0.31]], 0.045, 10, 22);
    const bolts: THREE.BufferGeometry[] = [];
    for (const [bx, by] of [[-0.42, 0.55], [0.42, 0.55], [-0.42, -0.55], [0.42, -0.55]]) {
      bolts.push(rod([bx, by, -STAVE.thickness / 2 - 0.005], [bx, by, -STAVE.thickness / 2 - 0.095], 0.028, 12));
      bolts.push(cylinder(0.058, 0.058, 0.036, bx, by, -STAVE.thickness / 2 - 0.095, 16, Math.PI / 2));
    }
    return { inlet, outlet, bolts: merge(bolts) };
  }, []);
  useEffect(() => () => {
    pipeGeos.inlet.dispose();
    pipeGeos.outlet.dispose();
    pipeGeos.bolts.dispose();
  }, [pipeGeos]);

  const isCopper = materialKind === 'copper';
  const bodyColor = isCopper ? '#b8764c' : '#64727b';
  const grooveXs = [-0.33, -0.11, 0.11, 0.33];
  const brickXs = [-0.44, -0.22, 0, 0.22, 0.44];
  const visBrickXs = half ? brickXs.filter((x) => x <= 0.02) : brickXs;

  return (
    <group rotation={[0, 0.15, 0]}>
      <mesh name="stave_body" geometry={bodyGeometry} castShadow receiveShadow>
        <meshStandardMaterial
          color={bodyColor}
          metalness={isCopper ? 0.82 : 0.58}
          roughness={isCopper ? 0.34 : 0.55}
          transparent={ghost}
          opacity={ghost ? 0.22 : 1}
          depthWrite={!ghost}
          side={THREE.DoubleSide}
        />
      </mesh>
      {/* 热面燕尾镶砖沟槽与镶砖条 */}
      {!ghost && grooveXs.filter((x) => !half || x <= 0.02).map((x) => (
        <mesh key={`groove-${x}`} position={[x, 0, STAVE.thickness / 2 + 0.018]} castShadow>
          <boxGeometry args={[0.032, 1.29, 0.06]} />
          <meshStandardMaterial color="#2a1911" roughness={0.86} metalness={0.15} />
        </mesh>
      ))}
      {!ghost && visBrickXs.map((x) => (
        <mesh key={`brick-${x}`} position={[x, 0, STAVE.thickness / 2 + 0.055]} castShadow>
          <boxGeometry args={[0.15, 1.28, 0.07]} />
          <meshStandardMaterial color="#a77e62" roughness={0.9} metalness={0.04} />
        </mesh>
      ))}
      {/* 四流程内嵌蛇形水道 */}
      <mesh name="stave_channel" geometry={channelGeometry}>
        <meshStandardMaterial
          color="#39c9ed"
          emissive="#137da5"
          emissiveIntensity={flow ? 0.85 : 0.28}
          metalness={0.35}
          roughness={0.22}
          transparent
          opacity={ghost ? 0.85 : 1}
        />
      </mesh>
      {flow && Array.from({ length: 10 }, (_, i) => <FlowRing key={i} curve={channelCurve} phase={i / 10} />)}
      {/* 背面进出水接管、法兰与固定螺栓套 */}
      <mesh geometry={pipeGeos.inlet}>
        <meshStandardMaterial color="#42c9ef" metalness={0.42} roughness={0.28} />
      </mesh>
      <mesh geometry={pipeGeos.outlet}>
        <meshStandardMaterial color="#e19b58" metalness={0.42} roughness={0.3} />
      </mesh>
      <mesh geometry={pipeGeos.bolts}>
        <meshStandardMaterial color="#b9c2c9" metalness={0.8} roughness={0.3} />
      </mesh>
      {/* 后侧壳体肋板，增强侧视轮廓 */}
      {[-0.46, 0, 0.46].map((y) => (
        <mesh key={`rib-${y}`} position={[-0.1, y, -STAVE.thickness / 2 - 0.018]} castShadow>
          <boxGeometry args={[0.78, 0.055, 0.065]} />
          <meshStandardMaterial color={bodyColor} metalness={isCopper ? 0.8 : 0.55} roughness={0.4} />
        </mesh>
      ))}
    </group>
  );
}

/* ───────────────────────── Single tuyere 3D, 16 independent meshes ───────────────────────── */

interface TuyerePart {
  id: string;
  name: string;
  material: string;
  color: string;
  metalness: number;
  roughness: number;
  description: string;
  direction: [number, number, number];
  geometry: THREE.BufferGeometry;
}

function shiftTuyere(g: THREE.BufferGeometry): THREE.BufferGeometry {
  return g.translate(-8.1, -13.2, 0);
}

function buildTuyereParts(): TuyerePart[] {
  const shiftAll = (pts: Array<[number, number, number]>) => pts.map(([x, y, z]) => [x - 8.1, y - 13.2, z] as [number, number, number]);
  const steel = '#7e919d';
  const darkSteel = '#4c5d69';
  const copper = '#c47f4d';
  const water = '#3eaeca';

  const drop = shiftTuyere(merge([
    cylinder(0.43, 0.5, 0.95, 10.8, 17.38, 0, 20),
    cylinder(0.6, 0.6, 0.11, 10.8, 17.02, 0, 24),
  ]));
  const bellows = shiftTuyere(merge([
    torus(0.48, 0.065, 10.8, 17.17, 0, 8, 24),
    torus(0.48, 0.065, 10.8, 17.31, 0, 8, 24),
    torus(0.48, 0.065, 10.8, 17.45, 0, 8, 24),
    cylinder(0.56, 0.56, 0.09, 10.8, 16.98, 0, 24),
  ]));
  const goose = tubeFromPoints(shiftAll([
    [10.8, 16.62, 0], [10.67, 16.15, 0], [10.38, 15.64, 0], [9.93, 15.17, 0], [9.47, 14.78, 0], [9.08, 14.47, 0],
  ]), 0.38, 16, 36);
  const tieParts: THREE.BufferGeometry[] = [];
  for (const sz of [-0.43, 0.43]) {
    tieParts.push(rod([9.2, 15.05, sz], [7.72, 14.12, sz], 0.048, 8));
    tieParts.push(cylinder(0.09, 0.09, 0.25, 8.48, 14.55, sz, 10, 0, 0, -0.74));
    tieParts.push(cylinder(0.13, 0.13, 0.07, 9.2, 15.05, sz, 12));
  }
  const tieRods = shiftTuyere(merge(tieParts));
  const elbow = tubeFromPoints(shiftAll([
    [9.08, 14.47, 0], [8.63, 14.12, 0], [8.05, 13.76, 0], [7.6, 13.42, 0], [7.25, 13.2, 0],
  ]), 0.38, 16, 32);
  const peephole = shiftTuyere(merge([
    rod([8.16, 14.22, 0], [7.64, 15.0, 0], 0.095, 12),
    cylinder(0.17, 0.17, 0.15, 7.58, 15.08, 0, 16, 0, 0, 0.7),
  ]));
  const blowpipe = shiftTuyere(merge([
    cylinder(0.44, 0.56, 1.12, 7.42, 13.2, 0, 28, 0, 0, Math.PI / 2),
    TorusAxisX(0.58, 0.075, 6.96, 13.2, 0),
  ]));
  const lanceStart: [number, number, number] = [8.58, 14.58, 0.48];
  const lanceEnd: [number, number, number] = [6.56, 13.25, 0.08];
  const lanceMid = new THREE.Vector3((lanceStart[0] + lanceEnd[0]) / 2, (lanceStart[1] + lanceEnd[1]) / 2, (lanceStart[2] + lanceEnd[2]) / 2);
  const coalGun = shiftTuyere(merge([
    rod(lanceStart, lanceEnd, 0.075, 12),
    cylinder(0.16, 0.16, 0.28, lanceMid.x, lanceMid.y, lanceMid.z, 14),
    box(0.2, 0.2, 0.26, lanceMid.x, lanceMid.y + 0.12, lanceMid.z),
    tubeFromPoints([
      [8.58, 14.58, 0.48], [8.92, 14.86, 0.7], [8.63, 15.32, 0.96],
      [8.0, 15.42, 1.03], [7.42, 15.01, 0.94], [7.1, 14.58, 0.8],
    ], 0.065, 8, 26),
  ]));
  const bigFlangeParts: THREE.BufferGeometry[] = [TorusAxisX(0.98, 0.105, 7.36, 13.2, 0)];
  for (let i = 0; i < 8; i += 1) {
    const a = (i * Math.PI) / 4;
    bigFlangeParts.push(cylinder(0.065, 0.065, 0.14, 7.5, 13.2 + Math.sin(a) * 0.83, Math.cos(a) * 0.83, 8, 0, 0, Math.PI / 2));
  }
  const bigFlange = shiftTuyere(merge(bigFlangeParts));
  const bigSleeve = shiftTuyere(cylinder(0.58, 0.93, 1.48, 6.62, 13.2, 0, 32, 0, 0, Math.PI / 2, true));
  const mediumSleeve = shiftTuyere(cylinder(0.37, 0.56, 1.14, 6.48, 13.2, 0, 28, 0, 0, Math.PI / 2, true));
  const copperShell = shiftTuyere(merge([
    cylinder(0.31, 0.39, 0.94, 6.53, 13.2, 0, 28, 0, 0, Math.PI / 2, true),
    TorusAxisX(0.34, 0.052, 6.055, 13.2, 0),
  ]));
  const spiralPts: Array<[number, number, number]> = [];
  for (let i = 0; i <= 38; i += 1) {
    const t = i / 38;
    const a = t * Math.PI * 6.2;
    spiralPts.push([6.13 + t * 0.82, 13.2 + Math.cos(a) * 0.22, Math.sin(a) * 0.22]);
  }
  const spiralCore = shiftTuyere(tubeFromPoints(spiralPts, 0.042, 8, 56));
  const inletHose = shiftTuyere(tubeFromPoints([[7.12, 13.68, 0.1], [7.03, 14.06, 0.18], [6.9, 14.35, 0.28], [7.0, 14.68, 0.36]], 0.055, 8, 20));
  const returnHose = shiftTuyere(tubeFromPoints([[7.12, 13.68, -0.1], [7.0, 14.05, -0.2], [6.72, 14.35, -0.32], [6.52, 14.64, -0.4]], 0.055, 8, 20));
  const trunnion = shiftTuyere(merge([
    box(0.22, 0.52, 0.28, 7.3, 13.63, -0.53),
    box(0.22, 0.52, 0.28, 7.3, 13.63, 0.53),
    rod([7.15, 13.83, -0.72], [7.15, 13.83, 0.72], 0.13, 12),
    box(0.6, 0.16, 0.36, 7.6, 13.83, -0.4),
    box(0.6, 0.16, 0.36, 7.6, 13.83, 0.4),
  ]));

  return [
    { id: '01', name: '围管下接管', material: '耐热合金钢', color: steel, metalness: 0.6, roughness: 0.42, description: '从热风围管底部引出的鞍座短管，将高温热风送至每套风口的鹅颈入口。', direction: [0, 1, 0], geometry: drop },
    { id: '02', name: '波纹补偿器', material: '不锈钢波纹管', color: '#a8b9c5', metalness: 0.72, roughness: 0.28, description: '吸收围管与风口之间的热膨胀位移，降低接管热应力。', direction: [0, 1, 0], geometry: bellows },
    { id: '03', name: '鹅颈管', material: '耐热铸钢', color: steel, metalness: 0.56, roughness: 0.46, description: '由竖向下行转为径向送风的耐热弯管上段，内壁承受高温热风冲刷。', direction: [0.28, 1, 0], geometry: goose },
    { id: '04', name: '双拉紧螺杆与弹簧座', material: '合金钢', color: darkSteel, metalness: 0.62, roughness: 0.4, description: '成对拉杆及弹簧座把鹅颈弯管压紧在直吹管法兰上，保持接口密封。', direction: [-0.2, 1, 0], geometry: tieRods },
    { id: '05', name: '弯管', material: '耐热铸钢', color: steel, metalness: 0.56, roughness: 0.44, description: '鹅颈下段弯头，将热风由斜向逐渐导入水平直吹管轴线。', direction: [-0.72, 0.1, 0], geometry: elbow },
    { id: '06', name: '窥视孔总成', material: '钢 + 耐热石英', color: '#b06d53', metalness: 0.45, roughness: 0.34, description: '斜置观察孔与封盖，用于炉前查看回旋区火焰及料情。', direction: [0.1, 1, 0], geometry: peephole },
    { id: '07', name: '直吹管', material: '耐热铸钢', color: steel, metalness: 0.58, roughness: 0.44, description: '把热风、煤粉和富氧空气以高速吹入风口前端的锥形管段，带检修法兰。', direction: [-0.45, 0, 0], geometry: blowpipe },
    { id: '08', name: '喷煤枪总成', material: '耐磨合金钢 + 橡胶软管', color: '#3e4e57', metalness: 0.48, roughness: 0.55, description: '斜插进入直吹管前端的喷煤枪，含枪管、球阀与供煤金属软管。', direction: [0.34, 0.72, 0.62], geometry: coalGun },
    { id: '09', name: '大套安装法兰', material: '低合金高强钢', color: '#8797a1', metalness: 0.68, roughness: 0.36, description: '把整套风口固定在炉壳开口上，承受热应力与机械拉紧力。', direction: [-0.9, 0, 0], geometry: bigFlange },
    { id: '10', name: '风口大套', material: '耐热球墨铸铁', color: '#667780', metalness: 0.6, roughness: 0.48, description: '固定于大法兰内的第一层锥套，形成风口中套的安装基座。', direction: [-1.12, 0, 0], geometry: bigSleeve },
    { id: '11', name: '风口中套', material: '耐热合金铸钢', color: '#84939c', metalness: 0.62, roughness: 0.42, description: '介于大套与紫铜小套之间的同心锥套，可单独更换。', direction: [-1.38, 0, 0], geometry: mediumSleeve },
    { id: '12', name: '紫铜水冷小套外壳', material: '紫铜', color: copper, metalness: 0.84, roughness: 0.32, description: '直接面向炉缸回旋区的铜质水冷风口小套，热面呈圆弧收口。', direction: [-1.68, 0, 0], geometry: copperShell },
    { id: '13', name: '小套内部螺旋水冷腔芯体', material: '铜合金', color: '#d59257', metalness: 0.78, roughness: 0.3, description: '小套壁内的螺旋冷却水通道芯体，增加换热面积并带走热面热流。', direction: [-2.0, 0, 0], geometry: spiralCore },
    { id: '14', name: '进水软管', material: '不锈钢编制软管', color: '#3ca8c8', metalness: 0.45, roughness: 0.35, description: '把高压冷却水送入小套冷端的进水支管与接头。', direction: [0.15, 0.95, 0.88], geometry: inletHose },
    { id: '15', name: '回水软管', material: '不锈钢编制软管', color: '#3ca8c8', metalness: 0.45, roughness: 0.35, description: '将小套吸热后的回水带回回水环管并送去冷却塔。', direction: [0.15, 0.95, -0.88], geometry: returnHose },
    { id: '16', name: '耳轴吊挂支架', material: '钢板焊接件', color: '#5b6c77', metalness: 0.58, roughness: 0.45, description: '两侧耳轴与吊挂横梁组成拆装支架，用于风口检修时支承与吊运。', direction: [0.4, -0.9, 0], geometry: trunnion },
  ];
}

function TuyereModel({
  parts,
  explode,
  hovered,
  selected,
  onHover,
  onSelect,
}: {
  parts: TuyerePart[];
  explode: number;
  hovered: number | null;
  selected: number | null;
  onHover: (index: number | null) => void;
  onSelect: (index: number) => void;
}) {
  const refs = useRef<Array<THREE.Mesh | null>>([]);
  const tmp = useMemo(() => new THREE.Vector3(), []);
  useFrame(() => {
    if (typeof window === 'undefined') return;
    const centers: number[][] = [];
    let count = 0;
    for (const mesh of refs.current) {
      if (!mesh) continue;
      count += 1;
      mesh.updateWorldMatrix(true, false);
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      mesh.geometry.boundingBox?.getCenter(tmp);
      tmp.applyMatrix4(mesh.matrixWorld);
      centers.push([tmp.x, tmp.y, tmp.z]);
    }
    (window as unknown as { __inspectorDebug?: unknown }).__inspectorDebug = {
      kind: 'tuyere',
      partCount: count,
      centers,
      explode,
    };
  });
  return (
    <group>
      <group scale={0.62} position={[0, 0.12, 0]}>
        {parts.map((part, index) => {
          const highlighted = selected === index || hovered === index;
          const d = part.direction;
          const spread = explode * 1.95;
          return (
            <mesh
              key={part.id}
              ref={(mesh) => { refs.current[index] = mesh; }}
              name={part.name}
              geometry={part.geometry}
              position={[d[0] * spread, d[1] * spread, d[2] * spread]}
              castShadow
              receiveShadow
              onPointerOver={(event) => { event.stopPropagation(); onHover(index); }}
              onPointerOut={(event) => { event.stopPropagation(); onHover(null); }}
              onClick={(event) => { event.stopPropagation(); onSelect(index); }}
            >
              <meshStandardMaterial
                color={part.color}
                metalness={part.metalness}
                roughness={part.roughness}
                side={THREE.DoubleSide}
                emissive={highlighted ? '#ffb44d' : '#000000'}
                emissiveIntensity={highlighted ? 0.75 : 0}
              />
            </mesh>
          );
        })}
      </group>
    </group>
  );
}

/* ───────────────────────── Modal shell ───────────────────────── */

function StaveStage({ mode, materialKind, flow }: { mode: 'solid' | 'ghost' | 'section'; materialKind: 'copper' | 'iron'; flow: boolean }) {
  return (
    <Canvas
      shadows="percentage"
      dpr={[1, 2]}
      camera={{ position: [2.4, 1.7, 3.4], fov: 36, near: 0.05, far: 80 }}
      gl={{ antialias: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' }}
      onCreated={({ gl }) => gl.setClearColor('#08131c', 1)}
    >
      <ambientLight intensity={0.55} color="#c7d8e8" />
      <hemisphereLight args={['#e7f4ff', '#1d2a35', 0.9]} />
      <directionalLight position={[2.5, 3.5, 4]} intensity={2.25} color="#fff2df" castShadow />
      <directionalLight position={[-3, 1.5, -2.5]} intensity={1.05} color="#63b9ff" />
      <pointLight position={[0, 0.4, 1.2]} intensity={0.95} color="#72e6ff" distance={5} />
      <StaveModel mode={mode} materialKind={materialKind} flow={flow} />
      <OrbitControls makeDefault enableDamping dampingFactor={0.08} target={[0, 0, 0]} minDistance={1.4} maxDistance={8} />
    </Canvas>
  );
}

function TuyereStage({ parts, explode, hovered, selected, onHover, onSelect }: { parts: TuyerePart[]; explode: number; hovered: number | null; selected: number | null; onHover: (i: number | null) => void; onSelect: (i: number) => void }) {
  return (
    <Canvas
      shadows="percentage"
      dpr={[1, 2]}
      camera={{ position: [5.1, 3.8, 8.2], fov: 38, near: 0.05, far: 80 }}
      gl={{ antialias: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' }}
      onCreated={({ gl }) => gl.setClearColor('#08131c', 1)}
    >
      <ambientLight intensity={0.55} color="#c7d8e8" />
      <hemisphereLight args={['#e7f4ff', '#1d2a35', 0.95]} />
      <directionalLight position={[4, 6, 5]} intensity={2.1} color="#fff2df" castShadow />
      <directionalLight position={[-3, 2.5, -3]} intensity={0.95} color="#67b8ff" />
      <TuyereModel parts={parts} explode={explode} hovered={hovered} selected={selected} onHover={onHover} onSelect={onSelect} />
      <OrbitControls makeDefault enableDamping dampingFactor={0.08} target={[0, 1.45, 0]} minDistance={2} maxDistance={16} />
    </Canvas>
  );
}

export function Component3DInspectorModal({ kind, onClose }: Props) {
  const [staveMode, setStaveMode] = useState<'solid' | 'ghost' | 'section'>('section');
  const [materialKind, setMaterialKind] = useState<'copper' | 'iron'>('copper');
  const [flow, setFlow] = useState(true);
  const [showDims, setShowDims] = useState(true);
  const [explode, setExplode] = useState(0.42);
  const [hovered, setHovered] = useState<number | null>(null);
  const [selected, setSelected] = useState(0);
  const parts = useMemo(() => buildTuyereParts(), []);
  const currentPart = parts[hovered ?? selected] ?? parts[0];

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => () => {
    const w = window as unknown as { __inspectorDebug?: unknown };
    delete w.__inspectorDebug;
  }, []);

  useEffect(() => () => {
    for (const part of parts) part.geometry.dispose();
  }, [parts]);

  const modal = (
    <div className="modal-backdrop c3d-backdrop" role="presentation" onMouseDown={onClose}>
      <section
        className="component3d-modal"
        role="dialog"
        aria-modal="true"
        aria-label={kind === 'stave' ? '单块冷却壁三维内部水道检视' : '单套风口16零件三维拆解检视'}
        data-testid="component3d-modal"
        data-kind={kind}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="modal-head">
          <div>
            <div className="panel-kicker">{kind === 'stave' ? 'SINGLE STAVE / 3D INTERNAL WATER CIRCUIT' : 'TUYERE ASSEMBLY / 16-PART 3D EXPLODED VIEW'}</div>
            <h2>
              {kind === 'stave' ? <Droplets size={20} /> : <Flame size={20} />}
              {kind === 'stave' ? '单块冷却壁 · 三维内部水道检视' : '单套风口 · 16 零件三维拆解检视'}
            </h2>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="关闭三维检视弹窗"><X size={18} /></button>
        </header>

        {kind === 'stave' ? (
          <div className="c3d-body">
            <div className="c3d-main">
              <div className="c3d-toolbar">
                <div className="c3d-seg" role="group" aria-label="冷却壁显示模式">
                  <button type="button" className={staveMode === 'ghost' ? 'active' : ''} aria-pressed={staveMode === 'ghost'} onClick={() => setStaveMode('ghost')}><Eye size={13} /> 外壳半透明透视</button>
                  <button type="button" className={staveMode === 'section' ? 'active' : ''} aria-pressed={staveMode === 'section'} onClick={() => setStaveMode('section')}><Scissors size={13} /> 纵向三维剖开</button>
                  <button type="button" className={staveMode === 'solid' ? 'active' : ''} aria-pressed={staveMode === 'solid'} onClick={() => setStaveMode('solid')}><Box size={13} /> 完整闭合</button>
                </div>
                <div className="c3d-seg">
                  <button type="button" className={materialKind === 'copper' ? 'active' : ''} aria-pressed={materialKind === 'copper'} onClick={() => setMaterialKind('copper')}>铜冷却壁</button>
                  <button type="button" className={materialKind === 'iron' ? 'active' : ''} aria-pressed={materialKind === 'iron'} onClick={() => setMaterialKind('iron')}>铸铁冷却壁</button>
                </div>
                <button type="button" className={`stave-toggle${flow ? ' active' : ''}`} aria-pressed={flow} onClick={() => setFlow(!flow)}><Activity size={13} /> 动态水流方向指示</button>
                <button type="button" className={`stave-toggle${showDims ? ' active' : ''}`} aria-pressed={showDims} onClick={() => setShowDims(!showDims)}><EyeOff size={13} /> 三维尺寸标注</button>
              </div>
              <div className="c3d-stage" data-testid="stave-canvas-wrap">
                <StaveStage mode={staveMode} materialKind={materialKind} flow={flow} />
                {showDims && (
                  <div className="c3d-dims-overlay" data-testid="stave-dims" aria-label="三维尺寸标注">
                    <span className="c3d-dim c3d-dim-top">弧宽 1,100 mm</span>
                    <span className="c3d-dim c3d-dim-right">高 1,450 mm</span>
                    <span className="c3d-dim c3d-dim-bottom">厚 230 mm · 4 流程</span>
                  </div>
                )}
                <div className="c3d-stage-hint">左键拖动旋转 · 滚轮缩放 · 右键平移</div>
              </div>
              <p className="c3d-caption">真实 Three.js 三维网格：弧面厚壁冷却壁外壳、热面燕尾沟槽与镶砖条、内部四流程 <code>TubeGeometry</code> 蛇形圆管水道、动态流向指示环及背面进出水接管。</p>
            </div>
            <aside className="c3d-aside">
              <div className="c3d-badge"><Droplets size={17} /><div><span>布置规模</span><strong>516 块 / 560 槽位</strong></div></div>
              <dl>
                <div><dt>炉段</dt><dd>炉缸、炉腹、炉腰、炉身</dd></div>
                <div><dt>本体材质</dt><dd>炉腹/炉腰：铜冷却壁；炉缸/炉身：铸铁冷却壁</dd></div>
                <div><dt>本体厚度</dt><dd>220 / 240 / 250 mm</dd></div>
                <div><dt>水道形式</dt><dd>嵌入式四流程蛇形圆管（DN50 示意）</dd></div>
                <div><dt>冷却介质</dt><dd>高压软水 / 除盐水，闭路循环</dd></div>
                <div><dt>每组接口</dt><dd>1 进 1 出，独立阀门与流量计</dd></div>
                <div><dt>周向分块</dt><dd>40 列 × 14 行（风口/出铁口处实开孔）</dd></div>
              </dl>
              <div className="c3d-legend"><span><i className="cool" /> 进水（冷）</span><span><i className="warm" /> 回水（热）</span></div>
              <div className="c3d-note"><ShieldCheck size={14} /><p>可切换透视/剖开/闭合三种视图，360° 检查水道在壁体内的空间走向。尺寸为教学示意，制造以设备厂家水冷计算为准。</p></div>
              <button type="button" className="ghost-wide" onClick={() => { setStaveMode('section'); setFlow(true); setShowDims(true); }}>
                <RotateCcw size={13} /> 恢复纵向剖开视图
              </button>
            </aside>
          </div>
        ) : (
          <div className="c3d-body">
            <div className="c3d-main">
              <div className="c3d-toolbar c3d-tuyere-toolbar">
                <label className="c3d-explode-label" htmlFor="tuyere-explode">
                  <span>拆解距离</span>
                  <strong>{Math.round(explode * 100)}%</strong>
                </label>
                <input
                  id="tuyere-explode"
                  data-testid="tuyere-explode-range"
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={Math.round(explode * 100)}
                  aria-label="风口拆解距离滑块"
                  onChange={(event) => setExplode(Number(event.target.value) / 100)}
                  style={{ flex: 1, accentColor: '#f0b35e' }}
                />
                <button type="button" className="stave-toggle" onClick={() => { setExplode(0); setSelected(0); }}><RotateCcw size={13} /> 复原装配</button>
                <button type="button" className="stave-toggle active" onClick={() => setExplode(1)}>完全展开</button>
              </div>
              <div className="c3d-stage" data-testid="tuyere-canvas-wrap">
                <TuyereStage parts={parts} explode={explode} hovered={hovered} selected={selected} onHover={setHovered} onSelect={setSelected} />
                <div className="c3d-stage-hint">左键拖动旋转 · 滚轮缩放 · 悬停或点击零件查看名称、材质与功能</div>
              </div>
              <p className="c3d-caption">风口子零件为 16 个独立 <code>THREE.Mesh</code> 节点，按竖向鹅颈轴、径向直吹管轴与斜向喷煤枪轴分离；拖动滑块可观察真实空间装配关系。</p>
            </div>
            <aside className="c3d-aside">
              <div className="c3d-badge"><Flame size={17} /><div><span>当前悬停/选中</span><strong>{currentPart.id} · {currentPart.name}</strong></div></div>
              <div className="c3d-part-grid" role="list" aria-label="风口16个零件">
                {parts.map((part, index) => (
                  <button
                    type="button"
                    role="listitem"
                    key={part.id}
                    className={`c3d-part-chip${index === selected ? ' selected' : ''}${index === hovered ? ' hovered' : ''}`}
                    onClick={() => setSelected(index)}
                    onMouseEnter={() => setHovered(index)}
                    onMouseLeave={() => setHovered(null)}
                    aria-label={`${part.id} ${part.name}`}
                  >
                    <b>{part.id}</b>{part.name}
                  </button>
                ))}
              </div>
              <div className="c3d-part-detail" data-testid="tuyere-part-detail">
                <dl>
                  <div><dt>零件</dt><dd>{currentPart.id} · {currentPart.name}</dd></div>
                  <div><dt>材质</dt><dd>{currentPart.material}</dd></div>
                  <div><dt>功能</dt><dd>{currentPart.description}</dd></div>
                </dl>
              </div>
              <div className="c3d-note"><ShieldCheck size={13} /><p>全部 16 个零件拥有独立网格节点；拆解距离 0% 为装配位置，100% 沿装配轴线完全展开。悬停或点击任一零件可高亮。</p></div>
              <button type="button" className="ghost-wide" onClick={() => setExplode(0.42)}><RotateCcw size={13} /> 恢复推荐拆解距离 42%</button>
            </aside>
          </div>
        )}
      </section>
    </div>
  );

  return createPortal(modal, document.body);
}

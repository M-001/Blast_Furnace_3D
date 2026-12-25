import { ELEVATION, FURNACE_AZIMUTH } from './furnaceParams';

const deg = Math.PI / 180;

/** 钢板—皮带系统：180°（−X）上料，最高点位于顶部框架以内。 */
export const BELT_CONVEYOR = {
  angle: 180,
  tailX: -140,
  tailY: 12.0,
  headX: -4.6,
  headY: 56.5,
  beltWidth: 1.65,
  trussDepth: 0.95,
  trussWidth: 1.75,
  supportXs: [-132, -116, -100, -84, -68, -52, -36, -20],
  startX: -139.2,
  endX: -5.8,
  z: 0,
  dischargeX: -1.2,
  dischargeY: 57.6,
  hopperTopY: 63.2,
  hopperBottomY: 57.6,
} as const;

export function beltHeightAtX(x: number): number {
  const t = (x - BELT_CONVEYOR.tailX) / (BELT_CONVEYOR.headX - BELT_CONVEYOR.tailX);
  return BELT_CONVEYOR.tailY + (BELT_CONVEYOR.headY - BELT_CONVEYOR.tailY) * Math.min(1, Math.max(0, t));
}

export function beltPitchDeg(): number {
  return (Math.atan2(BELT_CONVEYOR.headY - BELT_CONVEYOR.tailY, BELT_CONVEYOR.headX - BELT_CONVEYOR.tailX) * 180) / Math.PI;
}

/** 无料钟炉顶：受料斗 → 上下密封阀 → 料罐 → 齿轮箱 → 旋转溜槽。 */
export const TOP_CHARGING = {
  receivingHopper: { x: 0, z: 0, yBottom: 58.0, yTop: 63.0, radiusBottom: 0.5, radiusTop: 2.15 },
  switchChute: { x: 0, z: 0, y: 54.8, yTop: 57.8, length: 7.8 },
  hopperYBottom: 46.2,
  hopperYTop: 53.8,
  hopperZ: 2.2,
  hopperRadius: 1.55,
  throatPipe: { x: 0, z: 0, yBottom: 41.2, yTop: 45.8, radius: 0.72 },
  upperSealValveY: 54.35,
  lowerSealValveY: 45.95,
  flowValveY: 45.35,
  gearbox: { yCenter: 43.55, radius: 1.3, height: 2.15 },
  motor: { x: 1.8, y: 44.4, z: 0.45, radius: 0.36, length: 1.1 },
  distributor: { yTop: 41.2, yPivot: 38.4, chuteLength: 4.85, tiltDeg: 34 },
  hydraulicRods: 4,
} as const;

/** 炉顶五通球、四根上升管、下降管与重力除尘器。 */
export const GAS_SYSTEM = {
  penthouseCenterY: ELEVATION.penthouseCenter,
  penthouseRadius: 3.2,
  riserRadius: 0.82,
  downcomerRadius: 1.02,
  downcomerControlPoints: [
    [4.3, 74.9, 0],
    [8.8, 70.8, 0],
    [13.2, 64.9, 0],
    [17.4, 56.5, 0],
    [22.6, 47.2, 0],
    [28.4, 40.1, 0],
    [33.1, 36.2, 0],
    [35.15, 34.65, 0],
    [36.0, 33.8, 0],
  ] as Array<[number, number, number]>,
  downcomerSupports: [64.5, 55, 45.5, 37.5],
  riserValvesY: [42.8, 57.5, 73.4] as const,
  dustCatcher: {
    x: 36,
    z: 0,
    radius: 3.0,
    shellBottomY: 13.8,
    shellTopY: 30.5,
    topConeTopY: 33.8,
    topOpeningRadius: 1.15,
    bottomConeBottomY: 10.0,
    bottomOpeningRadius: 0.42,
    supportCount: 4,
    outletY: 27.8,
    outletAngleDeg: 90,
  },
  externalGasMain: {
    startY: 27.8,
    startZ: 2.65,
    endZ: 46,
    radius: 0.72,
  },
  dustValveY: 8.8,
} as const;

/** 主热风围管与热风总管。 */
export const HOT_BLAST = {
  bustleY: 18.2,
  bustleRadius: 10.8,
  bustlePipeRadius: 1.05,
  bustleSupportCount: 12,
  inletAngle: 340,
  coldBlastMainRadius: 1.02,
  mainEndRadius: 27,
  valveDistance: 3.2,
  verticalMainTopY: 18.2,
} as const;

/** 炉顶四柱框架、天车与检修平台。 */
export const TOP_FRAME = {
  columnXZ: 13,
  columnBottom: 0.55,
  columnTop: ELEVATION.topFrameTop,
  columnSize: 1.48,
  columnAngles: [45, 135, 225, 315] as const,
  ringBeamYs: [40.2, 48.4, 57.2, ELEVATION.topFrameTop] as const,
  braceBays: [
    [40.2, 48.4],
    [48.4, 57.2],
    [57.2, 66.5],
  ] as Array<[number, number]>,
  platformRadius: 7.0,
  platformWidth: 1.9,
  topDeckY: ELEVATION.topFrameTop,
  craneGirderY: ELEVATION.craneBeam,
  craneX: 4.2,
  craneSpan: 26,
  craneBridgeTrolleyX: 3.2,
  craneHookY: 63.4,
  elevator: { x: 10.4, z: 10.4, width: 2.15, depth: 2.35, bottomY: 4.0, topY: 66.5, doorAngle: -135 },
} as const;

export interface PlatformBand {
  id: string;
  label: string;
  y: number;
  rInner: number;
  rOuter: number;
  deck: number;
  angleStart?: number;
  angleLength?: number;
  railingInner?: boolean;
  railingOuter?: boolean;
  systems: string[];
}

/** 环形检修平台标高与净宽（rOuter - rInner 即净宽）。 */
export const PLATFORMS: PlatformBand[] = [
  { id: 'tuyere-platform', label: '风口平台', y: ELEVATION.tuyerePlatform, rInner: 8.28, rOuter: 9.78, deck: 0.14, railingOuter: true, systems: ['hot_blast', 'furnace_body'] },
  { id: 'bustle-platform', label: '热风围管检修平台', y: 20.4, rInner: 8.2, rOuter: 10.0, deck: 0.14, railingOuter: true, systems: ['furnace_body', 'hot_blast'] },
  { id: 'shaft-platform', label: '炉身中部检修平台', y: 29.0, rInner: 7.25, rOuter: 8.9, deck: 0.13, railingOuter: true, systems: ['furnace_body'] },
  { id: 'top-deck', label: '炉顶工作平台', y: ELEVATION.throatTop, rInner: 3.05, rOuter: 7.12, deck: 0.17, railingOuter: true, railingInner: true, systems: ['furnace_body', 'top_charging'] },
  { id: 'charging-platform', label: '炉顶上料检修平台', y: 50.0, rInner: 3.55, rOuter: 7.1, deck: 0.14, railingOuter: true, systems: ['top_charging'] },
  { id: 'frame-platform', label: '框架顶操作平台', y: ELEVATION.topFrameTop, rInner: 3.25, rOuter: 11.95, deck: 0.18, angleStart: 0, angleLength: Math.PI * 2, railingOuter: true, systems: ['steel_structure'] },
];

/** 双出铁场：4 出铁口 → 4 支沟 → 南北两条主铁沟。 */
export const CASTHOUSE = {
  tapholeAngles: FURNACE_AZIMUTH.tapholeDeg,
  runnerStartRadius: 8.25,
  runnerEndRadius: 15.4,
  runnerStartY: 10.12,
  runnerEndY: 9.35,
  mainRadius: 15.9,
  mainY: 9.2,
  mainAngles: [
    [60, 120],
    [240, 300],
  ] as Array<[number, number]>,
  roofAngleWidthDeg: 80,
  roofCenterRadius: 12.2,
  roofEaveY: 16.2,
  roofRidgeY: 18.3,
  roofHalfLength: 10.4,
  roofHalfDepth: 6.0,
  canopyCenterZ: 11.0,
  supportAngles: [45, 90, 135, 225, 270, 315] as const,
  supportRadius: 18.2,
  supportBottomY: 0.2,
  platformY: ELEVATION.casthousePlatformTop,
  platformRadius: 11.0,
} as const;

export const FOUNDATION = {
  ringInnerRadius: 3.6,
  ringOuterRadius: 11.6,
  topY: ELEVATION.foundationTop,
  buttressCount: 8,
  pedestalSize: 2.4,
  pedestalHeight: 1.2,
  groundPadSize: 74,
} as const;

export const ELEVATOR = TOP_FRAME.elevator;

export function polar2(angleDeg: number, radius: number): [number, number] {
  const a = angleDeg * deg;
  return [Math.cos(a) * radius, Math.sin(a) * radius];
}

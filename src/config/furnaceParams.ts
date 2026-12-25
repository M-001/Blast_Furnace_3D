export type SegmentKey = 'throat' | 'shaft' | 'belly' | 'bosh' | 'hearth';
export type LayerKey =
  | 'steel_shell'
  | 'ramming_fill'
  | 'cooling_stave'
  | 'refractory_brick'
  | 'carbon_brick'
  | 'ceramic_cup';
export type SystemKey =
  | 'furnace_body'
  | 'top_charging'
  | 'belt_conveyor'
  | 'gas_system'
  | 'hot_blast'
  | 'cooling_water'
  | 'casthouse'
  | 'steel_structure'
  | 'foundation';

export interface ElevationChain {
  ground: number;
  foundationTop: number;
  bottomTop: number;
  hearthInnerFloor: number;
  tapHole: number;
  casthousePlatformBottom: number;
  casthousePlatformTop: number;
  tuyerePlatform: number;
  tuyereCenter: number;
  hearthTop: number;
  boshTop: number;
  bustleCenter: number;
  bellyTop: number;
  shaftTop: number;
  throatTop: number;
  topRoofTop: number;
  topFrameTop: number;
  craneBeam: number;
  penthouseCenter: number;
  stackTop: number;
}

/** 全炉统一标高链，单位 m。 */
export const ELEVATION: ElevationChain = {
  ground: 0,
  foundationTop: 4.0,
  bottomTop: 8.5,
  hearthInnerFloor: 8.5,
  tapHole: 10.5,
  casthousePlatformBottom: 9.2,
  casthousePlatformTop: 10.0,
  tuyerePlatform: 12.0,
  tuyereCenter: 13.2,
  hearthTop: 13.7,
  boshTop: 17.2,
  bustleCenter: 18.2,
  bellyTop: 19.6,
  shaftTop: 37.4,
  throatTop: 39.6,
  topRoofTop: 41.8,
  topFrameTop: 66.5,
  craneBeam: 68.0,
  penthouseCenter: 76.5,
  stackTop: 90.0,
};

export const FURNACE_AZIMUTH = {
  steelColumnsDeg: [45, 135, 225, 315] as const,
  tapholeDeg: [60, 120, 240, 300] as const,
  beltDeg: 180,
  downcomerDeg: 0,
  hotBlastInletDeg: 340,
  riserDeg: [45, 135, 225, 315] as const,
  tuyereCount: 32,
  tuyereStartDeg: 5.625,
  tuyereStepDeg: 11.25,
};

export interface RawLayerSpec {
  layer: LayerKey;
  label: string;
  material: string;
  /** 径向厚度：底部 / 顶部，允许随炉身锥度变化。 */
  bottom: number;
  top: number;
}

export interface StaveRowSpec {
  yBottom: number;
  yTop: number;
}

export interface SegmentSpec {
  key: SegmentKey;
  label: string;
  code: string;
  yBottom: number;
  yTop: number;
  rBottom: number;
  rTop: number;
  angleDeg?: number;
  layers: RawLayerSpec[];
  stave?: {
    columns: number;
    material: 'copper' | 'iron';
    rows: StaveRowSpec[];
  };
}

/**
 * 径向厚度由内向外累加。厚度链不是统一的“外扩”，而是严格按炉段材质变化。
 * 炉缸外半径 8.10 m，炉腹上端 7.39 m，炉腰 7.49 m，炉身 7.60→5.10 m，炉喉 5.045 m。
 */
export const FURNACE_SEGMENTS: SegmentSpec[] = [
  {
    key: 'hearth',
    label: '炉缸',
    code: 'HEARTH',
    yBottom: 8.5,
    yTop: 13.7,
    rBottom: 6.2,
    rTop: 6.2,
    layers: [
      { layer: 'ceramic_cup', label: '陶瓷杯', material: 'ceramic', bottom: 0.35, top: 0.35 },
      { layer: 'carbon_brick', label: '微孔炭砖', material: 'carbon', bottom: 1.15, top: 1.15 },
      { layer: 'cooling_stave', label: '炉缸冷却壁', material: 'stave_iron', bottom: 0.25, top: 0.25 },
      { layer: 'ramming_fill', label: '填缝捣打料', material: 'fill', bottom: 0.08, top: 0.08 },
      { layer: 'steel_shell', label: '炉缸钢壳', material: 'steel_shell', bottom: 0.07, top: 0.07 },
    ],
    stave: {
      columns: 40,
      material: 'iron',
      rows: [
        { yBottom: 8.95, yTop: 10.08 },
        { yBottom: 10.12, yTop: 11.25 },
        { yBottom: 11.29, yTop: 12.42 },
        { yBottom: 12.46, yTop: 13.59 },
      ],
    },
  },
  {
    key: 'bosh',
    label: '炉腹',
    code: 'BOSH',
    yBottom: 13.7,
    yTop: 17.2,
    rBottom: 6.2,
    rTop: 6.9,
    layers: [
      { layer: 'refractory_brick', label: '薄衬镶砖', material: 'refractory', bottom: 0.15, top: 0.15 },
      { layer: 'cooling_stave', label: '铜冷却壁', material: 'stave_copper', bottom: 0.22, top: 0.22 },
      { layer: 'ramming_fill', label: '捣打填充层', material: 'fill', bottom: 0.06, top: 0.06 },
      { layer: 'steel_shell', label: '炉腹钢壳', material: 'steel_shell', bottom: 0.06, top: 0.06 },
    ],
    stave: {
      columns: 40,
      material: 'copper',
      rows: [
        { yBottom: 13.86, yTop: 15.43 },
        { yBottom: 15.5, yTop: 17.08 },
      ],
    },
  },
  {
    key: 'belly',
    label: '炉腰',
    code: 'BELLY',
    yBottom: 17.2,
    yTop: 19.6,
    rBottom: 6.9,
    rTop: 6.9,
    layers: [
      { layer: 'refractory_brick', label: '炉腰耐火砖', material: 'refractory', bottom: 0.25, top: 0.25 },
      { layer: 'cooling_stave', label: '炉腰铜冷却壁', material: 'stave_copper', bottom: 0.22, top: 0.22 },
      { layer: 'ramming_fill', label: '捣打填充层', material: 'fill', bottom: 0.06, top: 0.06 },
      { layer: 'steel_shell', label: '炉腰钢壳', material: 'steel_shell', bottom: 0.06, top: 0.06 },
    ],
    stave: {
      columns: 40,
      material: 'copper',
      rows: [
        { yBottom: 17.3, yTop: 18.4 },
        { yBottom: 18.47, yTop: 19.52 },
      ],
    },
  },
  {
    key: 'shaft',
    label: '炉身',
    code: 'SHAFT',
    yBottom: 19.6,
    yTop: 37.4,
    rBottom: 6.9,
    rTop: 4.5,
    layers: [
      { layer: 'refractory_brick', label: '炉身耐火砖', material: 'refractory', bottom: 0.35, top: 0.25 },
      { layer: 'cooling_stave', label: '铸铁冷却壁', material: 'stave_iron', bottom: 0.24, top: 0.24 },
      { layer: 'ramming_fill', label: '捣打填充层', material: 'fill', bottom: 0.06, top: 0.06 },
      { layer: 'steel_shell', label: '炉身钢壳', material: 'steel_shell', bottom: 0.05, top: 0.05 },
    ],
    stave: {
      columns: 40,
      material: 'iron',
      rows: [
        { yBottom: 19.78, yTop: 22.62 },
        { yBottom: 22.72, yTop: 25.56 },
        { yBottom: 25.66, yTop: 28.5 },
        { yBottom: 28.6, yTop: 31.44 },
        { yBottom: 31.54, yTop: 34.38 },
        { yBottom: 34.48, yTop: 37.3 },
      ],
    },
  },
  {
    key: 'throat',
    label: '炉喉',
    code: 'THROAT',
    yBottom: 37.4,
    yTop: 39.6,
    rBottom: 4.5,
    rTop: 4.5,
    layers: [
      { layer: 'refractory_brick', label: '炉喉钢砖保护板 + 背衬', material: 'refractory', bottom: 0.45, top: 0.45 },
      { layer: 'ramming_fill', label: '炉喉填料', material: 'fill', bottom: 0.05, top: 0.05 },
      { layer: 'steel_shell', label: '炉喉钢壳', material: 'steel_shell', bottom: 0.045, top: 0.045 },
    ],
  },
];

export const SEGMENT_LABELS: Record<SegmentKey, string> = {
  throat: '炉喉',
  shaft: '炉身',
  belly: '炉腰',
  bosh: '炉腹',
  hearth: '炉缸',
};

export const LAYER_LABELS: Record<LayerKey, string> = {
  steel_shell: '钢制炉壳',
  ramming_fill: '捣打填充层',
  cooling_stave: '冷却壁',
  refractory_brick: '耐火砖内衬',
  carbon_brick: '微孔炭砖',
  ceramic_cup: '陶瓷杯 / 垫层',
};

export const SYSTEM_LABELS: Record<SystemKey, string> = {
  furnace_body: '高炉本体',
  top_charging: '无料钟炉顶系统',
  belt_conveyor: '上料皮带系统',
  gas_system: '炉顶煤气系统',
  hot_blast: '热风及风口系统',
  cooling_water: '冷却水管道系统',
  casthouse: '南北双出铁场系统',
  steel_structure: '四柱框架与检修设施',
  foundation: '钢筋混凝土基础',
};

export interface FurnaceOpening {
  id: string;
  kind: 'tuyere' | 'taphole';
  theta: number;
  y: number;
  radius: number;
  halfAngleDeg: number;
}

export const FURNACE_OPENINGS: FurnaceOpening[] = [
  ...Array.from({ length: FURNACE_AZIMUTH.tuyereCount }, (_, i) => ({
    id: `Tuyere_${String(i + 1).padStart(2, '0')}`,
    kind: 'tuyere' as const,
    theta: FURNACE_AZIMUTH.tuyereStartDeg + i * FURNACE_AZIMUTH.tuyereStepDeg,
    y: ELEVATION.tuyereCenter,
    radius: 0.34,
    halfAngleDeg: 5.2,
  })),
  ...FURNACE_AZIMUTH.tapholeDeg.map((theta, i) => ({
    id: `TapHole_${i + 1}`,
    kind: 'taphole' as const,
    theta,
    y: ELEVATION.tapHole,
    radius: 0.42,
    halfAngleDeg: 5.4,
  })),
];

export interface BottomLayerSpec {
  id: string;
  label: string;
  layer: LayerKey;
  material: string;
  yBottom: number;
  yTop: number;
  radius: number;
}

/** 炉底 4.5 m 多层结构：由下向上堆叠。 */
export const BOTTOM_LAYERS: BottomLayerSpec[] = [
  { id: 'bottom_plate', label: '底板及水冷管层', layer: 'steel_shell', material: 'steel_shell', yBottom: 4.0, yTop: 4.6, radius: 8.55 },
  { id: 'bottom_firebrick', label: '炉底耐火砖层', layer: 'refractory_brick', material: 'refractory', yBottom: 4.6, yTop: 5.3, radius: 8.18 },
  { id: 'bottom_carbon', label: '炉底多层炭砖', layer: 'carbon_brick', material: 'carbon', yBottom: 5.3, yTop: 7.7, radius: 8.1 },
  { id: 'bottom_ceramic', label: '陶瓷垫层', layer: 'ceramic_cup', material: 'ceramic', yBottom: 7.7, yTop: 8.5, radius: 7.86 },
];

export const ELEVATION_CHECKPOINTS = [
  { y: 0.0, label: '厂区地面' },
  { y: 4.0, label: '基础顶 / 炉底底板' },
  { y: 8.5, label: '炉缸内底 / 陶瓷垫层顶' },
  { y: 10.5, label: '出铁口中心线' },
  { y: 13.7, label: '炉缸顶 / 炉腹底' },
  { y: 17.2, label: '炉腹顶 / 炉腰底' },
  { y: 19.6, label: '炉腰顶 / 炉身底' },
  { y: 37.4, label: '炉身顶 / 炉喉底' },
  { y: 39.6, label: '炉喉顶 / 炉顶平台' },
  { y: 41.8, label: '炉顶封罩顶' },
  { y: 68.0, label: '炉顶天车梁' },
  { y: 76.5, label: '五通球中心' },
  { y: 90.0, label: '煤气放散阀最高点' },
] as const;


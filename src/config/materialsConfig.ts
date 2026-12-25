/**
 * CAD/工业材质色板。sRGB 十六进制颜色只决定 PBR 基础色，
 * 粗糙度、金属度与程序化细节在 materials/pbrMaterials.ts 中完成。
 */
export const MATERIAL_COLORS = {
  shell: '#505963',
  primarySteel: '#42566A',
  secondarySteel: '#687985',
  bustle: '#9A9C9C',
  gasPipe: '#797E82',
  waterPipe: '#326A98',
  railing: '#E9AC28',
  copperStave: '#B87343',
  ironStave: '#65676A',
  refractoryBrick: '#C5A98B',
  carbonBrick: '#343538',
  ceramicCup: '#D9CFB9',
  concrete: '#888B8C',
  // 辅助色只用于区分阀门、平台面层与小部件，不改变 SPEC 主色系。
  valveRed: '#9B4138',
  electricalTeal: '#3B7D82',
  glass: '#89A7BC',
  platformDeck: '#596977',
  truss: '#536778',
  beltRubber: '#252D34',
  beltBracket: '#A5ADB5',
  elevatorPanel: '#7C95A6',
  elevatorGlass: '#A9D4E8',
  warningYellow: '#E5AD2E',
  whiteMarking: '#D9DCDC',
  backgroundTop: '#273442',
  backgroundBottom: '#111820',
  hotGasGlow: '#F58B3A',
  whiteSteel: '#D5DADF',
  nutSteel: '#BAC1C7',
} as const;

export type MaterialColorKey = keyof typeof MATERIAL_COLORS;

export interface SystemAccent {
  label: string;
  accent: string;
  icon: string;
}

export const SYSTEM_ACCENTS: Record<string, SystemAccent> = {
  furnace_body: { label: '高炉本体', accent: '#D9A978', icon: 'layers' },
  top_charging: { label: '无料钟炉顶', accent: '#77A6C9', icon: 'mountain' },
  belt_conveyor: { label: '上料皮带', accent: '#B9A27F', icon: 'route' },
  gas_system: { label: '炉顶煤气', accent: '#99A4AE', icon: 'wind' },
  hot_blast: { label: '热风风口', accent: '#E0915C', icon: 'flame' },
  cooling_water: { label: '冷却水', accent: '#5E9DD0', icon: 'droplets' },
  casthouse: { label: '双出铁场', accent: '#D6B27B', icon: 'factory' },
  steel_structure: { label: '钢框架', accent: '#7B94AA', icon: 'frame' },
  foundation: { label: '基础', accent: '#A3A6A8', icon: 'layers' },
};

export const LAYER_PALETTE: Record<string, { color: string; swatch: string }> = {
  steel_shell: { color: '#505963', swatch: '#505963' },
  ramming_fill: { color: '#8D846E', swatch: '#8D846E' },
  cooling_stave: { color: '#B87343', swatch: '#B87343' },
  refractory_brick: { color: '#C5A98B', swatch: '#C5A98B' },
  carbon_brick: { color: '#343538', swatch: '#343538' },
  ceramic_cup: { color: '#D9CFB9', swatch: '#D9CFB9' },
};


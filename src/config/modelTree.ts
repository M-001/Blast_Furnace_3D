import type { LayerKey, SystemKey } from './furnaceParams';
import { LAYER_PALETTE } from './materialsConfig';

export interface ModelTreeNode {
  id: string;
  label: string;
  en?: string;
  system: SystemKey;
  icon?: string;
  children?: ModelTreeNode[];
  /** 树行聚焦的模型 id，缺省为节点自身 id。 */
  focus?: string;
  description?: string;
}

export const MODEL_TREE: ModelTreeNode[] = [
  {
    id: 'furnace_body',
    label: '高炉本体',
    en: 'FURNACE BODY',
    system: 'furnace_body',
    icon: 'layers',
    description: '五段式内型、六类径向材料层与四层炉底结构。',
    children: [
      {
        id: 'wall.all',
        label: '多层炉衬与钢壳',
        en: 'LAYERED WALL',
        system: 'furnace_body',
        description: '炉缸、炉腹、炉腰、炉身、炉喉五段，自内向外逐层累加的封闭厚壁实体。',
        children: [
          { id: 'wall.hearth', label: '炉缸段', en: 'HEARTH', system: 'furnace_body', focus: 'wall.all', description: '陶瓷杯 + 微孔炭砖 + 冷却壁 + 捣打料 + 钢壳，真实风口/出铁口开孔。' },
          { id: 'wall.bosh', label: '炉腹段', en: 'BOSH', system: 'furnace_body', focus: 'layer.bosh.refractory_brick', description: '锥形上升段，薄衬镶砖 + 铜冷却壁 + 钢壳，外半径 6.69→7.39m。' },
          { id: 'wall.belly', label: '炉腰段', en: 'BELLY', system: 'furnace_body', focus: 'layer.belly.refractory_brick', description: '炉腰圆筒段，内半径 6.9m，外半径 7.49m。' },
          { id: 'wall.shaft', label: '炉身段', en: 'SHAFT', system: 'furnace_body', focus: 'layer.shaft.refractory_brick', description: '17.8m 高的锥形炉身，内半径 6.9→4.5m，铁壁冷却。' },
          { id: 'wall.throat', label: '炉喉段', en: 'THROAT', system: 'furnace_body', focus: 'layer.throat.refractory_brick', description: '炉喉外侧耐火背衬、填料与钢壳，内半径 4.5m，外半径 5.045m，无冷却壁；独立条形钢砖保护板见 furnace.throat。' },
        ],
      },
      {
        id: 'furnace.cooling',
        label: '冷却壁 · 516 块',
        en: 'STAVES',
        system: 'furnace_body',
        description: '40 列 × 14 行，共 560 个槽位；炉缸风口带与出铁口处真实剔除 44 块，保留 516 块。',
      },
      {
        id: 'furnace.throat',
        label: '炉喉钢砖保护板',
        en: 'THROAT ARMOR',
        system: 'furnace_body',
        description: 'Y37.46–39.52m、R4.46–4.55m 的 40 块悬挂式条形铸钢保护板，含竖向膨胀缝、耐磨肋条与上部挂钩法兰；可独立拾取、显隐、聚焦。',
      },
      {
        id: 'furnace.bottom',
        label: '炉底四层结构',
        en: 'BOTTOM STACK',
        system: 'furnace_body',
        description: '+4.0→+8.5m：0.6m 底板水冷层、0.7m 耐火砖、2.4m 炭砖、0.8m 陶瓷垫层及外包连续焊接炉底钢壳。',
      },
      {
        id: 'furnace.burden',
        label: '炉内料柱与燃烧层',
        en: 'BURDEN & COMBUSTION',
        system: 'furnace_body',
        icon: 'flame',
        description: '现代高炉内部五带冶炼实时可视化：块状带矿焦交替层、倒V形软熔带、滴落带死料柱、32风口鼓风燃烧回旋区及炉缸渣铁蓄积池。',
        children: [
          { id: 'burden.lumpy', label: '块状带 · 矿焦交替层', en: 'LUMPY ORE & COKE', system: 'furnace_body', icon: 'layers', description: '+22.1–37.3m：无料钟旋转溜槽布料形成的 10 层中心微凹 V 形烧结矿/球团矿与冶金焦炭交替料层，含中心焦炭漏斗与落料流。' },
          { id: 'burden.cohesive', label: '软熔带 · 倒V粘结拱', en: 'COHESIVE ZONE', system: 'furnace_body', icon: 'flame', description: '+16.0–22.8m：半熔融铁矿软化粘结形成的倒 V 形发光拱带，层间保留供高温还原煤气横向穿过的透气焦窗。' },
          { id: 'burden.raceway', label: '32风口燃烧回旋区与滴落带', en: 'RACEWAY & DRIPPING', system: 'furnace_body', icon: 'flame', description: '+11.2–19.7m：32 处风口前端 ~2150℃ 梨形鼓风燃烧回旋腔、赤热焦炭死料柱、旋流火星及上升高温煤气流。' },
          { id: 'burden.bath', label: '炉缸熔渣与铁水池', en: 'SLAG & HOT METAL BATH', system: 'furnace_body', icon: 'droplets', description: '+8.53–11.18m：下部金橙色炽热铁水蓄积池（达 +10.5m 出铁口标高）与上部暗红褐色浮渣层。' },
        ],
      },
      {
        id: 'furnace.deadIron',
        label: '死铁层参考基准体',
        en: 'DEAD IRON REF',
        system: 'furnace_body',
        description: '出铁口中心线 +10.5m 以下 2.0m 炉缸死铁层容积校准圆柱（默认隐藏，冶炼运行态下由炉缸渣铁池真实呈现）。',
      },
    ],
  },
  {
    id: 'top_charging',
    label: '无料钟炉顶',
    en: 'TOP CHARGING',
    system: 'top_charging',
    icon: 'mountain',
    description: '受料斗、上下密封阀、料罐、旋转溜槽与布料器。',
    children: [
      { id: 'top.receiving', label: '顶部受料斗', en: 'RECEIVING HOPPER', system: 'top_charging', description: 'Y=58–63m 的受料斗，与皮带头部卸料罩相接。' },
      { id: 'top.switchChute', label: '摆动切换溜槽', en: 'SWITCH CHUTE', system: 'top_charging', description: 'Y=54.8–57.8m 的摆动分料溜槽，把炉料导向左右称量料罐。' },
      { id: 'top.leftHopper', label: '左称量料罐（Z=−2.2）', en: 'LEFT WEIGH HOPPER', system: 'top_charging', description: '厚壁空心压力容器，上封头、直筒段、下锥段与耳座完整封闭。' },
      { id: 'top.rightHopper', label: '右称量料罐（Z=+2.2）', en: 'RIGHT WEIGH HOPPER', system: 'top_charging', description: '与左罐对称的空心压力容器，可独立点击、隐藏与聚焦。' },
      { id: 'top.upperSeal', label: '上密封阀箱', en: 'UPPER SEAL VALVES', system: 'top_charging', description: '左右料罐顶部的上密封阀箱与阀板。' },
      { id: 'top.lowerSeal', label: '下密封阀箱', en: 'LOWER SEAL VALVES', system: 'top_charging', description: '左右料罐下部的下密封阀箱。' },
      { id: 'top.flowValve', label: '料流调节阀', en: 'FLOW CONTROL VALVES', system: 'top_charging', description: 'Y=45.35m 处控制炉料流量的调节阀板与执行机构。' },
      { id: 'top.throatPipe', label: '中心喉管与裤衩溜槽', en: 'THROAT PIPE', system: 'top_charging', description: '中心喉管 Y=41.2–45.8m，上端经裤衩溜槽汇合双罐料流。' },
      { id: 'top.gearbox', label: '布料器齿轮箱', en: 'GEARBOX', system: 'top_charging', description: '行星差动齿轮箱，驱动溜槽旋转与倾动。' },
      { id: 'top.distributor', label: '旋转溜槽', en: 'DISTRIBUTOR CHUTE', system: 'top_charging', description: '倾斜 34° 的水冷溜槽，可在炉喉内旋转布料。' },
      { id: 'top.hydraulics', label: '液压缸与传动', en: 'HYDRAULICS', system: 'top_charging', description: '四组均布的倾动液压缸与伺服电机。' },
      { id: 'top.pressure', label: '均压煤气管道', en: 'EQUALIZING MAIN', system: 'top_charging', description: '连接左右料罐顶部的均压煤气环形连通管。' },
      { id: 'top.vent', label: '均压放散管道', en: 'VENT PIPES', system: 'top_charging', description: '料罐顶部的放散管与消声器。' },
      { id: 'top.stockline', label: '炉顶探尺与料线计', en: 'STOCKLINE GAUGES', system: 'top_charging', description: 'Y≈41–43.5m 炉顶封罩上对称布置 2 套机械探尺卷扬机（卷筒箱、驱动电机、导向滑轮组、穿顶密封立管、伸入炉喉的探尺杆与重锤）及 2 台雷达料线计法兰短管。' },
    ],
  },
  {
    id: 'belt_conveyor',
    label: '上料皮带系统',
    en: 'BELT CONVEYOR',
    system: 'belt_conveyor',
    icon: 'route',
    description: '−X 方向的封闭式斜桥槽形输送带，倾角 18.1°，带速 2.0m/s。',
    children: [
      { id: 'belt.conveyor', label: '头尾轮与输送带', en: 'BELT', system: 'belt_conveyor', description: '带宽 1.65m，三个托辊槽形布置，头轮卸料至受料斗。' },
      { id: 'belt.truss', label: '桁架与落地支架', en: 'TRUSS', system: 'belt_conveyor', description: 'H 型钢桁架与八座落地格构支架，柱脚独立落在 Y=0 杯口基础上。' },
      { id: 'belt.gallery', label: '封闭式皮带通廊', en: 'GALLERY', system: 'belt_conveyor', description: '压型彩钢板拱顶外罩与连续采光窗带，可独立显隐。' },
      { id: 'belt.hopper', label: '受料斗与卸料溜槽', en: 'HOPPER', system: 'belt_conveyor', description: '皮带头部受料斗、挡料裙板与无料钟上料溜槽。' },
      { id: 'belt.drive', label: '驱动装置与走台', en: 'DRIVE', system: 'belt_conveyor', description: '头部驱动电机、减速机、逆止器与检修走台。' },
    ],
  },
  {
    id: 'gas_system',
    label: '炉顶煤气系统',
    en: 'GAS SYSTEM',
    system: 'gas_system',
    icon: 'wind',
    description: '四根上升管 → 五通球 → 下降管 → 重力除尘器 → 外送煤气。',
    children: [
      { id: 'gas.risers', label: '四根上升管', en: 'RISERS', system: 'gas_system', description: '4 × DN1600 上升管，45° 对角布置，带波纹膨胀节与检修人孔。' },
      { id: 'gas.penthouse', label: '五通球', en: 'PENTHOUSE', system: 'gas_system', description: 'φ6.4m 球形煤气汇集器，中心标高 +76.5m。' },
      { id: 'gas.downcomer', label: '下降管', en: 'DOWNCOMER', system: 'gas_system', description: '从五通球 +X 侧下降至重力除尘器，Ø2040 钢板卷管。' },
      { id: 'gas.dustcatcher', label: '重力除尘器', en: 'DUST CATCHER', system: 'gas_system', description: 'X=+36m 的立式重力除尘器，粗煤气在此除尘后外送。' },
      { id: 'gas.main', label: '煤气外送管', en: 'GAS MAIN', system: 'gas_system', description: '从除尘器上部引出的净煤气外送主管。' },
      { id: 'gas.stacks', label: '双放散烟囱', en: 'VENT STACKS', system: 'gas_system', description: '顶部两根放散管与放散阀，最高点 +90.0m。' },
      { id: 'gas.valves', label: '煤气阀门与人孔', en: 'VALVES', system: 'gas_system', description: '上升管、下降管上的蝶阀、调节阀与检修人孔。' },
    ],
  },
  {
    id: 'hot_blast',
    label: '热风与风口系统',
    en: 'HOT BLAST',
    system: 'hot_blast',
    icon: 'flame',
    description: '热风总管 → 围管 → 32 组风口，附热风阀、膨胀节与拉杆。',
    children: [
      { id: 'blast.main', label: '热风总管与热风阀', en: 'HOT BLAST MAIN', system: 'hot_blast', description: '340° 径向进入的 DN2100 热风总管，含热风阀与补偿器。' },
      { id: 'blast.bustle', label: '热风围管', en: 'BUSTLE PIPE', system: 'hot_blast', description: '中心半径 10.8m、标高 +18.2m 的环形配风管，12 组支座。' },
      { id: 'tuyere.all', label: '32 组风口', en: 'TUYERES', system: 'hot_blast', focus: 'tuyere.01', description: '从 5.625° 起每 11.25° 一组；每组可语义拆解为 16 个子件。' },
      { id: 'blast.expansion', label: '膨胀节与拉杆', en: 'COMPENSATORS', system: 'hot_blast', description: '热风总管与围管接口处的波纹膨胀节、法兰与拉杆。' },
    ],
  },
  {
    id: 'cooling_water',
    label: '冷却水系统',
    en: 'COOLING WATER',
    system: 'cooling_water',
    icon: 'droplets',
    description: '蓝色供水/回水总管、环形分配集管与炉体支管。',
    children: [
      { id: 'cool.supply', label: '供水总管与泵组', en: 'SUPPLY', system: 'cooling_water', description: '326° 方位供水立管、两台离心泵与压力表。' },
      { id: 'cool.return', label: '回水总管', en: 'RETURN', system: 'cooling_water', description: '34° 方位回水立管与降温稳压阀组。' },
      { id: 'cool.rings', label: '环形集管与冷却支管', en: 'HEADERS', system: 'cooling_water', description: '炉缸、炉腹、炉腰、炉身多层环形分水集管与 6 根立管。' },
      { id: 'cool.pumps', label: '泵组与冷却塔', en: 'PUMP SKID', system: 'cooling_water', description: '循环水泵、电机与冷却塔集水盘。' },
    ],
  },
  {
    id: 'casthouse',
    label: '南北双出铁场',
    en: 'CASTHOUSE',
    system: 'casthouse',
    icon: 'factory',
    description: '4 条出铁支沟、2 条主铁沟、2 座出铁场屋面与检修平台。',
    children: [
      { id: 'cast.runners', label: '四处出铁口与泥套框', en: 'TAPHOLES', system: 'casthouse', description: '60°/120°/240°/300° 四处出铁口贴壳钢框套、耐火泥包与出铁射流。' },
      { id: 'cast.main', label: '主铁沟与渣铁分流沟系', en: 'MAIN TROUGHS', system: 'casthouse', description: '四套独立储铁式主铁沟（带半开活动沟盖）→ 撇渣器 → 铁水支沟与熔渣支沟。' },
      { id: 'cast.roof', label: '出铁场双坡屋面', en: 'ROOFS', system: 'casthouse', description: '南北双坡轻钢屋面与落地屋面柱，屋脊 +18.3m，檐口 +16.2m。' },
      { id: 'cast.platform', label: '高架出铁平台与钢梯', en: 'PLATFORM', system: 'casthouse', description: '+10.0m 标高南北 48m×24m 钢筋混凝土/工字钢梁高架工作平台、护栏与落地斜钢梯。' },
      { id: 'cast.ancillary', label: '泥炮/开口机/溜嘴与铁渣罐', en: 'ANCILLARY', system: 'casthouse', description: '全液压泥炮、液压开口机、局部排烟罩，以及平台边缘摆动流嘴、地面铁水罐车与熔渣罐车。' },
    ],
  },
  {
    id: 'steel_structure',
    label: '四柱钢框架与检修设施',
    en: 'STEEL STRUCTURE',
    system: 'steel_structure',
    icon: 'frame',
    description: '26m×26m 主柱矩网、环梁、交叉支撑、炉顶天车、平台、楼梯与升降机。',
    children: [
      { id: 'steel.columns', label: '四根主柱与柱脚', en: 'COLUMNS', system: 'steel_structure', description: '四根 1.48m 重型 H 型钢/劲性巨柱，中心距 26m×26m，高至 +66.5m，配环形地脚螺栓群。' },
      { id: 'steel.ringbeams', label: '环梁与联系主梁', en: 'RING BEAMS', system: 'steel_structure', description: '下部四层门式联系大梁（+12/+20.4/+29/+39.6m）与上部四层 H 型钢环梁（+40.2/+48.4/+57.2/+66.5m）。' },
      { id: 'steel.braces', label: 'K/X 形抗风支撑', en: 'BRACING', system: 'steel_structure', description: '下部 K 形门式斜撑与上部 X 形 H 型钢交叉支撑，避让皮带、下降管与出铁场门洞。' },
      { id: 'steel.crane', label: '炉顶检修天车', en: 'TOP CRANE', system: 'steel_structure', description: '+68.0m H 型钢天车轨道梁、桥架、卷扬小车与吊钩。' },
      { id: 'steel.platforms', label: '八层环形检修平台', en: 'PLATFORMS', system: 'steel_structure', description: '+12.0 / +20.4 / +23.5 / +29.0 / +33.5 / +39.6 / +50.0 / +66.5m 共 8 层环形检修平台与三角悬挑 H 钢托架。' },
      { id: 'steel.stairs', label: '全高连续折返楼梯塔', en: 'STAIRS', system: 'steel_structure', description: '0→66.5m 层层闭合衔接的折返钢梯塔、平台栈桥及放散塔/天车层护笼直爬梯。' },
      { id: 'steel.elevator', label: '检修升降机', en: 'ELEVATOR', system: 'steel_structure', description: '沿 +X/+Z 主柱内侧设置的钢框架观光升降机，停靠 +4.0–66.5m。' },
      { id: 'steel.railings', label: '护栏与格栅', en: 'RAILINGS', system: 'steel_structure', description: '黄色双横杆安全护栏与踢脚板，在各层楼梯栈桥入口处精准留门。' },
    ],
  },
  {
    id: 'foundation',
    label: '混凝土基础',
    en: 'FOUNDATION',
    system: 'foundation',
    icon: 'layers',
    description: '−0.2→+4.0m 的环形承台、八道加劲肋与四个柱基。',
    children: [
      { id: 'foundation.ring', label: '环形基础', en: 'RING FOUNDATION', system: 'foundation', description: '内半径 3.6m、外半径 11.6m、高 4.0m 的环形混凝土承台。' },
      { id: 'foundation.pedestals', label: '主柱基础与地坪', en: 'PEDESTALS', system: 'foundation', description: '四个主柱承台、预埋螺栓与设备基础地坪。' },
    ],
  },
];

export interface LayerTreeNode {
  id: string;
  label: string;
  en: string;
  layerKey: LayerKey;
  color: string;
  focus: string;
  description: string;
}

/** 模型树的“结构层”视图：按材料层横向汇总，而不是按设备系统。 */
export const LAYER_TREE: LayerTreeNode[] = [
  { id: 'layer_group.steel_shell', label: '钢制炉壳', en: 'STEEL SHELL', layerKey: 'steel_shell', color: LAYER_PALETTE.steel_shell.color, focus: 'wall.all', description: '0.070 / 0.060 / 0.060 / 0.050 / 0.045m 分段变厚钢壳。' },
  { id: 'layer_group.cooling_stave', label: '冷却壁', en: 'COOLING STAVES', layerKey: 'cooling_stave', color: LAYER_PALETTE.cooling_stave.color, focus: 'wall.all', description: '炉缸铸铁 0.25m；炉腹/炉腰铜 0.22m；炉身铸铁 0.24m。' },
  { id: 'layer_group.refractory_brick', label: '耐火砖内衬', en: 'REFRACTORY BRICK', layerKey: 'refractory_brick', color: LAYER_PALETTE.refractory_brick.color, focus: 'wall.all', description: '炉腹 0.15m、炉腰 0.25m、炉身 0.35→0.25m、炉喉 0.45m 钢砖保护板与背衬。' },
  { id: 'layer_group.carbon_brick', label: '炭砖', en: 'CARBON BRICK', layerKey: 'carbon_brick', color: LAYER_PALETTE.carbon_brick.color, focus: 'wall.all', description: '炉缸微孔炭砖 1.15m 与炉底 2.4m 多层炭砖。' },
  { id: 'layer_group.ceramic_cup', label: '陶瓷杯 / 垫层', en: 'CERAMIC CUP', layerKey: 'ceramic_cup', color: LAYER_PALETTE.ceramic_cup.color, focus: 'wall.all', description: '炉缸陶瓷杯 0.35m 与炉底陶瓷垫层 0.8m。' },
  { id: 'layer_group.ramming_fill', label: '捣打填充层', en: 'RAMMING FILL', layerKey: 'ramming_fill', color: LAYER_PALETTE.ramming_fill.color, focus: 'wall.all', description: '冷却壁与钢壳之间 0.05–0.08m 的导热捣打料。' },
];

export const TREE_NODE_MAP: Record<string, ModelTreeNode> = {};
export const TREE_PARENT: Record<string, string | undefined> = {};
export const LEAF_IDS: string[] = [];

function visit(nodes: ModelTreeNode[], parent?: string) {
  for (const n of nodes) {
    TREE_NODE_MAP[n.id] = n;
    TREE_PARENT[n.id] = parent;
    if (n.children?.length) visit(n.children, n.id);
    else LEAF_IDS.push(n.id);
  }
}
visit(MODEL_TREE);

export function nodeLeaves(node: ModelTreeNode): string[] {
  if (!node.children?.length) return [node.id];
  return node.children.flatMap(nodeLeaves);
}

export const LAYER_KEY_BY_NODE: Record<string, LayerKey> = Object.fromEntries(
  LAYER_TREE.map((n) => [n.id, n.layerKey]),
);

export const SYSTEM_ICONS: Record<string, string> = {
  furnace_body: 'layers',
  top_charging: 'mountain',
  belt_conveyor: 'route',
  gas_system: 'wind',
  hot_blast: 'flame',
  cooling_water: 'droplets',
  casthouse: 'factory',
  steel_structure: 'frame',
  foundation: 'layers',
};

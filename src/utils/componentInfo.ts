import {
  BOTTOM_LAYERS,
  ELEVATION,
  FURNACE_OPENINGS,
  FURNACE_SEGMENTS,
  LAYER_LABELS,
  SEGMENT_LABELS,
  SYSTEM_LABELS,
  type LayerKey,
  type SegmentKey,
  type SystemKey,
} from '../config/furnaceParams';
import {
  BELT_CONVEYOR,
  CASTHOUSE,
  GAS_SYSTEM,
  PLATFORMS,
  TOP_FRAME,
  beltPitchDeg,
} from '../config/equipmentParams';
import {
  LAYER_TREE,
  SYSTEM_ICONS,
  TREE_NODE_MAP,
  TREE_PARENT,
  type LayerTreeNode,
  type ModelTreeNode,
} from '../config/modelTree';
import { getWallLayerProfiles } from '../geometry/furnaceProfile';
import { findStaveSlot } from '../geometry/staveGenerator';
import { getMaterial } from '../materials/pbrMaterials';

export interface InfoMetric {
  label: string;
  value: string;
}

export interface ComponentInfo {
  id: string;
  name: string;
  en: string;
  category: string;
  system: SystemKey;
  systemLabel: string;
  icon: string;
  description: string;
  metrics: InfoMetric[];
  /**
   * 供材质标签页显示的颜色；不在该属性强行引用 Three 类型。
   */
  swatches?: Array<{ label: string; color: string }>;
  layerKey?: string;
  /** Scene id used when focusing the part (defaults to the tree id). */
  focus?: string;
  children?: number;
}

function stripHtml(text: string): string {
  return text.replace(/<[^>]*>/g, '');
}

function fromNode(node: ModelTreeNode, focusId = node.id): ComponentInfo {
  return make(idOf(node.id), node.label, node.en ?? '', node.system, node.description ?? '', [], node.icon, focusId);
}

function idOf(id: string): string {
  return id;
}

function make(
  id: string,
  name: string,
  en: string,
  system: SystemKey,
  description: string,
  metrics: InfoMetric[],
  icon = SYSTEM_ICONS[system] ?? 'box',
  _focus?: string,
  swatches?: Array<{ label: string; color: string }>,
): ComponentInfo {
  return {
    id,
    name,
    en: en || 'COMPONENT',
    category: SYSTEM_LABELS[system] ?? '高炉模型',
    system,
    systemLabel: SYSTEM_LABELS[system] ?? '高炉模型',
    icon: icon ?? 'box',
    description: stripHtml(description),
    metrics,
    swatches,
    focus: _focus,
  };
}

function nodeInfo(node: ModelTreeNode): ComponentInfo {
  const metrics: InfoMetric[] = [];
  const id = node.id;
  if (id === 'wall.all') {
    metrics.push({ label: '炉段', value: '5 段连续内型' }, { label: '径向材料层', value: '24 层（含炉底）' });
  } else if (id === 'wall.hearth') {
    metrics.push({ label: '内半径', value: '6.200 m' }, { label: '外半径', value: '8.100 m' }, { label: '高度', value: '5.20 m' });
  } else if (id === 'wall.bosh') {
    metrics.push({ label: '内半径', value: '6.20 → 6.90 m' }, { label: '外半径', value: '6.69 → 7.39 m' }, { label: '高度', value: '3.50 m' });
  } else if (id === 'wall.belly') {
    metrics.push({ label: '内半径', value: '6.900 m' }, { label: '外半径', value: '7.490 m' }, { label: '高度', value: '2.40 m' });
  } else if (id === 'wall.shaft') {
    metrics.push({ label: '内半径', value: '6.90 → 4.50 m' }, { label: '外半径', value: '7.60 → 5.10 m' }, { label: '高度', value: '17.80 m' });
  } else if (id === 'wall.throat') {
    metrics.push({ label: '内半径', value: '4.500 m' }, { label: '外半径', value: '5.045 m' }, { label: '高度', value: '2.20 m' });
  } else if (id === 'furnace.cooling') {
    metrics.push({ label: '可见实体', value: '516 块' }, { label: '总槽位', value: '14 行 × 40 列 = 560' }, { label: '洞口剔除', value: '44 块' });
  } else if (id === 'furnace.bottom') {
    metrics.push({ label: '总厚度', value: '4.50 m' }, { label: '分层', value: '4 层' }, { label: '标高', value: '+4.0 → +8.5 m' });
  } else if (id === 'furnace.deadIron') {
    metrics.push({ label: '死铁层高度', value: '2.00 m' }, { label: '体积', value: '241.53 m³' }, { label: '出铁口', value: '4 × 60/120/240/300°' });
  } else if (id === 'furnace.burden') {
    metrics.push(
      { label: '冶炼分区', value: '五带完整剖面' },
      { label: '料面标高', value: '+37.30 m' },
      { label: '回旋区温度', value: '2100–2200 ℃' },
      { label: '矿焦层数', value: '10 层 V 形交替' },
    );
  } else if (id === 'burden.lumpy') {
    metrics.push(
      { label: '标高区间', value: '+22.1 → +37.3 m' },
      { label: '布料层理', value: '5 矿 + 5 焦 + 中心焦窗' },
      { label: '温度区间', value: '200 → 1050 ℃' },
    );
  } else if (id === 'burden.cohesive') {
    metrics.push(
      { label: '标高区间', value: '+16.0 → +22.8 m' },
      { label: '空间构型', value: '倒 V 形半熔融拱 + 焦窗' },
      { label: '温度区间', value: '1100 → 1400 ℃' },
    );
  } else if (id === 'burden.raceway') {
    metrics.push(
      { label: '回旋区数量', value: '32 处（风口前端）' },
      { label: '回旋深度', value: '≈ 1.62 m' },
      { label: '理论燃烧温度', value: '≈ 2150 ℃' },
    );
  } else if (id === 'burden.bath') {
    metrics.push(
      { label: '铁水池标高', value: '+8.53 → +10.50 m' },
      { label: '浮渣层标高', value: '+10.51 → +11.18 m' },
      { label: '铁水温度', value: '1490–1520 ℃' },
    );
  } else if (id === 'tuyere.all') {
    metrics.push({ label: '组数', value: '32 组' }, { label: '起始角', value: '5.625°' }, { label: '步距', value: '11.25°' });
  } else if (id === 'gas.risers') {
    metrics.push({ label: '数量', value: '4 根' }, { label: '方位', value: '45° / 135° / 225° / 315°' }, { label: '直径', value: 'Ø1.64 m' });
  } else if (id === 'gas.penthouse') {
    metrics.push({ label: '球体直径', value: '6.40 m' }, { label: '中心标高', value: '+76.50 m' }, { label: '支管', value: '5 通' });
  } else if (id === 'gas.stacks') {
    metrics.push({ label: '数量', value: '2 根' }, { label: '最高点', value: '+90.00 m' });
  } else if (id === 'steel.columns') {
    metrics.push({ label: '数量', value: '4 根' }, { label: '中心距', value: '26 m × 26 m' }, { label: '柱底标高', value: '+0.55 m' });
  } else if (id === 'steel.crane') {
    metrics.push({ label: '轨顶标高', value: '+68.00 m' }, { label: '跨度', value: '26 m' });
  } else if (id === 'tuyere.all' || id.startsWith('cast.')) {
    metrics.push({ label: '出铁口标高', value: '+10.50 m' });
  } else if (id.startsWith('belt.')) {
    metrics.push({ label: '带宽', value: '1.65 m' }, { label: '倾角', value: `${beltPitchDeg().toFixed(1)}°` });
  } else if (id.startsWith('cool.')) {
    metrics.push({ label: '供水温度', value: '≤ 35 ℃' }, { label: '回水温升', value: '≈ 8 ℃' });
  }
  if (id.startsWith('steel.platforms')) {
    metrics.push({ label: '层数', value: `${PLATFORMS.length + 2} 层` });
  }
  const paletteSwatches: Array<{ label: string; color: string }> = [];
  return make(id, node.label, node.en ?? '', node.system, node.description ?? '', metrics, node.icon, node.focus, paletteSwatches);
}

function layerInfo(id: string): ComponentInfo | null {
  if (id.startsWith('layer_group.')) {
    const n = LAYER_TREE.find((x) => x.id === id) as LayerTreeNode | undefined;
    if (!n) return null;
    return make(
      id,
      n.label,
      n.en,
      'furnace_body',
      n.description,
      [{ label: '材料分类', value: n.en }, { label: '应用炉段', value: '按内型分段变厚' }],
      'layers',
      n.focus,
      [{ label: n.label, color: n.color }],
    );
  }
  if (!id.startsWith('layer.')) return null;
  const [, segKey, layerKey] = id.split('.') as [string, SegmentKey, LayerKey];
  const seg = FURNACE_SEGMENTS.find((s) => s.key === segKey);
  if (!seg) return null;
  const profiles = getWallLayerProfiles(seg.key).layers;
  const profile = profiles.find((p) => p.layer === layerKey);
  if (!profile) return null;
  const def = seg.layers.find((l) => l.layer === layerKey)!;
  const db = profile.outer[0].r - profile.inner[0].r;
  const dt = profile.outer[1].r - profile.inner[1].r;
  return make(
    id,
    `${SEGMENT_LABELS[seg.key]} · ${def.label}`,
    `${SEGMENT_LABELS[seg.key]} / ${def.material.toUpperCase()}`,
    'furnace_body',
    `${SEGMENT_LABELS[seg.key]}段由内向外 ${seg.layers.findIndex((l) => l.layer === layerKey) + 1}/${seg.layers.length} 层。该层是封闭厚壁回转实体，保留真实风口与出铁口，不使用贴图壳或透明双面假冒厚度。`,
    [
      { label: '底部厚度', value: `${(db * 1000).toFixed(0)} mm` },
      { label: '顶部厚度', value: `${(dt * 1000).toFixed(0)} mm` },
      { label: '内表面半径', value: `${profile.inner[0].r.toFixed(3)} → ${profile.inner[1].r.toFixed(3)} m` },
      { label: '外表面半径', value: `${profile.outer[0].r.toFixed(3)} → ${profile.outer[1].r.toFixed(3)} m` },
      { label: '炉段高度', value: `${(seg.yTop - seg.yBottom).toFixed(2)} m` },
      { label: '材料', value: `${def.label} / ${def.material}` },
    ],
    'layers',
    id,
    [{ label: LAYER_LABELS[layerKey], color: getMaterialSwatch(layerKey) }],
  );
}

function getMaterialSwatch(layer: LayerKey): string {
  switch (layer) {
    case 'steel_shell':
      return '#505963';
    case 'ramming_fill':
      return '#8D846E';
    case 'cooling_stave':
      return '#B87343';
    case 'refractory_brick':
      return '#C5A98B';
    case 'carbon_brick':
      return '#343538';
    case 'ceramic_cup':
      return '#D9CFB9';
    default:
      return '#9AA4AD';
  }
}

function staveInfo(id: string): ComponentInfo | null {
  if (!id.startsWith('stave.')) return null;
  const slotId = id.slice('stave.'.length);
  const slot = findStaveSlot(slotId);
  if (!slot) return null;
  const deg = slot.angle;
  return make(
    id,
    `冷却壁 ${slot.segment.toUpperCase()} R${slot.row} · ${String(slot.column).padStart(2, '0')} 列`,
    'COOLING STAVE',
    'furnace_body',
    `${slot.material === 'copper' ? '铜冷却壁' : '铸铁冷却壁'}，沿炉壳周向 ${slot.column}/${slot.segment === 'shaft' ? 40 : 40} 列安装。单块可独立选中、聚焦，并在爆炸模式随径向分离。`,
    [
      { label: '槽位', value: slot.id },
      { label: '材料', value: slot.material === 'copper' ? '铜 Cu（高导热）' : '低铬铸铁' },
      { label: '中心方位角', value: `${deg.toFixed(2)}°` },
      { label: '高度区间', value: `${slot.yBottom.toFixed(2)} → ${slot.yTop.toFixed(2)} m` },
      { label: '径向厚度', value: `${(slot.thickness * 1000).toFixed(0)} mm` },
      { label: '标称行高', value: `${(slot.yTop - slot.yBottom).toFixed(2)} m` },
    ],
    'layers',
    id,
    [{ label: slot.material === 'copper' ? '铜冷却壁' : '铸铁冷却壁', color: slot.material === 'copper' ? '#B87343' : '#65676A' }],
  );
}

function tuyereInfo(id: string): ComponentInfo | null {
  const m = /^tuyere\.(\d{2})$/.exec(id);
  if (!m) return null;
  const index = Number(m[1]);
  const op = FURNACE_OPENINGS.find((o) => o.kind === 'tuyere' && o.id === `Tuyere_${m[1]}`);
  if (!op) return null;
  return make(
    id,
    `风口 Tuyere_${m[1]}`,
    'HOT BLAST TUYERE',
    'hot_blast',
    `第 ${index}/32 组独立风口，由围管下接管至炉缸热端面串联 16 个子件：鹅颈管、法兰、膨胀节、调节阀、弹性拉杆、窥视孔、进出水支管等。`,
    [
      { label: '中心方位角', value: `${op.theta}°` },
      { label: '中心标高', value: `+${op.y.toFixed(2)} m` },
      { label: '风口小套内径', value: 'Ø120 mm（示意）' },
      { label: '装配子件', value: '16 件' },
      { label: '热风温度', value: '1200–1300 ℃' },
      { label: '冷却方式', value: '高压软水闭路循环' },
    ],
    'flame',
    id,
    [{ label: '铜风口套', color: '#B87343' }, { label: '热风管道', color: '#9A9C9C' }],
  );
}

function bottomInfo(id: string): ComponentInfo | null {
  if (!id.startsWith('bottom.')) return null;
  const key = id.slice('bottom.'.length);
  const layer = BOTTOM_LAYERS.find((l) => l.id === key);
  if (!layer) return null;
  return make(
    id,
    layer.label,
    'BOTTOM LAYER',
    'furnace_body',
    '炉底多层堆叠结构的一部分，位于 +4.0 → +8.5m，使用封闭圆柱实体并随爆炸模式沿 Y 轴分层。',
    [
      { label: '标高', value: `+${layer.yBottom.toFixed(1)} → +${layer.yTop.toFixed(1)} m` },
      { label: '厚度', value: `${((layer.yTop - layer.yBottom) * 1000).toFixed(0)} mm` },
      { label: '半径', value: `${layer.radius.toFixed(2)} m` },
    ],
    'layers',
    id,
    [{ label: LAYER_LABELS[layer.layer], color: getMaterialSwatch(layer.layer) }],
  );
}

function casthouseInfo(id: string): ComponentInfo | null {
  if (id === 'cast.runner.1' || id === 'cast.runner.2' || id === 'cast.runner.3' || id === 'cast.runner.4') {
    const i = Number(id.split('.')[2]) - 1;
    const angle = CASTHOUSE.tapholeAngles[i];
    return make(
      id,
      `出铁支沟 ${i + 1}#`,
      'IRON RUNNER',
      'casthouse',
      `自 θ=${angle}° 出铁口向外的耐火材料内衬支沟，坡度约 3°，将铁水送往主沟。`,
      [
        { label: '出铁口方位', value: `${angle}°` },
        { label: '起点标高', value: `+${CASTHOUSE.runnerStartY.toFixed(2)} m` },
        { label: '终点标高', value: `+${CASTHOUSE.runnerEndY.toFixed(2)} m` },
        { label: '长度', value: `${(CASTHOUSE.runnerEndRadius - CASTHOUSE.runnerStartRadius).toFixed(2)} m` },
      ],
      'factory',
      id,
    );
  }
  if (id === 'cast.main.north' || id === 'cast.main.south') {
    const north = id.endsWith('north');
    return make(
      id,
      `${north ? '北' : '南'}侧主铁沟`,
      'MAIN IRON TROUGH',
      'casthouse',
      `${north ? '汇合 60°/120° 两条支沟' : '汇合 240°/300° 两条支沟'}的弧形耐火内衬主沟，末端设摆动溜槽与渣铁分离器。`,
      [{ label: '汇合支沟', value: north ? '1#、2#' : '3#、4#' }, { label: '弧线半径', value: `${CASTHOUSE.mainRadius} m` }, { label: '标高', value: `+${CASTHOUSE.mainY} m` }],
      'factory',
      id,
    );
  }
  if (id === 'cast.roof.north' || id === 'cast.roof.south') {
    const north = id.endsWith('north');
    return make(
      id,
      `${north ? '北' : '南'}出铁场屋面`,
      'CASTHOUSE ROOF',
      'casthouse',
      `${north ? '北侧' : '南侧'}双坡钢屋面，覆盖主铁沟与操作区，留出出铁口上方检修净空。`,
      [{ label: '檐口标高', value: `+${CASTHOUSE.roofEaveY} m` }, { label: '屋脊标高', value: `+${CASTHOUSE.roofRidgeY} m` }, { label: '长度', value: `${CASTHOUSE.roofHalfLength * 2} m` }],
      'factory',
      id,
      [{ label: '彩钢屋面', color: '#7B8E9B' }],
    );
  }
  return null;
}

function generalInfo(id: string): ComponentInfo | null {
  if (id === 'staves.all') {
    return make('staves.all', '冷却壁群', 'COOLING STAVES', 'furnace_body', '全炉 14 行冷却壁实例。', [], 'layers');
  }
  return null;
}

const cache = new Map<string, ComponentInfo>();

/**
 * 任意可选中 id 的属性卡数据。树节点、动态槽位、风口与层对象都从这里获得唯一口径。
 */
export function getComponentInfo(id: string | null | undefined): ComponentInfo | null {
  if (!id) return null;
  const cached = cache.get(id);
  if (cached) return cached;
  let info: ComponentInfo | null = null;
  const treeNode = TREE_NODE_MAP[id];
  if (treeNode) info = nodeInfo(treeNode);
  if (!info) info = layerInfo(id);
  if (!info) info = staveInfo(id);
  if (!info) info = tuyereInfo(id);
  if (!info) info = bottomInfo(id);
  if (!info) info = casthouseInfo(id);
  if (!info) info = generalInfo(id);
  if (!info && /^gas\.riser\.\d$/.test(id)) {
    const k = Number(id.split('.')[2]);
    const angle = [45, 135, 225, 315][k - 1];
    info = make(id, `${k}# 上升管`, 'GAS RISER', 'gas_system', `位于 ${angle}° 的 DN1600 煤气上升管，由炉顶封罩接至五通球。`, [{ label: '方位角', value: `${angle}°` }, { label: '管径', value: 'Ø1640 mm' }, { label: '起点标高', value: '+41.5 m' }, { label: '终点标高', value: '+76.5 m' }], 'wind', id, [{ label: '煤气管道灰', color: '#797E82' }]);
  }
  if (!info && id.startsWith('platform.')) {
    const band = PLATFORMS.find((p) => `platform.${p.id}` === id);
    if (band) {
      info = make(id, band.label, 'MAINTENANCE PLATFORM', 'steel_structure', `环形检修平台，标高 +${band.y.toFixed(2)}m，净宽 ${(band.rOuter - band.rInner).toFixed(2)}m，花纹钢板铺面，外侧设双横杆黄色护栏。`, [{ label: '标高', value: `+${band.y.toFixed(2)} m` }, { label: '内半径', value: `${band.rInner.toFixed(2)} m` }, { label: '外半径', value: `${band.rOuter.toFixed(2)} m` }, { label: '净宽', value: `${(band.rOuter - band.rInner).toFixed(2)} m` }, { label: '关联系统', value: band.systems.map((s) => SYSTEM_LABELS[s as SystemKey] ?? s).join(' / ') }], 'frame', id);
    }
  }
  if (!info && id.startsWith('layer_group.')) {
    info = layerInfo(id);
  }
  if (!info) {
    // 通用兜底：保证任何活动件均有可读名称，不显示“未选择”空白。
    info = make(id, '高炉构件', 'FURNACE COMPONENT', 'furnace_body', '高炉三维模型中的可交互构件。', [], 'box', id);
  }
  cache.set(id, info);
  return info;
}

export function getBreadcrumb(id: string): Array<{ id: string; label: string }> {
  const trail: Array<{ id: string; label: string }> = [];
  let cursor: string | undefined = TREE_NODE_MAP[id] ? id : undefined;
  while (cursor) {
    const node = TREE_NODE_MAP[cursor];
    if (node) trail.unshift({ id: node.id, label: node.label });
    cursor = TREE_PARENT[cursor];
  }
  const info = getComponentInfo(id);
  if (!trail.length && info) {
    trail.push({ id: 'furnace_body', label: '高炉本体' });
    if (info.id !== 'furnace_body') trail.push({ id, label: info.name });
  }
  return trail;
}

export function getSelectedSystemLabel(id: string): string {
  return getComponentInfo(id)?.systemLabel ?? '高炉模型';
}

export function getTreeLeavesCount(node: ModelTreeNode): number {
  return node.children?.length ? node.children.reduce((n, c) => n + getTreeLeavesCount(c), 0) : 1;
}

export { ELEVATION, TOP_FRAME, GAS_SYSTEM, BELT_CONVEYOR };

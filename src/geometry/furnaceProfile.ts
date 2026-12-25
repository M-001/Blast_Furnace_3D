import {
  BOTTOM_LAYERS,
  ELEVATION,
  FURNACE_SEGMENTS,
  type LayerKey,
  type SegmentKey,
  type SegmentSpec,
} from '../config/furnaceParams';

export interface ProfilePoint {
  y: number;
  r: number;
}

export interface LayerProfile {
  segment: SegmentKey;
  layer: LayerKey;
  label: string;
  material: string;
  inner: ProfilePoint[];
  outer: ProfilePoint[];
}

/** 由炉喉到炉缸（从上到下）。 */
export const SEGMENT_ORDER: SegmentKey[] = ['throat', 'shaft', 'belly', 'bosh', 'hearth'];

export function getSegment(key: SegmentKey): SegmentSpec {
  const found = FURNACE_SEGMENTS.find((s) => s.key === key);
  if (!found) throw new Error(`Unknown furnace segment: ${key}`);
  return found;
}

export function segmentAt(y: number): SegmentSpec {
  const found = FURNACE_SEGMENTS.find((s) => y >= s.yBottom - 1e-9 && y <= s.yTop + 1e-9);
  if (!found) throw new Error(`Elevation ${y}m is outside the five furnace segments`);
  return found;
}

/** 线性五段内型，边界标高严格连续。 */
export function innerRadiusAt(y: number): number {
  if (y < ELEVATION.bottomTop - 1e-9 || y > ELEVATION.throatTop + 1e-9) {
    throw new Error(`innerRadiusAt: ${y}m outside [${ELEVATION.bottomTop}, ${ELEVATION.throatTop}]`);
  }
  const seg = segmentAt(y);
  const t = (y - seg.yBottom) / (seg.yTop - seg.yBottom);
  return seg.rBottom + (seg.rTop - seg.rBottom) * Math.min(1, Math.max(0, t));
}

export function layerThicknessAt(seg: SegmentSpec, index: number, y: number): number {
  const layer = seg.layers[index];
  const t = Math.min(1, Math.max(0, (y - seg.yBottom) / (seg.yTop - seg.yBottom)));
  return layer.bottom + (layer.top - layer.bottom) * t;
}

/** 在指定标高取得每一径向层的 [内半径, 外半径]。 */
export function layerRadialRanges(
  segment: SegmentKey | SegmentSpec,
  y: number,
): Array<{ layer: LayerKey; label: string; material: string; rIn: number; rOut: number }> {
  const seg = typeof segment === 'string' ? getSegment(segment) : segment;
  let cursor = innerRadiusAt(Math.min(seg.yTop, Math.max(seg.yBottom, y)));
  return seg.layers.map((l, i) => {
    const rIn = cursor;
    cursor += layerThicknessAt(seg, i, y);
    return { layer: l.layer, label: l.label, material: l.material, rIn, rOut: cursor };
  });
}

export function outerRadiusAt(segment: SegmentKey, y: number): number {
  const ranges = layerRadialRanges(segment, y);
  return ranges[ranges.length - 1].rOut;
}

export interface WallLayerProfiles {
  segment: SegmentKey;
  layers: LayerProfile[];
}

/** MultilayerWall / 冷却壁 / 截面包共用，确保每一层唯一且不重叠。 */
export function getWallLayerProfiles(segment: SegmentKey): WallLayerProfiles {
  const seg = getSegment(segment);
  const y0 = seg.yBottom;
  const y1 = seg.yTop;
  let innerCursor = seg.rBottom;
  let outerCursor = seg.rBottom;
  const layers: LayerProfile[] = [];
  let innerThickness = 0;
  let outerThickness = 0;
  for (const layer of seg.layers) {
    innerThickness = outerThickness;
    outerThickness += layer.bottom;
    const innerOuterThickness = outerThickness;
    // 以上为底部厚度；再独立累加顶部厚度，避免把顶部厚度误加到内轮廓。
    void innerThickness;
    const inner: ProfilePoint[] = [];
    const outer: ProfilePoint[] = [];
    let beforeBottom = 0;
    let beforeTop = 0;
    const idx = seg.layers.indexOf(layer);
    for (let i = 0; i < idx; i += 1) {
      beforeBottom += seg.layers[i].bottom;
      beforeTop += seg.layers[i].top;
    }
    inner.push(
      { y: y0, r: innerCursor + beforeBottom },
      { y: y1, r: seg.rTop + beforeTop },
    );
    outer.push(
      { y: y0, r: innerCursor + innerOuterThickness },
      { y: y1, r: seg.rTop + beforeTop + layer.top },
    );
    void outerCursor;
    layers.push({
      segment,
      layer: layer.layer,
      label: layer.label,
      material: layer.material,
      inner,
      outer,
    });
  }
  return { segment, layers };
}

function frustumVolume(r0: number, r1: number, h: number): number {
  return (Math.PI * h * (r0 * r0 + r0 * r1 + r1 * r1)) / 3;
}

function cylinderVolume(r: number, h: number): number {
  return Math.PI * r * r * h;
}

export interface FurnaceVolumes {
  /** 有效容积：出铁口中心线 +10.5m 至炉喉顶 +39.6m。 */
  effective: number;
  /** 死铁层：炉缸内底 +8.5m 至出铁口中心线 +10.5m。 */
  deadIron: number;
  /** 炉缸内底至炉喉顶的全内腔总容积。 */
  totalInner: number;
  /** 炉喉顶至炉顶封罩上沿的封罩内腔近似容积。 */
  roofSpace: number;
}

/** 纯解析积分；改变任何半径/标高参数后实时重新核算。 */
export function computeVolumes(): FurnaceVolumes {
  const hearth = getSegment('hearth');
  const bosh = getSegment('bosh');
  const belly = getSegment('belly');
  const shaft = getSegment('shaft');
  const throat = getSegment('throat');
  const deadIron = cylinderVolume(hearth.rBottom, ELEVATION.tapHole - hearth.yBottom);
  const effective =
    cylinderVolume(hearth.rBottom, hearth.yTop - ELEVATION.tapHole) +
    frustumVolume(bosh.rBottom, bosh.rTop, bosh.yTop - bosh.yBottom) +
    cylinderVolume(belly.rBottom, belly.yTop - belly.yBottom) +
    frustumVolume(shaft.rBottom, shaft.rTop, shaft.yTop - shaft.yBottom) +
    cylinderVolume(throat.rBottom, throat.yTop - throat.yBottom);
  const totalInner = effective + deadIron;
  const roofSpace = frustumVolume(4.5, 1.35, ELEVATION.topRoofTop - ELEVATION.throatTop);
  return { effective, deadIron, totalInner, roofSpace };
}

export function bottomLayerTotal(): number {
  return BOTTOM_LAYERS.reduce((sum, l) => sum + (l.yTop - l.yBottom), 0);
}

/** 按 m³ 格式化显示，保留一位小数。 */
export function formatVolume(v: number): string {
  return `${v.toLocaleString('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} m³`;
}


/** 任一高度（+8.5m 炉底顶至炉喉顶）的外轮廓半径。 */
export function outerRadiusAtHeight(y: number): number {
  const yy = Math.min(ELEVATION.throatTop, Math.max(ELEVATION.bottomTop, y));
  const seg = segmentAt(yy);
  return layerRadialRanges(seg, yy).reduce((max, item) => Math.max(max, item.rOut), 0);
}

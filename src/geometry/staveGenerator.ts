import * as THREE from 'three';
import {
  FURNACE_OPENINGS,
  FURNACE_SEGMENTS,
  type SegmentKey,
} from '../config/furnaceParams';
import { getWallLayerProfiles, innerRadiusAt } from './furnaceProfile';
import { createHollowRevolutionGeometry, DEG } from './hollowRevolution';

export interface StaveSlot {
  id: string;
  segment: SegmentKey;
  row: number;
  column: number;
  angle: number;
  yBottom: number;
  yTop: number;
  innerRadiusBottom: number;
  innerRadiusTop: number;
  thickness: number;
  material: 'copper' | 'iron';
  hiddenByOpening: boolean;
}

export interface StaveRow {
  key: string;
  segment: SegmentKey;
  row: number;
  material: 'copper' | 'iron';
  columns: number;
  yBottom: number;
  yTop: number;
  innerRadiusBottom: number;
  innerRadiusTop: number;
  thickness: number;
  startAngle: number;
  pitch: number;
  bodySpan: number;
  slots: StaveSlot[];
}

function angleDistance(a: number, b: number): number {
  return Math.abs((((a - b) % 360) + 540) % 360 - 180);
}

function isHiddenByOpening(angle: number, yBottom: number, yTop: number): boolean {
  const centerY = (yBottom + yTop) / 2;
  return FURNACE_OPENINGS.some(
    (op) => Math.abs(centerY - op.y) < 0.62 && angleDistance(angle, op.theta) < 6.25,
  );
}

/** 全炉冷却壁布局：560 个槽位，其中 36 个位于风口/出铁口真实开口范围内被整块剔除。 */
export function buildStaveRows(): StaveRow[] {
  const rows: StaveRow[] = [];
  for (const seg of FURNACE_SEGMENTS) {
    if (!seg.stave) continue;
    const stave = seg.stave;
    const profiles = getWallLayerProfiles(seg.key).layers;
    const cooling = profiles.find((l) => l.layer === 'cooling_stave');
    if (!cooling) continue;
    const innerAt = (y: number) => {
      const t = (y - cooling.inner[0].y) / (cooling.inner[1].y - cooling.inner[0].y);
      return cooling.inner[0].r + (cooling.inner[1].r - cooling.inner[0].r) * t;
    };
    const outerAt = (y: number) => {
      const t = (y - cooling.outer[0].y) / (cooling.outer[1].y - cooling.outer[0].y);
      return cooling.outer[0].r + (cooling.outer[1].r - cooling.outer[0].r) * t;
    };
    const pitch = 360 / stave.columns;
    const startAngle = pitch / 2;
    const bodySpan = pitch - 0.46;
    stave.rows.forEach((r, rowIndex) => {
      const slots: StaveSlot[] = [];
      for (let col = 0; col < stave.columns; col += 1) {
        const angle = startAngle + col * pitch;
        const hiddenByOpening = isHiddenByOpening(angle, r.yBottom, r.yTop);
        slots.push({
          id: `Stave_${seg.key}_${rowIndex + 1}_${String(col + 1).padStart(2, '0')}`,
          segment: seg.key,
          row: rowIndex + 1,
          column: col + 1,
          angle,
          yBottom: r.yBottom,
          yTop: r.yTop,
          innerRadiusBottom: innerAt(r.yBottom),
          innerRadiusTop: innerAt(r.yTop),
          thickness: outerAt((r.yBottom + r.yTop) / 2) - innerAt((r.yBottom + r.yTop) / 2),
          material: stave.material,
          hiddenByOpening,
        });
      }
      rows.push({
        key: `stave_${seg.key}_${rowIndex + 1}`,
        segment: seg.key,
        row: rowIndex + 1,
        material: stave.material,
        columns: stave.columns,
        yBottom: r.yBottom,
        yTop: r.yTop,
        innerRadiusBottom: innerAt(r.yBottom),
        innerRadiusTop: innerAt(r.yTop),
        thickness: outerAt((r.yBottom + r.yTop) / 2) - innerAt((r.yBottom + r.yTop) / 2),
        startAngle,
        pitch,
        bodySpan,
        slots,
      });
    });
  }
  return rows;
}

export function visibleStaveCount(): number {
  return buildStaveRows().reduce((sum, r) => sum + r.slots.filter((s) => !s.hiddenByOpening).length, 0);
}

/** 单行冷却壁弧形实体：两端带封闭径向端面，与锥度匹配。 */
export function createStaveBodyGeometry(row: StaveRow): THREE.BufferGeometry {
  const half = (row.bodySpan * DEG) / 2;
  return createHollowRevolutionGeometry({
    inner: [
      { y: row.yBottom, r: row.innerRadiusBottom },
      { y: row.yTop, r: row.innerRadiusTop },
    ],
    outer: [
      { y: row.yBottom, r: row.innerRadiusBottom + row.thickness },
      { y: row.yTop, r: row.innerRadiusTop + row.thickness },
    ],
    phiStart: -half,
    phiLength: half * 2,
    radialSegments: 5,
    uvScale: 0.75,
  });
}

export function staveAtAngle(row: StaveRow, columnIndex: number): StaveSlot | null {
  return row.slots[columnIndex] ?? null;
}

export function findStaveSlot(id: string): StaveSlot | null {
  for (const row of buildStaveRows()) {
    const slot = row.slots.find((s) => s.id === id);
    if (slot) return slot;
  }
  return null;
}

export function staveWaterPipeLength(): number {
  return 0.36;
}

export function staveRowRadiusAt(row: StaveRow, y: number): number {
  const t = (y - row.yBottom) / (row.yTop - row.yBottom);
  return row.innerRadiusBottom + (row.innerRadiusTop - row.innerRadiusBottom) * t + row.thickness;
}

import * as THREE from 'three';
import type { SectionMode, SectionState, ViewMode } from '@/store/useFurnaceStore';

const DEG = Math.PI / 180;

export interface SectionWindow {
  mode: SectionMode;
  fullCircle: boolean;
  phiStart: number;
  phiLength: number;
  yMin: number;
  yMax: number;
  clipPlanes: THREE.Plane[];
  /** When true the shader keeps the union of the positive half-spaces (used to cut a 90° sector out of 360°). */
  clipIntersection: boolean;
}

/** The single source of truth for section windows, shared by geometry builders and clipping. */
export function getSectionWindow(viewMode: ViewMode, sectionMode: SectionMode, section: SectionState): SectionWindow {
  let mode: SectionMode = sectionMode;
  if (mode === 'none') {
    if (viewMode === 'half') mode = 'half';
    else if (viewMode === 'sector') mode = 'sector';
  }
  if (viewMode === 'layers' || viewMode === 'complete' || viewMode === 'body' || viewMode === 'exploded') {
    if (sectionMode === 'none') mode = 'none';
  }
  const full: SectionWindow = {
    mode,
    fullCircle: true,
    phiStart: 0,
    phiLength: Math.PI * 2,
    yMin: 4.05,
    yMax: 96,
    clipPlanes: [],
    clipIntersection: false,
  };
  if (mode === 'none') return full;

  // 180° half sections (both the fixed half mode and the rotatable "angle" cut) keep the
  // half circle starting at section.angle. At the default 180° this removes front (+Z)
  // and retains the rear 180°, matching the specification.
  if (mode === 'half' || mode === 'angle') {
    const phiStart = (((section.angle % 360) + 360) % 360) * DEG;
    const phiLength = Math.PI;
    const clipPlanes = [new THREE.Plane(new THREE.Vector3(-Math.sin(phiStart), 0, Math.cos(phiStart)), 0)];
    return {
      mode,
      fullCircle: false,
      phiStart,
      phiLength,
      yMin: 4.05,
      yMax: 96,
      clipPlanes,
      clipIntersection: false,
    };
  }
  if (mode === 'sector') {
    // A sector mode removes a wedge (default 90°) and keeps the remaining 270° of
    // the complete exterior. The two planes are combined with clipIntersection=true
    // (union of positive half-spaces) so all but the removed wedge survives clipping.
    const cutSweep = Math.min(180, Math.max(20, section.sweep)) * DEG;
    const cutCenter = section.angle * DEG;
    const cutStart = cutCenter - cutSweep / 2;
    const cutEnd = cutCenter + cutSweep / 2;
    const phiStart = cutEnd;
    const phiLength = Math.PI * 2 - cutSweep;
    const clipPlanes = [
      new THREE.Plane(new THREE.Vector3(Math.sin(cutStart), 0, -Math.cos(cutStart)), 0),
      new THREE.Plane(new THREE.Vector3(-Math.sin(cutEnd), 0, Math.cos(cutEnd)), 0),
    ];
    return { mode, fullCircle: false, phiStart, phiLength, yMin: 4.05, yMax: 96, clipPlanes, clipIntersection: true };
  }
  if (mode === 'x') {
    return { ...full, clipPlanes: [new THREE.Plane(new THREE.Vector3(-1, 0, 0), section.x)] };
  }
  if (mode === 'z') {
    return { ...full, clipPlanes: [new THREE.Plane(new THREE.Vector3(0, 0, -1), section.z)] };
  }
  if (mode === 'top') {
    // 仅炉顶设备消费此局部剖切平面（X=0 纵向对称面）。下部炉体、大框架、上升管和出铁场
    // 继续使用完整全局裁剪列表，因此完全不受影响。
    return { ...full, yMax: 96 };
  }
  // y: horizontal slice with a rebuilt closed top at yMax.
  const yMax = Math.min(90, Math.max(0.5, section.y));
  return {
    mode: 'y',
    fullCircle: true,
    phiStart: 0,
    phiLength: Math.PI * 2,
    yMin: 4.05,
    yMax,
    clipPlanes: [new THREE.Plane(new THREE.Vector3(0, -1, 0), yMax)],
    clipIntersection: false,
  };
}

export function angleInWindow(angleDeg: number, win: SectionWindow): boolean {
  if (win.fullCircle) return true;
  let relative = ((angleDeg * DEG - win.phiStart) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
  return relative <= win.phiLength + 1e-6;
}

/** Clip a two-point linear layer profile to [yLo, yHi]. Returns null if outside. */
export function clipProfile(profile: Array<{ y: number; r: number }>, yLo: number, yHi: number): Array<{ y: number; r: number }> | null {
  const a = profile[0];
  const b = profile[profile.length - 1];
  const lo = Math.max(yLo, a.y);
  const hi = Math.min(yHi, b.y);
  if (hi - lo < 0.02) return null;
  const rAt = (y: number) => a.r + ((b.r - a.r) * (y - a.y)) / (b.y - a.y);
  return [
    { y: lo, r: rAt(lo) },
    { y: hi, r: rAt(hi) },
  ];
}

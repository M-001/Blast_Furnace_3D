import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { FOUNDATION, TOP_FRAME } from '@/config/equipmentParams';
import { createHollowRevolutionGeometry } from '@/geometry/hollowRevolution';
import { getMaterial } from '@/materials/pbrMaterials';
import { useFurnaceStore } from '@/store/useFurnaceStore';
import { Pickable } from '../Pickable';
import { box, merge } from '../buildGeometry';
import { angleInWindow, getSectionWindow } from '../section';

const DEG = Math.PI / 180;

export function Foundation() {
  const concrete = getMaterial('concrete');
  const pad = getMaterial('foundation_pad');
  const viewMode = useFurnaceStore((s) => s.viewMode);
  const sectionMode = useFurnaceStore((s) => s.sectionMode);
  const section = useFurnaceStore((s) => s.section);
  const quality = useFurnaceStore((s) => s.quality);
  const win = getSectionWindow(viewMode, sectionMode, section);

  const ringGeo = useMemo(() => {
    const base = quality === 'high' ? 128 : quality === 'medium' ? 72 : 40;
    const radialSegments = Math.max(10, Math.round(base * (win.phiLength / (Math.PI * 2))));
    const ring = createHollowRevolutionGeometry({
      inner: [{ y: 0, r: FOUNDATION.ringInnerRadius }, { y: FOUNDATION.topY, r: FOUNDATION.ringInnerRadius }],
      outer: [{ y: 0, r: FOUNDATION.ringOuterRadius }, { y: FOUNDATION.topY, r: FOUNDATION.ringOuterRadius }],
      phiStart: win.phiStart,
      phiLength: win.phiLength,
      radialSegments,
      uvScale: 0.035,
    });
    const parts = [ring];
    for (let i = 0; i < FOUNDATION.buttressCount; i += 1) {
      const angle = 22.5 + i * (360 / FOUNDATION.buttressCount);
      if (!angleInWindow(angle, win)) continue;
      const rad = angle * DEG;
      const radial = FOUNDATION.ringOuterRadius + 0.25;
      const g = new THREE.BoxGeometry(1.9, 3.5, 2.2);
      g.rotateY(-rad);
      g.translate(Math.cos(rad) * radial, 1.75, Math.sin(rad) * radial);
      parts.push(g);
    }
    const merged = merge(parts);
    parts.forEach((g) => g.dispose());
    return merged;
  }, [win.phiStart, win.phiLength, quality]);

  useEffect(() => () => ringGeo.dispose(), [ringGeo]);

  const padGeo = useMemo(() => {
    // 垫层顶面精准落在 Y = 0.0m，底部延伸至 Y = -0.22m，与深色舞台地面拉开间距消除 Z-fighting。
    return box(FOUNDATION.groundPadSize, 0.22, FOUNDATION.groundPadSize, 0, -0.11, 0);
  }, []);

  const pedestalGeo = useMemo(() => {
    const parts: THREE.BufferGeometry[] = [];
    const r = TOP_FRAME.columnXZ;
    for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      parts.push(box(FOUNDATION.pedestalSize, FOUNDATION.pedestalHeight + 0.3, FOUNDATION.pedestalSize, sx * r, (FOUNDATION.pedestalHeight + 0.3) / 2, sz * r));
    }
    const merged = merge(parts);
    parts.forEach((g) => g.dispose());
    return merged;
  }, []);

  return (
    <group name="foundation">
      <Pickable id="foundation.ring">
        <mesh geometry={ringGeo} material={concrete} castShadow receiveShadow />
        <mesh geometry={padGeo} material={concrete} receiveShadow />
      </Pickable>
      <Pickable id="foundation.pedestals">
        <mesh geometry={pedestalGeo} material={concrete} castShadow receiveShadow />
      </Pickable>
    </group>
  );
}

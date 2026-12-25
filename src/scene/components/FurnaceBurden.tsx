import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { ELEVATION, FURNACE_AZIMUTH } from '@/config/furnaceParams';
import { buildFurnaceBurden } from '@/geometry/furnaceBurden';
import { innerRadiusAt } from '@/geometry/furnaceProfile';
import { getMaterial } from '@/materials/pbrMaterials';
import { useFurnaceStore } from '@/store/useFurnaceStore';
import { Pickable, useFocusAlias } from '../Pickable';
import { angleInWindow, getSectionWindow, type SectionWindow } from '../section';

const DEG = Math.PI / 180;

let sparkSpriteCache: THREE.CanvasTexture | null = null;
function getSparkSprite(): THREE.CanvasTexture {
  if (sparkSpriteCache) return sparkSpriteCache;
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const g = ctx.createRadialGradient(size / 2, size / 2, 1, size / 2, size / 2, size / 2);
    g.addColorStop(0, 'rgba(255,252,230,1)');
    g.addColorStop(0.28, 'rgba(255,196,88,0.92)');
    g.addColorStop(0.62, 'rgba(255,98,22,0.42)');
    g.addColorStop(1, 'rgba(255,60,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  sparkSpriteCache = tex;
  return tex;
}

interface EmberSeed {
  kind: 'raceway' | 'gas' | 'drip';
  angleDeg: number;
  phase: number;
  speed: number;
  radialBias: number;
  spread: number;
}

function pointInsideSection(x: number, y: number, z: number, win: SectionWindow): boolean {
  if (y > win.yMax - 0.08 || y < win.yMin) return false;
  if (!win.fullCircle) {
    const deg = ((Math.atan2(z, x) * 180) / Math.PI + 360) % 360;
    if (!angleInWindow(deg, win)) return false;
  }
  if (win.clipPlanes.length > 0) {
    const p = new THREE.Vector3(x, y, z);
    if (!win.clipIntersection) {
      for (const pl of win.clipPlanes) {
        if (pl.distanceToPoint(p) < 0.04) return false;
      }
    } else {
      let anyInside = false;
      for (const pl of win.clipPlanes) {
        if (pl.distanceToPoint(p) >= 0.04) { anyInside = true; break; }
      }
      if (!anyInside) return false;
    }
  }
  return true;
}

/** Animated blast-combustion sparks, ascending hot gas embers through coke slits, and molten droplets. */
function SmeltingParticles({ win, visible }: { win: SectionWindow; visible: boolean }) {
  const pointsRef = useRef<THREE.Points>(null);

  const { seeds, geometry, material } = useMemo(() => {
    const list: EmberSeed[] = [];
    // 1. 32 tuyere raceways x 6 swirling blast sparks = 192
    for (let t = 0; t < FURNACE_AZIMUTH.tuyereCount; t += 1) {
      const deg = FURNACE_AZIMUTH.tuyereStartDeg + t * FURNACE_AZIMUTH.tuyereStepDeg;
      for (let k = 0; k < 6; k += 1) {
        list.push({
          kind: 'raceway',
          angleDeg: deg + (k - 2.5) * 0.7,
          phase: (t * 0.17 + k / 6) % 1,
          speed: 0.72 + (k % 3) * 0.19,
          radialBias: 0.15 + (k % 4) * 0.22,
          spread: (k % 2 === 0 ? 1 : -1) * (0.08 + (k % 3) * 0.07),
        });
      }
    }
    // 2. 96 ascending reducing-gas embers rising from raceways through cohesive coke slits into shaft
    for (let i = 0; i < 96; i += 1) {
      list.push({
        kind: 'gas',
        angleDeg: (i * 360) / 96 + (i % 3) * 2.1,
        phase: (i * 0.6180339) % 1,
        speed: 0.16 + (i % 5) * 0.032,
        radialBias: 0.25 + ((i * 7) % 11) / 15,
        spread: ((i % 7) - 3) * 0.06,
      });
    }
    // 3. 48 dripping hot-metal & slag droplets falling from cohesive roots into the slag/iron bath
    for (let i = 0; i < 48; i += 1) {
      list.push({
        kind: 'drip',
        angleDeg: (i * 360) / 48 + 3.5,
        phase: (i * 0.37) % 1,
        speed: 0.38 + (i % 4) * 0.08,
        radialBias: 0.22 + ((i * 5) % 9) / 12,
        spread: 0,
      });
    }

    const count = list.length;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const cWhiteGold = new THREE.Color('#fff5cc');
    const cOrange = new THREE.Color('#ff7b1c');
    const cHotRed = new THREE.Color('#ff4510');
    const cSlagGold = new THREE.Color('#ffaa33');

    for (let i = 0; i < count; i += 1) {
      const s = list[i];
      const col = s.kind === 'raceway'
        ? cWhiteGold.clone().lerp(cOrange, s.radialBias * 0.7)
        : s.kind === 'gas'
          ? cOrange.clone().lerp(cHotRed, s.radialBias * 0.65)
          : cSlagGold;
      colors[i * 3] = col.r;
      colors[i * 3 + 1] = col.g;
      colors[i * 3 + 2] = col.b;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const mat = new THREE.PointsMaterial({
      size: 0.36,
      map: getSparkSprite(),
      vertexColors: true,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
    });

    return { seeds: list, geometry: geo, material: mat };
  }, []);

  useEffect(() => () => {
    geometry.dispose();
    material.dispose();
  }, [geometry, material]);

  useFrame(({ clock }) => {
    if (!visible || !pointsRef.current) return;
    const t = clock.getElapsedTime();
    const pos = geometry.getAttribute('position') as THREE.BufferAttribute;

    for (let i = 0; i < seeds.length; i += 1) {
      const s = seeds[i];
      const u = (s.phase + t * s.speed) % 1;
      const rad = s.angleDeg * DEG;
      let x = 0;
      let y = 0;
      let z = 0;

      if (s.kind === 'raceway') {
        // Blast jet shoots inward from R=6.05m to R=4.55m, then curls upward in the raceway vortex
        const jet = u < 0.55 ? u / 0.55 : 1 - (u - 0.55) / 0.45 * 0.35;
        const r = 6.02 - jet * 1.48;
        const swirl = Math.sin(u * Math.PI * 2 + s.radialBias * 6) * 0.34;
        y = ELEVATION.tuyereCenter - 0.12 + Math.pow(u, 1.25) * 0.78 + swirl * 0.35;
        const tang = s.spread + swirl * 0.45;
        x = Math.cos(rad) * r - Math.sin(rad) * tang;
        z = Math.sin(rad) * r + Math.cos(rad) * tang;
      } else if (s.kind === 'gas') {
        // Hot reducing gas rises from Y=13.8m up to Y=29.5m, weaving through cohesive coke slits
        y = 13.8 + u * 15.6;
        const rMax = innerRadiusAt(Math.min(37, y)) - 0.25;
        const wave = 0.12 * Math.sin(u * Math.PI * 4 + s.phase * 10);
        const rFrac = Math.min(0.94, Math.max(0.08, s.radialBias * (1 - u * 0.32) + wave));
        const r = rMax * rFrac;
        const swirlRad = rad + u * 0.45 + s.spread;
        x = Math.cos(swirlRad) * r;
        z = Math.sin(swirlRad) * r;
      } else {
        // Molten iron & slag droplets dripping from Y=17.4m down into bath top Y=11.2m
        y = 17.4 - u * 6.15;
        const r = (innerRadiusAt(y) - 0.4) * Math.min(0.92, s.radialBias + 0.14);
        x = Math.cos(rad) * r;
        z = Math.sin(rad) * r;
      }

      if (pointInsideSection(x, y, z, win)) {
        pos.setXYZ(i, x, y, z);
      } else {
        // Park hidden particles far below stage without reallocating buffers
        pos.setXYZ(i, 0, -999, 0);
      }
    }
    pos.needsUpdate = true;
  });

  if (!visible) return null;
  return (
    <group name="__burden_fx">
      <points ref={pointsRef} geometry={geometry} material={material} frustumCulled={false} renderOrder={6} />
    </group>
  );
}

export function FurnaceBurden() {
  const rootRef = useRef<THREE.Group>(null);
  useFocusAlias('furnace.burden', rootRef);

  const smeltingActive = useFurnaceStore((s) => s.smeltingActive);
  const viewMode = useFurnaceStore((s) => s.viewMode);
  const sectionMode = useFurnaceStore((s) => s.sectionMode);
  const section = useFurnaceStore((s) => s.section);
  const quality = useFurnaceStore((s) => s.quality);
  const visibility = useFurnaceStore((s) => s.visibility);
  const explodeVertical = useFurnaceStore((s) => s.explodeVertical);
  const ev = viewMode === 'exploded' ? explodeVertical : 0;

  const win = getSectionWindow(viewMode, sectionMode, section);

  const bundle = useMemo(
    () =>
      buildFurnaceBurden({
        phiStart: win.phiStart,
        phiLength: win.phiLength,
        yMin: win.yMin,
        yMax: win.yMax,
        quality,
      }),
    [win.phiStart, win.phiLength, win.yMin, win.yMax, quality],
  );

  useEffect(() => () => bundle.dispose(), [bundle]);

  const oreMat = getMaterial('iron_ore');
  const cokeMat = getMaterial('coke_bed');
  const cohesiveMat = getMaterial('cohesive_zone');
  const drippingMat = getMaterial('dripping_coke');
  const racewayFireMat = getMaterial('raceway_fire');
  const racewayCoreMat = getMaterial('raceway_core');
  const slagMat = getMaterial('molten_slag');
  const hotIronMat = getMaterial('hot_metal');

  // Subtle living pulse on combustion raceways & semi-molten cohesive zone
  useFrame(({ clock }) => {
    if (!smeltingActive) return;
    const t = clock.getElapsedTime();
    racewayCoreMat.emissiveIntensity = 2.05 + 0.38 * Math.sin(t * 7.4);
    racewayFireMat.emissiveIntensity = 1.48 + 0.24 * Math.sin(t * 5.1 + 0.7);
    cohesiveMat.emissiveIntensity = 0.92 + 0.12 * Math.sin(t * 2.6);
  });

  if (!smeltingActive) return null;

  const showParticles =
    quality !== 'low' &&
    visibility['burden.raceway'] !== false &&
    (viewMode !== 'complete' || sectionMode !== 'none');

  return (
    <group ref={rootRef} name="furnace_burden">
      {/* 1. 块状带：10 层 V 形矿焦交替布料层 + 中心焦窗 + 溜槽落料颗粒束 */}
      <Pickable id="burden.lumpy" position={[0, ev * 14.5, 0]}>
        <mesh geometry={bundle.ironOre} material={oreMat} receiveShadow />
        <mesh geometry={bundle.coke} material={cokeMat} receiveShadow />
        <mesh geometry={bundle.chargeStream} material={oreMat} />
      </Pickable>

      {/* 2. 软熔带：倒 V 形半熔融发光拱带 */}
      <Pickable id="burden.cohesive" position={[0, ev * 8.2, 0]}>
        <mesh geometry={bundle.cohesive} material={cohesiveMat} />
      </Pickable>

      {/* 3. 滴落带死料柱 + 32 风口鼓风燃烧回旋腔 */}
      <Pickable id="burden.raceway" position={[0, ev * 2.4, 0]}>
        <mesh geometry={bundle.dripping} material={drippingMat} />
        <mesh geometry={bundle.raceways} material={racewayFireMat} renderOrder={4} />
        <mesh geometry={bundle.racewayCores} material={racewayCoreMat} renderOrder={3} />
      </Pickable>

      {/* 4. 炉缸下部炽热铁水池 + 上部浮渣层 */}
      <Pickable id="burden.bath" position={[0, ev * 0.6, 0]}>
        <mesh geometry={bundle.slagBath} material={slagMat} />
        <mesh geometry={bundle.ironBath} material={hotIronMat} />
      </Pickable>

      {/* 炉膛内部真实火光点光源（不投射阴影，零额外阴影开销） */}
      <pointLight position={[0, 13.3, 0]} color="#ff8c2a" intensity={18} distance={15} decay={1.6} />
      <pointLight position={[0, 19.5, 0]} color="#ff5916" intensity={9} distance={14} decay={1.7} />

      <SmeltingParticles win={win} visible={showParticles && ev < 0.05} />
    </group>
  );
}

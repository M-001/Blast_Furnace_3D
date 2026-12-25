import * as THREE from 'three';
import { MATERIAL_COLORS } from '../config/materialsConfig';
import { getProceduralTexture, type ProceduralTextureKind } from './proceduralTextures';

export interface MaterialDefinition {
  color: string;
  roughness: number;
  metalness: number;
  texture?: ProceduralTextureKind;
  transparent?: boolean;
  opacity?: number;
  emissive?: string;
  emissiveIntensity?: number;
  depthWrite?: boolean;
  side?: THREE.Side;
}

const C = MATERIAL_COLORS;

/** 程序化 PBR 材质登记表；每个 key 对应一个可导出的标准材质。 */
export const MATERIAL_DEFINITIONS: Record<string, MaterialDefinition> = {
  steel_shell: { color: '#ffffff', roughness: 0.55, metalness: 0.68, texture: 'shell' },
  primary_steel: { color: C.primarySteel, roughness: 0.5, metalness: 0.58 },
  secondary_steel: { color: C.secondarySteel, roughness: 0.54, metalness: 0.5 },
  truss: { color: C.truss, roughness: 0.56, metalness: 0.48 },
  platform_deck: { color: '#ffffff', roughness: 0.62, metalness: 0.45, texture: 'deck' },
  railing: { color: C.railing, roughness: 0.5, metalness: 0.35 },
  warning: { color: C.warningYellow, roughness: 0.46, metalness: 0.28 },
  bustle: { color: C.bustle, roughness: 0.46, metalness: 0.64 },
  gas_pipe: { color: C.gasPipe, roughness: 0.48, metalness: 0.56, side: THREE.DoubleSide },
  gas_liner: { color: '#202830', roughness: 0.68, metalness: 0.32, side: THREE.DoubleSide },
  water_pipe: { color: C.waterPipe, roughness: 0.42, metalness: 0.5 },
  valve_red: { color: C.valveRed, roughness: 0.48, metalness: 0.35 },
  electrical_teal: { color: C.electricalTeal, roughness: 0.5, metalness: 0.35 },
  copper_stave: { color: '#ffffff', roughness: 0.36, metalness: 0.82, texture: 'copper' },
  iron_stave: { color: '#ffffff', roughness: 0.6, metalness: 0.55, texture: 'iron' },
  tuyere_copper: { color: '#ffffff', roughness: 0.34, metalness: 0.86, texture: 'copper' },
  tuyere_steel: { color: '#8a9297', roughness: 0.5, metalness: 0.62 },
  refractory_brick: { color: '#ffffff', roughness: 0.91, metalness: 0.02, texture: 'refractory' },
  carbon_brick: { color: '#ffffff', roughness: 0.83, metalness: 0.12, texture: 'carbon' },
  ceramic_cup: { color: '#ffffff', roughness: 0.78, metalness: 0.04, texture: 'ceramic' },
  ramming_fill: { color: '#ffffff', roughness: 0.96, metalness: 0.0, texture: 'fill' },
  concrete: { color: '#ffffff', roughness: 0.93, metalness: 0.02, texture: 'concrete' },
  foundation_pad: { color: '#6d7a84', roughness: 0.96, metalness: 0.02, texture: 'concrete' },
  glass: { color: C.glass, roughness: 0.12, metalness: 0.1, transparent: true, opacity: 0.22, depthWrite: false },
  elevator_glass: { color: C.elevatorGlass, roughness: 0.14, metalness: 0.05, transparent: true, opacity: 0.26, depthWrite: false },
  elevator_panel: { color: C.elevatorPanel, roughness: 0.45, metalness: 0.45 },
  belt_rubber: { color: '#ffffff', roughness: 0.86, metalness: 0.04, texture: 'rubber' },
  belt_surface: { color: '#ffffff', roughness: 0.78, metalness: 0.04, texture: 'belt' },
  belt_bracket: { color: C.beltBracket, roughness: 0.44, metalness: 0.62 },
  white_steel: { color: C.whiteSteel, roughness: 0.48, metalness: 0.48 },
  hot_metal: { color: '#D87832', roughness: 0.42, metalness: 0.55, emissive: '#FF7A1F', emissiveIntensity: 0.92 },
  molten_slag: { color: '#4E2C22', roughness: 0.82, metalness: 0.08, emissive: '#6B2412', emissiveIntensity: 0.34 },
  hot_glow: { color: '#FFB14D', roughness: 0.5, metalness: 0.1, emissive: '#FF7B1F', emissiveIntensity: 1.1 },
  iron_ore: { color: '#ffffff', roughness: 0.88, metalness: 0.14, texture: 'ore' },
  coke_bed: { color: '#ffffff', roughness: 0.93, metalness: 0.06, texture: 'coke' },
  cohesive_zone: { color: '#E06830', roughness: 0.58, metalness: 0.2, texture: 'ore', emissive: '#FF5514', emissiveIntensity: 0.96 },
  dripping_coke: { color: '#6E3B2C', roughness: 0.84, metalness: 0.08, texture: 'coke', emissive: '#FF4510', emissiveIntensity: 0.72 },
  raceway_fire: { color: '#FFC258', roughness: 0.32, metalness: 0.04, emissive: '#FF8619', emissiveIntensity: 1.55, transparent: true, opacity: 0.86, depthWrite: false },
  raceway_core: { color: '#FFF7DA', roughness: 0.18, metalness: 0.0, emissive: '#FFD470', emissiveIntensity: 2.15 },
  highlight: { color: '#FFD57A', roughness: 0.3, metalness: 0.2, transparent: true, opacity: 0.42, emissive: '#FFB23D', emissiveIntensity: 1.3, depthWrite: false, side: THREE.DoubleSide },
  dust: { color: '#C7BEAE', roughness: 0.92, metalness: 0, transparent: true, opacity: 0.38, depthWrite: false },
  rubber_dark: { color: '#232B31', roughness: 0.85, metalness: 0.05 },
};

const materials = new Map<string, THREE.MeshStandardMaterial>();
let globalClippingPlanes: THREE.Plane[] = [];
let clippingEnabled = false;
let clippingIntersection = false;

export type TransparencyCategory = 'structure' | 'shell' | 'cooling' | 'refractory' | 'pipes';
export type TransparencyValues = Record<TransparencyCategory, number>;

/** Shared material keys controlled by the five transparency sliders of the透视 display mode. */
export const TRANSPARENCY_KEYS: Record<TransparencyCategory, string[]> = {
  structure: ['primary_steel', 'secondary_steel', 'truss', 'platform_deck', 'railing', 'warning', 'white_steel', 'concrete', 'foundation_pad'],
  shell: ['steel_shell'],
  cooling: ['copper_stave', 'iron_stave'],
  refractory: ['refractory_brick', 'carbon_brick', 'ceramic_cup', 'ramming_fill'],
  pipes: ['gas_pipe', 'bustle', 'water_pipe', 'valve_red', 'hot_metal', 'molten_slag'],
};

let transparencyEnabled = false;
let transparencyValues: TransparencyValues | null = null;

export interface MaterialVariantOptions {
  opacity?: number;
  transparent?: boolean;
}

function buildMaterial(key: string, options?: MaterialVariantOptions): THREE.MeshStandardMaterial {
  const def = MATERIAL_DEFINITIONS[key];
  if (!def) {
    throw new Error(`Unknown material definition: ${key}`);
  }
  const transparent = options?.transparent ?? def.transparent ?? false;
  const opacity = options?.opacity ?? def.opacity ?? 1;
  const map = def.texture ? getProceduralTexture(def.texture) : null;
  const material = new THREE.MeshStandardMaterial({
    name: key,
    color: new THREE.Color(def.color),
    roughness: def.roughness,
    metalness: def.metalness,
    map,
    bumpMap: def.texture && key !== 'shell' ? map : null,
    bumpScale: def.texture === 'concrete' ? 0.012 : def.texture === 'ore' || def.texture === 'coke' ? 0.022 : 0.01,
    transparent,
    opacity,
    depthWrite: def.depthWrite ?? !transparent,
    emissive: def.emissive ? new THREE.Color(def.emissive) : new THREE.Color('#000000'),
    emissiveIntensity: def.emissiveIntensity ?? 0,
    side: def.side ?? THREE.FrontSide,
    envMapIntensity: 0.95,
  });
  if (globalClippingPlanes.length > 0) {
    material.clippingPlanes = globalClippingPlanes;
    material.clipShadows = true;
    material.clipIntersection = clippingIntersection;
  }
  return material;
}

/**
 * 全应用共享的 PBR 材质。透明变体按 (key, opacity) 缓存，避免 UI 滑块每帧新建材质。
 */
export function getMaterial(key: string, options?: MaterialVariantOptions): THREE.MeshStandardMaterial {
  const transparent = options?.transparent ?? false;
  const opacity = options?.opacity;
  const variant =
    transparent || (opacity !== undefined && opacity < 1)
      ? `@t:${(opacity ?? MATERIAL_DEFINITIONS[key]?.opacity ?? 1).toFixed(2)}`
      : '';
  const id = `${key}${variant}`;
  let material = materials.get(id);
  if (!material) {
    material = buildMaterial(key, options);
    material.userData.variantOf = key;
    materials.set(id, material);
  }
  return material;
}

/** 仅供导出用的一次性独立材质，外部不缓存、不参与场景裁剪。 */
export function cloneMaterialForExport(key: string): THREE.MeshStandardMaterial {
  const material = buildMaterial(key).clone();
  material.clippingPlanes = [];
  material.name = key;
  return material;
}

export function getAllMaterials(): THREE.MeshStandardMaterial[] {
  return [...materials.values()];
}

export function setGlobalClippingPlanes(planes: THREE.Plane[], clipIntersection = false): void {
  globalClippingPlanes = planes;
  const enabled = planes.length > 0;
  const modeChanged = enabled !== clippingEnabled || clipIntersection !== clippingIntersection;
  clippingEnabled = enabled;
  clippingIntersection = clipIntersection;
  for (const material of materials.values()) {
    material.clippingPlanes = enabled ? planes : [];
    material.clipShadows = enabled;
    material.clipIntersection = enabled ? clipIntersection : false;
    if (modeChanged) material.needsUpdate = true;
  }
}

/** Apply or clear five-category transparency to the shared PBR material registry. */
export function setTransparencyOverride(enabled: boolean, values?: TransparencyValues): void {
  transparencyEnabled = enabled;
  transparencyValues = enabled && values ? { ...values } : null;
  for (const [category, keys] of Object.entries(TRANSPARENCY_KEYS) as Array<[TransparencyCategory, string[]]>) {
    for (const key of keys) {
      const def = MATERIAL_DEFINITIONS[key];
      if (!def) continue;
      const material = getMaterial(key);
      const baseTransparent = def.transparent ?? false;
      const baseOpacity = def.opacity ?? 1;
      const baseDepthWrite = def.depthWrite ?? !baseTransparent;
      const opacity = enabled && transparencyValues ? Math.max(0, Math.min(1, transparencyValues[category])) : baseOpacity;
      const transparent = enabled ? opacity < 0.999 : baseTransparent;
      const depthWrite = enabled ? opacity >= 0.999 : baseDepthWrite;
      if (enabled) {
        material.userData.bfBaseOpacity = baseOpacity;
        material.userData.bfBaseTransparent = baseTransparent;
        material.userData.bfBaseDepthWrite = baseDepthWrite;
      }
      if (material.opacity !== opacity || material.transparent !== transparent || material.depthWrite !== depthWrite) {
        material.opacity = opacity;
        material.transparent = transparent;
        material.depthWrite = depthWrite;
        material.needsUpdate = true;
      }
    }
  }
}

export function getTransparencyOverrideState(): { enabled: boolean; values: TransparencyValues | null } {
  return { enabled: transparencyEnabled, values: transparencyValues };
}

export function getGlobalClippingPlanes(): THREE.Plane[] {
  return globalClippingPlanes;
}

export function disposeAllMaterials(): void {
  for (const m of materials.values()) m.dispose();
  materials.clear();
}

import { create } from 'zustand';
import { LAYER_TREE, LEAF_IDS, MODEL_TREE, TREE_NODE_MAP, nodeLeaves } from '../config/modelTree';
import type { LayerKey } from '../config/furnaceParams';
import type { TransparencyCategory, TransparencyValues } from '../materials/pbrMaterials';

export type ViewMode = 'complete' | 'body' | 'half' | 'sector' | 'layers' | 'exploded';
export type SectionMode = 'none' | 'x' | 'z' | 'y' | 'angle' | 'half' | 'sector' | 'top';
export type CameraPresetId =
  | 'iso'
  | 'front'
  | 'back'
  | 'left'
  | 'right'
  | 'top'
  | 'bottom'
  | 'topgear'
  | 'tuyere'
  | 'hearth'
  | 'section';
export type InspectorTab = 'component' | 'layers' | 'validation';
export type QualityTier = 'high' | 'medium' | 'low';

export interface SectionState {
  x: number;
  z: number;
  y: number;
  /** 'angle' 模式：裁剪平面法向的方位角；'sector' 模式：保留扇区的起始角。 */
  angle: number;
  /** 扇区保留角度，度。 */
  sweep: number;
}

export interface ViewState {
  viewMode: ViewMode;
  sectionMode: SectionMode;
  section: SectionState;
  /** 阻尼动画驱动的实际爆炸位移（各组件读取此值）。 */
  explodeRadial: number;
  explodeVertical: number;
  /** 爆炸控制面板的目标系数：实际位移 = 总展开 × 方向系数。 */
  explodeTotal: number;
  explodeRadialCoeff: number;
  explodeVerticalCoeff: number;
  transparency: TransparencyValues;
  layerVisible: Record<LayerKey, boolean>;
  visibility: Record<string, boolean>;
  expanded: Record<string, boolean>;
  selectedId: string | null;
  hoveredId: string | null;
  focusRequest: { id: string; nonce: number } | null;
  cameraRequest: { preset: CameraPresetId; nonce: number } | null;
  cameraPreset: CameraPresetId;
  orthographic: boolean;
  autoRotate: boolean;
  quality: QualityTier;
  leftOpen: boolean;
  rightOpen: boolean;
  inspectorTab: InspectorTab;
  toast: string | null;
  validationOpen: boolean;
  /** 透明模式/属性面板可单独隐藏封闭通廊罩壳。 */
  beltGalleryVisible: boolean;
  /** 炉内矿焦料柱与风口鼓风燃烧冶炼运行态开关（默认开启，关闭即为干净空炉检修态）。 */
  smeltingActive: boolean;
}

export interface ViewActions {
  setViewMode: (mode: ViewMode) => void;
  setSectionMode: (mode: SectionMode) => void;
  setSectionValue: (key: keyof SectionState, value: number) => void;
  setExplodeRadial: (value: number) => void;
  setExplodeVertical: (value: number) => void;
  setExplodeTotal: (value: number) => void;
  setTransparency: (category: TransparencyCategory, value: number) => void;
  resetTransparency: () => void;
  toggleLayer: (key: LayerKey) => void;
  setLayerVisible: (key: LayerKey, visible: boolean) => void;
  isolateLayer: (key: LayerKey | null) => void;
  toggleNode: (id: string) => void;
  isolateNode: (id: string) => void;
  showAll: () => void;
  toggleExpanded: (id: string) => void;
  expandAll: (expanded: boolean) => void;
  select: (id: string | null) => void;
  hover: (id: string | null) => void;
  requestFocus: (id: string) => void;
  requestCamera: (preset: CameraPresetId) => void;
  toggleProjection: () => void;
  toggleAutoRotate: () => void;
  setQuality: (quality: QualityTier) => void;
  toggleLeft: () => void;
  toggleRight: () => void;
  setInspectorTab: (tab: InspectorTab) => void;
  showToast: (message: string) => void;
  setValidationOpen: (open: boolean) => void;
  toggleBeltGallery: () => void;
  toggleSmelting: () => void;
  setSmeltingActive: (active: boolean) => void;
}

export type FurnaceStore = ViewState & ViewActions;

const initialVisibility: Record<string, boolean> = {};
for (const id of LEAF_IDS) initialVisibility[id] = true;
// 内部空间默认保持空炉；教学参考用的死铁层仅允许在模型树中手动勾选显示。
initialVisibility['furnace.deadIron'] = false;

const initialLayerVisible = Object.fromEntries(LAYER_TREE.map((n) => [n.layerKey, true])) as Record<LayerKey, boolean>;

const initialExpanded: Record<string, boolean> = {
  furnace_body: true,
  top_charging: true,
  belt_conveyor: false,
  gas_system: false,
  hot_blast: true,
  cooling_water: false,
  casthouse: false,
  steel_structure: false,
  foundation: false,
  'wall.all': false,
};

export const INITIAL_SECTION: SectionState = { x: 0, z: 0, y: 30, angle: 180, sweep: 90 };
export const INITIAL_TRANSPARENCY: TransparencyValues = {
  structure: 0.22,
  shell: 0.32,
  cooling: 0.42,
  refractory: 0.52,
  pipes: 0.34,
};
const INITIAL_VALUES = {
  explodeRadial: 0,
  explodeVertical: 0,
  explodeTotal: 0,
  explodeRadialCoeff: 0.85,
  explodeVerticalCoeff: 0.65,
  transparency: { ...INITIAL_TRANSPARENCY },
};

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export const useFurnaceStore = create<FurnaceStore>()((set, get) => ({
  viewMode: 'complete',
  sectionMode: 'none',
  section: { ...INITIAL_SECTION },
  ...INITIAL_VALUES,
  layerVisible: { ...initialLayerVisible },
  visibility: { ...initialVisibility },
  expanded: { ...initialExpanded },
  selectedId: null,
  hoveredId: null,
  focusRequest: null,
  cameraRequest: null,
  cameraPreset: 'iso',
  orthographic: false,
  autoRotate: false,
  quality: 'high',
  leftOpen: true,
  rightOpen: true,
  inspectorTab: 'component',
  toast: null,
  validationOpen: false,
  beltGalleryVisible: true,
  smeltingActive: true,

  setViewMode: (mode) => {
    const { sectionMode, section } = get();
    let nextSectionMode = sectionMode;
    let nextSection = section;
    if (mode === 'half' || mode === 'sector') {
      nextSectionMode = mode;
      nextSection = mode === 'half'
        ? { ...section, angle: 180, sweep: 90 }
        : { ...section, angle: 0, sweep: 90 };
    } else {
      // 展示模式与平面剖切互斥；切回完整/本体/分层/爆炸时收起所有剖切。
      nextSectionMode = 'none';
    }
    set({ viewMode: mode, sectionMode: nextSectionMode, section: nextSection });
    if (mode === 'layers') {
      set({
        explodeRadial: 0,
        explodeVertical: 0,
        explodeTotal: 0,
        transparency: { ...INITIAL_TRANSPARENCY },
      });
    } else if (mode === 'exploded') {
      set({
        explodeRadial: 0,
        explodeVertical: 0,
        explodeTotal: Math.max(get().explodeTotal, 1),
        explodeRadialCoeff: Math.max(get().explodeRadialCoeff, 0.85),
        explodeVerticalCoeff: Math.max(get().explodeVerticalCoeff, 0.65),
      });
    } else {
      // 回到完整/本体/剖切时清除爆炸位移，避免模式之间串味。
      set({ explodeRadial: 0, explodeVertical: 0, explodeTotal: 0 });
    }
  },
  setSectionMode: (mode) => {
    const { viewMode, section } = get();
    let nextView = viewMode;
    if (mode === 'half' || mode === 'sector') {
      nextView = mode;
      const nextSection = mode === 'half'
        ? { ...section, angle: 180, sweep: 90 }
        : { ...section, angle: 0, sweep: 90 };
      set({ section: nextSection, explodeRadial: 0, explodeVertical: 0, explodeTotal: 0 });
    } else if (nextView === 'half' || nextView === 'sector') {
      nextView = 'complete';
      set({ explodeRadial: 0, explodeVertical: 0, explodeTotal: 0 });
    }
    set({ sectionMode: mode, viewMode: nextView });
  },
  setSectionValue: (key, value) => {
    const s = get().section;
    const ranges: Record<keyof SectionState, [number, number]> = {
      x: [-10, 10],
      z: [-10, 10],
      y: [0.5, 90],
      angle: [0, 360],
      sweep: [20, 180],
    };
    set({ section: { ...s, [key]: clamp(value, ranges[key][0], ranges[key][1]) } });
  },
  setExplodeRadial: (value) => set({ explodeRadialCoeff: clamp(value, 0, 1.5) }),
  setExplodeVertical: (value) => set({ explodeVerticalCoeff: clamp(value, 0, 1.5) }),
  setExplodeTotal: (value) => set({ explodeTotal: clamp(value, 0, 1) }),
  setTransparency: (category, value) => set((s) => ({
    transparency: { ...s.transparency, [category]: clamp(value, 0, 1) },
  })),
  resetTransparency: () => set({ transparency: { ...INITIAL_TRANSPARENCY } }),
  toggleLayer: (key) => {
    const { layerVisible } = get();
    set({ layerVisible: { ...layerVisible, [key]: !layerVisible[key] } });
  },
  setLayerVisible: (key, visible) => set((s) => ({ layerVisible: { ...s.layerVisible, [key]: visible } })),
  isolateLayer: (key) => {
    if (key === null) {
      set((s) => ({
        layerVisible: { ...s.layerVisible, ...Object.fromEntries(LAYER_TREE.map((n) => [n.layerKey, true])) },
      }));
      return;
    }
    set({
      layerVisible: Object.fromEntries(LAYER_TREE.map((n) => [n.layerKey, n.layerKey === key])) as Record<LayerKey, boolean>,
    });
  },
  toggleNode: (id) => {
    const node = TREE_NODE_MAP[id];
    if (!node) return;
    const leaves = nodeLeaves(node);
    const { visibility } = get();
    const allOn = leaves.every((leaf) => visibility[leaf] !== false);
    const next = { ...visibility };
    for (const leaf of leaves) next[leaf] = !allOn;
    set({ visibility: next });
  },
  isolateNode: (id) => {
    const node = TREE_NODE_MAP[id];
    if (!node) return;
    const keep = new Set(nodeLeaves(node));
    const next: Record<string, boolean> = {};
    for (const leaf of LEAF_IDS) next[leaf] = keep.has(leaf);
    set({ visibility: next, layerVisible: { ...initialLayerVisible } });
  },
  showAll: () => set({ visibility: { ...initialVisibility }, layerVisible: { ...initialLayerVisible } }),
  toggleExpanded: (id) => set((s) => ({ expanded: { ...s.expanded, [id]: !s.expanded[id] } })),
  expandAll: (expanded) => {
    const next: Record<string, boolean> = {};
    for (const root of MODEL_TREE) {
      next[root.id] = expanded;
      for (const child of root.children ?? []) next[child.id] = expanded;
    }
    set({ expanded: next });
  },
  select: (id) => set({ selectedId: id }),
  hover: (id) => set({ hoveredId: id }),
  requestFocus: (id) => set((s) => ({ focusRequest: { id, nonce: (s.focusRequest?.nonce ?? 0) + 1 } })),
  requestCamera: (preset) =>
    set((s) => ({
      cameraPreset: preset,
      cameraRequest: { preset, nonce: (s.cameraRequest?.nonce ?? 0) + 1 },
    })),
  toggleProjection: () => set((s) => ({ orthographic: !s.orthographic })),
  toggleAutoRotate: () => set((s) => ({ autoRotate: !s.autoRotate })),
  setQuality: (quality) => set({ quality }),
  toggleLeft: () => set((s) => ({ leftOpen: !s.leftOpen })),
  toggleRight: () => set((s) => ({ rightOpen: !s.rightOpen })),
  setInspectorTab: (tab) => set({ inspectorTab: tab }),
  showToast: (message) => {
    set({ toast: message });
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      if (get().toast === message) set({ toast: null });
    }, 3200) as unknown as ReturnType<typeof setTimeout>;
  },
  setValidationOpen: (open) => set({ validationOpen: open }),
  toggleBeltGallery: () => set((s) => ({ beltGalleryVisible: !s.beltGalleryVisible })),
  toggleSmelting: () => set((s) => ({ smeltingActive: !s.smeltingActive })),
  setSmeltingActive: (active) => set({ smeltingActive: active }),
}));

let toastTimer: number | ReturnType<typeof setTimeout> | null = null;

/** 树节点半选状态：任一后代可见 → 半亮/勾选；全部可见 → 完全勾选。 */
export function nodeVisibilityState(
  visibility: Record<string, boolean>,
  id: string,
): { any: boolean; all: boolean } {
  const node = TREE_NODE_MAP[id];
  if (!node) return { any: false, all: false };
  const leaves = nodeLeaves(node);
  const visible = leaves.filter((leaf) => visibility[leaf] !== false).length;
  return { any: visible > 0, all: visible === leaves.length };
}

/** 用于 Viewport 的“视口内是否允许显示”，同时处理模式与树可见性。 */
export function isPickableAllowedInView(viewMode: ViewMode, id: string): boolean {
  if (viewMode === 'layers') {
    return true;
  }
  if (viewMode === 'body') {
    return (
      id.startsWith('layer.') ||
      id.startsWith('stave.') ||
      id.startsWith('bottom.') ||
      id.startsWith('burden.') ||
      id === 'furnace.burden' ||
      id === 'furnace.throat' ||
      id === 'furnace.deadIron' ||
      id === 'furnace.bottom' ||
      id === 'furnace.cooling' ||
      id === 'wall.all' ||
      id.startsWith('top.') ||
      id.startsWith('blast.') ||
      id.startsWith('tuyere.') ||
      id.startsWith('cool.')
    );
  }
  return true;
}

export function isPickableVisible(
  visibility: Record<string, boolean>,
  layerVisible: Record<LayerKey, boolean>,
  id: string,
): boolean {
  if (id.startsWith('layer.')) {
    const [, segKey, layerKey] = id.split('.') as [string, string, LayerKey];
    if (!layerKey) return true;
    if (layerVisible[layerKey] === false) return false;
    if (layerKey === 'cooling_stave' && visibility['furnace.cooling'] === false) return false;
    return visibility[`wall.${segKey}`] !== false;
  }
  if (id.startsWith('stave.')) {
    return visibility['furnace.cooling'] !== false && layerVisible.cooling_stave !== false;
  }
  if (id.startsWith('bottom.')) return visibility['furnace.bottom'] !== false;
  if (id.startsWith('tuyere.') && /^tuyere\.\d{2}$/.test(id)) return visibility['tuyere.all'] !== false;
  if (id === 'furnace.throat') return visibility['furnace.throat'] !== false;
  if (id === 'furnace.deadIron') return visibility['furnace.deadIron'] !== false;
  if (id.startsWith('gas.riser.')) return visibility['gas.risers'] !== false;
  if (id.startsWith('platform.')) return visibility['steel.platforms'] !== false;
  const node = TREE_NODE_MAP[id];
  if (!node) return true;
  return nodeVisibilityState(visibility, id).any;
}

import { useEffect, useMemo, useRef, useState } from 'react';
import type { ComponentType } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Box,
  Building2,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  CircleDot,
  Crop,
  Crosshair,
  Download,
  Droplets,
  Expand,
  Eye,
  EyeOff,
  Factory,
  FileDown,
  Flame,
  Focus,
  Gauge,
  ImageDown,
  Info,
  Layers,
  LayoutGrid,
  Maximize2,
  Minimize2,
  Mountain,
  Orbit,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  RefreshCw,
  RotateCcw,
  Route,
  Scissors,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Wind,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { Viewport, CAMERA_PRESETS } from './scene/Viewport';
import { ExplosionPanel } from './components/ExplosionPanel';
import {
  isPickableVisible,
  nodeVisibilityState,
  useFurnaceStore,
  type CameraPresetId,
  type InspectorTab,
  type SectionMode,
  type ViewMode,
} from './store/useFurnaceStore';
import {
  LAYER_TREE,
  MODEL_TREE,
  TREE_NODE_MAP,
  nodeLeaves,
  type ModelTreeNode,
} from './config/modelTree';
import {
  BOTTOM_LAYERS,
  FURNACE_SEGMENTS,
  LAYER_LABELS,
  type LayerKey,
} from './config/furnaceParams';
import { LAYER_PALETTE } from './config/materialsConfig';
import { PLATFORMS } from './config/equipmentParams';
import { getBreadcrumb, getComponentInfo, type ComponentInfo } from './utils/componentInfo';
import { runGeometryValidation, type ValidationReport } from './utils/geometryValidator';
import {
  captureScreenshot,
  exportModel,
  viewportBridge,
  type BackgroundMode,
  type ExportRange,
} from './utils/exportScene';
import type { TransparencyCategory } from './materials/pbrMaterials';
import { getSectionWindow } from './scene/section';
import { Component3DInspectorModal, type Component3DInspectorKind } from './components/Component3DInspectorModal';

type IconType = ComponentType<{ size?: number; strokeWidth?: number; className?: string }>;

const SYSTEM_ICONS: Record<string, IconType> = {
  furnace_body: Layers,
  top_charging: Mountain,
  belt_conveyor: Route,
  gas_system: Wind,
  hot_blast: Flame,
  cooling_water: Droplets,
  casthouse: Factory,
  steel_structure: LayoutGrid,
  foundation: Box,
};

function iconFor(icon: string | undefined, fallback = Box): IconType {
  const map: Record<string, IconType> = { ...SYSTEM_ICONS, layers: Layers, flame: Flame, wind: Wind, droplets: Droplets, route: Route, mountain: Mountain, factory: Factory, frame: LayoutGrid };
  return (icon && map[icon]) || fallback;
}

const VIEW_MODES: Array<{ id: ViewMode; label: string; icon: IconType; hint: string }> = [
  { id: 'complete', label: '完整外观', icon: Box, hint: '完整装配 · 全部设备默认可见' },
  { id: 'body', label: '高炉本体', icon: Building2, hint: '仅保留炉体、炉衬、冷却壁与炉底' },
  { id: 'half', label: '180° 半剖', icon: Scissors, hint: '剖开一半，检查完整内部层级' },
  { id: 'sector', label: '90° 剖切', icon: Crop, hint: '90° 扇区剖切，保留四分之一结构' },
  { id: 'layers', label: '透明分层', icon: Layers, hint: '按径向材料层透明着色并径向分离' },
  { id: 'exploded', label: '爆炸拆解', icon: Expand, hint: '沿径向与竖向拆解设备系统' },
];

const CAMERA_LABELS: Record<CameraPresetId, string> = {
  iso: '等轴测',
  front: '正视',
  back: '后视',
  left: '左视',
  right: '右视',
  top: '俯视',
  bottom: '仰视',
  topgear: '炉顶装料',
  tuyere: '风口区',
  hearth: '炉缸区',
  section: '内部纵剖',
};

const CAMERA_BUTTONS: CameraPresetId[] = [
  'iso',
  'front',
  'back',
  'left',
  'right',
  'top',
  'bottom',
  'topgear',
  'tuyere',
  'hearth',
  'section',
];

const BACKGROUNDS: Array<{ id: BackgroundMode; label: string; swatch: string }> = [
  { id: 'gradient', label: '深色背景', swatch: 'linear-gradient(145deg,#2b3a4b,#111820)' },
  { id: 'light', label: '浅色背景', swatch: '#d9e2eb' },
  { id: 'white', label: '纯白背景', swatch: '#f8fafc' },
  { id: 'transparent', label: '透明背景', swatch: 'repeating-conic-gradient(#9aa5b1 0 25%,#d8dee5 0 50%) 50% / 8px 8px' },
];

const SECTION_OPTIONS: Array<{ id: SectionMode; label: string; title: string }> = [
  { id: 'none', label: '关闭', title: '关闭全部剖切' },
  { id: 'x', label: 'X 剖', title: '垂直 X 轴剖切' },
  { id: 'z', label: 'Z 剖', title: '垂直 Z 轴剖切' },
  { id: 'y', label: 'Y 水平', title: '水平 Y 剖切' },
  { id: 'top', label: '炉顶局部', title: '仅沿 X=0 对称面剖开双料罐、阀箱与中心喉管，下部全系统保持完整' },
  { id: 'angle', label: '方位角', title: '按方位角径向剖切' },
  { id: 'half', label: '180° 半剖', title: '保留 180° 炉体' },
  { id: 'sector', label: '90° 扇区', title: '保留自定义角度扇区' },
];

const TRANSPARENCY_CONTROLS: Array<{ id: TransparencyCategory; label: string; note: string; color: string }> = [
  { id: 'structure', label: '外围钢结构', note: '框架 / 平台 / 皮带', color: '#8ca0ae' },
  { id: 'shell', label: '高炉钢壳', note: '五段炉壳', color: '#b4c0c7' },
  { id: 'cooling', label: '冷却壁', note: '铜 / 铸铁 516 块', color: '#b8734a' },
  { id: 'refractory', label: '耐火材料', note: '砖 / 炭砖 / 陶瓷杯', color: '#d8c49b' },
  { id: 'pipes', label: '管道系统', note: '煤气 / 围管 / 水路', color: '#5aa8b6' },
];

/** Resolve tree/aggregate focus ids to a real registered object when necessary. */
export function resolveFocusTarget(id: string): string {
  if (id === 'steel.platforms') return `platform.${PLATFORMS[0].id}`;
  if (id === 'gas.risers') return 'gas.riser.1';
  const node = TREE_NODE_MAP[id];
  if (node?.focus) return node.focus;
  return id;
}

function filterNodes(nodes: ModelTreeNode[], query: string): ModelTreeNode[] {
  const q = query.trim().toLowerCase();
  if (!q) return nodes;
  const out: ModelTreeNode[] = [];
  for (const n of nodes) {
    const selfMatch = `${n.label} ${n.en ?? ''} ${n.id}`.toLowerCase().includes(q);
    const kids = n.children ? filterNodes(n.children, q) : [];
    if (kids.length > 0) out.push({ ...n, children: kids });
    else if (selfMatch) out.push(n);
  }
  return out;
}

function TreeRow({
  node,
  depth,
  filtering,
  onPick,
}: {
  node: ModelTreeNode;
  depth: number;
  filtering: boolean;
  onPick: (node: ModelTreeNode) => void;
}) {
  const selected = useFurnaceStore((s) => s.selectedId === node.id);
  const expandedMap = useFurnaceStore((s) => s.expanded);
  const visibility = useFurnaceStore((s) => s.visibility);
  const toggleExpanded = useFurnaceStore((s) => s.toggleExpanded);
  const toggleNode = useFurnaceStore((s) => s.toggleNode);
  const isolateNode = useFurnaceStore((s) => s.isolateNode);
  const hover = useFurnaceStore((s) => s.hover);
  const Icon = iconFor(node.icon);
  const hasChildren = Boolean(node.children && node.children.length > 0);
  const expanded = filtering || Boolean(expandedMap[node.id]);
  const state = nodeVisibilityState(visibility, node.id);

  return (
    <div className="tree-branch">
      <div
        className={`tree-row${selected ? ' selected' : ''}${state.any ? '' : ' is-hidden'}`}
        style={{ paddingLeft: 8 + depth * 15 }}
        role="treeitem"
        aria-selected={selected}
        aria-expanded={hasChildren ? expanded : undefined}
        data-node-id={node.id}
        onClick={() => onPick(node)}
        onDoubleClick={(e) => {
          e.stopPropagation();
          useFurnaceStore.getState().select(node.id);
          useFurnaceStore.getState().requestFocus(resolveFocusTarget(node.focus ?? node.id));
        }}
        onMouseEnter={() => hover(node.id)}
        onMouseLeave={() => hover(null)}
      >
        {hasChildren ? (
          <button
            type="button"
            className="tree-chevron"
            aria-label={expanded ? `收起${node.label}` : `展开${node.label}`}
            onClick={(e) => {
              e.stopPropagation();
              toggleExpanded(node.id);
            }}
          >
            {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          </button>
        ) : (
          <span className="tree-chevron-spacer" />
        )}
        <span className={`tree-icon ${node.system}`}>
          <Icon size={14} strokeWidth={1.8} />
        </span>
        <span className="tree-labels">
          <span className="tree-label">{node.label}</span>
          {node.en && <span className="tree-en">{node.en}</span>}
        </span>
        <span className="tree-actions">
          <button
            type="button"
            className="icon-btn tiny"
            aria-label={state.any ? `隐藏${node.label}` : `显示${node.label}`}
            title={state.any ? '隐藏' : '显示'}
            onClick={(e) => {
              e.stopPropagation();
              toggleNode(node.id);
            }}
          >
            {state.any ? <Eye size={14} /> : <EyeOff size={14} />}
          </button>
          <button
            type="button"
            className="icon-btn tiny"
            aria-label={`聚焦${node.label}`}
            title="聚焦"
            onClick={(e) => {
              e.stopPropagation();
              onPick(node);
              useFurnaceStore.getState().requestFocus(resolveFocusTarget(node.focus ?? node.id));
            }}
          >
            <Crosshair size={14} />
          </button>
          <button
            type="button"
            className="icon-btn tiny"
            aria-label={`独显${node.label}`}
            title="独显"
            onClick={(e) => {
              e.stopPropagation();
              isolateNode(node.id);
              useFurnaceStore.getState().showToast(`已独显：${node.label}`);
            }}
          >
            <CircleDot size={13} />
          </button>
        </span>
      </div>
      {hasChildren && expanded && (
        <div role="group">
          {node.children!.map((child) => (
            <TreeRow key={child.id} node={child} depth={depth + 1} filtering={filtering} onPick={onPick} />
          ))}
        </div>
      )}
    </div>
  );
}

function LeftPanel() {
  const leftOpen = useFurnaceStore((s) => s.leftOpen);
  const rightOpen = useFurnaceStore((s) => s.rightOpen);
  const toggleLeft = useFurnaceStore((s) => s.toggleLeft);
  const toggleRight = useFurnaceStore((s) => s.toggleRight);
  const expanded = useFurnaceStore((s) => s.expanded);
  const expandAll = useFurnaceStore((s) => s.expandAll);
  const showAll = useFurnaceStore((s) => s.showAll);
  const layerVisible = useFurnaceStore((s) => s.layerVisible);
  const toggleLayer = useFurnaceStore((s) => s.toggleLayer);
  const isolateLayer = useFurnaceStore((s) => s.isolateLayer);
  const refractoryOpacity = useFurnaceStore((s) => s.transparency.refractory);
  const setTransparency = useFurnaceStore((s) => s.setTransparency);
  const select = useFurnaceStore((s) => s.select);
  const [tab, setTab] = useState<'system' | 'layer'>('system');
  const [query, setQuery] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if (e.key === '/') {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const filtered = useMemo(() => (tab === 'system' ? filterNodes(MODEL_TREE, query) : []), [tab, query]);
  const filteredLayers = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return LAYER_TREE;
    return LAYER_TREE.filter((n) => `${n.label} ${n.en} ${n.description}`.toLowerCase().includes(q));
  }, [query]);
  const allExpanded = useMemo(() => {
    let all = true;
    for (const n of MODEL_TREE) {
      if (n.children?.length && !expanded[n.id]) all = false;
      for (const c of n.children ?? []) if (c.children?.length && !expanded[c.id]) all = false;
    }
    return all;
  }, [expanded]);

  const pickNode = (node: ModelTreeNode) => {
    select(node.id);
    if (node.id === 'wall.all') {
      useFurnaceStore.getState().setInspectorTab('component');
    }
  };

  if (!leftOpen) {
    return (
      <>
        <button type="button" className="panel-reopen left" onClick={toggleLeft} aria-label="展开构件目录" title="展开模型树">
          <PanelLeftOpen size={18} />
        </button>
        {!rightOpen && (
          <button type="button" className="panel-reopen right" onClick={toggleRight} aria-label="展开结构详情" title="展开结构属性">
            <PanelRightOpen size={18} />
          </button>
        )}
      </>
    );
  }

  return (
    <aside className="side-panel left-panel" aria-label="模型树与图层面板">
      <div className="panel-head">
        <div>
          <div className="panel-kicker">MODEL NAVIGATOR</div>
          <h2 className="panel-title">构件目录</h2>
        </div>
        <button type="button" className="icon-btn" onClick={toggleLeft} aria-label="收起构件目录" title="收起面板">
          <PanelLeftClose size={17} />
        </button>
      </div>

      <div className="tab-segment" role="tablist" aria-label="模型树视图">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'system'}
          className={tab === 'system' ? 'active' : ''}
          onClick={() => setTab('system')}
        >
          按系统
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'layer'}
          className={tab === 'layer' ? 'active' : ''}
          onClick={() => setTab('layer')}
        >
          按炉衬结构层
        </button>
      </div>

      <div className="search-box">
        <Search size={15} />
        <input
          ref={searchRef}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={tab === 'system' ? '搜索构件、设备或编号…' : '搜索炉衬材料层…'}
          aria-label="搜索模型树"
        />
        {query ? (
          <button type="button" className="search-clear" onClick={() => setQuery('')} aria-label="清除搜索">
            <X size={13} />
          </button>
        ) : (
          <kbd>/</kbd>
        )}
      </div>

      <div className="tree-toolbar">
        <span className="tree-count">
          {tab === 'system'
            ? `${MODEL_TREE.length} 个系统 · ${MODEL_TREE.reduce((n, x) => n + nodeLeaves(x).length, 0)} 个构件`
            : `${LAYER_TREE.length} 类径向材料层`}
        </span>
        <div className="tree-toolbar-actions">
          {tab === 'system' && (
            <button
              type="button"
              className="text-btn"
              onClick={() => expandAll(!allExpanded)}
              title={allExpanded ? '全部折叠' : '全部展开'}
            >
              {allExpanded ? <ChevronsDownUp size={13} /> : <ChevronsUpDown size={13} />}
              {allExpanded ? '折叠' : '展开'}
            </button>
          )}
          <button
            type="button"
            className="text-btn"
            onClick={() => {
              showAll();
              isolateLayer(null);
              useFurnaceStore.getState().showToast('已恢复全部构件与结构层显示');
            }}
          >
            <RefreshCw size={12} />
            显示全部
          </button>
        </div>
      </div>

      {tab === 'system' ? (
        <div className="tree-scroll" role="tree" aria-label="按系统构件树">
          {filtered.length === 0 ? (
            <div className="empty-hint">
              <Search size={22} />
              <p>没有匹配「{query}」的构件</p>
              <button type="button" className="text-btn" onClick={() => setQuery('')}>
                清空搜索
              </button>
            </div>
          ) : (
            filtered.map((node) => (
              <TreeRow key={node.id} node={node} depth={0} filtering={query.trim().length > 0} onPick={pickNode} />
            ))
          )}
        </div>
      ) : (
        <div className="tree-scroll layer-tree" aria-label="按炉衬结构层">
          <p className="layer-tree-note">
            6 类径向材料沿炉型逐层累加。点击「透明分层」可观察各层真实厚度、内腔和层间关系。
          </p>
          {filteredLayers.map((n) => {
            const active = Boolean(layerVisible[n.layerKey as LayerKey]);
            const isSelected = useFurnaceStore.getState().selectedId === n.id;
            return (
              <div
                key={n.id}
                className={`layer-row${active ? '' : ' is-hidden'}${isSelected ? ' selected' : ''}`}
                data-layer-key={n.layerKey}
                onClick={() => select(n.id)}
              >
                <span className="layer-swatch" style={{ background: n.color }} />
                <span className="layer-row-copy">
                  <span className="layer-row-name">{n.label}</span>
                  <span className="layer-row-en">{n.en}</span>
                </span>
                <span className="tree-actions always">
                  <button
                    type="button"
                    className="icon-btn tiny"
                    aria-label={active ? `隐藏${n.label}` : `显示${n.label}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleLayer(n.layerKey);
                    }}
                  >
                    {active ? <Eye size={14} /> : <EyeOff size={14} />}
                  </button>
                  <button
                    type="button"
                    className="icon-btn tiny"
                    aria-label={`独显${n.label}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      isolateLayer(n.layerKey);
                      useFurnaceStore.getState().showToast(`已独显：${n.label}`);
                    }}
                  >
                    <CircleDot size={13} />
                  </button>
                </span>
              </div>
            );
          })}
          <div className="layer-opacity-card">
            <div className="range-head">
              <span><SlidersHorizontal size={13} /> 耐火材料透视度</span>
              <strong>{Math.round(refractoryOpacity * 100)}%</strong>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.02}
              value={refractoryOpacity}
              onChange={(e) => setTransparency('refractory', Number(e.target.value))}
              aria-label="耐火材料透明度"
            />
            <p className="range-hint">切换到“透明分层”模式后生效；0% 完全隐藏，100% 为实体。</p>
          </div>
        </div>
      )}

      <div className="panel-foot-note">
        <Info size={13} />
        <span>单击选择 · 双击聚焦 · 按 <kbd>/</kbd> 搜索</span>
      </div>
    </aside>
  );
}

function InfoMetricGrid({ info }: { info: ComponentInfo }) {
  if (info.metrics.length === 0) return null;
  return (
    <div className="metric-grid">
      {info.metrics.map((m, i) => (
        <div className="metric-cell" key={`${m.label}-${i}`}>
          <span className="metric-label">{m.label}</span>
          <span className="metric-value">{m.value}</span>
        </div>
      ))}
    </div>
  );
}

function ComponentTab({ info }: { info: ComponentInfo | null }) {
  const select = useFurnaceStore((s) => s.select);
  const requestFocus = useFurnaceStore((s) => s.requestFocus);
  const isolateNode = useFurnaceStore((s) => s.isolateNode);
  const setViewMode = useFurnaceStore((s) => s.setViewMode);
  const setInspectorTab = useFurnaceStore((s) => s.setInspectorTab);
  const showToast = useFurnaceStore((s) => s.showToast);
  const showAll = useFurnaceStore((s) => s.showAll);
  const visibility = useFurnaceStore((s) => s.visibility);
  const [inspector3d, setInspector3d] = useState<Component3DInspectorKind | null>(null);

  if (!info) {
    return (
      <div className="inspector-scroll">
        <div className="overview-hero">
          <div className="overview-hero-top">
            <span className="hero-badge"><Gauge size={13} /> BF-3201 / TECHNICAL DIGITAL TWIN</span>
            <span className="live-dot"><i /> 实时 WebGL</span>
          </div>
          <h2>3201 m³<br /><span>现代炼铁高炉</span></h2>
          <p>五段式封闭厚壁内型、516 块独立冷却壁、32 组风口与南北双出铁场。点击任意构件检查其结构参数，或从模型树按系统浏览。</p>
        </div>
        <div className="overview-stats">
          <div><span>有效容积</span><strong>3,201<small> m³</small></strong></div>
          <div><span>总高度</span><strong>90.0<small> m</small></strong></div>
          <div><span>冷却壁</span><strong>516<small> / 560</small></strong></div>
          <div><span>风口 / 出铁口</span><strong>32<small> / 4</small></strong></div>
        </div>
        <div className="section-title"><span>模型构成</span><em>{MODEL_TREE.length} SYSTEMS</em></div>
        <div className="system-mini-grid">
          {MODEL_TREE.map((n) => {
            const Icon = iconFor(n.icon);
            return (
              <button
                type="button"
                className="system-mini"
                key={n.id}
                onClick={() => {
                  select(n.id);
                  const st = useFurnaceStore.getState();
                  const root = MODEL_TREE.find((r) => r.id === n.id);
                  if (root) for (const c of root.children ?? []) {
                    if (c.children?.length) st.toggleExpanded(c.id);
                  }
                  st.toggleExpanded(n.id);
                  st.requestFocus(resolveFocusTarget(TREE_NODE_MAP[n.id]?.focus ?? n.id));
                }}
              >
                <span className="system-mini-icon"><Icon size={16} /></span>
                <span>{n.label}</span>
              </button>
            );
          })}
        </div>
        <div className="quick-guide">
          <div><span className="guide-key">拖动</span><span>旋转视角</span></div>
          <div><span className="guide-key">右键</span><span>平移</span></div>
          <div><span className="guide-key">滚轮</span><span>缩放</span></div>
          <div><span className="guide-key">双击</span><span>聚焦构件</span></div>
        </div>
        <div className="hint-card">
          <Info size={15} />
          <span>从左侧模型树选择一个构件后，可查看它的工程参数、材料构成，并执行独立拆解检视。</span>
        </div>
      </div>
    );
  }

  const isLayerGroup = info.id.startsWith('layer.');
  const isSpecialDetail =
    /^stave\./.test(info.id) ||
    /^tuyere\.\d{2}$/.test(info.id) ||
    info.id === 'tuyere.all' ||
    info.id === 'furnace.cooling' ||
    info.id === 'top.distributor' ||
    info.id === 'top.gearBox';
  const breadcrumb = getBreadcrumb(info.id);
  const hidden = info.id && TREE_NODE_MAP[info.id] ? !nodeVisibilityState(visibility, info.id).any : false;
  const isStaveContext = /^stave\./.test(info.id) || info.id === 'furnace.cooling';
  const Icon = iconFor(info.icon);

  const handleFocus = () => {
    const st = useFurnaceStore.getState();
    st.requestFocus(resolveFocusTarget(info.id));
  };

  const handleDisassemble = () => {
    const st = useFurnaceStore.getState();
    if (/^stave\./.test(info.id) || info.id === 'furnace.cooling') {
      setInspector3d('stave');
      st.showToast('已打开单块冷却壁三维内部水道检视');
      return;
    }
    if (/^tuyere\.\d{2}$/.test(info.id) || info.id === 'tuyere.all') {
      setInspector3d('tuyere');
      st.showToast('已打开单套风口 16 零件三维拆解检视');
      return;
    }
    if (info.id === 'top.distributor') {
      st.isolateNode('top.distributor');
      st.setViewMode('complete');
      st.requestFocus('top.distributor');
      st.showToast('已独显旋转溜槽');
      return;
    }
    st.isolateNode(info.id);
    st.setViewMode('complete');
    st.requestFocus(resolveFocusTarget(info.focus ?? info.id));
    st.showToast(`独立检视：${info.name}`);
  };

  return (
    <div className="inspector-scroll">
      <div className="selected-crumb">
        {breadcrumb.map((b, i) => (
          <span key={`${b.id}-${i}`}>
            {i > 0 && <ChevronRight size={11} />}
            <button type="button" className="crumb-btn" onClick={() => select(b.id)}>{b.label}</button>
          </span>
        ))}
      </div>
      <div className="selected-head">
        <span className={`selected-icon ${info.system}`}><Icon size={21} /></span>
        <div className="selected-title">
          <span className="eyebrow">{info.en}</span>
          <h2>{info.name}</h2>
          <div className="selected-tags">
            <span className="tag accent">{info.systemLabel}</span>
            {hidden && <span className="tag warn"><EyeOff size={11} /> 当前已隐藏</span>}
            {isLayerGroup && <span className="tag">封闭回转层</span>}
          </div>
        </div>
      </div>
      <p className="selected-desc">{info.description}</p>
      <div className="selected-actions">
        <button type="button" className="solid-btn" onClick={handleFocus}>
          <Focus size={15} /> 聚焦构件
        </button>
        {isSpecialDetail && (
          <button type="button" className="outline-btn amber" onClick={handleDisassemble}>
            <Expand size={15} /> 独立拆解检视
          </button>
        )}
        {isStaveContext && (
          <button type="button" className="outline-btn teal" onClick={() => setInspector3d('stave')}>
            <Droplets size={15} /> 单块水道检视
          </button>
        )}
      </div>
      {isLayerGroup && (
        <div className="inline-cta">
          <Layers size={15} />
          <span>查看该层所在的完整径向结构</span>
          <button
            type="button"
            className="text-btn"
            onClick={() => {
              setViewMode('layers');
              setInspectorTab('layers');
            }}
          >
            透明分层 <ChevronRight size={13} />
          </button>
        </div>
      )}
      <div className="section-title"><span>工程参数</span><em>KEY PARAMETERS</em></div>
      <InfoMetricGrid info={info} />
      {info.swatches && info.swatches.length > 0 && (
        <>
          <div className="section-title"><span>材料与涂装</span><em>MATERIAL FINISH</em></div>
          <div className="swatch-list">
            {info.swatches.map((sw) => (
              <div className="swatch-row" key={sw.label}>
                <span className="big-swatch" style={{ background: sw.color }} />
                <span>{sw.label}</span>
                <code>{sw.color}</code>
              </div>
            ))}
          </div>
        </>
      )}
      <div className="detail-tip">
        <AlertTriangle size={14} />
        <span>本模型为工程展示与结构认知用途；关键尺寸、容积及接口数量均由同一公式来源计算。</span>
      </div>
      <button type="button" className="ghost-wide" onClick={() => { showAll(); showToast('已恢复全部构件可见'); }}>
        <RefreshCw size={13} /> 显示全部构件
      </button>
      {inspector3d && (
        <Component3DInspectorModal
          kind={inspector3d}
          onClose={() => setInspector3d(null)}
        />
      )}
    </div>
  );
}

function LayersTab() {
  const layerVisible = useFurnaceStore((s) => s.layerVisible);
  const transparency = useFurnaceStore((s) => s.transparency);
  const toggleLayer = useFurnaceStore((s) => s.toggleLayer);
  const isolateLayer = useFurnaceStore((s) => s.isolateLayer);
  const setTransparency = useFurnaceStore((s) => s.setTransparency);
  const resetTransparency = useFurnaceStore((s) => s.resetTransparency);
  const setViewMode = useFurnaceStore((s) => s.setViewMode);
  const requestCamera = useFurnaceStore((s) => s.requestCamera);
  const select = useFurnaceStore((s) => s.select);

  return (
    <div className="inspector-scroll">
      <div className="tab-intro">
        <span className="eyebrow">RADIAL LINING / 6 MATERIALS</span>
        <h2>炉衬结构层</h2>
        <p>五段炉型共 20 个径向壁层，加上 4 层炉底结构。六类材料均由内向外首尾相接，逐层累加到钢壳外表面。</p>
      </div>
      <div className="layer-cards">
        {LAYER_TREE.map((n) => {
          const active = Boolean(layerVisible[n.layerKey as LayerKey]);
          const thickness = FURNACE_SEGMENTS.flatMap((seg) => seg.layers.filter((l) => l.layer === n.layerKey)).map((l) => `${l.bottom * 1000}–${l.top * 1000}mm`);
          return (
            <div key={n.id} className={`layer-card${active ? '' : ' is-hidden'}`}>
              <span className="layer-card-bar" style={{ background: n.color }} />
              <div className="layer-card-main">
                <div className="layer-card-title">
                  <strong>{n.label}</strong>
                  <span>{n.en}</span>
                </div>
                <p>{n.description}</p>
                {thickness.length > 0 && <span className="layer-card-thickness">厚度范围 {thickness.join(' / ')}</span>}
              </div>
              <div className="layer-card-actions">
                <button
                  type="button"
                  className="icon-btn tiny"
                  onClick={() => toggleLayer(n.layerKey)}
                  aria-label={active ? `隐藏${n.label}` : `显示${n.label}`}
                >
                  {active ? <Eye size={14} /> : <EyeOff size={14} />}
                </button>
                <button
                  type="button"
                  className="text-btn amber"
                  onClick={() => {
                    setViewMode('layers');
                    isolateLayer(n.layerKey);
                    select(n.id);
                    requestCamera('iso');
                  }}
                >
                  独显
                </button>
              </div>
            </div>
          );
        })}
      </div>
      <div className="layer-opacity-card roomy transparency-card">
        <div className="range-head">
          <span><SlidersHorizontal size={13} /> 透明透视 · 五类结构</span>
          <button type="button" className="text-btn" onClick={resetTransparency}>恢复默认</button>
        </div>
        {TRANSPARENCY_CONTROLS.map((c) => (
          <label className="transparency-row" key={c.id}>
            <span className="transparency-copy">
              <i style={{ background: c.color }} />
              <span>{c.label}</span>
              <em>{c.note}</em>
            </span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={transparency[c.id]}
              onChange={(e) => setTransparency(c.id, Number(e.target.value))}
              aria-label={`${c.label}透明度`}
            />
            <strong>{Math.round(transparency[c.id] * 100)}%</strong>
          </label>
        ))}
        <p className="range-hint">切换到“透明分层”模式后实时生效。0% 为完全隐藏，100% 为实体；拖动可透视外围钢结构观察内部衬体。</p>
      </div>
      <div className="section-title"><span>炉底堆叠层</span><em>+4.0 → +8.5 m</em></div>
      <div className="bottom-stack-list">
        {BOTTOM_LAYERS.map((l) => (
          <div key={l.id} className="bottom-stack-row">
            <span className="bottom-stack-num">{((l.yBottom + l.yTop) / 2).toFixed(1)}m</span>
            <span className="layer-swatch" style={{ background: LAYER_PALETTE[l.layer]?.color ?? '#888' }} />
            <span className="bottom-stack-name">{l.label}</span>
            <code>{((l.yTop - l.yBottom) * 1000).toFixed(0)}mm</code>
          </div>
        ))}
      </div>
      <button type="button" className="solid-btn wide" onClick={() => { setViewMode('layers'); requestCamera('iso'); }}>
        <Layers size={15} /> 在视口中查看透明分层
      </button>
    </div>
  );
}

function ValidationTab({ report }: { report: ValidationReport }) {
  const setValidationOpen = useFurnaceStore((s) => s.setValidationOpen);
  const passed = report.checks.filter((c) => c.pass).length;
  return (
    <div className="inspector-scroll">
      <div className="validation-summary">
        <div className="validation-ring">
          <strong>{passed}<small>/{report.checks.length}</small></strong>
          <span>CHECKS PASSED</span>
        </div>
        <div>
          <h2>几何与接口校验通过</h2>
          <p>从参数源头到封闭实体、冷却壁排布、风口/出铁口端口网络与设备净空，全部在运行时自动验证。</p>
        </div>
      </div>
      <div className="validation-stats">
        <div><span>有效容积</span><strong>{report.stats.effectiveVolume.toFixed(1)} m³</strong></div>
        <div><span>冷却壁</span><strong>{report.stats.staveCount} 块</strong></div>
        <div><span>风口 / 出铁口</span><strong>{report.stats.tuyereCount} / {report.stats.tapHoleCount}</strong></div>
        <div><span>端口最大偏差</span><strong>{report.stats.portMaxError.toFixed(3)} m</strong></div>
      </div>
      <div className="check-list compact">
        {report.checks.map((c) => (
          <div className="check-row" key={c.id}>
            <span className={`check-icon ${c.pass ? 'pass' : 'fail'}`}>
              {c.pass ? <CheckCircle2 size={15} /> : <AlertTriangle size={15} />}
            </span>
            <div className="check-copy">
              <strong>{c.label}</strong>
              <span>{c.value}</span>
            </div>
            <span className={`check-pill ${c.pass ? 'pass' : 'fail'}`}>{c.pass ? 'PASS' : 'FAIL'}</span>
          </div>
        ))}
      </div>
      <button type="button" className="solid-btn wide" onClick={() => setValidationOpen(true)}>
        <ShieldCheck size={15} /> 打开完整校验报告
      </button>
    </div>
  );
}

function RightPanel({ report }: { report: ValidationReport }) {
  const rightOpen = useFurnaceStore((s) => s.rightOpen);
  const leftOpen = useFurnaceStore((s) => s.leftOpen);
  const toggleRight = useFurnaceStore((s) => s.toggleRight);
  const toggleLeft = useFurnaceStore((s) => s.toggleLeft);
  const inspectorTab = useFurnaceStore((s) => s.inspectorTab);
  const setInspectorTab = useFurnaceStore((s) => s.setInspectorTab);
  const selectedId = useFurnaceStore((s) => s.selectedId);
  const info = useMemo(() => getComponentInfo(selectedId), [selectedId]);

  if (!rightOpen) {
    return (
      <>
        <button type="button" className="panel-reopen right" onClick={toggleRight} aria-label="展开结构详情" title="展开结构属性">
          <PanelRightOpen size={18} />
        </button>
        {!leftOpen && (
          <button type="button" className="panel-reopen left" onClick={toggleLeft} aria-label="展开构件目录" title="展开模型树">
            <PanelLeftOpen size={18} />
          </button>
        )}
      </>
    );
  }

  const tabs: Array<{ id: InspectorTab; label: string; icon: IconType }> = [
    { id: 'component', label: '构件属性', icon: Info },
    { id: 'layers', label: '炉衬分层', icon: Layers },
    { id: 'validation', label: '几何校验', icon: ShieldCheck },
  ];

  return (
    <aside className="side-panel right-panel" aria-label="结构属性与校验面板">
      <div className="panel-head">
        <div>
          <div className="panel-kicker">STRUCTURE INSPECTOR</div>
          <h2 className="panel-title">结构详情</h2>
        </div>
        <button type="button" className="icon-btn" onClick={toggleRight} aria-label="收起结构详情" title="收起面板">
          <PanelRightClose size={17} />
        </button>
      </div>
      <div className="tab-segment inspector-tabs" role="tablist" aria-label="结构详情分类">
        {tabs.map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={inspectorTab === t.id}
              className={inspectorTab === t.id ? 'active' : ''}
              onClick={() => setInspectorTab(t.id)}
            >
              <Icon size={13} />
              {t.label}
            </button>
          );
        })}
      </div>
      {inspectorTab === 'component' && <ComponentTab info={info} />}
      {inspectorTab === 'layers' && <LayersTab />}
      {inspectorTab === 'validation' && <ValidationTab report={report} />}
    </aside>
  );
}

function PresetBar() {
  const requestCamera = useFurnaceStore((s) => s.requestCamera);
  const setViewMode = useFurnaceStore((s) => s.setViewMode);
  const cameraPreset = useFurnaceStore((s) => s.cameraPreset);
  const viewMode = useFurnaceStore((s) => s.viewMode);
  return (
    <div className="preset-bar" role="toolbar" aria-label="视角预设">
      <span className="preset-bar-label">VIEWS</span>
      <div className="preset-bar-items">
        {CAMERA_BUTTONS.map((preset, i) => {
          const active = cameraPreset === preset && (preset !== 'section' || viewMode === 'half' || viewMode === 'sector');
          return (
            <button
              key={preset}
              type="button"
              className={`preset-btn${active ? ' active' : ''}`}
              onClick={() => {
                requestCamera(preset);
                if (preset === 'section') {
                  setViewMode('half');
                }
              }}
              title={`视角 ${i + 1}/11 · ${CAMERA_LABELS[preset]}`}
              aria-label={`切换到${CAMERA_LABELS[preset]}视角`}
            >
              <span>{String(i + 1).padStart(2, '0')}</span>
              {CAMERA_LABELS[preset]}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function BackgroundSwitcher({ mode, onChange }: { mode: BackgroundMode; onChange: (m: BackgroundMode) => void }) {
  const rightOpen = useFurnaceStore((s) => s.rightOpen);
  return (
    <div className={`bg-switcher${rightOpen ? ' beside-panel' : ''}`} role="group" aria-label="视口背景">
      <span>背景</span>
      {BACKGROUNDS.map((b) => (
        <button
          key={b.id}
          type="button"
          className={`bg-swatch${mode === b.id ? ' active' : ''}`}
          style={{ background: b.swatch }}
          aria-label={b.label}
          aria-pressed={mode === b.id}
          title={b.label}
          onClick={() => onChange(b.id)}
        />
      ))}
    </div>
  );
}

function SectionPanel({ onClose }: { onClose: () => void }) {
  const sectionMode = useFurnaceStore((s) => s.sectionMode);
  const section = useFurnaceStore((s) => s.section);
  const setSectionMode = useFurnaceStore((s) => s.setSectionMode);
  const setSectionValue = useFurnaceStore((s) => s.setSectionValue);
  const rightOpen = useFurnaceStore((s) => s.rightOpen);
  const config = SECTION_OPTIONS.find((o) => o.id === sectionMode) ?? SECTION_OPTIONS[0];

  const slider = (key: 'x' | 'z' | 'y' | 'angle' | 'sweep', label: string, min: number, max: number, step: number, unit: string) => (
    <label className="section-slider">
      <span className="range-head">
        <span>{label}</span>
        <strong>{section[key].toFixed(step < 1 ? 2 : 0)}{unit}</strong>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={section[key]}
        onChange={(e) => setSectionValue(key, Number(e.target.value))}
        aria-label={`${label}剖切位置`}
      />
    </label>
  );

  const showAngle = ['angle', 'half', 'sector'].includes(sectionMode);
  const showSweep = sectionMode === 'sector';

  return (
    <div className={`section-panel${rightOpen ? ' beside-panel' : ''}`} aria-label="剖切工具面板">
      <div className="section-panel-head">
        <div>
          <div className="panel-kicker">CLIP PLANE CONTROL</div>
          <strong><Scissors size={14} /> 剖切工具 · {config.label}</strong>
        </div>
        <button type="button" className="icon-btn tiny" onClick={onClose} aria-label="收起剖切工具">
          <X size={15} />
        </button>
      </div>
      <div className="section-mode-grid">
        {SECTION_OPTIONS.map((o) => (
          <button
            key={o.id}
            type="button"
            className={sectionMode === o.id ? 'active' : ''}
            title={o.title}
            onClick={() => {
              setSectionMode(o.id);
              if (o.id === 'half' || o.id === 'sector') setSectionMode(o.id);
            }}
          >
            {o.label}
          </button>
        ))}
      </div>
      {sectionMode === 'none' ? (
        <p className="section-empty-hint">选择剖切方式以查看炉内径向结构与设备连接关系。</p>
      ) : (
        <div className="section-sliders">
          {sectionMode === 'x' && slider('x', 'X 平面位置', -10, 10, 0.1, ' m')}
          {sectionMode === 'z' && slider('z', 'Z 平面位置', -10, 10, 0.1, ' m')}
          {sectionMode === 'y' && slider('y', 'Y 水平位置', 0.5, 90, 0.1, ' m')}
          {showAngle && slider('angle', sectionMode === 'sector' ? '切除扇区中心' : '剖切起始方位', 0, 360, 1, '°')}
          {showSweep && slider('sweep', '切除扇区角度', 20, 180, 1, '°')}
          <div className="section-readout">
            <span><span className="readout-dot" /> ACTIVE CLIP</span>
            <code>
              {sectionMode === 'x' && `X = ${section.x.toFixed(1)} m`}
              {sectionMode === 'z' && `Z = ${section.z.toFixed(1)} m`}
              {sectionMode === 'y' && `Y = ${section.y.toFixed(1)} m`}
              {sectionMode === 'top' && 'X = 0.0 m · 仅炉顶双罐与中心喉管'}
              {sectionMode === 'angle' && `180° · θ = ${section.angle.toFixed(0)}° · 全高`}
              {sectionMode === 'half' && `180° · θ = ${section.angle.toFixed(0)}° · 全高`}
              {sectionMode === 'sector' && `保留 ${(360 - section.sweep).toFixed(0)}° · 切除中心 θ = ${section.angle.toFixed(0)}°`}
            </code>
          </div>
        </div>
      )}
    </div>
  );
}

function ViewportUtilities({
  onZoom,
  onReset,
}: {
  onZoom: (direction: 1 | -1) => void;
  onReset: () => void;
}) {
  const orthographic = useFurnaceStore((s) => s.orthographic);
  const autoRotate = useFurnaceStore((s) => s.autoRotate);
  const toggleProjection = useFurnaceStore((s) => s.toggleProjection);
  const toggleAutoRotate = useFurnaceStore((s) => s.toggleAutoRotate);
  const rightOpen = useFurnaceStore((s) => s.rightOpen);
  return (
    <div className={`view-utility${rightOpen ? ' beside-panel' : ''}`} role="toolbar" aria-label="视图操作">
      <button type="button" className="utility-btn" onClick={() => onZoom(1)} title="放大" aria-label="放大视图"><ZoomIn size={16} /></button>
      <button type="button" className="utility-btn" onClick={() => onZoom(-1)} title="缩小" aria-label="缩小视图"><ZoomOut size={16} /></button>
      <span className="utility-divider" />
      <button type="button" className="utility-btn" onClick={onReset} title="重置视角" aria-label="重置视角"><RotateCcw size={15} /></button>
      <span className="utility-divider" />
      <button
        type="button"
        className={`utility-btn text${orthographic ? ' active' : ''}`}
        onClick={toggleProjection}
        title="切换正交 / 透视投影"
        aria-label="切换正交或透视投影"
      >
        {orthographic ? '正交' : '透视'}
      </button>
      <button
        type="button"
        className={`utility-btn${autoRotate ? ' active' : ''}`}
        onClick={toggleAutoRotate}
        title="自动旋转"
        aria-label="自动旋转视角"
        aria-pressed={autoRotate}
      >
        <Orbit size={16} />
      </button>
    </div>
  );
}

function ValidationModal({ report, onClose }: { report: ValidationReport; onClose: () => void }) {
  const passed = report.checks.filter((c) => c.pass).length;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return createPortal(
    <div className="modal-backdrop" role="presentation" onMouseDown={onClose}>
      <section className="validation-modal" role="dialog" aria-modal="true" aria-label="几何校验报告" onMouseDown={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div>
            <div className="panel-kicker">GEOMETRY & INTERFACE VALIDATION</div>
            <h2><ShieldCheck size={21} /> 几何与接口校验报告</h2>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="关闭校验报告"><X size={18} /></button>
        </div>
        <div className="modal-summary">
          <div className="modal-score">
            <strong>{passed}<small> / {report.checks.length}</small></strong>
            <span>项校验通过</span>
          </div>
          <div className="modal-stat-grid">
            <div><span>有效容积</span><strong>{report.stats.effectiveVolume.toFixed(2)} m³</strong></div>
            <div><span>内腔总容积</span><strong>{report.stats.totalInnerVolume.toFixed(1)} m³</strong></div>
            <div><span>死铁层容积</span><strong>{report.stats.deadIronVolume.toFixed(1)} m³</strong></div>
            <div><span>径向材料层</span><strong>{report.stats.layerCount} 层</strong></div>
            <div><span>冷却壁</span><strong>{report.stats.staveCount} 块 / {report.stats.staveRowCount} 行</strong></div>
            <div><span>风口 / 出铁口</span><strong>{report.stats.tuyereCount} 组 / {report.stats.tapHoleCount} 个</strong></div>
            <div><span>端口接口</span><strong>{report.stats.portCount} 个</strong></div>
            <div><span>最小净空</span><strong>{report.stats.minBayClearance.toFixed(2)} m</strong></div>
          </div>
        </div>
        <div className="modal-check-list">
          {report.checks.map((c) => (
            <div className={`modal-check ${c.pass ? 'pass' : 'fail'}`} key={c.id}>
              <span className="check-icon">{c.pass ? <CheckCircle2 size={17} /> : <AlertTriangle size={17} />}</span>
              <div className="modal-check-copy">
                <div><strong>{c.label}</strong><code>{c.value}</code></div>
                <p>{c.detail}</p>
                <span>预期：{c.expected}</span>
              </div>
              <span className={`check-pill ${c.pass ? 'pass' : 'fail'}`}>{c.pass ? 'PASS' : 'FAIL'}</span>
            </div>
          ))}
        </div>
        <div className="modal-foot">
          <span><Info size={13} /> 校验在页面加载时实时计算 · {new Date(report.generatedAt).toLocaleString('zh-CN')}</span>
          <button type="button" className="solid-btn" onClick={onClose}>关闭报告</button>
        </div>
      </section>
    </div>,
    document.body,
  );
}

export default function App() {
  const leftOpen = useFurnaceStore((s) => s.leftOpen);
  const rightOpen = useFurnaceStore((s) => s.rightOpen);
  const viewMode = useFurnaceStore((s) => s.viewMode);
  const sectionMode = useFurnaceStore((s) => s.sectionMode);
  const selectedId = useFurnaceStore((s) => s.selectedId);
  const inspectorTab = useFurnaceStore((s) => s.inspectorTab);
  const orthographic = useFurnaceStore((s) => s.orthographic);
  const cameraPreset = useFurnaceStore((s) => s.cameraPreset);
  const toast = useFurnaceStore((s) => s.toast);
  const validationOpen = useFurnaceStore((s) => s.validationOpen);
  const setValidationOpen = useFurnaceStore((s) => s.setValidationOpen);
  const setViewMode = useFurnaceStore((s) => s.setViewMode);
  const showToast = useFurnaceStore((s) => s.showToast);
  const requestCamera = useFurnaceStore((s) => s.requestCamera);
  const select = useFurnaceStore((s) => s.select);
  const hover = useFurnaceStore((s) => s.hover);
  const setInspectorTab = useFurnaceStore((s) => s.setInspectorTab);
  const quality = useFurnaceStore((s) => s.quality);
  const setQuality = useFurnaceStore((s) => s.setQuality);

  const [background, setBackground] = useState<BackgroundMode>('gradient');
  const [sectionToolOpen, setSectionToolOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [exporting, setExporting] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const exportRef = useRef<HTMLDivElement>(null);
  const report = useMemo(() => runGeometryValidation(), []);
  const passed = report.checks.filter((c) => c.pass).length;
  const selectedInfo = useMemo(() => getComponentInfo(selectedId), [selectedId]);

  useEffect(() => {
    if (sectionMode === 'half' || sectionMode === 'sector') setSectionToolOpen(true);
  }, [sectionMode]);

  useEffect(() => {
    if (!exportOpen) return;
    const onDown = (e: PointerEvent) => {
      if (exportRef.current && !exportRef.current.contains(e.target as Node)) setExportOpen(false);
    };
    window.addEventListener('pointerdown', onDown);
    return () => window.removeEventListener('pointerdown', onDown);
  }, [exportOpen]);

  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if (e.key !== 'Escape') return;
      if (validationOpen) {
        setValidationOpen(false);
      } else if (exportOpen) {
        setExportOpen(false);
      } else if (selectedId) {
        select(null);
      } else { 
        hover(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [validationOpen, exportOpen, selectedId, select, hover, setValidationOpen]);

  const handleFullscreen = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch (err) {
      showToast(`无法切换全屏：${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleMode = (mode: ViewMode) => {
    setViewMode(mode);
    if (mode === 'half' || mode === 'sector') requestCamera('section');
    if (mode === 'layers') setInspectorTab('layers');
  };

  const handlePreset = (preset: CameraPresetId) => {
    requestCamera(preset);
    if (preset === 'section') setViewMode('half');
  };

  const handleReset = () => {
    useFurnaceStore.getState().showAll();
    useFurnaceStore.getState().setSectionMode('none');
    setViewMode('complete');
    requestCamera('iso');
    select(null);
    showToast('已重置视角与显示状态');
  };

  const handleZoom = (direction: 1 | -1) => {
    window.dispatchEvent(new CustomEvent('bf-zoom', { detail: { direction } }));
  };

  const handleCycleQuality = () => {
    const order = ['high', 'medium', 'low'] as const;
    const next = order[(order.indexOf(quality) + 1) % order.length];
    setQuality(next);
    showToast(`模型精度已切换：${{ high: '高精度（2K 阴影 / 2× DPR）', medium: '均衡（1K 阴影）', low: '低负荷（无实时阴影）' }[next]}`);
  };

  const handleExport = async (kind: 'glb-all' | 'gltf-all' | 'glb-body' | 'glb-selected' | 'gltf-selected' | 'glb-visible' | 'glb-section' | 'png') => {
    if (exporting) return;
    setExportOpen(false);
    setExporting(kind);
    try {
      if (kind === 'png') {
        const filename = await captureScreenshot(background);
        showToast(`已导出 PNG 截图：${filename}`);
      } else {
        const scene = viewportBridge.scene;
        if (!scene) throw new Error('3D 场景尚未就绪，请稍后再试');
        const range: ExportRange = kind === 'glb-all' || kind === 'gltf-all'
          ? 'all'
          : kind === 'glb-body'
            ? 'body'
            : kind === 'glb-selected' || kind === 'gltf-selected'
              ? 'selected'
              : kind === 'glb-visible'
                ? 'visible'
                : 'section';
        if (range === 'selected' && !selectedId) {
          showToast('请先在视口或模型树中选择一个构件');
          return;
        }
        let sectionWindow: ReturnType<typeof getSectionWindow> | null = null;
        if (range === 'section') {
          const state = useFurnaceStore.getState();
          const win = getSectionWindow(state.viewMode, state.sectionMode, state.section);
          if (win.clipPlanes.length === 0) {
            showToast('请先开启剖切工具，再导出固化剖面模型');
            return;
          }
          sectionWindow = win;
        }
        const res = await exportModel({
          sceneRoot: scene,
          binary: kind !== 'gltf-all' && kind !== 'gltf-selected',
          range,
          selectedId: range === 'selected' ? selectedId : null,
          sectionWindow,
        });
        showToast(`已导出 ${res.filename} · ${(res.bytes / 1024 / 1024).toFixed(2)} MB`);
      }
    } catch (err) {
      showToast(`导出失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setExporting(null);
    }
  };

  return (
    <div className={`app-shell background-${background}`}>
      <Viewport />

      <header className="topbar">
        <div className="brand">
          <div className="brand-mark">
            <Factory size={23} strokeWidth={1.75} />
            <i className="brand-rule" />
          </div>
          <div className="brand-copy">
            <span className="brand-kicker">METALLURGICAL ENGINEERING · DIGITAL TWIN</span>
            <h1>现代炼铁高炉 <span>3D 模型</span></h1>
          </div>
        </div>
        <div className="capacity-block" title="有效容积（出铁口中心线 +10.5m 至炉喉顶 +39.6m）">
          <span className="capacity-label">有效容积 <em>Vu</em></span>
          <strong>3,201<small> m³</small></strong>
        </div>
        <div className="topbar-spacer" />
        <div className="top-actions">
          <button type="button" className="top-btn" onClick={handleReset} title="重置视角、视图模式、剖切与构件可见性">
            <RotateCcw size={15} /> <span>重置视角</span>
          </button>
          <button
            type="button"
            className={`top-btn quality-btn quality-${quality}`}
            onClick={handleCycleQuality}
            title="切换模型精度档位：高 / 中 / 低（点击循环）"
            aria-label={`模型精度：${{ high: '高', medium: '中', low: '低' }[quality]}，点击切换`}
          >
            <Gauge size={15} /> <span>精度 {({ high: '高', medium: '中', low: '低' })[quality]}</span>
          </button>
          <button
            type="button"
            className={`top-btn${sectionToolOpen || sectionMode !== 'none' ? ' active' : ''}`}
            onClick={() => setSectionToolOpen((v) => !v)}
            aria-expanded={sectionToolOpen}
          >
            <Scissors size={15} /> <span>剖切工具</span>
            {sectionMode !== 'none' && <i className="btn-live-dot" />}
          </button>
          <button type="button" className="top-btn" onClick={() => setValidationOpen(true)}>
            <ShieldCheck size={15} /> <span>几何校验</span>
            <span className={`tiny-badge${passed === report.checks.length ? ' ok' : ' warn'}`}>{passed}/{report.checks.length}</span>
          </button>
          <div className="export-wrap" ref={exportRef}>
            <button
              type="button"
              className={`top-btn primary${exportOpen ? ' active' : ''}`}
              onClick={() => setExportOpen((v) => !v)}
              aria-expanded={exportOpen}
              aria-haspopup="menu"
              disabled={Boolean(exporting)}
            >
              {exporting ? <RefreshCw size={15} className="spin" /> : <Download size={15} />}
              <span>{exporting ? '导出中…' : '导出'}</span>
              <ChevronDown size={13} />
            </button>
            {exportOpen && (
              <div className="export-menu" role="menu">
                <div className="export-menu-head">
                  <span>导出范围与格式</span>
                  <em>GLTF 2.0 / PNG</em>
                </div>
                <button type="button" role="menuitem" onClick={() => handleExport('glb-all')}>
                  <FileDown size={17} /><span><strong>完整高炉全系统 · GLB</strong><small>全部 9 大系统，单一二进制含纹理</small></span>
                </button>
                <button type="button" role="menuitem" onClick={() => handleExport('gltf-all')}>
                  <FileDown size={17} /><span><strong>完整高炉全系统 · GLTF</strong><small>JSON + 内嵌缓冲区，便于编辑交换</small></span>
                </button>
                <button type="button" role="menuitem" onClick={() => handleExport('glb-body')}>
                  <Layers size={17} /><span><strong>高炉本体 · GLB</strong><small>炉壳、冷却壁与全部多层衬体</small></span>
                </button>
                <button type="button" role="menuitem" onClick={() => handleExport('glb-visible')}>
                  <Eye size={17} /><span><strong>当前可见设备集合 · GLB</strong><small>仅导出此刻视口中可见并启用的构件</small></span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  disabled={!selectedId}
                  onClick={() => handleExport('glb-selected')}
                  title={!selectedId ? '请先选择一个构件' : undefined}
                >
                  <Camera size={17} /><span><strong>当前选中设备 · GLB</strong><small>{selectedInfo ? `当前：${selectedInfo.name}` : '先在模型树或视口中选择构件'}</small></span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  disabled={!selectedId}
                  onClick={() => handleExport('gltf-selected')}
                  title={!selectedId ? '请先选择一个构件' : undefined}
                >
                  <Camera size={17} /><span><strong>当前选中设备 · GLTF</strong><small>保留选中设备层级与米制比例</small></span>
                </button>
                <button type="button" role="menuitem" onClick={() => handleExport('glb-section')}>
                  <Scissors size={17} /><span><strong>固化几何剖面模型 · GLB</strong><small>{sectionMode !== 'none' ? '将当前剖切窗口烘焙为真实三角网格' : '需先开启剖切工具与剖切面'}</small></span>
                </button>
                <div className="export-menu-sep" />
                <button type="button" role="menuitem" onClick={() => handleExport('png')}>
                  <ImageDown size={17} /><span><strong>当前视角 · PNG 截图</strong><small>只保留 3D 视口内容与当前背景</small></span>
                </button>
              </div>
            )}
          </div>
          <button type="button" className="top-btn icon-only" onClick={handleFullscreen} aria-label={isFullscreen ? '退出全屏' : '全屏查看'} title={isFullscreen ? '退出全屏' : '全屏查看'}>
            {isFullscreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
          </button>
        </div>
      </header>

      <div className="viewport-top-shade" aria-hidden="true" />
      <PresetBar />
      <BackgroundSwitcher mode={background} onChange={(m) => { setBackground(m); const label = BACKGROUNDS.find((b) => b.id === m)?.label; if (label) showToast(`背景切换：${label}`); }} />

      <LeftPanel />
      <RightPanel report={report} />

      {sectionToolOpen && <SectionPanel onClose={() => setSectionToolOpen(false)} />}

      <div className="viewport-readout">
        <span className="readout-brand">BF-3201</span>
        <span className="readout-sep">/</span>
        <span>{CAMERA_LABELS[cameraPreset] ?? '自由视角'}</span>
        <span className="readout-sep">·</span>
        <span>{orthographic ? '正交投影' : '透视投影'}</span>
        <span className="readout-sep">·</span>
        <span>{VIEW_MODES.find((m) => m.id === viewMode)?.label ?? viewMode}</span>
      </div>

      <ViewportUtilities onZoom={handleZoom} onReset={handleReset} />

      <ExplosionPanel />

      <nav className="mode-dock" aria-label="视图模式">
        <span className="dock-label">MODE</span>
        <div className="dock-items">
          {VIEW_MODES.map((m) => {
            const Icon = m.icon;
            return (
              <button
                key={m.id}
                type="button"
                className={`mode-btn${viewMode === m.id ? ' active' : ''}`}
                aria-pressed={viewMode === m.id}
                title={m.hint}
                onClick={() => handleMode(m.id)}
              >
                <Icon size={16} strokeWidth={1.8} />
                <span>{m.label}</span>
              </button>
            );
          })}
        </div>
        <div className="dock-coord">
          <span>Y</span>
          <strong>+90.0<small> m</small></strong>
        </div>
      </nav>

      {toast && (
        <div className="toast" role="status">
          <CheckCircle2 size={15} />
          <span>{toast}</span>
        </div>
      )}

      {validationOpen && <ValidationModal report={report} onClose={() => setValidationOpen(false)} />}

      {exporting && (
        <div className="export-progress" role="status">
          <RefreshCw size={15} className="spin" />
          <span>正在准备导出文件…</span>
        </div>
      )}
    </div>
  );
}

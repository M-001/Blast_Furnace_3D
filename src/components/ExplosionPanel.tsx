import { Expand, RotateCcw } from 'lucide-react';
import { useFurnaceStore } from '@/store/useFurnaceStore';

/** Floating control surface shown only while the exploded view is active. */
export function ExplosionPanel() {
  const viewMode = useFurnaceStore((s) => s.viewMode);
  const total = useFurnaceStore((s) => s.explodeTotal);
  const radial = useFurnaceStore((s) => s.explodeRadialCoeff);
  const vertical = useFurnaceStore((s) => s.explodeVerticalCoeff);
  const setTotal = useFurnaceStore((s) => s.setExplodeTotal);
  const setRadial = useFurnaceStore((s) => s.setExplodeRadial);
  const setVertical = useFurnaceStore((s) => s.setExplodeVertical);

  if (viewMode !== 'exploded') return null;

  return (
    <aside className="explosion-panel" aria-label="爆炸拆解控制" data-testid="explosion-panel">
      <div className="explosion-head">
        <span className="explosion-glyph"><Expand size={15} /></span>
        <div>
          <strong>双轴复合爆炸</strong>
          <small>分瓣径向平移 · 分段轴向抬升 · 阻尼展开</small>
        </div>
        <button
          type="button"
          className="explosion-reset"
          onClick={() => { setTotal(0); }}
          title="一键平滑复原"
        >
          <RotateCcw size={13} /> 一键平滑复原
        </button>
      </div>
      <div className="explosion-grid">
        <label className="explosion-slider">
          <span>总爆炸距离 <b>{Math.round(total * 100)}%</b></span>
          <input
            data-testid="explode-total"
            type="range"
            min={0}
            max={100}
            step={1}
            value={Math.round(total * 100)}
            onChange={(e) => setTotal(Number(e.target.value) / 100)}
          />
        </label>
        <label className="explosion-slider">
          <span>径向展开系数 <b>{Math.round(radial * 100)}%</b></span>
          <input
            data-testid="explode-radial"
            type="range"
            min={0}
            max={150}
            step={1}
            value={Math.round(radial * 100)}
            onChange={(e) => setRadial(Number(e.target.value) / 100)}
          />
        </label>
        <label className="explosion-slider">
          <span>轴向展开系数 <b>{Math.round(vertical * 100)}%</b></span>
          <input
            data-testid="explode-vertical"
            type="range"
            min={0}
            max={150}
            step={1}
            value={Math.round(vertical * 100)}
            onChange={(e) => setVertical(Number(e.target.value) / 100)}
          />
        </label>
      </div>
      <p className="explosion-note">外层钢壳、耐火砖与冷却壁按 90° 四象限分瓣外移；拖动滑块可停留在任意展开程度。</p>
    </aside>
  );
}

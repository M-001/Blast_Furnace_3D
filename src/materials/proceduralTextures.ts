import * as THREE from 'three';

export type ProceduralTextureKind =
  | 'shell'
  | 'refractory'
  | 'carbon'
  | 'ceramic'
  | 'fill'
  | 'concrete'
  | 'deck'
  | 'rubber'
  | 'copper'
  | 'iron'
  | 'belt'
  | 'ore'
  | 'coke';

const cache = new Map<ProceduralTextureKind, THREE.CanvasTexture>();

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s += 0x6d2b79f5;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hexToRgb(hex: string): [number, number, number] {
  const c = new THREE.Color(hex);
  return [Math.round(c.r * 255), Math.round(c.g * 255), Math.round(c.b * 255)];
}

function rgb(r: number, g: number, b: number, a = 1): string {
  return `rgba(${Math.round(r)},${Math.round(g)},${Math.round(b)},${a})`;
}

function jitterColor(base: string, amount: number, random: () => number): string {
  const [r, g, b] = hexToRgb(base);
  const d = (random() - 0.5) * 2 * amount;
  return rgb(r + d, g + d, b + d * 0.92);
}

function speckle(
  ctx: CanvasRenderingContext2D,
  size: number,
  count: number,
  random: () => number,
  light = 0.16,
  dark = 0.22,
) {
  for (let i = 0; i < count; i += 1) {
    const x = random() * size;
    const y = random() * size;
    const w = 0.5 + random() * 1.8;
    ctx.fillStyle =
      random() > 0.5
        ? `rgba(255,255,255,${random() * light})`
        : `rgba(0,0,0,${random() * dark})`;
    ctx.fillRect(x, y, w, w);
  }
}

function drawBricks(
  ctx: CanvasRenderingContext2D,
  size: number,
  random: () => number,
  base: string,
  mortar: string,
  rows: number,
  cols: number,
  joint: number,
  variation: number,
) {
  const bh = size / rows;
  const bw = size / cols;
  ctx.fillStyle = mortar;
  ctx.fillRect(0, 0, size, size);
  for (let r = 0; r < rows; r += 1) {
    const offset = r % 2 === 1 ? bw / 2 : 0;
    for (let c = -1; c <= cols; c += 1) {
      const x = c * bw + offset + joint / 2;
      const y = r * bh + joint / 2;
      ctx.fillStyle = jitterColor(base, variation, random);
      ctx.fillRect(x, y, bw - joint, bh - joint);
      // 上缘微弱高光，下缘/右缘压暗，表达砖块凹凸。
      const grad = ctx.createLinearGradient(x, y, x, y + bh - joint);
      grad.addColorStop(0, 'rgba(255,255,255,0.10)');
      grad.addColorStop(0.18, 'rgba(255,255,255,0.0)');
      grad.addColorStop(0.84, 'rgba(0,0,0,0.0)');
      grad.addColorStop(1, 'rgba(0,0,0,0.22)');
      ctx.fillStyle = grad;
      ctx.fillRect(x, y, bw - joint, bh - joint);
      // 砖面的局部颗粒
      for (let k = 0; k < 12; k += 1) {
        ctx.fillStyle = `rgba(${random() > 0.5 ? '255,255,255' : '0,0,0'},${random() * 0.08})`;
        ctx.fillRect(x + random() * (bw - 2), y + random() * (bh - 2), 1 + random() * 2, 1 + random() * 2);
      }
    }
  }
}

function drawPanelSeams(
  ctx: CanvasRenderingContext2D,
  size: number,
  random: () => number,
  base: string,
  cols: number,
  rows: number,
  seam = 'rgba(15,21,27,0.42)',
  bolts = true,
) {
  const w = size / cols;
  const h = size / rows;
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      ctx.fillStyle = jitterColor(base, 5, random);
      ctx.fillRect(c * w, r * h, w, h);
      // 竖向雨水/油渍拖痕
      for (let k = 0; k < 3; k += 1) {
        const sx = c * w + random() * w;
        const g = ctx.createLinearGradient(0, r * h, 0, (r + 1) * h);
        g.addColorStop(0, `rgba(12,18,22,${0.07 + random() * 0.1})`);
        g.addColorStop(1, 'rgba(12,18,22,0)');
        ctx.fillStyle = g;
        ctx.fillRect(sx, r * h, 1 + random() * 5, h * (0.35 + random() * 0.55));
      }
    }
  }
  ctx.strokeStyle = seam;
  ctx.lineWidth = 2;
  for (let c = 0; c <= cols; c += 1) {
    ctx.beginPath();
    ctx.moveTo(c * w, 0);
    ctx.lineTo(c * w, size);
    ctx.stroke();
  }
  for (let r = 0; r <= rows; r += 1) {
    ctx.beginPath();
    ctx.moveTo(0, r * h);
    ctx.lineTo(size, r * h);
    ctx.stroke();
  }
  if (bolts) {
    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < cols; c += 1) {
        for (const bx of [c * w + 6, c * w + w - 6]) {
          const by = r * h + h * 0.5;
          ctx.fillStyle = 'rgba(10,14,18,0.5)';
          ctx.beginPath();
          ctx.arc(bx, by + 1, 2.1, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = 'rgba(210,220,225,0.28)';
          ctx.beginPath();
          ctx.arc(bx - 0.6, by - 0.4, 1.35, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }
}

function paint(kind: ProceduralTextureKind, size: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas context unavailable for procedural textures');
  const random = rng(kind.length * 7919 + kind.charCodeAt(0) * 104729);

  switch (kind) {
    case 'shell': {
      ctx.fillStyle = '#505963';
      ctx.fillRect(0, 0, size, size);
      drawPanelSeams(ctx, size, random, '#505963', 3, 4);
      speckle(ctx, size, 900, random, 0.12, 0.16);
      break;
    }
    case 'refractory': {
      drawBricks(ctx, size, random, '#C5A98B', '#7D6C5B', 4, 3, 5, 12);
      speckle(ctx, size, 500, random, 0.14, 0.14);
      break;
    }
    case 'carbon': {
      drawBricks(ctx, size, random, '#343538', '#16181b', 3, 2, 6, 5);
      // 炭砖细颗粒/微孔
      speckle(ctx, size, 1600, random, 0.11, 0.3);
      break;
    }
    case 'ceramic': {
      drawBricks(ctx, size, random, '#D9CFB9', '#938874', 4, 4, 4, 7);
      speckle(ctx, size, 700, random, 0.08, 0.09);
      break;
    }
    case 'fill': {
      ctx.fillStyle = '#8D846E';
      ctx.fillRect(0, 0, size, size);
      speckle(ctx, size, 3200, random, 0.3, 0.34);
      for (let i = 0; i < 180; i += 1) {
        ctx.fillStyle = `rgba(40,34,24,${0.1 + random() * 0.16})`;
        ctx.beginPath();
        ctx.arc(random() * size, random() * size, 1 + random() * 3.5, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case 'concrete': {
      ctx.fillStyle = '#888B8C';
      ctx.fillRect(0, 0, size, size);
      speckle(ctx, size, 3000, random, 0.18, 0.22);
      for (let i = 0; i < 12; i += 1) {
        const g = ctx.createRadialGradient(random() * size, random() * size, 0, random() * size, random() * size, 30 + random() * 45);
        g.addColorStop(0, `rgba(55,58,60,${0.03 + random() * 0.06})`);
        g.addColorStop(1, 'rgba(55,58,60,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, size, size);
      }
      ctx.strokeStyle = 'rgba(55,58,60,0.22)';
      ctx.lineWidth = 1;
      for (let i = 1; i < 4; i += 1) {
        ctx.beginPath();
        ctx.moveTo(0, (i * size) / 4);
        ctx.lineTo(size, (i * size) / 4);
        ctx.stroke();
      }
      break;
    }
    case 'deck': {
      ctx.fillStyle = '#526373';
      ctx.fillRect(0, 0, size, size);
      // 花纹钢板菱形凸纹
      const cell = 16;
      for (let y = 0; y < size; y += cell) {
        for (let x = 0; x < size; x += cell) {
          ctx.save();
          ctx.translate(x + cell / 2, y + cell / 2);
          ctx.rotate(((Math.floor(x / cell) + Math.floor(y / cell)) % 2 === 0 ? 1 : -1) * Math.PI * 0.25);
          const g = ctx.createLinearGradient(-5, -1.5, 5, 1.5);
          g.addColorStop(0, 'rgba(20,28,36,0.4)');
          g.addColorStop(0.5, 'rgba(190,205,215,0.32)');
          g.addColorStop(1, 'rgba(20,28,36,0.25)');
          ctx.fillStyle = g;
          ctx.fillRect(-5, -1.5, 10, 3);
          ctx.restore();
        }
      }
      speckle(ctx, size, 500, random, 0.08, 0.14);
      break;
    }
    case 'rubber': {
      ctx.fillStyle = '#252d34';
      ctx.fillRect(0, 0, size, size);
      for (let y = 0; y < size; y += 16) {
        ctx.fillStyle = 'rgba(150,170,180,0.12)';
        ctx.fillRect(0, y, size, 2);
        ctx.fillStyle = 'rgba(0,0,0,0.3)';
        ctx.fillRect(0, y + 2, size, 3);
      }
      speckle(ctx, size, 400, random, 0.07, 0.14);
      break;
    }
    case 'copper': {
      drawBricks(ctx, size, random, '#B87343', '#5C3724', 5, 2, 5, 16);
      // 铜冷却壁沟槽与高光
      for (let i = 0; i < 6; i += 1) {
        ctx.fillStyle = `rgba(255,220,175,${0.05 + random() * 0.05})`;
        ctx.fillRect(0, random() * size, size, 1);
      }
      speckle(ctx, size, 700, random, 0.18, 0.12);
      break;
    }
    case 'iron': {
      drawPanelSeams(ctx, size, random, '#65676A', 2, 4, 'rgba(20,22,24,0.5)', false);
      for (let i = 0; i < 120; i += 1) {
        ctx.fillStyle = `rgba(205,210,212,${0.1 + random() * 0.24})`;
        ctx.beginPath();
        ctx.arc(random() * size, random() * size, 1 + random() * 2, 0, Math.PI * 2);
        ctx.fill();
      }
      speckle(ctx, size, 800, random, 0.15, 0.22);
      break;
    }
    case 'belt': {
      ctx.fillStyle = '#252d34';
      ctx.fillRect(0, 0, size, size);
      ctx.strokeStyle = 'rgba(160,175,182,0.22)';
      ctx.lineWidth = 6;
      for (let y = -32; y < size + 32; y += 42) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(size, y + 48);
        ctx.stroke();
      }
      break;
    }
    case 'ore': {
      // 烧结矿与球团矿混合颗粒层：赤褐/铁红基底 + 密集棱角烧结块与球团矿颗粒
      ctx.fillStyle = '#3d1c14';
      ctx.fillRect(0, 0, size, size);
      const palette = ['#6e3324', '#863f2c', '#58281d', '#9b4b34', '#75392b'];
      for (let i = 0; i < 620; i += 1) {
        const cx = random() * size;
        const cy = random() * size;
        const r = 4 + random() * 11;
        ctx.fillStyle = jitterColor(palette[Math.floor(random() * palette.length)], 10, random);
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(255,195,160,0.16)';
        ctx.beginPath();
        ctx.arc(cx - r * 0.28, cy - r * 0.28, r * 0.42, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(20,8,5,0.45)';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
      speckle(ctx, size, 1200, random, 0.14, 0.28);
      break;
    }
    case 'coke': {
      // 冶金焦炭块层：深炭黑孔隙基底 + 多面棱角灰黑焦块与气孔
      ctx.fillStyle = '#121518';
      ctx.fillRect(0, 0, size, size);
      const palette = ['#262b31', '#323840', '#1d2126', '#3d444d'];
      for (let i = 0; i < 460; i += 1) {
        const cx = random() * size;
        const cy = random() * size;
        const r = 6 + random() * 13;
        const sides = 5 + Math.floor(random() * 3);
        ctx.fillStyle = jitterColor(palette[Math.floor(random() * palette.length)], 7, random);
        ctx.beginPath();
        for (let s = 0; s < sides; s += 1) {
          const ang = (s / sides) * Math.PI * 2 + random() * 0.35;
          const rad = r * (0.72 + random() * 0.38);
          const px = cx + Math.cos(ang) * rad;
          const py = cy + Math.sin(ang) * rad;
          if (s === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = 'rgba(6,8,10,0.65)';
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }
      speckle(ctx, size, 1400, random, 0.12, 0.35);
      break;
    }
    default:
      break;
  }
  return canvas;
}

export function getProceduralTexture(kind: ProceduralTextureKind): THREE.CanvasTexture {
  const existing = cache.get(kind);
  if (existing) return existing;
  const size = 512;
  const texture = new THREE.CanvasTexture(paint(kind, size));
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  texture.name = `procedural_${kind}`;
  cache.set(kind, texture);
  return texture;
}

/** 清空缓存仅用于热重载 / 测试。 */
export function disposeProceduralTextures(): void {
  for (const t of cache.values()) t.dispose();
  cache.clear();
}


import * as THREE from 'three';

export type BeamAxis = 'x' | 'y' | 'z';

/** 真实 H 型钢：翼缘、腹板比例可调，挤出后几何中心位于原点。 */
export function createHBeamGeometry(
  length: number,
  depth = 0.55,
  flangeWidth = 0.4,
  flangeThickness = 0.055,
  webThickness = 0.04,
  axis: BeamAxis = 'x',
): THREE.ExtrudeGeometry {
  const hw = flangeWidth / 2;
  const hd = depth / 2;
  const tw = webThickness / 2;
  const tf = flangeThickness;
  const shape = new THREE.Shape();
  shape.moveTo(-hw, -hd);
  shape.lineTo(hw, -hd);
  shape.lineTo(hw, -hd + tf);
  shape.lineTo(tw, -hd + tf);
  shape.lineTo(tw, hd - tf);
  shape.lineTo(hw, hd - tf);
  shape.lineTo(hw, hd);
  shape.lineTo(-hw, hd);
  shape.lineTo(-hw, hd - tf);
  shape.lineTo(-tw, hd - tf);
  shape.lineTo(-tw, -hd + tf);
  shape.lineTo(-hw, -hd + tf);
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, { depth: length, bevelEnabled: false, steps: 1 });
  g.translate(0, 0, -length / 2);
  if (axis === 'x') g.rotateY(Math.PI / 2);
  if (axis === 'y') g.rotateX(-Math.PI / 2);
  g.computeVertexNormals();
  return g;
}

export function createChannelGeometry(
  length: number,
  height = 0.32,
  width = 0.12,
  thickness = 0.022,
  axis: BeamAxis = 'x',
): THREE.ExtrudeGeometry {
  const hw = width / 2;
  const hh = height / 2;
  const shape = new THREE.Shape();
  shape.moveTo(-hw, -hh);
  shape.lineTo(hw, -hh);
  shape.lineTo(hw, -hh + thickness);
  shape.lineTo(-hw + thickness, -hh + thickness);
  shape.lineTo(-hw + thickness, hh - thickness);
  shape.lineTo(hw, hh - thickness);
  shape.lineTo(hw, hh);
  shape.lineTo(-hw, hh);
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, { depth: length, bevelEnabled: false, steps: 1 });
  g.translate(0, 0, -length / 2);
  if (axis === 'x') g.rotateY(Math.PI / 2);
  if (axis === 'y') g.rotateX(-Math.PI / 2);
  g.computeVertexNormals();
  return g;
}

export function createBoxColumnGeometry(width: number, depth: number, length: number, axis: BeamAxis = 'y') {
  const g = new THREE.BoxGeometry(width, length, depth);
  if (axis === 'x') g.rotateZ(Math.PI / 2);
  if (axis === 'z') g.rotateX(Math.PI / 2);
  return g;
}

/** 圆环管法兰（轴向为 Y） */
export function createFlangeGeometry(innerRadius: number, outerRadius: number, thickness: number): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(outerRadius, outerRadius, thickness, 32, 1, true);
  // 端盖环面（上、下）
  const top = new THREE.RingGeometry(innerRadius, outerRadius, 32);
  top.rotateX(-Math.PI / 2);
  top.translate(0, thickness / 2, 0);
  const bottom = new THREE.RingGeometry(innerRadius, outerRadius, 32);
  bottom.rotateX(Math.PI / 2);
  bottom.translate(0, -thickness / 2, 0);
  // 这里保留为独立小部件便于不同朝向；法兰主体使用 TorusGeometry 更自然。
  g.dispose();
  top.dispose();
  bottom.dispose();
  const torus = new THREE.TorusGeometry((innerRadius + outerRadius) / 2, (outerRadius - innerRadius) * 0.62, 8, 32);
  torus.rotateX(Math.PI / 2);
  return torus;
}


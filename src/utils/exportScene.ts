import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { getPickableIds, getPickableObjects, getPickIdOfObject } from '../scene/pickRegistry';
import { TREE_NODE_MAP, nodeLeaves } from '../config/modelTree';
import { BOTTOM_LAYERS } from '../config/furnaceParams';
import type { SectionWindow } from '../scene/section';

export type ExportRange = 'all' | 'body' | 'selected' | 'visible' | 'section';

/** Read-only bridge populated by the active WebGL scene so exporters and checks can resolve it. */
export const viewportBridge: {
  scene: THREE.Scene | null;
  gl?: THREE.WebGLRenderer;
  camera?: THREE.Camera;
} = { scene: null };

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function collectSelection(id: string): THREE.Object3D[] {
  const layerMatch = /^layer_group\.(.+)$/.exec(id);
  if (layerMatch) {
    const layerKey = layerMatch[1];
    const out = new Set<THREE.Object3D>();
    for (const pickId of getPickableIds()) {
      if (pickId.startsWith('layer.') && pickId.endsWith(`.${layerKey}`)) {
        for (const object of getPickableObjects(pickId)) out.add(object);
      } else if (pickId.startsWith('stave.') && layerKey === 'cooling_stave') {
        for (const object of getPickableObjects(pickId)) out.add(object);
      } else if (pickId.startsWith('bottom.')) {
        const bottomId = pickId.slice('bottom.'.length);
        const bottom = BOTTOM_LAYERS.find((layer) => layer.id === bottomId);
        if (bottom?.layer === layerKey) {
          for (const object of getPickableObjects(pickId)) out.add(object);
        }
      }
    }
    return [...out];
  }
  const direct = getPickableObjects(id);
  if (direct.length > 0) return direct;
  const node = TREE_NODE_MAP[id];
  if (!node) return [];
  const leaves = nodeLeaves(node);
  return leaves.flatMap((leaf) => getPickableObjects(TREE_NODE_MAP[leaf]?.focus ?? leaf));
}

/**
 * GLTFExporter does not reliably round-trip THREE.InstancedMesh across DCC tools.
 * Expand every live instance into an ordinary Mesh node (sharing geometry/material)
 * while keeping the original model transform hierarchy. `matrixAutoUpdate` stays off
 * so the exact local instance matrix produced by the viewport is preserved.
 */
function expandInstancedMesh(source: THREE.InstancedMesh, allowedIds: Set<string> | null): THREE.Group {
  const group = new THREE.Group();
  group.name = source.name || 'instanced_group';
  group.position.copy(source.position);
  group.quaternion.copy(source.quaternion);
  group.scale.copy(source.scale);
  group.userData = { ...source.userData };
  const ids = Array.isArray(source.userData.instanceIds) ? source.userData.instanceIds as string[] : [];
  const matrix = new THREE.Matrix4();
  for (let i = 0; i < source.count; i += 1) {
    if (allowedIds && !allowedIds.has(ids[i])) continue;
    source.getMatrixAt(i, matrix);
    if (Math.abs(matrix.determinant()) < 1e-8) continue; // collapsed placeholder instance
    const mesh = new THREE.Mesh(source.geometry, source.material);
    mesh.name = ids[i] ?? `${source.name || 'instance'}_${String(i + 1).padStart(2, '0')}`;
    mesh.matrix.copy(matrix);
    mesh.matrixAutoUpdate = false;
    mesh.castShadow = source.castShadow;
    mesh.receiveShadow = source.receiveShadow;
    mesh.userData = { instanceIndex: i, sourcePickId: ids[i] };
    group.add(mesh);
  }
  return group;
}

/**
 * Clone only the requested pickables while preserving the model hierarchy, names and
 * transforms. `targets` may contain aggregate aliases (e.g. the complete furnace wall)
 * and individual pickables; hidden siblings are dropped.
 */
function cloneFilteredHierarchy(root: THREE.Object3D, targets: Set<THREE.Object3D>): THREE.Object3D {
  const targetIds = new Set<string>();
  for (const target of targets) {
    const id = getPickIdOfObject(target);
    if (id) targetIds.add(id);
  }
  const visit = (source: THREE.Object3D, ancestorsSelected: boolean): THREE.Object3D | null => {
    const instanceIds = (source as THREE.InstancedMesh).isInstancedMesh
      ? (Array.isArray(source.userData.instanceIds) ? source.userData.instanceIds as string[] : [])
      : [];
    const instanceSelected = instanceIds.some((id) => targetIds.has(id));
    const selectedHere = ancestorsSelected || targets.has(source) || instanceSelected;
    const pickable = getPickIdOfObject(source) !== undefined;
    if (pickable && !selectedHere) return null;
    const keptChildren: THREE.Object3D[] = [];
    for (const child of source.children) {
      const clonedChild = visit(child, selectedHere);
      if (clonedChild) keptChildren.push(clonedChild);
    }
    if (!selectedHere && keptChildren.length === 0) return null;
    let cloned: THREE.Object3D;
    if (selectedHere && (source as THREE.InstancedMesh).isInstancedMesh) {
      cloned = expandInstancedMesh(
        source as THREE.InstancedMesh,
        ancestorsSelected || targets.has(source) ? null : targetIds,
      );
    } else if (!selectedHere && (source as THREE.Mesh).isMesh) {
      // A non-selected mesh that only exists as a container for selected children must
      // not contribute its own triangles; use a plain transform carrier instead.
      cloned = new THREE.Group();
      cloned.position.copy(source.position);
      cloned.quaternion.copy(source.quaternion);
      cloned.scale.copy(source.scale);
      cloned.name = source.name;
    } else {
      cloned = source.clone(false) as THREE.Object3D;
    }
    // Expanded instanced batches already own their per-instance Mesh children; keep
    // them while still appending any separately cloned child transforms.
    if (!(selectedHere && (source as THREE.InstancedMesh).isInstancedMesh)) cloned.children = [];
    for (const child of keptChildren) cloned.add(child);
    return cloned;
  };
  return visit(root, false) ?? new THREE.Group();
}

/**
 * V2.1: GLTFExporter logs once for every geometry whose vertex normals are not unit
 * length (some hand-built merged meshes have small numerical drift). Normalize only the
 * temporary export copies so the live scene is untouched and the console stays clean.
 */
function normalizeExportNormals(root: THREE.Object3D): THREE.BufferGeometry[] {
  const rewritten = new Map<THREE.BufferGeometry, THREE.BufferGeometry>();
  const transient: THREE.BufferGeometry[] = [];
  const v = new THREE.Vector3();
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    const original = mesh.geometry;
    let target = rewritten.get(original);
    if (target === undefined) {
      const sourceNormal = original.getAttribute('normal');
      let needsFix = false;
      if (sourceNormal) {
        for (let i = 0; i < sourceNormal.count; i += 1) {
          v.fromBufferAttribute(sourceNormal, i);
          if (Math.abs(v.lengthSq() - 1) > 1e-4) { needsFix = true; break; }
        }
      }
      if (needsFix) {
        target = original.clone();
        const normal = target.getAttribute('normal') as THREE.BufferAttribute;
        for (let i = 0; i < normal.count; i += 1) {
          v.fromBufferAttribute(normal, i);
          if (v.lengthSq() < 1e-12) v.set(0, 1, 0);
          else v.normalize();
          normal.setXYZ(i, v.x, v.y, v.z);
        }
        normal.needsUpdate = true;
        transient.push(target);
      } else {
        target = original;
      }
      rewritten.set(original, target);
    }
    mesh.geometry = target;
  });
  return transient;
}

/** Clone a material once per export and remove viewport-only clipping/transparency state. */
function createExportMaterialFactory(): (source: THREE.Material) => THREE.Material {
  const cache = new Map<string, THREE.Material>();
  return (source) => {
    const hit = cache.get(source.uuid);
    if (hit) return hit;
    const cloned = source.clone();
    if ('clippingPlanes' in cloned) {
      (cloned as THREE.Material & { clippingPlanes: THREE.Plane[] | null }).clippingPlanes = [];
      cloned.clipShadows = false;
      cloned.clipIntersection = false;
    }
    const baseOpacity = source.userData?.bfBaseOpacity as number | undefined;
    if (baseOpacity !== undefined) {
      cloned.opacity = baseOpacity;
      cloned.transparent = Boolean(source.userData.bfBaseTransparent);
      cloned.depthWrite = source.userData.bfBaseDepthWrite !== false;
    }
    delete cloned.userData.bfBaseOpacity;
    delete cloned.userData.bfBaseTransparent;
    delete cloned.userData.bfBaseDepthWrite;
    cloned.needsUpdate = true;
    cache.set(source.uuid, cloned);
    return cloned;
  };
}

function sanitiseClonedMaterials(root: THREE.Object3D, materialFor: (source: THREE.Material) => THREE.Material): void {
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh && !(object as THREE.InstancedMesh).isInstancedMesh) return;
    if (Array.isArray(mesh.material)) mesh.material = mesh.material.map((m) => materialFor(m));
    else if (mesh.material) mesh.material = materialFor(mesh.material);
  });
}

interface ClipVertex {
  position: THREE.Vector3;
  uv: THREE.Vector2 | null;
}

/** Clip a convex polygon against one side (positive = keep plane.distance >= 0). */
function clipPolygonToPlane(poly: ClipVertex[], plane: THREE.Plane, sign: 1 | -1): ClipVertex[] {
  const out: ClipVertex[] = [];
  if (poly.length === 0) return out;
  for (let i = 0; i < poly.length; i += 1) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const da = plane.distanceToPoint(a.position) * sign;
    const db = plane.distanceToPoint(b.position) * sign;
    const aInside = da >= -1e-7;
    const bInside = db >= -1e-7;
    if (aInside !== bInside) {
      const t = da / (da - db);
      out.push({
        position: a.position.clone().lerp(b.position, t),
        uv: a.uv && b.uv ? a.uv.clone().lerp(b.uv, t) : null,
      });
    }
    if (bInside) out.push(b);
  }
  return out;
}

/**
 * Bake the section window into real triangles for the exported GLB. Furnace walls are
 * already closed parametric solids; other solid meshes are clipped to the same planes
 * so no geometry remains on the discarded side after the shader planes are removed.
 */
function bakeSectionWindow(root: THREE.Object3D, win: SectionWindow): number {
  const planes = win.clipPlanes;
  if (planes.length === 0) return 0;
  root.updateMatrixWorld(true);
  let clippedCount = 0;
  const roots: THREE.Object3D[] = [];
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh || (mesh as THREE.InstancedMesh).isInstancedMesh || Array.isArray(mesh.material)) return;
    roots.push(mesh);
  });
  for (const object of roots) {
    const mesh = object as THREE.Mesh;
    const geometry = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
    const position = geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
    if (!position) { geometry.dispose(); continue; }
    const uvAttr = geometry.getAttribute('uv') as THREE.BufferAttribute | undefined;
    const inverseWorld = new THREE.Matrix4().copy(mesh.matrixWorld).invert();
    const localPlanes = planes.map((plane) => plane.clone().applyMatrix4(inverseWorld));
    const outPositions: number[] = [];
    const outUvs: number[] = [];

    const emitPolygon = (poly: ClipVertex[]) => {
      if (poly.length < 3) return;
      for (let i = 1; i < poly.length - 1; i += 1) {
        for (const vertex of [poly[0], poly[i], poly[i + 1]]) {
          outPositions.push(vertex.position.x, vertex.position.y, vertex.position.z);
          if (vertex.uv) outUvs.push(vertex.uv.x, vertex.uv.y);
        }
      }
    };

    for (let t = 0; t < position.count; t += 3) {
      const tri: ClipVertex[] = [0, 1, 2].map((offset) => ({
        position: new THREE.Vector3().fromBufferAttribute(position, t + offset),
        uv: uvAttr ? new THREE.Vector2().fromBufferAttribute(uvAttr, t + offset) : null,
      }));
      let pieces: ClipVertex[][] = [];
      if (!win.clipIntersection) {
        let poly = tri;
        for (const plane of localPlanes) poly = clipPolygonToPlane(poly, plane, 1);
        if (poly.length >= 3) pieces.push(poly);
      } else {
        // Kept region = union of positive half-spaces. Partition it into disjoint pieces
        // (inside plane0) ∪ (outside plane0 ∩ inside plane1) ... to avoid overlaps.
        for (let i = 0; i < localPlanes.length; i += 1) {
          let poly = tri;
          for (let j = 0; j < i && poly.length >= 3; j += 1) poly = clipPolygonToPlane(poly, localPlanes[j], -1);
          if (poly.length < 3) break;
          poly = clipPolygonToPlane(poly, localPlanes[i], 1);
          if (poly.length >= 3) pieces.push(poly);
        }
      }
      for (const piece of pieces) emitPolygon(piece);
    }
    if (outPositions.length === 0) {
      mesh.visible = false;
      geometry.dispose();
      continue;
    }
    const output = new THREE.BufferGeometry();
    output.setAttribute('position', new THREE.Float32BufferAttribute(outPositions, 3));
    if (outUvs.length === outPositions.length / 3 * 2) output.setAttribute('uv', new THREE.Float32BufferAttribute(outUvs, 2));
    output.computeVertexNormals();
    output.computeBoundingBox();
    output.computeBoundingSphere();
    if (geometry.getAttribute('position').count !== outPositions.length / 3) clippedCount += 1;
    geometry.dispose();
    mesh.geometry = output;
    // Cloned materials are per-export, so clearing the section side cannot alter the viewport.
    const bakedMaterial = (mesh.material as THREE.Material).clone();
    bakedMaterial.side = THREE.DoubleSide;
    mesh.material = bakedMaterial;
    mesh.visible = true;
  }
  return clippedCount;
}

function collectVisiblePickables(sceneRoot: THREE.Object3D): Set<THREE.Object3D> {
  const root = sceneRoot.getObjectByName('BlastFurnace') ?? sceneRoot;
  const targets = new Set<THREE.Object3D>();
  const visibleInScene = (object: THREE.Object3D) => {
    let cursor: THREE.Object3D | null = object;
    while (cursor && cursor !== root) {
      if (!cursor.visible) return false;
      cursor = cursor.parent;
    }
    return true;
  };
  root.traverse((object) => {
    if (getPickIdOfObject(object)) {
      if (visibleInScene(object)) targets.add(object);
    }
    if ((object as THREE.InstancedMesh).isInstancedMesh) {
      const ids: string[] = Array.isArray(object.userData.instanceIds) ? object.userData.instanceIds : [];
      if (!visibleInScene(object)) return;
      // Instanced batches keep their per-stave/per-tuyere proxies outside the scene
      // graph. They still represent the visible instances and must participate in
      // "visible" and "section" exports.
      for (const id of ids) {
        for (const proxy of getPickableObjects(id)) {
          if (visibleInScene(proxy.parent ?? proxy)) targets.add(proxy);
        }
      }
    }
  });
  // Analytic cut faces are ordinary (un-pickable) children of the furnace body. They
  // are visible only while a planar section is active and must travel with section /
  // visible exports so the baked model keeps its solid cross-sections.
  const caps = root.getObjectByName('__section_caps');
  if (caps && visibleInScene(caps)) targets.add(caps);
  return targets;
}

export async function exportModel(options: {
  selectedId?: string | null;
  range?: ExportRange;
  sectionWindow?: SectionWindow | null;
  binary: boolean;
  sceneRoot: THREE.Object3D;
  filenameBase?: string;
}): Promise<{ filename: string; bytes: number }> {
  const { selectedId, binary, sceneRoot } = options;
  const range: ExportRange = options.range ?? (selectedId ? 'selected' : 'all');
  const root = sceneRoot.getObjectByName('BlastFurnace');
  if (!root) throw new Error('场景中未找到高炉模型根节点');
  let targets: Set<THREE.Object3D>;
  let suffix: string;
  if (range === 'all') {
    targets = new Set([root]);
    suffix = 'complete';
  } else if (range === 'selected') {
    if (!selectedId) throw new Error('请先选择一个构件');
    const objects = collectSelection(selectedId);
    if (objects.length === 0) throw new Error('当前构件没有可导出的可见网格');
    targets = new Set(objects);
    suffix = `selected-${selectedId.replace(/[^a-zA-Z0-9.-]+/g, '_')}`;
  } else if (range === 'body') {
    const objects = collectSelection('furnace_body');
    if (objects.length === 0) throw new Error('未找到高炉本体网格');
    targets = new Set(objects);
    suffix = 'body';
  } else if (range === 'section') {
    // Section export must contain every visible system in the viewport, not only the
    // furnace shell. Hidden branches and collapsed instances are filtered out.
    targets = collectVisiblePickables(sceneRoot);
    if (targets.size === 0) throw new Error('当前没有可见的构件可导出');
    suffix = `section-${options.sectionWindow?.mode ?? 'cut'}`;
  } else {
    targets = collectVisiblePickables(sceneRoot);
    if (targets.size === 0) throw new Error('当前没有可见的构件可导出');
    suffix = 'visible';
  }
  let input = cloneFilteredHierarchy(root, targets);
  input.name = range === 'all' ? 'BlastFurnace' : `BlastFurnace_${range}`;
  const materialFor = createExportMaterialFactory();
  sanitiseClonedMaterials(input, materialFor);
  if (range === 'section' && options.sectionWindow && options.sectionWindow.clipPlanes.length > 0) {
    bakeSectionWindow(input, options.sectionWindow);
  }
  const transientGeometries = normalizeExportNormals(input);
  const exporter = new GLTFExporter();
  let result: ArrayBuffer | string | Record<string, unknown>;
  try {
    result = await new Promise<ArrayBuffer | string | Record<string, unknown>>((resolve, reject) => {
      exporter.parse(
        input,
        (output) => resolve(output as ArrayBuffer | string | Record<string, unknown>),
        (error) => reject(error instanceof Error ? error : new Error(String(error))),
        { binary, onlyVisible: false, includeCustomExtensions: false },
      );
    });
  } finally {
    for (const geometry of transientGeometries) geometry.dispose();
  }
  const base = options.filenameBase ?? 'blast-furnace-3d';
  const filename = `${base}-${suffix}.${binary ? 'glb' : 'gltf'}`;
  // GLTFExporter returns a JSON object for non-binary exports, not a string.
  // Blob would stringify that object as "[object Object]", so serialise it first.
  const jsonText = binary ? null : typeof result === 'string' ? result : JSON.stringify(result);
  const blob = binary
    ? new Blob([result as ArrayBuffer], { type: 'model/gltf-binary' })
    : new Blob([jsonText as string], { type: 'model/gltf+json' });
  triggerDownload(blob, filename);
  return { filename, bytes: blob.size };
}

export type BackgroundMode = 'gradient' | 'light' | 'white' | 'transparent';

export function captureScreenshot(background: BackgroundMode): Promise<string> {
  return new Promise((resolve, reject) => {
    const source = document.querySelector<HTMLCanvasElement>('.viewport-canvas-wrap canvas');
    if (!source) {
      reject(new Error('未找到 3D 视图画布'));
      return;
    }
    const target = document.createElement('canvas');
    target.width = source.width;
    target.height = source.height;
    const ctx = target.getContext('2d');
    if (!ctx) {
      reject(new Error('浏览器不支持 2D 画布'));
      return;
    }
    if (background === 'gradient') {
      const g = ctx.createLinearGradient(0, 0, 0, target.height);
      g.addColorStop(0, '#273442');
      g.addColorStop(1, '#111820');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, target.width, target.height);
    } else if (background === 'light') {
      ctx.fillStyle = '#e1e8ef';
      ctx.fillRect(0, 0, target.width, target.height);
    } else if (background === 'white') {
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(0, 0, target.width, target.height);
    }
    ctx.drawImage(source, 0, 0);
    target.toBlob((blob) => {
      if (!blob) {
        reject(new Error('截图生成失败'));
        return;
      }
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      const filename = `blast-furnace-${background}-${stamp}.png`;
      triggerDownload(blob, filename);
      resolve(filename);
    }, 'image/png');
  });
}

export function downloadDataUrlOrBlob(blob: Blob, filename: string) {
  triggerDownload(blob, filename);
}

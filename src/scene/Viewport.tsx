import { ComponentRef, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls, OrthographicCamera, PerspectiveCamera } from '@react-three/drei';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { OutlinePass } from 'three/addons/postprocessing/OutlinePass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { FurnaceModel } from './FurnaceModel';
import { getPickableObjects, orbitDragState } from './pickRegistry';
import { getSectionWindow } from './section';
import { TREE_NODE_MAP, nodeLeaves } from '@/config/modelTree';
import { setGlobalClippingPlanes, setTransparencyOverride } from '@/materials/pbrMaterials';
import { useFurnaceStore, type CameraPresetId } from '@/store/useFurnaceStore';
import { viewportBridge } from '@/utils/exportScene';

type OrbitControlsRef = ComponentRef<typeof OrbitControls>;

interface CameraPreset {
  target: [number, number, number];
  position: [number, number, number];
}

export const CAMERA_PRESETS: Record<CameraPresetId, CameraPreset> = {
  iso: { target: [-6, 39, 0], position: [140, 76, 158] },
  front: { target: [-7, 42, 0], position: [-7, 44, 160] },
  back: { target: [-7, 42, 0], position: [-7, 44, -160] },
  left: { target: [0, 42, 0], position: [-166, 44, 0] },
  right: { target: [0, 42, 0], position: [166, 44, 0] },
  top: { target: [-5, 35, 0], position: [-5, 180, 0.01] },
  bottom: { target: [-3, 34, 0], position: [-3, -105, 0.01] },
  topgear: { target: [-0.5, 46.5, 0], position: [27, 58, 31] },
  tuyere: { target: [0, 15.7, 0], position: [36, 23, 37] },
  hearth: { target: [0, 11.5, 0], position: [33, 17.5, 35] },
  section: { target: [-2, 27, 0], position: [72, 38, 84] },
};

function isOrthographicCamera(camera: THREE.Camera): camera is THREE.OrthographicCamera {
  return (camera as THREE.OrthographicCamera).isOrthographicCamera === true;
}

function isPerspectiveCamera(camera: THREE.Camera): camera is THREE.PerspectiveCamera {
  return (camera as THREE.PerspectiveCamera).isPerspectiveCamera === true;
}

function StudioEnvironment() {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl);
    const room = new RoomEnvironment();
    const target = pmrem.fromScene(room, 0.04);
    scene.environment = target.texture;
    scene.environmentIntensity = 0.55;
    return () => {
      scene.environment = null;
      target.dispose();
      room.dispose();
      pmrem.dispose();
    };
  }, [gl, scene]);
  return null;
}

/** Applies global clipping planes and marks the affected shared materials for update. */
function SectionClipper() {
  const viewMode = useFurnaceStore((s) => s.viewMode);
  const sectionMode = useFurnaceStore((s) => s.sectionMode);
  const section = useFurnaceStore((s) => s.section);
  useEffect(() => {
    const win = getSectionWindow(viewMode, sectionMode, section);
    setGlobalClippingPlanes(win.clipPlanes, win.clipIntersection);
    return () => setGlobalClippingPlanes([], false);
  }, [viewMode, sectionMode, section]);
  return null;
}

/** Critically damped explosion drive. Slider values are targets; meshes read the damped actual values. */
function ExplosionDriver() {
  useFrame((_, delta) => {
    const s = useFurnaceStore.getState();
    const exploded = s.viewMode === 'exploded';
    const targetR = exploded ? s.explodeTotal * s.explodeRadialCoeff : 0;
    const targetV = exploded ? s.explodeTotal * s.explodeVerticalCoeff : 0;
    const dt = Math.min(delta, 0.05);
    const nextR = THREE.MathUtils.damp(s.explodeRadial, targetR, 7.5, dt);
    const nextV = THREE.MathUtils.damp(s.explodeVertical, targetV, 7.5, dt);
    if (Math.abs(nextR - s.explodeRadial) < 0.0006 && Math.abs(nextV - s.explodeVertical) < 0.0006) {
      if (s.explodeRadial !== targetR || s.explodeVertical !== targetV) {
        useFurnaceStore.setState({ explodeRadial: targetR, explodeVertical: targetV });
      }
      return;
    }
    useFurnaceStore.setState({ explodeRadial: nextR, explodeVertical: nextV });
  });
  return null;
}

/** Exposes the live renderer to automated geometry/performance checks (no production dependency). */
function ViewportBridgeBinder() {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  useEffect(() => {
    viewportBridge.gl = gl;
    viewportBridge.camera = camera;
    (window as unknown as { __viewportBridge?: typeof viewportBridge }).__viewportBridge = viewportBridge;
  }, [gl, scene, camera]);
  return null;
}

/** Drives the five shared-material transparency groups while the transparent mode is active. */
function TransparencyEffect() {
  const viewMode = useFurnaceStore((s) => s.viewMode);
  const transparency = useFurnaceStore((s) => s.transparency);
  useEffect(() => {
    const active = viewMode === 'layers';
    setTransparencyOverride(active, transparency);
    return () => {
      if (active) setTransparencyOverride(false);
    };
  }, [viewMode, transparency]);
  return null;
}

function resolveOutlineTargets(id: string | null, scene: THREE.Scene): THREE.Object3D[] {
  if (!id) return [];
  const isVisibleChain = (obj: THREE.Object3D) => {
    let cur: THREE.Object3D | null = obj;
    while (cur) {
      if (!cur.visible) return false;
      cur = cur.parent;
    }
    return true;
  };
  const out = new Set<THREE.Object3D>();
  const addId = (leafId: string) => {
    if (leafId === 'furnace.cooling') {
      scene.traverse((o) => {
        if ((o as THREE.InstancedMesh).isInstancedMesh && Array.isArray(o.userData?.instanceIds) && o.userData.instanceIds[0]?.startsWith('stave.') && isVisibleChain(o)) {
          out.add(o);
        }
      });
      return;
    }
    if (leafId === 'tuyere.all') {
      scene.traverse((o) => {
        if ((o as THREE.InstancedMesh).isInstancedMesh && Array.isArray(o.userData?.instanceIds) && o.userData.instanceIds[0]?.startsWith('tuyere.') && isVisibleChain(o)) {
          out.add(o);
        }
      });
      return;
    }
    for (const obj of getPickableObjects(leafId)) {
      if (obj.parent && isVisibleChain(obj)) out.add(obj);
    }
  };
  const direct = getPickableObjects(id).filter((o) => o.parent && isVisibleChain(o));
  if (direct.length > 0) {
    direct.forEach((o) => out.add(o));
    return [...out];
  }
  const treeNode = TREE_NODE_MAP[id];
  if (treeNode) {
    for (const leaf of nodeLeaves(treeNode)) addId(leaf);
  } else {
    addId(id);
  }
  return [...out];
}

/** Pickable outline post-process (yellow when selected, steel-blue on hover) on a unified MSAA pipeline. */
function Outline() {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const dpr = useThree((s) => s.viewport.dpr);
  const quality = useFurnaceStore((s) => s.quality);
  const selectedId = useFurnaceStore((s) => s.selectedId);
  const hoveredId = useFurnaceStore((s) => s.hoveredId);

  const pipeline = useMemo(() => {
    const maxSamples = gl.capabilities.maxSamples ?? 0;
    const samples = quality === 'low' ? 0 : Math.min(maxSamples, quality === 'high' ? 4 : 2);
    const pr = Math.min(2, gl.getPixelRatio() || 1);
    const renderTarget = new THREE.WebGLRenderTarget(
      Math.max(1, Math.floor(size.width * pr)),
      Math.max(1, Math.floor(size.height * pr)),
      { type: THREE.HalfFloatType, samples },
    );
    const composer = new EffectComposer(gl, renderTarget);
    const renderPass = new RenderPass(scene, camera);
    const outlinePass = new OutlinePass(new THREE.Vector2(1280, 800), scene, camera);
    const outputPass = new OutputPass();
    outlinePass.edgeStrength = 3.6;
    outlinePass.edgeGlow = 0.4;
    outlinePass.edgeThickness = 1.35;
    outlinePass.pulsePeriod = 0;
    outlinePass.visibleEdgeColor.set('#ffd166');
    outlinePass.hiddenEdgeColor.set('#687b8d');
    composer.addPass(renderPass);
    composer.addPass(outlinePass);
    composer.addPass(outputPass);
    return { composer, renderPass, outlinePass, outputPass };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gl, scene, camera, quality]);

  useEffect(() => {
    pipeline.composer.setPixelRatio(Math.min(2, dpr));
    pipeline.composer.setSize(size.width, size.height);
    pipeline.outlinePass.setSize(size.width, size.height);
  }, [pipeline, size.width, size.height, dpr]);

  useFrame(() => {
    const id = selectedId ?? hoveredId;
    const objects = resolveOutlineTargets(id, scene);
    pipeline.outlinePass.selectedObjects = objects;
    pipeline.outlinePass.enabled = objects.length > 0;
    const targetColor = selectedId ? '#ffd166' : '#a8d8ff';
    pipeline.outlinePass.visibleEdgeColor.set(targetColor);
    // Always render through the same MSAA composer (with OutlinePass disabled when idle)
    // so hover/unhover never switches framebuffers or causes MSAA/alpha jumps.
    pipeline.composer.render();
  }, 1);

  useEffect(() => () => {
    pipeline.composer.renderTarget1.dispose();
    pipeline.composer.renderTarget2.dispose();
    pipeline.composer.dispose();
  }, [pipeline]);

  return null;
}

interface CameraAnimation {
  start: number;
  duration: number;
  fromPos: THREE.Vector3;
  toPos: THREE.Vector3;
  fromTarget: THREE.Vector3;
  toTarget: THREE.Vector3;
  fromZoom: number;
  toZoom: number;
}

function CameraRig({ controlsRef }: { controlsRef: React.RefObject<OrbitControlsRef | null> }) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera | THREE.OrthographicCamera;
  const size = useThree((s) => s.size);
  const cameraRequest = useFurnaceStore((s) => s.cameraRequest);
  const focusRequest = useFurnaceStore((s) => s.focusRequest);
  const orthographic = useFurnaceStore((s) => s.orthographic);
  const selectedVisibility = useFurnaceStore((s) => s.visibility);
  const anim = useRef<CameraAnimation | null>(null);
  const lastView = useRef({ position: new THREE.Vector3(140, 76, 158), target: new THREE.Vector3(-6, 39, 0) });

  const startAnimation = (
    toPos: THREE.Vector3,
    toTarget: THREE.Vector3,
    toZoom: number,
    duration = 620,
  ) => {
    const controls = controlsRef.current;
    if (!controls) return;
    anim.current = {
      start: performance.now(),
      duration,
      fromPos: camera.position.clone(),
      toPos,
      fromTarget: controls.target.clone(),
      toTarget,
      fromZoom: isOrthographicCamera(camera) ? camera.zoom : 1,
      toZoom,
    };
  };

  const orthoZoomFor = (distance: number) => Math.min(size.width / (distance * 1.05), size.height / (distance * 0.66));

  // When the camera instance changes (perspective ↔ orthographic), preserve the view.
  useEffect(() => {
    const controls = controlsRef.current;
    if (!controls) return;
    camera.position.copy(lastView.current.position);
    controls.target.copy(lastView.current.target);
    if (isOrthographicCamera(camera)) {
      camera.zoom = orthoZoomFor(camera.position.distanceTo(controls.target));
      camera.updateProjectionMatrix();
    }
    controls.update();
  }, [camera, controlsRef, orthographic, size.width, size.height]);

  useEffect(() => {
    if (!cameraRequest) return;
    const preset = CAMERA_PRESETS[cameraRequest.preset];
    const target = new THREE.Vector3(...preset.target);
    const pos = new THREE.Vector3(...preset.position);
    const dist = pos.distanceTo(target);
    startAnimation(pos, target, orthographic ? orthoZoomFor(dist) : 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cameraRequest]);

  useEffect(() => {
    if (!focusRequest) return;
    const objects = getPickableObjects(focusRequest.id);
    if (objects.length === 0) return;
    const box = new THREE.Box3();
    let valid = false;
    const temp = new THREE.Box3();
    for (const obj of objects) {
      obj.updateWorldMatrix(true, true);
      temp.setFromObject(obj);
      if (!temp.isEmpty()) {
        box.union(temp);
        valid = true;
      }
    }
    if (!valid) return;
    const center = box.getCenter(new THREE.Vector3());
    const sphere = box.getBoundingSphere(new THREE.Sphere());
    const radius = Math.max(1.1, sphere.radius);
    const controls = controlsRef.current;
    const viewDir = camera.position.clone().sub(controls?.target ?? center).normalize();
    const baseDistance = isPerspectiveCamera(camera)
      ? (radius * 1.32) / Math.tan((camera.fov * Math.PI) / 360)
      : camera.position.distanceTo(controls?.target ?? center);
    const pos = center.clone().add(viewDir.multiplyScalar(Math.max(baseDistance, 4.8)));
    const zoom = isOrthographicCamera(camera) ? Math.min(size.width, size.height) / (radius * 2.5) : 1;
    startAnimation(pos, center, zoom, 560);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusRequest]);

  // Viewport utility buttons dispatch `bf-zoom`; animate the camera so it works
  // consistently in both projection modes and never fights OrbitControls.
  useEffect(() => {
    const onZoom = (event: Event) => {
      const direction = (event as CustomEvent<{ direction?: number }>).detail?.direction ?? 1;
      const controls = controlsRef.current;
      if (!controls) return;
      const target = controls.target.clone();
      anim.current = null;
      if (isOrthographicCamera(camera)) {
        startAnimation(
          camera.position.clone(),
          target,
          camera.zoom * (direction > 0 ? 1.18 : 1 / 1.18),
          180,
        );
      } else {
        const offset = camera.position.clone().sub(target).multiplyScalar(direction > 0 ? 0.8 : 1.25);
        const minDistance = 4.5;
        if (offset.length() < minDistance) offset.setLength(minDistance);
        startAnimation(target.clone().add(offset), target, 1, 180);
      }
    };
    window.addEventListener('bf-zoom', onZoom);
    return () => window.removeEventListener('bf-zoom', onZoom);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camera, controlsRef]);

  useFrame(() => {
    const controls = controlsRef.current;
    if (!controls) return;
    const current = anim.current;
    if (current) {
      const t = Math.min(1, (performance.now() - current.start) / current.duration);
      const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      camera.position.lerpVectors(current.fromPos, current.toPos, e);
      controls.target.lerpVectors(current.fromTarget, current.toTarget, e);
      if (isOrthographicCamera(camera)) {
        camera.zoom = current.fromZoom + (current.toZoom - current.fromZoom) * e;
        camera.updateProjectionMatrix();
      }
      if (t >= 1) anim.current = null;
    }
    controls.update();
    lastView.current.position.copy(camera.position);
    lastView.current.target.copy(controls.target);
  });

  void selectedVisibility;
  return null;
}

function SceneContent() {
  const orthographic = useFurnaceStore((s) => s.orthographic);
  const autoRotate = useFurnaceStore((s) => s.autoRotate);
  const selectedId = useFurnaceStore((s) => s.selectedId);
  const hoveredId = useFurnaceStore((s) => s.hoveredId);
  const quality = useFurnaceStore((s) => s.quality);
  const controlsRef = useRef<OrbitControlsRef | null>(null);
  const size = useThree((s) => s.size);
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const { select } = useFurnaceStore.getState();

  useEffect(() => {
    viewportBridge.scene = scene;
    return () => {
      if (viewportBridge.scene === scene) viewportBridge.scene = null;
    };
  }, [scene]);

  useEffect(() => {
    gl.localClippingEnabled = true;
    gl.toneMapping = THREE.ACESFilmicToneMapping;
    gl.toneMappingExposure = 1.0;
    gl.shadowMap.enabled = true;
    gl.shadowMap.type = THREE.PCFShadowMap;
    // The model is static between view/explosion/visibility changes. Re-rendering
    // the 2K directional shadow map every frame is wasteful, so invalidate it only
    // when store state actually changes.
    gl.shadowMap.autoUpdate = false;
    gl.shadowMap.needsUpdate = true;
    const unsubscribeShadow = useFurnaceStore.subscribe((next, prev) => {
      if (
        next.viewMode !== prev.viewMode ||
        next.sectionMode !== prev.sectionMode ||
        next.section !== prev.section ||
        next.explodeRadial !== prev.explodeRadial ||
        next.explodeVertical !== prev.explodeVertical ||
        next.visibility !== prev.visibility ||
        next.layerVisible !== prev.layerVisible ||
        next.beltGalleryVisible !== prev.beltGalleryVisible ||
        next.smeltingActive !== prev.smeltingActive ||
        next.quality !== prev.quality
      ) {
        gl.shadowMap.needsUpdate = true;
      }
    });
    gl.domElement.style.touchAction = 'none';
    const onPointerMissed = () => select(null);
    gl.domElement.addEventListener('pointermissed', onPointerMissed);
    return () => {
      orbitDragState.dragging = false;
      unsubscribeShadow();
      gl.domElement.removeEventListener('pointermissed', onPointerMissed);
      gl.shadowMap.autoUpdate = true;
    };
  }, [gl, select]);

  useEffect(() => {
    gl.shadowMap.enabled = quality !== 'low';
    gl.shadowMap.needsUpdate = true;
  }, [gl, quality]);

  useEffect(() => {
    const el = gl.domElement;
    el.style.cursor = hoveredId ? 'pointer' : 'grab';
    return () => {
      el.style.cursor = '';
    };
  }, [gl, hoveredId]);

  const orthoZoom = Math.min(size.width / 172, size.height / 144);

  return (
    <>
      {orthographic ? (
        <OrthographicCamera makeDefault position={[140, 76, 158]} zoom={orthoZoom} near={-500} far={900} />
      ) : (
        <PerspectiveCamera makeDefault fov={36} position={[140, 76, 158]} near={1.0} far={600} />
      )}
      <OrbitControls
        ref={controlsRef}
        makeDefault
        target={[-6, 39, 0]}
        enableDamping
        dampingFactor={0.075}
        rotateSpeed={0.72}
        zoomSpeed={0.9}
        panSpeed={0.85}
        minDistance={4.5}
        maxDistance={300}
        maxPolarAngle={Math.PI * 0.93}
        autoRotate={autoRotate}
        autoRotateSpeed={0.55}
        onStart={() => {
          orbitDragState.dragging = true;
          // User input cancels any running preset tween.
          if (useFurnaceStore.getState().autoRotate) useFurnaceStore.setState({ autoRotate: false });
        }}
        onEnd={() => {
          orbitDragState.dragging = false;
        }}
      />
      <CameraRig controlsRef={controlsRef} />
      <ViewportBridgeBinder />
      <SectionClipper />
      <ExplosionDriver />
      <TransparencyEffect />
      <StudioEnvironment />

      <hemisphereLight args={['#c8dbef', '#2b343a', 0.7]} />
      <ambientLight intensity={0.2} color="#b8cce0" />
      <directionalLight
        position={[62, 92, 48]}
        intensity={2.05}
        color="#fff1dd"
        castShadow={quality !== 'low'}
        shadow-mapSize-width={quality === 'high' ? 2048 : 1024}
        shadow-mapSize-height={quality === 'high' ? 2048 : 1024}
        shadow-camera-near={1}
        shadow-camera-far={260}
        shadow-camera-left={-92}
        shadow-camera-right={92}
        shadow-camera-top={110}
        shadow-camera-bottom={-45}
        shadow-bias={-0.00035}
        shadow-normalBias={0.035}
      />
      <directionalLight position={[-70, 46, 28]} intensity={0.62} color="#8ab6ff" />
      <directionalLight position={[-24, 72, -72]} intensity={0.85} color="#ffd6ad" />
      <directionalLight position={[18, 24, 68]} intensity={0.26} color="#b0c9db" />

      <FurnaceModel key={quality} />

      {/* Ground plane is deliberately outside the clipping plane set. */}
      <mesh name="__stage_ground" rotation={[-Math.PI / 2, 0, 0]} position={[-6, -0.26, 0]} receiveShadow>
        <circleGeometry args={[150, 96]} />
        <meshStandardMaterial color="#17212a" roughness={1} metalness={0} envMapIntensity={0.08} />
      </mesh>
      <gridHelper name="__stage_grid" args={[260, 52, '#2a3c4d', '#1d2a36']} position={[-6, -0.23, 0]} />

      <Outline />
      {selectedId ? null : null}
    </>
  );
}

export function Viewport() {
  const [webglError, setWebglError] = useState<string | null>(null);
  const quality = useFurnaceStore((s) => s.quality);
  const dpr: [number, number] = quality === 'high' ? [1.2, 2] : quality === 'medium' ? [1.2, 1.4] : [0.7, 1];
  return (
    <div className="viewport-canvas-wrap">
      {webglError ? (
        <div className="webgl-fallback">
          <strong>WebGL 初始化失败</strong>
          <p>{webglError}</p>
        </div>
      ) : (
        <Canvas
          shadows="percentage"
          dpr={dpr}
          gl={{ antialias: quality !== 'low', alpha: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' }}
          onCreated={({ gl }) => {
            gl.localClippingEnabled = true;
            gl.setClearColor(0x000000, 0);
          }}
          onError={(err) => setWebglError(err instanceof Error ? err.message : String(err))}
        >
          <SceneContent />
        </Canvas>
      )}
    </div>
  );
}

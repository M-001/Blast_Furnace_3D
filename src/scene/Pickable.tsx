import { useEffect, useMemo, useRef } from 'react';
import type { ThreeEvent } from '@react-three/fiber';
import type { Group, Object3D } from 'three';
import { useFurnaceStore, isPickableAllowedInView, isPickableVisible } from '@/store/useFurnaceStore';
import { orbitDragState, registerFocusAlias, registerPickable, unregisterFocusAlias, unregisterPickable } from './pickRegistry';

interface PickableProps {
  id: string;
  /** Extra visibility gate for ids that are finer than the model tree (e.g. cast.main.north). */
  hidden?: boolean;
  position?: [number, number, number];
  rotation?: [number, number, number];
  scale?: [number, number, number] | number;
  children: React.ReactNode;
}

/**
 * A pickable part group. Hover and selection are resolved through the store so
 * the view modes, layer filters, and tree isolation stay consistent across systems.
 */
export function Pickable({ id, hidden = false, position, rotation, scale, children }: PickableProps) {
  const ref = useRef<Group>(null!);
  const viewMode = useFurnaceStore((s) => s.viewMode);
  const visibility = useFurnaceStore((s) => s.visibility);
  const layerVisible = useFurnaceStore((s) => s.layerVisible);
  const select = useFurnaceStore((s) => s.select);
  const hover = useFurnaceStore((s) => s.hover);
  const requestFocus = useFurnaceStore((s) => s.requestFocus);

  const allowed = isPickableAllowedInView(viewMode, id);
  const storeVisible = isPickableVisible(visibility, layerVisible, id);
  const block = hidden || !allowed || !storeVisible;

  useEffect(() => {
    const group = ref.current;
    if (!group) return;
    registerPickable(id, group);
    return () => unregisterPickable(id, group);
  }, [id]);

  const handlers = useMemo(
    () => ({
      onPointerDown(event: ThreeEvent<PointerEvent>) {
        if (block) return;
        event.stopPropagation();
        select(id);
      },
      onDoubleClick(event: ThreeEvent<MouseEvent>) {
        if (block) return;
        event.stopPropagation();
        select(id);
        requestFocus(id);
      },
      onPointerOver(event: ThreeEvent<PointerEvent>) {
        if (block || orbitDragState.dragging) return;
        event.stopPropagation();
        hover(id);
      },
      onPointerOut(event: ThreeEvent<PointerEvent>) {
        if (orbitDragState.dragging) return;
        event.stopPropagation();
        if (useFurnaceStore.getState().hoveredId === id) hover(null);
      },
    }),
    [block, hover, id, requestFocus, select],
  );

  return (
    <group ref={ref} name={id} position={position} rotation={rotation} scale={scale} visible={!block} {...handlers}>
      {children}
    </group>
  );
}

/** Register a group as a camera framing alias without making it clickable. */
export function useFocusAlias(id: string, ref: React.RefObject<Group | null>) {
  useEffect(() => {
    const group = ref.current;
    if (!group) return;
    registerFocusAlias(id, group as Object3D);
    return () => unregisterFocusAlias(id, group as Object3D);
  }, [id, ref]);
}

import type * as THREE from 'three';

export interface PickableEntry {
  id: string;
  objects: Set<THREE.Object3D>;
  type: 'part' | 'alias';
}

const registry = new Map<string, PickableEntry>();
const reverse = new Map<THREE.Object3D, string>();

/** Shared lightweight flag so OrbitControls drag suppresses pointer-hover churn without React re-renders. */
export const orbitDragState = { dragging: false };

function ensure(id: string, type: 'part' | 'alias'): PickableEntry {
  let entry = registry.get(id);
  if (!entry) {
    entry = { id, objects: new Set(), type };
    registry.set(id, entry);
  }
  return entry;
}

export function registerPickable(id: string, object: THREE.Object3D, type: 'part' | 'alias' = 'part'): void {
  ensure(id, type).objects.add(object);
  reverse.set(object, id);
}

export function unregisterPickable(id: string, object: THREE.Object3D): void {
  registry.get(id)?.objects.delete(object);
  reverse.delete(object);
}

/** A non-interactive group used only for framing an aggregate tree row. */
export function registerFocusAlias(id: string, object: THREE.Object3D): void {
  ensure(id, 'alias').objects.add(object);
}

export function unregisterFocusAlias(id: string, object: THREE.Object3D): void {
  registry.get(id)?.objects.delete(object);
}

export function getPickableObjects(id: string | null | undefined): THREE.Object3D[] {
  if (!id) return [];
  return [...(registry.get(id)?.objects ?? [])];
}

export function getPickableEntry(id: string): PickableEntry | undefined {
  return registry.get(id);
}

export function getPickIdOfObject(object: THREE.Object3D): string | undefined {
  return reverse.get(object);
}

export function getPickableIds(): string[] {
  return [...registry.keys()];
}

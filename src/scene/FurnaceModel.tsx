import { FurnaceBody } from './components/FurnaceBody';
import { Foundation } from './components/Foundation';
import { TopCharging } from './components/TopCharging';
import { BeltConveyor } from './components/BeltConveyor';
import { GasSystem } from './components/GasSystem';
import { HotBlast } from './components/HotBlast';
import { CoolingWater } from './components/CoolingWater';
import { Casthouse } from './components/Casthouse';
import { SteelStructure } from './components/SteelStructure';
import { useFurnaceStore } from '../store/useFurnaceStore';

/** One physical scene graph. Every part is registered once and driven by store metadata. */
export function FurnaceModel() {
  const viewMode = useFurnaceStore((s) => s.viewMode);
  const explodeRadial = useFurnaceStore((s) => s.explodeRadial);
  const explodeVertical = useFurnaceStore((s) => s.explodeVertical);
  const exploded = viewMode === 'exploded';
  const er = exploded ? explodeRadial : 0;
  const ev = exploded ? explodeVertical : 0;
  return (
    <group name="BlastFurnace">
      <FurnaceBody />
      {/* System-level explosion: top equipment lifts, charging conveyor retreats,
          water/casthouse/steel structures open radially. Gas and hot-blast systems
          already articulate their own ports and tuyeres internally. */}
      {/* V2.1 explosion gradient: keep the top-charging equipment below the crane
          underside (63.07 + ev*4 < 63 + ev*8.8) instead of lifting it into the crane. */}
      <group position={[0, ev * 4, 0]}>
        <TopCharging />
      </group>
      <group position={[-er * 9, ev * 3, er * 6]}>
        <BeltConveyor />
      </group>
      <GasSystem />
      <HotBlast />
      <group scale={[1 + er * 0.11, 1 + ev * 0.04, 1 + er * 0.11]} position={[0, ev * 2.5, 0]}>
        <CoolingWater />
      </group>
      <group scale={[1 + er * 0.07, 1, 1 + er * 0.07]}>
        <Casthouse />
      </group>
      <group scale={[1 + er * 0.075, 1 + ev * 0.035, 1 + er * 0.075]} position={[0, ev * 3.2, 0]}>
        <SteelStructure />
      </group>
      <Foundation />
    </group>
  );
}

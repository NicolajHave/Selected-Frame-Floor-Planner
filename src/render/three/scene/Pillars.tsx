'use client';

import type { Pillar } from '@/model/objects';
import { useShallow } from 'zustand/react/shallow';
import { selectedMembers, usePlannerStore } from '@/store/plannerStore';
import { MM } from '../units';
import { useFloorDrag } from './useFloorDrag';
import { SelectionBox } from './SelectionBox';
import { useSceneMode } from './mode';

/** `wallColor`: what the room's walls are painted; interior walls are painted the same. */
export function Pillars({ pillars, wallColor }: { pillars: Pillar[]; wallColor: string }) {
  const selected = usePlannerStore(
    useShallow((s) => selectedMembers(s).filter((m) => m.kind === 'pillar').map((m) => m.id)),
  );
  return (
    <group>
      {pillars.map((p) => (
        <PillarMesh key={p.id} pillar={p} selected={selected.includes(p.id)} wallColor={wallColor} />
      ))}
    </group>
  );
}

function PillarMesh({ pillar: p, selected, wallColor }: { pillar: Pillar; selected: boolean; wallColor: string }) {
  const updatePillar = usePlannerStore((s) => s.updatePillar);
  const handlers = useFloorDrag('pillar', p.id, p.position, (pos) =>
    updatePillar(p.id, { position: pos }),
  );
  const interactive = useSceneMode() === 'interactive';
  const w = p.size.width * MM;
  const d = p.size.depth * MM;
  const h = p.size.height * MM;
  const round = p.shape === 'round' && p.kind !== 'wall';

  return (
    <group
      position={[p.position.x * MM, 0, p.position.y * MM]}
      rotation={[0, -p.rotation, 0]}
      userData={{ stageId: p.id }}
      {...(interactive ? handlers : {})}
    >
      {/* A round pillar: a cylinder of its diameter (flattened into an oval if its depth differs). */}
      <mesh position={[0, h / 2, 0]} scale={round ? [1, 1, d / w] : [1, 1, 1]} castShadow receiveShadow>
        {round ? <cylinderGeometry args={[w / 2, w / 2, h, 48]} /> : <boxGeometry args={[w, h, d]} />}
        <meshStandardMaterial color={p.kind === 'wall' ? wallColor : '#C8C3B8'} roughness={p.kind === 'wall' ? 0.9 : 0.85} metalness={0} />
      </mesh>
      {selected && interactive && <SelectionBox w={w} h={h} d={d} />}
    </group>
  );
}

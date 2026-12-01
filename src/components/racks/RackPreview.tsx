'use client';

import { Suspense, useEffect, useMemo, useState } from 'react';
import * as THREE from 'three';
import { Canvas, useThree, type ThreeEvent } from '@react-three/fiber';
import type { Accessory, InventoryItem } from '@/model/objects';
import { mm, rad } from '@/model/units';
import { rackSize, rackSlots, type RackSlot } from '@/lib/racks';
import { InventoryMeshes } from '@/render/three/scene/InventoryMeshes';
import { Lights } from '@/render/three/scene/Lights';
import { SceneModeContext } from '@/render/three/scene/mode';
import { MM } from '@/render/three/units';

interface Props {
  modules: string[];
  /** Per unit: built the other way round. */
  mirrored?: boolean[];
  /** What hangs on or lies in the units, each with the index of its unit. */
  accessories?: Accessory[];
  /** The unit being worked on, if any. */
  selected?: number | null;
  /** With this, the drawing can be clicked: a unit to pick it, anything else to let go. */
  onSelect?: (index: number | null) => void;
}

/** The rack in 3D, seen from the front and a little to the side. Its units can be picked by clicking them. */
export function RackPreview({ modules, mirrored, accessories, selected = null, onSelect }: Props) {
  const size = rackSize(modules);
  const item: InventoryItem = {
    id: 'rack-preview',
    type: 'inventory',
    name: 'Preview',
    modules,
    ...(mirrored ? { mirrored } : {}),
    ...(accessories?.length ? { accessories } : {}),
    position: { x: mm(0), y: mm(0) },
    size,
    rotation: rad(0),
  };
  const letGo = onSelect
    ? (e: ThreeEvent<MouseEvent>) => {
        e.stopPropagation();
        onSelect(null);
      }
    : undefined;
  return (
    <Canvas shadows dpr={[1, 2]} camera={{ fov: 30, near: 0.05, far: 100, position: [0, 1.4, 6] }} onPointerMissed={() => onSelect?.(null)}>
      <color attach="background" args={['#ECEAE4']} />
      <SceneModeContext.Provider value="render">
        <Lights />
        <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow onClick={letGo}>
          <planeGeometry args={[40, 40]} />
          <meshStandardMaterial color="#DDD8CE" roughness={0.95} />
        </mesh>
        {/* The wall behind the rack */}
        <mesh position={[0, 1.5, (-size.depth / 2) * MM - 0.06]} receiveShadow onClick={letGo}>
          <boxGeometry args={[Math.max(3, size.width * MM + 1.2), 3, 0.12]} />
          <meshStandardMaterial color="#F1EEE7" roughness={0.9} />
        </mesh>
        <Suspense fallback={null}>
          <InventoryMeshes items={modules.length ? [item] : []} />
        </Suspense>
        {onSelect &&
          rackSlots(modules, mirrored).map((slot, i) => (
            <UnitTarget key={i} slot={slot} index={i} selected={selected === i} onPick={() => onSelect(i)} />
          ))}
        <Frame width={size.width * MM} height={Math.max(size.height * MM, 2.3)} />
      </SceneModeContext.Provider>
    </Canvas>
  );
}

const PAD = 0.03;

/**
 * What is clicked to pick a unit: a box the size of the unit, there but not
 * drawn. The unit under the pointer gets a faint outline, the picked one a
 * firm one.
 */
function UnitTarget({ slot, index, selected, onPick }: { slot: RackSlot; index: number; selected: boolean; onPick: () => void }) {
  const gl = useThree((s) => s.gl);
  const [over, setOver] = useState(false);
  const w = slot.asset.size.width * MM;
  const h = slot.asset.size.height * MM;
  const d = slot.asset.size.depth * MM;
  const edges = useMemo(() => new THREE.EdgesGeometry(new THREE.BoxGeometry(w + PAD * 2, h + PAD * 2, d + PAD * 2)), [w, h, d]);
  useEffect(() => () => edges.dispose(), [edges]);
  useEffect(
    () => () => {
      gl.domElement.style.cursor = '';
    },
    [gl],
  );
  return (
    <group position={[slot.x * MM, h / 2, slot.y * MM]} userData={{ rackUnit: index }}>
      <mesh
        onClick={(e) => {
          e.stopPropagation();
          onPick();
        }}
        onPointerOver={(e) => {
          e.stopPropagation();
          setOver(true);
          gl.domElement.style.cursor = 'pointer';
        }}
        onPointerOut={() => {
          setOver(false);
          gl.domElement.style.cursor = '';
        }}
      >
        <boxGeometry args={[w, h, d]} />
        <meshBasicMaterial colorWrite={false} depthWrite={false} />
      </mesh>
      {(selected || over) && (
        <lineSegments geometry={edges} renderOrder={10}>
          <lineBasicMaterial color="#16181A" depthTest={false} transparent opacity={selected ? 0.9 : 0.3} />
        </lineSegments>
      )}
    </group>
  );
}

/** Keeps the whole rack in view as units are added or removed. */
function Frame({ width, height }: { width: number; height: number }) {
  const camera = useThree((s) => s.camera);
  const aspect = useThree((s) => s.size.width / Math.max(1, s.size.height));
  useEffect(() => {
    const fov = (30 * Math.PI) / 180;
    const fitH = (height * 1.25) / 2 / Math.tan(fov / 2);
    const fitW = (Math.max(width, 1.5) * 1.15) / 2 / (Math.tan(fov / 2) * aspect);
    const dist = Math.max(fitH, fitW);
    camera.position.set(dist * 0.28, height * 0.62, dist);
    camera.lookAt(0, height * 0.45, 0);
  }, [camera, width, height, aspect]);
  return null;
}

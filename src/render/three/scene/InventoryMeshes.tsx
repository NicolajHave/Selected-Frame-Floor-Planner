'use client';

import { Suspense, useMemo } from 'react';
import * as THREE from 'three';
import { useLoader } from '@react-three/fiber';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { hasSurroundings, withoutSurroundings } from './surroundings';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import type { FloorZone, InventoryItem, RoomPolygon } from '@/model/objects';
import { floorHeightAt } from '@/lib/zones';
import { findAsset } from '@/lib/assetCatalog';
import { useShallow } from 'zustand/react/shallow';
import { selectedMembers, usePlannerStore } from '@/store/plannerStore';
import { MM } from '../units';
import { useFloorDrag } from './useFloorDrag';
import { SelectionBox } from './SelectionBox';
import { useSceneMode } from './mode';
import { SIDED, rackSlots } from '@/lib/racks';
import { placeAccessories } from '@/lib/accessories';

/** `zones`, `room`: a fixture on a raised or lowered floor zone stands at that floor's height. */
export function InventoryMeshes({ items, zones, room }: { items: InventoryItem[]; zones?: FloorZone[]; room?: RoomPolygon | null }) {
  // Everything selected shows its box: one fixture, several, or a group.
  const selected = usePlannerStore(
    useShallow((s) => selectedMembers(s).filter((m) => m.kind === 'inventory').map((m) => m.id)),
  );
  return (
    <group>
      {items.map((item) => (
        <InventoryMesh key={item.id} item={item} selected={selected.includes(item.id)} lift={floorHeightAt(zones, room, item.position)} />
      ))}
    </group>
  );
}

function InventoryMesh({ item, selected, lift }: { item: InventoryItem; selected: boolean; lift: number }) {
  const asset = findAsset(item.assetRef);
  const moveInventory = usePlannerStore((s) => s.moveInventory);
  const handlers = useFloorDrag('inventory', item.id, item.position, (p, free) =>
    moveInventory(item.id, p, { wallSnap: !free, objectSnap: !free }),
  );
  const interactive = useSceneMode() === 'interactive';

  const elevation = ((asset?.mountHeight ?? 0) + lift) * MM;
  const position: [number, number, number] = [item.position.x * MM, elevation, item.position.y * MM];
  const rotation: [number, number, number] = [0, -item.rotation, 0];

  return (
    <group position={position} rotation={rotation} userData={{ stageId: item.id }} {...(interactive ? handlers : {})}>
      {item.modules?.length ? (
        <RackModels modules={item.modules} mirrored={item.mirrored} interactive={interactive} />
      ) : asset?.glbUrl ? (
        // A sided unit built the other way round is its model, left for right.
        <group scale={[item.mirrored?.[0] && SIDED[asset.id] ? -1 : 1, 1, 1]}>
          {interactive ? (
            <Suspense fallback={<PlaceholderBox item={item} />}>
              <GlbModel url={asset.glbUrl} />
            </Suspense>
          ) : (
            // Stills wait (in the scene's Suspense) for every model to load.
            <GlbModel url={asset.glbUrl} />
          )}
        </group>
      ) : (
        <PlaceholderBox item={item} />
      )}
      <AccessoryModels item={item} interactive={interactive} />
      {selected && interactive && (
        <SelectionBox w={item.size.width * MM} h={item.size.height * MM} d={item.size.depth * MM} />
      )}
    </group>
  );
}

/** The units of a wall rack side by side, their backs lined up. */
function RackModels({ modules, mirrored, interactive }: { modules: string[]; mirrored?: boolean[]; interactive: boolean }) {
  return (
    <>
      {rackSlots(modules, mirrored).map((slot, i) => {
        const a = slot.asset;
        const pos: [number, number, number] = [slot.x * MM, 0, slot.y * MM];
        const box = (
          <mesh position={[pos[0], (a.size.height * MM) / 2, pos[2]]} castShadow receiveShadow>
            <boxGeometry args={[a.size.width * MM, a.size.height * MM, a.size.depth * MM]} />
            <meshStandardMaterial color="#AEB59F" roughness={0.8} metalness={0} />
          </mesh>
        );
        if (!a.glbUrl) return <group key={i}>{box}</group>;
        return (
          <group key={i} position={pos} scale={[slot.mirrored ? -1 : 1, 1, 1]}>
            {interactive ? (
              <Suspense fallback={<group position={[-pos[0], 0, -pos[2]]}>{box}</group>}>
                <GlbModel url={a.glbUrl} />
              </Suspense>
            ) : (
              <GlbModel url={a.glbUrl} />
            )}
          </group>
        );
      })}
    </>
  );
}

/** Signs and trays on the fixture, where their rules put them. */
function AccessoryModels({ item, interactive }: { item: InventoryItem; interactive: boolean }) {
  const placed = placeAccessories(item);
  if (!placed.length) return null;
  return (
    <>
      {placed.map((p) => (
        // Plan +y is scene +z, so a turn on the plan is the opposite turn about scene y.
        <group key={p.accessory.id} position={[p.x * MM, p.z * MM, p.y * MM]} rotation={[0, -p.rot, 0]}>
          {interactive ? (
            <Suspense fallback={null}>
              <GlbModel url={p.asset.glbUrl} />
            </Suspense>
          ) : (
            <GlbModel url={p.asset.glbUrl} />
          )}
        </group>
      ))}
    </>
  );
}

/** The models are meshopt-packed (scripts/compress-models.mjs); the loader unpacks them. */
const withMeshopt = (loader: GLTFLoader) => {
  loader.setMeshoptDecoder(MeshoptDecoder);
};

/** Generated catalog model. Fiber caches the load per URL; clone per instance. */
function GlbModel({ url }: { url: string }) {
  const gltf = useLoader(GLTFLoader, url, withMeshopt);
  const scene = useMemo(() => {
    if (!hasSurroundings()) withoutSurroundings(gltf.scene);
    const clone = gltf.scene.clone(true);
    clone.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
    return clone;
  }, [gltf]);
  return <primitive object={scene} />;
}

/** Box in the item's stored dimensions — used while loading and for
 *  items without a catalog model (e.g. the generic placeholder). */
function PlaceholderBox({ item }: { item: InventoryItem }) {
  const w = item.size.width * MM;
  const d = item.size.depth * MM;
  const h = item.size.height * MM;
  const round = item.shape === 'round';
  return (
    <mesh position={[0, h / 2, 0]} scale={round ? [1, 1, d / w] : [1, 1, 1]} castShadow receiveShadow>
      {round ? <cylinderGeometry args={[w / 2, w / 2, h, 48]} /> : <boxGeometry args={[w, h, d]} />}
      <meshStandardMaterial color="#AEB59F" roughness={0.8} metalness={0} />
    </mesh>
  );
}

'use client';

import { useMemo } from 'react';
import * as THREE from 'three';
import type { FloorZone, RoomPolygon } from '@/model/objects';
import type { Point } from '@/model/geometry';
import { DEFAULT_FLOOR_COLOR } from '@/lib/finishes';
import { zoneFloor, zoneInRoom, zoneLevel, zoneOutline, zoneSteps, zoneTiers } from '@/lib/zones';
import { MM } from '../units';
import { floorTexture } from './floorTexture';
import { useStage } from './stage';

/** What a walkway is marked in on the floor. */
const WALKWAY = '#9A7B3F';
/** How far (mm) a zone that is level with the floor lies over it, so the two do not flicker; each later zone a little more. */
const LIFT = 1.5;

/**
 * A flat piece of floor: `outline` on the plan, its top `top` mm above the
 * shop's floor, `thick` mm thick. Laid out like the room's own slab, so a
 * floor's pattern runs on across it at its true size.
 */
function slab(outline: Point[], top: number, thick: number): THREE.ExtrudeGeometry | null {
  if (outline.length < 3) return null;
  const shape = new THREE.Shape(outline.map((p) => new THREE.Vector2(p.x * MM, p.y * MM)));
  const geo = new THREE.ExtrudeGeometry(shape, { depth: Math.max(thick, 0.5) * MM, bevelEnabled: false });
  // As in Floor: the shape's (x, y) becomes the scene's (x, z), the extrusion goes down from the top face.
  geo.rotateX(Math.PI / 2);
  geo.translate(0, top * MM, 0);
  return geo;
}

interface Built {
  key: string;
  geometry: THREE.ExtrudeGeometry;
  /** 'slab': floor on top, plain sides. 'pit': only its sides, seen from inside. 'tint': a walkway's marking. */
  kind: 'slab' | 'pit' | 'tint';
}

/**
 * The floor zones in 3D. A raised zone is a slab per step; a lowered one is
 * a pit with its floor and its steps in it (the room's floor is open over
 * it, see Floor). A zone level with the floor that has a floor of its own
 * lies on the shop's as a thin sheet, and a walkway is marked on whatever
 * floor it has. Only what is in the shop is built.
 */
export function ZoneMeshes({ zones, room }: { zones: FloorZone[]; room: RoomPolygon | null }) {
  return (
    <group>
      {zones.map((z, i) => (
        <ZoneMesh key={z.id} zone={z} room={room} order={i} />
      ))}
    </group>
  );
}

function ZoneMesh({ zone: z, room, order }: { zone: FloorZone; room: RoomPolygon | null; order: number }) {
  const stage = useStage();
  const drawing = !!stage?.frontLight;
  const floor = zoneFloor(z, room);

  const built = useMemo<Built[]>(() => {
    const out: Built[] = [];
    const add = (key: string, kind: Built['kind'], geometry: THREE.ExtrudeGeometry | null) => {
      if (geometry) out.push({ key, kind, geometry });
    };
    const steps = zoneSteps(z);
    const level = zoneLevel(z);
    const whole = zoneInRoom(zoneOutline(z), room);
    if (steps > 0) {
      zoneTiers(z, room).forEach((t, k) => add(`tier${k}`, 'slab', slab(zoneInRoom(t.outline, room), t.to, t.to - t.from)));
    } else if (steps < 0) {
      // The pit's floor, its sides from there up to the shop's floor, and the steps standing in it.
      add('bottom', 'slab', slab(whole, level, 20));
      add('sides', 'pit', slab(whole, 0, -level));
      zoneTiers(z, room).forEach((t, k) => add(`step${k}`, 'slab', slab(zoneInRoom(t.outline, room), t.to, t.to - t.from)));
    } else if (floor.own) {
      add('sheet', 'slab', slab(whole, LIFT * (order + 1), LIFT));
    }
    if (z.walkway) add('walkway', 'tint', slab(whole, (steps > 0 ? level : steps < 0 ? level : 0) + LIFT * (order + 1) + 1, 0.5));
    return out;
  }, [z, room, order, floor.own]);

  const texture = useMemo(() => (drawing ? null : floorTexture(floor)), [drawing, floor.type.kind, floor.color, floor.turn]); // eslint-disable-line react-hooks/exhaustive-deps
  const side = useMemo(() => new THREE.Color(drawing ? DEFAULT_FLOOR_COLOR : floor.color).multiplyScalar(0.8), [drawing, floor.color]);

  return (
    <group userData={{ zone: z.id }}>
      {built.map((b) =>
        b.kind === 'tint' ? (
          // A drawing (an elevation) has no markings on its floor.
          drawing ? null : (
            <mesh key={b.key} geometry={b.geometry} renderOrder={1}>
              <meshBasicMaterial attach="material-0" color={WALKWAY} transparent opacity={0.22} depthWrite={false} side={THREE.DoubleSide} />
              <meshBasicMaterial attach="material-1" visible={false} />
            </mesh>
          )
        ) : b.kind === 'pit' ? (
          <mesh key={b.key} geometry={b.geometry} receiveShadow>
            {/* Open at the top and at the bottom: only the pit's sides, seen from inside it. */}
            <meshStandardMaterial attach="material-0" visible={false} />
            <meshStandardMaterial attach="material-1" color={side} roughness={0.9} metalness={0} side={THREE.DoubleSide} />
          </mesh>
        ) : (
          <mesh key={b.key} geometry={b.geometry} castShadow receiveShadow>
            <meshStandardMaterial
              key={texture ? 'painted' : 'plain'}
              attach="material-0"
              color={drawing ? DEFAULT_FLOOR_COLOR : texture ? '#FFFFFF' : floor.color}
              map={texture}
              roughness={drawing ? 0.95 : floor.type.roughness}
              metalness={0}
              side={THREE.DoubleSide}
            />
            <meshStandardMaterial attach="material-1" color={side} roughness={0.9} metalness={0} side={THREE.DoubleSide} />
          </mesh>
        ),
      )}
    </group>
  );
}

'use client';

import { useMemo } from 'react';
import * as THREE from 'three';
import type { FloorZone, RoomPolygon } from '@/model/objects';
import type { Point } from '@/model/geometry';
import { cutOutConvex } from '@/geometry/clip';
import { shellRoom } from '@/geometry/curve';
import { zoneOutline, zoneSteps } from '@/lib/zones';
import { DEFAULT_FLOOR_COLOR, roomFloor } from '@/lib/finishes';
import { MM } from '../units';
import { floorTexture } from './floorTexture';
import { useStage } from './stage';

/**
 * Room slab: the polygon extruded 20 mm down so it reads as a floor, in the
 * floor chosen for the room (lib/finishes). An elevation for the PDF is a
 * drawing, and keeps the plain neutral floor.
 *
 * Where a floor zone lies lower than the floor, the slab is open: it is
 * laid as the pieces round the zone, a hair over each other so no line
 * shows between them.
 */
export function Floor({ room, zones }: { room: RoomPolygon; zones?: FloorZone[] }) {
  const stage = useStage();
  // The floor's outline, with the curves of its walls: the same list for as long as the room is the same.
  // The floor of the room as it is built: an offset wall stands on it.
  const outline = shellRoom(room).corners;
  const geometry = useMemo(() => {
    if (outline.length < 3) return null;
    let pieces: Point[][] = [outline.map((c) => c.point)];
    for (const z of zones ?? []) {
      if (zoneSteps(z) >= 0) continue;
      const pit = zoneOutline(z);
      pieces = pieces.flatMap((piece) => cutOutConvex(piece, pit, 1));
    }
    if (!pieces.length) return null;
    const shapes = pieces.map((piece) => new THREE.Shape(piece.map((p) => new THREE.Vector2(p.x * MM, p.y * MM))));
    const geo = new THREE.ExtrudeGeometry(shapes, { depth: 0.02, bevelEnabled: false });
    // Shape lies in XY; rotateX(+90°) maps shape (x, y) -> scene (x, z)
    // and the +Z extrusion ends up below the floor plane, so the slab
    // spans y ∈ [-20 mm, 0] with its top face exactly at y = 0.
    geo.rotateX(Math.PI / 2);
    return geo;
  }, [outline, zones]);

  const drawing = !!stage?.frontLight;
  const floor = roomFloor(room);
  const texture = useMemo(() => (drawing ? null : floorTexture(floor)), [drawing, floor.type.kind, floor.color, floor.turn]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!geometry) return null;

  return (
    <mesh geometry={geometry} receiveShadow>
      {/* Keyed: a material with a map is another program than one without. */}
      <meshStandardMaterial
        key={texture ? 'painted' : 'plain'}
        color={drawing ? DEFAULT_FLOOR_COLOR : texture ? '#FFFFFF' : floor.color}
        map={texture}
        roughness={drawing ? 0.95 : floor.type.roughness}
        metalness={0}
        side={THREE.DoubleSide}
      />
    </mesh>
  );
}

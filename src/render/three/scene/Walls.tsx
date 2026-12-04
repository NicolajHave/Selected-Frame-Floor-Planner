'use client';

import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { useStage } from './stage';
import type { RoomPolygon } from '@/model/objects';
import { openingSpan, wallFrame } from '@/geometry/openings';
import { wallHeightOf, wallStyle } from '@/geometry/wallStyle';
import { liningEnds, shellRoom, wallLining, wallOf } from '@/geometry/curve';
import { DEFAULT_WALL_COLOR, wallColorOf } from '@/lib/finishes';
import { MM } from '../units';

/** One box: `from`/`to` along the wall (mm from its start), `y0`/`y1` above the floor (mm). */
interface Piece {
  wall: number;
  key: string;
  cx: number;
  cz: number;
  rotY: number;
  length: number;
  y0: number;
  y1: number;
  /** A window pane. */
  glass?: boolean;
  /** A piece of an offset wall: not a box but what stands on these four points of the floor (its ends are cut to the walls beside it). */
  solid?: THREE.BufferGeometry;
}

/** What stands on the four-sided patch `quad` of the floor (scene metres: x, z) from `y0` up to `y1`. */
function prism(quad: [number, number][], y0: number, y1: number): THREE.BufferGeometry {
  const at = (k: number, y: number): [number, number, number] => [quad[k]![0], y, quad[k]![1]];
  const tris: [number, number, number][] = [];
  const face = (a: [number, number, number], b: [number, number, number], c: [number, number, number], d: [number, number, number]) => tris.push(a, b, c, a, c, d);
  face(at(0, y0), at(1, y0), at(2, y0), at(3, y0));
  face(at(3, y1), at(2, y1), at(1, y1), at(0, y1));
  for (let k = 0; k < 4; k++) {
    const j = (k + 1) % 4;
    face(at(k, y0), at(k, y1), at(j, y1), at(j, y0));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(tris.flat(), 3));
  g.computeVertexNormals();
  return g;
}

/** Where a wall is and which way is outside, in scene metres, for the cutaway. */
interface WallSide {
  mx: number;
  mz: number;
  nx: number;
  nz: number;
}

/**
 * Each wall is built from boxes around its openings: full-height pieces
 * between openings, a lintel above each, a sill below windows and a pane
 * of glass in windows. Wall ends overlap by half a thickness so corners
 * read as solid. An open side (a wall marked open) is no wall and is left
 * out altogether.
 *
 * Cutaway: a wall whose outside faces the camera is hidden, so the shop
 * can be seen into from any angle (like a doll's house). From inside the
 * room every wall shows. A staged still (an elevation in the PDF) can ask
 * for one wall alone instead.
 *
 * A wall is the colour chosen for the room's walls, or its own (lib/finishes).
 */
export function Walls({ room: real }: { room: RoomPolygon }) {
  // The room as it is built. A curved wall stands as the short straight walls it is drawn with, each cut away on its own
  // as the camera turns; an offset wall is a slab in front of its wall, with its niches cut out of it.
  const room = shellRoom(real);
  const groups = useRef<(THREE.Group | null)[]>([]);
  const stage = useStage();
  const thickness = room.wallThickness * MM;

  const pieces = useMemo<Piece[]>(() => {
    const out: Piece[] = [];
    const half = room.wallThickness / 2;
    const n = room.corners.length;

    for (let i = 0; i < n; i++) {
      const w = wallFrame(room, i);
      // An open side: nothing stands there.
      if (!w || wallStyle(room, i).transparent) continue;
      const H = wallHeightOf(room, i);
      const rotY = -Math.atan2(w.uy, w.ux);
      const push = (key: string, from: number, to: number, y0: number, y1: number, glass = false) => {
        if (to - from < 1 || y1 - y0 < 1) return;
        const mid = (from + to) / 2;
        out.push({
          wall: w.index,
          key: `${w.index}-${key}`,
          cx: (w.a.x + w.ux * mid) * MM,
          cz: (w.a.y + w.uy * mid) * MM,
          rotY,
          length: (to - from) * MM,
          y0: y0 * MM,
          y1: y1 * MM,
          glass,
        });
      };

      const cuts = room.openings
        .filter((o) => o.wallStartCornerId === room.corners[i]!.id)
        .map((o) => ({ o, span: openingSpan(room, o)! }))
        .filter((h) => h.span)
        .sort((p, q) => p.span.offset - q.span.offset);
      // A niche is cut out of the offset wall only: the wall itself is whole behind it.
      const holes = cuts.filter((h) => h.o.kind !== 'niche');

      // The offset wall: a slab from the wall's face to its own, as long as the wall, open where a niche,
      // a door or a window is (with what is over and under those, as in the wall).
      const own = wallOf(real, i, true);
      const lining = wallLining(real, own);
      const ends = lining > 0 ? liningEnds(real, own) : null;
      if (ends) {
        // From the wall's face to its own; at either end cut to the wall beside it (square, or along a slanting one).
        const point = (along: number, into: number): [number, number] => [(w.a.x + w.ux * along + w.nx * into) * MM, (w.a.y + w.uy * along + w.ny * into) * MM];
        const slab = (key: string, from: number, to: number, y0: number, y1: number) => {
          const b0 = Math.max(from, ends.back[0]);
          const b1 = Math.min(to, ends.back[1]);
          const f0 = Math.max(from, ends.front[0]);
          const f1 = Math.min(to, ends.front[1]);
          if ((b1 - b0 < 1 && f1 - f0 < 1) || y1 - y0 < 1) return;
          const quad = [point(b0, half), point(Math.max(b0, b1), half), point(Math.max(f0, f1), half + lining), point(f0, half + lining)];
          out.push({ wall: w.index, key: `${w.index}-${key}`, cx: 0, cz: 0, rotY: 0, length: 0, y0: y0 * MM, y1: y1 * MM, solid: prism(quad, y0 * MM, y1 * MM) });
        };
        // (Round an outside corner it begins before its wall does, to meet the offset wall beside it.)
        const hi = Math.max(ends.back[1], ends.front[1]);
        let at = Math.min(ends.back[0], ends.front[0]);
        cuts.forEach(({ o, span }, k) => {
          const from = Math.max(at, span.offset - span.width / 2);
          const to = Math.min(hi, span.offset + span.width / 2);
          const top = Math.min(o.height, H);
          const bottom = Math.min(o.sillHeight, top);
          slab(`lining${k}`, at, from, 0, H);
          slab(`lining-over${k}`, from, to, top, H);
          slab(`lining-under${k}`, from, to, 0, bottom);
          at = Math.max(at, to);
        });
        slab('lining-end', at, hi, 0, H);
      }

      let cursor = -half;
      holes.forEach(({ o, span }, k) => {
        const from = Math.max(cursor, span.offset - span.width / 2);
        const to = span.offset + span.width / 2;
        const top = Math.min(o.height, H);
        const sill = Math.min(o.sillHeight, top);
        push(`solid${k}`, cursor, from, 0, H);
        push(`lintel${k}`, from, to, top, H);
        push(`sill${k}`, from, to, 0, sill);
        if (o.kind === 'window') push(`glass${k}`, from, to, sill, top, true);
        cursor = Math.max(cursor, to);
      });
      push('end', cursor, w.length + half, 0, H);
    }
    return out;
  }, [room, real]);

  // (The pieces of the offset walls are built here, so they are thrown away here.)
  useEffect(() => () => pieces.forEach((p) => p.solid?.dispose()), [pieces]);

  const sides = useMemo(
    () =>
      room.corners.map((_, i) => {
        const w = wallFrame(room, i);
        return w
          ? { mx: ((w.a.x + w.b.x) / 2) * MM, mz: ((w.a.y + w.b.y) / 2) * MM, nx: -w.nx, nz: -w.ny }
          : null;
      }),
    [room],
  );

  useFrame(({ camera }) => {
    sides.forEach((side: WallSide | null, i) => {
      const g = groups.current[i];
      if (!g || !side) return;
      const outside = (camera.position.x - side.mx) * side.nx + (camera.position.z - side.mz) * side.nz;
      // A staged picture names a wall of the room as it is drawn: every piece of it shows.
      g.visible = stage && stage.onlyWall !== null ? wallOf(real, i, true) === stage.onlyWall : outside <= 0;
    });
  });

  // An elevation for the PDF is a drawing: its walls stay the neutral they are drawn on.
  const colorOf = (wall: number) => (stage?.frontLight ? DEFAULT_WALL_COLOR : wallColorOf(room, wall));

  const byWall = new Map<number, Piece[]>();
  for (const p of pieces) byWall.set(p.wall, [...(byWall.get(p.wall) ?? []), p]);

  return (
    <group>
      {[...byWall].map(([wall, list]) => (
        <group key={wall} ref={(g) => { groups.current[wall] = g; }}>
          {list.map((p) =>
            p.solid ? (
              <mesh key={p.key} geometry={p.solid} castShadow receiveShadow userData={{ lining: true }}>
                <meshStandardMaterial color={colorOf(wall)} roughness={0.9} metalness={0} side={THREE.DoubleSide} />
              </mesh>
            ) : (
              <mesh
                key={p.key}
                position={[p.cx, (p.y0 + p.y1) / 2, p.cz]}
                rotation={[0, p.rotY, 0]}
                castShadow={!p.glass}
                receiveShadow
              >
                <boxGeometry args={[p.length, p.y1 - p.y0, p.glass ? thickness * 0.15 : thickness]} />
                {p.glass ? (
                  <meshStandardMaterial color="#CFE3EA" transparent opacity={0.35} roughness={0.05} />
                ) : (
                  <meshStandardMaterial color={colorOf(wall)} roughness={0.9} metalness={0} />
                )}
              </mesh>
            ),
          )}
        </group>
      ))}
    </group>
  );
}

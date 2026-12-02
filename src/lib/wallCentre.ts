import type { Point } from '@/model/geometry';
import type { RoomPolygon } from '@/model/objects';
import { normalizeAngle, snapToWall } from '@/geometry/wallSnap';
import { innerOutline } from './layout';
import { isCurved, wallOf } from '@/geometry/curve';

/**
 * For a fixture that stands on a wall (where a snap to the wall would put
 * it, turned as a snap would turn it): how far to move it along that wall
 * so it stands in the middle of it. The middle is that of the wall's inside
 * face, between its neighbours' inside faces. Null when it is not on a wall.
 */
export function centreOnWallMove(
  room: RoomPolygon | null,
  item: { position: Point; size: { width: number; depth: number }; rotation: number },
): { dx: number; dy: number; /** The wall it is centred on (its index in the room). */ edgeIndex: number } | null {
  if (!room?.closed) return null;
  const hit = snapToWall(room, item.position, item.size.depth);
  const inner = innerOutline(room);
  if (!hit || !inner) return null;
  // A curved wall has no straight middle to stand in.
  const wall = wallOf(room, hit.edgeIndex);
  if (isCurved(room, wall)) return null;
  if (Math.hypot(hit.position.x - item.position.x, hit.position.y - item.position.y) > 2) return null;
  const turned = Math.abs(normalizeAngle(hit.rotation - item.rotation));
  if (Math.min(turned, 2 * Math.PI - turned) > 0.01) return null;
  const a = inner[hit.edgeIndex]!;
  const b = inner[(hit.edgeIndex + 1) % inner.length]!;
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  if (length < 1) return null;
  const ux = (b.x - a.x) / length;
  const uy = (b.y - a.y) / length;
  // How far its middle is from the wall's, along the wall.
  const by = ((a.x + b.x) / 2 - item.position.x) * ux + ((a.y + b.y) / 2 - item.position.y) * uy;
  return { dx: ux * by + 0, dy: uy * by + 0, edgeIndex: wall };
}

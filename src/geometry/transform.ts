import type { Point, Size3D } from '@/model/geometry';
import type { Radians } from '@/model/units';
import type { Mm } from '@/model/units';

/** Rotate a point around an origin. */
export function rotateAround(p: Point, origin: Point, angle: Radians): Point {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const dx = p.x - origin.x;
  const dy = p.y - origin.y;
  return {
    x: (origin.x + dx * c - dy * s) as Mm,
    y: (origin.y + dx * s + dy * c) as Mm,
  };
}

/** Four corners of a rectangle defined by centre + size + rotation. */
export function rectCorners(
  centre: Point,
  size: Pick<Size3D, 'width' | 'depth'>,
  rotation: Radians,
): [Point, Point, Point, Point] {
  const hw = size.width / 2;
  const hd = size.depth / 2;
  const local: Point[] = [
    { x: -hw as Mm, y: -hd as Mm },
    { x:  hw as Mm, y: -hd as Mm },
    { x:  hw as Mm, y:  hd as Mm },
    { x: -hw as Mm, y:  hd as Mm },
  ];
  const c = Math.cos(rotation);
  const s = Math.sin(rotation);
  return local.map((p) => ({
    x: (centre.x + p.x * c - p.y * s) as Mm,
    y: (centre.y + p.x * s + p.y * c) as Mm,
  })) as [Point, Point, Point, Point];
}

/** How many sides a round outline is drawn with: a multiple of four, so its outermost points left, right, up and down are corners. */
const ROUND_SIDES = 48;

/**
 * The outline of a round object: the ellipse that fits its width × depth (a
 * circle when they are the same), as a polygon fine enough to measure to.
 * A circle is the same whichever way it is turned, so its outermost points
 * stay exactly on the plan's axes.
 */
export function roundOutline(centre: Point, size: Pick<Size3D, 'width' | 'depth'>, rotation: Radians): Point[] {
  const rx = size.width / 2;
  const ry = size.depth / 2;
  const turn = Math.abs(rx - ry) < 0.5 ? 0 : rotation;
  const c = Math.cos(turn);
  const s = Math.sin(turn);
  return Array.from({ length: ROUND_SIDES }, (_, k) => {
    const a = (k / ROUND_SIDES) * 2 * Math.PI;
    const x = Math.cos(a) * rx;
    const y = Math.sin(a) * ry;
    return { x: (centre.x + x * c - y * s) as Mm, y: (centre.y + x * s + y * c) as Mm };
  });
}

/** What an object covers on the floor: its rectangle, or its round outline. */
export function footprint(o: {
  position: Point;
  size: Pick<Size3D, 'width' | 'depth'>;
  rotation: Radians;
  shape?: 'rect' | 'round';
}): Point[] {
  return o.shape === 'round' ? roundOutline(o.position, o.size, o.rotation) : rectCorners(o.position, o.size, o.rotation);
}

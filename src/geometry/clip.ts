import type { Point } from '@/model/geometry';
import type { Mm } from '@/model/units';
import { signedArea } from './polygon';

/**
 * Cutting a polygon by a convex one: the part inside it, and the parts
 * outside. The polygon cut (a room's floor) may have inside corners; what
 * cuts it (a rectangle on that floor) is convex, which is what makes this
 * simple: it is one straight cut after another (Sutherland–Hodgman).
 */

/** A straight cut: what is kept lies on the side `(nx, ny)` points to from `o`. */
interface Cut {
  o: Point;
  nx: number;
  ny: number;
}

const pt = (x: number, y: number): Point => ({ x: x as Mm, y: y as Mm });

/** The cuts along a convex polygon's edges, each keeping the polygon's own side. */
function cutsOf(convex: Point[]): Cut[] {
  const sign = signedArea(convex) >= 0 ? 1 : -1;
  const out: Cut[] = [];
  for (let i = 0; i < convex.length; i++) {
    const a = convex[i]!;
    const b = convex[(i + 1) % convex.length]!;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len < 1e-9) continue;
    out.push({ o: a, nx: (sign * -(b.y - a.y)) / len, ny: (sign * (b.x - a.x)) / len });
  }
  return out;
}

/** `poly` on the kept side of one cut, moved `shift` mm against the way it keeps (so a little more is kept). */
function cut(poly: Point[], c: Cut, shift = 0): Point[] {
  const out: Point[] = [];
  const side = (p: Point) => (p.x - c.o.x) * c.nx + (p.y - c.o.y) * c.ny + shift;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i]!;
    const q = poly[(i + 1) % poly.length]!;
    const dp = side(p);
    const dq = side(q);
    if (dp >= 0) out.push(p);
    // The edge crosses the cut: the point where it does.
    if (dp >= 0 !== dq >= 0) {
      const t = dp / (dp - dq);
      out.push(pt(p.x + (q.x - p.x) * t, p.y + (q.y - p.y) * t));
    }
  }
  return out;
}

/** Corners that say nothing (the same point twice running), left out; fewer than three left is no polygon. */
function tidy(poly: Point[]): Point[] {
  const out: Point[] = [];
  for (const p of poly) {
    const last = out[out.length - 1];
    if (!last || Math.hypot(p.x - last.x, p.y - last.y) > 1e-6) out.push(p);
  }
  while (out.length > 1 && Math.hypot(out[0]!.x - out[out.length - 1]!.x, out[0]!.y - out[out.length - 1]!.y) <= 1e-6) out.pop();
  return out.length >= 3 && Math.abs(signedArea(out)) > 1e-3 ? out : [];
}

/** The part of `subject` that lies inside `convex`. Empty when none of it does. */
export function clipToConvex(subject: Point[], convex: Point[]): Point[] {
  let out = subject;
  for (const c of cutsOf(convex)) {
    out = cut(out, c);
    if (out.length < 3) return [];
  }
  return tidy(out);
}

/**
 * `subject` with `convex` cut out of it: the pieces that are left, side by
 * side. They lie over each other by `overlap` mm along the cuts between
 * them, so that drawn together they leave no hairline open.
 */
export function cutOutConvex(subject: Point[], convex: Point[], overlap = 0): Point[][] {
  const cuts = cutsOf(convex);
  const pieces: Point[][] = [];
  for (let i = 0; i < cuts.length; i++) {
    // Outside edge i …
    const c = cuts[i]!;
    let piece = cut(subject, { o: c.o, nx: -c.nx, ny: -c.ny });
    // … and inside the edges before it, which have had their piece.
    for (let j = 0; j < i && piece.length >= 3; j++) piece = cut(piece, cuts[j]!, overlap);
    const clean = tidy(piece);
    if (clean.length) pieces.push(clean);
  }
  return pieces;
}

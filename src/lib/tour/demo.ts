import type { Project } from '@/model/project';
import type { FloorZone } from '@/model/objects';
import type { Mm, Radians } from '@/model/units';
import { proposeLayout } from '@/lib/autoLayout';
import { CURRENT_SCHEMA } from '@/lib/schema';
import { FRAME_WALL_COLOR } from '@/lib/finishes';

/**
 * The demo shop of the guided tour, at four moments: nothing drawn yet,
 * the room, the room laid out, and the shop with its floor and walls. The
 * tour steps through them, so each is built from scratch and the same
 * every time: the layout is the planner's own proposal for the room.
 */
export type TourScene = 'empty' | 'room' | 'layout' | 'finished';

export const TOUR_SCENES: readonly TourScene[] = ['empty', 'room', 'layout', 'finished'];

/**
 * The room: 11 × 7.5 m, the entrance in the middle of the front, a window in
 * the left wall, the right wall bowed out a little, and the back wall clad
 * with an offset wall that has a niche in it.
 */
const WIDTH = 11000;
const DEPTH = 7500;
/** How far the right wall's middle bows out of the room, mm. */
const BOW = 450;
/** How high the walls are, mm. */
const HEIGHT = 2800;

/**
 * A raised platform in the back right corner: two steps up, in a floor of
 * its own. It reaches past the bowed wall, as one would drag it out; what
 * is in the shop is what counts. The proposal stands a wall rack and floor
 * racks on it.
 */
const PLATFORM_LEFT = WIDTH / 2;
const PLATFORM_FRONT = 2900;
const PLATFORM: FloorZone = {
  id: 'tour-platform',
  position: { x: ((PLATFORM_LEFT + WIDTH + BOW) / 2) as Mm, y: (PLATFORM_FRONT / 2) as Mm },
  size: { width: (WIDTH + BOW - PLATFORM_LEFT) as Mm, depth: PLATFORM_FRONT as Mm },
  rotation: 0 as Radians,
  steps: 2,
  floor: { kind: 'terrazzo', tone: 'light' },
};

/**
 * The back wall's offset wall: this far in front of it, with a niche in its
 * left half, up to the ceiling. The proposal stands a wall rack in the niche,
 * against the real wall, with the logo over it — and another rack against
 * the offset wall's face, on the platform.
 */
const LINING = 250;
const NICHE = { from: 400, to: 5400 };

function emptyPlan(): Project {
  return {
    schemaVersion: CURRENT_SCHEMA,
    id: 'tour-demo',
    name: 'Demo shop',
    // Not "now": the demo is the same whenever it is opened.
    createdAt: '2026-12-01T09:00:00.000Z',
    updatedAt: '2026-12-01T09:00:00.000Z',
    units: 'mm',
    room: null,
    pillars: [],
    inventory: [],
  };
}

function withRoom(): Project {
  const corner = (id: string, x: number, y: number) => ({ id, point: { x: x as Mm, y: y as Mm } });
  return {
    ...emptyPlan(),
    room: {
      id: 'tour-room',
      // As on the plan: the back wall along the top, the front at the bottom.
      corners: [corner('tour-c1', 0, 0), corner('tour-c2', WIDTH, 0), corner('tour-c3', WIDTH, DEPTH), corner('tour-c4', 0, DEPTH)],
      closed: true,
      wallThickness: 120 as Mm,
      wallHeight: HEIGHT as Mm,
      openings: [
        // The front wall runs right to left, so its middle is the entrance's.
        { id: 'tour-entrance', kind: 'opening', wallStartCornerId: 'tour-c3', offset: (WIDTH / 2) as Mm, width: 2400 as Mm, height: 2400 as Mm, sillHeight: 0 as Mm, hinge: 'start', swing: 'in' },
        { id: 'tour-window', kind: 'window', wallStartCornerId: 'tour-c4', offset: 2600 as Mm, width: 1800 as Mm, height: 2200 as Mm, sillHeight: 900 as Mm, hinge: 'start', swing: 'in' },
        {
          id: 'tour-niche',
          kind: 'niche',
          wallStartCornerId: 'tour-c1',
          offset: ((NICHE.from + NICHE.to) / 2) as Mm,
          width: (NICHE.to - NICHE.from) as Mm,
          height: HEIGHT as Mm,
          sillHeight: 0 as Mm,
          hinge: 'start',
          swing: 'in',
        },
      ],
      // The back wall has an offset wall in front of it; the right wall (it has no door or window in it) is a curve.
      walls: { 'tour-c1': { lining: LINING as Mm }, 'tour-c2': { curve: BOW as Mm } },
    },
    zones: [PLATFORM],
  };
}

/** The demo's one group: the Iconic Table with the mannequins that stand at it. The tour shows them move as one. */
export const TOUR_GROUP = 'tour-group';
const TOGETHER = ['Iconic Table', 'Long Torso Female', 'Long Torso Male'];

function withLayout(): Project {
  const plan = withRoom();
  const proposal = proposeLayout(plan, { style: 'volume', aisle: 900, wallRacks: true });
  return {
    ...plan,
    inventory: proposal.inventory.map((it) => (TOGETHER.includes(it.name) ? { ...it, groupId: TOUR_GROUP } : it)),
  };
}

/** The shop's own floor and walls: nothing else changes, the same fixtures stand on it. */
const finished = (): Project => {
  const laid = tourScene('layout');
  return { ...laid, room: { ...laid.room!, finish: { floor: { kind: 'herringbone', tone: 'natural-oak' }, wall: FRAME_WALL_COLOR } } };
};

const BUILD: Record<TourScene, () => Project> = { empty: emptyPlan, room: withRoom, layout: withLayout, finished };
const built = new Map<TourScene, Project>();

/** The demo shop at one of its moments. Built once: going back and forth shows the very same shop. */
export function tourScene(scene: TourScene): Project {
  let plan = built.get(scene);
  if (!plan) {
    plan = BUILD[scene]();
    built.set(scene, plan);
  }
  return plan;
}

import type { Project } from '@/model/project';
import type { Mm } from '@/model/units';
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

/** The room: 11 × 7.5 m, the entrance in the middle of the front, a window in the left wall. */
const WIDTH = 11000;
const DEPTH = 7500;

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
      wallHeight: 2800 as Mm,
      openings: [
        // The front wall runs right to left, so its middle is the entrance's.
        { id: 'tour-entrance', kind: 'opening', wallStartCornerId: 'tour-c3', offset: (WIDTH / 2) as Mm, width: 2400 as Mm, height: 2400 as Mm, sillHeight: 0 as Mm, hinge: 'start', swing: 'in' },
        { id: 'tour-window', kind: 'window', wallStartCornerId: 'tour-c4', offset: 2600 as Mm, width: 1800 as Mm, height: 2200 as Mm, sillHeight: 900 as Mm, hinge: 'start', swing: 'in' },
      ],
    },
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

import type { TourScene } from './demo';

/**
 * The guided tour: what is said, in what order, and what the planner shows
 * meanwhile. Each step puts the real planner in a state — the demo shop at
 * one of its moments, in the plan or in 3D — then lights up the part it
 * talks about and dims the rest.
 */
export interface TourStep {
  title: string;
  text: string;
  /** The demo shop as this step shows it. */
  scene: TourScene;
  view: '2d' | '3d';
  /** What is lit up: names of `data-tour` marks, taken together. None: the step speaks over the whole planner, dimmed. */
  targets?: string[];
  /** A picture in the card, for what the demo cannot show live (it has no cloud plan behind it). */
  image?: { src: string; alt: string };
  /** The 3D view turns slowly by itself. */
  spin?: boolean;
  /** What is lit up can be used meanwhile (the 3D view: turn it, zoom in). */
  hands?: boolean;
  /** The demo's group (the Iconic Table and its mannequins) is selected. */
  group?: boolean;
  /** One fixture of this name is selected, so its distances to what is around it show. */
  fixture?: string;
}

/** Whether a step lights up the plan or the 3D view alone: its card then keeps out of the way, beside it. */
export const lightsTheStage = (step: TourStep) => step.targets?.length === 1 && step.targets[0] === 'stage';

// The steps with a picture stay in the plan: bringing the 3D view up behind a card that covers it would only cost time.
export const TOUR_STEPS: readonly TourStep[] = [
  {
    scene: 'empty',
    view: '2d',
    title: 'The Selected Frame shop planner',
    text: 'From the shop’s own drawing to an approved plan and a parts list — in the browser, with nothing to install. This tour builds a shop in a couple of minutes. Press → to go on, ← to go back, Esc to leave.',
  },
  {
    scene: 'empty',
    view: '2d',
    targets: ['underlay'],
    title: 'Start from the shop’s drawing',
    text: 'Bring in the landlord’s floor plan as a PDF, a picture or a DWG/DXF file. Give it one known measurement and it is to scale; a click inside a room traces its walls.',
  },
  {
    scene: 'room',
    view: '2d',
    targets: ['tools', 'lock'],
    title: 'Draw the room to the millimetre',
    text: 'Walls by exact length, straight or curved, corners by exact angle. Doors, windows, square or round pillars, interior walls and open sides. When the room is right, lock it: the fixtures still move, the walls do not.',
  },
  {
    scene: 'room',
    view: '2d',
    targets: ['zone'],
    image: { src: '/tour/zones.jpg', alt: 'A shop in 3D: its back two steps up, a corner two steps down, a walkway marked on the floor, a zone laid in tiles and a curved open front' },
    title: 'Steps, floors and walkways',
    text: 'Drag out a zone where the floor is different: some steps up or down, another kind of floor, a walkway. It is built in 3D with the fixtures at its level, and the layout check keeps steps and walkways clear.',
  },
  {
    scene: 'room',
    view: '2d',
    targets: ['lining'],
    image: { src: '/tour/niche.jpg', alt: 'The back of the shop in 3D: the wall clad with an offset wall, and a wall rack with the logo over it standing in a niche cut into it' },
    title: 'Offset walls and niches',
    text: 'Clad a wall with an offset wall, 100–300 mm out, and cut niches into it: fixtures then stand in the wall, not in front of it. Here the back wall has one. The panel says how much cladding it takes.',
  },
  {
    scene: 'room',
    view: '2d',
    targets: ['library'],
    title: 'The whole Frame catalogue, at true size',
    text: 'Wall units, racks, tables, podiums, logos and mannequins, with their real measures and item numbers. Click one, then place it: wall units snap to the wall and stand side by side as one rack.',
  },
  {
    scene: 'room',
    view: '2d',
    targets: ['rack-builder'],
    image: { src: '/tour/rack.jpg', alt: 'The wall rack builder: four wall units side by side in 3D, one of them picked, with the tools to move it, change it, turn its mirror and hang a front hang' },
    title: 'Wall racks, unit by unit',
    text: 'Put wall units side by side and see the rack in 3D. Click a unit in the drawing to move it, swap it, turn its mirror to the other side or hang a front hang on its bar. It goes on the wall as one piece.',
  },
  {
    scene: 'room',
    view: '2d',
    targets: ['proposal'],
    title: 'Or let the planner propose',
    text: 'One click lays out the empty room by the concept’s own rules: the entrance first, wall racks in sets, the mix of racks and tables, mannequins by the Iconic Table, the logo on the back wall.',
  },
  {
    scene: 'layout',
    view: '2d',
    targets: ['stage'],
    title: 'A layout in a second',
    text: 'The whole shop, with every aisle at least 900 mm wide. It is a starting point, not a verdict: move, turn, swap and add as in any layout — and keep several layouts of the same shop side by side.',
  },
  {
    scene: 'layout',
    view: '2d',
    targets: ['stage', 'group'],
    hands: true,
    group: true,
    title: 'What belongs together, stays together',
    text: 'Shift-click several fixtures and group them. From then on one click takes them all, and they move, turn and copy as one, in the plan and in 3D. Here: the Iconic Table and its mannequins. Drag one of them.',
  },
  {
    scene: 'layout',
    view: '2d',
    targets: ['stage'],
    hands: true,
    fixture: 'Floor Rack 1400',
    title: 'To the millimetre, without measuring',
    text: 'Select a fixture and its distances to walls and neighbours are there. Click a number and type the one you want. Racks turn to lie along a wall, and a row keeps its spacing: the third falls in with the first two.',
  },
  {
    scene: 'layout',
    view: '2d',
    targets: ['layout-check'],
    title: 'It checks as you work',
    text: 'Narrow aisles, blocked doors and fixtures in each other’s way are marked on the plan the moment they happen, against the minimum aisle you set.',
  },
  {
    scene: 'layout',
    view: '3d',
    targets: ['stage'],
    spin: true,
    hands: true,
    title: 'The same plan, in 3D',
    text: 'Every fixture is its real model. Turn the shop, move fixtures here too, or walk through it at eye level. Nothing is exported or rendered first: this is the plan itself.',
  },
  {
    scene: 'finished',
    view: '3d',
    targets: ['stage', 'finishes'],
    spin: true,
    hands: true,
    title: 'On the shop’s own floor',
    text: 'Wood, herringbone, concrete, tiles, linoleum, terrazzo or carpet, and the colour of the walls — so the plan looks like the shop it is for.',
  },
  {
    scene: 'finished',
    view: '2d',
    targets: ['parts'],
    title: 'The parts list writes itself',
    text: 'Every unit with its item number, weight, hanging capacity and shelf metres, counted again whenever the layout changes. Prices from your own price list stay out of what partners see. One click makes the order for the supplier.',
  },
  {
    scene: 'finished',
    view: '2d',
    targets: ['pdf'],
    image: { src: '/tour/pdf.jpg', alt: 'Pages of the PDF: the cover, a 3D view, the plan to scale and wall elevations with their measures' },
    title: 'A presentation in one click',
    text: 'An A3 PDF: 3D views from four sides, the plan to scale, an elevation of every wall with its heights and the measures along it, the electrical plan and the parts list.',
  },
  {
    scene: 'finished',
    view: '2d',
    image: { src: '/tour/link.jpg', alt: 'The plan as someone with a link sees it, with Floor & walls, Comments and Approve above it' },
    title: 'Send a link, not a file',
    text: 'The shop opens the plan in a browser, with no account: turns it in 3D, pins comments to the plan, and can choose the floor and wall colour of their own shop.',
  },
  {
    scene: 'finished',
    view: '2d',
    image: { src: '/tour/approved.jpg', alt: 'The PDF of an approved plan, stamped APPROVED with who approved it and when' },
    title: 'Approved, in writing',
    text: 'One button approves the plan exactly as it is shown, under the approver’s name. That version is kept and the PDF is stamped APPROVED. Change the plan afterwards and it says so — to you and on the link.',
  },
  {
    scene: 'finished',
    view: '2d',
    image: { src: '/tour/overview.jpg', alt: 'The Share window: who has access, when the link was opened, and who approved the plan' },
    title: 'You keep the overview',
    text: 'Which plans are waiting, which are approved, which have changed since. When each link was opened. Colleagues as editors, earlier versions of every plan, and every change saved as you go.',
  },
  {
    scene: 'finished',
    view: '3d',
    spin: true,
    title: 'That is the planner',
    text: 'The demo shop is yours to try: draw, place, turn it in 3D. Nothing in it is saved. When you are ready, open the planner and start from your own drawing.',
  },
];

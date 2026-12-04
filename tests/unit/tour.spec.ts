import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import { TOUR_GROUP, TOUR_SCENES, tourScene } from '@/lib/tour/demo';
import { TOUR_STEPS, lightsTheStage } from '@/lib/tour/steps';
import { layoutIssues } from '@/lib/layout';
import { wallColorName } from '@/lib/finishes';
import { roomArea, roomOutline, wallCurve, wallLining, wallNiches } from '@/geometry/curve';
import { polygonArea } from '@/geometry/polygon';
import { floorHeightAt, zoneFloor, zoneLevel, zoneStairs } from '@/lib/zones';

test('the demo shop: a room, then the planner\'s own layout for it, then its floor and walls', () => {
  expect(tourScene('empty').room).toBeNull();
  const room = tourScene('room');
  expect(room.room!.closed).toBe(true);
  expect(room.room!.openings.map((o) => o.kind)).toEqual(['opening', 'window', 'niche']);
  expect(room.inventory).toEqual([]);
  // One wall is a curve — the right one, which has no door or window in it — bowed out of the room a little.
  expect(room.room!.corners.map((_, i) => wallCurve(room.room!, i))).toEqual([0, 450, 0, 0]);
  expect(roomArea(room.room!)).toBeGreaterThan(11000 * 7500);
  // The back wall is clad: an offset wall in front of it, with a niche up to the ceiling in its left half.
  expect(room.room!.corners.map((_, i) => wallLining(room.room!, i))).toEqual([250, 0, 0, 0]);
  expect(wallNiches(room.room!, 0)).toEqual([{ id: 'tour-niche', from: 400, to: 5400, bottom: 0, top: 2800 }]);
  expect(polygonArea(roomOutline(room.room!))).toBeLessThan(roomArea(room.room!));
  // And one part of the floor is a platform: two steps up, in a floor of its own, its steps on the two sides into the shop.
  expect(room.zones).toHaveLength(1);
  const platform = room.zones![0]!;
  expect([zoneLevel(platform), zoneFloor(platform, room.room).own, zoneFloor(platform, room.room).label]).toEqual([340, true, 'Terrazzo · Light']);
  expect(zoneStairs(platform, room.room)).toEqual(['bottom', 'left']);

  // The layout is the proposal the planner makes for that room: a full shop, with nothing for the layout check to mark.
  const laid = tourScene('layout');
  expect(laid.inventory.length).toBeGreaterThan(15);
  const names = laid.inventory.map((i) => i.name);
  for (const expected of ['Iconic Table', 'Volume Table', 'Floor Rack 1400', 'Long Torso Female', 'Long Torso Male', 'Corona Light Logo']) expect(names).toContain(expected);
  expect(laid.inventory.some((i) => i.modules?.length)).toBe(true);
  expect(layoutIssues(laid, 900)).toEqual([]);
  // The proposal has stood a wall rack and floor racks on the platform, and no rack against the curved wall.
  const up = laid.inventory.filter((i) => floorHeightAt(laid.zones, laid.room, i.position) > 0);
  expect(up.some((i) => i.modules?.length)).toBe(true);
  expect(up.filter((i) => /Floor Rack/.test(i.name)).length).toBeGreaterThanOrEqual(2);
  expect(laid.inventory.filter((i) => i.modules?.length && i.position.x > 10000)).toEqual([]);
  // One wall rack stands in the niche, against the real wall, with the logo over it; the one on the platform stands at the offset wall's face.
  const back = laid.inventory.filter((i) => i.modules?.length && i.position.y < 1000).sort((a, b) => a.position.x - b.position.x);
  expect(back).toHaveLength(2);
  const [inNiche, atFace] = back as [(typeof back)[0], (typeof back)[0]];
  expect(Math.round(inNiche.position.y - inNiche.size.depth / 2)).toBe(60);
  expect(inNiche.position.x - inNiche.size.width / 2).toBeGreaterThan(400);
  expect(inNiche.position.x + inNiche.size.width / 2).toBeLessThan(5400);
  expect(Math.round(atFace.position.y - atFace.size.depth / 2)).toBe(60 + 250);
  expect(floorHeightAt(laid.zones, laid.room, atFace.position)).toBeGreaterThan(0);
  const logo = laid.inventory.find((i) => /Logo/.test(i.name))!;
  expect(logo.position.x).toBeGreaterThan(400);
  expect(logo.position.x).toBeLessThan(5400);
  expect(Math.round(logo.position.y - logo.size.depth / 2)).toBe(60);
  // The Iconic Table and its two mannequins are one group, for the tour to show.
  expect(laid.inventory.filter((i) => i.groupId === TOUR_GROUP).map((i) => i.name).sort()).toEqual(['Iconic Table', 'Long Torso Female', 'Long Torso Male']);
  expect(laid.inventory.filter((i) => i.groupId && i.groupId !== TOUR_GROUP)).toEqual([]);

  // The finished shop is the same shop: the same fixtures, on its own floor.
  const done = tourScene('finished');
  expect(done.inventory).toBe(laid.inventory);
  expect(done.zones).toBe(laid.zones);
  expect(done.room!.finish).toEqual({ floor: { kind: 'herringbone', tone: 'natural-oak' }, wall: '#D9DFD5' });
  expect(wallColorName(done.room!.finish!.wall!)).toBe('NCS S 1005-G30Y');
  expect(laid.room!.finish).toBeUndefined();
  // And the very same each time it is asked for, so going back and forth changes nothing.
  for (const s of TOUR_SCENES) expect(tourScene(s)).toBe(tourScene(s));
});

test('the tour\'s steps hold together', () => {
  expect(TOUR_STEPS.length).toBeGreaterThan(10);
  expect(TOUR_STEPS.filter((s) => s.group)).toHaveLength(1);
  expect(new Set(TOUR_STEPS.map((s) => s.title)).size).toBe(TOUR_STEPS.length);
  // The shop is built up as the tour goes: never a step back to an earlier moment.
  const moments = TOUR_STEPS.map((s) => TOUR_SCENES.indexOf(s.scene));
  expect(moments).toEqual([...moments].sort((a, b) => a - b));
  expect(moments[0]).toBe(0);
  for (const step of TOUR_STEPS) {
    expect(step.text.length, step.title).toBeGreaterThan(60);
    expect(step.text.length, step.title).toBeLessThan(260);
    // Its picture is one that is there.
    if (step.image) expect(fs.existsSync(path.join(process.cwd(), 'public', step.image.src)), step.image.src).toBe(true);
    // Only the 3D view turns, and only what is lit can be handed over.
    if (step.spin) expect(step.view).toBe('3d');
    if (step.hands) expect(step.targets?.length).toBeGreaterThan(0);
    // The group is only there once the shop is laid out.
    if (step.group) expect(TOUR_SCENES.indexOf(step.scene)).toBeGreaterThanOrEqual(TOUR_SCENES.indexOf('layout'));
    // A fixture a step selects stands in the shop at that moment, on its own (not one of the group), and is shown in the plan.
    if (step.fixture) {
      expect(tourScene(step.scene).inventory.some((i) => i.name === step.fixture && !i.groupId), step.fixture).toBe(true);
      expect(step.view).toBe('2d');
      expect(step.group).toBeFalsy();
    }
  }
  expect(lightsTheStage({ ...TOUR_STEPS[0]!, targets: ['stage'] })).toBe(true);
  expect(lightsTheStage({ ...TOUR_STEPS[0]!, targets: ['stage', 'finishes'] })).toBe(false);
});

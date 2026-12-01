import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import { TOUR_GROUP, TOUR_SCENES, tourScene } from '@/lib/tour/demo';
import { TOUR_STEPS, lightsTheStage } from '@/lib/tour/steps';
import { layoutIssues } from '@/lib/layout';
import { wallColorName } from '@/lib/finishes';

test('the demo shop: a room, then the planner\'s own layout for it, then its floor and walls', () => {
  expect(tourScene('empty').room).toBeNull();
  const room = tourScene('room');
  expect(room.room!.closed).toBe(true);
  expect(room.room!.openings.map((o) => o.kind)).toEqual(['opening', 'window']);
  expect(room.inventory).toEqual([]);

  // The layout is the proposal the planner makes for that room: a full shop, with nothing for the layout check to mark.
  const laid = tourScene('layout');
  expect(laid.inventory.length).toBeGreaterThan(15);
  const names = laid.inventory.map((i) => i.name);
  for (const expected of ['Iconic Table', 'Volume Table', 'Floor Rack 1400', 'Long Torso Female', 'Long Torso Male', 'Corona Light Logo']) expect(names).toContain(expected);
  expect(laid.inventory.some((i) => i.modules?.length)).toBe(true);
  expect(layoutIssues(laid, 900)).toEqual([]);
  // The Iconic Table and its two mannequins are one group, for the tour to show.
  expect(laid.inventory.filter((i) => i.groupId === TOUR_GROUP).map((i) => i.name).sort()).toEqual(['Iconic Table', 'Long Torso Female', 'Long Torso Male']);
  expect(laid.inventory.filter((i) => i.groupId && i.groupId !== TOUR_GROUP)).toEqual([]);

  // The finished shop is the same shop: the same fixtures, on its own floor.
  const done = tourScene('finished');
  expect(done.inventory).toBe(laid.inventory);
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

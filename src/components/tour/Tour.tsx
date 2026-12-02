'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { clsx } from 'clsx';
import { usePlannerStore } from '@/store/plannerStore';
import { TOUR_STEPS, lightsTheStage } from '@/lib/tour/steps';
import { openTour, useTour } from '@/lib/tour/tour';
import { boundingBox } from '@/geometry/polygon';
import { fitToBounds } from '@/render/svg/viewport';

/** The shade over what a step does not talk about. */
const DIM = 'rgba(22, 24, 26, 0.64)';
/** Air between what is lit up and the edge of the light, and between the light and the card (px). */
const PAD = 8;
const GAP = 16;

interface Box {
  top: number;
  left: number;
  width: number;
  height: number;
}

const mark = (name: string) => document.querySelector<HTMLElement>(`[data-tour="${name}"]`);

/** Inputs that are not typed in: a key pressed on one of them is still the tour's. */
const NOT_TEXT = new Set(['button', 'checkbox', 'radio', 'range', 'color', 'file', 'submit', 'reset', 'image']);
/** Whether a key press is typing in a text field. */
function typingIn(target: EventTarget | null): boolean {
  if (target instanceof HTMLInputElement) return !NOT_TEXT.has(target.type);
  return target instanceof HTMLTextAreaElement || (target instanceof HTMLElement && target.isContentEditable);
}

/** The part of the screen a step lights up: the box round all its marks that are there to see. */
function lit(targets: string[] | undefined): Box | null {
  const rects = (targets ?? [])
    .map((t) => mark(t)?.getBoundingClientRect())
    .filter((r): r is DOMRect => !!r && r.width > 0 && r.height > 0);
  if (!rects.length) return null;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const top = Math.max(4, Math.min(...rects.map((r) => r.top)) - PAD);
  const left = Math.max(4, Math.min(...rects.map((r) => r.left)) - PAD);
  const bottom = Math.min(vh - 4, Math.max(...rects.map((r) => r.bottom)) + PAD);
  const right = Math.min(vw - 4, Math.max(...rects.map((r) => r.right)) + PAD);
  if (bottom - top < 8 || right - left < 8) return null;
  return { top, left, width: right - left, height: bottom - top };
}

/** Where the card goes: under what is lit, else over it, beside it, or in a corner of it. */
function beside(box: Box | null, w: number, h: number): { left: number; top: number } {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const x = (v: number) => Math.min(vw - w - 12, Math.max(12, v));
  const y = (v: number) => Math.min(vh - h - 12, Math.max(12, v));
  if (!box) return { left: x((vw - w) / 2), top: y((vh - h) / 2) };
  const bottom = box.top + box.height;
  const right = box.left + box.width;
  if (bottom + GAP + h <= vh - 8) return { left: x(box.left), top: bottom + GAP };
  if (box.top - GAP - h >= 8) return { left: x(box.left), top: box.top - GAP - h };
  if (right + GAP + w <= vw - 8) return { left: right + GAP, top: y(box.top) };
  if (box.left - GAP - w >= 8) return { left: box.left - GAP - w, top: y(box.top) };
  // It fills the screen: the card sits at the lower left, mostly over the dimmed library.
  return { left: 12, top: y(bottom - h - 20) };
}

/** Fits the plan in the middle of the stage, as "Fit plan to screen" does. */
function fitPlan() {
  const stage = document.querySelector('[data-stage]')?.getBoundingClientRect();
  if (!stage || stage.width < 50) return;
  const s = usePlannerStore.getState();
  const points = [...(s.project.room?.corners.map((c) => c.point) ?? []), ...s.project.inventory.map((i) => i.position)];
  const bb = points.length ? boundingBox(points) : null;
  if (!bb) {
    s.resetView();
    s.setPan(stage.width / 2, stage.height / 2);
    return;
  }
  const next = fitToBounds(bb, { width: stage.width, height: stage.height });
  s.setZoom(next.zoom);
  s.setPan(next.pan.x, next.pan.y);
}

/**
 * The guided tour over the planner. Everything but what a step talks about
 * is dimmed; that part is lit up, with a card beside it saying what it is.
 * → and ← (or the buttons) go on and back, Esc leaves.
 */
export function Tour() {
  const at = useTour((s) => s.at);
  const scene = useTour((s) => s.scene);
  const step = at === null ? null : TOUR_STEPS[at]!;
  const card = useRef<HTMLDivElement>(null);
  const go = useRef<HTMLButtonElement>(null);
  const [box, setBox] = useState<Box | null>(null);
  const [spot, setSpot] = useState<{ left: number; top: number } | null>(null);

  const place = useCallback(() => {
    if (!step || !card.current) return;
    const b = lit(step.targets);
    setBox(b);
    setSpot(beside(b, card.current.offsetWidth, card.current.offsetHeight));
  }, [step]);

  // The demo shop sits in the middle of the plan whenever it changes.
  useEffect(() => {
    if (at === null) return;
    const t = window.setTimeout(fitPlan, 30);
    return () => window.clearTimeout(t);
  }, [at === null, scene]); // eslint-disable-line react-hooks/exhaustive-deps

  useLayoutEffect(() => {
    if (!step) return;
    // What is lit may be further down a panel: bring it into view, once.
    for (const t of step.targets ?? []) {
      const el = mark(t);
      if (el?.closest('[data-testid="details-panel"]')) el.scrollIntoView({ block: 'center' });
    }
    place();
    go.current?.focus({ preventScroll: true });
    // The planner settles a moment after a step sets it (the 3D view loads, a panel fills, the picture arrives).
    const again = window.setInterval(place, 120);
    const settled = window.setTimeout(() => window.clearInterval(again), 3000);
    window.addEventListener('resize', place);
    return () => {
      window.clearInterval(again);
      window.clearTimeout(settled);
      window.removeEventListener('resize', place);
    };
  }, [at, place]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keys go to the tour, not to the planner under it.
  useEffect(() => {
    if (at === null) return;
    const on = (e: KeyboardEvent) => {
      const { at, next, back, end } = useTour.getState();
      // Typing in a field the step has handed over (a distance on the plan): the keys are the field's, Enter and Esc too.
      if (at !== null && TOUR_STEPS[at]?.hands && typingIn(e.target)) return;
      const k = e.key;
      if (k === 'Escape') end();
      else if (k === 'ArrowRight' || k === 'PageDown' || k === ' ') next();
      else if (k === 'ArrowLeft' || k === 'PageUp') back();
      else if (k !== 'Enter' && k !== 'Tab') {
        // Anything else would be a shortcut of the planner's: not now.
        if (!e.metaKey && !e.ctrlKey) e.stopPropagation();
        return;
      }
      if (k !== 'Enter' && k !== 'Tab') e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('keydown', on, true);
    return () => window.removeEventListener('keydown', on, true);
  }, [at === null]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!step || at === null) return null;
  const last = at === TOUR_STEPS.length - 1;
  const { next, back, end } = useTour.getState();
  const block = 'fixed z-[1000]';
  const vw = typeof window === 'undefined' ? 0 : window.innerWidth;
  const vh = typeof window === 'undefined' ? 0 : window.innerHeight;

  return (
    <div data-testid="tour">
      {box ? (
        <>
          {/* The light: its shadow is the shade over everything else. */}
          <div
            data-testid="tour-light"
            className="pointer-events-none fixed z-[1001] rounded-[4px] transition-[top,left,width,height] duration-300 ease-out motion-reduce:transition-none"
            style={{ ...box, boxShadow: `0 0 0 200vmax ${DIM}, 0 0 0 2px #FFFFFF` }}
          />
          {/* Nothing under the shade can be clicked; nor what is lit, unless the step hands it over. */}
          <div className={block} style={{ top: 0, left: 0, width: vw, height: box.top }} />
          <div className={block} style={{ top: box.top + box.height, left: 0, width: vw, height: Math.max(0, vh - box.top - box.height) }} />
          <div className={block} style={{ top: box.top, left: 0, width: box.left, height: box.height }} />
          <div className={block} style={{ top: box.top, left: box.left + box.width, width: Math.max(0, vw - box.left - box.width), height: box.height }} />
          {!step.hands && <div className={block} style={box} />}
        </>
      ) : (
        <div data-testid="tour-shade" className={clsx(block, 'inset-0')} style={{ background: DIM }} />
      )}

      <div
        ref={card}
        role="dialog"
        aria-label="Guided tour"
        className={clsx(
          'fixed z-[1002] flex max-w-[calc(100vw-24px)] flex-col gap-2.5 rounded-[2px] border-t-4 border-sage-500 bg-wall-50 px-5 pb-4 pt-4 text-ink-900 shadow-[0_12px_40px_rgba(0,0,0,0.35)]',
          'transition-[top,left] duration-300 ease-out motion-reduce:transition-none',
          // Beside the plan or the 3D view it is as narrow as the panel it lies over, so it hides nothing of them.
          step.image ? 'w-[560px]' : lightsTheStage(step) ? 'w-[288px]' : 'w-[400px]',
          !spot && 'invisible',
        )}
        style={spot ?? { left: 0, top: 0 }}
      >
        <div className="flex items-center justify-between text-[11px] text-ink-500">
          <span data-testid="tour-count">
            {at + 1} of {TOUR_STEPS.length}
          </span>
          <button onClick={end} aria-label="Close the tour" className="px-1 text-[18px] leading-none text-ink-500 hover:text-ink-900">
            ×
          </button>
        </div>
        <h3 className="font-display text-[22px] italic leading-tight">{step.title}</h3>
        <p className="text-[14px] leading-relaxed text-ink-700">{step.text}</p>
        {step.image && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={step.image.src}
            alt={step.image.alt}
            onLoad={place}
            className="max-h-[46vh] w-full rounded-[2px] border border-wall-200 object-contain"
          />
        )}
        <div className="mt-1 flex flex-wrap items-center justify-end gap-2">
          {/* Where there is no room beside the buttons (two of them, or a narrow card), the dots get a line of their own. */}
          <span className={clsx('mr-auto flex flex-wrap gap-1', (last || lightsTheStage(step)) && 'w-full')} aria-hidden="true">
            {TOUR_STEPS.map((_, k) => (
              <i key={k} className={clsx('h-[6px] w-[6px] rounded-full', k === at ? 'bg-ink-900' : 'bg-wall-300')} />
            ))}
          </span>
          {last ? (
            <>
              <button
                onClick={end}
                className="whitespace-nowrap rounded-[2px] border border-ink-900 px-3 py-1.5 text-[12px] font-medium text-ink-900 hover:bg-wall-100"
              >
                Try the demo shop
              </button>
              <a
                href="/"
                ref={go as unknown as React.RefObject<HTMLAnchorElement>}
                className="whitespace-nowrap rounded-[2px] border border-ink-900 bg-ink-900 px-3 py-1.5 text-[12px] font-medium text-wall-50 hover:bg-ink-800"
              >
                Open the planner
              </a>
            </>
          ) : (
            <>
              <button
                onClick={back}
                disabled={at === 0}
                className="rounded-[2px] border border-ink-900 px-3 py-1.5 text-[12px] font-medium text-ink-900 hover:bg-wall-100 disabled:opacity-30"
              >
                Back
              </button>
              <button
                ref={go}
                onClick={next}
                className="rounded-[2px] border border-ink-900 bg-ink-900 px-3 py-1.5 text-[12px] font-medium text-wall-50 hover:bg-ink-800"
              >
                {at === 0 ? 'Start' : 'Next'}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/** Over the demo shop when the tour is not running: what this is, and the ways on. */
export function DemoBanner() {
  const demo = usePlannerStore((s) => s.demo);
  const touring = useTour((s) => s.at !== null);
  if (!demo || touring) return null;
  return (
    <div className="pointer-events-none absolute inset-x-0 top-14 z-10 flex justify-center px-4">
      <div
        role="status"
        data-testid="demo-banner"
        className="pointer-events-auto flex max-w-[760px] flex-wrap items-center gap-x-3 gap-y-1 rounded-[2px] border border-wall-200 bg-wall-50 px-4 py-2 text-[12px] text-ink-900 shadow-panel"
      >
        <span>
          <b className="font-medium">Demo shop</b> · try anything: nothing here is saved
        </span>
        <button className="underline" onClick={openTour}>
          Take the tour again
        </button>
        <a href="/" className="underline">
          Open the planner
        </a>
      </div>
    </div>
  );
}

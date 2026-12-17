import { describe, expect, it } from 'vitest';
import { isThrowSwipe } from '../src/game/launch';
import { findStroke, measureSwipe, type PointerSample } from '../src/ui/input';

const VH = 800;

/** Straight line of samples from (x0, y0) to (x1, y1) every `stepMs`, starting at t0. */
function line(x0: number, y0: number, x1: number, y1: number, ms: number, t0 = 0, stepMs = 8): PointerSample[] {
  const n = Math.max(1, Math.round(ms / stepMs));
  return Array.from({ length: n + 1 }, (_, i) => ({
    x: x0 + ((x1 - x0) * i) / n,
    y: y0 + ((y1 - y0) * i) / n,
    t: t0 + (ms * i) / n,
  }));
}

describe('measureSwipe', () => {
  it('returns null without enough samples or a viewport', () => {
    expect(measureSwipe([], VH)).toBeNull();
    expect(measureSwipe([{ x: 0, y: 0, t: 0 }], VH)).toBeNull();
    expect(measureSwipe(line(200, 600, 200, 300, 150), 0)).toBeNull();
  });

  it('measures a clean upward flick in viewport heights', () => {
    const swipe = measureSwipe(line(200, 700, 240, 380, 160), VH);
    expect(swipe).not.toBeNull();
    expect(swipe!.dy).toBeCloseTo(320 / VH);
    expect(swipe!.dx).toBeCloseTo(40 / VH);
    expect(swipe!.durationMs).toBeCloseTo(160);
    expect(isThrowSwipe(swipe!)).toBe(true);
  });

  it('ignores a pause before the flick', () => {
    const rest = line(200, 700, 200, 700, 300);
    const flick = line(200, 700, 200, 420, 100, 300).slice(1);
    const swipe = measureSwipe([...rest, ...flick], VH)!;
    expect(swipe.durationMs).toBeLessThanOrEqual(110);
    expect(swipe.dy).toBeCloseTo(280 / VH);
  });

  it('only counts the upward part after a downward wind-up', () => {
    const windUp = line(200, 600, 200, 650, 80);
    const flick = line(200, 650, 200, 350, 120, 80).slice(1);
    const swipe = measureSwipe([...windUp, ...flick], VH)!;
    expect(swipe.dy).toBeCloseTo(300 / VH);
    expect(swipe.durationMs).toBeCloseTo(120);
  });

  it('keeps the stroke when the finger rolls down a little on release', () => {
    const flick = line(200, 700, 200, 400, 120);
    const roll = line(200, 400, 200, 412, 24, 120).slice(1);
    const swipe = measureSwipe([...flick, ...roll], VH)!;
    expect(swipe.dy).toBeCloseTo(300 / VH);
    expect(isThrowSwipe(swipe)).toBe(true);
  });

  it('tolerates small downward jitter inside the stroke', () => {
    const a = line(200, 700, 200, 550, 60);
    const wobble = [{ x: 200, y: 552, t: 68 }];
    const b = line(200, 552, 200, 400, 60, 76).slice(1);
    const swipe = measureSwipe([...a, ...wobble, ...b], VH)!;
    expect(swipe.dy).toBeCloseTo(300 / VH);
  });

  it('limits slow drags to the last 400 ms', () => {
    const slow = line(200, 800, 200, 0, 1600);
    const swipe = measureSwipe(slow, VH)!;
    expect(swipe.durationMs).toBeLessThanOrEqual(400);
    expect(swipe.dy).toBeCloseTo(200 / VH, 1);
  });

  it('reports sideways direction and rejects downward drags', () => {
    const left = measureSwipe(line(300, 700, 220, 400, 150), VH)!;
    expect(left.dx).toBeLessThan(0);
    const downward = measureSwipe(line(200, 300, 200, 600, 150), VH)!;
    expect(downward.dy).toBeLessThanOrEqual(0);
    expect(isThrowSwipe(downward)).toBe(false);
  });

  it('treats a tap as a zero-length stroke', () => {
    const tap = [
      { x: 200, y: 500, t: 0 },
      { x: 200, y: 500, t: 90 },
    ];
    const swipe = measureSwipe(tap, VH)!;
    expect(swipe.dy).toBe(0);
    expect(isThrowSwipe(swipe)).toBe(false);
    expect(findStroke(tap)!.start).toBe(findStroke(tap)!.end);
  });
});

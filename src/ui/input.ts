import { isThrowSwipe } from '../game/launch';
import type { SwipeInput } from '../game/types';

export interface PointerSample {
  x: number;
  y: number;
  /** ms (event.timeStamp) */
  t: number;
}

export const GESTURE_TUNING = {
  /** Only the last this-many ms of the upward stroke count toward the flick. */
  maxStrokeMs: 400,
  /** Downward wobble (px) tolerated inside an upward stroke. */
  jitterPx: 3,
  /** The stroke may end at the highest point reached in this final window (finger rolling down on release). */
  releaseWindowMs: 120,
  /** A press on a hold spot becomes a hold after this delay if the finger stays put... */
  holdDelayMs: 80,
  /** ...and turns into an aim if it moves further than this first. */
  holdSlopPx: 14,
  /** While holding, sliding this far off the spot releases it. */
  holdSlipPx: 64,
  /** Upward drags at least this long (viewport heights) that still fail `isThrowSwipe` count as weak flicks. */
  weakDy: 0.02,
} as const;

export interface Stroke {
  start: PointerSample;
  end: PointerSample;
}

/**
 * Finds the final upward stroke: its end is the highest point in the last `releaseWindowMs`; its start is found
 * by walking back from there while the finger kept moving up (within `maxStrokeMs`), so a pause or a small
 * downward wind-up before the flick does not dilute its speed.
 */
export function findStroke(samples: readonly PointerSample[]): Stroke | null {
  const n = samples.length;
  if (n < 2) return null;
  const { maxStrokeMs, jitterPx, releaseWindowMs } = GESTURE_TUNING;
  const last = samples[n - 1];
  let endIndex = n - 1;
  for (let i = n - 2; i >= 0 && last.t - samples[i].t <= releaseWindowMs; i--) {
    if (samples[i].y < samples[endIndex].y) endIndex = i;
  }
  const end = samples[endIndex];
  let start = end;
  let lowest = end.y;
  for (let i = endIndex - 1; i >= 0; i--) {
    const s = samples[i];
    if (end.t - s.t > maxStrokeMs || s.y < lowest - jitterPx) break;
    if (s.y > lowest) {
      lowest = s.y;
      start = s;
    }
  }
  return { start, end };
}

/** Normalizes the final upward stroke into a SwipeInput (fractions of the viewport height). */
export function measureSwipe(samples: readonly PointerSample[], viewportHeight: number): SwipeInput | null {
  if (viewportHeight <= 0) return null;
  const stroke = findStroke(samples);
  if (!stroke) return null;
  const { start, end } = stroke;
  return {
    dx: (end.x - start.x) / viewportHeight,
    dy: (start.y - end.y) / viewportHeight,
    durationMs: Math.max(1, end.t - start.t),
  };
}

export type GestureResult =
  | { kind: 'throw'; swipe: SwipeInput; accepted: boolean; stroke: Stroke }
  | { kind: 'weak'; swipe: SwipeInput }
  | { kind: 'cancel' }
  | { kind: 'tapSpot'; spotId: string }
  | { kind: 'holdEnd'; spotId: string };

export interface GestureHandlers {
  /** Hold spot under a client-space point (normally `Stage.pickHoldSpot`), or null. */
  pickHoldSpot(clientX: number, clientY: number): string | null;
  /** Returns true when the hold actually started. */
  holdStart(spotId: string): boolean;
  holdEnd(): void;
  aimStart(): void;
  aimCancel(): void;
  /** Returns true when the session accepted the throw. */
  throwSwipe(swipe: SwipeInput): boolean;
  /** Visual hooks (touch trail, hints). */
  onPress?(x: number, y: number, kind: 'aim' | 'hold'): void;
  onDrag?(x: number, y: number): void;
  onRelease?(result: GestureResult): void;
}

export interface Gestures {
  setEnabled(on: boolean): void;
  /** Ends the current gesture (hold or aim) without throwing; the finger is ignored until lifted. */
  release(): void;
  detach(): void;
}

type Mode = 'idle' | 'pending' | 'hold' | 'aim' | 'inert';

/**
 * One-finger gestures on `el`: press on a hold spot = hold until release (or sliding off it); any other press
 * raises the hand (aim) and an upward flick on release throws; taps and downward drags cancel. Extra fingers are
 * ignored. Pointer capture keeps the gesture alive when the finger leaves the element.
 */
export function attachGestures(el: HTMLElement, handlers: GestureHandlers): Gestures {
  const T = GESTURE_TUNING;
  let enabled = true;
  let pointerId: number | null = null;
  let mode: Mode = 'idle';
  let spotId: string | null = null;
  let down: PointerSample = { x: 0, y: 0, t: 0 };
  let holdTimer = 0;
  const samples: PointerSample[] = [];

  const sampleOf = (e: PointerEvent): PointerSample => ({ x: e.clientX, y: e.clientY, t: e.timeStamp });
  const distFromDown = (s: PointerSample) => Math.hypot(s.x - down.x, s.y - down.y);

  function clearHoldTimer(): void {
    if (holdTimer) window.clearTimeout(holdTimer);
    holdTimer = 0;
  }

  function beginAim(): void {
    mode = 'aim';
    handlers.aimStart();
    handlers.onPress?.(down.x, down.y, 'aim');
  }

  function beginHold(): void {
    holdTimer = 0;
    if (mode !== 'pending' || !spotId) return;
    if (handlers.holdStart(spotId)) {
      mode = 'hold';
      handlers.onPress?.(down.x, down.y, 'hold');
    } else {
      beginAim();
    }
  }

  const onDown = (e: PointerEvent): void => {
    if (!enabled || !e.isPrimary || e.button > 0) return;
    // A new primary pointer means every previous one has lifted, even if its pointerup was missed.
    if (pointerId !== null) {
      if (pointerId === e.pointerId) return;
      release();
      pointerId = null;
    }
    e.preventDefault();
    pointerId = e.pointerId;
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      /* capture is best effort (e.g. synthetic events) */
    }
    down = sampleOf(e);
    samples.length = 0;
    samples.push(down);
    spotId = handlers.pickHoldSpot(e.clientX, e.clientY);
    if (spotId) {
      mode = 'pending';
      holdTimer = window.setTimeout(beginHold, T.holdDelayMs);
    } else {
      beginAim();
    }
  };

  const onMove = (e: PointerEvent): void => {
    if (e.pointerId !== pointerId) return;
    const coalesced = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
    for (const p of coalesced.length ? coalesced : [e]) samples.push(sampleOf(p));
    if (samples.length > 96) samples.splice(0, samples.length - 96);
    const last = samples[samples.length - 1];

    if (mode === 'pending' && distFromDown(last) > T.holdSlopPx) {
      clearHoldTimer();
      beginAim();
    }
    if (mode === 'aim') {
      handlers.onDrag?.(last.x, last.y);
    } else if (mode === 'hold' && spotId && distFromDown(last) > T.holdSlipPx) {
      if (handlers.pickHoldSpot(last.x, last.y) !== spotId) {
        handlers.holdEnd();
        handlers.onRelease?.({ kind: 'holdEnd', spotId });
        mode = 'inert';
      }
    }
  };

  const finish = (e: PointerEvent, cancelled: boolean): void => {
    if (e.pointerId !== pointerId) return;
    pointerId = null;
    clearHoldTimer();
    const m = mode;
    mode = 'idle';
    if (m === 'pending') {
      if (spotId && !cancelled) handlers.onRelease?.({ kind: 'tapSpot', spotId });
      return;
    }
    if (m === 'hold') {
      handlers.holdEnd();
      if (spotId) handlers.onRelease?.({ kind: 'holdEnd', spotId });
      return;
    }
    if (m !== 'aim') return;
    if (!cancelled) samples.push(sampleOf(e));
    const swipe = cancelled ? null : measureSwipe(samples, window.innerHeight);
    const stroke = findStroke(samples);
    if (swipe && stroke && isThrowSwipe(swipe)) {
      const accepted = handlers.throwSwipe(swipe);
      handlers.onRelease?.({ kind: 'throw', swipe, accepted, stroke });
      return;
    }
    handlers.aimCancel();
    handlers.onRelease?.(swipe && swipe.dy >= T.weakDy ? { kind: 'weak', swipe } : { kind: 'cancel' });
  };

  const onUp = (e: PointerEvent): void => finish(e, false);
  const onCancel = (e: PointerEvent): void => finish(e, true);
  const onContextMenu = (e: Event): void => e.preventDefault();

  function release(): void {
    clearHoldTimer();
    if (mode === 'hold') handlers.holdEnd();
    else if (mode === 'aim') handlers.aimCancel();
    if (mode !== 'idle' && mode !== 'inert') handlers.onRelease?.({ kind: 'cancel' });
    mode = pointerId !== null ? 'inert' : 'idle';
  }

  el.addEventListener('pointerdown', onDown);
  el.addEventListener('pointermove', onMove);
  el.addEventListener('lostpointercapture', onCancel);
  el.addEventListener('contextmenu', onContextMenu);
  // Ends are caught on window too, in case capture failed and the finger lifted over an overlay.
  window.addEventListener('pointerup', onUp, true);
  window.addEventListener('pointercancel', onCancel, true);

  return {
    setEnabled(on) {
      if (!on) release();
      enabled = on;
    },
    release,
    detach() {
      release();
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('lostpointercapture', onCancel);
      el.removeEventListener('contextmenu', onContextMenu);
      window.removeEventListener('pointerup', onUp, true);
      window.removeEventListener('pointercancel', onCancel, true);
    },
  };
}

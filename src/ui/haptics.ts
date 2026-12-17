/** Vibration feedback via `navigator.vibrate` (Android Chrome); silently does nothing where unsupported (iOS). */

let enabled = true;

export function setHapticsEnabled(on: boolean): void {
  enabled = on;
}

export function hapticsSupported(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
}

function buzz(pattern: number | number[]): void {
  if (!enabled || !hapticsSupported()) return;
  try {
    navigator.vibrate(pattern);
  } catch {
    /* some browsers throw without a user activation */
  }
}

export const haptics = {
  tap: () => buzz(8),
  throw: (power: number) => buzz(Math.round(10 + power * 14)),
  deny: () => buzz([10, 40, 10]),
  rim: () => buzz(12),
  score: () => buzz([18, 40, 28]),
  hit: () => buzz([35, 30, 15]),
  crunch: () => buzz(6),
  spotted: () => buzz([60, 40, 60]),
  nearMiss: () => buzz([14, 30, 14, 30, 40]),
  caught: () => buzz([200, 80, 320]),
  task: () => buzz([20, 30, 20, 30, 45]),
  star: () => buzz(25),
};

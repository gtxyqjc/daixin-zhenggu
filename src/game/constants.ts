import type { ItemKind, ItemSpec } from './types';

/** Fixed simulation step (120 Hz). */
export const FIXED_DT = 1 / 120;

/** Largest real frame delta fed into the accumulator; longer stalls are dropped, not simulated. */
export const MAX_FRAME_DT = 0.25;

export const GRAVITY = 9.81;

/** Shortest telegraph before any look (scheduled warnings, glances, patrols, noise reactions), seconds. */
export const MIN_WARNING_SEC = 0.6;

/** Resting projectiles beyond this count are despawned oldest-first (`projectileRemoved`). */
export const MAX_RESTING_PROJECTILES = 12;

export const ITEM_SPECS: Record<ItemKind, ItemSpec> = {
  paper: { radius: 0.045, mass: 0.006, dragK: 0.08, restitution: 0.35, friction: 0.45, windFactor: 1 },
  plane: { radius: 0.06, mass: 0.004, dragK: 0.2, restitution: 0.2, friction: 0.6, windFactor: 2 },
  sugar: { radius: 0.02, mass: 0.004, dragK: 0.03, restitution: 0.42, friction: 0.28, windFactor: 0.22 },
};

import type { Emit } from './events';
import type { SessionState, SessionStats, SuspicionRules } from './types';
import { clamp01 } from './vec3';

/** 偷感 tuning: how fast watchers get suspicious and what counts as a near miss. */
export const SUSPICION_TUNING = {
  /** Multiplier on a watcher's suspicionPerSec per pose: holding a spot, the throw follow-through, aiming. */
  holding: 1,
  throwing: 1,
  aiming: 0.7,
  /** The 'throwing' pose counts as the follow-through for this long, then as crumpling the next ball. */
  followThrough: 0.4,
  /** Multiplier while crumpling the next ball under the desk (rest of the 'throwing' pose). */
  crumpling: 0.5,
  /** Multiplier for seeing a flying projectile without seeing the player misbehave. */
  projectile: 0.3,
  /** Instant suspicion when a ball hits a watcher, times that watcher's suspicionPerSec. */
  hitSpike: 0.18,
  /** A danger threshold counts as crossed downward only this far below it. */
  hysteresis: 0.03,
} as const;

export interface SuspicionMeter {
  /** Adds an instant amount (e.g. a watcher got hit). */
  spike(amount: number): void;
  /**
   * Integrates one step. `gainPerSec` is the summed rate from every watcher seeing misbehavior. Without gain,
   * suspicion decays after `decayDelay` while `innocent` (the player is just working).
   */
  step(dt: number, gainPerSec: number, innocent: boolean): void;
}

export function createSuspicion(rules: SuspicionRules, state: SessionState, emit: Emit): SuspicionMeter {
  const stats = state.stats as Required<SessionStats>;
  const thresholds = rules.dangerThresholds;
  let lastGain = -Infinity;
  let crossed = 0;

  function set(value: number): void {
    state.suspicion = clamp01(value);
    if (state.suspicion > state.maxSuspicion) {
      state.maxSuspicion = state.suspicion;
      stats.maxSuspicion = state.suspicion;
    }
    while (crossed < thresholds.length && state.suspicion >= thresholds[crossed]) {
      emit('suspicionDanger', { threshold: thresholds[crossed], rising: true, suspicion: state.suspicion });
      crossed++;
    }
    while (crossed > 0 && state.suspicion < thresholds[crossed - 1] - SUSPICION_TUNING.hysteresis) {
      crossed--;
      emit('suspicionDanger', { threshold: thresholds[crossed], rising: false, suspicion: state.suspicion });
    }
  }

  return {
    spike(amount) {
      if (amount <= 0) return;
      lastGain = state.time;
      set(state.suspicion + amount);
    },
    step(dt, gainPerSec, innocent) {
      if (gainPerSec > 0) {
        lastGain = state.time;
        set(state.suspicion + gainPerSec * dt);
      } else if (innocent && state.suspicion > 0 && state.time - lastGain >= rules.decayDelay) {
        set(state.suspicion - rules.decayPerSec * dt);
      }
    },
  };
}

/**
 * 好险 detection. Each watcher look can award at most one near miss:
 * - the moment the watcher's gaze first lands on the player during a look, the player is behaving but stopped
 *   misbehaving at most `window` seconds ago ("刚松手对方就抬头");
 * - the look started while a thrown ball was in flight and ended without the watcher noticing anything.
 * A look that notices misbehavior or a ball first is never a near miss.
 */
export interface NearMissTracker {
  lookStart(watcherId: string, flying: boolean): void;
  lookEnd(watcherId: string): void;
  /** The watcher noticed misbehavior or a ball during its look. */
  spotted(watcherId: string): void;
  /** The watcher's gaze reached the player for the first time in this look. */
  firstSight(watcherId: string, misbehaving: boolean): void;
  /** Once per step, after sight has been resolved. */
  step(misbehaving: boolean): void;
}

export function createNearMissTracker(window: number, state: SessionState, emit: Emit): NearMissTracker {
  interface Look {
    flightAtStart: boolean;
    /** The gaze already reached the player once in this look. */
    sighted: boolean;
    resolved: boolean;
  }
  const stats = state.stats as Required<SessionStats>;
  const looks = new Map<string, Look>();
  let wasMisbehaving = false;
  let lastMisbehaviorEnd = -Infinity;

  function award(watcherId: string, look: Look): void {
    look.resolved = true;
    state.nearMisses++;
    stats.nearMisses = state.nearMisses;
    emit('nearMiss', { watcherId, count: state.nearMisses });
  }

  return {
    lookStart(watcherId, flying) {
      looks.set(watcherId, { flightAtStart: flying, sighted: false, resolved: false });
    },
    lookEnd(watcherId) {
      const look = looks.get(watcherId);
      looks.delete(watcherId);
      if (look && !look.resolved && look.flightAtStart) award(watcherId, look);
    },
    spotted(watcherId) {
      const look = looks.get(watcherId);
      if (look) look.resolved = true;
    },
    firstSight(watcherId, misbehaving) {
      const look = looks.get(watcherId);
      if (!look || look.resolved || look.sighted) return;
      look.sighted = true;
      if (!misbehaving && state.time - lastMisbehaviorEnd <= window) award(watcherId, look);
    },
    step(misbehaving) {
      if (wasMisbehaving && !misbehaving) lastMisbehaviorEnd = state.time;
      wasMisbehaving = misbehaving;
    },
  };
}

import { MIN_WARNING_SEC } from './constants';
import type { Emit } from './events';
import { segmentHitsShape, type Aabb, type Shape } from './geometry';
import { pickOne, type Rng } from './rng';
import type {
  BeatDef,
  LookKind,
  LookReason,
  Vec3,
  WarningCue,
  WatcherBubble,
  WatcherDef,
  WatcherMood,
  WatcherState,
  WatcherStatus,
} from './types';
import { angleDelta, clamp, clone, copyTo, distXZ, lerpTo, mix, wrapAngle, yawTowards } from './vec3';

/**
 * Watchers (boss, coworker, camera): schedule state machine busy -> warning -> looking -> busy with regular
 * looks, short glances and scripted patrols, lunch walks, reactions to noises and hits, smooth head/body
 * animation, and the view-cone test.
 *
 * Head semantics for the renderer: `headYaw` is a world yaw (same convention as `bodyYaw`), `headPitch` is
 * positive up. The neck twists at most `maxNeckYaw` away from the body; at the desk the body swivels from
 * `busyYaw` when needed, while walking it faces the walking direction.
 */

export const WATCHER_TUNING = {
  /** Max head turn speed (rad/s) for regular looks and for hit reactions / catching. */
  headTurnSpeed: 4.5,
  headSnapSpeed: 7.5,
  /** Exponential approach gain (1/s) before the speed cap applies. */
  turnGain: 10,
  pitchSpeed: 3,
  bodyTurnSpeed: 3,
  maxNeckYaw: 1.3,
  /** Seconds between hearing a noise and starting to look ('?' bubble). */
  noiseReaction: MIN_WARNING_SEC,
  /** Seconds a noise/hit look first glances at the source before the regular look behavior. */
  focusTime: 0.7,
  /** Extra look time after being hit. */
  hitLookBonus: 0.6,
  /** A noise during a look keeps it going at least this much longer. */
  noiseExtend: 1.2,
  /** Walk speed for lunch and patrols, m/s. */
  walkSpeed: 1.3,
  /** Period of the side-to-side scan of lookSweep watchers and patrols, seconds. */
  sweepPeriod: 2.6,
  /** Side-to-side scan while walking on patrol, radians. */
  patrolWalkSweep: 0.3,
  /** During a warning the head drifts this fraction of the way toward where it will look. */
  warningPeek: 0.25,
  /** Seconds a blamed (framed) watcher shows the surprised face. */
  startledTime: 1.8,
  /** Heard loudness drains at this rate per second; reaching 1 triggers a noise reaction. */
  hearingDecay: 0.1,
  /** Accumulated loudness above which a busy watcher looks 'suspicious' (a telegraph before reacting). */
  hearingTwitch: 0.5,
} as const;

const T = WATCHER_TUNING;

type PatrolBeat = Extract<BeatDef, { kind: 'patrol' }>;
type PaceBeat = Extract<BeatDef, { kind: 'pace' }>;

/** Opaque geometry that blocks sight (everything except glass). */
export interface Occluder {
  shape: Shape;
  aabb: Aabb;
  /** Watcher whose body this is: ignored for that watcher's own view. */
  ownerId: string | null;
}

/** True when `p` lies inside the view cone of a head at `head` looking along (yaw, pitch). */
export function inViewCone(head: Vec3, yaw: number, pitch: number, halfAngle: number, range: number, p: Vec3): boolean {
  const dx = p.x - head.x;
  const dy = p.y - head.y;
  const dz = p.z - head.z;
  const d = Math.hypot(dx, dy, dz);
  if (d > range) return false;
  if (d < 1e-6) return true;
  const cp = Math.cos(pitch);
  const along = (-Math.sin(yaw) * cp * dx + Math.sin(pitch) * dy - Math.cos(yaw) * cp * dz) / d;
  return along >= Math.cos(halfAngle);
}

/** True when no occluder (other than `ignoreOwner`'s own body) blocks the segment a-b. */
export function lineOfSight(a: Vec3, b: Vec3, occluders: readonly Occluder[], ignoreOwner: string | null = null): boolean {
  const minX = Math.min(a.x, b.x);
  const maxX = Math.max(a.x, b.x);
  const minY = Math.min(a.y, b.y);
  const maxY = Math.max(a.y, b.y);
  const minZ = Math.min(a.z, b.z);
  const maxZ = Math.max(a.z, b.z);
  for (const o of occluders) {
    if (ignoreOwner !== null && o.ownerId === ignoreOwner) continue;
    const { min, max } = o.aabb;
    if (maxX < min.x || minX > max.x || maxY < min.y || minY > max.y || maxZ < min.z || minZ > max.z) continue;
    if (segmentHitsShape(o.shape, a, b)) return false;
  }
  return true;
}

export function pitchTowards(from: Vec3, to: Vec3): number {
  return Math.atan2(to.y - from.y, distXZ(from, to));
}

export function initialWatcherState(def: WatcherDef): WatcherState {
  return {
    id: def.id,
    state: 'busy',
    stateTime: 0,
    stateDuration: def.schedule.firstBusy[0],
    bodyYaw: def.busyYaw,
    headYaw: def.busyYaw,
    headPitch: def.busyPitch,
    seesPlayer: false,
    warning: 0,
    lookReason: null,
    mood: 'normal',
    bubble: null,
    pathT: 0,
    pos: clone(def.position),
    blamedId: null,
    alert: 0,
    lookKind: null,
  };
}

export interface WatcherEnv {
  lunch: boolean;
  /** Workday clock, minutes since midnight (drives beats). */
  clockMin: number;
  /** False in terminal phases: the schedule freezes while heads keep animating. */
  running: boolean;
  playerEye: Vec3;
}

export interface WatcherHooks {
  emit: Emit;
  rng: Rng;
  lookStarted(w: Watcher): void;
  lookEnded(w: Watcher): void;
}

export interface Watcher {
  readonly def: WatcherDef;
  readonly state: WatcherState;
  /** Not away at lunch (may still be walking on patrol). */
  readonly present: boolean;
  /** Seated at the desk: body collider and head target are where the level puts them. */
  readonly atDesk: boolean;
  /** Current head position (moves while walking). */
  readonly head: Vec3;
  step(dt: number, env: WatcherEnv): void;
  /**
   * Reacts to a noise or a hit at `pos`: busy watchers look after a short reaction ('noise') or at once ('hit');
   * a running look is extended. Returns true when this started a fresh reaction (was busy or in a scheduled
   * warning).
   */
  disturb(reason: 'noise' | 'hit', pos: Vec3): boolean;
  /**
   * Hears a noise of the given loudness (~0..1 for a single sound). Loudness accumulates (draining slowly) and
   * the watcher reacts like `disturb('noise')` once it reaches 1; a running look is simply extended. Returns
   * true when this started a fresh reaction.
   */
  hear(pos: Vec3, loudness: number): boolean;
  /** 嫁祸: this look is spent glaring at `other` instead of watching the player. */
  blame(other: Watcher): void;
  /** Shows the surprised face for a moment (being blamed). */
  startle(): void;
  /** Records that this look saw something. Returns true the first time per look. */
  markSpotted(): boolean;
  /** The player is caught by this watcher: stare at them, angry, until the session ends. */
  catchPlayer(): void;
  /** View-cone + line-of-sight test with the current head pose. */
  sees(p: Vec3, occluders: readonly Occluder[]): boolean;
}

/** `beats` may contain other watchers' beats; only this watcher's are used. */
export function createWatcher(def: WatcherDef, state: WatcherState, hooks: WatcherHooks, beats: readonly BeatDef[] = []): Watcher {
  const { emit, rng } = hooks;
  const roll = ([lo, hi]: readonly [number, number]): number => mix(lo, hi, rng());

  const path = [def.position, ...def.awayPath];
  const segments = path.slice(1).map((p, i) => distXZ(path[i], p));
  const pathLength = segments.reduce((a, b) => a + b, 0);
  const headOffset = { x: def.head.x - def.position.x, y: def.head.y - def.position.y, z: def.head.z - def.position.z };
  const headNow = clone(def.head);

  const patrols = beats.filter((b): b is PatrolBeat => b.kind === 'patrol' && b.watcherId === def.id && def.awayPath.length > 0);
  const paces = beats.filter((b): b is PaceBeat => b.kind === 'pace' && b.watcherId === def.id);

  let pendingReason: LookReason = 'schedule';
  let pendingKind: LookKind = 'regular';
  let pendingLook: readonly [number, number] = def.schedule.look;
  let queuedPatrol: PatrolBeat | null = null;
  let patrolBeat: PatrolBeat | null = null;
  let patrol: { beat: PatrolBeat; targetT: number; outTime: number } | null = null;
  let focus: Vec3 | null = null;
  let focusUntil = 0;
  let blamed: Watcher | null = null;
  let spotted = false;
  let startled = 0;
  let caught = false;
  let sweepPhase = 0;
  let walkingOut = true;
  let heard = 0;

  state.stateDuration = roll(def.schedule.firstBusy);
  state.pos ??= clone(def.position);

  function pace(clockMin: number): PaceBeat | undefined {
    return paces.find((b) => clockMin >= b.fromMin && clockMin < b.toMin);
  }

  function enter(next: WatcherStatus, duration: number): void {
    state.state = next;
    state.stateTime = 0;
    state.stateDuration = duration;
  }

  function goBusy(env: WatcherEnv): void {
    const { busy, lunchBusy } = def.schedule;
    const range = env.lunch && def.lunch === 'stay' && lunchBusy ? lunchBusy : busy;
    enter('busy', roll(range) * (env.lunch ? 1 : pace(env.clockMin)?.busyScale ?? 1));
  }

  function warn(kind: LookKind, duration: number, look: readonly [number, number], cue: WarningCue): void {
    pendingReason = 'schedule';
    pendingKind = kind;
    pendingLook = look;
    state.lookKind = kind;
    const warning = Math.max(MIN_WARNING_SEC, duration);
    enter('warning', warning);
    emit('watcherWarning', { watcherId: def.id, cue, lookKind: kind, duration: warning });
  }

  function beginScheduledWarning(env: WatcherEnv): void {
    const glance = def.schedule.glance;
    const chance = pace(env.clockMin)?.glanceChance ?? glance?.chance ?? 0;
    if (glance && !env.lunch && rng() < chance) warn('glance', glance.warning, glance.look, pickOne(rng, def.warningCues));
    else warn('regular', def.schedule.warning, def.schedule.look, pickOne(rng, def.warningCues));
  }

  function beginPatrolWarning(beat: PatrolBeat): void {
    queuedPatrol = null;
    patrolBeat = beat;
    warn('patrol', beat.warning, def.schedule.look, beat.cue);
  }

  function beginLook(reason: LookReason): void {
    if (pendingKind === 'patrol' && patrolBeat) {
      const beat = patrolBeat;
      const target = clamp(beat.toWaypoint, 0, def.awayPath.length - 1);
      const targetT = pathLength > 0 ? (segments.slice(0, target + 1).reduce((a, b) => a + b, 0) / pathLength) : 0;
      const outTime = (targetT * pathLength) / T.walkSpeed;
      patrol = { beat, targetT, outTime };
      enter('looking', 2 * outTime + beat.pause);
    } else {
      enter('looking', roll(pendingLook) + (reason === 'hit' ? T.hitLookBonus : 0));
    }
    state.lookReason = reason;
    state.lookKind = pendingKind;
    spotted = false;
    sweepPhase = rng() < 0.5 ? 0 : Math.PI;
    if (reason === 'schedule') focus = null;
    focusUntil = T.focusTime;
    emit('watcherLookStart', { watcherId: def.id, reason, lookKind: pendingKind });
    hooks.lookStarted(api);
  }

  function endLook(): void {
    emit('watcherLookEnd', { watcherId: def.id });
    state.lookReason = null;
    state.lookKind = null;
    state.seesPlayer = false;
    state.blamedId = null;
    state.pathT = 0;
    blamed = null;
    focus = null;
    spotted = false;
    patrol = null;
    patrolBeat = null;
    pendingReason = 'schedule';
    pendingKind = 'regular';
    hooks.lookEnded(api);
  }

  function leave(): void {
    enter('away', Infinity);
    walkingOut = true;
    pendingReason = 'schedule';
    pendingKind = 'regular';
    state.lookKind = null;
    focus = null;
    emit('watcherAway', { watcherId: def.id });
  }

  function advance(dt: number, env: WatcherEnv): void {
    state.stateTime += dt;
    for (let i = patrols.length - 1; i >= 0; i--) {
      if (env.clockMin >= patrols[i].atMin) {
        queuedPatrol = patrols[i];
        patrols.splice(i, 1);
      }
    }
    const lunchAway = def.lunch === 'away' && env.lunch;
    switch (state.state) {
      case 'busy':
        if (lunchAway) leave();
        else if (queuedPatrol) beginPatrolWarning(queuedPatrol);
        else if (state.stateTime >= state.stateDuration) beginScheduledWarning(env);
        break;
      case 'warning':
        if (lunchAway && pendingReason === 'schedule' && pendingKind !== 'patrol') leave();
        else if (state.stateTime >= state.stateDuration) beginLook(pendingReason);
        break;
      case 'looking':
        if (patrol) stepPatrol();
        if (state.stateTime >= state.stateDuration) {
          endLook();
          if (lunchAway) leave();
          else if (queuedPatrol) beginPatrolWarning(queuedPatrol);
          else goBusy(env);
        }
        break;
      case 'away': {
        const rate = pathLength > 0 ? T.walkSpeed / pathLength : Infinity;
        walkingOut = env.lunch;
        if (walkingOut) {
          state.pathT = Math.min(1, state.pathT + rate * dt);
        } else {
          state.pathT = Math.max(0, state.pathT - rate * dt);
          if (state.pathT === 0) {
            enter('busy', roll(def.schedule.firstBusy));
            emit('watcherReturn', { watcherId: def.id });
          }
        }
        break;
      }
    }
  }

  /** Patrol timeline: walk out to targetT, pause, walk back. */
  function stepPatrol(): void {
    if (!patrol) return;
    const t = state.stateTime;
    const back = t - patrol.outTime - patrol.beat.pause;
    walkingOut = back < 0;
    const walked = back < 0 ? Math.min(t, patrol.outTime) : Math.max(0, patrol.outTime - back);
    state.pathT = patrol.outTime > 0 ? (patrol.targetT * walked) / patrol.outTime : 0;
  }

  /** Writes the floor point at `t` along the path into state.pos and returns the walking yaw there. */
  function placeOnPath(t: number): number {
    const pos = state.pos ?? (state.pos = clone(def.position));
    let d = t * pathLength;
    for (let i = 0; i < segments.length; i++) {
      if (d <= segments[i] || i === segments.length - 1) {
        lerpTo(pos, path[i], path[i + 1], segments[i] > 0 ? clamp(d / segments[i], 0, 1) : 1);
        const yaw = yawTowards(path[i], path[i + 1]);
        return walkingOut ? yaw : wrapAngle(yaw + Math.PI);
      }
      d -= segments[i];
    }
    copyTo(pos, def.position);
    return def.busyYaw;
  }

  function updateHead(): void {
    const pos = state.pos ?? def.position;
    headNow.x = pos.x + headOffset.x;
    headNow.y = pos.y + headOffset.y;
    headNow.z = pos.z + headOffset.z;
  }

  function animate(dt: number, env: WatcherEnv): void {
    if (state.state === 'away') {
      const heading = placeOnPath(state.pathT);
      updateHead();
      state.bodyYaw = approachAngle(state.bodyYaw, heading, 8, dt);
      state.headYaw = approachAngle(state.headYaw, heading, 8, dt);
      state.headPitch = approach(state.headPitch, 0, T.pitchSpeed, dt);
      return;
    }
    if (patrol && state.state === 'looking' && !caught) {
      animatePatrol(dt, env, patrol);
      return;
    }
    if (state.pos) copyTo(state.pos, def.position);
    updateHead();

    let yaw = def.busyYaw;
    let pitch = def.busyPitch;
    let speed: number = T.headTurnSpeed;
    if (caught || state.state === 'looking') {
      const aim = caught
        ? env.playerEye
        : blamed
          ? blamed.head
          : focus && state.stateTime < focusUntil
            ? focus
            : def.lookAtPlayer
              ? env.playerEye
              : null;
      if (aim) {
        yaw = yawTowards(headNow, aim);
        pitch = pitchTowards(headNow, aim);
      } else {
        yaw = def.busyYaw + def.lookSweep * Math.sin((2 * Math.PI * state.stateTime) / T.sweepPeriod + sweepPhase);
        pitch = pitchTowards(headNow, env.playerEye);
      }
      if (caught || state.lookReason === 'hit') speed = T.headSnapSpeed;
    } else if (state.state === 'warning') {
      const reacting = pendingReason !== 'schedule' && focus !== null;
      const aim = reacting && focus ? focus : env.playerEye;
      const lookYaw = reacting || def.lookAtPlayer ? yawTowards(headNow, aim) : def.busyYaw;
      const k = T.warningPeek * state.warning;
      yaw = def.busyYaw + angleDelta(def.busyYaw, lookYaw) * k;
      pitch = mix(def.busyPitch, pitchTowards(headNow, aim), k);
    }

    state.headYaw = approachAngle(state.headYaw, yaw, speed, dt);
    state.headPitch = approach(state.headPitch, pitch, T.pitchSpeed, dt);
    const neck = angleDelta(def.busyYaw, state.headYaw);
    const bodyTarget = Math.abs(neck) > T.maxNeckYaw ? wrapAngle(state.headYaw - Math.sign(neck) * T.maxNeckYaw) : def.busyYaw;
    state.bodyYaw = approachAngle(state.bodyYaw, bodyTarget, T.bodyTurnSpeed, dt);
  }

  function animatePatrol(dt: number, env: WatcherEnv, p: NonNullable<typeof patrol>): void {
    const heading = placeOnPath(state.pathT);
    updateHead();
    const pausing = state.stateTime >= p.outTime && state.stateTime < p.outTime + p.beat.pause;
    const scan = Math.sin((2 * Math.PI * state.stateTime) / T.sweepPeriod + sweepPhase);
    const toPlayer = yawTowards(headNow, env.playerEye);
    const bodyYaw = pausing ? toPlayer : heading;
    let yaw = pausing ? toPlayer + p.beat.sweep * scan : heading + T.patrolWalkSweep * scan;
    if (focus && state.stateTime < focusUntil) yaw = yawTowards(headNow, focus);
    const neck = angleDelta(bodyYaw, yaw);
    if (Math.abs(neck) > T.maxNeckYaw) yaw = wrapAngle(bodyYaw + Math.sign(neck) * T.maxNeckYaw);
    state.bodyYaw = approachAngle(state.bodyYaw, bodyYaw, 6, dt);
    state.headYaw = approachAngle(state.headYaw, yaw, T.headTurnSpeed, dt);
    state.headPitch = approach(state.headPitch, pitchTowards(headNow, env.playerEye), T.pitchSpeed, dt);
  }

  function express(dt: number): void {
    state.warning = state.state === 'warning' ? clamp(state.stateTime / state.stateDuration, 0, 1) : 0;
    startled = Math.max(0, startled - dt);
    heard = Math.max(0, heard - T.hearingDecay * dt);
    state.alert = clamp(heard, 0, 1);
    let mood: WatcherMood = 'normal';
    let bubble: WatcherBubble | null = null;
    if (caught || blamed) {
      mood = 'angry';
      bubble = 'anger';
    } else if (startled > 0) {
      mood = 'surprised';
      bubble = 'question';
    } else if (state.state === 'warning') {
      if (pendingReason === 'schedule') {
        bubble = 'exclaim';
      } else {
        mood = 'suspicious';
        bubble = 'question';
      }
    } else if (state.state === 'looking') {
      if (spotted) {
        mood = state.lookReason === 'hit' ? 'angry' : 'surprised';
        bubble = 'exclaim';
      } else if (state.lookReason === 'hit') {
        mood = 'angry';
        bubble = 'anger';
      } else {
        mood = 'suspicious';
        bubble = state.lookReason === 'noise' ? 'question' : null;
      }
    } else if (state.state === 'busy' && heard >= T.hearingTwitch) {
      mood = 'suspicious';
    }
    state.mood = mood;
    state.bubble = bubble;
  }

  function disturb(reason: 'noise' | 'hit', pos: Vec3): boolean {
    if (caught || state.state === 'away') return false;
    if (reason === 'noise' && !def.reactsToNoise) return false;
    if (patrol || pendingKind === 'patrol') {
      // Already up and about: just glance at it.
      focus = clone(pos);
      focusUntil = state.stateTime + T.focusTime;
      return false;
    }
    if (state.state === 'looking') {
      state.stateDuration = Math.max(state.stateDuration, state.stateTime + T.noiseExtend);
      if (reason === 'hit') state.lookReason = 'hit';
      focus = clone(pos);
      focusUntil = state.stateTime + T.focusTime;
      return false;
    }
    const fresh = state.state === 'busy' || pendingReason === 'schedule';
    focus = clone(pos);
    heard = 0;
    if (reason === 'hit') {
      pendingKind = 'regular';
      pendingLook = def.schedule.look;
      beginLook('hit');
    } else if (state.state === 'busy') {
      pendingReason = 'noise';
      pendingKind = 'regular';
      pendingLook = def.schedule.look;
      state.lookKind = 'regular';
      enter('warning', T.noiseReaction);
    } else {
      pendingReason = 'noise';
      state.stateDuration = Math.max(MIN_WARNING_SEC, Math.min(state.stateDuration, state.stateTime + T.noiseReaction));
    }
    if (fresh) emit('watcherAlert', { watcherId: def.id, reason, pos: clone(pos) });
    return fresh;
  }

  const api: Watcher = {
    def,
    state,
    get present() {
      return state.state !== 'away';
    },
    get atDesk() {
      return state.state !== 'away' && state.pathT === 0;
    },
    get head() {
      return headNow;
    },

    step(dt, env) {
      if (env.running && !caught) advance(dt, env);
      animate(dt, env);
      express(dt);
    },

    disturb,

    hear(pos, loudness) {
      if (caught || state.state === 'away' || !def.reactsToNoise || loudness <= 0) return false;
      if (state.state === 'looking') return disturb('noise', pos);
      heard += loudness;
      return heard >= 1 ? disturb('noise', pos) : false;
    },

    blame(other) {
      blamed = other;
      state.blamedId = other.def.id;
      other.startle();
      express(0);
    },

    startle() {
      startled = T.startledTime;
      express(0);
    },

    markSpotted() {
      if (spotted) return false;
      spotted = true;
      return true;
    },

    catchPlayer() {
      caught = true;
      blamed = null;
      state.blamedId = null;
      express(0);
    },

    sees(p, occluders) {
      const { halfAngle, range } = def.view;
      return inViewCone(headNow, state.headYaw, state.headPitch, halfAngle, range, p) && lineOfSight(headNow, p, occluders, def.id);
    },
  };
  return api;
}

function approachAngle(current: number, target: number, maxSpeed: number, dt: number): number {
  const d = angleDelta(current, target);
  return wrapAngle(current + clamp(d * T.turnGain * dt, -maxSpeed * dt, maxSpeed * dt));
}

function approach(current: number, target: number, maxSpeed: number, dt: number): number {
  return current + clamp((target - current) * T.turnGain * dt, -maxSpeed * dt, maxSpeed * dt);
}

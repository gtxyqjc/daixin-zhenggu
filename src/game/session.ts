import { FIXED_DT, MAX_FRAME_DT, MAX_RESTING_PROJECTILES } from './constants';
import type { Emit } from './events';
import { isThrowSwipe, swipeToLaunch } from './launch';
import { mulberry32 } from './rng';
import { createNearMissTracker, createSuspicion, SUSPICION_TUNING } from './suspicion';
import { computeStars, createTaskTracker, initialTaskStates } from './tasks';
import {
  createPhysicsWorld,
  createProjectile,
  isInFlight,
  stepProjectile,
  type PhysicsEnv,
  type PhysicsSink,
  type Projectile,
} from './throwPhysics';
import type {
  GameEvent,
  HoldSpotDef,
  InputIntent,
  LevelDef,
  Misbehavior,
  NoiseSource,
  PlayerPose,
  Session,
  SessionState,
  SessionStats,
  SwipeInput,
  ThrowRejectReason,
  Vec3,
} from './types';
import { shapeAabb } from './geometry';
import { clamp, clone, dist } from './vec3';
import { createWatcher, initialWatcherState, type Occluder, type Watcher, type WatcherEnv } from './watchers';
import { fanSweepSign, fanYaw, windAt } from './wind';

export { addFanWind, fanYaw } from './wind';

/**
 * Level simulation: fixed 120 Hz steps fed by real frame time. The UI sends intents, the scene/HUD read
 * getState() and drainEvents(). Deterministic for a given level, seed and sequence of (update, intent) calls.
 *
 * Step order: clock -> fans/wind -> watchers -> hold/hand -> projectiles (physics events become game events,
 * noises and watcher reactions) -> sight and suspicion (spotted, near misses, caught).
 */

export const SESSION_TUNING = {
  /** Delay before the first noise pulse of a hold, as a fraction of the spot's noiseInterval. */
  firstHoldNoise: 0.6,
  /** Noise radius per m/s of impact (clamped) for rim/bin clanks and glass hits. */
  binNoise: { perSpeed: 0.7, min: 1, max: 3.5 },
  /** The thunk of a ball landing in a bin: one makes a nearby watcher twitch, a few in quick succession turn him. */
  scoreNoise: { perSpeed: 0.5, min: 1, max: 2.5 },
  glassNoise: { perSpeed: 0.7, min: 1.5, max: 4.5 },
  /** Hard bounces off desks and walls make a small noise. */
  thudSpeed: 3,
  thudRadius: 1.5,
  /** Noise radius when a ball hits a watcher's body collider. */
  bodyHitRadius: 2.5,
  /**
   * Loudness a watcher hears = weight * (1 - distance / radius); a watcher reacts once the sum reaches 1. Sudden
   * sounds (clanks, hits) usually trigger alone; a chip crunch at 卷王's distance needs about three.
   */
  noiseWeight: { hold: 1, hit: 2.5, bin: 2, bounce: 2.5 } satisfies Record<NoiseSource, number>,
  /** Backspin (rad/s) and random tumble range given to thrown items. */
  backspin: 10,
  tumble: 12,
  /**
   * 嫁祸 odds when the boss starts reacting to a noise or hit while a coworker is at their desk: one chance when
   * the source is closer to the coworker than to the player, plus one when the coworker is currently turned
   * around (looking guilty). Neither applies -> never framed.
   */
  frameCloser: 0.4,
  frameGuilty: 0.3,
} as const;

const T = SESSION_TUNING;

export function createInitialState(level: LevelDef): SessionState {
  const stats: Required<SessionStats> = {
    throws: 0,
    binScores: 0,
    swishes: 0,
    targetHits: 0,
    holdsCompleted: 0,
    rimIns: 0,
    longestScore: 0,
    spotted: 0,
    nearMisses: 0,
    maxSuspicion: 0,
    framed: 0,
  };
  return {
    levelId: level.id,
    phase: 'intro',
    time: 0,
    timeLeft: level.durationSec,
    clockMin: level.clock.startMin,
    dayProgress: 0,
    lunch: false,
    suspicion: 0,
    maxSuspicion: 0,
    pose: 'working',
    heldItem: level.items.limit === 0 ? null : level.items.kinds[0],
    ammo: level.items.limit,
    reload: 1,
    hold: null,
    holdProgress: Object.fromEntries(level.holdSpots.map((s) => [s.id, 0])),
    projectiles: [],
    watchers: level.watchers.map(initialWatcherState),
    wind: windAt(
      level.fans,
      level.fans.map((f) => fanYaw(f, 0)),
      level.fans.map(() => true),
      level.windProbe,
      { x: 0, y: 0, z: 0 },
    ),
    fans: level.fans.map((f) => ({ id: f.id, yaw: fanYaw(f, 0), on: true })),
    tasks: initialTaskStates(level),
    requiredDone: false,
    nearMisses: 0,
    stats,
    stars: null,
    starFlags: null,
    caughtBy: null,
    misbehavior: null,
    spottedBy: null,
  };
}

export function createSession(level: LevelDef, seed: number): Session {
  const rng = mulberry32(seed);
  const state = createInitialState(level);
  const stats = state.stats as Required<SessionStats>;
  const events: GameEvent[] = [];
  const spots = new Map(level.holdSpots.map((s) => [s.id, s]));
  const targets = new Map(level.targets.map((t) => [t.id, t]));

  const world = createPhysicsWorld(level);
  const occluders: Occluder[] = world.colliders.filter((c) => c.surface !== 'glass');
  const projectiles: Projectile[] = [];
  /** `${projectileId}:${watcherId}` pairs that already counted as a hit. */
  const watcherHits = new Set<string>();
  const fanYaws = state.fans.map((f) => f.yaw);
  const fansOn = state.fans.map((f) => f.on);
  const absent = new Set<string>();
  const physicsEnv: PhysicsEnv = { fanYaws, fansOn, absent };
  const sweepSigns = level.fans.map((f) => fanSweepSign(f, 0));
  const watcherEnv: WatcherEnv = { lunch: false, clockMin: level.clock.startMin, running: false, playerEye: level.player.eye };

  let acc = 0;
  let alpha = 0;
  let paused = false;
  let nextProjectileId = 1;
  let cooldownLeft = 0;
  let poseTimer = 0;
  let holdSpot: HoldSpotDef | null = null;
  let noiseTimer = 0;
  let lastHour = Math.floor(level.clock.startMin / 60);

  const emit: Emit = (type, payload) => {
    const e = { type, t: state.time, ...payload } as GameEvent;
    events.push(e);
    if ((e.type === 'binScore' || e.type === 'targetHit' || e.type === 'holdComplete') && state.phase === 'playing') {
      tasks.handle(
        e,
        Object.fromEntries(state.watchers.map((w) => [w.id, w.pathT])),
      );
      state.requiredDone = tasks.requiredDone;
      if (tasks.allDone) endLevel('won');
    }
  };

  const tasks = createTaskTracker(level, state.tasks, emit);
  const suspicion = createSuspicion(level.suspicion, state, emit);
  const nearMiss = createNearMissTracker(level.suspicion.nearMissWindow, state, emit);
  const watchers: Watcher[] = level.watchers.map((def, i) =>
    createWatcher(
      def,
      state.watchers[i],
      {
        emit,
        rng,
        lookStarted: (w) => nearMiss.lookStart(w.def.id, anyInFlight()),
        lookEnded: (w) => nearMiss.lookEnd(w.def.id),
      },
      level.beats,
    ),
  );
  const watcherById = new Map(watchers.map((w) => [w.def.id, w]));

  // -------------------------------------------------------------------------------------------------------------
  // Player

  function setPose(to: PlayerPose): void {
    if (state.pose === to) return;
    const from = state.pose;
    state.pose = to;
    state.misbehavior = misbehavior()?.activity ?? null;
    emit('poseChange', { from, to });
  }

  function misbehavior(): { activity: Misbehavior; factor: number } | null {
    switch (state.pose) {
      case 'holding':
        return { activity: 'holding', factor: SUSPICION_TUNING.holding };
      case 'throwing': {
        const sinceThrow = level.player.throwGrace - poseTimer;
        return { activity: 'throwing', factor: sinceThrow < SUSPICION_TUNING.followThrough ? SUSPICION_TUNING.throwing : SUSPICION_TUNING.crumpling };
      }
      case 'aiming':
        return { activity: 'throwing', factor: SUSPICION_TUNING.aiming };
      case 'working':
        return null;
    }
  }

  /** Where the player's hands are: on the hold spot while holding, else at the throw hand. */
  function handsPoint(): Vec3 {
    return holdSpot ? holdSpot.position : level.player.throwOrigin;
  }

  function anyInFlight(): boolean {
    return projectiles.some(isInFlight);
  }

  function releaseHands(): void {
    state.hold = null;
    holdSpot = null;
    setPose('working');
  }

  // -------------------------------------------------------------------------------------------------------------
  // Outcome

  function endLevel(phase: 'won' | 'timeUp'): void {
    if (state.phase !== 'playing') return;
    releaseHands();
    state.phase = phase;
    if (phase === 'won') {
      const flags = computeStars(level, state.tasks, state.maxSuspicion);
      state.starFlags = flags;
      state.stars = flags.filter(Boolean).length;
      emit('levelComplete', { stars: state.stars, starFlags: flags });
    } else {
      emit('timeUp', {});
    }
  }

  function catchPlayer(by: Watcher): void {
    if (state.phase !== 'playing') return;
    releaseHands();
    state.phase = 'caught';
    state.caughtBy = by.def.id;
    by.catchPlayer();
    emit('caught', { watcherId: by.def.id });
  }

  // -------------------------------------------------------------------------------------------------------------
  // Noise, hits and 嫁祸

  function noise(pos: Vec3, radius: number, source: NoiseSource, skipId: string | null = null): void {
    if (radius <= 0) return;
    emit('noise', { pos: clone(pos), radius, source });
    if (state.phase !== 'playing') return;
    for (const w of watchers) {
      if (w.def.id === skipId) continue;
      const d = dist(w.head, pos);
      if (d <= radius && w.hear(pos, T.noiseWeight[source] * (1 - d / radius))) maybeFrame(w, pos);
    }
  }

  /** A projectile hit a watcher (head target or body). Only the first contact per projectile and watcher counts. */
  function hitWatcher(projectileId: number, watcherId: string, pos: Vec3, radius: number): void {
    const key = `${projectileId}:${watcherId}`;
    if (watcherHits.has(key)) return;
    watcherHits.add(key);
    noise(pos, radius, 'hit', watcherId);
    const w = watcherById.get(watcherId);
    if (!w || state.phase !== 'playing') return;
    if (w.disturb('hit', pos) && maybeFrame(w, pos)) return;
    suspicion.spike(SUSPICION_TUNING.hitSpike * w.def.suspicionPerSec);
    if (state.suspicion >= 1) catchPlayer(w);
  }

  /** A watcher just started reacting to something at `pos`: the boss may blame a coworker. True if framed. */
  function maybeFrame(w: Watcher, pos: Vec3): boolean {
    if (w.def.kind !== 'boss') return false;
    const scapegoat = watchers.find((o) => o !== w && o.def.kind === 'coworker' && o.present);
    if (!scapegoat) return false;
    let chance = 0;
    if (dist(pos, scapegoat.head) < dist(pos, level.player.eye)) chance += T.frameCloser;
    if (scapegoat.state.state === 'looking') chance += T.frameGuilty;
    if (chance === 0 || rng() >= chance) return false;
    w.blame(scapegoat);
    stats.framed++;
    emit('framed', { watcherId: w.def.id, blamedWatcherId: scapegoat.def.id });
    return true;
  }

  function impactNoise(speed: number, n: { perSpeed: number; min: number; max: number }): number {
    return clamp(speed * n.perSpeed, n.min, n.max);
  }

  const physicsSink: PhysicsSink = (e, p) => {
    const projectileId = p.s.id;
    const playing = state.phase === 'playing';
    switch (e.type) {
      case 'bounce':
        emit('projectileBounce', {
          projectileId,
          surface: e.surface,
          pos: e.pos,
          normal: e.normal,
          impactSpeed: e.impactSpeed,
          colliderId: e.colliderId,
        });
        if (e.quiet) return;
        if (e.ownerId) hitWatcher(projectileId, e.ownerId, e.pos, T.bodyHitRadius);
        else if (e.surface === 'glass') noise(e.pos, impactNoise(e.impactSpeed, T.glassNoise), 'bounce');
        else if (e.surface === 'bin') noise(e.pos, impactNoise(e.impactSpeed, T.binNoise), 'bin');
        else if ((e.surface === 'desk' || e.surface === 'wall') && e.impactSpeed >= T.thudSpeed) noise(e.pos, T.thudRadius, 'bounce');
        return;
      case 'rim':
        emit('binRim', { projectileId, binId: e.binId, pos: e.pos, impactSpeed: e.impactSpeed });
        noise(e.pos, impactNoise(e.impactSpeed, T.binNoise), 'bin');
        return;
      case 'score':
        if (playing) {
          stats.binScores++;
          if (e.rimTouches === 0) stats.swishes++;
          else stats.rimIns++;
          stats.longestScore = Math.max(stats.longestScore, e.distance);
        }
        emit('binScore', { projectileId, binId: e.binId, rimTouches: e.rimTouches, distance: e.distance });
        noise(e.pos, impactNoise(e.speed, T.scoreNoise), 'bin');
        return;
      case 'target': {
        if (playing) stats.targetHits++;
        emit('targetHit', { projectileId, targetId: e.targetId, watcherId: e.watcherId, pos: e.pos, impactSpeed: e.impactSpeed });
        const target = targets.get(e.targetId);
        const radius = target?.noiseRadius ?? 0;
        if (e.watcherId && target?.kind === 'head') hitWatcher(projectileId, e.watcherId, e.pos, radius);
        else noise(e.pos, radius, 'hit');
        return;
      }
      case 'rest':
        emit('projectileRest', { projectileId, pos: e.pos, binId: e.binId });
        return;
    }
  };

  // -------------------------------------------------------------------------------------------------------------
  // Step

  function stepClock(dt: number): void {
    const { clock } = level;
    state.time += dt;
    state.timeLeft = Math.max(0, level.durationSec - state.time);
    state.dayProgress = Math.min(1, state.time / level.durationSec);
    state.clockMin = clock.startMin + (clock.endMin - clock.startMin) * state.dayProgress;

    const hour = Math.floor(state.clockMin / 60);
    if (hour > lastHour) {
      lastHour = hour;
      emit('clockHour', { hour });
    }
    const lunch = state.clockMin >= clock.lunchStartMin && state.clockMin < clock.lunchEndMin;
    if (lunch !== state.lunch) {
      state.lunch = lunch;
      emit(lunch ? 'lunchStart' : 'lunchEnd', {});
    }
    if (state.time >= level.durationSec) endLevel(state.requiredDone ? 'won' : 'timeUp');
  }

  function stepFans(): void {
    level.fans.forEach((def, i) => {
      const fan = state.fans[i];
      fan.yaw = fanYaw(def, state.time);
      fanYaws[i] = fan.yaw;
      fansOn[i] = fan.on;
    });
    windAt(level.fans, fanYaws, fansOn, level.windProbe, state.wind);
    level.fans.forEach((def, i) => {
      const sweep = fanSweepSign(def, state.time);
      if (sweep !== sweepSigns[i]) {
        sweepSigns[i] = sweep;
        emit('windChange', { fanId: def.id, wind: clone(state.wind) });
      }
    });
  }

  function stepWatchers(dt: number): void {
    watcherEnv.lunch = state.lunch;
    watcherEnv.clockMin = state.clockMin;
    watcherEnv.running = state.phase === 'playing';
    for (const w of watchers) w.step(dt, watcherEnv);
    absent.clear();
    // Patrols stay present: the body walks with the watcher. Only lunch absences drop the collider.
    for (const w of watchers) if (!w.present) absent.add(w.def.id);
    syncWatcherBodies();
  }

  /** Body colliders and head targets follow a walking watcher, so throws hit the person you can see. */
  function syncWatcherBodies(): void {
    for (const c of world.colliders) {
      if (!c.ownerId || c.shape.kind !== 'cylinder') continue;
      const w = watcherById.get(c.ownerId);
      const pos = w?.state.pos;
      if (!pos) continue;
      c.shape.cx = pos.x;
      c.shape.cz = pos.z;
      c.aabb = shapeAabb(c.shape);
    }
    for (const t of world.targets) {
      const id = t.def.watcherId;
      if (!id || t.def.kind !== 'head') continue;
      const w = watcherById.get(id);
      const pos = w?.state.pos;
      if (!pos) continue;
      t.shape.cx = t.def.center.x + (pos.x - w.def.position.x);
      t.shape.cz = t.def.center.z + (pos.z - w.def.position.z);
    }
  }

  function stepHold(dt: number): void {
    if (!state.hold || !holdSpot) return;
    const spot = holdSpot;
    state.hold.progress = Math.min(1, state.hold.progress + dt / spot.holdSec);
    state.holdProgress[spot.id] = state.hold.progress;
    if (spot.noiseRadius > 0) {
      noiseTimer -= dt;
      if (noiseTimer <= 0) {
        noiseTimer += spot.noiseInterval;
        noise(spot.position, spot.noiseRadius, 'hold');
      }
    }
    if (state.hold && state.hold.progress >= 1) {
      releaseHands();
      stats.holdsCompleted++;
      emit('holdComplete', { spotId: spot.id });
    }
  }

  function stepHand(dt: number): void {
    const { throwCooldown } = level.player;
    // Crumpling the next ball needs the hands: it pauses while holding a spot.
    if (!state.hold) cooldownLeft = Math.max(0, cooldownLeft - dt);
    state.reload = throwCooldown > 0 ? 1 - cooldownLeft / throwCooldown : 1;
    state.heldItem = cooldownLeft === 0 && !state.hold && state.ammo !== 0 ? level.items.kinds[0] : null;
    if (state.pose === 'throwing') {
      poseTimer -= dt;
      if (poseTimer <= 0) setPose('working');
    }
  }

  function stepProjectiles(dt: number): void {
    for (const p of projectiles) stepProjectile(world, p, dt, physicsEnv, physicsSink);
    let resting = projectiles.reduce((n, p) => n + (p.s.resting ? 1 : 0), 0);
    while (resting > MAX_RESTING_PROJECTILES) {
      const i = projectiles.findIndex((p) => p.s.resting);
      const [removed] = projectiles.splice(i, 1);
      state.projectiles.splice(i, 1);
      emit('projectileRemoved', { projectileId: removed.s.id });
      resting--;
    }
  }

  /** Who sees what: suspicion gain, spotted events, near misses and getting caught. */
  function stepSight(dt: number): void {
    const bad = misbehavior();
    const eye = level.player.eye;
    const hands = handsPoint();
    const flying = projectiles.filter(isInFlight);
    let gain = 0;
    let top: Watcher | null = null;
    let topRate = 0;
    nearMiss.step(bad !== null);

    for (const w of watchers) {
      const ws = w.state;
      const watching = ws.state === 'looking' && !ws.blamedId;
      ws.seesPlayer = watching && (w.sees(eye, occluders) || w.sees(hands, occluders));
      if (!watching) continue;
      if (ws.seesPlayer) nearMiss.firstSight(w.def.id, bad !== null);

      let rate = 0;
      let activity: Misbehavior | null = null;
      if (ws.seesPlayer && bad) {
        rate = w.def.suspicionPerSec * bad.factor;
        activity = bad.activity;
      } else if (flying.some((p) => w.sees(p.s.pos, occluders))) {
        rate = w.def.suspicionPerSec * SUSPICION_TUNING.projectile;
        activity = 'throwing';
      }
      if (!activity) continue;
      if (w.markSpotted()) {
        stats.spotted++;
        nearMiss.spotted(w.def.id);
        emit('spotted', { watcherId: w.def.id, activity });
      }
      gain += rate;
      if (rate > topRate) {
        topRate = rate;
        top = w;
      }
    }

    state.spottedBy = top?.def.id ?? null;
    suspicion.step(dt, gain, state.pose === 'working');
    if (state.suspicion >= 1 && top) catchPlayer(top);
  }

  function step(dt: number): void {
    if (state.phase === 'playing') stepClock(dt);
    stepFans();
    stepWatchers(dt);
    if (state.phase === 'playing') {
      stepHold(dt);
      stepHand(dt);
    }
    stepProjectiles(dt);
    if (state.phase === 'playing') stepSight(dt);
    else state.spottedBy = null;
  }

  // -------------------------------------------------------------------------------------------------------------
  // Intents

  function start(): void {
    if (state.phase !== 'intro') return;
    state.phase = 'playing';
    emit('levelStart', {});
  }

  function update(realDt: number): void {
    if (paused) return;
    acc += Math.min(Math.max(realDt, 0), MAX_FRAME_DT);
    while (acc >= FIXED_DT) {
      step(FIXED_DT);
      acc -= FIXED_DT;
    }
    alpha = acc / FIXED_DT;
  }

  /** Raises the hand. Also allowed during a throw's follow-through (the next press starts a new aim). */
  function aimStart(): void {
    if (state.phase === 'playing' && (state.pose === 'working' || state.pose === 'throwing')) setPose('aiming');
  }

  function aimCancel(): void {
    if (state.pose === 'aiming') setPose('working');
  }

  function throwRejectReason(swipe: SwipeInput): ThrowRejectReason | null {
    if (state.phase !== 'playing') return 'notPlaying';
    if (state.hold) return 'holding';
    if (cooldownLeft > 0) return 'cooldown';
    if (state.ammo === 0) return 'noAmmo';
    if (!isThrowSwipe(swipe)) return 'weakSwipe';
    return null;
  }

  function throwItem(swipe: SwipeInput): boolean {
    const reason = throwRejectReason(swipe);
    if (reason) {
      aimCancel();
      emit('throwRejected', { reason });
      return false;
    }

    const kind = level.items.kinds[0];
    const origin = clone(level.player.throwOrigin);
    const velocity = swipeToLaunch(swipe, level, kind);
    const h = Math.hypot(velocity.x, velocity.z) || 1;
    const tumble = (): number => (rng() - 0.5) * T.tumble;
    // Backspin around the horizontal axis perpendicular to the throw (velocity x up).
    const spin = {
      x: (-velocity.z / h) * T.backspin + tumble(),
      y: tumble(),
      z: (velocity.x / h) * T.backspin + tumble(),
    };
    const projectile = createProjectile(nextProjectileId++, kind, origin, velocity, spin);
    projectiles.push(projectile);
    state.projectiles.push(projectile.s);
    if (state.ammo !== null) state.ammo--;
    cooldownLeft = level.player.throwCooldown;
    state.reload = cooldownLeft > 0 ? 0 : 1;
    state.heldItem = null;
    stats.throws++;
    poseTimer = level.player.throwGrace;
    setPose('throwing');
    emit('throw', { projectileId: projectile.s.id, kind, origin, velocity });
    return true;
  }

  function holdStart(spotId: string): boolean {
    const spot = spots.get(spotId);
    if (state.phase !== 'playing' || state.hold || !spot || state.holdProgress[spot.id] >= 1) return false;
    holdSpot = spot;
    state.hold = { spotId, progress: spot.persistProgress ? state.holdProgress[spot.id] : 0 };
    noiseTimer = spot.noiseInterval * T.firstHoldNoise;
    setPose('holding');
    emit('holdStart', { spotId });
    return true;
  }

  function holdEnd(): void {
    if (!state.hold || !holdSpot) return;
    const spot = holdSpot;
    const progress = spot.persistProgress ? state.hold.progress : 0;
    state.holdProgress[spot.id] = progress;
    releaseHands();
    emit('holdCancel', { spotId: spot.id, progress });
  }

  function clockOut(): boolean {
    if (state.phase !== 'playing' || !state.requiredDone) return false;
    endLevel('won');
    return true;
  }

  function dispatch(intent: InputIntent): void {
    switch (intent.type) {
      case 'aimStart':
        return aimStart();
      case 'aimCancel':
        return aimCancel();
      case 'throw':
        throwItem(intent.swipe);
        return;
      case 'holdStart':
        holdStart(intent.spotId);
        return;
      case 'holdEnd':
        return holdEnd();
      case 'clockOut':
        clockOut();
        return;
    }
  }

  return {
    level,
    seed,
    get alpha() {
      return alpha;
    },
    get paused() {
      return paused;
    },
    start,
    update,
    aimStart,
    aimCancel,
    throwItem,
    holdStart,
    holdEnd,
    clockOut,
    dispatch,
    drainEvents: () => events.splice(0, events.length),
    getState: () => state,
    pause: () => {
      paused = true;
    },
    resume: () => {
      paused = false;
    },
  };
}

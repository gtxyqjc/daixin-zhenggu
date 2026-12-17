import { beforeAll, describe, expect, it } from 'vitest';
import { ITEM_SPECS, MAX_RESTING_PROJECTILES } from '../src/game/constants';
import { validateLevel } from '../src/game/level';
import { level01 } from '../src/game/levels/level01';
import { createSession } from '../src/game/session';
import { SUSPICION_TUNING } from '../src/game/suspicion';
import { computeStars } from '../src/game/tasks';
import type { GameEvent, LevelDef, Session, SwipeInput } from '../src/game/types';
import { angleDelta, vec3 as v, yawTowards } from '../src/game/vec3';
import { calmLevel01, FRAME, makeTestLevel, ofType, run, searchSwipes, testWatcher } from './helpers';

const flick = { dx: 0, dy: 0.35, durationMs: 160 };

/** Runs frames until `done()` (checked before each frame) or `max` seconds pass. */
function runUntil(session: Session, done: () => boolean, max = 30): GameEvent[] {
  const events: GameEvent[] = [];
  for (let t = 0; t < max && !done(); t += FRAME) {
    session.update(FRAME);
    events.push(...session.drainEvents());
  }
  if (!done()) throw new Error('condition not reached');
  return events;
}

function started(level: LevelDef, seed: number): Session {
  const s = createSession(level, seed);
  s.start();
  s.drainEvents();
  return s;
}

describe('level01', () => {
  it('is a valid level', () => {
    expect(validateLevel(level01)).toEqual([]);
  });
});

describe('session basics', () => {
  it('starts, advances the clock and keeps alpha in [0, 1)', () => {
    const session = createSession(level01, 42);
    expect(session.getState().phase).toBe('intro');
    session.start();
    expect(session.drainEvents().map((e) => e.type)).toEqual(['levelStart']);
    run(session, 1);
    const state = session.getState();
    expect(state.phase).toBe('playing');
    expect(state.clockMin).toBeGreaterThan(level01.clock.startMin);
    expect(session.alpha).toBeGreaterThanOrEqual(0);
    expect(session.alpha).toBeLessThan(1);
  });

  it('runs the workday: hourly ticks, lunch, and timeUp at 18:00 without the required tasks', () => {
    const session = createSession(level01, 3);
    session.start();
    const events = run(session, level01.durationSec + 1);
    expect(ofType(events, 'clockHour').map((e) => e.hour)).toEqual([10, 11, 12, 13, 14, 15, 16, 17, 18]);
    const types = events.map((e) => e.type);
    expect(types).toContain('lunchStart');
    expect(types).toContain('lunchEnd');
    expect(types.filter((t) => t === 'timeUp')).toHaveLength(1);
    const state = session.getState();
    expect(state.phase).toBe('timeUp');
    expect(state.dayProgress).toBe(1);
    expect(state.stars).toBeNull();
  });

  it('is deterministic for the same seed and inputs', () => {
    const play = (seed: number) => {
      const s = createSession(level01, seed);
      s.start();
      let frame = 0;
      const events = run(s, 20, () => {
        frame++;
        if (frame === 30) s.aimStart();
        if (frame === 40) s.throwItem({ dx: -0.09, dy: 0.3, durationMs: 180 });
        if (frame === 200) s.holdStart('chips');
        if (frame === 260) s.holdEnd();
        if (frame === 400) s.throwItem({ dx: 0.17, dy: 0.42, durationMs: 160 });
      });
      return JSON.stringify({ events, state: s.getState() });
    };
    expect(play(7)).toEqual(play(7));
    expect(play(7)).not.toEqual(play(8));
  });

  it('throws a paper ball that lands and rests on the floor', () => {
    const session = started(calmLevel01, 1);
    expect(session.throwItem(flick)).toBe(true);
    const events = run(session, 4);
    const [thrown] = ofType(events, 'throw');
    expect(thrown).toMatchObject({ projectileId: 1, kind: 'paper' });
    expect(ofType(events, 'projectileRest')).toHaveLength(1);
    const [ball] = session.getState().projectiles;
    expect(ball.resting).toBe(true);
    expect(ball.pos.y).toBeCloseTo(ITEM_SPECS.paper.radius, 3);
    expect(ball.pos.z).toBeLessThan(level01.player.throwOrigin.z);
    expect(session.getState().stats.throws).toBe(1);
  });

  it('rejects throws before start, while holding, during cooldown, for weak swipes and without ammo', () => {
    const session = createSession(makeTestLevel({ items: { kinds: ['paper'], limit: 1 } }), 1);
    const rejected = () => ofType(session.drainEvents(), 'throwRejected').map((e) => e.reason);
    expect(session.throwItem(flick)).toBe(false);
    session.start();
    session.holdStart('spot');
    expect(session.throwItem(flick)).toBe(false);
    session.holdEnd();
    expect(session.throwItem({ dx: 0, dy: 0.02, durationMs: 100 })).toBe(false);
    expect(session.throwItem(flick)).toBe(true);
    expect(session.throwItem(flick)).toBe(false);
    expect(rejected()).toEqual(['notPlaying', 'holding', 'weakSwipe', 'cooldown']);

    run(session, level01.player.throwCooldown + 0.1);
    expect(session.getState().ammo).toBe(0);
    expect(session.getState().heldItem).toBeNull();
    expect(session.throwItem(flick)).toBe(false);
    expect(rejected()).toEqual(['noAmmo']);
  });

  it(`keeps at most ${MAX_RESTING_PROJECTILES} resting balls`, () => {
    const session = started(makeTestLevel(), 1);
    const events: GameEvent[] = [];
    for (let i = 0; i < MAX_RESTING_PROJECTILES + 3; i++) {
      expect(session.throwItem({ dx: 0.02 * (i - 7), dy: 0.15, durationMs: 250 })).toBe(true);
      events.push(...run(session, level01.player.throwCooldown + 0.1));
    }
    events.push(...run(session, 4));
    const state = session.getState();
    expect(state.projectiles.filter((p) => p.resting)).toHaveLength(MAX_RESTING_PROJECTILES);
    expect(ofType(events, 'projectileRemoved').map((e) => e.projectileId)).toEqual([1, 2, 3]);
  });
});

describe('suspicion', () => {
  it('holding chips while 卷王 looks raises suspicion until caught', () => {
    const session = started(level01, 4);
    const state = session.getState();
    const jw = () => state.watchers.find((w) => w.id === 'juanwang')!;
    runUntil(session, () => jw().seesPlayer);
    expect(session.holdStart('chips')).toBe(true);
    const events = run(session, 3);
    expect(ofType(events, 'spotted')[0]).toMatchObject({ watcherId: 'juanwang', activity: 'holding' });
    expect(ofType(events, 'suspicionDanger').map((e) => [e.threshold, e.rising])).toEqual([
      [0.5, true],
      [0.8, true],
    ]);
    expect(ofType(events, 'caught')).toEqual([expect.objectContaining({ watcherId: 'juanwang' })]);
    expect(state.phase).toBe('caught');
    expect(state.caughtBy).toBe('juanwang');
    expect(state.suspicion).toBe(1);
    expect(state.hold).toBeNull();
    expect(jw().mood).toBe('angry');
    expect(state.holdProgress.chips).toBeLessThan(1);
  });

  it('letting go just before his eyes land on you is a near miss; letting go early is not', () => {
    const play = (releaseWhen: 'warning' | 'looking') => {
      const session = started(level01, 2);
      const state = session.getState();
      const jw = () => state.watchers.find((w) => w.id === 'juanwang')!;
      const boss = () => state.watchers.find((w) => w.id === 'boss')!;
      runUntil(session, () => jw().state === 'warning' && boss().state === 'busy');
      session.holdStart('chips');
      if (releaseWhen === 'looking') runUntil(session, () => jw().state === 'looking');
      session.holdEnd();
      const events = runUntil(session, () => jw().seesPlayer);
      expect(state.suspicion).toBe(0);
      return ofType([...events, ...run(session, 0.5)], 'nearMiss');
    };
    expect(play('looking')).toEqual([expect.objectContaining({ watcherId: 'juanwang', count: 1 })]);
    expect(play('warning')).toEqual([]);
  });

  it('suspicion decays after a delay while the player is just working', () => {
    const level = makeTestLevel({
      watchers: [testWatcher('cam', v(0, 2, -6), { schedule: { busy: [500, 500], firstBusy: [0.2, 0.2], warning: 0.6, look: [30, 30] } })],
    });
    const session = started(level, 1);
    const state = session.getState();
    runUntil(session, () => state.watchers[0].seesPlayer);
    session.aimStart();
    run(session, 0.4);
    session.aimCancel();
    const peak = state.suspicion;
    expect(peak).toBeGreaterThan(0.2);
    run(session, level.suspicion.decayDelay - 0.2);
    expect(state.suspicion).toBe(peak);
    run(session, 3);
    expect(state.suspicion).toBeLessThan(peak - 0.1);
    expect(state.maxSuspicion).toBe(peak);
  });

  it('a throw keeps the hands busy crumpling the next ball: seen at full rate, then at the crumpling rate', () => {
    const level = makeTestLevel({
      watchers: [testWatcher('cam', v(0, 2, -6), { schedule: { busy: [500, 500], firstBusy: [0.2, 0.2], warning: 0.6, look: [30, 30] } })],
    });
    const session = started(level, 1);
    const state = session.getState();
    runUntil(session, () => state.watchers[0].seesPlayer);
    session.throwItem(flick);
    const { throwGrace, throwCooldown } = level.player;
    run(session, SUSPICION_TUNING.followThrough);
    const followThrough = state.suspicion;
    run(session, 0.5);
    const crumpleRate = (state.suspicion - followThrough) / 0.5;
    expect(followThrough / SUSPICION_TUNING.followThrough).toBeCloseTo(SUSPICION_TUNING.throwing, 1);
    expect(crumpleRate).toBeCloseTo(SUSPICION_TUNING.crumpling, 1);
    expect(state.pose).toBe('throwing');
    expect(state.heldItem).toBeNull();
    run(session, Math.max(throwGrace, throwCooldown));
    expect(state.pose).toBe('working');
    expect(state.reload).toBe(1);
    expect(state.heldItem).toBe('paper');
  });

  it('crumpling pauses while holding a spot', () => {
    const session = started(makeTestLevel({ holdSpots: [{ ...makeTestLevel().holdSpots[0], holdSec: 5 }] }), 1);
    const state = session.getState();
    session.throwItem(flick);
    run(session, 0.3);
    const reload = state.reload;
    session.holdStart('spot');
    run(session, 1);
    expect(state.reload).toBe(reload);
    session.holdEnd();
    run(session, 0.2);
    expect(state.reload).toBeGreaterThan(reload);
  });

  describe('hitting the boss', () => {
    const bossAt = v(0.6, 1.3, -5);
    const level = makeTestLevel({
      bins: [],
      watchers: [
        testWatcher('boss', bossAt, { kind: 'boss', reactsToNoise: true }),
        testWatcher('jw', v(0.15, 1.2, -4.5), { kind: 'coworker', busyYaw: 0 }),
      ],
      targets: [{ id: 'bossHead', kind: 'head', label: 'boss', center: bossAt, radius: 0.16, watcherId: 'boss', noiseRadius: 0 }],
    });
    let swipe: SwipeInput;
    beforeAll(() => {
      swipe = searchSwipes(level, { target: 'bossHead' })[0].swipe;
    });

    it('makes him look at once and spikes suspicion, unless he blames 卷王 (framed)', () => {
      let framed = 0;
      let blamedPlayer = 0;
      for (let seed = 1; seed <= 24; seed++) {
        const session = started(level, seed);
        session.throwItem(swipe);
        const events = runUntil(session, () => session.getState().stats.targetHits > 0, 3);
        const state = session.getState();
        const boss = state.watchers[0];
        expect(boss.state).toBe('looking');
        expect(boss.lookReason).toBe('hit');
        expect(ofType(events, 'watcherAlert')).toEqual([expect.objectContaining({ watcherId: 'boss', reason: 'hit' })]);
        if (ofType(events, 'framed').length) {
          framed++;
          expect(ofType(events, 'framed')[0]).toMatchObject({ watcherId: 'boss', blamedWatcherId: 'jw' });
          expect(boss.blamedId).toBe('jw');
          expect(state.watchers[1].mood).toBe('surprised');
          run(session, 2);
          expect(state.maxSuspicion).toBe(0);
          expect(state.stats.framed).toBe(1);
        } else {
          blamedPlayer++;
          expect(state.suspicion).toBeGreaterThanOrEqual(0.18 - 1e-9);
          expect(state.stats.framed).toBe(0);
        }
      }
      expect(framed).toBeGreaterThan(0);
      expect(blamedPlayer).toBeGreaterThan(0);
    });
  });
});

describe('tasks and outcome', () => {
  const level = makeTestLevel();
  let score: SwipeInput;
  let cup: SwipeInput;
  beforeAll(() => {
    score = searchSwipes(level, { bin: 'bin' })[0].swipe;
    cup = searchSwipes(level, { target: 'cup' })[0].swipe;
  });

  function scoreAndHold(session: Session): GameEvent[] {
    expect(session.throwItem(score)).toBe(true);
    const events = run(session, 3);
    expect(session.holdStart('spot')).toBe(true);
    return [...events, ...run(session, 1.2)];
  }

  it('required tasks unlock clocking out with stars per the rules', () => {
    const session = started(level, 1);
    expect(session.clockOut()).toBe(false);
    const events = scoreAndHold(session);
    expect(ofType(events, 'binScore')).toEqual([expect.objectContaining({ binId: 'bin' })]);
    expect(ofType(events, 'taskProgress').map((e) => e.taskId)).toEqual(['score', 'hold']);
    expect(ofType(events, 'taskComplete').map((e) => e.taskId)).toEqual(['score', 'hold']);
    expect(ofType(events, 'allRequiredDone')).toHaveLength(1);
    const state = session.getState();
    expect(state.requiredDone).toBe(true);
    expect(state.phase).toBe('playing');

    expect(session.clockOut()).toBe(true);
    expect(state.phase).toBe('won');
    expect(state.starFlags).toEqual([true, true, false]);
    expect(state.stars).toBe(2);
    expect(ofType(session.drainEvents(), 'levelComplete')).toEqual([expect.objectContaining({ stars: 2, starFlags: [true, true, false] })]);
  });

  it('finishing every task, hidden included, wins at once with 3 stars', () => {
    const session = started(level, 2);
    expect(session.throwItem(cup)).toBe(true);
    const events = run(session, 3);
    expect(ofType(events, 'taskComplete')).toEqual([expect.objectContaining({ taskId: 'hidden', hidden: true })]);
    events.push(...scoreAndHold(session));
    const state = session.getState();
    expect(state.phase).toBe('won');
    expect(state.stars).toBe(3);
    const types = events.map((e) => e.type);
    expect(types.indexOf('allRequiredDone')).toBeLessThan(types.indexOf('levelComplete'));
  });

  it('wins at 18:00 when the required tasks are done', () => {
    const session = started({ ...level, durationSec: 8 }, 3);
    const events = scoreAndHold(session);
    expect(session.getState().phase).toBe('playing');
    events.push(...run(session, 5));
    expect(session.getState().phase).toBe('won');
    expect(ofType(events, 'levelComplete')).toHaveLength(1);
    expect(ofType(events, 'timeUp')).toHaveLength(0);
  });

  it('star 2 needs max suspicion at or below the rule; star 3 needs its tasks', () => {
    const states = level.tasks.map((t) => ({ id: t.id, label: t.label, kind: t.kind, hidden: t.hidden, done: !t.hidden, progress: 1, target: 1 }));
    expect(computeStars(level, states, 0.5)).toEqual([true, true, false]);
    expect(computeStars(level, states, 0.51)).toEqual([true, false, false]);
    states[2].done = true;
    expect(computeStars(level, states, 0)).toEqual([true, true, true]);
  });

  it('a watcher that turns toward a busy player sees nothing to report', () => {
    const watching = makeTestLevel({
      watchers: [testWatcher('cam', v(0, 2, -6), { schedule: { busy: [500, 500], firstBusy: [0.5, 0.5], warning: 0.3, look: [2, 2] } })],
    });
    const session = started(watching, 1);
    const state = session.getState();
    run(session, 1.5);
    expect(state.watchers[0].seesPlayer).toBe(true);
    expect(Math.abs(angleDelta(state.watchers[0].headYaw, yawTowards(v(0, 2, -6), level01.player.eye)))).toBeLessThan(0.05);
    expect(state.suspicion).toBe(0);
    expect(state.spottedBy).toBeNull();
    session.aimStart();
    run(session, 0.2);
    expect(state.spottedBy).toBe('cam');
    expect(state.misbehavior).toBe('throwing');
    expect(state.suspicion).toBeGreaterThan(0);
  });
});

import { describe, expect, it } from 'vitest';
import { FIXED_DT, MIN_WARNING_SEC } from '../src/game/constants';
import type { Emit } from '../src/game/events';
import { shapeAabb, shapeOf } from '../src/game/geometry';
import { validateLevel } from '../src/game/level';
import { level01 } from '../src/game/levels/level01';
import { mulberry32 } from '../src/game/rng';
import { createSession } from '../src/game/session';
import type { Collider, GameEvent, Surface, WatcherDef } from '../src/game/types';
import { dist, distXZ, rotateY, vec3 as v, yawTowards } from '../src/game/vec3';
import { createWatcher, initialWatcherState, inViewCone, lineOfSight, type Occluder, type WatcherEnv } from '../src/game/watchers';
import { makeTestLevel, ofType, run, testWatcher } from './helpers';

const eye = level01.player.eye;
const eps = 2 * FIXED_DT;
const { clock, durationSec } = level01;
const clockToSec = (min: number) => ((min - clock.startMin) / (clock.endMin - clock.startMin)) * durationSec;

function occluder(c: Collider): Occluder {
  const shape = shapeOf(c);
  return { shape, aabb: shapeAabb(shape), ownerId: null };
}

function standalone(def: WatcherDef) {
  const events: GameEvent[] = [];
  const emit: Emit = (type, payload) => events.push({ type, t: 0, ...payload } as GameEvent);
  const state = initialWatcherState(def);
  const watcher = createWatcher(def, state, { emit, rng: mulberry32(1), lookStarted: () => {}, lookEnded: () => {} });
  const env: WatcherEnv = { lunch: false, clockMin: clock.startMin, running: true, playerEye: eye };
  const step = (seconds: number) => {
    for (let t = 0; t < seconds - 1e-9; t += FIXED_DT) watcher.step(FIXED_DT, env);
  };
  return { watcher, state, events, step };
}

describe('watcher schedule', () => {
  it('cycles busy -> warning -> looking -> busy within the schedule bounds', () => {
    for (const seed of [1, 2, 3]) {
      const session = createSession(level01, seed);
      session.start();
      const events = run(session, clockToSec(clock.lunchStartMin) - 1);
      for (const def of level01.watchers) {
        const mine = events.filter(
          (e) => (e.type === 'watcherWarning' || e.type === 'watcherLookStart' || e.type === 'watcherLookEnd') && e.watcherId === def.id,
        );
        let lastEnd = 0;
        let cycles = 0;
        const kinds = new Set<string>();
        for (let i = 0; i + 2 < mine.length; i += 3) {
          const [warn, look, end] = mine.slice(i, i + 3);
          if (warn.type !== 'watcherWarning') throw new Error(`expected a warning, got ${warn.type}`);
          expect([look.type, end.type]).toEqual(['watcherLookStart', 'watcherLookEnd']);
          const glance = warn.lookKind === 'glance' ? def.schedule.glance! : null;
          const [lo, hi] = cycles === 0 ? def.schedule.firstBusy : def.schedule.busy;
          expect(warn.t - lastEnd).toBeGreaterThanOrEqual(lo - eps);
          expect(warn.t - lastEnd).toBeLessThanOrEqual(hi + eps);
          const warning = glance?.warning ?? def.schedule.warning;
          expect(warn.duration).toBe(warning);
          expect(warning).toBeGreaterThanOrEqual(MIN_WARNING_SEC);
          expect(Math.abs(look.t - warn.t - warning)).toBeLessThanOrEqual(eps);
          const [lookLo, lookHi] = glance?.look ?? def.schedule.look;
          expect(end.t - look.t).toBeGreaterThanOrEqual(lookLo - eps);
          expect(end.t - look.t).toBeLessThanOrEqual(lookHi + eps);
          expect(def.warningCues).toContain(warn.cue);
          kinds.add(warn.lookKind ?? '?');
          lastEnd = end.t;
          cycles++;
        }
        expect(cycles).toBeGreaterThanOrEqual(3);
        expect(kinds.has('regular')).toBe(true);
      }
    }
  });

  it('both level01 watchers can see the player when they look (through the boss office doorway too)', () => {
    const session = createSession(level01, 6);
    session.start();
    const state = session.getState();
    const seen = new Set<string>();
    run(session, 40, () => state.watchers.forEach((w) => w.seesPlayer && seen.add(w.id)));
    expect([...seen].sort()).toEqual(['boss', 'juanwang']);
  });

  it('shows a warning bubble, then turns its head toward the player while looking', () => {
    const jw = level01.watchers.find((w) => w.id === 'juanwang')!;
    const def: WatcherDef = { ...jw, schedule: { ...jw.schedule, glance: undefined } };
    const { state, step, watcher } = standalone(def);
    while (state.state === 'busy') step(FIXED_DT);
    expect(state.state).toBe('warning');
    step(def.schedule.warning / 2);
    expect(state.bubble).toBe('exclaim');
    expect(state.warning).toBeGreaterThan(0);
    step(def.schedule.warning + 1);
    expect(state.state).toBe('looking');
    expect(Math.abs(state.headYaw - yawTowards(def.head, eye))).toBeLessThan(0.05);
    // The neck twists at most so far; the body swivels the rest of the way.
    expect(Math.abs(state.bodyYaw - def.busyYaw)).toBeGreaterThan(1);
    expect(watcher.sees(eye, [])).toBe(true);
  });

  it('glances are short checks with a short but readable telegraph', () => {
    const jw = level01.watchers.find((w) => w.id === 'juanwang')!;
    const glance = { chance: 1, warning: 0.3, look: [0.7, 1.1] as [number, number] };
    const { state, events, step } = standalone({ ...jw, schedule: { ...jw.schedule, glance } });
    while (state.state === 'busy') step(FIXED_DT);
    expect(state.lookKind).toBe('glance');
    expect(ofType(events, 'watcherWarning')[0]).toMatchObject({ lookKind: 'glance', duration: MIN_WARNING_SEC });
    step(MIN_WARNING_SEC + FIXED_DT);
    expect(state.state).toBe('looking');
    expect(state.stateDuration).toBeGreaterThanOrEqual(0.7);
    expect(state.stateDuration).toBeLessThanOrEqual(1.1);
    const watchers = level01.watchers.map((w) => (w.id === 'juanwang' ? { ...jw, schedule: { ...jw.schedule, glance } } : w));
    expect(validateLevel({ ...level01, watchers })).toEqual([`watcher "juanwang" has a warning shorter than ${MIN_WARNING_SEC}s`]);
  });

  it('uses the lunch busy range for watchers that stay, and scales busy phases during pace beats', () => {
    const lunchStart = clockToSec(clock.lunchStartMin);
    const lunchEnd = clockToSec(clock.lunchEndMin);
    const pace = level01.beats!.find((b) => b.kind === 'pace')!;
    if (pace.kind !== 'pace') throw new Error('expected a pace beat');
    const paceFrom = clockToSec(pace.fromMin);
    const jw = level01.watchers.find((w) => w.id === 'juanwang')!;
    const boss = level01.watchers.find((w) => w.id === 'boss')!;
    const atLunch: number[] = [];
    const late: number[] = [];
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const session = createSession(level01, seed);
      session.start();
      const events = run(session, level01.durationSec - 1);
      // Busy stretch = from a look's end to the next scheduled warning (no player noise in this run).
      const lastEnd = new Map<string, number>();
      for (const e of events) {
        if (e.type === 'watcherLookEnd') lastEnd.set(e.watcherId, e.t);
        if (e.type === 'watcherAway') lastEnd.delete(e.watcherId);
        if (e.type !== 'watcherWarning' || !lastEnd.has(e.watcherId)) continue;
        const from = lastEnd.get(e.watcherId)!;
        if (e.watcherId === 'juanwang' && from > lunchStart && e.t < lunchEnd) atLunch.push(e.t - from);
        if (e.watcherId === 'boss' && from > paceFrom && e.lookKind !== 'patrol') late.push(e.t - from);
        lastEnd.delete(e.watcherId);
      }
    }
    expect(atLunch.length).toBeGreaterThan(0);
    for (const length of atLunch) expect(length).toBeGreaterThanOrEqual(jw.schedule.lunchBusy![0] - eps);
    expect(late.length).toBeGreaterThan(5);
    for (const length of late) expect(length).toBeLessThanOrEqual(boss.schedule.busy[1] * pace.busyScale + eps);
  });
});

describe('patrol', () => {
  it('at 15:00 the boss walks out to his doorway watching the office, then walks back', () => {
    const patrol = level01.beats!.find((b) => b.kind === 'patrol')!;
    if (patrol.kind !== 'patrol') throw new Error('expected a patrol beat');
    const bossDef = level01.watchers.find((w) => w.id === 'boss')!;
    const doorway = bossDef.awayPath[patrol.toWaypoint];
    const session = createSession(level01, 2);
    session.start();
    const state = session.getState();
    const boss = state.watchers.find((w) => w.id === 'boss')!;
    run(session, clockToSec(patrol.atMin) - 0.5);

    let closest = Infinity;
    let sawPlayerAway = false;
    let pathMax = 0;
    let patrolling = false;
    let after: { state: string; pathT: number; atDesk: number } | null = null;
    const events = run(session, 20, () => {
      if (boss.lookKind === 'patrol' && boss.state === 'looking') {
        patrolling = true;
        closest = Math.min(closest, distXZ(boss.pos!, doorway));
        pathMax = Math.max(pathMax, boss.pathT);
        if (boss.seesPlayer && boss.pathT > 0.3) sawPlayerAway = true;
      } else if (patrolling && !after) {
        after = { state: boss.state, pathT: boss.pathT, atDesk: distXZ(boss.pos!, bossDef.position) };
      }
    });
    const warn = ofType(events, 'watcherWarning').find((e) => e.lookKind === 'patrol');
    expect(warn).toMatchObject({ watcherId: 'boss', cue: patrol.cue, duration: patrol.warning });
    expect(ofType(events, 'watcherLookStart').find((e) => e.lookKind === 'patrol')?.t).toBeCloseTo(warn!.t + patrol.warning, 1);
    expect(closest).toBeLessThan(0.01);
    expect(pathMax).toBeGreaterThan(0.5);
    expect(sawPlayerAway).toBe(true);
    // Then back at the desk and busy again.
    expect(after).toEqual({ state: 'busy', pathT: 0, atDesk: 0 });
  });
});

describe('view cone', () => {
  const head = v(0.5, 1.2, -4.5);
  const yaw = yawTowards(head, eye);

  it('sees inside the cone and within range only', () => {
    expect(inViewCone(head, yaw, 0, 0.6, 7, eye)).toBe(true);
    const offset = (angle: number) => {
      const d = rotateY(v(eye.x - head.x, 0, eye.z - head.z), angle);
      return v(head.x + d.x, eye.y, head.z + d.z);
    };
    expect(inViewCone(head, yaw, 0, 0.6, 7, offset(0.5))).toBe(true);
    expect(inViewCone(head, yaw, 0, 0.6, 7, offset(0.7))).toBe(false);
    expect(inViewCone(head, yaw, 0, 0.6, dist(head, eye) - 0.1, eye)).toBe(false);
    expect(inViewCone(head, yaw, -1, 0.6, 7, eye)).toBe(false);
  });

  it('line of sight is blocked by opaque boxes', () => {
    const wall = occluder({ id: 'w', shape: 'box', center: v(0.3, 1.2, -2), half: v(1, 0.5, 0.05), surface: 'desk', prop: 'none' });
    const post = occluder({ id: 'p', shape: 'cylinder', base: v(3, 0, -2), radius: 0.3, height: 2, surface: 'desk', prop: 'none' });
    expect(lineOfSight(head, eye, [])).toBe(true);
    expect(lineOfSight(head, eye, [wall])).toBe(false);
    expect(lineOfSight(head, eye, [post])).toBe(true);
  });

  it('in a session, an opaque wall hides the player but a glass wall does not', () => {
    const seesThrough = (surface: Surface) => {
      const level = makeTestLevel({
        bins: [],
        targets: [],
        watchers: [testWatcher('cam', v(0, 1.3, -6), { schedule: { busy: [500, 500], firstBusy: [1, 1], warning: 0.5, look: [3, 3] } })],
        colliders: [{ id: 'pane', shape: 'box', center: v(0, 1.4, -4), half: v(2, 1.4, 0.03), surface, prop: 'glassWall' }],
      });
      const session = createSession(level, 1);
      session.start();
      run(session, 2.5);
      const w = session.getState().watchers[0];
      expect(w.state).toBe('looking');
      return w.seesPlayer;
    };
    expect(seesThrough('glass')).toBe(true);
    expect(seesThrough('desk')).toBe(false);
  });
});

describe('noise and hits', () => {
  const def = level01.watchers.find((w) => w.id === 'juanwang')!;
  const chips = level01.holdSpots[0].position;

  it('accumulated noise makes a busy watcher react, then look', () => {
    const { watcher, state, events, step } = standalone(def);
    step(0.1);
    expect(watcher.hear(chips, 0.4)).toBe(false);
    step(0.5);
    expect(watcher.hear(chips, 0.4)).toBe(false);
    step(0.1);
    expect(state.state).toBe('busy');
    expect(state.mood).toBe('suspicious');
    expect(watcher.hear(chips, 0.4)).toBe(true);
    step(FIXED_DT);
    expect(state.state).toBe('warning');
    expect(state.bubble).toBe('question');
    expect(state.stateDuration).toBeGreaterThanOrEqual(MIN_WARNING_SEC);
    step(MIN_WARNING_SEC + FIXED_DT);
    expect(state.state).toBe('looking');
    expect(state.lookReason).toBe('noise');
    expect(ofType(events, 'watcherAlert')).toEqual([expect.objectContaining({ watcherId: 'juanwang', reason: 'noise' })]);
    expect(ofType(events, 'watcherLookStart')).toEqual([expect.objectContaining({ reason: 'noise' })]);
  });

  it('a loud noise alone is enough, and a hit turns the head at once', () => {
    const loud = standalone(def);
    expect(loud.watcher.hear(chips, 1.2)).toBe(true);
    loud.step(FIXED_DT);
    expect(loud.state.state).toBe('warning');

    const hit = standalone(def);
    expect(hit.watcher.disturb('hit', def.head)).toBe(true);
    hit.step(FIXED_DT);
    expect(hit.state.state).toBe('looking');
    expect(hit.state.lookReason).toBe('hit');
    expect(hit.state.mood).toBe('angry');
    expect(hit.state.bubble).toBe('anger');
  });

  it('chip crunches in a session make 卷王 turn around', () => {
    const session = createSession(level01, 3);
    session.start();
    run(session, 0.5);
    session.holdStart('chips');
    const events = run(session, 2.5);
    const alert = ofType(events, 'watcherAlert')[0];
    expect(alert).toMatchObject({ watcherId: 'juanwang', reason: 'noise' });
    expect(ofType(events, 'noise').filter((e) => e.source === 'hold' && e.t <= alert.t).length).toBeGreaterThanOrEqual(2);
    expect(ofType(events, 'watcherLookStart')).toEqual([expect.objectContaining({ watcherId: 'juanwang', reason: 'noise' })]);
  });
});

describe('lunch', () => {
  it('the boss walks out for lunch and comes back; 卷王 stays', () => {
    const lunchStart = clockToSec(clock.lunchStartMin);
    const lunchEnd = clockToSec(clock.lunchEndMin);
    const session = createSession(level01, 5);
    session.start();
    const before = run(session, lunchEnd - 1);
    const away = ofType(before, 'watcherAway');
    expect(away.map((e) => e.watcherId)).toEqual(['boss']);
    expect(away[0].t).toBeGreaterThanOrEqual(lunchStart - eps);
    expect(away[0].t).toBeLessThanOrEqual(lunchStart + 4);

    const state = session.getState();
    const boss = state.watchers.find((w) => w.id === 'boss')!;
    const bossDef = level01.watchers.find((w) => w.id === 'boss')!;
    expect(boss.state).toBe('away');
    expect(boss.pathT).toBe(1);
    expect(boss.seesPlayer).toBe(false);
    expect(dist(boss.pos!, bossDef.awayPath[bossDef.awayPath.length - 1])).toBeLessThan(1e-6);
    expect(state.watchers.find((w) => w.id === 'juanwang')!.state).not.toBe('away');

    const after = run(session, 12);
    const back = ofType(after, 'watcherReturn');
    expect(back.map((e) => e.watcherId)).toEqual(['boss']);
    expect(back[0].t).toBeGreaterThan(lunchEnd);
    expect(boss.state).not.toBe('away');
    expect(dist(boss.pos!, bossDef.position)).toBeLessThan(1e-6);
  });
});

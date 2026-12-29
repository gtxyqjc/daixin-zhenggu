import { describe, expect, it } from 'vitest';
import { ITEM_SPECS } from '../src/game/constants';
import { swipeToLaunch } from '../src/game/launch';
import { validateLevel } from '../src/game/level';
import { level01 } from '../src/game/levels/level01';
import { level02 } from '../src/game/levels/level02';
import { createSession } from '../src/game/session';
import { computeStars } from '../src/game/tasks';
import { createPhysicsWorld, simulateThrow } from '../src/game/throwPhysics';
import type { Session, SwipeInput } from '../src/game/types';
import { availableStars, isLevelUnlocked, WEEK } from '../src/ui/catalog';
import { defaultSave, recordRun } from '../src/ui/save';
import { FRAME, ofType, run, searchSwipes } from './helpers';

function started(seed: number): Session {
  const s = createSession(level02, seed);
  s.start();
  s.drainEvents();
  return s;
}

function runUntil(session: Session, done: () => boolean, max = 40, onFrame?: () => void): void {
  for (let t = 0; t < max && !done(); t += FRAME) {
    onFrame?.();
    session.update(FRAME);
  }
  if (!done()) throw new Error('condition not reached');
}

function bestSwipe(binId: string): SwipeInput {
  const found = searchSwipes(level02, { bin: binId }, { noWind: true, kind: 'sugar' });
  if (!found.length) throw new Error(`no swipe scores ${binId}`);
  return found[0].swipe;
}

function waitQuiet(session: Session): void {
  runUntil(session, () => session.getState().watchers.every((w) => w.state === 'busy' || w.state === 'away'), 50);
}

function toss(session: Session, swipe: SwipeInput): void {
  waitQuiet(session);
  expect(session.throwItem(swipe)).toBe(true);
  run(session, level02.player.throwCooldown + 1.8);
}

describe('level02', () => {
  it('is a valid pantry level with sugar and the catalog identity', () => {
    expect(validateLevel(level02)).toEqual([]);
    expect(level02.id).toBe('level02');
    expect(level02.name).toBe('茶水间·周二');
    expect(level02.items.kinds).toEqual(['sugar']);
    expect(level02.tasks.filter((t) => !t.hidden)).toHaveLength(3);
    expect(level02.tasks.some((t) => t.hidden)).toBe(true);
    expect(WEEK[1]).toMatchObject({ id: 'level02', day: '周二', name: '茶水间', playable: true });
    expect(availableStars()).toBe(6);
  });

  it('throws sugar, not paper', () => {
    const session = started(1);
    expect(session.getState().heldItem).toBe('sugar');
    expect(session.throwItem({ dx: 0, dy: 0.32, durationMs: 170 })).toBe(true);
    const thrown = ofType(session.drainEvents(), 'throw')[0];
    expect(thrown.kind).toBe('sugar');
    expect(ITEM_SPECS.sugar.windFactor).toBeLessThan(ITEM_SPECS.paper.windFactor);
    expect(ITEM_SPECS.sugar.radius).toBeLessThan(ITEM_SPECS.paper.radius);
  });

  it('sugar is barely pushed by the pantry fan compared with paper', () => {
    const world = createPhysicsWorld(level02);
    const origin = level02.player.throwOrigin;
    const vel = { x: 0, y: 3.4, z: -5.2 };
    const land = (kind: 'sugar' | 'paper', wind: boolean) =>
      simulateThrow(world, origin, vel, { kind, noWind: !wind, startTime: 1.2 }).projectile.s.pos;
    const sugarCalm = land('sugar', false);
    const sugarWind = land('sugar', true);
    const paperCalm = land('paper', false);
    const paperWind = land('paper', true);
    const sugarDrift = Math.hypot(sugarWind.x - sugarCalm.x, sugarWind.z - sugarCalm.z);
    const paperDrift = Math.hypot(paperWind.x - paperCalm.x, paperWind.z - paperCalm.z);
    expect(paperDrift).toBeGreaterThan(sugarDrift + 0.02);
  });

  it('can score the pantry bin, the boss coffee and the hidden mug', { timeout: 20_000 }, () => {
    const world = createPhysicsWorld(level02);
    const origin = level02.player.throwOrigin;
    for (const id of ['binPantry', 'bossCup', 'jwCup'] as const) {
      const swipe = bestSwipe(id);
      const out = simulateThrow(world, origin, swipeToLaunch(swipe, level02, 'sugar'), { kind: 'sugar', noWind: true, stopAtResult: true });
      expect(out.binId, id).toBe(id);
    }
  });

  it('completes required tasks, hidden task and stars', { timeout: 30_000 }, () => {
    const session = started(4);
    const pantry = bestSwipe('binPantry');
    const coffee = bestSwipe('bossCup');
    const hidden = bestSwipe('jwCup');

    for (let i = 0; i < 4; i++) toss(session, pantry);
    expect(session.getState().tasks.find((t) => t.id === 'binFour')?.done).toBe(true);

    for (let i = 0; i < 3; i++) toss(session, coffee);
    expect(session.getState().tasks.find((t) => t.id === 'bossCoffee')?.done).toBe(true);

    runUntil(session, () => (session.getState().holdProgress.pudding ?? 0) >= 1 || session.getState().phase !== 'playing', 40, () => {
      const s = session.getState();
      const watched = s.watchers.some((w) => w.state === 'looking' || w.state === 'warning');
      if (s.hold && watched) session.holdEnd();
      else if (!s.hold && !watched && (s.holdProgress.pudding ?? 0) < 1) session.holdStart('pudding');
    });
    expect(session.getState().phase).toBe('playing');
    expect(session.getState().tasks.find((t) => t.id === 'eatPudding')?.done).toBe(true);
    expect(session.getState().requiredDone).toBe(true);

    toss(session, hidden);
    const state = session.getState();
    expect(state.tasks.find((t) => t.id === 'jwSugar')?.done).toBe(true);
    expect(state.phase).toBe('won');
    expect(state.starFlags?.[0]).toBe(true);
    expect(state.starFlags?.[2]).toBe(true);
  });

  it('star 2 fails if suspicion crossed half; star 3 needs the hidden mug', () => {
    const states = level02.tasks.map((t) => ({
      id: t.id,
      label: t.label,
      kind: t.kind,
      hidden: t.hidden,
      done: !t.hidden,
      progress: t.count,
      target: t.count,
    }));
    expect(computeStars(level02, states, 0.5)).toEqual([true, true, false]);
    expect(computeStars(level02, states, 0.51)).toEqual([true, false, false]);
    states[3].done = true;
    expect(computeStars(level02, states, 0.2)).toEqual([true, true, true]);
  });

  it('holding pudding while 卷王 looks raises suspicion and can get the player caught', () => {
    const session = started(5);
    const jw = () => session.getState().watchers.find((w) => w.id === 'juanwang')!;
    runUntil(session, () => jw().seesPlayer);
    expect(session.holdStart('pudding')).toBe(true);
    run(session, 3);
    expect(session.getState().phase).toBe('caught');
    expect(session.getState().caughtBy).toBeTruthy();
  });

  it('the boss walks up for coffee on a patrol beat', () => {
    const session = started(2);
    const boss = () => session.getState().watchers.find((w) => w.id === 'boss')!;
    const until = ((10 * 60 - level02.clock.startMin) / (level02.clock.endMin - level02.clock.startMin)) * level02.durationSec;
    let walked = false;
    run(session, until + 10, () => {
      if ((boss().pathT ?? 0) > 0.05 || boss().lookKind === 'patrol') walked = true;
    });
    expect(walked).toBe(true);
  });

  it('unlocks after clearing Monday and stays locked before that', () => {
    const fresh = defaultSave();
    expect(isLevelUnlocked('level01', fresh.unlocked)).toBe(true);
    expect(isLevelUnlocked('level02', fresh.unlocked)).toBe(false);
    const won = recordRun(
      fresh,
      {
        levelId: 'level01',
        outcome: 'won',
        starFlags: [true, false, false],
        nearMisses: 1,
        swishes: 0,
        framed: 0,
        hitRate: 0.4,
        maxSuspicion: 0.3,
      },
      'level02',
    );
    expect(won.unlocked).toContain('level02');
    expect(isLevelUnlocked('level02', won.unlocked)).toBe(true);
    expect(level01.id).toBe('level01');
  });
});

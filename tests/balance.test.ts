import { beforeAll, describe, expect, it } from 'vitest';
import { level01 } from '../src/game/levels/level01';
import { createSession } from '../src/game/session';
import type { SwipeInput } from '../src/game/types';
import {
  botTable,
  buildAimBook,
  calmLevel01,
  HUMAN_BOT,
  PERFECT_BOT,
  playBot,
  playRecklessly,
  searchSwipes,
  type AimBook,
  type BotResult,
} from './helpers';

/**
 * Balance check for 第一关 with three bots (see helpers.ts). Run
 * `npx vitest run tests/balance.test.ts --silent=false` to see the tables.
 * - perfect: instant reactions, exact wind-compensated aim, acts whenever everyone is busy;
 * - human: 0.35 s reactions, wants >= 1 s of (estimated) window left, imperfect flicks;
 * - reckless: eats the chips nonstop.
 * Everything is deterministic per seed, so the ranges below are stable.
 */
describe('level01 balance', () => {
  let book: AimBook;
  let nearSwipe: SwipeInput;
  beforeAll(() => {
    const near = searchSwipes(calmLevel01, { bin: 'binNear' });
    nearSwipe = near[0].swipe;
    book = buildAimBook(level01, {
      binNear: near.slice(0, 12).map((c) => c.swipe),
      head: searchSwipes(calmLevel01, { target: 'juanwangHead' }).slice(0, 12).map((c) => c.swipe),
      binBoss: searchSwipes(calmLevel01, { bin: 'binBoss' }).slice(0, 12).map((c) => c.swipe),
    });
  }, 60_000);

  const play = (profile: typeof PERFECT_BOT, seeds: number): [string, BotResult][] =>
    Array.from({ length: seeds }, (_, i) => [`seed ${i + 1}`, playBot(createSession(level01, i + 1), book, profile)]);
  const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const share = (rs: BotResult[], f: (r: BotResult) => boolean) => rs.filter(f).length / rs.length;

  it('a perfect bot wins, but the watchers (not aim) hold it to about 45 s or more', { timeout: 60_000 }, () => {
    const rows = play(PERFECT_BOT, 16);
    console.log(botTable('perfect bot:', rows));
    const results = rows.map(([, r]) => r);
    const required = results.map((r) => r.requiredAt ?? Infinity);
    expect(results.every((r) => r.phase === 'won')).toBe(true);
    expect(avg(required)).toBeGreaterThanOrEqual(45);
    expect(Math.min(...required)).toBeGreaterThanOrEqual(35);
    // It never misses, so the time goes into waiting for windows.
    expect(results.every((r) => (r.idle?.watched ?? 0) > 15)).toBe(true);
  });

  it('a practiced human needs ~70-120 s, sometimes lands the hidden shot and sometimes gets caught', { timeout: 120_000 }, () => {
    const rows = play(HUMAN_BOT, 40);
    console.log(botTable('human bot:', rows));
    const results = rows.map(([, r]) => r);
    const required = results.flatMap((r) => (r.requiredAt === null ? [] : [r.requiredAt]));
    expect(avg(required)).toBeGreaterThan(85);
    expect(avg(required)).toBeLessThan(120);
    expect(share(results, (r) => r.phase === 'won')).toBeGreaterThanOrEqual(0.65);
    const caught = share(results, (r) => r.phase === 'caught');
    expect(caught).toBeGreaterThanOrEqual(0.08);
    expect(caught).toBeLessThanOrEqual(0.3);
    const hidden = share(results, (r) => r.tasksDone.includes('bossBin'));
    expect(hidden).toBeGreaterThanOrEqual(0.15);
    expect(hidden).toBeLessThanOrEqual(0.5);
    const nearMisses = avg(results.map((r) => r.nearMisses));
    expect(nearMisses).toBeGreaterThanOrEqual(1);
    expect(nearMisses).toBeLessThanOrEqual(4);
    // Star 2 (max suspicion <= 0.5) takes care: a careful player gets it often, not always.
    const winners = results.filter((r) => r.phase === 'won');
    const star2 = share(winners, (r) => !!r.starFlags?.[1]);
    expect(star2).toBeGreaterThan(0.4);
    expect(star2).toBeLessThan(0.95);
  });

  it('a reckless bot that eats the chips nonstop gets caught', () => {
    const rows: [string, BotResult][] = [11, 22, 33].map((seed) => [`seed ${seed}`, playRecklessly(createSession(level01, seed), nearSwipe)]);
    console.log(botTable('reckless bot:', rows));
    for (const [, r] of rows) {
      expect(r.phase).toBe('caught');
      expect(r.time).toBeLessThan(15);
    }
  });
});

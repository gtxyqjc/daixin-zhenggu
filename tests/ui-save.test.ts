import { describe, expect, it } from 'vitest';
import { defaultSave, parseSave, recordRun, totalStars, type RunRecord } from '../src/ui/save';

const win: RunRecord = {
  levelId: 'level01',
  outcome: 'won',
  starFlags: [true, true, false],
  nearMisses: 2,
  swishes: 1,
  framed: 0,
  hitRate: 0.5,
  maxSuspicion: 0.4,
};

describe('parseSave', () => {
  it('falls back to defaults for missing, broken or foreign data', () => {
    expect(parseSave(null)).toEqual(defaultSave());
    expect(parseSave('')).toEqual(defaultSave());
    expect(parseSave('{not json')).toEqual(defaultSave());
    expect(parseSave('[]')).toEqual(defaultSave());
    expect(parseSave('"hello"')).toEqual(defaultSave());
    expect(parseSave(JSON.stringify({ v: 2, sound: false }))).toEqual(defaultSave());
  });

  it('keeps valid fields and sanitizes bad ones', () => {
    const save = parseSave(
      JSON.stringify({
        v: 1,
        sound: false,
        haptics: 'yes',
        hints: { throw: true, hold: 1 },
        levels: {
          level01: { bestStars: 9, starFlags: [true, 'x', true], plays: 3.7, wins: -1, bestHitRate: 4, lowestSuspicion: 0.3 },
          junk: 5,
        },
        unlocked: ['level02', 3, 'level01'],
      }),
    );
    expect(save.sound).toBe(false);
    expect(save.haptics).toBe(true);
    expect(save.hints).toEqual({ throw: true, hold: false });
    expect(save.levels.junk).toBeUndefined();
    const rec = save.levels.level01;
    expect(rec.bestStars).toBe(3);
    expect(rec.starFlags).toEqual([true, false, true]);
    expect(rec.plays).toBe(3);
    expect(rec.wins).toBe(0);
    expect(rec.bestHitRate).toBe(1);
    expect(rec.lowestSuspicion).toBe(0.3);
    expect(save.unlocked).toEqual(['level01', 'level02']);
  });

  it('round-trips through JSON', () => {
    const save = recordRun(defaultSave(), win, 'level02');
    expect(parseSave(JSON.stringify(save))).toEqual(save);
  });
});

describe('recordRun', () => {
  it('records bests, merges star flags and unlocks the next level on a win', () => {
    const first = recordRun(defaultSave(), win, 'level02');
    const second = recordRun(first, { ...win, starFlags: [true, false, true], hitRate: 0.3, maxSuspicion: 0.7 }, 'level02');
    const rec = second.levels.level01;
    expect(rec.plays).toBe(2);
    expect(rec.wins).toBe(2);
    expect(rec.starFlags).toEqual([true, true, true]);
    expect(rec.bestStars).toBe(3);
    expect(rec.bestHitRate).toBe(0.5);
    expect(rec.lowestSuspicion).toBe(0.4);
    expect(second.unlocked).toEqual(['level01', 'level02']);
    expect(totalStars(second)).toBe(3);
  });

  it('counts losses as plays without stars or unlocks, and does not mutate the input', () => {
    const base = defaultSave();
    const after = recordRun(base, { ...win, outcome: 'caught', starFlags: null, nearMisses: 4 }, 'level02');
    expect(base.levels).toEqual({});
    const rec = after.levels.level01;
    expect(rec.plays).toBe(1);
    expect(rec.wins).toBe(0);
    expect(rec.bestStars).toBe(0);
    expect(rec.bestNearMisses).toBe(4);
    expect(rec.lowestSuspicion).toBeNull();
    expect(after.unlocked).toEqual(['level01']);
  });
});

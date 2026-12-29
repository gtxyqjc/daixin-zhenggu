import { describe, expect, it } from 'vitest';
import { nextWeekLevel, WEEK } from '../src/ui/catalog';
import { caughtLine, hitRate, percent, performanceTitle, TITLE_LADDER, type RunSummary } from '../src/ui/report';

const base: RunSummary = {
  outcome: 'won',
  stars: 1,
  nearMisses: 0,
  maxSuspicion: 0.6,
  throws: 10,
  hits: 4,
  swishes: 0,
  framed: 0,
};

describe('performanceTitle', () => {
  it('climbs the ladder with stars and bonuses', () => {
    expect(performanceTitle(base).title).toBe('摸鱼新秀');
    expect(performanceTitle({ ...base, nearMisses: 2 }).title).toBe('摸鱼能手');
    expect(performanceTitle({ ...base, stars: 2 }).title).toBe('带薪达人');
    expect(performanceTitle({ ...base, stars: 3 }).title).toBe('整蛊大师');
    expect(performanceTitle({ ...base, stars: 3, swishes: 3, framed: 1 }).title).toBe('整蛊宗师');
    expect(performanceTitle({ ...base, stars: 3, swishes: 3, framed: 1, nearMisses: 5, maxSuspicion: 0 }).tier).toBe(5);
  });

  it('is monotonic in stars', () => {
    const tiers = [1, 2, 3].map((stars) => performanceTitle({ ...base, stars }).tier);
    expect(tiers).toEqual([...tiers].sort((a, b) => a - b));
    for (const t of tiers) expect(TITLE_LADDER[t - 1]).toBeDefined();
  });

  it('has dedicated titles for losing runs', () => {
    expect(performanceTitle({ ...base, outcome: 'timeUp', stars: 0 })).toMatchObject({ tier: 0, title: '加班专业户' });
    expect(performanceTitle({ ...base, outcome: 'caught', stars: 0 }).tier).toBe(0);
  });
});

describe('report helpers', () => {
  it('computes a clamped hit rate', () => {
    expect(hitRate(0, 0)).toBe(0);
    expect(hitRate(3, 4)).toBe(0.75);
    expect(hitRate(5, 4)).toBe(1);
    expect(percent(0.374)).toBe('37%');
    expect(percent(2)).toBe('100%');
  });

  it('picks the caught line by watcher kind', () => {
    expect(caughtLine('boss').line).toBe('小王！来我办公室一趟！');
    expect(caughtLine('coworker').line).toBe('老板！他又在摸鱼！');
    expect(caughtLine(undefined).stamp).toBe('扣绩效');
  });

  it('chains the work week', () => {
    expect(WEEK[0].playable).toBe(true);
    expect(WEEK[1].playable).toBe(true);
    expect(nextWeekLevel('level01')?.name).toBe('茶水间');
    expect(nextWeekLevel(WEEK[WEEK.length - 1].id)).toBeNull();
    expect(nextWeekLevel('nope')).toBeNull();
  });
});

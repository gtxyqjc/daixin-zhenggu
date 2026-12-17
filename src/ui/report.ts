import type { WatcherKind } from '../game/types';
import type { RunOutcome } from './save';

/** Pure text logic for the caught screen and the 摸鱼报告 (unit tested). */

export interface RunSummary {
  outcome: RunOutcome;
  stars: number;
  nearMisses: number;
  maxSuspicion: number;
  throws: number;
  /** Bin scores + target hits. */
  hits: number;
  swishes: number;
  framed: number;
}

export interface PerformanceTitle {
  /** 0 = 加班 / 翻车, 1..5 = the title ladder. */
  tier: number;
  title: string;
  blurb: string;
}

export const TITLE_LADDER = ['摸鱼新秀', '摸鱼能手', '带薪达人', '整蛊大师', '整蛊宗师'] as const;

const BLURBS = [
  '第一天就敢摸鱼，是个好苗子。',
  '手法熟练，老板毫无察觉。',
  '上班整蛊，下班准时，工资一分不少。',
  '卷王到现在还不知道是谁干的。',
  '全公司被你整了个遍，老板还给你评了优秀员工。',
];

export function hitRate(hits: number, throws: number): number {
  return throws > 0 ? Math.min(1, Math.max(0, hits / throws)) : 0;
}

/** Bonus points on top of stars: daring near misses, swishes, framing someone, staying under the radar. */
export function performanceBonus(s: RunSummary): number {
  let bonus = 0;
  if (s.nearMisses >= 2) bonus++;
  if (s.swishes >= 2) bonus++;
  if (s.framed >= 1) bonus++;
  if (s.maxSuspicion < 0.25) bonus++;
  return bonus;
}

export function performanceTitle(s: RunSummary): PerformanceTitle {
  if (s.outcome === 'caught') return { tier: 0, title: '摸鱼翻车', blurb: '被抓了个正着，下次看准时机。' };
  if (s.outcome === 'timeUp') return { tier: 0, title: '加班专业户', blurb: '清单没做完，今晚陪老板加班吧。' };
  const score = Math.max(1, Math.min(3, s.stars)) * 2 + performanceBonus(s);
  const tier = score <= 2 ? 1 : score === 3 ? 2 : score <= 5 ? 3 : score <= 7 ? 4 : 5;
  return { tier, title: TITLE_LADDER[tier - 1], blurb: BLURBS[tier - 1] };
}

export interface CaughtLine {
  line: string;
  stamp: string;
}

export function caughtLine(kind: WatcherKind | undefined): CaughtLine {
  switch (kind) {
    case 'coworker':
      return { line: '老板！他又在摸鱼！', stamp: '警告处分' };
    case 'camera':
      return { line: '监控全拍下来了！', stamp: '通报批评' };
    default:
      return { line: '小王！来我办公室一趟！', stamp: '扣绩效' };
  }
}

/** Percent text, e.g. 0.374 -> "37%". */
export function percent(v: number): string {
  return `${Math.round(Math.min(1, Math.max(0, v)) * 100)}%`;
}

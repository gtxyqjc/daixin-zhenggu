/** The work week shown on the level select. Only levels with `playable` have a LevelDef so far. */
export interface WeekLevel {
  id: string;
  day: string;
  name: string;
  teaser: string;
  playable: boolean;
}

export const WEEK: readonly WeekLevel[] = [
  { id: 'level01', day: '周一', name: '工位区', teaser: '扔纸团、砸卷王、偷吃薯片', playable: true },
  { id: 'level02', day: '周二', name: '茶水间', teaser: '趁老板倒咖啡，往杯子里丢方糖', playable: true },
  { id: 'level03', day: '周三', name: '会议室', teaser: '趁老板写白板时扔纸团', playable: false },
  { id: 'level04', day: '周四', name: '老板办公室', teaser: '往老板椅子上放放屁垫', playable: false },
  { id: 'level05', day: '周五', name: '年会', teaser: '最终关：全公司都在场', playable: false },
];

export const STARS_PER_LEVEL = 3;

export function weekLevel(id: string): WeekLevel | undefined {
  return WEEK.find((l) => l.id === id);
}

export function nextWeekLevel(id: string): WeekLevel | null {
  const i = WEEK.findIndex((l) => l.id === id);
  return i >= 0 && i + 1 < WEEK.length ? WEEK[i + 1] : null;
}

/** Stars the player can actually earn right now: playable days only. */
export function availableStars(): number {
  return WEEK.filter((l) => l.playable).length * STARS_PER_LEVEL;
}

export function isLevelUnlocked(id: string, unlocked: readonly string[]): boolean {
  const lv = weekLevel(id);
  return !!lv?.playable && unlocked.includes(id);
}

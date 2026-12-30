import type { StarFlags } from '../game/types';

/** Local progress: settings, tutorial hints and per-level bests. Stored as JSON under a versioned key. */

export interface LevelRecord {
  bestStars: number;
  /** Union of every star ever earned on this level. */
  starFlags: StarFlags;
  plays: number;
  wins: number;
  bestNearMisses: number;
  bestSwishes: number;
  bestFramed: number;
  /** 0..1, best hit rate in a won run. */
  bestHitRate: number;
  /** Lowest max suspicion in a won run; null until the first win. */
  lowestSuspicion: number | null;
}

export interface SaveData {
  v: 1;
  sound: boolean;
  haptics: boolean;
  hints: { throw: boolean; hold: boolean };
  levels: Record<string, LevelRecord>;
  unlocked: string[];
}

export type RunOutcome = 'won' | 'caught' | 'timeUp';

export interface RunRecord {
  levelId: string;
  outcome: RunOutcome;
  starFlags: StarFlags | null;
  nearMisses: number;
  swishes: number;
  framed: number;
  hitRate: number;
  maxSuspicion: number;
}

export const SAVE_KEY = 'daixin-zhenggu.save.v1';

export function defaultSave(): SaveData {
  return { v: 1, sound: true, haptics: true, hints: { throw: false, hold: false }, levels: {}, unlocked: ['level01'] };
}

export function emptyRecord(): LevelRecord {
  return {
    bestStars: 0,
    starFlags: [false, false, false],
    plays: 0,
    wins: 0,
    bestNearMisses: 0,
    bestSwishes: 0,
    bestFramed: 0,
    bestHitRate: 0,
    lowestSuspicion: null,
  };
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const bool = (v: unknown, fallback: boolean): boolean => (typeof v === 'boolean' ? v : fallback);
const count = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
const unit = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);

function parseRecord(v: unknown): LevelRecord | null {
  if (!isObj(v)) return null;
  const flags = Array.isArray(v.starFlags) ? v.starFlags : [];
  const starFlags: StarFlags = [flags[0] === true, flags[1] === true, flags[2] === true];
  return {
    bestStars: Math.min(3, Math.max(count(v.bestStars), starFlags.filter(Boolean).length)),
    starFlags,
    plays: count(v.plays),
    wins: count(v.wins),
    bestNearMisses: count(v.bestNearMisses),
    bestSwishes: count(v.bestSwishes),
    bestFramed: count(v.bestFramed),
    bestHitRate: unit(v.bestHitRate),
    lowestSuspicion: typeof v.lowestSuspicion === 'number' ? unit(v.lowestSuspicion) : null,
  };
}

/** Parses stored JSON; anything missing, malformed or from another version falls back to defaults. Never throws. */
export function parseSave(raw: string | null | undefined): SaveData {
  const save = defaultSave();
  if (!raw) return save;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return save;
  }
  if (!isObj(data) || data.v !== 1) return save;
  save.sound = bool(data.sound, save.sound);
  save.haptics = bool(data.haptics, save.haptics);
  if (isObj(data.hints)) {
    save.hints.throw = bool(data.hints.throw, false);
    save.hints.hold = bool(data.hints.hold, false);
  }
  if (isObj(data.levels)) {
    for (const [id, rec] of Object.entries(data.levels)) {
      const parsed = parseRecord(rec);
      if (parsed) save.levels[id] = parsed;
    }
  }
  if (Array.isArray(data.unlocked)) {
    for (const id of data.unlocked) if (typeof id === 'string' && !save.unlocked.includes(id)) save.unlocked.push(id);
  }
  // Saves from before Tuesday existed only recorded the Monday win.
  if ((save.levels.level01?.wins ?? 0) > 0 && !save.unlocked.includes('level02')) save.unlocked.push('level02');
  return save;
}

/** Returns an updated copy with the run folded into the level's bests; a win unlocks `nextLevelId`. */
export function recordRun(save: SaveData, run: RunRecord, nextLevelId: string | null): SaveData {
  const prev = save.levels[run.levelId] ?? emptyRecord();
  const rec: LevelRecord = { ...prev, starFlags: [...prev.starFlags] as StarFlags, plays: prev.plays + 1 };
  if (run.outcome === 'won') {
    rec.wins++;
    const flags = run.starFlags ?? [true, false, false];
    rec.starFlags = [rec.starFlags[0] || flags[0], rec.starFlags[1] || flags[1], rec.starFlags[2] || flags[2]];
    rec.bestStars = Math.max(rec.bestStars, flags.filter(Boolean).length, rec.starFlags.filter(Boolean).length);
    rec.bestHitRate = Math.max(rec.bestHitRate, unit(run.hitRate));
    rec.lowestSuspicion =
      rec.lowestSuspicion === null ? unit(run.maxSuspicion) : Math.min(rec.lowestSuspicion, unit(run.maxSuspicion));
  }
  rec.bestNearMisses = Math.max(rec.bestNearMisses, count(run.nearMisses));
  rec.bestSwishes = Math.max(rec.bestSwishes, count(run.swishes));
  rec.bestFramed = Math.max(rec.bestFramed, count(run.framed));
  const unlocked = [...save.unlocked];
  if (run.outcome === 'won' && nextLevelId && !unlocked.includes(nextLevelId)) unlocked.push(nextLevelId);
  return { ...save, hints: { ...save.hints }, levels: { ...save.levels, [run.levelId]: rec }, unlocked };
}

export function totalStars(save: SaveData): number {
  return Object.values(save.levels).reduce((sum, r) => sum + r.bestStars, 0);
}

export function loadSave(): SaveData {
  try {
    return parseSave(localStorage.getItem(SAVE_KEY));
  } catch {
    return defaultSave();
  }
}

export function persistSave(save: SaveData): void {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(save));
  } catch {
    /* private mode or storage full: progress just isn't kept */
  }
}

import { swipeToLaunch } from '../src/game/launch';
import { level01 } from '../src/game/levels/level01';
import { mulberry32 } from '../src/game/rng';
import { createPhysicsWorld, simulateThrow, type PhysicsWorld, type SimulateOptions } from '../src/game/throwPhysics';
import type { GameEvent, LevelDef, Session, StarFlags, SwipeInput, Vec3, WatcherDef, WatcherStatus } from '../src/game/types';
import { vec3 as v, yawTowards } from '../src/game/vec3';

export const FRAME = 1 / 60;

/** level01 with the fan removed (zero wind everywhere). */
export const calmLevel01: LevelDef = { ...level01, fans: [] };

/** A watcher that stays busy for `busy` seconds at a time, facing the player from `at`. */
export function testWatcher(id: string, at: Vec3, overrides: Partial<WatcherDef> = {}): WatcherDef {
  return {
    id,
    kind: 'camera',
    name: id,
    position: v(at.x, 0, at.z),
    head: at,
    bodyRadius: 0.2,
    bodyHeight: 1,
    busyYaw: yawTowards(at, level01.player.eye),
    busyPitch: -0.4,
    lookAtPlayer: true,
    lookSweep: 0,
    view: { halfAngle: 0.6, range: 12 },
    schedule: { busy: [500, 500], firstBusy: [500, 500], warning: 1, look: [2, 2] },
    warningCues: ['exclaim'],
    lunch: 'stay',
    awayPath: [],
    reactsToNoise: false,
    suspicionPerSec: 1,
    ...overrides,
  };
}

/**
 * Minimal level: empty room, one bin 3 m ahead, a silent 1 s hold spot, a cup target, and one far-away camera
 * that never looks unless overridden. Tasks: score once (required), hold once (required), hit the cup (hidden).
 */
export function makeTestLevel(overrides: Partial<LevelDef> = {}): LevelDef {
  return {
    id: 'test',
    name: 'test',
    durationSec: 60,
    clock: level01.clock,
    player: { ...level01.player },
    items: { kinds: ['paper'], limit: null },
    room: { min: v(-4, 0, -12), max: v(4, 3, 2), windowWalls: [] },
    colliders: [],
    bins: [{ id: 'bin', base: v(0.1, 0, -3.2), radius: 0.17, height: 0.42, rimThickness: 0.015 }],
    fans: [],
    watchers: [testWatcher('cam', v(0, 2.5, -10))],
    holdSpots: [
      {
        id: 'spot',
        label: 'spot',
        action: 'doodle',
        prop: 'paperStack',
        position: v(-0.1, 0.8, -0.8),
        pickRadius: 0.07,
        holdSec: 1,
        noiseRadius: 0,
        noiseInterval: 1,
        persistProgress: false,
      },
    ],
    targets: [{ id: 'cup', kind: 'cup', label: 'cup', center: v(1.2, 0.8, -3.5), radius: 0.06, watcherId: null, noiseRadius: 0 }],
    tasks: [
      { id: 'score', kind: 'binScore', binId: 'bin', count: 1, hidden: false, label: 'score' },
      { id: 'hold', kind: 'holdComplete', spotId: 'spot', count: 1, hidden: false, label: 'hold' },
      { id: 'hidden', kind: 'hitTarget', targetId: 'cup', count: 1, hidden: true, label: 'cup' },
    ],
    stars: { star2MaxSuspicion: 0.5, star3TaskIds: ['hidden'] },
    suspicion: level01.suspicion,
    windProbe: v(0, 1.3, -2),
    sunDirection: level01.sunDirection,
    decor: [],
    ...overrides,
  };
}

/** Advances a session in 60 Hz frames, collecting events. `onFrame` runs before each frame. */
export function run(session: Session, seconds: number, onFrame?: () => void): GameEvent[] {
  const events: GameEvent[] = [...session.drainEvents()];
  const frames = Math.round(seconds / FRAME);
  for (let i = 0; i < frames; i++) {
    onFrame?.();
    session.update(FRAME);
    events.push(...session.drainEvents());
  }
  return events;
}

export function ofType<K extends GameEvent['type']>(events: readonly GameEvent[], type: K): Extract<GameEvent, { type: K }>[] {
  return events.filter((e): e is Extract<GameEvent, { type: K }> => e.type === type);
}

export type Goal = { bin: string } | { target: string };

export function goalPoint(level: LevelDef, goal: Goal): Vec3 {
  if ('bin' in goal) return level.bins.find((b) => b.id === goal.bin)!.base;
  return level.targets.find((t) => t.id === goal.target)!.center;
}

export function throwHits(world: PhysicsWorld, swipe: SwipeInput, goal: Goal, opts: SimulateOptions = {}): boolean {
  const { level } = world;
  const kind = opts.kind ?? level.items.kinds[0];
  const out = simulateThrow(world, level.player.throwOrigin, swipeToLaunch(swipe, level, kind), { stopAtResult: true, maxTime: 4, kind, ...opts });
  return 'bin' in goal ? out.binId === goal.bin : out.hitTargets.includes(goal.target);
}

export interface SwipeCandidate {
  swipe: SwipeInput;
  /** Hits among the grid neighbours (higher = more forgiving). */
  robustness: number;
}

/**
 * Grid search over swipes aimed roughly at `goal` (swipe angle from the required aim ± a few steps, length and
 * duration over a range). Returns the swipes that hit under the given options (default: zero wind), most robust
 * first.
 */
export function searchSwipes(level: LevelDef, goal: Goal, opts: SimulateOptions = { noWind: true }): SwipeCandidate[] {
  const world = createPhysicsWorld(level);
  const origin = level.player.throwOrigin;
  const aim = -(yawTowards(origin, goalPoint(level, goal)) - level.player.yaw);
  const baseRatio = Math.tan(aim / 0.4);
  const ratios = [-3, -2, -1, 0, 1, 2, 3].map((k) => baseRatio + k * 0.02);
  const lengths: number[] = [];
  for (let dy = 0.1; dy <= 0.56; dy += 0.02) lengths.push(dy);
  const durations: number[] = [];
  for (let ms = 70; ms <= 300; ms += 10) durations.push(ms);

  const hit = new Map<string, SwipeInput>();
  const key = (ri: number, li: number, di: number) => `${ri}|${li}|${di}`;
  ratios.forEach((ratio, ri) =>
    lengths.forEach((dy, li) =>
      durations.forEach((durationMs, di) => {
        const swipe = { dx: dy * ratio, dy, durationMs };
        if (throwHits(world, swipe, goal, opts)) hit.set(key(ri, li, di), swipe);
      }),
    ),
  );

  const out: SwipeCandidate[] = [];
  for (const [k, swipe] of hit) {
    const [ri, li, di] = k.split('|').map(Number);
    let robustness = 0;
    for (const [a, b, c] of [
      [1, 0, 0],
      [-1, 0, 0],
      [0, 1, 0],
      [0, -1, 0],
      [0, 0, 1],
      [0, 0, -1],
    ]) {
      if (hit.has(key(ri + a, li + b, di + c))) robustness++;
    }
    out.push({ swipe, robustness });
  }
  return out.sort((a, b) => b.robustness - a.robustness);
}

export interface BotResult {
  phase: string;
  time: number;
  /** When all required tasks were done, null if never. */
  requiredAt: number | null;
  stars: number | null;
  starFlags: StarFlags | null;
  maxSuspicion: number;
  nearMisses: number;
  throws: number;
  framed: number;
  tasksDone: string[];
  /** Sim time each task was completed. */
  taskTimes: Record<string, number>;
  /** Seconds the bot spent idle per reason (watched, margin, hands, wind). */
  idle?: Record<string, number>;
  events: GameEvent[];
}

export const BOT_GOALS: Record<string, Goal> = { binNear: { bin: 'binNear' }, head: { target: 'juanwangHead' }, binBoss: { bin: 'binBoss' } };

/**
 * Per goal and per fan phase (the wind repeats every fan period): the candidate swipes that hit, most forgiving
 * first (how many of a few slightly-off variants also hit). What a practiced player learns: where to aim for the
 * current wind so that a small error still goes in.
 */
export interface AimBook {
  period: number;
  table: Record<string, SwipeInput[][]>;
}

const AIM_BUCKETS = 32;
const AIM_PERTURB: SwipeInput[] = [
  { dx: 0.008, dy: 0, durationMs: 0 },
  { dx: -0.008, dy: 0, durationMs: 0 },
  { dx: 0, dy: 0.012, durationMs: 0 },
  { dx: 0, dy: -0.012, durationMs: 0 },
  { dx: 0, dy: 0, durationMs: 12 },
  { dx: 0, dy: 0, durationMs: -12 },
];

export function buildAimBook(level: LevelDef, candidates: Record<string, SwipeInput[]>): AimBook {
  const world = createPhysicsWorld(level);
  const period = level.fans[0]?.oscPeriod ?? 1;
  const table: Record<string, SwipeInput[][]> = {};
  for (const [goal, list] of Object.entries(candidates)) {
    table[goal] = [];
    for (let b = 0; b < AIM_BUCKETS; b++) {
      const startTime = ((b + 0.5) / AIM_BUCKETS) * period;
      const scored = list.flatMap((s) => {
        if (!throwHits(world, s, BOT_GOALS[goal], { startTime })) return [];
        const score = AIM_PERTURB.filter((d) =>
          throwHits(world, { dx: s.dx + d.dx, dy: s.dy + d.dy, durationMs: s.durationMs + d.durationMs }, BOT_GOALS[goal], { startTime }),
        ).length;
        return [{ s, score }];
      });
      table[goal].push(scored.sort((a, b2) => b2.score - a.score).map((x) => x.s));
    }
  }
  return { period, table };
}

function aimChoices(book: AimBook, goal: string, time: number): SwipeInput[] {
  const phase = (((time % book.period) + book.period) % book.period) / book.period;
  return book.table[goal][Math.min(AIM_BUCKETS - 1, Math.floor(phase * AIM_BUCKETS))];
}

export interface BotProfile {
  /** Seconds before the bot notices a watcher's state change (it acts on what it saw this long ago). */
  reaction: number;
  /**
   * Only starts an action when every watcher's estimated remaining busy time is at least this many seconds.
   * The estimate is learned: the average of the busy stretches observed so far (prior 5 s) minus the time this
   * one has lasted. -Infinity = ignore (act whenever everyone is busy).
   */
  margin: number;
  /** Swipe execution error scale (0 = perfect). Grows by a third per m/s of wind on the HUD (guessing the drift). */
  sloppiness: number;
  /** Seconds between raising the hand and releasing the flick. */
  aimTime: number;
}

/** Instant reactions, acts whenever everyone is busy, perfect aim that compensates the wind exactly. */
export const PERFECT_BOT: BotProfile = { reaction: 0, margin: -Infinity, sloppiness: 0, aimTime: 0.15 };
/**
 * A practiced human: 0.35 s reactions, wants at least 1 s of window left, imperfect flicks (uniform error up to
 * ±0.02 vh sideways, ±0.03 vh length, ±30 ms in calm air).
 */
export const HUMAN_BOT: BotProfile = { reaction: 0.35, margin: 1, sloppiness: 2, aimTime: 0.35 };

const PRIOR_BUSY_SEC = 6;

/**
 * Plays level01 by the rules a player would: required tasks first (near bin, 卷王's head, chips in bites), then
 * the hidden boss-door bin until the workday ends. Only starts something while every watcher is (perceived as)
 * busy or away with enough window left, and releases a hold as soon as anyone is perceived to stop being busy.
 * Throws take the most forgiving swipe for the current wind from the aim book; a perfect bot double-checks it
 * by simulation, others add their execution error.
 */
export function playBot(session: Session, book: AimBook, profile: BotProfile): BotResult {
  const { level } = session;
  const noise = mulberry32(session.seed ^ 0x5eed);
  const world = createPhysicsWorld(level);
  const state = session.getState();
  const lag = Math.round(profile.reaction / FRAME);
  const history: { state: WatcherStatus; reacting: boolean }[][] = [];
  const beliefs = state.watchers.map(() => ({ last: 'busy' as WatcherStatus, since: 0, total: PRIOR_BUSY_SEC, count: 1 }));
  let pendingThrow: { swipe: SwipeInput; at: number } | null = null;
  let nextCheck = 0;
  const idle: Record<string, number> = {};

  const done = (id: string) => state.tasks.find((t) => t.id === id)?.done ?? false;
  /** Waits until the last ball has landed somewhere (not until it stops rolling). */
  const flying = () => state.projectiles.some((p) => !p.resting && p.binId === null && p.bounces === 0);
  const jitter = (s: SwipeInput): SwipeInput => {
    const k = profile.sloppiness * (1 + Math.hypot(state.wind.x, state.wind.z) / 3);
    return {
      dx: s.dx + (noise() - 0.5) * 0.02 * k,
      dy: s.dy + (noise() - 0.5) * 0.03 * k,
      durationMs: s.durationMs + (noise() - 0.5) * 30 * k,
    };
  };

  session.start();
  const events = run(session, level.durationSec + 2, () => {
    if (state.phase !== 'playing') return;
    // A '?' or anger bubble means a reaction to our own noise, not the watcher's routine.
    history.push(state.watchers.map((w) => ({ state: w.state, reacting: w.lookReason === 'hit' || w.bubble === 'question' })));
    if (history.length > lag + 1) history.shift();
    const seen = history[0];
    let remaining = Infinity;
    seen.forEach(({ state: s, reacting }, i) => {
      const b = beliefs[i];
      if (s !== b.last) {
        if (b.last === 'busy' && !reacting) {
          b.total += state.time - b.since;
          b.count++;
        }
        if (s === 'busy') b.since = state.time;
        b.last = s;
      }
      const left = s === 'busy' ? b.total / b.count - (state.time - b.since) : s === 'away' ? (state.lunch ? Infinity : 0) : -Infinity;
      remaining = Math.min(remaining, left);
    });
    const quiet = seen.every(({ state: s }) => s === 'busy' || s === 'away');
    const wait = (reason: string) => (idle[reason] = (idle[reason] ?? 0) + FRAME);

    if (pendingThrow) {
      if (state.time >= pendingThrow.at) {
        session.throwItem(pendingThrow.swipe);
        pendingThrow = null;
      }
      return;
    }
    if (state.hold) {
      if (!quiet) session.holdEnd();
      return;
    }
    if (!quiet) return wait('watched');
    if (remaining < profile.margin) return wait('margin');
    if (state.reload < 1 || flying() || state.time < nextCheck) return wait('hands');

    let goal: string | null = null;
    if (!done('binFive')) goal = 'binNear';
    else if (!done('hitJuanwang')) goal = 'head';
    else if (!done('eatChips')) {
      session.holdStart('chips');
      return;
    } else if (!done('bossBin')) goal = 'binBoss';
    if (!goal) return;

    nextCheck = state.time + 0.25;
    const swipeTime = state.time + profile.aimTime;
    const choices = aimChoices(book, goal, swipeTime);
    const swipe = profile.sloppiness > 0 ? choices[0] : choices.find((s) => throwHits(world, s, BOT_GOALS[goal], { startTime: swipeTime }));
    if (!swipe) return wait('wind');
    session.aimStart();
    pendingThrow = { swipe: profile.sloppiness > 0 ? jitter(swipe) : swipe, at: swipeTime };
  });

  return { ...summarize(session, events), idle };
}

/** Reckless bot: eats the chips nonstop and throws at the near bin whenever the hand is free. */
export function playRecklessly(session: Session, swipe: SwipeInput): BotResult {
  const state = session.getState();
  session.start();
  const events = run(session, session.level.durationSec + 2, () => {
    if (state.phase !== 'playing') return;
    if (!state.hold && state.holdProgress.chips < 1) session.holdStart('chips');
    else if (!state.hold && state.reload >= 1) session.throwItem(swipe);
  });
  return summarize(session, events);
}

function summarize(session: Session, events: GameEvent[]): BotResult {
  const s = session.getState();
  const required = events.find((e) => e.type === 'allRequiredDone');
  return {
    phase: s.phase,
    time: Math.round(s.time * 10) / 10,
    requiredAt: required ? Math.round(required.t * 10) / 10 : null,
    stars: s.stars,
    starFlags: s.starFlags,
    maxSuspicion: Math.round(s.maxSuspicion * 100) / 100,
    nearMisses: s.nearMisses,
    throws: s.stats.throws,
    framed: s.stats.framed ?? 0,
    tasksDone: s.tasks.filter((t) => t.done).map((t) => t.id),
    taskTimes: Object.fromEntries(
      events.flatMap((e) => (e.type === 'taskComplete' ? [[e.taskId, Math.round(e.t * 10) / 10] as const] : [])),
    ),
    events,
  };
}

/** One-line summary per run plus an aggregate line, for console tables. */
export function botTable(title: string, rows: [string, BotResult][]): string {
  const fmt = (label: string, r: BotResult) =>
    `${label.padEnd(9)} ${r.phase.padEnd(7)} req=${r.requiredAt === null ? '   -  ' : `${r.requiredAt.toFixed(1).padStart(5)}s`} ` +
    `end=${r.time.toFixed(1).padStart(5)}s stars=${r.stars ?? '-'} maxSus=${r.maxSuspicion.toFixed(2)} nearMiss=${r.nearMisses} ` +
    `throws=${String(r.throws).padStart(2)} framed=${r.framed} hidden=${r.tasksDone.includes('bossBin') ? 'Y' : 'n'}`;
  const n = rows.length;
  const results = rows.map(([, r]) => r);
  const req = results.flatMap((r) => (r.requiredAt === null ? [] : [r.requiredAt]));
  const pct = (k: number) => `${Math.round((100 * k) / n)}%`;
  const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
  const summary =
    `=> won ${pct(results.filter((r) => r.phase === 'won').length)}, caught ${pct(results.filter((r) => r.phase === 'caught').length)}, ` +
    `required done in ${req.length ? `${Math.min(...req).toFixed(0)}-${Math.max(...req).toFixed(0)}s (avg ${avg(req).toFixed(0)}s)` : '-'}, ` +
    `hidden ${pct(results.filter((r) => r.tasksDone.includes('bossBin')).length)}, ` +
    `star2 ${pct(results.filter((r) => r.starFlags?.[1]).length)}, nearMiss avg ${avg(results.map((r) => r.nearMisses)).toFixed(1)}`;
  return [title, ...rows.map(([label, r]) => fmt(label, r)), summary].join('\n');
}

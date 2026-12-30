/**
 * Shared contract for 带薪整蛊 (office prank 3D). Game logic (src/game), the 3D scene (src/scene) and the
 * UI/input/audio layer (src/ui) all code against these types. Pure TypeScript: no DOM, no three.js.
 * Once other modules depend on it, changes should be additive (new optional fields, new union members).
 *
 * Conventions
 * - Units: meters, seconds, radians. The only exception is `PlayerDef.fovY`, which is degrees like three.js.
 * - Axes: right-handed, +Y up, +X to the player's right, -Z forward from the player's seat (three.js default).
 *   The floor is y = 0. The player's seat is the origin; the eye/camera is at `PlayerDef.eye`, about (0, 1.15, 0).
 * - Yaw: rotation around +Y. Yaw θ faces the direction (-sin θ, 0, -cos θ):
 *     0 faces -Z (away from the player), +π/2 faces -X (left), -π/2 faces +X (right), π faces +Z (toward player).
 *   This is exactly three.js `rotation.y` for an object whose front points down -Z. Models authored facing +Z
 *   (most glTF packs) need `rotation.y = yaw + Math.PI`. Use `yawToDir` / `dirToYaw` in vec3.ts.
 * - Pitch: rotation around the local X axis after yaw; positive looks up.
 * - `base` positions are the bottom center of an object resting on a surface (floor or desk top). For ceiling
 *   props `base` is the mount point on the ceiling. `center` is the geometric center.
 * - Prop facing: for props with a front (monitor screen, chair seat, desk user side, door, clock face) `yaw` is
 *   the direction that front faces.
 * - Time: event `t` and `SessionState.time` are simulation seconds since `Session.start()`. The workday clock
 *   is minutes since midnight (540 = 9:00, 1080 = 18:00).
 * - Ids are camelCase strings unique within their list. Projectile ids are positive integers unique per session.
 */

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

// ---------------------------------------------------------------------------------------------------------------
// Items and surfaces
// ---------------------------------------------------------------------------------------------------------------

/** Throwable item kinds. Only 'paper' is used in phase 1; 'plane' and 'sugar' are reserved for phase 2. */
export type ItemKind = 'paper' | 'plane' | 'sugar';

/** Physical tuning per item kind. Values live in constants.ts (`ITEM_SPECS`). */
export interface ItemSpec {
  radius: number;
  mass: number;
  /** Quadratic drag: acceleration = -dragK * |vRel| * vRel, where vRel = velocity - wind air velocity. */
  dragK: number;
  /** Normal restitution on hard surfaces, 0..1. */
  restitution: number;
  /** Tangential velocity kept per bounce is (1 - friction). */
  friction: number;
  /** Multiplier on wind influence (1 = paper ball). */
  windFactor: number;
}

/** Surface hit by a projectile; drives bounce sounds and particles. */
export type Surface = 'floor' | 'desk' | 'wall' | 'glass' | 'bin' | 'character' | 'soft';

/**
 * Semantic visual for colliders and decor. The scene maps each kind to a model (or a toy-block fallback) and
 * fits it into the given extents. 'none' = invisible collider whose visual comes from another list
 * (watchers, fans, bins).
 */
export type PropKind =
  | 'desk'
  | 'officeChair'
  | 'monitor'
  | 'keyboard'
  | 'mouse'
  | 'mug'
  | 'paperStack'
  | 'chipsBag'
  | 'bookshelf'
  | 'cabinet'
  | 'plant'
  | 'trashBin'
  | 'standFan'
  | 'glassWall'
  | 'door'
  | 'window'
  | 'skyline'
  | 'wallClock'
  | 'ceilingLamp'
  | 'fridge'
  | 'microwave'
  | 'coffeeMachine'
  | 'counter'
  | 'none';

// ---------------------------------------------------------------------------------------------------------------
// Level data
// ---------------------------------------------------------------------------------------------------------------

interface ColliderCommon {
  id: string;
  surface: Surface;
  prop: PropKind;
}

/** Oriented box. `half` = half extents in the box's local frame; `yaw` rotates it around +Y (default 0). */
export interface BoxCollider extends ColliderCommon {
  shape: 'box';
  center: Vec3;
  half: Vec3;
  yaw?: number;
}

export interface SphereCollider extends ColliderCommon {
  shape: 'sphere';
  center: Vec3;
  radius: number;
}

/** Vertical cylinder standing on `base` (bottom center). */
export interface CylinderCollider extends ColliderCommon {
  shape: 'cylinder';
  base: Vec3;
  radius: number;
  height: number;
}

export type Collider = BoxCollider | SphereCollider | CylinderCollider;

export type RoomWall = 'minX' | 'maxX' | 'minZ' | 'maxZ';

/** Room interior as an AABB. Projectiles bounce off all six faces; floor is min.y = 0, ceiling is max.y. */
export interface RoomDef {
  min: Vec3;
  max: Vec3;
  /** Walls that are windows (surface 'glass', city skyline behind them). */
  windowWalls: RoomWall[];
}

/** Open-top cylindrical trash bin. A projectile scores when it drops below the rim inside the radius. */
export interface BinDef {
  id: string;
  base: Vec3;
  /** Outer radius at the rim. */
  radius: number;
  height: number;
  /** Tube thickness of the rim; hits on it bounce in or out (the "擦框" moment). */
  rimThickness: number;
  /** Visual: trash bin (default) or a mug you drop sugar into. Physics is the same open cylinder. */
  style?: 'bin' | 'cup';
}

/**
 * Oscillating fan. Current facing yaw = baseYaw + oscAmplitude * sin(2π * time / oscPeriod + oscPhase).
 * Air leaves the head along that facing inside a cone; air speed falls off linearly from `airSpeed` at the head
 * to 0 at `reach`. The fan model stands on the floor below `head`.
 */
export interface FanDef {
  id: string;
  head: Vec3;
  baseYaw: number;
  oscAmplitude: number;
  oscPeriod: number;
  oscPhase: number;
  airSpeed: number;
  reach: number;
  coneHalfAngle: number;
}

export type WatcherKind = 'boss' | 'coworker' | 'camera';

/** Telegraph shown/played during a watcher's warning phase. */
export type WarningCue = 'cough' | 'cupDown' | 'exclaim' | 'chairCreak' | 'stretch' | 'ding';

/** 'away' = leaves during lunch (walks `awayPath`); 'stay' = keeps working through lunch. */
export type LunchBehavior = 'away' | 'stay';

/** Durations in seconds. Ranges are [min, max], rolled with the session RNG. */
export interface WatcherSchedule {
  busy: [number, number];
  /** Length of the very first busy phase, so the opening seconds are safe. */
  firstBusy: [number, number];
  warning: number;
  look: [number, number];
  /**
   * Short random checks: each cycle the look is a glance with this chance, using its own (shorter, but at least
   * MIN_WARNING_SEC) warning and a short look. Skipped during lunch.
   */
  glance?: { chance: number; warning: number; look: [number, number] };
  /** Busy range used during lunch by watchers whose lunch is 'stay' (e.g. eating at the desk). */
  lunchBusy?: [number, number];
}

/** 'regular' = scheduled look; 'glance' = short random check; 'patrol' = scripted walk-around (see BeatDef). */
export type LookKind = 'regular' | 'glance' | 'patrol';

/**
 * Scripted moments of the workday. Clock times are minutes since midnight.
 * - patrol: at `atMin` the watcher stands up (warning with `cue`), walks along its awayPath to
 *   `awayPath[toWaypoint]` watching the room, pauses there scanning ±`sweep` around the player for `pause`
 *   seconds, and walks back. If busy it starts at once, otherwise right after the current look.
 * - pace: between `fromMin` and `toMin` the watcher's busy phases are scaled by `busyScale` (< 1 = checks more
 *   often), and its glance chance is replaced by `glanceChance` if given.
 */
export type BeatDef =
  | { kind: 'patrol'; watcherId: string; atMin: number; warning: number; cue: WarningCue; toWaypoint: number; pause: number; sweep: number }
  | { kind: 'pace'; watcherId: string; fromMin: number; toMin: number; busyScale: number; glanceChance?: number };

/**
 * Someone who can catch the player. Cycle: busy -> warning -> looking -> busy (plus away at lunch).
 * Seeing: only while 'looking'. The player's eye or hands must be within `view.range` of `head`, inside the cone
 * of half-angle `view.halfAngle` around the current head direction (yaw + pitch), with a clear line of sight.
 * Every collider blocks sight except glass and the watcher's own body.
 */
export interface WatcherDef {
  id: string;
  kind: WatcherKind;
  /** Display name, Chinese. */
  name: string;
  /** Floor point under the (seated) body. */
  position: Vec3;
  /** Head center: view-cone origin and anchor for bubbles. Head targets sit here too. */
  head: Vec3;
  bodyRadius: number;
  bodyHeight: number;
  /** Body and head yaw while busy. Boss faces the player but reads (head down); the coworker faces away. */
  busyYaw: number;
  /** Head pitch while busy (negative = looking down at documents/keyboard). */
  busyPitch: number;
  /** While looking: true = head turns to face the player's seat; false = scans around busyYaw. */
  lookAtPlayer: boolean;
  /** Side-to-side scan amplitude while looking, radians (0 = none). */
  lookSweep: number;
  view: { halfAngle: number; range: number };
  schedule: WatcherSchedule;
  /** One cue is picked per warning. */
  warningCues: WarningCue[];
  lunch: LunchBehavior;
  /** Floor waypoints walked when going away (in order) and back (reverse). Visual only. Empty if never away. */
  awayPath: Vec3[];
  /** Noise reaching this watcher makes it look almost immediately. */
  reactsToNoise: boolean;
  /** Suspicion gained per second while this watcher sees the player misbehaving. */
  suspicionPerSec: number;
}

export type HoldAction = 'eat' | 'doodle' | 'stickNote';

/** Press-and-hold misbehavior spot. Pressing it starts a hold; releasing cancels (pose snaps back to working). */
export interface HoldSpotDef {
  id: string;
  /** Short Chinese label for hints, e.g. 偷吃薯片. */
  label: string;
  action: HoldAction;
  prop: PropKind;
  /** Center of the object / touch target. */
  position: Vec3;
  /** World-space radius of the touch target sphere used by `Stage.pickHoldSpot`. */
  pickRadius: number;
  /** Seconds of holding needed to complete. */
  holdSec: number;
  /** Radius of the noise emitted while holding (0 = silent). */
  noiseRadius: number;
  /** Seconds between noise pulses while holding (e.g. each chip crunch). */
  noiseInterval: number;
  /** true = progress is kept after releasing; false = resets to 0. */
  persistProgress: boolean;
}

export type TargetKind = 'head' | 'cup' | 'object';

/** Sphere that registers hits (`targetHit`) and bounces projectiles. */
export interface TargetDef {
  id: string;
  kind: TargetKind;
  label: string;
  center: Vec3;
  radius: number;
  /** Owner: reacts to the hit, and the target is inactive while the owner is away. */
  watcherId: string | null;
  /** Radius of the noise a hit makes. */
  noiseRadius: number;
}

export type TaskKind = 'binScore' | 'hitTarget' | 'holdComplete';

interface TaskCommon {
  id: string;
  /** Chinese checklist text. */
  label: string;
  /** Hidden tasks show as ？？？ until done and are not required to win. */
  hidden: boolean;
  /** How many times the condition must happen. */
  count: number;
}

export type TaskDef =
  | (TaskCommon & {
      kind: 'binScore';
      binId: string;
      /** If set, the score only counts while this watcher is out on a patrol (pathT above 0.8). */
      duringPatrol?: string;
    })
  | (TaskCommon & { kind: 'hitTarget'; targetId: string })
  | (TaskCommon & { kind: 'holdComplete'; spotId: string });

/**
 * Stars are awarded on a win. Star 1 = all non-hidden tasks done (the win condition itself).
 * Star 2 = maxSuspicion never exceeded `star2MaxSuspicion`. Star 3 = every task in `star3TaskIds` done.
 */
export interface StarRules {
  star2MaxSuspicion: number;
  star3TaskIds: string[];
}

export interface SuspicionRules {
  /** Passive decay per second while nobody sees misbehavior. */
  decayPerSec: number;
  /** Seconds after the last gain before decay starts. */
  decayDelay: number;
  /** Ascending thresholds that emit `suspicionDanger` when crossed (both directions). Caught at 1. */
  dangerThresholds: number[];
  /** A look that starts within this many seconds after misbehavior stopped counts as a near miss (好险). */
  nearMissWindow: number;
}

/** Minutes since midnight. Real time maps linearly: clockMin = startMin + (endMin - startMin) * time / duration. */
export interface WorkdayClock {
  startMin: number;
  endMin: number;
  lunchStartMin: number;
  lunchEndMin: number;
}

export interface PlayerDef {
  /** Floor point under the player's chair. */
  seat: Vec3;
  /** Camera position. */
  eye: Vec3;
  yaw: number;
  /** Camera pitch (slightly negative to show the desk). */
  pitch: number;
  /**
   * Vertical field of view in degrees at the 9:16 design aspect. On taller screens the stage keeps the 9:16
   * horizontal FOV (widening the vertical one) so the layout stays framed; on wider screens it keeps fovY.
   */
  fovY: number;
  /** Right hand position where thrown items spawn. */
  throwOrigin: Vec3;
  /** Seconds to crumple the next item after a throw (reload). Paused while holding a spot. */
  throwCooldown: number;
  /**
   * Seconds after a throw during which the pose stays 'throwing' and counts as misbehaving (follow-through and
   * crumpling the next ball; level01 sets it equal to throwCooldown).
   */
  throwGrace: number;
}

export interface LevelItems {
  /** Available kinds; the first is the default held item. */
  kinds: ItemKind[];
  /** Total throwables for the level; null = unlimited. */
  limit: number | null;
}

/** Non-colliding visual placement. */
export interface DecorDef {
  id: string;
  prop: PropKind;
  base: Vec3;
  yaw: number;
  /** Approximate full extents (x width, y height, z depth) in the prop's local frame, for fitting models. */
  size?: Vec3;
}

export interface LevelDef {
  id: string;
  /** Chinese display name, e.g. 工位区·周一. */
  name: string;
  /** Real seconds for the whole workday. */
  durationSec: number;
  clock: WorkdayClock;
  player: PlayerDef;
  items: LevelItems;
  room: RoomDef;
  /** Static geometry projectiles collide with (desks, glass walls, watcher bodies, ...). Excludes bins/targets. */
  colliders: Collider[];
  bins: BinDef[];
  fans: FanDef[];
  watchers: WatcherDef[];
  holdSpots: HoldSpotDef[];
  targets: TargetDef[];
  tasks: TaskDef[];
  stars: StarRules;
  suspicion: SuspicionRules;
  /** Point where `SessionState.wind` is sampled for the HUD (middle of the main throw lane). */
  windProbe: Vec3;
  /** Unit vector pointing toward the sun at noon. The scene animates light color/angle with dayProgress. */
  sunDirection: Vec3;
  decor: DecorDef[];
  /** Scripted beats of the workday (patrols, busier stretches). */
  beats?: BeatDef[];
}

// ---------------------------------------------------------------------------------------------------------------
// Input intents (UI -> session)
// ---------------------------------------------------------------------------------------------------------------

/**
 * A finished throw gesture, normalized so it does not depend on screen size or orientation.
 * - dx: horizontal finger travel / viewport height. Positive = finger moved right = aim right.
 * - dy: vertical finger travel / viewport height. Positive = finger moved UP (screen y decreased).
 *   A throw needs dy > 0; see `isThrowSwipe` in launch.ts.
 * - durationMs: duration of the stroke in ms (from the start of the upward motion to release).
 */
export interface SwipeInput {
  dx: number;
  dy: number;
  durationMs: number;
}

/**
 * Everything the UI can ask of the session. `Session` exposes one method per intent; `dispatch` accepts the
 * union (handy for tests and replays).
 * - aimStart: finger down on the throw area (raises the hand, pose 'aiming').
 * - aimCancel: finger lifted without a valid throw.
 * - throw: finished swipe.
 * - holdStart / holdEnd: press and release on a hold spot.
 * - clockOut: 下班 once all required tasks are done (ends the level as a win).
 */
export type InputIntent =
  | { type: 'aimStart' }
  | { type: 'aimCancel' }
  | { type: 'throw'; swipe: SwipeInput }
  | { type: 'holdStart'; spotId: string }
  | { type: 'holdEnd' }
  | { type: 'clockOut' };

/** Maps a swipe to the initial world velocity (m/s) of a thrown item. Implemented in launch.ts. */
export type SwipeToLaunch = (swipe: SwipeInput, level: LevelDef, kind?: ItemKind) => Vec3;

// ---------------------------------------------------------------------------------------------------------------
// Session state snapshot (session -> scene/HUD, read every frame)
// ---------------------------------------------------------------------------------------------------------------

/**
 * - intro: created, waiting for `start()`; clock frozen.
 * - playing: workday running.
 * - caught / won / timeUp: terminal. Projectiles and watcher animation may keep simulating; the clock is frozen.
 * Win: all tasks (hidden included) done -> won immediately. All required done -> `requiredDone` and the player
 * may `clockOut()`. At 18:00: won if requiredDone, else timeUp.
 */
export type Phase = 'intro' | 'playing' | 'caught' | 'won' | 'timeUp';

/** 'holding' = doing a hold action; 'aiming' = finger down, hand raised; 'throwing' = within throwGrace. */
export type PlayerPose = 'working' | 'holding' | 'aiming' | 'throwing';

export type WatcherStatus = 'busy' | 'warning' | 'looking' | 'away';
export type WatcherMood = 'normal' | 'suspicious' | 'angry' | 'surprised';
export type WatcherBubble = 'question' | 'exclaim' | 'anger';
export type LookReason = 'schedule' | 'noise' | 'hit';
export type NoiseSource = 'hold' | 'hit' | 'bin' | 'bounce';
export type Misbehavior = 'holding' | 'throwing';
export type ThrowRejectReason = 'notPlaying' | 'holding' | 'cooldown' | 'noAmmo' | 'weakSwipe';

/** [star1, star2, star3] as defined by StarRules. */
export type StarFlags = [boolean, boolean, boolean];

export interface ProjectileState {
  id: number;
  kind: ItemKind;
  /** Position at the end of the latest step. Render at lerp(prevPos, pos, session.alpha). */
  pos: Vec3;
  /** Position at the start of the latest step. */
  prevPos: Vec3;
  vel: Vec3;
  /** Visual orientation as XYZ Euler angles (radians); integrates `spin`. */
  rot: Vec3;
  /** Angular velocity, rad/s. */
  spin: Vec3;
  resting: boolean;
  /** Bin it ended up in, if any. */
  binId: string | null;
  /** Seconds since thrown. */
  age: number;
  bounces: number;
}

export interface WatcherState {
  id: string;
  state: WatcherStatus;
  /** Seconds spent in the current state. */
  stateTime: number;
  /** Planned length of the current state in seconds (Infinity when open-ended, e.g. away until lunch ends). */
  stateDuration: number;
  bodyYaw: number;
  headYaw: number;
  headPitch: number;
  /** True when the player's seat is inside the view cone while looking (misbehaving or not). */
  seesPlayer: boolean;
  /** 0..1 progress through the warning phase; 0 outside it. */
  warning: number;
  /** Why the current look started; null when not looking. */
  lookReason: LookReason | null;
  mood: WatcherMood;
  bubble: WatcherBubble | null;
  /** Position along awayPath: 0 = at the desk, 1 = fully away. */
  pathT: number;
  /**
   * Current floor point under the body: `position` at the desk, a point on [position, ...awayPath] while walking
   * (bodyYaw then faces the walking direction). Walking happens while 'away' (lunch) and during a 'patrol' look,
   * where the watcher is 'looking' and sees from its moving head. Always set by the session.
   */
  pos?: Vec3;
  /** Kind of the upcoming or current look during 'warning' and 'looking'; null otherwise. Always set. */
  lookKind?: LookKind | null;
  /** 嫁祸: watcher being blamed during this look (the head turns to them; the player is not watched). */
  blamedId?: string | null;
  /**
   * 0..1 accumulated noise this watcher has heard (drains slowly). At 1 it reacts (watcherAlert). From 0.5 a busy
   * watcher's mood is 'suspicious', a cue for an ear twitch or a half-turn. Always set by the session.
   */
  alert?: number;
}

export interface FanState {
  id: string;
  /** Current facing yaw. */
  yaw: number;
  on: boolean;
}

export interface TaskState {
  id: string;
  label: string;
  kind: TaskKind;
  hidden: boolean;
  done: boolean;
  progress: number;
  target: number;
}

export interface HoldState {
  spotId: string;
  /** 0..1 */
  progress: number;
}

export interface SessionStats {
  throws: number;
  binScores: number;
  /** Bin scores that never touched a rim. */
  swishes: number;
  targetHits: number;
  holdsCompleted: number;
  // The fields below are always set by the session; optional only to keep the contract additive.
  /** Bin scores that touched a rim first (擦框进). */
  rimIns?: number;
  /** Longest bin score, horizontal meters. */
  longestScore?: number;
  /** Looks that noticed misbehavior or a flying ball (`spotted` events). */
  spotted?: number;
  nearMisses?: number;
  maxSuspicion?: number;
  /** Times the boss blamed someone else (`framed` events). */
  framed?: number;
}

/**
 * Snapshot read by the renderer and HUD every frame. `Session.getState()` returns a live object that the
 * session mutates in place each step: treat it as read-only and copy anything you need to keep.
 */
export interface SessionState {
  levelId: string;
  phase: Phase;
  /** Simulation seconds since start(). */
  time: number;
  /** Real seconds left in the workday. */
  timeLeft: number;
  /** Workday clock, minutes since midnight (fractional). */
  clockMin: number;
  /** 0 at 9:00 .. 1 at 18:00; drives lighting. */
  dayProgress: number;
  lunch: boolean;
  /** 0..1; 1 = caught. */
  suspicion: number;
  maxSuspicion: number;
  pose: PlayerPose;
  /** Item in hand, null while reloading, holding a spot, or out of ammo. */
  heldItem: ItemKind | null;
  /** Throwables left, null = unlimited. */
  ammo: number | null;
  /** 0..1 reload progress; 1 = next item ready. */
  reload: number;
  hold: HoldState | null;
  /** Saved progress per hold spot id, 0..1. */
  holdProgress: Record<string, number>;
  projectiles: ProjectileState[];
  watchers: WatcherState[];
  /** Air velocity (m/s) at level.windProbe. */
  wind: Vec3;
  fans: FanState[];
  tasks: TaskState[];
  /** All non-hidden tasks are done; clockOut() is allowed. */
  requiredDone: boolean;
  nearMisses: number;
  stats: SessionStats;
  /** Set when phase becomes 'won'. */
  stars: number | null;
  starFlags: StarFlags | null;
  /** Watcher that caught the player when phase is 'caught'. */
  caughtBy: string | null;
  /** Current misbehavior by pose ('aiming' counts as 'throwing'); null while working. Always set by the session. */
  misbehavior?: Misbehavior | null;
  /** Watcher whose gaze is raising suspicion right now (the strongest one), null if none. Always set. */
  spottedBy?: string | null;
}

// ---------------------------------------------------------------------------------------------------------------
// Events (session -> scene/audio/UI)
// ---------------------------------------------------------------------------------------------------------------

/**
 * Payload per event type. Every event also carries `type` and `t` (sim time). Events are queued during
 * `update()` / intent calls and handed out once by `drainEvents()`, in emission order.
 */
export interface GameEventMap {
  /** start() was called; the workday is running. */
  levelStart: {};
  /** An item left the hand. */
  throw: { projectileId: number; kind: ItemKind; origin: Vec3; velocity: Vec3 };
  /** A throw intent was ignored (for a shake/denied sound). */
  throwRejected: { reason: ThrowRejectReason };
  /**
   * Bounce off static geometry or the room. colliderId is null for room faces and the bin id for bin walls and
   * floors (surface 'bin'). Rim touches are `binRim` and target hits are `targetHit` instead.
   */
  projectileBounce: {
    projectileId: number;
    surface: Surface;
    pos: Vec3;
    normal: Vec3;
    impactSpeed: number;
    colliderId: string | null;
  };
  /** Hit a bin rim (may still go in or out). */
  binRim: { projectileId: number; binId: string; pos: Vec3; impactSpeed: number };
  /** Entered a bin. rimTouches = 0 means a clean swish. distance = horizontal throw distance in meters. */
  binScore: { projectileId: number; binId: string; rimTouches: number; distance: number };
  /** Hit a target sphere. watcherId = the target's owner, if any. */
  targetHit: { projectileId: number; targetId: string; watcherId: string | null; pos: Vec3; impactSpeed: number };
  /** Came to rest (on the floor, a desk, or inside a bin). */
  projectileRest: { projectileId: number; pos: Vec3; binId: string | null };
  /** Despawned (e.g. too many resting balls). Remove its visual. */
  projectileRemoved: { projectileId: number };
  holdStart: { spotId: string };
  holdComplete: { spotId: string };
  /** Released before completion. progress = saved progress after release (0 if not persistent). */
  holdCancel: { spotId: string; progress: number };
  poseChange: { from: PlayerPose; to: PlayerPose };
  /** Something audible happened; watchers within radius may react. */
  noise: { pos: Vec3; radius: number; source: NoiseSource };
  /** A look is coming after `duration` seconds (never below MIN_WARNING_SEC). */
  watcherWarning: { watcherId: string; cue: WarningCue; lookKind?: LookKind; duration?: number };
  /**
   * A noise or a hit at `pos` startled a busy watcher (the '?' / anger moment). For 'noise' a short warning
   * (bubble 'question') follows, then watcherLookStart{reason: 'noise'}; for 'hit' the look starts at once.
   */
  watcherAlert: { watcherId: string; reason: 'noise' | 'hit'; pos: Vec3 };
  watcherLookStart: { watcherId: string; reason: LookReason; lookKind?: LookKind };
  watcherLookEnd: { watcherId: string };
  /** Started leaving (lunch). */
  watcherAway: { watcherId: string };
  /** Back at the desk and busy again. */
  watcherReturn: { watcherId: string };
  /** A looking watcher saw misbehavior (fires once per look). */
  spotted: { watcherId: string; activity: Misbehavior };
  /** Suspicion crossed one of `SuspicionRules.dangerThresholds`. */
  suspicionDanger: { threshold: number; rising: boolean; suspicion: number };
  /** 好险: a look began right after the player stopped misbehaving. count = total so far. */
  nearMiss: { watcherId: string; count: number };
  /** Suspicion reached 1. Phase becomes 'caught'. */
  caught: { watcherId: string };
  /** A watcher blamed someone else for a hit (嫁祸). */
  framed: { watcherId: string; blamedWatcherId: string };
  taskProgress: { taskId: string; progress: number; target: number };
  taskComplete: { taskId: string; hidden: boolean };
  /** All non-hidden tasks are done; the UI can offer 下班. */
  allRequiredDone: {};
  /** Phase becomes 'won'. */
  levelComplete: { stars: number; starFlags: StarFlags };
  /** Reached 18:00 without finishing the required tasks. Phase becomes 'timeUp'. */
  timeUp: {};
  /** The wall clock passed a full hour (10..18). */
  clockHour: { hour: number };
  lunchStart: {};
  lunchEnd: {};
  /** A fan reversed its sweep or switched on/off. Continuous values are in SessionState.wind/fans. */
  windChange: { fanId: string; wind: Vec3 };
}

export type GameEventType = keyof GameEventMap;

export type GameEvent = {
  [K in GameEventType]: { type: K; t: number } & GameEventMap[K];
}[GameEventType];

/** Narrow helper: `GameEventOf<'binScore'>`. */
export type GameEventOf<K extends GameEventType> = Extract<GameEvent, { type: K }>;

// ---------------------------------------------------------------------------------------------------------------
// Session API (implemented in session.ts)
// ---------------------------------------------------------------------------------------------------------------

export interface Session {
  readonly level: LevelDef;
  readonly seed: number;
  /** Interpolation factor in [0, 1): leftover accumulator / fixed step after the last update(). */
  readonly alpha: number;
  readonly paused: boolean;
  /** intro -> playing. Emits levelStart. No-op in other phases. */
  start(): void;
  /** Advance by real seconds (clamped to MAX_FRAME_DT) using fixed 1/120 s steps. No-op while paused. */
  update(realDt: number): void;
  aimStart(): void;
  aimCancel(): void;
  /** Returns true if an item was thrown; otherwise emits throwRejected. */
  throwItem(swipe: SwipeInput): boolean;
  /** Returns true if the hold started. */
  holdStart(spotId: string): boolean;
  holdEnd(): void;
  /** Ends the level as a win if requiredDone. Returns true on success. */
  clockOut(): boolean;
  dispatch(intent: InputIntent): void;
  /** Returns and clears queued events. */
  drainEvents(): GameEvent[];
  getState(): Readonly<SessionState>;
  pause(): void;
  resume(): void;
}

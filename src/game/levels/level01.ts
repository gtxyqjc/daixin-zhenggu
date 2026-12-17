import type { LevelDef } from '../types';
import { dirToYaw, normalize, vec3 as v } from '../vec3';

/**
 * 第一关：工位区·周一. Single source of truth for the layout: the scene places models here and the logic
 * collides against the same numbers.
 *
 * Composed for a portrait first-person camera (fovY 55°, pitch -0.14). On a 9:16 to 19.5:9 phone the horizontal
 * half-FOV is only ~13.5°..16°, so every gameplay object sits within ±12° of straight ahead:
 *   foreground   own desk top (z -0.24..-1.0), keyboard bottom-center, monitor edge bottom-left, chips left of center
 *   ~3.4 m       near trash bin, slightly left (-3°)
 *   ~4.4 m       卷王 seated with his back to us, right (+10°); his cup on the desk just left of him
 *   ~4.7 m       oscillating stand fan by the window, left (-12°), blowing across the throw lanes
 *   ~8.3 m       boss-door bin (hidden task), left (-5°), beside the open glass door
 *   ~10.5 m      boss behind his desk in the glass office, dead ahead
 *   left wall    window band with the city skyline, visible beyond ~5 m
 * Sight lines from the eye to both bins and both heads are clear of other geometry.
 */
export const level01: LevelDef = {
  id: 'level01',
  name: '工位区·周一',
  durationSec: 150,
  clock: { startMin: 9 * 60, endMin: 18 * 60, lunchStartMin: 12 * 60, lunchEndMin: 13 * 60 },

  player: {
    seat: v(0, 0, 0),
    eye: v(0, 1.15, 0),
    yaw: 0,
    pitch: -0.14,
    fovY: 55,
    throwOrigin: v(0.1, 0.95, -0.55),
    // Crumpling the next ball takes as long as the follow-through: both count as the visible 'throwing' pose.
    throwCooldown: 1.3,
    throwGrace: 1.3,
  },

  items: { kinds: ['paper'], limit: null },

  room: { min: v(-1.35, 0, -12.6), max: v(3.4, 2.8, 1.6), windowWalls: ['minX'] },

  colliders: [
    // Player's own desk and monitor (only the monitor's right edge is on screen).
    { id: 'myDesk', shape: 'box', center: v(0, 0.37, -0.62), half: v(0.7, 0.37, 0.38), yaw: Math.PI, surface: 'desk', prop: 'desk' },
    { id: 'myMonitor', shape: 'box', center: v(-0.5, 1.0, -0.88), half: v(0.28, 0.19, 0.03), yaw: Math.PI, surface: 'desk', prop: 'monitor' },

    // 卷王's desk row (he sits on the +Z side facing -Z) and an empty neighbour desk row on the right.
    { id: 'jwDesk', shape: 'box', center: v(0.85, 0.37, -5.1), half: v(0.55, 0.37, 0.35), yaw: Math.PI, surface: 'desk', prop: 'desk' },
    { id: 'jwMonitor', shape: 'box', center: v(0.9, 0.98, -5.3), half: v(0.26, 0.18, 0.03), yaw: Math.PI, surface: 'desk', prop: 'monitor' },
    { id: 'jwBody', shape: 'cylinder', base: v(0.75, 0, -4.35), radius: 0.26, height: 1.05, surface: 'character', prop: 'none' },
    { id: 'deskRightA', shape: 'box', center: v(2.5, 0.37, -2.0), half: v(0.7, 0.37, 0.38), yaw: Math.PI, surface: 'desk', prop: 'desk' },
    { id: 'deskRightB', shape: 'box', center: v(2.5, 0.37, -5.4), half: v(0.7, 0.37, 0.38), yaw: Math.PI, surface: 'desk', prop: 'desk' },

    // Fan stand (the fan visual comes from `fans`), window-side plant, corridor plant.
    { id: 'fanLeftStand', shape: 'cylinder', base: v(-0.95, 0, -4.6), radius: 0.18, height: 1.35, surface: 'desk', prop: 'none' },
    { id: 'windowPlant', shape: 'cylinder', base: v(-1.1, 0, -6.6), radius: 0.25, height: 1.3, surface: 'soft', prop: 'plant' },
    { id: 'corridorPlant', shape: 'cylinder', base: v(1.6, 0, -8.2), radius: 0.25, height: 1.2, surface: 'soft', prop: 'plant' },

    // Boss glass office: front wall at z = -8.6 with a doorway at x -0.45..0.35 (2.1 m high), side wall at x = 1.9.
    { id: 'bossGlassLeft', shape: 'box', center: v(-0.9, 1.4, -8.6), half: v(0.45, 1.4, 0.03), surface: 'glass', prop: 'glassWall' },
    { id: 'bossGlassHeader', shape: 'box', center: v(-0.05, 2.45, -8.6), half: v(0.4, 0.35, 0.03), surface: 'glass', prop: 'glassWall' },
    { id: 'bossGlassRight', shape: 'box', center: v(1.125, 1.4, -8.6), half: v(0.775, 1.4, 0.03), surface: 'glass', prop: 'glassWall' },
    { id: 'bossGlassSide', shape: 'box', center: v(1.9, 1.4, -10.6), half: v(0.03, 1.4, 2.0), surface: 'glass', prop: 'glassWall' },
    // Glass door hinged at the right jamb, swung open outward (toward the player), lying along Z at x = 0.35.
    { id: 'bossDoor', shape: 'box', center: v(0.35, 1.05, -8.2), half: v(0.4, 1.05, 0.02), yaw: -Math.PI / 2, surface: 'glass', prop: 'door' },
    { id: 'bossDesk', shape: 'box', center: v(0.2, 0.38, -9.65), half: v(0.75, 0.38, 0.4), yaw: 0, surface: 'desk', prop: 'desk' },
    { id: 'bossBody', shape: 'cylinder', base: v(0.2, 0, -10.5), radius: 0.34, height: 1.1, surface: 'character', prop: 'none' },
    { id: 'bossShelf', shape: 'box', center: v(0.2, 0.9, -12.4), half: v(0.8, 0.9, 0.18), yaw: Math.PI, surface: 'desk', prop: 'bookshelf' },
  ],

  bins: [
    { id: 'binNear', base: v(-0.2, 0, -3.4), radius: 0.17, height: 0.42, rimThickness: 0.015 },
    { id: 'binBoss', base: v(-0.75, 0, -8.25), radius: 0.17, height: 0.42, rimThickness: 0.015 },
  ],

  fans: [
    {
      id: 'fanLeft',
      head: v(-0.95, 1.15, -4.6),
      // Centered on the throw lanes ahead of the player, sweeping between "across the aisle" (+X) and "toward us" (+Z).
      baseYaw: dirToYaw(1.25, 2.2),
      oscAmplitude: 0.6,
      oscPeriod: 8,
      oscPhase: 0,
      airSpeed: 3.5,
      reach: 6,
      coneHalfAngle: 0.45,
    },
  ],

  watchers: [
    {
      id: 'boss',
      kind: 'boss',
      name: '老板',
      position: v(0.2, 0, -10.5),
      head: v(0.2, 1.3, -10.5),
      bodyRadius: 0.34,
      bodyHeight: 1.1,
      busyYaw: Math.PI,
      busyPitch: -0.5,
      lookAtPlayer: false,
      lookSweep: 0.35,
      view: { halfAngle: 0.75, range: 14 },
      // Regular looks get a long telegraph; quick looks (30%) only 0.75 s.
      schedule: {
        busy: [4.5, 9],
        firstBusy: [6, 8],
        warning: 1.2,
        look: [2, 3.2],
        glance: { chance: 0.3, warning: 0.75, look: [1.2, 1.8] },
      },
      warningCues: ['cough', 'cupDown', 'exclaim'],
      lunch: 'away',
      // Around the left of his desk, out through the doorway, then off to the corridor on the right.
      awayPath: [v(-0.95, 0, -10.5), v(-0.95, 0, -9.1), v(-0.05, 0, -9.0), v(-0.05, 0, -7.4), v(2.9, 0, -7.2)],
      reactsToNoise: true,
      suspicionPerSec: 1.4,
    },
    {
      id: 'juanwang',
      kind: 'coworker',
      name: '卷王',
      position: v(0.75, 0, -4.35),
      head: v(0.75, 1.2, -4.35),
      bodyRadius: 0.26,
      bodyHeight: 1.05,
      busyYaw: 0,
      busyPitch: -0.15,
      lookAtPlayer: true,
      lookSweep: 0,
      view: { halfAngle: 0.6, range: 7 },
      // Glances back often (40%: 0.6 s telegraph, ~1 s check); eats lunch at his desk.
      schedule: {
        busy: [4, 8.5],
        firstBusy: [4.5, 6.5],
        warning: 0.9,
        look: [1.4, 2.4],
        glance: { chance: 0.4, warning: 0.6, look: [0.7, 1.1] },
        lunchBusy: [9, 14],
      },
      warningCues: ['chairCreak', 'stretch'],
      lunch: 'stay',
      awayPath: [],
      reactsToNoise: true,
      suspicionPerSec: 0.85,
    },
  ],

  holdSpots: [
    {
      id: 'chips',
      label: '偷吃薯片',
      action: 'eat',
      prop: 'chipsBag',
      position: v(-0.14, 0.8, -0.9),
      pickRadius: 0.07,
      holdSec: 6.5,
      // Every crunch carries to 卷王 (3.6 m away): the second one in a bite makes him turn around.
      noiseRadius: 9,
      noiseInterval: 0.7,
      persistProgress: true,
    },
  ],

  targets: [
    { id: 'juanwangHead', kind: 'head', label: '卷王的后脑勺', center: v(0.75, 1.2, -4.35), radius: 0.14, watcherId: 'juanwang', noiseRadius: 5 },
    { id: 'juanwangCup', kind: 'cup', label: '卷王的咖啡杯', center: v(0.45, 0.8, -4.88), radius: 0.05, watcherId: 'juanwang', noiseRadius: 4 },
    { id: 'bossHead', kind: 'head', label: '老板的头', center: v(0.2, 1.3, -10.5), radius: 0.16, watcherId: 'boss', noiseRadius: 8 },
  ],

  tasks: [
    { id: 'binFive', kind: 'binScore', binId: 'binNear', count: 5, hidden: false, label: '把 5 个纸团扔进垃圾桶' },
    { id: 'hitJuanwang', kind: 'hitTarget', targetId: 'juanwangHead', count: 1, hidden: false, label: '用纸团砸中卷王的后脑勺' },
    { id: 'eatChips', kind: 'holdComplete', spotId: 'chips', count: 1, hidden: false, label: '趁没人看，吃完一包薯片' },
    { id: 'bossBin', kind: 'binScore', binId: 'binBoss', count: 1, hidden: true, label: '把纸团扔进老板门口的垃圾桶' },
  ],

  stars: { star2MaxSuspicion: 0.5, star3TaskIds: ['bossBin'] },

  suspicion: { decayPerSec: 0.05, decayDelay: 1.5, dangerThresholds: [0.5, 0.8], nearMissWindow: 0.45 },

  beats: [
    // 15:00 the boss stretches, walks out to his doorway scanning the office, then goes back.
    { kind: 'patrol', watcherId: 'boss', atMin: 15 * 60, warning: 1.5, cue: 'stretch', toWaypoint: 3, pause: 3, sweep: 0.5 },
    // Last 90 minutes: the boss checks more often.
    { kind: 'pace', watcherId: 'boss', fromMin: 16 * 60 + 30, toMin: 18 * 60, busyScale: 0.7, glanceChance: 0.45 },
  ],

  windProbe: v(0.1, 1.3, -2.6),
  sunDirection: normalize(v(-0.75, 0.55, -0.35)),

  decor: [
    { id: 'myKeyboard', prop: 'keyboard', base: v(-0.02, 0.74, -0.6), yaw: Math.PI, size: v(0.44, 0.03, 0.14) },
    { id: 'myMouse', prop: 'mouse', base: v(0.3, 0.74, -0.62), yaw: Math.PI, size: v(0.06, 0.03, 0.1) },
    { id: 'myPaperStack', prop: 'paperStack', base: v(0.22, 0.74, -0.92), yaw: Math.PI, size: v(0.22, 0.05, 0.3) },
    { id: 'jwChair', prop: 'officeChair', base: v(0.75, 0, -4.35), yaw: 0, size: v(0.55, 1.0, 0.55) },
    { id: 'jwKeyboard', prop: 'keyboard', base: v(0.85, 0.74, -4.95), yaw: Math.PI, size: v(0.44, 0.03, 0.14) },
    { id: 'jwPaperStack', prop: 'paperStack', base: v(1.2, 0.74, -5.0), yaw: Math.PI, size: v(0.22, 0.12, 0.3) },
    { id: 'bossChair', prop: 'officeChair', base: v(0.2, 0, -10.5), yaw: Math.PI, size: v(0.65, 1.15, 0.65) },
    { id: 'bossMonitor', prop: 'monitor', base: v(0.75, 0.76, -9.85), yaw: 0, size: v(0.5, 0.35, 0.05) },
    { id: 'bossMug', prop: 'mug', base: v(-0.3, 0.76, -9.5), yaw: Math.PI, size: v(0.09, 0.1, 0.09) },
    { id: 'bossPlant', prop: 'plant', base: v(-1.05, 0, -12.1), yaw: Math.PI, size: v(0.5, 1.3, 0.5) },
    { id: 'wallClock', prop: 'wallClock', base: v(1.1, 2.25, -8.56), yaw: Math.PI, size: v(0.36, 0.36, 0.05) },
    { id: 'windowBand', prop: 'window', base: v(-1.33, 0.8, -5.5), yaw: -Math.PI / 2, size: v(14, 1.8, 0.06) },
    { id: 'skyline', prop: 'skyline', base: v(-30, 0, -5), yaw: -Math.PI / 2, size: v(60, 25, 1) },
    { id: 'lampA', prop: 'ceilingLamp', base: v(0.3, 2.8, -2.2), yaw: 0 },
    { id: 'lampB', prop: 'ceilingLamp', base: v(0.3, 2.8, -5.8), yaw: 0 },
    { id: 'lampBoss', prop: 'ceilingLamp', base: v(0.2, 2.8, -10.4), yaw: 0 },
  ],
};

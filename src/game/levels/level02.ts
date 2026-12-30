import type { LevelDef } from '../types';
import { dirToYaw, normalize, vec3 as v } from '../vec3';

/**
 * 第二关：茶水间·周二. Portrait composition.
 *
 *   foreground   pantry bar: pudding left, sugar dish right
 *   ~2.8 m       pantry bin in the aisle
 *   ~4.8 m       LEFT counter only: coffee machine and both cups. It must not cover the boss.
 *   ~5.2 m       卷王 on the right, back to us
 *   ~6.6 m       boss seated dead ahead, fully visible, same idea as Monday's glass office
 *
 * Coffee walk stays behind the counter: the boss steps left, stands at the machine, and never
 * walks into the player's foreground.
 */
export const level02: LevelDef = {
  id: 'level02',
  name: '茶水间·周二',
  durationSec: 160,
  clock: { startMin: 9 * 60, endMin: 18 * 60, lunchStartMin: 12 * 60, lunchEndMin: 13 * 60 },

  player: {
    seat: v(0, 0, 0),
    eye: v(0, 1.18, 0),
    yaw: 0,
    pitch: -0.16,
    fovY: 55,
    throwOrigin: v(0.1, 1.0, -0.52),
    throwCooldown: 0.95,
    throwGrace: 0.95,
  },

  items: { kinds: ['sugar'], limit: null },

  room: { min: v(-1.55, 0, -8.4), max: v(2.45, 2.8, 1.4), windowWalls: ['minX'] },

  colliders: [
    { id: 'pantryBar', shape: 'box', center: v(0, 0.45, -0.62), half: v(0.78, 0.45, 0.36), yaw: Math.PI, surface: 'desk', prop: 'counter' },

    { id: 'pantryCounter', shape: 'box', center: v(-0.78, 0.31, -4.85), half: v(0.48, 0.31, 0.3), yaw: Math.PI, surface: 'desk', prop: 'counter' },
    { id: 'coffeeMachine', shape: 'box', center: v(-0.86, 0.82, -4.98), half: v(0.16, 0.2, 0.14), yaw: Math.PI, surface: 'desk', prop: 'coffeeMachine' },

    { id: 'microCounter', shape: 'box', center: v(1.02, 0.37, -5.75), half: v(0.28, 0.37, 0.24), yaw: Math.PI, surface: 'desk', prop: 'counter' },
    { id: 'microwave', shape: 'box', center: v(1.02, 0.9, -5.8), half: v(0.2, 0.16, 0.15), yaw: Math.PI, surface: 'desk', prop: 'microwave' },
    { id: 'jwBody', shape: 'cylinder', base: v(0.98, 0, -5.15), radius: 0.26, height: 1.05, surface: 'character', prop: 'none' },

    { id: 'fridge', shape: 'box', center: v(1.95, 0.9, -6.7), half: v(0.28, 0.9, 0.28), yaw: 0, surface: 'desk', prop: 'fridge' },
    { id: 'cooler', shape: 'cylinder', base: v(1.85, 0, -3.15), radius: 0.18, height: 1.35, surface: 'desk', prop: 'none' },
    { id: 'fanStand', shape: 'cylinder', base: v(-0.98, 0, -4.55), radius: 0.15, height: 1.15, surface: 'desk', prop: 'none' },
    { id: 'windowPlant', shape: 'cylinder', base: v(-1.22, 0, -6.9), radius: 0.22, height: 1.15, surface: 'soft', prop: 'plant' },

    { id: 'bossBody', shape: 'cylinder', base: v(0.16, 0, -6.55), radius: 0.34, height: 1.1, surface: 'character', prop: 'none' },
    { id: 'pantryCabinet', shape: 'box', center: v(0.05, 1.05, -8.15), half: v(1.15, 1.05, 0.18), yaw: Math.PI, surface: 'desk', prop: 'cabinet' },
  ],

  bins: [
    { id: 'binPantry', base: v(-0.18, 0, -2.85), radius: 0.17, height: 0.42, rimThickness: 0.015 },
    { id: 'bossCup', base: v(-0.72, 0.62, -4.62), radius: 0.095, height: 0.13, rimThickness: 0.012, style: 'cup' },
    { id: 'jwCup', base: v(-0.42, 0.62, -4.64), radius: 0.09, height: 0.125, rimThickness: 0.012, style: 'cup' },
  ],

  fans: [
    {
      id: 'fanPantry',
      head: v(-0.98, 1.15, -4.55),
      baseYaw: dirToYaw(1.15, 2.1),
      oscAmplitude: 0.5,
      oscPeriod: 7.5,
      oscPhase: 0.4,
      airSpeed: 3.4,
      reach: 5.2,
      coneHalfAngle: 0.42,
    },
  ],

  watchers: [
    {
      id: 'boss',
      kind: 'boss',
      name: '老板',
      position: v(0.16, 0, -6.55),
      head: v(0.16, 1.28, -6.55),
      bodyRadius: 0.34,
      bodyHeight: 1.1,
      busyYaw: Math.PI,
      busyPitch: -0.42,
      lookAtPlayer: false,
      lookSweep: 0.34,
      view: { halfAngle: 0.72, range: 10 },
      schedule: {
        busy: [5, 9],
        firstBusy: [7, 9],
        warning: 1.15,
        look: [1.8, 2.8],
        glance: { chance: 0.25, warning: 0.7, look: [1.1, 1.6] },
      },
      warningCues: ['cough', 'cupDown', 'exclaim'],
      lunch: 'away',
      // Step left, then stand behind the counter at the coffee machine.
      awayPath: [v(0.08, 0, -6.55), v(0.08, 0, -5.35)],
      reactsToNoise: true,
      suspicionPerSec: 1.45,
    },
    {
      id: 'juanwang',
      kind: 'coworker',
      name: '卷王',
      position: v(0.98, 0, -5.15),
      head: v(0.98, 1.2, -5.15),
      bodyRadius: 0.26,
      bodyHeight: 1.05,
      busyYaw: 0,
      busyPitch: -0.12,
      lookAtPlayer: true,
      lookSweep: 0,
      view: { halfAngle: 0.58, range: 7 },
      schedule: {
        busy: [3.4, 6.8],
        firstBusy: [5, 6.5],
        warning: 0.9,
        look: [1.3, 2.2],
        glance: { chance: 0.5, warning: 0.65, look: [0.65, 1.05] },
        lunchBusy: [8, 12],
      },
      warningCues: ['ding', 'chairCreak'],
      lunch: 'stay',
      awayPath: [],
      reactsToNoise: true,
      suspicionPerSec: 0.9,
    },
  ],

  holdSpots: [
    {
      id: 'pudding',
      label: '偷吃布丁',
      action: 'eat',
      prop: 'chipsBag',
      position: v(-0.18, 0.96, -0.78),
      pickRadius: 0.075,
      holdSec: 6,
      noiseRadius: 8,
      noiseInterval: 0.75,
      persistProgress: true,
    },
  ],

  targets: [
    { id: 'juanwangHead', kind: 'head', label: '卷王的后脑勺', center: v(0.98, 1.2, -5.15), radius: 0.14, watcherId: 'juanwang', noiseRadius: 5 },
    { id: 'bossHead', kind: 'head', label: '老板的头', center: v(0.16, 1.28, -6.55), radius: 0.16, watcherId: 'boss', noiseRadius: 8 },
  ],

  tasks: [
    { id: 'binThree', kind: 'binScore', binId: 'binPantry', count: 3, hidden: false, label: '方糖进垃圾桶' },
    { id: 'bossCoffee', kind: 'binScore', binId: 'bossCup', count: 2, hidden: false, label: '方糖进老板咖啡' },
    { id: 'hitJuanwang', kind: 'hitTarget', targetId: 'juanwangHead', count: 1, hidden: false, label: '砸中卷王后脑勺' },
    { id: 'eatPudding', kind: 'holdComplete', spotId: 'pudding', count: 1, hidden: false, label: '偷吃布丁' },
    {
      id: 'pourSugar',
      kind: 'binScore',
      binId: 'bossCup',
      count: 1,
      hidden: true,
      duringPatrol: 'boss',
      label: '倒咖啡时再丢一颗方糖',
    },
  ],

  stars: { star2MaxSuspicion: 0.5, star3TaskIds: ['pourSugar'] },

  suspicion: { decayPerSec: 0.05, decayDelay: 1.5, dangerThresholds: [0.5, 0.8], nearMissWindow: 0.45 },

  beats: [
    { kind: 'patrol', watcherId: 'boss', atMin: 9 * 60 + 40, warning: 1.4, cue: 'stretch', toWaypoint: 1, pause: 3.6, sweep: 0.45 },
    { kind: 'patrol', watcherId: 'boss', atMin: 11 * 60, warning: 1.3, cue: 'cupDown', toWaypoint: 1, pause: 3.2, sweep: 0.5 },
    { kind: 'patrol', watcherId: 'boss', atMin: 14 * 60, warning: 1.4, cue: 'stretch', toWaypoint: 1, pause: 3.6, sweep: 0.5 },
    { kind: 'patrol', watcherId: 'boss', atMin: 15 * 60 + 40, warning: 1.3, cue: 'cough', toWaypoint: 1, pause: 3.2, sweep: 0.45 },
    { kind: 'patrol', watcherId: 'boss', atMin: 16 * 60 + 50, warning: 1.2, cue: 'exclaim', toWaypoint: 1, pause: 2.8, sweep: 0.5 },
    { kind: 'pace', watcherId: 'juanwang', fromMin: 16 * 60 + 30, toMin: 18 * 60, busyScale: 0.72, glanceChance: 0.55 },
  ],

  windProbe: v(0.05, 1.22, -2.4),
  sunDirection: normalize(v(-0.75, 0.55, -0.35)),

  decor: [
    { id: 'sugarDish', prop: 'mug', base: v(0.28, 0.9, -0.82), yaw: Math.PI, size: v(0.11, 0.05, 0.11) },
    { id: 'jwChair', prop: 'officeChair', base: v(0.98, 0, -5.15), yaw: 0, size: v(0.55, 1.0, 0.55) },
    { id: 'bossChair', prop: 'officeChair', base: v(0.16, 0, -6.55), yaw: Math.PI, size: v(0.65, 1.15, 0.65) },
    { id: 'wallClock', prop: 'wallClock', base: v(1.15, 2.22, -8.12), yaw: Math.PI, size: v(0.34, 0.34, 0.05) },
    { id: 'windowBand', prop: 'window', base: v(-1.53, 0.8, -4.2), yaw: -Math.PI / 2, size: v(9.4, 1.8, 0.06) },
    { id: 'skyline', prop: 'skyline', base: v(-30, 0, -4), yaw: -Math.PI / 2, size: v(60, 25, 1) },
    { id: 'lampA', prop: 'ceilingLamp', base: v(0.15, 2.8, -2.0), yaw: 0 },
    { id: 'lampB', prop: 'ceilingLamp', base: v(0.15, 2.8, -5.2), yaw: 0 },
    { id: 'lampC', prop: 'ceilingLamp', base: v(1.25, 2.8, -6.5), yaw: 0 },
  ],
};

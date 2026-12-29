import type { LevelDef } from '../types';
import { dirToYaw, normalize, vec3 as v } from '../vec3';

/**
 * 第二关：茶水间·周二. Same portrait composition rules as level 1: gameplay sits within ±12° of straight ahead.
 *
 *   foreground   pantry counter (z -0.24..-1.0), laptop, pudding cup left of center, sugar dish
 *   ~2.9 m       pantry trash bin, slightly left
 *   ~3.4 m       back counter: boss coffee (center, signature), 卷王's mug to the right (hidden)
 *   ~4.0 m       卷王 at the microwave, back to us, right
 *   ~4.6 m       oscillating desk fan by the window, left; sugar barely feels the wind
 *   ~5.9 m       boss at the far table, facing us, reading; walks up for coffee on a schedule
 *   left wall    window band with the city skyline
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
    pitch: -0.22,
    fovY: 55,
    throwOrigin: v(0.1, 0.96, -0.55),
    throwCooldown: 0.95,
    throwGrace: 0.95,
  },

  items: { kinds: ['sugar'], limit: null },

  room: { min: v(-1.4, 0, -8.4), max: v(2.7, 2.8, 1.5), windowWalls: ['minX'] },

  colliders: [
    { id: 'myDesk', shape: 'box', center: v(0, 0.37, -0.62), half: v(0.72, 0.37, 0.38), yaw: Math.PI, surface: 'desk', prop: 'desk' },
    { id: 'myMonitor', shape: 'box', center: v(-0.48, 0.98, -0.88), half: v(0.26, 0.17, 0.03), yaw: Math.PI, surface: 'desk', prop: 'monitor' },

    // Back counter: coffee lives on top. Low enough that 卷王 and the mugs stay readable in portrait.
    { id: 'backCounter', shape: 'box', center: v(-0.28, 0.29, -3.55), half: v(0.62, 0.29, 0.34), yaw: 0, surface: 'desk', prop: 'none' },
    { id: 'coffeeMachine', shape: 'box', center: v(-0.55, 0.78, -3.72), half: v(0.16, 0.2, 0.14), yaw: 0, surface: 'desk', prop: 'coffeeMachine' },
    { id: 'microwave', shape: 'box', center: v(0.62, 0.9, -4.4), half: v(0.22, 0.16, 0.16), yaw: 0, surface: 'desk', prop: 'microwave' },

    { id: 'jwDesk', shape: 'box', center: v(0.62, 0.37, -4.55), half: v(0.4, 0.37, 0.28), yaw: Math.PI, surface: 'desk', prop: 'desk' },
    { id: 'jwBody', shape: 'cylinder', base: v(0.55, 0, -3.95), radius: 0.26, height: 1.05, surface: 'character', prop: 'none' },

    { id: 'fridge', shape: 'box', center: v(1.55, 0.9, -6.55), half: v(0.38, 0.9, 0.34), yaw: 0, surface: 'desk', prop: 'fridge' },
    { id: 'cooler', shape: 'cylinder', base: v(-0.95, 0, -5.9), radius: 0.2, height: 1.35, surface: 'desk', prop: 'none' },
    { id: 'fanStand', shape: 'cylinder', base: v(-0.98, 0, -4.55), radius: 0.16, height: 1.2, surface: 'desk', prop: 'none' },
    { id: 'windowPlant', shape: 'cylinder', base: v(-1.12, 0, -6.7), radius: 0.24, height: 1.2, surface: 'soft', prop: 'plant' },

    { id: 'bossTable', shape: 'box', center: v(-0.15, 0.28, -6.25), half: v(0.7, 0.28, 0.38), yaw: 0, surface: 'desk', prop: 'desk' },
    { id: 'bossBody', shape: 'cylinder', base: v(-0.15, 0, -5.85), radius: 0.34, height: 1.1, surface: 'character', prop: 'none' },
    { id: 'pantryCabinet', shape: 'box', center: v(0.1, 1.05, -8.15), half: v(1.15, 1.05, 0.2), yaw: Math.PI, surface: 'desk', prop: 'cabinet' },
  ],

  bins: [
    { id: 'binPantry', base: v(-0.28, 0, -2.85), radius: 0.17, height: 0.42, rimThickness: 0.015 },
    // Cartoon-big mugs so a sugar cube can actually drop in on a phone.
    { id: 'bossCup', base: v(-0.08, 0.58, -3.18), radius: 0.1, height: 0.14, rimThickness: 0.012, style: 'cup' },
    { id: 'jwCup', base: v(0.28, 0.58, -3.22), radius: 0.095, height: 0.135, rimThickness: 0.012, style: 'cup' },
  ],

  fans: [
    {
      id: 'fanPantry',
      head: v(-0.98, 1.12, -4.55),
      baseYaw: dirToYaw(1.15, 2.1),
      oscAmplitude: 0.55,
      oscPeriod: 7.5,
      oscPhase: 0.4,
      airSpeed: 3.2,
      reach: 5.5,
      coneHalfAngle: 0.42,
    },
  ],

  watchers: [
    {
      id: 'boss',
      kind: 'boss',
      name: '老板',
      position: v(-0.15, 0, -5.85),
      head: v(-0.15, 1.3, -5.85),
      bodyRadius: 0.34,
      bodyHeight: 1.1,
      busyYaw: Math.PI,
      busyPitch: -0.48,
      lookAtPlayer: false,
      lookSweep: 0.32,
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
      // Stands, walks around the table, up to the coffee machine, then back.
      awayPath: [v(-0.95, 0, -5.85), v(-0.95, 0, -4.5), v(-0.5, 0, -3.85), v(-0.4, 0, -3.5)],
      reactsToNoise: true,
      suspicionPerSec: 1.45,
    },
    {
      id: 'juanwang',
      kind: 'coworker',
      name: '卷王',
      position: v(0.55, 0, -3.95),
      head: v(0.55, 1.2, -3.95),
      bodyRadius: 0.26,
      bodyHeight: 1.05,
      busyYaw: 0,
      busyPitch: -0.12,
      lookAtPlayer: true,
      lookSweep: 0,
      view: { halfAngle: 0.58, range: 7 },
      // Microwave rhythm: longer waits, then a quicker peek than Monday.
      schedule: {
        busy: [3.6, 7.2],
        firstBusy: [5, 6.5],
        warning: 0.85,
        look: [1.3, 2.2],
        glance: { chance: 0.48, warning: 0.6, look: [0.65, 1.05] },
        lunchBusy: [8, 12],
      },
      warningCues: ['chairCreak', 'stretch'],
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
      position: v(-0.16, 0.8, -0.88),
      pickRadius: 0.075,
      holdSec: 6,
      noiseRadius: 8,
      noiseInterval: 0.75,
      persistProgress: true,
    },
  ],

  targets: [
    { id: 'juanwangHead', kind: 'head', label: '卷王的后脑勺', center: v(0.55, 1.2, -3.95), radius: 0.14, watcherId: 'juanwang', noiseRadius: 5 },
    { id: 'bossHead', kind: 'head', label: '老板的头', center: v(-0.15, 1.3, -5.85), radius: 0.16, watcherId: 'boss', noiseRadius: 8 },
  ],

  tasks: [
    { id: 'binFour', kind: 'binScore', binId: 'binPantry', count: 4, hidden: false, label: '把 4 颗方糖丢进茶水间垃圾桶' },
    { id: 'bossCoffee', kind: 'binScore', binId: 'bossCup', count: 3, hidden: false, label: '往老板的咖啡里丢进 3 颗方糖' },
    { id: 'eatPudding', kind: 'holdComplete', spotId: 'pudding', count: 1, hidden: false, label: '趁没人看，吃完一份布丁' },
    { id: 'jwSugar', kind: 'binScore', binId: 'jwCup', count: 1, hidden: true, label: '往卷王的杯子里也丢一颗方糖' },
  ],

  stars: { star2MaxSuspicion: 0.5, star3TaskIds: ['jwSugar'] },

  suspicion: { decayPerSec: 0.05, decayDelay: 1.5, dangerThresholds: [0.5, 0.8], nearMissWindow: 0.45 },

  beats: [
    { kind: 'patrol', watcherId: 'boss', atMin: 10 * 60, warning: 1.4, cue: 'stretch', toWaypoint: 3, pause: 3.2, sweep: 0.45 },
    { kind: 'patrol', watcherId: 'boss', atMin: 11 * 60 + 20, warning: 1.3, cue: 'cupDown', toWaypoint: 3, pause: 2.8, sweep: 0.5 },
    { kind: 'patrol', watcherId: 'boss', atMin: 14 * 60, warning: 1.4, cue: 'stretch', toWaypoint: 3, pause: 3.4, sweep: 0.5 },
    { kind: 'patrol', watcherId: 'boss', atMin: 15 * 60 + 30, warning: 1.3, cue: 'cough', toWaypoint: 3, pause: 3, sweep: 0.45 },
    { kind: 'patrol', watcherId: 'boss', atMin: 16 * 60 + 40, warning: 1.2, cue: 'exclaim', toWaypoint: 3, pause: 2.6, sweep: 0.5 },
    { kind: 'pace', watcherId: 'juanwang', fromMin: 16 * 60 + 30, toMin: 18 * 60, busyScale: 0.72, glanceChance: 0.55 },
  ],

  windProbe: v(0.05, 1.25, -2.4),
  sunDirection: normalize(v(-0.75, 0.55, -0.35)),

  decor: [
    { id: 'myKeyboard', prop: 'keyboard', base: v(-0.02, 0.74, -0.58), yaw: Math.PI, size: v(0.44, 0.03, 0.14) },
    { id: 'myMouse', prop: 'mouse', base: v(0.3, 0.74, -0.6), yaw: Math.PI, size: v(0.06, 0.03, 0.1) },
    { id: 'sugarDish', prop: 'mug', base: v(0.28, 0.74, -0.88), yaw: Math.PI, size: v(0.1, 0.05, 0.1) },
    { id: 'jwChair', prop: 'officeChair', base: v(0.55, 0, -3.95), yaw: 0, size: v(0.55, 1.0, 0.55) },
    { id: 'bossChair', prop: 'officeChair', base: v(-0.15, 0, -5.85), yaw: Math.PI, size: v(0.65, 1.15, 0.65) },
    { id: 'bossPapers', prop: 'paperStack', base: v(0.28, 0.74, -6.4), yaw: 0, size: v(0.22, 0.05, 0.28) },
    { id: 'coolerDecor', prop: 'cabinet', base: v(-0.95, 0, -5.9), yaw: 0, size: v(0.32, 0.95, 0.32) },
    { id: 'wallClock', prop: 'wallClock', base: v(1.15, 2.22, -8.12), yaw: Math.PI, size: v(0.34, 0.34, 0.05) },
    { id: 'windowBand', prop: 'window', base: v(-1.38, 0.8, -4.2), yaw: -Math.PI / 2, size: v(10, 1.8, 0.06) },
    { id: 'skyline', prop: 'skyline', base: v(-30, 0, -4), yaw: -Math.PI / 2, size: v(60, 25, 1) },
    { id: 'lampA', prop: 'ceilingLamp', base: v(0.2, 2.8, -2.0), yaw: 0 },
    { id: 'lampB', prop: 'ceilingLamp', base: v(0.2, 2.8, -5.2), yaw: 0 },
    { id: 'lampC', prop: 'ceilingLamp', base: v(1.4, 2.8, -6.4), yaw: 0 },
  ],
};

import * as THREE from 'three';
import { mulberry32 } from '../game/rng';
import type { BoxCollider, Collider, DecorDef, LevelDef } from '../game/types';
import { at, cylinder, Disposer, FrameStack, MeshBuilder, quad, xf } from './builder';
import {
  bookshelf,
  cans,
  coatRack,
  counter,
  desk,
  coffeeMachine,
  deskLamp,
  fridge,
  golfBag,
  keyboard,
  luckyCat,
  microwave,
  monitor,
  mouse,
  mug,
  officeChair,
  paperStack,
  partition,
  penCup,
  phone,
  plant,
  poster,
  printer,
  trophy,
  waterCooler,
  type FurnitureTargets,
  type PlantStyle,
} from './furniture';
import type { Materials } from './materials';
import { PALETTE as P } from './palette';

/**
 * Static office for a level: room shell (carpet/wood floors, two-tone walls, window wall with mullions, drop
 * ceiling with light panels), furniture from colliders and decor, the glass office, posters and extra set
 * dressing. Everything is merged per material (about ten draw calls).
 */
export interface Office {
  /** Positions of the lucky cat paw etc. are handled in props; this only animates screens and lamp glow. */
  update(dt: number, lamp: number): void;
  dispose(): void;
}

const PI = Math.PI;

export function createOffice(scene: THREE.Scene, level: LevelDef, mats: Materials): Office {
  const disposer = new Disposer();
  const rng = mulberry32(1234);
  const frames = new FrameStack();
  const solid = new MeshBuilder({}, frames);
  const glossy = new MeshBuilder({}, frames);
  const tops = new MeshBuilder({ uv: true }, frames);
  const decal = new MeshBuilder({ uv: true }, frames);
  const glass = new MeshBuilder({ alpha: true }, frames);
  const windowGlass = new MeshBuilder({ alpha: true }, frames);
  const lamps = new MeshBuilder({}, frames);
  const screen = new MeshBuilder({ uv: true }, frames);
  const code = new MeshBuilder({ uv: true }, frames);
  const carpet = new MeshBuilder({ uv: true }, frames);
  const woodFloor = new MeshBuilder({ uv: true }, frames);
  const t: FurnitureTargets = { solid, glossy, tops, decal, decalRect: (k) => mats.decals.rect(k), screen };

  const { min, max } = level.room;
  const isLevel01 = level.id === 'level01';
  const isLevel02 = level.id === 'level02';
  const glassColliders = level.colliders.filter((c): c is BoxCollider => c.shape === 'box' && c.prop === 'glassWall');
  const glassOffice = glassOfficeBounds(glassColliders, level);

  // --- Floors -------------------------------------------------------------------------------------------------
  const floorRect = (b: MeshBuilder, x0: number, z0: number, x1: number, z1: number, uvScale: number) => {
    const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0);
    g.rotateX(-PI / 2);
    g.translate((x0 + x1) / 2, 0, (z0 + z1) / 2);
    const pos = g.attributes.position;
    const uv = g.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, pos.getX(i) * uvScale, -pos.getZ(i) * uvScale);
    b.add(g, '#ffffff');
  };
  if (glassOffice) {
    const { x0, x1, z0, z1 } = glassOffice;
    floorRect(woodFloor, x0, z0, x1, z1, 1 / 1.2);
    floorRect(carpet, min.x, z1, max.x, max.z, 1);
    if (x1 < max.x) floorRect(carpet, x1, min.z, max.x, z1, 1);
    if (x0 > min.x) floorRect(carpet, min.x, min.z, x0, z1, 1);
  } else if (isLevel02) {
    floorRect(woodFloor, min.x, min.z, max.x, max.z, 1 / 0.7);
  } else {
    floorRect(carpet, min.x, min.z, max.x, max.z, 1);
  }

  // --- Ceiling ------------------------------------------------------------------------------------------------
  const ceilingGeo = new THREE.PlaneGeometry(max.x - min.x + 0.6, max.z - min.z + 0.6);
  ceilingGeo.rotateX(PI / 2);
  ceilingGeo.translate((min.x + max.x) / 2, max.y, (min.z + max.z) / 2);
  {
    const pos = ceilingGeo.attributes.position;
    const uv = ceilingGeo.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, pos.getX(i) / 0.6, pos.getZ(i) / 0.6);
  }
  const ceiling = new THREE.Mesh(disposer.track(ceilingGeo), mats.ceiling);
  ceiling.castShadow = true;
  disposer.attach(scene, ceiling);
  // Roof slab above the ceiling so the sun only enters through the windows.
  solid.box(max.x - min.x + 1, 0.1, max.z - min.z + 1, P.ceilingTrim, xf((min.x + max.x) / 2, max.y + 0.06, (min.z + max.z) / 2));

  const lampDefs = level.decor.filter((d) => d.prop === 'ceilingLamp');
  const extraLamps: [number, number][] = isLevel01
    ? [[2.55, -2.2], [2.55, -5.8], [2.65, -10.6], [0.3, 1.0]]
    : isLevel02
      ? [[1.5, -2.2], [1.5, -5.4], [0.2, 0.9]]
      : [];
  const glow = new MeshBuilder({ uv: true }, frames);
  for (const [x, z] of [...lampDefs.map((d) => [d.base.x, d.base.z] as [number, number]), ...extraLamps]) {
    solid.box(0.68, 0.025, 1.28, P.ceilingTrim, xf(x, max.y - 0.012, z), 0.008);
    lamps.box(0.6, 0.012, 1.2, '#ffffff', xf(x, max.y - 0.026, z), 0.004);
    for (const dz of [-0.2, 0.2]) solid.box(0.6, 0.01, 0.015, P.ceilingTrim, xf(x, max.y - 0.033, z + dz));
    glow.add(quad(1.9, 2.6), '#ffffff', xf(x, max.y - 0.004, z, PI / 2, 0, 0));
  }
  if (isLevel01) {
    for (const [x, z] of [[0.3, -4.0], [1.0, -7.6], [2.65, -9.3], [0.3, -11.6]] as [number, number][]) ceilingVent(solid, x, max.y, z);
    solid.cyl(0.05, 0.05, 0.03, '#ffffff', xf(0.95, max.y - 0.015, -6.3), 14);
    solid.sphere(0.012, '#e2423f', xf(0.95, max.y - 0.032, -6.3));
  }

  // --- Walls --------------------------------------------------------------------------------------------------
  const wallH = max.y;
  const railY = 0.95;
  /** Two-tone wall along an axis. `axis` x: wall at x = pos spanning z; z: wall at z = pos spanning x. `normal` points into the room. */
  const wall = (axis: 'x' | 'z', pos: number, from: number, to: number, normal: 1 | -1, lower: string, upper: string, base: string = P.baseboard) => {
    const len = to - from;
    const mid = (from + to) / 2;
    const thick = 0.2;
    const c = pos - normal * (thick / 2);
    const place = (y: number, h: number, depth: number, offset: number, color: string, r = 0) => {
      const center = pos - normal * (depth / 2) + normal * offset;
      if (axis === 'x') solid.box(depth, h, len, color, xf(center, y, mid), r);
      else solid.box(len, h, depth, color, xf(mid, y, center), r);
    };
    if (axis === 'x') {
      solid.box(thick, railY, len, lower, xf(c, railY / 2, mid));
      solid.box(thick, wallH - railY, len, upper, xf(c, railY + (wallH - railY) / 2, mid));
    } else {
      solid.box(len, railY, thick, lower, xf(mid, railY / 2, c));
      solid.box(len, wallH - railY, thick, upper, xf(mid, railY + (wallH - railY) / 2, c));
    }
    place(railY, 0.045, 0.05, 0.025, P.chairRail, 0.01);
    place(0.05, 0.1, 0.04, 0.02, base, 0.005);
  };

  const windowWalls = level.room.windowWalls;
  if (!windowWalls.includes('maxX')) wall('x', max.x, min.z, max.z, -1, P.wallLower, P.wallUpper);
  if (!windowWalls.includes('maxZ')) wall('z', max.z, min.x, max.x, -1, P.wallLower, P.wallUpper);
  if (!windowWalls.includes('minZ')) {
    if (glassOffice) {
      wall('z', min.z, min.x, glassOffice.x1, 1, '#b98559', '#f2e0c6', '#6e4a32');
      wall('z', min.z, glassOffice.x1, max.x, 1, P.wallLower, P.wallUpper);
    } else {
      wall('z', min.z, min.x, max.x, 1, P.wallLower, P.wallUpper);
    }
  }
  if (windowWalls.includes('minX')) {
    const band = level.decor.find((d) => d.prop === 'window');
    windowWall(level, band ?? null, solid, windowGlass, rng, glassOffice ? [glassOffice.z1] : []);
  } else {
    wall('x', min.x, min.z, max.z, 1, P.wallLower, P.wallUpper);
  }

  // --- Colliders and decor ------------------------------------------------------------------------------------
  for (const c of level.colliders) colliderVisual(c);
  for (const d of level.decor) decorVisual(d);

  function colliderVisual(c: Collider): void {
    if (c.prop === 'none' || c.prop === 'glassWall') return;
    if (c.shape === 'box') {
      const top = c.center.y + c.half.y;
      const base = c.center.y - c.half.y;
      const yaw = c.yaw ?? 0;
      const w = c.half.x * 2;
      const d = c.half.z * 2;
      switch (c.prop) {
        case 'counter':
          solid.frame(at(c.center.x, base, c.center.z, yaw), () => counter(t, w, d, top - base));
          return;
        case 'desk': {
          const boss = c.id.toLowerCase().includes('boss');
          solid.frame(at(c.center.x, base, c.center.z, yaw), () => {
            desk(t, w, d, top - base, { boss, pedestal: boss ? 0 : c.center.x > 1.5 ? -1 : 1 });
          });
          return;
        }
        case 'monitor': {
          const deskTop = surfaceBelow(level, c.center.x, c.center.z, base) ?? base - 0.1;
          const standH = Math.max(0.03, base - deskTop);
          const isCode = c.id === 'jwMonitor';
          solid.frame(at(c.center.x, deskTop, c.center.z, yaw), () => {
            monitor(t, w, c.half.y * 2, standH, isCode ? code : screen, isCode ? [0, 0.62, 1, 0.38] : null);
          });
          return;
        }
        case 'door':
          glassDoor(c, solid, glass, glossy);
          return;
        case 'bookshelf':
          solid.frame(at(c.center.x, base, c.center.z, yaw), () => bookshelf(t, w, top - base, d, 77));
          if (isLevel01) {
            // Shelf ornaments: trophy and a lucky cat on the top board.
            solid.frame(at(c.center.x - w * 0.3, top, c.center.z, yaw), () => trophy(t, 0.24));
            solid.frame(at(c.center.x + w * 0.32, top, c.center.z - 0.02, yaw), () => luckyCat(t, 0.2));
          }
          return;
        case 'cabinet':
          solid.box(w, top - base, d, P.cabinet, xf(c.center.x, c.center.y, c.center.z, 0, yaw, 0), 0.02);
          solid.box(w - 0.06, 0.02, 0.02, P.cabinetHandle, xf(c.center.x, c.center.y, c.center.z + (yaw === 0 ? -d / 2 : d / 2)), 0.006);
          return;
        case 'fridge':
          solid.frame(at(c.center.x, base, c.center.z, yaw), () => fridge(t, w, top - base, d));
          return;
        case 'microwave':
          solid.frame(at(c.center.x, base, c.center.z, yaw), () => microwave(t, w, top - base, d));
          return;
        case 'coffeeMachine':
          solid.frame(at(c.center.x, base, c.center.z, yaw), () => coffeeMachine(t));
          return;
        default:
          solid.box(w, top - base, d, P.deskPanel, xf(c.center.x, c.center.y, c.center.z, 0, yaw, 0), 0.02);
          return;
      }
    }
    if (c.shape === 'cylinder' && c.prop === 'plant') {
      const style: PlantStyle = c.id === 'windowPlant' ? 'monstera' : c.id === 'corridorPlant' ? 'snake' : 'bush';
      solid.frame(at(c.base.x, c.base.y, c.base.z), () => plant(t, style, c.height, c.id.length * 13, style === 'snake' ? '#e9d8c4' : P.potWhite));
    }
  }

  function decorVisual(d: DecorDef): void {
    const size = d.size ?? { x: 0.3, y: 0.3, z: 0.3 };
    const m = at(d.base.x, d.base.y, d.base.z, d.yaw);
    switch (d.prop) {
      case 'keyboard':
        solid.frame(m, () => keyboard(t, size.x, size.z, d.id === 'myKeyboard'));
        if (d.id === 'myKeyboard') {
          // Felt desk mat under the keyboard.
          solid.box(0.74, 0.004, 0.36, '#4b5a73', xf(d.base.x + 0.02, d.base.y + 0.002, d.base.z - 0.04), 0.012);
          solid.box(0.7, 0.0045, 0.32, '#56678a', xf(d.base.x + 0.02, d.base.y + 0.0025, d.base.z - 0.04), 0.01);
        }
        return;
      case 'mouse':
        solid.frame(m, () => mouse(t));
        return;
      case 'paperStack':
        solid.frame(m, () => paperStack(t, size.x, size.y, size.z, rng, size.y > 0.08));
        return;
      case 'officeChair': {
        const boss = d.id.toLowerCase().includes('boss');
        const k = boss ? 1.15 : 1;
        solid.frame(m, () => officeChair(t, boss ? P.bossLeather : P.chairCoral, { scale: k, highBack: boss }));
        return;
      }
      case 'monitor':
        solid.frame(m, () => monitor(t, size.x, size.y, 0.1, null, null));
        return;
      case 'mug':
        solid.frame(m, () => mug(t, size.x / 2, size.y, P.mugWhite, d.id === 'bossMug' ? 'mugBoss' : null));
        return;
      case 'plant':
        solid.frame(m, () => plant(t, d.id === 'bossPlant' ? 'money' : 'bush', size.y, d.id.length * 7));
        return;
      case 'cabinet':
        solid.box(size.x, size.y, size.z, P.cabinet, xf(d.base.x, d.base.y + size.y / 2, d.base.z, 0, d.yaw, 0), 0.02);
        return;
      case 'bookshelf':
        solid.frame(m, () => bookshelf(t, size.x, size.y, size.z, d.id.length));
        return;
      default:
        // window, skyline, wallClock, ceilingLamp, standFan, trashBin, chipsBag: built elsewhere.
        return;
    }
  }

  if (isLevel01) dressLevel01(t, glass, rng);
  if (isLevel02) dressLevel02(t, rng);

  // --- Meshes -------------------------------------------------------------------------------------------------
  const add = (b: MeshBuilder, mat: THREE.Material, cast: boolean, receive: boolean) => {
    if (b.isEmpty) return null;
    const mesh = b.build(mat);
    disposer.track(mesh.geometry);
    mesh.castShadow = cast;
    mesh.receiveShadow = receive;
    disposer.attach(scene, mesh);
    return mesh;
  };
  add(solid, mats.solid, true, true);
  add(glossy, mats.glossy, true, true);
  add(tops, mats.deskTop, true, true);
  add(decal, mats.decal, false, true);
  add(carpet, mats.carpet, false, true);
  add(woodFloor, mats.woodFloor, false, true);
  add(lamps, mats.lamp, false, false);
  const glowMesh = add(glow, mats.lampGlow, false, false);
  if (glowMesh) glowMesh.renderOrder = 1;
  add(screen, mats.spreadsheet, false, false);
  add(code, mats.code, false, false);
  const glassMesh = add(glass, mats.glass, false, false);
  if (glassMesh) glassMesh.renderOrder = 2;
  const windowMesh = add(windowGlass, mats.windowGlass, false, false);
  if (windowMesh) windowMesh.renderOrder = 1;

  const lampBase = new THREE.Color(P.lampPanel);
  const codeMap = mats.code.map;
  return {
    update(dt, lamp) {
      mats.lamp.color.copy(lampBase).multiplyScalar(1.1 + lamp * 0.9);
      mats.lampGlow.opacity = 0.12 + lamp * 0.2;
      if (codeMap) codeMap.offset.y = (codeMap.offset.y + dt * 0.035) % 1;
    },
    dispose() {
      disposer.dispose();
    },
  };
}

/** Top of the highest desk collider under (x, z) that is below `maxY`. */
function surfaceBelow(level: LevelDef, x: number, z: number, maxY: number): number | null {
  let best: number | null = null;
  for (const c of level.colliders) {
    if (c.shape !== 'box' || c.prop !== 'desk') continue;
    const yaw = c.yaw ?? 0;
    const dx = x - c.center.x;
    const dz = z - c.center.z;
    const lx = dx * Math.cos(yaw) - dz * Math.sin(yaw);
    const lz = dx * Math.sin(yaw) + dz * Math.cos(yaw);
    if (Math.abs(lx) > c.half.x || Math.abs(lz) > c.half.z) continue;
    const top = c.center.y + c.half.y;
    if (top <= maxY + 1e-3 && (best === null || top > best)) best = top;
  }
  return best;
}

interface GlassOffice {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

/** Bounds of the glass office (floor area behind the glass walls), if the level has one. */
function glassOfficeBounds(glass: BoxCollider[], level: LevelDef): GlassOffice | null {
  if (glass.length === 0) return null;
  const front = glass.filter((g) => g.half.x > g.half.z);
  const side = glass.filter((g) => g.half.z > g.half.x);
  if (front.length === 0) return null;
  const z1 = front[0].center.z;
  const x1 = side.length ? side[0].center.x : level.room.max.x;
  return { x0: level.room.min.x, x1, z0: level.room.min.z, z1 };
}

function ceilingVent(b: MeshBuilder, x: number, y: number, z: number): void {
  b.box(0.56, 0.02, 0.56, '#eae4da', xf(x, y - 0.01, z), 0.006);
  for (let i = 1; i <= 3; i++) {
    const s = 0.56 - i * 0.12;
    b.box(s, 0.012, s, i % 2 ? '#d9d2c6' : '#f1ece4', xf(x, y - 0.02 - i * 0.004, z), 0.004);
  }
}

/** Window wall on the -X side: sill wall, mullions, transom, glass, pillars, blinds and sill clutter. */
function windowWall(level: LevelDef, band: DecorDef | null, solid: MeshBuilder, glass: MeshBuilder, rng: () => number, pillarZs: number[]): void {
  const { min, max } = level.room;
  const x = min.x;
  const y0 = band ? band.base.y : 0.8;
  const h = band?.size?.y ?? 1.8;
  const y1 = Math.min(max.y - 0.12, y0 + h);
  const len = band?.size?.x ?? max.z - min.z;
  const zc = band ? band.base.z : (min.z + max.z) / 2;
  const z0 = Math.max(min.z, zc - len / 2);
  const z1 = Math.min(max.z, zc + len / 2);
  const thick = 0.2;
  const wx = x - thick / 2;
  const zLen = max.z - min.z;
  const zMid = (min.z + max.z) / 2;

  // Sill wall, header and the solid ends beyond the band.
  solid.box(thick, y0, zLen, P.wallLower, xf(wx, y0 / 2, zMid));
  solid.box(thick, max.y - y1, zLen, P.wallUpper, xf(wx, y1 + (max.y - y1) / 2, zMid));
  if (z0 > min.z) solid.box(thick, y1 - y0, z0 - min.z, P.wallUpper, xf(wx, (y0 + y1) / 2, (min.z + z0) / 2));
  if (z1 < max.z) solid.box(thick, y1 - y0, max.z - z1, P.wallUpper, xf(wx, (y0 + y1) / 2, (z1 + max.z) / 2));
  solid.box(0.04, 0.1, zLen, P.baseboard, xf(x + 0.02, 0.05, zMid), 0.005);
  solid.box(0.15, 0.04, zLen, P.windowSill, xf(x + 0.06, y0 - 0.005, zMid), 0.012);
  // Little heater grilles under the sill.
  for (let z = z0 + 0.7; z < z1 - 0.5; z += 2.8) {
    solid.box(0.05, 0.32, 1.1, '#f4f1eb', xf(x + 0.025, 0.38, z), 0.012);
    for (let k = 0; k < 6; k++) solid.box(0.01, 0.018, 1.0, '#d7d2c8', xf(x + 0.052, 0.27 + k * 0.045, z));
  }

  // Glass and frame.
  glass.box(0.012, y1 - y0, z1 - z0, '#bfe6f2', xf(x - 0.03, (y0 + y1) / 2, (z0 + z1) / 2), 0, { alpha: 0.07 });
  const frame = P.windowFrame;
  solid.box(0.08, 0.05, z1 - z0, frame, xf(x - 0.01, y0 + 0.025, (z0 + z1) / 2), 0.008);
  solid.box(0.08, 0.05, z1 - z0, frame, xf(x - 0.01, y1 - 0.025, (z0 + z1) / 2), 0.008);
  solid.box(0.06, 0.05, z1 - z0, frame, xf(x - 0.02, y0 + (y1 - y0) * 0.74, (z0 + z1) / 2), 0.01);
  const bay = 1.4;
  const nBays = Math.max(1, Math.round((z1 - z0) / bay));
  const step = (z1 - z0) / nBays;
  // Wide but shallow piers between bays: the sun lands as separate window-shaped patches, while the glass stays
  // visible at the grazing angles the player sees the window wall from.
  for (let i = 0; i <= nBays; i++) {
    const z = z0 + i * step;
    solid.box(0.07, y1 - y0, 0.2, P.wallUpper, xf(x - 0.025, (y0 + y1) / 2, z), 0.012);
    solid.box(0.075, y1 - y0, 0.03, frame, xf(x - 0.02, (y0 + y1) / 2, z - 0.11), 0.008);
    solid.box(0.075, y1 - y0, 0.03, frame, xf(x - 0.02, (y0 + y1) / 2, z + 0.11), 0.008);
  }
  // Thin vertical muntin in the middle of each bay.
  for (let i = 0; i < nBays; i++) solid.box(0.045, y1 - y0, 0.03, frame, xf(x - 0.03, (y0 + y1) / 2, z0 + (i + 0.5) * step), 0.008);
  // Roller blinds: rolled up, a few pulled part way down.
  for (let i = 0; i < nBays; i++) {
    const zc2 = z0 + (i + 0.5) * step;
    solid.add(cylinder(0.035, 0.035, step - 0.08, 10), P.blind, xf(x + 0.06, y1 - 0.05, zc2, PI / 2, 0, 0));
    const drop = i % 4 === 1 ? 0.55 : i % 5 === 3 ? 0.35 : 0;
    if (drop > 0) {
      solid.box(0.01, drop, step - 0.1, P.blind, xf(x + 0.07, y1 - 0.05 - drop / 2, zc2));
      solid.box(0.02, 0.025, step - 0.08, '#d9cdb8', xf(x + 0.07, y1 - 0.05 - drop, zc2), 0.008);
    }
  }
  // Structural pillars (also hide the glass office junction).
  // Pillars at the glass office junction and behind the player (never between the sun and the player's desk).
  for (const pz of [...pillarZs, Math.min(z1 - 0.25, level.player.seat.z + 1.3)]) {
    solid.box(0.16, max.y, 0.44, P.pillar, xf(x + 0.06, max.y / 2, pz), 0.02);
    solid.box(0.18, 0.1, 0.46, P.baseboard, xf(x + 0.07, 0.05, pz), 0.008);
  }
  // Sill clutter.
  const sill = (z: number, fn: () => void) => solid.frame(at(x + 0.07, y0 + 0.015, z, -PI / 2), fn);
  const t: FurnitureTargets = { solid, glossy: solid, tops: solid, decal: solid, decalRect: () => [0, 0, 1, 1], screen: solid };
  sill(-5.3, () => plant(t, 'succulent', 0.12, 3));
  sill(-7.4, () => plant(t, 'cactus', 0.2, 5));
  sill(-10.9, () => {
    for (let k = 0; k < 3; k++) solid.box(0.1, 0.035, 0.22, ['#4aa3c7', '#f2a65a', '#e2574c'][k], xf(0, 0.018 + k * 0.036, 0, 0, (rng() - 0.5) * 0.3, 0), 0.004);
  });
}

/** Glass door leaf from a door collider (oriented box), with frame and a chrome pull bar. */
function glassDoor(c: BoxCollider, solid: MeshBuilder, glass: MeshBuilder, glossy: MeshBuilder): void {
  const yaw = c.yaw ?? 0;
  const w = c.half.x * 2;
  const h = c.half.y * 2;
  const base = c.center.y - c.half.y;
  solid.frame(at(c.center.x, base, c.center.z, yaw), () => {
    glass.box(w - 0.04, h - 0.08, 0.012, P.glass, xf(0, h / 2, 0), 0, { alpha: 0.18 });
    glass.box(w - 0.06, 0.16, 0.014, P.frosted, xf(0, 1.05, 0), 0, { alpha: 0.5 });
    solid.box(w, 0.05, 0.03, P.glassFrame, xf(0, 0.025, 0), 0.008);
    solid.box(w, 0.04, 0.03, P.glassFrame, xf(0, h - 0.02, 0), 0.008);
    solid.box(0.03, h, 0.03, P.glassFrame, xf(-w / 2 + 0.015, h / 2, 0), 0.008);
    solid.box(0.03, h, 0.03, P.glassFrame, xf(w / 2 - 0.015, h / 2, 0), 0.008);
    for (const side of [-1, 1]) {
      glossy.add(cylinder(0.012, 0.012, 0.6, 8), '#e6ebef', xf(-w / 2 + 0.1, 1.05, side * 0.045));
      glossy.box(0.02, 0.02, 0.05, '#e6ebef', xf(-w / 2 + 0.1, 1.3, side * 0.025));
      glossy.box(0.02, 0.02, 0.05, '#e6ebef', xf(-w / 2 + 0.1, 0.8, side * 0.025));
    }
  });
}

/**
 * Level-01 set dressing that is not in the level data: glass panels with frames and frosted bands, cubicle
 * partitions, posters, desk clutter, a hanging banner, a pantry corner and a coat rack. Visual only; kept out of
 * the throw lanes.
 */
function dressLevel01(t: FurnitureTargets, glass: MeshBuilder, rng: () => number): void {
  const { solid, glossy, decal } = t;

  // Glass office walls (front with doorway, side) with aluminium frames and a frosted band.
  const frame = P.glassFrame;
  const frontZ = -8.6;
  const sideX = 1.9;
  const roomTop = 2.8;
  const pane = (x0: number, x1: number, y0: number, y1: number, z: number, frosted: boolean) => {
    glass.box(x1 - x0, y1 - y0, 0.012, P.glass, xf((x0 + x1) / 2, (y0 + y1) / 2, z), 0, { alpha: 0.13 });
    if (frosted) glass.box(x1 - x0, 0.2, 0.016, P.frosted, xf((x0 + x1) / 2, 1.0, z), 0, { alpha: 0.55 });
  };
  pane(-1.22, -0.45, 0, roomTop, frontZ, true);
  pane(-0.45, 0.35, 2.1, roomTop, frontZ, false);
  pane(0.35, sideX, 0, roomTop, frontZ, true);
  glass.frame(at(sideX, 0, -10.6, PI / 2), () => pane(-2.0, 2.0, 0, roomTop, 0, true));
  for (const x of [-0.45, 0.35, 1.125, sideX]) solid.box(0.05, roomTop, 0.06, frame, xf(x, roomTop / 2, frontZ), 0.01);
  solid.box(3.2, 0.06, 0.07, frame, xf(0.34, roomTop - 0.03, frontZ), 0.01);
  solid.box(0.8, 0.05, 0.07, frame, xf(-0.05, 2.1, frontZ), 0.01);
  solid.box(0.8, 0.05, 0.06, frame, xf(-0.85, 0.025, frontZ), 0.01);
  solid.box(1.55, 0.05, 0.06, frame, xf(1.125, 0.025, frontZ), 0.01);
  for (const z of [-9.95, -11.3, -12.6]) solid.box(0.06, roomTop, 0.05, frame, xf(sideX, roomTop / 2, z), 0.01);
  solid.box(0.07, 0.06, 4.0, frame, xf(sideX, roomTop - 0.03, -10.6), 0.01);
  solid.box(0.06, 0.05, 4.0, frame, xf(sideX, 0.025, -10.6), 0.01);
  solid.frame(at(-0.85, 1.55, frontZ + 0.012, PI), () => poster(t, 'doorSign', 0.36, 0.09, null));

  // Boss office: calligraphy, plaque, coat rack, golf bag, desk clutter.
  solid.frame(at(0.2, 2.28, -12.585, PI), () => poster(t, 'fendou', 0.34, 0.8, null));
  solid.add(cylinder(0.018, 0.018, 0.44, 8), '#5a3a1e', xf(0.2, 2.69, -12.57, 0, 0, PI / 2));
  solid.add(cylinder(0.018, 0.018, 0.44, 8), '#5a3a1e', xf(0.2, 1.87, -12.57, 0, 0, PI / 2));
  solid.frame(at(-0.85, 1.75, -12.585, PI), () => poster(t, 'plaque', 0.46, 0.21, '#5a3a1e'));
  solid.frame(at(1.42, 1.55, -12.585, PI), () => poster(t, 'photo', 0.32, 0.26, '#3d4450'));
  solid.frame(at(1.55, 0, -9.3), () => coatRack(t));
  solid.frame(at(1.5, 0, -12.1, 0.3), () => golfBag(t));
  solid.frame(at(0.2, 0.76, -9.3, PI), () => {
    solid.box(0.3, 0.07, 0.06, '#5a3a1e', xf(0, 0.035, 0, 0.35, 0, 0), 0.01);
    decal.add(quad(0.26, 0.055), '#ffffff', xf(0, 0.046, -0.034, -0.35, PI, 0), { uvRect: t.decalRect('nameplate') });
  });
  solid.frame(at(-0.02, 0.76, -9.78, 0.2), () => paperStack(t, 0.21, 0.06, 0.29, rng, false));
  solid.frame(at(-0.62, 0.76, -9.85), () => penCup(t));
  solid.frame(at(0.55, 0.76, -9.5, 0.3), () => phone(t));
  solid.frame(at(-0.6, 0.76, -9.4, PI - 0.3), () => luckyCat(t, 0.14));

  // 卷王's cubicle: partition behind the desk with pinned notes, two monitors' worth of clutter, energy drinks.
  solid.frame(at(0.85, 0, -5.49), () => partition(t, 1.3, 1.25));
  solid.frame(at(0.45, 1.06, -5.455, PI), () => poster(t, 'certificate', 0.28, 0.21, null));
  solid.frame(at(1.3, 1.02, -5.455, PI), () => poster(t, 'calendar', 0.16, 0.2, null));
  const stickies = ['stickyY', 'stickyP', 'stickyB', 'stickyG'] as const;
  stickies.forEach((k, i) => {
    solid.frame(at(0.28 + i * 0.075, 0.85 + (i % 2) * 0.05, -5.455, PI), () => {
      decal.add(quad(0.065, 0.065), '#ffffff', xf(0, 0, 0, 0, PI, (rng() - 0.5) * 0.3), { uvRect: t.decalRect(k) });
    });
  });
  solid.frame(at(1.18, 0.74, -5.28), () => cans(t, 5, rng));
  solid.frame(at(1.32, 0.74, -4.85, PI + 0.5), () => deskLamp(t));
  solid.frame(at(0.32, 0.74, -5.32), () => plant(t, 'succulent', 0.11, 9));
  // Sticky notes on the edge of his monitor.
  solid.frame(at(1.17, 1.12, -5.265, PI), () => {
    decal.add(quad(0.07, 0.07), '#ffffff', xf(0, 0, 0, 0, PI, 0.2), { uvRect: t.decalRect('stickyY') });
  });

  // Neighbour desks on the right (partly off screen at 9:16, visible on wider screens).
  for (const z of [-2.0, -5.4]) {
    solid.frame(at(2.5, 0, z + 0.62, 0), () => officeChair(t, P.chairTeal, {}));
    solid.frame(at(2.6, 0.74, z - 0.15, PI), () => monitor(t, 0.5, 0.32, 0.12, t.screen, [0, 0, 1, 1]));
    solid.frame(at(2.5, 0.74, z + 0.12, PI), () => keyboard(t, 0.42, 0.13, false));
    solid.frame(at(2.5, 0, z - 0.42), () => partition(t, 1.45, 1.2, '#a9bfd6'));
  }

  // My desk: mug, sticky note, a pen.
  solid.frame(at(0.19, 0.74, -0.8, PI - 0.6), () => mug(t, 0.04, 0.095, P.mugYellow, null));
  decal.add(quad(0.07, 0.07), '#ffffff', xf(0.12, 0.7415, -0.93, -PI / 2, 0.25, 0), { uvRect: t.decalRect('stickyG') });
  solid.add(cylinder(0.005, 0.005, 0.13, 6), '#3a7bd5', xf(-0.3, 0.745, -0.52, 0, 0.7, PI / 2));
  // Sticky notes on my monitor's right bezel (the visible edge).
  solid.frame(at(-0.26, 1.02, -0.85, -0.12), () => {
    decal.add(quad(0.07, 0.07), '#ffffff', xf(0, 0.0, 0, 0, 0, -0.12), { uvRect: t.decalRect('stickyY') });
    decal.add(quad(0.065, 0.065), '#ffffff', xf(0.01, -0.09, 0.002, 0, 0, 0.1), { uvRect: t.decalRect('stickyP') });
  });

  // Missed shots lying near the near bin.
  const ball = new THREE.IcosahedronGeometry(0.042, 1);
  solid.add(ball, P.paper, xf(-0.52, 0.04, -3.22, 0.4, 0.2, 0.1));
  solid.add(ball, P.paperShade, xf(0.16, 0.04, -3.72, 1.1, 0.5, 0.3));

  // Hanging banner across the aisle.
  const bannerZ = -7.0;
  solid.frame(at(0.5, 2.42, bannerZ, PI), () => poster(t, 'banner', 1.3, 0.27, null));
  solid.add(cylinder(0.012, 0.012, 1.4, 8), '#8a5a3c', xf(0.5, 2.565, bannerZ, 0, 0, PI / 2));
  for (const dx of [-0.6, 0.6]) solid.add(cylinder(0.003, 0.003, 0.24, 4), '#6b6b6b', xf(0.5 + dx, 2.69, bannerZ));

  // Pantry corner at the far right: water cooler, printer, KPI and duck posters, exit sign.
  solid.frame(at(3.05, 0, -12.25), () => waterCooler(t));
  solid.frame(at(2.35, 0, -12.3), () => printer(t));
  solid.frame(at(2.65, 1.75, -12.585, PI), () => poster(t, 'kpi', 0.42, 0.56, '#2f3f66'));
  solid.frame(at(3.385, 1.5, -11.0, PI / 2), () => poster(t, 'duck', 0.42, 0.52, '#f4efe6'));
  solid.frame(at(3.385, 1.45, -9.6, PI / 2), () => poster(t, 'okr', 0.5, 0.38, '#4aa3c7'));
  solid.frame(at(2.65, 2.55, -12.2, PI), () => {
    solid.box(0.42, 0.16, 0.05, '#e9ece9', xf(0, 0, 0.03), 0.01);
    decal.add(quad(0.38, 0.13), '#ffffff', xf(0, 0, 0, 0, PI, 0), { uvRect: t.decalRect('exit') });
  });
  solid.add(cylinder(0.005, 0.005, 0.18, 4), '#888888', xf(2.65, 2.72, -12.2));
  // Whiteboard on the right wall near 卷王 (seen on wide screens).
  solid.frame(at(3.385, 1.45, -3.8, PI / 2), () => {
    solid.box(1.24, 0.82, 0.03, '#c8ced6', xf(0, 0, 0.02), 0.01);
    poster(t, 'whiteboard', 1.2, 0.78, null);
    glossy.box(1.0, 0.03, 0.06, '#c8ced6', xf(0, -0.42, -0.02), 0.01);
  });
}

/** 茶水间 set dressing: cabinets, sink, splash tiles, snacks. Visual only; colliders stay in the level. */
function dressLevel02(t: FurnitureTargets, rng: () => number): void {
  const { solid, glossy, decal } = t;

  solid.box(2.15, 0.62, 0.32, '#f7f1e6', xf(-0.28, 1.95, -4.92), 0.02);
  solid.box(2.15, 0.04, 0.34, '#e4d3bc', xf(-0.28, 1.62, -4.92), 0.01);
  for (const x of [-0.95, -0.28, 0.4]) {
    solid.box(0.58, 0.5, 0.02, '#fffaf3', xf(x, 1.95, -4.75), 0.012);
    solid.box(0.08, 0.016, 0.02, '#c4b49a', xf(x, 1.82, -4.73), 0.006);
  }
  solid.box(2.3, 0.55, 0.03, '#d7ece6', xf(-0.2, 1.22, -4.9), 0.008);
  for (let i = 0; i < 9; i++) solid.box(0.015, 0.55, 0.035, '#c5ddd6', xf(-1.2 + i * 0.26, 1.22, -4.9));

  glossy.box(0.4, 0.03, 0.26, '#d5dde4', xf(0.22, 0.755, -4.58), 0.015);
  glossy.box(0.3, 0.05, 0.18, '#8fa0ae', xf(0.22, 0.72, -4.58), 0.012);
  glossy.add(cylinder(0.012, 0.012, 0.18, 8), P.metal, xf(0.22, 0.86, -4.7));
  glossy.add(cylinder(0.01, 0.01, 0.12, 8), P.metal, xf(0.22, 0.96, -4.64, 1.0, 0, 0));
  solid.box(0.28, 0.02, 0.16, '#cfd6dc', xf(-0.02, 0.76, -4.7), 0.006);
  for (let i = 0; i < 4; i++) glossy.cyl(0.028, 0.024, 0.07, '#f4f1ea', xf(-0.1 + i * 0.055, 0.8, -4.7), 10);

  solid.frame(at(1.95, 0, -2.55), () => waterCooler(t));
  solid.frame(at(-0.55, 0.74, -4.72), () => cans(t, 4, rng));
  solid.frame(at(0.02, 0.74, -4.74), () => plant(t, 'succulent', 0.12, 11));
  solid.frame(at(-0.68, 0.74, -4.5), () => mug(t, 0.04, 0.09, P.mugYellow, null));

  for (let i = 0; i < 6; i++) {
    solid.box(0.018, 0.018, 0.018, '#fffaf0', xf(0.2 + (i % 3) * 0.026, 0.91, -0.78 - Math.floor(i / 3) * 0.026, 0.2, rng(), 0.1), 0.003);
  }
  solid.box(0.13, 0.09, 0.09, '#f2a65a', xf(-0.42, 0.945, -0.78, 0, 0.3, 0), 0.012);
  solid.sphere(0.035, '#e2574c', xf(0.48, 0.935, -0.7));
  solid.sphere(0.032, '#f0c14a', xf(0.54, 0.932, -0.76));
  solid.frame(at(-0.55, 0.9, -0.55, 0.4), () => mug(t, 0.038, 0.09, '#f7f1e6', null));

  solid.frame(at(2.16, 1.42, -6.26, PI), () => poster(t, 'calendar', 0.16, 0.2, null));
  solid.frame(at(1.92, 1.55, -6.26, PI), () => {
    decal.add(quad(0.08, 0.08), '#ffffff', xf(0, 0, 0, 0, PI, 0.15), { uvRect: t.decalRect('stickyY') });
  });
  solid.frame(at(0.2, 1.85, -7.9, PI), () => poster(t, 'duck', 0.4, 0.5, '#f4efe6'));
  solid.frame(at(-0.7, 1.78, -7.9, PI), () => poster(t, 'kpi', 0.36, 0.48, '#2f3f66'));
  solid.frame(at(2.52, 1.55, -4.2, PI / 2), () => poster(t, 'okr', 0.46, 0.36, '#4aa3c7'));
  solid.frame(at(1.15, 2.48, -7.95, PI), () => {
    solid.box(0.42, 0.16, 0.05, '#e9ece9', xf(0, 0, 0.03), 0.01);
    decal.add(quad(0.38, 0.13), '#ffffff', xf(0, 0, 0, 0, PI, 0), { uvRect: t.decalRect('exit') });
  });

  solid.frame(at(-0.28, 0.72, -5.62, 0.2), () => mug(t, 0.038, 0.085, P.mugWhite, 'mugBoss'));
  solid.frame(at(0.95, 0.74, -5.05), () => phone(t));
  solid.frame(at(0.55, 0, -7.35), () => plant(t, 'snake', 1.05, 5, '#e9d8c4'));
}

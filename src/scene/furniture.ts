import * as THREE from 'three';
import { mulberry32, type Rng } from '../game/rng';
import { capsule, cylinder, lathe, MeshBuilder, quad, sphere, torus, xf } from './builder';
import { PALETTE as P } from './palette';
import type { DecalKey, UvRect } from './textures';

/**
 * Procedural toy-style furniture. Every builder works in a local frame whose origin is the floor (or desk top)
 * point under the object, with the object's front facing -Z (yaw 0), and adds parts to the given builders.
 */

export interface FurnitureTargets {
  solid: MeshBuilder;
  glossy: MeshBuilder;
  /** Wood-grain tops (UVs kept). */
  tops: MeshBuilder;
  decal: MeshBuilder;
  decalRect(key: DecalKey): UvRect;
  /** Spreadsheet screens (UVs kept). */
  screen: MeshBuilder;
}

const PI = Math.PI;

export function deskTopPart(t: FurnitureTargets, w: number, d: number, y: number, tint: string, thickness = 0.035): void {
  t.tops.box(w, thickness, d, tint, xf(0, y - thickness / 2, 0), 0.01, { uvRect: [0, 0, w / 1.2, d / 1.2] });
}

/** Office desk: wood top, white frame, drawer pedestal on `pedestal` side (+1 = +X), modesty panel at the back. */
export function desk(t: FurnitureTargets, w: number, d: number, h: number, opts: { pedestal?: -1 | 0 | 1; boss?: boolean } = {}): void {
  const s = t.solid;
  const boss = opts.boss ?? false;
  const frame = boss ? P.bossWood : P.deskFrame;
  const panel = boss ? P.bossWood : P.deskPanel;
  deskTopPart(t, w, d, h, boss ? '#b0785a' : '#fff1de', boss ? 0.05 : 0.035);
  const legH = h - (boss ? 0.05 : 0.035);
  if (boss) {
    // Executive desk: solid sides and a full front panel with a gold stripe.
    s.box(0.08, legH, d - 0.04, frame, xf(-w / 2 + 0.06, legH / 2, 0), 0.015);
    s.box(0.08, legH, d - 0.04, frame, xf(w / 2 - 0.06, legH / 2, 0), 0.015);
    s.box(w - 0.06, legH - 0.04, 0.04, panel, xf(0, legH / 2 + 0.02, d / 2 - 0.05), 0.012);
    s.box(w - 0.14, 0.03, 0.01, P.gold, xf(0, legH - 0.08, d / 2 - 0.027));
    s.box(w - 0.14, 0.012, 0.01, P.gold, xf(0, 0.1, d / 2 - 0.027));
    // Drawer pedestal on the user side.
    s.box(0.42, legH - 0.06, d * 0.7, P.bossWoodTop, xf(w / 2 - 0.3, legH / 2, -d * 0.1), 0.015);
    for (let i = 0; i < 3; i++) s.box(0.1, 0.018, 0.02, P.gold, xf(w / 2 - 0.3, 0.16 + i * 0.2, -d * 0.45 - 0.01), 0.008);
    return;
  }
  // Rounded white leg frames.
  for (const side of [-1, 1]) {
    const x = side * (w / 2 - 0.05);
    s.box(0.05, 0.03, d - 0.06, frame, xf(x, 0.015, 0), 0.012);
    s.box(0.045, legH - 0.03, 0.045, frame, xf(x, legH / 2 + 0.015, 0), 0.015);
    s.box(0.04, 0.03, d - 0.1, frame, xf(x, legH - 0.03, 0), 0.01);
  }
  s.box(w - 0.12, legH * 0.45, 0.018, panel, xf(0, legH * 0.62, d / 2 - 0.05), 0.008);
  const ped = opts.pedestal ?? 0;
  if (ped !== 0) {
    const px = ped * (w / 2 - 0.3);
    s.box(0.4, 0.58, d * 0.78, P.cabinet, xf(px, 0.31, -d * 0.04), 0.02);
    for (let i = 0; i < 3; i++) {
      s.box(0.38, 0.17, 0.012, '#f7f3ec', xf(px, 0.11 + i * 0.19, -d * 0.43 - 0.006), 0.01);
      s.box(0.12, 0.016, 0.02, P.cabinetHandle, xf(px, 0.16 + i * 0.19, -d * 0.43 - 0.016), 0.007);
    }
  }
}

/** Fabric cubicle partition, centered at x = 0, standing on y = 0, thin along Z. */
export function partition(t: FurnitureTargets, w: number, h: number, color: string = P.partition): void {
  const s = t.solid;
  s.box(w - 0.06, h - 0.06, 0.045, color, xf(0, h / 2, 0), 0.015);
  s.box(w, 0.04, 0.06, P.partitionTrim, xf(0, h - 0.02, 0), 0.018);
  for (const side of [-1, 1]) s.box(0.04, h, 0.06, P.partitionTrim, xf(side * (w / 2 - 0.02), h / 2, 0), 0.018);
  for (const side of [-1, 1]) s.box(0.06, 0.03, 0.3, P.partitionTrim, xf(side * (w / 2 - 0.08), 0.015, 0), 0.012);
}

/** Swivel office chair. Seat faces -Z, backrest at +Z. */
export function officeChair(t: FurnitureTargets, color: string, opts: { scale?: number; highBack?: boolean; arms?: boolean } = {}): void {
  const s = t.solid;
  const g = t.glossy;
  const k = opts.scale ?? 1;
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * PI * 2 + 0.3;
    const dx = Math.sin(a);
    const dz = Math.cos(a);
    s.box(0.3 * k, 0.035, 0.05, P.metalDark, xf(dx * 0.15 * k, 0.075, dz * 0.15 * k, 0, a + PI / 2, 0), 0.015);
    s.sphere(0.03, '#2d333d', xf(dx * 0.29 * k, 0.03, dz * 0.29 * k));
  }
  s.cyl(0.05, 0.06, 0.06, P.metalDark, xf(0, 0.09, 0));
  g.cyl(0.022, 0.022, 0.3, P.metal, xf(0, 0.25, 0));
  const seatY = 0.45;
  s.box(0.5 * k, 0.1, 0.48 * k, color, xf(0, seatY, -0.01), 0.045);
  s.box(0.32 * k, 0.03, 0.3 * k, P.metalDark, xf(0, seatY - 0.06, 0), 0.01);
  const backH = opts.highBack ? 0.78 : 0.5;
  s.box(0.06, 0.32, 0.035, P.metalDark, xf(0, seatY + 0.12, 0.24 * k, 0.12, 0, 0), 0.012);
  s.box(0.46 * k, backH, 0.09, color, xf(0, seatY + 0.14 + backH / 2, 0.26 * k, 0.1, 0, 0), 0.045);
  if (opts.highBack) {
    // Tufted leather: darker stitched bands.
    for (let i = 0; i < 3; i++) {
      s.box(0.38 * k, 0.012, 0.01, '#4f2c1d', xf(0, seatY + 0.34 + i * 0.18, 0.205 * k + i * 0.018, 0.1, 0, 0));
    }
  }
  if (opts.arms ?? true) {
    for (const side of [-1, 1]) {
      s.box(0.035, 0.2, 0.035, P.metalDark, xf(side * 0.25 * k, seatY + 0.12, 0.02), 0.012);
      s.box(0.07, 0.035, 0.26 * k, opts.highBack ? color : '#3b434f', xf(side * 0.25 * k, seatY + 0.22, -0.01), 0.016);
    }
  }
}

/** Monitor on a stand; screen faces -Z. `screenRect` = UVs into the screen texture (null = dark screen). */
export function monitor(t: FurnitureTargets, w: number, h: number, standH: number, screen: MeshBuilder | null, screenRect: UvRect | null): void {
  const s = t.solid;
  const cy = standH + h / 2;
  s.box(w, h, 0.032, P.monitor, xf(0, cy, 0), 0.012);
  s.box(w * 0.55, h * 0.5, 0.045, '#3a4150', xf(0, cy, 0.03), 0.015);
  t.glossy.box(0.05, standH + h * 0.3, 0.03, P.metal, xf(0, (standH + h * 0.3) / 2, 0.055), 0.01);
  t.glossy.box(0.22, 0.016, 0.17, P.metal, xf(0, 0.008, 0.04), 0.007);
  if (screen) {
    screen.add(quad(w - 0.026, h - 0.026), '#ffffff', xf(0, cy, -0.0168, 0, PI, 0), screenRect ? { uvRect: screenRect } : {});
  } else {
    s.box(w - 0.026, h - 0.026, 0.002, '#151a24', xf(0, cy, -0.016));
  }
}

/** Keyboard with individual keycaps (detail) or key strips. Front row (space bar) at -Z. */
export function keyboard(t: FurnitureTargets, w: number, d: number, detail: boolean): void {
  const s = t.solid;
  s.box(w, 0.02, d, P.keyboard, xf(0, 0.01, 0, -0.04, 0, 0), 0.008);
  const rows = 5;
  const kd = (d - 0.03) / rows;
  if (!detail) {
    for (let r = 0; r < rows; r++) s.box(w - 0.03, 0.008, kd * 0.8, P.keycap, xf(0, 0.022 + r * 0.0015, -d / 2 + 0.015 + kd * (r + 0.5)), 0.003);
    return;
  }
  const cols = 13;
  const kw = (w - 0.03) / cols;
  for (let r = 0; r < rows; r++) {
    const z = -d / 2 + 0.015 + kd * (r + 0.5);
    const y = 0.025 + r * 0.0016;
    if (r === 0) {
      s.box(kw * 1.4, 0.009, kd * 0.78, P.keycap, xf(-w / 2 + 0.015 + kw * 0.7, y, z), 0.004);
      s.box(kw * 6.2, 0.009, kd * 0.78, P.keycap, xf(-kw * 0.6, y, z), 0.004);
      s.box(kw * 1.4, 0.009, kd * 0.78, P.keycap, xf(w / 2 - 0.015 - kw * 2.2, y, z), 0.004);
      s.box(kw * 0.85, 0.009, kd * 0.78, P.keycap, xf(w / 2 - 0.015 - kw * 0.5, y, z), 0.004);
      continue;
    }
    for (let c = 0; c < cols; c++) {
      const x = -w / 2 + 0.015 + kw * (c + 0.5) + (r % 2) * kw * 0.15;
      if (x > w / 2 - 0.02) continue;
      let color: string = P.keycap;
      if (r === 4 && c === 0) color = '#f08a6c';
      if (r === 2 && c >= cols - 2) color = '#79cdbd';
      s.box(kw * 0.84, 0.009, kd * 0.78, color, xf(x, y, z), 0.004);
    }
  }
}

export function mouse(t: FurnitureTargets): void {
  t.solid.box(0.2, 0.004, 0.17, '#4b5a73', xf(0, 0.002, 0), 0.01);
  t.glossy.add(sphere(1, 14, 10), P.keyboard, xf(0, 0.016, 0, 0, 0, 0, 0.032, 0.02, 0.05));
  t.solid.box(0.004, 0.004, 0.025, '#c9cdd3', xf(0, 0.034, -0.025));
}

/** Mug with handle on the +X side; `label` = decal facing -Z. */
export function mug(t: FurnitureTargets, r: number, h: number, color: string, label: DecalKey | null): void {
  const g = t.glossy;
  g.add(lathe([[0, 0], [r * 0.92, 0], [r, h * 0.08], [r, h], [r * 0.86, h], [r * 0.86, h * 0.15], [0, h * 0.15]], 18), color);
  t.solid.cyl(r * 0.86, r * 0.86, 0.004, P.coffee, xf(0, h * 0.82, 0), 16);
  g.add(torus(h * 0.28, r * 0.16, 6, 12, PI * 1.2), color, xf(r * 1.02, h * 0.52, 0, 0, 0, -PI * 0.6));
  if (label) {
    t.decal.add(cylPatch(r * 1.01, h * 0.5, 0.9, 10), '#ffffff', xf(0, h * 0.52, 0), { uvRect: t.decalRect(label) });
  }
}

/** Curved strip on a cylinder facing -Z (for mug labels). */
function cylPatch(r: number, h: number, arc: number, seg: number): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(r, r, h, seg, 1, true, PI - arc / 2, arc);
  return g;
}

export function paperStack(t: FurnitureTargets, w: number, h: number, d: number, rng: Rng, messy: boolean): void {
  const sheets = Math.max(3, Math.round(h / 0.012));
  const sh = h / sheets;
  for (let i = 0; i < sheets; i++) {
    const yaw = (rng() - 0.5) * (messy ? 0.35 : 0.08);
    const ox = (rng() - 0.5) * (messy ? 0.03 : 0.008);
    const color = i % 4 === 3 && messy ? '#ffe9a8' : i % 2 ? P.paper : '#ffffff';
    t.solid.box(w, sh * 0.9, d, color, xf(ox, sh * (i + 0.5), 0, 0, yaw, 0), 0.002);
  }
  t.solid.box(0.035, 0.012, 0.02, '#2d333d', xf(0, h + 0.004, -d / 2 + 0.01), 0.004);
}

export function pot(t: FurnitureTargets, r: number, h: number, color: string): void {
  t.solid.add(lathe([[0, 0], [r * 0.78, 0], [r * 0.84, 0.02], [r, h * 0.9], [r * 1.07, h * 0.92], [r * 1.07, h], [r * 0.93, h], [r * 0.9, h * 0.94], [0, h * 0.94]], 20), color);
  t.solid.cyl(r * 0.9, r * 0.9, 0.01, P.soil, xf(0, h * 0.93, 0), 18);
}

export type PlantStyle = 'monstera' | 'bush' | 'snake' | 'money' | 'succulent' | 'cactus';

export function plant(t: FurnitureTargets, style: PlantStyle, height: number, seed: number, potColor: string = P.potWhite): void {
  const rng = mulberry32(seed);
  const s = t.solid;
  const greens = [P.leaf, P.leafLight, P.leafDark];
  const green = () => greens[Math.floor(rng() * greens.length)];
  switch (style) {
    case 'monstera': {
      const potH = height * 0.3;
      pot(t, height * 0.17, potH, potColor);
      const n = 9;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * PI * 2 + rng() * 0.5;
        const stemLen = height * (0.45 + rng() * 0.35);
        const lean = 0.35 + rng() * 0.45;
        const sx = Math.sin(a) * Math.sin(lean) * stemLen;
        const sz = Math.cos(a) * Math.sin(lean) * stemLen;
        const sy = potH + Math.cos(lean) * stemLen;
        s.add(cylinder(0.008, 0.012, stemLen, 5), P.leafDark, xf(sx / 2, potH + (sy - potH) / 2, sz / 2, Math.cos(a) * lean, 0, -Math.sin(a) * lean));
        const leaf = height * (0.17 + rng() * 0.08);
        s.add(sphere(1, 12, 8), green(), xf(sx, sy, sz, 0.5 + rng() * 0.4, a, 0, leaf * 0.85, leaf * 0.09, leaf));
      }
      break;
    }
    case 'bush': {
      const potH = height * 0.35;
      pot(t, height * 0.2, potH, potColor);
      for (let i = 0; i < 11; i++) {
        const a = rng() * PI * 2;
        const rr = rng() * height * 0.17;
        const r = height * (0.12 + rng() * 0.08);
        s.add(new THREE.IcosahedronGeometry(r, 1), green(), xf(Math.sin(a) * rr, potH + height * 0.15 + rng() * height * 0.42, Math.cos(a) * rr));
      }
      break;
    }
    case 'snake': {
      const potH = height * 0.28;
      pot(t, height * 0.14, potH, potColor);
      for (let i = 0; i < 9; i++) {
        const a = rng() * PI * 2;
        const lh = height * (0.45 + rng() * 0.3);
        const tilt = (rng() - 0.5) * 0.35;
        const color = i % 3 === 0 ? '#9ccf6b' : i % 3 === 1 ? P.leafDark : P.leaf;
        s.add(new THREE.ConeGeometry(1, 1, 4, 1), color, xf(Math.sin(a) * 0.04, potH + lh / 2, Math.cos(a) * 0.04, tilt, a, tilt * 0.5, height * 0.05, lh, height * 0.012));
      }
      break;
    }
    case 'money': {
      const potH = height * 0.24;
      pot(t, height * 0.16, potH, P.potTerracotta);
      const trunkH = height * 0.52;
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * PI * 2;
        s.add(cylinder(0.018, 0.028, trunkH, 6), P.trunk, xf(Math.sin(a) * 0.025, potH + trunkH / 2, Math.cos(a) * 0.025, Math.cos(a) * 0.08, 0, -Math.sin(a) * 0.08));
      }
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * PI * 2 + rng() * 0.4;
        const rr = height * (0.08 + rng() * 0.12);
        const y = potH + trunkH + rng() * height * 0.15;
        for (let k = 0; k < 5; k++) {
          const la = a + (k - 2) * 0.35;
          s.add(sphere(1, 10, 6), green(), xf(Math.sin(a) * rr + Math.sin(la) * 0.06, y + (rng() - 0.3) * 0.06, Math.cos(a) * rr + Math.cos(la) * 0.06, 0.6, la, 0, 0.045, 0.012, 0.09));
        }
      }
      break;
    }
    case 'succulent': {
      pot(t, height * 0.42, height * 0.5, potColor);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * PI * 2;
        s.add(sphere(1, 8, 6), i % 2 ? '#8fcf9a' : '#6db884', xf(Math.sin(a) * height * 0.15, height * 0.58, Math.cos(a) * height * 0.15, 0.7, a, 0, height * 0.1, height * 0.05, height * 0.2));
      }
      s.sphere(height * 0.12, '#a6dcae', xf(0, height * 0.62, 0));
      break;
    }
    case 'cactus': {
      pot(t, height * 0.3, height * 0.35, P.potTerracotta);
      s.add(capsule(height * 0.16, height * 0.4, 4, 10), '#5fae6a', xf(0, height * 0.35 + height * 0.33, 0));
      s.add(capsule(height * 0.07, height * 0.12, 3, 8), '#5fae6a', xf(height * 0.18, height * 0.75, 0, 0, 0, -0.5));
      s.sphere(height * 0.05, '#ff8fb1', xf(0, height * 0.94, 0));
      break;
    }
  }
}

/** Open bookshelf, front faces -Z, centered at x = 0. */
export function bookshelf(t: FurnitureTargets, w: number, h: number, d: number, seed: number): void {
  const s = t.solid;
  const rng = mulberry32(seed);
  const wood = P.shelf;
  s.box(w, h, 0.02, '#a8744e', xf(0, h / 2, d / 2 - 0.01));
  for (const side of [-1, 1]) s.box(0.035, h, d, wood, xf(side * (w / 2 - 0.0175), h / 2, 0), 0.008);
  const shelves = 4;
  for (let i = 0; i <= shelves; i++) {
    const y = i === 0 ? 0.04 : (h / shelves) * i - 0.015;
    s.box(w - 0.04, 0.03, d - 0.02, wood, xf(0, y, 0), 0.006);
  }
  const bookColors = ['#e2574c', '#f2a65a', '#4aa3c7', '#7fc8a9', '#6b5bd6', '#f6d36b', '#e88aa6', '#3f6fa8', '#f4efe6'];
  for (let i = 0; i < shelves; i++) {
    const y0 = (i === 0 ? 0.055 : (h / shelves) * i) + 0.001;
    const shelfH = h / shelves - 0.05;
    let x = -w / 2 + 0.05;
    while (x < w / 2 - 0.08) {
      const roll = rng();
      if (roll < 0.08) {
        x += 0.08 + rng() * 0.1;
        continue;
      }
      if (roll < 0.14) {
        // Lying stack.
        for (let k = 0; k < 3; k++) s.box(0.16, 0.035, d * 0.6, bookColors[Math.floor(rng() * bookColors.length)], xf(x + 0.08, y0 + 0.018 + k * 0.036, -0.02), 0.004);
        x += 0.2;
        continue;
      }
      const bw = 0.025 + rng() * 0.035;
      const bh = shelfH * (0.55 + rng() * 0.4);
      s.box(bw, bh, d * (0.62 + rng() * 0.15), bookColors[Math.floor(rng() * bookColors.length)], xf(x + bw / 2, y0 + bh / 2, -0.02, 0, 0, rng() < 0.1 ? 0.15 : 0), 0.005);
      x += bw + 0.004;
    }
  }
}

/** Trophy cup on a base. */
export function trophy(t: FurnitureTargets, h: number): void {
  t.glossy.box(h * 0.5, h * 0.15, h * 0.4, '#4a3b30', xf(0, h * 0.075, 0), 0.01);
  t.glossy.add(lathe([[0, 0], [h * 0.12, 0], [h * 0.04, h * 0.25], [h * 0.05, h * 0.42], [h * 0.3, h * 0.62], [h * 0.32, h], [0, h * 0.7]], 14), P.gold, xf(0, h * 0.15, 0, 0, 0, 0, 0.85));
}

/** Lucky cat (招财猫), facing -Z. The waving paw is animated separately. */
export function luckyCat(t: FurnitureTargets, s: number): void {
  const b = t.solid;
  b.add(sphere(1, 14, 10), '#ffffff', xf(0, s * 0.35, 0, 0, 0, 0, s * 0.3, s * 0.34, s * 0.26));
  b.add(sphere(1, 14, 10), '#ffffff', xf(0, s * 0.82, 0, 0, 0, 0, s * 0.3, s * 0.26, s * 0.26));
  for (const side of [-1, 1]) {
    b.add(new THREE.ConeGeometry(s * 0.09, s * 0.14, 4), '#ffffff', xf(side * s * 0.17, s * 1.06, 0, 0, 0, -side * 0.3));
    b.add(new THREE.ConeGeometry(s * 0.05, s * 0.08, 4), '#ff9fb2', xf(side * s * 0.17, s * 1.05, -s * 0.03, 0, 0, -side * 0.3));
  }
  b.box(s * 0.36, s * 0.05, s * 0.3, '#e2423f', xf(0, s * 0.6, 0), s * 0.02);
  b.sphere(s * 0.06, P.gold, xf(0, s * 0.56, -s * 0.24));
  b.add(sphere(1, 8, 6), '#2b2230', xf(-s * 0.1, s * 0.86, -s * 0.24, 0, 0, 0, s * 0.03, s * 0.012, s * 0.01));
  b.add(sphere(1, 8, 6), '#2b2230', xf(s * 0.1, s * 0.86, -s * 0.24, 0, 0, 0, s * 0.03, s * 0.012, s * 0.01));
  b.sphere(s * 0.025, '#ff9fb2', xf(0, s * 0.8, -s * 0.26));
  b.add(sphere(1, 8, 6), '#ffffff', xf(-s * 0.2, s * 0.42, -s * 0.18, 0, 0, 0, s * 0.08, s * 0.1, s * 0.08));
  b.box(s * 0.26, s * 0.18, s * 0.04, P.gold, xf(-s * 0.05, s * 0.32, -s * 0.24, 0, 0, 0.2), s * 0.02);
}

export function waterCooler(t: FurnitureTargets): void {
  const s = t.solid;
  s.box(0.32, 0.95, 0.32, P.printer, xf(0, 0.475, 0), 0.04);
  s.box(0.26, 0.2, 0.01, '#d5d9de', xf(0, 0.7, -0.162), 0.01);
  s.box(0.04, 0.04, 0.05, '#e2423f', xf(-0.06, 0.74, -0.18), 0.01);
  s.box(0.04, 0.04, 0.05, '#3a7bd5', xf(0.06, 0.74, -0.18), 0.01);
  s.box(0.2, 0.02, 0.1, '#9aa5b1', xf(0, 0.55, -0.15), 0.008);
  t.glossy.add(lathe([[0.01, 0], [0.13, 0.02], [0.135, 0.3], [0.08, 0.36], [0.04, 0.4], [0.01, 0.4]], 16), P.waterBlue, xf(0, 0.95, 0));
}

export function printer(t: FurnitureTargets): void {
  const s = t.solid;
  s.box(0.6, 0.62, 0.48, P.cabinet, xf(0, 0.31, 0), 0.03);
  s.box(0.52, 0.26, 0.44, P.printer, xf(0, 0.75, 0), 0.04);
  s.box(0.5, 0.05, 0.42, P.printerDark, xf(0, 0.9, 0.01), 0.02);
  s.box(0.3, 0.01, 0.2, P.paper, xf(0, 0.79, -0.24, -0.15, 0, 0));
  s.box(0.08, 0.03, 0.02, '#79cdbd', xf(0.17, 0.87, -0.22), 0.008);
}

/** Standing coat rack with a coat and hat. */
export function coatRack(t: FurnitureTargets): void {
  const s = t.solid;
  s.cyl(0.18, 0.2, 0.03, P.bossWood, xf(0, 0.015, 0), 16);
  s.cyl(0.018, 0.022, 1.75, P.bossWood, xf(0, 0.9, 0), 8);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * PI * 2;
    s.add(cylinder(0.008, 0.01, 0.16, 6), P.bossWood, xf(Math.sin(a) * 0.06, 1.68, Math.cos(a) * 0.06, Math.cos(a) * 0.8, 0, -Math.sin(a) * 0.8));
  }
  s.box(0.34, 0.75, 0.12, P.bossSuit, xf(0.02, 1.22, 0, 0, 0, 0.04), 0.05);
  s.box(0.1, 0.4, 0.02, P.bossSuitDark, xf(0.02, 1.35, -0.06), 0.01);
  s.cyl(0.11, 0.13, 0.1, '#4a3b30', xf(0, 1.86, 0, 0, 0, 0.15), 14);
  s.cyl(0.2, 0.2, 0.012, '#4a3b30', xf(0, 1.81, 0, 0, 0, 0.15), 16);
}

export function golfBag(t: FurnitureTargets): void {
  const s = t.solid;
  s.add(capsule(0.12, 0.65, 4, 12), '#2f6b4f', xf(0, 0.48, 0, 0.12, 0, 0));
  s.cyl(0.13, 0.13, 0.08, '#e9e4dc', xf(0, 0.86, 0.05, 0.12, 0, 0));
  const heads = ['#d4d9df', '#3c4552', '#d4d9df'];
  heads.forEach((c, i) => {
    s.add(cylinder(0.008, 0.008, 0.4, 5), '#9aa3ad', xf(-0.05 + i * 0.05, 1.05, 0.07, 0.12, 0, 0));
    s.box(0.07, 0.04, 0.05, c, xf(-0.05 + i * 0.05, 1.25, 0.1, 0.12, 0, 0), 0.015);
  });
  s.box(0.06, 0.4, 0.06, '#e2423f', xf(0, 0.5, -0.1, 0.12, 0, 0), 0.02);
}

/** Wall poster/sign quad facing -Z (local), centered at the origin. */
export function poster(t: FurnitureTargets, key: DecalKey, w: number, h: number, frame: string | null): void {
  if (frame) t.solid.box(w + 0.04, h + 0.04, 0.02, frame, xf(0, 0, 0.012), 0.008);
  t.decal.add(quad(w, h), '#ffffff', xf(0, 0, 0, 0, PI, 0), { uvRect: t.decalRect(key) });
}

/** Rows of soda cans (energy drinks). */
export function cans(t: FurnitureTargets, count: number, rng: Rng): void {
  for (let i = 0; i < count; i++) {
    const row = i < 3 ? 0 : 1;
    const x = row === 0 ? (i - 1) * 0.07 : (i - 3.5) * 0.07;
    const y = row * 0.121;
    const color = rng() < 0.5 ? P.canBlue : '#2f9e6a';
    t.glossy.cyl(0.032, 0.032, 0.115, color, xf(x, y + 0.0575, 0), 12);
    t.glossy.cyl(0.028, 0.032, 0.006, P.canSilver, xf(x, y + 0.118, 0), 12);
    t.solid.cyl(0.0322, 0.0322, 0.03, P.canSilver, xf(x, y + 0.06, 0), 12);
  }
}

export function deskLamp(t: FurnitureTargets): void {
  t.glossy.cyl(0.07, 0.08, 0.02, '#3c4552', xf(0, 0.01, 0), 14);
  t.glossy.add(cylinder(0.01, 0.01, 0.3, 6), '#3c4552', xf(0, 0.16, 0.03, -0.2, 0, 0));
  t.glossy.add(cylinder(0.01, 0.01, 0.22, 6), '#3c4552', xf(0, 0.36, -0.03, 0.9, 0, 0));
  t.glossy.add(new THREE.ConeGeometry(0.07, 0.1, 14, 1, true), '#79cdbd', xf(0, 0.38, -0.14, -0.5, 0, 0));
}

export function phone(t: FurnitureTargets): void {
  t.solid.box(0.2, 0.05, 0.16, '#3c4552', xf(0, 0.025, 0, -0.15, 0, 0), 0.015);
  t.solid.box(0.18, 0.03, 0.05, '#2d333d', xf(0, 0.07, 0.03), 0.015);
  t.solid.box(0.08, 0.004, 0.06, '#9fd3ff', xf(0.04, 0.052, -0.04, -0.15, 0, 0));
}

export function penCup(t: FurnitureTargets): void {
  t.glossy.cyl(0.035, 0.032, 0.1, '#4aa3c7', xf(0, 0.05, 0), 12);
  const pens = ['#e2423f', '#3a7bd5', '#2b2a33', '#f6c94f'];
  pens.forEach((c, i) => {
    const a = (i / pens.length) * PI * 2;
    t.solid.add(cylinder(0.005, 0.005, 0.15, 6), c, xf(Math.sin(a) * 0.015, 0.1, Math.cos(a) * 0.015, Math.cos(a) * 0.18, 0, -Math.sin(a) * 0.18));
  });
}

/** Two-door fridge, front facing -Z. */
export function fridge(t: FurnitureTargets, w: number, h: number, d: number): void {
  const s = t.solid;
  s.box(w, h, d, '#e8eef2', xf(0, h / 2, 0), 0.04);
  s.box(w - 0.04, h * 0.58, 0.02, '#d5dee6', xf(0, h * 0.68, -d / 2 - 0.005), 0.02);
  s.box(w - 0.04, h * 0.32, 0.02, '#cfd8e0', xf(0, h * 0.2, -d / 2 - 0.005), 0.02);
  s.box(0.03, 0.16, 0.03, P.metal, xf(w * 0.32, h * 0.68, -d / 2 - 0.03), 0.01);
  s.box(0.03, 0.12, 0.03, P.metal, xf(w * 0.32, h * 0.2, -d / 2 - 0.03), 0.01);
  s.box(w * 0.35, 0.08, 0.01, '#7eb6d9', xf(-w * 0.18, h * 0.78, -d / 2 - 0.016), 0.008);
}

/** Counter microwave, door facing -Z. */
export function microwave(t: FurnitureTargets, w: number, h: number, d: number): void {
  const s = t.solid;
  s.box(w, h, d, '#3c4552', xf(0, h / 2, 0), 0.03);
  s.box(w * 0.62, h * 0.62, 0.02, '#1c2430', xf(-w * 0.1, h * 0.5, -d / 2 - 0.006), 0.015);
  s.box(w * 0.18, h * 0.7, 0.02, '#2a3340', xf(w * 0.34, h * 0.5, -d / 2 - 0.006), 0.01);
  s.sphere(0.018, '#79cdbd', xf(w * 0.34, h * 0.62, -d / 2 - 0.02));
  s.box(0.08, 0.02, 0.01, '#f6c94f', xf(w * 0.34, h * 0.38, -d / 2 - 0.018), 0.004);
}

/** Pantry counter: cabinet base, toe kick, stone top. Front faces -Z. */
export function counter(t: FurnitureTargets, w: number, d: number, h: number): void {
  const s = t.solid;
  const top = 0.045;
  s.box(w, h - top - 0.06, d - 0.04, '#f4efe6', xf(0, (h - top - 0.06) / 2 + 0.06, 0), 0.02);
  s.box(w - 0.04, 0.06, d - 0.08, '#d9cbb8', xf(0, 0.03, 0.01), 0.01);
  const doors = Math.max(1, Math.round(w / 0.46));
  const dw = (w - 0.08) / doors;
  for (let i = 0; i < doors; i++) {
    const x = -w / 2 + 0.04 + dw * (i + 0.5);
    s.box(dw - 0.03, h - top - 0.16, 0.02, '#fffaf3', xf(x, (h - top) / 2 + 0.02, -d / 2 + 0.01), 0.012);
    s.box(0.08, 0.016, 0.02, '#c4b49a', xf(x, h - top - 0.12, -d / 2 - 0.005), 0.006);
  }
  t.tops.box(w + 0.04, top, d + 0.04, '#f7f1e6', xf(0, h - top / 2, 0), 0.012, { uvRect: [0, 0, w / 1.1, d / 1.1] });
  s.box(w + 0.02, 0.012, 0.02, '#e4d3bc', xf(0, h - top - 0.01, -d / 2 - 0.01), 0.004);
}

/** Drip coffee machine with a glass carafe, front facing -Z. */
export function coffeeMachine(t: FurnitureTargets): void {
  const s = t.solid;
  s.box(0.28, 0.08, 0.24, '#3c4552', xf(0, 0.04, 0), 0.02);
  s.box(0.26, 0.32, 0.2, '#e2574c', xf(0, 0.24, 0.01), 0.03);
  s.box(0.18, 0.06, 0.04, '#2b2a33', xf(0, 0.34, -0.1), 0.01);
  t.glossy.add(lathe([[0.01, 0], [0.055, 0.01], [0.06, 0.12], [0.04, 0.14], [0.02, 0.14]], 14), '#d7eef6', xf(0, 0.08, -0.04));
  t.glossy.cyl(0.05, 0.05, 0.05, P.coffee, xf(0, 0.12, -0.04), 12);
  s.box(0.04, 0.03, 0.03, '#f6c94f', xf(0.08, 0.28, -0.11), 0.008);
}

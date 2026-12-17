import * as THREE from 'three';
import { mulberry32, type Rng } from '../game/rng';
import { PALETTE as P } from './palette';

/**
 * Procedural canvas textures: floors, ceiling tiles, face/bubble/particle atlases, posters and screens.
 * Everything is drawn once at startup (no image downloads).
 */

const SANS = '"PingFang SC","Hiragino Sans GB","Microsoft YaHei","Noto Sans CJK SC","Noto Sans SC",sans-serif';
const BRUSH = '"STKaiti","Kaiti SC","KaiTi","BiauKai","Noto Serif CJK SC",serif';

/** Atlas rect in UV space: [u0, v0, du, dv] (v up). */
export type UvRect = [number, number, number, number];

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('2d canvas unavailable');
  return [c, ctx];
}

function toTexture(c: HTMLCanvasElement, opts: { repeat?: boolean; srgb?: boolean; aniso?: number; mipmaps?: boolean } = {}): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = opts.srgb === false ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  if (opts.repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = opts.aniso ?? 4;
  if (opts.mipmaps === false) {
    t.generateMipmaps = false;
    t.minFilter = THREE.LinearFilter;
  }
  t.needsUpdate = true;
  return t;
}

function shade(hex: string, amount: number): string {
  const c = new THREE.Color(hex);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  c.setHSL(hsl.h, hsl.s, THREE.MathUtils.clamp(hsl.l + amount, 0, 1));
  return `#${c.getHexString()}`;
}

function speckle(ctx: CanvasRenderingContext2D, rng: Rng, x: number, y: number, w: number, h: number, count: number, alpha: number): void {
  for (let i = 0; i < count; i++) {
    const v = rng() < 0.5 ? 0 : 255;
    ctx.fillStyle = `rgba(${v},${v},${v},${alpha * rng()})`;
    ctx.fillRect(x + rng() * w, y + rng() * h, 1 + rng() * 1.5, 1 + rng() * 1.5);
  }
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// ---------------------------------------------------------------------------------------------------------------
// Surfaces
// ---------------------------------------------------------------------------------------------------------------

/** Carpet tiles, 2x2 tiles of 0.5 m per repeat (1 m). Alternating pile direction like real office carpet. */
export function carpetTexture(): THREE.CanvasTexture {
  const S = 512;
  const [c, ctx] = makeCanvas(S, S);
  const rng = mulberry32(11);
  const half = S / 2;
  for (let ty = 0; ty < 2; ty++) {
    for (let tx = 0; tx < 2; tx++) {
      const x0 = tx * half;
      const y0 = ty * half;
      const base = (tx + ty) % 2 === 0 ? P.carpetA : P.carpetB;
      ctx.fillStyle = base;
      ctx.fillRect(x0, y0, half, half);
      const vertical = (tx + ty) % 2 === 0;
      for (let i = 0; i < 90; i++) {
        ctx.strokeStyle = rng() < 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.06)';
        ctx.lineWidth = 1 + rng() * 2;
        ctx.beginPath();
        const o = rng() * half;
        if (vertical) {
          ctx.moveTo(x0 + o, y0);
          ctx.lineTo(x0 + o + (rng() - 0.5) * 6, y0 + half);
        } else {
          ctx.moveTo(x0, y0 + o);
          ctx.lineTo(x0 + half, y0 + o + (rng() - 0.5) * 6);
        }
        ctx.stroke();
      }
      speckle(ctx, rng, x0, y0, half, half, 2600, 0.16);
      ctx.strokeStyle = 'rgba(40,55,60,0.18)';
      ctx.lineWidth = 2;
      ctx.strokeRect(x0 + 1, y0 + 1, half - 2, half - 2);
    }
  }
  return toTexture(c, { repeat: true, aniso: 8 });
}

/** Honey wood planks, 1.2 m per repeat. */
export function woodTexture(): THREE.CanvasTexture {
  const S = 512;
  const [c, ctx] = makeCanvas(S, S);
  const rng = mulberry32(23);
  const rows = 8;
  const rowH = S / rows;
  for (let r = 0; r < rows; r++) {
    let x = -rng() * S * 0.5;
    while (x < S) {
      const len = S * (0.35 + rng() * 0.45);
      const tone = shade(rng() < 0.5 ? P.woodA : P.woodB, (rng() - 0.5) * 0.06);
      ctx.fillStyle = tone;
      ctx.fillRect(x, r * rowH, len, rowH);
      for (let g = 0; g < 7; g++) {
        ctx.strokeStyle = `rgba(110,60,25,${0.05 + rng() * 0.08})`;
        ctx.lineWidth = 1 + rng();
        ctx.beginPath();
        const gy = r * rowH + rng() * rowH;
        ctx.moveTo(x, gy);
        ctx.bezierCurveTo(x + len * 0.3, gy + (rng() - 0.5) * 8, x + len * 0.7, gy + (rng() - 0.5) * 8, x + len, gy);
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(80,45,20,0.35)';
      ctx.fillRect(x, r * rowH, 2, rowH);
      x += len;
    }
    ctx.fillStyle = 'rgba(80,45,20,0.4)';
    ctx.fillRect(0, r * rowH, S, 2);
  }
  speckle(ctx, rng, 0, 0, S, S, 1500, 0.08);
  return toTexture(c, { repeat: true, aniso: 8 });
}

/** Drop-ceiling tile with T-bar edges, 0.6 m per repeat. */
export function ceilingTexture(): THREE.CanvasTexture {
  const S = 256;
  const [c, ctx] = makeCanvas(S, S);
  const rng = mulberry32(5);
  ctx.fillStyle = P.ceiling;
  ctx.fillRect(0, 0, S, S);
  for (let i = 0; i < 900; i++) {
    ctx.fillStyle = `rgba(120,110,95,${0.06 + rng() * 0.1})`;
    ctx.beginPath();
    ctx.arc(rng() * S, rng() * S, 0.8 + rng() * 1.2, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = P.ceilingTrim;
  ctx.fillRect(0, 0, S, 6);
  ctx.fillRect(0, 0, 6, S);
  ctx.fillStyle = 'rgba(0,0,0,0.06)';
  ctx.fillRect(6, 6, S - 6, 3);
  ctx.fillRect(6, 6, 3, S - 6);
  return toTexture(c, { repeat: true, aniso: 8 });
}

/** Soft rounded-rectangle glow (white, alpha falloff) for lamp halos. */
export function glowTexture(): THREE.CanvasTexture {
  const S = 128;
  const [c, ctx] = makeCanvas(S, S);
  const img = ctx.createImageData(S, S);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const u = Math.abs((x + 0.5) / S - 0.5) * 2;
      const v = Math.abs((y + 0.5) / S - 0.5) * 2;
      const d = Math.pow(Math.pow(u, 3) + Math.pow(v, 3), 1 / 3);
      const a = Math.pow(Math.max(0, 1 - d), 2.2);
      const i = (y * S + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
      img.data[i + 3] = Math.round(a * 255);
    }
  }
  ctx.putImageData(img, 0, 0);
  return toTexture(c, { srgb: false });
}

/** Lined notebook paper for the crumpled balls. */
export function paperTexture(): THREE.CanvasTexture {
  const S = 128;
  const [c, ctx] = makeCanvas(S, S);
  ctx.fillStyle = P.paper;
  ctx.fillRect(0, 0, S, S);
  ctx.strokeStyle = 'rgba(90,140,220,0.55)';
  ctx.lineWidth = 2;
  for (let y = 10; y < S; y += 16) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(S, y);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(230,90,90,0.5)';
  ctx.beginPath();
  ctx.moveTo(22, 0);
  ctx.lineTo(22, S);
  ctx.stroke();
  ctx.fillStyle = 'rgba(60,60,80,0.35)';
  ctx.font = `20px ${SANS}`;
  ctx.fillText('~ ~', 40, 40);
  return toTexture(c, { repeat: true });
}

// ---------------------------------------------------------------------------------------------------------------
// Faces
// ---------------------------------------------------------------------------------------------------------------

export type FaceExpr = 'normal' | 'blink' | 'suspicious' | 'angry' | 'surprised' | 'hurt' | 'focused' | 'reading';
export const FACE_EXPRS: readonly FaceExpr[] = ['normal', 'blink', 'suspicious', 'angry', 'surprised', 'hurt', 'focused', 'reading'];
export type FaceStyle = 'boss' | 'coworker';

/** Per-face-atlas layout: 4x2 cells; a white block in the top-left corner of cell 0 for untextured parts. */
export const FACE_ATLAS = {
  cols: 4,
  rows: 2,
  /** UV of a pure white texel (vertex colors pass through unchanged). */
  whiteUv: [3 / 1024, 1 - 3 / 512] as [number, number],
  /** Inset of the face patch inside its cell, so the white block is never sampled by a face. */
  inset: 0.08,
};

export function faceCellRect(expr: FaceExpr): UvRect {
  const i = FACE_EXPRS.indexOf(expr);
  const col = i % FACE_ATLAS.cols;
  const row = Math.floor(i / FACE_ATLAS.cols);
  const du = 1 / FACE_ATLAS.cols;
  const dv = 1 / FACE_ATLAS.rows;
  const k = FACE_ATLAS.inset;
  return [col * du + k * du, 1 - (row + 1) * dv + k * dv, du * (1 - 2 * k), dv * (1 - 2 * k)];
}

export function faceAtlas(style: FaceStyle, skin: string): THREE.CanvasTexture {
  const W = 1024;
  const H = 512;
  const S = 256;
  const [c, ctx] = makeCanvas(W, H);
  FACE_EXPRS.forEach((expr, i) => {
    const x0 = (i % 4) * S;
    const y0 = Math.floor(i / 4) * S;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x0, y0, S, S);
    ctx.clip();
    drawFace(ctx, x0, y0, S, expr, style, skin);
    ctx.restore();
  });
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 10, 10);
  return toTexture(c);
}

function drawFace(ctx: CanvasRenderingContext2D, x0: number, y0: number, S: number, expr: FaceExpr, style: FaceStyle, skin: string): void {
  const X = (u: number) => x0 + u * S;
  const Y = (v: number) => y0 + v * S;
  const ink = '#2b2230';
  ctx.fillStyle = skin;
  ctx.fillRect(x0, y0, S, S);

  const ellipse = (u: number, v: number, ru: number, rv: number, fill: string, rot = 0) => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.ellipse(X(u), Y(v), ru * S, rv * S, rot, 0, Math.PI * 2);
    ctx.fill();
  };
  const line = (pts: [number, number][], width: number, color = ink) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = width * S;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    pts.forEach(([u, v], i) => (i === 0 ? ctx.moveTo(X(u), Y(v)) : ctx.lineTo(X(u), Y(v))));
    ctx.stroke();
  };
  const curve = (u0: number, v0: number, uc: number, vc: number, u1: number, v1: number, width: number, color = ink) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = width * S;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(X(u0), Y(v0));
    ctx.quadraticCurveTo(X(uc), Y(vc), X(u1), Y(v1));
    ctx.stroke();
  };

  const eyeL = 0.33;
  const eyeR = 0.67;
  const eyeV = 0.5;
  const angry = expr === 'angry';
  const blushAlpha = angry ? 0.75 : expr === 'hurt' ? 0.65 : 0.45;
  ellipse(0.2, 0.64, 0.075, 0.04, `rgba(240,120,120,${blushAlpha})`);
  ellipse(0.8, 0.64, 0.075, 0.04, `rgba(240,120,120,${blushAlpha})`);

  if (style === 'coworker' && expr !== 'surprised') {
    // Overtime eye bags.
    curve(eyeL - 0.06, eyeV + 0.085, eyeL, eyeV + 0.12, eyeL + 0.06, eyeV + 0.085, 0.012, 'rgba(120,90,140,0.45)');
    curve(eyeR - 0.06, eyeV + 0.085, eyeR, eyeV + 0.12, eyeR + 0.06, eyeV + 0.085, 0.012, 'rgba(120,90,140,0.45)');
  }

  const dotEye = (u: number, v: number, ru = 0.042, rv = 0.06) => {
    ellipse(u, v, ru, rv, ink);
    ellipse(u + ru * 0.35, v - rv * 0.4, ru * 0.38, ru * 0.38, '#ffffff');
  };
  const lid = (u: number, v: number, ru: number, tilt: number) => {
    // Skin-colored lid covering the top part of an eye; tilt > 0 lowers the inner corner.
    ctx.fillStyle = skin;
    ctx.save();
    ctx.translate(X(u), Y(v));
    ctx.rotate(tilt);
    ctx.fillRect(-ru * S * 1.6, -0.12 * S, ru * S * 3.2, 0.12 * S);
    ctx.restore();
    ctx.save();
    ctx.translate(X(u), Y(v));
    ctx.rotate(tilt);
    ctx.strokeStyle = ink;
    ctx.lineWidth = 0.018 * S;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-ru * S * 1.25, 0);
    ctx.lineTo(ru * S * 1.25, 0);
    ctx.stroke();
    ctx.restore();
  };

  const browW = style === 'boss' ? 0.03 : 0.018;
  switch (expr) {
    case 'normal':
      dotEye(eyeL, eyeV);
      dotEye(eyeR, eyeV);
      curve(eyeL - 0.06, 0.37, eyeL, 0.35, eyeL + 0.06, 0.37, browW);
      curve(eyeR - 0.06, 0.37, eyeR, 0.35, eyeR + 0.06, 0.37, browW);
      break;
    case 'blink':
      curve(eyeL - 0.05, eyeV, eyeL, eyeV + 0.03, eyeL + 0.05, eyeV, 0.02);
      curve(eyeR - 0.05, eyeV, eyeR, eyeV + 0.03, eyeR + 0.05, eyeV, 0.02);
      curve(eyeL - 0.06, 0.37, eyeL, 0.35, eyeL + 0.06, 0.37, browW);
      curve(eyeR - 0.06, 0.37, eyeR, 0.35, eyeR + 0.06, 0.37, browW);
      break;
    case 'suspicious':
      dotEye(eyeL, eyeV + 0.01, 0.045, 0.05);
      dotEye(eyeR, eyeV + 0.01, 0.045, 0.05);
      lid(eyeL, eyeV - 0.005, 0.045, 0.06);
      lid(eyeR, eyeV - 0.005, 0.045, -0.06);
      line([[eyeL - 0.07, 0.34], [eyeL + 0.06, 0.38]], browW);
      line([[eyeR - 0.06, 0.4], [eyeR + 0.07, 0.4]], browW);
      break;
    case 'angry':
      dotEye(eyeL, eyeV + 0.01, 0.045, 0.055);
      dotEye(eyeR, eyeV + 0.01, 0.045, 0.055);
      lid(eyeL, eyeV - 0.01, 0.045, 0.35);
      lid(eyeR, eyeV - 0.01, 0.045, -0.35);
      line([[eyeL - 0.07, 0.33], [eyeL + 0.07, 0.41]], browW * 1.5);
      line([[eyeR + 0.07, 0.33], [eyeR - 0.07, 0.41]], browW * 1.5);
      break;
    case 'surprised':
      ellipse(eyeL, eyeV, 0.07, 0.08, '#ffffff');
      ellipse(eyeR, eyeV, 0.07, 0.08, '#ffffff');
      ctx.strokeStyle = ink;
      ctx.lineWidth = 0.014 * S;
      ctx.beginPath();
      ctx.ellipse(X(eyeL), Y(eyeV), 0.07 * S, 0.08 * S, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(X(eyeR), Y(eyeV), 0.07 * S, 0.08 * S, 0, 0, Math.PI * 2);
      ctx.stroke();
      ellipse(eyeL, eyeV, 0.024, 0.028, ink);
      ellipse(eyeR, eyeV, 0.024, 0.028, ink);
      curve(eyeL - 0.07, 0.31, eyeL, 0.26, eyeL + 0.07, 0.31, browW);
      curve(eyeR - 0.07, 0.31, eyeR, 0.26, eyeR + 0.07, 0.31, browW);
      break;
    case 'hurt':
      line([[eyeL - 0.05, eyeV - 0.04], [eyeL + 0.04, eyeV], [eyeL - 0.05, eyeV + 0.04]], 0.022);
      line([[eyeR + 0.05, eyeV - 0.04], [eyeR - 0.04, eyeV], [eyeR + 0.05, eyeV + 0.04]], 0.022);
      ellipse(eyeL + 0.02, eyeV + 0.09, 0.016, 0.026, 'rgba(120,190,255,0.9)');
      ellipse(eyeR - 0.02, eyeV + 0.09, 0.016, 0.026, 'rgba(120,190,255,0.9)');
      line([[eyeL - 0.06, 0.36], [eyeL + 0.06, 0.39]], browW);
      line([[eyeR + 0.06, 0.36], [eyeR - 0.06, 0.39]], browW);
      break;
    case 'focused':
      dotEye(eyeL, eyeV + 0.015, 0.04, 0.045);
      dotEye(eyeR, eyeV + 0.015, 0.04, 0.045);
      lid(eyeL, eyeV + 0.0, 0.04, 0);
      lid(eyeR, eyeV + 0.0, 0.04, 0);
      line([[eyeL - 0.06, 0.4], [eyeL + 0.06, 0.39]], browW);
      line([[eyeR - 0.06, 0.39], [eyeR + 0.06, 0.4]], browW);
      break;
    case 'reading':
      dotEye(eyeL, eyeV + 0.03, 0.04, 0.04);
      dotEye(eyeR, eyeV + 0.03, 0.04, 0.04);
      lid(eyeL, eyeV + 0.01, 0.04, 0);
      lid(eyeR, eyeV + 0.01, 0.04, 0);
      curve(eyeL - 0.06, 0.39, eyeL, 0.38, eyeL + 0.06, 0.39, browW);
      curve(eyeR - 0.06, 0.39, eyeR, 0.38, eyeR + 0.06, 0.39, browW);
      break;
  }

  // Mouth
  const mv = 0.72;
  switch (expr) {
    case 'normal':
    case 'blink':
      curve(0.44, mv - 0.01, 0.5, mv + 0.04, 0.56, mv - 0.01, 0.02);
      break;
    case 'suspicious':
      line([[0.45, mv + 0.01], [0.57, mv - 0.005]], 0.02);
      break;
    case 'angry':
      ctx.fillStyle = '#5a2430';
      ctx.beginPath();
      ctx.moveTo(X(0.41), Y(mv + 0.04));
      ctx.quadraticCurveTo(X(0.5), Y(mv - 0.06), X(0.59), Y(mv + 0.04));
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(X(0.44), Y(mv - 0.005), 0.12 * S, 0.018 * S);
      break;
    case 'surprised':
      ellipse(0.5, mv + 0.01, 0.035, 0.05, '#5a2430');
      break;
    case 'hurt':
      line([[0.42, mv + 0.01], [0.46, mv - 0.015], [0.5, mv + 0.01], [0.54, mv - 0.015], [0.58, mv + 0.01]], 0.018);
      break;
    case 'focused':
      line([[0.46, mv], [0.54, mv]], 0.018);
      break;
    case 'reading':
      ellipse(0.5, mv, 0.018, 0.014, '#5a2430');
      break;
  }

  if (style === 'boss') {
    // Bushy moustache over the mouth.
    ctx.fillStyle = P.hairGrey;
    ctx.beginPath();
    ctx.ellipse(X(0.44), Y(0.655), 0.075 * S, 0.035 * S, 0.25, 0, Math.PI * 2);
    ctx.ellipse(X(0.56), Y(0.655), 0.075 * S, 0.035 * S, -0.25, 0, Math.PI * 2);
    ctx.fill();
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Bubbles and particles
// ---------------------------------------------------------------------------------------------------------------

export type BubbleIcon = 'typing' | 'exclaimEmpty' | 'exclaimFull' | 'question' | 'eyes' | 'anger' | 'dizzy' | 'note';
export const BUBBLE_ICONS: readonly BubbleIcon[] = ['typing', 'exclaimEmpty', 'exclaimFull', 'question', 'eyes', 'anger', 'dizzy', 'note'];

export function bubbleCell(icon: BubbleIcon): [number, number] {
  const i = BUBBLE_ICONS.indexOf(icon);
  return [i % 4, Math.floor(i / 4)];
}

export function bubbleAtlas(): THREE.CanvasTexture {
  const S = 256;
  const [c, ctx] = makeCanvas(S * 4, S * 2);
  BUBBLE_ICONS.forEach((icon, i) => {
    const x0 = (i % 4) * S;
    const y0 = Math.floor(i / 4) * S;
    drawBubble(ctx, x0, y0, S, icon);
  });
  return toTexture(c);
}

function bubbleShape(ctx: CanvasRenderingContext2D, x0: number, y0: number, S: number, fill: string, stroke: string): void {
  const cx = x0 + S / 2;
  ctx.fillStyle = fill;
  ctx.strokeStyle = stroke;
  ctx.lineWidth = S * 0.035;
  ctx.beginPath();
  roundRect(ctx, x0 + S * 0.1, y0 + S * 0.08, S * 0.8, S * 0.66, S * 0.22);
  ctx.moveTo(cx - S * 0.09, y0 + S * 0.72);
  ctx.lineTo(cx, y0 + S * 0.9);
  ctx.lineTo(cx + S * 0.09, y0 + S * 0.72);
  ctx.fill();
  ctx.stroke();
  // Re-fill over the seam where the tail joins.
  ctx.fillStyle = fill;
  ctx.fillRect(cx - S * 0.075, y0 + S * 0.7, S * 0.15, S * 0.06);
}

function drawBubble(ctx: CanvasRenderingContext2D, x0: number, y0: number, S: number, icon: BubbleIcon): void {
  const cx = x0 + S / 2;
  const cy = y0 + S * 0.41;
  const outline = '#3a3340';
  ctx.lineJoin = 'round';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  switch (icon) {
    case 'typing': {
      bubbleShape(ctx, x0, y0, S, '#ffffff', outline);
      ctx.fillStyle = '#8b8496';
      for (let i = -1; i <= 1; i++) {
        ctx.beginPath();
        ctx.arc(cx + i * S * 0.17, cy, S * 0.055, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case 'exclaimEmpty':
    case 'exclaimFull': {
      const full = icon === 'exclaimFull';
      bubbleShape(ctx, x0, y0, S, full ? '#ffd23f' : '#ffffff', outline);
      ctx.fillStyle = full ? '#e2423f' : '#d8d3dc';
      ctx.beginPath();
      roundRect(ctx, cx - S * 0.055, y0 + S * 0.16, S * 0.11, S * 0.3, S * 0.05);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(cx, y0 + S * 0.59, S * 0.06, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'question': {
      bubbleShape(ctx, x0, y0, S, '#ffffff', outline);
      ctx.fillStyle = '#6b5bd6';
      ctx.font = `900 ${S * 0.55}px ${SANS}`;
      ctx.fillText('?', cx, cy + S * 0.02);
      break;
    }
    case 'eyes': {
      bubbleShape(ctx, x0, y0, S, '#ffffff', outline);
      for (const dx of [-0.15, 0.15]) {
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = outline;
        ctx.lineWidth = S * 0.03;
        ctx.beginPath();
        ctx.ellipse(cx + dx * S, cy, S * 0.11, S * 0.15, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = outline;
        ctx.beginPath();
        ctx.arc(cx + dx * S, cy + S * 0.04, S * 0.06, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case 'anger': {
      ctx.fillStyle = '#ff4d4d';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = S * 0.05;
      for (let i = 0; i < 4; i++) {
        ctx.save();
        ctx.translate(cx, y0 + S * 0.45);
        ctx.rotate((i * Math.PI) / 2 + Math.PI / 4);
        ctx.beginPath();
        ctx.moveTo(S * 0.06, -S * 0.06);
        ctx.quadraticCurveTo(S * 0.3, -S * 0.05, S * 0.3, -S * 0.22);
        ctx.quadraticCurveTo(S * 0.19, -S * 0.15, S * 0.06, -S * 0.17);
        ctx.closePath();
        ctx.stroke();
        ctx.fill();
        ctx.restore();
      }
      break;
    }
    case 'dizzy': {
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2;
        star(ctx, cx + Math.cos(a) * S * 0.24, y0 + S * 0.45 + Math.sin(a) * S * 0.12, S * 0.13, '#ffd23f', outline);
      }
      break;
    }
    case 'note': {
      bubbleShape(ctx, x0, y0, S, '#ffffff', outline);
      ctx.fillStyle = '#3aa0ff';
      ctx.font = `900 ${S * 0.42}px ${SANS}`;
      ctx.fillText('♪', cx, cy);
      break;
    }
  }
}

function star(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, fill: string, stroke?: string): void {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 === 0 ? r : r * 0.45;
    const x = cx + Math.cos(a) * rr;
    const y = cy + Math.sin(a) * rr;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = r * 0.18;
    ctx.stroke();
  }
}

/** Cells of `particleAtlas`. */
export const Shape = {
  Soft: 0,
  Star: 1,
  Square: 2,
  Spark: 3,
  Ring: 4,
  Crumb: 5,
  Streak: 6,
  Twinkle: 7,
} as const;

/** 4x2 white sprite shapes for the particle system (tinted per particle). */
export function particleAtlas(): THREE.CanvasTexture {
  const S = 64;
  const [c, ctx] = makeCanvas(S * 4, S * 2);
  const cell = (i: number): [number, number] => [(i % 4) * S, Math.floor(i / 4) * S];
  {
    const [x, y] = cell(Shape.Soft);
    const g = ctx.createRadialGradient(x + S / 2, y + S / 2, 0, x + S / 2, y + S / 2, S / 2);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.5, 'rgba(255,255,255,0.6)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x, y, S, S);
  }
  {
    const [x, y] = cell(Shape.Star);
    star(ctx, x + S / 2, y + S / 2 + 2, S * 0.46, '#ffffff');
  }
  {
    const [x, y] = cell(Shape.Square);
    ctx.fillStyle = '#ffffff';
    roundRect(ctx, x + S * 0.2, y + S * 0.28, S * 0.6, S * 0.44, S * 0.06);
    ctx.fill();
  }
  {
    const [x, y] = cell(Shape.Spark);
    const g = ctx.createRadialGradient(x + S / 2, y + S / 2, 0, x + S / 2, y + S / 2, S / 2);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(x, y + S / 2);
    ctx.lineTo(x + S / 2, y + S * 0.4);
    ctx.lineTo(x + S, y + S / 2);
    ctx.lineTo(x + S / 2, y + S * 0.6);
    ctx.closePath();
    ctx.fill();
  }
  {
    const [x, y] = cell(Shape.Ring);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = S * 0.1;
    ctx.beginPath();
    ctx.arc(x + S / 2, y + S / 2, S * 0.38, 0, Math.PI * 2);
    ctx.stroke();
  }
  {
    const [x, y] = cell(Shape.Crumb);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(x + S * 0.25, y + S * 0.3);
    ctx.lineTo(x + S * 0.7, y + S * 0.22);
    ctx.lineTo(x + S * 0.8, y + S * 0.62);
    ctx.lineTo(x + S * 0.45, y + S * 0.8);
    ctx.lineTo(x + S * 0.2, y + S * 0.6);
    ctx.closePath();
    ctx.fill();
  }
  {
    const [x, y] = cell(Shape.Streak);
    const g = ctx.createLinearGradient(x, 0, x + S, 0);
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(0.3, 'rgba(255,255,255,0.9)');
    g.addColorStop(0.75, 'rgba(255,255,255,0.9)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    roundRect(ctx, x + 1, y + S / 2 - 2.5, S - 2, 5, 2.5);
    ctx.fill();
  }
  {
    const [x, y] = cell(Shape.Twinkle);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    const cx = x + S / 2;
    const cy = y + S / 2;
    ctx.moveTo(cx, y + 2);
    ctx.quadraticCurveTo(cx, cy, x + S - 2, cy);
    ctx.quadraticCurveTo(cx, cy, cx, y + S - 2);
    ctx.quadraticCurveTo(cx, cy, x + 2, cy);
    ctx.quadraticCurveTo(cx, cy, cx, y + 2);
    ctx.fill();
  }
  return toTexture(c, { srgb: false });
}

// ---------------------------------------------------------------------------------------------------------------
// Decals: posters, signs, labels (one atlas, one material)
// ---------------------------------------------------------------------------------------------------------------

type DecalDraw = (ctx: CanvasRenderingContext2D, w: number, h: number) => void;

const DECAL_LAYOUT = {
  fendou: [0, 0, 192, 448],
  kpi: [192, 0, 288, 384],
  banner: [480, 0, 544, 112],
  doorSign: [480, 112, 288, 72],
  nameplate: [768, 112, 256, 72],
  calendar: [480, 184, 160, 200],
  certificate: [640, 184, 224, 168],
  photo: [864, 184, 160, 128],
  stickyY: [864, 312, 80, 80],
  stickyP: [944, 312, 80, 80],
  stickyB: [864, 392, 80, 80],
  stickyG: [944, 392, 80, 80],
  chipsFront: [0, 448, 256, 320],
  chipsBack: [256, 448, 128, 320],
  duck: [384, 448, 256, 320],
  exit: [640, 472, 256, 96],
  whiteboard: [640, 568, 384, 240],
  clockFace: [0, 768, 256, 256],
  mugBoss: [256, 768, 160, 96],
  mugJw: [256, 864, 160, 96],
  badge: [416, 768, 64, 96],
  okr: [480, 808, 288, 216],
  plaque: [768, 808, 256, 120],
} as const;

export type DecalKey = keyof typeof DECAL_LAYOUT;

export interface DecalAtlas {
  texture: THREE.CanvasTexture;
  rect(key: DecalKey): UvRect;
}

export function decalAtlas(): DecalAtlas {
  const W = 1024;
  const H = 1024;
  const [c, ctx] = makeCanvas(W, H);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, H);
  const draws: Record<DecalKey, DecalDraw> = {
    fendou: drawFendou,
    kpi: drawKpi,
    banner: drawBanner,
    doorSign: (g, w, h) => plate(g, w, h, '总经理室', 'rgba(255,255,255,0.92)', '#3d4b5c', 0.5),
    nameplate: (g, w, h) => plate(g, w, h, '王总', '#e3b54c', '#5a3a1e', 0.62),
    calendar: drawCalendar,
    certificate: drawCertificate,
    photo: drawPhoto,
    stickyY: (g, w, h) => sticky(g, w, h, P.stickyYellow, 'DDL!!'),
    stickyP: (g, w, h) => sticky(g, w, h, P.stickyPink, '加班'),
    stickyB: (g, w, h) => sticky(g, w, h, P.stickyBlue, '周报'),
    stickyG: (g, w, h) => sticky(g, w, h, '#b9ec9a', '摸鱼'),
    chipsFront: drawChipsFront,
    chipsBack: (g, w, h) => {
      g.fillStyle = P.chipsBagDark;
      g.fillRect(0, 0, w, h);
      g.fillStyle = 'rgba(255,255,255,0.8)';
      for (let i = 0; i < 6; i++) g.fillRect(w * 0.2, h * (0.3 + i * 0.07), w * 0.6, 4);
    },
    duck: drawDuckPoster,
    exit: drawExit,
    whiteboard: drawWhiteboard,
    clockFace: drawClockFace,
    mugBoss: (g, w, h) => mugLabel(g, w, h, '老板', P.mugWhite, '#d94b4b'),
    mugJw: (g, w, h) => mugLabel(g, w, h, '再卷', P.mugYellow, '#5a3a1e'),
    badge: (g, w, h) => {
      g.fillStyle = '#ffffff';
      g.fillRect(0, 0, w, h);
      g.fillStyle = '#5b8de0';
      g.fillRect(0, 0, w, h * 0.25);
      g.fillStyle = '#f3c9a8';
      g.beginPath();
      g.arc(w / 2, h * 0.52, w * 0.2, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#555';
      g.fillRect(w * 0.2, h * 0.78, w * 0.6, h * 0.06);
    },
    okr: drawOkr,
    plaque: (g, w, h) => {
      g.fillStyle = '#7a4a2c';
      g.fillRect(0, 0, w, h);
      g.fillStyle = '#e8bd55';
      g.fillRect(w * 0.06, h * 0.12, w * 0.88, h * 0.76);
      g.fillStyle = '#5a3a1e';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.font = `700 ${h * 0.34}px ${SANS}`;
      g.fillText('优秀企业家', w / 2, h * 0.5);
    },
  };
  for (const key of Object.keys(DECAL_LAYOUT) as DecalKey[]) {
    const [x, y, w, h] = DECAL_LAYOUT[key];
    ctx.save();
    ctx.translate(x, y);
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    ctx.clip();
    draws[key](ctx, w, h);
    ctx.restore();
  }
  const texture = toTexture(c);
  return {
    texture,
    rect(key) {
      const [x, y, w, h] = DECAL_LAYOUT[key];
      // Half-texel inset avoids bleeding from neighbours.
      return [(x + 1) / W, 1 - (y + h - 1) / H, (w - 2) / W, (h - 2) / H];
    },
  };
}

function plate(g: CanvasRenderingContext2D, w: number, h: number, text: string, bg: string, fg: string, size: number): void {
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  g.strokeStyle = fg;
  g.lineWidth = 3;
  g.strokeRect(4, 4, w - 8, h - 8);
  g.fillStyle = fg;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `700 ${h * size}px ${SANS}`;
  g.fillText(text, w / 2, h * 0.53);
}

function sticky(g: CanvasRenderingContext2D, w: number, h: number, color: string, text: string): void {
  g.fillStyle = color;
  g.fillRect(0, 0, w, h);
  g.fillStyle = 'rgba(0,0,0,0.08)';
  g.fillRect(0, 0, w, h * 0.16);
  g.fillStyle = '#3b3550';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `700 ${h * 0.3}px ${SANS}`;
  g.fillText(text, w / 2, h * 0.56);
}

function mugLabel(g: CanvasRenderingContext2D, w: number, h: number, text: string, bg: string, fg: string): void {
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  g.fillStyle = fg;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `900 ${h * 0.5}px ${SANS}`;
  g.fillText(text, w / 2, h * 0.55);
}

function drawFendou(g: CanvasRenderingContext2D, w: number, h: number): void {
  g.fillStyle = '#8a2a22';
  g.fillRect(0, 0, w, h);
  g.fillStyle = '#d23b31';
  g.fillRect(w * 0.08, h * 0.05, w * 0.84, h * 0.9);
  g.strokeStyle = '#f0c75e';
  g.lineWidth = 4;
  g.strokeRect(w * 0.12, h * 0.07, w * 0.76, h * 0.86);
  g.fillStyle = '#1d1414';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `900 ${w * 0.62}px ${BRUSH}`;
  g.fillText('奋', w / 2, h * 0.32);
  g.fillText('斗', w / 2, h * 0.68);
  g.fillStyle = '#c0392b';
  g.fillRect(w * 0.62, h * 0.84, w * 0.14, w * 0.14);
}

function drawKpi(g: CanvasRenderingContext2D, w: number, h: number): void {
  g.fillStyle = '#fdf7ea';
  g.fillRect(0, 0, w, h);
  g.fillStyle = '#2f3f66';
  g.fillRect(0, 0, w, h * 0.22);
  g.fillStyle = '#ffd23f';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `900 ${h * 0.15}px ${SANS}`;
  g.fillText('KPI', w / 2, h * 0.115);
  const bars = [0.2, 0.32, 0.28, 0.5, 0.72];
  const colors = ['#7fc8a9', '#7fc8a9', '#f2a65a', '#f2a65a', '#e2423f'];
  bars.forEach((b, i) => {
    g.fillStyle = colors[i];
    const bw = w * 0.12;
    const x = w * 0.13 + i * w * 0.155;
    g.fillRect(x, h * 0.88 - b * h * 0.6, bw, b * h * 0.6);
  });
  g.strokeStyle = '#e2423f';
  g.lineWidth = 6;
  g.beginPath();
  g.moveTo(w * 0.12, h * 0.75);
  g.lineTo(w * 0.45, h * 0.62);
  g.lineTo(w * 0.6, h * 0.66);
  g.lineTo(w * 0.86, h * 0.3);
  g.stroke();
  g.fillStyle = '#e2423f';
  g.beginPath();
  g.moveTo(w * 0.9, h * 0.25);
  g.lineTo(w * 0.8, h * 0.29);
  g.lineTo(w * 0.88, h * 0.36);
  g.fill();
  g.fillStyle = '#2f3f66';
  g.font = `700 ${h * 0.065}px ${SANS}`;
  g.fillText('本季度目标 +200%', w / 2, h * 0.95);
}

function drawBanner(g: CanvasRenderingContext2D, w: number, h: number): void {
  g.fillStyle = '#d8342c';
  g.fillRect(0, 0, w, h);
  g.fillStyle = '#b5261f';
  g.fillRect(0, h * 0.84, w, h * 0.16);
  g.fillStyle = '#ffe07a';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `900 ${h * 0.5}px ${SANS}`;
  g.fillText('Q4 冲刺 · 全力以赴', w / 2, h * 0.47);
}

function drawCalendar(g: CanvasRenderingContext2D, w: number, h: number): void {
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, w, h);
  g.fillStyle = '#e2423f';
  g.fillRect(0, 0, w, h * 0.22);
  g.fillStyle = '#ffffff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `700 ${h * 0.12}px ${SANS}`;
  g.fillText('12月', w / 2, h * 0.11);
  g.fillStyle = '#d5d5d5';
  for (let r = 0; r < 5; r++) {
    for (let col = 0; col < 7; col++) {
      g.fillRect(w * 0.06 + col * w * 0.13, h * 0.28 + r * h * 0.14, w * 0.1, h * 0.1);
    }
  }
  g.strokeStyle = '#e2423f';
  g.lineWidth = 4;
  g.beginPath();
  g.arc(w * 0.11 + 2 * w * 0.13, h * 0.33 + 2 * h * 0.14, w * 0.09, 0, Math.PI * 2);
  g.stroke();
}

function drawCertificate(g: CanvasRenderingContext2D, w: number, h: number): void {
  g.fillStyle = '#c8973f';
  g.fillRect(0, 0, w, h);
  g.fillStyle = '#fff9e8';
  g.fillRect(w * 0.06, h * 0.08, w * 0.88, h * 0.84);
  g.fillStyle = '#b5261f';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `900 ${h * 0.2}px ${SANS}`;
  g.fillText('年度卷王', w / 2, h * 0.38);
  g.fillStyle = '#6b5a3a';
  g.font = `500 ${h * 0.1}px ${SANS}`;
  g.fillText('加班时长第一名', w / 2, h * 0.62);
  g.fillStyle = '#e2423f';
  g.beginPath();
  g.arc(w * 0.78, h * 0.76, h * 0.09, 0, Math.PI * 2);
  g.fill();
}

function drawPhoto(g: CanvasRenderingContext2D, w: number, h: number): void {
  g.fillStyle = '#3d4450';
  g.fillRect(0, 0, w, h);
  const sky = g.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, '#9fd6f2');
  sky.addColorStop(1, '#fbe3b8');
  g.fillStyle = sky;
  g.fillRect(w * 0.08, h * 0.1, w * 0.84, h * 0.8);
  g.fillStyle = '#f2a65a';
  g.beginPath();
  g.ellipse(w * 0.5, h * 0.66, w * 0.24, h * 0.2, 0, 0, Math.PI * 2);
  g.fill();
  g.beginPath();
  g.arc(w * 0.5, h * 0.42, h * 0.17, 0, Math.PI * 2);
  g.fill();
  g.beginPath();
  g.moveTo(w * 0.38, h * 0.36);
  g.lineTo(w * 0.4, h * 0.2);
  g.lineTo(w * 0.47, h * 0.3);
  g.moveTo(w * 0.62, h * 0.36);
  g.lineTo(w * 0.6, h * 0.2);
  g.lineTo(w * 0.53, h * 0.3);
  g.fill();
  g.fillStyle = '#2b2230';
  g.fillRect(w * 0.44, h * 0.41, 5, 5);
  g.fillRect(w * 0.55, h * 0.41, 5, 5);
}

function drawChipsFront(g: CanvasRenderingContext2D, w: number, h: number): void {
  const grad = g.createLinearGradient(0, 0, w, 0);
  grad.addColorStop(0, P.chipsBagDark);
  grad.addColorStop(0.5, P.chipsBag);
  grad.addColorStop(1, P.chipsBagDark);
  g.fillStyle = grad;
  g.fillRect(0, 0, w, h);
  g.fillStyle = 'rgba(255,255,255,0.18)';
  g.fillRect(w * 0.12, 0, w * 0.1, h);
  g.fillStyle = '#ffd23f';
  g.beginPath();
  g.ellipse(w / 2, h * 0.36, w * 0.4, h * 0.17, -0.12, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#c93a2e';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `900 ${h * 0.16}px ${SANS}`;
  g.fillText('薯片', w / 2, h * 0.36);
  // Pile of chips.
  for (let i = 0; i < 5; i++) {
    g.fillStyle = i % 2 ? '#f6c453' : '#f0b33c';
    g.beginPath();
    g.ellipse(w * (0.3 + i * 0.1), h * (0.7 - (i % 2) * 0.05), w * 0.13, h * 0.06, (i - 2) * 0.4, 0, Math.PI * 2);
    g.fill();
  }
  g.fillStyle = '#ffffff';
  g.font = `700 ${h * 0.065}px ${SANS}`;
  g.fillText('超脆 · 原味', w / 2, h * 0.88);
}

function drawDuckPoster(g: CanvasRenderingContext2D, w: number, h: number): void {
  g.fillStyle = '#bfe6f5';
  g.fillRect(0, 0, w, h);
  g.fillStyle = '#ffd23f';
  g.beginPath();
  g.ellipse(w * 0.5, h * 0.55, w * 0.27, h * 0.16, 0, 0, Math.PI * 2);
  g.fill();
  g.beginPath();
  g.arc(w * 0.6, h * 0.36, w * 0.15, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#f08a2c';
  g.beginPath();
  g.ellipse(w * 0.76, h * 0.38, w * 0.08, h * 0.03, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#2b2230';
  g.beginPath();
  g.arc(w * 0.63, h * 0.33, w * 0.025, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#2f3f66';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `900 ${h * 0.085}px ${SANS}`;
  g.fillText('今天也要', w / 2, h * 0.78);
  g.fillText('加油鸭！', w / 2, h * 0.88);
}

function drawExit(g: CanvasRenderingContext2D, w: number, h: number): void {
  g.fillStyle = '#1f9d55';
  g.fillRect(0, 0, w, h);
  g.fillStyle = '#ffffff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `900 ${h * 0.42}px ${SANS}`;
  g.fillText('安全出口', w * 0.58, h * 0.52);
  g.fillRect(w * 0.08, h * 0.25, h * 0.12, h * 0.5);
  g.beginPath();
  g.arc(w * 0.1, h * 0.2, h * 0.08, 0, Math.PI * 2);
  g.fill();
}

function drawWhiteboard(g: CanvasRenderingContext2D, w: number, h: number): void {
  g.fillStyle = '#fbfcfd';
  g.fillRect(0, 0, w, h);
  g.strokeStyle = '#3a7bd5';
  g.lineWidth = 4;
  g.beginPath();
  g.moveTo(w * 0.1, h * 0.8);
  g.lineTo(w * 0.3, h * 0.55);
  g.lineTo(w * 0.45, h * 0.62);
  g.lineTo(w * 0.7, h * 0.25);
  g.stroke();
  g.fillStyle = '#e2423f';
  g.font = `700 ${h * 0.14}px ${SANS}`;
  g.textBaseline = 'middle';
  g.fillText('OKR!!', w * 0.62, h * 0.72);
  g.fillStyle = '#2b2230';
  g.font = `500 ${h * 0.09}px ${SANS}`;
  g.fillText('1. 降本增效', w * 0.08, h * 0.15);
  g.fillText('2. 拥抱变化', w * 0.08, h * 0.28);
}

function drawOkr(g: CanvasRenderingContext2D, w: number, h: number): void {
  g.fillStyle = '#fffaf0';
  g.fillRect(0, 0, w, h);
  g.fillStyle = '#4aa3c7';
  g.fillRect(0, 0, w, h * 0.2);
  g.fillStyle = '#ffffff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `900 ${h * 0.13}px ${SANS}`;
  g.fillText('996 福报', w / 2, h * 0.1);
  g.fillStyle = '#ffd23f';
  g.beginPath();
  g.arc(w * 0.5, h * 0.58, h * 0.25, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#2b2230';
  g.beginPath();
  g.arc(w * 0.43, h * 0.53, h * 0.03, 0, Math.PI * 2);
  g.arc(w * 0.57, h * 0.53, h * 0.03, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = '#2b2230';
  g.lineWidth = 4;
  g.beginPath();
  g.arc(w * 0.5, h * 0.62, h * 0.1, 0.2, Math.PI - 0.2);
  g.stroke();
}

function drawClockFace(g: CanvasRenderingContext2D, w: number, h: number): void {
  g.fillStyle = P.clockFace;
  g.fillRect(0, 0, w, h);
  g.fillStyle = '#2a2f38';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `700 ${h * 0.12}px ${SANS}`;
  for (let i = 1; i <= 12; i++) {
    const a = (i / 12) * Math.PI * 2 - Math.PI / 2;
    g.fillText(String(i), w / 2 + Math.cos(a) * w * 0.36, h / 2 + Math.sin(a) * h * 0.36);
  }
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * Math.PI * 2;
    const r0 = i % 5 === 0 ? 0.44 : 0.46;
    g.strokeStyle = '#8a8f98';
    g.lineWidth = i % 5 === 0 ? 3 : 1.5;
    g.beginPath();
    g.moveTo(w / 2 + Math.cos(a) * w * r0, h / 2 + Math.sin(a) * h * r0);
    g.lineTo(w / 2 + Math.cos(a) * w * 0.48, h / 2 + Math.sin(a) * h * 0.48);
    g.stroke();
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Screens
// ---------------------------------------------------------------------------------------------------------------

/** Spreadsheet for the player's monitor. */
export function spreadsheetTexture(): THREE.CanvasTexture {
  const W = 512;
  const H = 320;
  const [c, ctx] = makeCanvas(W, H);
  const rng = mulberry32(7);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#1f7a45';
  ctx.fillRect(0, 0, W, 28);
  ctx.fillStyle = '#e8f1ea';
  ctx.fillRect(0, 28, W, 22);
  ctx.strokeStyle = '#d5dbe0';
  ctx.lineWidth = 1;
  for (let x = 0; x < W; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x + 0.5, 50);
    ctx.lineTo(x + 0.5, H);
    ctx.stroke();
  }
  for (let y = 50; y < H; y += 18) {
    ctx.beginPath();
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(W, y + 0.5);
    ctx.stroke();
  }
  for (let r = 0; r < 14; r++) {
    for (let col = 0; col < 8; col++) {
      if (rng() < 0.25) continue;
      ctx.fillStyle = rng() < 0.12 ? '#ffe08a' : rng() < 0.1 ? '#ffb3b3' : 'transparent';
      ctx.fillRect(col * 64 + 1, 51 + r * 18, 63, 17);
      ctx.fillStyle = '#5a6470';
      ctx.fillRect(col * 64 + 8, 57 + r * 18, 16 + rng() * 36, 5);
    }
  }
  ctx.fillStyle = '#4aa3c7';
  [40, 70, 55, 95, 120].forEach((b, i) => ctx.fillRect(330 + i * 30, 300 - b, 20, b));
  return toTexture(c);
}

/** Dark code editor, tall so it can scroll (vertical repeat). */
export function codeTexture(): THREE.CanvasTexture {
  const W = 256;
  const H = 512;
  const [c, ctx] = makeCanvas(W, H);
  const rng = mulberry32(19);
  ctx.fillStyle = '#1f2433';
  ctx.fillRect(0, 0, W, H);
  const colors = ['#c792ea', '#82aaff', '#c3e88d', '#ffcb6b', '#f78c6c', '#89ddff', '#eeffff'];
  for (let y = 6; y < H; y += 12) {
    let x = 10 + Math.floor(rng() * 4) * 12;
    const n = 1 + Math.floor(rng() * 4);
    for (let i = 0; i < n && x < W - 20; i++) {
      const len = 14 + rng() * 60;
      ctx.fillStyle = colors[Math.floor(rng() * colors.length)];
      ctx.fillRect(x, y, Math.min(len, W - 10 - x), 5);
      x += len + 8;
    }
  }
  return toTexture(c, { repeat: true });
}

// ---------------------------------------------------------------------------------------------------------------
// City
// ---------------------------------------------------------------------------------------------------------------

/** Window grid for skyline buildings: color map plus an emissive map of lit windows for the evening. */
export function buildingTextures(): { map: THREE.CanvasTexture; emissive: THREE.CanvasTexture } {
  const S = 128;
  const [c, ctx] = makeCanvas(S, S);
  const [e, ectx] = makeCanvas(S, S);
  const rng = mulberry32(31);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, S, S);
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, S, S);
  const n = 4;
  const cell = S / n;
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const px = x * cell + cell * 0.2;
      const py = y * cell + cell * 0.18;
      ctx.fillStyle = rng() < 0.3 ? '#9fb6c8' : '#b9cddb';
      ctx.fillRect(px, py, cell * 0.6, cell * 0.62);
      if (rng() < 0.55) {
        ectx.fillStyle = rng() < 0.7 ? '#ffd88a' : '#fff2c8';
        ectx.fillRect(px, py, cell * 0.6, cell * 0.62);
      }
    }
  }
  // Corner texel stays plain wall: roofs map their UVs there.
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 4, 4);
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, 4, 4);
  return { map: toTexture(c, { repeat: true }), emissive: toTexture(e, { repeat: true }) };
}

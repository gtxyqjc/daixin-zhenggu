import type { TargetKind, ThrowRejectReason, Vec3 } from '../game/types';

/** Pure formatting / layout helpers used by the HUD (no DOM access, unit tested). */

export function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export function smoothstep(edge0: number, edge1: number, v: number): number {
  const t = clamp01((v - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/** Workday clock text, e.g. 570.4 -> "09:30". */
export function formatClock(minutes: number): string {
  const m = Math.max(0, Math.floor(minutes));
  return `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

/** Analog clock hand angles in degrees, clockwise from 12 o'clock. */
export function clockHandAngles(minutes: number): { hour: number; minute: number } {
  const m = ((minutes % 720) + 720) % 720;
  return { hour: (m / 720) * 360, minute: ((m % 60) / 60) * 360 };
}

export type DayPart = 'morning' | 'lunch' | 'afternoon' | 'late';

export function dayPart(clockMin: number, lunch: boolean, endMin: number): DayPart {
  if (lunch) return 'lunch';
  if (clockMin >= endMin - 60) return 'late';
  return clockMin < 12 * 60 ? 'morning' : 'afternoon';
}

export const DAY_PART_LABEL: Record<DayPart, string> = {
  morning: '上午',
  lunch: '午休',
  afternoon: '下午',
  late: '快下班',
};

export interface WindGauge {
  /** Horizontal air speed, m/s. */
  speed: number;
  /** 0 calm, 1 light, 2 moderate, 3 strong. */
  level: 0 | 1 | 2 | 3;
  /**
   * Top-down dial angle relative to the player's facing, radians clockwise: 0 = blowing straight away from the
   * player (arrow up), +π/2 = blowing to the player's right, ±π = blowing toward the player.
   */
  angle: number;
  /** Component toward the player's right, m/s. */
  lateral: number;
  /** Component toward the player, m/s. */
  toward: number;
}

export const WIND_LABEL = ['无风', '微风', '有风', '大风'] as const;

export function windGauge(wind: Vec3, playerYaw: number): WindGauge {
  const fx = -Math.sin(playerYaw);
  const fz = -Math.cos(playerYaw);
  const rx = Math.cos(playerYaw);
  const rz = -Math.sin(playerYaw);
  const away = wind.x * fx + wind.z * fz;
  const lateral = wind.x * rx + wind.z * rz;
  const speed = Math.hypot(away, lateral);
  const level = speed < 0.25 ? 0 : speed < 1 ? 1 : speed < 2 ? 2 : 3;
  return { speed, level, angle: Math.atan2(lateral, away), lateral, toward: -away };
}

/**
 * Time scale during a slow-motion burst: `minScale` for the first 60% of `duration` (real seconds), then a
 * smooth ease back to 1.
 */
export function slowMoScale(elapsed: number, duration: number, minScale: number): number {
  if (duration <= 0 || elapsed < 0 || elapsed >= duration) return 1;
  const hold = duration * 0.6;
  if (elapsed <= hold) return minScale;
  return minScale + (1 - minScale) * smoothstep(hold, duration, elapsed);
}

/**
 * Where to draw an off-screen indicator: the point on the viewport border (inset by `margin`) along the ray from
 * the screen center toward (x, y). `angle` is the screen-space direction (radians, 0 = right, +y down).
 */
export function edgePoint(
  x: number,
  y: number,
  width: number,
  height: number,
  margin: number,
): { x: number; y: number; angle: number } {
  const cx = width / 2;
  const cy = height / 2;
  let dx = x - cx;
  const dy = y - cy;
  if (dx === 0 && dy === 0) dx = 1;
  const hw = Math.max(1, cx - margin);
  const hh = Math.max(1, cy - margin);
  const s = Math.min(dx === 0 ? Infinity : hw / Math.abs(dx), dy === 0 ? Infinity : hh / Math.abs(dy));
  return { x: cx + dx * s, y: cy + dy * s, angle: Math.atan2(dy, dx) };
}

/** Short feedback line for a rejected throw; null when the rejection should stay silent. */
export function rejectMessage(reason: ThrowRejectReason, item: 'paper' | 'sugar' | 'plane' = 'paper'): string | null {
  switch (reason) {
    case 'cooldown':
      return item === 'sugar' ? '方糖还没拿好' : '纸团还没揉好';
    case 'holding':
      return '手上正忙着呢';
    case 'noAmmo':
      return item === 'sugar' ? '没有方糖了' : '没有纸了';
    case 'weakSwipe':
      return '再用力甩一点';
    default:
      return null;
  }
}

export type PopTone = 'gold' | 'mint' | 'amber' | 'coral' | 'red' | 'sky';

export interface PopText {
  text: string;
  sub?: string;
  tone: PopTone;
}

/** Popup for a bin score: clean swish, rim-in, or banked in off something else. */
export function scorePopup(rimTouches: number, bankedFirst: boolean, distance: number): PopText {
  const sub = distance >= 6 ? `超远 ${distance.toFixed(1)} 米` : `${distance.toFixed(1)} 米`;
  if (rimTouches > 0) return { text: '擦框进！', sub, tone: 'amber' };
  if (bankedFirst) return { text: '进了！', sub, tone: 'mint' };
  return { text: '空心！', sub, tone: 'gold' };
}

export function hitPopup(kind: TargetKind | undefined, label: string | undefined): PopText {
  if (kind === 'cup') return { text: '叮！', sub: label, tone: 'sky' };
  return { text: '砸中！', sub: label, tone: 'coral' };
}

/** Popup when sugar drops into a mug. */
export function cupScorePopup(rimTouches: number): PopText {
  if (rimTouches > 0) return { text: '擦杯进！', sub: '咖啡溅了一圈', tone: 'amber' };
  return { text: '噗通！', sub: '方糖进咖啡了', tone: 'gold' };
}

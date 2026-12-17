import { describe, expect, it } from 'vitest';
import {
  clockHandAngles,
  dayPart,
  edgePoint,
  formatClock,
  rejectMessage,
  scorePopup,
  slowMoScale,
  windGauge,
} from '../src/ui/format';

describe('clock', () => {
  it('formats workday minutes', () => {
    expect(formatClock(540)).toBe('09:00');
    expect(formatClock(630.9)).toBe('10:30');
    expect(formatClock(1079.99)).toBe('17:59');
    expect(formatClock(-5)).toBe('00:00');
  });

  it('computes analog hand angles', () => {
    expect(clockHandAngles(540)).toEqual({ hour: 270, minute: 0 });
    expect(clockHandAngles(12 * 60 + 15)).toEqual({ hour: 7.5, minute: 90 });
  });

  it('names the part of the day', () => {
    expect(dayPart(600, false, 1080)).toBe('morning');
    expect(dayPart(730, true, 1080)).toBe('lunch');
    expect(dayPart(900, false, 1080)).toBe('afternoon');
    expect(dayPart(1030, false, 1080)).toBe('late');
  });
});

describe('windGauge', () => {
  it('maps world wind to a dial relative to the player facing -Z', () => {
    const right = windGauge({ x: 2, y: 0, z: 0 }, 0);
    expect(right.angle).toBeCloseTo(Math.PI / 2);
    expect(right.lateral).toBeCloseTo(2);
    expect(right.level).toBe(3);
    const toward = windGauge({ x: 0, y: 0.4, z: 1.5 }, 0);
    expect(Math.abs(toward.angle)).toBeCloseTo(Math.PI);
    expect(toward.toward).toBeCloseTo(1.5);
    expect(toward.level).toBe(2);
    expect(windGauge({ x: 0.1, y: 0, z: 0 }, 0).level).toBe(0);
  });

  it('rotates with the player yaw', () => {
    // Facing -X (yaw π/2): wind blowing toward -X is straight away from the player.
    const g = windGauge({ x: -1, y: 0, z: 0 }, Math.PI / 2);
    expect(g.angle).toBeCloseTo(0);
    expect(g.toward).toBeCloseTo(-1);
  });
});

describe('slowMoScale', () => {
  it('holds the minimum then eases back to real time', () => {
    expect(slowMoScale(0, 0.6, 0.3)).toBe(0.3);
    expect(slowMoScale(0.3, 0.6, 0.3)).toBe(0.3);
    const mid = slowMoScale(0.5, 0.6, 0.3);
    expect(mid).toBeGreaterThan(0.3);
    expect(mid).toBeLessThan(1);
    expect(slowMoScale(0.6, 0.6, 0.3)).toBe(1);
    expect(slowMoScale(0.1, 0, 0.3)).toBe(1);
  });
});

describe('edgePoint', () => {
  it('clamps an off-screen point to the inset border along the ray from the center', () => {
    const right = edgePoint(1000, 400, 400, 800, 20);
    expect(right.x).toBeCloseTo(380);
    expect(right.y).toBeCloseTo(400);
    expect(right.angle).toBeCloseTo(0);
    const above = edgePoint(200, -500, 400, 800, 20);
    expect(above.y).toBeCloseTo(20);
    expect(above.x).toBeCloseTo(200);
    const corner = edgePoint(-400, -800, 400, 800, 0);
    expect(corner.x).toBeGreaterThanOrEqual(0);
    expect(corner.y).toBeGreaterThanOrEqual(0);
  });
});

describe('popup text', () => {
  it('distinguishes swish, rim and bank shots', () => {
    expect(scorePopup(0, false, 3.4).text).toBe('空心！');
    expect(scorePopup(2, false, 3.4).text).toBe('擦框进！');
    expect(scorePopup(0, true, 3.4).text).toBe('进了！');
    expect(scorePopup(0, false, 8.2).sub).toContain('超远');
  });

  it('stays silent for throws attempted outside play', () => {
    expect(rejectMessage('notPlaying')).toBeNull();
    expect(rejectMessage('cooldown')).toBeTruthy();
  });
});

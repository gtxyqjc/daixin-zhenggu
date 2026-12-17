import type { Stroke } from './input';

/**
 * Finger feedback on a 2D canvas above the WebGL stage: a short comet trail while aiming, a press ripple, and a
 * bright streak with sparks along the stroke when a throw is accepted. Idle frames cost nothing.
 */
export interface TouchTrail {
  press(x: number, y: number, kind: 'aim' | 'hold'): void;
  drag(x: number, y: number): void;
  /** `stroke` + `power` for an accepted throw; omit to just let the trail fade. */
  release(stroke?: Stroke, power?: number): void;
  resize(): void;
  update(dt: number): void;
}

interface Point {
  x: number;
  y: number;
  age: number;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  life: number;
  size: number;
}

interface Streak {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  age: number;
  power: number;
}

interface Ripple {
  x: number;
  y: number;
  age: number;
  hold: boolean;
}

const TRAIL_LIFE = 0.2;
const STREAK_LIFE = 0.34;
const RIPPLE_LIFE = 0.38;

export function createTouchTrail(canvas: HTMLCanvasElement): TouchTrail {
  const g = canvas.getContext('2d');
  let dpr = 1;
  let width = 0;
  let height = 0;
  let aiming = false;
  let dirty = false;
  const points: Point[] = [];
  const sparks: Particle[] = [];
  const streaks: Streak[] = [];
  const ripples: Ripple[] = [];

  function resize(): void {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    dirty = true;
  }

  function drawTrail(ctx: CanvasRenderingContext2D): void {
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1];
      const b = points[i];
      const life = 1 - b.age / TRAIL_LIFE;
      if (life <= 0) continue;
      const t = i / points.length;
      ctx.lineWidth = 3 + 11 * t * life;
      ctx.strokeStyle = `rgba(255, 196, 120, ${0.28 * life})`;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      ctx.lineWidth = 1.5 + 5 * t * life;
      ctx.strokeStyle = `rgba(255, 252, 240, ${0.85 * life})`;
      ctx.stroke();
    }
  }

  function drawStreak(ctx: CanvasRenderingContext2D, s: Streak): void {
    const life = 1 - s.age / STREAK_LIFE;
    const dx = s.x1 - s.x0;
    const dy = s.y1 - s.y0;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    // The streak keeps flying past the release point as it fades.
    const push = (1 - life) * 90 * (0.6 + s.power);
    const tipX = s.x1 + ux * (40 + push);
    const tipY = s.y1 + uy * (40 + push);
    const tailX = s.x0 + ux * push * 1.6;
    const tailY = s.y0 + uy * push * 1.6;
    const w = (6 + 10 * s.power) * life;
    const grad = ctx.createLinearGradient(tailX, tailY, tipX, tipY);
    grad.addColorStop(0, 'rgba(255, 220, 150, 0)');
    grad.addColorStop(0.7, `rgba(255, 236, 190, ${0.55 * life})`);
    grad.addColorStop(1, `rgba(255, 255, 250, ${0.95 * life})`);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(tailX, tailY);
    ctx.lineTo(tipX - uy * w * 0.5 - ux * w, tipY + ux * w * 0.5 - uy * w);
    ctx.quadraticCurveTo(tipX + ux * w * 0.6, tipY + uy * w * 0.6, tipX + uy * w * 0.5 - ux * w, tipY - ux * w * 0.5 - uy * w);
    ctx.closePath();
    ctx.fill();
  }

  function draw(): void {
    if (!g) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, width, height);
    g.lineCap = 'round';
    g.lineJoin = 'round';
    for (const r of ripples) {
      const t = r.age / RIPPLE_LIFE;
      g.lineWidth = 3 * (1 - t) + 0.5;
      g.strokeStyle = r.hold ? `rgba(255, 190, 80, ${0.9 * (1 - t)})` : `rgba(255, 250, 235, ${0.7 * (1 - t)})`;
      g.beginPath();
      g.arc(r.x, r.y, 10 + 30 * Math.sqrt(t), 0, Math.PI * 2);
      g.stroke();
    }
    drawTrail(g);
    for (const s of streaks) drawStreak(g, s);
    for (const p of sparks) {
      const life = 1 - p.age / p.life;
      g.fillStyle = `rgba(255, 240, 200, ${life})`;
      g.beginPath();
      g.arc(p.x, p.y, p.size * life + 0.5, 0, Math.PI * 2);
      g.fill();
    }
  }

  const age = <T extends { age: number }>(list: T[], dt: number, life: (item: T) => number): void => {
    for (let i = list.length - 1; i >= 0; i--) {
      list[i].age += dt;
      if (list[i].age >= life(list[i])) list.splice(i, 1);
    }
  };

  resize();

  return {
    press(x, y, kind) {
      points.length = 0;
      aiming = kind === 'aim';
      if (aiming) points.push({ x, y, age: 0 });
      ripples.push({ x, y, age: 0, hold: kind === 'hold' });
    },
    drag(x, y) {
      if (!aiming) return;
      points.push({ x, y, age: 0 });
      if (points.length > 40) points.shift();
    },
    release(stroke, power = 0.5) {
      aiming = false;
      if (!stroke) return;
      const { start, end } = stroke;
      streaks.push({ x0: start.x, y0: start.y, x1: end.x, y1: end.y, age: 0, power });
      const dir = Math.atan2(end.y - start.y, end.x - start.x);
      for (let i = 0; i < 9; i++) {
        const a = dir + (Math.random() - 0.5) * 1.4;
        const speed = 160 + Math.random() * 380 * (0.5 + power);
        sparks.push({
          x: end.x,
          y: end.y,
          vx: Math.cos(a) * speed,
          vy: Math.sin(a) * speed,
          age: 0,
          life: 0.25 + Math.random() * 0.25,
          size: 1.5 + Math.random() * 2.5,
        });
      }
    },
    resize,
    update(dt) {
      age(points, dt, () => TRAIL_LIFE);
      age(streaks, dt, () => STREAK_LIFE);
      age(ripples, dt, () => RIPPLE_LIFE);
      age(sparks, dt, (p) => p.life);
      for (const p of sparks) {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vx *= 1 - 4 * dt;
        p.vy = p.vy * (1 - 4 * dt) + 300 * dt;
      }
      const busy = points.length > 0 || streaks.length > 0 || ripples.length > 0 || sparks.length > 0;
      if (busy || dirty) {
        draw();
        dirty = busy;
      }
    },
  };
}

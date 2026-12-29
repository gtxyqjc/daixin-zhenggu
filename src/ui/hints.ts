import type { GameEvent, LevelDef, SessionState } from '../game/types';
import type { Stage } from '../scene/stage';
import { HAND, PAPER_BALL, SUGAR_CUBE } from './art';
import { esc, h, qs } from './dom';

export type HintId = 'throw' | 'hold';

export interface HintOptions {
  stage: Stage;
  isSeen(id: HintId): boolean;
  markSeen(id: HintId): void;
}

export interface Hints {
  begin(level: LevelDef): void;
  update(state: Readonly<SessionState>): void;
  onEvent(e: GameEvent): void;
  /** Brief nudge after a tap on a hold spot or a too-gentle flick. */
  nudge(kind: 'tapSpot' | 'weak', x: number, y: number): void;
  stop(): void;
}

/**
 * First-time coaching: an animated hand showing the flick until the first throw, then the press-and-hold on the
 * chips until the first hold. Each is remembered once done.
 */
export function createHints(root: HTMLElement, opts: HintOptions): Hints {
  const throwHint = h(`
    <div class="hint hint-throw">
      <div class="hint-lane"><i class="hint-ball">${PAPER_BALL}</i><i class="hint-hand">${HAND}</i></div>
      <p class="hint-bubble">往上甩，扔纸团</p>
    </div>`);
  const throwBall = qs(throwHint, '.hint-ball');
  const throwText = qs(throwHint, '.hint-bubble');
  const holdHint = h(`
    <div class="hint hint-hold">
      <i class="hint-ring"></i><i class="hint-ring r2"></i>
      <i class="hint-hand">${HAND}</i>
      <p class="hint-bubble"></p>
    </div>`);
  const nudgeEl = h('<p class="nudge"></p>');
  root.append(throwHint, holdHint, nudgeEl);
  const holdText = qs(holdHint, '.hint-bubble');

  let level: LevelDef | null = null;
  let active: HintId | null = null;
  let holdDelay = 0;
  let lastFrame = 0;
  let nudgeTimer = 0;

  function show(id: HintId | null): void {
    active = id;
    throwHint.classList.toggle('show', id === 'throw');
    holdHint.classList.toggle('show', id === 'hold');
  }

  function next(): HintId | null {
    if (!opts.isSeen('throw')) return 'throw';
    if (!opts.isSeen('hold') && level && level.holdSpots.length > 0) return 'hold';
    return null;
  }

  return {
    begin(lv) {
      level = lv;
      holdDelay = 0.6;
      lastFrame = performance.now();
      const sugar = lv.items.kinds[0] === 'sugar';
      throwBall.innerHTML = sugar ? SUGAR_CUBE : PAPER_BALL;
      throwText.textContent = sugar ? '往上甩，扔方糖' : '往上甩，扔纸团';
      show(next() === 'throw' ? 'throw' : null);
    },
    update(state) {
      const now = performance.now();
      const dt = Math.min(0.1, (now - lastFrame) / 1000);
      lastFrame = now;
      if (!level || state.phase !== 'playing') {
        if (active) show(null);
        return;
      }
      throwHint.classList.toggle('busy', state.hold !== null);
      holdHint.classList.toggle('busy', state.hold !== null);
      if (active === null && next() === 'hold') {
        holdDelay -= dt;
        if (holdDelay <= 0) show('hold');
      }
      if (active !== 'hold') return;
      const spot = level.holdSpots[0];
      const p = opts.stage.projectToScreen(spot.position);
      if (!p || !p.onScreen) {
        holdHint.style.opacity = '0';
        return;
      }
      holdHint.style.opacity = '';
      holdHint.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)`;
      const watched = state.watchers.some((w) => w.state === 'looking' || w.state === 'warning');
      const idle = spot.action === 'eat' ? `按住${spot.label.replace(/^偷吃/, '')}，偷吃` : `按住不放，${spot.label}`;
      const text = watched ? '有人要看过来了，先别动' : idle;
      if (holdText.textContent !== text) holdText.textContent = text;
      holdHint.classList.toggle('wait', watched);
    },
    onEvent(e) {
      if (e.type === 'throw' && !opts.isSeen('throw')) {
        opts.markSeen('throw');
        holdDelay = 2.2;
        show(null);
      } else if (e.type === 'holdStart' && !opts.isSeen('hold')) {
        opts.markSeen('hold');
        show(null);
      }
    },
    nudge(kind, x, y) {
      nudgeEl.innerHTML = esc(kind === 'tapSpot' ? '要按住不放哦' : '再快一点，往上甩');
      nudgeEl.style.left = `${Math.min(Math.max(x, 90), window.innerWidth - 90)}px`;
      nudgeEl.style.top = `${Math.max(y - 70, 120)}px`;
      nudgeEl.classList.remove('show');
      void nudgeEl.offsetWidth;
      nudgeEl.classList.add('show');
      window.clearTimeout(nudgeTimer);
      nudgeTimer = window.setTimeout(() => nudgeEl.classList.remove('show'), 1300);
    },
    stop() {
      show(null);
      level = null;
    },
  };
}

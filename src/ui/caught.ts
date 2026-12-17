import type { WatcherDef } from '../game/types';
import { AVATAR_BOSS, AVATAR_JUANWANG, icon } from './art';
import { closeScreen, delegate, esc, h, openScreen, qs } from './dom';
import { formatClock } from './format';
import { caughtLine } from './report';

export interface CaughtOptions {
  onRetry(): void;
  onQuit(): void;
  onStamp(): void;
}

export interface CaughtScreen {
  show(watcher: WatcherDef | undefined, clockMin: number): void;
  hide(): void;
}

/** 被抓包: red flash, the watcher shouting in a comic bubble, a rubber stamp slamming down, one-tap retry. */
export function createCaughtScreen(root: HTMLElement, opts: CaughtOptions): CaughtScreen {
  const el = h(`
    <div class="screen caught-screen hidden">
      <div class="caught-flash"></div>
      <div class="caught-rays"></div>
      <div class="shout">
        <div class="shout-bubble"><span class="shout-line"></span></div>
        <div class="shout-avatar"></div>
      </div>
      <div class="stamp"><span></span></div>
      <p class="caught-meta"></p>
      <div class="caught-actions">
        <button class="btn btn-primary btn-xl" data-act="retry">${icon('retry')}<span>重新上班</span></button>
        <button class="btn btn-paper" data-act="quit">${icon('home')}<span>返回</span></button>
      </div>
    </div>`);
  root.append(el);
  const line = qs(el, '.shout-line');
  const avatar = qs(el, '.shout-avatar');
  const stamp = qs(el, '.stamp span');
  const meta = qs(el, '.caught-meta');
  let stampTimer = 0;

  delegate(el, {
    retry: () => opts.onRetry(),
    quit: () => opts.onQuit(),
  });

  return {
    show(watcher, clockMin) {
      const text = caughtLine(watcher?.kind);
      line.textContent = text.line.replace(/！(?=.)/, '！\n');
      stamp.textContent = text.stamp;
      avatar.innerHTML = watcher?.kind === 'coworker' ? AVATAR_JUANWANG : AVATAR_BOSS;
      el.dataset.kind = watcher?.kind ?? 'boss';
      meta.innerHTML = `被<b>${esc(watcher?.name ?? '老板')}</b>抓了个正着 · 坚持到 <b>${formatClock(clockMin)}</b>`;
      openScreen(el);
      window.clearTimeout(stampTimer);
      stampTimer = window.setTimeout(() => opts.onStamp(), 640);
    },
    hide() {
      window.clearTimeout(stampTimer);
      closeScreen(el, 240);
    },
  };
}

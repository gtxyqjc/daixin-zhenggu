import { icon, starSvg } from './art';
import { availableStars, isLevelUnlocked, STARS_PER_LEVEL, WEEK } from './catalog';
import { closeScreen, delegate, esc, h, openScreen, qs } from './dom';
import type { SaveData } from './save';
import { totalStars } from './save';

export interface LevelSelectOptions {
  onPick(levelId: string): void;
  onBack(): void;
  onLocked(): void;
}

export interface LevelSelect {
  show(save: SaveData): void;
  hide(): void;
}

/** 本周排班: the work week on a clipboard. Monday is playable; the other days are locked teasers. */
export function createLevelSelect(root: HTMLElement, opts: LevelSelectOptions): LevelSelect {
  const el = h(`
    <div class="screen select-screen hidden">
      <div class="clipboard">
        <i class="clip"></i>
        <div class="board-paper scrollable">
          <header class="board-head">
            <button class="round-btn small" data-act="back" aria-label="返回">${icon('back')}</button>
            <div class="board-title"><h2>本周排班</h2><small>摸鱼科技 · 打工人专用</small></div>
            <span class="board-stars">${starSvg()}<b></b></span>
          </header>
          <ol class="week"></ol>
          <p class="board-foot">9:00 上班 · 18:00 下班 · 被抓就重来</p>
        </div>
      </div>
    </div>`);
  root.append(el);
  const week = qs(el, '.week');
  const starsEl = qs(el, '.board-stars b');

  delegate(el, {
    back: () => opts.onBack(),
    play: (btn) => opts.onPick(btn.dataset.id ?? ''),
    locked: (btn) => {
      btn.classList.remove('nope');
      void btn.offsetWidth;
      btn.classList.add('nope');
      opts.onLocked();
    },
  });

  function render(save: SaveData): void {
    starsEl.textContent = `${totalStars(save)}/${availableStars()}`;
    week.innerHTML = WEEK.map((lv, i) => {
      const rec = save.levels[lv.id];
      if (lv.playable && isLevelUnlocked(lv.id, save.unlocked)) {
        const stars = Array.from({ length: STARS_PER_LEVEL }, (_, s) =>
          starSvg(rec && rec.starFlags[s] ? 'on' : 'off'),
        ).join('');
        const best = rec && rec.plays > 0 ? `已上班 ${rec.plays} 天 · 最多好险 ${rec.bestNearMisses} 次` : '今天第一天上班';
        return `
          <li class="day open" data-act="play" data-id="${lv.id}" role="button" style="--i:${i}">
            <div class="day-tab"><b>${esc(lv.day)}</b><small>第 ${i + 1} 天</small></div>
            <div class="day-body">
              <h3>${esc(lv.name)}</h3>
              <p>${esc(lv.teaser)}</p>
              <div class="day-meta"><span class="day-stars">${stars}</span><small>${esc(best)}</small></div>
            </div>
            <span class="day-go">${icon('next')}</span>
          </li>`;
      }
      return `
        <li class="day locked" data-act="locked" role="button" style="--i:${i}">
          <div class="day-tab"><b>${esc(lv.day)}</b><small>第 ${i + 1} 天</small></div>
          <div class="day-body">
            <h3>${esc(lv.name)}</h3>
            <p>${esc(lv.teaser)}</p>
          </div>
          <span class="day-lock">${icon('lock')}</span>
          <span class="day-stamp">${lv.playable ? '通关前一天解锁' : '敬请期待'}</span>
        </li>`;
    }).join('');
  }

  return {
    show(save) {
      render(save);
      openScreen(el);
    },
    hide: () => closeScreen(el, 320),
  };
}

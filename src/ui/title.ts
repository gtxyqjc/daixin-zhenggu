import { AVATAR_PLAYER, icon, PAPER_BALL, starSvg } from './art';
import { closeScreen, delegate, h, openScreen, qs } from './dom';

export interface TitleOptions {
  onStart(): void;
  onToggleSound(): void;
}

export interface TitleScreen {
  show(): void;
  hide(): void;
  refresh(info: { sound: boolean; stars: number; maxStars: number }): void;
}

/** Title: a swinging employee badge carrying the sticker logo, over the idle 3D office. */
export function createTitle(root: HTMLElement, opts: TitleOptions): TitleScreen {
  const logoChar = (c: string, i: number) => `<span class="lc lc${i}" data-t="${c}">${c}</span>`;
  const el = h(`
    <div class="screen title-screen hidden">
      <div class="title-shade"></div>
      <div class="badge-swing">
        <div class="lanyard"><i></i><i></i></div>
        <div class="id-badge">
          <i class="badge-slot"></i>
          <div class="badge-head"><span>摸鱼科技有限公司</span><em>员工证</em></div>
          <h1 class="logo" aria-label="带薪整蛊">
            <span class="logo-row">${logoChar('带', 1)}${logoChar('薪', 2)}</span>
            <span class="logo-row r2">${logoChar('整', 3)}${logoChar('蛊', 4)}</span>
            <i class="logo-ball">${PAPER_BALL}</i>
            <i class="logo-arc"></i>
          </h1>
          <div class="badge-person">
            <div class="badge-photo">${AVATAR_PLAYER}</div>
            <dl>
              <div><dt>姓名</dt><dd>小王</dd></div>
              <div><dt>工号</dt><dd>9527</dd></div>
              <div><dt>职务</dt><dd>带薪整蛊专员</dd></div>
            </dl>
          </div>
          <div class="badge-barcode"></div>
        </div>
      </div>
      <p class="title-sub"><span>趁老板不注意，干点坏事</span></p>
      <div class="title-actions">
        <button class="btn btn-primary btn-xl start-btn" data-act="start">${icon('card')}<span>开始上班</span></button>
        <div class="title-row">
          <div class="title-progress">${starSvg('ts-star')}<span class="title-stars">本周 0/15</span></div>
          <button class="round-btn small sound-btn" data-act="sound" aria-label="音效"></button>
        </div>
      </div>
    </div>`);
  root.append(el);
  const soundBtn = qs(el, '.sound-btn');
  const starsText = qs(el, '.title-stars');

  delegate(el, {
    start: () => opts.onStart(),
    sound: () => opts.onToggleSound(),
  });

  return {
    show: () => openScreen(el),
    hide: () => closeScreen(el, 420),
    refresh({ sound, stars, maxStars }) {
      soundBtn.innerHTML = icon(sound ? 'soundOn' : 'soundOff');
      soundBtn.classList.toggle('muted', !sound);
      starsText.textContent = `本周星星 ${stars}/${maxStars}`;
    },
  };
}

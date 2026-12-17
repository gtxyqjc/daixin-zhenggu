import { icon } from './art';
import { closeScreen, delegate, h, openScreen, qs } from './dom';

export interface PauseOptions {
  onResume(): void;
  onRestart(): void;
  onQuit(): void;
  onToggleSound(): void;
  onToggleHaptics(): void;
}

export interface PauseMenu {
  show(): void;
  hide(): void;
  readonly open: boolean;
  refresh(info: { sound: boolean; haptics: boolean; hapticsSupported: boolean }): void;
}

export function createPauseMenu(root: HTMLElement, opts: PauseOptions): PauseMenu {
  const el = h(`
    <div class="screen pause-screen hidden">
      <div class="pause-card">
        <i class="tape"></i>
        <h2>摸鱼暂停中</h2>
        <p>老板暂时看不见你，放心</p>
        <div class="toggles">
          <button class="toggle" data-act="sound"><span class="toggle-ic"></span><span>音效</span><b></b></button>
          <button class="toggle" data-act="haptics"><span class="toggle-ic">${icon('vibrate')}</span><span>震动</span><b></b></button>
        </div>
        <button class="btn btn-primary btn-wide" data-act="resume">${icon('play')}<span>继续上班</span></button>
        <div class="btn-row">
          <button class="btn btn-paper" data-act="restart">${icon('retry')}<span>重新开始</span></button>
          <button class="btn btn-paper" data-act="quit">${icon('home')}<span>返回</span></button>
        </div>
      </div>
    </div>`);
  root.append(el);
  const soundBtn = qs(el, '[data-act="sound"]');
  const hapticsBtn = qs(el, '[data-act="haptics"]');
  let isOpen = false;

  delegate(el, {
    resume: () => opts.onResume(),
    restart: () => opts.onRestart(),
    quit: () => opts.onQuit(),
    sound: () => opts.onToggleSound(),
    haptics: () => opts.onToggleHaptics(),
  });

  return {
    show() {
      isOpen = true;
      openScreen(el);
    },
    hide() {
      isOpen = false;
      closeScreen(el, 220);
    },
    get open() {
      return isOpen;
    },
    refresh({ sound, haptics, hapticsSupported }) {
      qs(soundBtn, '.toggle-ic').innerHTML = icon(sound ? 'soundOn' : 'soundOff');
      qs(soundBtn, 'b').textContent = sound ? '开' : '关';
      soundBtn.classList.toggle('on', sound);
      qs(hapticsBtn, 'b').textContent = haptics ? '开' : '关';
      hapticsBtn.classList.toggle('on', haptics);
      hapticsBtn.classList.toggle('hidden', !hapticsSupported);
    },
  };
}

import type { StarFlags } from '../game/types';
import { icon, starSvg } from './art';
import type { WeekLevel } from './catalog';
import { closeScreen, delegate, esc, h, openScreen, qs } from './dom';
import { hitRate, percent, performanceTitle, type RunSummary } from './report';

export interface ResultTask {
  label: string;
  done: boolean;
  hidden: boolean;
  progress: number;
  target: number;
}

export interface ResultsData {
  outcome: 'won' | 'timeUp';
  day: string;
  levelName: string;
  starFlags: StarFlags;
  starLabels: [string, string, string];
  tasks: ResultTask[];
  summary: RunSummary;
  next: WeekLevel | null;
  newBest: boolean;
}

export interface ResultsOptions {
  onRetry(): void;
  onNext(): void;
  onNextLocked(): void;
  onQuit(): void;
  onStar(index: number, earned: boolean): void;
  onStamp(): void;
}

export interface ResultsScreen {
  show(data: ResultsData): void;
  hide(): void;
}

/** 摸鱼报告: an office memo with stars dropping in one by one, the day's pranks, stats and a rank stamp. */
export function createResults(root: HTMLElement, opts: ResultsOptions): ResultsScreen {
  const el = h(`
    <div class="screen results-screen hidden">
      <div class="results-scroll scrollable">
        <article class="memo">
          <i class="memo-clip"></i>
          <header class="memo-head">
            <small class="memo-org">摸鱼科技有限公司 · 内部文件</small>
            <h2 class="memo-title"></h2>
            <div class="memo-meta"><span class="memo-level"></span><span>员工：小王 9527</span></div>
          </header>
          <div class="memo-stars"></div>
          <section class="memo-sec"><h4>今日整蛊</h4><ul class="memo-tasks"></ul></section>
          <section class="memo-sec"><h4>工作数据</h4><div class="memo-stats"></div></section>
          <div class="memo-verdict">
            <div class="rank-stamp"><small>今日称号</small><b></b></div>
            <p class="memo-blurb"><small>领导评语</small><span></span></p>
          </div>
          <span class="memo-best">新纪录</span>
        </article>
      </div>
      <div class="results-actions">
        <button class="btn btn-primary btn-wide" data-act="retry">${icon('retry')}<span>再来一天</span></button>
        <div class="btn-row">
          <button class="btn btn-paper btn-next"></button>
          <button class="btn btn-paper" data-act="quit">${icon('home')}<span>返回</span></button>
        </div>
      </div>
    </div>`);
  root.append(el);
  const title = qs(el, '.memo-title');
  const levelEl = qs(el, '.memo-level');
  const starsEl = qs(el, '.memo-stars');
  const tasksEl = qs(el, '.memo-tasks');
  const statsEl = qs(el, '.memo-stats');
  const rank = qs(el, '.rank-stamp');
  const rankText = qs(el, '.rank-stamp b');
  const blurb = qs(el, '.memo-blurb span');
  const best = qs(el, '.memo-best');
  const nextBtn = qs(el, '.btn-next');
  const scroller = qs(el, '.results-scroll');
  let timers: number[] = [];

  delegate(el, {
    retry: () => opts.onRetry(),
    next: () => opts.onNext(),
    nextLocked: () => {
      nextBtn.classList.remove('nope');
      void nextBtn.offsetWidth;
      nextBtn.classList.add('nope');
      opts.onNextLocked();
    },
    quit: () => opts.onQuit(),
  });

  function clearTimers(): void {
    timers.forEach((t) => window.clearTimeout(t));
    timers = [];
  }

  function at(ms: number, fn: () => void): void {
    timers.push(window.setTimeout(fn, ms));
  }

  return {
    show(d) {
      clearTimers();
      const won = d.outcome === 'won';
      el.dataset.outcome = d.outcome;
      title.textContent = won ? '摸鱼报告' : '加班了……';
      levelEl.textContent = `${d.day} · ${d.levelName}`;

      starsEl.innerHTML = d.starLabels
        .map((label, i) => `<div class="mstar" data-i="${i}">${starSvg()}<small>${esc(label)}</small></div>`)
        .join('');

      tasksEl.innerHTML = d.tasks
        .map((t) => {
          const label = t.hidden && !t.done ? '？？？ 隐藏任务' : t.label;
          const prog = t.target > 1 ? `<em>${Math.min(t.progress, t.target)}/${t.target}</em>` : '';
          return `<li class="${t.done ? 'done' : ''}${t.hidden ? ' secret' : ''}">
            <span class="mt-box">${t.done ? icon('check') : ''}</span><span class="mt-label">${esc(label)}</span>${prog}</li>`;
        })
        .join('');

      const s = d.summary;
      const stats: [string, string][] = [
        [String(s.nearMisses), '好险次数'],
        [percent(s.maxSuspicion), '最高可疑度'],
        [`${s.hits}/${s.throws}`, `命中率 ${percent(hitRate(s.hits, s.throws))}`],
        [String(s.framed), '嫁祸次数'],
      ];
      statsEl.innerHTML = stats
        .map(([v, k], i) => `<div class="mstat" style="--i:${i}"><b>${esc(v)}</b><small>${esc(k)}</small></div>`)
        .join('');

      const perf = performanceTitle(s);
      rankText.textContent = perf.title;
      rankText.style.fontSize = `${Math.min(20, Math.floor(84 / perf.title.length))}px`;
      rank.dataset.tier = String(perf.tier);
      blurb.textContent = perf.blurb;
      rank.classList.remove('in');
      best.classList.toggle('show', false);

      if (d.next && d.next.playable) {
        nextBtn.dataset.act = 'next';
        nextBtn.classList.remove('locked');
        nextBtn.innerHTML = `<span>下一关</span>${icon('next')}`;
      } else {
        nextBtn.dataset.act = 'nextLocked';
        nextBtn.classList.add('locked');
        nextBtn.innerHTML = d.next
          ? `${icon('lock')}<span class="btn-two"><span>下一关</span><small>${esc(d.next.day)}·${esc(d.next.name)} 敬请期待</small></span>`
          : `${icon('lock')}<span>敬请期待</span>`;
      }

      scroller.scrollTop = 0;
      openScreen(el);
      d.starFlags.forEach((earned, i) => {
        at(650 + i * 380, () => {
          const star = starsEl.children[i];
          star?.classList.add(earned ? 'earned' : 'missed');
          opts.onStar(i, earned);
        });
      });
      at(650 + 3 * 380 + 200, () => {
        rank.classList.add('in');
        opts.onStamp();
        if (d.newBest) best.classList.add('show');
      });
    },
    hide() {
      clearTimers();
      closeScreen(el, 260);
    },
  };
}

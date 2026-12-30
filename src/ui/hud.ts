import type { GameEvent, HoldAction, HoldSpotDef, LevelDef, SessionState, TaskKind, Vec3 } from '../game/types';
import type { Stage } from '../scene/stage';
import { icon, PAPER_BALL, SUGAR_CUBE, starSvg } from './art';
import { delegate, esc, h, punch, qs, replay, shake } from './dom';
import {
  clamp01,
  clockHandAngles,
  DAY_PART_LABEL,
  dayPart,
  edgePoint,
  formatClock,
  rejectMessage,
  smoothstep,
  WIND_LABEL,
  windGauge,
} from './format';

export interface HudOptions {
  stage: Stage;
  onPause(): void;
  onClockOut(): void;
}

export interface Hud {
  reset(level: LevelDef, state: Readonly<SessionState>): void;
  update(state: Readonly<SessionState>): void;
  onEvent(e: GameEvent, state: Readonly<SessionState>): void;
  setVisible(on: boolean): void;
}

const HOLD_VERB: Record<HoldAction, string> = { eat: '偷吃中', doodle: '涂鸦中', stickNote: '贴纸条中' };

/** Short names for the collapsed checklist chips. */
const TASK_CHIP: Record<TaskKind, string> = { binScore: '进桶', hitTarget: '砸中', holdComplete: '偷吃' };

/** The full checklist folds into chips after this long without progress (ms). */
const NOTE_OPEN_MS = 7000;
const NOTE_PEEK_MS = 3500;

const CLOCK_TICKS = Array.from({ length: 12 }, (_, i) => {
  const a = (i / 12) * Math.PI * 2;
  const r0 = i % 3 === 0 ? 12.5 : 14;
  const p = (r: number) => `${(20 + Math.sin(a) * r).toFixed(2)} ${(20 - Math.cos(a) * r).toFixed(2)}`;
  return `<path class="cf-tick${i % 3 === 0 ? ' major' : ''}" d="M${p(r0)}L${p(15.6)}"/>`;
}).join('');

interface TaskRow {
  el: HTMLElement;
  label: HTMLElement;
  prog: HTMLElement;
  chip: HTMLElement;
  chipProg: HTMLElement;
  key: string;
}

interface WatcherUi {
  arrow: HTMLElement;
  mode: string;
}

/**
 * In-game HUD: workday clock badge, suspicion eye, sticky-note checklist, wind dial, paper-ball reload badge,
 * watcher tags / off-screen arrows, the hold progress ring and the 下班打卡 button. DOM writes are cached so a
 * frame only touches what changed.
 */
export function createHud(root: HTMLElement, opts: HudOptions): Hud {
  const { stage } = opts;

  const vignette = h('<div class="vignette" data-mode="none"></div>');
  const world = h('<div class="world-layer"></div>');
  // World-anchored widgets: JS moves the zero-size `.anchor`, CSS animates the child.
  const holdRing = h(`
    <div class="anchor hold-anchor"><div class="hold-ring">
      <svg viewBox="0 0 100 100"><circle class="hold-track" cx="50" cy="50" r="40"/>
        <circle class="hold-fill" cx="50" cy="50" r="40" pathLength="100" transform="rotate(-90 50 50)"/></svg>
      <span class="hold-label"></span>
    </div></div>`);
  world.append(holdRing);

  const hud = h(`
    <div class="hud">
      <div class="hud-top">
        <div class="clock-badge" data-part="morning">
          <i class="badge-clip"></i>
          <svg class="clock-face" viewBox="0 0 40 40">
            <circle class="cf-rim" cx="20" cy="20" r="17.5"/>${CLOCK_TICKS}
            <line class="cf-hour" x1="20" y1="20" x2="20" y2="11.5"/>
            <line class="cf-min" x1="20" y1="20" x2="20" y2="7"/>
            <circle class="cf-pin" cx="20" cy="20" r="2.2"/>
          </svg>
          <div class="clock-info">
            <div class="clock-row"><b class="clock-time">09:00</b><span class="clock-tag">上午</span></div>
            <div class="day-track"><i class="day-lunch"></i><i class="day-fill"></i><i class="day-sun"></i></div>
          </div>
        </div>
        <div class="sus" data-level="calm">
          <svg viewBox="0 0 64 64">
            <circle class="sus-bg" cx="32" cy="32" r="30.5"/>
            <circle class="sus-track" cx="32" cy="32" r="26"/>
            <circle class="sus-fill" cx="32" cy="32" r="26" pathLength="100" transform="rotate(-90 32 32)"/>
            <g class="sus-eye">
              <path class="sus-white" d="M13 32Q32 12 51 32Q32 52 13 32Z"/>
              <circle class="sus-iris" cx="32" cy="32" r="8.2"/>
              <circle class="sus-pupil" cx="32" cy="32" r="3.8"/>
              <circle class="sus-glint" cx="35.2" cy="28.8" r="1.9"/>
            </g>
            <path class="sus-closed" d="M15 30Q32 42 49 30M21.5 36.5l-3 4M32 39v4.8M42.5 36.5l3 4"/>
          </svg>
          <span class="sus-star">${starSvg()}</span>
          <span class="sus-label">可疑度</span>
        </div>
        <button class="hud-btn" data-act="pause" aria-label="暂停">${icon('pause')}</button>
      </div>
      <section class="tasks interactive" data-act="tasks">
        <div class="tasks-paper">
          <i class="tape"></i>
          <header class="tasks-head"><span>今日整蛊</span><b class="tasks-count">0/0</b></header>
          <ul class="tasks-list"></ul>
          <div class="tasks-chips"></div>
        </div>
      </section>
      <div class="wind" data-level="0">
        <div class="wind-dial"><div class="wind-rot">
          <i class="wind-streak"></i><i class="wind-streak"></i><i class="wind-streak"></i>
          <svg class="wind-arrow" viewBox="0 0 24 24"><path d="M12 3.5 18.5 11h-4v9.5h-5V11h-4Z"/></svg>
        </div></div>
        <span class="wind-label">无风</span>
      </div>
      <div class="ammo ready">
        <svg class="ammo-ring" viewBox="0 0 64 64"><circle class="ammo-track" cx="32" cy="32" r="28"/>
          <circle class="ammo-fill" cx="32" cy="32" r="28" pathLength="100" transform="rotate(-90 32 32)"/></svg>
        <div class="ammo-ball">${PAPER_BALL}</div>
        <b class="ammo-count"></b>
        <span class="ammo-msg"></span>
      </div>
      <div class="clockout">
        <span class="clockout-tip">清单完成，可以下班了</span>
        <button class="punch-btn" data-act="clockout">${icon('card')}<span>下班打卡</span></button>
      </div>
    </div>`);
  root.append(vignette, world, hud);

  const clockBadge = qs(hud, '.clock-badge');
  const timeEl = qs(hud, '.clock-time');
  const tagEl = qs(hud, '.clock-tag');
  const hourHand = qs<SVGLineElement>(hud, '.cf-hour');
  const minHand = qs<SVGLineElement>(hud, '.cf-min');
  const dayLunch = qs(hud, '.day-lunch');
  const dayFill = qs(hud, '.day-fill');
  const daySun = qs(hud, '.day-sun');
  const sus = qs(hud, '.sus');
  const susFill = qs<SVGCircleElement>(hud, '.sus-fill');
  const susEye = qs<SVGGElement>(hud, '.sus-eye');
  const susClosed = qs<SVGPathElement>(hud, '.sus-closed');
  const susStar = qs(hud, '.sus-star');
  const tasks = qs(hud, '.tasks');
  const tasksPaper = qs(hud, '.tasks-paper');
  const tasksList = qs(hud, '.tasks-list');
  const tasksChips = qs(hud, '.tasks-chips');
  const tasksCount = qs(hud, '.tasks-count');
  const wind = qs(hud, '.wind');
  const windRot = qs(hud, '.wind-rot');
  const windLabel = qs(hud, '.wind-label');
  const ammo = qs(hud, '.ammo');
  const ammoBall = qs(hud, '.ammo-ball');
  const ammoFill = qs<SVGCircleElement>(hud, '.ammo-fill');
  const ammoCount = qs(hud, '.ammo-count');
  const ammoMsg = qs(hud, '.ammo-msg');
  const clockout = qs(hud, '.clockout');
  const holdFill = qs<SVGCircleElement>(holdRing, '.hold-fill');
  const holdLabel = qs(holdRing, '.hold-label');

  let level: LevelDef | null = null;
  let spots = new Map<string, HoldSpotDef>();
  let rows: TaskRow[] = [];
  let watchers: WatcherUi[] = [];
  let msgTimer = 0;
  let noteOpenUntil = 0;
  let notePinned = false;
  const cache = new Map<string, unknown>();
  const changed = (key: string, v: unknown): boolean => {
    if (cache.get(key) === v) return false;
    cache.set(key, v);
    return true;
  };
  const head: Vec3 = { x: 0, y: 0, z: 0 };

  function setNoteOpen(open: boolean, forMs = 0): void {
    tasks.classList.toggle('collapsed', !open);
    noteOpenUntil = open ? performance.now() + forMs : 0;
  }

  delegate(hud, {
    pause: () => opts.onPause(),
    clockout: () => opts.onClockOut(),
    tasks: () => {
      notePinned = tasks.classList.contains('collapsed');
      setNoteOpen(notePinned);
    },
  });

  function reset(lv: LevelDef, state: Readonly<SessionState>): void {
    level = lv;
    cache.clear();
    spots = new Map(lv.holdSpots.map((s) => [s.id, s]));
    const { clock } = lv;
    const span = clock.endMin - clock.startMin;
    dayLunch.style.left = `${((clock.lunchStartMin - clock.startMin) / span) * 100}%`;
    dayLunch.style.width = `${((clock.lunchEndMin - clock.lunchStartMin) / span) * 100}%`;

    const thr = lv.stars.star2MaxSuspicion;
    const a = -Math.PI / 2 + thr * Math.PI * 2;
    susStar.style.left = `${50 + Math.cos(a) * 40.6}%`;
    susStar.style.top = `${50 + Math.sin(a) * 40.6}%`;

    tasksList.textContent = '';
    tasksChips.textContent = '';
    rows = state.tasks.map((t) => {
      const el = h(`
        <li class="task${t.hidden ? ' secret' : ''}">
          <span class="task-box"><svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></span>
          <span class="task-label"></span>
          <span class="task-prog"></span>
        </li>`);
      const chipName = t.hidden ? '？' : lv.id === 'level02' && t.id === 'bossCoffee' ? '咖啡' : t.id === 'pourSugar' ? '倒咖啡' : TASK_CHIP[t.kind];
      const chip = h(`<span class="chip${t.hidden ? ' secret' : ''}"><b>${chipName}</b><em></em></span>`);
      tasksList.append(el);
      tasksChips.append(chip);
      return { el, label: qs(el, '.task-label'), prog: qs(el, '.task-prog'), chip, chipProg: qs(chip, 'em'), key: '' };
    });

    world.querySelectorAll('.warrow-anchor').forEach((n) => n.remove());
    watchers = lv.watchers.map((w) => {
      const arrow = h(
        `<div class="anchor warrow-anchor"><div class="warrow"><i>${icon('arrow')}</i><span>${esc(w.name)}</span></div></div>`,
      );
      world.append(arrow);
      return { arrow, mode: '' };
    });

    ammoBall.innerHTML = lv.items.kinds[0] === 'sugar' ? SUGAR_CUBE : PAPER_BALL;
    notePinned = false;
    setNoteOpen(lv.id !== 'level02', NOTE_OPEN_MS);
    clockout.classList.remove('show');
    holdRing.classList.remove('show');
    ammo.classList.remove('denied');
    update(state);
  }

  function updateClock(lv: LevelDef, state: Readonly<SessionState>): void {
    const minute = Math.floor(state.clockMin);
    if (changed('minute', minute)) {
      timeEl.textContent = formatClock(minute);
      const a = clockHandAngles(minute);
      hourHand.setAttribute('transform', `rotate(${a.hour.toFixed(1)} 20 20)`);
      minHand.setAttribute('transform', `rotate(${a.minute.toFixed(1)} 20 20)`);
    }
    const part = dayPart(state.clockMin, state.lunch, lv.clock.endMin);
    if (changed('part', part)) {
      tagEl.textContent = DAY_PART_LABEL[part];
      clockBadge.dataset.part = part;
    }
    const final = state.phase === 'playing' && state.timeLeft <= 10;
    if (changed('final', final)) clockBadge.classList.toggle('final', final);
    const p = Math.round(state.dayProgress * 400) / 400;
    if (changed('day', p)) {
      dayFill.style.transform = `scaleX(${p})`;
      daySun.style.left = `${p * 100}%`;
    }
  }

  function updateSuspicion(lv: LevelDef, state: Readonly<SessionState>): void {
    const s = Math.round(state.suspicion * 200) / 200;
    if (changed('sus', s)) {
      susFill.style.strokeDashoffset = String(100 - s * 100);
      susEye.style.transform = `scaleY(${(0.08 + 0.92 * smoothstep(0, 0.55, s)).toFixed(3)})`;
      susClosed.style.opacity = String(clamp01(1 - s * 8));
      sus.dataset.level = s >= 0.8 ? 'danger' : s >= 0.5 ? 'alert' : s > 0.02 ? 'watch' : 'calm';
    }
    const lost = state.maxSuspicion > lv.stars.star2MaxSuspicion;
    if (changed('starLost', lost)) {
      susStar.classList.toggle('lost', lost);
      if (lost && state.phase === 'playing') shake(susStar, 4, 400);
    }
  }

  function updateTasks(state: Readonly<SessionState>): void {
    let required = 0;
    let requiredDone = 0;
    state.tasks.forEach((t, i) => {
      if (!t.hidden) {
        required++;
        if (t.done) requiredDone++;
      }
      const row = rows[i];
      if (!row) return;
      const key = `${t.progress}/${t.target}/${t.done}`;
      if (row.key === key) return;
      row.key = key;
      row.label.textContent = t.hidden && !t.done ? '？？？ 隐藏任务' : t.label;
      const prog = `${Math.min(t.progress, t.target)}/${t.target}`;
      row.prog.textContent = t.target > 1 || t.hidden ? prog : '';
      row.chipProg.textContent = t.target > 1 && !t.done ? prog : '';
      row.el.classList.toggle('done', t.done);
      row.chip.classList.toggle('done', t.done);
    });
    const countText = `${requiredDone}/${required}`;
    if (changed('taskCount', countText)) tasksCount.textContent = countText;
    if (!notePinned && noteOpenUntil && performance.now() > noteOpenUntil) setNoteOpen(false);
  }

  function updateWind(lv: LevelDef, state: Readonly<SessionState>): void {
    const g = windGauge(state.wind, lv.player.yaw);
    const deg = Math.round((g.angle * 180) / Math.PI / 2) * 2;
    if (changed('windDeg', deg)) windRot.style.transform = `rotate(${deg}deg)`;
    if (changed('windLevel', g.level)) {
      wind.dataset.level = String(g.level);
      windLabel.textContent = WIND_LABEL[g.level];
    }
  }

  function updateAmmo(state: Readonly<SessionState>): void {
    const ready = state.heldItem !== null;
    if (changed('ready', ready)) {
      ammo.classList.toggle('ready', ready);
      if (ready && state.phase === 'playing') punch(ammoBall, 1.25, 280);
    }
    const r = Math.round(state.reload * 50) / 50;
    if (changed('reload', r)) ammoFill.style.strokeDashoffset = String(100 - r * 100);
    const text = state.ammo === null ? '' : String(state.ammo);
    if (changed('ammo', text)) ammoCount.textContent = text;
  }

  /** On-screen watchers get bubbles from the scene; only off-screen ones need an edge arrow from us. */
  function updateWatchers(lv: LevelDef, state: Readonly<SessionState>): void {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    lv.watchers.forEach((def, i) => {
      const w = state.watchers[i];
      const ui = watchers[i];
      if (!w || !ui) return;
      const alert = state.phase === 'playing' && (w.state === 'warning' || w.state === 'looking');
      head.x = def.head.x;
      head.y = def.head.y;
      head.z = def.head.z;
      const p = alert ? stage.projectToScreen(head) : null;
      const offScreen = alert && !(p && p.onScreen);
      const mode = offScreen ? w.state : '';
      if (ui.mode !== mode) {
        ui.mode = mode;
        ui.arrow.dataset.state = mode;
      }
      if (!offScreen) return;
      let tx: number;
      let ty: number;
      if (p) {
        tx = p.x;
        ty = p.y;
      } else {
        // Behind the camera: point to the side the watcher is on.
        const { eye, yaw } = lv.player;
        const lateral = (def.head.x - eye.x) * Math.cos(yaw) - (def.head.z - eye.z) * Math.sin(yaw);
        tx = lateral >= 0 ? vw * 3 : -vw * 2;
        ty = vh * 0.45;
      }
      const e = edgePoint(tx, ty, vw, vh, 40);
      ui.arrow.style.transform = `translate(${e.x.toFixed(1)}px, ${e.y.toFixed(1)}px)`;
      ui.arrow.style.setProperty('--rot', `${((e.angle * 180) / Math.PI + 90).toFixed(1)}deg`);
    });
  }

  function updateHold(state: Readonly<SessionState>): void {
    const spot = state.hold ? spots.get(state.hold.spotId) : undefined;
    const p = spot ? stage.projectToScreen(spot.position) : null;
    const show = !!(state.hold && spot && p);
    if (changed('holdShow', show)) holdRing.classList.toggle('show', show);
    if (!show || !state.hold || !spot || !p) return;
    holdRing.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)`;
    holdFill.style.strokeDashoffset = String(100 - state.hold.progress * 100);
    const label = `${HOLD_VERB[spot.action]} ${Math.floor(state.hold.progress * 100)}%`;
    if (changed('holdLabel', label)) holdLabel.textContent = label;
  }

  function update(state: Readonly<SessionState>): void {
    const lv = level;
    if (!lv) return;
    updateClock(lv, state);
    updateSuspicion(lv, state);
    updateTasks(state);
    updateWind(lv, state);
    updateAmmo(state);
    updateWatchers(lv, state);
    updateHold(state);

    const playing = state.phase === 'playing';
    const looking = state.watchers.some((w) => w.state === 'looking');
    const misbehaving = state.misbehavior !== undefined ? state.misbehavior !== null : state.pose !== 'working';
    const seen =
      state.spottedBy !== undefined
        ? state.spottedBy !== null
        : misbehaving && state.watchers.some((w) => w.state === 'looking' && w.seesPlayer);
    const mode = !playing ? 'none' : seen || state.suspicion >= 0.8 ? 'danger' : looking ? 'looking' : 'none';
    if (changed('vignette', mode)) vignette.dataset.mode = mode;
    const canClockOut = playing && state.requiredDone;
    if (changed('clockout', canClockOut)) clockout.classList.toggle('show', canClockOut);
  }

  function onEvent(e: GameEvent, state: Readonly<SessionState>): void {
    switch (e.type) {
      case 'spotted':
        shake(sus, 8, 460);
        replay(sus, 'hit');
        break;
      case 'suspicionDanger':
        if (e.rising) punch(sus, 1.22, 360);
        break;
      case 'taskProgress': {
        if (!notePinned) setNoteOpen(true, NOTE_PEEK_MS);
        const i = state.tasks.findIndex((t) => t.id === e.taskId);
        if (rows[i]) punch(rows[i].prog, 1.6, 360);
        break;
      }
      case 'taskComplete': {
        if (!notePinned) setNoteOpen(true, NOTE_PEEK_MS);
        const i = state.tasks.findIndex((t) => t.id === e.taskId);
        if (rows[i]) replay(rows[i].el, 'just');
        replay(tasksPaper, 'wiggle');
        break;
      }
      case 'throwRejected': {
        const msg = rejectMessage(e.reason, level?.items.kinds[0] === 'sugar' ? 'sugar' : 'paper');
        if (!msg) break;
        shake(ammo, 7, 360);
        ammoMsg.textContent = msg;
        replay(ammo, 'denied');
        window.clearTimeout(msgTimer);
        msgTimer = window.setTimeout(() => ammo.classList.remove('denied'), 1100);
        break;
      }
      case 'throw':
        replay(ammo, 'fired');
        break;
      case 'watcherWarning':
      case 'watcherAlert':
        replay(vignette, 'flash');
        break;
      default:
        break;
    }
  }

  return {
    reset,
    update,
    onEvent,
    setVisible(on) {
      for (const el of [hud, world, vignette]) el.classList.toggle('off', !on);
    },
  };
}

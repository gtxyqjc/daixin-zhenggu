import { swipePower } from '../game/launch';
import { level01 } from '../game/levels/level01';
import { level02 } from '../game/levels/level02';
import { createSession } from '../game/session';
import type { GameEvent, LevelDef, Session, SessionState, StarFlags, WatcherDef } from '../game/types';
import { createStage } from '../scene/stage';
import {
  resumeAudio,
  setSoundEnabled,
  sfx,
  startMusic,
  stopMusic,
  suspendAudio,
  unlockAudio,
  updateAudio,
} from './audio';
import { createCaughtScreen } from './caught';
import { availableStars, isLevelUnlocked, nextWeekLevel, weekLevel } from './catalog';
import { shake } from './dom';
import { createFeedback } from './feedback';
import { cupScorePopup, hitPopup, scorePopup, slowMoScale } from './format';
import { haptics, hapticsSupported, setHapticsEnabled } from './haptics';
import { createHints } from './hints';
import { createHud } from './hud';
import { attachGestures } from './input';
import { createLevelSelect } from './levelSelect';
import { createPauseMenu } from './pauseMenu';
import { createPopups } from './popups';
import { hitRate, type RunSummary } from './report';
import { createResults } from './results';
import { loadSave, persistSave, recordRun, totalStars, type RunOutcome } from './save';
import { createTitle } from './title';
import { createTouchTrail } from './trail';

const LEVELS: Record<string, LevelDef> = { [level01.id]: level01, [level02.id]: level02 };

type Screen = 'title' | 'select' | 'playing' | 'paused' | 'ending' | 'caught' | 'results';

/** Slow-motion bursts: [time scale, real seconds]. */
const SLOW_SCORE: [number, number] = [0.3, 0.6];
const SLOW_NEAR_MISS: [number, number] = [0.3, 0.7];
const SLOW_CAUGHT: [number, number] = [0.25, 1];

/** Real ms between the end of a level and its screen, so the scene's reaction plays out. */
const CAUGHT_DELAY = 1100;
const WON_DELAY = 1500;
const TIME_UP_DELAY = 1700;

interface RunTrack {
  framed: number;
  /** Projectiles that bounced off something before scoring (bank shots). */
  banked: Set<number>;
  recorded: boolean;
}

const randomSeed = (): number => (Math.random() * 2 ** 32) >>> 0;

/**
 * Boots the game: one stage, a session per attempt, gestures, HUD/screens, audio and the frame loop
 * (session.update with slow-mo scaling -> drainEvents -> UI/audio -> stage.render).
 * Flow: title -> level select -> playing <-> paused -> caught | results -> retry / next / back.
 */
export function startApp(): void {
  const canvas = document.querySelector<HTMLCanvasElement>('#stage');
  const fxCanvas = document.querySelector<HTMLCanvasElement>('#fx');
  const uiRoot = document.querySelector<HTMLElement>('#ui');
  if (!canvas || !fxCanvas || !uiRoot) throw new Error('missing #stage, #fx or #ui');
  const ui: HTMLElement = uiRoot;

  installPageGuards();

  let save = loadSave();
  setSoundEnabled(save.sound);
  setHapticsEnabled(save.haptics);

  let level: LevelDef = level01;
  const stage = createStage(canvas, level);
  let session: Session = createSession(level, randomSeed());
  let screen: Screen = 'title';
  let run: RunTrack = { framed: 0, banked: new Set(), recorded: false };
  let endTimer = 0;
  const slow = { t: 0, dur: 0, min: 1 };

  const trail = createTouchTrail(fxCanvas);
  const feedback = createFeedback();
  const hud = createHud(uiRoot, {
    stage,
    onPause: () => pauseGame(),
    onClockOut: () => {
      if (session.clockOut()) haptics.task();
    },
  });
  hud.setVisible(false);
  const hints = createHints(uiRoot, {
    stage,
    isSeen: (id) => save.hints[id],
    markSeen: (id) => {
      save = { ...save, hints: { ...save.hints, [id]: true } };
      persistSave(save);
    },
  });
  const popups = createPopups(uiRoot);

  const title = createTitle(uiRoot, {
    onStart: () => {
      sfx.tap();
      haptics.tap();
      goSelect();
    },
    onToggleSound: () => toggleSound(),
  });
  const levelSelect = createLevelSelect(uiRoot, {
    onPick: (id) => {
      if (!isLevelUnlocked(id, save.unlocked) || !LEVELS[id]) {
        sfx.deny();
        haptics.deny();
        return;
      }
      sfx.punch();
      haptics.tap();
      startLevel(id);
    },
    onBack: () => {
      sfx.back();
      goTitle();
    },
    onLocked: () => {
      sfx.deny();
      haptics.deny();
    },
  });
  const pauseMenu = createPauseMenu(uiRoot, {
    onResume: () => resumeGame(),
    onRestart: () => {
      sfx.tap();
      startLevel(level.id);
    },
    onQuit: () => {
      sfx.back();
      recordLoss();
      goSelect();
    },
    onToggleSound: () => toggleSound(),
    onToggleHaptics: () => {
      save = { ...save, haptics: !save.haptics };
      setHapticsEnabled(save.haptics);
      persistSave(save);
      sfx.toggle(save.haptics);
      haptics.tap();
      refreshSettings();
    },
  });
  const caught = createCaughtScreen(uiRoot, {
    onRetry: () => {
      sfx.punch();
      startLevel(level.id);
    },
    onQuit: () => {
      sfx.back();
      goSelect();
    },
    onStamp: () => {
      sfx.stamp();
      haptics.hit();
    },
  });
  const results = createResults(uiRoot, {
    onRetry: () => {
      sfx.punch();
      startLevel(level.id);
    },
    onNext: () => {
      const next = nextWeekLevel(level.id);
      if (next && LEVELS[next.id] && isLevelUnlocked(next.id, save.unlocked)) startLevel(next.id);
    },
    onNextLocked: () => {
      sfx.deny();
      haptics.deny();
    },
    onQuit: () => {
      sfx.back();
      goSelect();
    },
    onStar: (i, earned) => {
      if (earned) {
        sfx.star(i);
        haptics.star();
      } else {
        sfx.deny();
      }
    },
    onStamp: () => sfx.stamp(),
  });

  const gestures = attachGestures(canvas, {
    pickHoldSpot: (x, y) => {
      const id = stage.pickHoldSpot(x, y);
      return id && (session.getState().holdProgress[id] ?? 0) < 1 ? id : null;
    },
    holdStart: (spotId) => session.holdStart(spotId),
    holdEnd: () => session.holdEnd(),
    aimStart: () => session.aimStart(),
    aimCancel: () => session.aimCancel(),
    throwSwipe: (swipe) => session.throwItem(swipe),
    onPress: (x, y, kind) => trail.press(x, y, kind),
    onDrag: (x, y) => trail.drag(x, y),
    onRelease: (result) => {
      if (result.kind === 'throw') {
        trail.release(result.accepted ? result.stroke : undefined, swipePower(result.swipe));
      } else {
        trail.release();
        if (result.kind === 'weak') {
          const s = session.getState();
          if (s.heldItem !== null) hints.nudge('weak', window.innerWidth / 2, window.innerHeight * 0.72);
        } else if (result.kind === 'tapSpot') {
          const spot = level.holdSpots.find((sp) => sp.id === result.spotId);
          const p = spot && stage.projectToScreen(spot.position);
          if (p) hints.nudge('tapSpot', p.x, p.y);
        }
      }
    },
  });
  gestures.setEnabled(false);

  // ------------------------------------------------------------------------------------------------------------
  // Flow
  // ------------------------------------------------------------------------------------------------------------

  function refreshSettings(): void {
    title.refresh({ sound: save.sound, stars: totalStars(save), maxStars: availableStars() });
    pauseMenu.refresh({ sound: save.sound, haptics: save.haptics, hapticsSupported: hapticsSupported() });
  }

  function toggleSound(): void {
    save = { ...save, sound: !save.sound };
    persistSave(save);
    unlockAudio();
    setSoundEnabled(save.sound);
    sfx.toggle(save.sound);
    refreshSettings();
  }

  function clearEnd(): void {
    window.clearTimeout(endTimer);
    endTimer = 0;
  }

  function hideAllScreens(): void {
    title.hide();
    levelSelect.hide();
    pauseMenu.hide();
    caught.hide();
    results.hide();
  }

  /** Fresh session in its intro phase so the office idles behind menus. */
  function idleSession(): void {
    if (level.id !== level01.id) {
      level = level01;
      stage.setLevel(level01);
    }
    if (session.getState().phase !== 'intro' || session.level.id !== level.id) session = createSession(level, randomSeed());
  }

  function leaveGameplay(): void {
    clearEnd();
    gestures.setEnabled(false);
    hints.stop();
    popups.clear();
    hud.setVisible(false);
    slow.dur = 0;
  }

  function goTitle(): void {
    leaveGameplay();
    idleSession();
    hideAllScreens();
    screen = 'title';
    refreshSettings();
    title.show();
    startMusic();
  }

  function goSelect(): void {
    leaveGameplay();
    idleSession();
    hideAllScreens();
    screen = 'select';
    levelSelect.show(save);
    startMusic();
  }

  function startLevel(id: string): void {
    const def = LEVELS[id];
    if (!def) return;
    leaveGameplay();
    hideAllScreens();
    level = def;
    stage.setLevel(def);
    session = createSession(def, randomSeed());
    session.start();
    run = { framed: 0, banked: new Set(), recorded: false };
    feedback.reset();
    hud.reset(def, session.getState());
    hud.setVisible(true);
    hints.begin(def);
    screen = 'playing';
    gestures.setEnabled(true);
    startMusic();
    const wk = weekLevel(id);
    popups.banner(wk ? `${wk.day} · ${wk.name}` : def.name, '09:00 上班打卡，今天也要好好摸鱼', 'gold');
  }

  function pauseGame(): void {
    if (screen !== 'playing') return;
    gestures.setEnabled(false);
    session.holdEnd();
    session.aimCancel();
    session.pause();
    screen = 'paused';
    refreshSettings();
    pauseMenu.show();
    sfx.tap();
  }

  function resumeGame(): void {
    if (screen !== 'paused') return;
    pauseMenu.hide();
    session.resume();
    screen = 'playing';
    gestures.setEnabled(true);
    sfx.tap();
  }

  function slowMo([min, dur]: [number, number]): void {
    const active = slow.t < slow.dur;
    slow.min = active ? Math.min(slow.min, min) : min;
    slow.dur = Math.max(dur, active ? slow.dur - slow.t : 0);
    slow.t = 0;
  }

  function watcherDef(id: string | null): WatcherDef | undefined {
    return level.watchers.find((w) => w.id === id);
  }

  function summaryOf(state: Readonly<SessionState>, outcome: RunOutcome): RunSummary {
    return {
      outcome,
      stars: state.stars ?? 0,
      nearMisses: state.nearMisses,
      maxSuspicion: state.maxSuspicion,
      throws: state.stats.throws,
      hits: state.stats.binScores + state.stats.targetHits,
      swishes: state.stats.swishes,
      framed: state.stats.framed ?? run.framed,
    };
  }

  /** Folds the run into the save once; returns true when it beat the level's best stars. */
  function record(state: Readonly<SessionState>, outcome: RunOutcome): boolean {
    if (run.recorded) return false;
    run.recorded = true;
    const before = save.levels[level.id]?.bestStars ?? 0;
    const s = summaryOf(state, outcome);
    save = recordRun(
      save,
      {
        levelId: level.id,
        outcome,
        starFlags: state.starFlags,
        nearMisses: s.nearMisses,
        swishes: s.swishes,
        framed: s.framed,
        hitRate: hitRate(s.hits, s.throws),
        maxSuspicion: s.maxSuspicion,
      },
      nextWeekLevel(level.id)?.id ?? null,
    );
    persistSave(save);
    return outcome === 'won' && (save.levels[level.id]?.bestStars ?? 0) > before;
  }

  /** Quitting mid-level still counts as a day at the office. */
  function recordLoss(): void {
    const state = session.getState();
    if (state.phase === 'playing' && state.time > 5) record(state, 'caught');
  }

  function endLevel(outcome: RunOutcome, watcherId: string | null): void {
    if (screen !== 'playing' && screen !== 'paused') return;
    screen = 'ending';
    gestures.setEnabled(false);
    hints.stop();
    clearEnd();
    if (outcome === 'caught') {
      slowMo(SLOW_CAUGHT);
      shake(ui, 10, 500);
      endTimer = window.setTimeout(() => showCaught(watcherId), CAUGHT_DELAY);
    } else if (outcome === 'won') {
      popups.banner('下班！', '打卡成功，带薪摸鱼的一天', 'mint');
      endTimer = window.setTimeout(() => showResults('won'), WON_DELAY);
    } else {
      popups.banner('18:00', '下班时间到了，清单还没做完……', 'coral');
      endTimer = window.setTimeout(() => showResults('timeUp'), TIME_UP_DELAY);
    }
  }

  function showCaught(watcherId: string | null): void {
    const state = session.getState();
    record(state, 'caught');
    hud.setVisible(false);
    hints.stop();
    popups.clear();
    screen = 'caught';
    caught.show(watcherDef(watcherId ?? state.caughtBy), state.clockMin);
  }

  function showResults(outcome: 'won' | 'timeUp'): void {
    const state = session.getState();
    const newBest = record(state, outcome);
    hud.setVisible(false);
    hints.stop();
    popups.clear();
    screen = 'results';
    stopMusic(0.3);
    if (outcome === 'won') sfx.fanfare();
    else sfx.sadTrombone();
    const wk = weekLevel(level.id);
    const flags: StarFlags = outcome === 'won' && state.starFlags ? state.starFlags : [false, false, false];
    results.show({
      outcome,
      day: wk?.day ?? '',
      levelName: wk?.name ?? level.name,
      starFlags: flags,
      starLabels: ['完成清单', `可疑度不过 ${Math.round(level.stars.star2MaxSuspicion * 100)}%`, '隐藏任务'],
      tasks: state.tasks.map((t) => ({ ...t })),
      summary: summaryOf(state, outcome),
      next: nextWeekLevel(level.id),
      newBest,
    });
  }

  // ------------------------------------------------------------------------------------------------------------
  // Events
  // ------------------------------------------------------------------------------------------------------------

  function screenPoint(p: { x: number; y: number; z: number }, dy = 0): { x: number; y: number } {
    const s = stage.projectToScreen(p);
    return s ? { x: s.x, y: s.y + dy } : { x: window.innerWidth / 2, y: window.innerHeight * 0.42 };
  }

  function handleEvents(events: readonly GameEvent[], state: Readonly<SessionState>): void {
    for (const e of events) {
      feedback.onEvent(e);
      hud.onEvent(e, state);
      hints.onEvent(e);
      switch (e.type) {
        case 'projectileBounce':
          if (e.surface !== 'bin') run.banked.add(e.projectileId);
          break;
        case 'binScore': {
          const bin = level.bins.find((b) => b.id === e.binId);
          const p = bin ? screenPoint({ x: bin.base.x, y: bin.base.y + bin.height, z: bin.base.z }, -56) : screenPoint(level.windProbe);
          const cup = bin?.style === 'cup';
          popups.burst(cup ? cupScorePopup(e.rimTouches) : scorePopup(e.rimTouches, run.banked.has(e.projectileId), e.distance), p.x, p.y, e.rimTouches === 0 ? 'xl' : 'lg');
          slowMo(SLOW_SCORE);
          break;
        }
        case 'targetHit': {
          const target = level.targets.find((t) => t.id === e.targetId);
          const p = screenPoint(e.pos, -60);
          popups.burst(hitPopup(target?.kind, target?.label), p.x, p.y, 'lg');
          slowMo(SLOW_SCORE);
          break;
        }
        case 'nearMiss':
          popups.burst({ text: '好险！', sub: e.count > 1 ? `今天第 ${e.count} 次` : '差点被发现', tone: 'gold' }, window.innerWidth / 2, window.innerHeight * 0.36, 'xl');
          slowMo(SLOW_NEAR_MISS);
          break;
        case 'spotted': {
          const w = watcherDef(e.watcherId);
          popups.burst({ text: '被盯上了！', sub: w ? `${w.name}看到你了` : undefined, tone: 'red' }, window.innerWidth / 2, window.innerHeight * 0.3, 'md');
          break;
        }
        case 'framed': {
          run.framed++;
          const blamed = watcherDef(e.blamedWatcherId);
          popups.burst({ text: '嫁祸成功！', sub: blamed ? `${blamed.name}背锅了` : undefined, tone: 'sky' }, window.innerWidth / 2, window.innerHeight * 0.3, 'lg');
          break;
        }
        case 'taskComplete': {
          const task = state.tasks.find((t) => t.id === e.taskId);
          popups.toast(e.hidden ? '隐藏任务达成！' : '整蛊完成', task?.label, e.hidden ? 'sky' : 'gold');
          break;
        }
        case 'allRequiredDone':
          popups.toast('清单全部完成', '可以下班打卡，或者再挑战隐藏任务', 'mint');
          break;
        case 'lunchStart': {
          const away = level.watchers.filter((w) => w.lunch === 'away').map((w) => w.name);
          popups.banner('午休时间', away.length ? `${away.join('、')}出去吃饭了，抓紧！` : '边吃边摸鱼', 'amber');
          break;
        }
        case 'lunchEnd':
          popups.toast('午休结束', '大家都回来了，收敛点', 'amber');
          break;
        case 'clockHour':
          if (e.hour === Math.floor(level.clock.endMin / 60) - 1) popups.toast('还有一小时下班', '抓紧完成清单', 'coral');
          break;
        case 'caught':
          endLevel('caught', e.watcherId);
          break;
        case 'levelComplete':
          endLevel('won', null);
          break;
        case 'timeUp':
          endLevel('timeUp', null);
          break;
        default:
          break;
      }
    }
  }

  // ------------------------------------------------------------------------------------------------------------
  // Page lifecycle and frame loop
  // ------------------------------------------------------------------------------------------------------------

  const onResize = (): void => {
    stage.resize();
    trail.resize();
  };
  window.addEventListener('resize', onResize);
  window.addEventListener('orientationchange', onResize);
  window.visualViewport?.addEventListener('resize', onResize);

  let last = performance.now();
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      pauseGame();
      suspendAudio();
    } else {
      last = performance.now();
      resumeAudio();
    }
  });
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' && e.key !== 'p') return;
    if (screen === 'playing') pauseGame();
    else if (screen === 'paused') resumeGame();
  });

  const frame = (now: number): void => {
    const realDt = Math.min(Math.max((now - last) / 1000, 0), 0.1);
    last = now;
    let scale = 1;
    if (slow.t < slow.dur) {
      slow.t += realDt;
      scale = slowMoScale(slow.t, slow.dur, slow.min);
    }
    session.update(realDt * scale);
    const events = session.drainEvents();
    const state = session.getState();
    if (events.length) handleEvents(events, state);
    if (screen === 'playing' || screen === 'paused' || screen === 'ending') hud.update(state);
    hints.update(state);
    feedback.update(state);
    const looking = state.watchers.some((w) => w.state === 'looking')
      ? 1
      : state.watchers.some((w) => w.state === 'warning')
        ? 0.3
        : 0;
    updateAudio(realDt, {
      playing: (screen === 'playing' || screen === 'ending') && state.phase === 'playing',
      paused: screen === 'paused',
      suspicion: state.suspicion,
      holding: state.hold !== null,
      looking: screen === 'playing' ? looking : 0,
      slowMo: slow.t < slow.dur,
    });
    trail.update(realDt);
    stage.render(state, session.alpha, events);
    requestAnimationFrame(frame);
  };

  refreshSettings();
  title.show();
  requestAnimationFrame((now) => {
    last = now;
    frame(now);
    document.getElementById('boot')?.classList.add('gone');
    window.setTimeout(() => document.getElementById('boot')?.remove(), 700);
  });

}

/** Blocks browser gestures (pull-to-refresh, pinch, double-tap zoom, long-press menus) and unlocks audio. */
function installPageGuards(): void {
  const scrollable = (t: EventTarget | null) => t instanceof Element && !!t.closest('.scrollable');
  document.addEventListener(
    'touchmove',
    (e) => {
      if (!scrollable(e.target) || e.touches.length > 1) e.preventDefault();
    },
    { passive: false },
  );
  for (const type of ['gesturestart', 'gesturechange', 'dblclick', 'contextmenu']) {
    document.addEventListener(type, (e) => e.preventDefault(), { passive: false });
  }
  for (const type of ['pointerdown', 'touchend', 'click', 'keydown']) {
    document.addEventListener(type, unlockAudio, { capture: true, passive: true });
  }
}

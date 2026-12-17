import { THROW_TUNING } from '../game/launch';
import type { GameEvent, SessionState } from '../game/types';
import { sfx, stopMusic } from './audio';
import { haptics } from './haptics';

/** Maps session events (and a few state transitions) to sound effects and vibration. */
export interface Feedback {
  reset(): void;
  onEvent(e: GameEvent): void;
  update(state: Readonly<SessionState>): void;
}

export function createFeedback(): Feedback {
  let reloading = false;

  return {
    reset() {
      reloading = false;
    },
    onEvent(e) {
      switch (e.type) {
        case 'levelStart':
          sfx.punch();
          break;
        case 'throw': {
          const speed = Math.hypot(e.velocity.x, e.velocity.y, e.velocity.z);
          const power = (speed - THROW_TUNING.minLaunchSpeed) / (THROW_TUNING.maxLaunchSpeed - THROW_TUNING.minLaunchSpeed);
          sfx.whoosh(power);
          haptics.throw(power);
          reloading = true;
          break;
        }
        case 'throwRejected':
          if (e.reason !== 'notPlaying') {
            sfx.deny();
            haptics.deny();
          }
          break;
        case 'projectileBounce':
          sfx.bounce(e.surface, e.impactSpeed);
          break;
        case 'binRim':
          sfx.rim(e.impactSpeed);
          haptics.rim();
          break;
        case 'binScore':
          sfx.score(e.rimTouches === 0);
          haptics.score();
          break;
        case 'targetHit':
          sfx.bonk();
          haptics.hit();
          break;
        case 'holdStart':
          sfx.rustle();
          break;
        case 'holdComplete':
          sfx.rustle();
          sfx.burp();
          break;
        case 'noise':
          if (e.source === 'hold') {
            sfx.crunch(true);
            haptics.crunch();
          }
          break;
        case 'poseChange':
          if (e.to === 'working' && e.from === 'holding') sfx.typing(12);
          else if (e.to === 'working' && e.from === 'throwing') sfx.typing(4);
          break;
        case 'watcherWarning':
          sfx.cue(e.cue);
          break;
        case 'watcherAlert':
          sfx.cue('exclaim');
          break;
        case 'watcherLookStart':
          sfx.headTurn();
          break;
        case 'watcherAway':
          sfx.footsteps(true);
          break;
        case 'watcherReturn':
          sfx.footsteps(false);
          break;
        case 'spotted':
          sfx.spotted();
          haptics.spotted();
          break;
        case 'suspicionDanger':
          if (e.rising) sfx.danger(e.threshold);
          break;
        case 'nearMiss':
          sfx.nearMiss();
          haptics.nearMiss();
          break;
        case 'caught':
          stopMusic(0.15);
          sfx.caught();
          haptics.caught();
          break;
        case 'framed':
          sfx.framed();
          break;
        case 'taskComplete':
          sfx.task(e.hidden);
          haptics.task();
          break;
        case 'allRequiredDone':
          sfx.allDone();
          break;
        case 'levelComplete':
          sfx.punch();
          break;
        case 'timeUp':
          sfx.lunchBell();
          break;
        case 'clockHour':
          sfx.tick();
          break;
        case 'lunchStart':
          sfx.lunchBell();
          break;
        case 'lunchEnd':
          sfx.ding();
          break;
        default:
          break;
      }
    },
    update(state) {
      // A fresh paper ball is crumpled into the hand when the reload after a throw finishes.
      if (reloading && state.heldItem !== null) {
        reloading = false;
        if (state.phase === 'playing') sfx.crumple(0.8);
      }
    },
  };
}

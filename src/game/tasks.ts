import type { Emit } from './events';
import type { GameEvent, LevelDef, StarFlags, TaskDef, TaskState } from './types';

/** Event-driven 整蛊清单: advances tasks from binScore / targetHit / holdComplete events. */
export interface TaskTracker {
  /** Every non-hidden task is done. */
  readonly requiredDone: boolean;
  /** Every task, hidden ones included, is done. */
  readonly allDone: boolean;
  /** Feeds one game event; emits taskProgress / taskComplete / allRequiredDone as needed. */
  handle(e: GameEvent, pathT?: Readonly<Record<string, number>>): void;
}

export function initialTaskStates(level: LevelDef): TaskState[] {
  return level.tasks.map((t) => ({
    id: t.id,
    label: t.label,
    kind: t.kind,
    hidden: t.hidden,
    done: false,
    progress: 0,
    target: t.count,
  }));
}

function matches(task: TaskDef, e: GameEvent, pathT?: Readonly<Record<string, number>>): boolean {
  switch (task.kind) {
    case 'binScore':
      if (e.type !== 'binScore' || e.binId !== task.binId) return false;
      if (!task.duringPatrol) return true;
      return (pathT?.[task.duringPatrol] ?? 0) > 0.8;
    case 'hitTarget':
      return e.type === 'targetHit' && e.targetId === task.targetId;
    case 'holdComplete':
      return e.type === 'holdComplete' && e.spotId === task.spotId;
  }
}

export function createTaskTracker(level: LevelDef, states: TaskState[], emit: Emit): TaskTracker {
  let requiredDone = false;
  let allDone = false;

  return {
    get requiredDone() {
      return requiredDone;
    },
    get allDone() {
      return allDone;
    },
    handle(e, pathT) {
      level.tasks.forEach((task, i) => {
        const st = states[i];
        if (st.done || !matches(task, e, pathT)) return;
        st.progress = Math.min(st.target, st.progress + 1);
        emit('taskProgress', { taskId: task.id, progress: st.progress, target: st.target });
        if (st.progress >= st.target) {
          st.done = true;
          emit('taskComplete', { taskId: task.id, hidden: task.hidden });
        }
      });
      if (!requiredDone && states.every((s) => s.hidden || s.done)) {
        requiredDone = true;
        emit('allRequiredDone', {});
      }
      allDone = states.every((s) => s.done);
    },
  };
}

/** Star flags per StarRules: [required done, max suspicion kept low, star-3 tasks done]. */
export function computeStars(level: LevelDef, states: TaskState[], maxSuspicion: number): StarFlags {
  const done = new Set(states.filter((t) => t.done).map((t) => t.id));
  return [
    states.every((s) => s.hidden || s.done),
    maxSuspicion <= level.stars.star2MaxSuspicion,
    level.stars.star3TaskIds.every((id) => done.has(id)),
  ];
}

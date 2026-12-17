import { MIN_WARNING_SEC } from './constants';
import type { LevelDef } from './types';

/** Returns human-readable problems with a level definition (empty array = valid). */
export function validateLevel(level: LevelDef): string[] {
  const problems: string[] = [];

  const ids = (list: { id: string }[], what: string): Set<string> => {
    const set = new Set<string>();
    for (const { id } of list) {
      if (set.has(id)) problems.push(`duplicate ${what} id "${id}"`);
      set.add(id);
    }
    return set;
  };

  ids(level.colliders, 'collider');
  ids(level.decor, 'decor');
  ids(level.fans, 'fan');
  const bins = ids(level.bins, 'bin');
  const watchers = ids(level.watchers, 'watcher');
  const spots = ids(level.holdSpots, 'hold spot');
  const targets = ids(level.targets, 'target');
  const tasks = ids(level.tasks, 'task');

  const { clock } = level;
  if (!(clock.startMin < clock.lunchStartMin && clock.lunchStartMin < clock.lunchEndMin && clock.lunchEndMin < clock.endMin)) {
    problems.push('clock must satisfy start < lunchStart < lunchEnd < end');
  }
  if (level.durationSec <= 0) problems.push('durationSec must be positive');
  if (level.items.kinds.length === 0) problems.push('items.kinds must not be empty');

  for (const t of level.targets) {
    if (t.watcherId !== null && !watchers.has(t.watcherId)) problems.push(`target "${t.id}" references unknown watcher "${t.watcherId}"`);
  }
  for (const w of level.watchers) {
    if (w.lunch === 'away' && w.awayPath.length === 0) problems.push(`watcher "${w.id}" goes away at lunch but has no awayPath`);
    if (w.warningCues.length === 0) problems.push(`watcher "${w.id}" has no warning cues`);
    const { warning, glance } = w.schedule;
    if (warning < MIN_WARNING_SEC || (glance && glance.warning < MIN_WARNING_SEC)) {
      problems.push(`watcher "${w.id}" has a warning shorter than ${MIN_WARNING_SEC}s`);
    }
  }
  for (const beat of level.beats ?? []) {
    const w = level.watchers.find((x) => x.id === beat.watcherId);
    if (!w) {
      problems.push(`${beat.kind} beat references unknown watcher "${beat.watcherId}"`);
    } else if (beat.kind === 'patrol') {
      if (beat.toWaypoint < 0 || beat.toWaypoint >= w.awayPath.length) problems.push(`patrol of "${w.id}" has no waypoint ${beat.toWaypoint}`);
      if (beat.warning < MIN_WARNING_SEC) problems.push(`patrol of "${w.id}" has a warning shorter than ${MIN_WARNING_SEC}s`);
    } else if (!(beat.fromMin < beat.toMin && beat.busyScale > 0)) {
      problems.push(`pace beat of "${w.id}" needs fromMin < toMin and busyScale > 0`);
    }
  }
  for (const task of level.tasks) {
    if (task.count < 1) problems.push(`task "${task.id}" needs count >= 1`);
    if (task.kind === 'binScore' && !bins.has(task.binId)) problems.push(`task "${task.id}" references unknown bin "${task.binId}"`);
    if (task.kind === 'hitTarget' && !targets.has(task.targetId)) problems.push(`task "${task.id}" references unknown target "${task.targetId}"`);
    if (task.kind === 'holdComplete' && !spots.has(task.spotId)) problems.push(`task "${task.id}" references unknown hold spot "${task.spotId}"`);
  }
  if (!level.tasks.some((t) => !t.hidden)) problems.push('level needs at least one required task');
  for (const id of level.stars.star3TaskIds) {
    if (!tasks.has(id)) problems.push(`star3TaskIds references unknown task "${id}"`);
  }

  return problems;
}

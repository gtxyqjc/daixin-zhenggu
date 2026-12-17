import type { GameEventMap, GameEventType } from './types';

/** Queues a game event stamped with the current sim time (see `createSession`). */
export type Emit = <K extends GameEventType>(type: K, payload: GameEventMap[K]) => void;

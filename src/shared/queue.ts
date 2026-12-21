import type { QueueState, RepeatMode } from './types';

export type Rng = () => number;

export function createEmptyQueue(shuffle = false, repeat: RepeatMode = 'off'): QueueState {
  return { items: [], order: [], pos: -1, shuffle, repeat };
}

function identityOrder(length: number): number[] {
  return Array.from({ length }, (_, i) => i);
}

export function shuffled<T>(input: readonly T[], rng: Rng = Math.random): T[] {
  const arr = input.slice();
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function currentTrackId(queue: QueueState): string | null {
  if (queue.pos < 0 || queue.pos >= queue.order.length) return null;
  const itemIndex = queue.order[queue.pos];
  return queue.items[itemIndex] ?? null;
}

export function currentItemIndex(queue: QueueState): number | null {
  if (queue.pos < 0 || queue.pos >= queue.order.length) return null;
  return queue.order[queue.pos] ?? null;
}

export function upcomingTrackIds(queue: QueueState): string[] {
  if (queue.pos < 0) return [];
  return queue.order.slice(queue.pos + 1).map((i) => queue.items[i]).filter((id): id is string => typeof id === 'string');
}

export function queuedEntryIds(queue: QueueState): string[] {
  return queue.order.map((i) => queue.items[i]).filter((id): id is string => typeof id === 'string');
}

export interface MakeQueueOptions {
  startId?: string | null;
  startIndex?: number | null;
  shuffle?: boolean;
  repeat?: RepeatMode;
  rng?: Rng;
}

/**
 * Replaces the queue with a new list. In shuffle mode the optionally chosen start
 * track plays first, and everything else is shuffled after it. Without a start
 * track the whole list is shuffled.
 */
export function makeQueue(trackIds: readonly string[], options: MakeQueueOptions = {}): QueueState {
  const items = trackIds.slice();
  const shuffle = Boolean(options.shuffle);
  const repeat = options.repeat ?? 'off';
  if (items.length === 0) return createEmptyQueue(shuffle, repeat);

  const rng = options.rng ?? Math.random;
  const explicitIndex = options.startIndex ?? null;
  const requestedIndex =
    explicitIndex !== null
      ? explicitIndex
      : options.startId != null
        ? items.indexOf(options.startId)
        : -1;
  const hasRequested = requestedIndex >= 0 && requestedIndex < items.length;

  if (!shuffle) {
    const pos = hasRequested ? requestedIndex : 0;
    return { items, order: identityOrder(items.length), pos, shuffle: false, repeat };
  }

  const all = identityOrder(items.length);
  if (hasRequested) {
    const rest = all.filter((i) => i !== requestedIndex);
    return { items, order: [requestedIndex, ...shuffled(rest, rng)], pos: 0, shuffle: true, repeat };
  }
  return { items, order: shuffled(all, rng), pos: 0, shuffle: true, repeat };
}

/**
 * Toggles shuffle while preserving the currently playing track. Enabling shuffle
 * keeps already played tracks in place and shuffles the not-yet-played items.
 */
export function toggleShuffle(queue: QueueState, rng: Rng = Math.random): QueueState {
  if (queue.order.length === 0) return { ...queue, shuffle: !queue.shuffle, pos: -1 };

  if (queue.shuffle) {
    const currentItem = queue.order[queue.pos] ?? 0;
    return {
      ...queue,
      shuffle: false,
      order: identityOrder(queue.items.length),
      pos: currentItem
    };
  }

  const history = queue.order.slice(0, queue.pos + 1);
  const used = new Set(history);
  const remaining = identityOrder(queue.items.length).filter((i) => !used.has(i));
  return {
    ...queue,
    shuffle: true,
    order: [...history, ...shuffled(remaining, rng)],
    pos: queue.pos
  };
}

export function setRepeat(queue: QueueState, repeat: RepeatMode): QueueState {
  return { ...queue, repeat };
}

export interface AdvanceResult {
  state: QueueState;
  /** A different track became current. */
  trackChanged: boolean;
  /** Reached the end and there is nothing to play. */
  ended: boolean;
  /** Repeat-one: replay the same track from the start. */
  restart: boolean;
}

export function nextTrack(queue: QueueState, options: { ended?: boolean; rng?: Rng } = {}): AdvanceResult {
  const ended = Boolean(options.ended);
  const rng = options.rng ?? Math.random;

  if (queue.order.length === 0 || queue.pos < 0) {
    return { state: queue, trackChanged: false, ended: true, restart: false };
  }

  if (ended && queue.repeat === 'one') {
    return { state: queue, trackChanged: false, ended: false, restart: true };
  }

  if (queue.pos + 1 < queue.order.length) {
    return { state: { ...queue, pos: queue.pos + 1 }, trackChanged: true, ended: false, restart: false };
  }

  if (queue.repeat === 'all') {
    const previousItem = queue.order[queue.pos];
    if (queue.shuffle && queue.items.length > 1) {
      let order = shuffled(identityOrder(queue.items.length), rng);
      if (order[0] === previousItem) {
        [order[0], order[1]] = [order[1], order[0]];
      }
      return { state: { ...queue, order, pos: 0 }, trackChanged: true, ended: false, restart: false };
    }
    const order = identityOrder(queue.items.length);
    return { state: { ...queue, order, pos: 0 }, trackChanged: true, ended: false, restart: false };
  }

  return { state: queue, trackChanged: false, ended: true, restart: false };
}

export function prevTrack(queue: QueueState): AdvanceResult {
  if (queue.order.length === 0 || queue.pos < 0) {
    return { state: queue, trackChanged: false, ended: true, restart: false };
  }
  if (queue.pos > 0) {
    return { state: { ...queue, pos: queue.pos - 1 }, trackChanged: true, ended: false, restart: false };
  }
  if (queue.repeat === 'all' && queue.order.length > 1) {
    return { state: { ...queue, pos: queue.order.length - 1 }, trackChanged: true, ended: false, restart: false };
  }
  return { state: queue, trackChanged: false, ended: false, restart: false };
}

export function addToQueue(
  queue: QueueState,
  ids: readonly string[],
  position: 'next' | 'end',
  rng: Rng = Math.random
): QueueState {
  if (ids.length === 0) return queue;
  const base = queue.items.length;
  const items = [...queue.items, ...ids];
  const newIndices = ids.map((_, i) => base + i);

  if (queue.order.length === 0 || queue.pos < 0) {
    const order = queue.shuffle && position === 'end' ? shuffled(newIndices, rng) : newIndices;
    return { ...queue, items, order, pos: 0 };
  }

  const order =
    position === 'next'
      ? [...queue.order.slice(0, queue.pos + 1), ...newIndices, ...queue.order.slice(queue.pos + 1)]
      : [...queue.order, ...newIndices];
  return { ...queue, items, order };
}

export interface RemoveResult {
  state: QueueState;
  removedCurrent: boolean;
  /** The queue has no current track anymore. */
  empty: boolean;
}

/** Removes an entry by its position in the play order. */
export function removeQueueAt(queue: QueueState, orderPos: number): RemoveResult {
  if (orderPos < 0 || orderPos >= queue.order.length) {
    return { state: queue, removedCurrent: false, empty: queue.order.length === 0 };
  }

  const removedItem = queue.order[orderPos];
  const newOrder = queue.order
    .filter((_, i) => i !== orderPos)
    .map((itemIndex) => (itemIndex > removedItem ? itemIndex - 1 : itemIndex));
  const items = queue.items.filter((_, i) => i !== removedItem);
  const removedCurrent = orderPos === queue.pos;

  if (newOrder.length === 0) {
    return { state: { ...queue, items: [], order: [], pos: -1 }, removedCurrent, empty: true };
  }

  let pos = queue.pos;
  if (orderPos < queue.pos) pos = queue.pos - 1;
  else if (removedCurrent) pos = queue.pos;
  if (pos >= newOrder.length) pos = newOrder.length - 1;
  if (pos < 0) pos = 0;

  return { state: { ...queue, items, order: newOrder, pos }, removedCurrent, empty: false };
}

/** Removes every entry except the currently playing one. */
export function clearQueue(queue: QueueState): QueueState {
  const current = currentTrackId(queue);
  if (!current) return { ...queue, items: [], order: [], pos: -1 };
  return { ...queue, items: [current], order: [0], pos: 0 };
}

/**
 * Drops entries that reference unknown tracks while preserving the current
 * track when it still exists. If the current track disappeared, the next valid
 * upcoming entry becomes current (or the nearest previous one).
 */
export function sanitizeQueue(queue: QueueState, validIds: ReadonlySet<string>): QueueState {
  if (queue.order.length === 0) return { ...queue, items: [], order: [], pos: -1 };

  const oldPos = queue.pos;
  const entries: Array<{ id: string; originalPos: number }> = [];
  queue.order.forEach((itemIndex, originalPos) => {
    const id = queue.items[itemIndex];
    if (id && validIds.has(id)) entries.push({ id, originalPos });
  });
  if (entries.length === 0) return { ...queue, items: [], order: [], pos: -1 };

  const items = entries.map((e) => e.id);
  const order = entries.map((_, i) => i);
  let pos = entries.findIndex((e) => e.originalPos === oldPos);
  if (pos === -1) {
    const next = entries.find((e) => e.originalPos > oldPos);
    if (next) {
      pos = entries.indexOf(next);
    } else {
      const before = [...entries].reverse().find((e) => e.originalPos < oldPos);
      pos = before ? entries.indexOf(before) : 0;
    }
  }
  return { ...queue, items, order, pos };
}

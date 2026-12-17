import type { WeatherId } from '../contracts/weather';

/**
 * Roving radio navigation: returns the index to move to for a key, or null when the key is not handled.
 * Arrow keys wrap, Home/End jump.
 */
export function nextIndex(key: string, index: number, count: number): number | null {
  if (count <= 0) return null;
  switch (key) {
    case 'ArrowRight':
    case 'ArrowDown':
      return (index + 1) % count;
    case 'ArrowLeft':
    case 'ArrowUp':
      return (index - 1 + count) % count;
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
    default:
      return null;
  }
}

/** Single tab stop: only the checked radio (or the first when nothing matches) is tabbable. */
export function tabIndexFor(index: number, selected: number): 0 | -1 {
  const stop = selected >= 0 ? selected : 0;
  return index === stop ? 0 : -1;
}

/** Announce only a real change of target that happened while the animation was not paused. */
export function announcement(prev: WeatherId | null, next: WeatherId, paused: boolean): string | null {
  if (prev === null || prev === next || paused) return null;
  return `Weather changed to ${next}`;
}

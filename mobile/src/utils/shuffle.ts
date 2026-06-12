/**
 * Fisher–Yates shuffle returning a new array, never mutating the input.
 *
 * When the input has 2+ items the result is guaranteed to differ from
 * the input order — a "randomize" button that lands on the identical
 * permutation (50% odds on a 2-item list) reads as a dead button.
 */
export function shuffleDifferent<T>(items: T[]): T[] {
  if (items.length < 2) return [...items];
  const next = [...items];
  for (let i = next.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [next[i], next[j]] = [next[j], next[i]];
  }
  if (next.every((item, i) => item === items[i])) {
    [next[0], next[1]] = [next[1], next[0]];
  }
  return next;
}

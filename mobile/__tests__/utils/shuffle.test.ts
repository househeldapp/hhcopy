import { shuffleDifferent } from '../../src/utils/shuffle';

describe('shuffleDifferent', () => {
  it('returns a permutation of the input (same members, same length)', () => {
    const input = ['a', 'b', 'c', 'd', 'e'];
    const result = shuffleDifferent(input);
    expect(result).toHaveLength(input.length);
    expect([...result].sort()).toEqual([...input].sort());
  });

  it('never returns the identical order for 2+ items', () => {
    // 2-item lists are the worst case (50% identity per roll) — run many
    // trials to exercise the identity-permutation fallback.
    const input = ['a', 'b'];
    for (let i = 0; i < 50; i++) {
      expect(shuffleDifferent(input)).not.toEqual(input);
    }
  });

  it('does not mutate the input array', () => {
    const input = ['a', 'b', 'c'];
    const snapshot = [...input];
    shuffleDifferent(input);
    expect(input).toEqual(snapshot);
  });

  it('passes through empty and single-item arrays as copies', () => {
    expect(shuffleDifferent([])).toEqual([]);
    const single = ['only'];
    const result = shuffleDifferent(single);
    expect(result).toEqual(['only']);
    expect(result).not.toBe(single);
  });
});

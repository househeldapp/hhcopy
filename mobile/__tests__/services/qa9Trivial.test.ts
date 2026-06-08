/**
 * QA-9 PR-6 trivial batch — guards for the preset catalog (#12) and the
 * auto-payout default (#16).
 */
import { choreTemplates } from '../../src/mocks/choreTemplates';
import { useAllowanceStore } from '../../src/stores/allowanceStore';

describe('QA-9 #12 — preset catalog', () => {
  const names = Object.values(choreTemplates)
    .flat()
    .map(t => t.name);

  // Bryson catalog overhaul: the AM/PM splits persist; "Change Kitty Litter"
  // was superseded by Bryson's "Scoop Litter Box" / "Empty Litter Box".
  it('splits Walk Dog / Feed Pet into AM/PM and has litter-box chores', () => {
    expect(names).toEqual(
      expect.arrayContaining([
        'Walk Dog (AM)',
        'Walk Dog (PM)',
        'Feed Pet (AM)',
        'Feed Pet (PM)',
        'Scoop Litter Box',
        'Empty Litter Box',
      ])
    );
  });

  it('removes the un-split originals', () => {
    expect(names).not.toContain('Walk Dog');
    expect(names).not.toContain('Feed Pet');
  });
});

describe('QA-9 #16 — auto-payout default', () => {
  it('defaults ON for a new/unconfigured household', () => {
    expect(useAllowanceStore.getState().config.autoPayout).toBe(true);
  });
});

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

  it('splits Walk Dog / Feed Pet into AM/PM and adds Change Kitty Litter', () => {
    expect(names).toEqual(
      expect.arrayContaining([
        'Walk Dog (AM)',
        'Walk Dog (PM)',
        'Feed Pet (AM)',
        'Feed Pet (PM)',
        'Change Kitty Litter',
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

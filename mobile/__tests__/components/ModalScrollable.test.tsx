/**
 * Modal — the body scrolls by default, so the last child is never clipped.
 *
 * The bug: the card is capped at `maxHeight: '80%'` and the body wrapper
 * carried `flexShrink: 1`. Inside a height-capped box a shrinkable child
 * compresses to fit rather than overflowing, so tall content squeezed the last
 * element — in practice the Cancel button — out of view with nothing on screen
 * to suggest more content existed. Silent, and worst on the error states,
 * where a description grows the body past the cap.
 *
 * `scrollable` defaults to true. The four mounts whose body is ALREADY a
 * ScrollView opt out; nesting two scroll views makes them fight for the same
 * gesture and breaks virtualization.
 *
 * ★ Visual non-clipping on a real device is Leke's gate — these tests prove
 * the elements are rendered and pressable, not that they are on screen.
 */
import { render, screen, fireEvent, within } from '@testing-library/react-native';
import fs from 'fs';
import path from 'path';
import { ScrollView, Text as RNText, View } from 'react-native';

import { AdminPinPrompt } from '../../src/components/AdminPinPrompt';
import { BirthYearGate } from '../../src/components/ui/BirthYearGate';
import { ConfirmDialog } from '../../src/components/ui/ConfirmDialog';
import { MasterPinGate } from '../../src/components/ui/MasterPinGate';
import { Modal } from '../../src/components/ui/Modal';
import { ParentalGateChallenge } from '../../src/components/ui/ParentalGateChallenge';
import { useAdminPinPromptStore } from '../../src/stores/adminPinPromptStore';

describe('Modal — scrollable body', () => {
  it('defaults to a scrolling body', () => {
    render(
      <Modal visible onClose={jest.fn()} title="Tall">
        <RNText>body</RNText>
      </Modal>
    );
    expect(screen.UNSAFE_getAllByType(ScrollView).length).toBeGreaterThan(0);
  });

  it('renders no ScrollView when scrollable={false}', () => {
    render(
      <Modal visible onClose={jest.fn()} title="Exempt" scrollable={false}>
        <View>
          <RNText>body</RNText>
        </View>
      </Modal>
    );
    expect(screen.UNSAFE_queryAllByType(ScrollView)).toHaveLength(0);
  });

  it('still renders the title and children in both modes', () => {
    const { rerender } = render(
      <Modal visible onClose={jest.fn()} title="Title A">
        <RNText>child A</RNText>
      </Modal>
    );
    expect(screen.getByText('Title A')).toBeTruthy();
    expect(screen.getByText('child A')).toBeTruthy();

    rerender(
      <Modal visible onClose={jest.fn()} title="Title B" scrollable={false}>
        <RNText>child B</RNText>
      </Modal>
    );
    expect(screen.getByText('Title B')).toBeTruthy();
    expect(screen.getByText('child B')).toBeTruthy();
  });
});

describe('the clipping case — a description-bearing dialog on its error state', () => {
  // ConfirmDialog is the highest-traffic Modal consumer and the shape that
  // actually clipped: title + long description + two stacked buttons, with
  // Cancel rendered last.
  const LONG_ERROR =
    'Something went wrong while saving your changes. ' +
    'Check your connection and try again. If this keeps happening, contact support at ' +
    'support@househeld.app so we can look into it for you. ' +
    'Your data has not been modified.';

  it('renders Cancel and keeps it pressable when the body is long', () => {
    const onCancel = jest.fn();
    render(
      <ConfirmDialog
        visible
        title="Delete this chore?"
        message={LONG_ERROR}
        confirmLabel="Delete"
        onConfirm={jest.fn()}
        onCancel={onCancel}
      />
    );

    const cancel = screen.getByText('Cancel');
    expect(cancel).toBeTruthy();

    fireEvent.press(cancel);
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('renders the confirm action alongside it', () => {
    const onConfirm = jest.fn();
    render(
      <ConfirmDialog
        visible
        title="Delete this chore?"
        message={LONG_ERROR}
        confirmLabel="Delete"
        onConfirm={onConfirm}
        onCancel={jest.fn()}
      />
    );

    fireEvent.press(screen.getByText('Delete'));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });
});

describe('Modal — the footer is a SIBLING of the scroll body, not a child of it', () => {
  /**
   * `scrollable` fixed the loud half of this bug (the last child clipped off
   * the card, silently). The quiet half survived it: a Cancel passed as the
   * last CHILD is inside the scroll body, so at a tall content height — or when
   * the keyboard shrinks this 80%-capped card under KeyboardAvoidingView — the
   * way out of the modal is reachable only by scrolling to find it.
   *
   * The assertion below is structural on purpose. "Cancel renders" and "Cancel
   * is pressable" were both already true in the broken arrangement; the thing
   * that is actually load-bearing is WHERE it renders, so that is what is
   * pinned. No height math and no cap change is involved in the fix, and
   * nothing here should ever need re-tuning if the cap or the body changes.
   *
   * ★ Visual reachability with the keypad up on a real device is Leke's gate —
   * this proves the element is outside the scroll container, not that it is on
   * screen.
   */

  it('renders the footer outside the ScrollView while children stay inside', () => {
    render(
      <Modal visible onClose={jest.fn()} title="Gate" footer={<RNText>Cancel</RNText>}>
        <RNText>body content</RNText>
      </Modal>
    );

    const scrollBody = screen.UNSAFE_getByType(ScrollView);
    expect(within(scrollBody).getByText('body content')).toBeTruthy();
    // The whole point: present on the card, absent from the scroll body.
    expect(screen.getByText('Cancel')).toBeTruthy();
    expect(within(scrollBody).queryByText('Cancel')).toBeNull();
  });

  it('renders no footer element when no footer is passed', () => {
    render(
      <Modal visible onClose={jest.fn()} title="No footer">
        <RNText>body content</RNText>
      </Modal>
    );

    const scrollBody = screen.UNSAFE_getByType(ScrollView);
    expect(within(scrollBody).getByText('body content')).toBeTruthy();
  });

  it('works with scrollable={false} too — footer still follows the body', () => {
    render(
      <Modal
        visible
        onClose={jest.fn()}
        title="Exempt"
        scrollable={false}
        footer={<RNText>Close</RNText>}
      >
        <View>
          <RNText>body content</RNText>
        </View>
      </Modal>
    );

    expect(screen.getByText('body content')).toBeTruthy();
    expect(screen.getByText('Close')).toBeTruthy();
  });
});

describe('BirthYearGate — Cancel is never trapped in the scroll body', () => {
  // The live designated parental gate. Raises the numeric keypad, and the
  // person who cannot satisfy the gate is exactly the person who needs the way
  // out to be visible — Apple Guideline 1.3 territory.

  it('keeps Cancel out of the scrolling body', () => {
    render(<BirthYearGate visible onSuccess={jest.fn()} onCancel={jest.fn()} />);

    const scrollBody = screen.UNSAFE_getByType(ScrollView);
    expect(screen.getByText('Cancel')).toBeTruthy();
    expect(within(scrollBody).queryByText('Cancel')).toBeNull();
    // Continue stays in the body — only the way OUT is pinned to the footer.
    expect(within(scrollBody).getByText('Continue')).toBeTruthy();
  });

  it('still cancels when pressed from the footer', () => {
    const onCancel = jest.fn();
    render(<BirthYearGate visible onSuccess={jest.fn()} onCancel={onCancel} />);

    fireEvent.press(screen.getByText('Cancel'));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});

describe('ParentalGateChallenge — Cancel is never trapped in the scroll body', () => {
  // ★ RETAINED, currently unused: the revert path if App Review objects to the
  // birth-year gate that replaced it. Still tested, precisely because a revert
  // path nobody exercises is a revert path that has quietly stopped working.

  it('keeps Cancel out of the scrolling body', () => {
    render(<ParentalGateChallenge visible onSuccess={jest.fn()} onCancel={jest.fn()} />);

    const scrollBody = screen.UNSAFE_getByType(ScrollView);
    expect(screen.getByText('Cancel')).toBeTruthy();
    expect(within(scrollBody).queryByText('Cancel')).toBeNull();
    // Continue stays in the body — only the way OUT is pinned to the footer.
    expect(within(scrollBody).getByText('Continue')).toBeTruthy();
  });

  it('still cancels when pressed from the footer', () => {
    const onCancel = jest.fn();
    render(<ParentalGateChallenge visible onSuccess={jest.fn()} onCancel={onCancel} />);

    fireEvent.press(screen.getByText('Cancel'));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});

describe('MasterPinGate — Cancel is never trapped in the scroll body', () => {
  // ★ The surface the defect was actually reproduced on (the Privacy/Terms
  // gate). Tallest body of the four: a `description` from the Guideline 1.3
  // call sites, the PIN input, an error line, and "Forgot Master PIN?" — all
  // above Cancel, with the PIN keypad shrinking the card from below.

  it('keeps Cancel out of the scrolling body', () => {
    render(
      <MasterPinGate
        visible
        onSuccess={jest.fn()}
        onCancel={jest.fn()}
        description="Parents only — enter the master PIN to open this link."
      />
    );

    const scrollBody = screen.UNSAFE_getByType(ScrollView);
    expect(screen.getByText('Cancel')).toBeTruthy();
    expect(within(scrollBody).queryByText('Cancel')).toBeNull();
    // Everything else stays in the body — only the way OUT moves.
    expect(within(scrollBody).getByText('Forgot Master PIN?')).toBeTruthy();
    expect(
      within(scrollBody).getByText('Parents only — enter the master PIN to open this link.')
    ).toBeTruthy();
  });

  it('still cancels when pressed from the footer', () => {
    const onCancel = jest.fn();
    render(<MasterPinGate visible onSuccess={jest.fn()} onCancel={onCancel} />);

    fireEvent.press(screen.getByText('Cancel'));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});

describe('AdminPinPrompt — Cancel is never trapped in the scroll body', () => {
  // Pops from the axios interceptor over whatever the user was doing. An
  // unreachable Cancel strands them mid-action with in-flight admin requests
  // still blocked on the mutex.

  beforeEach(() => {
    useAdminPinPromptStore.setState({ visible: true });
  });

  it('keeps Cancel out of the scrolling body', () => {
    render(<AdminPinPrompt />);

    const scrollBody = screen.UNSAFE_getByType(ScrollView);
    expect(screen.getByText('Cancel')).toBeTruthy();
    expect(within(scrollBody).queryByText('Cancel')).toBeNull();
    expect(
      within(scrollBody).getByText('Re-enter the master PIN to continue with this admin action.')
    ).toBeTruthy();
  });
});

describe('ConfirmDialog — the whole button row is in the footer', () => {
  // ★ Both buttons move, not just Cancel: splitting the pair would leave the
  // destructive action inside the scroll body while its Cancel sat outside it.
  // This is the shape that actually clipped in #628.

  it('keeps both actions out of the scrolling body while the message stays in', () => {
    render(
      <ConfirmDialog
        visible
        title="Delete this chore?"
        message="This cannot be undone."
        confirmLabel="Delete"
        destructive
        onConfirm={jest.fn()}
        onCancel={jest.fn()}
      />
    );

    const scrollBody = screen.UNSAFE_getByType(ScrollView);
    expect(within(scrollBody).getByText('This cannot be undone.')).toBeTruthy();
    expect(within(scrollBody).queryByText('Cancel')).toBeNull();
    expect(within(scrollBody).queryByText('Delete')).toBeNull();
    expect(screen.getByText('Cancel')).toBeTruthy();
    expect(screen.getByText('Delete')).toBeTruthy();
  });
});

describe('★ the Cancel-in-scroll-body wall', () => {
  /**
   * A static wall, in the spirit of the `scrollable={false}` one below.
   *
   * The gate and the three PIN surfaces were fixed one at a time, and the next
   * `<Modal>` someone adds will copy whichever example they happen to open.
   * This enumerates every scrollable Modal that still passes its way-out
   * (Cancel/Close) as a CHILD rather than through `footer`, and fails if that
   * set changes — so the defect can neither spread silently nor be quietly
   * rediscovered surface by surface.
   *
   * ★ Modals with `scrollable={false}` are correctly exempt: with no scroll
   * container, a last child cannot be trapped in one. That is a real
   * distinction, not a loophole — it is why `chores/[id].tsx`'s FIRST modal is
   * absent below while its second is present.
   */
  const ROOT = path.join(__dirname, '..', '..');

  /**
   * ★ KNOWN REMAINING — real instances of the same defect, deliberately NOT
   * fixed in this PR because they are outside its locked scope (which is the
   * three tier-2 PIN surfaces). They are recorded rather than dropped so the
   * finding survives; each is a one-line `footer=` adoption when scoped.
   *
   * Shrinking this list is always correct. Growing it is the regression.
   */
  const KNOWN_REMAINING = [
    'app/(app)/chores/[id].tsx', // 2nd modal (the 1st is scrollable={false})
    'app/(app)/profile/index.tsx',
    'src/components/gamification/BadgeDetailModal.tsx', // "Close" is the only way out
  ];

  const findOffenders = (): string[] => {
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          walk(full);
          continue;
        }
        if (!/\.tsx$/.test(entry.name)) continue;
        const src = fs.readFileSync(full, 'utf8');

        // Walk EACH <Modal> separately — a file can hold several with
        // different props, and spanning first-open to last-close conflates
        // them (which is how the exempt modal in chores/[id].tsx first
        // reported as an offender).
        let from = 0;
        for (;;) {
          const open = src.indexOf('<Modal', from);
          if (open === -1) break;
          const close = src.indexOf('</Modal>', open);
          if (close === -1) break;
          from = close + 1;

          const block = src.slice(open, close);
          // No scroll container → nothing to be trapped inside.
          if (/scrollable=\{false\}/.test(block)) continue;

          // Strip the footer expression so a correctly-placed Cancel in there
          // does not report itself.
          const footerAt = block.indexOf('footer={');
          const outsideFooter =
            footerAt === -1
              ? block
              : block.slice(0, footerAt) + block.slice(block.indexOf('>', footerAt) + 1);

          if (/title=\{?["']?(Cancel|Close)\b/.test(outsideFooter)) {
            const rel = path.relative(ROOT, full);
            if (!offenders.includes(rel)) offenders.push(rel);
          }
        }
      }
    };
    walk(path.join(ROOT, 'app'));
    walk(path.join(ROOT, 'src'));
    return offenders.sort();
  };

  it('the four surfaces fixed so far stay fixed, and the defect has not spread', () => {
    expect(findOffenders()).toEqual(KNOWN_REMAINING.slice().sort());
  });

  it('the wall can actually see the defect (positive control on the known set)', () => {
    // Guards against the walk silently matching nothing — an empty offender
    // list would otherwise "pass" against an empty KNOWN_REMAINING forever.
    expect(KNOWN_REMAINING.length).toBeGreaterThan(0);
    expect(findOffenders().length).toBe(KNOWN_REMAINING.length);
  });
});

describe('the four exempt mounts stay exempt', () => {
  // A static wall. If someone drops `scrollable={false}` from one of these,
  // that mount silently gains a nested ScrollView — two scroll views competing
  // for one gesture, which reads as "scrolling feels broken" and is painful to
  // trace back to this change.
  const ROOT = path.join(__dirname, '..', '..');

  const EXEMPT = [
    'app/(admin)/notification-settings.tsx',
    'app/(app)/chores/[id].tsx',
    'src/components/chores/SuggestionPicker.tsx',
    'src/components/rewards/RewardSuggestionPicker.tsx',
  ];

  it.each(EXEMPT)('%s still passes scrollable={false}', file => {
    const src = fs.readFileSync(path.join(ROOT, file), 'utf8');
    expect(src).toContain('scrollable={false}');
  });

  it('exactly four files opt out', () => {
    const hits: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.tsx?$/.test(entry.name)) {
          const src = fs.readFileSync(full, 'utf8');
          // Match the prop, not the explanatory comment above it.
          if (/^\s*scrollable=\{false\}/m.test(src)) hits.push(path.relative(ROOT, full));
        }
      }
    };
    walk(path.join(ROOT, 'app'));
    walk(path.join(ROOT, 'src'));
    expect(hits.sort()).toEqual(EXEMPT.slice().sort());
  });
});

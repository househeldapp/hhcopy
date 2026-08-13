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

import { ConfirmDialog } from '../../src/components/ui/ConfirmDialog';
import { Modal } from '../../src/components/ui/Modal';
import { ParentalGateChallenge } from '../../src/components/ui/ParentalGateChallenge';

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

describe('ParentalGateChallenge — Cancel is never trapped in the scroll body', () => {
  // The gate that motivated the footer prop. It raises the numeric keypad, and
  // the user least able to answer a multiplication question is exactly the user
  // who most needs Cancel to be visible — Apple Guideline 1.3 territory.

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

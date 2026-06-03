/**
 * QA-7 PR-C hotfix (Bug 1) — RewardVisual shows the custom image when a
 * reward has one, and falls back to the emoji icon otherwise. Reward lists
 * previously rendered only the emoji, so uploaded images never appeared.
 */
import { render, screen } from '@testing-library/react-native';

import { RewardVisual } from '../../src/components/rewards/RewardVisual';

describe('RewardVisual', () => {
  it('renders the signed image when imageUrl is present', () => {
    render(<RewardVisual imageUrl="https://signed/x.jpg?sig=abc" icon="🎁" size={36} />);
    expect(screen.getByTestId('reward-visual-image')).toBeTruthy();
    // The emoji fallback is NOT rendered when an image is present.
    expect(screen.queryByText('🎁')).toBeNull();
  });

  it('falls back to the emoji icon when there is no image', () => {
    render(<RewardVisual imageUrl={null} icon="🍿" size={36} />);
    expect(screen.getByText('🍿')).toBeTruthy();
    expect(screen.queryByTestId('reward-visual-image')).toBeNull();
  });

  it('renders neither image nor emoji when both are absent (gift fallback)', () => {
    render(<RewardVisual imageUrl={null} icon={null} size={36} />);
    expect(screen.queryByTestId('reward-visual-image')).toBeNull();
  });
});

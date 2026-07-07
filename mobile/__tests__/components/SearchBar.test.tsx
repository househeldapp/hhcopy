/**
 * Componentize follow-up — SearchBar optional icon props.
 * The defaults are a backward-compat guarantee: call sites that pass no
 * icon props (the three admin index screens) must render exactly the
 * pre-change icon (search / 18 / textTertiary). Rewards passes its own
 * treatment (search-outline / 20 / textSecondary) for 1:1 parity with the
 * inline input it replaces.
 */
import { render, screen, fireEvent } from '@testing-library/react-native';
import { Ionicons } from '@expo/vector-icons';

import { SearchBar } from '../../src/components/ui/SearchBar';
import { Colors } from '../../src/constants';

describe('SearchBar icon props', () => {
  it('renders the pre-change default icon when no icon props are passed (admin parity)', () => {
    const { UNSAFE_getAllByType } = render(
      <SearchBar value="" onChangeText={jest.fn()} placeholder="Search chores..." />
    );
    const icon = UNSAFE_getAllByType(Ionicons)[0];
    expect(icon.props.name).toBe('search');
    expect(icon.props.size).toBe(18);
    expect(icon.props.color).toBe(Colors.textTertiary);
  });

  it('renders the passed icon treatment (rewards parity)', () => {
    const { UNSAFE_getAllByType } = render(
      <SearchBar
        value=""
        onChangeText={jest.fn()}
        placeholder="Search rewards..."
        iconName="search-outline"
        iconSize={20}
        iconColor={Colors.textSecondary}
      />
    );
    const icon = UNSAFE_getAllByType(Ionicons)[0];
    expect(icon.props.name).toBe('search-outline');
    expect(icon.props.size).toBe(20);
    expect(icon.props.color).toBe(Colors.textSecondary);
  });

  it('keeps the clear button behavior and a11y label', () => {
    const onChangeText = jest.fn();
    render(<SearchBar value="lego" onChangeText={onChangeText} placeholder="Search rewards..." />);
    fireEvent.press(screen.getByLabelText('Clear search'));
    expect(onChangeText).toHaveBeenCalledWith('');
  });

  it('shows no clear button when the query is empty', () => {
    render(<SearchBar value="" onChangeText={jest.fn()} placeholder="Search rewards..." />);
    expect(screen.queryByLabelText('Clear search')).toBeNull();
  });
});

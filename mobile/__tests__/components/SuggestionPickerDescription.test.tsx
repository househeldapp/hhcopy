/**
 * Bryson #4 — the suggestion picker forwards the preset's FULL field set,
 * including the previously-dropped `description`, and "Blank Template"
 * signals the host to clear it (start fresh — no stale carry-over).
 *
 * The admin Create screen seeds every forwarded field deterministically per
 * pick (same pattern as the #320 schedule seed), so forwarding here is the
 * contract that keeps descriptions from dropping or going stale.
 */
import { render, screen, fireEvent } from '@testing-library/react-native';

import { SuggestionPicker } from '../../src/components/chores/SuggestionPicker';
import { choreTemplates } from '../../src/mocks/choreTemplates';

const firstCategory = Object.keys(choreTemplates)[0];
const firstTemplate = choreTemplates[firstCategory][0];

describe('SuggestionPicker — description forwarding (Bryson #4)', () => {
  it('forwards the preset description (criteria 1-3: the seed source)', () => {
    const onSelect = jest.fn();
    render(<SuggestionPicker onSelect={onSelect} />);

    fireEvent.press(screen.getByText('Start from suggestion'));
    fireEvent.press(screen.getByText(firstTemplate.name));

    expect(onSelect).toHaveBeenCalledTimes(1);
    const forwarded = onSelect.mock.calls[0][0];
    expect(forwarded.description).toBe(firstTemplate.description);
    expect(forwarded.description.length).toBeGreaterThan(0);
    // The rest of the preset still forwards (no regression on #320/#431).
    expect(forwarded.name).toBe(firstTemplate.name);
    expect(forwarded.icon).toBe(firstTemplate.icon);
    expect(forwarded.defaultScheduleType).toBe(firstTemplate.defaultScheduleType);
  });

  it('every catalog template carries a non-empty description to forward', () => {
    const all = Object.values(choreTemplates).flat();
    expect(all.length).toBeGreaterThan(0);
    for (const tmpl of all) {
      expect(typeof tmpl.description).toBe('string');
      expect(tmpl.description.length).toBeGreaterThan(0);
    }
  });

  it('Blank Template invokes onBlank so the host clears the description (criterion 4)', () => {
    const onSelect = jest.fn();
    const onBlank = jest.fn();
    render(<SuggestionPicker onSelect={onSelect} onBlank={onBlank} />);

    fireEvent.press(screen.getByText('Start from suggestion'));
    fireEvent.press(screen.getByText('Blank Template'));

    expect(onBlank).toHaveBeenCalledTimes(1);
    expect(onSelect).not.toHaveBeenCalled();
  });
});

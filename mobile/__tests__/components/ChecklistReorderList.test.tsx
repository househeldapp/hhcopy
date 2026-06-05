/**
 * QA-9 #13 — checklist drag-to-reorder. The native DraggableFlatList path is
 * device-only (react-native-draggable-flatlist is mocked to null in jest and
 * the drag gesture can't be simulated — that's the PR-3b-style device gate).
 * This covers the component's LOGIC via the web/arrow fallback path: editing,
 * reordering, and removing all flow through the same callbacks.
 */
import { Platform } from 'react-native';
import { render, screen, fireEvent } from '@testing-library/react-native';

Platform.OS = 'web';

import { ChecklistReorderList } from '../../src/components/chores/ChecklistReorderList';

type Item = { id: string; description: string; order: number };
const items: Item[] = [
  { id: 'a', description: 'Wipe counter', order: 0 },
  { id: 'b', description: 'Sweep floor', order: 1 },
  { id: 'c', description: 'Take out trash', order: 2 },
];

describe('ChecklistReorderList (QA-9 #13, web fallback)', () => {
  it('renders an editable row per step', () => {
    render(
      <ChecklistReorderList
        items={items}
        onChangeText={jest.fn()}
        onRemove={jest.fn()}
        onReorder={jest.fn()}
      />
    );
    expect(screen.getByDisplayValue('Wipe counter')).toBeTruthy();
    expect(screen.getByDisplayValue('Take out trash')).toBeTruthy();
  });

  it('reorders via the fallback arrows', () => {
    const onReorder = jest.fn();
    render(
      <ChecklistReorderList
        items={items}
        onChangeText={jest.fn()}
        onRemove={jest.fn()}
        onReorder={onReorder}
      />
    );
    fireEvent.press(screen.getByLabelText('Move step 2 up'));
    expect(onReorder).toHaveBeenCalledWith([
      expect.objectContaining({ id: 'b' }),
      expect.objectContaining({ id: 'a' }),
      expect.objectContaining({ id: 'c' }),
    ]);
  });

  it('edits and removes through the callbacks', () => {
    const onChangeText = jest.fn();
    const onRemove = jest.fn();
    render(
      <ChecklistReorderList
        items={items}
        onChangeText={onChangeText}
        onRemove={onRemove}
        onReorder={jest.fn()}
      />
    );
    fireEvent.changeText(screen.getByDisplayValue('Sweep floor'), 'Mop floor');
    expect(onChangeText).toHaveBeenCalledWith('b', 'Mop floor');

    fireEvent.press(screen.getByLabelText('Remove step 1'));
    expect(onRemove).toHaveBeenCalledWith('a');
  });
});

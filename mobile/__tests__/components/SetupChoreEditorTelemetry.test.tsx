/**
 * QA-6 Issue 4 (telemetry only) — the setup chore editor emits a Sentry
 * breadcrumb when it opens, so the intermittent "freeze after selecting a
 * chore" can be diagnosed. No behavioural change; this just verifies the
 * breadcrumb is recorded.
 */
import { render } from '@testing-library/react-native';
import * as Sentry from '../../src/services/telemetry';

import { SetupChoreEditor } from '../../src/components/setup/SetupChoreEditor';
import type { SetupChore } from '../../src/services/setup';

const initial: SetupChore = { name: 'Wash dishes', schedule_type: 'recurring', reward_points: 5 };

describe('SetupChoreEditor — open telemetry (QA-6 Issue 4)', () => {
  beforeEach(() => (Sentry.addBreadcrumb as jest.Mock).mockClear());

  it('records an "editor opened" breadcrumb on open', () => {
    render(
      <SetupChoreEditor
        visible
        initial={initial}
        canDelete
        onSave={jest.fn()}
        onDelete={jest.fn()}
        onClose={jest.fn()}
      />
    );

    const opened = (Sentry.addBreadcrumb as jest.Mock).mock.calls.some(
      ([crumb]) => crumb?.category === 'setup.chore-editor' && crumb?.message === 'editor opened'
    );
    expect(opened).toBe(true);
  });
});

import type { ErrorEvent, EventHint } from '@sentry/core';

import { scrubSentryEvent } from '../../src/utils/sentryScrub';

const hint = {} as EventHint;

describe('scrubSentryEvent — child PII', () => {
  it('strips name + date_of_birth from request.data before the event leaves the device', () => {
    const event = {
      request: {
        data: { name: 'Ezra', date_of_birth: '2016-05-10', role: 'member' },
      },
    } as unknown as ErrorEvent;

    const out = scrubSentryEvent(event, hint);

    const data = (out as { request: { data: Record<string, unknown> } }).request.data;
    expect(data.name).toBe('[Filtered]');
    expect(data.date_of_birth).toBe('[Filtered]');
    // Non-PII fields are preserved.
    expect(data.role).toBe('member');
  });

  it('strips child PII nested in arrays (e.g. setup members payload) and in extra/contexts', () => {
    const event = {
      request: {
        data: { members: [{ name: 'Mia', date_of_birth: '2015-01-02' }] },
      },
      extra: { name: 'Mia', date_of_birth: '2015-01-02' },
      contexts: { profile: { name: 'Mia', date_of_birth: '2015-01-02' } },
    } as unknown as ErrorEvent;

    const out = scrubSentryEvent(event, hint) as unknown as {
      request: { data: { members: Record<string, unknown>[] } };
      extra: Record<string, unknown>;
      contexts: { profile: Record<string, unknown> };
    };

    expect(out.request.data.members[0].name).toBe('[Filtered]');
    expect(out.request.data.members[0].date_of_birth).toBe('[Filtered]');
    expect(out.extra.name).toBe('[Filtered]');
    expect(out.extra.date_of_birth).toBe('[Filtered]');
    expect(out.contexts.profile.name).toBe('[Filtered]');
    expect(out.contexts.profile.date_of_birth).toBe('[Filtered]');
  });
});

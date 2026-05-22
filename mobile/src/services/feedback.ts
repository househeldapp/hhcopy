import { Platform } from 'react-native';
import { api } from './api';

export interface FeedbackSubmitResponse {
  status: string;
  qa_log_id: string | null;
}

export async function submitFeedback(opts: {
  body: string;
  pageUrl?: string;
  // Phase 3 hotfix 4: setup-flow submitters aren't authenticated yet —
  // pass the AnonymousSession UUID so QA can correlate the report.
  anonSessionId?: string | null;
}): Promise<FeedbackSubmitResponse> {
  const appUrl =
    Platform.OS === 'web' && typeof window !== 'undefined'
      ? window.location.origin
      : 'househeld-mobile';

  const payload: Record<string, unknown> = {
    body: opts.body,
    page_url: opts.pageUrl ?? '',
    app_url: appUrl,
  };
  if (opts.anonSessionId) payload.anon_session_id = opts.anonSessionId;

  const resp = await api.post<FeedbackSubmitResponse>('/feedback/', payload);
  return resp.data;
}

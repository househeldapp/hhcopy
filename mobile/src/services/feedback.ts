import { Platform } from 'react-native';
import { api } from './api';

export interface FeedbackSubmitResponse {
  status: string;
  qa_log_id: string | null;
}

export async function submitFeedback(opts: {
  body: string;
  pageUrl?: string;
}): Promise<FeedbackSubmitResponse> {
  const appUrl =
    Platform.OS === 'web' && typeof window !== 'undefined'
      ? window.location.origin
      : 'househeld-mobile';

  const resp = await api.post<FeedbackSubmitResponse>('/feedback/', {
    body: opts.body,
    page_url: opts.pageUrl ?? '',
    app_url: appUrl,
  });
  return resp.data;
}

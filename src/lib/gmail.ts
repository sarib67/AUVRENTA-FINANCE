import {
  base64UrlToStandardBase64,
  encodeGmailRawMessage,
  extractGmailAttachments,
  extractPlainTextEmailBody,
  getGmailHeader,
  type ComposeGmailInput,
  type GmailAttachmentMeta,
  type GmailPayloadLike,
} from '../utils/gmpHelpers';

const GMAIL_API_BASE = 'https://gmail.googleapis.com/gmail/v1/users/me';

export class GmailApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export interface GmailMessageSummary {
  id: string;
  threadId: string;
  from: string;
  to: string;
  subject: string;
  date: string;
  snippet: string;
  labelIds: string[];
  isUnread: boolean;
  bodyText: string;
  attachments: GmailAttachmentMeta[];
}

interface RawGmailMessageResponse {
  id: string;
  threadId: string;
  snippet?: string;
  labelIds?: string[];
  payload?: GmailPayloadLike;
}

async function gmailFetch<T>(
  path: string,
  accessToken: string,
  init?: RequestInit
): Promise<T> {
  const res = await fetch(`${GMAIL_API_BASE}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
  });

  if (!res.ok) {
    let message = `Gmail request failed (${res.status})`;
    try {
      const errJson = (await res.json()) as { error?: { message?: string } };
      if (errJson?.error?.message) {
        message = errJson.error.message;
      }
    } catch {
      // ignore non-json body
    }
    throw new GmailApiError(res.status, message);
  }

  return (await res.json()) as T;
}

function normalizeMessage(msg: RawGmailMessageResponse): GmailMessageSummary {
  const headers = msg.payload?.headers;
  const labelIds = Array.isArray(msg.labelIds) ? msg.labelIds : [];
  return {
    id: msg.id,
    threadId: msg.threadId,
    from: getGmailHeader(headers, 'From') || 'Unknown sender',
    to: getGmailHeader(headers, 'To'),
    subject: getGmailHeader(headers, 'Subject') || '(No subject)',
    date: getGmailHeader(headers, 'Date'),
    snippet: msg.snippet || '',
    labelIds,
    isUnread: labelIds.includes('UNREAD'),
    bodyText: extractPlainTextEmailBody(msg.payload) || msg.snippet || '',
    attachments: extractGmailAttachments(msg.payload),
  };
}

export async function listGmailMessages(
  accessToken: string,
  options?: { queryText?: string; maxResults?: number; labelIds?: string[] }
): Promise<GmailMessageSummary[]> {
  const params = new URLSearchParams();
  params.set('maxResults', String(options?.maxResults ?? 15));
  if (options?.queryText?.trim()) {
    params.set('q', options.queryText.trim());
  }
  if (options?.labelIds && options.labelIds.length > 0) {
    for (const label of options.labelIds) {
      params.append('labelIds', label);
    }
  }

  const listData = await gmailFetch<{ messages?: Array<{ id: string; threadId: string }> }>(
    `/messages?${params.toString()}`,
    accessToken
  );

  const refs = listData.messages ?? [];
  if (refs.length === 0) return [];

  const details = await Promise.all(
    refs.slice(0, 15).map((item) =>
      gmailFetch<RawGmailMessageResponse>(`/messages/${encodeURIComponent(item.id)}?format=full`, accessToken)
    )
  );

  return details.map(normalizeMessage);
}

export async function listFinancialGmailMessages(
  accessToken: string,
  maxResults = 12
): Promise<GmailMessageSummary[]> {
  return listGmailMessages(accessToken, {
    maxResults,
    queryText:
      'subject:(invoice OR receipt OR statement OR payment OR confirmation OR wire OR billing OR remittance) OR filename:pdf',
  });
}

export async function fetchGmailAttachmentBase64(
  accessToken: string,
  messageId: string,
  attachmentId: string
): Promise<string> {
  const data = await gmailFetch<{ data?: string; size?: number }>(
    `/messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(attachmentId)}`,
    accessToken
  );
  if (!data?.data) return '';
  return base64UrlToStandardBase64(data.data);
}

export async function sendGmailMessage(
  accessToken: string,
  input: ComposeGmailInput
): Promise<{ id: string; threadId: string }> {
  const raw = encodeGmailRawMessage(input);
  return gmailFetch<{ id: string; threadId: string }>('/messages/send', accessToken, {
    method: 'POST',
    body: JSON.stringify({ raw }),
  });
}

export async function archiveGmailMessage(
  accessToken: string,
  messageId: string
): Promise<void> {
  await gmailFetch(`/messages/${encodeURIComponent(messageId)}/modify`, accessToken, {
    method: 'POST',
    body: JSON.stringify({
      removeLabelIds: ['INBOX', 'UNREAD'],
    }),
  });
}

export async function markGmailMessageRead(
  accessToken: string,
  messageId: string
): Promise<void> {
  await gmailFetch(`/messages/${encodeURIComponent(messageId)}/modify`, accessToken, {
    method: 'POST',
    body: JSON.stringify({
      removeLabelIds: ['UNREAD'],
    }),
  });
}

export async function trashGmailMessage(
  accessToken: string,
  messageId: string
): Promise<void> {
  await gmailFetch(`/messages/${encodeURIComponent(messageId)}/trash`, accessToken, {
    method: 'POST',
  });
}

export interface GoogleDrivePriceFile {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime: string;
  size?: string;
  webViewLink?: string;
}

export interface GmailAttachmentItem {
  messageId: string;
  attachmentId: string;
  filename: string;
  mimeType: string;
  size: number;
  subject: string;
  from: string;
  date: string;
}

export interface GoogleSheetExportResult {
  spreadsheetId: string;
  spreadsheetUrl: string;
  sheetTitle: string;
}

const SUPPORTED_IMPORT_MIME_TYPES = [
  'application/vnd.google-apps.spreadsheet',
  'text/csv',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-excel',
  'application/pdf',
];

function formatGoogleApiError(status: number, fallback: string, payload?: unknown): string {
  if (status === 401 || status === 403) {
    return 'Google Workspace access expired or lacks permission. Click "Connect Google Workspace" to re-authorize.';
  }
  if (payload && typeof payload === 'object') {
    const errObj = (payload as { error?: { message?: string } }).error;
    if (errObj?.message) {
      return `Google API error: ${errObj.message}`;
    }
  }
  return fallback;
}

function encodeBase64UrlUtf8(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function decodeBase64UrlToUint8Array(base64Url: string): Uint8Array {
  const padded = base64Url.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  const normalized = padded + '='.repeat(padLen);
  const binary = atob(normalized);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Lists recent CSV, Excel, PDF, and Google Sheet files from the user's Google Drive.
 */
export async function listDrivePriceFiles(
  accessToken: string,
  searchQuery = ''
): Promise<GoogleDrivePriceFile[]> {
  const mimeFilter = SUPPORTED_IMPORT_MIME_TYPES.map((m) => `mimeType='${m}'`).join(' or ');
  const sanitizedSearch = searchQuery.trim().replace(/['\\]/g, '');
  const nameFilter = sanitizedSearch ? ` and name contains '${sanitizedSearch}'` : '';
  const q = `trashed = false and (${mimeFilter})${nameFilter}`;

  const url = new URL('https://www.googleapis.com/drive/v3/files');
  url.searchParams.set('q', q);
  url.searchParams.set('pageSize', '20');
  url.searchParams.set('orderBy', 'modifiedTime desc');
  url.searchParams.set('fields', 'files(id,name,mimeType,modifiedTime,size,webViewLink)');

  const res = await fetch(url.toString(), {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const data = (await res.json().catch(() => ({}))) as {
    files?: GoogleDrivePriceFile[];
    error?: { message?: string };
  };
  if (!res.ok) {
    throw new Error(formatGoogleApiError(res.status, 'Could not load Google Drive files.', data));
  }
  return Array.isArray(data.files) ? data.files : [];
}

/**
 * Downloads a Google Drive file (or exports a Google Sheet as CSV) into a browser File object.
 */
export async function downloadDriveFileAsFile(
  accessToken: string,
  file: GoogleDrivePriceFile
): Promise<File> {
  const isGoogleSheet = file.mimeType === 'application/vnd.google-apps.spreadsheet';
  const endpoint = isGoogleSheet
    ? `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(file.id)}/export?mimeType=text/csv`
    : `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(file.id)}?alt=media`;

  const res = await fetch(endpoint, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    const payload = await res.json().catch(() => ({}));
    throw new Error(
      formatGoogleApiError(res.status, `Could not download "${file.name}" from Google Drive.`, payload)
    );
  }

  const blob = await res.blob();
  const safeFilename = isGoogleSheet
    ? file.name.toLowerCase().endsWith('.csv')
      ? file.name
      : `${file.name}.csv`
    : file.name;
  const mimeType = isGoogleSheet ? 'text/csv' : file.mimeType || 'application/octet-stream';
  return new File([blob], safeFilename, { type: mimeType });
}

interface GmailMessagePart {
  filename?: string;
  mimeType?: string;
  body?: { attachmentId?: string; size?: number };
  parts?: GmailMessagePart[];
}

function collectAttachments(
  part: GmailMessagePart | undefined,
  out: Array<{ attachmentId: string; filename: string; mimeType: string; size: number }>
): void {
  if (!part) return;
  if (part.filename && part.body?.attachmentId) {
    const lower = part.filename.toLowerCase();
    if (
      lower.endsWith('.csv') ||
      lower.endsWith('.xlsx') ||
      lower.endsWith('.xls') ||
      lower.endsWith('.pdf')
    ) {
      out.push({
        attachmentId: part.body.attachmentId,
        filename: part.filename,
        mimeType: part.mimeType || 'application/octet-stream',
        size: part.body.size ?? 0,
      });
    }
  }
  if (Array.isArray(part.parts)) {
    for (const child of part.parts) {
      collectAttachments(child, out);
    }
  }
}

/**
 * Searches Gmail for recent messages containing CSV, Excel, or PDF price lists/invoices.
 */
export async function listGmailSupplierAttachments(
  accessToken: string,
  searchQuery = ''
): Promise<GmailAttachmentItem[]> {
  const baseQuery = 'has:attachment (filename:csv OR filename:xlsx OR filename:xls OR filename:pdf)';
  const fullQuery = searchQuery.trim() ? `${baseQuery} ${searchQuery.trim()}` : baseQuery;

  const listUrl = new URL('https://gmail.googleapis.com/gmail/v1/users/me/messages');
  listUrl.searchParams.set('q', fullQuery);
  listUrl.searchParams.set('maxResults', '12');

  const listRes = await fetch(listUrl.toString(), {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const listData = (await listRes.json().catch(() => ({}))) as {
    messages?: Array<{ id: string }>;
    error?: { message?: string };
  };
  if (!listRes.ok) {
    throw new Error(formatGoogleApiError(listRes.status, 'Could not search Gmail messages.', listData));
  }

  const messageRefs = Array.isArray(listData.messages) ? listData.messages.slice(0, 10) : [];
  if (messageRefs.length === 0) return [];

  const detailed = await Promise.all(
    messageRefs.map(async (msg) => {
      const msgRes = await fetch(
        `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(msg.id)}?format=full`,
        { headers: { Authorization: `Bearer ${accessToken}` } }
      );
      if (!msgRes.ok) return [];
      const msgData = (await msgRes.json()) as {
        id: string;
        payload?: GmailMessagePart & { headers?: Array<{ name: string; value: string }> };
      };
      const headers = msgData.payload?.headers ?? [];
      const getHeader = (name: string) =>
        headers.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value ?? '';
      const subject = getHeader('Subject') || '(No subject)';
      const from = getHeader('From') || 'Unknown sender';
      const date = getHeader('Date') || '';

      const found: Array<{ attachmentId: string; filename: string; mimeType: string; size: number }> = [];
      collectAttachments(msgData.payload, found);
      return found.map<GmailAttachmentItem>((att) => ({
        messageId: msgData.id,
        attachmentId: att.attachmentId,
        filename: att.filename,
        mimeType: att.mimeType,
        size: att.size,
        subject,
        from,
        date,
      }));
    })
  );

  return detailed.flat();
}

/**
 * Downloads a specific Gmail attachment and wraps it as a browser File object.
 */
export async function downloadGmailAttachmentAsFile(
  accessToken: string,
  item: GmailAttachmentItem
): Promise<File> {
  const res = await fetch(
    `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(item.messageId)}/attachments/${encodeURIComponent(item.attachmentId)}`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  const data = (await res.json().catch(() => ({}))) as {
    data?: string;
    error?: { message?: string };
  };
  if (!res.ok || !data.data) {
    throw new Error(
      formatGoogleApiError(res.status, `Could not download "${item.filename}" from Gmail.`, data)
    );
  }
  const bytes = decodeBase64UrlToUint8Array(data.data);
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  return new File([buffer], item.filename, {
    type: item.mimeType || 'application/octet-stream',
  });
}

/**
 * Creates a brand-new Google Sheet, reads its actual first tab name from metadata
 * (never hardcoding "Sheet1"), populates headers & rows, and returns the live URL.
 */
export async function exportDiffToGoogleSheet(
  accessToken: string,
  params: {
    title: string;
    headers: string[];
    rows: Array<Array<string | number>>;
  }
): Promise<GoogleSheetExportResult> {
  const createRes = await fetch('https://sheets.googleapis.com/v4/spreadsheets', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      properties: {
        title: params.title.slice(0, 140),
      },
    }),
  });

  const created = (await createRes.json().catch(() => ({}))) as {
    spreadsheetId?: string;
    spreadsheetUrl?: string;
    sheets?: Array<{ properties?: { title?: string } }>;
    error?: { message?: string };
  };
  if (!createRes.ok || !created.spreadsheetId) {
    throw new Error(
      formatGoogleApiError(createRes.status, 'Could not create Google Sheet.', created)
    );
  }

  // Always read the actual sheet title returned by Google Sheets metadata
  const sheetTitle = created.sheets?.[0]?.properties?.title || 'Audit';
  const escapedTitle = sheetTitle.replace(/'/g, "''");
  const range = `'${escapedTitle}'!A1`;

  const valuesRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(created.spreadsheetId)}/values/${encodeURIComponent(range)}?valueInputOption=USER_ENTERED`,
    {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        values: [params.headers, ...params.rows],
      }),
    }
  );
  if (!valuesRes.ok) {
    const errPayload = await valuesRes.json().catch(() => ({}));
    throw new Error(
      formatGoogleApiError(valuesRes.status, 'Created Google Sheet but failed writing rows.', errPayload)
    );
  }

  return {
    spreadsheetId: created.spreadsheetId,
    spreadsheetUrl:
      created.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${created.spreadsheetId}/edit`,
    sheetTitle,
  };
}

/**
 * Sends a plain-text RFC-2822 email through the connected user's Gmail account.
 * Must only be invoked after explicit user confirmation in the UI.
 */
export async function sendGmailMessage(
  accessToken: string,
  params: { to: string; subject: string; body: string }
): Promise<{ id: string; threadId?: string }> {
  const cleanTo = params.to.replace(/[\r\n]+/g, '').trim();
  const cleanSubject = params.subject.replace(/[\r\n]+/g, ' ').trim();
  if (!cleanTo || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanTo)) {
    throw new Error('Please enter a valid recipient email address.');
  }

  const mimeLines = [
    `To: ${cleanTo}`,
    `Subject: ${cleanSubject}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    '',
    params.body,
  ];
  const raw = encodeBase64UrlUtf8(mimeLines.join('\r\n'));

  const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ raw }),
  });

  const data = (await res.json().catch(() => ({}))) as {
    id?: string;
    threadId?: string;
    error?: { message?: string };
  };
  if (!res.ok || !data.id) {
    throw new Error(formatGoogleApiError(res.status, 'Gmail could not send this message.', data));
  }
  return { id: data.id, threadId: data.threadId };
}

import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';

export interface OutboundWebhookValidation {
  ok: true;
  url: URL;
}

export interface OutboundWebhookValidationError {
  ok: false;
  error: string;
}

export type OutboundWebhookCheckResult =
  | OutboundWebhookValidation
  | OutboundWebhookValidationError;

export interface OutboundWebhookDispatchResult {
  ok: boolean;
  statusCode: number | null;
  durationMs: number;
  event: string;
  deliveredAt: string;
  signatureApplied: boolean;
  error?: string;
}

function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split('.').map((p) => Number(p));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 0 && parts[2] === 0) return true; // 192.0.0.0/24
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 benchmark
  if (a >= 224) return true; // Multicast & reserved
  return false;
}

export function isPrivateIp(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!ip) return true;

  const ipType = net.isIP(ip);
  if (ipType === 4) {
    return isPrivateIpv4(ip);
  }
  if (ipType === 6) {
    if (ip === '::' || ip === '::1') return true;
    // IPv4-mapped IPv6 e.g. ::ffff:127.0.0.1 or ::ffff:169.254.169.254
    const v4Mapped = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (v4Mapped) {
      return isPrivateIpv4(v4Mapped[1]);
    }
    // Hex-encoded IPv4-mapped IPv6 e.g. ::ffff:7f00:1
    if (ip.startsWith('::ffff:')) {
      const hexTail = ip.slice('::ffff:'.length);
      const hexParts = hexTail.split(':');
      if (hexParts.length === 2) {
        const hi = parseInt(hexParts[0], 16);
        const lo = parseInt(hexParts[1], 16);
        if (!Number.isNaN(hi) && !Number.isNaN(lo)) {
          const ipv4 = `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
          return isPrivateIpv4(ipv4);
        }
      }
      return true;
    }
    // Unique local fc00::/7 (fc.. or fd..)
    if (ip.startsWith('fc') || ip.startsWith('fd')) return true;
    // Link-local fe80::/10 (fe8., fe9., fea., feb.)
    if (/^fe[89ab]/.test(ip)) return true;
    // Multicast ff00::/8
    if (ip.startsWith('ff')) return true;
    return false;
  }
  return true;
}

export function validateOutboundWebhookUrl(rawUrl: string): OutboundWebhookCheckResult {
  const trimmed = typeof rawUrl === 'string' ? rawUrl.trim() : '';
  if (!trimmed) {
    return { ok: false, error: 'Webhook URL is required.' };
  }
  if (trimmed.length > 500) {
    return { ok: false, error: 'Webhook URL is too long (max 500 characters).' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Enter a valid HTTPS webhook URL.' };
  }

  if (parsed.protocol !== 'https:') {
    return { ok: false, error: 'Only HTTPS webhook URLs are allowed.' };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, error: 'Webhook URLs must not contain embedded credentials.' };
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!hostname) {
    return { ok: false, error: 'Webhook URL is missing a valid hostname.' };
  }

  if (
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname.endsWith('.localdomain') ||
    hostname === 'metadata.google.internal'
  ) {
    return {
      ok: false,
      error: 'Private, loopback, and internal network hosts are blocked for security.',
    };
  }

  if (net.isIP(hostname) !== 0 && isPrivateIp(hostname)) {
    return {
      ok: false,
      error: 'Private or loopback IP addresses are blocked for security.',
    };
  }

  return { ok: true, url: parsed };
}

export async function assertPublicHostname(hostname: string): Promise<void> {
  const cleanHost = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (net.isIP(cleanHost) !== 0) {
    if (isPrivateIp(cleanHost)) {
      throw new Error('Private or loopback IP addresses are blocked for security.');
    }
    return;
  }

  let records: Array<{ address: string; family: number }>;
  try {
    records = await dns.lookup(cleanHost, { all: true });
  } catch {
    throw new Error(`Could not resolve webhook host "${cleanHost}".`);
  }

  if (!records || records.length === 0) {
    throw new Error(`No DNS records found for webhook host "${cleanHost}".`);
  }

  for (const record of records) {
    if (isPrivateIp(record.address)) {
      throw new Error(
        `Webhook host "${cleanHost}" resolved to a private or internal IP address and was blocked.`
      );
    }
  }
}

export function signWebhookPayload(bodyText: string, secret: string): string {
  const digest = crypto.createHmac('sha256', secret).update(bodyText, 'utf8').digest('hex');
  return `sha256=${digest}`;
}

export async function dispatchSignedWebhook(params: {
  webhookUrl: string;
  secret?: string;
  eventType: string;
  workspaceKey?: string;
  payload: Record<string, unknown>;
}): Promise<OutboundWebhookDispatchResult> {
  const deliveredAt = new Date().toISOString();
  const startedAt = Date.now();

  const check = validateOutboundWebhookUrl(params.webhookUrl);
  if (!check.ok) {
    return {
      ok: false,
      statusCode: null,
      durationMs: Date.now() - startedAt,
      event: params.eventType,
      deliveredAt,
      signatureApplied: false,
      error: check.error,
    };
  }

  try {
    await assertPublicHostname(check.url.hostname);
  } catch (err: unknown) {
    return {
      ok: false,
      statusCode: null,
      durationMs: Date.now() - startedAt,
      event: params.eventType,
      deliveredAt,
      signatureApplied: false,
      error: err instanceof Error ? err.message : 'Host validation failed.',
    };
  }

  const deliveryId = `wh_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
  const envelope = {
    id: deliveryId,
    event: params.eventType,
    timestamp: deliveredAt,
    workspaceKey: params.workspaceKey || 'workspace',
    data: params.payload,
  };
  const bodyText = JSON.stringify(envelope);

  const trimmedSecret = typeof params.secret === 'string' ? params.secret.trim() : '';
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'User-Agent': 'RateBook-Webhooks/1.0',
    'X-RateBook-Event': params.eventType,
    'X-RateBook-Delivery': deliveryId,
    'X-RateBook-Timestamp': deliveredAt,
  };

  if (trimmedSecret) {
    headers['X-RateBook-Signature'] = signWebhookPayload(bodyText, trimmedSecret);
  }

  try {
    const response = await fetch(check.url.toString(), {
      method: 'POST',
      headers,
      body: bodyText,
      redirect: 'manual',
      signal: AbortSignal.timeout(5000),
    });

    const durationMs = Date.now() - startedAt;

    if (response.status >= 300 && response.status < 400) {
      return {
        ok: false,
        statusCode: response.status,
        durationMs,
        event: params.eventType,
        deliveredAt,
        signatureApplied: Boolean(trimmedSecret),
        error: `Endpoint attempted HTTP ${response.status} redirect. Redirects are disabled for webhook security.`,
      };
    }

    if (!response.ok) {
      return {
        ok: false,
        statusCode: response.status,
        durationMs,
        event: params.eventType,
        deliveredAt,
        signatureApplied: Boolean(trimmedSecret),
        error: `Webhook endpoint returned HTTP ${response.status}.`,
      };
    }

    return {
      ok: true,
      statusCode: response.status,
      durationMs,
      event: params.eventType,
      deliveredAt,
      signatureApplied: Boolean(trimmedSecret),
    };
  } catch (err: unknown) {
    return {
      ok: false,
      statusCode: null,
      durationMs: Date.now() - startedAt,
      event: params.eventType,
      deliveredAt,
      signatureApplied: Boolean(trimmedSecret),
      error:
        err instanceof Error && err.name === 'TimeoutError'
          ? 'Webhook request timed out after 5 seconds.'
          : 'Could not reach webhook endpoint.',
    };
  }
}

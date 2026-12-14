export type ThirdPartyOAuthProvider = 'shopify' | 'quickbooks' | 'xero' | 'slack';

export interface ProviderOAuthStatus {
  provider: ThirdPartyOAuthProvider;
  label: string;
  category: string;
  configured: boolean;
  connected: boolean;
  accountLabel?: string;
  connectedAt?: string;
  missingEnvVars?: string[];
  requiresShopDomain?: boolean;
}

export interface OAuthStatusResponse {
  callbackUrls: {
    active: string;
    development: string;
    shared: string;
  };
  providers: ProviderOAuthStatus[];
}

export interface OAuthSyncTestResult {
  ok: boolean;
  provider: ThirdPartyOAuthProvider;
  summary: string;
  checkedAt: string;
}

export function isTrustedOAuthOrigin(origin: string): boolean {
  if (typeof window === 'undefined') return false;
  if (origin === window.location.origin) return true;
  try {
    const u = new URL(origin);
    return (
      (u.protocol === 'https:' && u.hostname.endsWith('.run.app')) ||
      u.hostname === 'localhost' ||
      u.hostname === '127.0.0.1'
    );
  } catch {
    return false;
  }
}

export async function fetchThirdPartyOAuthStatus(): Promise<OAuthStatusResponse> {
  const res = await fetch('/api/oauth/status', {
    credentials: 'include',
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    throw new Error(`Could not load connector status (HTTP ${res.status}).`);
  }
  return (await res.json()) as OAuthStatusResponse;
}

export async function disconnectThirdPartyProvider(
  provider: ThirdPartyOAuthProvider
): Promise<void> {
  const res = await fetch(`/api/oauth/${encodeURIComponent(provider)}/disconnect`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || `Failed to disconnect ${provider}.`);
  }
}

export async function testThirdPartyProviderSync(
  provider: ThirdPartyOAuthProvider
): Promise<OAuthSyncTestResult> {
  const res = await fetch(`/api/oauth/${encodeURIComponent(provider)}/sync-test`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(12000),
  });
  const data = (await res.json().catch(() => ({}))) as Partial<OAuthSyncTestResult> & {
    error?: string;
  };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || `Live sync check failed for ${provider}.`);
  }
  return {
    ok: true,
    provider,
    summary: data.summary || 'Connection verified.',
    checkedAt: data.checkedAt || new Date().toISOString(),
  };
}

export async function launchThirdPartyOAuthPopup(
  provider: ThirdPartyOAuthProvider,
  options?: { shop?: string }
): Promise<{ provider: ThirdPartyOAuthProvider }> {
  const urlObj = new URL(`/api/oauth/${encodeURIComponent(provider)}/url`, window.location.origin);
  if (options?.shop?.trim()) {
    urlObj.searchParams.set('shop', options.shop.trim());
  }

  const res = await fetch(urlObj.toString(), {
    credentials: 'include',
    signal: AbortSignal.timeout(8000),
  });
  const data = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
  if (!res.ok || !data.url) {
    throw new Error(data.error || `Could not start ${provider} OAuth flow.`);
  }

  const popup = window.open(data.url, `oauth_${provider}`, 'width=600,height=720');
  if (!popup) {
    throw new Error(
      'Pop-up was blocked by your browser. Allow pop-ups for this site and click Connect again.'
    );
  }

  return new Promise<{ provider: ThirdPartyOAuthProvider }>((resolve, reject) => {
    let settled = false;

    const cleanup = () => {
      window.removeEventListener('message', onMessage);
      window.clearInterval(pollTimer);
    };

    const onMessage = (event: MessageEvent) => {
      if (!isTrustedOAuthOrigin(event.origin)) return;
      const msg = event.data as { type?: string; provider?: string; error?: string } | null;
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'OAUTH_AUTH_SUCCESS') {
        settled = true;
        cleanup();
        resolve({ provider });
      } else if (msg.type === 'OAUTH_AUTH_ERROR') {
        settled = true;
        cleanup();
        reject(new Error(msg.error || `Authorization failed for ${provider}.`));
      }
    };

    window.addEventListener('message', onMessage);

    const pollTimer = window.setInterval(() => {
      if (popup.closed && !settled) {
        settled = true;
        cleanup();
        reject(new Error('Authorization window was closed before completing sign-in.'));
      }
    }, 500);
  });
}

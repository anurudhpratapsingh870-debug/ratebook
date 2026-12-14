import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Database,
  Download,
  KeyRound,
  Link2,
  Mail,
  Plug,
  RefreshCw,
  Send,
  ShieldCheck,
  Sliders,
  Trash2,
  Upload,
  Webhook,
} from 'lucide-react';
import {
  buildInboundWebhookCurl,
  getOrCreateWorkspaceToken,
  INITIAL_FX_STATE,
  rotateWorkspaceToken,
  testOutboundWebhook,
  type LiveFxState,
  type OutboundWebhookDeliveryResult,
} from '../lib/liveIntegrations';
import {
  ALL_OUTBOUND_WEBHOOK_EVENTS,
  type OutboundWebhookEventType,
  type WorkspaceSettingsRecord,
} from '../lib/sampleSuiteData';
import {
  disconnectThirdPartyProvider,
  fetchThirdPartyOAuthStatus,
  launchThirdPartyOAuthPopup,
  testThirdPartyProviderSync,
  type OAuthStatusResponse,
  type ThirdPartyOAuthProvider,
} from '../lib/thirdPartyOAuth';
import { ConfirmActionButton } from './ConfirmActionButton';

interface SettingsIntegrationsWorkspaceProps {
  settings: WorkspaceSettingsRecord;
  isAuthenticated: boolean;
  userEmail?: string | null;
  workspaceConnected: boolean;
  workspaceBusy: boolean;
  workspaceError: string | null;
  fxState: LiveFxState;
  fxRefreshing: boolean;
  isSamplePreview: boolean;
  isCleanWorkspace: boolean;
  onSaveSettings: (next: WorkspaceSettingsRecord) => Promise<void>;
  onConnectGoogleWorkspace: () => Promise<string | null>;
  onDisconnectGoogleWorkspace: () => void;
  onRefreshFx: () => Promise<void>;
  onExportWorkspaceBackup: () => void;
  onImportWorkspaceBackup: (file: File) => Promise<void>;
  onStartCleanWorkspace: () => void;
  onRestoreSamplePreview: () => void;
  onEraseAllData: () => Promise<void>;
  webhookDeliveries?: OutboundWebhookDeliveryResult[];
  onRecordWebhookDelivery?: (result: OutboundWebhookDeliveryResult) => void;
}

const SUPPORTED_CURRENCIES = ['USD', 'EUR', 'GBP', 'CAD', 'AUD'] as const;

function generateHmacSecret(): string {
  if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
    const bytes = new Uint8Array(24);
    window.crypto.getRandomValues(bytes);
    return 'whsec_' + Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  return `whsec_${Math.random().toString(36).slice(2)}_${Date.now().toString(36)}`;
}

export function SettingsIntegrationsWorkspace({
  settings,
  isAuthenticated,
  userEmail,
  workspaceConnected,
  workspaceBusy,
  workspaceError,
  fxState = INITIAL_FX_STATE,
  fxRefreshing,
  isSamplePreview: _isSamplePreview,
  isCleanWorkspace,
  onSaveSettings,
  onConnectGoogleWorkspace,
  onDisconnectGoogleWorkspace,
  onRefreshFx,
  onExportWorkspaceBackup,
  onImportWorkspaceBackup,
  onStartCleanWorkspace,
  onRestoreSamplePreview,
  onEraseAllData,
  webhookDeliveries = [],
  onRecordWebhookDelivery,
}: SettingsIntegrationsWorkspaceProps) {
  const backupFileRef = useRef<HTMLInputElement | null>(null);
  const [activeTab, setActiveTab] = useState<'integrations' | 'webhooks' | 'defaults' | 'data'>(
    'integrations'
  );
  const [draft, setDraft] = useState<WorkspaceSettingsRecord>(settings);
  useEffect(() => {
    setDraft(settings);
  }, [settings]);

  const [saving, setSaving] = useState(false);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  // Third-party OAuth state
  const [oauthStatus, setOauthStatus] = useState<OAuthStatusResponse | null>(null);
  const [loadingOauth, setLoadingOauth] = useState(true);
  const [shopifyDomain, setShopifyDomain] = useState('');
  const [busyProvider, setBusyProvider] = useState<ThirdPartyOAuthProvider | null>(null);
  const [providerMessage, setProviderMessage] = useState<{
    tone: 'ok' | 'err';
    text: string;
  } | null>(null);
  const [copiedCallback, setCopiedCallback] = useState<string | null>(null);

  // Outbound webhook test state
  const [testingOutbound, setTestingOutbound] = useState(false);
  const [copiedInboundKey, setCopiedInboundKey] = useState<string | null>(null);
  const [showCurl, setShowCurl] = useState(false);
  const [importingBackup, setImportingBackup] = useState(false);

  const loadOAuthStatus = async () => {
    setLoadingOauth(true);
    try {
      const data = await fetchThirdPartyOAuthStatus();
      setOauthStatus(data);
    } catch {
      // Keep graceful empty state if endpoint unavailable
    } finally {
      setLoadingOauth(false);
    }
  };

  useEffect(() => {
    void loadOAuthStatus();
  }, []);

  const workspaceKey = useMemo(() => {
    const alias = draft.inboundAlias || 'audit+ws@inbound.ratebook.app';
    return alias.split('@')[0].toLowerCase().replace(/[^a-z0-9._-]/g, '') || 'default';
  }, [draft.inboundAlias]);

  const workspaceToken = useMemo(
    () => getOrCreateWorkspaceToken(workspaceKey, settings.inboundWebhookToken),
    [workspaceKey, settings.inboundWebhookToken]
  );

  const inboundEndpointUrl = useMemo(() => {
    if (typeof window === 'undefined') return '/api/inbound-email';
    return `${window.location.origin}/api/inbound-email`;
  }, []);

  const handleSave = async (nextSettings: WorkspaceSettingsRecord, label = 'Workspace settings saved.') => {
    setSaving(true);
    setSaveError(null);
    setSaveNotice(null);
    try {
      await onSaveSettings(nextSettings);
      setSaveNotice(label);
      setTimeout(() => setSaveNotice(null), 4000);
    } catch (err: unknown) {
      setSaveError(err instanceof Error ? err.message : 'Failed to save workspace settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleWebhookEvent = (eventId: OutboundWebhookEventType) => {
    const current = Array.isArray(draft.outboundWebhookEvents) ? draft.outboundWebhookEvents : [];
    const next = current.includes(eventId)
      ? current.filter((e) => e !== eventId)
      : [...current, eventId];
    setDraft((prev) => ({ ...prev, outboundWebhookEvents: next }));
  };

  const handleTestOutbound = async () => {
    if (!draft.outboundWebhookUrl.trim()) {
      setSaveError('Enter an HTTPS webhook URL (Zapier, Make, n8n, or your ERP) before testing.');
      return;
    }
    setTestingOutbound(true);
    setSaveError(null);
    setSaveNotice(null);
    try {
      const result = await testOutboundWebhook({
        webhookUrl: draft.outboundWebhookUrl.trim(),
        secret: draft.outboundWebhookSecret.trim() || undefined,
      });
      onRecordWebhookDelivery?.(result);
      if (result.ok) {
        setSaveNotice(`Delivered signed test webhook (HTTP ${result.statusCode}).`);
      } else {
        setSaveError(result.error || `Webhook test failed (HTTP ${result.statusCode}).`);
      }
    } catch (err: unknown) {
      setSaveError(err instanceof Error ? err.message : 'Webhook test failed.');
    } finally {
      setTestingOutbound(false);
    }
  };

  const handleConnectProvider = async (provider: ThirdPartyOAuthProvider) => {
    setBusyProvider(provider);
    setProviderMessage(null);
    try {
      await launchThirdPartyOAuthPopup(provider, {
        shop: provider === 'shopify' ? shopifyDomain : undefined,
      });
      await loadOAuthStatus();
      setProviderMessage({ tone: 'ok', text: `Connected ${provider} successfully.` });
    } catch (err: unknown) {
      setProviderMessage({
        tone: 'err',
        text: err instanceof Error ? err.message : `Could not connect ${provider}.`,
      });
    } finally {
      setBusyProvider(null);
    }
  };

  const handleDisconnectProvider = async (provider: ThirdPartyOAuthProvider) => {
    setBusyProvider(provider);
    setProviderMessage(null);
    try {
      await disconnectThirdPartyProvider(provider);
      await loadOAuthStatus();
      setProviderMessage({ tone: 'ok', text: `Disconnected ${provider}.` });
    } catch (err: unknown) {
      setProviderMessage({
        tone: 'err',
        text: err instanceof Error ? err.message : `Could not disconnect ${provider}.`,
      });
    } finally {
      setBusyProvider(null);
    }
  };

  const handleSyncTestProvider = async (provider: ThirdPartyOAuthProvider) => {
    setBusyProvider(provider);
    setProviderMessage(null);
    try {
      const res = await testThirdPartyProviderSync(provider);
      setProviderMessage({ tone: 'ok', text: res.summary });
    } catch (err: unknown) {
      setProviderMessage({
        tone: 'err',
        text: err instanceof Error ? err.message : `Live sync check failed for ${provider}.`,
      });
    } finally {
      setBusyProvider(null);
    }
  };

  const copyText = async (text: string, key: string, setter: (v: string | null) => void) => {
    try {
      await navigator.clipboard.writeText(text);
      setter(key);
      setTimeout(() => setter(null), 2000);
    } catch {
      // Clipboard blocked by browser policy
    }
  };

  return (
    <section className="py-7 space-y-6 rb-fade-in">
      {/* Header */}
      <div className="space-y-4 pb-4 border-b border-[#E2E6EE]">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <div className="text-xs font-semibold text-[#4338CA]">
              Workspace Configuration &amp; Connected Apps
            </div>
            <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-[#111318] mt-1">
              Settings &amp; Integrations
            </h1>
            <p className="text-sm text-[#475569] mt-1.5 max-w-2xl">
              Connect Gmail, Google Drive, Google Sheets, Shopify, QuickBooks Online, Xero, Slack,
              and signed Zapier/Make webhooks — plus manage your workspace defaults and backups.
            </p>
          </div>
          <div className="text-xs text-[#475569] font-mono">
            {isAuthenticated ? `Synced · ${userEmail}` : 'Local Browser Workspace'}
          </div>
        </div>

        {/* 4 Clean Tabs */}
        <div
          role="tablist"
          aria-label="Settings and integrations tabs"
          className="inline-flex flex-wrap items-center p-1 bg-[#E2E6EE]/70 rounded-lg text-xs"
        >
          {[
            { id: 'integrations' as const, label: 'Integrations', Icon: Plug },
            { id: 'webhooks' as const, label: 'Webhooks & Alerts', Icon: Webhook },
            { id: 'defaults' as const, label: 'Defaults & Tolerances', Icon: Sliders },
            { id: 'data' as const, label: 'Data & Sovereignty', Icon: Database },
          ].map((t) => {
            const Icon = t.Icon;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={activeTab === t.id}
                onClick={() => {
                  setActiveTab(t.id);
                  setSaveError(null);
                  setSaveNotice(null);
                  setProviderMessage(null);
                }}
                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  activeTab === t.id
                    ? 'bg-white text-[#111318] shadow-xs'
                    : 'text-[#475569] hover:text-[#111318]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>
      </div>

      {saveNotice && (
        <div className="px-4 py-2.5 bg-[#F0FDF4] border border-[#BBF7D0] rounded-lg text-xs text-[#15803D] font-medium">
          ✓ {saveNotice}
        </div>
      )}
      {saveError && (
        <div
          role="alert"
          className="px-4 py-2.5 bg-[#FFF1F2] border border-[#FECDD3] rounded-lg text-xs text-[#9F1239]"
        >
          {saveError}
        </div>
      )}

      {/* TAB 1: INTEGRATIONS */}
      {activeTab === 'integrations' && (
        <div className="space-y-6">
          {/* Google Workspace Live Card */}
          <div className="rb-surface rounded-xl p-5 sm:p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-display text-base font-bold text-[#111318]">
                    Google Workspace (Gmail, Drive &amp; Sheets)
                  </h2>
                  <span
                    data-testid="google-workspace-status"
                    className={`text-xs font-medium ${
                      workspaceConnected ? 'text-[#15803D]' : 'text-[#475569]'
                    }`}
                  >
                    · {workspaceConnected ? 'Connected' : 'Ready to Connect'}
                  </span>
                </div>
                <p className="text-xs text-[#475569] mt-1 max-w-2xl leading-relaxed">
                  Import supplier catalogs and invoices straight from Gmail attachments or Google
                  Drive, export audited price diffs directly to a new Google Sheet, and send
                  pushback emails or credit memos through Gmail with explicit confirmation.
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {workspaceConnected ? (
                  <button
                    type="button"
                    onClick={onDisconnectGoogleWorkspace}
                    className="rb-btn-secondary px-4 py-2 text-xs font-medium rounded-lg cursor-pointer"
                  >
                    Disconnect Session
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={workspaceBusy}
                    onClick={() => void onConnectGoogleWorkspace()}
                    className="rb-btn-primary px-4 py-2 text-xs font-medium rounded-lg cursor-pointer disabled:opacity-60 whitespace-nowrap"
                  >
                    {workspaceBusy ? 'Authorizing...' : 'Connect Google Workspace'}
                  </button>
                )}
              </div>
            </div>

            {workspaceError && (
              <div className="px-3.5 py-2.5 bg-[#FFF1F2] border border-[#FECDD3] rounded-lg text-xs text-[#9F1239]">
                {workspaceError}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-[#E2E6EE] pt-3 border-t border-[#E2E6EE] text-xs">
              <div className="py-2 sm:py-0 sm:pr-4">
                <div className="font-semibold text-[#111318]">Gmail Attachments &amp; Send</div>
                <div className="text-[#475569] mt-0.5">
                  Pull supplier PDF/Excel attachments &amp; send confirmed dispute emails.
                </div>
              </div>
              <div className="py-2 sm:py-0 sm:px-4">
                <div className="font-semibold text-[#111318]">Google Drive Import</div>
                <div className="text-[#475569] mt-0.5">
                  Browse shared supplier price sheets and convert Google Sheets to CSV automatically.
                </div>
              </div>
              <div className="py-2 sm:py-0 sm:pl-4">
                <div className="font-semibold text-[#111318]">Google Sheets Export</div>
                <div className="text-[#475569] mt-0.5">
                  Export line-by-line price diffs and shrinkflation audits to a live Sheet.
                </div>
              </div>
            </div>
          </div>

          {/* Third-Party OAuth 2.0 Connectors */}
          <div className="rb-surface rounded-xl p-5 sm:p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-bold text-[#111318]">
                  Store, Accounting &amp; Messaging Connectors (OAuth 2.0)
                </h2>
                <p className="text-xs text-[#475569] mt-0.5">
                  Real server-side OAuth 2.0 popup flows with HttpOnly session cookies for Shopify,
                  QuickBooks Online, Xero, and Slack.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void loadOAuthStatus()}
                className="rb-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg cursor-pointer self-start sm:self-auto"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingOauth ? 'animate-spin' : ''}`} />
                Refresh Status
              </button>
            </div>

            {providerMessage && (
              <div
                className={`px-3.5 py-2.5 rounded-lg text-xs font-medium border ${
                  providerMessage.tone === 'ok'
                    ? 'bg-[#F0FAF8] border-[#99F6E4] text-[#0D6E66]'
                    : 'bg-[#FFF1F2] border-[#FECDD3] text-[#9F1239]'
                }`}
              >
                {providerMessage.text}
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-px bg-[#E2E6EE] border border-[#E2E6EE] rounded-xl overflow-hidden">
              {(oauthStatus?.providers ?? []).map((p) => {
                const isBusy = busyProvider === p.provider;
                return (
                  <div
                    key={p.provider}
                    data-testid={`connector-card-${p.provider}`}
                    className="p-4 bg-[#F8F9FB] flex flex-col justify-between gap-3"
                  >
                    <div className="space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="font-display text-sm font-semibold text-[#111318]">
                            {p.label}
                          </div>
                          <div className="text-[11px] text-[#475569]">{p.category}</div>
                        </div>
                        <span
                          className={`text-[11px] font-semibold px-2 py-0.5 rounded whitespace-nowrap ${
                            p.connected
                              ? 'bg-[#F0FDF4] text-[#15803D] border border-[#BBF7D0]'
                              : p.configured
                                ? 'bg-[#F0FDFA] text-[#0D6E66] border border-[#99F6E4]'
                                : 'bg-white text-[#475569] border border-[#E2E6EE]'
                          }`}
                        >
                          {p.connected
                            ? 'Connected'
                            : p.configured
                              ? 'Ready'
                              : 'Setup Pending'}
                        </span>
                      </div>

                      {p.connected && p.accountLabel && (
                        <div className="text-xs font-mono text-[#15803D] flex items-center gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">{p.accountLabel}</span>
                        </div>
                      )}

                      {p.requiresShopDomain && !p.connected && (
                        <input
                          type="text"
                          value={shopifyDomain}
                          onChange={(e) => setShopifyDomain(e.target.value)}
                          placeholder="your-store.myshopify.com"
                          aria-label="Shopify store domain"
                          className="w-full px-3 py-1.5 text-xs font-mono bg-white border border-[#CBD2DE] rounded-lg text-[#111318]"
                        />
                      )}

                      {!p.configured && (
                        <div className="text-[11px] text-[#475569] leading-relaxed">
                          Server OAuth connector is awaiting administrator activation on this
                          environment. Contact{' '}
                          <span className="font-medium text-[#111318]">support@ratebook.app</span>{' '}
                          for guided {p.label} onboarding.
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#E2E6EE]">
                      {p.connected ? (
                        <>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleSyncTestProvider(p.provider)}
                            className="rb-btn-primary px-3 py-1.5 text-xs font-medium rounded-lg cursor-pointer disabled:opacity-50"
                          >
                            {isBusy ? 'Testing...' : 'Test Live Sync'}
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleDisconnectProvider(p.provider)}
                            className="rb-btn-secondary px-3 py-1.5 text-xs font-medium rounded-lg cursor-pointer disabled:opacity-50"
                          >
                            Disconnect
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          disabled={isBusy || !p.configured}
                          onClick={() => void handleConnectProvider(p.provider)}
                          className="rb-btn-ink inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg cursor-pointer disabled:opacity-45"
                        >
                          <Link2 className="w-3.5 h-3.5" />
                          {isBusy ? 'Connecting...' : `Connect ${p.label}`}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Technical OAuth Callback URLs (collapsed for buyer clarity; expandable for admins) */}
            {oauthStatus?.callbackUrls && (
              <details className="p-3.5 rounded-xl bg-white border border-[#E2E6EE] text-xs">
                <summary className="flex items-center gap-2 font-semibold text-[#111318] cursor-pointer select-none">
                  <ShieldCheck className="w-4 h-4 text-[#0D6E66] shrink-0" />
                  <span>OAuth Redirect Callback URLs (IT / App Setup)</span>
                </summary>
                <div className="mt-3 space-y-2.5 pt-2.5 border-t border-[#F1F4F8]">
                  <p className="text-xs text-[#475569]">
                    Authorized redirect endpoints for Shopify, QuickBooks Online, Xero, or Slack
                    app registration:
                  </p>
                  <div className="space-y-2">
                    {[
                      { label: 'Development', url: oauthStatus.callbackUrls.development },
                      { label: 'Shared App', url: oauthStatus.callbackUrls.shared },
                    ].map((item) => (
                      <div key={item.label} className="flex items-center gap-2">
                        <span className="text-[11px] font-medium text-[#475569] w-24 shrink-0">
                          {item.label}
                        </span>
                        <input
                          type="text"
                          readOnly
                          value={item.url}
                          aria-label={`${item.label} callback URL`}
                          className="flex-1 min-w-0 px-2.5 py-1.5 text-[11px] font-mono bg-[#F8F9FB] border border-[#E2E6EE] rounded-md text-[#111318]"
                        />
                        <button
                          type="button"
                          onClick={() => void copyText(item.url, item.label, setCopiedCallback)}
                          className="rb-btn-secondary inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium rounded-md cursor-pointer shrink-0"
                        >
                          {copiedCallback === item.label ? (
                            <Check className="w-3 h-3 text-[#15803D]" />
                          ) : (
                            <Copy className="w-3 h-3 text-[#475569]" />
                          )}
                          {copiedCallback === item.label ? 'Copied' : 'Copy'}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              </details>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: WEBHOOKS & ALERTS */}
      {activeTab === 'webhooks' && (
        <div className="space-y-6">
          {/* Outbound Automation Webhooks (Zapier, Make, n8n, Custom ERP) */}
          <div className="rb-surface rounded-xl p-5 sm:p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-bold text-[#111318]">
                  Outbound Automation Webhooks (Zapier, Make, n8n, ERP)
                </h2>
                <p className="text-xs text-[#475569] mt-0.5">
                  Automatically POST signed JSON events (HMAC-SHA256) whenever RateBook catches
                  price hikes, shrinkflation, invoice overcharges, or logs/resolves a dispute.
                </p>
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-medium text-[#111318] cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  checked={Boolean(draft.outboundWebhookEnabled)}
                  onChange={(e) =>
                    setDraft((prev) => ({ ...prev, outboundWebhookEnabled: e.target.checked }))
                  }
                  className="accent-[#0D6E66] w-4 h-4"
                />
                Enable Auto-Dispatch
              </label>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="outbound-webhook-url"
                  className="block text-xs font-medium text-[#111318] mb-1"
                >
                  HTTPS Destination URL
                </label>
                <input
                  id="outbound-webhook-url"
                  type="url"
                  value={draft.outboundWebhookUrl || ''}
                  onChange={(e) =>
                    setDraft((prev) => ({ ...prev, outboundWebhookUrl: e.target.value }))
                  }
                  placeholder="https://hooks.zapier.com/hooks/catch/..."
                  className="w-full px-3 py-2 text-xs font-mono bg-white border border-[#CBD2DE] rounded-lg text-[#111318]"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label
                    htmlFor="outbound-webhook-secret"
                    className="block text-xs font-medium text-[#111318]"
                  >
                    HMAC-SHA256 Signing Secret (optional)
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setDraft((prev) => ({ ...prev, outboundWebhookSecret: generateHmacSecret() }))
                    }
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[#0D6E66] hover:underline cursor-pointer"
                  >
                    <KeyRound className="w-3 h-3" />
                    Generate Secret
                  </button>
                </div>
                <input
                  id="outbound-webhook-secret"
                  type="text"
                  value={draft.outboundWebhookSecret || ''}
                  onChange={(e) =>
                    setDraft((prev) => ({ ...prev, outboundWebhookSecret: e.target.value }))
                  }
                  placeholder="whsec_..."
                  className="w-full px-3 py-2 text-xs font-mono bg-white border border-[#CBD2DE] rounded-lg text-[#111318]"
                />
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-medium text-[#111318]">Subscribed Events</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-px bg-[#E2E6EE] border border-[#E2E6EE] rounded-xl overflow-hidden">
                {ALL_OUTBOUND_WEBHOOK_EVENTS.map((ev) => {
                  const checked = (draft.outboundWebhookEvents ?? []).includes(ev.id);
                  return (
                    <label
                      key={ev.id}
                      className={`p-3.5 text-xs cursor-pointer transition-colors ${
                        checked
                          ? 'bg-[#F0FAF8]'
                          : 'bg-[#F8F9FB] hover:bg-white'
                      }`}
                    >
                      <div className="flex items-center gap-2 font-semibold text-[#111318]">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => handleToggleWebhookEvent(ev.id)}
                          className="accent-[#0D6E66]"
                        />
                        {ev.label}
                      </div>
                      <p className="text-[11px] text-[#475569] mt-1 leading-relaxed">
                        {ev.description}
                      </p>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#F1F4F8]">
              <button
                type="button"
                data-testid="test-outbound-webhook-btn"
                disabled={testingOutbound}
                onClick={() => void handleTestOutbound()}
                className="rb-btn-secondary inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg cursor-pointer disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5 text-[#0D6E66]" />
                {testingOutbound ? 'Sending Test...' : 'Send Signed Test Event'}
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSave(draft, 'Webhook configuration saved.')}
                className="rb-btn-primary px-4 py-2 text-xs font-medium rounded-lg cursor-pointer disabled:opacity-50"
              >
                {saving ? 'Saving...' : 'Save Webhook Settings'}
              </button>
            </div>

            {webhookDeliveries.length > 0 && (
              <div className="pt-3 border-t border-[#E2E6EE] space-y-2">
                <div className="text-xs font-semibold text-[#111318]">
                  Recent Outbound Deliveries ({webhookDeliveries.length})
                </div>
                <div className="space-y-1.5 max-h-44 overflow-y-auto">
                  {webhookDeliveries.map((d, idx) => (
                    <div
                      key={`${d.deliveredAt}-${idx}`}
                      className="px-3 py-2 rounded-lg bg-[#F8F9FB] border border-[#E2E6EE] flex flex-wrap items-center justify-between gap-2 text-xs font-mono"
                    >
                      <span className={d.ok ? 'text-[#15803D] font-semibold' : 'text-[#BE123C] font-semibold'}>
                        {d.ok ? `HTTP ${d.statusCode} OK` : `FAILED (${d.statusCode})`}
                      </span>
                      <span className="text-[#111318]">{d.eventType}</span>
                      <span className="text-[#475569] truncate max-w-[240px]">
                        {d.error || d.signaturePreview || d.deliveredAt.slice(11, 19)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Inbound JSON Receiver & Slack Alert Thresholds */}
          <div className="rb-surface rounded-xl p-5 sm:p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-base font-bold text-[#111318]">
                  Inbound Invoice Webhook Receiver &amp; Slack Alerts
                </h2>
                <p className="text-xs text-[#475569] mt-0.5">
                  Send parsed supplier invoices into RateBook via authenticated JSON POST.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCurl((v) => !v)}
                className="text-xs font-medium text-[#0D6E66] hover:underline cursor-pointer self-start sm:self-auto"
              >
                {showCurl ? 'Hide cURL Example' : 'Show cURL Example'}
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#111318] mb-1">
                  Workspace Inbound Alias
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    readOnly
                    value={draft.inboundAlias}
                    className="flex-1 min-w-0 px-2.5 py-2 text-xs font-mono bg-[#F8F9FB] border border-[#CBD2DE] rounded-lg"
                  />
                  <button
                    type="button"
                    onClick={() => void copyText(draft.inboundAlias, 'alias', setCopiedInboundKey)}
                    className="rb-btn-secondary p-2 rounded-lg cursor-pointer"
                    title="Copy alias"
                  >
                    {copiedInboundKey === 'alias' ? (
                      <Check className="w-3.5 h-3.5 text-[#15803D]" />
                    ) : (
                      <Copy className="w-3.5 h-3.5 text-[#475569]" />
                    )}
                  </button>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-medium text-[#111318]">Bearer Token</label>
                  <button
                    type="button"
                    onClick={() => {
                      const nextToken = rotateWorkspaceToken(workspaceKey);
                      const updated = { ...draft, inboundWebhookToken: nextToken };
                      setDraft(updated);
                      void handleSave(updated, 'Rotated inbound webhook token.');
                    }}
                    className="text-[11px] font-medium text-[#0D6E66] hover:underline cursor-pointer"
                  >
                    Rotate
                  </button>
                </div>
                <input
                  type="text"
                  readOnly
                  value={workspaceToken}
                  className="w-full px-2.5 py-2 text-xs font-mono bg-[#F8F9FB] border border-[#CBD2DE] rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#111318] mb-1">
                  Slack / Teams Alert Webhook
                </label>
                <input
                  type="url"
                  value={draft.slackWebhookUrl}
                  onChange={(e) =>
                    setDraft((prev) => ({ ...prev, slackWebhookUrl: e.target.value }))
                  }
                  placeholder="https://hooks.slack.com/services/..."
                  className="w-full px-2.5 py-2 text-xs font-mono bg-white border border-[#CBD2DE] rounded-lg"
                />
              </div>
            </div>

            {showCurl && (
              <pre className="p-3 bg-[#111318] text-[#F8F9FB] rounded-lg text-[11px] font-mono overflow-x-auto leading-relaxed">
                {buildInboundWebhookCurl(
                  inboundEndpointUrl.replace(/\/api\/inbound-email$/, ''),
                  workspaceKey,
                  workspaceToken
                )}
              </pre>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: DEFAULTS & TOLERANCES */}
      {activeTab === 'defaults' && (
        <div className="rb-surface rounded-xl p-5 sm:p-6 space-y-5">
          <div>
            <h2 className="font-display text-base font-bold text-[#111318]">
              Global Procurement Defaults &amp; Audit Tolerances
            </h2>
            <p className="text-xs text-[#475569] mt-0.5">
              These defaults apply across Overview KPIs, RFQ leveling, Invoice Guard, and Retail
              Margin Guard.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label htmlFor="pref-base-currency" className="block text-xs font-medium text-[#111318] mb-1">
                Base Reporting Currency
              </label>
              <select
                id="pref-base-currency"
                value={draft.baseCurrency}
                onChange={(e) => setDraft((prev) => ({ ...prev, baseCurrency: e.target.value }))}
                className="w-full px-3 py-2 text-xs font-mono bg-white border border-[#CBD2DE] rounded-lg text-[#111318]"
              >
                {SUPPORTED_CURRENCIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="pref-margin-floor" className="block text-xs font-medium text-[#111318] mb-1">
                Target Gross Margin Floor (%)
              </label>
              <input
                id="pref-margin-floor"
                type="number"
                min={5}
                max={85}
                value={draft.targetMarginFloorPct}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    targetMarginFloorPct: Math.max(5, Math.min(85, Number(e.target.value) || 48)),
                  }))
                }
                className="w-full px-3 py-2 text-xs font-mono bg-white border border-[#CBD2DE] rounded-lg text-[#111318]"
              />
            </div>

            <div>
              <label htmlFor="pref-tol-amt" className="block text-xs font-medium text-[#111318] mb-1">
                Invoice Tolerance ($)
              </label>
              <input
                id="pref-tol-amt"
                type="number"
                min={0}
                step="0.01"
                value={draft.invoiceToleranceAmount}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    invoiceToleranceAmount: Math.max(0, Number(e.target.value) || 0),
                  }))
                }
                className="w-full px-3 py-2 text-xs font-mono bg-white border border-[#CBD2DE] rounded-lg text-[#111318]"
              />
            </div>

            <div>
              <label htmlFor="pref-tol-pct" className="block text-xs font-medium text-[#111318] mb-1">
                Invoice Tolerance (%)
              </label>
              <input
                id="pref-tol-pct"
                type="number"
                min={0}
                step="0.1"
                value={draft.invoiceTolerancePct}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    invoiceTolerancePct: Math.max(0, Number(e.target.value) || 0),
                  }))
                }
                className="w-full px-3 py-2 text-xs font-mono bg-white border border-[#CBD2DE] rounded-lg text-[#111318]"
              />
            </div>
          </div>

          <div className="p-4 rounded-xl bg-[#F8F9FB] border border-[#E2E6EE] flex flex-wrap items-center justify-between gap-3 text-xs">
            <div>
              <div className="font-semibold text-[#111318]">
                {fxState.source === 'ecb_live'
                  ? `Live ECB Exchange Rates (${fxState.date})`
                  : `Reference Exchange Rates (${fxState.date})`}
              </div>
              <div className="font-mono text-[#475569] mt-0.5">
                1 EUR = ${(fxState.ratesToUsd.EUR ?? 1.09).toFixed(4)} · 1 GBP = $
                {(fxState.ratesToUsd.GBP ?? 1.27).toFixed(4)} · 1 CAD = $
                {(fxState.ratesToUsd.CAD ?? 0.73).toFixed(4)} · AI PDF Extractions this month:{' '}
                {draft.monthlyAiExtractions ?? 0}
              </div>
            </div>
            <button
              type="button"
              disabled={fxRefreshing}
              onClick={() => void onRefreshFx()}
              className="rb-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${fxRefreshing ? 'animate-spin' : ''}`} />
              Refresh ECB FX
            </button>
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave(draft, 'Workspace defaults saved.')}
              className="rb-btn-primary px-5 py-2 text-xs font-medium rounded-lg cursor-pointer disabled:opacity-50"
            >
              {saving ? 'Saving...' : 'Save Defaults'}
            </button>
          </div>
        </div>
      )}

      {/* TAB 4: DATA & SOVEREIGNTY */}
      {activeTab === 'data' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div className="rb-surface rounded-xl p-5 space-y-4">
            <div>
              <h2 className="font-display text-sm font-bold text-[#111318]">
                Full Workspace Backup &amp; Portability
              </h2>
              <p className="text-xs text-[#475569] mt-1">
                Export your entire workspace (vendors, snapshots, disputes, RFQ scenarios, SKU
                crosswalk, and settings) as portable JSON, or restore from a previous backup.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={onExportWorkspaceBackup}
                className="rb-btn-ink inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Export JSON Backup
              </button>

              <input
                ref={backupFileRef}
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (!file) return;
                  setImportingBackup(true);
                  setSaveError(null);
                  try {
                    await onImportWorkspaceBackup(file);
                    setSaveNotice('Workspace backup restored successfully.');
                  } catch (err: unknown) {
                    setSaveError(
                      err instanceof Error ? err.message : 'Could not restore workspace backup.'
                    );
                  } finally {
                    setImportingBackup(false);
                  }
                }}
              />
              <button
                type="button"
                disabled={importingBackup}
                onClick={() => backupFileRef.current?.click()}
                className="rb-btn-secondary inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg cursor-pointer disabled:opacity-50"
              >
                <Upload className="w-3.5 h-3.5" />
                {importingBackup ? 'Restoring...' : 'Restore JSON Backup'}
              </button>
            </div>
          </div>

          <div className="rb-surface rounded-xl p-5 space-y-4">
            <div>
              <h2 className="font-display text-sm font-bold text-[#111318]">
                Workspace Mode &amp; Reset
              </h2>
              <p className="text-xs text-[#475569] mt-1">
                Switch between a clean empty workspace and interactive sample catalogs, or erase
                saved workspace data.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              {!isCleanWorkspace ? (
                <button
                  type="button"
                  onClick={onStartCleanWorkspace}
                  className="rb-btn-secondary px-4 py-2 text-xs font-medium rounded-lg cursor-pointer"
                >
                  Start Clean Workspace
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onRestoreSamplePreview}
                  className="rb-btn-secondary px-4 py-2 text-xs font-medium rounded-lg cursor-pointer"
                >
                  Load Guided Demo Data
                </button>
              )}

              <ConfirmActionButton
                onConfirm={() => void onEraseAllData()}
                confirmLabel="Confirm Erase Everything"
                ariaLabel="Erase all workspace data"
                idleContent={
                  <span className="inline-flex items-center gap-1.5">
                    <Trash2 className="w-3.5 h-3.5" />
                    Erase Workspace Data
                  </span>
                }
                idleClassName="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-[#BE123C] bg-[#FFF1F2] hover:bg-[#FFE4E6] border border-[#FECDD3] rounded-lg cursor-pointer"
              />
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

import {
  getProviderCredentials,
  setProviderConnection,
  type StoredProviderConnection,
} from './oauthHelpers.ts';
import type { QboRawBill, QboVendorCreditPayload } from '../src/lib/quickbooksBridge.ts';

export function getQuickBooksApiBaseUrl(): string {
  const env = (process.env['QUICKBOOKS_ENVIRONMENT'] ?? 'sandbox').trim().toLowerCase();
  return env === 'production'
    ? 'https://quickbooks.api.intuit.com'
    : 'https://sandbox-quickbooks.api.intuit.com';
}

export async function refreshQuickBooksTokenIfNeeded(
  sessionId: string,
  conn: StoredProviderConnection
): Promise<StoredProviderConnection> {
  // Refresh if expiring within 2 minutes
  const needsRefresh = Boolean(conn.expiresAt && Date.now() >= conn.expiresAt - 120_000);
  if (!needsRefresh) return conn;

  if (!conn.refreshToken) {
    throw new Error('QuickBooks Online access token expired. Please reconnect QuickBooks Online.');
  }

  const creds = getProviderCredentials('quickbooks');
  if (!creds.configured) {
    throw new Error('QuickBooks Online credentials are not configured on the server.');
  }

  const basicAuth = Buffer.from(`${creds.clientId}:${creds.clientSecret}`).toString('base64');
  const body = new URLSearchParams({
    grant_type: 'refresh_token',
    refresh_token: conn.refreshToken,
  });

  const resp = await fetch('https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${basicAuth}`,
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
    },
    body: body.toString(),
    signal: AbortSignal.timeout(8_000),
  });

  const data = (await resp.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    error_description?: string;
  };

  if (!resp.ok || !data.access_token) {
    throw new Error(
      data.error_description || `QuickBooks token refresh failed (HTTP ${resp.status}).`
    );
  }

  const updated: StoredProviderConnection = {
    ...conn,
    accessToken: data.access_token,
    refreshToken: data.refresh_token || conn.refreshToken,
    expiresAt: data.expires_in ? Date.now() + data.expires_in * 1000 : undefined,
  };
  setProviderConnection(sessionId, updated);
  return updated;
}

export async function fetchQuickBooksBills90Days(params: {
  sessionId: string;
  connection: StoredProviderConnection;
  daysBack?: number;
}): Promise<{ bills: QboRawBill[]; vendorCount: number; environment: 'sandbox' | 'production' }> {
  const conn = await refreshQuickBooksTokenIfNeeded(params.sessionId, params.connection);
  if (!conn.realmId) {
    throw new Error('QuickBooks Company Realm ID is missing. Reconnect QuickBooks Online.');
  }

  const baseUrl = getQuickBooksApiBaseUrl();
  const environment = baseUrl.includes('sandbox') ? 'sandbox' : 'production';
  const days = Math.max(7, Math.min(365, params.daysBack ?? 90));
  const sinceDate = new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);

  const billQuery = `SELECT * FROM Bill WHERE TxnDate >= '${sinceDate}' ORDERBY TxnDate DESC MAXRESULTS 100`;
  const vendorQuery = `SELECT Id, DisplayName FROM Vendor MAXRESULTS 100`;

  const [billResp, vendorResp] = await Promise.all([
    fetch(
      `${baseUrl}/v3/company/${encodeURIComponent(conn.realmId)}/query?query=${encodeURIComponent(billQuery)}&minorversion=73`,
      {
        headers: {
          Authorization: `Bearer ${conn.accessToken}`,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(10_000),
      }
    ),
    fetch(
      `${baseUrl}/v3/company/${encodeURIComponent(conn.realmId)}/query?query=${encodeURIComponent(vendorQuery)}&minorversion=73`,
      {
        headers: {
          Authorization: `Bearer ${conn.accessToken}`,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(10_000),
      }
    ),
  ]);

  if (!billResp.ok) {
    const errText = await billResp.text().catch(() => '');
    throw new Error(
      `QuickBooks Bills query failed (HTTP ${billResp.status}): ${errText.slice(0, 180)}`
    );
  }

  const billData = (await billResp.json()) as {
    QueryResponse?: { Bill?: QboRawBill[] };
  };
  const vendorData = vendorResp.ok
    ? ((await vendorResp.json()) as { QueryResponse?: { Vendor?: Array<{ Id: string }> } })
    : { QueryResponse: { Vendor: [] } };

  const bills = Array.isArray(billData.QueryResponse?.Bill) ? billData.QueryResponse!.Bill! : [];
  const vendorCount = Array.isArray(vendorData.QueryResponse?.Vendor)
    ? vendorData.QueryResponse!.Vendor!.length
    : 0;

  return { bills, vendorCount, environment };
}

export async function postQuickBooksVendorCredit(params: {
  sessionId: string;
  connection: StoredProviderConnection;
  payload: QboVendorCreditPayload;
}): Promise<{ vendorCreditId: string; docNumber: string; environment: 'sandbox' | 'production' }> {
  const conn = await refreshQuickBooksTokenIfNeeded(params.sessionId, params.connection);
  if (!conn.realmId) {
    throw new Error('QuickBooks Company Realm ID is missing. Reconnect QuickBooks Online.');
  }

  const baseUrl = getQuickBooksApiBaseUrl();
  const environment = baseUrl.includes('sandbox') ? 'sandbox' : 'production';

  const resp = await fetch(
    `${baseUrl}/v3/company/${encodeURIComponent(conn.realmId)}/vendorcredit?minorversion=73`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${conn.accessToken}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(params.payload),
      signal: AbortSignal.timeout(10_000),
    }
  );

  const data = (await resp.json().catch(() => ({}))) as {
    VendorCredit?: { Id?: string; DocNumber?: string };
    Fault?: { Error?: Array<{ Message?: string; Detail?: string }> };
  };

  if (!resp.ok || !data.VendorCredit?.Id) {
    const detail =
      data.Fault?.Error?.[0]?.Detail ||
      data.Fault?.Error?.[0]?.Message ||
      `QuickBooks VendorCredit write failed (HTTP ${resp.status}).`;
    throw new Error(detail);
  }

  return {
    vendorCreditId: String(data.VendorCredit.Id),
    docNumber: String(data.VendorCredit.DocNumber || params.payload.DocNumber),
    environment,
  };
}

export interface ShopifyCostPushItem {
  sku: string;
  newUnitCost: number;
  suggestedRetailPrice?: number;
}

export interface ShopifyCostPushResult {
  updatedCount: number;
  unmatchedSkus: string[];
  shopDomain: string;
}

export async function pushShopifyVariantCosts(params: {
  connection: StoredProviderConnection;
  items: ShopifyCostPushItem[];
}): Promise<ShopifyCostPushResult> {
  const { connection, items } = params;
  if (!connection.shopDomain) {
    throw new Error('Connected Shopify store domain is missing.');
  }

  // Fetch up to 250 products with variants to map SKU -> inventory_item_id
  const productsResp = await fetch(
    `https://${connection.shopDomain}/admin/api/2024-10/products.json?limit=250&fields=id,variants`,
    {
      headers: {
        'X-Shopify-Access-Token': connection.accessToken,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(10_000),
    }
  );

  if (!productsResp.ok) {
    throw new Error(`Shopify product lookup failed (HTTP ${productsResp.status}).`);
  }

  const productsJson = (await productsResp.json()) as {
    products?: Array<{
      variants?: Array<{ id: number; sku?: string; inventory_item_id?: number }>;
    }>;
  };

  const skuToInventoryItem = new Map<string, number>();
  for (const product of productsJson.products ?? []) {
    for (const variant of product.variants ?? []) {
      const norm = (variant.sku || '').trim().toUpperCase();
      if (norm && variant.inventory_item_id) {
        skuToInventoryItem.set(norm, variant.inventory_item_id);
      }
    }
  }

  let updatedCount = 0;
  const unmatchedSkus: string[] = [];

  for (const item of items.slice(0, 50)) {
    const key = item.sku.trim().toUpperCase();
    const invItemId = skuToInventoryItem.get(key);
    if (!invItemId) {
      unmatchedSkus.push(item.sku);
      continue;
    }

    const updateResp = await fetch(
      `https://${connection.shopDomain}/admin/api/2024-10/inventory_items/${invItemId}.json`,
      {
        method: 'PUT',
        headers: {
          'X-Shopify-Access-Token': connection.accessToken,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          inventory_item: {
            id: invItemId,
            cost: Number(item.newUnitCost.toFixed(2)),
          },
        }),
        signal: AbortSignal.timeout(8_000),
      }
    );

    if (updateResp.ok) {
      updatedCount += 1;
    } else {
      unmatchedSkus.push(item.sku);
    }
  }

  return {
    updatedCount,
    unmatchedSkus,
    shopDomain: connection.shopDomain,
  };
}

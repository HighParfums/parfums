import type { OrderStatus, PaymentStatus } from '../types';

export interface MidtransConfigResponse {
  configured: boolean;
  clientKey: string;
  isProduction: boolean;
  snapJsUrl: string;
}

export interface MidtransTransactionResponse {
  token: string;
  redirectUrl: string;
  midtransOrderId: string;
  grossAmount: number;
  clientKey?: string;
  isProduction?: boolean;
  snapJsUrl?: string;
}

export interface MidtransVerifyResponse {
  midtransOrderId: string;
  transactionId: string;
  paymentType: string;
  transactionStatus: string;
  fraudStatus: string;
  grossAmount: string;
  settlementTime: string;
  paymentStatus: PaymentStatus;
  mappedOrderStatus: OrderStatus;
}

export interface MidtransSnapResult {
  transaction_id?: string;
  order_id?: string;
  payment_type?: string;
  transaction_status?: string;
  status_message?: string;
}

export interface MidtransSnapOutcome {
  outcome: 'success' | 'pending' | 'error' | 'close';
  result?: MidtransSnapResult;
}

declare global {
  interface Window {
    snap?: {
      pay: (
        snapToken: string,
        options?: {
          onSuccess?: (result: MidtransSnapResult) => void;
          onPending?: (result: MidtransSnapResult) => void;
          onError?: (result: MidtransSnapResult) => void;
          onClose?: () => void;
        },
      ) => void;
    };
  }
}

const ALLOWED_SNAP_JS_URLS = new Set([
  'https://app.sandbox.midtrans.com/snap/snap.js',
  'https://app.midtrans.com/snap/snap.js',
]);

export function isAllowedMidtransRedirectUrl(url?: string | null): boolean {
  if (!url) return false;
  return (
    url.startsWith('https://app.sandbox.midtrans.com/') ||
    url.startsWith('https://app.midtrans.com/')
  );
}

let activeBaseOverride: string | null = null;

function normalizeBackendBaseUrl(raw?: string): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return '';

  let normalized = trimmed;
  if (!/^https?:\/\//i.test(normalized)) {
    const isLocal = /^(localhost|127\.0\.0\.1)(:|\/|$)/i.test(normalized);
    normalized = `${isLocal ? 'http' : 'https'}://${normalized}`;
  }

  normalized = normalized.replace(/\/+$/, '');
  if (normalized.toLowerCase().endsWith('/api/midtrans')) {
    normalized = normalized.slice(0, -'/api/midtrans'.length);
  } else if (normalized.toLowerCase().endsWith('/api')) {
    normalized = normalized.slice(0, -'/api'.length);
  }
  return normalized.replace(/\/+$/, '');
}

function buildMidtransUrl(
  base: string,
  endpoint: 'config' | 'create-transaction' | 'verify-status',
): string {
  if (base) {
    return `${base}/api/${endpoint}`;
  }
  return `/api/${endpoint}`;
}

const DEFAULT_VERCEL_MIDTRANS_URL = 'https://parfums-rho.vercel.app';

function getMidtransApiUrl(endpoint: 'config' | 'create-transaction' | 'verify-status'): string {
  if (activeBaseOverride !== null) {
    return buildMidtransUrl(activeBaseOverride, endpoint);
  }
  const customBase = normalizeBackendBaseUrl(import.meta.env.VITE_MIDTRANS_API_URL);
  if (customBase) {
    return buildMidtransUrl(customBase, endpoint);
  }
  return buildMidtransUrl(DEFAULT_VERCEL_MIDTRANS_URL, endpoint);
}

async function parseMidtransJson<T extends Record<string, unknown>>(
  res: Response,
  fallbackError: string,
): Promise<T> {
  const rawText = await res.text();
  let parsed: (T & { error?: unknown }) | null = null;

  if (rawText.trim()) {
    try {
      const json = JSON.parse(rawText) as unknown;
      if (json && typeof json === 'object' && !Array.isArray(json)) {
        parsed = json as T & { error?: unknown };
      }
    } catch {
      parsed = null;
    }
  }

  if (!parsed) {
    throw new Error(
      `${fallbackError}: server mengembalikan respons tidak valid (HTTP ${res.status}).`,
    );
  }

  if (!res.ok) {
    const serverErr =
      typeof parsed.error === 'string' && parsed.error.trim()
        ? parsed.error.trim()
        : `${fallbackError} (HTTP ${res.status}).`;
    throw new Error(serverErr);
  }

  return parsed;
}

export function doesMidtransRedirectMatchMode(
  redirectUrl: string | undefined,
  isProduction: boolean,
): boolean {
  if (!redirectUrl) return true;
  if (isProduction) {
    return redirectUrl.startsWith('https://app.midtrans.com/');
  }
  return redirectUrl.startsWith('https://app.sandbox.midtrans.com/');
}

async function fetchConfigFromUrl(url: string): Promise<MidtransConfigResponse> {
  const res = await fetch(url, { cache: 'no-store' });
  const data = await parseMidtransJson<MidtransConfigResponse & Record<string, unknown>>(
    res,
    'Gagal memuat konfigurasi Midtrans',
  );
  if (typeof data.configured !== 'boolean') {
    throw new Error('Respons konfigurasi Midtrans dari server tidak lengkap.');
  }
  return data;
}

export async function fetchMidtransConfig(): Promise<MidtransConfigResponse> {
  const customBase = normalizeBackendBaseUrl(import.meta.env.VITE_MIDTRANS_API_URL);

  if (customBase) {
    let primaryError: Error | null = null;
    let primaryConfig: MidtransConfigResponse | null = null;

    try {
      primaryConfig = await fetchConfigFromUrl(buildMidtransUrl(customBase, 'config'));
      if (primaryConfig.configured) {
        activeBaseOverride = customBase;
        return primaryConfig;
      }
    } catch (err) {
      primaryError =
        err instanceof Error ? err : new Error('Gagal memuat konfigurasi Midtrans.');
    }

    try {
      const sameOriginConfig = await fetchConfigFromUrl(buildMidtransUrl('', 'config'));
      if (sameOriginConfig.configured) {
        activeBaseOverride = '';
        return sameOriginConfig;
      }
      if (!primaryConfig) {
        activeBaseOverride = '';
        return sameOriginConfig;
      }
    } catch {
      // Ignore same-origin fallback failure if primary custom URL is the real target
    }

    if (primaryConfig) {
      activeBaseOverride = customBase;
      return primaryConfig;
    }

    throw new Error(
      primaryError
        ? `${primaryError.message} (${customBase})`
        : `Gagal memuat konfigurasi Midtrans dari ${customBase}.`,
    );
  }

  try {
    const sameOriginConfig = await fetchConfigFromUrl(buildMidtransUrl('', 'config'));
    if (sameOriginConfig.configured) {
      activeBaseOverride = '';
      return sameOriginConfig;
    }

    try {
      const vercelConfig = await fetchConfigFromUrl(
        buildMidtransUrl(DEFAULT_VERCEL_MIDTRANS_URL, 'config'),
      );
      if (vercelConfig.configured) {
        activeBaseOverride = DEFAULT_VERCEL_MIDTRANS_URL;
        return vercelConfig;
      }
    } catch {
      // Keep same-origin response if fallback backend is unreachable
    }

    activeBaseOverride = '';
    return sameOriginConfig;
  } catch (sameOriginError) {
    try {
      const vercelConfig = await fetchConfigFromUrl(
        buildMidtransUrl(DEFAULT_VERCEL_MIDTRANS_URL, 'config'),
      );
      activeBaseOverride = DEFAULT_VERCEL_MIDTRANS_URL;
      return vercelConfig;
    } catch {
      throw sameOriginError;
    }
  }
}

export async function createMidtransTransaction(
  idToken: string,
  orderId: string,
): Promise<MidtransTransactionResponse> {
  const res = await fetch(getMidtransApiUrl('create-transaction'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({ orderId }),
  });

  const data = await parseMidtransJson<MidtransTransactionResponse & Record<string, unknown>>(
    res,
    'Gagal membuat transaksi Midtrans',
  );
  if (!data.token) {
    throw new Error('Server tidak mengembalikan token pembayaran Midtrans.');
  }
  return data;
}

export async function verifyMidtransStatus(
  idToken: string,
  orderId: string,
  midtransOrderId?: string,
): Promise<MidtransVerifyResponse> {
  const res = await fetch(getMidtransApiUrl('verify-status'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({ orderId, midtransOrderId }),
  });

  return await parseMidtransJson<MidtransVerifyResponse & Record<string, unknown>>(
    res,
    'Gagal memeriksa status pembayaran Midtrans',
  );
}

function normalizePaidVerifyResponse(
  verified: MidtransVerifyResponse,
  fallbackOrderId: string,
  snapResult?: MidtransSnapResult,
): MidtransVerifyResponse {
  if (verified.paymentStatus !== 'paid') {
    return verified;
  }
  const resolvedMidtransOrderId =
    verified.midtransOrderId || snapResult?.order_id || fallbackOrderId;
  return {
    ...verified,
    midtransOrderId: resolvedMidtransOrderId,
    transactionId:
      verified.transactionId || snapResult?.transaction_id || resolvedMidtransOrderId,
    paymentType: verified.paymentType || snapResult?.payment_type || '',
    mappedOrderStatus: 'Diproses',
  };
}

export async function resolveMidtransPaymentSync(
  idToken: string,
  orderId: string,
  midtransOrderId?: string,
  snapOutcome?: MidtransSnapOutcome,
): Promise<MidtransVerifyResponse | null> {
  const fallbackOrderId = midtransOrderId || orderId;
  const isSnapSuccess = snapOutcome?.outcome === 'success';
  let lastVerified: MidtransVerifyResponse | null = null;
  let lastError: unknown = null;

  try {
    lastVerified = await verifyMidtransStatus(idToken, orderId, midtransOrderId);
    if (lastVerified.paymentStatus === 'paid') {
      return normalizePaidVerifyResponse(lastVerified, fallbackOrderId, snapOutcome?.result);
    }
  } catch (err) {
    lastError = err;
  }

  if (isSnapSuccess) {
    await new Promise((resolve) => setTimeout(resolve, 1200));
    try {
      const retried = await verifyMidtransStatus(idToken, orderId, midtransOrderId);
      lastVerified = retried;
      if (retried.paymentStatus === 'paid') {
        return normalizePaidVerifyResponse(retried, fallbackOrderId, snapOutcome?.result);
      }
    } catch (err) {
      lastError = err;
    }

    const snapTxStatus = String(snapOutcome?.result?.transaction_status ?? '').toLowerCase();
    const isRejectedSnap =
      snapTxStatus === 'deny' ||
      snapTxStatus === 'cancel' ||
      snapTxStatus === 'expire' ||
      snapTxStatus === 'failure';

    if (!isRejectedSnap) {
      const resolvedMidtransOrderId =
        snapOutcome?.result?.order_id ||
        lastVerified?.midtransOrderId ||
        fallbackOrderId;
      return {
        midtransOrderId: resolvedMidtransOrderId,
        transactionId:
          snapOutcome?.result?.transaction_id ||
          lastVerified?.transactionId ||
          resolvedMidtransOrderId,
        paymentType:
          snapOutcome?.result?.payment_type || lastVerified?.paymentType || '',
        transactionStatus: snapTxStatus || 'settlement',
        fraudStatus: lastVerified?.fraudStatus || '',
        grossAmount: lastVerified?.grossAmount || '0',
        settlementTime: lastVerified?.settlementTime || new Date().toISOString(),
        paymentStatus: 'paid',
        mappedOrderStatus: 'Diproses',
      };
    }
  }

  if (lastVerified) {
    return lastVerified;
  }
  if (lastError) {
    throw lastError;
  }
  return null;
}

export async function loadMidtransSnapScript(
  snapJsUrl: string,
  clientKey: string,
): Promise<void> {
  if (!ALLOWED_SNAP_JS_URLS.has(snapJsUrl)) {
    throw new Error('URL script Midtrans Snap tidak valid.');
  }
  if (!clientKey) {
    throw new Error('Midtrans Client Key belum dikonfigurasi.');
  }

  const existingScript = document.querySelector<HTMLScriptElement>(
    'script[data-midtrans-snap="true"]',
  );
  if (
    existingScript &&
    existingScript.src === snapJsUrl &&
    existingScript.getAttribute('data-client-key') === clientKey &&
    window.snap
  ) {
    return;
  }

  if (existingScript) {
    existingScript.remove();
  }

  await new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = snapJsUrl;
    script.setAttribute('data-client-key', clientKey);
    script.setAttribute('data-midtrans-snap', 'true');
    script.async = true;
    script.onload = () => {
      if (window.snap) {
        resolve();
      } else {
        reject(new Error('Midtrans Snap gagal diinisialisasi.'));
      }
    };
    script.onerror = () => {
      reject(new Error('Gagal memuat script pembayaran Midtrans Snap.'));
    };
    document.head.appendChild(script);
  });
}

export async function openMidtransSnap(
  snapToken: string,
  config: MidtransConfigResponse,
): Promise<MidtransSnapOutcome> {
  await loadMidtransSnapScript(config.snapJsUrl, config.clientKey);
  if (!window.snap) {
    throw new Error('Midtrans Snap tidak tersedia.');
  }

  return await new Promise<MidtransSnapOutcome>((resolve) => {
    try {
      window.snap!.pay(snapToken, {
        onSuccess: (result) => resolve({ outcome: 'success', result }),
        onPending: (result) => resolve({ outcome: 'pending', result }),
        onError: (result) => resolve({ outcome: 'error', result }),
        onClose: () => resolve({ outcome: 'close' }),
      });
    } catch (err) {
      resolve({
        outcome: 'error',
        result: {
          status_message: err instanceof Error ? err.message : 'Gagal membuka Midtrans Snap.',
        },
      });
    }
  });
}

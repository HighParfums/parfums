import cors from 'cors';
import midtransClient from 'midtrans-client';

export const MAX_ORDER_ITEMS = 50;

export const COURIER_OPTIONS = [
  { id: 'jne', label: 'JNE Reguler', cost: 12000 },
  { id: 'jnt', label: 'J&T Express', cost: 14000 },
  { id: 'sicepat', label: 'SiCepat REG', cost: 10000 },
  { id: 'posaja', label: 'PosAja', cost: 15000 },
  { id: 'anteraja', label: 'AnterAja', cost: 18000 },
];

export const STARTER_PRODUCT_CATALOG = {
  'velvet-rose': { name: 'Velvet Rose', price: 189000 },
  'noir-intense': { name: 'Noir Intense', price: 225000 },
  'blooming-muse': { name: 'Blooming Muse', price: 149000 },
  'oud-prestige': { name: 'Oud Prestige', price: 279000 },
  'pure-serenity': { name: 'Pure Serenity', price: 169000 },
  'amber-dusk': { name: 'Amber Dusk', price: 199000 },
  'citrus-blanc': { name: 'Citrus Blanc', price: 135000 },
  'midnight-bloom': { name: 'Midnight Bloom', price: 215000 },
};

export function cleanEnv(value = '') {
  return String(value)
    .trim()
    .replace(/^['"]|['"]$/g, '')
    .trim();
}

export function sanitizeText(value, maxLen) {
  return String(value ?? '').trim().slice(0, maxLen);
}

export function isValidFirestoreId(value) {
  return (
    typeof value === 'string' &&
    value.length >= 1 &&
    value.length <= 128 &&
    /^[a-zA-Z0-9_-]+$/.test(value)
  );
}

export function isValidMidtransOrderId(value) {
  return (
    typeof value === 'string' &&
    value.length >= 1 &&
    value.length <= 50 &&
    /^[a-zA-Z0-9_-]+$/.test(value)
  );
}

function getCorsMiddleware() {
  const rawOrigins = cleanEnv(process.env.ALLOWED_ORIGINS);
  const allowedList = rawOrigins
    ? rawOrigins
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean)
    : [];

  return cors({
    origin(origin, callback) {
      if (!origin || allowedList.length === 0 || allowedList.includes(origin)) {
        callback(null, true);
        return;
      }
      callback(new Error('Origin tidak diizinkan oleh kebijakan CORS.'));
    },
    methods: ['GET', 'POST', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  });
}

export function runCors(req, res) {
  const middleware = getCorsMiddleware();
  return new Promise((resolve, reject) => {
    middleware(req, res, (err) => {
      if (err) {
        reject(err);
      } else {
        resolve();
      }
    });
  });
}

export function buildMidtransUrls(isProduction) {
  const snapBaseUrl = isProduction
    ? 'https://app.midtrans.com'
    : 'https://app.sandbox.midtrans.com';
  const apiBaseUrl = isProduction
    ? 'https://api.midtrans.com'
    : 'https://api.sandbox.midtrans.com';
  return {
    snapBaseUrl,
    apiBaseUrl,
    snapJsUrl: `${snapBaseUrl}/snap/snap.js`,
  };
}

export function getMidtransSettings(overrideProduction) {
  const serverKey = cleanEnv(process.env.MIDTRANS_SERVER_KEY);
  const clientKey = cleanEnv(process.env.MIDTRANS_CLIENT_KEY);
  const rawProd = cleanEnv(process.env.MIDTRANS_IS_PRODUCTION).toLowerCase();

  const hasSandboxPrefix =
    serverKey.startsWith('SB-') || clientKey.startsWith('SB-');
  const hasProdPrefix =
    serverKey.startsWith('Mid-') &&
    clientKey.startsWith('Mid-') &&
    !hasSandboxPrefix;

  const isEnvExplicit = hasSandboxPrefix;

  let isProduction;
  if (typeof overrideProduction === 'boolean') {
    isProduction = overrideProduction;
  } else if (hasSandboxPrefix) {
    isProduction = false;
  } else if (rawProd === 'true') {
    isProduction = true;
  } else if (rawProd === 'false') {
    isProduction = false;
  } else {
    isProduction = hasProdPrefix;
  }

  return {
    configured: Boolean(serverKey && clientKey),
    serverKey,
    clientKey,
    isProduction,
    isEnvExplicit,
    ...buildMidtransUrls(isProduction),
  };
}

export function createSnapClient(settings, overrideProduction) {
  const isProduction =
    typeof overrideProduction === 'boolean'
      ? overrideProduction
      : settings.isProduction;

  return new midtransClient.Snap({
    isProduction,
    serverKey: settings.serverKey,
    clientKey: settings.clientKey,
  });
}

export function getBearerToken(req) {
  const authHeader = String(req.headers?.authorization ?? '');
  if (!authHeader.startsWith('Bearer ')) return '';
  return authHeader.slice('Bearer '.length).trim();
}

function parseFirestoreValue(raw) {
  if (!raw || typeof raw !== 'object') return undefined;
  if ('stringValue' in raw) return String(raw.stringValue ?? '');
  if ('integerValue' in raw) return Number(raw.integerValue ?? 0);
  if ('doubleValue' in raw) return Number(raw.doubleValue ?? 0);
  if ('booleanValue' in raw) return Boolean(raw.booleanValue);
  if ('timestampValue' in raw) return String(raw.timestampValue ?? '');
  if ('nullValue' in raw) return null;
  if ('arrayValue' in raw) {
    const arr = raw.arrayValue?.values ?? [];
    return arr.map(parseFirestoreValue);
  }
  if ('mapValue' in raw) {
    const fields = raw.mapValue?.fields ?? {};
    const out = {};
    for (const [key, val] of Object.entries(fields)) {
      out[key] = parseFirestoreValue(val);
    }
    return out;
  }
  return undefined;
}

export async function fetchFirestoreDocument(collectionPath, docId, idToken) {
  const projectId = cleanEnv(process.env.FIREBASE_PROJECT_ID);
  const databaseId = cleanEnv(process.env.FIREBASE_DATABASE_ID) || '(default)';

  if (!projectId) {
    const err = new Error('FIREBASE_PROJECT_ID belum dikonfigurasi pada server.');
    err.status = 500;
    throw err;
  }

  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId,
  )}/databases/${encodeURIComponent(databaseId)}/documents/${collectionPath}/${encodeURIComponent(
    docId,
  )}`;

  const headers = {};
  if (idToken) {
    headers.Authorization = `Bearer ${idToken}`;
  }

  const response = await fetch(url, { headers });
  if (response.status === 404) {
    return null;
  }
  if (!response.ok) {
    const errorText = await response.text().catch(() => '');
    const err = new Error(`Firestore read failed (${response.status}): ${errorText}`);
    err.status = response.status;
    throw err;
  }

  const json = await response.json();
  const fields = json.fields ?? {};
  const result = {};
  for (const [key, val] of Object.entries(fields)) {
    result[key] = parseFirestoreValue(val);
  }
  return result;
}

export function mapMidtransStatus(transactionStatus, fraudStatus = '') {
  const tx = String(transactionStatus ?? '').toLowerCase();
  const fraud = String(fraudStatus ?? '').toLowerCase();

  if (tx === 'capture') {
    if (fraud === 'accept' || fraud === '') {
      return { paymentStatus: 'paid', mappedOrderStatus: 'Diproses' };
    }
    if (fraud === 'challenge') {
      return { paymentStatus: 'pending', mappedOrderStatus: 'Menunggu pembayaran' };
    }
    return { paymentStatus: 'failed', mappedOrderStatus: 'Dibatalkan' };
  }

  if (tx === 'settlement') {
    return { paymentStatus: 'paid', mappedOrderStatus: 'Diproses' };
  }
  if (tx === 'pending') {
    return { paymentStatus: 'pending', mappedOrderStatus: 'Menunggu pembayaran' };
  }
  if (tx === 'deny') {
    return { paymentStatus: 'failed', mappedOrderStatus: 'Dibatalkan' };
  }
  if (tx === 'expire') {
    return { paymentStatus: 'expired', mappedOrderStatus: 'Dibatalkan' };
  }
  if (tx === 'cancel') {
    return { paymentStatus: 'cancelled', mappedOrderStatus: 'Dibatalkan' };
  }
  if (tx === 'refund' || tx === 'partial_refund') {
    return { paymentStatus: 'refunded', mappedOrderStatus: 'Dibatalkan' };
  }

  return { paymentStatus: 'pending', mappedOrderStatus: 'Menunggu pembayaran' };
}

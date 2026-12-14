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

export const PARFUM_SIZES = ['1ml', '2ml', '3ml', '5ml', '10ml'];

const DEFAULT_SIZE_PRICE_RATIOS = {
  '1ml': 0.14,
  '2ml': 0.25,
  '3ml': 0.36,
  '5ml': 0.55,
  '10ml': 1,
};

function roundToNearest500(amount) {
  const safe = Math.max(0, Number(amount || 0));
  if (safe === 0) return 0;
  return Math.max(1000, Math.round(safe / 500) * 500);
}

export function resolveProductUnitPrice(productDoc, rawSize) {
  const basePrice = Math.round(Number(productDoc?.price ?? 0));
  if (typeof rawSize !== 'string' || !PARFUM_SIZES.includes(rawSize)) {
    return basePrice;
  }

  const sizePrices = productDoc?.sizePrices;
  if (
    sizePrices &&
    typeof sizePrices === 'object' &&
    typeof sizePrices[rawSize] === 'number' &&
    Number.isFinite(sizePrices[rawSize]) &&
    sizePrices[rawSize] >= 0
  ) {
    return Math.round(Number(sizePrices[rawSize]));
  }

  if (basePrice <= 0) return 0;
  if (rawSize === '10ml') return basePrice;
  return roundToNearest500(basePrice * DEFAULT_SIZE_PRICE_RATIOS[rawSize]);
}

export const STARTER_PRODUCT_CATALOG = {
  'velvet-rose': {
    name: 'Velvet Rose',
    price: 189000,
    sizePrices: { '1ml': 26500, '2ml': 47500, '3ml': 68000, '5ml': 104000, '10ml': 189000 },
  },
  'noir-intense': {
    name: 'Noir Intense',
    price: 225000,
    sizePrices: { '1ml': 31500, '2ml': 56500, '3ml': 81000, '5ml': 124000, '10ml': 225000 },
  },
  'blooming-muse': {
    name: 'Blooming Muse',
    price: 149000,
    sizePrices: { '1ml': 21000, '2ml': 37500, '3ml': 53500, '5ml': 82000, '10ml': 149000 },
  },
  'oud-prestige': {
    name: 'Oud Prestige',
    price: 279000,
    sizePrices: { '1ml': 39000, '2ml': 70000, '3ml': 100500, '5ml': 153500, '10ml': 279000 },
  },
  'pure-serenity': {
    name: 'Pure Serenity',
    price: 169000,
    sizePrices: { '1ml': 23500, '2ml': 42500, '3ml': 61000, '5ml': 93000, '10ml': 169000 },
  },
  'amber-dusk': {
    name: 'Amber Dusk',
    price: 199000,
    sizePrices: { '1ml': 28000, '2ml': 50000, '3ml': 71500, '5ml': 109500, '10ml': 199000 },
  },
  'citrus-blanc': {
    name: 'Citrus Blanc',
    price: 135000,
    sizePrices: { '1ml': 19000, '2ml': 34000, '3ml': 48500, '5ml': 74500, '10ml': 135000 },
  },
  'midnight-bloom': {
    name: 'Midnight Bloom',
    price: 215000,
    sizePrices: { '1ml': 30000, '2ml': 54000, '3ml': 77500, '5ml': 118500, '10ml': 215000 },
  },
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
    (serverKey.startsWith('Mid-') || clientKey.startsWith('Mid-')) &&
    !hasSandboxPrefix;

  const isEnvExplicit = hasSandboxPrefix || hasProdPrefix;

  let isProduction;
  if (typeof overrideProduction === 'boolean') {
    isProduction = overrideProduction;
  } else if (hasSandboxPrefix) {
    isProduction = false;
  } else if (hasProdPrefix) {
    isProduction = true;
  } else if (rawProd === 'true') {
    isProduction = true;
  } else if (rawProd === 'false') {
    isProduction = false;
  } else {
    isProduction = false;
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
  const projectId = cleanEnv(process.env.FIREBASE_PROJECT_ID) || 'spiritual-computing-7lhpf';
  const databaseId =
    cleanEnv(process.env.FIREBASE_DATABASE_ID) ||
    'ai-studio-parfums-07c389a1-271e-4a33-a4c4-972ded749b56';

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

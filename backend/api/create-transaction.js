import {
  buildMidtransUrls,
  cleanEnv,
  COURIER_OPTIONS,
  createSnapClient,
  fetchFirestoreDocument,
  getBearerToken,
  getMidtransSettings,
  isValidFirestoreId,
  MAX_ORDER_ITEMS,
  PARFUM_SIZES,
  resolveProductUnitPrice,
  runCors,
  sanitizeText,
  STARTER_PRODUCT_CATALOG,
} from './_lib/midtrans.js';

const UNPAID_ORDER_TTL_MS = 24 * 60 * 60 * 1000;

export default async function handler(req, res) {
  try {
    await runCors(req, res);
  } catch (err) {
    res.status(403).json({ error: err?.message || 'CORS ditolak.' });
    return;
  }

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method tidak diizinkan. Gunakan POST.' });
    return;
  }

  const idToken = getBearerToken(req);
  if (!idToken) {
    res.status(401).json({ error: 'Autentikasi Firebase diperlukan.' });
    return;
  }

  const settings = getMidtransSettings();
  if (!settings.configured) {
    res.status(503).json({
      error:
        'Gateway Midtrans belum dikonfigurasi. Tambahkan MIDTRANS_SERVER_KEY dan MIDTRANS_CLIENT_KEY di environment variable.',
    });
    return;
  }

  const { orderId } = req.body ?? {};
  if (!isValidFirestoreId(orderId)) {
    res.status(400).json({ error: 'ID pesanan tidak valid.' });
    return;
  }

  try {
    const order = await fetchFirestoreDocument('orders', orderId, idToken);
    if (!order) {
      res.status(404).json({ error: 'Pesanan tidak ditemukan atau akses ditolak.' });
      return;
    }

    if (order.status === 'Menunggu pembayaran' && order.paymentStatus !== 'paid') {
      const createdAtMs =
        typeof order.createdAt === 'string' ? Date.parse(order.createdAt) : NaN;
      if (Number.isFinite(createdAtMs) && Date.now() - createdAtMs >= UNPAID_ORDER_TTL_MS) {
        res.status(410).json({
          error: 'Pesanan melewati batas waktu pembayaran 24 jam.',
        });
        return;
      }
    }

    const rawItems = Array.isArray(order.items) ? order.items : [];
    if (rawItems.length === 0 || rawItems.length > MAX_ORDER_ITEMS) {
      res.status(400).json({ error: 'Daftar item pesanan tidak valid.' });
      return;
    }

    const verifiedItemDetails = [];
    let computedSubtotal = 0;

    for (const rawItem of rawItems) {
      if (!rawItem || typeof rawItem !== 'object') {
        res.status(400).json({ error: 'Format item pesanan tidak valid.' });
        return;
      }
      const productId = rawItem.productId;
      const quantity = Math.floor(Number(rawItem.quantity));

      if (!isValidFirestoreId(productId) || !Number.isFinite(quantity) || quantity < 1 || quantity > 100) {
        res.status(400).json({ error: 'Produk atau kuantitas pesanan tidak valid.' });
        return;
      }

      let productDoc = await fetchFirestoreDocument('products', productId);
      if (!productDoc && STARTER_PRODUCT_CATALOG[productId]) {
        productDoc = STARTER_PRODUCT_CATALOG[productId];
      }

      if (!productDoc) {
        res.status(400).json({ error: `Produk ${productId} tidak ditemukan di katalog.` });
        return;
      }

      const rawSize = typeof rawItem.size === 'string' && PARFUM_SIZES.includes(rawItem.size)
        ? rawItem.size
        : '';
      const unitPrice = resolveProductUnitPrice(productDoc, rawSize);
      if (!Number.isFinite(unitPrice) || unitPrice < 0) {
        res.status(400).json({ error: `Harga produk ${productId} tidak valid.` });
        return;
      }

      const baseName = String(productDoc.name || rawItem.name || 'Parfum');
      const itemName = sanitizeText(`${baseName}${rawSize ? ` (${rawSize})` : ''}`, 50);
      computedSubtotal += unitPrice * quantity;
      verifiedItemDetails.push({
        id: `${productId}${rawSize ? `-${rawSize}` : ''}`.slice(0, 50),
        name: itemName,
        price: unitPrice,
        quantity,
      });
    }

    const courierText = String(order.courier ?? '');
    const matchedCourier = COURIER_OPTIONS.find((opt) =>
      courierText.toLowerCase().startsWith(opt.label.toLowerCase()),
    );
    if (!matchedCourier) {
      res.status(400).json({ error: 'Kurir pengiriman tidak dikenali.' });
      return;
    }

    const shippingCost = Math.round(matchedCourier.cost);
    const grossAmount = computedSubtotal + shippingCost;
    const storedTotal = Math.round(Number(order.total ?? 0));

    if (storedTotal !== grossAmount) {
      res.status(400).json({
        error: 'Total pesanan tidak sesuai dengan harga katalog terbaru.',
      });
      return;
    }

    verifiedItemDetails.push({
      id: `ship-${matchedCourier.id}`,
      name: sanitizeText(`Ongkir ${matchedCourier.label}`, 50),
      price: shippingCost,
      quantity: 1,
    });

    const baseId = orderId.slice(0, 32);
    const midtransOrderId = `${baseId}-${Date.now().toString(36)}`.slice(0, 50);

    const customerName = sanitizeText(String(order.customerName || 'Pelanggan'), 100);
    const customerEmail = sanitizeText(String(order.customerEmail || ''), 254);
    const customerAddress = sanitizeText(
      String(order.address || '').replace(/\r?\n+/g, ', '),
      200,
    );
    const customerPhone = sanitizeText(String(order.phone || ''), 20);
    const appBaseUrl =
      cleanEnv(process.env.APP_URL) ||
      `${req.headers['x-forwarded-proto'] || 'https'}://${req.headers.host || 'localhost:3000'}`;

    const snapPayload = {
      transaction_details: {
        order_id: midtransOrderId,
        gross_amount: grossAmount,
      },
      item_details: verifiedItemDetails,
      customer_details: {
        first_name: customerName,
        email: customerEmail,
        phone: customerPhone,
        shipping_address: {
          first_name: customerName,
          phone: customerPhone,
          address: customerAddress,
          country_code: 'IDN',
        },
      },
      callbacks: {
        finish: appBaseUrl,
      },
    };

    let activeProduction = settings.isProduction;
    let activeUrls = buildMidtransUrls(activeProduction);
    let transaction;

    try {
      const snap = createSnapClient(settings, activeProduction);
      transaction = await snap.createTransaction(snapPayload);
    } catch (firstErr) {
      const statusCode = Number(firstErr?.httpStatusCode || firstErr?.ApiResponse?.status_code || 0);
      if (statusCode === 401 && !settings.isEnvExplicit) {
        activeProduction = !activeProduction;
        activeUrls = buildMidtransUrls(activeProduction);
        const altSnap = createSnapClient(settings, activeProduction);
        transaction = await altSnap.createTransaction(snapPayload);
      } else {
        throw firstErr;
      }
    }

    const token = String(transaction?.token ?? '');
    const redirectUrl = String(transaction?.redirect_url ?? '');
    const safeRedirectUrl =
      redirectUrl.startsWith('https://app.sandbox.midtrans.com/') ||
      redirectUrl.startsWith('https://app.midtrans.com/')
        ? redirectUrl
        : '';

    if (!token) {
      res.status(502).json({ error: 'Midtrans tidak mengembalikan Snap token.' });
      return;
    }

    res.status(200).json({
      token,
      redirectUrl: safeRedirectUrl,
      midtransOrderId,
      grossAmount,
      clientKey: settings.clientKey,
      isProduction: activeProduction,
      snapJsUrl: activeUrls.snapJsUrl,
    });
  } catch (error) {
    const status = Number(error?.status || error?.httpStatusCode || 500);
    const message =
      error?.ApiResponse?.error_messages?.join('; ') ||
      (error instanceof Error ? error.message : 'Gagal membuat transaksi Midtrans.');
    res.status(status >= 400 && status < 600 ? status : 500).json({ error: message });
  }
}

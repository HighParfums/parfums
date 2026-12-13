import {
  createSnapClient,
  fetchFirestoreDocument,
  getBearerToken,
  getMidtransSettings,
  isValidFirestoreId,
  isValidMidtransOrderId,
  mapMidtransStatus,
  runCors,
} from './_lib/midtrans.js';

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

  const { orderId, midtransOrderId } = req.body ?? {};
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

    const storedMidtransId =
      typeof order.midtransOrderId === 'string' ? order.midtransOrderId : '';
    const lookupOrderId = isValidMidtransOrderId(midtransOrderId)
      ? midtransOrderId
      : isValidMidtransOrderId(storedMidtransId)
        ? storedMidtransId
        : orderId;

    let statusJson;
    try {
      const snap = createSnapClient(settings, settings.isProduction);
      statusJson = await snap.transaction.status(lookupOrderId);
    } catch (firstErr) {
      const statusCode = Number(firstErr?.httpStatusCode || firstErr?.ApiResponse?.status_code || 0);
      if (statusCode === 401 && !settings.isEnvExplicit) {
        const altSnap = createSnapClient(settings, !settings.isProduction);
        statusJson = await altSnap.transaction.status(lookupOrderId);
      } else if (statusCode === 404) {
        res.status(200).json({
          midtransOrderId: lookupOrderId,
          transactionId: '',
          paymentType: '',
          transactionStatus: 'unpaid',
          fraudStatus: '',
          grossAmount: String(order.total ?? '0'),
          settlementTime: '',
          paymentStatus: 'unpaid',
          mappedOrderStatus: 'Menunggu pembayaran',
        });
        return;
      } else {
        throw firstErr;
      }
    }

    const txStatus = String(statusJson?.transaction_status ?? 'pending');
    const fraudStatus = String(statusJson?.fraud_status ?? '');
    const mapped = mapMidtransStatus(txStatus, fraudStatus);

    res.status(200).json({
      midtransOrderId: String(statusJson?.order_id ?? lookupOrderId),
      transactionId: String(statusJson?.transaction_id ?? ''),
      paymentType: String(statusJson?.payment_type ?? ''),
      transactionStatus: txStatus,
      fraudStatus,
      grossAmount: String(statusJson?.gross_amount ?? order.total ?? '0'),
      settlementTime: String(statusJson?.settlement_time ?? ''),
      ...mapped,
    });
  } catch (error) {
    const status = Number(error?.status || error?.httpStatusCode || 500);
    const message =
      error instanceof Error ? error.message : 'Gagal memeriksa status pembayaran Midtrans.';
    res.status(status >= 400 && status < 600 ? status : 500).json({ error: message });
  }
}

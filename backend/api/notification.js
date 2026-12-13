import crypto from 'node:crypto';
import {
  getMidtransSettings,
  mapMidtransStatus,
  runCors,
  sanitizeText,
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

  const settings = getMidtransSettings();
  if (!settings.serverKey) {
    res.status(503).json({ error: 'MIDTRANS_SERVER_KEY belum dikonfigurasi.' });
    return;
  }

  const body = req.body ?? {};
  const orderId = typeof body.order_id === 'string' ? body.order_id : '';
  const statusCode = typeof body.status_code === 'string' ? body.status_code : '';
  const grossAmount = typeof body.gross_amount === 'string' ? body.gross_amount : '';
  const signatureKey = typeof body.signature_key === 'string' ? body.signature_key : '';

  if (!orderId || !statusCode || !grossAmount || !signatureKey) {
    res.status(400).json({ error: 'Payload notifikasi Midtrans tidak lengkap.' });
    return;
  }

  const expectedHash = crypto
    .createHash('sha512')
    .update(`${orderId}${statusCode}${grossAmount}${settings.serverKey}`)
    .digest('hex');

  const incomingBuf = Buffer.from(signatureKey.toLowerCase(), 'utf-8');
  const expectedBuf = Buffer.from(expectedHash.toLowerCase(), 'utf-8');

  if (
    incomingBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(incomingBuf, expectedBuf)
  ) {
    res.status(401).json({ error: 'Signature notifikasi Midtrans tidak valid.' });
    return;
  }

  const transactionStatus = sanitizeText(String(body.transaction_status ?? ''), 40);
  const fraudStatus = sanitizeText(String(body.fraud_status ?? ''), 40);
  const mapped = mapMidtransStatus(transactionStatus, fraudStatus);

  res.status(200).json({
    received: true,
    orderId,
    transactionId: sanitizeText(String(body.transaction_id ?? ''), 100),
    paymentType: sanitizeText(String(body.payment_type ?? ''), 64),
    transactionStatus,
    fraudStatus,
    ...mapped,
  });
}

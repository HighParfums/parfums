import { getMidtransSettings, runCors } from './_lib/midtrans.js';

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

  if (req.method !== 'GET') {
    res.status(405).json({ error: 'Method tidak diizinkan.' });
    return;
  }

  const settings = getMidtransSettings();
  res.status(200).json({
    configured: settings.configured,
    clientKey: settings.configured ? settings.clientKey : '',
    isProduction: settings.isProduction,
    snapJsUrl: settings.snapJsUrl,
  });
}

import { runCors } from './_lib/midtrans.js';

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

  res.status(200).json({ ok: true });
}

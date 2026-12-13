# High Parfums — Backend Serverless (Midtrans + CORS)

Folder `backend/` ini berisi backend serverless Node.js siap deploy (misalnya ke **Vercel** langsung dari repository GitHub Anda) untuk mendukung pembayaran **Midtrans Snap** saat frontend di-host secara statis di **GitHub Pages**.

## Struktur Folder
- `package.json` — Dependensi `midtrans-client` dan `cors`
- `vercel.json` — Routing alias agar kompatibel dengan `/api/midtrans/*` maupun `/api/*`
- `.env.example` — Daftar environment variables yang dibutuhkan
- `api/health.js` — Cek status server (`GET /api/health`)
- `api/config.js` — Konfigurasi Snap Client Key (`GET /api/config` atau `/api/midtrans/config`)
- `api/create-transaction.js` — Membuat token transaksi Midtrans Snap (`POST /api/create-transaction` atau `/api/midtrans/create-transaction`)
- `api/verify-status.js` — Verifikasi status transaksi ke Midtrans (`POST /api/verify-status` atau `/api/midtrans/verify-status`)
- `api/notification.js` — Webhook notifikasi Midtrans dengan verifikasi SHA-512 signature (`POST /api/notification` atau `/api/midtrans/notification`)

## Cara Deploy dari GitHub ke Vercel
1. Push repository ini ke GitHub.
2. Buka [Vercel](https://vercel.com/) → **Add New Project** → pilih repository GitHub Anda.
3. Pada pengaturan **Root Directory**, ubah menjadi `backend`.
4. Tambahkan Environment Variables berikut di Vercel Project Settings:
   - `MIDTRANS_SERVER_KEY`
   - `MIDTRANS_CLIENT_KEY`
   - `MIDTRANS_IS_PRODUCTION` (`false` untuk Sandbox, `true` untuk Production)
   - `FIREBASE_PROJECT_ID` (`spiritual-computing-7lhpf`)
   - `FIREBASE_DATABASE_ID` (`ai-studio-parfums-07c389a1-271e-4a33-a4c4-972ded749b56`)
   - `ALLOWED_ORIGINS` (contoh: `https://rendideveloper.github.io,http://localhost:3000`)
5. Klik **Deploy**.
6. Jika frontend di-host di GitHub Pages, setel variable `VITE_MIDTRANS_API_URL` ke URL deployment Vercel Anda (misalnya `https://high-parfums-backend.vercel.app`) saat build frontend.

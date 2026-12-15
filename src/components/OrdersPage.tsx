import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Clock3,
  Copy,
  CreditCard,
  ExternalLink,
  Eye,
  MapPin,
  MessageCircle,
  Package,
  RefreshCw,
  ShoppingBag,
  Truck,
  X,
  XCircle,
} from 'lucide-react';
import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { useAuth } from '../context/AuthContext';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  ADMIN_WHATSAPP_NUMBER,
  buildDanaWhatsAppUrl,
  DANA_PAYMENT_METHOD,
  formatPaymentStatusLabel,
  formatRupiah,
  formatUnpaidCountdown,
  getUnpaidOrderRemainingMs,
  isOrderUnpaidAwaitingPayment,
  isUnpaidOrderExpired,
  LIMITS,
  MIDTRANS_PAYMENT_METHOD,
  sanitizeText,
  type Order,
  type OrderStatus,
  type Product,
} from '../types';
import {
  createMidtransTransaction,
  doesMidtransRedirectMatchMode,
  fetchMidtransConfig,
  isAllowedMidtransRedirectUrl,
  openMidtransSnap,
  resolveMidtransPaymentSync,
  type MidtransVerifyResponse,
} from '../utils/midtrans';
import { FragranceArtwork } from './FragranceArtwork';

type OrderFilterTab =
  | 'all'
  | 'unpaid'
  | 'processing'
  | 'shipped'
  | 'completed'
  | 'cancelled';

interface OrdersPageProps {
  products: Product[];
  onBackToStore: () => void;
  onExploreCatalog: () => void;
  onShowToast: (message: string) => void;
  embedded?: boolean;
}

function getOrderTimestampSeconds(order: Order): number {
  const ts = order.createdAt as { seconds?: number } | undefined;
  return typeof ts?.seconds === 'number' ? ts.seconds : 0;
}

function formatOrderDate(order: Order): string {
  const seconds = getOrderTimestampSeconds(order);
  if (!seconds) return 'Baru saja';
  return new Date(seconds * 1000).toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getStatusPresentation(order: Order): {
  label: string;
  toneClass: string;
  Icon: typeof Clock3;
} {
  switch (order.status) {
    case 'Menunggu pembayaran':
      return {
        label: 'Menunggu Pembayaran',
        toneClass: 'text-[#9b6b19]',
        Icon: CreditCard,
      };
    case 'Menunggu konfirmasi':
      return {
        label: 'Menunggu Konfirmasi',
        toneClass: 'text-[#8f6c43]',
        Icon: Clock3,
      };
    case 'Diproses':
      return {
        label: 'Sedang Diproses',
        toneClass: 'text-[#5c2b35]',
        Icon: Package,
      };
    case 'Dikirim':
      return {
        label: 'Dalam Pengiriman',
        toneClass: 'text-[#285d7a]',
        Icon: Truck,
      };
    case 'Selesai':
      return {
        label: 'Pesanan Selesai',
        toneClass: 'text-[#1f7a47]',
        Icon: CheckCircle2,
      };
    case 'Dibatalkan':
      return {
        label: 'Dibatalkan',
        toneClass: 'text-[#9f2f2f]',
        Icon: XCircle,
      };
    default:
      return {
        label: order.status,
        toneClass: 'text-[#5c2b35]',
        Icon: Package,
      };
  }
}

function formatIsoDateTime(iso?: string): string {
  if (!iso) return '';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  return new Date(ms).toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getCustomerWorkflowStepIndex(status: OrderStatus): number {
  if (status === 'Menunggu pembayaran' || status === 'Menunggu konfirmasi') return 0;
  if (status === 'Diproses') return 1;
  if (status === 'Dikirim') return 2;
  if (status === 'Selesai') return 3;
  return -1;
}

const ORDER_PROGRESS_STEPS = [
  { key: 'entry', label: 'Pesanan Dibuat' },
  { key: 'Diproses', label: 'Diproses' },
  { key: 'Dikirim', label: 'Dikirim' },
  { key: 'Selesai', label: 'Selesai' },
] as const;

export function OrdersPage({
  products,
  onBackToStore,
  onExploreCatalog,
  onShowToast,
  embedded = false,
}: OrdersPageProps) {
  const { user, authReady, authLoading, authError, loginWithGoogle, clearAuthError } =
    useAuth();

  const [orders, setOrders] = useState<Order[]>([]);
  const [loadingOrders, setLoadingOrders] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [activeFilter, setActiveFilter] = useState<OrderFilterTab>('all');
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [copiedTrackingOrderId, setCopiedTrackingOrderId] = useState<string | null>(null);
  const deletingExpiredIdsRef = useRef<Set<string>>(new Set());
  const lastAutoVerifyAtRef = useRef<Record<string, number>>({});
  const autoVerifyInFlightRef = useRef<Set<string>>(new Set());

  const productById = useMemo(() => {
    const map = new Map<string, Product>();
    for (const p of products) {
      map.set(p.id, p);
    }
    return map;
  }, [products]);

  useEffect(() => {
    if (!authReady || !user?.uid) {
      setOrders([]);
      setLoadingOrders(false);
      return;
    }

    setLoadingOrders(true);
    const q = query(
      collection(db, 'orders'),
      where('customerUid', '==', user.uid),
      limit(25),
    );

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const list = snapshot.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<Order, 'id'>),
        }));
        list.sort((a, b) => getOrderTimestampSeconds(b) - getOrderTimestampSeconds(a));
        setOrders(list);
        setLoadingOrders(false);
      },
      (error) => {
        setLoadingOrders(false);
        console.warn('Gagal memuat riwayat pesanan:', error);
      },
    );

    return unsubscribe;
  }, [authReady, user?.uid]);

  useEffect(() => {
    if (!authReady || !user?.uid) return;
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [authReady, user?.uid]);

  useEffect(() => {
    if (!authReady || !user?.uid || orders.length === 0) return;
    const expiredOrders = orders.filter(
      (order) =>
        isUnpaidOrderExpired(order, nowMs) &&
        !deletingExpiredIdsRef.current.has(order.id),
    );
    if (expiredOrders.length === 0) return;

    expiredOrders.forEach((order) => deletingExpiredIdsRef.current.add(order.id));
    void Promise.allSettled(
      expiredOrders.map((order) => deleteDoc(doc(db, 'orders', order.id))),
    );
  }, [authReady, user?.uid, orders, nowMs]);

  const visibleOrders = useMemo(
    () => orders.filter((order) => !isUnpaidOrderExpired(order, nowMs)),
    [orders, nowMs],
  );

  const selectedOrder = useMemo(
    () => (selectedOrderId ? visibleOrders.find((o) => o.id === selectedOrderId) ?? null : null),
    [visibleOrders, selectedOrderId],
  );

  const persistVerifiedOrderStatus = useCallback(
    async (order: Order, verified: MidtransVerifyResponse) => {
      if (order.status !== 'Menunggu pembayaran') return;
      try {
        await updateDoc(doc(db, 'orders', order.id), {
          status: verified.mappedOrderStatus,
          paymentStatus: verified.paymentStatus,
          midtransOrderId: sanitizeText(verified.midtransOrderId, LIMITS.MAX_MIDTRANS_ID_LENGTH),
          midtransTransactionId: sanitizeText(
            verified.transactionId,
            LIMITS.MAX_MIDTRANS_ID_LENGTH,
          ),
          midtransPaymentType: sanitizeText(
            verified.paymentType,
            LIMITS.MAX_PAYMENT_TYPE_LENGTH,
          ),
          paidAt: sanitizeText(
            verified.settlementTime || (verified.paymentStatus === 'paid' ? new Date().toISOString() : ''),
            LIMITS.MAX_PAID_AT_LENGTH,
          ),
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `orders/${order.id}`);
      }
    },
    [],
  );

  const autoCheckPendingMidtransOrders = useCallback(
    async (force = false) => {
      if (!authReady || !user) return;
      const pendingMidtrans = visibleOrders.filter(
        (order) =>
          order.payment === MIDTRANS_PAYMENT_METHOD &&
          order.status === 'Menunggu pembayaran' &&
          Boolean(order.midtransOrderId),
      );
      if (pendingMidtrans.length === 0) return;

      const now = Date.now();
      const targets = pendingMidtrans.filter((order) => {
        if (autoVerifyInFlightRef.current.has(order.id)) return false;
        if (force) return true;
        const lastChecked = lastAutoVerifyAtRef.current[order.id] ?? 0;
        return now - lastChecked > 12_000;
      });
      if (targets.length === 0) return;

      try {
        const cfg = await fetchMidtransConfig();
        if (!cfg.configured) return;
        const idToken = await user.getIdToken();

        for (const order of targets) {
          autoVerifyInFlightRef.current.add(order.id);
          lastAutoVerifyAtRef.current[order.id] = Date.now();
          try {
            const verified = await resolveMidtransPaymentSync(
              idToken,
              order.id,
              order.midtransOrderId,
            );
            if (!verified) continue;
            if (
              verified.paymentStatus === 'paid' ||
              verified.mappedOrderStatus === 'Dibatalkan'
            ) {
              await persistVerifiedOrderStatus(order, verified);
              if (verified.paymentStatus === 'paid') {
                onShowToast(
                  `Pembayaran #${order.id.slice(0, 8).toUpperCase()} terverifikasi! Pesanan otomatis masuk ke tahap Diproses.`,
                );
              }
            }
          } catch {
            // Silent background check
          } finally {
            autoVerifyInFlightRef.current.delete(order.id);
          }
        }
      } catch {
        // Ignore silent config/network error
      }
    },
    [authReady, user, visibleOrders, persistVerifiedOrderStatus, onShowToast],
  );

  useEffect(() => {
    if (!authReady || !user || visibleOrders.length === 0) return;
    void autoCheckPendingMidtransOrders(false);

    const onFocus = () => void autoCheckPendingMidtransOrders(true);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void autoCheckPendingMidtransOrders(true);
      }
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [authReady, user, visibleOrders, autoCheckPendingMidtransOrders]);

  const metrics = useMemo(() => {
    let activeCount = 0;
    let completedCount = 0;
    let unpaidCount = 0;
    let processingCount = 0;
    let shippedCount = 0;
    let cancelledCount = 0;

    for (const order of visibleOrders) {
      if (order.status === 'Menunggu pembayaran') {
        unpaidCount += 1;
        activeCount += 1;
      } else if (order.status === 'Menunggu konfirmasi' || order.status === 'Diproses') {
        processingCount += 1;
        activeCount += 1;
      } else if (order.status === 'Dikirim') {
        shippedCount += 1;
        activeCount += 1;
      } else if (order.status === 'Selesai') {
        completedCount += 1;
      } else if (order.status === 'Dibatalkan') {
        cancelledCount += 1;
      }
    }

    return {
      total: visibleOrders.length,
      activeCount,
      completedCount,
      unpaidCount,
      processingCount,
      shippedCount,
      cancelledCount,
    };
  }, [visibleOrders]);

  const filteredOrders = useMemo(() => {
    switch (activeFilter) {
      case 'unpaid':
        return visibleOrders.filter((o) => o.status === 'Menunggu pembayaran');
      case 'processing':
        return visibleOrders.filter(
          (o) => o.status === 'Menunggu konfirmasi' || o.status === 'Diproses',
        );
      case 'shipped':
        return visibleOrders.filter((o) => o.status === 'Dikirim');
      case 'completed':
        return visibleOrders.filter((o) => o.status === 'Selesai');
      case 'cancelled':
        return visibleOrders.filter((o) => o.status === 'Dibatalkan');
      default:
        return visibleOrders;
    }
  }, [visibleOrders, activeFilter]);

  const handleCopyTrackingNumber = async (orderId: string, trackingNumber: string) => {
    try {
      await navigator.clipboard.writeText(trackingNumber);
      setCopiedTrackingOrderId(orderId);
      onShowToast(`Nomor resi ${trackingNumber} disalin.`);
      window.setTimeout(() => {
        setCopiedTrackingOrderId((prev) => (prev === orderId ? null : prev));
      }, 2000);
    } catch {
      onShowToast(`Salin nomor resi: ${trackingNumber}`);
    }
  };

  const handleSyncMidtransOrder = async (order: Order) => {
    if (!user) return;
    setBusyOrderId(order.id);
    try {
      const cfg = await fetchMidtransConfig();
      if (!cfg.configured) {
        onShowToast('Backend Midtrans belum terhubung. Setel VITE_MIDTRANS_API_URL ke URL backend Vercel Anda.');
        return;
      }

      const idToken = await user.getIdToken();
      const verified = await resolveMidtransPaymentSync(idToken, order.id, order.midtransOrderId);
      if (!verified) return;

      await persistVerifiedOrderStatus(order, verified);
      if (verified.paymentStatus === 'paid') {
        onShowToast('Pembayaran berhasil! Pesanan otomatis masuk ke tahap Diproses.');
      } else {
        onShowToast(`Status pembayaran: ${formatPaymentStatusLabel(verified.paymentStatus)}.`);
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Gagal memeriksa status Midtrans.';
      onShowToast(msg);
    } finally {
      setBusyOrderId(null);
    }
  };

  const handlePayWithMidtrans = async (order: Order) => {
    if (!user) return;
    setBusyOrderId(order.id);
    try {
      const cfg = await fetchMidtransConfig();
      if (!cfg.configured) {
        onShowToast(
          'Backend Midtrans belum terhubung. Setel VITE_MIDTRANS_API_URL ke URL backend Vercel Anda (atau isi kunci Midtrans di server).',
        );
        return;
      }

      const idToken = await user.getIdToken();

      let snapToken = order.midtransSnapToken;
      let midtransOrderId = order.midtransOrderId;
      let snapCfg = cfg;
      let createdFreshToken = false;

      const tokenMatchesMode = Boolean(
        snapToken &&
          midtransOrderId &&
          doesMidtransRedirectMatchMode(order.midtransRedirectUrl, cfg.isProduction),
      );

      if (!tokenMatchesMode) {
        const tx = await createMidtransTransaction(idToken, order.id);
        createdFreshToken = true;
        snapToken = tx.token;
        midtransOrderId = tx.midtransOrderId;
        snapCfg = {
          ...cfg,
          clientKey: tx.clientKey || cfg.clientKey,
          snapJsUrl: tx.snapJsUrl || cfg.snapJsUrl,
          isProduction: tx.isProduction ?? cfg.isProduction,
        };

        await updateDoc(doc(db, 'orders', order.id), {
          midtransOrderId: sanitizeText(tx.midtransOrderId, LIMITS.MAX_MIDTRANS_ID_LENGTH),
          midtransSnapToken: sanitizeText(tx.token, LIMITS.MAX_SNAP_TOKEN_LENGTH),
          midtransRedirectUrl: sanitizeText(tx.redirectUrl, LIMITS.MAX_REDIRECT_URL_LENGTH),
          paymentStatus: 'pending',
          updatedAt: serverTimestamp(),
        }).catch((err) => console.warn('Gagal simpan token Snap:', err));
      }

      let outcome = await openMidtransSnap(snapToken!, snapCfg);
      if (outcome.outcome === 'error' && !createdFreshToken) {
        const tx = await createMidtransTransaction(idToken, order.id);
        snapToken = tx.token;
        midtransOrderId = tx.midtransOrderId;
        snapCfg = {
          ...cfg,
          clientKey: tx.clientKey || cfg.clientKey,
          snapJsUrl: tx.snapJsUrl || cfg.snapJsUrl,
          isProduction: tx.isProduction ?? cfg.isProduction,
        };
        await updateDoc(doc(db, 'orders', order.id), {
          midtransOrderId: sanitizeText(tx.midtransOrderId, LIMITS.MAX_MIDTRANS_ID_LENGTH),
          midtransSnapToken: sanitizeText(tx.token, LIMITS.MAX_SNAP_TOKEN_LENGTH),
          midtransRedirectUrl: sanitizeText(tx.redirectUrl, LIMITS.MAX_REDIRECT_URL_LENGTH),
          paymentStatus: 'pending',
          updatedAt: serverTimestamp(),
        }).catch((err) => console.warn('Gagal simpan ulang token Snap:', err));
        outcome = await openMidtransSnap(snapToken, snapCfg);
      }

      let verified: MidtransVerifyResponse | null = null;
      try {
        verified = await resolveMidtransPaymentSync(
          idToken,
          order.id,
          midtransOrderId,
          outcome,
        );
        if (verified) {
          await persistVerifiedOrderStatus(order, verified);
        }
      } catch (err) {
        console.warn('Gagal memverifikasi status Midtrans:', err);
      }

      if (outcome.outcome === 'success' || verified?.paymentStatus === 'paid') {
        onShowToast('Pembayaran berhasil! Pesanan otomatis masuk ke tahap Diproses.');
      } else if (outcome.outcome === 'error' || verified?.paymentStatus === 'failed') {
        const reason = outcome.result?.status_message || 'Kendala dari jendela Snap Midtrans.';
        onShowToast(`Midtrans Snap mengembalikan kendala: ${reason}`);
      } else if (outcome.outcome === 'pending' || verified?.paymentStatus === 'pending') {
        onShowToast('Menunggu penyelesaian pembayaran.');
      } else {
        onShowToast('Jendela pembayaran ditutup.');
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Gagal membuka pembayaran Midtrans.';
      onShowToast(msg);
    } finally {
      setBusyOrderId(null);
    }
  };

  const filterTabs: { id: OrderFilterTab; label: string; count: number }[] = [
    { id: 'all', label: 'Semua', count: metrics.total },
    { id: 'unpaid', label: 'Menunggu Bayar', count: metrics.unpaidCount },
    { id: 'processing', label: 'Diproses', count: metrics.processingCount },
    { id: 'shipped', label: 'Dikirim', count: metrics.shippedCount },
    { id: 'completed', label: 'Selesai', count: metrics.completedCount },
    { id: 'cancelled', label: 'Dibatalkan', count: metrics.cancelledCount },
  ];

  return (
    <div className={embedded ? 'w-full space-y-5' : 'max-w-5xl mx-auto w-full space-y-6 py-4 sm:py-6'}>
      {!embedded && (
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-[#e8e4dc]">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-xs text-[#6b655f]">
              <button
                type="button"
                onClick={onBackToStore}
                className="inline-flex items-center gap-1 hover:text-[#181514] cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Beranda</span>
              </button>
              <span aria-hidden="true">/</span>
              <span className="text-[#8f6c43] font-semibold">Riwayat Pesanan</span>
            </div>
            <h1 className="font-serif text-3xl sm:text-4xl text-[#181514]">
              Pesanan Saya
            </h1>
            <p className="text-xs sm:text-sm text-[#6b655f]">
              Pantau status pembayaran, pengemasan, dan pengiriman parfum Anda secara realtime.
            </p>
          </div>

          <button
            type="button"
            onClick={onExploreCatalog}
            className="min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2 bg-[#181514] hover:bg-[#5c2b35] text-white text-xs font-semibold rounded-xl cursor-pointer transition-colors self-start sm:self-auto shrink-0 whitespace-nowrap"
          >
            <ShoppingBag className="w-3.5 h-3.5" />
            <span>Belanja Parfum</span>
          </button>
        </div>
      )}

      {!authReady ? (
        <div className="bg-white border border-[#e4e0d8] rounded-2xl p-10 text-center">
          <p className="text-xs text-[#6b655f]">Memuat status pesanan...</p>
        </div>
      ) : !user ? (
        <div className="bg-white border border-[#e4e0d8] rounded-2xl p-6 sm:p-10 max-w-md mx-auto space-y-6">
          <div className="space-y-2.5">
            <div className="w-12 h-12 rounded-2xl bg-[#181514] text-white flex items-center justify-center">
              <Package className="w-5 h-5" />
            </div>
            <h2 className="font-serif text-3xl text-[#181514] leading-tight">
              Pantau Pesanan Parfum Anda
            </h2>
            <p className="text-sm text-[#6b655f] leading-relaxed">
              Masuk untuk melihat riwayat transaksi, menyelesaikan pembayaran Midtrans atau DANA, dan melacak pengiriman.
            </p>
          </div>

          {authError && (
            <div
              role="alert"
              className="bg-[#fdeceb] border border-[#f2c6c2] rounded-xl p-3.5 flex items-start gap-2.5 text-xs text-[#8d2f2f]"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="flex-1 leading-relaxed">{authError}</span>
              <button
                type="button"
                onClick={clearAuthError}
                aria-label="Tutup pesan error login"
                className="text-[#8d2f2f] hover:opacity-75 cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <button
            type="button"
            disabled={authLoading}
            onClick={() => void loginWithGoogle()}
            className="w-full min-h-[48px] px-5 py-3 bg-[#181514] hover:bg-[#5c2b35] text-white text-sm font-semibold rounded-xl transition-colors cursor-pointer disabled:opacity-50 inline-flex items-center justify-center gap-3"
          >
            <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#EA4335"
                d="M12 10.2v3.9h5.5c-.2 1.3-1.5 3.8-5.5 3.8-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.7 3.3 14.6 2.4 12 2.4 6.7 2.4 2.4 6.7 2.4 12s4.3 9.6 9.6 9.6c5.5 0 9.2-3.9 9.2-9.4 0-.6-.1-1.1-.2-1.6H12z"
              />
              <path
                fill="#4285F4"
                d="M3.5 7.4l3.2 2.3C7.6 7.9 9.6 6.6 12 6.6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.7 3.3 14.6 2.4 12 2.4 8.3 2.4 5.1 4.5 3.5 7.4z"
              />
              <path
                fill="#FBBC05"
                d="M12 21.6c2.5 0 4.7-.8 6.3-2.3l-2.9-2.4c-.8.6-1.9 1-3.4 1-2.6 0-4.8-1.7-5.6-4.1l-3.2 2.5c1.6 3.1 4.9 5.3 8.8 5.3z"
              />
              <path
                fill="#34A853"
                d="M21.2 12.2c0-.6-.1-1.1-.2-1.6H12v3.9h5.5c-.3 1.2-1 2.2-2.1 2.9l2.9 2.4c1.7-1.6 2.9-4 2.9-7.6z"
              />
            </svg>
            <span>{authLoading ? 'Menghubungkan...' : 'Masuk untuk Lihat Pesanan'}</span>
          </button>
        </div>
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-3 gap-3 sm:gap-4">
            <div className="bg-white border border-[#e4e0d8] rounded-2xl p-4 sm:p-5">
              <p className="text-[11px] uppercase tracking-[0.14em] text-[#8a827a] font-semibold">
                Total Pesanan
              </p>
              <p className="font-serif text-2xl sm:text-3xl text-[#181514] mt-1 tabular-nums">
                {metrics.total}
              </p>
            </div>
            <div className="bg-white border border-[#e4e0d8] rounded-2xl p-4 sm:p-5">
              <p className="text-[11px] uppercase tracking-[0.14em] text-[#8a827a] font-semibold">
                Berlangsung
              </p>
              <p className="font-serif text-2xl sm:text-3xl text-[#5c2b35] mt-1 tabular-nums">
                {metrics.activeCount}
              </p>
            </div>
            <div className="bg-white border border-[#e4e0d8] rounded-2xl p-4 sm:p-5">
              <p className="text-[11px] uppercase tracking-[0.14em] text-[#8a827a] font-semibold">
                Selesai
              </p>
              <p className="font-serif text-2xl sm:text-3xl text-[#1f7a47] mt-1 tabular-nums">
                {metrics.completedCount}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar -mx-4 px-4 sm:mx-0 sm:px-0 sm:flex-wrap pb-1">
            {filterTabs.map((tab) => {
              const isSelected = activeFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveFilter(tab.id)}
                  className={`min-h-[40px] px-3.5 py-2 text-xs font-semibold rounded-xl transition-colors cursor-pointer whitespace-nowrap shrink-0 tabular-nums ${
                    isSelected
                      ? 'bg-[#181514] text-white'
                      : 'bg-white text-[#5b554f] border border-[#e4e0d8] hover:text-[#181514]'
                  }`}
                >
                  {tab.count > 0 ? `${tab.label} (${tab.count})` : tab.label}
                </button>
              );
            })}
          </div>

          {loadingOrders ? (
            <div className="bg-white border border-[#e4e0d8] rounded-2xl p-10 text-center">
              <p className="text-xs text-[#6b655f]">Memuat daftar pesanan Anda...</p>
            </div>
          ) : visibleOrders.length === 0 ? (
            <div className="bg-white border border-[#e4e0d8] rounded-2xl p-8 sm:p-12 text-center space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-[#f3f1ed] text-[#5c2b35] flex items-center justify-center mx-auto">
                <Package className="w-5 h-5" />
              </div>
              <div className="space-y-1.5">
                <p className="font-serif text-2xl text-[#181514]">Belum ada pesanan</p>
                <p className="text-xs sm:text-sm text-[#6b655f] max-w-md mx-auto">
                  Pesanan parfum Anda akan tampil di halaman ini lengkap dengan status pembayaran dan pengirimannya.
                </p>
              </div>
              <button
                type="button"
                onClick={onExploreCatalog}
                className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 bg-[#181514] hover:bg-[#5c2b35] text-white text-xs font-semibold rounded-xl transition-colors cursor-pointer"
              >
                <span>Jelajahi Koleksi Parfum</span>
                <ArrowUpRight className="w-4 h-4" />
              </button>
            </div>
          ) : filteredOrders.length === 0 ? (
            <div className="bg-white border border-[#e4e0d8] rounded-2xl p-8 text-center space-y-3">
              <p className="font-serif text-xl text-[#181514]">
                Tidak ada pesanan di status ini
              </p>
              <button
                type="button"
                onClick={() => setActiveFilter('all')}
                className="min-h-[40px] px-4 py-2 bg-[#f3f1ed] hover:bg-[#e7e3db] text-xs font-semibold text-[#181514] rounded-xl cursor-pointer"
              >
                Tampilkan Semua Pesanan
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              {filteredOrders.map((order) => {
                const isMidtrans = order.payment === MIDTRANS_PAYMENT_METHOD;
                const isDana = order.payment === DANA_PAYMENT_METHOD;
                const isAwaitingPayment = order.status === 'Menunggu pembayaran';
                const remainingUnpaidMs = isOrderUnpaidAwaitingPayment(order)
                  ? getUnpaidOrderRemainingMs(order, nowMs)
                  : null;
                const canSendDanaWa =
                  isDana &&
                  order.status !== 'Dibatalkan' &&
                  order.status !== 'Selesai';
                const isBusy = busyOrderId === order.id;
                const statusInfo = getStatusPresentation(order);
                const StatusIcon = statusInfo.Icon;

                return (
                  <article
                    key={order.id}
                    className="bg-white border border-[#e4e0d8] rounded-2xl overflow-hidden transition-colors hover:border-[#d3ccc0]"
                  >
                    <div className="px-4 sm:px-6 py-3.5 bg-[#fafaf8] border-b border-[#efece6] flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                        <span className="font-mono font-semibold text-[#181514]">
                          #{order.id.slice(0, 12).toUpperCase()}
                        </span>
                        <span className="text-[#8a827a]">{formatOrderDate(order)}</span>
                      </div>

                      <div
                        className={`inline-flex items-center gap-1.5 text-xs font-semibold ${statusInfo.toneClass}`}
                      >
                        <StatusIcon className="w-3.5 h-3.5 shrink-0" />
                        <span>{statusInfo.label}</span>
                      </div>
                    </div>

                    <div className="p-4 sm:p-6 space-y-4">
                      <div className="divide-y divide-[#f3f0ea]">
                        {order.items.map((item, idx) => {
                          const matchedProduct = productById.get(item.productId);
                          return (
                            <div
                              key={`${item.productId}-${idx}`}
                              className="py-2.5 first:pt-0 last:pb-0 flex items-center gap-3.5"
                            >
                              <div className="w-12 h-14 rounded-xl overflow-hidden border border-[#e8e4dc] bg-[#f6f3ee] shrink-0">
                                <FragranceArtwork
                                  name={item.name}
                                  category={matchedProduct?.category || 'Eau de Parfum'}
                                  image={matchedProduct?.image}
                                />
                              </div>
                              <div className="flex-1 min-w-0">
                                <div className="flex items-center gap-2 min-w-0">
                                  <p className="font-serif text-base font-semibold text-[#181514] truncate">
                                    {item.name}
                                  </p>
                                  {item.size && (
                                    <span className="px-1.5 py-0.5 text-[10px] font-semibold bg-[#f3f1ed] border border-[#e4e0d8] text-[#5c2b35] rounded shrink-0">
                                      {item.size}
                                    </span>
                                  )}
                                </div>
                                <p className="text-xs text-[#6b655f] tabular-nums mt-0.5">
                                  {item.quantity} × {formatRupiah(item.price)}
                                </p>
                              </div>
                              <p className="text-sm font-semibold text-[#181514] tabular-nums shrink-0">
                                {formatRupiah(item.price * item.quantity)}
                              </p>
                            </div>
                          );
                        })}
                      </div>

                      <div className="pt-3.5 border-t border-[#efece6] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                        <div className="space-y-1 text-[#6b655f]">
                          <p>
                            Kurir:{' '}
                            <span className="font-medium text-[#181514]">{order.courier}</span>
                            {order.shipping > 0
                              ? ` (${formatRupiah(order.shipping)})`
                              : ' (Gratis Ongkir)'}
                          </p>
                          <p>
                            Pembayaran:{' '}
                            <span className="font-medium text-[#181514]">{order.payment}</span>
                            {order.paymentStatus
                              ? ` · ${formatPaymentStatusLabel(order.paymentStatus)}`
                              : ''}
                            {order.midtransPaymentType
                              ? ` (${order.midtransPaymentType.toUpperCase()})`
                              : ''}
                          </p>
                          {remainingUnpaidMs !== null && (
                            <p className="text-[#9b6b19] font-medium">
                              Batas bayar: tersisa {formatUnpaidCountdown(remainingUnpaidMs)} (terhapus otomatis jika melewati 24 jam)
                            </p>
                          )}
                        </div>

                        <div className="sm:text-right">
                          <span className="text-[11px] uppercase tracking-[0.12em] text-[#8a827a] block">
                            Total Transaksi
                          </span>
                          <span className="font-serif text-xl font-bold text-[#181514] tabular-nums">
                            {formatRupiah(order.total)}
                          </span>
                        </div>
                      </div>

                      {order.trackingNumber && (
                        <div className="bg-[#f3f6f8] border border-[#d6e2ea] rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="flex items-center gap-2 min-w-0">
                            <Truck className="w-4 h-4 text-[#285d7a] shrink-0" />
                            <div className="min-w-0">
                              <span className="text-[#5b6770] mr-1.5">Resi Pengiriman:</span>
                              <span className="font-mono font-bold text-[#181514] break-all">
                                {order.trackingNumber}
                              </span>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => void handleCopyTrackingNumber(order.id, order.trackingNumber!)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 bg-white border border-[#cddbe4] hover:border-[#285d7a] text-[11px] font-semibold text-[#285d7a] rounded-lg cursor-pointer shrink-0"
                          >
                            {copiedTrackingOrderId === order.id ? (
                              <>
                                <Check className="w-3 h-3" />
                                <span>Tersalin</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3 h-3" />
                                <span>Salin Resi</span>
                              </>
                            )}
                          </button>
                        </div>
                      )}

                      <div className="pt-1 flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setSelectedOrderId(order.id)}
                          className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 bg-[#fafaf8] border border-[#ded9cf] hover:border-[#181514] text-xs font-semibold text-[#181514] rounded-xl cursor-pointer transition-colors"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>Detail Pesanan</span>
                        </button>

                        {isMidtrans && isAwaitingPayment && (
                          <>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handlePayWithMidtrans(order)}
                              className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 bg-[#5c2b35] hover:bg-[#492029] text-white text-xs font-semibold rounded-xl cursor-pointer disabled:opacity-50"
                            >
                              <CreditCard className="w-3.5 h-3.5" />
                              <span>{isBusy ? 'Memproses...' : 'Bayar Sekarang'}</span>
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleSyncMidtransOrder(order)}
                              className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-2 bg-[#f3f1ed] hover:bg-[#e8e4dc] text-xs font-semibold text-[#3f3a36] rounded-xl cursor-pointer disabled:opacity-50"
                            >
                              <RefreshCw className="w-3.5 h-3.5" />
                              <span>Cek Status</span>
                            </button>
                            {isAllowedMidtransRedirectUrl(order.midtransRedirectUrl) && (
                              <a
                                href={order.midtransRedirectUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-2 bg-white border border-[#ded9cf] hover:border-[#181514] text-xs font-semibold text-[#5c2b35] rounded-xl"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                                <span>Buka Halaman Midtrans</span>
                              </a>
                            )}
                          </>
                        )}
                        {canSendDanaWa && (
                          <a
                            href={buildDanaWhatsAppUrl({
                              orderId: order.id,
                              customerName: order.customerName,
                              customerEmail: order.customerEmail,
                              phone: order.phone,
                              address: order.address,
                              courier: order.courier,
                              items: order.items,
                              subtotal: order.subtotal,
                              shipping: order.shipping,
                              total: order.total,
                            })}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 bg-[#1f7a47] hover:bg-[#186038] text-white text-xs font-semibold rounded-xl"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                            <span>Chat WhatsApp Admin ({ADMIN_WHATSAPP_NUMBER})</span>
                          </a>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {selectedOrder && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#181514]/55 backdrop-blur-[2px] p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`Detail Pesanan ${selectedOrder.id}`}
        >
          <div className="bg-[#fafaf8] w-full sm:max-w-2xl max-h-[92dvh] overflow-y-auto rounded-t-2xl sm:rounded-2xl border border-[#e4e0d8] shadow-xl flex flex-col">
            <div className="px-4 sm:px-6 py-4 bg-white border-b border-[#e8e4dc] flex items-center justify-between gap-3 sticky top-0 z-10">
              <div className="min-w-0">
                <p className="text-[11px] uppercase tracking-[0.16em] text-[#8f6c43] font-semibold">
                  Detail Pesanan
                </p>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5">
                  <h2 className="font-mono text-sm sm:text-base font-bold text-[#181514]">
                    #{selectedOrder.id.toUpperCase()}
                  </h2>
                  <span className="text-xs text-[#787169]">
                    · {formatOrderDate(selectedOrder)}
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setSelectedOrderId(null)}
                aria-label="Tutup detail pesanan"
                className="min-w-[40px] min-h-[40px] flex items-center justify-center text-[#5b554f] hover:text-[#181514] hover:bg-[#f3f1ed] rounded-xl cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 sm:p-6 space-y-5">
              {(() => {
                const statusInfo = getStatusPresentation(selectedOrder);
                const StatusIcon = statusInfo.Icon;
                const stepIdx = getCustomerWorkflowStepIndex(selectedOrder.status);
                const isCancelled = selectedOrder.status === 'Dibatalkan';
                const isMidtrans = selectedOrder.payment === MIDTRANS_PAYMENT_METHOD;
                const isAwaitingPayment = selectedOrder.status === 'Menunggu pembayaran';
                const isDana = selectedOrder.payment === DANA_PAYMENT_METHOD;
                const canSendDanaWa =
                  isDana &&
                  selectedOrder.status !== 'Dibatalkan' &&
                  selectedOrder.status !== 'Selesai';
                const isBusy = busyOrderId === selectedOrder.id;

                return (
                  <>
                    <div className="bg-white border border-[#e4e0d8] rounded-2xl p-4 sm:p-5 space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#6b655f]">
                          Status Saat Ini
                        </span>
                        <div
                          className={`inline-flex items-center gap-1.5 text-xs font-bold ${statusInfo.toneClass}`}
                        >
                          <StatusIcon className="w-4 h-4 shrink-0" />
                          <span>{statusInfo.label}</span>
                        </div>
                      </div>

                      {!isCancelled ? (
                        <div className="grid grid-cols-4 gap-2 pt-1">
                          {ORDER_PROGRESS_STEPS.map((step, idx) => {
                            const done = idx < stepIdx;
                            const active = idx === stepIdx;
                            return (
                              <div key={step.key} className="space-y-1.5">
                                <div
                                  className={`h-1.5 rounded-full ${
                                    done
                                      ? 'bg-[#1f7a47]'
                                      : active
                                        ? 'bg-[#5c2b35]'
                                        : 'bg-[#ece8e1]'
                                  }`}
                                />
                                <p
                                  className={`text-[11px] leading-tight ${
                                    done
                                      ? 'text-[#1f7a47] font-semibold'
                                      : active
                                        ? 'text-[#181514] font-bold'
                                        : 'text-[#8a827a]'
                                  }`}
                                >
                                  {step.label}
                                </p>
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                        <p className="text-xs text-[#9f2f2f] bg-[#fdeceb] border border-[#f2c6c2] rounded-xl px-3.5 py-2.5">
                          Pesanan ini telah dibatalkan atau melewati batas waktu pembayaran.
                        </p>
                      )}
                    </div>

                    <div className="bg-white border border-[#e4e0d8] rounded-2xl p-4 sm:p-5 space-y-3.5">
                      <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.14em] text-[#8f6c43]">
                        <Truck className="w-4 h-4" />
                        <span>Informasi Pengiriman & Resi</span>
                      </div>

                      {selectedOrder.trackingNumber ? (
                        <div className="bg-[#f3f6f8] border border-[#d6e2ea] rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
                          <div className="space-y-0.5 min-w-0">
                            <p className="text-[11px] uppercase tracking-[0.12em] text-[#285d7a] font-semibold">
                              Nomor Resi Ekspedisi
                            </p>
                            <p className="font-mono text-base font-bold text-[#181514] break-all">
                              {selectedOrder.trackingNumber}
                            </p>
                            <p className="text-[11px] text-[#5b6770]">
                              {selectedOrder.courier}
                              {selectedOrder.shippedAt
                                ? ` · Dikirim ${formatIsoDateTime(selectedOrder.shippedAt)}`
                                : ''}
                            </p>
                          </div>

                          <button
                            type="button"
                            onClick={() =>
                              void handleCopyTrackingNumber(
                                selectedOrder.id,
                                selectedOrder.trackingNumber!,
                              )
                            }
                            className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-2 bg-white border border-[#cddbe4] hover:border-[#285d7a] text-xs font-semibold text-[#285d7a] rounded-xl cursor-pointer shrink-0"
                          >
                            {copiedTrackingOrderId === selectedOrder.id ? (
                              <>
                                <Check className="w-3.5 h-3.5" />
                                <span>Tersalin</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" />
                                <span>Salin Resi</span>
                              </>
                            )}
                          </button>
                        </div>
                      ) : (
                        <div className="bg-[#fafaf8] border border-[#e8e4dc] rounded-xl px-3.5 py-2.5 text-xs text-[#6b655f]">
                          Nomor resi pengiriman belum tersedia — akan muncul di sini setelah admin memproses dan mengirim pesanan Anda.
                        </div>
                      )}

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs pt-1">
                        <div className="space-y-1">
                          <p className="text-[#8a827a]">Penerima</p>
                          <p className="font-semibold text-[#181514]">
                            {selectedOrder.customerName}
                          </p>
                          <p className="text-[#5b554f]">{selectedOrder.phone}</p>
                        </div>
                        <div className="space-y-1">
                          <p className="text-[#8a827a]">Kurir Pilihan</p>
                          <p className="font-semibold text-[#181514]">
                            {selectedOrder.courier}
                          </p>
                        </div>
                      </div>

                      <div className="space-y-1 text-xs pt-1 border-t border-[#f3f0ea]">
                        <p className="inline-flex items-center gap-1 text-[#8a827a]">
                          <MapPin className="w-3.5 h-3.5" />
                          <span>Alamat Pengiriman</span>
                        </p>
                        <p className="text-[#3f3a36] leading-relaxed">
                          {selectedOrder.address}
                        </p>
                      </div>
                    </div>

                    <div className="bg-white border border-[#e4e0d8] rounded-2xl p-4 sm:p-5 space-y-3">
                      <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#8f6c43]">
                        Produk Dipesan ({selectedOrder.items.length})
                      </p>

                      <div className="divide-y divide-[#f3f0ea]">
                        {selectedOrder.items.map((item, idx) => {
                          const matchedProduct = productById.get(item.productId);
                          return (
                            <div
                              key={`${item.productId}-detail-${idx}`}
                              className="py-2.5 first:pt-0 last:pb-0 flex items-center gap-3.5"
                            >
                              <div className="w-12 h-14 rounded-xl overflow-hidden border border-[#e8e4dc] bg-[#f6f3ee] shrink-0">
                                <FragranceArtwork
                                  name={item.name}
                                  category={matchedProduct?.category || 'Eau de Parfum'}
                                  image={matchedProduct?.image}
                                />
                              </div>
                              <div className="flex-1 min-w-0">
                                <div className="flex items-center gap-2 min-w-0">
                                  <p className="font-serif text-base font-semibold text-[#181514] truncate">
                                    {item.name}
                                  </p>
                                  {item.size && (
                                    <span className="px-1.5 py-0.5 text-[10px] font-semibold bg-[#f3f1ed] border border-[#e4e0d8] text-[#5c2b35] rounded shrink-0">
                                      {item.size}
                                    </span>
                                  )}
                                </div>
                                <p className="text-xs text-[#6b655f] tabular-nums mt-0.5">
                                  {item.quantity} × {formatRupiah(item.price)}
                                </p>
                              </div>
                              <p className="text-sm font-semibold text-[#181514] tabular-nums shrink-0">
                                {formatRupiah(item.price * item.quantity)}
                              </p>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    <div className="bg-white border border-[#e4e0d8] rounded-2xl p-4 sm:p-5 space-y-2.5 text-xs">
                      <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#8f6c43]">
                        Rincian Pembayaran
                      </p>

                      <div className="flex justify-between gap-4 text-[#5b554f]">
                        <span>Metode</span>
                        <span className="font-semibold text-[#181514] text-right">
                          {selectedOrder.payment}
                        </span>
                      </div>
                      <div className="flex justify-between gap-4 text-[#5b554f]">
                        <span>Status Pembayaran</span>
                        <span className="font-semibold text-[#5c2b35]">
                          {formatPaymentStatusLabel(selectedOrder.paymentStatus)}
                          {selectedOrder.midtransPaymentType
                            ? ` (${selectedOrder.midtransPaymentType.toUpperCase()})`
                            : ''}
                        </span>
                      </div>
                      {selectedOrder.midtransTransactionId && (
                        <div className="flex justify-between gap-4 text-[#5b554f]">
                          <span>ID Transaksi</span>
                          <span className="font-mono text-[11px] text-[#181514] break-all text-right">
                            {selectedOrder.midtransTransactionId}
                          </span>
                        </div>
                      )}
                      {selectedOrder.paidAt && (
                        <div className="flex justify-between gap-4 text-[#5b554f]">
                          <span>Waktu Pembayaran</span>
                          <span className="text-[#181514]">
                            {formatIsoDateTime(selectedOrder.paidAt)}
                          </span>
                        </div>
                      )}

                      <div className="pt-2.5 border-t border-[#efece6] space-y-1.5 tabular-nums">
                        <div className="flex justify-between text-[#5b554f]">
                          <span>Subtotal Produk</span>
                          <span>{formatRupiah(selectedOrder.subtotal)}</span>
                        </div>
                        <div className="flex justify-between text-[#5b554f]">
                          <span>Ongkos Kirim</span>
                          <span>
                            {selectedOrder.shipping > 0
                              ? formatRupiah(selectedOrder.shipping)
                              : 'Gratis'}
                          </span>
                        </div>
                        <div className="flex justify-between pt-2 border-t border-[#efece6] text-sm font-bold text-[#181514]">
                          <span>Total Pembayaran</span>
                          <span className="font-serif text-xl">
                            {formatRupiah(selectedOrder.total)}
                          </span>
                        </div>
                      </div>
                    </div>

                    {((isMidtrans && isAwaitingPayment) || canSendDanaWa) && (
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        {isMidtrans && isAwaitingPayment && (
                          <>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handlePayWithMidtrans(selectedOrder)}
                              className="inline-flex items-center gap-1.5 min-h-[42px] px-4 py-2 bg-[#5c2b35] hover:bg-[#492029] text-white text-xs font-semibold rounded-xl cursor-pointer disabled:opacity-50"
                            >
                              <CreditCard className="w-3.5 h-3.5" />
                              <span>{isBusy ? 'Memproses...' : 'Bayar Sekarang'}</span>
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleSyncMidtransOrder(selectedOrder)}
                              className="inline-flex items-center gap-1.5 min-h-[42px] px-3.5 py-2 bg-white border border-[#ded9cf] hover:border-[#181514] text-xs font-semibold text-[#181514] rounded-xl cursor-pointer disabled:opacity-50"
                            >
                              <RefreshCw className="w-3.5 h-3.5" />
                              <span>Cek Status</span>
                            </button>
                          </>
                        )}
                        {canSendDanaWa && (
                          <a
                            href={buildDanaWhatsAppUrl({
                              orderId: selectedOrder.id,
                              customerName: selectedOrder.customerName,
                              customerEmail: selectedOrder.customerEmail,
                              phone: selectedOrder.phone,
                              address: selectedOrder.address,
                              courier: selectedOrder.courier,
                              items: selectedOrder.items,
                              subtotal: selectedOrder.subtotal,
                              shipping: selectedOrder.shipping,
                              total: selectedOrder.total,
                            })}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 min-h-[42px] px-4 py-2 bg-[#1f7a47] hover:bg-[#186038] text-white text-xs font-semibold rounded-xl"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                            <span>Chat WhatsApp Admin</span>
                          </a>
                        )}
                      </div>
                    )}
                  </>
                );
              })()}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

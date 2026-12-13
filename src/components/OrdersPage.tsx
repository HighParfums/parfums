import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowUpRight,
  CheckCircle2,
  Clock3,
  CreditCard,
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
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { useAuth } from '../context/AuthContext';
import { db } from '../firebase';
import {
  ADMIN_WHATSAPP_NUMBER,
  buildCancelOrderWhatsAppUrl,
  buildDanaWhatsAppUrl,
  DANA_PAYMENT_METHOD,
  formatPaymentStatusLabel,
  formatRupiah,
  LIMITS,
  MIDTRANS_PAYMENT_METHOD,
  sanitizeText,
  type Order,
  type Product,
} from '../types';
import {
  createMidtransTransaction,
  fetchMidtransConfig,
  openMidtransSnap,
  verifyMidtransStatus,
  type MidtransVerifyResponse,
} from '../utils/midtrans';
import { FragranceArtwork } from './FragranceArtwork';
import {
  MidtransPaymentModal,
  type SandboxPaymentResult,
} from './MidtransPaymentModal';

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
  if (order.cancelStatus === 'requested' && order.status !== 'Dibatalkan') {
    return {
      label: `${order.status} · Menunggu Konfirmasi Batal`,
      toneClass: 'text-[#8f6c43]',
      Icon: AlertCircle,
    };
  }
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

export function OrdersPage({
  products,
  onBackToStore,
  onExploreCatalog,
  onShowToast,
}: OrdersPageProps) {
  const { user, authReady, authLoading, loginWithGoogle } = useAuth();

  const [orders, setOrders] = useState<Order[]>([]);
  const [loadingOrders, setLoadingOrders] = useState(false);
  const [activeFilter, setActiveFilter] = useState<OrderFilterTab>('all');
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [cancelModalOrder, setCancelModalOrder] = useState<Order | null>(null);
  const [cancelReasonDraft, setCancelReasonDraft] = useState('');
  const [submittingCancel, setSubmittingCancel] = useState(false);
  const [sandboxModalOrder, setSandboxModalOrder] = useState<{
    orderId: string;
    midtransOrderId: string;
    total: number;
    email: string;
    customerName: string;
    notice?: string;
  } | null>(null);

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

  const metrics = useMemo(() => {
    let activeCount = 0;
    let completedCount = 0;
    let unpaidCount = 0;
    let processingCount = 0;
    let shippedCount = 0;
    let cancelledCount = 0;

    for (const order of orders) {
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
      total: orders.length,
      activeCount,
      completedCount,
      unpaidCount,
      processingCount,
      shippedCount,
      cancelledCount,
    };
  }, [orders]);

  const filteredOrders = useMemo(() => {
    switch (activeFilter) {
      case 'unpaid':
        return orders.filter((o) => o.status === 'Menunggu pembayaran');
      case 'processing':
        return orders.filter(
          (o) => o.status === 'Menunggu konfirmasi' || o.status === 'Diproses',
        );
      case 'shipped':
        return orders.filter((o) => o.status === 'Dikirim');
      case 'completed':
        return orders.filter((o) => o.status === 'Selesai');
      case 'cancelled':
        return orders.filter((o) => o.status === 'Dibatalkan');
      default:
        return orders;
    }
  }, [orders, activeFilter]);

  const handleOpenCancelModal = (order: Order) => {
    setCancelModalOrder(order);
    setCancelReasonDraft('');
  };

  const handleSubmitCancelRequest = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!cancelModalOrder) return;
    if (!user || !user.emailVerified) {
      onShowToast('Masuk dengan akun Google terverifikasi untuk mengajukan pembatalan.');
      return;
    }

    const liveOrder = orders.find((o) => o.id === cancelModalOrder.id) ?? cancelModalOrder;
    const isEligibleStatus =
      liveOrder.status === 'Menunggu pembayaran' ||
      liveOrder.status === 'Menunggu konfirmasi' ||
      liveOrder.status === 'Diproses';

    if (!isEligibleStatus) {
      setCancelModalOrder(null);
      onShowToast('Pesanan ini sudah diproses kirim/selesai dan tidak dapat dibatalkan.');
      return;
    }

    if (liveOrder.cancelStatus && liveOrder.cancelStatus !== 'none') {
      setCancelModalOrder(null);
      onShowToast('Pengajuan pembatalan untuk pesanan ini sudah pernah diproses.');
      return;
    }

    const cleanReason = sanitizeText(cancelReasonDraft, LIMITS.MAX_CANCEL_REASON_LENGTH);
    if (cleanReason.length < 5) {
      onShowToast('Tuliskan alasan pembatalan minimal 5 karakter.');
      return;
    }

    setSubmittingCancel(true);
    try {
      await updateDoc(doc(db, 'orders', liveOrder.id), {
        cancelStatus: 'requested',
        cancelReason: cleanReason,
        cancelRequestedAt: new Date().toISOString(),
        updatedAt: serverTimestamp(),
      });
      setCancelModalOrder(null);
      setCancelReasonDraft('');
      onShowToast('Pengajuan pembatalan dikirim ke Admin untuk dikonfirmasi.');
    } catch (error) {
      console.error('Gagal mengajukan pembatalan pesanan:', error);
      const code =
        typeof error === 'object' && error !== null && 'code' in error
          ? String((error as { code?: unknown }).code ?? '')
          : '';
      if (code === 'permission-denied') {
        onShowToast(
          'Pengajuan ditolak sistem: status pesanan kemungkinan telah berubah atau sesi perlu dimuat ulang.',
        );
      } else {
        onShowToast('Gagal mengirim pengajuan pembatalan. Coba lagi beberapa saat.');
      }
    } finally {
      setSubmittingCancel(false);
    }
  };

  const handleSyncMidtransOrder = async (order: Order) => {
    if (!user) return;
    setBusyOrderId(order.id);
    try {
      const cfg = await fetchMidtransConfig();
      if (!cfg.configured) {
        onShowToast('Klik "Bayar Sekarang" untuk membuka popup pembayaran.');
        return;
      }

      const idToken = await user.getIdToken();
      const verified = await verifyMidtransStatus(idToken, order.id, order.midtransOrderId);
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
      onShowToast(`Status pembayaran: ${formatPaymentStatusLabel(verified.paymentStatus)}.`);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Gagal memeriksa status Midtrans.';
      onShowToast(msg);
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleSandboxModalComplete = async (result: SandboxPaymentResult) => {
    const activeOrder = sandboxModalOrder;
    setSandboxModalOrder(null);
    if (!activeOrder) return;

    if (result.outcome === 'close') {
      onShowToast('Jendela pembayaran ditutup.');
      return;
    }

    const isPaid = result.outcome === 'success';
    const nextStatus = isPaid ? 'Diproses' : 'Menunggu pembayaran';
    const nextPaymentStatus = isPaid ? 'paid' : 'pending';

    try {
      await updateDoc(doc(db, 'orders', activeOrder.orderId), {
        status: nextStatus,
        paymentStatus: nextPaymentStatus,
        midtransOrderId: sanitizeText(activeOrder.midtransOrderId, LIMITS.MAX_MIDTRANS_ID_LENGTH),
        midtransTransactionId: sanitizeText(result.transactionId || '', LIMITS.MAX_MIDTRANS_ID_LENGTH),
        midtransPaymentType: sanitizeText(result.paymentType || '', LIMITS.MAX_PAYMENT_TYPE_LENGTH),
        paidAt: sanitizeText(
          isPaid ? result.settlementTime || new Date().toISOString() : '',
          LIMITS.MAX_PAID_AT_LENGTH,
        ),
        updatedAt: serverTimestamp(),
      });
      onShowToast(
        isPaid
          ? 'Pembayaran berhasil dan terverifikasi.'
          : 'Menunggu penyelesaian pembayaran.',
      );
    } catch (error) {
      console.error('Gagal memperbarui status pembayaran:', error);
      onShowToast('Status pembayaran gagal disimpan.');
    }
  };

  const handlePayWithMidtrans = async (order: Order) => {
    if (!user) return;
    setBusyOrderId(order.id);
    try {
      const cfg = await fetchMidtransConfig();
      if (!cfg.configured) {
        const fallbackMidtransId =
          order.midtransOrderId ||
          `${order.id.slice(0, 32)}-${Date.now().toString(36)}`.slice(0, 50);
        setSandboxModalOrder({
          orderId: order.id,
          midtransOrderId: fallbackMidtransId,
          total: order.total,
          email: order.customerEmail || user.email || '',
          customerName: order.customerName || user.displayName || 'Pelanggan',
        });
        return;
      }

      const idToken = await user.getIdToken();

      let snapToken = order.midtransSnapToken;
      let midtransOrderId = order.midtransOrderId;
      let snapCfg = cfg;

      if (!snapToken || !midtransOrderId) {
        const tx = await createMidtransTransaction(idToken, order.id);
        snapToken = tx.token;
        midtransOrderId = tx.midtransOrderId;
        if (tx.snapJsUrl) {
          snapCfg = {
            ...cfg,
            snapJsUrl: tx.snapJsUrl,
            isProduction: tx.isProduction ?? cfg.isProduction,
          };
        }

        await updateDoc(doc(db, 'orders', order.id), {
          midtransOrderId: sanitizeText(tx.midtransOrderId, LIMITS.MAX_MIDTRANS_ID_LENGTH),
          midtransSnapToken: sanitizeText(tx.token, LIMITS.MAX_SNAP_TOKEN_LENGTH),
          midtransRedirectUrl: sanitizeText(tx.redirectUrl, LIMITS.MAX_REDIRECT_URL_LENGTH),
          paymentStatus: 'pending',
          updatedAt: serverTimestamp(),
        }).catch((err) => console.warn('Gagal simpan token Snap:', err));
      }

      const outcome = await openMidtransSnap(snapToken, snapCfg);
      let verified: MidtransVerifyResponse | null = null;
      try {
        verified = await verifyMidtransStatus(idToken, order.id, midtransOrderId);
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
      } catch (err) {
        console.warn('Gagal memverifikasi status Midtrans:', err);
      }

      if (outcome.outcome === 'success' || verified?.paymentStatus === 'paid') {
        onShowToast('Pembayaran Midtrans berhasil dan terverifikasi.');
      } else if (outcome.outcome === 'error' || verified?.paymentStatus === 'failed') {
        const reason = outcome.result?.status_message || 'Kendala dari jendela Snap Midtrans';
        const fallbackMidtransId =
          midtransOrderId ||
          `${order.id.slice(0, 32)}-${Date.now().toString(36)}`.slice(0, 50);
        setSandboxModalOrder({
          orderId: order.id,
          midtransOrderId: fallbackMidtransId,
          total: order.total,
          email: order.customerEmail || user.email || '',
          customerName: order.customerName || user.displayName || 'Pelanggan',
          notice: `Popup pembayaran dialihkan karena Midtrans Snap mengembalikan kendala (${reason}). Pilih metode di bawah untuk menyelesaikan pembayaran.`,
        });
      } else if (outcome.outcome === 'pending' || verified?.paymentStatus === 'pending') {
        onShowToast('Menunggu penyelesaian pembayaran.');
      } else {
        onShowToast('Jendela pembayaran ditutup.');
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Gagal membuka pembayaran Midtrans.';
      const fallbackMidtransId =
        order.midtransOrderId ||
        `${order.id.slice(0, 32)}-${Date.now().toString(36)}`.slice(0, 50);
      setSandboxModalOrder({
        orderId: order.id,
        midtransOrderId: fallbackMidtransId,
        total: order.total,
        email: order.customerEmail || user.email || '',
        customerName: order.customerName || user.displayName || 'Pelanggan',
        notice: `Popup pembayaran alternatif ditampilkan karena gateway mengembalikan kendala: ${msg}`,
      });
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
    <div className="max-w-5xl mx-auto w-full space-y-6 py-4 sm:py-6">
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
            <span className="text-[#8f6c43] font-semibold">Pesanan Saya</span>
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
          ) : orders.length === 0 ? (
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
                const isPaidOrder =
                  order.paymentStatus === 'paid' || order.status === 'Diproses';
                const isCancelRequested = order.cancelStatus === 'requested';
                const isCancelRejected = order.cancelStatus === 'rejected';
                const hasCancelDecision =
                  isCancelRequested || isCancelRejected || order.cancelStatus === 'approved';
                const canSendDanaWa =
                  isDana &&
                  order.status !== 'Dibatalkan' &&
                  order.status !== 'Selesai' &&
                  !isCancelRequested;
                const canRequestCancel =
                  (order.status === 'Menunggu pembayaran' ||
                    order.status === 'Menunggu konfirmasi' ||
                    order.status === 'Diproses') &&
                  !hasCancelDecision;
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
                                <p className="font-serif text-base font-semibold text-[#181514] truncate">
                                  {item.name}
                                </p>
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

                      {isCancelRequested && (
                        <div className="bg-[#faf6ef] border border-[#e7dcc7] rounded-xl p-3.5 space-y-2 text-xs">
                          <div className="flex items-start gap-2.5">
                            <AlertCircle className="w-4 h-4 text-[#8f6c43] shrink-0 mt-0.5" />
                            <div className="space-y-1 min-w-0">
                              <p className="font-semibold text-[#181514]">
                                Menunggu konfirmasi pembatalan dari akun Admin
                              </p>
                              {order.cancelReason && (
                                <p className="text-[#5b554f]">
                                  Alasan Anda:{' '}
                                  <span className="text-[#181514]">"{order.cancelReason}"</span>
                                </p>
                              )}
                              {isPaidOrder && (
                                <p className="text-[11px] text-[#6b655f]">
                                  Pesanan ini sudah dibayar. Admin akan meninjau alasan Anda sebelum mengonfirmasi pembatalan dan pengembalian dana.
                                </p>
                              )}
                            </div>
                          </div>
                          <a
                            href={buildCancelOrderWhatsAppUrl({
                              orderId: order.id,
                              customerName: order.customerName,
                              total: order.total,
                              isPaid: isPaidOrder,
                              reason: order.cancelReason || '-',
                            })}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 bg-white border border-[#ded9cf] hover:border-[#1f7a47] text-[#1f7a47] text-[11px] font-semibold rounded-lg"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                            <span>Kirim Konfirmasi ke WhatsApp Admin</span>
                          </a>
                        </div>
                      )}

                      {isCancelRejected && order.status !== 'Dibatalkan' && (
                        <div className="bg-[#fdf4f3] border border-[#edd5d3] rounded-xl p-3.5 text-xs space-y-1">
                          <p className="font-semibold text-[#9f2f2f]">
                            Pengajuan pembatalan ditolak oleh Admin
                          </p>
                          {order.cancelAdminNote && (
                            <p className="text-[#5b554f]">
                              Catatan Admin: "{order.cancelAdminNote}"
                            </p>
                          )}
                        </div>
                      )}

                      {order.status === 'Dibatalkan' && order.cancelReason && (
                        <div className="bg-[#f5f3ef] border border-[#e4e0d8] rounded-xl p-3.5 text-xs space-y-1">
                          <p className="text-[#5b554f]">
                            Alasan pembatalan:{' '}
                            <span className="text-[#181514]">"{order.cancelReason}"</span>
                          </p>
                          {order.cancelAdminNote && (
                            <p className="text-[#5b554f]">
                              Catatan Admin:{' '}
                              <span className="text-[#181514]">"{order.cancelAdminNote}"</span>
                            </p>
                          )}
                        </div>
                      )}

                      {((isMidtrans && isAwaitingPayment && !isCancelRequested) ||
                        canSendDanaWa ||
                        canRequestCancel) && (
                        <div className="pt-1 flex flex-wrap items-center gap-2">
                          {isMidtrans && isAwaitingPayment && !isCancelRequested && (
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
                          {canRequestCancel && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleOpenCancelModal(order)}
                              className="min-h-[40px] px-4 py-2 text-xs font-semibold text-[#9f2f2f] bg-[#fbefee] hover:bg-[#f6dfdd] rounded-xl cursor-pointer disabled:opacity-50"
                            >
                              {isPaidOrder ? 'Ajukan Batal (Sudah Dibayar)' : 'Ajukan Batalkan'}
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {cancelModalOrder && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-[#181514]/60 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-label="Ajukan Pembatalan Pesanan"
          onClick={(e) => {
            if (e.target === e.currentTarget && !submittingCancel) {
              setCancelModalOrder(null);
            }
          }}
        >
          <div className="w-full max-w-lg bg-[#fafaf8] border border-[#e4e0d8] rounded-t-2xl sm:rounded-2xl shadow-2xl overflow-hidden">
            <div className="px-5 py-4 bg-white border-b border-[#e8e4dc] flex items-center justify-between gap-3">
              <div>
                <p className="text-[11px] uppercase tracking-[0.16em] text-[#8f6c43] font-semibold">
                  Konfirmasi Pembatalan
                </p>
                <h3 className="font-serif text-xl font-semibold text-[#181514]">
                  Ajukan Pembatalan Pesanan
                </h3>
              </div>
              <button
                type="button"
                disabled={submittingCancel}
                onClick={() => setCancelModalOrder(null)}
                className="min-w-[40px] min-h-[40px] flex items-center justify-center text-[#5b554f] hover:text-[#181514] rounded-lg cursor-pointer"
                aria-label="Tutup form pembatalan"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSubmitCancelRequest(e)} className="p-5 space-y-4">
              <div className="bg-white border border-[#e4e0d8] rounded-xl p-3.5 text-xs space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[#6b655f]">
                    Pesanan #{cancelModalOrder.id.slice(0, 12).toUpperCase()}
                  </span>
                  <span className="font-bold text-[#181514] tabular-nums">
                    {formatRupiah(cancelModalOrder.total)}
                  </span>
                </div>
                <p className="text-[#5b554f]">
                  Status:{' '}
                  <strong className="text-[#181514]">{cancelModalOrder.status}</strong> ·{' '}
                  <span>{formatPaymentStatusLabel(cancelModalOrder.paymentStatus)}</span>
                </p>
              </div>

              {(cancelModalOrder.paymentStatus === 'paid' ||
                cancelModalOrder.status === 'Diproses') && (
                <div className="bg-[#faf6ef] border border-[#e7dcc7] rounded-xl p-3 text-xs text-[#5b554f] leading-relaxed">
                  Pesanan ini sudah dibayar. Tuliskan alasan pembatalan secara jelas agar akun Admin dapat memverifikasi dan memproses pengembalian dana Anda.
                </div>
              )}

              <div className="space-y-1.5">
                <span className="text-xs font-semibold text-[#3f3a36]">
                  Pilih alasan cepat (opsional):
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {[
                    'Salah pilih varian atau jumlah parfum',
                    'Ingin ganti alamat atau kurir pengiriman',
                    'Ingin ubah metode pembayaran',
                    'Pesanan ganda / salah checkout',
                  ].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setCancelReasonDraft(preset)}
                      className="px-2.5 py-1.5 text-[11px] font-medium bg-white border border-[#ded9cf] hover:border-[#5c2b35] text-[#3f3a36] rounded-lg cursor-pointer transition-colors"
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>

              <label className="block space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[#3f3a36]">
                    Alasan Pembatalan (Wajib)
                  </span>
                  <span className="text-[#8a827a] tabular-nums">
                    {cancelReasonDraft.length}/{LIMITS.MAX_CANCEL_REASON_LENGTH}
                  </span>
                </div>
                <textarea
                  rows={3}
                  required
                  minLength={5}
                  maxLength={LIMITS.MAX_CANCEL_REASON_LENGTH}
                  value={cancelReasonDraft}
                  onChange={(e) => setCancelReasonDraft(e.target.value)}
                  placeholder="Jelaskan alasan Anda membatalkan pesanan ini..."
                  className="w-full px-3.5 py-2.5 text-base sm:text-sm bg-white border border-[#ded9cf] rounded-xl focus:outline-none focus:border-[#5c2b35]"
                />
              </label>

              <p className="text-[11px] text-[#6b655f]">
                Pembatalan tidak langsung membatalkan transaksi sebelum dikonfirmasi oleh akun Admin High Parfums.
              </p>

              <div className="flex items-center gap-2.5 pt-1">
                <button
                  type="button"
                  disabled={submittingCancel}
                  onClick={() => setCancelModalOrder(null)}
                  className="min-h-[44px] px-4 py-2 bg-[#f3f1ed] hover:bg-[#e8e4dc] text-xs font-semibold text-[#3f3a36] rounded-xl cursor-pointer"
                >
                  Kembali
                </button>
                <button
                  type="submit"
                  disabled={submittingCancel}
                  className="flex-1 min-h-[44px] px-5 py-2 bg-[#9f2f2f] hover:bg-[#7d2222] text-white text-xs font-semibold rounded-xl transition-colors cursor-pointer disabled:opacity-50"
                >
                  {submittingCancel
                    ? 'Mengirim ke Admin...'
                    : 'Kirim Pengajuan Batal ke Admin'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <MidtransPaymentModal
        open={Boolean(sandboxModalOrder)}
        orderId={sandboxModalOrder?.orderId ?? ''}
        midtransOrderId={sandboxModalOrder?.midtransOrderId ?? ''}
        total={sandboxModalOrder?.total ?? 0}
        customerName={sandboxModalOrder?.customerName ?? ''}
        customerEmail={sandboxModalOrder?.email ?? ''}
        notice={sandboxModalOrder?.notice}
        onComplete={handleSandboxModalComplete}
      />
    </div>
  );
}

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Clock3,
  Edit3,
  Image as ImageIcon,
  Lock,
  MessageSquare,
  PackageCheck,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Star,
  Store,
  Trash2,
  Truck,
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
  writeBatch,
} from 'firebase/firestore';
import { useAuth } from '../context/AuthContext';
import { STARTER_PRODUCTS } from '../data/starterProducts';
import { db } from '../firebase';
import {
  formatPaymentStatusLabel,
  formatRupiah,
  formatUnpaidCountdown,
  getProductAudience,
  getProductDiscountInfo,
  getProductOriginalPriceRange,
  getProductPriceRange,
  getProductRatingSummary,
  getProductSizePrices,
  getProductStock,
  getUnpaidOrderRemainingMs,
  isOrderUnpaidAwaitingPayment,
  isUnpaidOrderExpired,
  LIMITS,
  MIDTRANS_PAYMENT_METHOD,
  PARFUM_SIZES,
  sanitizeText,
  type HeroSlide,
  type Order,
  type OrderStatus,
  type Product,
  type ProductReview,
} from '../types';
import { fetchMidtransConfig, resolveMidtransPaymentSync } from '../utils/midtrans';
import { AdminHeroManager } from './AdminHeroManager';
import { FragranceArtwork } from './FragranceArtwork';

export type AdminWorkspaceTab = 'orders' | 'catalog' | 'beranda' | 'reviews';

type AdminOrderQuickFilter =
  | 'all'
  | 'awaiting_action'
  | 'Diproses'
  | 'Dikirim'
  | 'Selesai';

interface AdminPanelProps {
  products: Product[];
  firestoreProductIds: Set<string>;
  stockMap: Record<string, number>;
  photoMap: Record<string, string>;
  heroSlides: HeroSlide[];
  heroSlidesUsingFirestore: boolean;
  reviewsByProduct: Record<string, ProductReview[]>;
  allReviews: ProductReview[];
  activeTab: AdminWorkspaceTab;
  onChangeTab: (tab: AdminWorkspaceTab) => void;
  onSaveLocalHeroSlides: (slides: HeroSlide[]) => void;
  onUpdateStock: (productId: string, stock: number) => void;
  onDeleteLocalProduct: (productId: string) => void;
  onRemovePhotoOverride: (productId: string) => void;
  onOpenAddProduct: () => void;
  onOpenEditProduct: (product: Product) => void;
  onBackToStore?: () => void;
  onShowToast: (message: string) => void;
}

const WORKFLOW_STEPS = [
  { key: 'entry', label: 'Masuk' },
  { key: 'Diproses', label: 'Diproses' },
  { key: 'Dikirim', label: 'Dikirim' },
  { key: 'Selesai', label: 'Selesai' },
] as const;

function getWorkflowStepIndex(status: OrderStatus): number {
  if (status === 'Menunggu pembayaran' || status === 'Menunggu konfirmasi') return 0;
  if (status === 'Diproses') return 1;
  if (status === 'Dikirim') return 2;
  if (status === 'Selesai') return 3;
  return -1;
}

function getNextWorkflowAction(order: Order): {
  nextStatus: OrderStatus;
  buttonLabel: string;
  marksPaid: boolean;
} | null {
  switch (order.status) {
    case 'Menunggu pembayaran':
      return null;
    case 'Menunggu konfirmasi':
      return {
        nextStatus: 'Diproses',
        buttonLabel: 'Konfirmasi Pesanan',
        marksPaid: true,
      };
    case 'Diproses':
      return {
        nextStatus: 'Dikirim',
        buttonLabel: 'Konfirmasi Kirim',
        marksPaid: false,
      };
    case 'Dikirim':
      return {
        nextStatus: 'Selesai',
        buttonLabel: 'Konfirmasi Selesai',
        marksPaid: false,
      };
    default:
      return null;
  }
}

function formatOrderTimestamp(raw: unknown): string {
  const ts = raw as { seconds?: number; toMillis?: () => number } | undefined;
  const ms =
    typeof ts?.seconds === 'number'
      ? ts.seconds * 1000
      : typeof ts?.toMillis === 'function'
        ? ts.toMillis()
        : 0;
  if (!ms) return 'Baru saja';
  return new Date(ms).toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function AdminPanel({
  products,
  firestoreProductIds,
  stockMap,
  photoMap,
  heroSlides,
  heroSlidesUsingFirestore,
  reviewsByProduct,
  allReviews,
  activeTab,
  onChangeTab,
  onSaveLocalHeroSlides,
  onUpdateStock,
  onDeleteLocalProduct,
  onRemovePhotoOverride,
  onOpenAddProduct,
  onOpenEditProduct,
  onBackToStore,
  onShowToast,
}: AdminPanelProps) {
  const { user, isAdmin } = useAuth();
  const [seeding, setSeeding] = useState(false);
  const [syncingOrderId, setSyncingOrderId] = useState<string | null>(null);
  const [confirmingOrderId, setConfirmingOrderId] = useState<string | null>(null);
  const [confirmDeleteOrderId, setConfirmDeleteOrderId] = useState<string | null>(null);
  const [deletingOrderId, setDeletingOrderId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmDeleteReviewKey, setConfirmDeleteReviewKey] = useState<string | null>(null);
  const [catalogSearch, setCatalogSearch] = useState('');
  const [reviewProductFilter, setReviewProductFilter] = useState<string>('all');
  const [adminOrders, setAdminOrders] = useState<Order[]>([]);
  const [ordersLoaded, setOrdersLoaded] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [orderFilter, setOrderFilter] = useState<AdminOrderQuickFilter>('all');
  const [trackingDrafts, setTrackingDrafts] = useState<Record<string, string>>({});
  const [editingTrackingOrderId, setEditingTrackingOrderId] = useState<string | null>(null);
  const [savingTrackingOrderId, setSavingTrackingOrderId] = useState<string | null>(null);
  const deletingExpiredIdsRef = useRef<Set<string>>(new Set());
  const lastAdminAutoSyncAtRef = useRef<Record<string, number>>({});
  const adminAutoSyncInFlightRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!isAdmin) {
      setAdminOrders([]);
      setOrdersLoaded(false);
      return;
    }

    const q = query(collection(db, 'orders'), limit(150));
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const list = snapshot.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<Order, 'id'>),
        }));
        list.sort((a, b) => {
          const tA = (a.createdAt as { seconds?: number } | undefined)?.seconds ?? 0;
          const tB = (b.createdAt as { seconds?: number } | undefined)?.seconds ?? 0;
          return tB - tA;
        });
        setAdminOrders(list);
        setOrdersLoaded(true);
      },
      (error) => {
        console.warn('Gagal memuat pesanan admin:', error);
        setOrdersLoaded(true);
      },
    );

    return unsubscribe;
  }, [isAdmin]);

  const restoreOrderStock = useCallback(
    (order: Order) => {
      (order.items ?? []).forEach((item) => {
        const prod = products.find((p) => p.id === item.productId);
        const currentStock = prod ? getProductStock(prod, stockMap) : stockMap[item.productId];
        if (typeof currentStock === 'number') {
          const restored = Math.max(0, currentStock + Math.max(1, Math.floor(item.quantity || 1)));
          onUpdateStock(item.productId, restored);
          if (firestoreProductIds.has(item.productId)) {
            void updateDoc(doc(db, 'products', item.productId), {
              stock: restored,
              updatedAt: serverTimestamp(),
            }).catch(() => {
              // Best-effort stock restoration
            });
          }
        }
      });
    },
    [products, stockMap, onUpdateStock, firestoreProductIds],
  );

  useEffect(() => {
    if (!isAdmin) return;
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [isAdmin]);

  useEffect(() => {
    if (!isAdmin || !ordersLoaded || adminOrders.length === 0) return;

    const expiredOrders = adminOrders.filter(
      (order) =>
        isUnpaidOrderExpired(order, nowMs) &&
        !deletingExpiredIdsRef.current.has(order.id),
    );
    if (expiredOrders.length === 0) return;

    expiredOrders.forEach((order) => deletingExpiredIdsRef.current.add(order.id));

    void (async () => {
      let deletedCount = 0;
      for (const order of expiredOrders) {
        try {
          await deleteDoc(doc(db, 'orders', order.id));
          restoreOrderStock(order);
          deletedCount += 1;
        } catch (error) {
          console.warn(`Gagal menghapus otomatis pesanan ${order.id}:`, error);
          deletingExpiredIdsRef.current.delete(order.id);
        }
      }
      if (deletedCount > 0) {
        onShowToast(
          `${deletedCount} pesanan belum dibayar melewati batas 24 jam dan dihapus otomatis.`,
        );
      }
    })();
  }, [isAdmin, ordersLoaded, adminOrders, nowMs, restoreOrderStock, onShowToast]);

  const visibleAdminOrders = useMemo(
    () => adminOrders.filter((order) => !isUnpaidOrderExpired(order, nowMs)),
    [adminOrders, nowMs],
  );

  useEffect(() => {
    if (!isAdmin || !user || !ordersLoaded || visibleAdminOrders.length === 0) return;

    const checkPendingMidtrans = async (force = false) => {
      const candidates = visibleAdminOrders.filter(
        (order) =>
          order.payment === MIDTRANS_PAYMENT_METHOD &&
          order.status === 'Menunggu pembayaran' &&
          Boolean(order.midtransOrderId),
      );
      if (candidates.length === 0) return;

      const now = Date.now();
      const targets = candidates.filter((order) => {
        if (adminAutoSyncInFlightRef.current.has(order.id)) return false;
        if (force) return true;
        const last = lastAdminAutoSyncAtRef.current[order.id] ?? 0;
        return now - last > 15_000;
      });
      if (targets.length === 0) return;

      try {
        const cfg = await fetchMidtransConfig();
        if (!cfg.configured) return;
        const idToken = await user.getIdToken();

        for (const order of targets) {
          adminAutoSyncInFlightRef.current.add(order.id);
          lastAdminAutoSyncAtRef.current[order.id] = Date.now();
          try {
            const verified = await resolveMidtransPaymentSync(
              idToken,
              order.id,
              order.midtransOrderId,
            );
            if (!verified) continue;
            if (verified.paymentStatus === 'paid') {
              await updateDoc(doc(db, 'orders', order.id), {
                status: 'Diproses',
                paymentStatus: 'paid',
                midtransOrderId: sanitizeText(
                  verified.midtransOrderId,
                  LIMITS.MAX_MIDTRANS_ID_LENGTH,
                ),
                midtransTransactionId: sanitizeText(
                  verified.transactionId || verified.midtransOrderId || order.id,
                  LIMITS.MAX_MIDTRANS_ID_LENGTH,
                ),
                midtransPaymentType: sanitizeText(
                  verified.paymentType,
                  LIMITS.MAX_PAYMENT_TYPE_LENGTH,
                ),
                paidAt: sanitizeText(
                  verified.settlementTime || new Date().toISOString(),
                  LIMITS.MAX_PAID_AT_LENGTH,
                ),
                updatedAt: serverTimestamp(),
              });
              onShowToast(
                `Pembayaran #${order.id.slice(0, 8).toUpperCase()} terverifikasi! Pesanan otomatis masuk ke Diproses.`,
              );
            }
          } catch {
            // Silent background check
          } finally {
            adminAutoSyncInFlightRef.current.delete(order.id);
          }
        }
      } catch {
        // Ignore config error
      }
    };

    void checkPendingMidtrans(false);
    const onFocus = () => void checkPendingMidtrans(true);
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [isAdmin, user, ordersLoaded, visibleAdminOrders, onShowToast]);

  const filteredCatalog = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    if (!q) return products;
    return products.filter((p) =>
      `${p.name} ${p.category} ${p.tag}`.toLowerCase().includes(q),
    );
  }, [products, catalogSearch]);

  const productById = useMemo(() => {
    const map: Record<string, Product> = {};
    products.forEach((p) => {
      map[p.id] = p;
    });
    return map;
  }, [products]);

  const productNameMap = useMemo(() => {
    const map: Record<string, string> = {};
    products.forEach((p) => {
      map[p.id] = p.name;
    });
    return map;
  }, [products]);

  const filteredReviews = useMemo(() => {
    if (reviewProductFilter === 'all') return allReviews;
    return allReviews.filter((r) => r.productId === reviewProductFilter);
  }, [allReviews, reviewProductFilter]);

  const orderFilterCounts = useMemo(() => {
    return {
      all: visibleAdminOrders.length,
      awaiting_action: visibleAdminOrders.filter(
        (o) => o.status === 'Menunggu pembayaran' || o.status === 'Menunggu konfirmasi',
      ).length,
      Diproses: visibleAdminOrders.filter((o) => o.status === 'Diproses').length,
      Dikirim: visibleAdminOrders.filter((o) => o.status === 'Dikirim').length,
      Selesai: visibleAdminOrders.filter((o) => o.status === 'Selesai').length,
    };
  }, [visibleAdminOrders]);

  const filteredAdminOrders = useMemo(() => {
    return visibleAdminOrders.filter((order) => {
      if (orderFilter === 'awaiting_action') {
        return order.status === 'Menunggu pembayaran' || order.status === 'Menunggu konfirmasi';
      }
      if (orderFilter !== 'all') {
        return order.status === orderFilter;
      }
      return true;
    });
  }, [visibleAdminOrders, orderFilter]);

  if (!isAdmin) return null;

  const handleDeleteProduct = async (product: Product) => {
    const isLocalOnly = product.id.startsWith('local-') || !firestoreProductIds.has(product.id);
    if (isLocalOnly && product.id.startsWith('local-')) {
      onDeleteLocalProduct(product.id);
      onRemovePhotoOverride(product.id);
      setConfirmDeleteId(null);
      onShowToast(`${product.name} dihapus dari katalog.`);
      return;
    }

    try {
      await deleteDoc(doc(db, 'products', product.id));
      onDeleteLocalProduct(product.id);
      onRemovePhotoOverride(product.id);
      setConfirmDeleteId(null);
      onShowToast(`${product.name} dihapus dari katalog.`);
    } catch (error) {
      console.error('Gagal menghapus produk:', error);
      onShowToast('Gagal menghapus produk.');
    }
  };

  const handleDeleteCustomerReview = async (review: ProductReview) => {
    try {
      await deleteDoc(doc(db, 'products', review.productId, 'reviews', review.id));
      setConfirmDeleteReviewKey(null);
      onShowToast('Ulasan pelanggan berhasil dihapus.');
    } catch (error) {
      console.error('Gagal menghapus ulasan pelanggan:', error);
      onShowToast('Gagal menghapus ulasan pelanggan.');
    }
  };

  const handleSeedStarterCatalog = async () => {
    setSeeding(true);
    const writeStarterBatch = async (includeExtras: boolean) => {
      const batch = writeBatch(db);
      STARTER_PRODUCTS.forEach((item) => {
        const ref = doc(db, 'products', item.id);
        const baseDoc = {
          name: sanitizeText(item.name, LIMITS.MAX_NAME_LENGTH),
          category: sanitizeText(item.category, LIMITS.MAX_CATEGORY_LENGTH),
          price: Number(item.price),
          sold: Math.floor(item.sold),
          rating: Number(item.rating),
          reviews: Math.floor(item.reviews),
          desc: sanitizeText(item.desc, LIMITS.MAX_DESC_LENGTH),
          image: sanitizeText(item.image, LIMITS.MAX_IMAGE_LENGTH),
          tag: sanitizeText(item.tag, LIMITS.MAX_TAG_LENGTH),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        batch.set(
          ref,
          includeExtras
            ? {
                ...baseDoc,
                stock: Math.max(0, Math.floor(item.stock ?? 15)),
                originalPrice: Number(item.originalPrice ?? 0),
                ...(item.sizePrices ? { sizePrices: item.sizePrices } : {}),
                ...(item.originalSizePrices
                  ? { originalSizePrices: item.originalSizePrices }
                  : {}),
              }
            : baseDoc,
        );
      });
      await batch.commit();
    };

    try {
      try {
        await writeStarterBatch(true);
      } catch {
        await writeStarterBatch(false);
      }
      STARTER_PRODUCTS.forEach((item) => {
        onUpdateStock(item.id, Math.max(0, Math.floor(item.stock ?? 15)));
      });
      onShowToast('8 parfum bawaan berhasil dimuat ke Firestore.');
    } catch (error) {
      console.error('Gagal memuat katalog awal:', error);
      onShowToast('Gagal memuat katalog awal ke Firestore.');
    } finally {
      setSeeding(false);
    }
  };

  const handleAdvanceOrderWorkflow = async (order: Order) => {
    if (isOrderUnpaidAwaitingPayment(order)) {
      onShowToast('Pesanan belum dibayar tidak boleh dilanjutkan proses.');
      return;
    }
    const action = getNextWorkflowAction(order);
    if (!action || confirmingOrderId === order.id) return;

    let cleanTracking = '';
    if (action.nextStatus === 'Dikirim') {
      cleanTracking = sanitizeText(
        trackingDrafts[order.id] ?? order.trackingNumber ?? '',
        LIMITS.MAX_TRACKING_NUMBER_LENGTH,
      );
      if (cleanTracking.length < 4) {
        onShowToast(
          'Input nomor resi ekspedisi (minimal 4 karakter) terlebih dahulu sebelum lanjut ke tahap Dikirim.',
        );
        return;
      }
    }

    setConfirmingOrderId(order.id);
    try {
      const payload: Record<string, unknown> = {
        status: action.nextStatus,
        updatedAt: serverTimestamp(),
      };
      if (action.marksPaid) {
        payload.paymentStatus = 'paid';
        payload.paidAt = order.paidAt || new Date().toISOString();
      }
      if (action.nextStatus === 'Dikirim') {
        payload.trackingNumber = cleanTracking;
        payload.shippedAt = order.shippedAt || new Date().toISOString();
      }
      await updateDoc(doc(db, 'orders', order.id), payload);
      setTrackingDrafts((prev) => {
        if (!(order.id in prev)) return prev;
        const copy = { ...prev };
        delete copy[order.id];
        return copy;
      });
      onShowToast(
        action.nextStatus === 'Dikirim'
          ? `Resi ${cleanTracking} disimpan & pesanan #${order.id.slice(0, 8).toUpperCase()} lanjut ke "Dikirim".`
          : `Pesanan #${order.id.slice(0, 8).toUpperCase()} dikonfirmasi ke "${action.nextStatus}".`,
      );
    } catch (error) {
      console.error('Gagal mengonfirmasi status pesanan:', error);
      onShowToast('Konfirmasi gagal: periksa status pesanan terbaru dan kelengkapan resi.');
    } finally {
      setConfirmingOrderId(null);
    }
  };

  const handleUpdateShippedTracking = async (order: Order) => {
    if (order.status !== 'Dikirim' || savingTrackingOrderId === order.id) return;
    const cleanTracking = sanitizeText(
      trackingDrafts[order.id] ?? order.trackingNumber ?? '',
      LIMITS.MAX_TRACKING_NUMBER_LENGTH,
    );
    if (cleanTracking.length < 4) {
      onShowToast('Nomor resi ekspedisi minimal 4 karakter.');
      return;
    }

    setSavingTrackingOrderId(order.id);
    try {
      await updateDoc(doc(db, 'orders', order.id), {
        status: 'Dikirim',
        trackingNumber: cleanTracking,
        shippedAt: order.shippedAt || new Date().toISOString(),
        updatedAt: serverTimestamp(),
      });
      setEditingTrackingOrderId(null);
      onShowToast(`Nomor resi pesanan #${order.id.slice(0, 8).toUpperCase()} diperbarui.`);
    } catch (error) {
      console.error('Gagal memperbarui nomor resi:', error);
      onShowToast('Gagal memperbarui nomor resi.');
    } finally {
      setSavingTrackingOrderId(null);
    }
  };

  const handleDeleteOrder = async (order: Order) => {
    if (deletingOrderId === order.id) return;
    setDeletingOrderId(order.id);
    try {
      await deleteDoc(doc(db, 'orders', order.id));
      restoreOrderStock(order);
      setConfirmDeleteOrderId(null);
      onShowToast(
        `Pesanan #${order.id.slice(0, 8).toUpperCase()} dihapus dan stok dikembalikan.`,
      );
    } catch (error) {
      console.error('Gagal menghapus pesanan:', error);
      onShowToast('Gagal menghapus pesanan.');
    } finally {
      setDeletingOrderId(null);
    }
  };

  const handleSyncMidtransOrder = async (order: Order) => {
    if (!user) return;
    if (order.status !== 'Menunggu pembayaran') {
      onShowToast('Sinkronisasi Midtrans hanya untuk pesanan menunggu pembayaran.');
      return;
    }

    setSyncingOrderId(order.id);
    try {
      const idToken = await user.getIdToken();
      const verified = await resolveMidtransPaymentSync(idToken, order.id, order.midtransOrderId);
      if (!verified) return;

      const nextStatus: OrderStatus =
        verified.paymentStatus === 'paid'
          ? 'Diproses'
          : verified.paymentStatus === 'expired' ||
              verified.paymentStatus === 'cancelled' ||
              verified.paymentStatus === 'failed'
            ? 'Dibatalkan'
            : order.status;

      const resolvedTxId =
        verified.paymentStatus === 'paid'
          ? verified.transactionId || verified.midtransOrderId || order.id
          : verified.transactionId;

      await updateDoc(doc(db, 'orders', order.id), {
        status: nextStatus,
        paymentStatus: verified.paymentStatus,
        midtransOrderId: sanitizeText(verified.midtransOrderId, LIMITS.MAX_MIDTRANS_ID_LENGTH),
        midtransTransactionId: sanitizeText(resolvedTxId, LIMITS.MAX_MIDTRANS_ID_LENGTH),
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

      if (nextStatus === 'Dibatalkan') {
        restoreOrderStock(order);
      }

      onShowToast(
        verified.paymentStatus === 'paid'
          ? `Pembayaran terverifikasi! Pesanan #${order.id.slice(0, 8).toUpperCase()} otomatis masuk ke Diproses.`
          : `Midtrans disinkronkan: ${formatPaymentStatusLabel(verified.paymentStatus)}.`,
      );
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Gagal menyinkronkan Midtrans.';
      onShowToast(msg);
    } finally {
      setSyncingOrderId(null);
    }
  };

  const orderFilterTabs: Array<{
    id: AdminOrderQuickFilter;
    label: string;
    count: number;
  }> = [
    { id: 'all', label: 'Semua', count: orderFilterCounts.all },
    {
      id: 'awaiting_action',
      label: 'Belum Bayar / Konfirmasi',
      count: orderFilterCounts.awaiting_action,
    },
    { id: 'Diproses', label: 'Diproses', count: orderFilterCounts.Diproses },
    { id: 'Dikirim', label: 'Dikirim', count: orderFilterCounts.Dikirim },
    { id: 'Selesai', label: 'Selesai', count: orderFilterCounts.Selesai },
  ];

  return (
    <section id="admin" className="py-4 sm:py-6 space-y-6">
      <div className="bg-white border border-[#e4e0d8] rounded-2xl p-4 sm:p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-[#efece5]">
          <div>
            <p className="text-[11px] uppercase tracking-[0.16em] text-[#8f6c43] font-semibold">
              Beranda / Admin Toko
            </p>
            <h1 className="font-serif text-3xl text-[#181514] mt-0.5">
              Pusat Pengelolaan Toko
            </h1>
          </div>

          {onBackToStore && (
            <button
              type="button"
              onClick={onBackToStore}
              className="min-h-[40px] inline-flex items-center gap-2 px-4 py-2 bg-[#fafaf8] border border-[#ded9cf] hover:border-[#181514] text-xs font-semibold text-[#181514] rounded-xl cursor-pointer transition-colors self-start lg:self-auto shrink-0 whitespace-nowrap"
            >
              <span>Kembali ke Toko</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#f3f1ed] rounded-xl overflow-x-auto no-scrollbar max-w-full w-fit">
          <button
            type="button"
            onClick={() => onChangeTab('orders')}
            className={`min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              activeTab === 'orders'
                ? 'bg-white text-[#181514] shadow-xs'
                : 'text-[#5b554f] hover:text-[#181514]'
            }`}
          >
            <PackageCheck className="w-3.5 h-3.5 text-[#8f6c43]" />
            <span>Pesanan ({visibleAdminOrders.length})</span>
          </button>

          <button
            type="button"
            onClick={() => onChangeTab('catalog')}
            className={`min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              activeTab === 'catalog'
                ? 'bg-white text-[#181514] shadow-xs'
                : 'text-[#5b554f] hover:text-[#181514]'
            }`}
          >
            <Store className="w-3.5 h-3.5 text-[#5c2b35]" />
            <span>Produk ({products.length})</span>
          </button>

          <button
            type="button"
            onClick={() => onChangeTab('beranda')}
            className={`min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              activeTab === 'beranda'
                ? 'bg-white text-[#181514] shadow-xs'
                : 'text-[#5b554f] hover:text-[#181514]'
            }`}
          >
            <ImageIcon className="w-3.5 h-3.5 text-[#5c2b35]" />
            <span>Beranda ({heroSlides.filter((s) => s.active).length})</span>
          </button>

          <button
            type="button"
            onClick={() => onChangeTab('reviews')}
            className={`min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              activeTab === 'reviews'
                ? 'bg-white text-[#181514] shadow-xs'
                : 'text-[#5b554f] hover:text-[#181514]'
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5 text-[#8f6c43]" />
            <span>Ulasan ({allReviews.length})</span>
          </button>
        </div>
      </div>

      {activeTab === 'beranda' && (
        <AdminHeroManager
          slides={heroSlides}
          usingFirestore={heroSlidesUsingFirestore}
          onSaveLocalSlides={onSaveLocalHeroSlides}
          onShowToast={onShowToast}
        />
      )}

      {activeTab === 'catalog' && (
        <div className="bg-white border border-[#e4e0d8] rounded-2xl p-4 sm:p-6 space-y-5">
          {firestoreProductIds.size === 0 && (
            <div className="bg-[#f7f5f0] border border-[#e4e0d8] rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-[#181514]">
                  Katalog Firestore masih kosong
                </p>
                <p className="text-xs text-[#5b554f]">
                  Isi database dengan 8 koleksi parfum awal Descant Parfums atau tambahkan produk baru langsung.
                </p>
              </div>
              <button
                type="button"
                disabled={seeding}
                onClick={() => void handleSeedStarterCatalog()}
                className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-[#5c2b35] hover:bg-[#492129] text-white text-xs font-semibold rounded-xl cursor-pointer shrink-0 disabled:opacity-50"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>{seeding ? 'Menyiapkan...' : 'Muat Katalog Awal'}</span>
              </button>
            </div>
          )}

          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-4 border-b border-[#efece5]">
            <div>
              <h3 className="font-serif text-xl font-semibold text-[#181514]">
                Kelola & Edit Produk
              </h3>
              <p className="text-xs text-[#6b655f]">
                Tambah produk baru, ganti foto, atur diskon, stok, serta edit bintang & ulasan dalam satu tempat.
              </p>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
              <div className="relative">
                <Search className="w-4 h-4 text-[#787169] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={catalogSearch}
                  onChange={(e) => setCatalogSearch(e.target.value)}
                  placeholder="Cari produk di katalog..."
                  className="w-full sm:w-52 min-h-[42px] pl-9 pr-3 py-2 text-base sm:text-xs bg-[#fafaf8] border border-[#e4e0d8] rounded-xl focus:outline-none focus:border-[#5c2b35]"
                />
              </div>

              <button
                type="button"
                onClick={onOpenAddProduct}
                className="min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2 bg-[#181514] hover:bg-[#5c2b35] text-white text-xs font-semibold rounded-xl transition-colors cursor-pointer shrink-0 whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                <span>Tambah Produk</span>
              </button>
            </div>
          </div>

          {filteredCatalog.length === 0 ? (
            <div className="py-10 text-center space-y-2">
              <p className="font-serif text-xl text-[#181514]">Produk tidak ditemukan</p>
              <p className="text-xs text-[#6b655f]">
                Coba kata kunci lain atau tambahkan produk parfum baru.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {filteredCatalog.map((p) => {
                const currentStock = getProductStock(p, stockMap);
                const discount = getProductDiscountInfo(p);
                const priceRange = getProductPriceRange(p);
                const originalRange = getProductOriginalPriceRange(p);
                const sizePrices = getProductSizePrices(p);
                const activeImage = photoMap[p.id] ?? p.image;
                const ratingSummary = getProductRatingSummary(p, reviewsByProduct[p.id] ?? []);
                const audience = getProductAudience(p);

                return (
                  <article
                    key={p.id}
                    className="bg-[#fafaf8] border border-[#e4e0d8] rounded-xl p-3.5 flex flex-col justify-between gap-3 hover:border-[#cfc7bb] transition-colors"
                  >
                    <div className="flex items-start gap-3">
                      <div className="w-16 h-16 rounded-xl overflow-hidden bg-[#ece8e1] border border-[#e4e0d8] shrink-0">
                        <FragranceArtwork name={p.name} category={p.category} image={activeImage} />
                      </div>

                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center justify-between gap-2 text-[11px] text-[#787169]">
                          <span className="uppercase tracking-[0.12em] font-semibold text-[#8f6c43] truncate">
                            {audience} {p.tag ? `· ${p.tag}` : ''}
                          </span>
                          <span
                            className={`font-semibold shrink-0 tabular-nums ${
                              currentStock <= 0
                                ? 'text-[#9f2f2f]'
                                : currentStock <= 5
                                  ? 'text-[#9a5b13]'
                                  : 'text-[#35634f]'
                            }`}
                          >
                            {currentStock <= 0 ? 'Stok Habis' : `Stok ${currentStock}`}
                          </span>
                        </div>

                        <h4 className="font-serif text-lg font-semibold text-[#181514] truncate leading-snug">
                          {p.name}
                        </h4>

                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs tabular-nums">
                          <span className="font-bold text-[#181514]">
                            {priceRange.hasRange
                              ? `${formatRupiah(priceRange.minPrice)} – ${formatRupiah(priceRange.maxPrice)}`
                              : formatRupiah(discount.finalPrice)}
                          </span>
                          {discount.hasDiscount && originalRange && (
                            <span className="text-[11px] text-[#8a827a] line-through">
                              {originalRange.hasRange
                                ? `${formatRupiah(originalRange.minOriginalPrice)} – ${formatRupiah(originalRange.maxOriginalPrice)}`
                                : formatRupiah(originalRange.maxOriginalPrice)}
                            </span>
                          )}
                          {discount.hasDiscount && (
                            <span className="font-bold text-[#9f2f2f]">
                              Diskon -{discount.discountPercent}%
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap gap-1 pt-0.5 text-[10px] text-[#5b554f] tabular-nums">
                          {PARFUM_SIZES.map((sz) => (
                            <span
                              key={sz}
                              className="px-1.5 py-0.5 bg-white border border-[#e4e0d8] rounded-md"
                            >
                              {sz}: {formatRupiah(sizePrices[sz])}
                            </span>
                          ))}
                        </div>

                        <div className="flex items-center gap-2 text-xs text-[#6b655f] tabular-nums">
                          <span className="inline-flex items-center gap-1">
                            <Star className="w-3.5 h-3.5 fill-[#8f6c43] text-[#8f6c43]" />
                            <strong className="text-[#181514]">{ratingSummary.ratingFormatted}</strong>
                          </span>
                          <span>({ratingSummary.totalReviews.toLocaleString('id-ID')} ulasan)</span>
                          <span aria-hidden="true">·</span>
                          <span>{p.sold} terjual</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-[#e8e4dc]">
                      <button
                        type="button"
                        onClick={() => onOpenEditProduct(p)}
                        className="flex-1 min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#181514] hover:bg-[#5c2b35] rounded-lg transition-colors cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>Edit Produk, Foto & Rating</span>
                      </button>

                      {confirmDeleteId === p.id ? (
                        <div className="inline-flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => void handleDeleteProduct(p)}
                            className="min-h-[40px] px-3 py-2 text-xs font-semibold text-white bg-[#a33] rounded-lg cursor-pointer"
                          >
                            Hapus
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="min-h-[40px] px-2.5 py-2 text-xs text-[#5b554f] bg-white border border-[#e4e0d8] rounded-lg cursor-pointer"
                          >
                            Batal
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(p.id)}
                          className="min-w-[40px] min-h-[40px] flex items-center justify-center text-[#9f2f2f] bg-[#fbefee] hover:bg-[#f6dfdd] rounded-lg cursor-pointer shrink-0"
                          aria-label={`Hapus ${p.name}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {activeTab === 'reviews' && (
        <div className="bg-white border border-[#e4e0d8] rounded-2xl p-4 sm:p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#efece5]">
            <div>
              <h3 className="font-serif text-xl font-semibold text-[#181514]">
                Moderasi Ulasan Pelanggan Realtime
              </h3>
              <p className="text-xs text-[#6b655f]">
                Pantau ulasan masuk secara langsung dan hapus ulasan pelanggan jika diperlukan.
              </p>
            </div>

            <select
              value={reviewProductFilter}
              onChange={(e) => setReviewProductFilter(e.target.value)}
              aria-label="Filter ulasan berdasarkan produk"
              className="min-h-[42px] px-3.5 py-2 text-base sm:text-xs bg-[#fafaf8] border border-[#ded9cf] rounded-xl text-[#181514] focus:outline-none focus:border-[#5c2b35]"
            >
              <option value="all">Semua Produk ({allReviews.length})</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({(reviewsByProduct[p.id] ?? []).length})
                </option>
              ))}
            </select>
          </div>

          {filteredReviews.length === 0 ? (
            <div className="py-10 text-center space-y-2">
              <p className="font-serif text-xl text-[#181514]">Belum ada ulasan pelanggan</p>
              <p className="text-xs text-[#6b655f]">
                Ulasan dan bintang yang dikirim pelanggan akan muncul otomatis di sini secara realtime.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[#efece5]">
              {filteredReviews.map((rev) => {
                const reviewKey = `${rev.productId}_${rev.id}`;
                const productTitle = productNameMap[rev.productId] ?? rev.productId;
                return (
                  <div
                    key={reviewKey}
                    className="py-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3"
                  >
                    <div className="space-y-1.5 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-semibold text-[#181514]">{rev.authorName}</span>
                        <span className="inline-flex items-center gap-0.5 font-semibold text-[#8f6c43] tabular-nums">
                          <Star className="w-3.5 h-3.5 fill-[#8f6c43]" />
                          {rev.rating}.0
                        </span>
                        <span className="text-[#8a827a]">·</span>
                        <span className="text-[#5c2b35] font-medium truncate">
                          {productTitle}
                        </span>
                      </div>

                      <p className="text-xs sm:text-sm text-[#3f3a36] leading-relaxed">
                        {rev.comment}
                      </p>

                      {rev.photoUrl && (
                        <img
                          src={rev.photoUrl}
                          alt={`Foto ulasan ${rev.authorName}`}
                          className="w-20 h-20 object-cover rounded-lg border border-[#e4e0d8]"
                        />
                      )}
                    </div>

                    <div className="shrink-0 self-start">
                      {confirmDeleteReviewKey === reviewKey ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleDeleteCustomerReview(rev)}
                            className="min-h-[38px] px-3 py-1.5 text-xs font-semibold text-white bg-[#a33] rounded-lg cursor-pointer"
                          >
                            Konfirmasi Hapus
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteReviewKey(null)}
                            className="min-h-[38px] px-2.5 py-1.5 text-xs text-[#5b554f] bg-[#f3f1ed] rounded-lg cursor-pointer"
                          >
                            Batal
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteReviewKey(reviewKey)}
                          className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#9f2f2f] bg-[#fbefee] hover:bg-[#f6dfdd] rounded-lg cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Hapus Ulasan</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {activeTab === 'orders' && (
        <div className="space-y-4">
          <div className="bg-white border border-[#e4e0d8] rounded-2xl p-4 sm:p-5 space-y-3.5">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div>
                <h2 className="font-serif text-2xl font-semibold text-[#181514]">
                  Pesanan Masuk
                </h2>
                <p className="text-xs text-[#6b655f]">
                  Pantau rincian produk bergambar dan konfirmasi tahap pesanan hingga selesai.
                </p>
              </div>
              <span className="text-xs font-medium text-[#6b655f] tabular-nums">
                {filteredAdminOrders.length} pesanan ditampilkan
              </span>
            </div>

            <div className="flex items-center gap-1 p-1 bg-[#f3f1ed] rounded-xl overflow-x-auto no-scrollbar">
              {orderFilterTabs.map((tab) => {
                const isSelected = orderFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setOrderFilter(tab.id)}
                    className={`min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 tabular-nums ${
                      isSelected
                        ? 'bg-white text-[#181514] shadow-xs'
                        : 'text-[#5b554f] hover:text-[#181514]'
                    }`}
                  >
                    <span>
                      {tab.count > 0 ? `${tab.label} (${tab.count})` : tab.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {!ordersLoaded ? (
            <div className="space-y-3">
              {[0, 1, 2].map((idx) => (
                <div
                  key={idx}
                  className="bg-white border border-[#e4e0d8] rounded-2xl p-5 space-y-3 animate-pulse"
                >
                  <div className="h-4 w-48 bg-[#ece8e1] rounded" />
                  <div className="h-14 w-full bg-[#f3f1ed] rounded-xl" />
                  <div className="h-9 w-40 bg-[#ece8e1] rounded-xl" />
                </div>
              ))}
            </div>
          ) : filteredAdminOrders.length === 0 ? (
            <div className="bg-white border border-[#e4e0d8] rounded-2xl p-10 text-center space-y-3">
              <p className="font-serif text-xl text-[#181514]">
                {adminOrders.length === 0
                  ? 'Belum ada pesanan masuk'
                  : 'Tidak ada pesanan pada status ini'}
              </p>
              <p className="text-xs text-[#6b655f]">
                {adminOrders.length === 0
                  ? 'Pesanan pelanggan akan tampil otomatis secara realtime.'
                  : 'Pilih tab status lain untuk melihat daftar pesanan.'}
              </p>
              {adminOrders.length > 0 && (
                <button
                  type="button"
                  onClick={() => setOrderFilter('all')}
                  className="min-h-[40px] px-4 py-2 bg-[#181514] text-white text-xs font-semibold rounded-xl cursor-pointer"
                >
                  Tampilkan Semua Pesanan
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-3.5">
              {filteredAdminOrders.map((order) => {
                const isPaid =
                  order.paymentStatus === 'paid' ||
                  order.status === 'Diproses' ||
                  order.status === 'Dikirim' ||
                  order.status === 'Selesai';
                const isUnpaidOrder = isOrderUnpaidAwaitingPayment(order);
                const remainingUnpaidMs = getUnpaidOrderRemainingMs(order, nowMs);
                const isTerminal =
                  order.status === 'Selesai' || order.status === 'Dibatalkan';
                const stepIndex = getWorkflowStepIndex(order.status);
                const nextAction = getNextWorkflowAction(order);
                const isConfirming = confirmingOrderId === order.id;
                const isDeletingOrder = deletingOrderId === order.id;
                const canDeleteOrder =
                  isUnpaidOrder ||
                  order.status === 'Menunggu konfirmasi' ||
                  order.status === 'Dibatalkan';

                return (
                  <article
                    key={order.id}
                    className="bg-white border border-[#e4e0d8] rounded-2xl overflow-hidden transition-colors hover:border-[#d5cec2]"
                  >
                    <div className="px-4 sm:px-6 py-3 bg-[#fafaf8] border-b border-[#efece5] flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                        <span className="font-mono font-semibold text-[#181514]">
                          #{order.id.slice(0, 10).toUpperCase()}
                        </span>
                        <span className="text-[#a39b92]" aria-hidden="true">·</span>
                        <span className="text-[#6b655f]">
                          {formatOrderTimestamp(order.createdAt)}
                        </span>
                        <span className="text-[#a39b92]" aria-hidden="true">·</span>
                        <span className="text-[#5b554f] font-medium">
                          {order.payment === MIDTRANS_PAYMENT_METHOD ? 'Midtrans' : 'DANA'}
                        </span>
                        <span className="text-[#a39b92]" aria-hidden="true">·</span>
                        <span className={isPaid ? 'text-[#1f7a47] font-semibold' : 'text-[#8f6c43] font-semibold'}>
                          {formatPaymentStatusLabel(order.paymentStatus)}
                        </span>
                      </div>

                      <div
                        className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                          order.status === 'Dibatalkan'
                            ? 'text-[#9f2f2f]'
                            : order.status === 'Selesai'
                              ? 'text-[#1f7a47]'
                              : order.status === 'Dikirim'
                                ? 'text-[#285d7a]'
                                : 'text-[#5c2b35]'
                        }`}
                      >
                        {order.status === 'Dibatalkan' ? (
                          <XCircle className="w-3.5 h-3.5 shrink-0" />
                        ) : order.status === 'Selesai' ? (
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        ) : order.status === 'Dikirim' ? (
                          <Truck className="w-3.5 h-3.5 shrink-0" />
                        ) : (
                          <Clock3 className="w-3.5 h-3.5 shrink-0" />
                        )}
                        <span>{order.status}</span>
                      </div>
                    </div>

                    <div className="p-4 sm:p-6 space-y-4">
                      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                        <div className="lg:col-span-7 space-y-2.5">
                          {(order.items ?? []).map((item, idx) => {
                            const matchedProduct = productById[item.productId];
                            const itemImage =
                              photoMap[item.productId] ?? matchedProduct?.image ?? '';
                            return (
                              <div
                                key={`${item.productId}-${idx}`}
                                className="flex items-center gap-3"
                              >
                                <div className="w-12 h-12 rounded-xl overflow-hidden bg-[#f3f1ed] border border-[#e8e4dc] shrink-0">
                                  <FragranceArtwork
                                    name={item.name}
                                    category={matchedProduct?.category ?? ''}
                                    image={itemImage}
                                  />
                                </div>
                                <div className="min-w-0 flex-1">
                                  <p className="text-sm font-semibold text-[#181514] truncate">
                                    {item.name}
                                  </p>
                                  <p className="text-xs text-[#6b655f] tabular-nums">
                                    {item.size ? `${item.size} · ` : ''}
                                    {item.quantity} × {formatRupiah(item.price)}
                                  </p>
                                </div>
                                <span className="text-xs sm:text-sm font-semibold text-[#181514] tabular-nums shrink-0">
                                  {formatRupiah(item.price * item.quantity)}
                                </span>
                              </div>
                            );
                          })}
                        </div>

                        <div className="lg:col-span-5 bg-[#fafaf8] border border-[#efece5] rounded-xl p-3.5 space-y-2">
                          <div className="space-y-1">
                            <p className="text-xs font-semibold text-[#181514]">
                              {order.customerName}{' '}
                              <span className="font-normal text-[#6b655f]">
                                · {order.phone}
                              </span>
                            </p>
                            <p className="text-[11px] text-[#6b655f] leading-relaxed">
                              {order.address}
                            </p>
                            <p className="text-[11px] text-[#5b554f]">
                              Kurir: <span className="font-semibold text-[#181514]">{order.courier}</span>
                              {order.midtransPaymentType
                                ? ` · ${order.midtransPaymentType.toUpperCase()}`
                                : ''}
                            </p>
                          </div>

                          <div className="pt-2 border-t border-[#e8e4dc] flex items-baseline justify-between gap-2 tabular-nums">
                            <span className="text-xs text-[#6b655f]">Total Pesanan</span>
                            <span className="font-serif text-xl font-bold text-[#181514]">
                              {formatRupiah(order.total)}
                            </span>
                          </div>
                        </div>
                      </div>

                      {!isTerminal && (
                        <div className="pt-2 border-t border-[#f3f0ea]">
                          <div className="grid grid-cols-4 gap-2">
                            {WORKFLOW_STEPS.map((step, idx) => {
                              const done = idx < stepIndex;
                              const active = idx === stepIndex;
                              return (
                                <div key={step.key} className="space-y-1.5">
                                  <div
                                    className={`h-1 rounded-full ${
                                      done
                                        ? 'bg-[#1f7a47]'
                                        : active
                                          ? 'bg-[#5c2b35]'
                                          : 'bg-[#ece8e1]'
                                    }`}
                                  />
                                  <p
                                    className={`text-[11px] font-medium truncate ${
                                      done
                                        ? 'text-[#1f7a47]'
                                        : active
                                          ? 'text-[#181514] font-semibold'
                                          : 'text-[#9a9289]'
                                    }`}
                                  >
                                    {idx + 1}. {step.label}
                                  </p>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {order.status === 'Diproses' && (
                        <div className="bg-[#fafaf8] border border-[#e4e0d8] rounded-xl p-3.5 space-y-2">
                          {(() => {
                            const draftVal =
                              trackingDrafts[order.id] ?? order.trackingNumber ?? '';
                            const cleanLen = sanitizeText(
                              draftVal,
                              LIMITS.MAX_TRACKING_NUMBER_LENGTH,
                            ).length;
                            const isValidResi = cleanLen >= 4;
                            const courierShort = order.courier.split('—')[0].trim();

                            return (
                              <>
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <label
                                    htmlFor={`resi-input-${order.id}`}
                                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#181514]"
                                  >
                                    <Truck className="w-3.5 h-3.5 text-[#5c2b35]" />
                                    <span>Input Resi Ekspedisi ({courierShort})</span>
                                  </label>
                                  <span
                                    className={`text-[11px] font-semibold ${
                                      isValidResi ? 'text-[#1f7a47]' : 'text-[#9b6b19]'
                                    }`}
                                  >
                                    {isValidResi
                                      ? 'Resi siap · klik Konfirmasi Kirim'
                                      : 'Wajib diisi sebelum tahap Dikirim'}
                                  </span>
                                </div>
                                <input
                                  id={`resi-input-${order.id}`}
                                  type="text"
                                  maxLength={LIMITS.MAX_TRACKING_NUMBER_LENGTH}
                                  value={draftVal}
                                  onChange={(e) =>
                                    setTrackingDrafts((prev) => ({
                                      ...prev,
                                      [order.id]: e.target.value,
                                    }))
                                  }
                                  placeholder={`Masukkan nomor resi ${courierShort} (min. 4 karakter)`}
                                  className="w-full min-h-[40px] px-3.5 py-2 text-base sm:text-xs font-mono bg-white border border-[#ded9cf] rounded-xl focus:outline-none focus:border-[#5c2b35]"
                                />
                              </>
                            );
                          })()}
                        </div>
                      )}

                      {(order.status === 'Dikirim' || order.status === 'Selesai') &&
                        order.trackingNumber && (
                          <div className="bg-[#f3f6f8] border border-[#d6e2ea] rounded-xl p-3.5 space-y-2">
                            {editingTrackingOrderId === order.id && order.status === 'Dikirim' ? (
                              <div className="flex flex-col sm:flex-row gap-2">
                                <input
                                  type="text"
                                  maxLength={LIMITS.MAX_TRACKING_NUMBER_LENGTH}
                                  value={trackingDrafts[order.id] ?? order.trackingNumber}
                                  onChange={(e) =>
                                    setTrackingDrafts((prev) => ({
                                      ...prev,
                                      [order.id]: e.target.value,
                                    }))
                                  }
                                  placeholder="Nomor resi ekspedisi"
                                  className="flex-1 min-h-[38px] px-3 py-1.5 text-base sm:text-xs font-mono bg-white border border-[#cddbe4] rounded-lg focus:outline-none focus:border-[#285d7a]"
                                />
                                <div className="inline-flex items-center gap-1.5 shrink-0">
                                  <button
                                    type="button"
                                    disabled={savingTrackingOrderId === order.id}
                                    onClick={() => void handleUpdateShippedTracking(order)}
                                    className="min-h-[38px] px-3 py-1.5 bg-[#285d7a] hover:bg-[#1e4860] text-white text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-50"
                                  >
                                    {savingTrackingOrderId === order.id ? 'Menyimpan...' : 'Simpan Resi'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setEditingTrackingOrderId(null)}
                                    className="min-h-[38px] px-2.5 py-1.5 bg-white border border-[#cddbe4] text-xs text-[#5b554f] rounded-lg cursor-pointer"
                                  >
                                    Batal
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                <div className="flex items-center gap-2 min-w-0">
                                  <Truck className="w-4 h-4 text-[#285d7a] shrink-0" />
                                  <span className="text-[#5b6770]">Resi Ekspedisi:</span>
                                  <span className="font-mono font-bold text-[#181514] break-all">
                                    {order.trackingNumber}
                                  </span>
                                </div>
                                {order.status === 'Dikirim' && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setTrackingDrafts((prev) => ({
                                        ...prev,
                                        [order.id]: order.trackingNumber ?? '',
                                      }));
                                      setEditingTrackingOrderId(order.id);
                                    }}
                                    className="text-[11px] font-semibold text-[#285d7a] hover:underline cursor-pointer"
                                  >
                                    Ubah Resi
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        )}

                      <div className="pt-2 border-t border-[#efece5] flex flex-wrap items-center justify-between gap-2.5">
                        {isUnpaidOrder ? (
                          <>
                            <div className="inline-flex flex-wrap items-center gap-1.5 text-xs font-medium text-[#9f2f2f]">
                              <Lock className="w-3.5 h-3.5 shrink-0" />
                              <span>
                                Belum dibayar — tidak boleh dilanjutkan proses
                                {remainingUnpaidMs !== null
                                  ? ` · Terhapus otomatis dalam ${formatUnpaidCountdown(remainingUnpaidMs)}`
                                  : ''}
                              </span>
                            </div>

                            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto sm:ml-auto justify-end">
                              {order.payment === MIDTRANS_PAYMENT_METHOD && (
                                <button
                                  type="button"
                                  disabled={syncingOrderId === order.id || isDeletingOrder}
                                  onClick={() => void handleSyncMidtransOrder(order)}
                                  className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#5c2b35] bg-[#f4ecee] hover:bg-[#ebd9de] rounded-xl cursor-pointer disabled:opacity-50"
                                >
                                  <RefreshCw className="w-3.5 h-3.5" />
                                  <span>
                                    {syncingOrderId === order.id ? 'Cek...' : 'Cek Midtrans'}
                                  </span>
                                </button>
                              )}

                              {confirmDeleteOrderId === order.id ? (
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    disabled={isDeletingOrder}
                                    onClick={() => void handleDeleteOrder(order)}
                                    className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#9f2f2f] hover:bg-[#7d2222] text-white text-xs font-semibold rounded-xl cursor-pointer disabled:opacity-50 whitespace-nowrap"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                    <span>{isDeletingOrder ? 'Menghapus...' : 'Ya, Hapus'}</span>
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isDeletingOrder}
                                    onClick={() => setConfirmDeleteOrderId(null)}
                                    className="min-h-[40px] px-3 py-2 bg-[#f3f1ed] hover:bg-[#e8e4dc] text-[#3f3a36] text-xs font-semibold rounded-xl cursor-pointer disabled:opacity-50"
                                  >
                                    Batal
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  disabled={isDeletingOrder}
                                  onClick={() => setConfirmDeleteOrderId(order.id)}
                                  className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 bg-[#9f2f2f] hover:bg-[#7d2222] text-white text-xs font-semibold rounded-xl transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  <span>Hapus</span>
                                </button>
                              )}
                            </div>
                          </>
                        ) : isTerminal ? (
                          <>
                            <div className="inline-flex items-center gap-1.5 text-xs font-medium text-[#6b655f]">
                              <Lock className="w-3.5 h-3.5" />
                              <span>
                                {order.status === 'Selesai'
                                  ? 'Pesanan selesai dan terkonfirmasi final.'
                                  : 'Status pesanan kedaluwarsa / tidak selesai.'}
                              </span>
                            </div>

                            {canDeleteOrder && (
                              <div className="flex items-center gap-2 ml-auto">
                                {confirmDeleteOrderId === order.id ? (
                                  <div className="inline-flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      disabled={isDeletingOrder}
                                      onClick={() => void handleDeleteOrder(order)}
                                      className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#9f2f2f] hover:bg-[#7d2222] text-white text-xs font-semibold rounded-xl cursor-pointer disabled:opacity-50 whitespace-nowrap"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                      <span>{isDeletingOrder ? 'Menghapus...' : 'Ya, Hapus'}</span>
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isDeletingOrder}
                                      onClick={() => setConfirmDeleteOrderId(null)}
                                      className="min-h-[40px] px-3 py-2 bg-[#f3f1ed] hover:bg-[#e8e4dc] text-[#3f3a36] text-xs font-semibold rounded-xl cursor-pointer disabled:opacity-50"
                                    >
                                      Batal
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    disabled={isDeletingOrder}
                                    onClick={() => setConfirmDeleteOrderId(order.id)}
                                    className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#fbefee] hover:bg-[#f6dfdd] text-[#9f2f2f] text-xs font-semibold rounded-xl transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                    <span>Hapus</span>
                                  </button>
                                )}
                              </div>
                            )}
                          </>
                        ) : (
                          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto sm:ml-auto justify-end">
                            {canDeleteOrder && (
                              confirmDeleteOrderId === order.id ? (
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    disabled={isDeletingOrder || isConfirming}
                                    onClick={() => void handleDeleteOrder(order)}
                                    className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#9f2f2f] hover:bg-[#7d2222] text-white text-xs font-semibold rounded-xl cursor-pointer disabled:opacity-50 whitespace-nowrap"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                    <span>{isDeletingOrder ? 'Menghapus...' : 'Ya, Hapus'}</span>
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isDeletingOrder}
                                    onClick={() => setConfirmDeleteOrderId(null)}
                                    className="min-h-[40px] px-3 py-2 bg-[#f3f1ed] hover:bg-[#e8e4dc] text-[#3f3a36] text-xs font-semibold rounded-xl cursor-pointer disabled:opacity-50"
                                  >
                                    Batal
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  disabled={isDeletingOrder || isConfirming}
                                  onClick={() => setConfirmDeleteOrderId(order.id)}
                                  className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#fbefee] hover:bg-[#f6dfdd] text-[#9f2f2f] text-xs font-semibold rounded-xl transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  <span>Hapus</span>
                                </button>
                              )
                            )}

                            {nextAction && (() => {
                              const needsTracking = nextAction.nextStatus === 'Dikirim';
                              const currentTrackingLen = sanitizeText(
                                trackingDrafts[order.id] ?? order.trackingNumber ?? '',
                                LIMITS.MAX_TRACKING_NUMBER_LENGTH,
                              ).length;
                              const missingTracking = needsTracking && currentTrackingLen < 4;

                              return (
                                <button
                                  type="button"
                                  disabled={isConfirming || isDeletingOrder || missingTracking}
                                  onClick={() => void handleAdvanceOrderWorkflow(order)}
                                  className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 bg-[#181514] hover:bg-[#5c2b35] text-white text-xs font-semibold rounded-xl transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap"
                                >
                                  <span>
                                    {isConfirming
                                      ? 'Mengonfirmasi...'
                                      : missingTracking
                                        ? 'Isi Resi Dulu'
                                        : nextAction.buttonLabel}
                                  </span>
                                  <ArrowRight className="w-3.5 h-3.5" />
                                </button>
                              );
                            })()}
                          </div>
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
    </section>
  );
}

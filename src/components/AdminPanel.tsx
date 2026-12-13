import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  Clock3,
  Edit3,
  Image as ImageIcon,
  Lock,
  MessageSquare,
  PackageCheck,
  Plus,
  RefreshCw,
  RotateCcw,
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
  collectionGroup,
  deleteDoc,
  doc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  writeBatch,
  type DocumentReference,
} from 'firebase/firestore';
import { useAuth } from '../context/AuthContext';
import { STARTER_HERO_SLIDES, STARTER_PRODUCTS } from '../data/starterProducts';
import { db } from '../firebase';
import {
  DANA_PAYMENT_METHOD,
  formatPaymentStatusLabel,
  formatRupiah,
  formatUnpaidCountdown,
  getProductAudience,
  getProductDiscountInfo,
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
import { verifyMidtransStatus } from '../utils/midtrans';
import { AdminHeroManager } from './AdminHeroManager';
import {
  AdminSalesDashboard,
  type AdminOrderQuickFilter,
} from './AdminSalesDashboard';
import { FragranceArtwork } from './FragranceArtwork';

export type AdminWorkspaceTab = 'catalog' | 'beranda' | 'dashboard' | 'reviews' | 'orders';

type PaymentFilter = 'all' | 'midtrans' | 'dana';

export interface AdminResetLocalOptions {
  resetCatalogAndHero: boolean;
  resetRatings: boolean;
}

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
  onResetLocalStoreData?: (options: AdminResetLocalOptions) => void;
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
  onResetLocalStoreData,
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
  const [orderSearch, setOrderSearch] = useState('');
  const [paymentFilter, setPaymentFilter] = useState<PaymentFilter>('all');

  const [resetOrdersChecked, setResetOrdersChecked] = useState(true);
  const [resetReviewsChecked, setResetReviewsChecked] = useState(false);
  const [resetCatalogChecked, setResetCatalogChecked] = useState(false);
  const [confirmingReset, setConfirmingReset] = useState(false);
  const [resettingData, setResettingData] = useState(false);
  const deletingExpiredIdsRef = useRef<Set<string>>(new Set());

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

  const filteredCatalog = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    if (!q) return products;
    return products.filter((p) =>
      `${p.name} ${p.category} ${p.tag}`.toLowerCase().includes(q),
    );
  }, [products, catalogSearch]);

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
    const q = orderSearch.trim().toLowerCase();
    return visibleAdminOrders.filter((order) => {
      if (orderFilter === 'awaiting_action') {
        if (order.status !== 'Menunggu pembayaran' && order.status !== 'Menunggu konfirmasi') {
          return false;
        }
      } else if (orderFilter !== 'all') {
        if (order.status !== orderFilter) return false;
      }

      if (paymentFilter === 'midtrans' && order.payment !== MIDTRANS_PAYMENT_METHOD) {
        return false;
      }
      if (paymentFilter === 'dana' && order.payment !== DANA_PAYMENT_METHOD) {
        return false;
      }

      if (!q) return true;
      const itemsText = (order.items ?? []).map((i) => i.name).join(' ');
      return `${order.id} ${order.customerName} ${order.customerEmail} ${order.phone} ${order.address} ${itemsText}`
        .toLowerCase()
        .includes(q);
    });
  }, [visibleAdminOrders, orderFilter, orderSearch, paymentFilter]);

  if (!isAdmin) return null;

  const handleOpenOrdersWithFilter = (filter: AdminOrderQuickFilter) => {
    setOrderFilter(filter);
    onChangeTab('orders');
  };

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
      await updateDoc(doc(db, 'orders', order.id), payload);
      onShowToast(`Pesanan #${order.id.slice(0, 8).toUpperCase()} dikonfirmasi ke "${action.nextStatus}".`);
    } catch (error) {
      console.error('Gagal mengonfirmasi status pesanan:', error);
      onShowToast('Konfirmasi gagal: periksa status pesanan terbaru.');
    } finally {
      setConfirmingOrderId(null);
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
      const verified = await verifyMidtransStatus(idToken, order.id, order.midtransOrderId);
      const nextStatus: OrderStatus =
        verified.paymentStatus === 'paid'
          ? 'Diproses'
          : verified.paymentStatus === 'expired' ||
              verified.paymentStatus === 'cancelled' ||
              verified.paymentStatus === 'failed'
            ? 'Dibatalkan'
            : order.status;

      await updateDoc(doc(db, 'orders', order.id), {
        status: nextStatus,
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

      if (nextStatus === 'Dibatalkan') {
        restoreOrderStock(order);
      }

      onShowToast(
        `Midtrans disinkronkan: ${formatPaymentStatusLabel(verified.paymentStatus)}.`,
      );
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Gagal menyinkronkan Midtrans.';
      onShowToast(msg);
    } finally {
      setSyncingOrderId(null);
    }
  };

  const deleteRefsInChunks = async (refs: DocumentReference[]) => {
    const chunkSize = 350;
    for (let i = 0; i < refs.length; i += chunkSize) {
      const batch = writeBatch(db);
      refs.slice(i, i + chunkSize).forEach((ref) => batch.delete(ref));
      await batch.commit();
    }
  };

  const handleExecuteDataReset = async () => {
    if (
      resettingData ||
      (!resetOrdersChecked && !resetReviewsChecked && !resetCatalogChecked)
    ) {
      return;
    }

    setResettingData(true);
    try {
      const resetParts: string[] = [];

      if (resetOrdersChecked) {
        for (let pass = 0; pass < 5; pass += 1) {
          const ordersSnap = await getDocs(query(collection(db, 'orders'), limit(350)));
          if (ordersSnap.empty) break;
          await deleteRefsInChunks(ordersSnap.docs.map((d) => d.ref));
          if (ordersSnap.size < 350) break;
        }
        setOrderFilter('all');
        setOrderSearch('');
        setPaymentFilter('all');
        resetParts.push('pesanan & penjualan');
      }

      if (resetReviewsChecked) {
        try {
          for (let pass = 0; pass < 5; pass += 1) {
            const revSnap = await getDocs(query(collectionGroup(db, 'reviews'), limit(350)));
            if (revSnap.empty) break;
            await deleteRefsInChunks(revSnap.docs.map((d) => d.ref));
            if (revSnap.size < 350) break;
          }
        } catch {
          const fallbackRefs = allReviews.map((rev) =>
            doc(db, 'products', rev.productId, 'reviews', rev.id),
          );
          if (fallbackRefs.length > 0) {
            await deleteRefsInChunks(fallbackRefs);
          }
        }
        resetParts.push('ulasan pelanggan');
      }

      if (resetCatalogChecked) {
        const productsSnap = await getDocs(query(collection(db, 'products'), limit(200)));
        const existingProductDocIds = new Set(productsSnap.docs.map((d) => d.id));
        const starterProductIds = new Set(STARTER_PRODUCTS.map((p) => p.id));

        const prodBatch = writeBatch(db);
        productsSnap.docs.forEach((d) => {
          if (!starterProductIds.has(d.id)) {
            prodBatch.delete(d.ref);
          }
        });

        STARTER_PRODUCTS.forEach((item) => {
          const ref = doc(db, 'products', item.id);
          const payload = {
            name: sanitizeText(item.name, LIMITS.MAX_NAME_LENGTH),
            category: sanitizeText(item.category, LIMITS.MAX_CATEGORY_LENGTH),
            price: Number(item.price),
            originalPrice: Number(item.originalPrice ?? 0),
            ...(item.sizePrices ? { sizePrices: item.sizePrices } : {}),
            sold: resetOrdersChecked ? 0 : Math.floor(item.sold),
            rating: resetReviewsChecked ? 5 : Number(item.rating),
            reviews: resetReviewsChecked ? 0 : Math.floor(item.reviews),
            desc: sanitizeText(item.desc, LIMITS.MAX_DESC_LENGTH),
            image: sanitizeText(item.image, LIMITS.MAX_IMAGE_LENGTH),
            tag: sanitizeText(item.tag, LIMITS.MAX_TAG_LENGTH),
            stock: Math.max(0, Math.floor(item.stock ?? 15)),
            updatedAt: serverTimestamp(),
          };
          if (existingProductDocIds.has(item.id)) {
            prodBatch.update(ref, payload);
          } else {
            prodBatch.set(ref, {
              ...payload,
              createdAt: serverTimestamp(),
            });
          }
        });
        await prodBatch.commit();

        const heroSnap = await getDocs(query(collection(db, 'heroSlides'), limit(50)));
        const existingHeroIds = new Set(heroSnap.docs.map((d) => d.id));
        const starterHeroIds = new Set(STARTER_HERO_SLIDES.map((s) => s.id));

        const heroBatch = writeBatch(db);
        heroSnap.docs.forEach((d) => {
          if (!starterHeroIds.has(d.id)) {
            heroBatch.delete(d.ref);
          }
        });

        STARTER_HERO_SLIDES.forEach((slide) => {
          const ref = doc(db, 'heroSlides', slide.id);
          const payload = {
            title: sanitizeText(slide.title, LIMITS.MAX_HERO_TITLE_LENGTH),
            subtitle: sanitizeText(slide.subtitle, LIMITS.MAX_HERO_SUBTITLE_LENGTH),
            image: sanitizeText(slide.image, LIMITS.MAX_IMAGE_LENGTH),
            order: Math.max(0, Math.floor(slide.order)),
            active: Boolean(slide.active),
            updatedAt: serverTimestamp(),
          };
          if (existingHeroIds.has(slide.id)) {
            heroBatch.update(ref, payload);
          } else {
            heroBatch.set(ref, {
              ...payload,
              createdAt: serverTimestamp(),
            });
          }
        });
        await heroBatch.commit();

        resetParts.push('katalog, stok & banner beranda');
      } else if ((resetOrdersChecked || resetReviewsChecked) && firestoreProductIds.size > 0) {
        const ids = Array.from(firestoreProductIds);
        for (let i = 0; i < ids.length; i += 350) {
          const batch = writeBatch(db);
          ids.slice(i, i + 350).forEach((pid) => {
            const patch: Record<string, unknown> = {
              updatedAt: serverTimestamp(),
            };
            if (resetOrdersChecked) {
              patch.sold = 0;
            }
            if (resetReviewsChecked) {
              patch.rating = 5;
              patch.reviews = 0;
            }
            batch.update(doc(db, 'products', pid), patch);
          });
          await batch.commit();
        }
      }

      onResetLocalStoreData?.({
        resetCatalogAndHero: resetCatalogChecked,
        resetRatings: resetReviewsChecked || resetCatalogChecked,
      });

      setConfirmingReset(false);
      onShowToast(`Reset data selesai: ${resetParts.join(', ')}.`);
    } catch (error) {
      console.error('Gagal mereset data admin:', error);
      onShowToast('Gagal mereset data. Periksa koneksi dan hak akses admin lalu coba lagi.');
    } finally {
      setResettingData(false);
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
            onClick={() => onChangeTab('dashboard')}
            className={`min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              activeTab === 'dashboard'
                ? 'bg-white text-[#181514] shadow-xs'
                : 'text-[#5b554f] hover:text-[#181514]'
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5 text-[#5c2b35]" />
            <span>Dasbor</span>
          </button>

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

      {activeTab === 'dashboard' && (
        <div className="space-y-5">
          <AdminSalesDashboard
            products={products}
            orders={visibleAdminOrders}
            ordersLoaded={ordersLoaded}
            stockMap={stockMap}
            photoMap={photoMap}
            reviewsByProduct={reviewsByProduct}
            onEditProduct={onOpenEditProduct}
            onOpenOrdersFilter={handleOpenOrdersWithFilter}
          />

          <section className="bg-white border border-[#e4e0d8] rounded-2xl p-5 sm:p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#efece5]">
              <div>
                <p className="text-[11px] uppercase tracking-[0.16em] text-[#9f2f2f] font-semibold">
                  Pemeliharaan Data Admin
                </p>
                <h3 className="font-serif text-xl sm:text-2xl font-semibold text-[#181514]">
                  Reset Data Dashboard & Toko
                </h3>
                <p className="text-xs text-[#6b655f] mt-0.5">
                  Pilih kelompok data yang ingin dikembalikan ke kondisi awal atau dibersihkan.
                </p>
              </div>
              <RotateCcw className="w-5 h-5 text-[#9f2f2f] shrink-0 hidden sm:block" />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <label
                className={`border rounded-xl p-4 space-y-1.5 cursor-pointer transition-colors ${
                  resetOrdersChecked
                    ? 'bg-[#fbf7f6] border-[#d6b3b0]'
                    : 'bg-[#fafaf8] border-[#e4e0d8] hover:border-[#cfc7bb]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#181514]">
                    Pesanan & Penjualan
                  </span>
                  <input
                    type="checkbox"
                    checked={resetOrdersChecked}
                    disabled={resettingData}
                    onChange={(e) => {
                      setResetOrdersChecked(e.target.checked);
                      setConfirmingReset(false);
                    }}
                    className="w-4 h-4 accent-[#5c2b35]"
                  />
                </div>
                <p className="text-[11px] text-[#6b655f] leading-relaxed">
                  Hapus seluruh riwayat pesanan ({visibleAdminOrders.length}) dan reset angka terjual ke 0.
                </p>
              </label>

              <label
                className={`border rounded-xl p-4 space-y-1.5 cursor-pointer transition-colors ${
                  resetReviewsChecked
                    ? 'bg-[#fbf7f6] border-[#d6b3b0]'
                    : 'bg-[#fafaf8] border-[#e4e0d8] hover:border-[#cfc7bb]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#181514]">
                    Ulasan Pelanggan
                  </span>
                  <input
                    type="checkbox"
                    checked={resetReviewsChecked}
                    disabled={resettingData}
                    onChange={(e) => {
                      setResetReviewsChecked(e.target.checked);
                      setConfirmingReset(false);
                    }}
                    className="w-4 h-4 accent-[#5c2b35]"
                  />
                </div>
                <p className="text-[11px] text-[#6b655f] leading-relaxed">
                  Hapus seluruh ulasan masuk ({allReviews.length}) dan reset rating kustom produk.
                </p>
              </label>

              <label
                className={`border rounded-xl p-4 space-y-1.5 cursor-pointer transition-colors ${
                  resetCatalogChecked
                    ? 'bg-[#fbf7f6] border-[#d6b3b0]'
                    : 'bg-[#fafaf8] border-[#e4e0d8] hover:border-[#cfc7bb]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#181514]">
                    Katalog, Stok & Beranda
                  </span>
                  <input
                    type="checkbox"
                    checked={resetCatalogChecked}
                    disabled={resettingData}
                    onChange={(e) => {
                      setResetCatalogChecked(e.target.checked);
                      setConfirmingReset(false);
                    }}
                    className="w-4 h-4 accent-[#5c2b35]"
                  />
                </div>
                <p className="text-[11px] text-[#6b655f] leading-relaxed">
                  Kembalikan 8 parfum awal, stok awal, serta foto & slide banner default.
                </p>
              </label>
            </div>

            {confirmingReset ? (
              <div className="bg-[#fdeceb] border border-[#f2c6c2] rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-2.5 text-xs text-[#8d2f2f]">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <p className="leading-relaxed">
                    Data terpilih akan dihapus dan dikembalikan secara permanen di Firestore serta browser. Yakin lanjutkan?
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0 self-end sm:self-auto">
                  <button
                    type="button"
                    disabled={resettingData}
                    onClick={() => setConfirmingReset(false)}
                    className="min-h-[40px] px-3.5 py-2 bg-white border border-[#e4e0d8] text-xs font-semibold text-[#3f3a36] rounded-xl cursor-pointer disabled:opacity-50"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    disabled={resettingData}
                    onClick={() => void handleExecuteDataReset()}
                    className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 bg-[#9f2f2f] hover:bg-[#7d2222] text-white text-xs font-semibold rounded-xl cursor-pointer disabled:opacity-50 whitespace-nowrap"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>{resettingData ? 'Mereset Data...' : 'Ya, Reset Permanen'}</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-[#6b655f]">
                  {!resetOrdersChecked && !resetReviewsChecked && !resetCatalogChecked
                    ? 'Pilih minimal satu kategori data di atas untuk mengaktifkan tombol reset.'
                    : 'Anda akan diminta konfirmasi satu langkah lagi sebelum data dihapus.'}
                </p>
                <button
                  type="button"
                  disabled={
                    resettingData ||
                    (!resetOrdersChecked && !resetReviewsChecked && !resetCatalogChecked)
                  }
                  onClick={() => setConfirmingReset(true)}
                  className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2 bg-[#fbefee] hover:bg-[#f6dfdd] border border-[#e7c4c1] text-[#9f2f2f] text-xs font-semibold rounded-xl transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset Data Terpilih</span>
                </button>
              </div>
            )}
          </section>
        </div>
      )}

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
                  Isi database dengan 8 koleksi parfum awal High Parfums atau tambahkan produk baru langsung.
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
                          {discount.hasDiscount && discount.originalPrice !== null && (
                            <span className="font-bold text-[#9f2f2f]">
                              (10ml -{discount.discountPercent}%)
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
          <div className="bg-white border border-[#e4e0d8] rounded-2xl p-4 sm:p-5 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div>
                <h2 className="font-serif text-2xl font-semibold text-[#181514]">
                  Manajemen Pesanan & Konfirmasi Alur
                </h2>
                <p className="text-xs text-[#6b655f]">
                  Konfirmasi setiap tahap pesanan satu kali secara berurutan hingga selesai.
                </p>
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                <div className="relative">
                  <Search className="w-4 h-4 text-[#787169] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={orderSearch}
                    onChange={(e) => setOrderSearch(e.target.value)}
                    placeholder="Cari ID, nama, WA, produk..."
                    className="w-full sm:w-60 min-h-[40px] pl-9 pr-3 py-2 text-base sm:text-xs bg-[#fafaf8] border border-[#e4e0d8] rounded-xl focus:outline-none focus:border-[#5c2b35]"
                  />
                </div>

                <select
                  value={paymentFilter}
                  onChange={(e) => setPaymentFilter(e.target.value as PaymentFilter)}
                  aria-label="Filter metode pembayaran"
                  className="min-h-[40px] px-3 py-2 text-base sm:text-xs bg-[#fafaf8] border border-[#e4e0d8] rounded-xl text-[#181514] focus:outline-none focus:border-[#5c2b35]"
                >
                  <option value="all">Semua Pembayaran</option>
                  <option value="midtrans">Midtrans Online</option>
                  <option value="dana">DANA / WhatsApp</option>
                </select>
              </div>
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
                  <div className="h-3 w-full bg-[#f3f1ed] rounded" />
                  <div className="h-9 w-40 bg-[#ece8e1] rounded-xl" />
                </div>
              ))}
            </div>
          ) : filteredAdminOrders.length === 0 ? (
            <div className="bg-white border border-[#e4e0d8] rounded-2xl p-10 text-center space-y-3">
              <p className="font-serif text-xl text-[#181514]">
                {adminOrders.length === 0
                  ? 'Belum ada pesanan masuk'
                  : 'Tidak ada pesanan sesuai filter'}
              </p>
              <p className="text-xs text-[#6b655f]">
                {adminOrders.length === 0
                  ? 'Pesanan pelanggan akan tampil otomatis secara realtime.'
                  : 'Ubah filter status, metode pembayaran, atau kata kunci pencarian.'}
              </p>
              {adminOrders.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setOrderFilter('all');
                    setOrderSearch('');
                    setPaymentFilter('all');
                  }}
                  className="min-h-[40px] px-4 py-2 bg-[#181514] text-white text-xs font-semibold rounded-xl cursor-pointer"
                >
                  Reset Filter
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
                    className="bg-white border border-[#e4e0d8] rounded-2xl overflow-hidden transition-colors"
                  >
                    <div className="px-4 sm:px-6 py-3.5 bg-[#fafaf8] border-b border-[#efece5] flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
                        <span className="font-mono font-semibold text-[#181514]">
                          #{order.id.slice(0, 12).toUpperCase()}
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
                        <div className="lg:col-span-7 space-y-1.5">
                          <p className="text-sm font-semibold text-[#181514]">
                            {order.customerName}{' '}
                            <span className="font-normal text-xs text-[#6b655f]">
                              · {order.customerEmail}
                            </span>
                          </p>
                          <p className="text-xs text-[#6b655f]">
                            WA: <span className="text-[#181514] font-medium">{order.phone}</span>
                            {' · '}
                            Kurir: <span className="text-[#181514] font-medium">{order.courier}</span>
                          </p>
                          <p className="text-xs text-[#6b655f] leading-relaxed">
                            {order.address}
                          </p>
                          {(order.midtransPaymentType || order.midtransTransactionId) && (
                            <p className="text-[11px] font-mono text-[#5c2b35]">
                              {order.midtransPaymentType ? order.midtransPaymentType.toUpperCase() : ''}
                              {order.midtransPaymentType && order.midtransTransactionId ? ' · ' : ''}
                              {order.midtransTransactionId ? `Tx ${order.midtransTransactionId}` : ''}
                            </p>
                          )}
                        </div>

                        <div className="lg:col-span-5 space-y-1.5 lg:text-right">
                          <div className="space-y-1 text-xs text-[#3f3a36]">
                            {(order.items ?? []).map((item, idx) => (
                              <div
                                key={`${item.productId}-${idx}`}
                                className="flex items-center justify-between lg:justify-end gap-3 tabular-nums"
                              >
                                <span className="truncate">
                                  {item.name}
                                  {item.size ? ` (${item.size})` : ''} × {item.quantity}
                                </span>
                                <span className="font-semibold text-[#181514] shrink-0">
                                  {formatRupiah(item.price * item.quantity)}
                                </span>
                              </div>
                            ))}
                          </div>
                          <div className="pt-2 border-t border-[#efece5] flex items-center justify-between lg:justify-end gap-3 tabular-nums">
                            <span className="text-xs text-[#6b655f]">Total</span>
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

                            {nextAction && (
                              <button
                                type="button"
                                disabled={isConfirming || isDeletingOrder}
                                onClick={() => void handleAdvanceOrderWorkflow(order)}
                                className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 bg-[#181514] hover:bg-[#5c2b35] text-white text-xs font-semibold rounded-xl transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                              >
                                <span>
                                  {isConfirming ? 'Mengonfirmasi...' : nextAction.buttonLabel}
                                </span>
                                <ArrowRight className="w-3.5 h-3.5" />
                              </button>
                            )}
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

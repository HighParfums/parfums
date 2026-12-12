import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BarChart3,
  Check,
  Edit3,
  Image as ImageIcon,
  MessageSquare,
  PackageCheck,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Star,
  Store,
  Trash2,
  X,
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
  getProductAudience,
  getProductDiscountInfo,
  getProductRatingSummary,
  getProductStock,
  LIMITS,
  MIDTRANS_PAYMENT_METHOD,
  ORDER_STATUSES,
  sanitizeText,
  type HeroSlide,
  type Order,
  type OrderStatus,
  type Product,
  type ProductReview,
} from '../types';
import { verifyMidtransStatus } from '../utils/midtrans';
import { AdminHeroManager } from './AdminHeroManager';
import { AdminSalesDashboard } from './AdminSalesDashboard';
import { FragranceArtwork } from './FragranceArtwork';

export type AdminWorkspaceTab = 'catalog' | 'beranda' | 'dashboard' | 'reviews' | 'orders';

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
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmDeleteReviewKey, setConfirmDeleteReviewKey] = useState<string | null>(null);
  const [catalogSearch, setCatalogSearch] = useState('');
  const [reviewProductFilter, setReviewProductFilter] = useState<string>('all');
  const [adminOrders, setAdminOrders] = useState<Order[]>([]);
  const [ordersLoaded, setOrdersLoaded] = useState(false);
  const [cancelAdminNotes, setCancelAdminNotes] = useState<Record<string, string>>({});
  const [resolvingCancelId, setResolvingCancelId] = useState<string | null>(null);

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

  const pendingCancelOrders = useMemo(
    () => adminOrders.filter((o) => o.cancelStatus === 'requested'),
    [adminOrders],
  );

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

  const handleUpdateOrderStatus = async (orderId: string, newStatus: OrderStatus) => {
    try {
      await updateDoc(doc(db, 'orders', orderId), {
        status: newStatus,
        updatedAt: serverTimestamp(),
      });
      onShowToast(`Status pesanan diperbarui ke "${newStatus}".`);
    } catch (error) {
      console.error('Gagal memperbarui status pesanan:', error);
      onShowToast('Gagal memperbarui status pesanan.');
    }
  };

  const handleSyncMidtransOrder = async (order: Order) => {
    if (!user) return;
    setSyncingOrderId(order.id);
    try {
      const idToken = await user.getIdToken();
      const verified = await verifyMidtransStatus(idToken, order.id, order.midtransOrderId);
      const nextStatus: OrderStatus =
        verified.paymentStatus === 'paid' &&
        (order.status === 'Menunggu pembayaran' || order.status === 'Menunggu konfirmasi')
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

  const handleResolveCancelRequest = async (
    order: Order,
    decision: 'approved' | 'rejected',
  ) => {
    setResolvingCancelId(order.id);
    const rawNote = cancelAdminNotes[order.id] ?? '';
    const cleanNote = sanitizeText(
      rawNote ||
        (decision === 'approved'
          ? order.paymentStatus === 'paid' || order.status === 'Diproses'
            ? 'Pembatalan dikonfirmasi admin. Pengembalian dana diproses.'
            : 'Pembatalan dikonfirmasi admin.'
          : 'Pengajuan pembatalan ditolak oleh admin.'),
      LIMITS.MAX_CANCEL_NOTE_LENGTH,
    );

    try {
      if (decision === 'approved') {
        const wasPaid = order.paymentStatus === 'paid' || order.status === 'Diproses';
        await updateDoc(doc(db, 'orders', order.id), {
          status: 'Dibatalkan',
          paymentStatus: wasPaid ? 'refunded' : 'cancelled',
          cancelStatus: 'approved',
          cancelAdminNote: cleanNote,
          cancelResolvedAt: new Date().toISOString(),
          updatedAt: serverTimestamp(),
        });
        onShowToast('Pembatalan pesanan dikonfirmasi oleh Admin.');
      } else {
        await updateDoc(doc(db, 'orders', order.id), {
          cancelStatus: 'rejected',
          cancelAdminNote: cleanNote,
          cancelResolvedAt: new Date().toISOString(),
          updatedAt: serverTimestamp(),
        });
        onShowToast('Pengajuan pembatalan ditolak.');
      }
      setCancelAdminNotes((prev) => {
        const copy = { ...prev };
        delete copy[order.id];
        return copy;
      });
    } catch (error) {
      console.error('Gagal memproses konfirmasi pembatalan:', error);
      onShowToast('Gagal memproses konfirmasi pembatalan.');
    } finally {
      setResolvingCancelId(null);
    }
  };

  return (
    <section
      id="admin"
      className="py-4 sm:py-6 space-y-6"
    >
      <div className="bg-[#f3f1ed] border border-[#e4e0d8] rounded-2xl p-4 sm:p-7 space-y-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <p className="text-[11px] uppercase tracking-[0.18em] text-[#8f6c43] font-semibold">
              Beranda / Pusat Pengelolaan Toko
            </p>
            <h1 className="font-serif text-3xl sm:text-4xl text-[#181514] mt-1">
              Pusat Pengelolaan Toko
            </h1>
            <p className="text-xs text-[#5b554f] mt-1">
              Satu menu terpadu untuk katalog produk, foto, diskon, bintang & ulasan realtime, serta dasbor penjualan nyata.
            </p>
          </div>

          {onBackToStore && (
            <button
              type="button"
              onClick={onBackToStore}
              className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2 bg-white border border-[#ded9cf] hover:border-[#181514] text-xs font-semibold text-[#181514] rounded-xl cursor-pointer transition-colors self-start lg:self-auto shrink-0"
            >
              <span>Kembali ke Toko</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#e7e3db] rounded-xl overflow-x-auto no-scrollbar max-w-full w-fit">
          <button
            type="button"
            onClick={() => onChangeTab('dashboard')}
            className={`min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              activeTab === 'dashboard'
                ? 'bg-white text-[#181514] shadow-sm'
                : 'text-[#5b554f] hover:text-[#181514]'
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5 text-[#5c2b35]" />
            <span>Dasbor Penjualan</span>
          </button>

          <button
            type="button"
            onClick={() => onChangeTab('catalog')}
            className={`min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              activeTab === 'catalog'
                ? 'bg-white text-[#181514] shadow-sm'
                : 'text-[#5b554f] hover:text-[#181514]'
            }`}
          >
            <Store className="w-3.5 h-3.5 text-[#5c2b35]" />
            <span>Edit Produk ({products.length})</span>
          </button>

          <button
            type="button"
            onClick={() => onChangeTab('beranda')}
            className={`min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              activeTab === 'beranda'
                ? 'bg-white text-[#181514] shadow-sm'
                : 'text-[#5b554f] hover:text-[#181514]'
            }`}
          >
            <ImageIcon className="w-3.5 h-3.5 text-[#5c2b35]" />
            <span>Gambar Beranda ({heroSlides.filter((s) => s.active).length})</span>
          </button>

          <button
            type="button"
            onClick={() => onChangeTab('reviews')}
            className={`min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              activeTab === 'reviews'
                ? 'bg-white text-[#181514] shadow-sm'
                : 'text-[#5b554f] hover:text-[#181514]'
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5 text-[#8f6c43]" />
            <span>Ulasan ({allReviews.length})</span>
          </button>

          <button
            type="button"
            onClick={() => onChangeTab('orders')}
            className={`min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              activeTab === 'orders'
                ? 'bg-white text-[#181514] shadow-sm'
                : 'text-[#5b554f] hover:text-[#181514]'
            }`}
          >
            <PackageCheck className="w-3.5 h-3.5 text-[#8f6c43]" />
            <span>
              Pesanan ({adminOrders.length})
              {pendingCancelOrders.length > 0
                ? ` · ${pendingCancelOrders.length} Batal`
                : ''}
            </span>
          </button>
        </div>
      </div>

      {activeTab === 'dashboard' && (
        <div className="space-y-4">
          {pendingCancelOrders.length > 0 && (
            <div className="bg-[#faf6ef] border border-[#e7dcc7] rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-[#9f2f2f] shrink-0 mt-0.5" />
                <div>
                  <p className="text-xs sm:text-sm font-semibold text-[#181514]">
                    {pendingCancelOrders.length} pengajuan pembatalan pesanan menunggu konfirmasi Anda
                  </p>
                  <p className="text-xs text-[#6b655f]">
                    Tinjau alasan pembatalan dari pelanggan dan konfirmasi atau tolak melalui menu Pesanan.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onChangeTab('orders')}
                className="min-h-[40px] px-4 py-2 bg-[#181514] hover:bg-[#5c2b35] text-white text-xs font-semibold rounded-xl transition-colors cursor-pointer shrink-0 self-start sm:self-auto whitespace-nowrap"
              >
                Tinjau Pembatalan
              </button>
            </div>
          )}

          <AdminSalesDashboard
            products={products}
            orders={adminOrders}
            ordersLoaded={ordersLoaded}
            stockMap={stockMap}
            photoMap={photoMap}
            reviewsByProduct={reviewsByProduct}
            onEditProduct={onOpenEditProduct}
          />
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
                            {formatRupiah(discount.finalPrice)}
                          </span>
                          {discount.hasDiscount && discount.originalPrice !== null && (
                            <>
                              <span className="line-through text-[#8a827a]">
                                {formatRupiah(discount.originalPrice)}
                              </span>
                              <span className="font-bold text-[#9f2f2f]">
                                -{discount.discountPercent}%
                              </span>
                            </>
                          )}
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
        <div className="space-y-5">
          {pendingCancelOrders.length > 0 && (
            <div className="bg-[#faf6ef] border border-[#e7dcc7] rounded-2xl p-4 sm:p-6 space-y-4">
              <div className="flex items-center justify-between gap-3 pb-3 border-b border-[#e7dcc7]">
                <div className="flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-[#9f2f2f]" />
                  <h3 className="font-serif text-xl font-semibold text-[#181514]">
                    Konfirmasi Pembatalan Pesanan ({pendingCancelOrders.length})
                  </h3>
                </div>
                <span className="text-xs font-semibold text-[#9f2f2f]">
                  Perlu Tindakan Admin
                </span>
              </div>

              <div className="space-y-3.5">
                {pendingCancelOrders.map((order) => {
                  const isPaid = order.paymentStatus === 'paid' || order.status === 'Diproses';
                  const isResolving = resolvingCancelId === order.id;

                  return (
                    <div
                      key={`cancel-${order.id}`}
                      className="bg-white border border-[#e4e0d8] rounded-xl p-4 space-y-3"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div className="min-w-0 space-y-0.5">
                          <p className="text-sm font-semibold text-[#181514]">
                            {order.customerName}{' '}
                            <span className="font-normal text-xs text-[#6b655f]">
                              ({order.customerEmail})
                            </span>
                          </p>
                          <p className="text-xs text-[#6b655f]">
                            ID #{order.id.slice(0, 12)} · WA {order.phone} ·{' '}
                            <strong className={isPaid ? 'text-[#35634f]' : 'text-[#8f6c43]'}>
                              {isPaid
                                ? 'Sudah Dibayar (Perlu Refund jika disetujui)'
                                : formatPaymentStatusLabel(order.paymentStatus)}
                            </strong>
                          </p>
                        </div>

                        <span className="text-sm font-bold text-[#181514] tabular-nums shrink-0">
                          {formatRupiah(order.total)}
                        </span>
                      </div>

                      <p className="text-xs text-[#5b554f]">
                        Item: {order.items.map((i) => `${i.name} ×${i.quantity}`).join(', ')}
                      </p>

                      <div className="bg-[#fdf8f3] border border-[#ebe0d1] rounded-lg p-3 text-xs space-y-1">
                        <p className="font-semibold text-[#8f6c43]">
                          Alasan Pembatalan Pelanggan:
                        </p>
                        <p className="text-[#181514] leading-relaxed">
                          "{order.cancelReason || 'Tidak ada keterangan tertulis.'}"
                        </p>
                      </div>

                      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 pt-1">
                        <input
                          type="text"
                          maxLength={LIMITS.MAX_CANCEL_NOTE_LENGTH}
                          value={cancelAdminNotes[order.id] ?? ''}
                          onChange={(e) =>
                            setCancelAdminNotes((prev) => ({
                              ...prev,
                              [order.id]: e.target.value,
                            }))
                          }
                          placeholder="Catatan admin untuk pelanggan (opsional)..."
                          className="flex-1 min-h-[40px] px-3 py-2 text-base sm:text-xs bg-[#fafaf8] border border-[#ded9cf] rounded-lg focus:outline-none focus:border-[#5c2b35]"
                        />

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={isResolving}
                            onClick={() => void handleResolveCancelRequest(order, 'rejected')}
                            className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 bg-white border border-[#ded9cf] hover:border-[#181514] text-xs font-semibold text-[#181514] rounded-lg cursor-pointer disabled:opacity-50"
                          >
                            <X className="w-3.5 h-3.5" />
                            <span>Tolak Batal</span>
                          </button>

                          <button
                            type="button"
                            disabled={isResolving}
                            onClick={() => void handleResolveCancelRequest(order, 'approved')}
                            className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-[#9f2f2f] hover:bg-[#7d2222] text-white text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-50"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>
                              {isResolving ? 'Memproses...' : 'Konfirmasi Batalkan'}
                            </span>
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="bg-white border border-[#e4e0d8] rounded-2xl p-4 sm:p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-serif text-xl font-semibold text-[#181514] flex items-center gap-2">
                <PackageCheck className="w-4 h-4 text-[#8f6c43]" />
                <span>Daftar Pesanan Pelanggan</span>
              </h3>
              <span className="text-xs text-[#787169] tabular-nums">
                {adminOrders.length} pesanan
              </span>
            </div>

            {adminOrders.length === 0 ? (
              <p className="text-xs text-[#6b655f]">Belum ada pesanan masuk.</p>
            ) : (
              <div className="divide-y divide-[#efece5]">
                {adminOrders.map((order) => (
                  <div key={order.id} className="py-4 space-y-2">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#181514]">
                          {order.customerName}{' '}
                          <span className="font-normal text-xs text-[#6b655f]">
                            ({order.customerEmail})
                          </span>
                        </p>
                        <p className="text-xs text-[#6b655f]">
                          WA: {order.phone} · {order.courier} · {order.payment}
                        </p>
                        {(order.paymentStatus || order.midtransPaymentType || order.midtransTransactionId) && (
                          <p className="text-[11px] text-[#5c2b35] font-medium mt-0.5">
                            Bayar: {formatPaymentStatusLabel(order.paymentStatus)}
                            {order.midtransPaymentType
                              ? ` · ${order.midtransPaymentType.toUpperCase()}`
                              : ''}
                            {order.midtransTransactionId
                              ? ` · Tx ${order.midtransTransactionId}`
                              : ''}
                          </p>
                        )}
                        <p className="text-xs text-[#6b655f] mt-0.5">{order.address}</p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                        <span className="text-sm font-bold text-[#181514] tabular-nums">
                          {formatRupiah(order.total)}
                        </span>
                        {order.payment === MIDTRANS_PAYMENT_METHOD && (
                          <button
                            type="button"
                            disabled={syncingOrderId === order.id}
                            onClick={() => void handleSyncMidtransOrder(order)}
                            className="min-h-[40px] inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-[#5c2b35] bg-[#f4ecee] hover:bg-[#ebd9de] rounded-lg cursor-pointer disabled:opacity-50"
                          >
                            <RefreshCw className="w-3 h-3" />
                            <span>
                              {syncingOrderId === order.id ? 'Cek...' : 'Cek Midtrans'}
                            </span>
                          </button>
                        )}
                        <select
                          value={order.status}
                          onChange={(e) =>
                            void handleUpdateOrderStatus(order.id, e.target.value as OrderStatus)
                          }
                          className="min-h-[40px] px-3 py-1.5 text-xs bg-white border border-[#ded9cf] rounded-lg font-semibold text-[#5c2b35]"
                          aria-label={`Ubah status pesanan ${order.id}`}
                        >
                          {ORDER_STATUSES.map((status) => (
                            <option key={status} value={status}>
                              {status}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                    <p className="text-xs text-[#5b554f]">
                      Item: {order.items.map((i) => `${i.name} ×${i.quantity}`).join(', ')}
                    </p>
                    {order.cancelReason && (
                      <p className="text-xs text-[#6b655f]">
                        <strong className="text-[#9f2f2f]">
                          {order.cancelStatus === 'requested'
                            ? 'Pengajuan Batal'
                            : order.cancelStatus === 'rejected'
                              ? 'Batal Ditolak'
                              : 'Alasan Batal'}
                          :
                        </strong>{' '}
                        "{order.cancelReason}"
                        {order.cancelAdminNote ? ` · Catatan: "${order.cancelAdminNote}"` : ''}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

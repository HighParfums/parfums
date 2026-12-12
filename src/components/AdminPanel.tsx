import { useEffect, useState } from 'react';
import { Edit3, PackageCheck, Plus, RefreshCw, Sparkles, Trash2 } from 'lucide-react';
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
  getProductDiscountInfo,
  getProductStock,
  LIMITS,
  MIDTRANS_PAYMENT_METHOD,
  ORDER_STATUSES,
  sanitizeText,
  type Order,
  type OrderStatus,
  type Product,
} from '../types';
import type { ProductPriceOverride } from '../features/catalog-manager';
import { verifyMidtransStatus } from '../utils/midtrans';
import { FragranceArtwork } from './FragranceArtwork';

interface AdminPanelProps {
  products: Product[];
  stockMap: Record<string, number>;
  photoMap: Record<string, string>;
  priceMap: Record<string, ProductPriceOverride>;
  onUpdateStock: (productId: string, stock: number) => void;
  onOpenAddProduct: () => void;
  onOpenEditProduct: (product: Product) => void;
  onShowToast: (message: string) => void;
}

export function AdminPanel({
  products,
  stockMap,
  photoMap,
  priceMap,
  onUpdateStock,
  onOpenAddProduct,
  onOpenEditProduct,
  onShowToast,
}: AdminPanelProps) {
  const { user, isAdmin } = useAuth();
  const [activeTab, setActiveTab] = useState<'catalog' | 'orders'>('catalog');
  const [seeding, setSeeding] = useState(false);
  const [syncingOrderId, setSyncingOrderId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [adminOrders, setAdminOrders] = useState<Order[]>([]);

  useEffect(() => {
    if (!isAdmin || activeTab !== 'orders') return;

    const q = query(collection(db, 'orders'), limit(50));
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
      },
      (error) => {
        console.warn('Gagal memuat pesanan admin:', error);
      },
    );

    return unsubscribe;
  }, [isAdmin, activeTab]);

  if (!isAdmin) return null;

  const handleDeleteProduct = async (productId: string) => {
    try {
      await deleteDoc(doc(db, 'products', productId));
      setConfirmDeleteId(null);
      onShowToast('Produk dihapus dari katalog.');
    } catch (error) {
      console.error('Gagal menghapus produk:', error);
      onShowToast('Gagal menghapus produk.');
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

  return (
    <section
      id="admin"
      className="mt-14 bg-[#f3f1ed] border border-[#e4e0d8] rounded-2xl p-4 sm:p-8 space-y-6"
    >
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-[11px] uppercase tracking-[0.16em] text-[#8f6c43] font-semibold">
            Store Management
          </p>
          <h2 className="font-serif text-2xl sm:text-3xl text-[#181514] mt-1">
            Panel Admin Toko
          </h2>
          <p className="text-xs text-[#5b554f] mt-1">
            Kelola katalog parfum, foto produk, stok, dan pesanan pelanggan secara langsung.
          </p>
        </div>

        <div className="inline-flex p-1 bg-[#e6e2da] rounded-xl self-start">
          <button
            type="button"
            onClick={() => setActiveTab('catalog')}
            className={`min-h-[40px] px-4 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === 'catalog'
                ? 'bg-white text-[#181514] shadow-sm'
                : 'text-[#5b554f] hover:text-[#181514]'
            }`}
          >
            Katalog ({products.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('orders')}
            className={`min-h-[40px] px-4 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === 'orders'
                ? 'bg-white text-[#181514] shadow-sm'
                : 'text-[#5b554f] hover:text-[#181514]'
            }`}
          >
            Pesanan Masuk
          </button>
        </div>
      </div>

      {activeTab === 'catalog' ? (
        <div className="bg-white border border-[#e4e0d8] rounded-xl p-4 sm:p-6 space-y-5">
          {products.length === 0 && (
            <div className="bg-[#f7f5f0] border border-[#e4e0d8] rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-[#181514]">
                  Katalog Firestore masih kosong
                </p>
                <p className="text-xs text-[#5b554f]">
                  Isi database dengan 8 koleksi parfum awal High Parfums atau tambahkan secara manual.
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

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#efece5]">
            <div>
              <h3 className="font-serif text-xl font-semibold text-[#181514]">
                Daftar Produk Firestore
              </h3>
              <p className="text-xs text-[#6b655f]">
                Klik Tambah atau Edit untuk mengunggah foto dan memperbarui rincian produk.
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenAddProduct}
              className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-[#181514] hover:bg-[#5c2b35] text-white text-xs font-semibold rounded-xl transition-colors cursor-pointer shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>Tambah Produk & Foto</span>
            </button>
          </div>

          <div className="divide-y divide-[#efece5]">
            {products.map((p) => {
              const currentStock = getProductStock(p, stockMap);
              const mergedProduct: Product = {
                ...p,
                price: priceMap[p.id]?.price ?? p.price,
                originalPrice: priceMap[p.id]?.originalPrice ?? p.originalPrice,
              };
              const discount = getProductDiscountInfo(mergedProduct);
              const activeImage = photoMap[p.id] ?? p.image;
              return (
                <div
                  key={p.id}
                  className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-12 h-12 rounded-lg overflow-hidden bg-[#f1eee8] border border-[#e4e0d8] shrink-0">
                      <FragranceArtwork name={p.name} category={p.category} image={activeImage} />
                    </div>
                    <div className="min-w-0">
                      <p className="font-semibold text-sm text-[#181514] truncate">{p.name}</p>
                      <p className="text-xs text-[#6b655f] tabular-nums flex flex-wrap items-center gap-x-1.5">
                        <span className="font-semibold text-[#181514]">
                          {formatRupiah(discount.finalPrice)}
                        </span>
                        {discount.hasDiscount && discount.originalPrice !== null && (
                          <>
                            <span className="line-through text-[#9a9289]">
                              {formatRupiah(discount.originalPrice)}
                            </span>
                            <span className="font-semibold text-[#9f2f2f]">
                              -{discount.discountPercent}%
                            </span>
                          </>
                        )}
                        <span>·</span>
                        <span className={currentStock <= 0 ? 'text-[#9f2f2f] font-semibold' : ''}>
                          {currentStock <= 0 ? 'Stok 0 (Habis)' : `Stok ${currentStock}`}
                        </span>
                        <span>· Terjual {p.sold}</span>
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onOpenEditProduct(p)}
                      className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#5c2b35] bg-[#f4ecee] hover:bg-[#ebd9de] rounded-lg cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>Edit Produk</span>
                    </button>

                    {confirmDeleteId === p.id ? (
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleDeleteProduct(p.id)}
                          className="min-h-[40px] px-3 py-2 text-xs font-semibold text-white bg-[#a33] rounded-lg cursor-pointer"
                        >
                          Konfirmasi
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="min-h-[40px] px-2.5 py-2 text-xs text-[#5b554f] bg-[#fafaf8] border border-[#e4e0d8] rounded-lg cursor-pointer"
                        >
                          Batal
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(p.id)}
                        className="min-h-[40px] inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold text-[#9f2f2f] bg-[#fbefee] hover:bg-[#f6dfdd] rounded-lg cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Hapus</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="bg-white border border-[#e4e0d8] rounded-xl p-4 sm:p-6 space-y-4">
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
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

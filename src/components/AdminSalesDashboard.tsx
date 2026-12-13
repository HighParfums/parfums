import { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  Edit3,
  Package,
  ShoppingBag,
  Star,
  TrendingUp,
} from 'lucide-react';
import {
  formatRupiah,
  getProductDiscountInfo,
  getProductRatingSummary,
  getProductStock,
  MIDTRANS_PAYMENT_METHOD,
  type Order,
  type Product,
  type ProductReview,
} from '../types';
import { FragranceArtwork } from './FragranceArtwork';

type SalesTimeframe = 'all' | '30d' | '7d' | 'today';

export type AdminOrderQuickFilter =
  | 'all'
  | 'cancel_requests'
  | 'awaiting_action'
  | 'Diproses'
  | 'Dikirim'
  | 'Selesai'
  | 'Dibatalkan';

interface AdminSalesDashboardProps {
  products: Product[];
  orders: Order[];
  ordersLoaded: boolean;
  stockMap: Record<string, number>;
  photoMap: Record<string, string>;
  reviewsByProduct: Record<string, ProductReview[]>;
  onEditProduct: (product: Product) => void;
  onOpenOrdersFilter?: (filter: AdminOrderQuickFilter) => void;
}

function getOrderTimestampSeconds(order: Order): number | null {
  const ts = order.createdAt as { seconds?: number; toMillis?: () => number } | undefined;
  if (!ts) return null;
  if (typeof ts.seconds === 'number') return ts.seconds;
  if (typeof ts.toMillis === 'function') return Math.floor(ts.toMillis() / 1000);
  return null;
}

export function AdminSalesDashboard({
  products,
  orders,
  ordersLoaded,
  stockMap,
  photoMap,
  reviewsByProduct,
  onEditProduct,
  onOpenOrdersFilter,
}: AdminSalesDashboardProps) {
  const [timeframe, setTimeframe] = useState<SalesTimeframe>('all');
  const [sortBy, setSortBy] = useState<'revenue' | 'units' | 'rating'>('revenue');

  const filteredOrders = useMemo(() => {
    if (timeframe === 'all') return orders;
    const now = new Date();
    let cutoffSeconds = 0;
    if (timeframe === 'today') {
      const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      cutoffSeconds = Math.floor(startOfDay.getTime() / 1000);
    } else if (timeframe === '7d') {
      cutoffSeconds = Math.floor(Date.now() / 1000) - 7 * 86400;
    } else if (timeframe === '30d') {
      cutoffSeconds = Math.floor(Date.now() / 1000) - 30 * 86400;
    }

    return orders.filter((order) => {
      const sec = getOrderTimestampSeconds(order);
      if (sec === null) return true;
      return sec >= cutoffSeconds;
    });
  }, [orders, timeframe]);

  const summary = useMemo(() => {
    const validOrders = filteredOrders.filter((o) => o.status !== 'Dibatalkan');
    const cancelledCount = filteredOrders.length - validOrders.length;
    const completedOrders = validOrders.filter((o) => o.status === 'Selesai');
    const paidOrActiveRevenue = validOrders
      .filter(
        (o) =>
          o.paymentStatus === 'paid' ||
          o.status === 'Diproses' ||
          o.status === 'Dikirim' ||
          o.status === 'Selesai',
      )
      .reduce((sum, o) => sum + Number(o.total || 0), 0);

    const grossRevenue = validOrders.reduce((sum, o) => sum + Number(o.total || 0), 0);
    const totalUnitsOrdered = validOrders.reduce(
      (sum, o) =>
        sum +
        (Array.isArray(o.items)
          ? o.items.reduce((itemSum, item) => itemSum + Math.max(0, Number(item.quantity || 0)), 0)
          : 0),
      0,
    );
    const avgOrderValue = validOrders.length > 0 ? Math.round(grossRevenue / validOrders.length) : 0;

    let ratingWeightSum = 0;
    let totalReviewsCount = 0;
    let totalWeight = 0;

    products.forEach((p) => {
      const live = reviewsByProduct[p.id] ?? [];
      const rSummary = getProductRatingSummary(p, live);
      const weight = Math.max(1, rSummary.totalReviews);
      ratingWeightSum += rSummary.rating * weight;
      totalReviewsCount += rSummary.totalReviews;
      totalWeight += weight;
    });

    const storeRating =
      products.length > 0 && totalWeight > 0
        ? (ratingWeightSum / totalWeight).toFixed(1)
        : '5.0';

    const midtransOrders = validOrders.filter((o) => o.payment === MIDTRANS_PAYMENT_METHOD);
    const danaOrders = validOrders.filter((o) => o.payment !== MIDTRANS_PAYMENT_METHOD);

    const cancelRequestsCount = filteredOrders.filter((o) => o.cancelStatus === 'requested').length;
    const awaitingActionCount = filteredOrders.filter(
      (o) => o.status === 'Menunggu pembayaran' || o.status === 'Menunggu konfirmasi',
    ).length;
    const processingCount = filteredOrders.filter((o) => o.status === 'Diproses').length;
    const shippedCount = filteredOrders.filter((o) => o.status === 'Dikirim').length;

    return {
      grossRevenue,
      paidOrActiveRevenue,
      validOrdersCount: validOrders.length,
      completedCount: completedOrders.length,
      cancelledCount,
      totalUnitsOrdered,
      avgOrderValue,
      storeRating,
      totalReviewsCount,
      midtransCount: midtransOrders.length,
      midtransRevenue: midtransOrders.reduce((s, o) => s + Number(o.total || 0), 0),
      danaCount: danaOrders.length,
      danaRevenue: danaOrders.reduce((s, o) => s + Number(o.total || 0), 0),
      cancelRequestsCount,
      awaitingActionCount,
      processingCount,
      shippedCount,
    };
  }, [filteredOrders, products, reviewsByProduct]);

  const productPerformance = useMemo(() => {
    const orderStatsByProduct: Record<string, { units: number; revenue: number }> = {};

    filteredOrders
      .filter((o) => o.status !== 'Dibatalkan')
      .forEach((order) => {
        (order.items ?? []).forEach((item) => {
          if (!orderStatsByProduct[item.productId]) {
            orderStatsByProduct[item.productId] = { units: 0, revenue: 0 };
          }
          const qty = Math.max(0, Number(item.quantity || 0));
          const rev = Math.max(0, Number(item.price || 0) * qty);
          orderStatsByProduct[item.productId].units += qty;
          orderStatsByProduct[item.productId].revenue += rev;
        });
      });

    const rows = products.map((product) => {
      const orderStat = orderStatsByProduct[product.id] ?? { units: 0, revenue: 0 };
      const discount = getProductDiscountInfo(product);
      const stock = getProductStock(product, stockMap);
      const ratingSummary = getProductRatingSummary(product, reviewsByProduct[product.id] ?? []);
      return {
        product,
        activeImage: photoMap[product.id] ?? product.image,
        discount,
        stock,
        ratingSummary,
        orderUnits: orderStat.units,
        orderRevenue: orderStat.revenue,
        catalogSold: Math.max(0, Math.floor(Number(product.sold || 0))),
      };
    });

    rows.sort((a, b) => {
      if (sortBy === 'units') {
        return b.orderUnits - a.orderUnits || b.catalogSold - a.catalogSold;
      }
      if (sortBy === 'rating') {
        return (
          b.ratingSummary.rating - a.ratingSummary.rating ||
          b.ratingSummary.totalReviews - a.ratingSummary.totalReviews
        );
      }
      return b.orderRevenue - a.orderRevenue || b.orderUnits - a.orderUnits || b.catalogSold - a.catalogSold;
    });

    const maxRevenue = Math.max(1, ...rows.map((r) => r.orderRevenue));
    return { rows, maxRevenue };
  }, [filteredOrders, products, stockMap, photoMap, reviewsByProduct, sortBy]);

  const pipelineRows: Array<{
    label: string;
    count: number;
    filter: AdminOrderQuickFilter;
    tone: string;
  }> = [
    {
      label: 'Pengajuan Pembatalan',
      count: summary.cancelRequestsCount,
      filter: 'cancel_requests',
      tone: summary.cancelRequestsCount > 0 ? 'text-[#9f2f2f]' : 'text-[#6b655f]',
    },
    {
      label: 'Menunggu Bayar / Konfirmasi',
      count: summary.awaitingActionCount,
      filter: 'awaiting_action',
      tone: 'text-[#9b6b19]',
    },
    {
      label: 'Sedang Diproses',
      count: summary.processingCount,
      filter: 'Diproses',
      tone: 'text-[#5c2b35]',
    },
    {
      label: 'Dalam Pengiriman',
      count: summary.shippedCount,
      filter: 'Dikirim',
      tone: 'text-[#285d7a]',
    },
    {
      label: 'Pesanan Selesai',
      count: summary.completedCount,
      filter: 'Selesai',
      tone: 'text-[#1f7a47]',
    },
    {
      label: 'Dibatalkan',
      count: summary.cancelledCount,
      filter: 'Dibatalkan',
      tone: 'text-[#6b655f]',
    },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-serif text-2xl font-semibold text-[#181514]">
            Ringkasan Performa Toko
          </h2>
          <p className="text-xs text-[#6b655f] mt-0.5">
            {ordersLoaded
              ? 'Metrik penjualan dan alur pesanan terhitung langsung dari Firestore.'
              : 'Menyinkronkan data pesanan...'}
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#f0ede7] rounded-xl overflow-x-auto no-scrollbar self-start sm:self-auto">
          {(
            [
              ['all', 'Semua'],
              ['30d', '30 Hari'],
              ['7d', '7 Hari'],
              ['today', 'Hari Ini'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTimeframe(key)}
              className={`min-h-[36px] px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                timeframe === key
                  ? 'bg-white text-[#181514] shadow-xs'
                  : 'text-[#6b655f] hover:text-[#181514]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {!ordersLoaded ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {[0, 1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="bg-white border border-[#e4e0d8] rounded-2xl p-5 space-y-2.5 animate-pulse"
            >
              <div className="h-3 w-24 bg-[#ece8e1] rounded" />
              <div className="h-7 w-32 bg-[#ece8e1] rounded" />
              <div className="h-3 w-28 bg-[#f3f1ed] rounded" />
            </div>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          <div className="bg-white border border-[#e4e0d8] rounded-2xl p-5 space-y-1.5">
            <div className="flex items-center justify-between text-xs text-[#6b655f]">
              <span>Omzet Penjualan</span>
              <TrendingUp className="w-4 h-4 text-[#5c2b35]" />
            </div>
            <p className="text-2xl font-bold text-[#181514] tabular-nums tracking-tight">
              {formatRupiah(summary.grossRevenue)}
            </p>
            <p className="text-xs text-[#6b655f] tabular-nums">
              Terbayar / aktif: <strong className="text-[#1f7a47]">{formatRupiah(summary.paidOrActiveRevenue)}</strong>
            </p>
          </div>

          <div className="bg-white border border-[#e4e0d8] rounded-2xl p-5 space-y-1.5">
            <div className="flex items-center justify-between text-xs text-[#6b655f]">
              <span>Pesanan Valid</span>
              <ShoppingBag className="w-4 h-4 text-[#8f6c43]" />
            </div>
            <p className="text-2xl font-bold text-[#181514] tabular-nums tracking-tight">
              {summary.validOrdersCount.toLocaleString('id-ID')}
            </p>
            <p className="text-xs text-[#6b655f] tabular-nums">
              {summary.completedCount} selesai · {summary.cancelledCount} batal
            </p>
          </div>

          <div className="bg-white border border-[#e4e0d8] rounded-2xl p-5 space-y-1.5">
            <div className="flex items-center justify-between text-xs text-[#6b655f]">
              <span>Botol Terjual</span>
              <Package className="w-4 h-4 text-[#5c2b35]" />
            </div>
            <p className="text-2xl font-bold text-[#181514] tabular-nums tracking-tight">
              {summary.totalUnitsOrdered.toLocaleString('id-ID')}
            </p>
            <p className="text-xs text-[#6b655f] tabular-nums">
              Rata-rata: <strong className="text-[#181514]">{formatRupiah(summary.avgOrderValue)}</strong>
            </p>
          </div>

          <div className="bg-white border border-[#e4e0d8] rounded-2xl p-5 space-y-1.5">
            <div className="flex items-center justify-between text-xs text-[#6b655f]">
              <span>Rating Toko</span>
              <Star className="w-4 h-4 fill-[#8f6c43] text-[#8f6c43]" />
            </div>
            <p className="text-2xl font-bold text-[#181514] tabular-nums tracking-tight">
              {summary.storeRating} <span className="text-sm font-normal text-[#8a827a]">/ 5.0</span>
            </p>
            <p className="text-xs text-[#6b655f] tabular-nums">
              {summary.totalReviewsCount.toLocaleString('id-ID')} ulasan katalog
            </p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <div className="lg:col-span-7 bg-white border border-[#e4e0d8] rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-[#efece5]">
            <div>
              <h3 className="font-serif text-xl font-semibold text-[#181514]">
                Performa Produk
              </h3>
              <p className="text-xs text-[#6b655f]">
                Urutkan berdasarkan omzet, unit terjual, atau rating.
              </p>
            </div>

            <div className="flex items-center gap-1 p-1 bg-[#f3f1ed] rounded-xl self-start">
              {(
                [
                  ['revenue', 'Omzet'],
                  ['units', 'Unit'],
                  ['rating', 'Rating'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setSortBy(key)}
                  className={`min-h-[34px] px-3 py-1 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                    sortBy === key
                      ? 'bg-white text-[#181514] shadow-xs'
                      : 'text-[#6b655f] hover:text-[#181514]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {productPerformance.rows.length === 0 ? (
            <p className="text-xs text-[#6b655f] py-8 text-center">
              Belum ada produk di katalog untuk dianalisis.
            </p>
          ) : (
            <div className="divide-y divide-[#f1eee8]">
              {productPerformance.rows.map((row) => {
                const barWidth =
                  row.orderRevenue > 0
                    ? Math.max(5, Math.round((row.orderRevenue / productPerformance.maxRevenue) * 100))
                    : 0;
                return (
                  <div key={row.product.id} className="py-3 first:pt-0 last:pb-0 space-y-2">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-lg overflow-hidden bg-[#f1eee8] border border-[#e4e0d8] shrink-0">
                          <FragranceArtwork
                            name={row.product.name}
                            category={row.product.category}
                            image={row.activeImage}
                          />
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-[#181514] truncate">
                            {row.product.name}
                          </p>
                          <p className="text-xs text-[#6b655f] tabular-nums truncate">
                            {formatRupiah(row.discount.finalPrice)}
                            {' · '}★ {row.ratingSummary.ratingFormatted}
                            {' · '}
                            <span className={row.stock <= 5 ? 'text-[#9a5b13] font-semibold' : ''}>
                              Stok {row.stock}
                            </span>
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2.5 shrink-0">
                        <div className="text-right tabular-nums">
                          <p className="text-sm font-bold text-[#181514]">
                            {formatRupiah(row.orderRevenue)}
                          </p>
                          <p className="text-[11px] text-[#6b655f]">
                            {row.orderUnits} order · {row.catalogSold} terjual
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => onEditProduct(row.product)}
                          className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg border border-[#e4e0d8] hover:border-[#5c2b35] text-[#5b554f] hover:text-[#5c2b35] cursor-pointer transition-colors"
                          aria-label={`Edit ${row.product.name}`}
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="w-full h-1 bg-[#f3f1ed] rounded-full overflow-hidden">
                      <div
                        className="h-full bg-[#5c2b35] rounded-full transition-all duration-300"
                        style={{ width: `${barWidth}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="lg:col-span-5 space-y-4">
          <div className="bg-white border border-[#e4e0d8] rounded-2xl p-5 sm:p-6 space-y-3">
            <div className="flex items-center justify-between pb-3 border-b border-[#efece5]">
              <h3 className="font-serif text-xl font-semibold text-[#181514]">
                Alur Pesanan
              </h3>
              {onOpenOrdersFilter && (
                <button
                  type="button"
                  onClick={() => onOpenOrdersFilter('all')}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#5c2b35] hover:underline cursor-pointer"
                >
                  <span>Kelola</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="divide-y divide-[#f3f0ea]">
              {pipelineRows.map((row) => (
                <button
                  key={row.filter}
                  type="button"
                  onClick={() => onOpenOrdersFilter?.(row.filter)}
                  className="w-full py-2.5 flex items-center justify-between gap-2 text-left hover:bg-[#fafaf8] -mx-2 px-2 rounded-lg transition-colors cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2 text-xs font-medium text-[#3f3a36]">
                    {row.filter === 'cancel_requests' && row.count > 0 && (
                      <AlertCircle className="w-3.5 h-3.5 text-[#9f2f2f] shrink-0" />
                    )}
                    <span>{row.label}</span>
                  </span>
                  <span className={`text-sm font-bold tabular-nums ${row.tone}`}>
                    {row.count}
                  </span>
                </button>
              ))}
            </div>
          </div>

          <div className="bg-white border border-[#e4e0d8] rounded-2xl p-5 sm:p-6 space-y-3">
            <h3 className="font-serif text-xl font-semibold text-[#181514] pb-3 border-b border-[#efece5]">
              Channel Pembayaran
            </h3>
            <div className="divide-y divide-[#f3f0ea] text-xs tabular-nums">
              <div className="py-2.5 flex items-center justify-between gap-2">
                <div>
                  <p className="font-semibold text-[#181514]">Midtrans Online</p>
                  <p className="text-[#6b655f]">{summary.midtransCount} pesanan valid</p>
                </div>
                <span className="text-sm font-bold text-[#181514]">
                  {formatRupiah(summary.midtransRevenue)}
                </span>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-2">
                <div>
                  <p className="font-semibold text-[#181514]">DANA Manual / WA</p>
                  <p className="text-[#6b655f]">{summary.danaCount} pesanan valid</p>
                </div>
                <span className="text-sm font-bold text-[#181514]">
                  {formatRupiah(summary.danaRevenue)}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

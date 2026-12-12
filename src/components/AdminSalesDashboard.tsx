import { useMemo, useState } from 'react';
import { BarChart3, Edit3, Package, ShoppingBag, Star, TrendingUp } from 'lucide-react';
import {
  formatRupiah,
  getProductDiscountInfo,
  getProductRatingSummary,
  getProductStock,
  MIDTRANS_PAYMENT_METHOD,
  ORDER_STATUSES,
  type Order,
  type Product,
  type ProductReview,
} from '../types';
import { FragranceArtwork } from './FragranceArtwork';

type SalesTimeframe = 'all' | '30d' | '7d' | 'today';

interface AdminSalesDashboardProps {
  products: Product[];
  orders: Order[];
  ordersLoaded: boolean;
  stockMap: Record<string, number>;
  photoMap: Record<string, string>;
  reviewsByProduct: Record<string, ProductReview[]>;
  onEditProduct: (product: Product) => void;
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
    let liveReviewsCount = 0;

    products.forEach((p) => {
      const live = reviewsByProduct[p.id] ?? [];
      const rSummary = getProductRatingSummary(p, live);
      const weight = Math.max(1, rSummary.totalReviews);
      ratingWeightSum += rSummary.rating * weight;
      totalReviewsCount += rSummary.totalReviews;
      liveReviewsCount += rSummary.liveReviewsCount;
    });

    const storeRating =
      products.length > 0
        ? (
            ratingWeightSum /
            products.reduce((acc, p) => {
              const r = getProductRatingSummary(p, reviewsByProduct[p.id] ?? []);
              return acc + Math.max(1, r.totalReviews);
            }, 0)
          ).toFixed(1)
        : '5.0';

    const midtransOrders = validOrders.filter((o) => o.payment === MIDTRANS_PAYMENT_METHOD);
    const danaOrders = validOrders.filter((o) => o.payment !== MIDTRANS_PAYMENT_METHOD);

    const statusCounts = ORDER_STATUSES.map((status) => ({
      status,
      count: filteredOrders.filter((o) => o.status === status).length,
      revenue: filteredOrders
        .filter((o) => o.status === status)
        .reduce((sum, o) => sum + Number(o.total || 0), 0),
    }));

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
      liveReviewsCount,
      midtransCount: midtransOrders.length,
      midtransRevenue: midtransOrders.reduce((s, o) => s + Number(o.total || 0), 0),
      danaCount: danaOrders.length,
      danaRevenue: danaOrders.reduce((s, o) => s + Number(o.total || 0), 0),
      statusCounts,
    };
  }, [filteredOrders, products, reviewsByProduct]);

  const productPerformance = useMemo(() => {
    const orderStatsByProduct: Record<string, { units: number; revenue: number; ordersCount: number }> = {};

    filteredOrders
      .filter((o) => o.status !== 'Dibatalkan')
      .forEach((order) => {
        const seenInOrder = new Set<string>();
        (order.items ?? []).forEach((item) => {
          if (!orderStatsByProduct[item.productId]) {
            orderStatsByProduct[item.productId] = { units: 0, revenue: 0, ordersCount: 0 };
          }
          const qty = Math.max(0, Number(item.quantity || 0));
          const rev = Math.max(0, Number(item.price || 0) * qty);
          orderStatsByProduct[item.productId].units += qty;
          orderStatsByProduct[item.productId].revenue += rev;
          if (!seenInOrder.has(item.productId)) {
            orderStatsByProduct[item.productId].ordersCount += 1;
            seenInOrder.add(item.productId);
          }
        });
      });

    const rows = products.map((product) => {
      const orderStat = orderStatsByProduct[product.id] ?? { units: 0, revenue: 0, ordersCount: 0 };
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
        ordersCount: orderStat.ordersCount,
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

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white border border-[#e4e0d8] rounded-2xl p-4 sm:p-5">
        <div>
          <h3 className="font-serif text-xl font-semibold text-[#181514] flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-[#5c2b35]" />
            <span>Dasbor Penjualan Produk</span>
          </h3>
          <p className="text-xs text-[#6b655f] mt-0.5">
            {ordersLoaded
              ? 'Dihitung langsung secara realtime dari transaksi pesanan & katalog Firestore.'
              : 'Menyinkronkan data pesanan realtime...'}
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#f3f1ed] rounded-xl overflow-x-auto no-scrollbar self-start sm:self-auto">
          {(
            [
              ['all', 'Semua Waktu'],
              ['30d', '30 Hari'],
              ['7d', '7 Hari'],
              ['today', 'Hari Ini'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTimeframe(key)}
              className={`min-h-[36px] px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                timeframe === key
                  ? 'bg-white text-[#181514] shadow-sm'
                  : 'text-[#6b655f] hover:text-[#181514]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-[#e4e0d8] rounded-2xl p-4 sm:p-5 space-y-2">
          <div className="flex items-center justify-between text-xs text-[#6b655f]">
            <span>Omzet Penjualan Nyata</span>
            <TrendingUp className="w-4 h-4 text-[#5c2b35]" />
          </div>
          <p className="text-2xl font-bold text-[#181514] tabular-nums">
            {formatRupiah(summary.grossRevenue)}
          </p>
          <p className="text-[11px] text-[#6b655f] tabular-nums">
            Terverifikasi / Diproses: <strong className="text-[#35634f]">{formatRupiah(summary.paidOrActiveRevenue)}</strong>
          </p>
        </div>

        <div className="bg-white border border-[#e4e0d8] rounded-2xl p-4 sm:p-5 space-y-2">
          <div className="flex items-center justify-between text-xs text-[#6b655f]">
            <span>Pesanan Masuk</span>
            <ShoppingBag className="w-4 h-4 text-[#8f6c43]" />
          </div>
          <p className="text-2xl font-bold text-[#181514] tabular-nums">
            {summary.validOrdersCount.toLocaleString('id-ID')}
          </p>
          <p className="text-[11px] text-[#6b655f] tabular-nums">
            {summary.completedCount} selesai · {summary.cancelledCount} dibatalkan
          </p>
        </div>

        <div className="bg-white border border-[#e4e0d8] rounded-2xl p-4 sm:p-5 space-y-2">
          <div className="flex items-center justify-between text-xs text-[#6b655f]">
            <span>Unit Terjual (Pesanan)</span>
            <Package className="w-4 h-4 text-[#5c2b35]" />
          </div>
          <p className="text-2xl font-bold text-[#181514] tabular-nums">
            {summary.totalUnitsOrdered.toLocaleString('id-ID')} botol
          </p>
          <p className="text-[11px] text-[#6b655f] tabular-nums">
            Rata-rata order: <strong className="text-[#181514]">{formatRupiah(summary.avgOrderValue)}</strong>
          </p>
        </div>

        <div className="bg-white border border-[#e4e0d8] rounded-2xl p-4 sm:p-5 space-y-2">
          <div className="flex items-center justify-between text-xs text-[#6b655f]">
            <span>Bintang & Ulasan Toko</span>
            <Star className="w-4 h-4 fill-[#8f6c43] text-[#8f6c43]" />
          </div>
          <p className="text-2xl font-bold text-[#181514] tabular-nums">
            {summary.storeRating} / 5.0
          </p>
          <p className="text-[11px] text-[#6b655f] tabular-nums">
            {summary.totalReviewsCount.toLocaleString('id-ID')} total ulasan ({summary.liveReviewsCount} realtime)
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-8 bg-white border border-[#e4e0d8] rounded-2xl p-4 sm:p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-[#efece5]">
            <div>
              <h4 className="font-serif text-lg font-semibold text-[#181514]">
                Performa Penjualan Per Produk
              </h4>
              <p className="text-xs text-[#6b655f]">
                Urutan berdasarkan omzet nyata, jumlah unit dipesan, atau rating bintang realtime.
              </p>
            </div>

            <div className="flex items-center gap-1 p-1 bg-[#f3f1ed] rounded-xl self-start">
              {(
                [
                  ['revenue', 'Omzet'],
                  ['units', 'Unit Terjual'],
                  ['rating', 'Rating'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setSortBy(key)}
                  className={`min-h-[34px] px-3 py-1 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                    sortBy === key
                      ? 'bg-white text-[#181514] shadow-sm'
                      : 'text-[#6b655f] hover:text-[#181514]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {productPerformance.rows.length === 0 ? (
            <p className="text-xs text-[#6b655f] py-6 text-center">
              Belum ada produk di katalog untuk dianalisis.
            </p>
          ) : (
            <div className="divide-y divide-[#efece5]">
              {productPerformance.rows.map((row) => {
                const barWidth =
                  row.orderRevenue > 0
                    ? Math.max(6, Math.round((row.orderRevenue / productPerformance.maxRevenue) * 100))
                    : 0;
                return (
                  <div key={row.product.id} className="py-3.5 space-y-2">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-11 h-11 rounded-lg overflow-hidden bg-[#f1eee8] border border-[#e4e0d8] shrink-0">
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
                          <p className="text-xs text-[#6b655f] tabular-nums flex flex-wrap items-center gap-x-1.5">
                            <span>{formatRupiah(row.discount.finalPrice)}</span>
                            {row.discount.hasDiscount && (
                              <span className="text-[#9f2f2f] font-semibold">
                                (-{row.discount.discountPercent}%)
                              </span>
                            )}
                            <span>·</span>
                            <span>★ {row.ratingSummary.ratingFormatted} ({row.ratingSummary.totalReviews})</span>
                            <span>·</span>
                            <span className={row.stock <= 5 ? 'text-[#9a5b13] font-semibold' : ''}>
                              Stok {row.stock}
                            </span>
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-3 shrink-0">
                        <div className="text-right tabular-nums">
                          <p className="text-sm font-bold text-[#181514]">
                            {formatRupiah(row.orderRevenue)}
                          </p>
                          <p className="text-[11px] text-[#6b655f]">
                            {row.orderUnits} unit order · {row.catalogSold} total terjual
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => onEditProduct(row.product)}
                          className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-lg border border-[#e4e0d8] hover:border-[#5c2b35] text-[#5b554f] hover:text-[#5c2b35] cursor-pointer"
                          aria-label={`Edit ${row.product.name}`}
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="w-full h-1.5 bg-[#f3f1ed] rounded-full overflow-hidden">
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

        <div className="lg:col-span-4 space-y-4">
          <div className="bg-white border border-[#e4e0d8] rounded-2xl p-4 sm:p-5 space-y-4">
            <h4 className="font-serif text-lg font-semibold text-[#181514]">
              Status Pesanan
            </h4>

            <div className="space-y-3">
              {summary.statusCounts.map((item) => {
                const totalAll = Math.max(1, filteredOrders.length);
                const pct = Math.round((item.count / totalAll) * 100);
                return (
                  <div key={item.status} className="space-y-1">
                    <div className="flex items-center justify-between text-xs tabular-nums">
                      <span className="font-medium text-[#3f3a36]">{item.status}</span>
                      <span className="text-[#6b655f]">
                        <strong className="text-[#181514]">{item.count}</strong> · {formatRupiah(item.revenue)}
                      </span>
                    </div>
                    <div className="w-full h-1.5 bg-[#f3f1ed] rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full ${
                          item.status === 'Dibatalkan'
                            ? 'bg-[#c46a6a]'
                            : item.status === 'Selesai'
                              ? 'bg-[#35634f]'
                              : 'bg-[#8f6c43]'
                        }`}
                        style={{ width: `${item.count > 0 ? Math.max(6, pct) : 0}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="bg-white border border-[#e4e0d8] rounded-2xl p-4 sm:p-5 space-y-3">
            <h4 className="font-serif text-lg font-semibold text-[#181514]">
              Metode Pembayaran
            </h4>
            <div className="divide-y divide-[#efece5] text-xs tabular-nums">
              <div className="py-2.5 flex items-center justify-between gap-2">
                <div>
                  <p className="font-semibold text-[#181514]">Midtrans Online</p>
                  <p className="text-[#6b655f]">{summary.midtransCount} transaksi valid</p>
                </div>
                <span className="font-bold text-[#181514]">
                  {formatRupiah(summary.midtransRevenue)}
                </span>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-2">
                <div>
                  <p className="font-semibold text-[#181514]">DANA Manual / WA</p>
                  <p className="text-[#6b655f]">{summary.danaCount} transaksi valid</p>
                </div>
                <span className="font-bold text-[#181514]">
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

export const ADMIN_EMAIL = 'rendibanjar3@gmail.com';

export const LIMITS = {
  MAX_NAME_LENGTH: 120,
  MAX_CATEGORY_LENGTH: 80,
  MAX_DESC_LENGTH: 400,
  MAX_IMAGE_LENGTH: 150000,
  MAX_TAG_LENGTH: 40,
  MAX_PHONE_LENGTH: 30,
  MAX_ADDRESS_LENGTH: 500,
  MAX_COURIER_LENGTH: 80,
  MAX_ORDER_ITEMS: 50,
  MAX_PAYMENT_STATUS_LENGTH: 30,
  MAX_MIDTRANS_ID_LENGTH: 100,
  MAX_PAYMENT_TYPE_LENGTH: 64,
  MAX_SNAP_TOKEN_LENGTH: 256,
  MAX_REDIRECT_URL_LENGTH: 500,
  MAX_PAID_AT_LENGTH: 64,
  MAX_REVIEW_PHOTO_LENGTH: 150000,
  MAX_HERO_TITLE_LENGTH: 80,
  MAX_HERO_SUBTITLE_LENGTH: 180,
  MAX_ADDRESS_LABEL_LENGTH: 40,
  MAX_REGION_LENGTH: 80,
  MAX_POSTAL_CODE_LENGTH: 10,
  MAX_DELIVERY_NOTES_LENGTH: 200,
  MAX_TRACKING_NUMBER_LENGTH: 80,
  MAX_SHIPPED_AT_LENGTH: 64,
} as const;

export const COURIER_OPTIONS = [
  { id: 'jne', label: 'JNE Reguler', cost: 12000 },
  { id: 'jnt', label: 'J&T Express', cost: 14000 },
  { id: 'sicepat', label: 'SiCepat REG', cost: 10000 },
  { id: 'posaja', label: 'PosAja', cost: 15000 },
  { id: 'anteraja', label: 'AnterAja', cost: 18000 },
] as const;

export const MIDTRANS_PAYMENT_METHOD = 'Midtrans (QRIS, VA, E-Wallet, Kartu)' as const;
export const DANA_PAYMENT_METHOD = 'DANA' as const;
export const ADMIN_WHATSAPP_NUMBER = '085715874606' as const;
export const ADMIN_WHATSAPP_WA_NUMBER = '6285715874606' as const;

export const PAYMENT_METHODS = [
  MIDTRANS_PAYMENT_METHOD,
  DANA_PAYMENT_METHOD,
] as const;

export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const PAYMENT_STATUSES = [
  'unpaid',
  'pending',
  'paid',
  'failed',
  'expired',
  'cancelled',
  'refunded',
] as const;

export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const ORDER_STATUSES = [
  'Menunggu pembayaran',
  'Menunggu konfirmasi',
  'Diproses',
  'Dikirim',
  'Selesai',
  'Dibatalkan',
] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];

export type SortOption = 'default' | 'sold' | 'rating' | 'price-low' | 'price-high';

export const PARFUM_SIZES = ['1ml', '2ml', '3ml', '5ml', '10ml'] as const;

export type ParfumSize = (typeof PARFUM_SIZES)[number];

export type ProductSizePrices = Record<ParfumSize, number>;

export const DEFAULT_PARFUM_SIZE: ParfumSize = '5ml';

const DEFAULT_SIZE_PRICE_RATIOS: Record<ParfumSize, number> = {
  '1ml': 0.14,
  '2ml': 0.25,
  '3ml': 0.36,
  '5ml': 0.55,
  '10ml': 1,
};

export function isValidParfumSize(value: unknown): value is ParfumSize {
  return typeof value === 'string' && (PARFUM_SIZES as readonly string[]).includes(value);
}

export function normalizeParfumSize(value: unknown): ParfumSize {
  return isValidParfumSize(value) ? value : DEFAULT_PARFUM_SIZE;
}

export function roundToNearest500(amount: number): number {
  const safe = Math.max(0, Number(amount || 0));
  if (safe === 0) return 0;
  return Math.max(1000, Math.round(safe / 500) * 500);
}

export function buildDefaultSizePricesFromBase(base10mlPrice: number): ProductSizePrices {
  const safeBase = Math.max(0, Math.round(Number(base10mlPrice || 0)));
  if (safeBase === 0) {
    return {
      '1ml': 0,
      '2ml': 0,
      '3ml': 0,
      '5ml': 0,
      '10ml': 0,
    };
  }
  return {
    '1ml': roundToNearest500(safeBase * DEFAULT_SIZE_PRICE_RATIOS['1ml']),
    '2ml': roundToNearest500(safeBase * DEFAULT_SIZE_PRICE_RATIOS['2ml']),
    '3ml': roundToNearest500(safeBase * DEFAULT_SIZE_PRICE_RATIOS['3ml']),
    '5ml': roundToNearest500(safeBase * DEFAULT_SIZE_PRICE_RATIOS['5ml']),
    '10ml': safeBase,
  };
}

export interface Product {
  id: string;
  name: string;
  category: string;
  price: number;
  originalPrice?: number;
  sizePrices?: Partial<Record<ParfumSize, number>>;
  originalSizePrices?: Partial<Record<ParfumSize, number>>;
  rating: number;
  reviews: number;
  sold: number;
  desc: string;
  image: string;
  tag: string;
  stock?: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string;
  providerId?: string;
  phone?: string;
  alternatePhone?: string;
  addressLabel?: string;
  province?: string;
  city?: string;
  district?: string;
  postalCode?: string;
  defaultAddress?: string;
  deliveryNotes?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
  lastLoginAt?: unknown;
}

export function formatFullDeliveryAddress(
  profile?: Partial<
    Pick<
      UserProfile,
      'defaultAddress' | 'district' | 'city' | 'province' | 'postalCode' | 'deliveryNotes'
    >
  > | null,
): string {
  if (!profile) return '';
  const base = (profile.defaultAddress ?? '').trim();
  const regionParts = [
    (profile.district ?? '').trim(),
    (profile.city ?? '').trim(),
    (profile.province ?? '').trim(),
  ].filter(Boolean);
  const postal = (profile.postalCode ?? '').trim();
  const notes = (profile.deliveryNotes ?? '').trim();

  const segments: string[] = [];
  if (base) segments.push(base);
  if (regionParts.length > 0) segments.push(regionParts.join(', '));
  if (postal) segments.push(`Kode Pos ${postal}`);
  const full = segments.join(' · ');
  if (notes) {
    return full ? `${full} (Catatan: ${notes})` : notes;
  }
  return full;
}

export interface OrderItem {
  productId: string;
  name: string;
  price: number;
  quantity: number;
  size?: ParfumSize;
}

export interface Order {
  id: string;
  customerUid: string;
  customerEmail: string;
  customerName: string;
  phone: string;
  address: string;
  courier: string;
  payment: PaymentMethod;
  items: OrderItem[];
  subtotal: number;
  shipping: number;
  total: number;
  status: OrderStatus;
  paymentStatus?: PaymentStatus;
  midtransOrderId?: string;
  midtransTransactionId?: string;
  midtransPaymentType?: string;
  midtransSnapToken?: string;
  midtransRedirectUrl?: string;
  paidAt?: string;
  trackingNumber?: string;
  shippedAt?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ProductReview {
  id: string;
  productId: string;
  authorUid: string;
  authorName: string;
  rating: number;
  comment: string;
  photoUrl?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface FavoriteItem {
  userId: string;
  productId: string;
  createdAt?: unknown;
}

export interface HeroSlide {
  id: string;
  title: string;
  subtitle: string;
  image: string;
  order: number;
  active: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export function isAdminEmail(email?: string | null): boolean {
  return (email ?? '').trim().toLowerCase() === ADMIN_EMAIL;
}

export function formatRupiah(amount: number): string {
  return 'Rp' + Math.round(Number(amount || 0)).toLocaleString('id-ID');
}

export function sanitizeText(value: string, maxLen: number): string {
  return value.trim().slice(0, maxLen);
}

export function formatPaymentStatusLabel(status?: PaymentStatus): string {
  switch (status) {
    case 'paid':
      return 'Lunas';
    case 'pending':
      return 'Menunggu Pembayaran';
    case 'failed':
      return 'Pembayaran Gagal';
    case 'expired':
      return 'Kedaluwarsa';
    case 'cancelled':
      return 'Dibatalkan';
    case 'refunded':
      return 'Dana Dikembalikan';
    case 'unpaid':
    default:
      return 'Belum Dibayar';
  }
}

export interface DanaWhatsAppOrderInput {
  orderId: string;
  customerName: string;
  customerEmail: string;
  phone: string;
  address: string;
  courier: string;
  items: Array<{ name: string; price: number; quantity: number; size?: ParfumSize }>;
  subtotal: number;
  shipping: number;
  total: number;
}

export function buildDanaWhatsAppMessage(order: DanaWhatsAppOrderInput): string {
  const itemLines = order.items
    .map(
      (item, index) =>
        `${index + 1}. ${item.name}${item.size ? ` (${item.size})` : ''} × ${item.quantity} = ${formatRupiah(item.price * item.quantity)}`,
    )
    .join('\n');

  return [
    'Halo Admin Descant Parfums, saya ingin konfirmasi pesanan pembayaran *DANA*:',
    '',
    `ID Pesanan: #${order.orderId}`,
    `Nama Penerima: ${order.customerName}`,
    `No. WhatsApp: ${order.phone}`,
    `Email Akun: ${order.customerEmail}`,
    `Alamat Pengiriman: ${order.address}`,
    `Kurir: ${order.courier}`,
    '',
    'Rincian Produk:',
    itemLines,
    '',
    `Subtotal: ${formatRupiah(order.subtotal)}`,
    `Ongkir: ${formatRupiah(order.shipping)}`,
    `*Total Pembayaran: ${formatRupiah(order.total)}*`,
    'Metode Pembayaran: DANA',
    '',
    'Mohon informasi nomor/QR DANA untuk penyelesaian pembayaran. Terima kasih.',
  ].join('\n');
}

export function buildDanaWhatsAppUrl(order: DanaWhatsAppOrderInput): string {
  const message = buildDanaWhatsAppMessage(order);
  return `https://wa.me/${ADMIN_WHATSAPP_WA_NUMBER}?text=${encodeURIComponent(message)}`;
}

export function getProductAudience(
  product: Pick<Product, 'id' | 'name' | 'category' | 'desc' | 'tag'>,
): 'Pria' | 'Wanita' | 'Unisex' {
  const cat = `${product.category ?? ''} ${product.tag ?? ''}`.toLowerCase();
  if (cat.includes('unisex')) return 'Unisex';
  const hasPria = /\b(pria|men|man|masculine|cowok)\b/.test(cat);
  const hasWanita = /\b(wanita|women|woman|feminine|cewek)\b/.test(cat);
  if (hasPria && !hasWanita) return 'Pria';
  if (hasWanita && !hasPria) return 'Wanita';
  if (hasPria && hasWanita) return 'Unisex';

  const idOrName = `${product.id ?? ''} ${product.name ?? ''} ${cat}`.toLowerCase();
  if (
    idOrName.includes('noir') ||
    idOrName.includes('oud') ||
    idOrName.includes('woody') ||
    idOrName.includes('citrus')
  ) {
    return 'Pria';
  }
  if (
    idOrName.includes('velvet') ||
    idOrName.includes('rose') ||
    idOrName.includes('bloom') ||
    idOrName.includes('muse') ||
    idOrName.includes('floral')
  ) {
    return 'Wanita';
  }
  return 'Unisex';
}

export function matchesCategoryFilter(
  product: Pick<Product, 'id' | 'name' | 'category' | 'desc' | 'tag'>,
  filter: string,
): boolean {
  if (filter === 'Semua') return true;
  if (filter === 'Pria') {
    const audience = getProductAudience(product);
    return audience === 'Pria' || audience === 'Unisex';
  }
  if (filter === 'Wanita') {
    const audience = getProductAudience(product);
    return audience === 'Wanita' || audience === 'Unisex';
  }
  return (product.category ?? '').toLowerCase().includes(filter.toLowerCase());
}

const DEFAULT_STOCK_BY_ID: Record<string, number> = {
  'velvet-rose': 18,
  'noir-intense': 14,
  'blooming-muse': 22,
  'oud-prestige': 9,
  'pure-serenity': 16,
  'amber-dusk': 0,
  'citrus-blanc': 15,
  'midnight-bloom': 11,
};

export function getProductStock(
  product: Pick<Product, 'id' | 'stock' | 'tag'>,
  stockOverrides?: Record<string, number>,
): number {
  if (stockOverrides && typeof stockOverrides[product.id] === 'number') {
    return Math.max(0, Math.floor(stockOverrides[product.id]));
  }
  if (typeof product.stock === 'number' && Number.isFinite(product.stock)) {
    return Math.max(0, Math.floor(product.stock));
  }
  const tagLower = (product.tag ?? '').toLowerCase();
  if (tagLower.includes('habis') || tagLower.includes('sold out')) {
    return 0;
  }
  if (product.id in DEFAULT_STOCK_BY_ID) {
    return DEFAULT_STOCK_BY_ID[product.id];
  }
  return 15;
}

export function getProductSizePrices(
  product: Pick<Product, 'price' | 'sizePrices'>,
): ProductSizePrices {
  const defaults = buildDefaultSizePricesFromBase(Number(product.price || 0));
  const rawMap = product.sizePrices;
  return {
    '1ml':
      typeof rawMap?.['1ml'] === 'number' && Number.isFinite(rawMap['1ml']) && rawMap['1ml'] >= 0
        ? Math.round(rawMap['1ml'])
        : defaults['1ml'],
    '2ml':
      typeof rawMap?.['2ml'] === 'number' && Number.isFinite(rawMap['2ml']) && rawMap['2ml'] >= 0
        ? Math.round(rawMap['2ml'])
        : defaults['2ml'],
    '3ml':
      typeof rawMap?.['3ml'] === 'number' && Number.isFinite(rawMap['3ml']) && rawMap['3ml'] >= 0
        ? Math.round(rawMap['3ml'])
        : defaults['3ml'],
    '5ml':
      typeof rawMap?.['5ml'] === 'number' && Number.isFinite(rawMap['5ml']) && rawMap['5ml'] >= 0
        ? Math.round(rawMap['5ml'])
        : defaults['5ml'],
    '10ml':
      typeof rawMap?.['10ml'] === 'number' && Number.isFinite(rawMap['10ml']) && rawMap['10ml'] >= 0
        ? Math.round(rawMap['10ml'])
        : defaults['10ml'],
  };
}

export function getProductPriceForSize(
  product: Pick<Product, 'price' | 'sizePrices'>,
  size?: ParfumSize,
): number {
  const resolvedSize = normalizeParfumSize(size);
  const prices = getProductSizePrices(product);
  return prices[resolvedSize];
}

export function getProductPriceRange(product: Pick<Product, 'price' | 'sizePrices'>): {
  minPrice: number;
  maxPrice: number;
  hasRange: boolean;
} {
  const values = Object.values(getProductSizePrices(product));
  const minPrice = Math.min(...values);
  const maxPrice = Math.max(...values);
  return {
    minPrice,
    maxPrice,
    hasRange: minPrice !== maxPrice,
  };
}

export function getProductSizeOriginalPrices(
  product: Pick<Product, 'price' | 'originalPrice' | 'sizePrices' | 'originalSizePrices'>,
): ProductSizePrices {
  const sellingPrices = getProductSizePrices(product);
  const sell10 = sellingPrices['10ml'];
  const rawOriginal10 =
    typeof product.originalSizePrices?.['10ml'] === 'number' &&
    Number.isFinite(product.originalSizePrices['10ml']) &&
    product.originalSizePrices['10ml'] > sell10
      ? Math.round(product.originalSizePrices['10ml'])
      : typeof product.originalPrice === 'number' &&
          Number.isFinite(product.originalPrice) &&
          product.originalPrice > sell10
        ? Math.round(product.originalPrice)
        : sell10;

  const result = {} as ProductSizePrices;
  for (const sz of PARFUM_SIZES) {
    const explicitOrig = product.originalSizePrices?.[sz];
    const selling = sellingPrices[sz];
    if (
      typeof explicitOrig === 'number' &&
      Number.isFinite(explicitOrig) &&
      explicitOrig > selling
    ) {
      result[sz] = Math.round(explicitOrig);
    } else if (rawOriginal10 > sell10 && sell10 > 0) {
      result[sz] =
        sz === '10ml'
          ? rawOriginal10
          : Math.max(selling, Math.round((selling * rawOriginal10) / sell10));
    } else {
      result[sz] = selling;
    }
  }
  return result;
}

export function getProductOriginalPriceRange(
  product: Pick<Product, 'price' | 'originalPrice' | 'sizePrices' | 'originalSizePrices'>,
): {
  minOriginalPrice: number;
  maxOriginalPrice: number;
  hasRange: boolean;
} {
  const values = Object.values(getProductSizeOriginalPrices(product));
  const minOriginalPrice = Math.min(...values);
  const maxOriginalPrice = Math.max(...values);
  return {
    minOriginalPrice,
    maxOriginalPrice,
    hasRange: minOriginalPrice !== maxOriginalPrice,
  };
}

export interface ProductDiscountInfo {
  hasDiscount: boolean;
  finalPrice: number;
  originalPrice: number | null;
  discountPercent: number;
  savingsAmount: number;
}

export function getProductDiscountInfo(
  product: Pick<Product, 'price' | 'originalPrice' | 'sizePrices' | 'originalSizePrices'>,
  size?: ParfumSize,
): ProductDiscountInfo {
  const sellingPrices = getProductSizePrices(product);
  const originalPrices = getProductSizeOriginalPrices(product);

  const finalPrice = size
    ? sellingPrices[normalizeParfumSize(size)]
    : Math.max(0, Number(product.price || 0));

  const baseSell10 = sellingPrices['10ml'];
  const baseOrig10 = originalPrices['10ml'];
  const uniformDiscountPercent =
    baseOrig10 > baseSell10 && baseOrig10 > 0
      ? Math.max(1, Math.min(99, Math.round(((baseOrig10 - baseSell10) / baseOrig10) * 100)))
      : 0;

  const effectiveOriginal = size
    ? originalPrices[normalizeParfumSize(size)]
    : baseOrig10;

  if (effectiveOriginal > finalPrice) {
    const savingsAmount = effectiveOriginal - finalPrice;
    const perSizePercent = Math.max(
      1,
      Math.min(99, Math.round((savingsAmount / effectiveOriginal) * 100)),
    );
    const discountPercent = uniformDiscountPercent > 0 ? uniformDiscountPercent : perSizePercent;
    return {
      hasDiscount: true,
      finalPrice,
      originalPrice: effectiveOriginal,
      discountPercent,
      savingsAmount,
    };
  }

  return {
    hasDiscount: false,
    finalPrice,
    originalPrice: null,
    discountPercent: 0,
    savingsAmount: 0,
  };
}

export interface ProductRatingSummary {
  rating: number;
  ratingFormatted: string;
  totalReviews: number;
  liveReviewsCount: number;
}

export function getProductRatingSummary(
  product: Pick<Product, 'rating' | 'reviews'>,
  liveReviews: Array<Pick<ProductReview, 'rating'>> = [],
): ProductRatingSummary {
  const baseRating = Math.max(0, Math.min(5, Number(product.rating ?? 5) || 0));
  const baseCount = Math.max(0, Math.floor(Number(product.reviews ?? 0) || 0));
  const liveCount = liveReviews.length;

  if (liveCount === 0) {
    return {
      rating: baseRating,
      ratingFormatted: baseRating.toFixed(1),
      totalReviews: baseCount,
      liveReviewsCount: 0,
    };
  }

  const baseSum = baseRating * baseCount;
  const liveSum = liveReviews.reduce(
    (sum, r) => sum + Math.max(1, Math.min(5, Number(r.rating || 5))),
    0,
  );
  const totalReviews = baseCount + liveCount;
  const avg = totalReviews > 0 ? (baseSum + liveSum) / totalReviews : baseRating;
  const rounded = Math.round(avg * 10) / 10;

  return {
    rating: rounded,
    ratingFormatted: rounded.toFixed(1),
    totalReviews,
    liveReviewsCount: liveCount,
  };
}

export const UNPAID_ORDER_TTL_MS = 24 * 60 * 60 * 1000;

export function getOrderCreatedAtMs(order: Pick<Order, 'createdAt'>): number | null {
  const raw = order.createdAt as
    | { seconds?: number; nanoseconds?: number; toMillis?: () => number }
    | Date
    | number
    | string
    | null
    | undefined;
  if (!raw) return null;
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (raw instanceof Date) {
    const ms = raw.getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  if (typeof raw === 'string') {
    const parsed = Date.parse(raw);
    return Number.isFinite(parsed) ? parsed : null;
  }
  if (typeof raw === 'object') {
    if (typeof raw.toMillis === 'function') {
      const ms = raw.toMillis();
      return Number.isFinite(ms) ? ms : null;
    }
    if (typeof raw.seconds === 'number' && Number.isFinite(raw.seconds)) {
      const ns = typeof raw.nanoseconds === 'number' ? raw.nanoseconds : 0;
      return raw.seconds * 1000 + Math.floor(ns / 1_000_000);
    }
  }
  return null;
}

export function isOrderUnpaidAwaitingPayment(
  order: Pick<Order, 'status' | 'paymentStatus'>,
): boolean {
  return order.status === 'Menunggu pembayaran' && order.paymentStatus !== 'paid';
}

export function getUnpaidOrderRemainingMs(
  order: Pick<Order, 'status' | 'paymentStatus' | 'createdAt'>,
  nowMs = Date.now(),
): number | null {
  if (!isOrderUnpaidAwaitingPayment(order)) return null;
  const createdMs = getOrderCreatedAtMs(order);
  if (createdMs === null) return UNPAID_ORDER_TTL_MS;
  return Math.max(0, createdMs + UNPAID_ORDER_TTL_MS - nowMs);
}

export function isUnpaidOrderExpired(
  order: Pick<Order, 'status' | 'paymentStatus' | 'createdAt'>,
  nowMs = Date.now(),
): boolean {
  if (!isOrderUnpaidAwaitingPayment(order)) return false;
  const createdMs = getOrderCreatedAtMs(order);
  if (createdMs === null) return false;
  return nowMs - createdMs >= UNPAID_ORDER_TTL_MS;
}

export function formatUnpaidCountdown(remainingMs: number): string {
  const totalMinutes = Math.max(0, Math.floor(remainingMs / 60_000));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours <= 0) {
    return `${Math.max(1, minutes)} menit`;
  }
  return minutes > 0 ? `${hours} jam ${minutes} menit` : `${hours} jam`;
}



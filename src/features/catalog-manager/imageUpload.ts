import { LIMITS, PARFUM_SIZES, type ParfumSize, type Product } from '../../types';

const CUSTOM_PRODUCTS_STORAGE_KEY = 'high_parfums_custom_products_v1';
const PRODUCT_PHOTOS_STORAGE_KEY = 'high_parfums_product_photos_v1';

export function stripAudiencePrefix(rawCategory: string): string {
  return rawCategory.replace(/^(Pria|Wanita|Unisex)\s*[·|-]\s*/i, '').trim();
}

export function isValidProductImageSource(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return true;
  return (
    trimmed.startsWith('data:image/') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('./src/assets/') ||
    trimmed.startsWith('/src/assets/')
  );
}

export async function compressProductImage(file: File): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Gagal membaca file foto produk.'));
      image.src = objectUrl;
    });

    const maxDim = 760;
    const scale = Math.min(1, maxDim / Math.max(img.width, img.height, 1));
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Browser tidak mendukung pemrosesan gambar.');
    }

    ctx.fillStyle = '#f5f2ed';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    const qualities = [0.8, 0.65, 0.5, 0.38];
    for (const q of qualities) {
      const dataUrl = canvas.toDataURL('image/jpeg', q);
      if (dataUrl.length <= LIMITS.MAX_IMAGE_LENGTH - 500) {
        return dataUrl;
      }
    }

    const fallbackCanvas = document.createElement('canvas');
    fallbackCanvas.width = Math.max(1, Math.round(width * 0.7));
    fallbackCanvas.height = Math.max(1, Math.round(height * 0.7));
    const fCtx = fallbackCanvas.getContext('2d');
    if (fCtx) {
      fCtx.fillStyle = '#f5f2ed';
      fCtx.fillRect(0, 0, fallbackCanvas.width, fallbackCanvas.height);
      fCtx.drawImage(img, 0, 0, fallbackCanvas.width, fallbackCanvas.height);
      const smallUrl = fallbackCanvas.toDataURL('image/jpeg', 0.55);
      if (smallUrl.length <= LIMITS.MAX_IMAGE_LENGTH) {
        return smallUrl;
      }
    }

    throw new Error('Ukuran foto terlalu besar setelah dikompresi. Pilih foto lain.');
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function readCustomProducts(): Product[] {
  try {
    const raw = window.localStorage.getItem(CUSTOM_PRODUCTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is Product =>
        Boolean(item && typeof item === 'object' && typeof (item as Product).id === 'string' && typeof (item as Product).name === 'string'),
    );
  } catch {
    return [];
  }
}

export function writeCustomProducts(products: Product[]): void {
  try {
    window.localStorage.setItem(CUSTOM_PRODUCTS_STORAGE_KEY, JSON.stringify(products));
  } catch {
    // Ignore storage quota errors
  }
}

export function readProductPhotoOverrides(): Record<string, string> {
  try {
    const raw = window.localStorage.getItem(PRODUCT_PHOTOS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Record<string, string> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === 'string') {
        out[key] = value;
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function saveProductPhotoOverride(productId: string, image: string): Record<string, string> {
  const current = readProductPhotoOverrides();
  const next = { ...current, [productId]: image };
  try {
    window.localStorage.setItem(PRODUCT_PHOTOS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
  return next;
}

export function removeProductPhotoOverride(productId: string): Record<string, string> {
  const current = readProductPhotoOverrides();
  const next = { ...current };
  delete next[productId];
  try {
    window.localStorage.setItem(PRODUCT_PHOTOS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
  return next;
}

const PRODUCT_PRICES_STORAGE_KEY = 'high_parfums_product_prices_v1';

export interface ProductPriceOverride {
  price: number;
  originalPrice?: number;
  sizePrices?: Partial<Record<ParfumSize, number>>;
  originalSizePrices?: Partial<Record<ParfumSize, number>>;
}

function sanitizeSizePricesMap(raw: unknown): Partial<Record<ParfumSize, number>> | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const out: Partial<Record<ParfumSize, number>> = {};
  let hasAny = false;
  for (const size of PARFUM_SIZES) {
    const val = (raw as Record<string, unknown>)[size];
    if (typeof val === 'number' && Number.isFinite(val) && val >= 0) {
      out[size] = Math.round(val);
      hasAny = true;
    }
  }
  return hasAny ? out : undefined;
}

export function readProductPriceOverrides(): Record<string, ProductPriceOverride> {
  try {
    const raw = window.localStorage.getItem(PRODUCT_PRICES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Record<string, ProductPriceOverride> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (value && typeof value === 'object' && typeof (value as ProductPriceOverride).price === 'number') {
        const p = Math.max(0, Number((value as ProductPriceOverride).price));
        const rawOrig = (value as ProductPriceOverride).originalPrice;
        const orig =
          typeof rawOrig === 'number' && Number.isFinite(rawOrig) && rawOrig > p
            ? Math.max(0, rawOrig)
            : 0;
        const sizePrices = sanitizeSizePricesMap((value as ProductPriceOverride).sizePrices);
        const originalSizePrices = sanitizeSizePricesMap(
          (value as ProductPriceOverride).originalSizePrices,
        );
        out[key] = {
          price: p,
          originalPrice: orig,
          ...(sizePrices ? { sizePrices } : {}),
          ...(originalSizePrices ? { originalSizePrices } : {}),
        };
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function saveProductPriceOverride(
  productId: string,
  override: ProductPriceOverride,
): Record<string, ProductPriceOverride> {
  const current = readProductPriceOverrides();
  const next = { ...current, [productId]: override };
  try {
    window.localStorage.setItem(PRODUCT_PRICES_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
  return next;
}

export function removeProductPriceOverride(
  productId: string,
): Record<string, ProductPriceOverride> {
  const current = readProductPriceOverrides();
  const next = { ...current };
  delete next[productId];
  try {
    window.localStorage.setItem(PRODUCT_PRICES_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
  return next;
}

const PRODUCT_RATINGS_STORAGE_KEY = 'high_parfums_product_ratings_v1';

export interface ProductRatingOverride {
  rating: number;
  reviews: number;
}

export function readProductRatingOverrides(): Record<string, ProductRatingOverride> {
  try {
    const raw = window.localStorage.getItem(PRODUCT_RATINGS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Record<string, ProductRatingOverride> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (
        value &&
        typeof value === 'object' &&
        typeof (value as ProductRatingOverride).rating === 'number' &&
        typeof (value as ProductRatingOverride).reviews === 'number'
      ) {
        out[key] = {
          rating: Math.max(0, Math.min(5, Math.round(Number((value as ProductRatingOverride).rating) * 10) / 10)),
          reviews: Math.max(0, Math.floor(Number((value as ProductRatingOverride).reviews))),
        };
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function saveProductRatingOverride(
  productId: string,
  override: ProductRatingOverride,
): Record<string, ProductRatingOverride> {
  const current = readProductRatingOverrides();
  const next = {
    ...current,
    [productId]: {
      rating: Math.max(0, Math.min(5, Math.round(Number(override.rating) * 10) / 10)),
      reviews: Math.max(0, Math.floor(Number(override.reviews))),
    },
  };
  try {
    window.localStorage.setItem(PRODUCT_RATINGS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
  return next;
}

export function removeProductRatingOverride(
  productId: string,
): Record<string, ProductRatingOverride> {
  const current = readProductRatingOverrides();
  const next = { ...current };
  delete next[productId];
  try {
    window.localStorage.setItem(PRODUCT_RATINGS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
  return next;
}


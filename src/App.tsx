import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  Heart,
  Home as HomeIcon,
  LayoutGrid,
  Package,
  Search,
  SlidersHorizontal,
  User as UserIcon,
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
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { AboutPage } from './components/AboutPage';
import { AccountPage } from './components/AccountPage';
import {
  AdminPanel,
  type AdminResetLocalOptions,
  type AdminWorkspaceTab,
} from './components/AdminPanel';
import { CartCheckoutDrawer, type CartEntry } from './components/CartCheckoutDrawer';
import { ErrorBoundary } from './components/ErrorBoundary';
import { HomeHeroShowcase } from './components/HomeHeroShowcase';
import { Navbar, type NavPageId } from './components/Navbar';
import { OrdersPage } from './components/OrdersPage';
import { ProductCard } from './components/ProductCard';
import { ProductDetailModal } from './components/ProductDetailModal';
import { AuthProvider, useAuth } from './context/AuthContext';
import { STARTER_HERO_SLIDES, STARTER_PRODUCTS } from './data/starterProducts';
import {
  ProductFormModal,
  readCustomProducts,
  readProductPhotoOverrides,
  readProductPriceOverrides,
  readProductRatingOverrides,
  removeProductPhotoOverride,
  saveProductPhotoOverride,
  saveProductPriceOverride,
  saveProductRatingOverride,
  writeCustomProducts,
  type ProductPriceOverride,
  type ProductRatingOverride,
  type ProductSaveInput,
} from './features/catalog-manager';
import {
  buildDefaultHeroSlides,
  readStoredHeroSlides,
  sortHeroSlides,
  writeStoredHeroSlides,
} from './features/hero-manager/heroStorage';
import { db } from './firebase';
import { useRealtimeReviews } from './hooks/useRealtimeReviews';
import {
  DEFAULT_PARFUM_SIZE,
  getProductPriceRange,
  getProductRatingSummary,
  getProductStock,
  LIMITS,
  matchesCategoryFilter,
  normalizeParfumSize,
  sanitizeText,
  type HeroSlide,
  type OrderItem,
  type ParfumSize,
  type Product,
  type SortOption,
} from './types';

function makeCartKey(productId: string, size: ParfumSize): string {
  return `${productId}::${size}`;
}

function parseCartKey(key: string): { productId: string; size: ParfumSize } {
  const idx = key.lastIndexOf('::');
  if (idx === -1) {
    return { productId: key, size: DEFAULT_PARFUM_SIZE };
  }
  return {
    productId: key.slice(0, idx),
    size: normalizeParfumSize(key.slice(idx + 2)),
  };
}

function getCartTotalQtyForProduct(cart: Record<string, number>, productId: string): number {
  let total = 0;
  for (const [key, qty] of Object.entries(cart)) {
    if (parseCartKey(key).productId === productId) {
      total += Math.max(0, qty);
    }
  }
  return total;
}

const CATEGORY_FILTERS = [
  'Semua',
  'Pria',
  'Wanita',
  'Floral',
  'Woody',
  'Fresh',
  'Oriental',
  'Favorit',
] as const;

type CategoryFilter = (typeof CATEGORY_FILTERS)[number];

const CATEGORY_PAGE_META: Record<
  CategoryFilter,
  { kicker: string; title: string; subtitle: string; cardNote: string }
> = {
  Semua: {
    kicker: 'Full Collection',
    title: 'Semua Koleksi Parfum',
    subtitle:
      'Seluruh pilihan Eau de Parfum dan Extrait High Parfums untuk penggunaan harian maupun acara khusus.',
    cardNote: 'Seluruh koleksi aroma',
  },
  Pria: {
    kicker: 'Men Fragrance',
    title: 'Koleksi Parfum Pria',
    subtitle:
      'Aroma kayu, rempah hangat, dan kesegaran maskulin yang tegas serta tahan lama.',
    cardNote: 'Maskulin, segar & woody',
  },
  Wanita: {
    kicker: 'Women Fragrance',
    title: 'Koleksi Parfum Wanita',
    subtitle:
      'Sentuhan floral elegan, musky lembut, dan nuansa manis modern yang memikat.',
    cardNote: 'Floral, lembut & elegan',
  },
  Floral: {
    kicker: 'Scent Family · Floral',
    title: 'Koleksi Aroma Floral',
    subtitle:
      'Perpaduan kelopak mawar, melati, dan bunga putih yang lembut serta romantis.',
    cardNote: 'Mawar, melati & peony',
  },
  Woody: {
    kicker: 'Scent Family · Woody',
    title: 'Koleksi Aroma Woody',
    subtitle:
      'Karakter cedarwood, sandalwood, dan vetiver dengan kesan hangat serta dewasa.',
    cardNote: 'Cedar, cendana & amber',
  },
  Fresh: {
    kicker: 'Scent Family · Fresh',
    title: 'Koleksi Aroma Fresh',
    subtitle:
      'Kesegaran citrus, bergamot, dan neroli yang bersih dan ringan sepanjang hari.',
    cardNote: 'Citrus, bergamot & bersih',
  },
  Oriental: {
    kicker: 'Scent Family · Oriental',
    title: 'Koleksi Aroma Oriental',
    subtitle:
      'Kehangatan oud, amber, dan vanila eksotis dengan proyeksi yang kaya dan mewah.',
    cardNote: 'Oud, vanila & rempah',
  },
  Favorit: {
    kicker: 'Saved Selection',
    title: 'Parfum Favorit Anda',
    subtitle:
      'Daftar aroma pilihan yang telah Anda simpan untuk dipesan kembali kapan saja.',
    cardNote: 'Simpanan pilihan Anda',
  },
};

interface ParsedHashRoute {
  page: NavPageId;
  category?: CategoryFilter;
  adminTab?: AdminWorkspaceTab;
}

function parseHashRoute(hash: string): ParsedHashRoute {
  const clean = hash.replace(/^#\/?/, '').trim().toLowerCase();
  if (!clean) return { page: 'home' };
  if (clean === 'pesanan') return { page: 'orders' };
  if (clean === 'tentang') return { page: 'about' };
  if (clean === 'akun' || clean === 'profil' || clean === 'akun/pesanan') {
    return clean === 'akun/pesanan' ? { page: 'orders' } : { page: 'account' };
  }
  if (clean.startsWith('admin')) {
    const sub = clean.split('/')[1];
    const adminTab: AdminWorkspaceTab =
      sub === 'produk'
        ? 'catalog'
        : sub === 'beranda'
          ? 'beranda'
          : sub === 'ulasan'
            ? 'reviews'
            : sub === 'pesanan'
              ? 'orders'
              : 'dashboard';
    return { page: 'admin', adminTab };
  }
  if (clean.startsWith('kategori/')) {
    const slug = clean.slice('kategori/'.length);
    const matched = CATEGORY_FILTERS.find((c) => c.toLowerCase() === slug);
    return { page: 'category', category: matched ?? 'Semua' };
  }
  if (clean === 'produk' || clean === 'koleksi') {
    return { page: 'category', category: 'Semua' };
  }
  return { page: 'home' };
}

function buildHashRoute(
  page: NavPageId,
  category: CategoryFilter,
  adminTab: AdminWorkspaceTab,
): string {
  if (page === 'home') return '#/';
  if (page === 'orders') return '#/pesanan';
  if (page === 'about') return '#/tentang';
  if (page === 'account') return '#/akun';
  if (page === 'admin') {
    const tabSlug =
      adminTab === 'catalog'
        ? 'produk'
        : adminTab === 'beranda'
          ? 'beranda'
          : adminTab === 'reviews'
            ? 'ulasan'
            : adminTab === 'orders'
              ? 'pesanan'
              : 'dashboard';
    return `#/admin/${tabSlug}`;
  }
  return `#/kategori/${category.toLowerCase()}`;
}

const FAVORITES_STORAGE_KEY = 'high_parfums_favorites_v1';
const STOCK_STORAGE_KEY = 'high_parfums_stock_v1';

function readStoredFavorites(): Set<string> {
  try {
    const raw = window.localStorage.getItem(FAVORITES_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed)
      ? new Set(parsed.filter((id): id is string => typeof id === 'string'))
      : new Set();
  } catch {
    return new Set();
  }
}

function writeStoredFavorites(ids: Set<string>) {
  try {
    window.localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify([...ids]));
  } catch {
    // Ignore storage quota errors
  }
}

function readStoredStockOverrides(): Record<string, number> {
  try {
    const raw = window.localStorage.getItem(STOCK_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Record<string, number> = {};
    for (const [key, val] of Object.entries(parsed)) {
      if (typeof val === 'number' && Number.isFinite(val)) {
        out[key] = Math.max(0, Math.floor(val));
      }
    }
    return out;
  } catch {
    return {};
  }
}

function writeStoredStockOverrides(map: Record<string, number>) {
  try {
    window.localStorage.setItem(STOCK_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

function Storefront() {
  const { user, authReady, isAdmin, authLoading, authError, loginWithGoogle } =
    useAuth();

  const [firestoreProducts, setFirestoreProducts] = useState<Product[]>([]);
  const [productsLoaded, setProductsLoaded] = useState(false);
  const [customProducts, setCustomProducts] = useState<Product[]>(() => readCustomProducts());
  const [photoOverrides, setPhotoOverrides] = useState<Record<string, string>>(() =>
    readProductPhotoOverrides(),
  );
  const [priceOverrides, setPriceOverrides] = useState<Record<string, ProductPriceOverride>>(() =>
    readProductPriceOverrides(),
  );
  const [ratingOverrides, setRatingOverrides] = useState<Record<string, ProductRatingOverride>>(() =>
    readProductRatingOverrides(),
  );
  const initialRoute = useMemo(() => parseHashRoute(window.location.hash), []);
  const [activePage, setActivePage] = useState<NavPageId>(initialRoute.page);
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>(
    initialRoute.category ?? 'Semua',
  );
  const [sortOption, setSortOption] = useState<SortOption>('default');
  const [cart, setCart] = useState<Record<string, number>>({});
  const [cartOpen, setCartOpen] = useState(false);
  const [adminTab, setAdminTab] = useState<AdminWorkspaceTab>(
    initialRoute.adminTab ?? 'dashboard',
  );
  const [productFormOpen, setProductFormOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [favoriteIds, setFavoriteIds] = useState<Set<string>>(() => readStoredFavorites());
  const [favoriteBusy, setFavoriteBusy] = useState(false);
  const [stockOverrides, setStockOverrides] = useState<Record<string, number>>(() =>
    readStoredStockOverrides(),
  );
  const [showPromoBanner, setShowPromoBanner] = useState(true);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [firestoreHeroSlides, setFirestoreHeroSlides] = useState<HeroSlide[]>([]);
  const [heroSlidesUsingFirestore, setHeroSlidesUsingFirestore] = useState(false);
  const [localHeroSlides, setLocalHeroSlides] = useState<HeroSlide[]>(
    () => readStoredHeroSlides() ?? buildDefaultHeroSlides(),
  );

  const toastTimerRef = useRef<number | null>(null);
  const autoSeededRef = useRef(false);
  const autoSeededHeroRef = useRef(false);
  const syncedFavoritesUidRef = useRef<string | null>(null);

  const navigateTo = useCallback(
    (
      page: NavPageId,
      options?: {
        category?: CategoryFilter;
        adminTab?: AdminWorkspaceTab;
      },
    ) => {
      const nextCategory = options?.category ?? categoryFilter;
      const nextAdminTab = options?.adminTab ?? adminTab;
      if (options?.category) {
        setCategoryFilter(options.category);
      }
      if (options?.adminTab) {
        setAdminTab(options.adminTab);
      }
      setActivePage(page);
      const nextHash = buildHashRoute(page, nextCategory, nextAdminTab);
      if (window.location.hash !== nextHash) {
        window.history.pushState(null, '', nextHash);
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [categoryFilter, adminTab],
  );

  useEffect(() => {
    const onHashChange = () => {
      const parsed = parseHashRoute(window.location.hash);
      setActivePage(parsed.page);
      if (parsed.category) setCategoryFilter(parsed.category);
      if (parsed.adminTab) setAdminTab(parsed.adminTab);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const showToast = useCallback((message: string) => {
    setToastMessage(message);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
    }, 3000);
  }, []);

  const lastAuthErrorRef = useRef<string | null>(null);

  useEffect(() => {
    if (authError && authError !== lastAuthErrorRef.current) {
      lastAuthErrorRef.current = authError;
      showToast(authError);
    } else if (!authError) {
      lastAuthErrorRef.current = null;
    }
  }, [authError, showToast]);

  useEffect(() => {
    if (!isAdmin) {
      setProductFormOpen(false);
      setEditingProduct(null);
      if (activePage === 'admin') {
        setActivePage('home');
      }
    }
  }, [isAdmin, activePage]);

  useEffect(() => {
    const q = query(collection(db, 'products'), limit(50));
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const items = snapshot.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<Product, 'id'>),
        }));
        setFirestoreProducts(items);
        setProductsLoaded(true);

        if (snapshot.empty && isAdmin && !autoSeededRef.current) {
          autoSeededRef.current = true;
          const seedBatch = async (includeExtras: boolean) => {
            const batch = writeBatch(db);
            STARTER_PRODUCTS.forEach((item) => {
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
                doc(db, 'products', item.id),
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
          void seedBatch(true).catch(() =>
            seedBatch(false).catch((err) => {
              console.warn('Auto-seed produk gagal:', err);
            }),
          );
        }
      },
      (error) => {
        setProductsLoaded(true);
        console.warn('Gagal memuat katalog Firestore, menggunakan katalog bawaan:', error);
      },
    );

    return unsubscribe;
  }, [isAdmin]);

  useEffect(() => {
    if (!authReady || !user) {
      syncedFavoritesUidRef.current = null;
      return;
    }

    const q = query(
      collection(db, 'users', user.uid, 'favorites'),
      where('userId', '==', user.uid),
      limit(50),
    );
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        if (syncedFavoritesUidRef.current === user.uid) return;
        syncedFavoritesUidRef.current = user.uid;
        if (!snapshot.empty) {
          setFavoriteIds((prev) => {
            const next = new Set(prev);
            snapshot.docs.forEach((d) => next.add(d.id));
            writeStoredFavorites(next);
            return next;
          });
        }
      },
      (error) => {
        console.warn('Sinkronisasi favorit Firestore dilewati:', error);
      },
    );

    return unsubscribe;
  }, [authReady, user]);

  useEffect(() => {
    const q = query(collection(db, 'heroSlides'), limit(20));
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const items = sortHeroSlides(
          snapshot.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<HeroSlide, 'id'>),
          })),
        );
        setFirestoreHeroSlides(items);
        setHeroSlidesUsingFirestore(!snapshot.empty);

        if (snapshot.empty && isAdmin && !autoSeededHeroRef.current) {
          autoSeededHeroRef.current = true;
          const batch = writeBatch(db);
          STARTER_HERO_SLIDES.forEach((slide) => {
            batch.set(doc(db, 'heroSlides', slide.id), {
              title: sanitizeText(slide.title, LIMITS.MAX_HERO_TITLE_LENGTH),
              subtitle: sanitizeText(slide.subtitle, LIMITS.MAX_HERO_SUBTITLE_LENGTH),
              image: sanitizeText(slide.image, LIMITS.MAX_IMAGE_LENGTH),
              order: Math.max(0, Math.floor(slide.order)),
              active: Boolean(slide.active),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          });
          void batch.commit().catch((err) => {
            console.warn('Auto-seed heroSlides dilewati:', err);
          });
        }
      },
      (error) => {
        setHeroSlidesUsingFirestore(false);
        console.warn('Menggunakan daftar gambar beranda bawaan/lokal:', error);
      },
    );

    return unsubscribe;
  }, [isAdmin]);

  const baseCatalogProducts: Product[] = useMemo(() => {
    if (firestoreProducts.length > 0) return firestoreProducts;
    if (!productsLoaded) return STARTER_PRODUCTS;
    return isAdmin ? [] : STARTER_PRODUCTS;
  }, [firestoreProducts, productsLoaded, isAdmin]);

  const firestoreProductIds = useMemo(
    () => new Set(firestoreProducts.map((p) => p.id)),
    [firestoreProducts],
  );

  const catalogProducts: Product[] = useMemo(() => {
    const mergedMap = new Map<string, Product>();
    baseCatalogProducts.forEach((p) => {
      const priceOverride = priceOverrides[p.id];
      const ratingOverride = ratingOverrides[p.id];
      mergedMap.set(p.id, {
        ...p,
        price: priceOverride?.price ?? p.price,
        originalPrice: priceOverride?.originalPrice ?? p.originalPrice,
        sizePrices: priceOverride?.sizePrices ?? p.sizePrices,
        rating: ratingOverride?.rating ?? p.rating,
        reviews: ratingOverride?.reviews ?? p.reviews,
        image: photoOverrides[p.id] ?? p.image,
      });
    });
    customProducts.forEach((p) => {
      const existing = mergedMap.get(p.id);
      const priceOverride = priceOverrides[p.id];
      const ratingOverride = ratingOverrides[p.id];
      mergedMap.set(p.id, {
        ...(existing ?? p),
        ...p,
        price: priceOverride?.price ?? p.price,
        originalPrice: priceOverride?.originalPrice ?? p.originalPrice,
        sizePrices: priceOverride?.sizePrices ?? p.sizePrices ?? existing?.sizePrices,
        rating: ratingOverride?.rating ?? p.rating,
        reviews: ratingOverride?.reviews ?? p.reviews,
        image: photoOverrides[p.id] ?? p.image ?? existing?.image ?? '',
      });
    });
    return Array.from(mergedMap.values());
  }, [baseCatalogProducts, customProducts, photoOverrides, priceOverrides, ratingOverrides]);

  const catalogProductIds = useMemo(() => catalogProducts.map((p) => p.id), [catalogProducts]);
  const { reviewsByProduct, allReviews } = useRealtimeReviews(catalogProductIds);

  const activeSelectedProduct = useMemo(() => {
    if (!selectedProduct) return null;
    return catalogProducts.find((p) => p.id === selectedProduct.id) ?? selectedProduct;
  }, [catalogProducts, selectedProduct]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = catalogProducts.filter((p) => {
      const matchesSearch =
        !q ||
        `${p.name} ${p.category} ${p.desc}`.toLowerCase().includes(q);
      const matchesCategory =
        categoryFilter === 'Favorit'
          ? favoriteIds.has(p.id)
          : matchesCategoryFilter(p, categoryFilter);
      return matchesSearch && matchesCategory;
    });

    if (sortOption === 'sold') {
      return [...list].sort((a, b) => (b.sold || 0) - (a.sold || 0));
    }
    if (sortOption === 'rating') {
      return [...list].sort((a, b) => {
        const rA = getProductRatingSummary(a, reviewsByProduct[a.id] ?? []);
        const rB = getProductRatingSummary(b, reviewsByProduct[b.id] ?? []);
        return rB.rating - rA.rating || rB.totalReviews - rA.totalReviews;
      });
    }
    if (sortOption === 'price-low') {
      return [...list].sort(
        (a, b) => getProductPriceRange(a).minPrice - getProductPriceRange(b).minPrice,
      );
    }
    if (sortOption === 'price-high') {
      return [...list].sort(
        (a, b) => getProductPriceRange(b).minPrice - getProductPriceRange(a).minPrice,
      );
    }
    return list;
  }, [catalogProducts, searchQuery, categoryFilter, sortOption, favoriteIds, reviewsByProduct]);

  const cartEntries: CartEntry[] = useMemo(() => {
    const productById = new Map<string, Product>();
    catalogProducts.forEach((p) => productById.set(p.id, p));

    const entries: CartEntry[] = [];
    for (const [key, qty] of Object.entries(cart)) {
      if (qty <= 0) continue;
      const { productId, size } = parseCartKey(key);
      const product = productById.get(productId);
      if (product) {
        entries.push({ product, size, quantity: qty });
      }
    }
    return entries;
  }, [catalogProducts, cart]);

  const cartCount = useMemo(
    () => Object.values(cart).reduce((sum, qty) => sum + qty, 0),
    [cart],
  );

  const handleUpdateStockOverride = useCallback((productId: string, nextStock: number) => {
    const clean = Math.max(0, Math.floor(nextStock));
    setStockOverrides((prev) => {
      const next = { ...prev, [productId]: clean };
      writeStoredStockOverrides(next);
      return next;
    });
  }, []);

  const handleSavePhotoOverride = useCallback((productId: string, image: string) => {
    const next = saveProductPhotoOverride(productId, image);
    setPhotoOverrides(next);
  }, []);

  const handleRemovePhotoOverride = useCallback((productId: string) => {
    const next = removeProductPhotoOverride(productId);
    setPhotoOverrides(next);
  }, []);

  const handleSavePriceOverride = useCallback(
    (productId: string, override: ProductPriceOverride) => {
      const next = saveProductPriceOverride(productId, override);
      setPriceOverrides(next);
    },
    [],
  );

  const handleSaveRatingOverride = useCallback(
    (productId: string, override: ProductRatingOverride) => {
      const next = saveProductRatingOverride(productId, override);
      setRatingOverrides(next);
    },
    [],
  );

  const handleOpenUnifiedAdminMenu = useCallback(
    (targetTab: AdminWorkspaceTab = 'catalog') => {
      navigateTo('admin', { adminTab: targetTab });
    },
    [navigateTo],
  );

  const handleAdminTabChange = useCallback(
    (nextTab: AdminWorkspaceTab) => {
      setAdminTab(nextTab);
      const nextHash = buildHashRoute('admin', categoryFilter, nextTab);
      if (window.location.hash !== nextHash) {
        window.history.replaceState(null, '', nextHash);
      }
    },
    [categoryFilter],
  );

  const handleResetLocalStoreData = useCallback((options: AdminResetLocalOptions) => {
    if (options.resetRatings) {
      try {
        window.localStorage.removeItem('high_parfums_product_ratings_v1');
      } catch {
        // Ignore storage error
      }
      setRatingOverrides({});
    }
    if (options.resetCatalogAndHero) {
      try {
        window.localStorage.removeItem('high_parfums_custom_products_v1');
        window.localStorage.removeItem('high_parfums_product_photos_v1');
        window.localStorage.removeItem('high_parfums_product_prices_v1');
        window.localStorage.removeItem('high_parfums_stock_v1');
        window.localStorage.removeItem('high_parfums_hero_slides_v1');
      } catch {
        // Ignore storage error
      }
      setCustomProducts([]);
      setPhotoOverrides({});
      setPriceOverrides({});
      setStockOverrides({});
      setLocalHeroSlides(buildDefaultHeroSlides());
      setCart({});
    }
  }, []);

  const handleSaveLocalProduct = useCallback((input: ProductSaveInput): string => {
    const id =
      input.id ||
      `local-${input.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 28) || 'parfum'}-${Date.now().toString(36)}`;

    const nextProduct: Product = {
      id,
      name: input.name,
      category: input.category,
      price: input.price,
      originalPrice: input.originalPrice,
      sizePrices: input.sizePrices,
      stock: input.stock,
      sold: input.sold,
      tag: input.tag,
      image: input.image,
      desc: input.desc,
      rating: input.rating,
      reviews: input.reviews,
    };

    setCustomProducts((prev) => {
      const idx = prev.findIndex((p) => p.id === id);
      const next =
        idx >= 0
          ? prev.map((item, i) => (i === idx ? nextProduct : item))
          : [nextProduct, ...prev];
      writeCustomProducts(next);
      return next;
    });

    return id;
  }, []);

  const handleDeleteLocalProduct = useCallback((productId: string) => {
    setCustomProducts((prev) => {
      const next = prev.filter((p) => p.id !== productId);
      writeCustomProducts(next);
      return next;
    });
  }, []);

  const handleOpenAddProduct = useCallback(() => {
    if (!isAdmin) {
      showToast('Fitur tambah produk hanya untuk akun admin.');
      return;
    }
    setEditingProduct(null);
    setProductFormOpen(true);
  }, [isAdmin, showToast]);

  const handleOpenEditProduct = useCallback(
    (product: Product) => {
      if (!isAdmin) {
        showToast('Fitur edit produk hanya untuk akun admin.');
        return;
      }
      setEditingProduct(product);
      setProductFormOpen(true);
    },
    [isAdmin, showToast],
  );

  const handleSelectCategoryPage = useCallback(
    (category: CategoryFilter) => {
      setSearchQuery('');
      navigateTo('category', { category });
    },
    [navigateTo],
  );

  const handleAddToCart = (
    product: Product,
    quantity = 1,
    size: ParfumSize = DEFAULT_PARFUM_SIZE,
  ) => {
    const availableStock = getProductStock(product, stockOverrides);
    if (availableStock <= 0) {
      showToast(`Maaf, stok ${product.name} sedang habis (0) sehingga tidak dapat dipesan.`);
      return;
    }

    const totalForProduct = getCartTotalQtyForProduct(cart, product.id);
    if (totalForProduct >= availableStock) {
      showToast(`Jumlah di keranjang sudah mencapai batas stok (${availableStock} botol).`);
      return;
    }

    const remainingStock = availableStock - totalForProduct;
    const safeAddQty = Math.max(1, Math.min(remainingStock, Math.floor(quantity)));
    const cartKey = makeCartKey(product.id, size);
    const currentSizeQty = cart[cartKey] ?? 0;

    setCart((prev) => ({
      ...prev,
      [cartKey]: currentSizeQty + safeAddQty,
    }));
    showToast(`${product.name} ${size} (${safeAddQty}) ditambahkan ke keranjang belanja.`);
  };

  const handleOrderNow = (
    product: Product,
    quantity = 1,
    size: ParfumSize = DEFAULT_PARFUM_SIZE,
  ) => {
    const availableStock = getProductStock(product, stockOverrides);
    if (availableStock <= 0) {
      showToast(`Maaf, stok ${product.name} sedang habis (0) sehingga tidak dapat dipesan.`);
      return;
    }

    const totalForProduct = getCartTotalQtyForProduct(cart, product.id);
    const remainingStock = Math.max(0, availableStock - totalForProduct);
    const safeAddQty = Math.max(0, Math.min(remainingStock, Math.floor(quantity)));
    const cartKey = makeCartKey(product.id, size);

    if (safeAddQty > 0) {
      setCart((prev) => ({
        ...prev,
        [cartKey]: (prev[cartKey] ?? 0) + safeAddQty,
      }));
    } else if ((cart[cartKey] ?? 0) === 0) {
      showToast(`Jumlah di keranjang sudah mencapai batas stok (${availableStock} botol).`);
    }
    setSelectedProduct(null);
    setCartOpen(true);
  };

  const handleToggleFavorite = async (product: Product) => {
    const alreadyFavorited = favoriteIds.has(product.id);
    const nextFavorites = new Set(favoriteIds);
    if (alreadyFavorited) {
      nextFavorites.delete(product.id);
    } else {
      nextFavorites.add(product.id);
    }
    setFavoriteIds(nextFavorites);
    writeStoredFavorites(nextFavorites);
    showToast(
      alreadyFavorited
        ? `${product.name} dihapus dari favorit.`
        : `${product.name} ditambahkan ke favorit.`,
    );

    if (!user || !user.emailVerified) {
      return;
    }

    setFavoriteBusy(true);
    try {
      const favRef = doc(db, 'users', user.uid, 'favorites', product.id);
      if (alreadyFavorited) {
        await deleteDoc(favRef);
      } else {
        await setDoc(favRef, {
          userId: user.uid,
          productId: product.id,
          createdAt: serverTimestamp(),
        });
      }
    } catch (error) {
      console.warn('Gagal menyinkronkan favorit ke Firestore:', error);
    } finally {
      setFavoriteBusy(false);
    }
  };

  const handleUpdateQty = (productId: string, size: ParfumSize, delta: number) => {
    const product = catalogProducts.find((p) => p.id === productId);
    const availableStock = product ? getProductStock(product, stockOverrides) : 99;
    const cartKey = makeCartKey(productId, size);

    setCart((prev) => {
      const currentSizeQty = prev[cartKey] ?? 0;
      const nextSizeQty = currentSizeQty + delta;
      if (nextSizeQty <= 0) {
        const copy = { ...prev };
        delete copy[cartKey];
        return copy;
      }
      const totalOthers = getCartTotalQtyForProduct(prev, productId) - currentSizeQty;
      if (delta > 0 && totalOthers + nextSizeQty > availableStock) {
        showToast(`Stok tersisa hanya ${availableStock} botol.`);
        const clamped = Math.max(0, availableStock - totalOthers);
        if (clamped <= 0) {
          const copy = { ...prev };
          delete copy[cartKey];
          return copy;
        }
        return { ...prev, [cartKey]: clamped };
      }
      return { ...prev, [cartKey]: nextSizeQty };
    });
  };

  const handleRemoveItem = (productId: string, size: ParfumSize) => {
    const cartKey = makeCartKey(productId, size);
    setCart((prev) => {
      const copy = { ...prev };
      delete copy[cartKey];
      return copy;
    });
  };

  const handleOrderSuccess = (_orderId: string, orderedItems: OrderItem[]) => {
    setCart({});
    setStockOverrides((prev) => {
      const next = { ...prev };
      orderedItems.forEach((item) => {
        const product = catalogProducts.find((p) => p.id === item.productId);
        const currentStock = product
          ? getProductStock(product, prev)
          : prev[item.productId] ?? 15;
        const updatedStock = Math.max(0, currentStock - Math.max(1, item.quantity));
        next[item.productId] = updatedStock;

        if (isAdmin && firestoreProducts.some((fp) => fp.id === item.productId)) {
          void updateDoc(doc(db, 'products', item.productId), {
            stock: updatedStock,
            sold: Math.floor((product?.sold ?? 0) + item.quantity),
            updatedAt: serverTimestamp(),
          }).catch(() => {
            // Firestore stock update is best-effort
          });
        }
      });
      writeStoredStockOverrides(next);
      return next;
    });
  };

  const activeHeroSlides = useMemo(() => {
    if (firestoreHeroSlides.length > 0) return sortHeroSlides(firestoreHeroSlides);
    return sortHeroSlides(localHeroSlides);
  }, [firestoreHeroSlides, localHeroSlides]);

  const handleSaveLocalHeroSlides = useCallback((nextSlides: HeroSlide[]) => {
    const sorted = sortHeroSlides(nextSlides);
    setLocalHeroSlides(sorted);
    writeStoredHeroSlides(sorted);
  }, []);

  const featuredProducts = useMemo(() => {
    return [...catalogProducts].sort((a, b) => (b.sold || 0) - (a.sold || 0)).slice(0, 3);
  }, [catalogProducts]);

  const activeCategoryMeta = CATEGORY_PAGE_META[categoryFilter];

  return (
    <div id="top" className="min-h-screen flex flex-col bg-[#fafaf8] text-[#181514] pb-16 md:pb-0">
      {showPromoBanner && (
        <div className="bg-[#181514] text-[#f3efe8] px-4 h-9 text-[11px] tracking-[0.12em] flex items-center justify-center relative">
          <span className="text-center truncate pr-8">
            Complimentary delivery untuk pembelian tertentu · Discover your signature scent
          </span>
          <button
            type="button"
            onClick={() => setShowPromoBanner(false)}
            className="absolute right-2 min-w-[36px] min-h-[36px] flex items-center justify-center text-[#c9ab81] hover:text-white cursor-pointer"
            aria-label="Tutup pengumuman"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <Navbar
        isAdmin={isAdmin}
        cartCount={cartCount}
        activePage={activePage}
        activeCategory={categoryFilter}
        onNavigateHome={() => navigateTo('home')}
        onSelectCategory={handleSelectCategoryPage}
        onNavigateOrders={() => navigateTo('orders')}
        onNavigateAbout={() => navigateTo('about')}
        onNavigateAccount={() => navigateTo('account')}
        onNavigateAdmin={() => handleOpenUnifiedAdminMenu('dashboard')}
        onOpenCart={() => setCartOpen(true)}
      />

      <main className="max-w-[1200px] w-full mx-auto px-4 sm:px-6 pb-16 flex-1">
        {activePage === 'home' && (
          <div className="space-y-12 sm:space-y-16 mt-3 sm:mt-5">
            <HomeHeroShowcase
              slides={activeHeroSlides}
              isAdmin={isAdmin}
              onExploreCatalog={() => handleSelectCategoryPage('Semua')}
              onNavigateAbout={() => navigateTo('about')}
              onManageHeroSlides={() => handleOpenUnifiedAdminMenu('beranda')}
            />

            <section className="space-y-5">
              <div className="flex items-end justify-between gap-4 pb-3 border-b border-[#e8e4dc]">
                <div>
                  <p className="text-[11px] uppercase tracking-[0.22em] text-[#8f6c43] font-semibold">
                    Signature Picks
                  </p>
                  <h2 className="font-serif text-2xl sm:text-3xl text-[#181514] mt-1">
                    Paling diminati pelanggan
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => handleSelectCategoryPage('Semua')}
                  className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 bg-[#181514] hover:bg-[#5c2b35] text-white text-xs font-semibold rounded-xl transition-colors cursor-pointer whitespace-nowrap"
                >
                  <span>Lihat Semua</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6">
                {featuredProducts.map((product) => (
                  <ProductCard
                    key={product.id}
                    product={product}
                    stock={getProductStock(product, stockOverrides)}
                    liveReviews={reviewsByProduct[product.id] ?? []}
                    isFavorite={favoriteIds.has(product.id)}
                    onSelectProduct={setSelectedProduct}
                    onToggleFavorite={(item) => void handleToggleFavorite(item)}
                  />
                ))}
              </div>
            </section>

            <section className="bg-[#f3f1ed] border border-[#e4e0d8] rounded-3xl p-6 sm:p-10 grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
              <div className="lg:col-span-8 space-y-3">
                <p className="text-[11px] uppercase tracking-[0.2em] text-[#8f6c43] font-semibold">
                  Tentang High Parfums
                </p>
                <h2 className="font-serif text-2xl sm:text-3xl text-[#181514] text-balance">
                  Kurasi wewangian elegan dengan pengemasan berlapis aman
                </h2>
                <p className="text-xs sm:text-sm text-[#5b554f] max-w-2xl leading-relaxed">
                  Setiap botol dikurasi berdasarkan karakter aroma dan ketahanannya, dikemas berlapis bubble wrap tebal, dan didukung pembayaran praktis via Midtrans maupun DANA.
                </p>
              </div>

              <div className="lg:col-span-4 flex lg:justify-end">
                <button
                  type="button"
                  onClick={() => navigateTo('about')}
                  className="min-h-[44px] inline-flex items-center gap-2 px-5 py-3 bg-[#181514] hover:bg-[#5c2b35] text-white text-xs font-semibold rounded-xl transition-colors cursor-pointer whitespace-nowrap"
                >
                  <span>Baca Selengkapnya</span>
                  <ArrowUpRight className="w-4 h-4" />
                </button>
              </div>
            </section>
          </div>
        )}

        {activePage === 'category' && (
          <section id="produk" className="py-4 sm:py-6 space-y-6">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-4 border-b border-[#e8e4dc]">
              <div className="space-y-1.5">
                <div className="flex items-center gap-2 text-xs text-[#6b655f]">
                  <button
                    type="button"
                    onClick={() => navigateTo('home')}
                    className="inline-flex items-center gap-1 hover:text-[#181514] cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>Beranda</span>
                  </button>
                  <span aria-hidden="true">/</span>
                  <span>Kategori</span>
                  <span aria-hidden="true">/</span>
                  <span className="text-[#8f6c43] font-semibold">{categoryFilter}</span>
                </div>
                <p className="text-[11px] uppercase tracking-[0.2em] text-[#8f6c43] font-semibold pt-1">
                  {activeCategoryMeta.kicker}
                </p>
                <h1 className="font-serif text-3xl sm:text-4xl text-[#181514]">
                  {activeCategoryMeta.title}
                </h1>
                <p className="text-xs sm:text-sm text-[#6b655f] max-w-2xl">
                  {activeCategoryMeta.subtitle}
                </p>
              </div>

              {isAdmin && (
                <button
                  type="button"
                  onClick={() => handleOpenUnifiedAdminMenu('catalog')}
                  className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2.5 bg-[#181514] hover:bg-[#5c2b35] text-white text-xs font-semibold rounded-xl transition-colors cursor-pointer whitespace-nowrap self-start md:self-auto shrink-0"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5 text-[#c9ab81]" />
                  <span>Kelola Produk & Penjualan</span>
                </button>
              )}
            </div>

            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-[#e8e4dc]">
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar -mx-4 px-4 sm:mx-0 sm:px-0 sm:flex-wrap">
                {CATEGORY_FILTERS.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => handleSelectCategoryPage(cat)}
                    className={`min-h-[40px] px-3.5 py-2 text-xs font-semibold rounded-xl transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      categoryFilter === cat
                        ? 'bg-[#181514] text-white'
                        : 'bg-white text-[#5b554f] border border-[#e4e0d8] hover:text-[#181514]'
                    }`}
                  >
                    {cat === 'Favorit' && favoriteIds.size > 0
                      ? `Favorit (${favoriteIds.size})`
                      : cat}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:flex items-center gap-2.5">
                <div className="relative">
                  <Search className="w-4 h-4 text-[#787169] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={`Cari di ${categoryFilter}...`}
                    className="w-full sm:w-56 min-h-[44px] pl-10 pr-3.5 py-2 text-base sm:text-xs bg-white border border-[#e4e0d8] rounded-xl focus:outline-none focus:border-[#5c2b35]"
                  />
                </div>

                <select
                  value={sortOption}
                  onChange={(e) => setSortOption(e.target.value as SortOption)}
                  aria-label="Urutkan produk"
                  className="w-full sm:w-auto min-h-[44px] px-3.5 py-2 text-base sm:text-xs bg-white border border-[#e4e0d8] rounded-xl text-[#3f3a36] focus:outline-none focus:border-[#5c2b35]"
                >
                  <option value="default">Urutkan produk</option>
                  <option value="sold">Paling banyak terjual</option>
                  <option value="rating">Rating tertinggi</option>
                  <option value="price-low">Harga terendah</option>
                  <option value="price-high">Harga tertinggi</option>
                </select>
              </div>
            </div>

            <div className="flex items-center justify-between text-xs text-[#6b655f] tabular-nums">
              <span>{filteredProducts.length} produk pada halaman {categoryFilter}</span>
              {categoryFilter !== 'Semua' && (
                <button
                  type="button"
                  onClick={() => handleSelectCategoryPage('Semua')}
                  className="font-semibold text-[#5c2b35] hover:underline cursor-pointer"
                >
                  Lihat semua kategori
                </button>
              )}
            </div>

            {filteredProducts.length === 0 ? (
              <div className="bg-white border border-[#e4e0d8] rounded-2xl p-8 sm:p-10 text-center space-y-3">
                <p className="font-serif text-2xl text-[#181514]">
                  {categoryFilter === 'Favorit'
                    ? 'Belum ada parfum favorit'
                    : 'Produk tidak ditemukan'}
                </p>
                <p className="text-xs text-[#6b655f]">
                  {categoryFilter === 'Favorit'
                    ? 'Ketuk ikon hati pada kartu parfum untuk menyimpannya di halaman ini.'
                    : 'Coba ubah kata kunci pencarian atau pilih kategori aroma lain.'}
                </p>
                <button
                  type="button"
                  onClick={() => handleSelectCategoryPage('Semua')}
                  className="min-h-[42px] inline-flex items-center px-5 py-2 bg-[#181514] hover:bg-[#5c2b35] text-white text-xs font-semibold rounded-xl transition-colors cursor-pointer"
                >
                  Jelajahi Semua Koleksi
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6">
                {filteredProducts.map((product) => (
                  <ProductCard
                    key={product.id}
                    product={product}
                    stock={getProductStock(product, stockOverrides)}
                    liveReviews={reviewsByProduct[product.id] ?? []}
                    isFavorite={favoriteIds.has(product.id)}
                    onSelectProduct={setSelectedProduct}
                    onToggleFavorite={(item) => void handleToggleFavorite(item)}
                  />
                ))}
              </div>
            )}
          </section>
        )}

        {activePage === 'orders' && (
          <OrdersPage
            products={catalogProducts}
            onBackToStore={() => navigateTo('home')}
            onExploreCatalog={() => handleSelectCategoryPage('Semua')}
            onShowToast={showToast}
          />
        )}

        {activePage === 'about' && (
          <AboutPage
            onBackHome={() => navigateTo('home')}
            onSelectCategory={handleSelectCategoryPage}
          />
        )}

        {activePage === 'account' && (
          <AccountPage
            onBackToStore={() => navigateTo('home')}
            onOpenOrders={() => navigateTo('orders')}
            onShowToast={showToast}
          />
        )}

        {activePage === 'admin' &&
          (isAdmin ? (
            <AdminPanel
              products={catalogProducts}
              firestoreProductIds={firestoreProductIds}
              stockMap={stockOverrides}
              photoMap={photoOverrides}
              heroSlides={activeHeroSlides}
              heroSlidesUsingFirestore={heroSlidesUsingFirestore}
              reviewsByProduct={reviewsByProduct}
              allReviews={allReviews}
              activeTab={adminTab}
              onChangeTab={handleAdminTabChange}
              onSaveLocalHeroSlides={handleSaveLocalHeroSlides}
              onUpdateStock={handleUpdateStockOverride}
              onDeleteLocalProduct={handleDeleteLocalProduct}
              onRemovePhotoOverride={handleRemovePhotoOverride}
              onOpenAddProduct={handleOpenAddProduct}
              onOpenEditProduct={handleOpenEditProduct}
              onResetLocalStoreData={handleResetLocalStoreData}
              onBackToStore={() => navigateTo('home')}
              onShowToast={showToast}
            />
          ) : (
            <div className="max-w-lg mx-auto my-10 bg-white border border-[#e4e0d8] rounded-2xl p-6 sm:p-8 text-center space-y-4">
              <h1 className="font-serif text-2xl text-[#181514]">
                Halaman Khusus Admin
              </h1>
              <p className="text-xs sm:text-sm text-[#6b655f]">
                Masuk menggunakan akun admin terdaftar untuk mengelola katalog produk, ulasan pelanggan, dan dasbor penjualan.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={() => navigateTo('home')}
                  className="min-h-[42px] px-4 py-2 bg-[#f3f1ed] hover:bg-[#e7e3db] text-[#181514] text-xs font-semibold rounded-xl cursor-pointer"
                >
                  Kembali ke Beranda
                </button>
                {!user && (
                  <button
                    type="button"
                    disabled={authLoading}
                    onClick={() => void loginWithGoogle()}
                    className="min-h-[42px] px-4 py-2 bg-[#181514] hover:bg-[#5c2b35] text-white text-xs font-semibold rounded-xl cursor-pointer disabled:opacity-50"
                  >
                    {authLoading ? 'Menghubungkan...' : 'Masuk Google'}
                  </button>
                )}
              </div>
            </div>
          ))}
      </main>

      <footer className="bg-[#181514] text-[#e8e2d9] py-10 px-4 sm:px-6 text-center">
        <div className="max-w-[1200px] mx-auto space-y-2">
          <p className="font-serif text-2xl font-bold tracking-[0.14em]">
            High Parfums
          </p>
          <p className="text-xs text-[#a9a196]">
            Find a scent that feels like you. © 2026 High Parfums
          </p>
        </div>
      </footer>

      {/* Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Navigasi cepat mobile"
        className="md:hidden fixed bottom-0 left-0 right-0 z-30 h-14 bg-[#fafaf8]/95 backdrop-blur-md border-t border-[#e4e0d8] grid grid-cols-5 items-center pb-[env(safe-area-inset-bottom)]"
      >
        <button
          type="button"
          onClick={() => navigateTo('home')}
          className={`h-full flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
            activePage === 'home' ? 'text-[#5c2b35]' : 'text-[#787169]'
          }`}
        >
          <HomeIcon className="w-[18px] h-[18px]" />
          <span className="text-[10px] font-semibold">Beranda</span>
        </button>

        <button
          type="button"
          onClick={() => handleSelectCategoryPage('Semua')}
          className={`h-full flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
            activePage === 'category' && categoryFilter !== 'Favorit'
              ? 'text-[#5c2b35]'
              : 'text-[#787169]'
          }`}
        >
          <LayoutGrid className="w-[18px] h-[18px]" />
          <span className="text-[10px] font-semibold">Koleksi</span>
        </button>

        <button
          type="button"
          onClick={() => navigateTo('orders')}
          className={`h-full flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
            activePage === 'orders' ? 'text-[#5c2b35]' : 'text-[#787169]'
          }`}
        >
          <Package className="w-[18px] h-[18px]" />
          <span className="text-[10px] font-semibold">Pesanan</span>
        </button>

        {isAdmin ? (
          <button
            type="button"
            onClick={() => handleOpenUnifiedAdminMenu('dashboard')}
            className={`h-full flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
              activePage === 'admin' ? 'text-[#5c2b35]' : 'text-[#787169]'
            }`}
          >
            <SlidersHorizontal className="w-[18px] h-[18px]" />
            <span className="text-[10px] font-semibold">Admin</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => handleSelectCategoryPage('Favorit')}
            className={`h-full flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
              activePage === 'category' && categoryFilter === 'Favorit'
                ? 'text-[#5c2b35]'
                : 'text-[#787169]'
            }`}
          >
            <Heart
              className={`w-[18px] h-[18px] ${
                activePage === 'category' && categoryFilter === 'Favorit' ? 'fill-[#5c2b35]' : ''
              }`}
            />
            <span className="text-[10px] font-semibold">Favorit</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => navigateTo('account')}
          className={`h-full flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
            activePage === 'account' ? 'text-[#5c2b35]' : 'text-[#787169]'
          }`}
        >
          <UserIcon className="w-[18px] h-[18px]" />
          <span className="text-[10px] font-semibold">Profil</span>
        </button>
      </nav>

      <ProductDetailModal
        product={activeSelectedProduct}
        stock={activeSelectedProduct ? getProductStock(activeSelectedProduct, stockOverrides) : 0}
        isFavorite={activeSelectedProduct ? favoriteIds.has(activeSelectedProduct.id) : false}
        favoriteBusy={favoriteBusy}
        onClose={() => setSelectedProduct(null)}
        onAddToCart={handleAddToCart}
        onOrderNow={handleOrderNow}
        onToggleFavorite={handleToggleFavorite}
        onShowToast={showToast}
      />

      <CartCheckoutDrawer
        open={cartOpen}
        items={cartEntries}
        stockMap={stockOverrides}
        onClose={() => setCartOpen(false)}
        onUpdateQty={handleUpdateQty}
        onRemoveItem={handleRemoveItem}
        onOrderSuccess={handleOrderSuccess}
        onViewOrders={() => navigateTo('orders')}
        onShowToast={showToast}
      />

      {isAdmin && (
        <ProductFormModal
          open={productFormOpen}
          initialProduct={editingProduct}
          stockMap={stockOverrides}
          photoMap={photoOverrides}
          liveReviews={editingProduct ? reviewsByProduct[editingProduct.id] ?? [] : []}
          onClose={() => setProductFormOpen(false)}
          onUpdateStock={handleUpdateStockOverride}
          onSavePhotoOverride={handleSavePhotoOverride}
          onRemovePhotoOverride={handleRemovePhotoOverride}
          onSavePriceOverride={handleSavePriceOverride}
          onSaveRatingOverride={handleSaveRatingOverride}
          onSaveLocalProduct={handleSaveLocalProduct}
          onShowToast={showToast}
        />
      )}

      {toastMessage && (
        <div
          role="status"
          className="fixed bottom-18 md:bottom-6 left-1/2 -translate-x-1/2 z-50 bg-[#181514] text-white px-5 py-2.5 rounded-xl text-xs font-medium shadow-lg max-w-[90vw] text-center"
        >
          {toastMessage}
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <Storefront />
      </AuthProvider>
    </ErrorBoundary>
  );
}

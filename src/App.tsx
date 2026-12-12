import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Heart,
  LayoutGrid,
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
import { AccountDrawer } from './components/AccountDrawer';
import { AdminPanel, type AdminWorkspaceTab } from './components/AdminPanel';
import { CartCheckoutDrawer, type CartEntry } from './components/CartCheckoutDrawer';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Navbar } from './components/Navbar';
import { ProductCard } from './components/ProductCard';
import { ProductDetailModal } from './components/ProductDetailModal';
import { AuthProvider, useAuth } from './context/AuthContext';
import { HERO_IMAGE_PATH, STARTER_PRODUCTS } from './data/starterProducts';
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
import { db } from './firebase';
import { useRealtimeReviews } from './hooks/useRealtimeReviews';
import {
  getProductRatingSummary,
  getProductStock,
  LIMITS,
  matchesCategoryFilter,
  sanitizeText,
  type OrderItem,
  type Product,
  type SortOption,
} from './types';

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
  const { user, profile, authReady, isAdmin, authError, loginWithGoogle, clearAuthError } =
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
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<(typeof CATEGORY_FILTERS)[number]>('Semua');
  const [sortOption, setSortOption] = useState<SortOption>('default');
  const [cart, setCart] = useState<Record<string, number>>({});
  const [cartOpen, setCartOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [adminTab, setAdminTab] = useState<AdminWorkspaceTab>('dashboard');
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
  const [heroImgFailed, setHeroImgFailed] = useState(false);

  const toastTimerRef = useRef<number | null>(null);
  const autoSeededRef = useRef(false);
  const syncedFavoritesUidRef = useRef<string | null>(null);

  const showToast = useCallback((message: string) => {
    setToastMessage(message);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
    }, 3000);
  }, []);

  useEffect(() => {
    if (authError) {
      showToast(authError);
      clearAuthError();
    }
  }, [authError, clearAuthError, showToast]);

  useEffect(() => {
    if (!isAdmin) {
      setProductFormOpen(false);
      setEditingProduct(null);
    }
  }, [isAdmin]);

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
      return [...list].sort((a, b) => a.price - b.price);
    }
    if (sortOption === 'price-high') {
      return [...list].sort((a, b) => b.price - a.price);
    }
    return list;
  }, [catalogProducts, searchQuery, categoryFilter, sortOption, favoriteIds, reviewsByProduct]);

  const cartEntries: CartEntry[] = useMemo(() => {
    return catalogProducts
      .filter((p) => (cart[p.id] ?? 0) > 0)
      .map((p) => ({ product: p, quantity: cart[p.id] }));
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

  const handleOpenUnifiedAdminMenu = useCallback((targetTab: AdminWorkspaceTab = 'catalog') => {
    setAdminTab(targetTab);
    const el = document.getElementById('admin');
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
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

  const handleSelectNavbarCategory = useCallback(
    (category: 'Semua' | 'Pria' | 'Wanita') => {
      setCategoryFilter(category);
      const el = document.getElementById('produk');
      el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    },
    [],
  );

  const handleAddToCart = (product: Product, quantity = 1) => {
    const availableStock = getProductStock(product, stockOverrides);
    if (availableStock <= 0) {
      showToast(`Maaf, stok ${product.name} sedang habis (0) sehingga tidak dapat dipesan.`);
      return;
    }

    const currentQty = cart[product.id] ?? 0;
    if (currentQty >= availableStock) {
      showToast(`Jumlah di keranjang sudah mencapai batas stok (${availableStock} botol).`);
      return;
    }

    const safeQty = Math.max(1, Math.min(availableStock, Math.floor(quantity)));
    const nextQty = Math.min(availableStock, currentQty + safeQty);
    setCart((prev) => ({
      ...prev,
      [product.id]: nextQty,
    }));
    showToast(`${product.name} (${nextQty - currentQty}) ditambahkan ke keranjang belanja.`);
  };

  const handleOrderNow = (product: Product, quantity = 1) => {
    const availableStock = getProductStock(product, stockOverrides);
    if (availableStock <= 0) {
      showToast(`Maaf, stok ${product.name} sedang habis (0) sehingga tidak dapat dipesan.`);
      return;
    }

    const currentQty = cart[product.id] ?? 0;
    const safeQty = Math.max(1, Math.min(availableStock, Math.floor(quantity)));
    const nextQty = Math.min(availableStock, currentQty + safeQty);
    setCart((prev) => ({
      ...prev,
      [product.id]: nextQty,
    }));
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

  const handleUpdateQty = (productId: string, delta: number) => {
    const product = catalogProducts.find((p) => p.id === productId);
    const availableStock = product ? getProductStock(product, stockOverrides) : 99;

    setCart((prev) => {
      const nextQty = (prev[productId] ?? 0) + delta;
      if (nextQty <= 0) {
        const copy = { ...prev };
        delete copy[productId];
        return copy;
      }
      if (delta > 0 && nextQty > availableStock) {
        showToast(`Stok tersisa hanya ${availableStock} botol.`);
        return { ...prev, [productId]: Math.max(1, availableStock) };
      }
      return { ...prev, [productId]: nextQty };
    });
  };

  const handleRemoveItem = (productId: string) => {
    setCart((prev) => {
      const copy = { ...prev };
      delete copy[productId];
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

  const displayName =
    profile?.displayName ||
    user?.displayName ||
    user?.email?.split('@')[0] ||
    'Akun Saya';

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
        onOpenAccount={() => setAccountOpen(true)}
        onOpenCart={() => setCartOpen(true)}
        onSelectCategory={handleSelectNavbarCategory}
      />

      <div className="max-w-[1200px] w-full mx-auto px-4 sm:px-6 pt-3 flex items-center justify-between gap-3 text-xs text-[#6b655f]">
        {!authReady ? (
          <span>Memeriksa sesi...</span>
        ) : user ? (
          <div className="flex items-center gap-2 min-w-0">
            {user.photoURL ? (
              <img
                src={user.photoURL}
                alt={displayName}
                referrerPolicy="no-referrer"
                className="w-5 h-5 rounded-full object-cover border border-[#ded9cf] shrink-0"
              />
            ) : (
              <span className="w-5 h-5 rounded-full bg-[#181514] text-white text-[10px] font-semibold flex items-center justify-center shrink-0">
                {displayName[0]?.toUpperCase() || 'U'}
              </span>
            )}
            <span className="truncate">
              <strong className="font-semibold text-[#181514]">{displayName}</strong>
              {isAdmin ? ' · Admin' : ''}
            </span>
          </div>
        ) : (
          <span className="truncate">Masuk untuk menyimpan alamat & pesanan.</span>
        )}
        <button
          type="button"
          onClick={() => (user ? setAccountOpen(true) : void loginWithGoogle())}
          className="px-3 py-1.5 rounded-lg bg-white border border-[#e4e0d8] hover:border-[#5c2b35] font-semibold text-[#181514] hover:text-[#5c2b35] transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          {user ? 'Profil Saya' : 'Masuk Google'}
        </button>
      </div>

      <section className="max-w-[1200px] w-full mx-auto px-4 sm:px-6 mt-3 sm:mt-5">
        <div className="rounded-2xl overflow-hidden bg-[#1b1716] text-white grid grid-cols-1 lg:grid-cols-12 items-stretch">
          <div className="lg:col-span-6 p-6 sm:p-10 lg:p-14 flex flex-col justify-center order-2 lg:order-1">
            <p className="text-[11px] uppercase tracking-[0.22em] text-[#c9ab81] font-semibold">
              The Art of Fragrance
            </p>
            <h1 className="font-serif text-[2.15rem] sm:text-5xl lg:text-[56px] leading-[1.06] mt-3 text-balance font-normal">
              Wangi yang bercerita tentangmu.
            </h1>
            <p className="text-sm sm:text-[15px] text-[#dcd6ce] leading-relaxed mt-4 max-w-md">
              Koleksi parfum terkurasi untuk pria dan wanita dengan karakter elegan untuk setiap suasana.
            </p>
            <div className="mt-6 flex flex-wrap items-center gap-2.5">
              <a
                href="#produk"
                className="min-h-[44px] inline-flex items-center gap-2 px-5 py-3 bg-[#c9ab81] hover:bg-[#d8be98] text-[#181514] text-xs font-bold tracking-wider uppercase rounded-xl transition-colors whitespace-nowrap"
              >
                <span>Jelajahi Koleksi</span>
                <ArrowUpRight className="w-4 h-4" />
              </a>
              <button
                type="button"
                onClick={() => handleSelectNavbarCategory('Pria')}
                className="min-h-[44px] px-4 py-3 border border-white/20 hover:bg-white/10 text-[#f3efe8] text-xs font-semibold tracking-wider uppercase rounded-xl transition-colors cursor-pointer"
              >
                Pria
              </button>
              <button
                type="button"
                onClick={() => handleSelectNavbarCategory('Wanita')}
                className="min-h-[44px] px-4 py-3 border border-white/20 hover:bg-white/10 text-[#f3efe8] text-xs font-semibold tracking-wider uppercase rounded-xl transition-colors cursor-pointer"
              >
                Wanita
              </button>
            </div>
          </div>

          <div className="lg:col-span-6 aspect-[16/10] sm:aspect-[16/9] lg:aspect-auto lg:min-h-[420px] relative bg-[#26201f] order-1 lg:order-2">
            {!heroImgFailed ? (
              <img
                src={HERO_IMAGE_PATH}
                alt="Botol parfum mewah High Parfums"
                referrerPolicy="no-referrer"
                onError={() => setHeroImgFailed(true)}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center p-10 bg-gradient-to-br from-[#26201f] to-[#3f2c2b]">
                <span className="font-serif text-3xl text-[#c9ab81] tracking-widest">
                  HIGH PARFUMS
                </span>
              </div>
            )}
          </div>
        </div>
      </section>

      <main className="max-w-[1200px] w-full mx-auto px-4 sm:px-6 pb-16 flex-1">
        <section
          id="tentang"
          className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4 mt-5 sm:mt-7 mb-10 sm:mb-14"
        >
          <div className="bg-white border border-[#e4e0d8] rounded-2xl p-5 sm:p-6">
            <h2 className="font-serif text-xl font-semibold text-[#181514]">Aroma Pilihan</h2>
            <p className="text-xs sm:text-[13px] text-[#6b655f] mt-1 leading-relaxed">
              Koleksi terkurasi untuk pria dan wanita pada aktivitas harian maupun malam hari.
            </p>
          </div>
          <div className="bg-white border border-[#e4e0d8] rounded-2xl p-5 sm:p-6">
            <h2 className="font-serif text-xl font-semibold text-[#181514]">Packaging Aman</h2>
            <p className="text-xs sm:text-[13px] text-[#6b655f] mt-1 leading-relaxed">
              Dikemas rapi dengan pelindung botol berlapis sebelum dikirim ke alamatmu.
            </p>
          </div>
        </section>

        <section id="produk" className="space-y-5">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div>
              <p className="text-[11px] uppercase tracking-[0.2em] text-[#8f6c43] font-semibold">
                Our Collection
              </p>
              <h2 className="font-serif text-3xl sm:text-4xl text-[#181514] mt-1">
                Temukan aroma favoritmu
              </h2>
            </div>

            {isAdmin && (
              <button
                type="button"
                onClick={() => handleOpenUnifiedAdminMenu('catalog')}
                className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2.5 bg-[#181514] hover:bg-[#5c2b35] text-white text-xs font-semibold rounded-xl transition-colors cursor-pointer whitespace-nowrap self-start md:self-auto"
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
                  onClick={() => setCategoryFilter(cat)}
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
                  placeholder="Cari nama parfum..."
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
            <span>{filteredProducts.length} produk ditampilkan</span>
            {categoryFilter !== 'Semua' && (
              <button
                type="button"
                onClick={() => setCategoryFilter('Semua')}
                className="font-semibold text-[#5c2b35] hover:underline cursor-pointer"
              >
                Reset filter
              </button>
            )}
          </div>

          {filteredProducts.length === 0 ? (
            <div className="bg-white border border-[#e4e0d8] rounded-2xl p-8 sm:p-10 text-center space-y-2">
              <p className="font-serif text-2xl text-[#181514]">
                {categoryFilter === 'Favorit'
                  ? 'Belum ada parfum favorit'
                  : 'Produk tidak ditemukan'}
              </p>
              <p className="text-xs text-[#6b655f]">
                {categoryFilter === 'Favorit'
                  ? 'Ketuk ikon hati pada kartu parfum untuk menyimpannya di sini.'
                  : 'Coba ubah kata kunci pencarian atau pilih kategori aroma lain.'}
              </p>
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

        <AdminPanel
          products={catalogProducts}
          firestoreProductIds={firestoreProductIds}
          stockMap={stockOverrides}
          photoMap={photoOverrides}
          reviewsByProduct={reviewsByProduct}
          allReviews={allReviews}
          activeTab={adminTab}
          onChangeTab={setAdminTab}
          onUpdateStock={handleUpdateStockOverride}
          onDeleteLocalProduct={handleDeleteLocalProduct}
          onRemovePhotoOverride={handleRemovePhotoOverride}
          onOpenAddProduct={handleOpenAddProduct}
          onOpenEditProduct={handleOpenEditProduct}
          onShowToast={showToast}
        />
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
        className={`md:hidden fixed bottom-0 left-0 right-0 z-30 h-14 bg-[#fafaf8]/95 backdrop-blur-md border-t border-[#e4e0d8] grid items-center pb-[env(safe-area-inset-bottom)] ${
          isAdmin ? 'grid-cols-4' : 'grid-cols-3'
        }`}
      >
        <button
          type="button"
          onClick={() => handleSelectNavbarCategory('Semua')}
          className={`h-full flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
            categoryFilter !== 'Favorit' ? 'text-[#181514]' : 'text-[#787169]'
          }`}
        >
          <LayoutGrid className="w-[18px] h-[18px]" />
          <span className="text-[10px] font-semibold">Koleksi</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setCategoryFilter('Favorit');
            document.getElementById('produk')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }}
          className={`h-full flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
            categoryFilter === 'Favorit' ? 'text-[#5c2b35]' : 'text-[#787169]'
          }`}
        >
          <Heart className={`w-[18px] h-[18px] ${categoryFilter === 'Favorit' ? 'fill-[#5c2b35]' : ''}`} />
          <span className="text-[10px] font-semibold">Favorit</span>
        </button>

        {isAdmin && (
          <button
            type="button"
            onClick={() => handleOpenUnifiedAdminMenu('dashboard')}
            className="h-full flex flex-col items-center justify-center gap-0.5 text-[#5c2b35] cursor-pointer"
          >
            <SlidersHorizontal className="w-[18px] h-[18px]" />
            <span className="text-[10px] font-semibold">Admin</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => setAccountOpen(true)}
          className="h-full flex flex-col items-center justify-center gap-0.5 text-[#787169] hover:text-[#181514] cursor-pointer"
        >
          <UserIcon className="w-[18px] h-[18px]" />
          <span className="text-[10px] font-semibold">Akun</span>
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
        onShowToast={showToast}
      />

      <AccountDrawer
        open={accountOpen}
        onClose={() => setAccountOpen(false)}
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

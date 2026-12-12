import { useEffect, useState } from 'react';
import { Percent, Plus, Save, Star, X } from 'lucide-react';
import { addDoc, collection, doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { useAuth } from '../../context/AuthContext';
import { db } from '../../firebase';
import {
  formatRupiah,
  getProductAudience,
  getProductDiscountInfo,
  getProductRatingSummary,
  getProductStock,
  LIMITS,
  sanitizeText,
  type Product,
  type ProductReview,
} from '../../types';
import {
  isValidProductImageSource,
  stripAudiencePrefix,
  type ProductPriceOverride,
  type ProductRatingOverride,
} from './imageUpload';
import { ProductPhotoUploader } from './ProductPhotoUploader';

export interface ProductSaveInput {
  id?: string;
  name: string;
  category: string;
  price: number;
  originalPrice?: number;
  stock: number;
  sold: number;
  tag: string;
  image: string;
  desc: string;
  rating: number;
  reviews: number;
}

interface ProductFormModalProps {
  open: boolean;
  initialProduct?: Product | null;
  stockMap: Record<string, number>;
  photoMap: Record<string, string>;
  liveReviews?: ProductReview[];
  onClose: () => void;
  onUpdateStock: (productId: string, stock: number) => void;
  onSavePhotoOverride: (productId: string, image: string) => void;
  onRemovePhotoOverride: (productId: string) => void;
  onSavePriceOverride: (productId: string, override: ProductPriceOverride) => void;
  onSaveRatingOverride: (productId: string, override: ProductRatingOverride) => void;
  onSaveLocalProduct: (input: ProductSaveInput) => string;
  onShowToast: (message: string) => void;
}

export function ProductFormModal({
  open,
  initialProduct,
  stockMap,
  photoMap,
  liveReviews = [],
  onClose,
  onUpdateStock,
  onSavePhotoOverride,
  onRemovePhotoOverride,
  onSavePriceOverride,
  onSaveRatingOverride,
  onSaveLocalProduct,
  onShowToast,
}: ProductFormModalProps) {
  const { isAdmin } = useAuth();
  const [name, setName] = useState('');
  const [audience, setAudience] = useState<'Wanita' | 'Pria' | 'Unisex'>('Wanita');
  const [category, setCategory] = useState('Floral · Eau de Parfum');
  const [originalPriceInput, setOriginalPriceInput] = useState('');
  const [discountPriceInput, setDiscountPriceInput] = useState('');
  const [stock, setStock] = useState('15');
  const [sold, setSold] = useState('0');
  const [ratingInput, setRatingInput] = useState('5.0');
  const [reviewsInput, setReviewsInput] = useState('0');
  const [tag, setTag] = useState('Collection');
  const [image, setImage] = useState('');
  const [desc, setDesc] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (initialProduct) {
      const discount = getProductDiscountInfo(initialProduct);
      setName(initialProduct.name || '');
      setAudience(getProductAudience(initialProduct));
      setCategory(stripAudiencePrefix(initialProduct.category || '') || 'Eau de Parfum');
      if (discount.hasDiscount && discount.originalPrice !== null) {
        setOriginalPriceInput(String(discount.originalPrice));
        setDiscountPriceInput(String(discount.finalPrice));
      } else {
        setOriginalPriceInput(String(initialProduct.price ?? 0));
        setDiscountPriceInput('');
      }
      setStock(String(getProductStock(initialProduct, stockMap)));
      setSold(String(initialProduct.sold ?? 0));
      setRatingInput(String(Number(initialProduct.rating ?? 5).toFixed(1)));
      setReviewsInput(String(Math.max(0, Math.floor(Number(initialProduct.reviews ?? 0)))));
      setTag(initialProduct.tag || 'Collection');
      setImage(photoMap[initialProduct.id] ?? initialProduct.image ?? '');
      setDesc(initialProduct.desc || '');
    } else {
      setName('');
      setAudience('Wanita');
      setCategory('Floral · Eau de Parfum');
      setOriginalPriceInput('');
      setDiscountPriceInput('');
      setStock('15');
      setSold('0');
      setRatingInput('5.0');
      setReviewsInput('0');
      setTag('New');
      setImage('');
      setDesc('');
    }
  }, [open, initialProduct, stockMap, photoMap]);

  if (!open || !isAdmin) return null;

  const isEditing = Boolean(initialProduct);
  const categoryPreview = `${audience} · ${stripAudiencePrefix(category || 'Eau de Parfum') || 'Eau de Parfum'}`;

  const parsedOriginalPrice = Number(originalPriceInput);
  const hasDiscountInput = discountPriceInput.trim() !== '';
  const parsedDiscountPrice = hasDiscountInput ? Number(discountPriceInput) : parsedOriginalPrice;
  const previewDiscount = getProductDiscountInfo({
    price: Number.isFinite(parsedDiscountPrice) && parsedDiscountPrice >= 0 ? parsedDiscountPrice : 0,
    originalPrice:
      hasDiscountInput && Number.isFinite(parsedOriginalPrice) && parsedOriginalPrice > 0
        ? parsedOriginalPrice
        : 0,
  });

  const parsedRatingDraft = Math.max(0, Math.min(5, Math.round((Number(ratingInput) || 0) * 10) / 10));
  const parsedReviewsDraft = Math.max(0, Math.floor(Number(reviewsInput) || 0));
  const previewRating = getProductRatingSummary(
    { rating: parsedRatingDraft, reviews: parsedReviewsDraft },
    isEditing ? liveReviews : [],
  );

  const applyQuickDiscountPercent = (pct: number) => {
    const base = Number(originalPriceInput);
    if (!Number.isFinite(base) || base <= 0) {
      onShowToast('Isi Harga Asli terlebih dahulu untuk menghitung diskon.');
      return;
    }
    if (pct <= 0) {
      setDiscountPriceInput('');
      return;
    }
    const discounted = Math.max(0, Math.round((base * (100 - pct)) / 100));
    setDiscountPriceInput(String(discounted));
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!isAdmin) {
      onShowToast('Akses ditolak: fitur ini khusus admin.');
      return;
    }

    const cleanName = sanitizeText(name, LIMITS.MAX_NAME_LENGTH);
    const aromaPart = stripAudiencePrefix(category || 'Eau de Parfum') || 'Eau de Parfum';
    const cleanCategory = sanitizeText(`${audience} · ${aromaPart}`, LIMITS.MAX_CATEGORY_LENGTH);
    const cleanBasePrice = Number(originalPriceInput);
    const hasDiscountDraft = discountPriceInput.trim() !== '';
    const cleanDiscountDraft = Number(discountPriceInput);

    if (!cleanName || !Number.isFinite(cleanBasePrice) || cleanBasePrice < 0) {
      onShowToast('Lengkapi nama parfum dan harga asli yang valid.');
      return;
    }

    if (
      hasDiscountDraft &&
      (!Number.isFinite(cleanDiscountDraft) || cleanDiscountDraft < 0 || cleanDiscountDraft >= cleanBasePrice)
    ) {
      onShowToast('Harga diskon harus lebih kecil dari harga asli (atau kosongkan jika tanpa diskon).');
      return;
    }

    const cleanPrice = hasDiscountDraft ? cleanDiscountDraft : cleanBasePrice;
    const cleanOriginalPrice = hasDiscountDraft ? cleanBasePrice : 0;

    const cleanStock = Math.max(0, Math.min(1000000, Math.floor(Number(stock) || 0)));
    const cleanSold = Math.max(0, Math.floor(Number(sold) || 0));
    const rawRating = Number(ratingInput);
    if (!Number.isFinite(rawRating) || rawRating < 0 || rawRating > 5) {
      onShowToast('Nilai bintang produk harus antara 0.0 hingga 5.0.');
      return;
    }
    const cleanRating = Math.round(rawRating * 10) / 10;
    const cleanReviews = Math.max(0, Math.min(100000000, Math.floor(Number(reviewsInput) || 0)));
    const cleanTag = sanitizeText(
      cleanStock === 0 ? 'Stok Habis' : tag === 'Stok Habis' ? 'Collection' : tag || 'Collection',
      LIMITS.MAX_TAG_LENGTH,
    );
    const cleanImage = sanitizeText(image, LIMITS.MAX_IMAGE_LENGTH);
    const cleanDesc = sanitizeText(desc, LIMITS.MAX_DESC_LENGTH);

    if (cleanImage && !isValidProductImageSource(cleanImage)) {
      onShowToast('Format foto tidak valid.');
      return;
    }

    setSaving(true);
    try {
      const savePayload: ProductSaveInput = {
        id: initialProduct?.id,
        name: cleanName,
        category: cleanCategory,
        price: cleanPrice,
        originalPrice: cleanOriginalPrice,
        stock: cleanStock,
        sold: cleanSold,
        tag: cleanTag,
        image: cleanImage,
        desc: cleanDesc,
        rating: cleanRating,
        reviews: cleanReviews,
      };

      const isLocalOnlyId = initialProduct?.id.startsWith('local-');
      if (initialProduct && !isLocalOnlyId) {
        const baseUpdate = {
          name: cleanName,
          category: cleanCategory,
          price: cleanPrice,
          sold: cleanSold,
          rating: cleanRating,
          reviews: cleanReviews,
          tag: cleanTag,
          image: cleanImage,
          desc: cleanDesc,
          updatedAt: serverTimestamp(),
        };

        try {
          await updateDoc(doc(db, 'products', initialProduct.id), {
            ...baseUpdate,
            originalPrice: cleanOriginalPrice,
            stock: cleanStock,
          });
        } catch {
          const safeShortImage = cleanImage.length <= 500 ? cleanImage : '';
          await updateDoc(doc(db, 'products', initialProduct.id), {
            ...baseUpdate,
            image: safeShortImage,
          });
        }

        if (cleanImage) {
          onSavePhotoOverride(initialProduct.id, cleanImage);
        } else {
          onRemovePhotoOverride(initialProduct.id);
        }
        onSavePriceOverride(initialProduct.id, {
          price: cleanPrice,
          originalPrice: cleanOriginalPrice,
        });
        onSaveRatingOverride(initialProduct.id, {
          rating: cleanRating,
          reviews: cleanReviews,
        });
        onUpdateStock(initialProduct.id, cleanStock);
        onShowToast('Produk, harga, bintang & ulasan berhasil diperbarui.');
        onClose();
        return;
      }

      if (!isLocalOnlyId) {
        const baseCreate = {
          name: cleanName,
          category: cleanCategory,
          price: cleanPrice,
          sold: cleanSold,
          rating: cleanRating,
          reviews: cleanReviews,
          tag: cleanTag,
          image: cleanImage,
          desc: cleanDesc,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };

        let createdId = '';
        try {
          const ref = await addDoc(collection(db, 'products'), {
            ...baseCreate,
            originalPrice: cleanOriginalPrice,
            stock: cleanStock,
          });
          createdId = ref.id;
        } catch {
          const safeShortImage = cleanImage.length <= 500 ? cleanImage : '';
          const ref = await addDoc(collection(db, 'products'), {
            ...baseCreate,
            image: safeShortImage,
          });
          createdId = ref.id;
        }

        if (createdId) {
          onUpdateStock(createdId, cleanStock);
          onSavePriceOverride(createdId, {
            price: cleanPrice,
            originalPrice: cleanOriginalPrice,
          });
          onSaveRatingOverride(createdId, {
            rating: cleanRating,
            reviews: cleanReviews,
          });
          if (cleanImage) {
            onSavePhotoOverride(createdId, cleanImage);
          }
        }
        onShowToast('Produk baru berhasil ditambahkan ke Firestore.');
        onClose();
        return;
      }

      const savedId = onSaveLocalProduct(savePayload);
      onUpdateStock(savedId, cleanStock);
      onSavePriceOverride(savedId, {
        price: cleanPrice,
        originalPrice: cleanOriginalPrice,
      });
      onSaveRatingOverride(savedId, {
        rating: cleanRating,
        reviews: cleanReviews,
      });
      if (cleanImage) {
        onSavePhotoOverride(savedId, cleanImage);
      } else {
        onRemovePhotoOverride(savedId);
      }
      onShowToast(
        isEditing
          ? 'Perubahan produk, diskon & ulasan disimpan.'
          : 'Produk baru ditambahkan.',
      );
      onClose();
    } catch (error) {
      console.error('Gagal menyimpan produk:', error);
      const savedId = onSaveLocalProduct({
        id: initialProduct?.id,
        name: cleanName,
        category: cleanCategory,
        price: cleanPrice,
        originalPrice: cleanOriginalPrice,
        stock: cleanStock,
        sold: cleanSold,
        tag: cleanTag,
        image: cleanImage,
        desc: cleanDesc,
        rating: Math.max(0, Math.min(5, Math.round((Number(ratingInput) || 5) * 10) / 10)),
        reviews: Math.max(0, Math.floor(Number(reviewsInput) || 0)),
      });
      onUpdateStock(savedId, cleanStock);
      onSavePriceOverride(savedId, {
        price: cleanPrice,
        originalPrice: cleanOriginalPrice,
      });
      onSaveRatingOverride(savedId, {
        rating: Math.max(0, Math.min(5, Math.round((Number(ratingInput) || 5) * 10) / 10)),
        reviews: Math.max(0, Math.floor(Number(reviewsInput) || 0)),
      });
      if (cleanImage) {
        onSavePhotoOverride(savedId, cleanImage);
      }
      onShowToast('Disimpan ke katalog lokal perangkat (sinkronisasi Firestore belum aktif).');
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-[#181514]/60 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label={isEditing ? `Edit Produk ${initialProduct?.name}` : 'Tambah Produk Baru'}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-2xl max-h-[92dvh] bg-[#fafaf8] border border-[#e4e0d8] rounded-t-2xl sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        <div className="sm:hidden pt-2.5 pb-1 flex justify-center bg-white">
          <span className="w-10 h-1 rounded-full bg-[#d6d0c6]" aria-hidden="true" />
        </div>

        <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-[#e8e4dc] bg-white flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold tracking-[0.14em] uppercase text-[#8f6c43]">
              Menu Produk Admin
            </p>
            <h2 className="font-serif text-xl sm:text-2xl font-semibold text-[#181514] truncate">
              {isEditing ? 'Edit Detail Produk' : 'Tambah Produk Baru'}
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="min-w-[44px] min-h-[44px] flex items-center justify-center text-[#5b554f] hover:text-[#181514] hover:bg-[#f3f1ed] rounded-lg cursor-pointer shrink-0"
            aria-label="Tutup form produk"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto flex flex-col">
          <div className="p-4 sm:p-6 space-y-5 flex-1">
            <ProductPhotoUploader
              productName={name}
              categoryPreview={categoryPreview}
              value={image}
              onChange={setImage}
              onNotify={onShowToast}
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <label className="block space-y-1.5 sm:col-span-2">
                <span className="text-xs font-semibold text-[#3f3a36]">Nama Parfum</span>
                <input
                  type="text"
                  required
                  maxLength={LIMITS.MAX_NAME_LENGTH}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Contoh: Velvet Rose Extrait"
                  className="w-full min-h-[44px] px-3.5 py-2.5 text-base sm:text-sm bg-white border border-[#ded9cf] rounded-xl focus:outline-none focus:border-[#5c2b35]"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-[#3f3a36]">Kategori Target</span>
                <select
                  value={audience}
                  onChange={(e) => setAudience(e.target.value as 'Wanita' | 'Pria' | 'Unisex')}
                  className="w-full min-h-[44px] px-3.5 py-2.5 text-base sm:text-sm bg-white border border-[#ded9cf] rounded-xl focus:outline-none focus:border-[#5c2b35]"
                >
                  <option value="Wanita">Wanita</option>
                  <option value="Pria">Pria</option>
                  <option value="Unisex">Unisex</option>
                </select>
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-[#3f3a36]">Karakter Aroma</span>
                <input
                  type="text"
                  maxLength={LIMITS.MAX_CATEGORY_LENGTH}
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  placeholder="Floral · Eau de Parfum"
                  className="w-full min-h-[44px] px-3.5 py-2.5 text-base sm:text-sm bg-white border border-[#ded9cf] rounded-xl focus:outline-none focus:border-[#5c2b35]"
                />
              </label>

              <div className="sm:col-span-2 bg-white border border-[#e4e0d8] rounded-xl p-3.5 sm:p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#181514]">
                    <Percent className="w-3.5 h-3.5 text-[#5c2b35]" />
                    <span>Pengaturan Harga & Diskon</span>
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {[10, 15, 20, 30].map((pct) => (
                      <button
                        key={pct}
                        type="button"
                        onClick={() => applyQuickDiscountPercent(pct)}
                        className="px-2 py-1 text-[11px] font-semibold bg-[#f5eef0] hover:bg-[#ebd9de] text-[#5c2b35] rounded-lg cursor-pointer transition-colors tabular-nums"
                      >
                        -{pct}%
                      </button>
                    ))}
                    {hasDiscountInput && (
                      <button
                        type="button"
                        onClick={() => applyQuickDiscountPercent(0)}
                        className="px-2 py-1 text-[11px] font-medium text-[#6b655f] hover:text-[#181514] bg-[#f3f1ed] rounded-lg cursor-pointer"
                      >
                        Tanpa Diskon
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block space-y-1.5">
                    <span className="text-xs font-semibold text-[#3f3a36]">Harga Asli (IDR)</span>
                    <input
                      type="number"
                      required
                      min={0}
                      inputMode="numeric"
                      value={originalPriceInput}
                      onChange={(e) => setOriginalPriceInput(e.target.value)}
                      placeholder="235000"
                      className="w-full min-h-[44px] px-3.5 py-2.5 text-base sm:text-sm bg-[#fafaf8] border border-[#ded9cf] rounded-xl focus:outline-none focus:border-[#5c2b35] tabular-nums"
                    />
                  </label>

                  <label className="block space-y-1.5">
                    <span className="text-xs font-semibold text-[#3f3a36]">
                      Harga Diskon (Opsional)
                    </span>
                    <input
                      type="number"
                      min={0}
                      inputMode="numeric"
                      value={discountPriceInput}
                      onChange={(e) => setDiscountPriceInput(e.target.value)}
                      placeholder="Kosongkan jika tidak diskon"
                      className="w-full min-h-[44px] px-3.5 py-2.5 text-base sm:text-sm bg-[#fafaf8] border border-[#ded9cf] rounded-xl focus:outline-none focus:border-[#5c2b35] tabular-nums"
                    />
                  </label>
                </div>

                <div className="pt-2 border-t border-[#efece6] flex flex-wrap items-center justify-between gap-2 text-xs">
                  {previewDiscount.hasDiscount && previewDiscount.originalPrice !== null ? (
                    <>
                      <div className="flex items-center gap-2 tabular-nums">
                        <span className="text-[#8a827a] line-through">
                          {formatRupiah(previewDiscount.originalPrice)}
                        </span>
                        <span className="font-bold text-[#181514]">
                          {formatRupiah(previewDiscount.finalPrice)}
                        </span>
                      </div>
                      <span className="font-semibold text-[#9f2f2f] bg-[#fbefee] px-2 py-0.5 rounded-md tabular-nums">
                        Diskon {previewDiscount.discountPercent}% · Hemat{' '}
                        {formatRupiah(previewDiscount.savingsAmount)}
                      </span>
                    </>
                  ) : (
                    <span className="text-[#6b655f] tabular-nums">
                      Harga tampil:{' '}
                      <strong className="text-[#181514]">
                        {formatRupiah(
                          Number.isFinite(parsedOriginalPrice) && parsedOriginalPrice >= 0
                            ? parsedOriginalPrice
                            : 0,
                        )}
                      </strong>{' '}
                      (tanpa diskon)
                    </span>
                  )}
                </div>
              </div>

              <div className="sm:col-span-2 grid grid-cols-3 gap-2">
                <label className="block space-y-1.5">
                  <span className="text-xs font-semibold text-[#3f3a36]">Stok</span>
                  <input
                    type="number"
                    min={0}
                    max={1000000}
                    inputMode="numeric"
                    value={stock}
                    onChange={(e) => setStock(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2.5 text-base sm:text-sm bg-white border border-[#ded9cf] rounded-xl focus:outline-none focus:border-[#5c2b35] tabular-nums"
                  />
                </label>

                <label className="block space-y-1.5">
                  <span className="text-xs font-semibold text-[#3f3a36]">Terjual</span>
                  <input
                    type="number"
                    min={0}
                    inputMode="numeric"
                    value={sold}
                    onChange={(e) => setSold(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2.5 text-base sm:text-sm bg-white border border-[#ded9cf] rounded-xl focus:outline-none focus:border-[#5c2b35] tabular-nums"
                  />
                </label>

                <label className="block space-y-1.5">
                  <span className="text-xs font-semibold text-[#3f3a36]">Label</span>
                  <input
                    type="text"
                    maxLength={LIMITS.MAX_TAG_LENGTH}
                    value={tag}
                    onChange={(e) => setTag(e.target.value)}
                    placeholder="New"
                    className="w-full min-h-[44px] px-3 py-2.5 text-base sm:text-sm bg-white border border-[#ded9cf] rounded-xl focus:outline-none focus:border-[#5c2b35]"
                  />
                </label>
              </div>

              <div className="sm:col-span-2 bg-white border border-[#e4e0d8] rounded-xl p-3.5 sm:p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#181514]">
                    <Star className="w-3.5 h-3.5 fill-[#8f6c43] text-[#8f6c43]" />
                    <span>Pengaturan Bintang & Ulasan Produk</span>
                  </span>
                  <div className="flex items-center gap-1">
                    {[1, 2, 3, 4, 5].map((starVal) => (
                      <button
                        key={starVal}
                        type="button"
                        onClick={() => setRatingInput(starVal.toFixed(1))}
                        className="w-7 h-7 flex items-center justify-center rounded-md hover:bg-[#f5f3ef] cursor-pointer"
                        aria-label={`Set bintang dasar ${starVal}`}
                      >
                        <Star
                          className={`w-3.5 h-3.5 ${
                            starVal <= Math.round(parsedRatingDraft)
                              ? 'fill-[#8f6c43] text-[#8f6c43]'
                              : 'text-[#d4cfc6]'
                          }`}
                        />
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block space-y-1.5">
                    <span className="text-xs font-semibold text-[#3f3a36]">
                      Bintang Dasar (0.0 – 5.0)
                    </span>
                    <input
                      type="number"
                      min={0}
                      max={5}
                      step="0.1"
                      inputMode="decimal"
                      value={ratingInput}
                      onChange={(e) => setRatingInput(e.target.value)}
                      className="w-full min-h-[44px] px-3.5 py-2.5 text-base sm:text-sm bg-[#fafaf8] border border-[#ded9cf] rounded-xl focus:outline-none focus:border-[#5c2b35] tabular-nums"
                    />
                  </label>

                  <label className="block space-y-1.5">
                    <span className="text-xs font-semibold text-[#3f3a36]">
                      Jumlah Ulasan Dasar
                    </span>
                    <input
                      type="number"
                      min={0}
                      inputMode="numeric"
                      value={reviewsInput}
                      onChange={(e) => setReviewsInput(e.target.value)}
                      className="w-full min-h-[44px] px-3.5 py-2.5 text-base sm:text-sm bg-[#fafaf8] border border-[#ded9cf] rounded-xl focus:outline-none focus:border-[#5c2b35] tabular-nums"
                    />
                  </label>
                </div>

                <div className="pt-2 border-t border-[#efece6] flex flex-wrap items-center justify-between gap-2 text-xs text-[#6b655f] tabular-nums">
                  <span>
                    Tampil di katalog:{' '}
                    <strong className="text-[#181514]">★ {previewRating.ratingFormatted}</strong>{' '}
                    ({previewRating.totalReviews.toLocaleString('id-ID')} ulasan)
                  </span>
                  {isEditing && previewRating.liveReviewsCount > 0 && (
                    <span>
                      Termasuk {previewRating.liveReviewsCount} ulasan pelanggan realtime
                    </span>
                  )}
                </div>
              </div>

              <label className="block space-y-1.5 sm:col-span-2">
                <span className="text-xs font-semibold text-[#3f3a36]">Deskripsi Aroma</span>
                <textarea
                  rows={3}
                  maxLength={LIMITS.MAX_DESC_LENGTH}
                  value={desc}
                  onChange={(e) => setDesc(e.target.value)}
                  placeholder="Ceritakan top, heart, dan base notes parfum ini..."
                  className="w-full px-3.5 py-2.5 text-base sm:text-sm bg-white border border-[#ded9cf] rounded-xl focus:outline-none focus:border-[#5c2b35]"
                />
              </label>
            </div>
          </div>

          <div className="sticky bottom-0 px-4 sm:px-6 py-3.5 bg-white border-t border-[#e8e4dc] flex items-center gap-2.5 pb-[max(0.875rem,env(safe-area-inset-bottom))]">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-4 py-2.5 bg-[#f3f1ed] hover:bg-[#e8e4dc] text-[#3f3a36] text-xs font-semibold rounded-xl transition-colors cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-[#181514] hover:bg-[#5c2b35] text-white text-xs font-semibold rounded-xl transition-colors cursor-pointer disabled:opacity-50"
            >
              {isEditing ? <Save className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
              <span>
                {saving
                  ? 'Menyimpan...'
                  : isEditing
                    ? 'Simpan Perubahan'
                    : 'Tambah Produk'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

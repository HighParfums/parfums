import { useEffect, useState } from 'react';
import { Plus, Save, X } from 'lucide-react';
import { addDoc, collection, doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { useAuth } from '../../context/AuthContext';
import { db } from '../../firebase';
import {
  getProductAudience,
  getProductStock,
  LIMITS,
  sanitizeText,
  type Product,
} from '../../types';
import {
  isValidProductImageSource,
  stripAudiencePrefix,
} from './imageUpload';
import { ProductPhotoUploader } from './ProductPhotoUploader';

export interface ProductSaveInput {
  id?: string;
  name: string;
  category: string;
  price: number;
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
  onClose: () => void;
  onUpdateStock: (productId: string, stock: number) => void;
  onSavePhotoOverride: (productId: string, image: string) => void;
  onRemovePhotoOverride: (productId: string) => void;
  onSaveLocalProduct: (input: ProductSaveInput) => string;
  onShowToast: (message: string) => void;
}

export function ProductFormModal({
  open,
  initialProduct,
  stockMap,
  photoMap,
  onClose,
  onUpdateStock,
  onSavePhotoOverride,
  onRemovePhotoOverride,
  onSaveLocalProduct,
  onShowToast,
}: ProductFormModalProps) {
  const { isAdmin } = useAuth();
  const [name, setName] = useState('');
  const [audience, setAudience] = useState<'Wanita' | 'Pria' | 'Unisex'>('Wanita');
  const [category, setCategory] = useState('Floral · Eau de Parfum');
  const [price, setPrice] = useState('');
  const [stock, setStock] = useState('15');
  const [sold, setSold] = useState('0');
  const [tag, setTag] = useState('Collection');
  const [image, setImage] = useState('');
  const [desc, setDesc] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (initialProduct) {
      setName(initialProduct.name || '');
      setAudience(getProductAudience(initialProduct));
      setCategory(stripAudiencePrefix(initialProduct.category || '') || 'Eau de Parfum');
      setPrice(String(initialProduct.price ?? 0));
      setStock(String(getProductStock(initialProduct, stockMap)));
      setSold(String(initialProduct.sold ?? 0));
      setTag(initialProduct.tag || 'Collection');
      setImage(photoMap[initialProduct.id] ?? initialProduct.image ?? '');
      setDesc(initialProduct.desc || '');
    } else {
      setName('');
      setAudience('Wanita');
      setCategory('Floral · Eau de Parfum');
      setPrice('');
      setStock('15');
      setSold('0');
      setTag('New');
      setImage('');
      setDesc('');
    }
  }, [open, initialProduct, stockMap, photoMap]);

  if (!open) return null;

  const isEditing = Boolean(initialProduct);
  const categoryPreview = `${audience} · ${stripAudiencePrefix(category || 'Eau de Parfum') || 'Eau de Parfum'}`;

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();

    const cleanName = sanitizeText(name, LIMITS.MAX_NAME_LENGTH);
    const aromaPart = stripAudiencePrefix(category || 'Eau de Parfum') || 'Eau de Parfum';
    const cleanCategory = sanitizeText(`${audience} · ${aromaPart}`, LIMITS.MAX_CATEGORY_LENGTH);
    const cleanPrice = Number(price);
    const cleanStock = Math.max(0, Math.min(1000000, Math.floor(Number(stock) || 0)));
    const cleanSold = Math.max(0, Math.floor(Number(sold) || 0));
    const cleanTag = sanitizeText(
      cleanStock === 0 ? 'Stok Habis' : tag === 'Stok Habis' ? 'Collection' : tag || 'Collection',
      LIMITS.MAX_TAG_LENGTH,
    );
    const cleanImage = sanitizeText(image, LIMITS.MAX_IMAGE_LENGTH);
    const cleanDesc = sanitizeText(desc, LIMITS.MAX_DESC_LENGTH);

    if (!cleanName || !Number.isFinite(cleanPrice) || cleanPrice < 0) {
      onShowToast('Lengkapi nama parfum dan harga yang valid.');
      return;
    }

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
        stock: cleanStock,
        sold: cleanSold,
        tag: cleanTag,
        image: cleanImage,
        desc: cleanDesc,
        rating: Number(initialProduct?.rating ?? 5),
        reviews: Math.max(0, Math.floor(Number(initialProduct?.reviews ?? 0))),
      };

      if (isAdmin) {
        const isLocalOnlyId = initialProduct?.id.startsWith('local-');
        if (initialProduct && !isLocalOnlyId) {
          const baseUpdate = {
            name: cleanName,
            category: cleanCategory,
            price: cleanPrice,
            sold: cleanSold,
            rating: savePayload.rating,
            reviews: savePayload.reviews,
            tag: cleanTag,
            image: cleanImage,
            desc: cleanDesc,
            updatedAt: serverTimestamp(),
          };

          try {
            await updateDoc(doc(db, 'products', initialProduct.id), {
              ...baseUpdate,
              stock: cleanStock,
            });
            if (cleanImage) {
              onSavePhotoOverride(initialProduct.id, cleanImage);
            } else {
              onRemovePhotoOverride(initialProduct.id);
            }
          } catch {
            // Fallback when deployed rules don't yet accept stock or >500 char data URI
            const safeShortImage = cleanImage.length <= 500 ? cleanImage : '';
            await updateDoc(doc(db, 'products', initialProduct.id), {
              ...baseUpdate,
              image: safeShortImage,
            });
            if (cleanImage) {
              onSavePhotoOverride(initialProduct.id, cleanImage);
            } else {
              onRemovePhotoOverride(initialProduct.id);
            }
          }
          onUpdateStock(initialProduct.id, cleanStock);
          onShowToast('Produk & foto berhasil diperbarui.');
          onClose();
          return;
        }

        if (!isLocalOnlyId) {
          const baseCreate = {
            name: cleanName,
            category: cleanCategory,
            price: cleanPrice,
            sold: cleanSold,
            rating: 5,
            reviews: 0,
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
            if (cleanImage) {
              onSavePhotoOverride(createdId, cleanImage);
            }
          }
          onShowToast('Produk baru berhasil ditambahkan ke Firestore.');
          onClose();
          return;
        }
      }

      // Preview / non-admin local catalog mode
      const savedId = onSaveLocalProduct(savePayload);
      onUpdateStock(savedId, cleanStock);
      if (cleanImage) {
        onSavePhotoOverride(savedId, cleanImage);
      } else {
        onRemovePhotoOverride(savedId);
      }
      onShowToast(
        isEditing
          ? 'Perubahan produk & foto disimpan di perangkat ini.'
          : 'Produk & foto baru ditambahkan ke katalog perangkat ini.',
      );
      onClose();
    } catch (error) {
      console.error('Gagal menyimpan produk:', error);
      const savedId = onSaveLocalProduct({
        id: initialProduct?.id,
        name: cleanName,
        category: cleanCategory,
        price: cleanPrice,
        stock: cleanStock,
        sold: cleanSold,
        tag: cleanTag,
        image: cleanImage,
        desc: cleanDesc,
        rating: Number(initialProduct?.rating ?? 5),
        reviews: Math.max(0, Math.floor(Number(initialProduct?.reviews ?? 0))),
      });
      onUpdateStock(savedId, cleanStock);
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
      aria-label={isEditing ? `Edit Produk ${initialProduct?.name}` : 'Tambah Produk & Foto Baru'}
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
              Studio Katalog
            </p>
            <h2 className="font-serif text-xl sm:text-2xl font-semibold text-[#181514] truncate">
              {isEditing ? 'Edit Produk & Foto' : 'Tambah Produk & Foto'}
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
            {!isAdmin && (
              <div className="rounded-xl bg-[#f3f1ed] border border-[#e4e0d8] px-3.5 py-2.5 text-xs text-[#5b554f] leading-relaxed">
                Produk dan foto baru langsung tampil di katalog perangkat ini. Masuk sebagai admin untuk menyimpan permanen ke Firestore.
              </div>
            )}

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

              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-[#3f3a36]">Harga (IDR)</span>
                <input
                  type="number"
                  required
                  min={0}
                  inputMode="numeric"
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                  placeholder="189000"
                  className="w-full min-h-[44px] px-3.5 py-2.5 text-base sm:text-sm bg-white border border-[#ded9cf] rounded-xl focus:outline-none focus:border-[#5c2b35] tabular-nums"
                />
              </label>

              <div className="grid grid-cols-3 gap-2">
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
                    : 'Simpan Produk & Foto'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

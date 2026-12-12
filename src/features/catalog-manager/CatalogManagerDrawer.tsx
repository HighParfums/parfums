import { useState } from 'react';
import { Edit3, Plus, Trash2, X } from 'lucide-react';
import { deleteDoc, doc } from 'firebase/firestore';
import { FragranceArtwork } from '../../components/FragranceArtwork';
import { useAuth } from '../../context/AuthContext';
import { db } from '../../firebase';
import {
  formatRupiah,
  getProductDiscountInfo,
  getProductStock,
  type Product,
} from '../../types';

interface CatalogManagerDrawerProps {
  open: boolean;
  products: Product[];
  stockMap: Record<string, number>;
  photoMap: Record<string, string>;
  onClose: () => void;
  onAddNew: () => void;
  onEditProduct: (product: Product) => void;
  onDeleteLocalProduct: (productId: string) => void;
  onRemovePhotoOverride: (productId: string) => void;
  onShowToast: (message: string) => void;
}

export function CatalogManagerDrawer({
  open,
  products,
  stockMap,
  photoMap,
  onClose,
  onAddNew,
  onEditProduct,
  onDeleteLocalProduct,
  onRemovePhotoOverride,
  onShowToast,
}: CatalogManagerDrawerProps) {
  const { isAdmin } = useAuth();
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  if (!open || !isAdmin) return null;

  const handleDelete = async (product: Product) => {
    if (!isAdmin) return;
    const isLocalOnly = product.id.startsWith('local-');
    if (isLocalOnly) {
      onDeleteLocalProduct(product.id);
      onRemovePhotoOverride(product.id);
      setConfirmDeleteId(null);
      onShowToast(`${product.name} dihapus dari daftar.`);
      return;
    }

    try {
      await deleteDoc(doc(db, 'products', product.id));
      onRemovePhotoOverride(product.id);
      setConfirmDeleteId(null);
      onShowToast(`${product.name} dihapus dari Firestore.`);
    } catch (error) {
      console.error('Gagal menghapus produk:', error);
      onShowToast('Gagal menghapus produk.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#181514]/55 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Edit Produk"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full sm:max-w-lg bg-[#fafaf8] h-[100dvh] border-l border-[#e4e0d8] flex flex-col overflow-hidden">
        <div className="px-4 sm:px-6 py-4 border-b border-[#e8e4dc] bg-white flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#8f6c43]">
              Panel Admin
            </p>
            <h2 className="font-serif text-xl sm:text-2xl font-semibold text-[#181514] truncate">
              Edit Produk ({products.length})
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="min-w-[44px] min-h-[44px] flex items-center justify-center text-[#5b554f] hover:text-[#181514] hover:bg-[#f3f1ed] rounded-lg cursor-pointer shrink-0"
            aria-label="Tutup edit produk"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 sm:p-5 border-b border-[#e8e4dc] bg-white shrink-0">
          <button
            type="button"
            onClick={onAddNew}
            className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 px-5 py-3 bg-[#181514] hover:bg-[#5c2b35] text-white text-xs font-semibold rounded-xl transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Tambah Produk & Foto Baru</span>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
          {products.map((product) => {
            const stock = getProductStock(product, stockMap);
            const discount = getProductDiscountInfo(product);
            const activeImage = photoMap[product.id] ?? product.image;
            const isLocal = product.id.startsWith('local-');
            const canDelete = isLocal || isAdmin;

            return (
              <div
                key={product.id}
                className="bg-white border border-[#e4e0d8] rounded-xl p-3 flex items-center gap-3"
              >
                <div className="w-16 h-16 rounded-lg overflow-hidden bg-[#ece8e1] shrink-0 border border-[#e8e4dc]">
                  <FragranceArtwork
                    name={product.name}
                    category={product.category}
                    image={activeImage}
                  />
                </div>

                <div className="min-w-0 flex-1">
                  <p className="font-serif text-base font-semibold text-[#181514] truncate">
                    {product.name}
                  </p>
                  <p className="text-xs text-[#6b655f] truncate tabular-nums flex items-center gap-1.5">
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
                    <span>· Stok {stock}</span>
                  </p>
                  <p className="text-[11px] text-[#8a827a] truncate mt-0.5">
                    {activeImage ? 'Foto terpasang' : 'Ilustrasi botol'}
                    {isLocal ? ' · Lokal' : ''}
                  </p>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => onEditProduct(product)}
                    className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#181514] bg-[#f3f1ed] hover:bg-[#e7e3dc] rounded-lg cursor-pointer"
                    aria-label={`Edit produk ${product.name}`}
                  >
                    <Edit3 className="w-3.5 h-3.5 text-[#5c2b35]" />
                    <span className="hidden min-[380px]:inline">Edit</span>
                  </button>

                  {canDelete &&
                    (confirmDeleteId === product.id ? (
                      <button
                        type="button"
                        onClick={() => void handleDelete(product)}
                        className="min-h-[40px] px-3 py-2 text-xs font-semibold text-white bg-[#a33] rounded-lg cursor-pointer"
                      >
                        Hapus
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(product.id)}
                        className="min-w-[40px] min-h-[40px] flex items-center justify-center text-[#9f2f2f] bg-[#fbefee] hover:bg-[#f6dfdd] rounded-lg cursor-pointer"
                        aria-label={`Hapus ${product.name}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    ))}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

import { Heart, Star } from 'lucide-react';
import {
  formatRupiah,
  getProductAudience,
  getProductDiscountInfo,
  getProductOriginalPriceRange,
  getProductPriceRange,
  getProductRatingSummary,
  PARFUM_SIZES,
  type Product,
  type ProductReview,
} from '../types';
import { FragranceArtwork } from './FragranceArtwork';

interface ProductCardProps {
  product: Product;
  stock: number;
  liveReviews?: ProductReview[];
  isFavorite?: boolean;
  onSelectProduct: (product: Product) => void;
  onToggleFavorite: (product: Product) => void;
}

export function ProductCard({
  product,
  stock,
  liveReviews = [],
  isFavorite = false,
  onSelectProduct,
  onToggleFavorite,
}: ProductCardProps) {
  const ratingSummary = getProductRatingSummary(product, liveReviews);
  const ratingValue = ratingSummary.ratingFormatted;
  const reviewsCount = ratingSummary.totalReviews.toLocaleString('id-ID');
  const soldCount = Number(product.sold || 0).toLocaleString('id-ID');
  const audience = getProductAudience(product);
  const discount = getProductDiscountInfo(product);
  const priceRange = getProductPriceRange(product);
  const origRange = getProductOriginalPriceRange(product);
  const isOutOfStock = stock <= 0;

  return (
    <article className="group bg-white border border-[#e4e0d8] rounded-2xl overflow-hidden flex flex-col transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md">
      <div className="aspect-[4/3] bg-[#f1eee8] overflow-hidden relative w-full">
        <button
          type="button"
          onClick={() => onSelectProduct(product)}
          className={`w-full h-full block text-left cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#5c2b35] ${
            isOutOfStock ? 'opacity-65' : ''
          }`}
          aria-label={`Lihat detail dan pesan ${product.name}`}
        >
          <FragranceArtwork
            name={product.name}
            category={product.category}
            image={product.image}
          />
        </button>

        <button
          type="button"
          onClick={() => onToggleFavorite(product)}
          className={`absolute top-2.5 right-2.5 w-11 h-11 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
            isFavorite
              ? 'bg-[#5c2b35] text-white shadow-sm'
              : 'bg-white/90 backdrop-blur-sm text-[#5c2b35] hover:bg-white shadow-sm'
          }`}
          aria-label={isFavorite ? `Hapus ${product.name} dari favorit` : `Simpan ${product.name} ke favorit`}
          aria-pressed={isFavorite}
        >
          <Heart className={`w-4 h-4 ${isFavorite ? 'fill-white' : ''}`} />
        </button>
      </div>

      <div className="p-4 sm:p-5 flex-1 flex flex-col">
        <div className="flex items-center justify-between gap-2 text-[11px] uppercase tracking-[0.12em] text-[#787169] font-medium">
          <span className="truncate">
            <span className="text-[#8f6c43] font-semibold">{audience}</span>
            {product.tag ? ` · ${product.tag}` : ''}
          </span>
          <span
            className={`shrink-0 font-semibold ${
              isOutOfStock
                ? 'text-[#9f2f2f]'
                : stock <= 5
                  ? 'text-[#9a5b13]'
                  : 'text-[#35634f]'
            }`}
          >
            {isOutOfStock ? 'Stok Habis' : `Stok ${stock}`}
          </span>
        </div>

        <h3 className="mt-1.5">
          <button
            type="button"
            onClick={() => onSelectProduct(product)}
            className="font-serif text-xl sm:text-[22px] leading-snug text-[#181514] hover:text-[#5c2b35] font-semibold text-left transition-colors cursor-pointer focus:outline-none focus-visible:underline w-full truncate block"
          >
            {product.name}
          </button>
        </h3>

        <p className="text-xs text-[#787169] truncate mt-0.5">
          {product.category || 'Eau de Parfum'}
        </p>

        <p className="text-[13px] text-[#5b554f] leading-relaxed mt-2 line-clamp-2 flex-1">
          {product.desc || 'Aroma khas dengan ketahanan dan karakter elegan.'}
        </p>

        <div className="mt-2.5 flex flex-wrap items-center gap-1">
          {PARFUM_SIZES.map((sz) => (
            <span
              key={sz}
              className="px-1.5 py-0.5 text-[10px] font-medium text-[#5b554f] bg-[#f7f5f0] border border-[#e8e4dc] rounded"
            >
              {sz}
            </span>
          ))}
        </div>

        <div className="mt-3 pt-3 border-t border-[#efece5] flex items-end justify-between gap-2">
          <div className="min-w-0">
            {discount.hasDiscount && discount.originalPrice !== null && (
              <div className="flex flex-wrap items-center gap-1.5 mb-0.5">
                <span className="text-[11px] font-bold text-[#9f2f2f] bg-[#fbefee] px-1.5 py-0.5 rounded-md tabular-nums">
                  Diskon -{discount.discountPercent}%
                </span>
                <span className="text-xs text-[#8a827a] line-through tabular-nums truncate">
                  {origRange.hasRange
                    ? `${formatRupiah(origRange.minOriginalPrice)} – ${formatRupiah(origRange.maxOriginalPrice)}`
                    : formatRupiah(discount.originalPrice)}
                </span>
              </div>
            )}
            <span className="text-sm sm:text-base font-bold text-[#181514] tabular-nums block leading-tight">
              {priceRange.hasRange
                ? `${formatRupiah(priceRange.minPrice)} – ${formatRupiah(priceRange.maxPrice)}`
                : formatRupiah(discount.finalPrice)}
            </span>
          </div>
          <div className="flex items-center gap-1 text-xs text-[#6b655f] tabular-nums shrink-0 pb-0.5">
            <Star className="w-3.5 h-3.5 fill-[#8f6c43] text-[#8f6c43] shrink-0" />
            <span className="font-semibold text-[#181514]">{ratingValue}</span>
            <span className="text-[#8a827a]">({reviewsCount})</span>
            <span aria-hidden="true">·</span>
            <span>{soldCount} terjual</span>
          </div>
        </div>
      </div>
    </article>
  );
}

import { useEffect, useMemo, useState } from 'react';
import { collection, collectionGroup, limit, onSnapshot, query } from 'firebase/firestore';
import { db } from '../firebase';
import type { ProductReview } from '../types';

function sortReviewsNewestFirst(reviews: ProductReview[]): ProductReview[] {
  return [...reviews].sort((a, b) => {
    const tA = (a.createdAt as { seconds?: number } | undefined)?.seconds ?? Number.MAX_SAFE_INTEGER;
    const tB = (b.createdAt as { seconds?: number } | undefined)?.seconds ?? Number.MAX_SAFE_INTEGER;
    return tB - tA;
  });
}

export interface RealtimeReviewsState {
  reviewsByProduct: Record<string, ProductReview[]>;
  allReviews: ProductReview[];
  reviewsLoaded: boolean;
}

export function useRealtimeReviews(productIds: string[]): RealtimeReviewsState {
  const [groupReviews, setGroupReviews] = useState<ProductReview[]>([]);
  const [perProductReviews, setPerProductReviews] = useState<Record<string, ProductReview[]>>({});
  const [usePerProductFallback, setUsePerProductFallback] = useState(false);
  const [reviewsLoaded, setReviewsLoaded] = useState(false);

  const boundedIdsKey = useMemo(() => {
    const unique = Array.from(new Set(productIds.filter((id) => Boolean(id) && !id.startsWith('local-'))));
    return unique.slice(0, 30).join('|');
  }, [productIds]);

  useEffect(() => {
    if (usePerProductFallback) return;

    const q = query(collectionGroup(db, 'reviews'), limit(250));
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const list = snapshot.docs.map((d) => {
          const data = d.data() as Omit<ProductReview, 'id'>;
          const fallbackProductId = d.ref.parent.parent?.id ?? '';
          return {
            id: d.id,
            ...data,
            productId: data.productId || fallbackProductId,
          };
        });
        setGroupReviews(sortReviewsNewestFirst(list));
        setReviewsLoaded(true);
      },
      (error) => {
        console.warn('CollectionGroup reviews belum tersedia, beralih ke listener per produk:', error);
        setUsePerProductFallback(true);
      },
    );

    return unsubscribe;
  }, [usePerProductFallback]);

  useEffect(() => {
    if (!usePerProductFallback) return;
    const ids = boundedIdsKey ? boundedIdsKey.split('|') : [];
    if (ids.length === 0) {
      setPerProductReviews({});
      setReviewsLoaded(true);
      return;
    }

    let settledCount = 0;
    const unsubscribes = ids.map((productId) => {
      const q = query(collection(db, 'products', productId, 'reviews'), limit(50));
      return onSnapshot(
        q,
        (snapshot) => {
          const list = sortReviewsNewestFirst(
            snapshot.docs.map((d) => ({
              id: d.id,
              ...(d.data() as Omit<ProductReview, 'id'>),
              productId,
            })),
          );
          setPerProductReviews((prev) => ({
            ...prev,
            [productId]: list,
          }));
          settledCount += 1;
          if (settledCount >= 1) {
            setReviewsLoaded(true);
          }
        },
        (error) => {
          console.warn(`Gagal memuat ulasan realtime untuk ${productId}:`, error);
          setReviewsLoaded(true);
        },
      );
    });

    return () => {
      unsubscribes.forEach((unsub) => unsub());
    };
  }, [usePerProductFallback, boundedIdsKey]);

  const reviewsByProduct = useMemo(() => {
    if (usePerProductFallback) {
      return perProductReviews;
    }
    const grouped: Record<string, ProductReview[]> = {};
    groupReviews.forEach((rev) => {
      if (!rev.productId) return;
      if (!grouped[rev.productId]) {
        grouped[rev.productId] = [];
      }
      grouped[rev.productId].push(rev);
    });
    return grouped;
  }, [usePerProductFallback, groupReviews, perProductReviews]);

  const allReviews = useMemo(() => {
    if (!usePerProductFallback) {
      return groupReviews;
    }
    const merged = Object.values(perProductReviews).flat();
    return sortReviewsNewestFirst(merged);
  }, [usePerProductFallback, groupReviews, perProductReviews]);

  return {
    reviewsByProduct,
    allReviews,
    reviewsLoaded,
  };
}

import { STARTER_HERO_SLIDES } from '../../data/starterProducts';
import { LIMITS, sanitizeText, type HeroSlide } from '../../types';
import { isValidProductImageSource } from '../catalog-manager';

const HERO_SLIDES_STORAGE_KEY = 'high_parfums_hero_slides_v1';

export function readStoredHeroSlides(): HeroSlide[] | null {
  try {
    const raw = window.localStorage.getItem(HERO_SLIDES_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return null;
    const valid = parsed.filter(
      (item): item is HeroSlide =>
        Boolean(
          item &&
            typeof item === 'object' &&
            typeof (item as HeroSlide).id === 'string' &&
            typeof (item as HeroSlide).image === 'string' &&
            (item as HeroSlide).image.trim().length > 0,
        ),
    );
    return valid.length > 0 ? sortHeroSlides(valid) : null;
  } catch {
    return null;
  }
}

export function writeStoredHeroSlides(slides: HeroSlide[]): void {
  try {
    window.localStorage.setItem(HERO_SLIDES_STORAGE_KEY, JSON.stringify(sortHeroSlides(slides)));
  } catch {
    // Ignore storage quota errors
  }
}

export function sortHeroSlides(slides: HeroSlide[]): HeroSlide[] {
  return [...slides].sort((a, b) => {
    const orderDiff = (Number(a.order) || 0) - (Number(b.order) || 0);
    if (orderDiff !== 0) return orderDiff;
    return a.id.localeCompare(b.id);
  });
}

export function buildDefaultHeroSlides(): HeroSlide[] {
  return STARTER_HERO_SLIDES.map((s) => ({ ...s }));
}

export function sanitizeHeroSlideInput(input: {
  id?: string;
  title: string;
  subtitle: string;
  image: string;
  order: number;
  active: boolean;
}): HeroSlide {
  const cleanTitle = sanitizeText(input.title, LIMITS.MAX_HERO_TITLE_LENGTH);
  const cleanSubtitle = sanitizeText(input.subtitle, LIMITS.MAX_HERO_SUBTITLE_LENGTH);
  const cleanImage = sanitizeText(input.image, LIMITS.MAX_IMAGE_LENGTH);
  const cleanOrder = Math.max(0, Math.min(1000, Math.floor(Number(input.order) || 0)));
  const id =
    input.id && /^[a-zA-Z0-9_-]+$/.test(input.id)
      ? input.id.slice(0, 128)
      : `slide-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

  return {
    id,
    title: cleanTitle,
    subtitle: cleanSubtitle,
    image: isValidProductImageSource(cleanImage) ? cleanImage : '',
    order: cleanOrder,
    active: Boolean(input.active),
  };
}

export async function compressHeroImage(file: File): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Gagal membaca file gambar banner.'));
      image.src = objectUrl;
    });

    const maxDim = 1280;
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

    ctx.fillStyle = '#1b1716';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    const qualities = [0.82, 0.7, 0.58, 0.45, 0.35];
    for (const q of qualities) {
      const dataUrl = canvas.toDataURL('image/jpeg', q);
      if (dataUrl.length <= LIMITS.MAX_IMAGE_LENGTH - 500) {
        return dataUrl;
      }
    }

    const fallbackCanvas = document.createElement('canvas');
    fallbackCanvas.width = Math.max(1, Math.round(width * 0.72));
    fallbackCanvas.height = Math.max(1, Math.round(height * 0.72));
    const fCtx = fallbackCanvas.getContext('2d');
    if (fCtx) {
      fCtx.fillStyle = '#1b1716';
      fCtx.fillRect(0, 0, fallbackCanvas.width, fallbackCanvas.height);
      fCtx.drawImage(img, 0, 0, fallbackCanvas.width, fallbackCanvas.height);
      const smallUrl = fallbackCanvas.toDataURL('image/jpeg', 0.52);
      if (smallUrl.length <= LIMITS.MAX_IMAGE_LENGTH) {
        return smallUrl;
      }
    }

    throw new Error('Ukuran gambar banner terlalu besar setelah dikompresi. Pilih gambar lain.');
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

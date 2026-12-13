import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Image as ImageIcon,
  Pause,
  Play,
} from 'lucide-react';
import { STARTER_HERO_SLIDES } from '../data/starterProducts';
import type { HeroSlide } from '../types';

interface HomeHeroShowcaseProps {
  slides: HeroSlide[];
  isAdmin: boolean;
  onExploreCatalog: () => void;
  onNavigateAbout: () => void;
  onManageHeroSlides: () => void;
}

const AUTO_ADVANCE_MS = 4500;

export function HomeHeroShowcase({
  slides,
  isAdmin,
  onExploreCatalog,
  onNavigateAbout,
  onManageHeroSlides,
}: HomeHeroShowcaseProps) {
  const activeSlides = useMemo(() => {
    const visible = slides.filter((s) => s.active && s.image.trim().length > 0);
    return visible.length > 0 ? visible : STARTER_HERO_SLIDES;
  }, [slides]);

  const [currentIndex, setCurrentIndex] = useState(0);
  const [userPaused, setUserPaused] = useState(false);
  const [hoverPaused, setHoverPaused] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [failedImages, setFailedImages] = useState<Set<string>>(() => new Set());
  const touchStartXRef = useRef<number | null>(null);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReducedMotion(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    if (currentIndex >= activeSlides.length) {
      setCurrentIndex(0);
    }
  }, [activeSlides.length, currentIndex]);

  const isAutoPlaying = activeSlides.length > 1 && !userPaused && !hoverPaused && !reducedMotion;

  useEffect(() => {
    if (!isAutoPlaying) return;
    const timer = window.setInterval(() => {
      setCurrentIndex((prev) => (prev + 1) % activeSlides.length);
    }, AUTO_ADVANCE_MS);
    return () => window.clearInterval(timer);
  }, [isAutoPlaying, activeSlides.length]);

  const safeIndex = currentIndex % activeSlides.length;
  const currentSlide = activeSlides[safeIndex];

  const handlePrev = () => {
    setCurrentIndex((prev) => (prev - 1 + activeSlides.length) % activeSlides.length);
  };

  const handleNext = () => {
    setCurrentIndex((prev) => (prev + 1) % activeSlides.length);
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartXRef.current = e.touches[0]?.clientX ?? null;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartXRef.current === null || activeSlides.length <= 1) return;
    const endX = e.changedTouches[0]?.clientX ?? touchStartXRef.current;
    const delta = endX - touchStartXRef.current;
    touchStartXRef.current = null;
    if (Math.abs(delta) < 40) return;
    if (delta < 0) {
      handleNext();
    } else {
      handlePrev();
    }
  };

  return (
    <section
      aria-label="Sorotan Utama Descant Parfums"
      className="rounded-3xl overflow-hidden bg-[#181514] text-[#fafaf8] grid grid-cols-1 lg:grid-cols-12 items-stretch shadow-[0_24px_60px_-28px_rgba(24,21,20,0.45)]"
    >
      <div className="lg:col-span-5 p-6 sm:p-10 lg:p-12 flex flex-col justify-between gap-8 order-2 lg:order-1">
        <div className="space-y-5">
          <p className="text-[11px] uppercase tracking-[0.24em] text-[#c9ab81] font-semibold">
            Descant Parfums Atelier
          </p>

          <h1 className="font-serif text-[2.25rem] sm:text-5xl lg:text-[3.35rem] leading-[1.05] text-balance font-normal text-white">
            Wangi yang bercerita tentangmu.
          </h1>

          <p className="text-sm sm:text-[15px] text-[#d7d0c7] leading-relaxed max-w-md">
            Kurasi Eau de Parfum dan Extrait pilihan dengan karakter aroma yang halus, tahan lama, dan dirancang untuk meninggalkan kesan elegan di setiap pertemuan.
          </p>

          <div className="pt-1 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={onExploreCatalog}
              className="min-h-[46px] inline-flex items-center gap-2 px-6 py-3 bg-[#c9ab81] hover:bg-[#d8be98] text-[#181514] text-xs font-bold tracking-wider uppercase rounded-xl transition-colors whitespace-nowrap cursor-pointer"
            >
              <span>Jelajahi Koleksi</span>
              <ArrowUpRight className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={onNavigateAbout}
              className="min-h-[46px] px-4 py-3 text-[#efeae2] hover:text-[#c9ab81] text-xs font-semibold tracking-wide transition-colors underline underline-offset-8 decoration-white/25 hover:decoration-[#c9ab81] whitespace-nowrap cursor-pointer"
            >
              Tentang Kami
            </button>
          </div>
        </div>

        <div className="pt-5 border-t border-white/10 flex flex-wrap items-center justify-between gap-3 text-[11px] text-[#b8b0a6]">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <span>Extrait & Eau de Parfum</span>
            <span aria-hidden="true">·</span>
            <span>Packaging Berlapis Aman</span>
            <span aria-hidden="true">·</span>
            <span>Midtrans & DANA</span>
          </div>

          {isAdmin && (
            <button
              type="button"
              onClick={onManageHeroSlides}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#c9ab81] hover:text-white transition-colors cursor-pointer whitespace-nowrap"
            >
              <ImageIcon className="w-3.5 h-3.5" />
              <span>Atur Gambar Beranda</span>
            </button>
          )}
        </div>
      </div>

      <div
        className="lg:col-span-7 relative aspect-[16/10] sm:aspect-[16/9] lg:aspect-auto lg:min-h-[480px] bg-[#241e1d] overflow-hidden order-1 lg:order-2 select-none"
        onMouseEnter={() => setHoverPaused(true)}
        onMouseLeave={() => setHoverPaused(false)}
        onFocus={() => setHoverPaused(true)}
        onBlur={() => setHoverPaused(false)}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        {activeSlides.map((slide, index) => {
          const isCurrent = index === safeIndex;
          const imgFailed = failedImages.has(slide.id);

          return (
            <div
              key={slide.id}
              aria-hidden={!isCurrent}
              className={`absolute inset-0 transition-all duration-700 ease-out ${
                isCurrent ? 'opacity-100 scale-100 z-10' : 'opacity-0 scale-[1.03] z-0 pointer-events-none'
              }`}
            >
              {!imgFailed && slide.image ? (
                <img
                  src={slide.image}
                  alt={slide.title || 'Descant Parfums Showcase'}
                  referrerPolicy="no-referrer"
                  onError={() => {
                    setFailedImages((prev) => {
                      const next = new Set(prev);
                      next.add(slide.id);
                      return next;
                    });
                  }}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center p-10 bg-gradient-to-br from-[#26201f] via-[#342624] to-[#181514]">
                  <span className="font-serif text-3xl sm:text-4xl text-[#c9ab81] tracking-[0.2em]">
                    DESCANT PARFUMS
                  </span>
                </div>
              )}
            </div>
          );
        })}

        <div
          aria-hidden="true"
          className="absolute inset-0 z-20 bg-gradient-to-t from-[#141110]/85 via-[#141110]/20 to-transparent pointer-events-none"
        />

        <div className="absolute inset-x-0 bottom-0 z-30 p-4 sm:p-6 lg:p-7 flex flex-col gap-3">
          <div className="flex items-end justify-between gap-4">
            <div className="min-w-0 space-y-1">
              <p className="font-mono text-[11px] tracking-[0.18em] text-[#c9ab81] tabular-nums">
                {String(safeIndex + 1).padStart(2, '0')} /{' '}
                {String(activeSlides.length).padStart(2, '0')}
              </p>
              {currentSlide?.title && (
                <h2 className="font-serif text-xl sm:text-2xl text-white font-medium leading-tight truncate">
                  {currentSlide.title}
                </h2>
              )}
              {currentSlide?.subtitle && (
                <p className="text-xs text-[#e5dfd7] line-clamp-2 max-w-lg">
                  {currentSlide.subtitle}
                </p>
              )}
            </div>

            {activeSlides.length > 1 && (
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setUserPaused((p) => !p)}
                  aria-label={userPaused ? 'Lanjutkan putar otomatis' : 'Jeda putar otomatis'}
                  className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-black/45 hover:bg-black/70 border border-white/20 text-white flex items-center justify-center backdrop-blur-sm transition-colors cursor-pointer"
                >
                  {userPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                </button>
                <button
                  type="button"
                  onClick={handlePrev}
                  aria-label="Gambar sebelumnya"
                  className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-black/45 hover:bg-black/70 border border-white/20 text-white flex items-center justify-center backdrop-blur-sm transition-colors cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={handleNext}
                  aria-label="Gambar berikutnya"
                  className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-black/45 hover:bg-black/70 border border-white/20 text-white flex items-center justify-center backdrop-blur-sm transition-colors cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>

          {activeSlides.length > 1 && (
            <div className="flex items-center gap-1.5" role="tablist" aria-label="Pilih gambar sorotan">
              {activeSlides.map((slide, idx) => {
                const isSelected = idx === safeIndex;
                return (
                  <button
                    key={slide.id}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    aria-label={`Tampilkan gambar ${idx + 1}: ${slide.title || 'Descant Parfums'}`}
                    onClick={() => setCurrentIndex(idx)}
                    className={`h-1.5 rounded-full transition-all cursor-pointer ${
                      isSelected
                        ? 'flex-1 max-w-12 bg-[#c9ab81]'
                        : 'w-5 bg-white/35 hover:bg-white/65'
                    }`}
                  />
                );
              })}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

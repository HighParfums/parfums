import { ArrowLeft, ArrowUpRight, ShieldCheck, Sparkles, Truck } from 'lucide-react';

interface AboutPageProps {
  onBackHome: () => void;
  onSelectCategory: (category: 'Semua' | 'Pria' | 'Wanita') => void;
}

export function AboutPage({ onBackHome, onSelectCategory }: AboutPageProps) {
  return (
    <div className="max-w-4xl mx-auto w-full space-y-8 py-4 sm:py-6">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#e8e4dc]">
        <div>
          <p className="text-[11px] uppercase tracking-[0.18em] text-[#8f6c43] font-semibold">
            Beranda / Tentang Kami
          </p>
          <h1 className="font-serif text-3xl sm:text-4xl text-[#181514] mt-1">
            Tentang Descant Parfums
          </h1>
        </div>

        <button
          type="button"
          onClick={onBackHome}
          className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2 bg-white border border-[#ded9cf] hover:border-[#181514] text-xs font-semibold text-[#181514] rounded-xl cursor-pointer transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Kembali ke Beranda</span>
        </button>
      </div>

      <section className="bg-[#1b1716] text-white rounded-2xl p-6 sm:p-10 space-y-4">
        <p className="text-[11px] uppercase tracking-[0.2em] text-[#c9ab81] font-semibold">
          The Art of Fragrance
        </p>
        <h2 className="font-serif text-3xl sm:text-4xl leading-tight text-balance">
          Aroma yang dikurasi dengan ketelitian untuk menemani setiap momen berharga.
        </h2>
        <p className="text-sm text-[#dcd6ce] leading-relaxed max-w-2xl">
          Descant Parfums menghadirkan koleksi wewangian pilihan untuk pria dan wanita—mulai dari karakter floral lembut, citrus segar untuk aktivitas siang, hingga aroma woody dan oud yang mendalam pada malam hari.
        </p>

        <div className="pt-2 flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => onSelectCategory('Semua')}
            className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 bg-[#c9ab81] hover:bg-[#d8be98] text-[#181514] text-xs font-bold uppercase tracking-wider rounded-xl transition-colors cursor-pointer"
          >
            <span>Lihat Semua Koleksi</span>
            <ArrowUpRight className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => onSelectCategory('Pria')}
            className="min-h-[44px] px-4 py-2.5 border border-white/25 hover:bg-white/10 text-white text-xs font-semibold uppercase tracking-wider rounded-xl transition-colors cursor-pointer"
          >
            Koleksi Pria
          </button>
          <button
            type="button"
            onClick={() => onSelectCategory('Wanita')}
            className="min-h-[44px] px-4 py-2.5 border border-white/25 hover:bg-white/10 text-white text-xs font-semibold uppercase tracking-wider rounded-xl transition-colors cursor-pointer"
          >
            Koleksi Wanita
          </button>
        </div>
      </section>

      <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white border border-[#e4e0d8] rounded-2xl p-5 sm:p-6 space-y-2.5">
          <div className="w-10 h-10 rounded-xl bg-[#f5f2ec] text-[#5c2b35] flex items-center justify-center">
            <Sparkles className="w-5 h-5" />
          </div>
          <h3 className="font-serif text-xl font-semibold text-[#181514]">Aroma Pilihan</h3>
          <p className="text-xs sm:text-sm text-[#6b655f] leading-relaxed">
            Setiap varian diseleksi untuk keseimbangan top, heart, dan base notes agar bertahan nyaman sepanjang hari.
          </p>
        </div>

        <div className="bg-white border border-[#e4e0d8] rounded-2xl p-5 sm:p-6 space-y-2.5">
          <div className="w-10 h-10 rounded-xl bg-[#f5f2ec] text-[#5c2b35] flex items-center justify-center">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <h3 className="font-serif text-xl font-semibold text-[#181514]">Packaging Aman</h3>
          <p className="text-xs sm:text-sm text-[#6b655f] leading-relaxed">
            Dikemas dengan pelindung botol berlapis serta segel rapi sebelum diserahkan ke ekspedisi pilihan Anda.
          </p>
        </div>

        <div className="bg-white border border-[#e4e0d8] rounded-2xl p-5 sm:p-6 space-y-2.5">
          <div className="w-10 h-10 rounded-xl bg-[#f5f2ec] text-[#5c2b35] flex items-center justify-center">
            <Truck className="w-5 h-5" />
          </div>
          <h3 className="font-serif text-xl font-semibold text-[#181514]">Pembayaran Fleksibel</h3>
          <p className="text-xs sm:text-sm text-[#6b655f] leading-relaxed">
            Mendukung pembayaran QRIS, Virtual Account, e-wallet via Midtrans, maupun konfirmasi langsung melalui DANA.
          </p>
        </div>
      </section>
    </div>
  );
}

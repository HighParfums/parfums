import { ShoppingBag } from 'lucide-react';

interface NavbarProps {
  isAdmin: boolean;
  cartCount: number;
  onOpenAccount: () => void;
  onOpenCart: () => void;
  onSelectCategory?: (category: 'Semua' | 'Pria' | 'Wanita') => void;
}

export function Navbar({
  isAdmin,
  cartCount,
  onOpenAccount,
  onOpenCart,
  onSelectCategory,
}: NavbarProps) {
  return (
    <header className="sticky top-0 z-30 bg-[#fafaf8]/92 backdrop-blur-md border-b border-[#e8e4dc]">
      <div className="max-w-[1200px] mx-auto px-4 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-4 sm:gap-8">
        <a
          href="#top"
          className="inline-flex items-center gap-2 font-serif text-xl sm:text-2xl font-bold tracking-[0.1em] text-[#181514] whitespace-nowrap shrink-0"
        >
          <img
            src="./favicon.svg"
            alt=""
            aria-hidden="true"
            className="w-6 h-6 sm:w-7 sm:h-7 rounded-lg shrink-0"
          />
          <span>High Parfums</span>
        </a>

        <nav className="hidden md:flex items-center gap-6 text-[13px] font-medium text-[#5b554f]">
          <button
            type="button"
            onClick={() => onSelectCategory?.('Semua')}
            className="hover:text-[#181514] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Koleksi
          </button>
          <button
            type="button"
            onClick={() => onSelectCategory?.('Pria')}
            className="hover:text-[#181514] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Pria
          </button>
          <button
            type="button"
            onClick={() => onSelectCategory?.('Wanita')}
            className="hover:text-[#181514] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Wanita
          </button>
          <a
            href="#tentang"
            className="hover:text-[#181514] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
          >
            Tentang
          </a>
          <button
            type="button"
            onClick={onOpenAccount}
            className="hover:text-[#181514] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Akun
          </button>
          {isAdmin && (
            <a
              href="#admin"
              className="hover:text-[#5c2b35] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Admin
            </a>
          )}
        </nav>

        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={onOpenCart}
            className="min-h-[40px] sm:min-h-[42px] inline-flex items-center gap-2 px-3.5 sm:px-4 py-2 text-xs font-semibold text-white bg-[#181514] hover:bg-[#5c2b35] rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums"
          >
            <ShoppingBag className="w-3.5 h-3.5 shrink-0" />
            <span>Keranjang ({cartCount})</span>
          </button>
        </div>
      </div>
    </header>
  );
}

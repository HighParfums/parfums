import { ShoppingBag } from 'lucide-react';

export type NavPageId = 'home' | 'category' | 'about' | 'orders' | 'account' | 'admin';

interface NavbarProps {
  isAdmin: boolean;
  cartCount: number;
  activePage: NavPageId;
  activeCategory: string;
  onNavigateHome: () => void;
  onSelectCategory: (category: 'Semua' | 'Pria' | 'Wanita') => void;
  onNavigateAbout: () => void;
  onNavigateOrders: () => void;
  onNavigateAccount: () => void;
  onNavigateAdmin: () => void;
  onOpenCart: () => void;
}

export function Navbar({
  isAdmin,
  cartCount,
  activePage,
  activeCategory,
  onNavigateHome,
  onSelectCategory,
  onNavigateAbout,
  onNavigateOrders,
  onNavigateAccount,
  onNavigateAdmin,
  onOpenCart,
}: NavbarProps) {
  const navLinkClass = (isActive: boolean) =>
    `transition-colors whitespace-nowrap shrink-0 cursor-pointer py-1 ${
      isActive
        ? 'text-[#181514] font-semibold underline decoration-[#5c2b35] decoration-2 underline-offset-8'
        : 'hover:text-[#181514] hover:underline underline-offset-8'
    }`;

  return (
    <header className="sticky top-0 z-30 bg-[#fafaf8]/92 backdrop-blur-md border-b border-[#e8e4dc]">
      <div className="max-w-[1200px] mx-auto px-4 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-4 sm:gap-8">
        <button
          type="button"
          onClick={onNavigateHome}
          className="inline-flex items-center gap-2 font-serif text-xl sm:text-2xl font-bold tracking-[0.1em] text-[#181514] whitespace-nowrap shrink-0 cursor-pointer"
        >
          <img
            src="./favicon.svg"
            alt=""
            aria-hidden="true"
            className="w-6 h-6 sm:w-7 sm:h-7 rounded-lg shrink-0"
          />
          <span>Descant Parfums</span>
        </button>

        <nav
          aria-label="Navigasi utama"
          className="hidden md:flex items-center gap-5 lg:gap-6 text-[13px] font-medium text-[#5b554f]"
        >
          <button
            type="button"
            onClick={onNavigateHome}
            className={navLinkClass(activePage === 'home')}
          >
            Beranda
          </button>
          <button
            type="button"
            onClick={() => onSelectCategory('Semua')}
            className={navLinkClass(
              activePage === 'category' &&
                activeCategory !== 'Pria' &&
                activeCategory !== 'Wanita',
            )}
          >
            Koleksi
          </button>
          <button
            type="button"
            onClick={() => onSelectCategory('Pria')}
            className={navLinkClass(activePage === 'category' && activeCategory === 'Pria')}
          >
            Pria
          </button>
          <button
            type="button"
            onClick={() => onSelectCategory('Wanita')}
            className={navLinkClass(activePage === 'category' && activeCategory === 'Wanita')}
          >
            Wanita
          </button>
          <button
            type="button"
            onClick={onNavigateOrders}
            className={navLinkClass(activePage === 'orders')}
          >
            Pesanan
          </button>
          <button
            type="button"
            onClick={onNavigateAbout}
            className={navLinkClass(activePage === 'about')}
          >
            Tentang
          </button>
          <button
            type="button"
            onClick={onNavigateAccount}
            className={navLinkClass(activePage === 'account')}
          >
            Profil
          </button>
          {isAdmin && (
            <button
              type="button"
              onClick={onNavigateAdmin}
              className={navLinkClass(activePage === 'admin')}
            >
              Admin
            </button>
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

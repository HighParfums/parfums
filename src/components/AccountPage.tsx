import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  LogOut,
  MapPin,
  Package,
  ShieldCheck,
  User as UserIcon,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { LIMITS } from '../types';

interface AccountPageProps {
  onBackToStore: () => void;
  onOpenOrders: () => void;
  onShowToast: (message: string) => void;
}

export function AccountPage({
  onBackToStore,
  onOpenOrders,
  onShowToast,
}: AccountPageProps) {
  const {
    user,
    profile,
    isAdmin,
    authLoading,
    loginWithGoogle,
    logout,
    updateShippingProfile,
  } = useAuth();

  const [displayName, setDisplayName] = useState('');
  const [phone, setPhone] = useState('');
  const [defaultAddress, setDefaultAddress] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);

  useEffect(() => {
    setDisplayName(profile?.displayName || user?.displayName || '');
    setPhone(profile?.phone || '');
    setDefaultAddress(profile?.defaultAddress || '');
  }, [profile, user]);

  const handleSaveProfile = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!user) return;
    setSavingProfile(true);
    try {
      await updateShippingProfile({
        displayName,
        phone,
        defaultAddress,
      });
      onShowToast('Profil pengiriman berhasil disimpan.');
    } catch (error) {
      console.error(error);
      onShowToast('Gagal menyimpan profil.');
    } finally {
      setSavingProfile(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto w-full space-y-6 py-4 sm:py-6">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#e8e4dc]">
        <div>
          <p className="text-[11px] uppercase tracking-[0.18em] text-[#8f6c43] font-semibold">
            Beranda / Akun Pelanggan
          </p>
          <h1 className="font-serif text-3xl sm:text-4xl text-[#181514] mt-1">
            {user ? 'Akun & Alamat Pengiriman' : 'Masuk ke High Parfums'}
          </h1>
        </div>

        <button
          type="button"
          onClick={onBackToStore}
          className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2 bg-white border border-[#ded9cf] hover:border-[#181514] text-xs font-semibold text-[#181514] rounded-xl cursor-pointer transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Kembali ke Beranda</span>
        </button>
      </div>

      {!user ? (
        <div className="bg-white border border-[#e4e0d8] rounded-2xl p-6 sm:p-10 max-w-md mx-auto space-y-6">
          <div className="space-y-2.5">
            <div className="w-12 h-12 rounded-2xl bg-[#181514] text-white flex items-center justify-center">
              <UserIcon className="w-5 h-5" />
            </div>
            <h2 className="font-serif text-3xl text-[#181514] leading-tight">
              Selamat datang di High Parfums
            </h2>
            <p className="text-sm text-[#6b655f] leading-relaxed">
              Masuk dengan Google untuk menyimpan nama penerima, nomor WhatsApp, dan alamat pengiriman default Anda.
            </p>
          </div>

          <button
            type="button"
            disabled={authLoading}
            onClick={() => void loginWithGoogle()}
            className="w-full min-h-[48px] px-5 py-3 bg-[#181514] hover:bg-[#5c2b35] text-white text-sm font-semibold rounded-xl transition-colors cursor-pointer disabled:opacity-50 inline-flex items-center justify-center gap-3"
          >
            <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#EA4335"
                d="M12 10.2v3.9h5.5c-.2 1.3-1.5 3.8-5.5 3.8-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.7 3.3 14.6 2.4 12 2.4 6.7 2.4 2.4 6.7 2.4 12s4.3 9.6 9.6 9.6c5.5 0 9.2-3.9 9.2-9.4 0-.6-.1-1.1-.2-1.6H12z"
              />
              <path
                fill="#4285F4"
                d="M3.5 7.4l3.2 2.3C7.6 7.9 9.6 6.6 12 6.6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.7 3.3 14.6 2.4 12 2.4 8.3 2.4 5.1 4.5 3.5 7.4z"
              />
              <path
                fill="#FBBC05"
                d="M12 21.6c2.5 0 4.7-.8 6.3-2.3l-2.9-2.4c-.8.6-1.9 1-3.4 1-2.6 0-4.8-1.7-5.6-4.1l-3.2 2.5c1.6 3.1 4.9 5.3 8.8 5.3z"
              />
              <path
                fill="#34A853"
                d="M21.2 12.2c0-.6-.1-1.1-.2-1.6H12v3.9h5.5c-.3 1.2-1 2.2-2.1 2.9l2.9 2.4c1.7-1.6 2.9-4 2.9-7.6z"
              />
            </svg>
            <span>{authLoading ? 'Menghubungkan...' : 'Lanjutkan dengan Google'}</span>
          </button>

          <p className="text-xs text-[#8a827a] pt-4 border-t border-[#efece6] leading-relaxed">
            Akses cepat tanpa kata sandi tambahan. Privasi akun Anda terjaga.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          <section className="bg-white border border-[#e4e0d8] rounded-2xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-4 min-w-0">
              {user.photoURL ? (
                <img
                  src={user.photoURL}
                  alt={profile?.displayName || user.displayName || 'Foto Akun'}
                  referrerPolicy="no-referrer"
                  className="w-14 h-14 rounded-full object-cover border border-[#ded9cf] shrink-0"
                />
              ) : (
                <div className="w-14 h-14 rounded-full bg-[#181514] text-white flex items-center justify-center font-serif text-2xl shrink-0">
                  {(profile?.displayName || user.email || 'U')[0].toUpperCase()}
                </div>
              )}

              <div className="min-w-0">
                <h2 className="font-serif text-2xl font-semibold text-[#181514] truncate">
                  {profile?.displayName || user.displayName || 'Pengguna'}
                </h2>
                <p className="text-xs text-[#6b655f] truncate">{user.email}</p>
                <p className="mt-1 flex items-center gap-1.5 text-xs text-[#6b655f]">
                  <span className="font-semibold text-[#5c2b35]">
                    {isAdmin ? 'Admin Toko' : 'Pelanggan'}
                  </span>
                  {user.emailVerified && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1 text-[#426b58]">
                        <ShieldCheck className="w-3.5 h-3.5" />
                        <span>Terverifikasi</span>
                      </span>
                    </>
                  )}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto shrink-0">
              <button
                type="button"
                onClick={onOpenOrders}
                className="inline-flex items-center justify-center gap-1.5 min-h-[42px] px-4 py-2 text-xs font-semibold text-white bg-[#181514] hover:bg-[#5c2b35] rounded-xl cursor-pointer transition-colors"
              >
                <Package className="w-3.5 h-3.5" />
                <span>Menu Pesanan</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => void logout()}
                className="inline-flex items-center justify-center gap-1.5 min-h-[42px] px-4 py-2 text-xs font-semibold text-[#5b554f] hover:text-[#9f2f2f] bg-[#fafaf8] border border-[#e4e0d8] hover:border-[#e6c9c9] rounded-xl cursor-pointer transition-colors"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Keluar</span>
              </button>
            </div>
          </section>

          <section className="bg-white border border-[#e4e0d8] rounded-2xl p-5 sm:p-7 space-y-5">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-[#f3f1ed] text-[#5c2b35] flex items-center justify-center shrink-0 mt-0.5">
                <MapPin className="w-4 h-4" />
              </div>
              <div>
                <h3 className="font-serif text-2xl font-semibold text-[#181514]">
                  Informasi Pengiriman
                </h3>
                <p className="text-xs text-[#6b655f] mt-1">
                  Data di bawah otomatis terisi saat Anda melakukan checkout pembelian parfum.
                </p>
              </div>
            </div>

            <form onSubmit={handleSaveProfile} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="block space-y-1.5">
                  <span className="text-xs font-semibold text-[#4a4540]">Nama Lengkap</span>
                  <input
                    type="text"
                    required
                    maxLength={LIMITS.MAX_NAME_LENGTH}
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 py-2.5 text-base sm:text-sm bg-[#fafaf8] border border-[#e4e0d8] rounded-xl focus:outline-none focus:border-[#5c2b35]"
                  />
                </label>

                <label className="block space-y-1.5">
                  <span className="text-xs font-semibold text-[#4a4540]">Nomor WhatsApp</span>
                  <input
                    type="tel"
                    maxLength={LIMITS.MAX_PHONE_LENGTH}
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="08xxxxxxxxxx"
                    className="w-full min-h-[44px] px-3.5 py-2.5 text-base sm:text-sm bg-[#fafaf8] border border-[#e4e0d8] rounded-xl focus:outline-none focus:border-[#5c2b35]"
                  />
                </label>
              </div>

              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-[#4a4540]">Alamat Pengiriman</span>
                <textarea
                  rows={3}
                  maxLength={LIMITS.MAX_ADDRESS_LENGTH}
                  value={defaultAddress}
                  onChange={(e) => setDefaultAddress(e.target.value)}
                  placeholder="Jalan, nomor rumah, kecamatan, kota, kode pos"
                  className="w-full px-3.5 py-2.5 text-base sm:text-sm bg-[#fafaf8] border border-[#e4e0d8] rounded-xl focus:outline-none focus:border-[#5c2b35]"
                />
              </label>

              <button
                type="submit"
                disabled={savingProfile}
                className="min-h-[46px] px-6 py-2.5 bg-[#181514] hover:bg-[#5c2b35] text-white text-xs font-semibold rounded-xl transition-colors cursor-pointer disabled:opacity-50"
              >
                {savingProfile ? 'Menyimpan...' : 'Simpan Data Pengiriman'}
              </button>
            </form>
          </section>
        </div>
      )}
    </div>
  );
}

import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Circle,
  LogOut,
  Package,
  Phone,
  ShieldCheck,
  Truck,
  User as UserIcon,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { formatFullDeliveryAddress, LIMITS } from '../types';

interface AccountPageProps {
  onBackToStore: () => void;
  onOpenOrders?: () => void;
  onShowToast: (message: string) => void;
}

const ADDRESS_LABEL_PRESETS = ['Rumah', 'Kantor', 'Apartemen', 'Kost'] as const;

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
    authError,
    loginWithGoogle,
    logout,
    updateShippingProfile,
    clearAuthError,
  } = useAuth();

  const [displayName, setDisplayName] = useState('');
  const [phone, setPhone] = useState('');
  const [alternatePhone, setAlternatePhone] = useState('');
  const [addressLabel, setAddressLabel] = useState('Rumah');
  const [province, setProvince] = useState('');
  const [city, setCity] = useState('');
  const [district, setDistrict] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [defaultAddress, setDefaultAddress] = useState('');
  const [deliveryNotes, setDeliveryNotes] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);

  useEffect(() => {
    setDisplayName(profile?.displayName || user?.displayName || '');
    setPhone(profile?.phone || '');
    setAlternatePhone(profile?.alternatePhone || '');
    setAddressLabel(profile?.addressLabel || 'Rumah');
    setProvince(profile?.province || '');
    setCity(profile?.city || '');
    setDistrict(profile?.district || '');
    setPostalCode(profile?.postalCode || '');
    setDefaultAddress(profile?.defaultAddress || '');
    setDeliveryNotes(profile?.deliveryNotes || '');
  }, [profile, user]);

  const completeness = useMemo(() => {
    const checks = [
      { key: 'name', label: 'Nama penerima lengkap', ok: displayName.trim().length >= 2 },
      { key: 'phone', label: 'Nomor WhatsApp aktif', ok: phone.trim().length >= 6 },
      {
        key: 'region',
        label: 'Provinsi, kota & kecamatan',
        ok:
          province.trim().length >= 2 &&
          city.trim().length >= 2 &&
          district.trim().length >= 2,
      },
      { key: 'postal', label: 'Kode pos pengantaran', ok: postalCode.trim().length >= 4 },
      {
        key: 'street',
        label: 'Detail alamat jalan & nomor rumah',
        ok: defaultAddress.trim().length >= 5,
      },
    ];
    const done = checks.filter((c) => c.ok).length;
    const percent = Math.round((done / checks.length) * 100);
    return { checks, done, total: checks.length, percent };
  }, [displayName, phone, province, city, district, postalCode, defaultAddress]);

  const formattedAddressPreview = useMemo(
    () =>
      formatFullDeliveryAddress({
        defaultAddress,
        district,
        city,
        province,
        postalCode,
        deliveryNotes,
      }),
    [defaultAddress, district, city, province, postalCode, deliveryNotes],
  );

  const handleSaveProfile = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!user) return;

    if (displayName.trim().length < 2) {
      onShowToast('Masukkan nama lengkap penerima minimal 2 karakter.');
      return;
    }
    if (phone.trim().length < 6) {
      onShowToast('Masukkan nomor WhatsApp aktif minimal 6 digit agar kurir mudah menghubungi.');
      return;
    }
    if (defaultAddress.trim().length < 5) {
      onShowToast('Lengkapi alamat jalan & nomor rumah untuk pengantaran produk.');
      return;
    }

    setSavingProfile(true);
    try {
      await updateShippingProfile({
        displayName,
        phone,
        alternatePhone,
        addressLabel: addressLabel || 'Rumah',
        province,
        city,
        district,
        postalCode,
        defaultAddress,
        deliveryNotes,
      });
      onShowToast('Data diri & alamat pengantaran lengkap berhasil disimpan.');
    } catch (error) {
      console.error(error);
      onShowToast('Gagal menyimpan profil pengantaran. Periksa koneksi dan coba lagi.');
    } finally {
      setSavingProfile(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto w-full space-y-6 py-4 sm:py-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-[#e8e4dc]">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-xs text-[#6b655f]">
            <button
              type="button"
              onClick={onBackToStore}
              className="inline-flex items-center gap-1 hover:text-[#181514] cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Beranda</span>
            </button>
            <span aria-hidden="true">/</span>
            <span className="text-[#8f6c43] font-semibold">Profil Pelanggan</span>
          </div>
          <h1 className="font-serif text-3xl sm:text-4xl text-[#181514]">
            {user ? 'Profil & Data Pengantaran' : 'Masuk ke Descant Parfums'}
          </h1>
          <p className="text-xs sm:text-sm text-[#6b655f]">
            Lengkapi identitas penerima dan detail alamat pengantaran agar proses checkout lebih cepat dan akurat.
          </p>
        </div>

        <button
          type="button"
          onClick={onBackToStore}
          className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2 bg-white border border-[#ded9cf] hover:border-[#181514] text-xs font-semibold text-[#181514] rounded-xl cursor-pointer transition-colors self-start sm:self-auto shrink-0 whitespace-nowrap"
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
              Selamat datang di Descant Parfums
            </h2>
            <p className="text-sm text-[#6b655f] leading-relaxed">
              Masuk dengan Google untuk melengkapi data diri pengantaran produk, mempercepat checkout, dan memantau riwayat pesanan Anda.
            </p>
          </div>

          {authError && (
            <div
              role="alert"
              className="bg-[#fdeceb] border border-[#f2c6c2] rounded-xl p-3.5 flex items-start gap-2.5 text-xs text-[#8d2f2f]"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="flex-1 leading-relaxed">{authError}</span>
              <button
                type="button"
                onClick={clearAuthError}
                aria-label="Tutup pesan error login"
                className="text-[#8d2f2f] hover:opacity-75 cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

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
            Akses cepat tanpa kata sandi tambahan. Privasi akun & alamat pengantaran Anda tersimpan aman.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Modern Editorial Profile Header */}
          <section className="bg-white border border-[#e4e0d8] rounded-2xl overflow-hidden">
            <div className="bg-[#f6f3ed] px-5 sm:px-7 py-5 sm:py-6 flex flex-col md:flex-row md:items-center justify-between gap-5">
              <div className="flex items-center gap-4 min-w-0">
                {user.photoURL ? (
                  <img
                    src={user.photoURL}
                    alt={profile?.displayName || user.displayName || 'Foto Profil'}
                    referrerPolicy="no-referrer"
                    className="w-16 h-16 rounded-2xl object-cover border border-[#d9d2c7] shrink-0"
                  />
                ) : (
                  <div className="w-16 h-16 rounded-2xl bg-[#181514] text-white flex items-center justify-center font-serif text-3xl shrink-0">
                    {(profile?.displayName || user.email || 'U')[0].toUpperCase()}
                  </div>
                )}

                <div className="min-w-0 space-y-1">
                  <p className="text-[11px] uppercase tracking-[0.18em] text-[#8f6c43] font-semibold">
                    Member Atelier
                  </p>
                  <h2 className="font-serif text-2xl sm:text-3xl font-semibold text-[#181514] truncate leading-tight">
                    {profile?.displayName || user.displayName || 'Pengguna'}
                  </h2>
                  <p className="text-xs text-[#6b655f] flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="truncate">{user.email}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-semibold text-[#5c2b35]">
                      {isAdmin ? 'Admin Toko' : 'Pelanggan'}
                    </span>
                    {user.emailVerified && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1 text-[#1f7a47] font-medium">
                          <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                          <span>Terverifikasi</span>
                        </span>
                      </>
                    )}
                  </p>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center gap-3 shrink-0">
                <div className="bg-white border border-[#e4e0d8] rounded-xl px-4 py-2.5 min-w-[190px] space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-[#6b655f] font-medium">Data Pengantaran</span>
                    <span
                      className={`font-semibold tabular-nums ${
                        completeness.percent === 100 ? 'text-[#1f7a47]' : 'text-[#5c2b35]'
                      }`}
                    >
                      {completeness.percent}%
                    </span>
                  </div>
                  <div className="h-1.5 w-full bg-[#ece8e1] rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        completeness.percent === 100 ? 'bg-[#1f7a47]' : 'bg-[#5c2b35]'
                      }`}
                      style={{ width: `${completeness.percent}%` }}
                    />
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => void logout()}
                  className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 py-2 text-xs font-semibold text-[#5b554f] hover:text-[#9f2f2f] bg-white border border-[#ded9cf] hover:border-[#e6c9c9] rounded-xl cursor-pointer transition-colors whitespace-nowrap"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Keluar</span>
                </button>
              </div>
            </div>
          </section>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <form
              onSubmit={handleSaveProfile}
              className="lg:col-span-8 bg-white border border-[#e4e0d8] rounded-2xl p-5 sm:p-7 space-y-6"
            >
                {/* Section 1: Personal Recipient Identity */}
                <div className="space-y-4">
                  <div className="flex items-start gap-3 pb-3 border-b border-[#efece5]">
                    <div className="w-9 h-9 rounded-xl bg-[#f3f1ed] text-[#5c2b35] flex items-center justify-center shrink-0">
                      <Phone className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="font-serif text-xl sm:text-2xl font-semibold text-[#181514]">
                        Identitas & Kontak Penerima
                      </h3>
                      <p className="text-xs text-[#6b655f]">
                        Digunakan oleh kurir saat pengantaran paket parfum ke lokasi Anda.
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <label className="block space-y-1.5 sm:col-span-2">
                      <span className="text-xs font-semibold text-[#3f3a36]">
                        Nama Lengkap Penerima <span className="text-[#9f2f2f]">*</span>
                      </span>
                      <input
                        type="text"
                        required
                        minLength={2}
                        maxLength={LIMITS.MAX_NAME_LENGTH}
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        placeholder="Nama lengkap sesuai penerima paket"
                        className="w-full min-h-[44px] px-3.5 py-2.5 text-base sm:text-sm bg-[#fafaf8] border border-[#e4e0d8] rounded-xl focus:outline-none focus:border-[#5c2b35]"
                      />
                    </label>

                    <label className="block space-y-1.5">
                      <span className="text-xs font-semibold text-[#3f3a36]">
                        Nomor WhatsApp Utama <span className="text-[#9f2f2f]">*</span>
                      </span>
                      <input
                        type="tel"
                        required
                        minLength={6}
                        maxLength={LIMITS.MAX_PHONE_LENGTH}
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="08xxxxxxxxxx"
                        className="w-full min-h-[44px] px-3.5 py-2.5 text-base sm:text-sm bg-[#fafaf8] border border-[#e4e0d8] rounded-xl focus:outline-none focus:border-[#5c2b35] tabular-nums"
                      />
                    </label>

                    <label className="block space-y-1.5">
                      <span className="text-xs font-semibold text-[#3f3a36]">
                        Nomor Telepon Cadangan (Opsional)
                      </span>
                      <input
                        type="tel"
                        maxLength={LIMITS.MAX_PHONE_LENGTH}
                        value={alternatePhone}
                        onChange={(e) => setAlternatePhone(e.target.value)}
                        placeholder="Nomor keluarga / penerima pengganti"
                        className="w-full min-h-[44px] px-3.5 py-2.5 text-base sm:text-sm bg-[#fafaf8] border border-[#e4e0d8] rounded-xl focus:outline-none focus:border-[#5c2b35] tabular-nums"
                      />
                    </label>
                  </div>
                </div>

                {/* Section 2: Complete Delivery Address */}
                <div className="space-y-4">
                  <div className="flex items-start gap-3 pb-3 border-b border-[#efece5]">
                    <div className="w-9 h-9 rounded-xl bg-[#f3f1ed] text-[#8f6c43] flex items-center justify-center shrink-0">
                      <Truck className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="font-serif text-xl sm:text-2xl font-semibold text-[#181514]">
                        Alamat Pengantaran Lengkap
                      </h3>
                      <p className="text-xs text-[#6b655f]">
                        Isi wilayah, kode pos, detail jalan, dan patokan agar pengantaran tepat sasaran.
                      </p>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <span className="text-xs font-semibold text-[#3f3a36] block">
                      Label Lokasi Pengantaran
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      {ADDRESS_LABEL_PRESETS.map((preset) => {
                        const selected = addressLabel.toLowerCase() === preset.toLowerCase();
                        return (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => setAddressLabel(preset)}
                            className={`min-h-[38px] px-3.5 py-1.5 text-xs font-semibold rounded-xl border transition-colors cursor-pointer ${
                              selected
                                ? 'bg-[#181514] text-white border-[#181514]'
                                : 'bg-[#fafaf8] text-[#5b554f] border-[#e4e0d8] hover:border-[#181514]'
                            }`}
                          >
                            {preset}
                          </button>
                        );
                      })}
                      <input
                        type="text"
                        maxLength={LIMITS.MAX_ADDRESS_LABEL_LENGTH}
                        value={addressLabel}
                        onChange={(e) => setAddressLabel(e.target.value)}
                        placeholder="Label lain..."
                        aria-label="Label alamat kustom"
                        className="min-h-[38px] w-36 px-3 py-1.5 text-xs bg-[#fafaf8] border border-[#e4e0d8] rounded-xl focus:outline-none focus:border-[#5c2b35]"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <label className="block space-y-1.5">
                      <span className="text-xs font-semibold text-[#3f3a36]">
                        Provinsi <span className="text-[#9f2f2f]">*</span>
                      </span>
                      <input
                        type="text"
                        required
                        maxLength={LIMITS.MAX_REGION_LENGTH}
                        value={province}
                        onChange={(e) => setProvince(e.target.value)}
                        placeholder="Contoh: Jawa Barat"
                        className="w-full min-h-[44px] px-3.5 py-2.5 text-base sm:text-sm bg-[#fafaf8] border border-[#e4e0d8] rounded-xl focus:outline-none focus:border-[#5c2b35]"
                      />
                    </label>

                    <label className="block space-y-1.5">
                      <span className="text-xs font-semibold text-[#3f3a36]">
                        Kota / Kabupaten <span className="text-[#9f2f2f]">*</span>
                      </span>
                      <input
                        type="text"
                        required
                        maxLength={LIMITS.MAX_REGION_LENGTH}
                        value={city}
                        onChange={(e) => setCity(e.target.value)}
                        placeholder="Contoh: Kota Bandung"
                        className="w-full min-h-[44px] px-3.5 py-2.5 text-base sm:text-sm bg-[#fafaf8] border border-[#e4e0d8] rounded-xl focus:outline-none focus:border-[#5c2b35]"
                      />
                    </label>

                    <label className="block space-y-1.5">
                      <span className="text-xs font-semibold text-[#3f3a36]">
                        Kecamatan & Kelurahan <span className="text-[#9f2f2f]">*</span>
                      </span>
                      <input
                        type="text"
                        required
                        maxLength={LIMITS.MAX_REGION_LENGTH}
                        value={district}
                        onChange={(e) => setDistrict(e.target.value)}
                        placeholder="Contoh: Kec. Coblong, Kel. Dago"
                        className="w-full min-h-[44px] px-3.5 py-2.5 text-base sm:text-sm bg-[#fafaf8] border border-[#e4e0d8] rounded-xl focus:outline-none focus:border-[#5c2b35]"
                      />
                    </label>

                    <label className="block space-y-1.5">
                      <span className="text-xs font-semibold text-[#3f3a36]">
                        Kode Pos <span className="text-[#9f2f2f]">*</span>
                      </span>
                      <input
                        type="text"
                        inputMode="numeric"
                        required
                        maxLength={LIMITS.MAX_POSTAL_CODE_LENGTH}
                        value={postalCode}
                        onChange={(e) => setPostalCode(e.target.value.replace(/[^0-9A-Za-z -]/g, ''))}
                        placeholder="Contoh: 40135"
                        className="w-full min-h-[44px] px-3.5 py-2.5 text-base sm:text-sm bg-[#fafaf8] border border-[#e4e0d8] rounded-xl focus:outline-none focus:border-[#5c2b35] tabular-nums"
                      />
                    </label>
                  </div>

                  <label className="block space-y-1.5">
                    <span className="text-xs font-semibold text-[#3f3a36]">
                      Alamat Jalan, Nomor Rumah, RT/RW <span className="text-[#9f2f2f]">*</span>
                    </span>
                    <textarea
                      rows={3}
                      required
                      minLength={5}
                      maxLength={LIMITS.MAX_ADDRESS_LENGTH}
                      value={defaultAddress}
                      onChange={(e) => setDefaultAddress(e.target.value)}
                      placeholder="Nama jalan, nomor rumah/gedung, blok, RT/RW, nama perumahan atau apartemen"
                      className="w-full px-3.5 py-2.5 text-base sm:text-sm bg-[#fafaf8] border border-[#e4e0d8] rounded-xl focus:outline-none focus:border-[#5c2b35]"
                    />
                  </label>

                  <label className="block space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-[#3f3a36]">
                        Patokan / Catatan untuk Kurir (Opsional)
                      </span>
                      <span className="text-[#8a827a] tabular-nums">
                        {deliveryNotes.length}/{LIMITS.MAX_DELIVERY_NOTES_LENGTH}
                      </span>
                    </div>
                    <input
                      type="text"
                      maxLength={LIMITS.MAX_DELIVERY_NOTES_LENGTH}
                      value={deliveryNotes}
                      onChange={(e) => setDeliveryNotes(e.target.value)}
                      placeholder="Contoh: Pagar hitam di seberang minimarket, titip ke pos satpam"
                      className="w-full min-h-[44px] px-3.5 py-2.5 text-base sm:text-sm bg-[#fafaf8] border border-[#e4e0d8] rounded-xl focus:outline-none focus:border-[#5c2b35]"
                    />
                  </label>
                </div>

                <div className="pt-2 flex flex-wrap items-center justify-between gap-3 border-t border-[#efece5]">
                  <p className="text-xs text-[#6b655f]">
                    Data ini tersinkronisasi ke akun Anda dan terisi otomatis saat checkout.
                  </p>
                  <button
                    type="submit"
                    disabled={savingProfile}
                    className="min-h-[46px] inline-flex items-center justify-center gap-2 px-6 py-2.5 bg-[#181514] hover:bg-[#5c2b35] text-white text-xs font-semibold rounded-xl transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <Check className="w-4 h-4" />
                    <span>
                      {savingProfile ? 'Menyimpan Data...' : 'Simpan Data Pengantaran'}
                    </span>
                  </button>
                </div>
              </form>

              {/* Right Column: Live Shipping Label Preview & Completeness */}
              <aside className="lg:col-span-4 space-y-4">
                <div className="bg-white border border-[#e4e0d8] rounded-2xl p-5 sm:p-6 space-y-4">
                  <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#efece5]">
                    <div>
                      <p className="text-[11px] uppercase tracking-[0.16em] text-[#8f6c43] font-semibold">
                        Pratinjau Label
                      </p>
                      <h3 className="font-serif text-xl font-semibold text-[#181514]">
                        Kartu Pengantaran
                      </h3>
                    </div>
                    <span className="text-xs font-semibold text-[#5c2b35]">
                      {addressLabel || 'Alamat Utama'}
                    </span>
                  </div>

                  <div className="bg-[#fafaf8] border border-[#e8e4dc] rounded-xl p-4 space-y-2 text-xs">
                    <p className="font-semibold text-sm text-[#181514]">
                      {displayName.trim() || 'Nama Penerima Belum Diisi'}
                    </p>
                    <p className="text-[#5b554f] tabular-nums">
                      {phone.trim() || 'Nomor WhatsApp belum diisi'}
                      {alternatePhone.trim() ? ` · Cadangan: ${alternatePhone.trim()}` : ''}
                    </p>
                    <p className="text-[#4a4540] leading-relaxed pt-1 border-t border-[#ece8e1]">
                      {formattedAddressPreview ||
                        'Lengkapi provinsi, kota, kecamatan, kode pos, dan alamat jalan agar label pengantaran siap digunakan.'}
                    </p>
                  </div>

                  <div className="space-y-2 pt-1">
                    <p className="text-[11px] uppercase tracking-[0.14em] text-[#8a827a] font-semibold">
                      Kelengkapan ({completeness.done}/{completeness.total})
                    </p>
                    <ul className="space-y-1.5">
                      {completeness.checks.map((item) => (
                        <li
                          key={item.key}
                          className="flex items-center gap-2 text-xs text-[#4a4540]"
                        >
                          {item.ok ? (
                            <CheckCircle2 className="w-3.5 h-3.5 text-[#1f7a47] shrink-0" />
                          ) : (
                            <Circle className="w-3.5 h-3.5 text-[#c7bfb4] shrink-0" />
                          )}
                          <span className={item.ok ? 'text-[#181514]' : 'text-[#8a827a]'}>
                            {item.label}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  {onOpenOrders && (
                    <button
                      type="button"
                      onClick={onOpenOrders}
                      className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2 bg-[#f3f1ed] hover:bg-[#e7e3db] text-xs font-semibold text-[#181514] rounded-xl transition-colors cursor-pointer"
                    >
                      <Package className="w-3.5 h-3.5 text-[#5c2b35]" />
                      <span>Lihat Menu Pesanan</span>
                    </button>
                  )}
                </div>
              </aside>
            </div>
        </div>
      )}
    </div>
  );
}

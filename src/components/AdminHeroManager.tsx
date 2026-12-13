import { useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Camera,
  Edit3,
  Eye,
  EyeOff,
  ImagePlus,
  Link2,
  Plus,
  Save,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  deleteDoc,
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { STARTER_HERO_SLIDES } from '../data/starterProducts';
import { isValidProductImageSource } from '../features/catalog-manager';
import {
  compressHeroImage,
  sanitizeHeroSlideInput,
  sortHeroSlides,
} from '../features/hero-manager/heroStorage';
import { db } from '../firebase';
import { LIMITS, sanitizeText, type HeroSlide } from '../types';

interface AdminHeroManagerProps {
  slides: HeroSlide[];
  usingFirestore: boolean;
  onSaveLocalSlides: (nextSlides: HeroSlide[]) => void;
  onShowToast: (message: string) => void;
}

const PRESET_GALLERY: Array<{ label: string; image: string; title: string; subtitle: string }> = [
  {
    label: 'Ambre Doré (Studio)',
    image: './src/assets/images/hero_editorial_amber_1797103298737.jpg',
    title: 'Ambre Doré Atelier',
    subtitle: 'Kehangatan resin dan amber keemasan dengan karakter elegan sepanjang hari.',
  },
  {
    label: 'Botanical Flora (Studio)',
    image: './src/assets/images/hero_botanical_flora_1797103298891.jpg',
    title: 'Botanical White Petals',
    subtitle: 'Sentuhan bunga putih yang bersih, lembut, dan modern untuk keseharian.',
  },
  {
    label: 'Nocturne Woods (Studio)',
    image: './src/assets/images/hero_noir_atelier_1797103299191.jpg',
    title: 'Nocturne Smoked Woods',
    subtitle: 'Perpaduan kayu gelap dan rempah tegas untuk momen malam yang berkesan.',
  },
  {
    label: 'Signature House (Studio)',
    image: './src/assets/images/hero_high_parfums_1796501321155.jpg',
    title: 'Descant Parfums Signature',
    subtitle: 'Kurasi Eau de Parfum dan Extrait pilihan dengan pengemasan berlapis aman.',
  },
];

export function AdminHeroManager({
  slides,
  usingFirestore,
  onSaveLocalSlides,
  onShowToast,
}: AdminHeroManagerProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingSlideId, setEditingSlideId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [image, setImage] = useState('');
  const [active, setActive] = useState(true);
  const [urlDraft, setUrlDraft] = useState('');
  const [showUrlField, setShowUrlField] = useState(false);
  const [processingImage, setProcessingImage] = useState(false);
  const [saving, setSaving] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const sortedSlides = sortHeroSlides(slides);
  const activeCount = sortedSlides.filter((s) => s.active).length;

  const openNewEditor = () => {
    setEditingSlideId(null);
    setTitle('');
    setSubtitle('');
    setImage('');
    setActive(true);
    setUrlDraft('');
    setShowUrlField(false);
    setEditorOpen(true);
  };

  const openEditEditor = (slide: HeroSlide) => {
    setEditingSlideId(slide.id);
    setTitle(slide.title);
    setSubtitle(slide.subtitle);
    setImage(slide.image);
    setActive(slide.active);
    setUrlDraft('');
    setShowUrlField(false);
    setEditorOpen(true);
  };

  const closeEditor = () => {
    setEditorOpen(false);
    setEditingSlideId(null);
  };

  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      onShowToast('Pilih file gambar JPG, PNG, atau WebP.');
      return;
    }
    setProcessingImage(true);
    try {
      const compressed = await compressHeroImage(file);
      setImage(compressed);
      setShowUrlField(false);
      onShowToast('Gambar banner beranda berhasil disiapkan.');
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Gagal memproses gambar banner.';
      onShowToast(msg);
    } finally {
      setProcessingImage(false);
    }
  };

  const handleApplyUrl = () => {
    const clean = sanitizeText(urlDraft, LIMITS.MAX_IMAGE_LENGTH);
    if (!clean) return;
    if (!isValidProductImageSource(clean)) {
      onShowToast('Gunakan URL gambar berawalan https:// atau http://.');
      return;
    }
    setImage(clean);
    setShowUrlField(false);
    onShowToast('URL gambar banner diterapkan.');
  };

  const ensureSlidesSyncedAndWrite = async (
    targetSlide: HeroSlide,
    isCreate: boolean,
    nextSlidesList: HeroSlide[],
  ) => {
    try {
      if (!usingFirestore) {
        const batch = writeBatch(db);
        nextSlidesList.forEach((s) => {
          batch.set(doc(db, 'heroSlides', s.id), {
            title: s.title,
            subtitle: s.subtitle,
            image: s.image,
            order: s.order,
            active: s.active,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        });
        await batch.commit();
      } else if (isCreate) {
        await setDoc(doc(db, 'heroSlides', targetSlide.id), {
          title: targetSlide.title,
          subtitle: targetSlide.subtitle,
          image: targetSlide.image,
          order: targetSlide.order,
          active: targetSlide.active,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        await updateDoc(doc(db, 'heroSlides', targetSlide.id), {
          title: targetSlide.title,
          subtitle: targetSlide.subtitle,
          image: targetSlide.image,
          order: targetSlide.order,
          active: targetSlide.active,
          updatedAt: serverTimestamp(),
        });
      }
      onSaveLocalSlides(nextSlidesList);
      return true;
    } catch (error) {
      console.warn('Sinkronisasi Firestore heroSlides jatuh ke penyimpanan lokal:', error);
      onSaveLocalSlides(nextSlidesList);
      return false;
    }
  };

  const handleSaveSlide = async (event: React.FormEvent) => {
    event.preventDefault();
    const cleanImage = sanitizeText(image, LIMITS.MAX_IMAGE_LENGTH);
    if (!cleanImage || !isValidProductImageSource(cleanImage)) {
      onShowToast('Pilih atau unggah gambar banner beranda terlebih dahulu.');
      return;
    }

    setSaving(true);
    try {
      const existingSlide = editingSlideId
        ? sortedSlides.find((s) => s.id === editingSlideId)
        : undefined;
      const nextOrder = existingSlide
        ? existingSlide.order
        : sortedSlides.reduce((max, s) => Math.max(max, s.order), -1) + 1;

      const sanitized = sanitizeHeroSlideInput({
        id: existingSlide?.id,
        title,
        subtitle,
        image: cleanImage,
        order: nextOrder,
        active,
      });

      const nextList = existingSlide
        ? sortedSlides.map((s) => (s.id === sanitized.id ? sanitized : s))
        : [...sortedSlides, sanitized];

      const syncedFirestore = await ensureSlidesSyncedAndWrite(
        sanitized,
        !existingSlide,
        sortHeroSlides(nextList),
      );
      onShowToast(
        syncedFirestore
          ? existingSlide
            ? 'Gambar beranda berhasil diperbarui.'
            : 'Gambar beranda baru berhasil ditambahkan.'
          : 'Gambar beranda disimpan di perangkat (deploy Firestore rules untuk sinkron semua pengunjung).',
      );
      closeEditor();
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (slide: HeroSlide) => {
    const updated: HeroSlide = { ...slide, active: !slide.active };
    const nextList = sortedSlides.map((s) => (s.id === slide.id ? updated : s));
    const synced = await ensureSlidesSyncedAndWrite(updated, false, nextList);
    onShowToast(
      synced
        ? updated.active
          ? 'Gambar ditampilkan di Beranda.'
          : 'Gambar disembunyikan dari Beranda.'
        : 'Status tampilan diperbarui secara lokal.',
    );
  };

  const handleMoveSlide = async (index: number, direction: -1 | 1) => {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= sortedSlides.length) return;

    const reordered = [...sortedSlides];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(targetIndex, 0, moved);
    const normalized = reordered.map((s, idx) => ({ ...s, order: idx }));

    onSaveLocalSlides(normalized);
    try {
      const batch = writeBatch(db);
      normalized.forEach((s) => {
        if (usingFirestore) {
          batch.update(doc(db, 'heroSlides', s.id), {
            order: s.order,
            updatedAt: serverTimestamp(),
          });
        } else {
          batch.set(doc(db, 'heroSlides', s.id), {
            title: s.title,
            subtitle: s.subtitle,
            image: s.image,
            order: s.order,
            active: s.active,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      });
      await batch.commit();
      onShowToast('Urutan gambar beranda diperbarui.');
    } catch {
      onShowToast('Urutan gambar diperbarui secara lokal.');
    }
  };

  const handleDeleteSlide = async (slide: HeroSlide) => {
    const remaining = sortedSlides
      .filter((s) => s.id !== slide.id)
      .map((s, idx) => ({ ...s, order: idx }));

    onSaveLocalSlides(remaining);
    setConfirmDeleteId(null);

    if (usingFirestore) {
      try {
        await deleteDoc(doc(db, 'heroSlides', slide.id));
        onShowToast('Gambar beranda dihapus.');
        return;
      } catch {
        onShowToast('Gambar dihapus secara lokal.');
        return;
      }
    }
    onShowToast('Gambar beranda dihapus.');
  };

  const handleResetDefaults = async () => {
    setSeeding(true);
    const defaults = STARTER_HERO_SLIDES.map((s) => ({ ...s }));
    onSaveLocalSlides(defaults);
    try {
      const batch = writeBatch(db);
      defaults.forEach((s) => {
        batch.set(doc(db, 'heroSlides', s.id), {
          title: s.title,
          subtitle: s.subtitle,
          image: s.image,
          order: s.order,
          active: s.active,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });
      await batch.commit();
      onShowToast('4 gambar sorotan bawaan dimuat ulang ke Firestore.');
    } catch {
      onShowToast('4 gambar sorotan bawaan dimuat ulang.');
    } finally {
      setSeeding(false);
    }
  };

  return (
    <div className="bg-white border border-[#e4e0d8] rounded-2xl p-4 sm:p-6 space-y-5">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-4 border-b border-[#efece5]">
        <div>
          <h3 className="font-serif text-xl font-semibold text-[#181514]">
            Kelola Gambar Beranda (Auto-Slide)
          </h3>
          <p className="text-xs text-[#6b655f]">
            Tambah, ubah, atau atur urutan gambar utama di Beranda. Gambar akan berganti otomatis setiap beberapa detik ({activeCount} aktif).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={seeding}
            onClick={() => void handleResetDefaults()}
            className="min-h-[42px] inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#f3f1ed] hover:bg-[#e7e3db] text-[#181514] text-xs font-semibold rounded-xl transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            <Sparkles className="w-3.5 h-3.5 text-[#8f6c43]" />
            <span>{seeding ? 'Memuat...' : 'Muat Gambar Bawaan'}</span>
          </button>

          <button
            type="button"
            onClick={openNewEditor}
            className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2 bg-[#181514] hover:bg-[#5c2b35] text-white text-xs font-semibold rounded-xl transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>Tambah Gambar Beranda</span>
          </button>
        </div>
      </div>

      {editorOpen && (
        <form
          onSubmit={(e) => void handleSaveSlide(e)}
          className="bg-[#fafaf8] border border-[#ded9cf] rounded-2xl p-4 sm:p-5 space-y-4"
        >
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#e8e4dc]">
            <h4 className="font-serif text-lg font-semibold text-[#181514]">
              {editingSlideId ? 'Edit Gambar Beranda' : 'Tambah Gambar Beranda Baru'}
            </h4>
            <button
              type="button"
              onClick={closeEditor}
              className="min-w-[36px] min-h-[36px] flex items-center justify-center text-[#5b554f] hover:text-[#181514] rounded-lg cursor-pointer"
              aria-label="Tutup editor gambar"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            <div className="lg:col-span-5 space-y-2.5">
              <div className="aspect-[16/9] rounded-xl overflow-hidden bg-[#241e1d] border border-[#ded9cf] relative">
                {image ? (
                  <img
                    src={image}
                    alt={title || 'Pratinjau banner beranda'}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center gap-1.5 text-[#a9a196] p-4 text-center">
                    <ImagePlus className="w-6 h-6 text-[#c9ab81]" />
                    <span className="text-xs">Belum ada gambar dipilih (rasio 16:9 disarankan)</span>
                  </div>
                )}
              </div>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={(e) => void handleFileChange(e)}
                className="hidden"
              />

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={processingImage}
                  onClick={() => fileInputRef.current?.click()}
                  className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-[#181514] hover:bg-[#5c2b35] text-white text-xs font-semibold rounded-xl cursor-pointer disabled:opacity-50"
                >
                  {processingImage ? (
                    <>
                      <Upload className="w-3.5 h-3.5 animate-pulse" />
                      <span>Memproses...</span>
                    </>
                  ) : (
                    <>
                      <Camera className="w-3.5 h-3.5" />
                      <span>{image ? 'Ganti Foto' : 'Unggah Foto'}</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setShowUrlField((prev) => !prev)}
                  className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-white border border-[#ded9cf] hover:bg-[#f3f1ed] text-[#181514] text-xs font-semibold rounded-xl cursor-pointer"
                >
                  <Link2 className="w-3.5 h-3.5 text-[#5c2b35]" />
                  <span>{showUrlField ? 'Tutup URL' : 'Pakai URL'}</span>
                </button>
              </div>

              {showUrlField && (
                <div className="flex gap-2">
                  <input
                    type="url"
                    value={urlDraft}
                    onChange={(e) => setUrlDraft(e.target.value)}
                    placeholder="https://contoh.com/banner-parfum.jpg"
                    className="flex-1 min-h-[40px] px-3 py-1.5 text-base sm:text-xs bg-white border border-[#ded9cf] rounded-lg focus:outline-none focus:border-[#5c2b35]"
                  />
                  <button
                    type="button"
                    onClick={handleApplyUrl}
                    className="min-h-[40px] px-3.5 py-1.5 bg-[#5c2b35] text-white text-xs font-semibold rounded-lg cursor-pointer shrink-0"
                  >
                    Pakai
                  </button>
                </div>
              )}

              <div className="space-y-1.5 pt-1">
                <p className="text-[11px] font-semibold text-[#6b655f]">
                  Atau pilih gambar studio bawaan:
                </p>
                <div className="grid grid-cols-4 gap-1.5">
                  {PRESET_GALLERY.map((preset) => (
                    <button
                      key={preset.image}
                      type="button"
                      onClick={() => {
                        setImage(preset.image);
                        if (!title.trim()) setTitle(preset.title);
                        if (!subtitle.trim()) setSubtitle(preset.subtitle);
                      }}
                      className={`aspect-[16/9] rounded-lg overflow-hidden border transition-all cursor-pointer ${
                        image === preset.image
                          ? 'border-[#5c2b35] ring-2 ring-[#5c2b35]/30'
                          : 'border-[#ded9cf] opacity-80 hover:opacity-100'
                      }`}
                      title={preset.label}
                    >
                      <img
                        src={preset.image}
                        alt={preset.label}
                        className="w-full h-full object-cover"
                      />
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="lg:col-span-7 space-y-3.5">
              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-[#3f3a36]">
                  Judul Tampil di Gambar (Opsional)
                </span>
                <input
                  type="text"
                  maxLength={LIMITS.MAX_HERO_TITLE_LENGTH}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Contoh: Ambre Doré Atelier"
                  className="w-full min-h-[42px] px-3.5 py-2 text-base sm:text-sm bg-white border border-[#ded9cf] rounded-xl focus:outline-none focus:border-[#5c2b35]"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-[#3f3a36]">
                  Subjudul Singkat (Opsional)
                </span>
                <textarea
                  rows={2}
                  maxLength={LIMITS.MAX_HERO_SUBTITLE_LENGTH}
                  value={subtitle}
                  onChange={(e) => setSubtitle(e.target.value)}
                  placeholder="Deskripsi singkat tentang koleksi atau suasana parfum..."
                  className="w-full px-3.5 py-2 text-base sm:text-sm bg-white border border-[#ded9cf] rounded-xl focus:outline-none focus:border-[#5c2b35]"
                />
              </label>

              <label className="inline-flex items-center gap-2.5 text-xs font-semibold text-[#181514] cursor-pointer select-none pt-1">
                <input
                  type="checkbox"
                  checked={active}
                  onChange={(e) => setActive(e.target.checked)}
                  className="w-4 h-4 accent-[#5c2b35]"
                />
                <span>Tampilkan gambar ini pada putaran otomatis Beranda</span>
              </label>

              <div className="pt-2 flex flex-wrap items-center gap-2">
                <button
                  type="submit"
                  disabled={saving}
                  className="min-h-[42px] inline-flex items-center gap-2 px-5 py-2 bg-[#181514] hover:bg-[#5c2b35] text-white text-xs font-semibold rounded-xl cursor-pointer disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>
                    {saving
                      ? 'Menyimpan...'
                      : editingSlideId
                        ? 'Simpan Perubahan'
                        : 'Simpan Gambar'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={closeEditor}
                  className="min-h-[42px] px-4 py-2 bg-white border border-[#ded9cf] text-xs font-semibold text-[#5b554f] rounded-xl cursor-pointer"
                >
                  Batal
                </button>
              </div>
            </div>
          </div>
        </form>
      )}

      {sortedSlides.length === 0 ? (
        <div className="py-10 text-center space-y-2 border border-dashed border-[#ded9cf] rounded-2xl">
          <p className="font-serif text-xl text-[#181514]">Belum ada gambar khusus Beranda</p>
          <p className="text-xs text-[#6b655f]">
            Tambahkan gambar baru atau muat 4 gambar studio bawaan untuk ditampilkan di menu Beranda.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {sortedSlides.map((slide, index) => (
            <article
              key={slide.id}
              className={`border rounded-2xl overflow-hidden flex flex-col justify-between transition-colors ${
                slide.active
                  ? 'bg-[#fafaf8] border-[#e4e0d8]'
                  : 'bg-[#f5f3ef]/70 border-[#e4e0d8] opacity-80'
              }`}
            >
              <div>
                <div className="aspect-[16/9] bg-[#241e1d] relative overflow-hidden">
                  <img
                    src={slide.image}
                    alt={slide.title || `Slide Beranda ${index + 1}`}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </div>

                <div className="p-4 space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-mono font-semibold text-[#8f6c43] tabular-nums">
                      Urutan #{index + 1}
                    </span>
                    <span
                      className={`font-semibold ${
                        slide.active ? 'text-[#35634f]' : 'text-[#8a827a]'
                      }`}
                    >
                      {slide.active ? 'Aktif di Beranda' : 'Disembunyikan'}
                    </span>
                  </div>

                  <h4 className="font-serif text-lg font-semibold text-[#181514] truncate">
                    {slide.title || '(Tanpa judul)'}
                  </h4>

                  <p className="text-xs text-[#6b655f] line-clamp-2 min-h-[2rem]">
                    {slide.subtitle || 'Tanpa subjudul.'}
                  </p>
                </div>
              </div>

              <div className="px-4 py-3 border-t border-[#e8e4dc] bg-white flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={index === 0}
                    onClick={() => void handleMoveSlide(index, -1)}
                    aria-label="Naikkan urutan"
                    className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg border border-[#e4e0d8] text-[#3f3a36] hover:bg-[#f3f1ed] disabled:opacity-35 cursor-pointer"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={index === sortedSlides.length - 1}
                    onClick={() => void handleMoveSlide(index, 1)}
                    aria-label="Turunkan urutan"
                    className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg border border-[#e4e0d8] text-[#3f3a36] hover:bg-[#f3f1ed] disabled:opacity-35 cursor-pointer"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleToggleActive(slide)}
                    aria-label={slide.active ? 'Sembunyikan dari beranda' : 'Tampilkan di beranda'}
                    className="min-w-[36px] min-h-[36px] px-2.5 flex items-center gap-1 rounded-lg border border-[#e4e0d8] text-xs font-medium text-[#3f3a36] hover:bg-[#f3f1ed] cursor-pointer"
                  >
                    {slide.active ? (
                      <EyeOff className="w-3.5 h-3.5 text-[#6b655f]" />
                    ) : (
                      <Eye className="w-3.5 h-3.5 text-[#35634f]" />
                    )}
                    <span className="hidden sm:inline">
                      {slide.active ? 'Sembunyikan' : 'Tampilkan'}
                    </span>
                  </button>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => openEditEditor(slide)}
                    className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#181514] hover:bg-[#5c2b35] text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>Ubah</span>
                  </button>

                  {confirmDeleteId === slide.id ? (
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => void handleDeleteSlide(slide)}
                        className="min-h-[36px] px-2.5 py-1.5 text-xs font-semibold text-white bg-[#a33] rounded-lg cursor-pointer"
                      >
                        Hapus
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="min-h-[36px] px-2 py-1.5 text-xs text-[#5b554f] bg-[#f3f1ed] rounded-lg cursor-pointer"
                      >
                        Batal
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(slide.id)}
                      aria-label={`Hapus gambar ${slide.title || index + 1}`}
                      className="min-w-[36px] min-h-[36px] flex items-center justify-center text-[#9f2f2f] bg-[#fbefee] hover:bg-[#f6dfdd] rounded-lg cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

import { useRef, useState } from 'react';
import { Camera, ImagePlus, Link2, Trash2, Upload } from 'lucide-react';
import { FragranceArtwork } from '../../components/FragranceArtwork';
import { LIMITS, sanitizeText } from '../../types';
import { compressProductImage, isValidProductImageSource } from './imageUpload';

interface ProductPhotoUploaderProps {
  productName: string;
  categoryPreview: string;
  value: string;
  onChange: (nextImage: string) => void;
  onNotify: (message: string) => void;
}

export function ProductPhotoUploader({
  productName,
  categoryPreview,
  value,
  onChange,
  onNotify,
}: ProductPhotoUploaderProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [processing, setProcessing] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [showUrlField, setShowUrlField] = useState(false);
  const [urlDraft, setUrlDraft] = useState('');

  const processFile = async (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      onNotify('Pilih file foto berformat JPG, PNG, atau WebP.');
      return;
    }

    setProcessing(true);
    try {
      const compressed = await compressProductImage(file);
      onChange(compressed);
      setUrlDraft('');
      setShowUrlField(false);
      onNotify('Foto produk berhasil disiapkan.');
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Gagal memproses foto produk.';
      onNotify(msg);
    } finally {
      setProcessing(false);
    }
  };

  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    await processFile(file);
  };

  const handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files?.[0];
    void processFile(file);
  };

  const handleApplyUrl = () => {
    const clean = sanitizeText(urlDraft, LIMITS.MAX_IMAGE_LENGTH);
    if (!clean) return;
    if (!isValidProductImageSource(clean)) {
      onNotify('Gunakan URL foto berawalan https:// atau http://.');
      return;
    }
    onChange(clean);
    setShowUrlField(false);
    onNotify('URL foto produk diterapkan.');
  };

  const approxKb = value.startsWith('data:image/')
    ? Math.max(1, Math.round((value.length * 3) / 4 / 1024))
    : null;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-[#3f3a36]">Foto Produk</span>
        {approxKb !== null ? (
          <span className="text-[11px] font-mono text-[#6b655f] tabular-nums">
            Teroptimasi ({approxKb} KB)
          </span>
        ) : value ? (
          <span className="text-[11px] text-[#6b655f]">Tautan foto aktif</span>
        ) : (
          <span className="text-[11px] text-[#8a827a]">Opsional</span>
        )}
      </div>

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        className={`rounded-xl border transition-colors overflow-hidden bg-[#f5f3ef] ${
          dragging ? 'border-[#5c2b35] bg-[#f4ecee]' : 'border-[#e4e0d8]'
        }`}
      >
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 p-3 items-center">
          <div className="sm:col-span-5 aspect-[4/3] rounded-lg overflow-hidden bg-[#ece8e1] border border-[#e4e0d8]">
            <FragranceArtwork
              name={productName || 'Parfum Baru'}
              category={categoryPreview || 'Eau de Parfum'}
              image={value}
            />
          </div>

          <div className="sm:col-span-7 space-y-2.5">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={(e) => void handleFileChange(e)}
              className="hidden"
            />

            <p className="text-xs text-[#5b554f] leading-relaxed">
              Unggah foto botol parfum dari galeri atau kamera. Gambar otomatis disesuaikan ke rasio katalog.
            </p>

            <div className="grid grid-cols-1 min-[380px]:grid-cols-2 gap-2">
              <button
                type="button"
                disabled={processing}
                onClick={() => fileInputRef.current?.click()}
                className="min-h-[44px] inline-flex items-center justify-center gap-2 px-3.5 py-2.5 bg-[#181514] hover:bg-[#5c2b35] text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer disabled:opacity-50"
              >
                {processing ? (
                  <>
                    <Upload className="w-3.5 h-3.5 animate-pulse" />
                    <span>Memproses...</span>
                  </>
                ) : (
                  <>
                    <Camera className="w-3.5 h-3.5" />
                    <span>{value ? 'Ganti Foto' : 'Pilih / Foto'}</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => setShowUrlField((prev) => !prev)}
                className="min-h-[44px] inline-flex items-center justify-center gap-2 px-3.5 py-2.5 bg-white border border-[#ded9cf] hover:bg-[#f7f5f0] text-[#181514] text-xs font-semibold rounded-lg transition-colors cursor-pointer"
              >
                <Link2 className="w-3.5 h-3.5 text-[#5c2b35]" />
                <span>{showUrlField ? 'Tutup URL' : 'Pakai URL'}</span>
              </button>
            </div>

            {value && (
              <button
                type="button"
                onClick={() => onChange('')}
                className="min-h-[36px] inline-flex items-center gap-1.5 text-xs font-semibold text-[#9f2f2f] hover:underline cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Hapus foto & gunakan ilustrasi</span>
              </button>
            )}
          </div>
        </div>

        {showUrlField && (
          <div className="border-t border-[#e4e0d8] bg-white p-3 flex flex-col sm:flex-row gap-2">
            <input
              type="url"
              value={urlDraft}
              onChange={(e) => setUrlDraft(e.target.value)}
              placeholder="https://contoh.com/foto-parfum.jpg"
              className="flex-1 min-h-[44px] px-3 py-2 text-base sm:text-xs bg-[#fafaf8] border border-[#ded9cf] rounded-lg focus:outline-none focus:border-[#5c2b35]"
            />
            <button
              type="button"
              onClick={handleApplyUrl}
              className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-[#5c2b35] hover:bg-[#492129] text-white text-xs font-semibold rounded-lg cursor-pointer shrink-0"
            >
              <ImagePlus className="w-3.5 h-3.5" />
              <span>Terapkan</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

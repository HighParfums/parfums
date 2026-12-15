import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  ExternalLink,
  MessageCircle,
  Minus,
  Plus,
  RefreshCw,
  ShoppingBag,
  Trash2,
  X,
} from 'lucide-react';
import {
  addDoc,
  collection,
  doc,
  onSnapshot,
  serverTimestamp,
  updateDoc,
} from 'firebase/firestore';
import { useAuth } from '../context/AuthContext';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  ADMIN_WHATSAPP_NUMBER,
  buildDanaWhatsAppMessage,
  buildDanaWhatsAppUrl,
  COURIER_OPTIONS,
  DANA_PAYMENT_METHOD,
  formatFullDeliveryAddress,
  formatPaymentStatusLabel,
  formatRupiah,
  getProductDiscountInfo,
  getProductPriceForSize,
  getProductStock,
  LIMITS,
  MIDTRANS_PAYMENT_METHOD,
  PAYMENT_METHODS,
  sanitizeText,
  type Order,
  type OrderItem,
  type OrderStatus,
  type ParfumSize,
  type PaymentMethod,
  type PaymentStatus,
  type Product,
} from '../types';
import {
  createMidtransTransaction,
  doesMidtransRedirectMatchMode,
  fetchMidtransConfig,
  isAllowedMidtransRedirectUrl,
  openMidtransSnap,
  resolveMidtransPaymentSync,
  type MidtransConfigResponse,
  type MidtransSnapOutcome,
  type MidtransVerifyResponse,
} from '../utils/midtrans';

export interface CartEntry {
  product: Product;
  size: ParfumSize;
  quantity: number;
}

interface CartCheckoutDrawerProps {
  open: boolean;
  items: CartEntry[];
  stockMap: Record<string, number>;
  onClose: () => void;
  onUpdateQty: (productId: string, size: ParfumSize, delta: number) => void;
  onRemoveItem: (productId: string, size: ParfumSize) => void;
  onOrderSuccess: (orderId: string, orderedItems: OrderItem[]) => void;
  onViewOrders?: () => void;
  onShowToast: (message: string) => void;
}

interface ConfirmedReceiptState {
  orderId: string;
  total: number;
  courier: string;
  payment: PaymentMethod;
  email: string;
  customerName: string;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  midtransOrderId?: string;
  midtransSnapToken?: string;
  midtransRedirectUrl?: string;
  midtransSnapJsUrl?: string;
  midtransIsProduction?: boolean;
  midtransPaymentType?: string;
  midtransTransactionId?: string;
  gatewayError?: string;
  danaMessage?: string;
  danaWhatsappUrl?: string;
}

export function CartCheckoutDrawer({
  open,
  items,
  stockMap,
  onClose,
  onUpdateQty,
  onRemoveItem,
  onOrderSuccess,
  onViewOrders,
  onShowToast,
}: CartCheckoutDrawerProps) {
  const {
    user,
    profile,
    authLoading,
    authError,
    loginWithGoogle,
    updateShippingProfile,
    clearAuthError,
  } = useAuth();
  const [customerName, setCustomerName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [courierId, setCourierId] = useState<string>(COURIER_OPTIONS[0].id);
  const [payment, setPayment] = useState<PaymentMethod>(PAYMENT_METHODS[0]);
  const [saveAddressAsDefault, setSaveAddressAsDefault] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [syncingPayment, setSyncingPayment] = useState(false);
  const [copiedDanaText, setCopiedDanaText] = useState(false);
  const [midtransConfig, setMidtransConfig] = useState<MidtransConfigResponse | null>(null);
  const [midtransConfigError, setMidtransConfigError] = useState<string | null>(null);
  const [loadingMidtransConfig, setLoadingMidtransConfig] = useState(false);
  const [confirmedReceipt, setConfirmedReceipt] = useState<ConfirmedReceiptState | null>(null);

  const loadMidtransConfig = async (): Promise<MidtransConfigResponse | null> => {
    setLoadingMidtransConfig(true);
    setMidtransConfigError(null);
    try {
      const cfg = await fetchMidtransConfig();
      setMidtransConfig(cfg);
      return cfg;
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Gagal memuat konfigurasi Midtrans dari server.';
      setMidtransConfig({
        configured: false,
        clientKey: '',
        isProduction: false,
        snapJsUrl: 'https://app.sandbox.midtrans.com/snap/snap.js',
      });
      setMidtransConfigError(msg);
      return null;
    } finally {
      setLoadingMidtransConfig(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    setCustomerName(profile?.displayName || user?.displayName || '');
    setPhone(profile?.phone || '');
    const fullSavedAddress = formatFullDeliveryAddress(profile);
    setAddress(fullSavedAddress || profile?.defaultAddress || '');

    let active = true;
    setLoadingMidtransConfig(true);
    setMidtransConfigError(null);
    void fetchMidtransConfig()
      .then((cfg) => {
        if (!active) return;
        setMidtransConfig(cfg);
        setMidtransConfigError(null);
      })
      .catch((err) => {
        if (!active) return;
        const msg =
          err instanceof Error ? err.message : 'Gagal memuat konfigurasi Midtrans dari server.';
        setMidtransConfig({
          configured: false,
          clientKey: '',
          isProduction: false,
          snapJsUrl: 'https://app.sandbox.midtrans.com/snap/snap.js',
        });
        setMidtransConfigError(msg);
      })
      .finally(() => {
        if (active) setLoadingMidtransConfig(false);
      });

    return () => {
      active = false;
    };
  }, [open, profile, user]);

  useEffect(() => {
    const orderId = confirmedReceipt?.orderId;
    if (!open || !orderId || !user) return;

    const orderRef = doc(db, 'orders', orderId);
    const unsubscribe = onSnapshot(
      orderRef,
      (snapshot) => {
        if (!snapshot.exists()) return;
        const data = snapshot.data() as Partial<Order>;
        setConfirmedReceipt((prev) => {
          if (!prev || prev.orderId !== orderId) return prev;
          return {
            ...prev,
            status: (data.status as OrderStatus) || prev.status,
            paymentStatus: (data.paymentStatus as PaymentStatus) || prev.paymentStatus,
            midtransOrderId: data.midtransOrderId ?? prev.midtransOrderId,
            midtransTransactionId: data.midtransTransactionId ?? prev.midtransTransactionId,
            midtransPaymentType: data.midtransPaymentType ?? prev.midtransPaymentType,
            gatewayError: data.paymentStatus === 'paid' ? undefined : prev.gatewayError,
          };
        });
      },
      () => {
        // Ignore transient snapshot listener errors while drawer closes
      },
    );

    return unsubscribe;
  }, [open, confirmedReceipt?.orderId, user]);

  useEffect(() => {
    if (
      !open ||
      !user ||
      !confirmedReceipt ||
      confirmedReceipt.payment !== MIDTRANS_PAYMENT_METHOD ||
      confirmedReceipt.status !== 'Menunggu pembayaran'
    ) {
      return;
    }

    let inFlight = false;
    const checkOnReturn = async () => {
      if (inFlight || document.visibilityState === 'hidden') return;
      inFlight = true;
      try {
        const idToken = await user.getIdToken();
        const verified = await resolveMidtransPaymentSync(
          idToken,
          confirmedReceipt.orderId,
          confirmedReceipt.midtransOrderId,
        );
        if (verified && verified.paymentStatus === 'paid') {
          await updateDoc(doc(db, 'orders', confirmedReceipt.orderId), {
            status: 'Diproses',
            paymentStatus: 'paid',
            midtransOrderId: sanitizeText(verified.midtransOrderId, LIMITS.MAX_MIDTRANS_ID_LENGTH),
            midtransTransactionId: sanitizeText(
              verified.transactionId || verified.midtransOrderId || confirmedReceipt.orderId,
              LIMITS.MAX_MIDTRANS_ID_LENGTH,
            ),
            midtransPaymentType: sanitizeText(
              verified.paymentType,
              LIMITS.MAX_PAYMENT_TYPE_LENGTH,
            ),
            paidAt: sanitizeText(
              verified.settlementTime || new Date().toISOString(),
              LIMITS.MAX_PAID_AT_LENGTH,
            ),
            updatedAt: serverTimestamp(),
          });
          setConfirmedReceipt((prev) =>
            prev && prev.orderId === confirmedReceipt.orderId
              ? {
                  ...prev,
                  status: 'Diproses',
                  paymentStatus: 'paid',
                  midtransOrderId: verified.midtransOrderId,
                  midtransTransactionId: verified.transactionId,
                  midtransPaymentType: verified.paymentType,
                  gatewayError: undefined,
                }
              : prev,
          );
          onShowToast('Pembayaran berhasil! Pesanan otomatis masuk ke tahap Diproses.');
        }
      } catch {
        // Ignore silent background sync errors
      } finally {
        inFlight = false;
      }
    };

    const onFocus = () => void checkOnReturn();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void checkOnReturn();
      }
    };

    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [
    open,
    user,
    confirmedReceipt?.orderId,
    confirmedReceipt?.payment,
    confirmedReceipt?.status,
    confirmedReceipt?.midtransOrderId,
    onShowToast,
  ]);

  if (!open) return null;

  const selectedCourier =
    COURIER_OPTIONS.find((c) => c.id === courierId) ?? COURIER_OPTIONS[0];
  const subtotal = items.reduce(
    (sum, entry) => sum + getProductPriceForSize(entry.product, entry.size) * entry.quantity,
    0,
  );
  const shipping = items.length > 0 ? selectedCourier.cost : 0;
  const total = subtotal + shipping;
  const isMidtransSelected = payment === MIDTRANS_PAYMENT_METHOD;

  const qtyByProductId = items.reduce<Record<string, number>>((acc, entry) => {
    acc[entry.product.id] = (acc[entry.product.id] ?? 0) + entry.quantity;
    return acc;
  }, {});

  const hasStockIssue = items.some((entry) => {
    const available = getProductStock(entry.product, stockMap);
    const totalForProduct = qtyByProductId[entry.product.id] ?? entry.quantity;
    return available <= 0 || totalForProduct > available;
  });

  const updateOrderDocSafe = async (
    orderId: string,
    payload: Record<string, unknown>,
  ): Promise<void> => {
    try {
      await updateDoc(doc(db, 'orders', orderId), payload);
    } catch (error) {
      try {
        handleFirestoreError(error, OperationType.UPDATE, `orders/${orderId}`);
      } catch {
        // Structured error already logged by handleFirestoreError
      }
    }
  };

  const syncVerifiedStatusToOrder = async (
    orderId: string,
    idToken: string,
    midtransOrderId?: string,
    snapOutcome?: MidtransSnapOutcome,
  ) => {
    const verified = await resolveMidtransPaymentSync(
      idToken,
      orderId,
      midtransOrderId,
      snapOutcome,
    );
    if (!verified) return null;

    await updateOrderDocSafe(orderId, {
      status: verified.mappedOrderStatus,
      paymentStatus: verified.paymentStatus,
      midtransOrderId: sanitizeText(verified.midtransOrderId, LIMITS.MAX_MIDTRANS_ID_LENGTH),
      midtransTransactionId: sanitizeText(
        verified.transactionId,
        LIMITS.MAX_MIDTRANS_ID_LENGTH,
      ),
      midtransPaymentType: sanitizeText(
        verified.paymentType,
        LIMITS.MAX_PAYMENT_TYPE_LENGTH,
      ),
      paidAt: sanitizeText(
        verified.settlementTime || (verified.paymentStatus === 'paid' ? new Date().toISOString() : ''),
        LIMITS.MAX_PAID_AT_LENGTH,
      ),
      updatedAt: serverTimestamp(),
    });

    setConfirmedReceipt((prev) =>
      prev && prev.orderId === orderId
        ? {
            ...prev,
            status: verified.mappedOrderStatus,
            paymentStatus: verified.paymentStatus,
            midtransOrderId: verified.midtransOrderId,
            midtransTransactionId: verified.transactionId,
            midtransPaymentType: verified.paymentType,
            gatewayError: undefined,
          }
        : prev,
    );

    return verified;
  };

  const launchSnapPayment = async (
    orderId: string,
    snapToken: string,
    midtransOrderId: string,
    cfg: MidtransConfigResponse,
  ) => {
    if (!user) return;
    const outcome = await openMidtransSnap(snapToken, cfg);
    const idToken = await user.getIdToken();

    let verified: MidtransVerifyResponse | null = null;
    try {
      verified = await syncVerifiedStatusToOrder(orderId, idToken, midtransOrderId, outcome);
    } catch (err) {
      console.warn('Verifikasi status Midtrans gagal:', err);
    }

    if (outcome.outcome === 'success' || verified?.paymentStatus === 'paid') {
      onShowToast('Pembayaran berhasil! Pesanan otomatis masuk ke tahap Diproses.');
      return;
    }

    if (outcome.outcome === 'pending' || verified?.paymentStatus === 'pending') {
      onShowToast('Menunggu penyelesaian pembayaran di Midtrans.');
      return;
    }

    if (outcome.outcome === 'error' || verified?.paymentStatus === 'failed') {
      const reason = outcome.result?.status_message || 'Kendala dari jendela Snap Midtrans.';
      setConfirmedReceipt((prev) =>
        prev && prev.orderId === orderId
          ? {
              ...prev,
              gatewayError: `${reason} Gunakan tautan halaman pembayaran Midtrans di bawah atau klik "Bayar via Midtrans" untuk mencoba lagi.`,
            }
          : prev,
      );
      onShowToast(`Midtrans Snap mengembalikan kendala: ${reason}`);
      return;
    }

    onShowToast('Jendela pembayaran ditutup. Anda dapat melanjutkan bayar kapan saja.');
  };

  const handlePlaceOrder = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!user || !user.email) {
      onShowToast('Masuk dengan akun Google terlebih dahulu untuk memesan.');
      await loginWithGoogle();
      return;
    }
    if (!user.emailVerified) {
      onShowToast('Email akun Firebase Anda belum terverifikasi.');
      return;
    }

    const cleanName = sanitizeText(customerName, LIMITS.MAX_NAME_LENGTH);
    const cleanPhone = sanitizeText(phone, LIMITS.MAX_PHONE_LENGTH);
    const cleanAddress = sanitizeText(address, LIMITS.MAX_ADDRESS_LENGTH);

    if (cleanName.length < 1 || cleanPhone.length < 6 || cleanAddress.length < 5) {
      onShowToast('Lengkapi nama penerima, nomor WhatsApp (min. 6 digit), dan alamat lengkap.');
      return;
    }

    if (items.length === 0) {
      onShowToast('Keranjang belanja masih kosong.');
      return;
    }

    const outOfStockItem = items.find((entry) => getProductStock(entry.product, stockMap) <= 0);
    if (outOfStockItem) {
      onShowToast(
        `Stok "${outOfStockItem.product.name}" sedang habis (0). Hapus dari keranjang untuk melanjutkan.`,
      );
      return;
    }

    const overStockItem = items.find(
      (entry) =>
        (qtyByProductId[entry.product.id] ?? entry.quantity) >
        getProductStock(entry.product, stockMap),
    );
    if (overStockItem) {
      const avail = getProductStock(overStockItem.product, stockMap);
      onShowToast(`Stok "${overStockItem.product.name}" tersisa ${avail} botol.`);
      return;
    }

    const boundedItems: OrderItem[] = items.slice(0, LIMITS.MAX_ORDER_ITEMS).map((entry) => ({
      productId: entry.product.id,
      name: sanitizeText(entry.product.name, LIMITS.MAX_NAME_LENGTH) || 'Parfum',
      size: entry.size,
      price: Math.max(0, Math.round(getProductPriceForSize(entry.product, entry.size))),
      quantity: Math.max(1, Math.min(100, Math.floor(entry.quantity))),
    }));

    const orderSubtotal = boundedItems.reduce(
      (sum, item) => sum + item.price * item.quantity,
      0,
    );
    const orderShipping = Math.max(0, Math.round(selectedCourier.cost));
    const orderTotal = orderSubtotal + orderShipping;

    const courierLabel = sanitizeText(
      `${selectedCourier.label} — ${formatRupiah(orderShipping)}`,
      LIMITS.MAX_COURIER_LENGTH,
    );

    const initialStatus: OrderStatus = isMidtransSelected
      ? 'Menunggu pembayaran'
      : 'Menunggu konfirmasi';

    const orderPayload: Omit<Order, 'id'> = {
      customerUid: user.uid,
      customerEmail: user.email,
      customerName: cleanName,
      phone: cleanPhone,
      address: cleanAddress,
      courier: courierLabel,
      payment,
      items: boundedItems,
      subtotal: orderSubtotal,
      shipping: orderShipping,
      total: orderTotal,
      status: initialStatus,
      paymentStatus: 'unpaid',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    setSubmitting(true);
    try {
      let docId = '';
      try {
        const docRef = await addDoc(collection(db, 'orders'), orderPayload);
        docId = docRef.id;
      } catch (error) {
        try {
          handleFirestoreError(error, OperationType.CREATE, 'orders');
        } catch {
          // Structured error already logged by handleFirestoreError
        }
        const code =
          typeof error === 'object' && error !== null && 'code' in error
            ? String((error as { code?: unknown }).code ?? '')
            : '';
        onShowToast(
          code === 'permission-denied'
            ? 'Izin Firestore ditolak saat mencatat pesanan. Pastikan aturan Firestore sudah aktif dan akun Google Anda terverifikasi.'
            : `Gagal mencatat pesanan ke Firestore${code ? ` (${code})` : ''}. Periksa koneksi dan coba lagi.`,
        );
        return;
      }

      if (saveAddressAsDefault) {
        const formattedSaved = formatFullDeliveryAddress(profile);
        await updateShippingProfile({
          displayName: cleanName,
          phone: cleanPhone,
          ...(cleanAddress !== formattedSaved ? { defaultAddress: cleanAddress } : {}),
        }).catch(() => {
          // Shipping default save is best-effort after order succeeds
        });
      }

      const danaInput = {
        orderId: docId,
        customerName: cleanName,
        customerEmail: user.email,
        phone: cleanPhone,
        address: cleanAddress,
        courier: courierLabel,
        items: boundedItems,
        subtotal: orderSubtotal,
        shipping: orderShipping,
        total: orderTotal,
      };
      const isDana = payment === DANA_PAYMENT_METHOD;

      const baseReceipt: ConfirmedReceiptState = {
        orderId: docId,
        total: orderTotal,
        courier: courierLabel,
        payment,
        email: user.email,
        customerName: cleanName,
        status: initialStatus,
        paymentStatus: 'unpaid',
        danaMessage: isDana ? buildDanaWhatsAppMessage(danaInput) : undefined,
        danaWhatsappUrl: isDana ? buildDanaWhatsAppUrl(danaInput) : undefined,
      };

      setConfirmedReceipt(baseReceipt);
      onOrderSuccess(docId, boundedItems);

      if (!isMidtransSelected) {
        onShowToast(
          `Pesanan DANA tercatat. Klik tombol WhatsApp untuk kirim pesanan ke admin (${ADMIN_WHATSAPP_NUMBER}).`,
        );
        return;
      }

      try {
        const cfg = await fetchMidtransConfig();
        setMidtransConfig(cfg);
        setMidtransConfigError(null);

        if (!cfg.configured) {
          const msg =
            'Backend Midtrans belum terhubung. Setel VITE_MIDTRANS_API_URL ke URL backend Vercel Anda (atau isi kunci Midtrans di server).';
          setConfirmedReceipt((prev) => (prev ? { ...prev, gatewayError: msg } : prev));
          onShowToast(msg);
          return;
        }

        const idToken = await user.getIdToken();
        const tx = await createMidtransTransaction(idToken, docId);

        await updateOrderDocSafe(docId, {
          midtransOrderId: sanitizeText(tx.midtransOrderId, LIMITS.MAX_MIDTRANS_ID_LENGTH),
          midtransSnapToken: sanitizeText(tx.token, LIMITS.MAX_SNAP_TOKEN_LENGTH),
          midtransRedirectUrl: sanitizeText(tx.redirectUrl, LIMITS.MAX_REDIRECT_URL_LENGTH),
          paymentStatus: 'pending',
          updatedAt: serverTimestamp(),
        });

        const snapCfg: MidtransConfigResponse = {
          ...cfg,
          clientKey: tx.clientKey || cfg.clientKey,
          snapJsUrl: tx.snapJsUrl || cfg.snapJsUrl,
          isProduction: tx.isProduction ?? cfg.isProduction,
        };
        setMidtransConfig(snapCfg);

        setConfirmedReceipt((prev) =>
          prev
            ? {
                ...prev,
                paymentStatus: 'pending',
                midtransOrderId: tx.midtransOrderId,
                midtransSnapToken: tx.token,
                midtransRedirectUrl: tx.redirectUrl,
                midtransSnapJsUrl: snapCfg.snapJsUrl,
                midtransIsProduction: snapCfg.isProduction,
              }
            : prev,
        );

        await launchSnapPayment(docId, tx.token, tx.midtransOrderId, snapCfg);
      } catch (midtransError) {
        const msg =
          midtransError instanceof Error
            ? midtransError.message
            : 'Gagal menghubungkan ke Midtrans.';
        setConfirmedReceipt((prev) =>
          prev
            ? {
                ...prev,
                gatewayError: msg,
              }
            : prev,
        );
        onShowToast(msg);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleResumePayment = async () => {
    if (!confirmedReceipt || !user) return;
    setSyncingPayment(true);
    try {
      const cfg = await fetchMidtransConfig();
      setMidtransConfig(cfg);
      setMidtransConfigError(null);

      if (!cfg.configured) {
        const msg =
          'Backend Midtrans belum terhubung. Setel VITE_MIDTRANS_API_URL ke URL backend Vercel Anda (atau isi kunci Midtrans di server).';
        setConfirmedReceipt((prev) => (prev ? { ...prev, gatewayError: msg } : prev));
        onShowToast(msg);
        return;
      }

      const idToken = await user.getIdToken();

      let snapToken = confirmedReceipt.midtransSnapToken;
      let midtransOrderId = confirmedReceipt.midtransOrderId;
      const matchesCurrentMode =
        (confirmedReceipt.midtransIsProduction === undefined ||
          confirmedReceipt.midtransIsProduction === cfg.isProduction) &&
        (!confirmedReceipt.midtransSnapJsUrl ||
          confirmedReceipt.midtransSnapJsUrl === cfg.snapJsUrl) &&
        doesMidtransRedirectMatchMode(confirmedReceipt.midtransRedirectUrl, cfg.isProduction);

      let snapCfg: MidtransConfigResponse = cfg;

      if (!snapToken || !midtransOrderId || !matchesCurrentMode) {
        const tx = await createMidtransTransaction(idToken, confirmedReceipt.orderId);
        snapToken = tx.token;
        midtransOrderId = tx.midtransOrderId;
        snapCfg = {
          ...cfg,
          clientKey: tx.clientKey || cfg.clientKey,
          snapJsUrl: tx.snapJsUrl || cfg.snapJsUrl,
          isProduction: tx.isProduction ?? cfg.isProduction,
        };
        setMidtransConfig(snapCfg);

        await updateOrderDocSafe(confirmedReceipt.orderId, {
          midtransOrderId: sanitizeText(tx.midtransOrderId, LIMITS.MAX_MIDTRANS_ID_LENGTH),
          midtransSnapToken: sanitizeText(tx.token, LIMITS.MAX_SNAP_TOKEN_LENGTH),
          midtransRedirectUrl: sanitizeText(tx.redirectUrl, LIMITS.MAX_REDIRECT_URL_LENGTH),
          paymentStatus: 'pending',
          updatedAt: serverTimestamp(),
        });

        setConfirmedReceipt((prev) =>
          prev
            ? {
                ...prev,
                midtransOrderId: tx.midtransOrderId,
                midtransSnapToken: tx.token,
                midtransRedirectUrl: tx.redirectUrl,
                midtransSnapJsUrl: snapCfg.snapJsUrl,
                midtransIsProduction: snapCfg.isProduction,
                gatewayError: undefined,
              }
            : prev,
        );
      }

      await launchSnapPayment(confirmedReceipt.orderId, snapToken, midtransOrderId, snapCfg);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Gagal membuka pembayaran Midtrans.';
      setConfirmedReceipt((prev) => (prev ? { ...prev, gatewayError: msg } : prev));
      onShowToast(msg);
    } finally {
      setSyncingPayment(false);
    }
  };

  const handleCheckStatus = async () => {
    if (!confirmedReceipt || !user) return;
    setSyncingPayment(true);
    try {
      const cfg = await fetchMidtransConfig();
      setMidtransConfig(cfg);
      setMidtransConfigError(null);
      if (!cfg.configured) {
        onShowToast('Backend Midtrans belum terhubung. Setel VITE_MIDTRANS_API_URL ke URL backend Vercel Anda.');
        return;
      }

      const idToken = await user.getIdToken();
      const verified = await syncVerifiedStatusToOrder(
        confirmedReceipt.orderId,
        idToken,
        confirmedReceipt.midtransOrderId,
      );
      if (verified?.paymentStatus === 'paid') {
        onShowToast('Pembayaran terverifikasi! Pesanan otomatis masuk ke tahap Diproses.');
      } else if (verified) {
        onShowToast(
          `Status pembayaran: ${formatPaymentStatusLabel(verified.paymentStatus)}.`,
        );
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Gagal memeriksa status Midtrans.';
      onShowToast(msg);
    } finally {
      setSyncingPayment(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#181514]/55 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Keranjang Belanja & Checkout"
    >
      <div className="w-full sm:max-w-xl bg-[#fafaf8] h-[100dvh] overflow-y-auto border-l border-[#e4e0d8] flex flex-col">
        <div className="px-4 sm:px-6 py-4 border-b border-[#e8e4dc] flex items-center justify-between sticky top-0 bg-white z-10">
          <div className="flex items-center gap-2.5 min-w-0">
            <ShoppingBag className="w-4 h-4 text-[#5c2b35] shrink-0" />
            <h2 className="font-serif text-xl sm:text-2xl font-semibold text-[#181514] truncate">
              Keranjang & Checkout
            </h2>
          </div>
          <button
            type="button"
            onClick={() => {
              setConfirmedReceipt(null);
              onClose();
            }}
            className="min-w-[44px] min-h-[44px] flex items-center justify-center text-[#5b554f] hover:text-[#181514] hover:bg-[#f3f1ed] rounded-xl cursor-pointer shrink-0"
            aria-label="Tutup keranjang belanja"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 sm:p-6 flex-1 space-y-6 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
          {confirmedReceipt ? (
            <div className="bg-white border border-[#e8e4dc] rounded-2xl p-5 sm:p-6 space-y-4 shadow-xs">
              <div className="flex items-center gap-3 text-[#426b58]">
                <CheckCircle2 className="w-6 h-6 shrink-0" />
                <div>
                  <p className="text-xs uppercase tracking-[0.16em] font-semibold">
                    {confirmedReceipt.paymentStatus === 'paid'
                      ? 'Pembayaran Terverifikasi'
                      : 'Pesanan Tercatat'}
                  </p>
                  <h3 className="font-serif text-2xl text-[#181514]">
                    {confirmedReceipt.status}
                  </h3>
                </div>
              </div>

              <div className="border-t border-[#e0d5c8] pt-4 space-y-2 text-sm">
                <div className="flex justify-between gap-4">
                  <span className="text-[#746962]">ID Pesanan</span>
                  <span className="font-mono text-xs text-[#211b1b] font-medium">
                    {confirmedReceipt.orderId}
                  </span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="text-[#746962]">Email Akun</span>
                  <span className="text-[#211b1b]">{confirmedReceipt.email}</span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="text-[#746962]">Kurir</span>
                  <span className="text-[#211b1b]">{confirmedReceipt.courier}</span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="text-[#746962]">Metode Pembayaran</span>
                  <span className="text-[#211b1b]">{confirmedReceipt.payment}</span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="text-[#746962]">Status Pembayaran</span>
                  <span className="font-semibold text-[#713b45]">
                    {formatPaymentStatusLabel(confirmedReceipt.paymentStatus)}
                  </span>
                </div>
                {confirmedReceipt.midtransPaymentType && (
                  <div className="flex justify-between gap-4">
                    <span className="text-[#746962]">Channel Midtrans</span>
                    <span className="font-mono text-xs uppercase text-[#211b1b]">
                      {confirmedReceipt.midtransPaymentType}
                    </span>
                  </div>
                )}
                {confirmedReceipt.midtransTransactionId && (
                  <div className="flex justify-between gap-4">
                    <span className="text-[#746962]">ID Transaksi Midtrans</span>
                    <span className="font-mono text-xs text-[#211b1b] truncate max-w-[220px]">
                      {confirmedReceipt.midtransTransactionId}
                    </span>
                  </div>
                )}
                <div className="flex justify-between gap-4 pt-2 border-t border-[#e0d5c8] text-base font-bold text-[#211b1b] tabular-nums">
                  <span>Total Pembayaran</span>
                  <span>{formatRupiah(confirmedReceipt.total)}</span>
                </div>
              </div>

              {confirmedReceipt.gatewayError && (
                <p className="text-xs leading-relaxed text-[#8d2f2f] bg-[#fdeceb] border border-[#f2c6c2] px-3.5 py-2.5">
                  {confirmedReceipt.gatewayError}
                </p>
              )}

              {confirmedReceipt.payment === MIDTRANS_PAYMENT_METHOD &&
                confirmedReceipt.status === 'Menunggu pembayaran' && (
                  <div className="space-y-2 pt-1">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        disabled={syncingPayment}
                        onClick={() => void handleResumePayment()}
                        className="inline-flex items-center justify-center gap-2 py-2.5 px-4 bg-[#713b45] hover:bg-[#5c2f38] text-white text-xs font-semibold rounded-md transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <CreditCard className="w-3.5 h-3.5" />
                        <span>{syncingPayment ? 'Memproses...' : 'Bayar via Midtrans'}</span>
                      </button>

                      <button
                        type="button"
                        disabled={syncingPayment}
                        onClick={() => void handleCheckStatus()}
                        className="inline-flex items-center justify-center gap-2 py-2.5 px-4 bg-white border border-[#e0d5c8] hover:bg-[#f3ebe3] text-[#211b1b] text-xs font-semibold rounded-md transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>Cek Status Bayar</span>
                      </button>
                    </div>

                    {isAllowedMidtransRedirectUrl(confirmedReceipt.midtransRedirectUrl) && (
                      <a
                        href={confirmedReceipt.midtransRedirectUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="w-full inline-flex items-center justify-center gap-1.5 py-2 text-[11px] font-semibold text-[#713b45] hover:underline"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>Buka Halaman Pembayaran Midtrans di Tab Baru</span>
                      </a>
                    )}
                  </div>
                )}

              {confirmedReceipt.payment === DANA_PAYMENT_METHOD &&
                confirmedReceipt.danaWhatsappUrl && (
                  <div className="bg-[#eef7f1] border border-[#c6e2cf] p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-bold text-[#1f5c39]">
                        Kirim Pesanan DANA ke WhatsApp Admin
                      </p>
                      <span className="font-mono text-[11px] font-semibold text-[#1f5c39] bg-white px-2 py-0.5 border border-[#c6e2cf]">
                        {ADMIN_WHATSAPP_NUMBER}
                      </span>
                    </div>

                    {confirmedReceipt.danaMessage && (
                      <pre className="text-[11px] leading-relaxed text-[#2c3b32] bg-white border border-[#d6eadc] p-3 whitespace-pre-wrap font-sans max-h-40 overflow-y-auto">
                        {confirmedReceipt.danaMessage}
                      </pre>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <a
                        href={confirmedReceipt.danaWhatsappUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center justify-center gap-2 py-2.5 px-4 bg-[#1f7a47] hover:bg-[#186038] text-white text-xs font-semibold rounded-md transition-colors"
                      >
                        <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                        <span>Chat WhatsApp Admin</span>
                      </a>

                      <button
                        type="button"
                        onClick={() => {
                          if (!confirmedReceipt.danaMessage) return;
                          void navigator.clipboard
                            .writeText(confirmedReceipt.danaMessage)
                            .then(() => {
                              setCopiedDanaText(true);
                              onShowToast('Format pesanan DANA disalin.');
                              window.setTimeout(() => setCopiedDanaText(false), 2000);
                            })
                            .catch(() => {
                              onShowToast('Salin teks rincian pesanan di atas secara manual.');
                            });
                        }}
                        className="inline-flex items-center justify-center gap-2 py-2.5 px-4 bg-white border border-[#c6e2cf] hover:bg-[#e5f3ea] text-[#1f5c39] text-xs font-semibold rounded-md transition-colors cursor-pointer"
                      >
                        {copiedDanaText ? (
                          <>
                            <Check className="w-3.5 h-3.5 shrink-0" />
                            <span>Tersalin</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5 shrink-0" />
                            <span>Salin Rincian Pesanan</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                )}

              <p className="text-xs text-[#645a56] leading-relaxed">
                {confirmedReceipt.payment === MIDTRANS_PAYMENT_METHOD
                  ? 'Pembayaran diverifikasi otomatis melalui Midtrans. Anda juga dapat memantau atau melanjutkan pembayaran dari menu Pesanan.'
                  : `Klik "Chat WhatsApp Admin" di atas agar pesanan Anda langsung masuk ke WhatsApp admin (${ADMIN_WHATSAPP_NUMBER}) untuk proses pembayaran DANA.`}
              </p>

              <div className="flex flex-col sm:flex-row gap-2.5">
                {onViewOrders && (
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmedReceipt(null);
                      onClose();
                      onViewOrders();
                    }}
                    className="flex-1 min-h-[44px] py-3 bg-[#5c2b35] hover:bg-[#492029] text-white text-xs font-semibold rounded-xl transition-colors cursor-pointer"
                  >
                    Lihat Menu Pesanan
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setConfirmedReceipt(null);
                    onClose();
                  }}
                  className="flex-1 min-h-[44px] py-3 bg-[#181514] hover:bg-[#3f3a36] text-white text-xs font-semibold rounded-xl transition-colors cursor-pointer"
                >
                  Kembali ke Koleksi
                </button>
              </div>
            </div>
          ) : items.length === 0 ? (
            <div className="py-16 text-center space-y-3">
              <p className="font-serif text-2xl text-[#181514]">Keranjang belanja masih kosong</p>
              <p className="text-sm text-[#746962]">
                Pilih parfum dari katalog untuk mulai memesan.
              </p>
              <button
                type="button"
                onClick={onClose}
                className="mt-2 min-h-[44px] px-5 py-2.5 bg-[#181514] hover:bg-[#5c2b35] text-white text-xs font-semibold rounded-xl cursor-pointer transition-colors"
              >
                Jelajahi Koleksi
              </button>
            </div>
          ) : (
            <>
              <div className="divide-y divide-[#e8e4dc] border-b border-[#e8e4dc]">
                {items.map((entry) => {
                  const available = getProductStock(entry.product, stockMap);
                  const discount = getProductDiscountInfo(entry.product, entry.size);
                  const isOut = available <= 0;
                  const totalForProduct = qtyByProductId[entry.product.id] ?? entry.quantity;
                  const exceeds = totalForProduct > available;

                  return (
                    <div
                      key={`${entry.product.id}::${entry.size}`}
                      className="py-4 flex items-center justify-between gap-3 sm:gap-4"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-[11px] uppercase tracking-wider text-[#9c7340] font-semibold">
                          {entry.product.category}
                        </p>
                        <div className="flex items-center gap-2 min-w-0">
                          <h3 className="font-serif text-lg font-semibold text-[#181514] truncate">
                            {entry.product.name}
                          </h3>
                          <span className="px-2 py-0.5 text-[11px] font-bold bg-[#181514] text-white rounded-md shrink-0">
                            {entry.size}
                          </span>
                        </div>
                        <p className="text-xs text-[#645a56] tabular-nums flex flex-wrap items-center gap-x-1.5">
                          <span className="font-semibold text-[#181514]">
                            {formatRupiah(discount.finalPrice)}
                          </span>
                          {discount.hasDiscount && discount.originalPrice !== null && (
                            <>
                              <span className="line-through text-[#9a9289]">
                                {formatRupiah(discount.originalPrice)}
                              </span>
                              <span className="font-semibold text-[#9f2f2f]">
                                -{discount.discountPercent}%
                              </span>
                            </>
                          )}
                          <span>/ {entry.size} ·</span>
                          <span className={isOut || exceeds ? 'text-[#a33] font-semibold' : ''}>
                            {isOut ? 'Stok Habis (0)' : `Stok: ${available}`}
                          </span>
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                        <div className="inline-flex items-center border border-[#ded9cf] rounded-xl bg-white">
                          <button
                            type="button"
                            onClick={() => onUpdateQty(entry.product.id, entry.size, -1)}
                            className="min-w-[40px] min-h-[40px] flex items-center justify-center text-[#181514] hover:bg-[#f3f1ed] rounded-l-xl cursor-pointer"
                            aria-label={`Kurangi ${entry.product.name} ${entry.size}`}
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <span className="px-2.5 text-xs font-semibold tabular-nums">
                            {entry.quantity}
                          </span>
                          <button
                            type="button"
                            disabled={isOut || totalForProduct >= available}
                            onClick={() => onUpdateQty(entry.product.id, entry.size, 1)}
                            className="min-w-[40px] min-h-[40px] flex items-center justify-center text-[#181514] hover:bg-[#f3f1ed] rounded-r-xl cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                            aria-label={`Tambah ${entry.product.name} ${entry.size}`}
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <button
                          type="button"
                          onClick={() => onRemoveItem(entry.product.id, entry.size)}
                          className="min-w-[40px] min-h-[40px] flex items-center justify-center text-[#a33] hover:bg-[#f8e9e7] rounded-xl cursor-pointer"
                          aria-label={`Hapus ${entry.product.name} ${entry.size}`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {hasStockIssue && (
                <div className="bg-[#fdeceb] border border-[#f2c6c2] rounded-xl p-3.5 flex items-start gap-2.5 text-xs text-[#8d2f2f]">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    Ada item dengan stok 0 (habis) atau melebihi stok tersedia. Hapus atau kurangi jumlah item sebelum checkout.
                  </span>
                </div>
              )}

              {!user ? (
                <div className="bg-white border border-[#e8e4dc] rounded-2xl p-5 space-y-3">
                  <p className="text-sm font-semibold text-[#181514]">
                    Login Firebase diperlukan untuk menyelesaikan pesanan
                  </p>
                  <p className="text-xs text-[#645a56] leading-relaxed">
                    Data nama, email, dan riwayat pesanan Anda akan terhubung otomatis dengan akun Google melalui Firebase Authentication.
                  </p>
                  {authError && (
                    <div
                      role="alert"
                      className="bg-[#fdeceb] border border-[#f2c6c2] rounded-xl p-3 flex items-start gap-2 text-xs text-[#8d2f2f]"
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
                    className="w-full min-h-[44px] py-2.5 bg-[#5c2b35] hover:bg-[#492029] text-white text-xs font-semibold rounded-xl transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {authLoading ? 'Menghubungkan...' : 'Masuk dengan Google'}
                  </button>
                </div>
              ) : (
                <form onSubmit={handlePlaceOrder} className="space-y-4">
                  <div className="bg-white border border-[#e8e4dc] rounded-xl px-4 py-3 text-xs text-[#5e5552] flex items-center justify-between gap-2">
                    <span>Akun pemesan (Firebase Auth)</span>
                    <span className="font-semibold text-[#211b1b] truncate">
                      {user.email}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <label className="block space-y-1.5">
                      <span className="text-xs font-semibold text-[#5b554f]">
                        Nama Penerima
                      </span>
                      <input
                        type="text"
                        required
                        maxLength={LIMITS.MAX_NAME_LENGTH}
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                        placeholder="Nama lengkap"
                        className="w-full min-h-[44px] px-3.5 py-2.5 text-base sm:text-sm bg-white border border-[#ded9cf] rounded-xl focus:outline-none focus:border-[#5c2b35]"
                      />
                    </label>

                    <label className="block space-y-1.5">
                      <span className="text-xs font-semibold text-[#5b554f]">
                        Nomor WhatsApp
                      </span>
                      <input
                        type="tel"
                        required
                        maxLength={LIMITS.MAX_PHONE_LENGTH}
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="08xxxxxxxxxx"
                        className="w-full min-h-[44px] px-3.5 py-2.5 text-base sm:text-sm bg-white border border-[#ded9cf] rounded-xl focus:outline-none focus:border-[#5c2b35]"
                      />
                    </label>
                  </div>

                  <label className="block space-y-1.5">
                    <span className="text-xs font-semibold text-[#5b554f]">
                      Alamat Pengiriman Lengkap
                    </span>
                    <textarea
                      required
                      rows={3}
                      maxLength={LIMITS.MAX_ADDRESS_LENGTH}
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      placeholder="Jalan, nomor rumah, kecamatan, kota, kode pos"
                      className="w-full px-3.5 py-2.5 text-base sm:text-sm bg-white border border-[#ded9cf] rounded-xl focus:outline-none focus:border-[#5c2b35]"
                    />
                  </label>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <label className="block space-y-1.5">
                      <span className="text-xs font-semibold text-[#5b554f]">
                        Kurir Ekspedisi
                      </span>
                      <select
                        value={courierId}
                        onChange={(e) => setCourierId(e.target.value)}
                        className="w-full min-h-[44px] px-3.5 py-2.5 text-base sm:text-sm bg-white border border-[#ded9cf] rounded-xl focus:outline-none focus:border-[#5c2b35]"
                      >
                        {COURIER_OPTIONS.map((opt) => (
                          <option key={opt.id} value={opt.id}>
                            {opt.label} — {formatRupiah(opt.cost)}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="block space-y-1.5">
                      <span className="text-xs font-semibold text-[#5b554f]">
                        Metode Pembayaran
                      </span>
                      <select
                        value={payment}
                        onChange={(e) => setPayment(e.target.value as PaymentMethod)}
                        className="w-full min-h-[44px] px-3.5 py-2.5 text-base sm:text-sm bg-white border border-[#ded9cf] rounded-xl focus:outline-none focus:border-[#5c2b35]"
                      >
                        {PAYMENT_METHODS.map((method) => (
                          <option key={method} value={method}>
                            {method}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  <label className="flex items-center gap-2 text-xs text-[#645a56] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={saveAddressAsDefault}
                      onChange={(e) => setSaveAddressAsDefault(e.target.checked)}
                      className="accent-[#713b45]"
                    />
                    <span>Simpan nomor WhatsApp & alamat ke profil akun saya</span>
                  </label>

                  <div className="bg-[#f7f2ec] p-4 space-y-2 text-xs">
                    <div className="flex justify-between text-[#5e5552] tabular-nums">
                      <span>Subtotal Produk</span>
                      <span>{formatRupiah(subtotal)}</span>
                    </div>
                    <div className="flex justify-between text-[#5e5552] tabular-nums">
                      <span>Ongkir ({selectedCourier.label})</span>
                      <span>{formatRupiah(shipping)}</span>
                    </div>
                    <div className="flex justify-between pt-2 border-t border-[#e0d5c8] text-base font-bold text-[#211b1b] tabular-nums">
                      <span>Total Pembayaran</span>
                      <span>{formatRupiah(total)}</span>
                    </div>
                  </div>

                  {isMidtransSelected ? (
                    loadingMidtransConfig ? (
                      <p className="text-[11px] leading-relaxed text-[#5b554f] bg-[#f3f1ed] px-3.5 py-2.5 border border-[#e4e0d8]">
                        Memeriksa koneksi konfigurasi server Midtrans...
                      </p>
                    ) : midtransConfigError || (midtransConfig && !midtransConfig.configured) ? (
                      <div className="text-[11px] leading-relaxed text-[#8d2f2f] bg-[#fdeceb] px-3.5 py-2.5 border border-[#f2c6c2] space-y-2">
                        <p>
                          {midtransConfigError ||
                            'Gateway Midtrans belum terhubung. Setel URL backend Vercel (VITE_MIDTRANS_API_URL) atau kunci Midtrans di server sebelum melakukan pembayaran.'}
                        </p>
                        <button
                          type="button"
                          onClick={() => void loadMidtransConfig()}
                          className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#713b45] hover:underline cursor-pointer"
                        >
                          <RefreshCw className="w-3 h-3" />
                          <span>Coba Muat Ulang Konfigurasi</span>
                        </button>
                      </div>
                    ) : (
                      <p className="text-[11px] leading-relaxed text-[#355647] bg-[#eef5f1] px-3.5 py-2.5 border border-[#cfe0d7]">
                        Pembayaran diproses aman lewat Midtrans Snap ({midtransConfig?.isProduction ? 'Production' : 'Sandbox'}): mendukung QRIS, Virtual Account BCA/BNI/BRI/Mandiri, GoPay, ShopeePay, dan Kartu Kredit.
                      </p>
                    )
                  ) : (
                    <p className="text-[11px] leading-relaxed text-[#1f5c39] bg-[#eef7f1] px-3.5 py-2.5 border border-[#c6e2cf]">
                      Pembayaran khusus metode <strong>DANA</strong>: pesanan yang Anda buat akan otomatis disiapkan menjadi pesan masuk ke chat WhatsApp Admin (<strong>{ADMIN_WHATSAPP_NUMBER}</strong>).
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={submitting || hasStockIssue}
                    className="w-full min-h-[46px] py-3 bg-[#181514] hover:bg-[#5c2b35] text-white text-xs font-semibold tracking-wide rounded-xl transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {submitting
                      ? isMidtransSelected
                        ? 'Menyiapkan Pembayaran Midtrans...'
                        : 'Menyiapkan Pesanan DANA...'
                      : hasStockIssue
                        ? 'Periksa Stok Item di Keranjang'
                        : isMidtransSelected
                          ? 'Buat Pesanan & Bayar via Midtrans'
                          : `Buat Pesanan & Chat WhatsApp (${ADMIN_WHATSAPP_NUMBER})`}
                  </button>
                </form>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

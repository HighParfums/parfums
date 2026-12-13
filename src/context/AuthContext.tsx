import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from '../firebase';
import {
  isAdminEmail,
  LIMITS,
  sanitizeText,
  type UserProfile,
} from '../types';

interface AuthContextValue {
  user: User | null;
  profile: UserProfile | null;
  authReady: boolean;
  isAdmin: boolean;
  authLoading: boolean;
  authError: string | null;
  loginWithGoogle: () => Promise<void>;
  logout: () => Promise<void>;
  updateShippingProfile: (input: {
    displayName: string;
    phone: string;
    defaultAddress?: string;
    alternatePhone?: string;
    addressLabel?: string;
    province?: string;
    city?: string;
    district?: string;
    postalCode?: string;
    deliveryNotes?: string;
  }) => Promise<void>;
  clearAuthError: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const syncedUidRef = useRef<string | null>(null);

  const syncUserProfileFromAuth = useCallback(async (firebaseUser: User) => {
    if (!firebaseUser.email || !firebaseUser.emailVerified) {
      return;
    }

    const userPath = `users/${firebaseUser.uid}`;
    const userRef = doc(db, 'users', firebaseUser.uid);
    const displayName =
      sanitizeText(
        (firebaseUser.displayName ?? '').trim() ||
          firebaseUser.email.split('@')[0] ||
          'Pengguna',
        LIMITS.MAX_NAME_LENGTH,
      ) || 'Pengguna';
    const photoURL = sanitizeText(firebaseUser.photoURL || '', 500);
    const providerId = sanitizeText(
      firebaseUser.providerData[0]?.providerId || 'google.com',
      64,
    );

    try {
      const snap = await getDoc(userRef);
      if (!snap.exists()) {
        const newProfile = {
          uid: firebaseUser.uid,
          email: firebaseUser.email,
          displayName,
          photoURL,
          providerId,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          lastLoginAt: serverTimestamp(),
        };
        await setDoc(userRef, newProfile);
        setProfile({
          uid: firebaseUser.uid,
          email: firebaseUser.email,
          displayName,
          photoURL,
          providerId,
        });
      } else {
        const existingData = snap.data() as UserProfile;
        const preservedName =
          sanitizeText(existingData.displayName || displayName, LIMITS.MAX_NAME_LENGTH) ||
          displayName;
        if (syncedUidRef.current !== firebaseUser.uid) {
          await updateDoc(userRef, {
            email: firebaseUser.email,
            displayName: preservedName,
            photoURL,
            providerId,
            lastLoginAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        setProfile({
          ...existingData,
          uid: firebaseUser.uid,
          email: firebaseUser.email,
          displayName: preservedName,
          photoURL,
          providerId,
        });
      }
      syncedUidRef.current = firebaseUser.uid;
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, userPath);
    }
  }, []);

  const authInFlightRef = useRef(false);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);

      if (!firebaseUser) {
        syncedUidRef.current = null;
        setProfile(null);
        return;
      }

      setAuthError(null);
      void syncUserProfileFromAuth(firebaseUser).catch((err) => {
        console.error(err);
        setAuthError('Gagal menyinkronkan profil akun ke database.');
      });
    });

    return unsubscribe;
  }, [syncUserProfileFromAuth]);

  const loginWithGoogle = useCallback(async () => {
    if (authInFlightRef.current) return;
    authInFlightRef.current = true;
    setAuthError(null);
    setAuthLoading(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (error) {
      const code =
        typeof error === 'object' && error !== null && 'code' in error
          ? String((error as { code?: unknown }).code ?? '')
          : '';

      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setAuthError('Login dibatalkan karena jendela Google ditutup sebelum selesai.');
      } else if (code === 'auth/popup-blocked') {
        setAuthError(
          'Popup login diblokir browser. Izinkan jendela popup untuk situs ini lalu klik tombol masuk lagi.',
        );
      } else if (code === 'auth/unauthorized-domain') {
        const currentHost = typeof window !== 'undefined' ? window.location.hostname : '';
        setAuthError(
          `Domain "${currentHost}" belum terdaftar di Authorized Domains Firebase Console (project: ${firebaseConfig.projectId}). Tambahkan "${currentHost}" di Authentication → Settings → Authorized domains.`,
        );
      } else if (code === 'auth/network-request-failed') {
        setAuthError('Koneksi internet bermasalah saat menghubungi Google. Periksa jaringan lalu coba lagi.');
      } else if (code === 'auth/web-storage-unsupported') {
        setAuthError(
          'Browser memblokir cookie/penyimpanan sesi pihak ketiga. Aktifkan cookie untuk situs ini atau buka lewat browser utama.',
        );
      } else if (code === 'auth/operation-not-allowed') {
        setAuthError(
          'Login Google belum diaktifkan di Firebase Console (Authentication → Sign-in method → Google).',
        );
      } else {
        const message = error instanceof Error ? error.message : 'Login gagal.';
        setAuthError(message);
      }
    } finally {
      authInFlightRef.current = false;
      setAuthLoading(false);
    }
  }, []);

  const logout = useCallback(async () => {
    setAuthError(null);
    setAuthLoading(true);
    try {
      await signOut(auth);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Logout gagal.';
      setAuthError(message);
    } finally {
      setAuthLoading(false);
    }
  }, []);

  const updateShippingProfile = useCallback(
    async (input: {
      displayName: string;
      phone: string;
      defaultAddress?: string;
      alternatePhone?: string;
      addressLabel?: string;
      province?: string;
      city?: string;
      district?: string;
      postalCode?: string;
      deliveryNotes?: string;
    }) => {
      if (!user) return;
      const userPath = `users/${user.uid}`;
      const userRef = doc(db, 'users', user.uid);
      const cleanName = sanitizeText(
        input.displayName || user.displayName || user.email?.split('@')[0] || 'Pengguna',
        LIMITS.MAX_NAME_LENGTH,
      );
      const cleanPhone = sanitizeText(input.phone, LIMITS.MAX_PHONE_LENGTH);

      const firestoreUpdate: Record<string, unknown> = {
        displayName: cleanName,
        phone: cleanPhone,
        updatedAt: serverTimestamp(),
      };
      const localPatch: Partial<UserProfile> = {
        displayName: cleanName,
        phone: cleanPhone,
      };

      if (input.defaultAddress !== undefined) {
        const val = sanitizeText(input.defaultAddress, LIMITS.MAX_ADDRESS_LENGTH);
        firestoreUpdate.defaultAddress = val;
        localPatch.defaultAddress = val;
      }
      if (input.alternatePhone !== undefined) {
        const val = sanitizeText(input.alternatePhone, LIMITS.MAX_PHONE_LENGTH);
        firestoreUpdate.alternatePhone = val;
        localPatch.alternatePhone = val;
      }
      if (input.addressLabel !== undefined) {
        const val = sanitizeText(input.addressLabel, LIMITS.MAX_ADDRESS_LABEL_LENGTH);
        firestoreUpdate.addressLabel = val;
        localPatch.addressLabel = val;
      }
      if (input.province !== undefined) {
        const val = sanitizeText(input.province, LIMITS.MAX_REGION_LENGTH);
        firestoreUpdate.province = val;
        localPatch.province = val;
      }
      if (input.city !== undefined) {
        const val = sanitizeText(input.city, LIMITS.MAX_REGION_LENGTH);
        firestoreUpdate.city = val;
        localPatch.city = val;
      }
      if (input.district !== undefined) {
        const val = sanitizeText(input.district, LIMITS.MAX_REGION_LENGTH);
        firestoreUpdate.district = val;
        localPatch.district = val;
      }
      if (input.postalCode !== undefined) {
        const val = sanitizeText(input.postalCode, LIMITS.MAX_POSTAL_CODE_LENGTH);
        firestoreUpdate.postalCode = val;
        localPatch.postalCode = val;
      }
      if (input.deliveryNotes !== undefined) {
        const val = sanitizeText(input.deliveryNotes, LIMITS.MAX_DELIVERY_NOTES_LENGTH);
        firestoreUpdate.deliveryNotes = val;
        localPatch.deliveryNotes = val;
      }

      try {
        await updateDoc(userRef, firestoreUpdate);
        setProfile((prev) => (prev ? { ...prev, ...localPatch } : null));
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, userPath);
      }
    },
    [user],
  );

  const clearAuthError = useCallback(() => setAuthError(null), []);

  const isAdmin = Boolean(user && user.emailVerified && isAdminEmail(user.email));

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        authReady,
        isAdmin,
        authLoading,
        authError,
        loginWithGoogle,
        logout,
        updateShippingProfile,
        clearAuthError,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}

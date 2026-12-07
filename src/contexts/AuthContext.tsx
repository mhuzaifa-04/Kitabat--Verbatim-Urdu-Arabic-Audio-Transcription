import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { auth, googleProvider } from '../lib/firebase';
import type { UserProfile } from '../types/transcription';
import { recordPageVisitOncePerSession, syncUserLoginSession } from '../utils/analytics';

interface AuthContextValue {
  firebaseUser: User | null;
  userProfile: UserProfile | null;
  isAdmin: boolean;
  authReady: boolean;
  authLoading: boolean;
  authError: string | null;
  signInWithGoogle: () => Promise<void>;
  signOutUser: () => Promise<void>;
  clearAuthError: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const LOGIN_COUNTED_PREFIX = 'kitabat_session_login_';

export function AuthProvider({ children }: { children: ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [isAdmin, setIsAdmin] = useState<boolean>(false);
  const [authReady, setAuthReady] = useState<boolean>(false);
  const [authLoading, setAuthLoading] = useState<boolean>(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const explicitPopupSignInRef = useRef<boolean>(false);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);

      // Log page visit once per browser session (works for both anonymous visitors and signed-in users)
      void recordPageVisitOncePerSession(user?.uid ?? null);

      if (!user) {
        setUserProfile(null);
        setIsAdmin(false);
        setAuthReady(true);
        return;
      }

      try {
        const sessionKey = `${LOGIN_COUNTED_PREFIX}${user.uid}`;
        let alreadyCountedInTab = false;
        try {
          alreadyCountedInTab = sessionStorage.getItem(sessionKey) === '1';
        } catch {
          alreadyCountedInTab = false;
        }

        const shouldIncrement = explicitPopupSignInRef.current || !alreadyCountedInTab;
        explicitPopupSignInRef.current = false;

        const { profile, isAdmin: adminFlag } = await syncUserLoginSession(user, shouldIncrement);
        try {
          sessionStorage.setItem(sessionKey, '1');
        } catch {
          // Ignore storage restrictions
        }

        setUserProfile(profile);
        setIsAdmin(adminFlag);
        setAuthError(null);
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Unable to verify your account session. Please sign in again.';
        setAuthError(msg);
      } finally {
        setAuthReady(true);
      }
    });

    return () => unsubscribe();
  }, []);

  const signInWithGoogle = useCallback(async () => {
    setAuthLoading(true);
    setAuthError(null);
    explicitPopupSignInRef.current = true;
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      explicitPopupSignInRef.current = false;
      const code = (err as { code?: string })?.code;
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setAuthError(null);
      } else if (code === 'auth/popup-blocked') {
        setAuthError(
          'Your browser blocked the Google Sign-In popup. Please allow popups for this site and try again.'
        );
      } else {
        setAuthError(
          err instanceof Error ? err.message : 'Google sign-in failed. Please try again.'
        );
      }
    } finally {
      setAuthLoading(false);
    }
  }, []);

  const signOutUser = useCallback(async () => {
    setAuthLoading(true);
    setAuthError(null);
    const currentUid = auth.currentUser?.uid;
    try {
      await signOut(auth);
      if (currentUid) {
        try {
          sessionStorage.removeItem(`${LOGIN_COUNTED_PREFIX}${currentUid}`);
        } catch {
          // Ignore
        }
      }
      setUserProfile(null);
      setIsAdmin(false);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Unable to sign out.');
    } finally {
      setAuthLoading(false);
    }
  }, []);

  const clearAuthError = useCallback(() => setAuthError(null), []);

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        userProfile,
        isAdmin,
        authReady,
        authLoading,
        authError,
        signInWithGoogle,
        signOutUser,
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
    throw new Error('useAuth must be used inside AuthProvider.');
  }
  return ctx;
}

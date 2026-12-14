import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import { auth, googleProvider } from '../lib/firebase';
import { syncUserProfile } from '../lib/vendorRepository';

export const GOOGLE_WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/drive.readonly',
  'https://www.googleapis.com/auth/spreadsheets',
] as const;

interface FirebaseContextValue {
  user: User | null;
  authReady: boolean;
  authBusy: boolean;
  authError: string | null;
  workspaceToken: string | null;
  workspaceConnected: boolean;
  workspaceBusy: boolean;
  workspaceError: string | null;
  signInWithGoogle: () => Promise<void>;
  connectGoogleWorkspace: () => Promise<string | null>;
  disconnectGoogleWorkspace: () => void;
  signOutUser: () => Promise<void>;
  clearAuthError: () => void;
  clearWorkspaceError: () => void;
}

const FirebaseContext = createContext<FirebaseContextValue | null>(null);

export function FirebaseProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  // Google Workspace OAuth access token is strictly memory-only (never localStorage/sessionStorage).
  const [workspaceToken, setWorkspaceToken] = useState<string | null>(null);
  const [workspaceBusy, setWorkspaceBusy] = useState(false);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (!nextUser) {
        setWorkspaceToken(null);
      } else if (nextUser.emailVerified) {
        void syncUserProfile(nextUser).catch((err) => {
          console.error('Failed to sync user profile:', err);
        });
      }
    });
    return unsubscribe;
  }, []);

  const signInWithGoogle = useCallback(async () => {
    setAuthError(null);
    setAuthBusy(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code ?? '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        // User dismissed popup intentionally; no error banner needed
      } else if (code === 'auth/popup-blocked') {
        setAuthError(
          'Sign-in pop-up was blocked by your browser or embedded frame. Allow pop-ups or open RateBook in its own browser tab to sign in — all local edits remain saved here.'
        );
      } else if (code === 'auth/unauthorized-domain') {
        setAuthError(
          'Google Sign-In is restricted on this embedded preview domain. Open RateBook on an authorized host for cloud sync — all vendors, invoices, RFQs, and disputes continue saving locally in your browser.'
        );
      } else {
        setAuthError(
          err instanceof Error
            ? `${err.message} (Your work remains saved locally in this browser.)`
            : 'Could not sign in with Google. Your work remains saved locally in this browser.'
        );
      }
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const connectGoogleWorkspace = useCallback(async (): Promise<string | null> => {
    setWorkspaceError(null);
    setWorkspaceBusy(true);
    try {
      const provider = new GoogleAuthProvider();
      for (const scope of GOOGLE_WORKSPACE_SCOPES) {
        provider.addScope(scope);
      }
      provider.setCustomParameters({
        prompt: 'consent select_account',
      });
      const result = await signInWithPopup(auth, provider);
      const credential = GoogleAuthProvider.credentialFromResult(result);
      const accessToken = credential?.accessToken ?? null;
      if (!accessToken) {
        setWorkspaceError(
          'Google did not return a Workspace access token. Please grant Gmail, Drive, and Sheets permissions and try again.'
        );
        return null;
      }
      setWorkspaceToken(accessToken);
      return accessToken;
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code ?? '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        return null;
      }
      if (code === 'auth/popup-blocked') {
        setWorkspaceError(
          'Browser blocked the Google Workspace consent pop-up. Allow pop-ups for this site and click Connect again.'
        );
      } else if (code === 'auth/unauthorized-domain') {
        setWorkspaceError(
          'This domain is not authorized for Google Workspace OAuth. Open RateBook on your live app URL to connect Gmail, Drive, and Sheets.'
        );
      } else {
        setWorkspaceError(
          err instanceof Error ? err.message : 'Could not connect Google Workspace.'
        );
      }
      return null;
    } finally {
      setWorkspaceBusy(false);
    }
  }, []);

  const disconnectGoogleWorkspace = useCallback(() => {
    setWorkspaceToken(null);
    setWorkspaceError(null);
  }, []);

  const signOutUser = useCallback(async () => {
    setAuthError(null);
    setWorkspaceError(null);
    setWorkspaceToken(null);
    setAuthBusy(true);
    try {
      await signOut(auth);
    } catch (err: unknown) {
      setAuthError(err instanceof Error ? err.message : 'Failed to sign out.');
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const clearAuthError = useCallback(() => setAuthError(null), []);
  const clearWorkspaceError = useCallback(() => setWorkspaceError(null), []);

  const value = useMemo<FirebaseContextValue>(
    () => ({
      user,
      authReady,
      authBusy,
      authError,
      workspaceToken,
      workspaceConnected: Boolean(workspaceToken),
      workspaceBusy,
      workspaceError,
      signInWithGoogle,
      connectGoogleWorkspace,
      disconnectGoogleWorkspace,
      signOutUser,
      clearAuthError,
      clearWorkspaceError,
    }),
    [
      user,
      authReady,
      authBusy,
      authError,
      workspaceToken,
      workspaceBusy,
      workspaceError,
      signInWithGoogle,
      connectGoogleWorkspace,
      disconnectGoogleWorkspace,
      signOutUser,
      clearAuthError,
      clearWorkspaceError,
    ]
  );

  return <FirebaseContext.Provider value={value}>{children}</FirebaseContext.Provider>;
}

export function useFirebaseAuth(): FirebaseContextValue {
  const ctx = useContext(FirebaseContext);
  if (!ctx) {
    throw new Error('useFirebaseAuth must be used inside FirebaseProvider');
  }
  return ctx;
}

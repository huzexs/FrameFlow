import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import {
  auth,
  logoutUser,
  mapFirebaseAuthError,
  registerWithEmail,
  sendPasswordReset,
  signInWithEmail,
  signInWithGoogle,
} from '../lib/firebase';
import { getRegisteredPlatformState, getRuntimeCapabilities } from './runtime';

export interface AuthSessionUser {
  uid: string;
  email: string | null;
  displayName: string | null;
  emailVerified: boolean;
}

export interface AuthAdapter {
  readonly id: string;
  readonly isNativeAdapter: boolean;
  readonly supportsPopupSignIn: boolean;
  getCurrentUser: () => AuthSessionUser | null;
  onAuthStateChanged: (listener: (user: AuthSessionUser | null) => void) => () => void;
  getIdToken: (forceRefresh?: boolean) => Promise<string | null>;
  signInWithGoogle: () => Promise<AuthSessionUser>;
  signInWithEmail: (email: string, password: string) => Promise<AuthSessionUser>;
  registerWithEmail: (
    email: string,
    password: string,
    displayName?: string
  ) => Promise<AuthSessionUser>;
  sendPasswordReset: (email: string) => Promise<void>;
  signOut: () => Promise<void>;
  mapAuthError: (error: unknown) => string;
}

export interface FirebaseAuthUserLike {
  uid: string;
  email: string | null;
  displayName: string | null;
  emailVerified: boolean;
  getIdToken: (forceRefresh?: boolean) => Promise<string>;
}

export interface FirebaseAuthAdapterDeps {
  getRawCurrentUser: () => FirebaseAuthUserLike | null;
  subscribeAuthState: (
    listener: (user: FirebaseAuthUserLike | null) => void
  ) => () => void;
  signInWithGoogle: () => Promise<FirebaseAuthUserLike>;
  signInWithEmail: (email: string, password: string) => Promise<FirebaseAuthUserLike>;
  registerWithEmail: (
    email: string,
    password: string,
    displayName?: string
  ) => Promise<FirebaseAuthUserLike>;
  sendPasswordReset: (email: string) => Promise<void>;
  logoutUser: () => Promise<void>;
  mapAuthError: (error: unknown) => string;
  getSupportsPopupAuth?: () => boolean;
}

function toAuthSessionUser(user: FirebaseAuthUserLike | FirebaseUser | null): AuthSessionUser | null {
  if (!user) return null;
  return {
    uid: user.uid,
    email: user.email,
    displayName: user.displayName,
    emailVerified: user.emailVerified,
  };
}

export function createFirebaseWebAuthAdapter(
  deps: FirebaseAuthAdapterDeps
): AuthAdapter {
  const supportsPopup = () =>
    deps.getSupportsPopupAuth
      ? deps.getSupportsPopupAuth()
      : getRuntimeCapabilities().supportsPopupAuth;

  return {
    id: 'firebase-web',
    isNativeAdapter: false,
    get supportsPopupSignIn() {
      return supportsPopup();
    },
    getCurrentUser() {
      return toAuthSessionUser(deps.getRawCurrentUser());
    },
    onAuthStateChanged(listener) {
      return deps.subscribeAuthState((user) => {
        listener(toAuthSessionUser(user));
      });
    },
    async getIdToken(forceRefresh = false) {
      const currentUser = deps.getRawCurrentUser();
      if (!currentUser) return null;
      return currentUser.getIdToken(forceRefresh);
    },
    async signInWithGoogle() {
      if (!supportsPopup()) {
        throw new Error(
          'Web popup sign-in is disabled in native WebView runtimes. Register a native Capacitor AuthAdapter.'
        );
      }
      const user = await deps.signInWithGoogle();
      return toAuthSessionUser(user)!;
    },
    async signInWithEmail(email, password) {
      const user = await deps.signInWithEmail(email, password);
      return toAuthSessionUser(user)!;
    },
    async registerWithEmail(email, password, displayName) {
      const user = await deps.registerWithEmail(email, password, displayName);
      return toAuthSessionUser(user)!;
    },
    async sendPasswordReset(email) {
      await deps.sendPasswordReset(email);
    },
    async signOut() {
      await deps.logoutUser();
    },
    mapAuthError(error) {
      return deps.mapAuthError(error);
    },
  };
}

export const firebaseWebAuthAdapter: AuthAdapter = createFirebaseWebAuthAdapter({
  getRawCurrentUser: () => auth.currentUser,
  subscribeAuthState: (listener) => onAuthStateChanged(auth, listener),
  signInWithGoogle,
  signInWithEmail,
  registerWithEmail,
  sendPasswordReset,
  logoutUser,
  mapAuthError: mapFirebaseAuthError,
});

export function getAuthAdapter(): AuthAdapter {
  const registered = getRegisteredPlatformState().auth as AuthAdapter | null;
  return registered ?? firebaseWebAuthAdapter;
}

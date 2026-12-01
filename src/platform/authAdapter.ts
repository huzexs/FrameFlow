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

function toAuthSessionUser(user: FirebaseUser | null): AuthSessionUser | null {
  if (!user) return null;
  return {
    uid: user.uid,
    email: user.email,
    displayName: user.displayName,
    emailVerified: user.emailVerified,
  };
}

export const firebaseWebAuthAdapter: AuthAdapter = {
  id: 'firebase-web',
  isNativeAdapter: false,
  get supportsPopupSignIn() {
    return getRuntimeCapabilities().supportsPopupAuth;
  },
  getCurrentUser() {
    return toAuthSessionUser(auth.currentUser);
  },
  onAuthStateChanged(listener) {
    return onAuthStateChanged(auth, (user) => {
      listener(toAuthSessionUser(user));
    });
  },
  async getIdToken(forceRefresh = false) {
    if (!auth.currentUser) return null;
    return auth.currentUser.getIdToken(forceRefresh);
  },
  async signInWithGoogle() {
    if (!getRuntimeCapabilities().supportsPopupAuth) {
      throw new Error(
        'Web popup sign-in is disabled in native WebView runtimes. Register a native Capacitor AuthAdapter.'
      );
    }
    const user = await signInWithGoogle();
    return toAuthSessionUser(user)!;
  },
  async signInWithEmail(email, password) {
    const user = await signInWithEmail(email, password);
    return toAuthSessionUser(user)!;
  },
  async registerWithEmail(email, password, displayName) {
    const user = await registerWithEmail(email, password, displayName);
    return toAuthSessionUser(user)!;
  },
  async sendPasswordReset(email) {
    await sendPasswordReset(email);
  },
  async signOut() {
    await logoutUser();
  },
  mapAuthError(error) {
    return mapFirebaseAuthError(error);
  },
};

export function getAuthAdapter(): AuthAdapter {
  const registered = getRegisteredPlatformState().auth as AuthAdapter | null;
  return registered ?? firebaseWebAuthAdapter;
}

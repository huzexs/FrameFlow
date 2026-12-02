import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createFirebaseWebAuthAdapter,
  firebaseWebAuthAdapter,
  getAuthAdapter,
  type AuthAdapter,
  type FirebaseAuthUserLike,
} from './authAdapter';
import { registerPlatformAdapters, resetPlatformAdaptersForTests } from './runtime';

function makeMockFirebaseUser(overrides: Partial<FirebaseAuthUserLike> = {}): FirebaseAuthUserLike {
  return {
    uid: 'uid-123',
    email: 'creator@frameflow.app',
    displayName: 'Alex Morgan',
    emailVerified: true,
    getIdToken: async (forceRefresh?: boolean) =>
      forceRefresh ? 'token-refreshed' : 'token-cached',
    ...overrides,
  };
}

test('getAuthAdapter defaults to firebaseWebAuthAdapter and selects registered overrides', () => {
  resetPlatformAdaptersForTests();
  try {
    assert.equal(getAuthAdapter(), firebaseWebAuthAdapter);
    assert.equal(getAuthAdapter().id, 'firebase-web');
    assert.equal(getAuthAdapter().isNativeAdapter, false);

    const nativeStub: AuthAdapter = {
      ...firebaseWebAuthAdapter,
      id: 'capacitor-native-auth',
      isNativeAdapter: true,
      supportsPopupSignIn: false,
    };

    registerPlatformAdapters({ runtime: 'capacitor-ios', auth: nativeStub });
    assert.equal(getAuthAdapter(), nativeStub);
    assert.equal(getAuthAdapter().id, 'capacitor-native-auth');
    assert.equal(getAuthAdapter().isNativeAdapter, true);
  } finally {
    resetPlatformAdaptersForTests();
  }
});

test('firebaseWebAuthAdapter reflects runtime popup capability and blocks Google popup in native WebView', async () => {
  resetPlatformAdaptersForTests();
  try {
    assert.equal(firebaseWebAuthAdapter.supportsPopupSignIn, true);
    assert.equal(firebaseWebAuthAdapter.getCurrentUser(), null);
    assert.equal(await firebaseWebAuthAdapter.getIdToken(), null);

    registerPlatformAdapters({ runtime: 'capacitor-android' });
    assert.equal(firebaseWebAuthAdapter.supportsPopupSignIn, false);
    await assert.rejects(
      () => firebaseWebAuthAdapter.signInWithGoogle(),
      /Web popup sign-in is disabled in native WebView runtimes/i
    );
  } finally {
    resetPlatformAdaptersForTests();
  }
});

test('auth adapter subscribes to auth state changes, maps AuthSessionUser, and unsubscribes cleanly', () => {
  let rawUser: FirebaseAuthUserLike | null = null;
  const listenerHolder: {
    current: ((user: FirebaseAuthUserLike | null) => void) | null;
  } = { current: null };
  let unsubscribed = false;

  const adapter = createFirebaseWebAuthAdapter({
    getRawCurrentUser: () => rawUser,
    subscribeAuthState: (listener) => {
      listenerHolder.current = listener;
      return () => {
        unsubscribed = true;
        listenerHolder.current = null;
      };
    },
    signInWithGoogle: async () => makeMockFirebaseUser(),
    signInWithEmail: async () => makeMockFirebaseUser(),
    registerWithEmail: async () => makeMockFirebaseUser(),
    sendPasswordReset: async () => undefined,
    logoutUser: async () => undefined,
    mapAuthError: (err) => (err instanceof Error ? err.message : 'Auth error'),
    getSupportsPopupAuth: () => true,
  });

  const observed: Array<ReturnType<AuthAdapter['getCurrentUser']>> = [];
  const unsubscribe = adapter.onAuthStateChanged((user) => {
    observed.push(user);
  });

  assert.ok(listenerHolder.current);
  const mockUser = makeMockFirebaseUser();
  rawUser = mockUser;
  listenerHolder.current(mockUser);
  listenerHolder.current(null);

  assert.equal(observed.length, 2);
  assert.deepEqual(observed[0], {
    uid: 'uid-123',
    email: 'creator@frameflow.app',
    displayName: 'Alex Morgan',
    emailVerified: true,
  });
  assert.equal(observed[1], null);
  assert.deepEqual(adapter.getCurrentUser(), observed[0]);

  unsubscribe();
  assert.equal(unsubscribed, true);
  assert.equal(listenerHolder.current, null);
});

test('auth adapter delegates sign-in, sign-up, password reset, sign-out, and ID token retrieval', async () => {
  const calls: string[] = [];
  let currentUser: FirebaseAuthUserLike | null = null;

  const adapter = createFirebaseWebAuthAdapter({
    getRawCurrentUser: () => currentUser,
    subscribeAuthState: () => () => undefined,
    signInWithGoogle: async () => {
      calls.push('google');
      currentUser = makeMockFirebaseUser({ uid: 'google-1' });
      return currentUser;
    },
    signInWithEmail: async (email, password) => {
      calls.push(`email:${email}:${password.length}`);
      currentUser = makeMockFirebaseUser({ uid: 'email-1', email });
      return currentUser;
    },
    registerWithEmail: async (email, password, displayName) => {
      calls.push(`register:${email}:${password.length}:${displayName ?? ''}`);
      currentUser = makeMockFirebaseUser({
        uid: 'reg-1',
        email,
        displayName: displayName ?? null,
        emailVerified: false,
      });
      return currentUser;
    },
    sendPasswordReset: async (email) => {
      calls.push(`reset:${email}`);
    },
    logoutUser: async () => {
      calls.push('logout');
      currentUser = null;
    },
    mapAuthError: (err) => (err instanceof Error ? err.message : 'Auth error'),
    getSupportsPopupAuth: () => true,
  });

  assert.equal(await adapter.getIdToken(), null);

  const googleUser = await adapter.signInWithGoogle();
  assert.equal(googleUser.uid, 'google-1');
  assert.equal(await adapter.getIdToken(), 'token-cached');
  assert.equal(await adapter.getIdToken(true), 'token-refreshed');

  const emailUser = await adapter.signInWithEmail('studio@frameflow.app', 'secret123');
  assert.equal(emailUser.uid, 'email-1');

  const registeredUser = await adapter.registerWithEmail(
    'new@frameflow.app',
    'secret123',
    'New Creator'
  );
  assert.equal(registeredUser.uid, 'reg-1');
  assert.equal(registeredUser.emailVerified, false);

  await adapter.sendPasswordReset('new@frameflow.app');
  await adapter.signOut();
  assert.equal(adapter.getCurrentUser(), null);
  assert.equal(await adapter.getIdToken(), null);

  assert.deepEqual(calls, [
    'google',
    'email:studio@frameflow.app:9',
    'register:new@frameflow.app:9:New Creator',
    'reset:new@frameflow.app',
    'logout',
  ]);
});

test('auth adapter blocks unsupported popup sign-in, propagates failures, and maps Firebase error codes', async () => {
  let popupInvoked = false;
  const adapter = createFirebaseWebAuthAdapter({
    getRawCurrentUser: () => null,
    subscribeAuthState: () => () => undefined,
    signInWithGoogle: async () => {
      popupInvoked = true;
      return makeMockFirebaseUser();
    },
    signInWithEmail: async () => {
      throw Object.assign(new Error('Invalid credential'), { code: 'auth/invalid-credential' });
    },
    registerWithEmail: async () => makeMockFirebaseUser(),
    sendPasswordReset: async () => undefined,
    logoutUser: async () => {
      throw new Error('Sign out failed');
    },
    mapAuthError: firebaseWebAuthAdapter.mapAuthError,
    getSupportsPopupAuth: () => false,
  });

  assert.equal(adapter.supportsPopupSignIn, false);
  await assert.rejects(() => adapter.signInWithGoogle(), /Web popup sign-in is disabled/i);
  assert.equal(popupInvoked, false);

  await assert.rejects(
    () => adapter.signInWithEmail('bad@frameflow.app', 'wrongpw'),
    (err: unknown) => {
      assert.equal(adapter.mapAuthError(err), 'Invalid email or password.');
      return true;
    }
  );

  await assert.rejects(() => adapter.signOut(), /Sign out failed/);
  assert.match(
    adapter.mapAuthError({ code: 'auth/operation-not-allowed' }),
    /Email\/password sign-in is not yet enabled/i
  );
});

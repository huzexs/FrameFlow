import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Loader2 } from 'lucide-react';
import { BRAND_CONFIG } from '../config/brand';
import { useApp } from '../context/AppContext';
import { getAuthAdapter } from '../platform';

type AuthMode = 'signin' | 'signup' | 'reset';

export function AuthPage() {
  const { firebaseUser, navigate, refreshAccount, isOnline } = useApp();
  const [mode, setMode] = useState<AuthMode>('signin');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const authAdapter = getAuthAdapter();
  const canUseGoogleSignIn =
    authAdapter.isNativeAdapter || authAdapter.supportsPopupSignIn;

  useEffect(() => {
    if (firebaseUser) {
      navigate('/dashboard');
    }
  }, [firebaseUser, navigate]);

  const handleGoogleSignIn = async () => {
    if (!isOnline) {
      setError('Sign-in requires an internet connection. You can still process and export images offline in Workspace.');
      return;
    }
    if (!canUseGoogleSignIn) {
      setError('Google popup sign-in is unavailable in this app environment. Sign in with email and password below.');
      return;
    }
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      await authAdapter.signInWithGoogle();
      await refreshAccount();
      navigate('/dashboard');
    } catch (err) {
      setError(authAdapter.mapAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOnline) {
      setError('Account authentication requires an internet connection. Reconnect to sign in.');
      return;
    }
    setLoading(true);
    setError(null);
    setNotice(null);

    try {
      if (mode === 'reset') {
        await authAdapter.sendPasswordReset(email.trim());
        setNotice('If an account exists for that email, a password reset link has been sent.');
      } else if (mode === 'signup') {
        await authAdapter.registerWithEmail(email.trim(), password, displayName);
        await refreshAccount();
        navigate('/workspace');
      } else {
        await authAdapter.signInWithEmail(email.trim(), password);
        await refreshAccount();
        navigate('/dashboard');
      }
    } catch (err) {
      setError(authAdapter.mapAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-[460px] px-6 py-16">
      <div className="rounded-2xl border border-hairline bg-surface p-8 space-y-6">
        <div className="space-y-1.5">
          <h1 className="font-display text-2xl font-bold text-ink">
            {mode === 'signin'
              ? `Sign in to ${BRAND_CONFIG.name}`
              : mode === 'signup'
                ? `Create your ${BRAND_CONFIG.name} account`
                : 'Reset your password'}
          </h1>
          <p className="text-sm text-ink-secondary">
            Save batch history, track monthly quotas, and manage Pro billing.
          </p>
        </div>

        {!isOnline && (
          <div
            role="status"
            className="rounded-xl border border-warning/40 bg-warning/10 p-3.5 text-xs text-ink space-y-2.5"
          >
            <p>
              You are currently offline. Authentication requires an internet connection, while local image processing works offline in the Workspace.
            </p>
            <button
              type="button"
              onClick={() => navigate('/workspace')}
              className="min-h-11 sm:min-h-0 px-3.5 py-2 rounded-lg bg-accent text-accent-fg font-semibold hover:bg-accent-hover cursor-pointer"
            >
              Open Offline Workspace
            </button>
          </div>
        )}

        {/* Mode Switcher */}
        <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-canvas border border-hairline">
          {(
            [
              { id: 'signin', label: 'Sign In' },
              { id: 'signup', label: 'Create' },
              { id: 'reset', label: 'Reset' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setMode(tab.id);
                setError(null);
                setNotice(null);
              }}
              className={`min-h-11 sm:min-h-0 py-2.5 sm:py-2 px-3 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                mode === tab.id ? 'bg-elevated text-ink' : 'text-ink-secondary hover:text-ink'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-lg border border-danger/40 bg-danger/10 p-3 text-xs text-ink flex items-start gap-2"
          >
            <AlertCircle className="w-4 h-4 text-danger shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {notice && (
          <div
            role="status"
            className="rounded-lg border border-success/40 bg-success/10 p-3 text-xs text-ink flex items-start gap-2"
          >
            <CheckCircle2 className="w-4 h-4 text-success shrink-0 mt-0.5" />
            <span>{notice}</span>
          </div>
        )}

        {/* Primary Google Sign-In */}
        {canUseGoogleSignIn ? (
          <>
            <button
              type="button"
              disabled={loading || !isOnline}
              onClick={() => void handleGoogleSignIn()}
              className="w-full min-h-11 py-3 px-4 rounded-lg border border-hairline bg-elevated text-sm font-semibold text-ink hover:border-accent flex items-center justify-center gap-2.5 disabled:opacity-50 cursor-pointer"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
              <span>Continue with Google</span>
            </button>

            <div className="relative flex items-center justify-center">
              <span className="border-t border-hairline w-full" />
              <span className="px-3 bg-surface text-xs text-ink-muted shrink-0">or use email</span>
              <span className="border-t border-hairline w-full" />
            </div>
          </>
        ) : (
          <div
            role="status"
            className="rounded-lg border border-hairline bg-canvas p-3 text-xs text-ink-secondary"
          >
            Google popup sign-in is unavailable in this environment. Continue with email and password below.
          </div>
        )}

        <form onSubmit={(e) => void handleFormSubmit(e)} className="space-y-4">
          {mode === 'signup' && (
            <div className="space-y-1.5">
              <label htmlFor="auth-name" className="block text-xs font-medium text-ink-secondary">
                Name
              </label>
              <input
                id="auth-name"
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Alex Morgan"
                className="w-full min-h-11 md:min-h-0 px-3.5 py-2.5 rounded-lg border border-hairline bg-canvas text-base md:text-sm text-ink focus-visible:outline-2 focus-visible:outline-accent"
              />
            </div>
          )}

          <div className="space-y-1.5">
            <label htmlFor="auth-email" className="block text-xs font-medium text-ink-secondary">
              Email Address
            </label>
            <input
              id="auth-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@studio.com"
              className="w-full min-h-11 md:min-h-0 px-3.5 py-2.5 rounded-lg border border-hairline bg-canvas text-base md:text-sm text-ink focus-visible:outline-2 focus-visible:outline-accent"
            />
          </div>

          {mode !== 'reset' && (
            <div className="space-y-1.5">
              <label htmlFor="auth-password" className="block text-xs font-medium text-ink-secondary">
                Password
              </label>
              <input
                id="auth-password"
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 6 characters"
                className="w-full min-h-11 md:min-h-0 px-3.5 py-2.5 rounded-lg border border-hairline bg-canvas text-base md:text-sm text-ink focus-visible:outline-2 focus-visible:outline-accent"
              />
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full min-h-11 py-3 px-4 rounded-lg bg-accent text-accent-fg text-sm font-semibold hover:bg-accent-hover disabled:opacity-50 cursor-pointer"
          >
            {mode === 'signin'
              ? 'Sign In'
              : mode === 'signup'
                ? 'Create Account'
                : 'Send Reset Email'}
          </button>
        </form>
      </div>
    </div>
  );
}

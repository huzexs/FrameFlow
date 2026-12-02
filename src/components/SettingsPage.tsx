import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, Loader2 } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { apiFetch } from '../platform';

export function SettingsPage() {
  const { firebaseUser, account, getIdToken, refreshAccount, signOut, navigate, isOnline } = useApp();
  const [displayName, setDisplayName] = useState('');
  const [locale, setLocale] = useState('en-US');
  const [defaultFormat, setDefaultFormat] = useState<'webp' | 'jpeg' | 'png'>('webp');
  const [defaultQuality, setDefaultQuality] = useState(85);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (account?.user) {
      setDisplayName(account.user.displayName ?? '');
      setLocale(account.user.locale || 'en-US');
      setDefaultFormat(account.user.defaultFormat || 'webp');
      setDefaultQuality(account.user.defaultQuality || 85);
    }
  }, [account]);

  if (!firebaseUser) {
    return (
      <div className="rounded-xl border border-hairline bg-surface p-10 text-center space-y-4 max-w-lg mx-auto my-12">
        <h2 className="font-display text-xl font-bold text-ink">
          {isOnline ? 'Sign in to manage settings' : 'Account settings unavailable offline'}
        </h2>
        <p className="text-sm text-ink-secondary">
          {isOnline
            ? 'Configure account defaults, export records, or manage data preferences.'
            : 'Saving account preferences or exporting/deleting account data requires an internet connection. Local Workspace settings work offline.'}
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3">
          {isOnline && (
            <button
              type="button"
              onClick={() => navigate('/auth')}
              className="min-h-11 md:min-h-0 px-5 py-2.5 rounded-lg bg-accent text-accent-fg text-sm font-semibold cursor-pointer"
            >
              Sign In
            </button>
          )}
          <button
            type="button"
            onClick={() => navigate('/workspace')}
            className="min-h-11 md:min-h-0 px-5 py-2.5 rounded-lg border border-hairline bg-elevated text-sm font-medium text-ink cursor-pointer"
          >
            Open Offline Workspace
          </button>
        </div>
      </div>
    );
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMessage(null);
    setError(null);
    try {
      const token = await getIdToken();
      const res = await apiFetch('/api/me/preferences', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          displayName: displayName.trim() || null,
          locale,
          defaultFormat,
          defaultQuality,
          onboardingCompleted: true,
        }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || 'Unable to save settings.');
      }
      await refreshAccount();
      setMessage('Account preferences saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setSaving(false);
    }
  };

  const handleExportAccountData = async () => {
    setError(null);
    try {
      const token = await getIdToken();
      const res = await apiFetch('/api/account/export', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error('Unable to export account data.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'frameflow-account-export.json';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Export failed.');
    }
  };

  const handleDeleteAccount = async () => {
    setSaving(true);
    setError(null);
    try {
      const token = await getIdToken();
      const res = await apiFetch('/api/account', {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || 'Account deletion failed.');
      }
      await signOut();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete account.');
      setSaving(false);
    }
  };

  return (
    <div className="space-y-8 max-w-2xl">
      <div>
        <h2 className="font-display text-2xl font-bold text-ink">Account Settings</h2>
        <p className="text-sm text-ink-secondary mt-1">
          Configure defaults, export your account records, or permanently delete stored data.
        </p>
      </div>

      {message && (
        <div role="status" className="rounded-xl border border-success/40 bg-success/10 p-4 text-xs text-ink flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-success shrink-0" />
          <span>{message}</span>
        </div>
      )}

      {error && (
        <div role="alert" className="rounded-xl border border-danger/40 bg-danger/10 p-4 text-xs text-ink">
          {error}
        </div>
      )}

      <form onSubmit={(e) => void handleSave(e)} className="rounded-xl border border-hairline bg-surface p-6 space-y-5">
        <div className="space-y-1.5">
          <label htmlFor="settings-email" className="block text-xs font-medium text-ink-secondary">
            Account Email
          </label>
          <input
            id="settings-email"
            type="email"
            disabled
            value={firebaseUser.email || ''}
            className="w-full min-h-11 md:min-h-0 px-3.5 py-2.5 md:py-2 rounded-lg border border-hairline bg-elevated text-base md:text-sm text-ink-muted"
          />
        </div>

        <div className="space-y-1.5">
          <label htmlFor="settings-name" className="block text-xs font-medium text-ink-secondary">
            Display Name
          </label>
          <input
            id="settings-name"
            type="text"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            className="w-full min-h-11 md:min-h-0 px-3.5 py-2.5 md:py-2 rounded-lg border border-hairline bg-canvas text-base md:text-sm text-ink"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="space-y-1.5">
            <label htmlFor="settings-locale" className="block text-xs font-medium text-ink-secondary">
              Locale Format
            </label>
            <select
              id="settings-locale"
              value={locale}
              onChange={(e) => setLocale(e.target.value)}
              className="w-full min-h-11 md:min-h-0 px-3 py-2.5 md:py-2 rounded-lg border border-hairline bg-canvas text-base md:text-sm text-ink"
            >
              <option value="en-US">English (US)</option>
              <option value="en-GB">English (UK)</option>
              <option value="de-DE">Deutsch (DE)</option>
              <option value="fr-FR">Français (FR)</option>
              <option value="ja-JP">日本語 (JP)</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="settings-format" className="block text-xs font-medium text-ink-secondary">
              Default Format
            </label>
            <select
              id="settings-format"
              value={defaultFormat}
              onChange={(e) => setDefaultFormat(e.target.value as 'webp' | 'jpeg' | 'png')}
              className="w-full min-h-11 md:min-h-0 px-3 py-2.5 md:py-2 rounded-lg border border-hairline bg-canvas text-base md:text-sm text-ink"
            >
              <option value="webp">WebP</option>
              <option value="jpeg">JPEG</option>
              <option value="png">PNG</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="settings-quality" className="block text-xs font-medium text-ink-secondary">
              Default Quality (%)
            </label>
            <input
              id="settings-quality"
              type="number"
              min={30}
              max={100}
              value={defaultQuality}
              onChange={(e) => setDefaultQuality(Number(e.target.value))}
              className="w-full min-h-11 md:min-h-0 px-3 py-2.5 md:py-2 rounded-lg border border-hairline bg-canvas text-base md:text-sm font-mono-tabular text-ink"
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={saving}
          className="w-full sm:w-auto min-h-11 md:min-h-0 px-5 py-2.5 rounded-lg bg-accent text-accent-fg text-sm font-semibold hover:bg-accent-hover disabled:opacity-50 inline-flex items-center justify-center gap-2 cursor-pointer"
        >
          {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
          <span>Save Preferences</span>
        </button>
      </form>

      {/* Data Rights & Privacy Controls */}
      <section className="rounded-xl border border-hairline bg-surface p-6 space-y-4">
        <h3 className="font-display text-base font-semibold text-ink">Data Access & Account Deletion</h3>
        <p className="text-xs text-ink-secondary leading-relaxed">
          Download a complete JSON export of your profile, batch metadata, and usage logs, or permanently erase your account and associated cloud exports.
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => void handleExportAccountData()}
            className="inline-flex items-center justify-center gap-2 min-h-11 md:min-h-0 px-4 py-2.5 md:py-2 rounded-lg border border-hairline bg-elevated text-xs font-semibold text-ink hover:border-accent cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export Account Data (JSON)</span>
          </button>

          {!confirmDelete ? (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="min-h-11 md:min-h-0 px-4 py-2.5 md:py-2 rounded-lg border border-danger/40 text-xs font-semibold text-danger hover:bg-danger/10 cursor-pointer"
            >
              Delete Account
            </button>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-danger" />
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleDeleteAccount()}
                className="min-h-11 md:min-h-0 px-4 py-2.5 md:py-2 rounded-lg bg-danger text-white text-xs font-semibold cursor-pointer"
              >
                Confirm Permanent Deletion
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="min-h-11 md:min-h-0 px-3 py-2 text-xs text-ink-secondary hover:text-ink cursor-pointer"
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

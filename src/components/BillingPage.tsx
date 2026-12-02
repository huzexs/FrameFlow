import React, { useEffect, useState } from 'react';
import { AlertCircle, Check, CheckCircle2, ExternalLink, Loader2 } from 'lucide-react';
import { PRICING_CONFIG, formatMinorCurrency } from '../config/plans';
import { useApp } from '../context/AppContext';
import { apiFetch } from '../platform';

export function BillingPage() {
  const { firebaseUser, account, capabilities, getIdToken, refreshAccount, navigate, isOnline } = useApp();
  const [provider, setProvider] = useState<'stripe' | 'paystack'>(capabilities.primaryBillingProvider);
  const [providerTouched, setProviderTouched] = useState(false);
  const [loading, setLoading] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{ type: 'info' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (!providerTouched) {
      setProvider(capabilities.primaryBillingProvider);
    }
  }, [capabilities.primaryBillingProvider, providerTouched]);

  // Handle verified checkout return query params
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const sessionId = params.get('session_id') || params.get('reference') || params.get('trxref');
    const returnProvider = params.get('provider') === 'paystack' ? 'paystack' : 'stripe';
    if (!sessionId || !firebaseUser) return;

    let active = true;
    (async () => {
      setLoading(true);
      try {
        const token = await getIdToken();
        const res = await apiFetch('/api/billing/verify', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ provider: returnProvider, reference: sessionId }),
        });
        const data = (await res.json()) as { verified?: boolean; message?: string };
        if (!active) return;
        if (data.verified) {
          await refreshAccount();
          setStatusMessage({
            type: 'info',
            text: 'Payment verified with billing provider. Pro access is now active.',
          });
        } else {
          setStatusMessage({
            type: 'error',
            text: data.message || 'Payment could not be verified yet.',
          });
        }
      } catch {
        if (active) {
          setStatusMessage({ type: 'error', text: 'Failed to verify payment session.' });
        }
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [firebaseUser, getIdToken, refreshAccount]);

  const startCheckout = async () => {
    if (!firebaseUser) {
      navigate('/auth');
      return;
    }
    setLoading(true);
    setStatusMessage(null);
    try {
      const token = await getIdToken();
      const res = await apiFetch('/api/billing/checkout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ provider }),
      });
      const data = (await res.json()) as {
        configured?: boolean;
        checkoutUrl?: string;
        message?: string;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Unable to initialize checkout.');
      }
      if (!data.configured || !data.checkoutUrl) {
        setStatusMessage({
          type: 'info',
          text:
            data.message ||
            'Payment provider credentials are not configured on this server yet. Configure sandbox keys in environment secrets to enable live checkout.',
        });
        return;
      }
      window.location.assign(data.checkoutUrl);
    } catch (err) {
      setStatusMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to start checkout.',
      });
    } finally {
      setLoading(false);
    }
  };

  const openPortal = async () => {
    setLoading(true);
    setStatusMessage(null);
    try {
      const token = await getIdToken();
      const res = await apiFetch('/api/billing/portal', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = (await res.json()) as { configured?: boolean; url?: string; message?: string };
      if (!data.configured || !data.url) {
        setStatusMessage({
          type: 'info',
          text: data.message || 'Billing portal unavailable for current subscription.',
        });
        return;
      }
      window.location.assign(data.url);
    } catch {
      setStatusMessage({ type: 'error', text: 'Unable to open billing management portal.' });
    } finally {
      setLoading(false);
    }
  };

  const cancelSubscription = async () => {
    setLoading(true);
    setStatusMessage(null);
    try {
      const token = await getIdToken();
      const res = await apiFetch('/api/billing/cancel', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = (await res.json()) as {
        configured?: boolean;
        canceled?: boolean;
        message?: string;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Unable to cancel subscription.');
      }
      if (data.canceled) {
        await refreshAccount();
      }
      setStatusMessage({
        type: data.canceled ? 'info' : 'error',
        text: data.message || 'Subscription update completed.',
      });
    } catch (err) {
      setStatusMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to cancel subscription.',
      });
    } finally {
      setLoading(false);
    }
  };

  const currentTier = account?.user.planTier ?? 'free';
  const locale = account?.user.locale ?? 'en-US';
  const currency = account?.user.currency ?? PRICING_CONFIG.currency;
  const providerReady = provider === 'stripe' ? capabilities.stripeEnabled : capabilities.paystackEnabled;

  return (
    <div className="space-y-8 max-w-4xl">
      <div className="space-y-2">
        <h2 className="font-display text-2xl font-bold text-ink">Subscription & Billing</h2>
        <p className="text-sm text-ink-secondary">
          Entitlements are verified exclusively through server-side provider webhooks and checkout session retrieval.
        </p>
      </div>

      {!isOnline && (
        <div role="status" className="rounded-xl border border-warning/40 bg-warning/10 p-4 text-xs text-ink">
          You are offline. Subscription checkout, portal access, and billing verification require an internet connection.
        </div>
      )}

      {statusMessage && (
        <div
          role="status"
          className={`rounded-xl border p-4 flex items-start gap-3 text-sm ${
            statusMessage.type === 'error'
              ? 'border-danger/40 bg-danger/10 text-ink'
              : 'border-hairline bg-surface text-ink'
          }`}
        >
          {statusMessage.type === 'error' ? (
            <AlertCircle className="w-4 h-4 text-danger shrink-0 mt-0.5" />
          ) : (
            <CheckCircle2 className="w-4 h-4 text-accent shrink-0 mt-0.5" />
          )}
          <span>{statusMessage.text}</span>
        </div>
      )}

      {/* Current Subscription Summary */}
      {firebaseUser && account && (
        <section className="rounded-xl border border-hairline bg-surface p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <p className="text-xs text-ink-muted">Active Entitlement</p>
            <p className="font-display text-xl font-bold text-ink">
              {account.plan.name} Plan
            </p>
            <p className="text-xs text-ink-secondary font-mono-tabular">
              {account.user.premiumUntil
                ? `Valid through ${new Date(account.user.premiumUntil).toLocaleDateString(locale)}`
                : 'Free tier · No active paid renewal'}
            </p>
          </div>

          {account.subscription && (
            <div className="flex flex-wrap items-center gap-2">
              {account.subscription.provider === 'stripe' && (
                <button
                  type="button"
                  disabled={loading || !isOnline}
                  onClick={() => void openPortal()}
                  className="inline-flex items-center justify-center gap-2 min-h-11 sm:min-h-0 px-4 py-2.5 sm:py-2 rounded-lg border border-hairline bg-elevated text-xs font-semibold text-ink hover:border-accent disabled:opacity-50 cursor-pointer"
                >
                  <span>Billing Portal</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </button>
              )}
              {!account.subscription.cancelAtPeriodEnd && account.subscription.status !== 'canceled' && (
                <button
                  type="button"
                  disabled={loading || !isOnline}
                  onClick={() => void cancelSubscription()}
                  className="min-h-11 sm:min-h-0 px-4 py-2.5 sm:py-2 rounded-lg border border-danger/40 text-xs font-semibold text-danger hover:bg-danger/10 disabled:opacity-50 cursor-pointer"
                >
                  Cancel at Period End
                </button>
              )}
            </div>
          )}
        </section>
      )}

      {/* Provider Selector */}
      <section className="rounded-xl border border-hairline bg-surface p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h3 className="font-display text-base font-semibold text-ink">
              Payment Provider (Sandbox / Test Ready)
            </h3>
            <p className="text-xs text-ink-secondary mt-0.5">
              Select the payment processor configured for your merchant jurisdiction.
            </p>
          </div>
          <div className="flex items-center gap-1 p-1 rounded-lg bg-canvas border border-hairline">
            {(['stripe', 'paystack'] as const).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => {
                  setProviderTouched(true);
                  setProvider(p);
                }}
                className={`flex-1 sm:flex-none min-h-11 sm:min-h-0 px-4 py-2.5 sm:px-3.5 sm:py-1.5 rounded-md text-xs font-semibold capitalize cursor-pointer ${
                  provider === p ? 'bg-accent text-accent-fg' : 'text-ink-secondary hover:text-ink'
                }`}
              >
                {p}
              </button>
            ))}
          </div>
        </div>

        <p className="text-xs text-ink-muted">
          {providerReady
            ? `${provider === 'stripe' ? 'Stripe' : 'Paystack'} credentials detected on server.`
            : `${provider === 'stripe' ? 'Stripe' : 'Paystack'} credentials are not yet configured in server environment secrets. Checkout remains safely disabled until configured.`}
        </p>
      </section>

      {/* Plan Comparison */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {(['free', 'pro'] as const).map((tierKey) => {
          const plan = PRICING_CONFIG.plans[tierKey];
          const isCurrent = currentTier === tierKey;
          const isPro = tierKey === 'pro';

          return (
            <div
              key={plan.id}
              className={`rounded-2xl border p-6 flex flex-col justify-between gap-6 ${
                isPro ? 'border-accent bg-surface' : 'border-hairline bg-surface'
              }`}
            >
              <div className="space-y-4">
                <div className="flex items-baseline justify-between gap-4">
                  <h3 className="font-display text-xl font-bold text-ink">{plan.name}</h3>
                  <p className="font-mono-tabular text-xl font-bold text-ink">
                    {plan.priceMonthlyMinor === 0
                      ? formatMinorCurrency(0, currency, locale)
                      : `${formatMinorCurrency(plan.priceMonthlyMinor, currency, locale)}/mo`}
                  </p>
                </div>
                <p className="text-xs text-ink-secondary">{plan.audience}</p>
                <ul className="space-y-2 pt-3 border-t border-hairline">
                  {plan.features.map((feat) => (
                    <li key={feat} className="flex items-start gap-2 text-sm text-ink">
                      <Check className="w-4 h-4 text-accent shrink-0 mt-0.5" />
                      <span>{feat}</span>
                    </li>
                  ))}
                </ul>
              </div>

              {isPro ? (
                <button
                  type="button"
                  disabled={loading || isCurrent || !isOnline}
                  onClick={() => void startCheckout()}
                  className="w-full min-h-11 py-3 px-4 rounded-lg bg-accent text-accent-fg text-sm font-semibold hover:bg-accent-hover disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
                >
                  {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                  <span>
                    {isCurrent
                      ? 'Current Plan'
                      : `Subscribe to Pro via ${provider === 'stripe' ? 'Stripe' : 'Paystack'}`}
                  </span>
                </button>
              ) : (
                <div className="py-2.5 text-center text-xs font-medium text-ink-muted border border-hairline rounded-lg">
                  {isCurrent ? 'Current Plan' : 'Included by default'}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

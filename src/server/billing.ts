import Stripe from 'stripe';
import { getCapabilityFlags, getServerEnv } from '../lib/env.ts';
import { PRICING_CONFIG } from '../config/plans.ts';
import {
  claimWebhookEventIdempotency,
  getSubscriptionByCustomerRef,
  getSubscriptionByRef,
  getUserActiveSubscription,
  upsertSubscriptionAndEntitlement,
} from '../db/subscriptions.ts';
import { computeProEntitlementExpiry, verifyPaystackSignature } from '../lib/billingDomain.ts';
import { recordAuditLog } from '../db/users.ts';

function getStripeClient(): Stripe | null {
  const env = getServerEnv();
  if (!env.STRIPE_SECRET_KEY) return null;
  return new Stripe(env.STRIPE_SECRET_KEY);
}

export interface CheckoutSessionResult {
  configured: boolean;
  provider: 'stripe' | 'paystack';
  checkoutUrl?: string;
  message?: string;
}

export async function createProCheckoutSession(params: {
  userId: number;
  userUid: string;
  email: string;
  provider: 'stripe' | 'paystack';
  appBaseUrl: string;
}): Promise<CheckoutSessionResult> {
  const env = getServerEnv();
  const flags = getCapabilityFlags();

  if (params.provider === 'stripe') {
    const stripe = getStripeClient();
    if (!stripe || !flags.stripeEnabled || !env.STRIPE_PRO_PRICE_ID) {
      return {
        configured: false,
        provider: 'stripe',
        message:
          'Stripe test credentials (STRIPE_SECRET_KEY and STRIPE_PRO_PRICE_ID) are not configured on the server.',
      };
    }

    const session = await stripe.checkout.sessions.create({
      mode: 'subscription',
      customer_email: params.email,
      line_items: [{ price: env.STRIPE_PRO_PRICE_ID, quantity: 1 }],
      success_url: `${params.appBaseUrl}/billing?provider=stripe&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${params.appBaseUrl}/billing?canceled=1`,
      client_reference_id: String(params.userId),
      metadata: {
        userId: String(params.userId),
        userUid: params.userUid,
      },
      subscription_data: {
        metadata: {
          userId: String(params.userId),
          userUid: params.userUid,
        },
      },
    });

    if (!session.url) {
      throw new Error('Stripe did not return a checkout URL.');
    }

    return {
      configured: true,
      provider: 'stripe',
      checkoutUrl: session.url,
    };
  }

  // Paystack
  if (!flags.paystackEnabled || !env.PAYSTACK_SECRET_KEY || !env.PAYSTACK_PRO_PLAN_CODE) {
    return {
      configured: false,
      provider: 'paystack',
      message:
        'Paystack sandbox credentials (PAYSTACK_SECRET_KEY and PAYSTACK_PRO_PLAN_CODE) are not configured on the server.',
    };
  }

  const response = await fetch('https://api.paystack.co/transaction/initialize', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.PAYSTACK_SECRET_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      email: params.email,
      amount: PRICING_CONFIG.proMonthlyMinor,
      plan: env.PAYSTACK_PRO_PLAN_CODE,
      callback_url: `${params.appBaseUrl}/billing?provider=paystack`,
      metadata: {
        userId: params.userId,
        userUid: params.userUid,
      },
    }),
  });

  const payload = (await response.json()) as {
    status?: boolean;
    message?: string;
    data?: { authorization_url?: string };
  };

  if (!response.ok || !payload.status || !payload.data?.authorization_url) {
    throw new Error(payload.message || 'Unable to initialize Paystack checkout.');
  }

  return {
    configured: true,
    provider: 'paystack',
    checkoutUrl: payload.data.authorization_url,
  };
}

export async function createBillingPortalUrl(params: {
  userId: number;
  appBaseUrl: string;
}): Promise<{ configured: boolean; url?: string; message?: string }> {
  const stripe = getStripeClient();
  const sub = await getUserActiveSubscription(params.userId);
  if (!sub || sub.provider !== 'stripe' || !stripe) {
    return {
      configured: false,
      message: 'No active Stripe customer billing portal is available for this account.',
    };
  }

  const portal = await stripe.billingPortal.sessions.create({
    customer: sub.customerRef,
    return_url: `${params.appBaseUrl}/billing`,
  });

  return { configured: true, url: portal.url };
}

export async function verifyStripeCheckoutReturn(params: {
  userId: number;
  sessionId: string;
}) {
  const stripe = getStripeClient();
  if (!stripe) {
    return { verified: false, message: 'Stripe is not configured on the server.' };
  }

  const session = await stripe.checkout.sessions.retrieve(params.sessionId, {
    expand: ['subscription'],
  });

  if (session.metadata?.userId && Number(session.metadata.userId) !== params.userId) {
    return { verified: false, message: 'Checkout session does not belong to the signed-in account.' };
  }

  if (session.payment_status !== 'paid' && session.status !== 'complete') {
    return { verified: false, message: 'Payment has not been confirmed by Stripe yet.' };
  }

  const subscription =
    typeof session.subscription === 'object' && session.subscription !== null
      ? (session.subscription as Stripe.Subscription)
      : null;

  const periodEndUnix =
    subscription && 'current_period_end' in subscription
      ? Number((subscription as unknown as { current_period_end: number }).current_period_end)
      : null;
  const periodStartUnix =
    subscription && 'current_period_start' in subscription
      ? Number((subscription as unknown as { current_period_start: number }).current_period_start)
      : null;

  const periodEnd = computeProEntitlementExpiry({
    periodEnd: periodEndUnix ? new Date(periodEndUnix * 1000) : null,
  });

  await upsertSubscriptionAndEntitlement({
    userId: params.userId,
    provider: 'stripe',
    customerRef: String(session.customer ?? `cus_${params.userId}`),
    subscriptionRef: subscription?.id ?? String(session.subscription ?? session.id),
    status: 'active',
    currency: (session.currency ?? 'usd').toUpperCase(),
    amountMinor: session.amount_total ?? PRICING_CONFIG.proMonthlyMinor,
    currentPeriodStart: periodStartUnix ? new Date(periodStartUnix * 1000) : new Date(),
    currentPeriodEnd: periodEnd,
    cancelAtPeriodEnd: Boolean(subscription?.cancel_at_period_end),
    planTier: 'pro',
    premiumUntil: periodEnd,
  });

  await recordAuditLog(params.userId, 'billing.checkout_verified', {
    provider: 'stripe',
    sessionId: params.sessionId,
  });

  return { verified: true, premiumUntil: periodEnd.toISOString() };
}

export async function verifyPaystackCheckoutReturn(params: {
  userId: number;
  reference: string;
}) {
  const env = getServerEnv();
  if (!env.PAYSTACK_SECRET_KEY) {
    return { verified: false, message: 'Paystack is not configured on the server.' };
  }

  const response = await fetch(
    `https://api.paystack.co/transaction/verify/${encodeURIComponent(params.reference)}`,
    {
      headers: {
        Authorization: `Bearer ${env.PAYSTACK_SECRET_KEY}`,
      },
    }
  );

  const payload = (await response.json()) as {
    status?: boolean;
    data?: {
      status?: string;
      amount?: number;
      currency?: string;
      customer?: { customer_code?: string };
      metadata?: { userId?: number | string };
    };
  };

  if (!response.ok || !payload.status || payload.data?.status !== 'success') {
    return { verified: false, message: 'Paystack transaction has not been confirmed.' };
  }

  if (payload.data.metadata?.userId && Number(payload.data.metadata.userId) !== params.userId) {
    return { verified: false, message: 'Transaction does not belong to the signed-in account.' };
  }

  const periodEnd = computeProEntitlementExpiry({});
  await upsertSubscriptionAndEntitlement({
    userId: params.userId,
    provider: 'paystack',
    customerRef: payload.data.customer?.customer_code ?? `paystack_${params.userId}`,
    subscriptionRef: params.reference,
    status: 'active',
    currency: (payload.data.currency ?? 'USD').toUpperCase(),
    amountMinor: payload.data.amount ?? PRICING_CONFIG.proMonthlyMinor,
    currentPeriodStart: new Date(),
    currentPeriodEnd: periodEnd,
    cancelAtPeriodEnd: false,
    planTier: 'pro',
    premiumUntil: periodEnd,
  });

  await recordAuditLog(params.userId, 'billing.checkout_verified', {
    provider: 'paystack',
    reference: params.reference,
  });

  return { verified: true, premiumUntil: periodEnd.toISOString() };
}

export async function cancelActiveSubscription(params: {
  userId: number;
}): Promise<{ configured: boolean; canceled: boolean; message: string }> {
  const env = getServerEnv();
  const sub = await getUserActiveSubscription(params.userId);
  if (!sub || sub.status === 'canceled') {
    return {
      configured: true,
      canceled: false,
      message: 'No active recurring subscription was found on this account.',
    };
  }

  if (sub.provider === 'stripe') {
    const stripe = getStripeClient();
    if (!stripe) {
      return {
        configured: false,
        canceled: false,
        message: 'Stripe credentials (STRIPE_SECRET_KEY) are required to cancel a Stripe subscription.',
      };
    }

    const updated = await stripe.subscriptions.update(sub.subscriptionRef, {
      cancel_at_period_end: true,
    });
    const periodEndUnix = Number(
      (updated as unknown as { current_period_end?: number }).current_period_end ?? 0
    );
    const periodEnd = periodEndUnix
      ? new Date(periodEndUnix * 1000)
      : (sub.currentPeriodEnd ?? computeProEntitlementExpiry({}));

    await upsertSubscriptionAndEntitlement({
      userId: params.userId,
      provider: 'stripe',
      customerRef: sub.customerRef,
      subscriptionRef: sub.subscriptionRef,
      status: 'active',
      currency: sub.currency,
      amountMinor: sub.amountMinor,
      currentPeriodStart: sub.currentPeriodStart,
      currentPeriodEnd: periodEnd,
      cancelAtPeriodEnd: true,
      planTier: 'pro',
      premiumUntil: periodEnd,
    });

    await recordAuditLog(params.userId, 'billing.subscription_cancel_scheduled', {
      provider: 'stripe',
      subscriptionRef: sub.subscriptionRef,
    });

    return {
      configured: true,
      canceled: true,
      message: `Subscription scheduled to cancel at the end of your current period (${periodEnd.toLocaleDateString()}).`,
    };
  }

  if (!env.PAYSTACK_SECRET_KEY) {
    return {
      configured: false,
      canceled: false,
      message: 'Paystack credentials (PAYSTACK_SECRET_KEY) are required to disable a Paystack subscription.',
    };
  }

  // Paystack subscription disable requires code & email token or portal handling
  const response = await fetch('https://api.paystack.co/subscription/disable', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.PAYSTACK_SECRET_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      code: sub.subscriptionRef,
      token: sub.customerRef,
    }),
  });

  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { message?: string };
    throw new Error(body.message || 'Paystack subscription cancellation failed.');
  }

  const periodEnd = sub.currentPeriodEnd ?? computeProEntitlementExpiry({});
  await upsertSubscriptionAndEntitlement({
    userId: params.userId,
    provider: 'paystack',
    customerRef: sub.customerRef,
    subscriptionRef: sub.subscriptionRef,
    status: 'canceled',
    currency: sub.currency,
    amountMinor: sub.amountMinor,
    currentPeriodStart: sub.currentPeriodStart,
    currentPeriodEnd: periodEnd,
    cancelAtPeriodEnd: true,
    planTier: 'pro',
    premiumUntil: periodEnd,
  });

  await recordAuditLog(params.userId, 'billing.subscription_canceled', {
    provider: 'paystack',
    subscriptionRef: sub.subscriptionRef,
  });

  return {
    configured: true,
    canceled: true,
    message: `Subscription canceled. Pro access remains active through ${periodEnd.toLocaleDateString()}.`,
  };
}

export async function handleStripeWebhookEvent(rawBody: Buffer, signature: string | undefined) {
  const env = getServerEnv();
  const stripe = getStripeClient();
  if (!stripe || !env.STRIPE_WEBHOOK_SECRET || !signature) {
    throw new Error('Stripe webhook configuration missing.');
  }

  const event = stripe.webhooks.constructEvent(rawBody, signature, env.STRIPE_WEBHOOK_SECRET);
  const claimed = await claimWebhookEventIdempotency('stripe', event.id, event.type);
  if (!claimed) {
    return { duplicate: true, eventId: event.id };
  }

  if (event.type === 'checkout.session.completed') {
    const session = event.data.object as Stripe.Checkout.Session;
    const userId = Number(session.metadata?.userId ?? session.client_reference_id ?? 0);
    if (userId > 0 && session.payment_status === 'paid') {
      const periodEnd = computeProEntitlementExpiry({});
      await upsertSubscriptionAndEntitlement({
        userId,
        provider: 'stripe',
        customerRef: String(session.customer ?? `cus_${userId}`),
        subscriptionRef: String(session.subscription ?? session.id),
        status: 'active',
        currency: (session.currency ?? 'usd').toUpperCase(),
        amountMinor: session.amount_total ?? PRICING_CONFIG.proMonthlyMinor,
        currentPeriodStart: new Date(),
        currentPeriodEnd: periodEnd,
        cancelAtPeriodEnd: false,
        planTier: 'pro',
        premiumUntil: periodEnd,
      });
    }
  } else if (
    event.type === 'customer.subscription.updated' ||
    event.type === 'customer.subscription.deleted'
  ) {
    const sub = event.data.object as Stripe.Subscription;
    let userId = Number(sub.metadata?.userId ?? 0);
    if (userId <= 0) {
      const existing =
        (await getSubscriptionByRef(sub.id)) ??
        (await getSubscriptionByCustomerRef(String(sub.customer)));
      userId = existing?.userId ?? 0;
    }
    if (userId > 0) {
      const periodEndUnix = Number(
        (sub as unknown as { current_period_end?: number }).current_period_end ?? 0
      );
      const periodEnd = periodEndUnix ? new Date(periodEndUnix * 1000) : new Date();
      const rawStatus = String(sub.status);
      const mappedStatus: 'active' | 'past_due' | 'canceled' | 'incomplete' | 'trialing' =
        rawStatus === 'active'
          ? 'active'
          : rawStatus === 'trialing'
            ? 'trialing'
            : rawStatus === 'past_due'
              ? 'past_due'
              : rawStatus === 'canceled'
                ? 'canceled'
                : 'incomplete';
      const isProActive = mappedStatus === 'active' || mappedStatus === 'trialing';

      await upsertSubscriptionAndEntitlement({
        userId,
        provider: 'stripe',
        customerRef: String(sub.customer),
        subscriptionRef: sub.id,
        status: mappedStatus,
        currency: 'USD',
        amountMinor: PRICING_CONFIG.proMonthlyMinor,
        currentPeriodStart: new Date(),
        currentPeriodEnd: periodEnd,
        cancelAtPeriodEnd: Boolean(sub.cancel_at_period_end),
        planTier: isProActive || mappedStatus === 'canceled' ? 'pro' : 'free',
        premiumUntil: isProActive || mappedStatus === 'canceled' ? periodEnd : null,
      });
    }
  } else if (event.type === 'invoice.payment_failed') {
    const invoice = event.data.object as Stripe.Invoice;
    const subDetails = (invoice as unknown as { parent?: { subscription_details?: { metadata?: { userId?: string }; subscription?: string } } }).parent?.subscription_details;
    let userId = Number(subDetails?.metadata?.userId ?? 0);
    const subRef = subDetails?.subscription ? String(subDetails.subscription) : '';
    const existing =
      (subRef ? await getSubscriptionByRef(subRef) : null) ??
      (invoice.customer ? await getSubscriptionByCustomerRef(String(invoice.customer)) : null);
    if (userId <= 0) {
      userId = existing?.userId ?? 0;
    }
    if (userId > 0) {
      const graceEnd = computeProEntitlementExpiry({
        now: existing?.currentPeriodEnd ?? new Date(),
        addDays: PRICING_CONFIG.gracePeriodDays,
      });
      await upsertSubscriptionAndEntitlement({
        userId,
        provider: 'stripe',
        customerRef: String(invoice.customer ?? `cus_${userId}`),
        subscriptionRef: subRef || invoice.id,
        status: 'past_due',
        currency: (invoice.currency ?? 'usd').toUpperCase(),
        amountMinor: invoice.amount_due ?? PRICING_CONFIG.proMonthlyMinor,
        currentPeriodStart: existing?.currentPeriodStart ?? new Date(),
        currentPeriodEnd: existing?.currentPeriodEnd ?? graceEnd,
        cancelAtPeriodEnd: Boolean(existing?.cancelAtPeriodEnd),
        planTier: 'pro',
        premiumUntil: graceEnd,
      });
      await recordAuditLog(userId, 'billing.payment_failed', { provider: 'stripe', invoiceId: invoice.id });
    }
  }

  return { duplicate: false, eventId: event.id, type: event.type };
}

export async function handlePaystackWebhookEvent(rawBody: Buffer, signature: string | undefined) {
  const env = getServerEnv();
  if (!env.PAYSTACK_SECRET_KEY || !verifyPaystackSignature(rawBody, signature, env.PAYSTACK_SECRET_KEY)) {
    throw new Error('Invalid Paystack webhook signature.');
  }

  const payload = JSON.parse(rawBody.toString('utf8')) as {
    event?: string;
    data?: {
      id?: number | string;
      reference?: string;
      subscription_code?: string;
      status?: string;
      amount?: number;
      currency?: string;
      customer?: { customer_code?: string };
      metadata?: { userId?: number | string };
    };
  };

  const externalId = String(payload.data?.id ?? payload.data?.reference ?? payload.data?.subscription_code ?? '');
  if (!externalId || !payload.event) {
    throw new Error('Malformed Paystack webhook payload.');
  }

  const claimed = await claimWebhookEventIdempotency('paystack', externalId, payload.event);
  if (!claimed) {
    return { duplicate: true, eventId: externalId };
  }

  const subRef = payload.data?.subscription_code ?? payload.data?.reference ?? externalId;
  const customerRef = payload.data?.customer?.customer_code ?? '';
  const existing =
    (subRef ? await getSubscriptionByRef(subRef) : null) ??
    (customerRef ? await getSubscriptionByCustomerRef(customerRef) : null);

  const userId = Number(payload.data?.metadata?.userId ?? existing?.userId ?? 0);
  if (userId > 0 && payload.event === 'charge.success' && payload.data?.status === 'success') {
    const periodEnd = computeProEntitlementExpiry({});
    await upsertSubscriptionAndEntitlement({
      userId,
      provider: 'paystack',
      customerRef: customerRef || existing?.customerRef || `paystack_${userId}`,
      subscriptionRef: subRef,
      status: 'active',
      currency: (payload.data.currency ?? 'USD').toUpperCase(),
      amountMinor: payload.data.amount ?? PRICING_CONFIG.proMonthlyMinor,
      currentPeriodStart: new Date(),
      currentPeriodEnd: periodEnd,
      cancelAtPeriodEnd: false,
      planTier: 'pro',
      premiumUntil: periodEnd,
    });
  } else if (userId > 0 && (payload.event === 'subscription.disable' || payload.event === 'invoice.payment_failed')) {
    const isFailed = payload.event === 'invoice.payment_failed';
    const existingEnd = existing?.currentPeriodEnd ?? new Date();
    const end = isFailed
      ? computeProEntitlementExpiry({ now: existingEnd, addDays: PRICING_CONFIG.gracePeriodDays })
      : existingEnd;
    await upsertSubscriptionAndEntitlement({
      userId,
      provider: 'paystack',
      customerRef: customerRef || existing?.customerRef || `paystack_${userId}`,
      subscriptionRef: subRef,
      status: isFailed ? 'past_due' : 'canceled',
      currency: (payload.data?.currency ?? existing?.currency ?? 'USD').toUpperCase(),
      amountMinor: payload.data?.amount ?? existing?.amountMinor ?? PRICING_CONFIG.proMonthlyMinor,
      currentPeriodStart: existing?.currentPeriodStart ?? new Date(),
      currentPeriodEnd: end,
      cancelAtPeriodEnd: true,
      planTier: 'pro',
      premiumUntil: end,
    });
  }

  return { duplicate: false, eventId: externalId, type: payload.event };
}

import crypto from 'node:crypto';
import { PRICING_CONFIG, type PlanTier } from '../config/plans';

export function getUsagePeriodKey(date: Date = new Date()): string {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

export function checkMonthlyUsageAllowance(params: {
  planTier: PlanTier;
  usedThisMonth: number;
  requestedCount: number;
}): {
  allowed: boolean;
  remaining: number;
  limit: number;
  reason?: string;
} {
  const plan = PRICING_CONFIG.plans[params.planTier];
  const limit = plan.monthlyImageLimit;
  const remaining = Math.max(0, limit - params.usedThisMonth);

  if (params.requestedCount <= 0) {
    return {
      allowed: false,
      remaining,
      limit,
      reason: 'Batch must contain at least one processed image.',
    };
  }

  if (params.usedThisMonth + params.requestedCount > limit) {
    return {
      allowed: false,
      remaining,
      limit,
      reason: `Monthly allowance exceeded (${params.usedThisMonth}/${limit} used, ${params.requestedCount} requested).`,
    };
  }

  return {
    allowed: true,
    remaining: Math.max(0, remaining - params.requestedCount),
    limit,
  };
}

export function verifyPaystackSignature(
  rawBody: Buffer | string,
  signatureHeader: string | undefined,
  secretKey: string
): boolean {
  if (!signatureHeader || !secretKey) {
    return false;
  }
  const expected = crypto
    .createHmac('sha512', secretKey)
    .update(rawBody)
    .digest('hex');

  const expectedBuf = Buffer.from(expected, 'utf8');
  const providedBuf = Buffer.from(signatureHeader, 'utf8');
  if (expectedBuf.length !== providedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(expectedBuf, providedBuf);
}

export function computeProEntitlementExpiry(params: {
  periodEnd?: Date | null;
  now?: Date;
  addDays?: number;
}): Date {
  if (params.periodEnd && !Number.isNaN(params.periodEnd.getTime())) {
    return params.periodEnd;
  }
  const base = params.now ? new Date(params.now.getTime()) : new Date();
  base.setUTCDate(base.getUTCDate() + (params.addDays ?? 30));
  return base;
}

export function shouldRetainPremiumAccess(params: {
  subscriptionStatus: string;
  currentPeriodEnd: Date | null;
  now?: Date;
}): boolean {
  const now = params.now ?? new Date();
  if (!params.currentPeriodEnd) return false;

  if (params.subscriptionStatus === 'active' || params.subscriptionStatus === 'trialing') {
    return params.currentPeriodEnd.getTime() > now.getTime();
  }

  // Canceled subscriptions keep access until end of paid period
  if (params.subscriptionStatus === 'canceled') {
    return params.currentPeriodEnd.getTime() > now.getTime();
  }

  // Past-due retains access only during configured grace window
  if (params.subscriptionStatus === 'past_due') {
    const graceEnd = new Date(params.currentPeriodEnd.getTime());
    graceEnd.setUTCDate(graceEnd.getUTCDate() + PRICING_CONFIG.gracePeriodDays);
    return graceEnd.getTime() > now.getTime();
  }

  return false;
}

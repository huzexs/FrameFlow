export type PlanTier = 'free' | 'pro';

export interface PlanDefinition {
  id: PlanTier;
  name: string;
  audience: string;
  priceMonthlyMinor: number;
  currency: 'USD';
  monthlyImageLimit: number;
  maxBatchSize: number;
  maxFileSizeBytes: number;
  maxOutputDimension: number;
  retentionDays: number;
  savedHistoryLimit: number;
  features: string[];
}

export const PRICING_CONFIG = {
  currency: 'USD' as const,
  proMonthlyMinor: 999, // Configurable launch assumption: US$9.99/month
  gracePeriodDays: 3,
  plans: {
    free: {
      id: 'free',
      name: 'Free',
      audience: 'For solo creators testing regular publishing workflows',
      priceMonthlyMinor: 0,
      currency: 'USD',
      monthlyImageLimit: 50,
      maxBatchSize: 10,
      maxFileSizeBytes: 15 * 1024 * 1024, // 15 MB
      maxOutputDimension: 4096,
      retentionDays: 7,
      savedHistoryLimit: 25,
      features: [
        '50 processed images per month',
        'Up to 10 images per batch',
        '15 MB maximum input file size',
        'JPEG, PNG, and WebP conversion',
        '7-day cloud export history (when storage enabled)',
      ],
    },
    pro: {
      id: 'pro',
      name: 'Pro',
      audience: 'For active publishers, social managers, and online stores',
      priceMonthlyMinor: 999,
      currency: 'USD',
      monthlyImageLimit: 2500,
      maxBatchSize: 100,
      maxFileSizeBytes: 50 * 1024 * 1024, // 50 MB
      maxOutputDimension: 8192,
      retentionDays: 90,
      savedHistoryLimit: 1000,
      features: [
        '2,500 processed images per month',
        'Up to 100 images per batch',
        '50 MB maximum input file size',
        'Up to 8,192 px output dimensions',
        '90-day cloud export history (when storage enabled)',
      ],
    },
  } satisfies Record<PlanTier, PlanDefinition>,
} as const;

export function formatMinorCurrency(
  amountMinor: number,
  currency: string = PRICING_CONFIG.currency,
  locale: string = 'en-US'
): string {
  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      minimumFractionDigits: amountMinor % 100 === 0 ? 0 : 2,
      maximumFractionDigits: 2,
    }).format(amountMinor / 100);
  } catch {
    return `$${(amountMinor / 100).toFixed(2)}`;
  }
}

export function getEffectivePlanTier(
  planTier: string | null | undefined,
  premiumUntil: Date | string | null | undefined,
  now: Date = new Date()
): PlanTier {
  if (planTier === 'pro' && premiumUntil) {
    const expiry = typeof premiumUntil === 'string' ? new Date(premiumUntil) : premiumUntil;
    if (!Number.isNaN(expiry.getTime()) && expiry.getTime() > now.getTime()) {
      return 'pro';
    }
  }
  return 'free';
}

/**
 * Computes effective cloud retention days for a plan tier.
 * Uses the plan's advertised retention (Free: 7 days, Pro: 90 days) and
 * optionally extends it to an operator-configured minimum floor without
 * ever shortening advertised user entitlements.
 */
export function resolveRetentionDays(
  planTier: PlanTier,
  minimumRetentionDays?: number | null
): number {
  const planDays = PRICING_CONFIG.plans[planTier].retentionDays;
  if (
    typeof minimumRetentionDays === 'number' &&
    Number.isInteger(minimumRetentionDays) &&
    minimumRetentionDays > 0
  ) {
    return Math.max(planDays, minimumRetentionDays);
  }
  return planDays;
}

export function computeAssetExpiresAt(params: {
  planTier: PlanTier;
  minimumRetentionDays?: number | null;
  now?: Date;
}): Date {
  const retentionDays = resolveRetentionDays(params.planTier, params.minimumRetentionDays);
  const expiresAt = params.now ? new Date(params.now.getTime()) : new Date();
  expiresAt.setUTCDate(expiresAt.getUTCDate() + retentionDays);
  return expiresAt;
}

export function isAssetExpired(
  expiresAt: Date | string | null | undefined,
  now: Date = new Date()
): boolean {
  if (!expiresAt) {
    return false;
  }
  const parsed = typeof expiresAt === 'string' ? new Date(expiresAt) : expiresAt;
  if (Number.isNaN(parsed.getTime())) {
    return true;
  }
  return parsed.getTime() <= now.getTime();
}

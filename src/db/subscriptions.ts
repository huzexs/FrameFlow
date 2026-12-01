import crypto from 'node:crypto';
import { desc, eq } from 'drizzle-orm';
import { db } from './index.ts';
import { processedWebhookEvents, subscriptions, users } from './schema.ts';

export async function getUserActiveSubscription(userId: number) {
  try {
    const rows = await db
      .select()
      .from(subscriptions)
      .where(eq(subscriptions.userId, userId))
      .orderBy(desc(subscriptions.updatedAt))
      .limit(1);
    return rows[0] ?? null;
  } catch (error) {
    console.error('Database error in getUserActiveSubscription:', error);
    throw new Error('Unable to load subscription state.', { cause: error });
  }
}

export async function getSubscriptionByRef(subscriptionRef: string) {
  try {
    const rows = await db
      .select()
      .from(subscriptions)
      .where(eq(subscriptions.subscriptionRef, subscriptionRef))
      .limit(1);
    return rows[0] ?? null;
  } catch (error) {
    console.error('Database error in getSubscriptionByRef:', error);
    return null;
  }
}

export async function getSubscriptionByCustomerRef(customerRef: string) {
  try {
    const rows = await db
      .select()
      .from(subscriptions)
      .where(eq(subscriptions.customerRef, customerRef))
      .orderBy(desc(subscriptions.updatedAt))
      .limit(1);
    return rows[0] ?? null;
  } catch (error) {
    console.error('Database error in getSubscriptionByCustomerRef:', error);
    return null;
  }
}

export async function claimWebhookEventIdempotency(
  provider: 'stripe' | 'paystack',
  externalEventId: string,
  eventType: string
): Promise<boolean> {
  try {
    const inserted = await db
      .insert(processedWebhookEvents)
      .values({
        id: crypto.randomUUID(),
        provider,
        externalEventId,
        eventType,
      })
      .onConflictDoNothing({ target: processedWebhookEvents.externalEventId })
      .returning();

    return inserted.length > 0;
  } catch (error) {
    console.error('Database error in claimWebhookEventIdempotency:', error);
    throw new Error('Unable to verify webhook idempotency.', { cause: error });
  }
}

export async function upsertSubscriptionAndEntitlement(params: {
  userId: number;
  provider: 'stripe' | 'paystack';
  customerRef: string;
  subscriptionRef: string;
  status: 'active' | 'past_due' | 'canceled' | 'incomplete' | 'trialing';
  currency: string;
  amountMinor: number;
  currentPeriodStart: Date | null;
  currentPeriodEnd: Date | null;
  cancelAtPeriodEnd: boolean;
  planTier: 'free' | 'pro';
  premiumUntil: Date | null;
}) {
  try {
    await db.transaction(async (tx) => {
      await tx
        .insert(subscriptions)
        .values({
          id: crypto.randomUUID(),
          userId: params.userId,
          provider: params.provider,
          customerRef: params.customerRef,
          subscriptionRef: params.subscriptionRef,
          status: params.status,
          currency: params.currency,
          amountMinor: params.amountMinor,
          currentPeriodStart: params.currentPeriodStart,
          currentPeriodEnd: params.currentPeriodEnd,
          cancelAtPeriodEnd: params.cancelAtPeriodEnd,
          canceledAt: params.status === 'canceled' ? new Date() : null,
        })
        .onConflictDoUpdate({
          target: subscriptions.subscriptionRef,
          set: {
            status: params.status,
            currency: params.currency,
            amountMinor: params.amountMinor,
            currentPeriodStart: params.currentPeriodStart,
            currentPeriodEnd: params.currentPeriodEnd,
            cancelAtPeriodEnd: params.cancelAtPeriodEnd,
            canceledAt: params.status === 'canceled' ? new Date() : null,
            updatedAt: new Date(),
          },
        });

      await tx
        .update(users)
        .set({
          planTier: params.planTier,
          premiumUntil: params.premiumUntil,
          updatedAt: new Date(),
        })
        .where(eq(users.id, params.userId));
    });
  } catch (error) {
    console.error('Database error in upsertSubscriptionAndEntitlement:', error);
    throw new Error('Unable to update subscription entitlement.', { cause: error });
  }
}

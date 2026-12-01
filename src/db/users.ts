import { eq, sql } from 'drizzle-orm';
import { db } from './index.ts';
import { auditLogs, users } from './schema.ts';

export async function getOrCreateUser(uid: string, email: string, displayName?: string | null) {
  try {
    const result = await db
      .insert(users)
      .values({
        uid,
        email,
        displayName: displayName ?? null,
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email,
          updatedAt: sql`now()`,
        },
      })
      .returning();

    return result[0];
  } catch (error) {
    console.error('Database error in getOrCreateUser:', error);
    throw new Error('Unable to load user profile.', { cause: error });
  }
}

export async function getUserByUid(uid: string) {
  try {
    const rows = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
    return rows[0] ?? null;
  } catch (error) {
    console.error('Database error in getUserByUid:', error);
    throw new Error('Unable to query user profile.', { cause: error });
  }
}

export async function updateUserPreferences(
  userId: number,
  patch: {
    displayName?: string | null;
    locale?: string;
    currency?: string;
    themePreference?: 'dark' | 'light';
    defaultFormat?: 'jpeg' | 'png' | 'webp';
    defaultQuality?: number;
    onboardingCompleted?: boolean;
  }
) {
  try {
    const rows = await db
      .update(users)
      .set({
        ...patch,
        updatedAt: new Date(),
      })
      .where(eq(users.id, userId))
      .returning();

    return rows[0] ?? null;
  } catch (error) {
    console.error('Database error in updateUserPreferences:', error);
    throw new Error('Unable to update user preferences.', { cause: error });
  }
}

export async function recordAuditLog(
  userId: number | null,
  action: string,
  metadata?: Record<string, unknown>
) {
  try {
    await db.insert(auditLogs).values({
      userId,
      action,
      metadataJson: metadata ?? {},
    });
  } catch (error) {
    console.error('Audit log insert failed:', error);
  }
}

export async function deleteUserAccountRecord(userId: number) {
  try {
    await db.delete(users).where(eq(users.id, userId));
  } catch (error) {
    console.error('Database error in deleteUserAccountRecord:', error);
    throw new Error('Unable to delete user account.', { cause: error });
  }
}

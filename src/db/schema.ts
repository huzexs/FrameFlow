import { relations } from 'drizzle-orm';
import {
  bigint,
  boolean,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

export interface BatchSettingsSnapshot {
  presetId: string;
  width: number;
  height: number;
  fitMode: 'cover' | 'contain';
  format: 'jpeg' | 'png' | 'webp';
  quality: number;
  paddingPx: number;
  backgroundColor: string;
  stripMetadata: boolean;
}

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name'),
  locale: text('locale').notNull().default('en-US'),
  currency: text('currency').notNull().default('USD'),
  themePreference: text('theme_preference').notNull().default('dark'),
  defaultFormat: text('default_format').notNull().default('webp'),
  defaultQuality: integer('default_quality').notNull().default(85),
  onboardingCompleted: boolean('onboarding_completed').notNull().default(false),
  planTier: text('plan_tier').notNull().default('free'),
  premiumUntil: timestamp('premium_until', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const imageBatches = pgTable('image_batches', {
  id: text('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  status: text('status').notNull().default('completed'),
  presetId: text('preset_id').notNull(),
  settingsJson: jsonb('settings_json').$type<BatchSettingsSnapshot>().notNull(),
  totalFiles: integer('total_files').notNull().default(0),
  succeededFiles: integer('succeeded_files').notNull().default(0),
  failedFiles: integer('failed_files').notNull().default(0),
  totalInputBytes: bigint('total_input_bytes', { mode: 'number' }).notNull().default(0),
  totalOutputBytes: bigint('total_output_bytes', { mode: 'number' }).notNull().default(0),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const imageAssets = pgTable('image_assets', {
  id: text('id').primaryKey(),
  batchId: text('batch_id')
    .references(() => imageBatches.id, { onDelete: 'cascade' })
    .notNull(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  originalFilename: text('original_filename').notNull(),
  outputFilename: text('output_filename').notNull(),
  originalMime: text('original_mime').notNull(),
  outputFormat: text('output_format').notNull(),
  originalWidth: integer('original_width').notNull(),
  originalHeight: integer('original_height').notNull(),
  outputWidth: integer('output_width').notNull(),
  outputHeight: integer('output_height').notNull(),
  originalBytes: bigint('original_bytes', { mode: 'number' }).notNull(),
  outputBytes: bigint('output_bytes', { mode: 'number' }).notNull(),
  storageKey: text('storage_key'),
  storageProvider: text('storage_provider').notNull().default('client_only'),
  status: text('status').notNull().default('completed'),
  errorMessage: text('error_message'),
  expiresAt: timestamp('expires_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const usageEvents = pgTable('usage_events', {
  id: text('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  batchId: text('batch_id').references(() => imageBatches.id, { onDelete: 'set null' }),
  idempotencyKey: text('idempotency_key').notNull().unique(),
  eventType: text('event_type').notNull().default('image_processed'),
  imageCount: integer('image_count').notNull(),
  periodKey: text('period_key').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const subscriptions = pgTable('subscriptions', {
  id: text('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  provider: text('provider').notNull(),
  customerRef: text('customer_ref').notNull(),
  subscriptionRef: text('subscription_ref').notNull().unique(),
  status: text('status').notNull(),
  currency: text('currency').notNull().default('USD'),
  amountMinor: integer('amount_minor').notNull(),
  currentPeriodStart: timestamp('current_period_start', { withTimezone: true }),
  currentPeriodEnd: timestamp('current_period_end', { withTimezone: true }),
  cancelAtPeriodEnd: boolean('cancel_at_period_end').notNull().default(false),
  canceledAt: timestamp('canceled_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const processedWebhookEvents = pgTable('processed_webhook_events', {
  id: text('id').primaryKey(),
  provider: text('provider').notNull(),
  externalEventId: text('external_event_id').notNull().unique(),
  eventType: text('event_type').notNull(),
  processedAt: timestamp('processed_at', { withTimezone: true }).defaultNow().notNull(),
});

export const auditLogs = pgTable('audit_logs', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  action: text('action').notNull(),
  metadataJson: jsonb('metadata_json').$type<Record<string, unknown>>(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const contactMessages = pgTable('contact_messages', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull(),
  subject: text('subject').notNull(),
  message: text('message').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const uploadIntents = pgTable('upload_intents', {
  id: text('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  batchId: text('batch_id').notNull(),
  assetId: text('asset_id').notNull(),
  storageKey: text('storage_key').notNull().unique(),
  storageProvider: text('storage_provider').notNull(),
  status: text('status').notNull().default('pending'),
  cleanupEligibleAt: timestamp('cleanup_eligible_at', { withTimezone: true }).notNull(),
  committedAt: timestamp('committed_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const usersRelations = relations(users, ({ many }) => ({
  batches: many(imageBatches),
  assets: many(imageAssets),
  uploadIntents: many(uploadIntents),
  usageEvents: many(usageEvents),
  subscriptions: many(subscriptions),
  auditLogs: many(auditLogs),
}));

export const imageBatchesRelations = relations(imageBatches, ({ one, many }) => ({
  owner: one(users, {
    fields: [imageBatches.userId],
    references: [users.id],
  }),
  assets: many(imageAssets),
}));

export const imageAssetsRelations = relations(imageAssets, ({ one }) => ({
  batch: one(imageBatches, {
    fields: [imageAssets.batchId],
    references: [imageBatches.id],
  }),
  owner: one(users, {
    fields: [imageAssets.userId],
    references: [users.id],
  }),
}));

export const usageEventsRelations = relations(usageEvents, ({ one }) => ({
  owner: one(users, {
    fields: [usageEvents.userId],
    references: [users.id],
  }),
  batch: one(imageBatches, {
    fields: [usageEvents.batchId],
    references: [imageBatches.id],
  }),
}));

export const subscriptionsRelations = relations(subscriptions, ({ one }) => ({
  owner: one(users, {
    fields: [subscriptions.userId],
    references: [users.id],
  }),
}));

export const uploadIntentsRelations = relations(uploadIntents, ({ one }) => ({
  owner: one(users, {
    fields: [uploadIntents.userId],
    references: [users.id],
  }),
}));

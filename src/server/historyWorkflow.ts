export const DEFAULT_HISTORY_PAGE_SIZE = 20;
export const MAX_HISTORY_PAGE_SIZE = 50;

const CURSOR_ID_REGEX = /^[a-zA-Z0-9_-]{4,128}$/;
const BASE64URL_REGEX = /^[A-Za-z0-9_-]+$/;

export interface BatchPageCursor {
  createdAt: Date;
  id: string;
}

export interface BatchHistorySummaryRecord {
  id: string;
  createdAt: Date | string;
}

export function encodeBatchCursor(input: { createdAt: Date | string; id: string }): string {
  const date = input.createdAt instanceof Date ? input.createdAt : new Date(input.createdAt);
  if (Number.isNaN(date.getTime())) {
    throw new Error('Cannot encode cursor from invalid createdAt timestamp.');
  }
  if (!CURSOR_ID_REGEX.test(input.id)) {
    throw new Error('Cannot encode cursor from invalid batch identifier.');
  }
  const payload = JSON.stringify({
    createdAt: date.toISOString(),
    id: input.id,
  });
  return Buffer.from(payload, 'utf8').toString('base64url');
}

export function decodeBatchCursor(
  raw: unknown
): { ok: true; cursor: BatchPageCursor } | { ok: false; error: string } {
  if (typeof raw !== 'string') {
    return { ok: false, error: 'Invalid pagination cursor.' };
  }
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 512 || !BASE64URL_REGEX.test(trimmed)) {
    return { ok: false, error: 'Invalid pagination cursor format.' };
  }

  try {
    const decoded = Buffer.from(trimmed, 'base64url').toString('utf8');
    const parsed = JSON.parse(decoded) as { createdAt?: unknown; id?: unknown };
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      typeof parsed.createdAt !== 'string' ||
      typeof parsed.id !== 'string'
    ) {
      return { ok: false, error: 'Malformed pagination cursor payload.' };
    }

    const createdAt = new Date(parsed.createdAt);
    if (Number.isNaN(createdAt.getTime()) || createdAt.toISOString() !== parsed.createdAt) {
      return { ok: false, error: 'Invalid timestamp in pagination cursor.' };
    }
    if (!CURSOR_ID_REGEX.test(parsed.id)) {
      return { ok: false, error: 'Invalid identifier in pagination cursor.' };
    }

    return {
      ok: true,
      cursor: {
        createdAt,
        id: parsed.id,
      },
    };
  } catch {
    return { ok: false, error: 'Unable to decode pagination cursor.' };
  }
}

export function parseHistoryLimit(
  raw: unknown
): { ok: true; limit: number } | { ok: false; error: string } {
  if (raw === undefined || raw === null || raw === '') {
    return { ok: true, limit: DEFAULT_HISTORY_PAGE_SIZE };
  }
  if (typeof raw !== 'string' && typeof raw !== 'number') {
    return { ok: false, error: 'Invalid limit parameter.' };
  }
  const normalized = typeof raw === 'number' ? String(raw) : raw.trim();
  if (!/^\d+$/.test(normalized)) {
    return {
      ok: false,
      error: `Limit must be an integer between 1 and ${MAX_HISTORY_PAGE_SIZE}.`,
    };
  }
  const parsed = Number(normalized);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > MAX_HISTORY_PAGE_SIZE) {
    return {
      ok: false,
      error: `Limit must be an integer between 1 and ${MAX_HISTORY_PAGE_SIZE}.`,
    };
  }
  return { ok: true, limit: parsed };
}

export interface ListBatchesPageDeps<TBatch extends BatchHistorySummaryRecord> {
  listUserBatchesPage: (
    userId: number,
    cursor: BatchPageCursor | null,
    limit: number
  ) => Promise<{ batches: TBatch[]; hasMore: boolean }>;
}

export async function executeListBatches<TBatch extends BatchHistorySummaryRecord>(
  userId: number,
  query: { cursor?: unknown; limit?: unknown },
  deps: ListBatchesPageDeps<TBatch>
): Promise<{
  status: number;
  body:
    | { batches: TBatch[]; nextCursor: string | null; hasMore: boolean }
    | { error: string };
}> {
  const limitCheck = parseHistoryLimit(query.limit);
  if (limitCheck.ok === false) {
    return { status: 400, body: { error: limitCheck.error } };
  }

  let decodedCursor: BatchPageCursor | null = null;
  if (query.cursor !== undefined && query.cursor !== '') {
    const cursorCheck = decodeBatchCursor(query.cursor);
    if (cursorCheck.ok === false) {
      return { status: 400, body: { error: cursorCheck.error } };
    }
    decodedCursor = cursorCheck.cursor;
  }

  const page = await deps.listUserBatchesPage(userId, decodedCursor, limitCheck.limit);
  const lastBatch = page.batches[page.batches.length - 1];
  const nextCursor =
    page.hasMore && lastBatch
      ? encodeBatchCursor({ createdAt: lastBatch.createdAt, id: lastBatch.id })
      : null;

  return {
    status: 200,
    body: {
      batches: page.batches,
      nextCursor,
      hasMore: Boolean(page.hasMore && nextCursor),
    },
  };
}

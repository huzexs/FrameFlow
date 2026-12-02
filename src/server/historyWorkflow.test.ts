import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_HISTORY_PAGE_SIZE,
  MAX_HISTORY_PAGE_SIZE,
  decodeBatchCursor,
  encodeBatchCursor,
  executeListBatches,
  parseHistoryLimit,
  type BatchPageCursor,
} from './historyWorkflow';

interface MockBatch {
  id: string;
  userId: number;
  createdAt: Date;
  title: string;
}

function createInMemoryPageQuerier(dataset: MockBatch[]) {
  return async (userId: number, cursor: BatchPageCursor | null, limit: number) => {
    const owned = dataset
      .filter((b) => b.userId === userId)
      .sort((a, b) => {
        const msDiff = b.createdAt.getTime() - a.createdAt.getTime();
        if (msDiff !== 0) return msDiff;
        return b.id < a.id ? -1 : b.id > a.id ? 1 : 0;
      });

    const filtered = cursor
      ? owned.filter((b) => {
          const bMs = b.createdAt.getTime();
          const cMs = cursor.createdAt.getTime();
          return bMs < cMs || (bMs === cMs && b.id < cursor.id);
        })
      : owned;

    const hasMore = filtered.length > limit;
    return {
      batches: hasMore ? filtered.slice(0, limit) : filtered,
      hasMore,
    };
  };
}

test('parseHistoryLimit enforces default and upper/lower integer bounds', () => {
  assert.deepEqual(parseHistoryLimit(undefined), { ok: true, limit: DEFAULT_HISTORY_PAGE_SIZE });
  assert.deepEqual(parseHistoryLimit(''), { ok: true, limit: DEFAULT_HISTORY_PAGE_SIZE });
  assert.deepEqual(parseHistoryLimit('1'), { ok: true, limit: 1 });
  assert.deepEqual(parseHistoryLimit(String(MAX_HISTORY_PAGE_SIZE)), {
    ok: true,
    limit: MAX_HISTORY_PAGE_SIZE,
  });

  for (const invalid of ['0', '-5', '51', 'abc', '12.5', ['10'], null]) {
    if (invalid === null) continue;
    const res = parseHistoryLimit(invalid);
    assert.equal(res.ok, false, `Expected failure for limit=${String(invalid)}`);
  }
});

test('encodeBatchCursor and decodeBatchCursor validate format, ISO timestamp, and id', () => {
  const validDate = new Date('2026-11-10T14:22:33.123Z');
  const encoded = encodeBatchCursor({ createdAt: validDate, id: 'batch_0001' });
  const decoded = decodeBatchCursor(encoded);
  assert.equal(decoded.ok, true);
  if (decoded.ok) {
    assert.equal(decoded.cursor.id, 'batch_0001');
    assert.equal(decoded.cursor.createdAt.toISOString(), validDate.toISOString());
  }

  // Tampered or malformed cursors
  assert.equal(decodeBatchCursor('not!base64!').ok, false);
  assert.equal(decodeBatchCursor('   ').ok, false);
  assert.equal(
    decodeBatchCursor(Buffer.from(JSON.stringify({ createdAt: 'not-a-date', id: 'batch_1' })).toString('base64url')).ok,
    false
  );
  assert.equal(
    decodeBatchCursor(Buffer.from(JSON.stringify({ createdAt: '2026-11-10T14:22:33Z', id: 'batch_1' })).toString('base64url')).ok,
    false
  );
  assert.equal(
    decodeBatchCursor(Buffer.from(JSON.stringify({ createdAt: validDate.toISOString(), id: '../evil' })).toString('base64url')).ok,
    false
  );
});

test('executeListBatches rejects invalid cursor or limit with 400 without querying DB', async () => {
  let called = false;
  const deps = {
    listUserBatchesPage: async () => {
      called = true;
      return { batches: [], hasMore: false };
    },
  };

  const badCursor = await executeListBatches(42, { cursor: 'bad$cursor', limit: '10' }, deps);
  assert.equal(badCursor.status, 400);
  assert.equal(called, false);

  const badLimit = await executeListBatches(42, { limit: '100' }, deps);
  assert.equal(badLimit.status, 400);
  assert.equal(called, false);
});

test('executeListBatches isolates user ownership and returns complete, ordered, non-duplicated pages beyond 15 batches', async () => {
  // Build 35 batches for user 101 (including shared timestamps to exercise id tie-breaker)
  // and 10 batches for user 202 to verify user scoping.
  const baseTime = Date.parse('2026-11-01T12:00:00.000Z');
  const dataset: MockBatch[] = [];

  for (let i = 0; i < 35; i++) {
    // Group every 3 batches onto the exact same millisecond timestamp
    const groupOffset = Math.floor(i / 3) * 1000;
    dataset.push({
      id: `batch_${String(i).padStart(4, '0')}`,
      userId: 101,
      createdAt: new Date(baseTime + groupOffset),
      title: `Batch ${i}`,
    });
  }
  for (let j = 0; j < 10; j++) {
    dataset.push({
      id: `other_${String(j).padStart(4, '0')}`,
      userId: 202,
      createdAt: new Date(baseTime + 50000 + j * 1000),
      title: `Other User Batch ${j}`,
    });
  }

  const querier = createInMemoryPageQuerier(dataset);
  const collectedIds: string[] = [];
  let cursor: string | undefined;
  let pageCount = 0;

  while (true) {
    const res = await executeListBatches(101, { cursor, limit: '10' }, { listUserBatchesPage: querier });
    assert.equal(res.status, 200);
    if ('error' in res.body) {
      assert.fail(`Unexpected error: ${res.body.error}`);
    }
    pageCount += 1;
    for (const batch of res.body.batches) {
      assert.equal(batch.userId, 101);
      collectedIds.push(batch.id);
    }

    if (!res.body.hasMore) {
      assert.equal(res.body.nextCursor, null);
      break;
    }
    assert.ok(res.body.nextCursor);
    cursor = res.body.nextCursor;
  }

  // 35 batches at limit 10 => 4 pages (10, 10, 10, 5)
  assert.equal(pageCount, 4);
  assert.equal(collectedIds.length, 35);
  assert.equal(new Set(collectedIds).size, 35);

  // Verify exact descending (createdAt, id) order
  const expectedOrder = dataset
    .filter((b) => b.userId === 101)
    .sort((a, b) => {
      const msDiff = b.createdAt.getTime() - a.createdAt.getTime();
      if (msDiff !== 0) return msDiff;
      return b.id < a.id ? -1 : b.id > a.id ? 1 : 0;
    })
    .map((b) => b.id);

  assert.deepEqual(collectedIds, expectedOrder);
});

test('executeListBatches handles empty history and propagates DB errors cleanly', async () => {
  const empty = await executeListBatches(
    7,
    {},
    {
      listUserBatchesPage: async (userId, cursor, limit) => {
        assert.equal(userId, 7);
        assert.equal(cursor, null);
        assert.equal(limit, DEFAULT_HISTORY_PAGE_SIZE);
        return { batches: [], hasMore: false };
      },
    }
  );
  assert.equal(empty.status, 200);
  if ('error' in empty.body) assert.fail('Expected non-error response');
  assert.deepEqual(empty.body, { batches: [], nextCursor: null, hasMore: false });

  await assert.rejects(
    () =>
      executeListBatches(
        7,
        {},
        {
          listUserBatchesPage: async () => {
            throw new Error('Database connection lost');
          },
        }
      ),
    /Database connection lost/
  );
});

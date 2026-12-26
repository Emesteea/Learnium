import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
  listAppDataFiles,
  resetDriveAdapterForTests,
  setDriveAdapterRuntimeForTests,
} from "../../src/core/drive/drive-adapter.js";
import {
  DRIVE_ERROR_CODES,
  classifyDriveHttpFailure,
  isPermanentDriveError,
  isRetryableDriveError,
  createDriveError,
} from "../../src/core/drive/drive-errors.js";
import { nextRetryAt, retryExhausted } from "../../src/core/sync/outbox.js";
import {
  checkPackContinuity,
  compareJournalHeads,
  orderSnapshotsByJournalHeads,
  snapshotsSafeToDelete,
} from "../../src/core/sync/snapshot-order.js";

afterEach(() => {
  resetDriveAdapterForTests();
});

function jsonResponse(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => null },
    async json() {
      return body;
    },
    async text() {
      return typeof body === "string" ? body : JSON.stringify(body);
    },
  };
}

describe("Phase 5 Batch 3 recovery units", () => {
  it("orders snapshots by journal heads rather than timestamps", () => {
    const olderHeads = {
      fileId: "snap-new-time",
      createdAt: "2026-12-26T12:00:00.000Z",
      journalHeads: { "device-a": 2 },
      valid: true,
    };
    const newerHeads = {
      fileId: "snap-old-time",
      createdAt: "2026-12-25T12:00:00.000Z",
      journalHeads: { "device-a": 5 },
      valid: true,
    };
    assert.equal(compareJournalHeads(newerHeads.journalHeads, olderHeads.journalHeads), "newer");
    assert.deepEqual(
      orderSnapshotsByJournalHeads([olderHeads, newerHeads]).map((row) => row.fileId),
      ["snap-old-time", "snap-new-time"],
    );
  });

  it("does not delete a snapshot until a newer verified snapshot covers it", () => {
    const first = { fileId: "snap-1", valid: true, journalHeads: { a: 1 } };
    const second = { fileId: "snap-2", valid: true, journalHeads: { a: 3 } };
    const third = { fileId: "snap-3", valid: true, journalHeads: { a: 6 } };
    assert.deepEqual(snapshotsSafeToDelete([first, second], { valid: false, fileId: "snap-3" }), []);
    assert.deepEqual(
      snapshotsSafeToDelete([first, second, third], third).map((row) => row.fileId),
      ["snap-1"],
    );
  });

  it("detects a journal gap from snapshot heads", () => {
    const error = checkPackContinuity(
      { "device-a": 1 },
      [{ payload: { deviceId: "device-a", fromSeq: 3, toSeq: 3 } }],
    );
    assert.match(error, /not contiguous/);
    assert.equal(
      checkPackContinuity(
        { "device-a": 1 },
        [{ payload: { deviceId: "device-a", fromSeq: 2, toSeq: 4 } }],
      ),
      null,
    );
  });

  it("classifies quota, rate limit, permission, and retry exhaustion", async () => {
    assert.equal(classifyDriveHttpFailure(429, {}), DRIVE_ERROR_CODES.RATE_LIMIT);
    assert.equal(
      classifyDriveHttpFailure(403, { error: { errors: [{ reason: "quotaExceeded" }] } }),
      DRIVE_ERROR_CODES.QUOTA,
    );
    assert.equal(
      classifyDriveHttpFailure(403, { error: { errors: [{ reason: "forbidden" }] } }),
      DRIVE_ERROR_CODES.PERMISSION,
    );
    assert.equal(isRetryableDriveError(createDriveError(DRIVE_ERROR_CODES.QUOTA, "quota")), true);
    assert.equal(
      isPermanentDriveError(createDriveError(DRIVE_ERROR_CODES.PERMISSION, "denied")),
      true,
    );
    assert.equal(retryExhausted(5), true);
    const now = Date.parse("2026-12-26T00:00:00.000Z");
    const delayed = Date.parse(nextRetryAt(1, now, () => 0.5));
    assert.equal(delayed >= now + 2000, true);
    assert.equal(delayed <= now + 2400, true);

    setDriveAdapterRuntimeForTests({
      getAccessToken: () => "memory-token",
      fetch: async () => jsonResponse(429, { error: "rateLimitExceeded" }),
    });
    await assert.rejects(listAppDataFiles(), (error) => error.code === DRIVE_ERROR_CODES.RATE_LIMIT);
  });
});

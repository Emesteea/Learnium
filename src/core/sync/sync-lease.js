import { readSyncCursors, writeSyncCursors } from "./sync-cursors.js";

const LEASE_NAME = "learnium-sync";
const LEASE_MS = 30_000;
let held = false;

async function withMetaLease(work) {
  const now = Date.now();
  const cursors = await readSyncCursors();
  if (cursors.syncLeaseUntil && Date.parse(cursors.syncLeaseUntil) > now) {
    return { ran: false, reason: "locked" };
  }
  await writeSyncCursors({
    syncLeaseUntil: new Date(now + LEASE_MS).toISOString(),
  });
  try {
    const result = await work();
    return { ran: true, result };
  } finally {
    await writeSyncCursors({ syncLeaseUntil: null });
  }
}

export async function withSyncLease(work) {
  if (held) {
    return { ran: false, reason: "busy" };
  }

  if (globalThis.navigator?.locks?.request) {
    return navigator.locks.request(LEASE_NAME, { ifAvailable: true }, async (lock) => {
      if (!lock) return { ran: false, reason: "locked" };
      held = true;
      try {
        const result = await work();
        return { ran: true, result };
      } finally {
        held = false;
      }
    });
  }

  held = true;
  try {
    return await withMetaLease(work);
  } finally {
    held = false;
  }
}

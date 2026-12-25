import {
  CHALLENGES_STORE,
  getLearniumDatabase,
} from "./learnium-db.js";

const ALLOWED_STATUSES = new Set(["active", "completed"]);

function requestToPromise(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("IndexedDB request failed."));
  });
}

function transactionDone(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () =>
      reject(transaction.error || new Error("IndexedDB transaction failed."));
    transaction.onabort = () =>
      reject(transaction.error || new Error("IndexedDB transaction was aborted."));
  });
}

function requireStorage() {
  return getLearniumDatabase();
}

function nowIso() {
  return new Date().toISOString();
}

function requireChallengeId(challengeId) {
  const id = String(challengeId ?? "").trim();
  if (!id) {
    throw new Error("challengeId is required.");
  }
  return id;
}

function normalizeTitle(title) {
  const value = String(title ?? "").trim();
  if (!value) {
    throw new Error("Challenge title is required.");
  }
  return value;
}

function normalizeSystemId(systemId) {
  const value = String(systemId ?? "").trim();
  if (!value) {
    throw new Error("Challenge systemId is required.");
  }
  return value;
}

function normalizeDescription(description) {
  if (description === undefined) return undefined;
  return String(description).trim();
}

function cloneRecord(record) {
  return record ? { ...record } : null;
}

async function withStore(mode, work) {
  const db = requireStorage();
  const transaction = db.transaction(CHALLENGES_STORE, mode);
  const store = transaction.objectStore(CHALLENGES_STORE);
  const result = await work(store);
  await transactionDone(transaction);
  return result;
}

export async function listChallenges() {
  const records = await withStore("readonly", (store) => requestToPromise(store.getAll()));
  return records.map((record) => cloneRecord(record));
}

export async function getChallenge(challengeId) {
  const id = requireChallengeId(challengeId);
  const record = await withStore("readonly", (store) => requestToPromise(store.get(id)));
  return cloneRecord(record);
}

export async function createChallenge({ title, systemId, description } = {}) {
  const timestamp = nowIso();
  const record = {
    challengeId: crypto.randomUUID(),
    title: normalizeTitle(title),
    systemId: normalizeSystemId(systemId),
    status: "active",
    createdAt: timestamp,
    updatedAt: timestamp,
  };

  const normalizedDescription = normalizeDescription(description);
  if (normalizedDescription !== undefined) {
    record.description = normalizedDescription;
  }

  await withStore("readwrite", (store) => requestToPromise(store.add(record)));
  return cloneRecord(record);
}

export async function updateChallenge(challengeId, { title, description } = {}) {
  const id = requireChallengeId(challengeId);

  return withStore("readwrite", async (store) => {
    const existing = await requestToPromise(store.get(id));
    if (!existing) {
      throw new Error(`Challenge ${id} was not found.`);
    }

    const updated = {
      ...existing,
      title: title === undefined ? existing.title : normalizeTitle(title),
      systemId: existing.systemId,
      updatedAt: nowIso(),
    };

    if (description !== undefined) {
      updated.description = normalizeDescription(description);
    }

    await requestToPromise(store.put(updated));
    return cloneRecord(updated);
  });
}

export async function setChallengeStatus(challengeId, status) {
  const id = requireChallengeId(challengeId);
  if (!ALLOWED_STATUSES.has(status)) {
    throw new Error("Challenge status must be active or completed.");
  }

  return withStore("readwrite", async (store) => {
    const existing = await requestToPromise(store.get(id));
    if (!existing) {
      throw new Error(`Challenge ${id} was not found.`);
    }

    const updated = {
      ...existing,
      status,
      systemId: existing.systemId,
      updatedAt: nowIso(),
    };

    await requestToPromise(store.put(updated));
    return cloneRecord(updated);
  });
}

export async function deleteChallenge(challengeId) {
  const id = requireChallengeId(challengeId);

  return withStore("readwrite", async (store) => {
    const existing = await requestToPromise(store.get(id));
    if (!existing) {
      throw new Error(`Challenge ${id} was not found.`);
    }

    await requestToPromise(store.delete(id));
    return cloneRecord(existing);
  });
}
